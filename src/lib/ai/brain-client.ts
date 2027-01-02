// Client-side handle to the Brain Web Worker (ADR 0000, issues #109/#110).
//
// Lazily spawns the Bot's module Worker and exposes `consultBrain(state, botId)`,
// which resolves with the bot's chosen Move (or null when it owes nothing). A
// request-id map matches each reply to its caller so concurrent consults never
// cross. The Worker is a thin shell; enumeration + selection live in the GRE and
// `brain.ts`.
//
// In a non-Worker environment (SSR, tests), `consultBrain` falls back to running
// the same ISMCTS search inline — so the driver never hard-depends on the
// Worker being available.
//
// A Worker FAILURE used to be permanent (issue #3040). `onerror` left the
// singleton installed, so every later consult posted into a dead handle, burned
// the full consult timeout and settled with no move — which the driver's
// fallback turns into a pass on an ordinary priority window. One transient
// failure therefore made the bot pass every real decision for the rest of the
// game: it kept its opening hand, never played a land, never attacked, and
// nothing on screen said the AI was broken. Recovery has two stages, and the
// caller is never handed "no move" while either can still answer:
//
//   1. terminate + clear the installed Worker, so the next consult constructs a FRESH
//      Worker — bounded by MAX_BRAIN_WORKER_FAILURES per game, or a permanently
//      broken script would spin;
//   2. once that budget is spent, consults run the SAME handler in-thread at
//      BRAIN_FALLBACK_BUDGET. A weak move beats no move.
//
// And it is loud: a failure nobody is waiting on — the warm-up spawn — still
// lands in the decision ring, so it reaches a bug report instead of vanishing.

import type { PublicGameState } from "@convex/gameProjections";
import type { Move, SearchBudget, DecisionTrace } from "@convex/gre";
import { DEFAULT_BUDGET } from "@convex/gre";
import { BRAIN_CONSULT_TIMEOUT_MS, SUSPENDED_FACTOR } from "./consult-timeout";
import type { DeckKnowledgeBySeat } from "./state-adapter";
import { handleBrainRequest } from "./brain-request";
import type { RepetitionHistory } from "@convex/gre/ai/repetition";
import type { ConsultPathStep, ConsultReuse } from "@convex/gre/ai/treeReuse";
import type { BrainPonder, BrainPonderStop } from "@convex/gre/ai/ponder";
import type {
    BrainOutcome,
    BrainRequest,
    BrainResponse,
} from "./brain-request";
import { noteBuildFileFailure } from "../stale-build";
import { recordAiDecision } from "./trace-store";
import {
    isBrainCalibration,
    validReading,
    type BrainCalibrate,
    type BrainCalibration,
    type CalibrationReading,
} from "./brain-calibration";
import type { DefinitionManifestEntry } from "@convex/definitionManifestEntry";
import type { BrainPrime } from "./brain-residency";
import {
    isBrainPlaybookQuestionReply,
    type BrainPlaybookQuestion,
    type BrainPlaybookQuestionReply,
    type PlaybookQuestionAsked,
} from "@convex/gre/ai/playbook/question";
import type { PlaybookReply } from "@convex/gre/ai/playbook/remote";
import {
    askPlaybook,
    budgetAfterPlaybook,
    PLAYBOOK_UNCONFIGURED_BACKOFF_MS,
    type PlaybookAsker,
} from "./playbook-ask";
// The worker's URL: a chunk of the page's own build, so its engine chunks,
// Set chunks and compiled shards are the URLs the page already fetched
// (`scripts/lib/vite-brain-worker-chunk.ts`, issue #5617).
import brainWorkerUrl from "virtual:brain-worker-url";

/** The Brain's reply: the chosen move, the read-only DecisionTrace of what it
 *  weighed (null when there was no real decision to explain), and HOW the
 *  consult ended.
 *
 *  `outcome` exists because the three failure paths below — the search threw,
 *  the Worker died, the Worker never answered — all used to resolve the same
 *  bare `move: null` the driver gets when the bot legitimately has nothing to
 *  do. Indistinguishable at the call site, and therefore invisible in a bug
 *  report: a bot failing every consult looks exactly like a bot passing every
 *  window (issue #2450). `via` says whether a Worker was involved at all — and
 *  since issue #3040 a consult can START on the Worker and finish `inline`,
 *  which is what a run of `via: "inline"` in the ring means. */
export type BrainResult = {
    move: Move | null;
    trace: DecisionTrace | null;
    outcome: BrainOutcome;
    via: "worker" | "inline";
    /** The failure text, for the error outcomes only. */
    message?: string;
    /** Settled by `dispose` — the player left or swapped the game — rather
     *  than by the Brain (issue #10006). Not a Brain failure: the driver
     *  drops it, reporting nothing and submitting nothing to a game nobody
     *  is driving any more. */
    disposed?: true;
    /** The seat's decision history with this move recorded (issue #3590) —
     *  hand it back as the next consult's `repetition`. */
    repetition?: RepetitionHistory;
};

type Pending = (result: BrainResult) => void;

