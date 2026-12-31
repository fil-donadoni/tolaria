// Thin Web Worker shell for the AI Bot's Brain (ADR 0000, issues #109–#112).
//
// The thinking runs off the UI thread so the app stays interactive while the
// bot decides. This shell holds NO judgement of its own and NO logic worth
// testing: it hands the message to `handleBrainRequest` (`brain-request.ts`)
// and posts the answer back. Everything else — the search, the seed, the
// failure path — lives in that pure module, which is why this file can stay
// short and untested.
//
// The ONE thing it owns is RESIDENCY ORDER (ADR 0113 §3 and Amendment VII,
// issues #3053, #5617). A Worker gets its own module graph, so it has its own
// registry and its own catalogue — but not its own download: it is a chunk of
// the page's build (`scripts/lib/vite-brain-worker-chunk.ts`), so the shards
// it installs are the URLs the page already fetched. It installs only the
// definitions it may reason about (`./brain-residency`): the Manifest the
// driver primes it with (its own decklist, plus the human's at a knowing level), and
// whatever a request's state names. `handleBrainRequest` reads
// `getDefinition`/`tryGetDefinition` SYNCHRONOUSLY, so answering before those
// are resident would be a bot deciding against a half-empty catalogue — which
// `.claude/rules/bot-development.md` treats as unshipped, not as a slow
// start. Requests are therefore chained one at a time, each behind its own
// residency, which also keeps them in FIFO order (an `async` handler would let
// a later short request overtake an earlier one).
//
// A CALIBRATION (`./brain-calibration`, issue #10451) rides the same chain: the
// page asks the Worker to time a fixed search on a fixed board that names no
// catalogue card, so it needs nothing resident and decides nothing. Chained,
// it never overlaps a search, and a request posted after it waits for it.
//
// It also owns the KEPT TREE (ADR 0185): the tree the last
// search grew, held here between consults so the next one continues from the
// subtree the game moved into. `handleBrainRequest` decides whether it can;
// this shell only holds it, and names the catalogue it was grown against —
// the residency version of this graph, so a definition installed since drops
// it. A respawned Worker starts with none.
//
// And it hosts PONDERING (ADR 0185 Amendment I): while the
// human decides, the page posts a `ponder` and the Worker grows the kept
// tree in time slices (`./brain-ponder`). Every message but a prime ends the
// ponder BEFORE it is handled, so a consult waits at most for the slice that
// was running when it arrived; `ponder-stop` (a hidden page) ends it too.
// A ponder is chained behind residency like a request — its state names
// cards the search reads — but its slices run off the chain, so nothing
// posted after it ever waits for it.
//
// A residency FAILURE must not silently swallow the queue either: every
// request it blocks gets a real `error` response, the same shape #2470 added
// for a search that throws. A bot that answers "no move" forever is
// indistinguishable from a bot that chose to pass (issue #2450).

/// <reference lib="webworker" />
import { handleBrainRequest } from "./brain-request";
import {
    reportFromWorker,
    reportWorkerRejections,
} from "../diagnostics/worker-errors";
import { ABSENT_PLAYBOOK } from "@convex/gre/ai/playbook/consult";
import { setSearchVariant } from "@convex/gre/ai/searchVariant";
import { PLAYBOOK_TRIAL } from "./playbook-trial";
import {
    handlePlaybookQuestion,
    isBrainPlaybookQuestion,
    type BrainPlaybookQuestionReply,
} from "@convex/gre/ai/playbook/question";
import type { BrainRequest, BrainResponse, TreeKeeper } from "./brain-request";
import {
    handleCalibration,
    isBrainCalibrate,
    type BrainCalibration,
} from "./brain-calibration";
import {
    isBrainPrime,
    requestDefinitionIds,
    type BrainWorkerMessage,
} from "./brain-residency";
import { installShards, residencyVersion } from "../catalogue/definitionShards";
import { isBrainPonder, isBrainPonderStop } from "@convex/gre/ai/ponder";
import { createPonderer, PONDER_SLICE_MS } from "./brain-ponder";
import {
    hintedShardKeys,
    makeResident,
    type ShardHints,
} from "../catalogue/residentFor";
// Binds `convex/formats.ts`'s late-bound deck resolver in this graph too, as
// the whole-catalogue hydration this module used to import did.
import "../catalogueArtifact";

export type { BrainRequest, BrainResponse } from "./brain-request";

reportWorkerRejections();

// Issue #14996 — a local trial of the Playbook, development builds only.
if (PLAYBOOK_TRIAL) {
    setSearchVariant(PLAYBOOK_TRIAL);
    console.log(`[AI] Playbook trial: ${PLAYBOOK_TRIAL.name}`);
}

const post = (
    response: BrainResponse | BrainCalibration | BrainPlaybookQuestionReply
) => (self as DedicatedWorkerGlobalScope).postMessage(response);

/** The Set codes of every Manifest entry this worker was primed with. */
const hints: ShardHints = new Map();

/** The tree the last search grew, for the next consult (issue #10470). */
const keeper: TreeKeeper = {
    kept: null,
    catalogue: () => String(residencyVersion()),
};

/** Pondering, on the keeper's tree (issue #10472). */
const ponderer = createPonderer({
    keeper,
    defer: (task) => setTimeout(task, 0),
    now: () => performance.now(),
    slice: { ms: PONDER_SLICE_MS },
});

/** Bumped by every message but a prime: a ponder waiting on residency
 *  starts only if nothing was posted after it (issue #10472). */
let messageEpoch = 0;

/** Requests, one at a time, in arrival order. */
let chain: Promise<void> = Promise.resolve();