/** An in-flight consult. The REQUEST is kept beside its resolver, not just the
 *  resolver: when a Worker dies with the respawn budget already spent, the
 *  consult is re-run on this thread, and re-running it needs the arguments. */
type InFlight = { resolve: Pending; request: BrainRequest };

/** The consult timeout and its margins live in `./consult-timeout` (issue
 *  #10115), a pure module the driver's watchdog derives from without loading
 *  the Worker channel; re-exported here, where the timeout is enforced. */
export {
    BRAIN_CONSULT_OVERRUN_MARGIN_MS,
    BRAIN_CONSULT_TIMEOUT_MS,
    BRAIN_CONSULT_TRANSPORT_MARGIN_MS,
} from "./consult-timeout";
import {
    receiveWorkerError,
    reportHandledError,
} from "~/lib/diagnostics/handled-errors";

/** How many CONSECUTIVE Worker failures give up on the Worker and hand the rest
 *  of the game to the in-thread fallback (issue #3040).
 *
 *  The respawn has to be bounded — a script that cannot load would otherwise be
 *  re-spawned on every consult for the rest of the game — and the bound is
 *  deliberately tight, because the alternative to spawning again is not
 *  "nothing": it is the in-thread fallback, which answers.
 *
 *  Two means ONE retry, sized against the real sequence: `useVsAiDriver` calls
 *  {@link warmBrain} on mount, so the warm-up spawn is the first failure. A game
 *  whose Worker script cannot load therefore hits the second (and last) failure
 *  on the bot's FIRST real consult and reaches the in-thread fallback inside
 *  that same consult — it plays its land instead of passing the window. A larger
 *  cap buys nothing but repetitions of an identical failure, each paid for with
 *  a window the bot passes.
 *
 *  CONSECUTIVE is the load-bearing word: any successful reply resets the count,
 *  because it proves the script loads and the Worker answers. A lifetime count
 *  would let two unrelated transient crashes hours apart in one long game pin
 *  every later decision to the 120-iteration in-thread search, permanently and
 *  invisibly. Each failure costs exactly one construction — the failed handle is
 *  replaced once — so the cap is also the ceiling on Workers a broken script can
 *  build. {@link disposeBrain} resets it too, which is what makes it per GAME. */
export const MAX_BRAIN_WORKER_FAILURES = 2;

/** The budget the in-thread FALLBACK searches at, once the Worker is out of
 *  respawns (issue #3040).
 *
 *  This path runs on the main thread, so its cost is paid in dropped frames — a
 *  full `hard` budget (3,000 ms) would freeze the tab for three seconds per
 *  decision. It is deliberately a fraction of the weakest real think, and it is
 *  a CEILING rather than a replacement: a caller already asking for less
 *  keeps its own smaller numbers. Weak, but a weak move beats the
 *  `move: null` this whole file exists to stop turning into a silent pass. */
export const BRAIN_FALLBACK_BUDGET: SearchBudget = {
    iterations: 120,
    timeMs: 400,
};

/** How long a calibration may go unanswered before it settles with no
 *  reading (issue #10451). A calibration waits in the Worker behind a search
 *  in flight, so the bound is a search's own ceiling: the consult timeout. A
 *  reading that late would describe a moment long past anyway. */
export const BRAIN_CALIBRATION_TIMEOUT_MS = BRAIN_CONSULT_TIMEOUT_MS;

/** Named in the failure text of a script-load failure, which carries no
 *  filename of its own. */
const BRAIN_WORKER_SCRIPT = "brain.worker.ts";

/** The explicit marker for the one failure whose event says nothing at all.
 *
 *  Every throw INSIDE the Worker is caught and posted back as a structured
 *  error (`search-error`), and a runtime crash that escapes reaches `onerror`
 *  as an `ErrorEvent` carrying `message`. An event with NO `message` property
 *  is what the spec fires when a module Worker's SCRIPT FAILS TO LOAD — and
 *  reporting that as the bare fallback string `"worker error"` is why issue
 *  #3040's report named neither the script nor the position. */
export const WORKER_SCRIPT_LOAD_FAILURE = "worker script failed to load";

/** One Brain: one Worker, its in-flight consults, its respawn budget and its
 *  primed Manifest. The Bot's turn-by-turn play is its only consumer: a Worker
 *  serves its requests ONE AT A TIME in arrival order (`brain.worker.ts`) and
 *  never cancels a consult that timed out, so anything else queued here would
 *  stand between the Bot and its next decision — the Verdict Proposal judge
 *  has Workers of its own (`judge-brain.ts`). */
type BrainChannel = {
    warm: () => void;
    prime: (entries: readonly DefinitionManifestEntry[]) => void;
    consult: (
        state: PublicGameState,
        botId: string,
        budget?: SearchBudget,
        deckKnowledge?: DeckKnowledgeBySeat,
        repetition?: RepetitionHistory,
        reuse?: ConsultReuse,
        playbook?: PlaybookAsker
    ) => Promise<BrainResult>;
    calibrate: () => Promise<CalibrationReading | null>;
    ask: (
        message: Omit<BrainPlaybookQuestion, "kind" | "id">,
        asker: PlaybookAsker
    ) => Promise<PlaybookReply | null>;
    ponder: (
        state: PublicGameState,
        gameId: string,
        steps: ConsultPathStep[],
        mobile: boolean
    ) => boolean;
    stopPondering: () => void;
    busy: () => boolean;
    onBusyChange: (listener: (busy: boolean) => void) => () => void;
    dispose: () => void;
};

/** Build the Bot's Brain channel: its Worker, spawned lazily. */
function createBrainChannel(): BrainChannel {
    let worker: Worker | null = null;
    let nextId = 1;
    const pending = new Map<number, InFlight>();
    /** Calibrations in flight (issue #10451), by request id: each settles
     *  with its reading, or with `null`. */
    const calibrations = new Map<
        number,
        (reading: CalibrationReading | null) => void
    >();
    /** Playbook questions in flight (issue #11341), by id: each settles with
     *  the Worker's question, or with `null`. */
    const questions = new Map<
        number,
        (question: PlaybookQuestionAsked | null) => void
    >();
    /** Bumped by `dispose`: a consult that awaited the Playbook across one
     *  belongs to a game nobody drives any more. */
    let generation = 0;
    /** Until when the page does not ask the Playbook: the deployment said it
     *  has no service (issue #11341). */
    let unconfiguredUntil = 0;
    /** Worker failures since the last successful reply — see
     *  {@link MAX_BRAIN_WORKER_FAILURES}. */
    let failures = 0;
    /** Set once the spawn budget is spent: every later consult goes in-thread. */
    let exhausted = false;
    /** Every Manifest entry primed this game, by definition id (issue #5617) —
     *  re-posted to a FRESH Worker, which starts with nothing resident. */
    const primed = new Map<string, DefinitionManifestEntry>();
    /** The last consult that reached the Worker with a reuse context (issue
     *  #10472): a ponder grows that consult's tree, for its seat, with its
     *  knowledge — never a seat or a knowledge of its own. */
    let pondering: {
        gameId: string;
        botId: string;
        deckKnowledge?: DeckKnowledgeBySeat;
    } | null = null;

    /** Consults asked for and not settled yet — the busy signal. */
    let consulting = 0;
    const busyListeners = new Set<(busy: boolean) => void>();

    function emitBusy(busy: boolean): void {
        for (const listener of [...busyListeners]) {
            try {
                listener(busy);
            } catch (cause: unknown) {
                // Whoever waits for an idle Bot never costs the Bot its move.
                console.error("[AI] busy listener failed", cause);
                reportHandledError(cause, "brain-busy-listener");
            }
        }
    }

    /** Run one consult with the busy signal raised: up before the search can
     *  start, down once the consult settles, however it settles. Overlapping
     *  consults are one busy stretch. */
    async function whileBusy(
        ask: () => Promise<BrainResult>
    ): Promise<BrainResult> {
        consulting += 1;
        if (consulting === 1) emitBusy(true);
        try {
            return await ask();
        } finally {
            consulting -= 1;
            if (consulting === 0) emitBusy(false);
        }
    }

    function getWorker(): Worker | null {
        if (typeof Worker === "undefined") return null;
        // Out of respawns: the in-thread fallback owns the rest of this game. Fall
        // through to `consult`'s `!w` branch rather than handing back a handle
        // known to die (issue #3040) — that is what made every later consult pay
        // the full consult timeout for nothing.
        if (exhausted) return null;
        if (worker) return worker;
        // Held in a local as well as in the channel's `worker`, so both handlers can
        // ask "am I still the installed Worker?" — see `onerror` below.
        const spawned = new Worker(brainWorkerUrl, { type: "module" });
        worker = spawned;
        if (primed.size > 0) postPrime(spawned, [...primed.values()]);
        spawned.onmessage = (
            e: MessageEvent<
                BrainResponse | BrainCalibration | BrainPlaybookQuestionReply
            >
        ) => {
            if (receiveWorkerError(e.data)) return;
            // A reply — even one carrying a search `error` — proves the script
            // loaded and this Worker answers, so the failure count starts over.
            failures = 0;
            if (isBrainPlaybookQuestionReply(e.data)) {
                const settle = questions.get(e.data.id);
                questions.delete(e.data.id);
                settle?.(e.data.question);
                return;
            }
            if (isBrainCalibration(e.data)) {
                const settle = calibrations.get(e.data.id);
                calibrations.delete(e.data.id);
                settle?.(validReading(e.data.reading));
                return;
            }
            const entry = pending.get(e.data.id);
            if (entry) {
                pending.delete(e.data.id);
                entry.resolve(fromResponse(e.data, "worker"));
            }
        };
        spawned.onerror = (e) => {
            // Handled here: left alone, the browser raises a Worker's throw on
            // the page too, and it would be reported twice.
            e.preventDefault?.();

            // A STALE event must not tear down the healthy Worker that replaced
            // this one. Two ways it happens: a runtime `error` does not terminate a
            // Worker (the spec only fires the event), so a crashed-but-alive handle
            // can fire again after it has been replaced; and React StrictMode's
            // mount → cleanup → mount makes "the handle that fires is not the
            // handle that is installed" ordinary rather than exotic. Without this
            // the late event would null the installed handle, terminate the LIVE Worker,
            // spend a failure and record a breadcrumb for a Worker nobody is using.
            if (worker !== spawned) return;
            handleWorkerFailure(e);
        };
        return spawned;
    }

    /** A Worker `error` event: the handle is dead, and before issue #3040 it stayed
     *  installed forever.
     *
     *  Terminate and clear it so the next `getWorker()` constructs a fresh one, and
     *  never leave the caller with a bare "no move" while another stage can still
     *  answer: with the spawn budget spent, the in-flight consults are re-run on
     *  this thread instead of being reported as a dead end. */
    function handleWorkerFailure(e: unknown): void {
        const reason = describeWorkerFailure(e);
        // The bug report's console ring reads it here.
        console.warn("[AI] Worker failed", reason);
        // The Worker runs no Sentry SDK: its death is reported from here
        // (issue #15354).
        reportHandledError(
            new Error(`Brain Worker failed: ${reason}`),
            "brain-worker"
        );
        // The worker script itself may be what a release took away.
        void noteBuildFileFailure();

        const dead = worker;
        worker = null;
        // Terminate AFTER dropping the reference: a throw from `terminate()` must
        // not leave the dead handle installed. `onerror` is detached first so a
        // handle that fires again on its way out cannot re-enter here.
        try {
            if (dead) dead.onerror = null;
            dead?.terminate();
        } catch {
            // A handle that cannot even be terminated is still gone from here.
        }
        failures += 1;
        if (failures >= MAX_BRAIN_WORKER_FAILURES) exhausted = true;

        const inFlight = [...pending.values()];
        pending.clear();
        // A calibration the dead Worker held has no reading.
        dropCalibrations();
        // Nor a question: its consult goes on without the Playbook.
        dropQuestions();

        // Who reports the failure? An in-flight consult settling as `worker-error`
        // already carries it to the driver's breadcrumb ring. The two cases where
        // nobody would are exactly where the failure used to vanish: the warm-up
        // spawn (no consult pending at all) and the exhausting failure (whose
        // consults now report the INLINE outcome instead). Record it here for
        // those, so it reaches a bug report either way (issue #3040).
        if (exhausted || inFlight.length === 0) {
            recordWorkerFailure(
                exhausted
                    ? `${reason} — out of respawns, falling back to the in-thread search`
                    : reason
            );
        }

        for (const entry of inFlight) {
            if (exhausted) {
                entry.resolve(
                    runInline({
                        ...entry.request,
                        budget: clampToFallback(
                            entry.request.budget ?? DEFAULT_BUDGET
                        ),
                    })
                );
            } else {
                entry.resolve({
                    move: null,
                    trace: null,
                    outcome: "worker-error",
                    via: "worker",
                    message: reason,
                });
            }
        }
    }

    function prime(entries: readonly DefinitionManifestEntry[]): void {
        const fresh = entries.filter((e) => !primed.has(e.definitionId));
        if (fresh.length === 0) return;
        const running = worker;
        for (const entry of fresh) primed.set(entry.definitionId, entry);
        // A Worker spawned by this call is handed every primed entry at birth.
        const w = getWorker();
        if (w && w === running) postPrime(w, fresh);
    }

    /** Ask the Playbook for a consult about to be posted (ADR 0187 Decision
     *  3, issue #11341): the Worker computes the question, `asker` takes it to
     *  the server. `null` — nothing asked — without a running Worker (the
     *  in-thread path never asks), while the deployment says it has no
     *  service, or when the Worker had no question. */
    function askFor(
        w: Worker,
        message: Omit<BrainPlaybookQuestion, "kind" | "id">,
        asker: PlaybookAsker
    ): Promise<PlaybookReply | null> {
        let asked: number | null = null;
        const question = () =>
            new Promise<PlaybookQuestionAsked | null>((resolve) => {
                const id = nextId++;
                asked = id;
                questions.set(id, resolve);
                try {
                    const request: BrainPlaybookQuestion = {
                        kind: "playbook-question",
                        id,
                        ...message,
                    };
                    w.postMessage(request);
                } catch (cause: unknown) {
                    reportHandledError(cause, "brain-post");
                    if (questions.delete(id)) resolve(null);
                }
            });
        return askPlaybook(question, asker, () => Date.now()).then((reply) => {
            // A question the deadline gave up on is not waited for any more:
            // a Worker that never answers it must not hold its resolver.
            if (asked !== null) questions.delete(asked);
            if (reply && !reply.answered && reply.absence === "unconfigured") {
                unconfiguredUntil =
                    Date.now() + PLAYBOOK_UNCONFIGURED_BACKOFF_MS;
            }
            return reply;
        });
    }

    /** Ask the Playbook a question no consult follows (the opening hand,
     *  issue #12022): `null` without a running Worker or while the
     *  deployment says it has no service, as for a consult. */
    function ask(
        message: Omit<BrainPlaybookQuestion, "kind" | "id">,
        asker: PlaybookAsker
    ): Promise<PlaybookReply | null> {
        const w = Date.now() >= unconfiguredUntil ? getWorker() : null;
        return w ? askFor(w, message, asker) : Promise.resolve(null);
    }

    async function consult(
        state: PublicGameState,
        botId: string,
        budget: SearchBudget = DEFAULT_BUDGET,
        deckKnowledge?: DeckKnowledgeBySeat,
        repetition?: RepetitionHistory,
        reuse?: ConsultReuse,
        asker?: PlaybookAsker
    ): Promise<BrainResult> {
        const w = asker && Date.now() >= unconfiguredUntil ? getWorker() : null;
        if (!w || !asker) {
            return consultNow(
                state,
                botId,
                budget,
                deckKnowledge,
                repetition,
                reuse
            );
        }
        const asked = generation;
        const reply = await askFor(
            w,
            { state, botId, deckKnowledge, repetition },
            asker
        );
        // Issue #10006 — the game was left or swapped while the Playbook was
        // asked: no search for a game nobody drives.
        if (asked !== generation) {
            return {
                move: null,
                trace: null,
                outcome: "worker-error",
                via: "worker",
                message: "Brain disposed — the game was left or swapped",
                disposed: true,
            };
        }
        return consultNow(
            state,
            botId,
            reply ? budgetAfterPlaybook(budget, reply.ms) : budget,
            deckKnowledge,
            repetition,
            reuse,
            reply ?? undefined
        );
    }

    function consultNow(
        state: PublicGameState,
        botId: string,
        budget: SearchBudget = DEFAULT_BUDGET,
        deckKnowledge?: DeckKnowledgeBySeat,
        repetition?: RepetitionHistory,
        reuse?: ConsultReuse,
        playbook?: PlaybookReply
    ): Promise<BrainResult> {
        const w = getWorker();
        if (!w) {
            // No Worker: the SAME handler, on this thread. It reports a throw as
            // `error` rather than propagating, so the inline path and the Worker
            // path fail identically. Two ways to get here, and they differ only in
            // the budget — a native non-Worker environment (SSR, tests) keeps the
            // caller's, while the issue #3040 FALLBACK clamps it, because there it
            // is the game's UI thread paying for the search.
            const id = nextId++;
            return Promise.resolve(
                runInline({
                    id,
                    state,
                    botId,
                    budget: exhausted ? clampToFallback(budget) : budget,
                    deckKnowledge,
                    repetition,
                })
            );
        }

        const id = nextId++;
        const request: BrainRequest = {
            id,
            state,
            botId,
            budget,
            deckKnowledge,
            repetition,
            // Issue #10470 — the Worker keeps its tree between consults; the
            // inline path above has no keeper and searches fresh.
            ...(reuse ? { reuse } : {}),
            // Issue #11341 — the Playbook's reply, read by the search.
            ...(playbook ? { playbook } : {}),
        };
        pondering = reuse
            ? { gameId: reuse.gameId, botId, deckKnowledge }
            : null;
        return new Promise<BrainResult>((resolve) => {
            // A consult ALWAYS settles (issue #2284) — see
            // `BRAIN_CONSULT_TIMEOUT_MS`. A reply that arrives afterwards finds no
            // pending entry and is dropped.
            // Issue #11341 — from the CONSULT's start: the time the Playbook
            // question took is already spent, so a consult that asked never
            // settles later than one that did not.
            const armedAt = Date.now();
            const timer = setTimeout(
                () => {
                    if (!pending.delete(id)) return;
                    // A timer this late did not time a search: the device
                    // slept, and the Worker with it.
                    if (
                        Date.now() - armedAt <=
                        BRAIN_CONSULT_TIMEOUT_MS * SUSPENDED_FACTOR
                    ) {
                        reportHandledError(
                            new Error("Brain consult timed out"),
                            "brain-timeout"
                        );
                    }
                    resolve({
                        move: null,
                        trace: null,
                        outcome: "timeout",
                        via: "worker",
                    });
                },
                Math.max(
                    0,
                    BRAIN_CONSULT_TIMEOUT_MS - Math.ceil(playbook?.ms ?? 0)
                )
            );
            pending.set(id, {
                request,
                resolve: (result) => {
                    clearTimeout(timer);
                    resolve(result);
                },
            });
            w.postMessage(request);
        });
    }

    /** Settle every Playbook question in flight with none. */
    function dropQuestions(): void {
        const waiting = [...questions.values()];
        questions.clear();
        for (const settle of waiting) settle(null);
    }

    /** Settle every calibration in flight with no reading. */
    function dropCalibrations(): void {
        const waiting = [...calibrations.values()];
        calibrations.clear();
        for (const settle of waiting) settle(null);
    }

    /** Ask the Worker to time the calibration search (issue #10451); its
     *  reading in milliseconds per unit, or `null`.
     *
     *  Only a Worker that is already running is asked: a calibration never
     *  spawns one, and there is no in-thread calibration — on this thread it
     *  would time the UI, not the Brain, and drop a frame doing it. Always
     *  settles: a Worker that never answers, dies or is disposed is no
     *  reading. Never throws. */
    function calibrate(): Promise<CalibrationReading | null> {
        const w = worker;
        if (!w || exhausted) return Promise.resolve(null);
        const id = nextId++;
        return new Promise<CalibrationReading | null>((resolve) => {
            const timer = setTimeout(() => {
                if (calibrations.delete(id)) resolve(null);
            }, BRAIN_CALIBRATION_TIMEOUT_MS);
            calibrations.set(id, (reading) => {
                clearTimeout(timer);
                resolve(reading);
            });
            try {
                const request: BrainCalibrate = { kind: "calibrate", id };
                w.postMessage(request);
            } catch (cause: unknown) {
                reportHandledError(cause, "brain-post");
                if (calibrations.delete(id)) {
                    clearTimeout(timer);
                    resolve(null);
                }
            }
        });
    }

    /** Post a ponder of the human's decision `state` (issue #10472): the
     *  Bot's own projection there, and the decisions since the last consult.
     *  Only to a Worker already running, after a consult of the same game
     *  reached it: pondering never spawns a Worker, never runs in-thread (it
     *  would spend the UI's frames on the Bot's idle time), and grows only
     *  the tree a consult kept. Whether it was posted. Never throws. */
    function ponder(
        state: PublicGameState,
        gameId: string,
        steps: ConsultPathStep[],
        mobile: boolean
    ): boolean {
        const w = worker;
        if (!w || exhausted || !pondering || pondering.gameId !== gameId) {
            return false;
        }
        const message: BrainPonder = {
            kind: "ponder",
            state,
            botId: pondering.botId,
            ...(pondering.deckKnowledge
                ? { deckKnowledge: pondering.deckKnowledge }
                : {}),
            reuse: { gameId, steps },
            mobile,
        };
        try {
            w.postMessage(message);
            return true;
        } catch (cause: unknown) {
            reportHandledError(cause, "brain-post");
            return false;
        }
    }

    /** End the ponder under way (a hidden page). Never throws. */
    function stopPondering(): void {
        const w = worker;
        if (!w) return;
        try {
            const message: BrainPonderStop = { kind: "ponder-stop" };
            w.postMessage(message);
        } catch {
            // Nothing to stop on a channel that cannot carry a message.
        }
    }

    function dispose(): void {
        pondering = null;
        if (worker) {
            worker.onerror = null;
            worker.terminate();
            worker = null;
        }
        // SETTLE what was in flight, do not just forget it. `pending.clear()` alone
        // leaves the consult's own timeout unable to fire (`pending.delete(id)`
        // returns false), so its promise never settles at all — and this file's
        // standing invariant is that a consult ALWAYS settles (issue #2284). That
        // was unreachable while `disposeBrain` had no caller in the app; wiring it
        // to the driver's effect cleanup makes a dispose DURING a live consult an
        // ordinary event (a rematch swaps the game on the same hook instance), and
        // a promise that never settles there is a latch on the driver's in-flight
        // guard and a stray mutation aimed at the game the player just left.
        const inFlight = [...pending.values()];
        pending.clear();
        dropCalibrations();
        generation += 1;
        unconfiguredUntil = 0;
        dropQuestions();
        for (const entry of inFlight) {
            entry.resolve({
                move: null,
                trace: null,
                outcome: "worker-error",
                via: "worker",
                message: "Brain disposed — the game was left or swapped",
                disposed: true,
            });
        }
        failures = 0;
        exhausted = false;
        primed.clear();
    }

    return {
        warm: () => void getWorker(),
        prime,
        consult: (...args) => whileBusy(() => consult(...args)),
        calibrate,
        ask,
        ponder,
        stopPondering,
        busy: () => consulting > 0,
        onBusyChange: (listener) => {
            busyListeners.add(listener);
            return () => void busyListeners.delete(listener);
        },
        dispose,
    };
}