function serve(request: BrainRequest): void {
    // ADR 0187 Decision 3 (issue #11341) — the remote Playbook's reply, when
    // the page asked one, rides on the request (`request.playbook`) and the
    // handler reads it; without one the Brain plays as it does today.
    const response = handleBrainRequest(
        request,
        undefined,
        keeper,
        ABSENT_PLAYBOOK
    );
    // Free console.log: readable from DevTools (select the worker context, or
    // it surfaces in the main console). The structured trace also goes to the
    // Debug panel via the response below.
    if (response.trace) console.log("[AI] decision", response.trace);
    if (response.error) console.error("[AI] search failed", response.error);
    post(response);
}

function toBrainError(cause: unknown): { name: string; message: string } {
    return cause instanceof Error
        ? { name: cause.name, message: cause.message }
        : { name: "Error", message: String(cause) };
}

/** How long a failed install is left failed before another request pays for
 *  a fresh attempt. The driver re-consults on every state change, so an
 *  un-cooled retry turns a deploy window into one fetch round per consult;
 *  the caller still gets a named error immediately either way. */
const REARM_COOLDOWN_MS = 5_000;
let lastFailure: { at: number; cause: unknown } | null = null;

/** Every shard `request` needs resident — or the failure of the last attempt,
 *  while it is cooling down. */
function resident(
    request: Pick<BrainRequest, "state" | "deckKnowledge">
): Promise<void> {
    if (lastFailure && Date.now() - lastFailure.at < REARM_COOLDOWN_MS) {
        return Promise.reject(lastFailure.cause);
    }
    return makeResident(requestDefinitionIds(request), hints).then(
        () => {
            lastFailure = null;
        },
        (cause: unknown) => {
            lastFailure = { at: Date.now(), cause };
            throw cause;
        }
    );
}

function failResidency(id: number, cause: unknown): void {
    const error = toBrainError(cause);
    console.error("[AI] definition shards failed to install", error);
    reportFromWorker(cause, "brain-residency");
    post({ id, move: null, trace: null, error: { ...error, reported: true } });
}

self.onmessage = (e: MessageEvent<BrainWorkerMessage>) => {
    const message = e.data;
    if (isBrainPrime(message)) {
        // Not chained: the install overlaps whatever is in flight, and a
        // request that needs these shards joins the same in-flight load
        // (the loader memoises it). Both then fail on one cause, which is
        // reported once.
        installShards(hintedShardKeys(message.entries, hints)).catch(
            (cause: unknown) => {
                console.warn("[AI] manifest prime failed", toBrainError(cause));
                reportFromWorker(cause, "brain-prime");
            }
        );
        return;
    }
    // Issue #10472 — whatever the page says now, the ponder under way ends
    // first: a consult must not wait behind it.
    // A message also cancels a ponder still waiting on residency: one that
    // started after a `ponder-stop` would run on a hidden page.
    const epoch = ++messageEpoch;
    if (isBrainPonderStop(message)) {
        ponderer.stop("hidden");
        return;
    }
    ponderer.stop("message");
    if (isBrainPonder(message)) {
        // Chained behind residency, like a request; its slices run off the
        // chain. A residency failure is no consult's: the ponder is lost.
        chain = chain
            .then(() => resident(message))
            .then(
                () => {
                    if (epoch === messageEpoch) ponderer.start(message);
                },
                (cause: unknown) => {
                    console.warn("[AI] ponder skipped", toBrainError(cause));
                    reportFromWorker(cause, "brain-ponder-residency");
                }
            );
        return;
    }
    if (isBrainCalibrate(message)) {
        // Chained like a request, so it never overlaps a search: it waits
        // for what is in flight, and what is posted after it waits for it.
        // It names no card, so it needs nothing resident. A failure here is
        // no reading; the page's own timeout settles it.
        chain = chain
            .then(() => post(handleCalibration(message)))
            .catch((cause: unknown) => {
                console.warn("[AI] calibration failed", toBrainError(cause));
                reportFromWorker(cause, "brain-calibration");
            });
        return;
    }
    if (isBrainPlaybookQuestion(message)) {
        // Issue #11341 — the Playbook question of the consult the page is
        // about to post: chained behind residency like that consult (it
        // enumerates the same root, which reads definitions), and answered
        // `null` when residency fails — the consult then reports the failure.
        // Never touches the kept tree: the consult that follows owns it.
        chain = chain
            .then(() => resident(message))
            .then(
                () => post(handlePlaybookQuestion(message)),
                () =>
                    post({
                        kind: "playbook-question",
                        id: message.id,
                        question: null,
                    })
            )
            .catch((cause: unknown) => {
                console.warn(
                    "[AI] playbook question failed",
                    toBrainError(cause)
                );
                reportFromWorker(cause, "playbook-question");
            });
        return;
    }
    const request = message;
    chain = chain
        .then(() =>
            resident(request).then(
                () => serve(request),
                (cause: unknown) => failResidency(request.id, cause)
            )
        )
        // TERMINAL, and load-bearing. Without it a throw out of `serve` — in
        // practice `postMessage` raising `DataCloneError` on a value the
        // structured clone refuses — leaves `chain` permanently rejected, and
        // every later `chain.then(...)` never runs: the Worker goes silent for
        // the rest of the session. It also restores what the old synchronous
        // `onmessage` gave for free: a throw there fired the Worker's `error`
        // event, which `brain-client.ts`'s `worker.onerror` turns into
        // `outcome: "worker-error"` for every in-flight consult. An unhandled
        // promise rejection reaches none of that.
        .catch((cause: unknown) => {
            console.error("[AI] worker request failed", cause);
            try {
                post({
                    id: request.id,
                    move: null,
                    trace: null,
                    error: toBrainError(cause),
                });
            } catch {
                // The channel itself is broken — nothing left to say on it.
                // `brain-client.ts`'s consult timeout owns this case.
            }
        });
};