/** Write a Worker failure into the decision ring a bug report carries.
 *
 *  It has no owed-input window, no phase and no seq — the warm-up spawn fails
 *  before the game is resting on the bot at all — and the record is left
 *  honestly incomplete rather than padded with a plausible-looking default: a
 *  breadcrumb whose `seq` names a version the failure never saw cannot be lined
 *  up against the board snapshot beside it, which is the whole job of those
 *  fields (`trace-store.ts`). */
function recordWorkerFailure(message: string): void {
    try {
        recordAiDecision({ outcome: "worker-error", via: "worker", message });
    } catch {
        // An unrecordable breadcrumb is a lost diagnostic, never a lost move: a
        // throwing store subscriber must not escape `onerror` and take the
        // recovery above with it.
    }
}

/** The failure text for a Worker `error` event, and the one place that tells a
 *  script that never LOADED from one that crashed at RUNTIME (issue #3040).
 *
 *  A runtime crash arrives as an `ErrorEvent`: `message` is set, and
 *  `filename`/`lineno`/`colno` usually are too — the position, which the old
 *  one-line reason dropped on the floor. A script-load failure arrives as a
 *  plain `Event` with no `message` property at all, and used to be reported as
 *  the literal string `"worker error"`, which names nothing. */
function describeWorkerFailure(e: unknown): string {
    const ev = (typeof e === "object" && e !== null ? e : {}) as {
        message?: unknown;
        filename?: unknown;
        lineno?: unknown;
        colno?: unknown;
    };
    const at =
        typeof ev.filename === "string" && ev.filename
            ? ` (${ev.filename}${
                  typeof ev.lineno === "number" ? `:${ev.lineno}` : ""
              }${typeof ev.colno === "number" ? `:${ev.colno}` : ""})`
            : "";
    const message =
        ev.message === undefined || ev.message === null
            ? ""
            : String(ev.message);
    return message
        ? `${message}${at}`
        : `${WORKER_SCRIPT_LOAD_FAILURE}: ${BRAIN_WORKER_SCRIPT}${at}`;
}

/** Run one consult on THIS thread — the same handler the Worker runs, so the
 *  two paths fail identically (a throw comes back as `search-error`, never
 *  propagates). Used both where `Worker` is undefined (SSR, tests) and as the
 *  fallback once the Worker is out of respawns. */
function runInline(request: BrainRequest): BrainResult {
    return fromResponse(handleBrainRequest(request), "inline");
}

/** Clamp a requested budget down to {@link BRAIN_FALLBACK_BUDGET} for the
 *  in-thread fallback: a ceiling, per field, so a caller already asking for
 *  less keeps its own smaller numbers.
 *
 *  Built field by field rather than by spreading `requested`, because
 *  `SearchBudget` has two more fields and both would defeat the ceiling: a
 *  `minIterations` above the clamp overrides it outright (the early-stop floor,
 *  issue #2685 — unset is what the settle rule wants anyway), and an injected
 *  `now` is a deterministic test clock that has no business on a real UI
 *  thread. A ceiling that a spread can carry past is not a ceiling. */
function clampToFallback(requested: SearchBudget): SearchBudget {
    return {
        iterations: Math.min(
            requested.iterations ?? BRAIN_FALLBACK_BUDGET.iterations!,
            BRAIN_FALLBACK_BUDGET.iterations!
        ),
        timeMs: Math.min(
            requested.timeMs ?? BRAIN_FALLBACK_BUDGET.timeMs!,
            BRAIN_FALLBACK_BUDGET.timeMs!
        ),
    };
}

function postPrime(
    target: Worker,
    entries: readonly DefinitionManifestEntry[]
): void {
    const message: BrainPrime = { kind: "prime", entries };
    target.postMessage(message);
}

/** Classify a Brain response into the result the driver records. The search
 *  itself never distinguishes "chose nothing" from "failed" — the response's
 *  `error` field does, and it is the whole point of the breadcrumb. */
function fromResponse(
    res: BrainResponse,
    via: "worker" | "inline"
): BrainResult {
    if (res.error) {
        // A throw inside the Worker (or the in-thread fallback) reaches the page
        // only as this structured answer, so it is reported here (issue #15354).
        if (!res.error.reported) {
            reportHandledError(
                Object.assign(new Error(res.error.message), {
                    name: res.error.name,
                }),
                "brain-search"
            );
        }
        return {
            move: null,
            trace: null,
            outcome: "search-error",
            via,
            message: res.error.message,
        };
    }
    return {
        move: res.move,
        trace: res.trace,
        outcome: res.move ? "move" : "no-move",
        via,
        ...(res.repetition ? { repetition: res.repetition } : {}),
    };
}

/** The Bot's Brain. */
const botBrain = createBrainChannel();

/**
 * Spawn the Worker now, so its own catalogue hydration is NOT charged to the
 * first consult (issue #3053).
 *
 * Since ADR 0113 §3 the Worker fetches the card catalogue in its own module
 * graph before it answers anything. `getWorker()` is lazy and was first
 * called from inside `consultBrain`, which put that fetch inside
 * {@link BRAIN_CONSULT_TIMEOUT_MS} together with the hardest search budget
 * — a cold HTTP cache would spend the first consult on the
 * download and settle it as `outcome: "timeout"`, i.e. the bot passing its
 * first window, while the constant's own comment still claimed it sat
 * "comfortably ABOVE the hardest search budget".
 *
 * Called on mount by `useVsAiDriver` whenever there is a bot seat, so the
 * Worker's script load overlaps the game's own setup; {@link primeBrain} then
 * hands it the shards to install. The Worker is a chunk of the page's build,
 * so both hit the browser cache the main thread already filled from the same
 * `immutable` URLs. Idempotent; safe where `Worker` is undefined.
 *
 * It is also the FIRST of the game's {@link MAX_BRAIN_WORKER_FAILURES}: a script
 * that cannot load fails here, with no consult pending, which is why that
 * failure has to be recorded rather than resolved.
 */
export function warmBrain(): void {
    botBrain.warm();
}

/**
 * Hand the Worker its Manifest (issue #5617): the bot seat's Definition
 * Manifest entries (both maindecks, both companions, its sideboard). The
 * Worker installs those shards ahead of the consults that need
 * them, so the first consult does not pay for them inside
 * {@link BRAIN_CONSULT_TIMEOUT_MS}; a consult still installs whatever its own
 * state names before it searches. Only entries not yet posted travel;
 * idempotent; a no-op where there is no Worker (the in-thread path reads the
 * page's catalogue, which holds its Manifest already).
 */
export function primeBrain(entries: readonly DefinitionManifestEntry[]): void {
    botBrain.prime(entries);
}

/** Ask the Brain to choose a move for `botId` from its projected `state`. The
 *  optional `budget` scales the search by the chosen difficulty (issue #114);
 *  omitted, it falls back to the default preset. `deckKnowledge` names which
 *  seats (if any) the search may know the real deck contents of (issue #2788);
 *  omitted, every seat is blind. `reuse` (ADR 0185) names the game and
 *  the decisions played since the last consult, so the Worker continues from
 *  the tree it kept; omitted, it searches fresh and keeps nothing.
 *  `playbook` (ADR 0187 Decision 3) asks the server for the
 *  Playbook's proposal before the search, within `PLAYBOOK_ASK_TIMEOUT_MS`
 *  and out of the search's own budget; omitted, nothing is asked. */
export function consultBrain(
    state: PublicGameState,
    botId: string,
    budget: SearchBudget = DEFAULT_BUDGET,
    deckKnowledge?: DeckKnowledgeBySeat,
    repetition?: RepetitionHistory,
    reuse?: ConsultReuse,
    playbook?: PlaybookAsker
): Promise<BrainResult> {
    return botBrain.consult(
        state,
        botId,
        budget,
        deckKnowledge,
        repetition,
        reuse,
        playbook
    );
}

/** Put a window no search answers to the Playbook (issue #12022 — the
 *  opening hand): the Worker computes the question, `asker` takes it to the
 *  server, within `PLAYBOOK_ASK_TIMEOUT_MS`. `null` when nothing was asked. */
export function askBrainPlaybook(
    state: PublicGameState,
    botId: string,
    deckKnowledge: DeckKnowledgeBySeat | undefined,
    asker: PlaybookAsker
): Promise<PlaybookReply | null> {
    return botBrain.ask({ state, botId, deckKnowledge }, asker);
}

/** Take a calibration reading in the Bot's Worker (issue #10451): the same
 *  fixed work on the same fixed board, whatever the game's own board is —
 *  what the machine is worth right now, in milliseconds per unit of that
 *  work, beside how many units stand behind the number. `null` when there is no
 *  running Worker to ask or it gave no reading. It queues behind a consult in
 *  flight and ahead of one posted after it, which then waits for at most the
 *  reading's budget plus one of its units (`convex/gre/ai/calibration.ts`).
 *  Never rejects. */
export function calibrateBrain(): Promise<CalibrationReading | null> {
    return botBrain.calibrate();
}

/** Ponder the human's decision (issue #10472, ADR 0185 Amendment I): the
 *  Worker grows the tree the last consult kept while the human decides, in
 *  time slices, until the next consult, a hidden page or the node cap.
 *  `state` is the BOT's projection of the human's decision point; `steps`
 *  the decisions since the last consult. A no-op (false) without a running
 *  Worker or a consult of this game to grow from. */
export function ponderBrain(
    state: PublicGameState,
    gameId: string,
    steps: ConsultPathStep[],
    mobile: boolean
): boolean {
    return botBrain.ponder(state, gameId, steps, mobile);
}

/** Stop pondering (the page was hidden). Never throws. */
export function stopPonderingBrain(): void {
    botBrain.stopPondering();
}

/** Whether the Bot is searching: a consult was asked for and has not settled.
 *  Pondering and calibration do not raise it. A consult that TIMED OUT lowers
 *  it while its search may still be running in the Worker for a moment. */
export function isBrainBusy(): boolean {
    return botBrain.busy();
}

/** Be told each time {@link isBrainBusy} changes: `true` before a consult's
 *  search starts, `false` once the last one in flight settled. Returns the
 *  unsubscribe. Survives {@link disposeBrain}, which settles what was in
 *  flight and so lowers the signal. */
export function onBrainBusyChange(
    listener: (busy: boolean) => void
): () => void {
    return botBrain.onBusyChange(listener);
}

/** Tear the Brain down (e.g. on leaving a game). Tests may call this too.
 *
 *  Also resets the respawn budget, which is what makes
 *  {@link MAX_BRAIN_WORKER_FAILURES} a per-GAME cap rather than a per-tab one: a
 *  game that exhausted its Worker must not hand the next game in the same tab
 *  an already-dead Brain. */
export function disposeBrain(): void {
    botBrain.dispose();
}
