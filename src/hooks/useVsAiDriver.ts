// Client driver for the vs-AI Bot (ADR 0000, issues #109/#110/#113).
//
// Watches the game FROM THE BOT'S OWN VIEWPOINT (a `getPublicState` query keyed
// to the bot seat, so the bot's hand is visible and the human's stays hidden —
// criterion 5), and whenever the bot owes an action it consults the Brain (in a
// Web Worker) for a chosen move and replays it through existing mutations.
// Mirrors the auto-pass controller's shape: a short debounce, an in-flight
// guard, and a per-state-version signature so the same state never drives twice.
// The UI thread is never blocked — enumeration + selection live in the Worker,
// and submission is a normal async mutation sequence.
//
// ── LIVENESS INVARIANT ────────────────────────────────────────
//
// **If the engine's Expected Input names the bot as the player being waited on,
// the game state advances within a bounded time.** The driver owns that
// invariant, because the play bot is client-hosted by design (ADR 0074) and runs
// inside the human's own session.
//
// Three mechanisms uphold it, and none of them is a per-container safety net —
// those were tried nine times, one park at a time, and a new container kept
// appearing:
//
//  1. **Owed-ness is the engine's answer.** `BotView.owedInput` is
//     `computeOwedPlayerIds` + `computeExpectedInput` (ADR 0047) run on the
//     bot's own reconstructed state. The bot no longer derives owed-ness from a
//     parallel walk over the pending* fields, so "the game is waiting on the
//     bot" and "the bot thinks it owes something" are ONE answer that cannot
//     disagree. A window the bot cannot answer returns `unanswered`, not
//     `none` — the distinction that made every past freeze silent.
//  2. **A watchdog escalates rather than waits.** While the Expected Input names
//     the bot and the STATE VERSION HAS NOT CHANGED, `BOT_WATCHDOG_MS`
//     (derived above the consult timeout, itself above the hardest search
//     budget, so a slow think is never
//     mistaken for a hang) later the ladder fires — and fires again, one rung
//     per interval, until the version does change. "The state version changed"
//     is the only honest liveness signal: a dispatch that was *started*, or even
//     a mutation that *resolved*, proves nothing (see the watchdog effect). An
//     `unanswered` / "nothing owed while owed" decision is a DEFECT and
//     escalates immediately instead of burning the interval.
//  3. **Every rung is legal and every rung is loud.** `escalationLadder`
//     (`src/lib/ai/owed-input.ts`) is deterministic, exhaustive over the
//     Expected Input kind union, and made only of declines the CR already
//     defines for that window, routed through existing mutations. Rung 5 is
//     the HAND-OFF (issue #9003): the driver calls `botLiveness.reportStall`,
//     the server force-advances the window and files the fault, and the
//     player sees a transient notice — never a silent no-op, never a click.
//
// A thrown submission no longer latches the loop: the in-flight guard is
// cleared, the state re-read, the submission retried within
// `BOT_SUBMIT_RETRY_LIMIT`, and then the ladder takes over.
//
// A THROW in the decision path itself (issue #8999) — building the view,
// deciding, realising, a runner that throws before it returns its promise —
// never escapes an effect. Uncaught, it reached the router's catch boundary
// and unmounted `<Board>` with the driver inside it: no ladder, no record.
// Every entry runs through ONE guard (`guard`, below) that records a
// `driver-error` breadcrumb and treats the window like an `unanswered` one:
// immediate escalation down the same ladder.
//
// ── Tick-gated subscription (PRD #1776 T3) ─────────────────────
//
// Holding a second full `getPublicState` subscription (3-9 KB) alongside the
// human seat's own meant every write to `gameStates` cost two query
// re-executions, and the bot's copy was discarded on every beat it didn't own.
// The driver instead subscribes to the cheap `getGameTick` row (~150 bytes) and
// only mounts `getPublicState` once `owedPlayerIds` NAMES the bot's own seat.
// The in-flight guard and per-state-version signature key off the TICK's `seq`,
// not the projected state's — and the decision logic below waits for
// `botState.seq` to catch up to `tick.seq` before acting — so a
// `getPublicState` subscription that mounts fresh (returning a momentarily stale
// cached value) across the tick-driven mount/unmount cycle can never drive the
// same tick twice, nor act on a state the tick has already superseded.
//
// `owedPlayerIds` is an ARRAY, not a single id (review finding 1):
// the CR 510.1c/702.22j-k combat-damage-assignment sub-flow folds into a plain
// `{kind:"priority"}` window gated `anyPlayer: true`, where the real actor is
// NOT `priorityPlayerId`, and banding can even split authority so both players
// independently owe a confirmation. The driver MUST gate on membership, never on
// equality with a single id — see `computeOwedPlayerIds`
// (`convex/gre/expectedInput.ts`).
//
// No-tick fail-open (review finding 4): a vs-AI game already in
// progress when this feature deploys has no `gameTicks` row yet — `tick`
// resolves to `null`, not `undefined`. Treat that as "unknown, might owe input"
// and mount the full state rather than staying silent forever.
//
// Responsiveness gate: before paying for a Worker round-trip + the
// bounded-time search, a cheap pure `shouldThink` check decides whether the
// window is worth searching at all. On a trivial priority pass it short-circuits
// to an IMMEDIATE `passPriority` (no Worker, no think beat, no "thinking"
// indicator), so routine passes never stall the game. When it does search, the
// hook exposes `thinking` so the board can show a "thinking" indicator that
// clears the moment the bot acts.

import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useResilientQuery } from "~/hooks/useResilientQuery";
import { useEscalationRecovery } from "~/hooks/useEscalationRecovery";
import { useBotDriverExitReport } from "~/hooks/useBotDriverExitReport";
import { api } from "@convex/_generated/api";
import { publicStateArgs } from "~/lib/public-state-args";
import type { Id } from "@convex/_generated/dataModel";
import {
    actedSeatFor,
    EXPECTED_INPUT_KINDS,
    type ExpectedInputKind,
} from "@convex/gre/expectedInput";
import { shouldThink, budgetFor, knowsOpponent } from "@convex/gre";
import type { GameState, Move, Phase } from "@convex/gre";
import {
    askBrainPlaybook,
    calibrateBrain,
    consultBrain,
    disposeBrain,
    primeBrain,
    warmBrain,
} from "~/lib/ai/brain-client";
import { BRAIN_CONSULT_TIMEOUT_MS } from "~/lib/ai/consult-timeout";
import {
    decisionSpendMs,
    lendForConsult,
    settleConsult,
} from "~/lib/ai/search-bank";
import type { PlaybookAsker } from "~/lib/ai/playbook-ask";
import { PLAYBOOK_TRIAL, playbookTrialWeight } from "~/lib/ai/playbook-trial";
import {
    breakConsultPath,
    noteBotMove,
    takeConsultPath,
} from "~/lib/ai/consult-path";
import { seatKnowledge } from "~/lib/ai/seat-knowledge";
import {
    acquireBotSearchReport,
    boardFacts,
    releaseBotSearchReport,
    telemetryNow,
    type BotSearchRecorder,
} from "~/lib/ai/bot-search-telemetry";
import {
    recordAiDecision,
    recordAiEscalation,
    pushAiTrace,
} from "~/lib/ai/trace-store";
import { forgetStoredAiTraces, keepAiTraces } from "~/lib/ai/trace-persistence";
import type { AiDecisionOutcome } from "~/lib/ai/trace-store";
import { isConsultFailureOutcome } from "@convex/botConsultFailureStore";
import {
    decideBotAction,
    botActionRealisation,
    chooseOwedChoiceAction,
    chooseOwedTargetAction,
    type BotAction,
    type BotView,
} from "~/lib/ai/brain";
import { escalationLadder } from "~/lib/ai/owed-input";
import { buildBotView, botActionToMove } from "~/lib/ai/bot-view";
import { executeMove, type MoveMutations } from "~/lib/ai/executor";
import type { OwedPaymentMutations } from "~/lib/ai/pay-owed-payment";
import type { DeclineMutations } from "~/lib/ai/decline";
import {
    realiseBotAction,
    type DirectMutations,
    type RealisationContext,
} from "~/lib/ai/realise";
import { projectedToGameState } from "~/lib/ai/state-adapter";
import type { RepetitionHistory } from "@convex/gre/ai/repetition";
import { getStoredDifficulty } from "~/lib/session";
import { collectStallDiagnostics } from "~/lib/diagnostics/stall-diagnostics";
import { sequenceDurationMs } from "~/lib/random-reveal-pacing";
import { revealRounds } from "~/lib/random-reveal-flip";

/** A small visible "thinking" beat before the bot acts, so the game does not
 *  feel like it is skipping the opponent's turn instantly. */
const THINK_DELAY_MS = 200;

/** What the watchdog waits past `BRAIN_CONSULT_TIMEOUT_MS` (issue #10115):
 *  `THINK_DELAY_MS` before the consult starts, the settle's re-render, and the
 *  submission the decision dispatches. */
const BOT_WATCHDOG_SETTLE_MARGIN_MS = 1000;

/** How long the game may sit unchanged while the engine's Expected Input names
 *  the bot before the driver escalates (issue #2284). Tuned in this one place.
 *
 *  DERIVED, never a literal (issue #10115): `BRAIN_CONSULT_TIMEOUT_MS` — itself
 *  the longest search a preset may run, its cap plus the most the time bank
 *  lends it (`LONGEST_SEARCH_TIME_MS`), plus the search overrun and Worker
 *  transport margins (`src/lib/ai/consult-timeout.ts`) — plus
 *  {@link BOT_WATCHDOG_SETTLE_MARGIN_MS}. A legitimate think therefore always
 *  settles, and even a wedged consult has timed out and released the in-flight
 *  guard, before the first deadline: a slow think is never mistaken for a
 *  hang, while a real freeze is over in seconds rather than forever
 *  (`useVsAiDriver-liveness.bot.test.ts` asserts the chain against the real
 *  constants, with the ladder's worst hand-off under `BOT_SERVER_DEADLINE_MS`).
 *  A decision that is already KNOWN to be missing does not wait at all — see
 *  `escalateImmediately` below. */
export const BOT_WATCHDOG_MS =
    BRAIN_CONSULT_TIMEOUT_MS + BOT_WATCHDOG_SETTLE_MARGIN_MS;

/** Rungs in the escalation ladder: rung 1 re-decides, rungs 2–4 are
 *  `escalationLadder`'s declines, rung 5 hands off to `reportStall`. */
export const BOT_ESCALATION_RUNGS = 5;

/** The longest a stall can take to reach the client's own hand-off (issue
 *  #10115): one watchdog interval per rung, plus one interval re-armed behind
 *  a consult still in flight when the first deadline fires. The server's
 *  `BOT_SERVER_DEADLINE_MS` must sit well above it, so a live driver always
 *  acts first. */
export const BOT_LADDER_HANDOFF_MS =
    (BOT_ESCALATION_RUNGS + 1) * BOT_WATCHDOG_MS;

/** How many times a thrown bot submission is retried — with the state re-read —
 *  before the driver enters the escalation ladder (issue #2284). A throw used to
 *  latch the loop: it cleared the signature but nothing re-drove the effect,
 *  because a rejected mutation changes no state and therefore produces no new
 *  tick. */
export const BOT_SUBMIT_RETRY_LIMIT = 2;

/** What a guarded decision-path step returns instead of its value when it
 *  threw (issue #8999). A sentinel, not `null`/`undefined`: both are
 *  legitimate step results (`realiseBotAction` returns `null` for "nothing to
 *  submit", which is the `unrealisable` exit, not a fault). */
const DRIVER_FAULT: unique symbol = Symbol("driver-fault");
type DriverFault = typeof DRIVER_FAULT;

/** How many stack frames a `driver-error` breadcrumb keeps — enough to name
 *  the throwing function and its caller; the ring clamps the rest anyway. */
const DRIVER_ERROR_STACK_FRAMES = 4;

/** The text a `driver-error` breadcrumb carries: which decision-path entry
 *  threw, the message, and the head of the stack (issue #8999). */
export function describeDriverError(entry: string, error: unknown): string {
    if (!(error instanceof Error)) return `${entry}: ${String(error)}`;
    const frames = (error.stack ?? "")
        .split("\n")
        .filter((line) => line.trim().startsWith("at "))
        .slice(0, DRIVER_ERROR_STACK_FRAMES)
        .map((line) => line.trim());
    return [`${entry}: ${error.message}`, ...frames].join("\n");
}

/** The window kind the tick names, when the bot's own view cannot be built to
 *  say it. The tick stores a plain string, so it is checked against the
 *  engine's union rather than cast — a typo renders as absent, never as a
 *  plausible-looking window. */
function tickExpectedKind(
    tick: { expectedInputKind?: string } | null | undefined
): ExpectedInputKind | undefined {
    const kind = tick?.expectedInputKind;
    return (EXPECTED_INPUT_KINDS as readonly string[]).includes(kind ?? "")
        ? (kind as ExpectedInputKind)
        : undefined;
}

/** What the driver hook reports back to the UI. */
export type VsAiDriverStatus = {
    /** True while the bot is searching for a move (a worthwhile window). Clears
     *  the moment it submits. Trivial immediate passes never set it. */
    thinking: boolean;
    /** Rung 5's last hand-off the server ACTED on (issue #9003): the ladder
     *  ran out, `botLiveness.reportStall` force-advanced the Bot's window and
     *  filed the fault. `id` grows with each one, so the board's transient
     *  notice re-shows for a second skip. `null` until the first. */
    skipped: { id: number } | null;
    /** The driver's OWN subscriptions gave up (issue #3266 review). The board's
     *  error surface cannot cover this: these two queries are private to this
     *  hook, and a parked subscription never un-parks by itself — the bot would
     *  simply stop moving, with nothing on screen saying why. `null` while at
     *  least one retry is still possible. */
    subscriptionError: Error | null;
    /** Re-subscribes both of the driver's game queries. */
    retrySubscription: () => void;
};

export function useVsAiDriver(
    gameId: Id<"games">,
    botId: string | null
): VsAiDriverStatus {
    // This game's Bot search report (issue #9526): every consult's ending is
    // folded in, and it is flushed ONCE — at game over, when the game is left
    // or when the page is hidden, whichever comes first. Acquired and released
    // by the same per-game effect that owns the Brain; the report itself lives
    // in `bot-search-telemetry`, not here, so a remount of this driver on the
    // same game continues it and a rematch starts a fresh one (issue #10022).
    // A consult still in flight at the flush is not in the report.
    const searchReport = useRef<BotSearchRecorder | null>(null);

    // Cheap wake-up signal (issue #1778): mount the fat `getPublicState`
    // subscription only once the tick says the bot's own seat owes input.
    // Gate on MEMBERSHIP in `owedPlayerIds`, not equality with a single id —
    // see the module comment (review finding 1). `tick === null` (a settled
    // query that found no row, as opposed to `undefined` while still
    // loading) fails OPEN — mount the state rather than risk a permanent
    // deadlock on a game that predates this feature (finding 4).
    // Spawn the Brain's Worker as soon as there IS a bot seat, not on the
    // first consult. Since issue #3053 the Worker hydrates the card catalogue
    // over the network before it answers anything, and doing that inside the
    // first `consultBrain` would spend `BRAIN_CONSULT_TIMEOUT_MS` on a
    // download instead of on the search.
    useEffect(() => {
        if (botId) warmBrain();
        const leaveTraces = keepAiTraces(gameId);
        // The report also takes the game's calibration readings (issue
        // #10451) from the Brain's Worker, on its own schedule.
        searchReport.current = botId
            ? acquireBotSearchReport(gameId, calibrateBrain)
            : null;
        // Tear the Brain down when the bot seat goes away (issue #3040). It
        // frees a thread that had no owner otherwise — `disposeBrain` had no
        // caller in the app at all — and, more to the point, it resets the
        // respawn budget: `MAX_BRAIN_WORKER_SPAWNS` is documented as a cap PER
        // GAME, and without a dispose it was silently per TAB, so a game whose
        // Worker died would hand the next game an already-exhausted Brain that
        // never even tried to spawn one.
        return () => {
            disposeBrain();
            // Not a flush: a remount of the same game folds into this report
            // (issue #10022); it goes out once the game is really left.
            if (searchReport.current) {
                releaseBotSearchReport(searchReport.current);
            }
            searchReport.current = null;
            // The trace ring is per-GAME evidence (issue #3404). Left standing
            // across a rematch it shows eight decisions from a match that is
            // over, with nothing on screen to date them — a new failure mode,
            // since the single slot it replaced could only ever carry one
            // stale entry. This effect's deps are `[gameId, botId]`, so it
            // fires on the swap and never mid-game.
            // What a refresh brings back stays stored (issue #15034).
            leaveTraces();
        };
        // `gameId` is in the deps, not just `botId`: Restart Solo / rematch /
        // Switch Game swaps `gameId` on the SAME hook instance (the board is
        // rendered unkeyed — see the `lastGameId` reset below), and in a solo
        // game the bot's seat id is `${userId}-p2` in both games. Keyed on
        // `botId` alone this effect never re-ran across a rematch, so the
        // respawn budget `disposeBrain` resets would never have been reset and
        // the cap would still be per TAB: game 2 would inherit an exhausted
        // Brain and never even try to spawn a Worker.
    }, [gameId, botId]);

    // Resilient (issue #3266): Convex's 1s execution ceiling is a platform
    // limit, so under machine contention even this single indexed row lookup
    // can fail. A raw `useQuery` re-throws that during render and the throw
    // tears down `<Board>` through the router's catch boundary — with the
    // Brain's Worker disposed by the effect cleanup above on the way out.
    // `useResilientQuery` holds the last tick, re-subscribes with backoff, and
    // never throws. One that gives up is reported through `subscriptionError`
    // below: these queries are the driver's own, so nothing the BOARD
    // subscribes to would ever escalate on their behalf, and a parked
    // subscription never un-parks by itself — the bot would just stop moving.
    const tickQuery = useResilientQuery(
        api.gameReads.getGameTick,
        botId ? { gameId } : "skip"
    );
    const tick = tickQuery.data;
    // The game ended on the board: report its searches now rather than when
    // the player eventually leaves the game-over screen (or closes the tab on
    // it, which would lose the report).
    // Keyed on the flag alone, not on the game: after a swap this must not
    // run against the next game's recorder with the previous game's flag.
    const gameOver = !!tick?.gameOver;
    useEffect(() => {
        if (!gameOver) return;
        searchReport.current?.flush();
        forgetStoredAiTraces(gameId);
    }, [gameOver]);
    // The difficulty the Match was STARTED with (issue #6916): a Limited
    // Event's vs-AI Match plays at the event's difficulty, whatever this
    // browser last picked in the lobby. `null` = the Match carries none (lobby
    // Match, legacy row) → the stored lobby choice, read at the search site.
    // `undefined` = still loading: the search WAITS for it, otherwise an
    // event Match's first move could be searched at the wrong strength.
    const matchDifficultyQuery = useResilientQuery(
        api.gameReads.getMatchBotDifficulty,
        botId ? { gameId } : "skip"
    );
    const matchDifficulty = matchDifficultyQuery.data;
    const botOwesInput = !!(
        botId &&
        (tick === null ||
            (tick && !tick.gameOver && tick.owedPlayerIds?.includes(botId)))
    );
    const botStateQuery = useResilientQuery(
        api.game.getPublicState,
        botId && botOwesInput ? publicStateArgs(gameId, botId) : "skip"
    );
    const botState = botStateQuery.data;
    // ADR 0181 — the seat the Bot ANSWERS for in this window: its own, or a
    // player's it controls this turn (CR 724.5); the projection above already
    // follows it (`computeViewerSeat`). `null` = nothing is the Bot's to
    // answer, which includes its OWN seat while another player controls it —
    // a tickless fail-open mount must never play that seat. `botId` stays the
    // Bot's identity (the tick gate, its decklist, its DecisionTrace).
    const seatId =
        botId && botState
            ? actedSeatFor(botState as unknown as GameState, botId)
            : null;
    // The bot's OWN decklist, wired into the search adapter so its simulated
    // library carries real card identities (issue #1509): fetch/tutor subtrees
    // then search the real fetchable cards instead of worthless placeholders.
    // Own-deck content is public knowledge to its owner (only the ORDER is
    // hidden — `determinize` reshuffles it), so reading it here is legitimate;
    // in a vs-AI game both seats belong to the same user regardless.
    // Read as DEFINITION ids (issue #5617): a stored deck entry keeps only its
    // print id, which the client cannot resolve, so the game build resolves
    // the deck and stores it on the seat's manifest row. A point lookup on
    // that row, never re-executed by the `games` patches of a turn.
    const botKnowledge = useResilientQuery(
        api.gameReads.getSeatDeckKnowledge,
        botId ? { gameId, playerId: botId } : "skip"
    ).data;
    // The HUMAN seat's decklist (issue #2790, PRD #2787) — the second entry
    // the #2788 per-seat shape was left room for. Read only once `botState`
    // has resolved the opponent's seat id; both `botId` and this id are the
    // one user's own handles in a vs-AI game (`${userId}-p1`/`-p2`), so the
    // query's ownership gate admits it exactly as it does the bot's own
    // lookup above — no new authorisation surface, and a real 2-player game
    // never mounts this hook at all (it runs no Brain, see the module
    // header).
    //
    // This subscription is UNCONDITIONAL, one extra read per vs-AI game
    // whatever the difficulty, and that is deliberate: the difficulty gate
    // lives at the SEARCH SITE (below, beside `budgetFor`), because
    // `getStoredDifficulty` reads localStorage and localStorage is not a
    // reactive input — a difficulty read during render, whether in a hook
    // argument or inside a `useMemo`, is frozen at whatever the last
    // recomputation saw. So the map has to be READY before the gate is
    // consulted, which means fetching both seats and choosing between them
    // at the moment of use.
    const humanId = botState?.players.find((p) => p.id !== botId)?.id ?? null;
    const humanKnowledge = useResilientQuery(
        api.gameReads.getSeatDeckKnowledge,
        humanId ? { gameId, playerId: humanId } : "skip"
    ).data;

    // A Game built before the deck was stored on its manifest rows answers
    // `null`: its stored entries are read as they are, as before issue #5617.
    const botDeck = useResilientQuery(
        api.gameReads.getSeatDeck,
        botId && botKnowledge === null ? { gameId, playerId: botId } : "skip"
    ).data;
    const humanDeck = useResilientQuery(
        api.gameReads.getSeatDeck,
        humanId && humanKnowledge === null
            ? { gameId, playerId: humanId }
            : "skip"
    ).data;
    const botSeat = useMemo(
        () => seatKnowledge(botKnowledge, botDeck),
        [botKnowledge, botDeck]
    );
    const humanSeat = useMemo(
        () => seatKnowledge(humanKnowledge, humanDeck),
        [humanKnowledge, humanDeck]
    );
    // Per-seat deck knowledge, pre-computed in BOTH shapes so the difficulty gate at the search
    // site is a choice between two ready values rather than a render-time read
    // of mutable storage:
    //
    //   `blind`    — the bot's OWN seat only (unrelated to difficulty: a bot
    //                always knows its own decklist).
    //   `informed` — plus the human seat, which only a knowing level receives
    //                (`knowsOpponent`, `convex/gre/difficulty.ts`).
    //
    // `getSeatDeck`'s ownership gate (`seatBelongsToUser`, `convex/gameLifecycle.ts`)
    // enforces the seat rule server-side regardless of which shape is chosen.
    // Issue #3590 — the bot seat's decision history this turn, carried from one
    // Brain consult to the next (the Worker itself is stateless). Reset with
    // the game or the seat: a history keyed on phase and move ids must never
    // be carried into another game.
    const repetition = useRef<RepetitionHistory | undefined>(undefined);
    useEffect(() => {
        repetition.current = undefined;
    }, [gameId, botId]);

    const deckKnowledge = useMemo(() => {
        // `undefined` when the seat has no decklist (or the caller does not
        // own the seat) — deckKnowledge stays undefined and the search falls
        // back to the placeholder library, exactly as it did before issue
        // #1509.
        if (!botId || !botSeat) return undefined;
        const blind = [{ playerId: botId, cardIds: botSeat.cardIds }];
        if (!humanId || !humanSeat) return { blind, informed: blind };
        return {
            blind,
            informed: [
                ...blind,
                { playerId: humanId, cardIds: humanSeat.cardIds },
            ],
        };
    }, [botSeat, botId, humanSeat, humanId]);
    // The Brain worker's Manifest (issue #5617): the bot seat's Definition
    // Manifest — both maindecks, both companions, the bot's sideboard. Not
    // the deck knowledge, which is what the search may KNOW (the human's
    // deck only at `expert`); this is what it may need RESIDENT — any card
    // either deck can put on the board — and it is what the board's gate
    // already installed (it subscribes every seat the viewer owns, and vs the
    // Bot the viewer owns both), so every shard is a cache hit and no card
    // on the board sends the worker to the compiled index. The same
    // subscription the gate holds; primed as soon as it lands, overlapping
    // the game's setup rather than the first consult, and again on a widen.
    const botManifest = useResilientQuery(
        api.gameReads.getDefinitionManifest,
        botId ? { gameId, playerId: botId } : "skip"
    ).data;
    useEffect(() => {
        if (botManifest) primeBrain(botManifest.entries);
    }, [botManifest]);
    const retryTick = tickQuery.retry;
    const retryBotState = botStateQuery.retry;
    const retryMatchDifficulty = matchDifficultyQuery.retry;
    const retryDriverSubscriptions = useCallback(() => {
        retryTick();
        retryBotState();
        retryMatchDifficulty();
    }, [retryTick, retryBotState, retryMatchDifficulty]);
    const driverSubscriptionError =
        tickQuery.error ?? botStateQuery.error ?? matchDifficultyQuery.error;
    // Issue #10407: an escalated subscription re-tries on its own (slow
    // cadence for a transient one, tab-visible / back-online for any), so a
    // passing overload does not cost the game its Bot until a Reconnect click.
    useEscalationRecovery(driverSubscriptionError, retryDriverSubscriptions);
    const [thinking, setThinking] = useState(false);
    // When the Bot's random-reveal ack window was first seen (issue #5516).
    const revealWait = useRef<{ signature: string; startedAt: number } | null>(
        null
    );
    // Rung 5's hand-offs the server acted on (issue #9003) — what the board's
    // transient "skipped a decision" notice keys on.
    const [skipped, setSkipped] = useState<{ id: number } | null>(null);
    // Bumped whenever an in-flight submission SETTLES without advancing the
    // game (a rejection, or a mock/server that accepted without a new tick).
    // Without it a thrown mutation left the loop permanently quiet: a rejection
    // changes no state, so no new tick arrives to re-run the effects (issue
    // #2284).
    const [settleNonce, setSettleNonce] = useState(0);

    const mutations: MoveMutations = {
        playCard: useMutation(api.game.playCard),
        summonCompanion: useMutation(api.game.summonCompanion),
        // CR 116.2b / 702.37e — the morph turn-face-up special action.
        turnPermanentFaceUp: useMutation(api.game.turnPermanentFaceUp),
        // CR 116.2k / 702.170a — the plot special action.
        plotCard: useMutation(api.game.plotCard),
        unlockHalf: useMutation(api.game.unlockHalf),
        // CR 116.2h / 702.143a — the foretell special action.
        foretellCard: useMutation(api.game.foretellCard),
        suspendCard: useMutation(api.game.suspendCard),
        announceCast: useMutation(api.game.announceCast),
        selectTarget: useMutation(api.game.selectTarget),
        // issue #1779 / PRD #1776 T4 — batched target selection: the bot
        // already knows the whole target set upfront (search picks it before
        // dispatch), so the executor drives this instead of looping
        // `selectTarget`.
        selectTargets: useMutation(api.game.selectTargets),
        confirmTargets: useMutation(api.game.confirmTargets),
        tapForPayment: useMutation(api.game.tapForPayment),
        // CR 608.2g (issue #3569) — the tap-for-mana leg of a paying numeric
        // nomination, which is asked outside any `pendingCast` window.
        tapUntap: useMutation(api.game.tapUntap),
        // CR 605.1a / 605.3c (issue #2420) — funds a NON-tap mana ability
        // (Urza, Lord High Artificer's `tapOtherFilter` leg; Farrelite
        // Priest's pure `cost.mana`) inside a `tapPlan`. Dispatched by
        // `runTapPlan` (executor.ts) instead of `tapForPayment`/
        // `tapForActivationPayment` whenever a plan entry carries `abilityId`.
        activateManaAbility: useMutation(api.game.activateManaAbility),
        activateAbility: useMutation(api.game.activateAbility),
        // CR 113.1b (issue #2903) — a player-level granted ability (Channel).
        activatePlayerAbility: useMutation(api.game.activatePlayerAbility),
        // CR 733.2a / 733.2b — the shortcut proposal and its response.
        proposeShortcut: useMutation(api.game.proposeShortcut),
        respondToShortcut: useMutation(api.game.respondToShortcut),
        tapForActivationPayment: useMutation(api.game.tapForActivationPayment),
        selectSacrifice: useMutation(api.game.selectSacrifice),
        // CR 701.13 / 118.8 (issue #2135) — the cast-side exile additional cost
        // (Soul Exchange). Now Move-realised like the activation pickers below:
        // the pick travels on the `cast-spell` Move (`castCostPicks`), so it
        // belongs in `MoveMutations` and is submitted by `executeMove`.
        selectAdditionalCost: useMutation(api.game.selectAdditionalCost),
        // CR 702.138a escape / 702.34a flashback — the graveyard cast's exile
        // cost. It hangs off `pendingCast` like the pickers below, but it is
        // ALSO Move-realised now: an escape / non-mana-flashback cast carries
        // its picked ids on the Move, so the executor submits them itself
        // instead of waiting for the reactive owed-payment gate to notice the
        // park. The direct handle below stays — it still answers the DELVE
        // offset and any park the executor did not pre-pay.
        selectCastExileCost: useMutation(api.game.selectCastExileCost),
        // CR 702.126a — an Improvise cast's artifact taps, Move-realised: the
        // artifacts travel on the `cast-spell` Move (`improviseArtifactIds`).
        tapArtifactForImprovise: useMutation(api.game.tapArtifactForImprovise),
        // CR 602.1 / 118 — the deferred activation-cost pickers. Unlike the
        // attack-tax / mana-spend pickers below these ARE Move-realised: the
        // picks travel on the `activate-ability` Move (`costPicks`), so they
        // belong in `MoveMutations` and are submitted by `executeMove`.
        selectActivationCost: useMutation(api.game.selectActivationCost),
        selectActivationExileCost: useMutation(
            api.game.selectActivationExileCost
        ),
        selectActivationDiscardCost: useMutation(
            api.game.selectActivationDiscardCost
        ),
        // issue #3475 — the WHOLE declaration in one mutation. The bot fires
        // its combat calls back-to-back, so the per-creature toggles cost one
        // full `gameStates` version (and one subscription invalidation) each
        // for a selection that is provisional until the confirm anyway.
        declareAttackers: useMutation(api.game.declareAttackers),
        confirmAttackers: useMutation(api.game.confirmAttackers),
        declareBlockers: useMutation(api.game.declareBlockers),
        confirmBlockers: useMutation(api.game.confirmBlockers),
        confirmDamage: useMutation(api.game.confirmDamage),
        declareMulligan: useMutation(api.game.declareMulligan),
        submitResolutionChoice: useMutation(api.game.submitResolutionChoice),
        submitMayPay: useMutation(api.game.submitMayPay),
        submitLandEntryChoice: useMutation(api.game.submitLandEntryChoice),
        submitDrawReplacementPay: useMutation(
            api.game.submitDrawReplacementPay
        ),
        submitMiracleReveal: useMutation(api.game.submitMiracleReveal),
        submitReplacementOrder: useMutation(api.game.submitReplacementOrder),
        submitMadnessDecline: useMutation(api.game.submitMadnessDecline),
        submitReboundDecline: useMutation(api.game.submitReboundDecline),
        submitNameCard: useMutation(api.game.submitNameCard),
        submitNumberChoice: useMutation(api.game.submitNumberChoice),
        submitRandomRevealAck: useMutation(api.game.submitRandomRevealAck),
        passPriority: useMutation(api.game.passPriority),
    };

    // CR 508.1c/1g — the parked mana attack tax mutations. Kept OUT of the
    // `MoveMutations` object (they aren't Move-realised) and driven directly,
    // like `confirmDamage`.
    const autoTapForAttackTax = useMutation(api.game.autoTapForAttackTax);
    const cancelAttackTax = useMutation(api.game.cancelAttackTax);
    // CR 601.2g (issue #1446) — the parked generic-spend choice mutation. Kept
    // OUT of `MoveMutations` for the same reason: it isn't Move-realised, it
    // lives outside `pendingChoices[]`, and is driven directly.
    const resolveManaSpendChoice = useMutation(api.game.resolveManaSpendChoice);
    // CR 601.2g / 702.66 (issue #1336) — the parked cast-cost graveyard exile
    // picker (delve's variable offset; the fixed flashback / escape exile
    // costs). Kept OUT of `MoveMutations` for the same reason as the two above:
    // it hangs off `pendingCast`, not `pendingChoices[]`, so it is not
    // Move-realised and is driven directly.
    const selectCastExileCost = useMutation(api.game.selectCastExileCost);
    // CR 702.51 (issue #1338) — the parked Convoke creature picker (Hogaak).
    // Kept OUT of `MoveMutations` for the same reason: it hangs off
    // `pendingCast`, not `pendingChoices[]`, so it is driven directly.
    const selectConvokeCreatures = useMutation(api.game.selectConvokeCreatures);
    const selectRestrictedXSplit = useMutation(api.game.selectRestrictedXSplit);
    const selectAssistPlayer = useMutation(api.game.selectAssistPlayer);
    const finishAssistCasterMana = useMutation(api.game.finishAssistCasterMana);
    const declineGenericSubstitution = useMutation(
        api.game.declineGenericSubstitution
    );
    // ADR 0091 / issue #1209 — the remaining CAST-side payment pickers. Like the
    // three above they hang off `pendingCast`, are not Move-realised, and are
    // driven directly — through the generic `pay-owed-payment` branch rather
    // than a per-park branch of their own. (`selectAdditionalCost` moved into
    // `MoveMutations` above — it is Move-realised now, issue #2135.)
    const selectCastAlternativeHandCost = useMutation(
        api.game.selectCastAlternativeHandCost
    );
    // issue #2284 — the escalation ladder's decline mutations. Every one is the
    // engine's own abort path for a waiting window (CR 608.2b / 601.2h), driven
    // exactly as a human's click would drive it.
    const cancelTarget = useMutation(api.game.cancelTarget);
    const cancelCast = useMutation(api.game.cancelCast);
    const cancelActivation = useMutation(api.game.cancelActivation);

    // ADR 0091 / issue #1209 — the mutation set the generic `pay-owed-payment`
    // branch dispatches into. Assembled from handles already declared above
    // (`MoveMutations` carries the activation-side pickers because those travel
    // on the Move) plus the cast-side ones; the switch that consumes it
    // (`submitOwedPayment`) is exhaustive over the submission union.
    const owedPaymentMutations: OwedPaymentMutations = {
        selectSacrifice: mutations.selectSacrifice,
        selectAdditionalCost: mutations.selectAdditionalCost,
        selectConvokeCreatures,
        selectRestrictedXSplit,
        selectAssistPlayer,
        finishAssistCasterMana,
        selectCastExileCost,
        selectCastAlternativeHandCost,
        selectActivationCost: mutations.selectActivationCost,
        selectActivationExileCost: mutations.selectActivationExileCost,
        selectActivationDiscardCost: mutations.selectActivationDiscardCost,
        declineGenericSubstitution,
        resolveManaSpendChoice,
    };

    const declineMutations: DeclineMutations = {
        cancelTarget,
        confirmBlockers: mutations.confirmBlockers,
        confirmAttackers: mutations.confirmAttackers,
        cancelCast,
        cancelActivation,
        selectSacrifice: mutations.selectSacrifice,
    };

    // CR 510.1c-d (issue #5662) — the bot's combat-damage split, submitted
    // before `confirmDamage`. Driven directly, like `confirmDamage`.
    const setDamageAssignment = useMutation(api.game.setDamageAssignment);
    // Rung 5's hand-off (issue #9003). Reached from `escalate`, which is frozen
    // at the first render, so it is read through a ref synced every commit.
    const reportStall = useMutation(api.botLiveness.reportStall);
    const reportStallRef = useRef(reportStall);
    useEffect(() => {
        reportStallRef.current = reportStall;
    }, [reportStall]);
    // Issue #9502 — a failed Brain consult, reported for the server's record.
    // Reached from inside a consult's promise callback, so read through a ref
    // like `reportStall`.
    const reportConsultFailure = useMutation(
        api.botLiveness.reportConsultFailure
    );
    const reportConsultFailureRef = useRef(reportConsultFailure);
    useEffect(() => {
        reportConsultFailureRef.current = reportConsultFailure;
    }, [reportConsultFailure]);
    // ADR 0187 Decision 3 (issue #11341) — the Playbook question, asked of the
    // server at each real Bot decision (`consultBrain`'s `playbook`). Read
    // through a ref like the reports above: the consult outlives a render.
    const proposePlaybook = useAction(api.playbook.propose);
    const proposePlaybookRef = useRef(proposePlaybook);
    useEffect(() => {
        proposePlaybookRef.current = proposePlaybook;
    }, [proposePlaybook]);
    const askPlaybook = useCallback<PlaybookAsker>(
        (request) =>
            proposePlaybookRef.current({
                position: request.position,
                candidates: request.candidates,
                k: request.k,
                kinds: request.kinds,
            }),
        []
    );
    const directMutations: DirectMutations = {
        setDamageAssignment,
        autoTapForAttackTax,
        cancelAttackTax,
        resolveManaSpendChoice,
        selectCastExileCost,
        selectConvokeCreatures,
        confirmDamage: mutations.confirmDamage,
        passPriority: mutations.passPriority,
    };

    // The state version the driver is looking at — the TICK's seq (issue
    // #1778), falling back to the projection's own when no tick row exists yet.
    // Computed once at render scope because three consumers need the same
    // value: the decision path's dedupe, the watchdog's "have I acted on this
    // state" check, and the derived rung-5 banner.
    const currentSignature =
        botId && botState
            ? `${gameId}:${tick ? tick.seq : botState.seq}`
            : null;

    const inFlight = useRef(false);
    // The latest `botState`, for the breadcrumb writer above — see its header:
    // the escalation ladder reaches `note` through a closure frozen at the
    // first render, where this value does not exist yet. Synced in an effect
    // rather than assigned during render, so the render stays side-effect free;
    // the only reader is a timer-driven path that always runs after the commit.
    const botStateRef = useRef<typeof botState>(undefined);
    useEffect(() => {
        botStateRef.current = botState;
    }, [botState]);
    // The latest tick, for a search that settles long after it was posted.
    const tickRef = useRef<typeof tick>(undefined);
    useEffect(() => {
        tickRef.current = tick;
    }, [tick]);
    const lastSignature = useRef<string | null>(null);
    const lastGameId = useRef<Id<"games"> | null>(null);
    // The player LEAVING the board while the Bot is owed — navigation, a game
    // swap, a closed or hidden tab: the server deadline advances that window
    // either way, and files no Bot fault for a version the player left
    // (`useBotDriverExitReport`) — and the player leaving with their own move
    // in flight, which saves a version where the Bot is (issue #13191). The
    // version is the tick's (`null` before a tick row exists); "already moved
    // on it" is the decision path's own dedupe signature for that version.
    useBotDriverExitReport(
        gameId,
        botId,
        tick ? { seq: tick.seq, botOwed: botOwesInput } : null,
        (seq) => lastSignature.current === `${gameId}:${seq}`
    );
    // issue #2284 — the escalation bookkeeping, all keyed to the state version
    // the driver is stuck on so a state that advances resets everything.
    const escalationSignature = useRef<string | null>(null);
    const escalationAttempt = useRef(0);
    const retrySignature = useRef<string | null>(null);
    const retries = useRef(0);
    // The state version rung 5 already handed off. Without it the ladder's
    // terminal rung re-fires on every render (a settled hand-off is a state
    // change, which re-runs the effect, which re-arms the watchdog): one
    // `reportStall` per state version.
    const stuckSignature = useRef<string | null>(null);
    // The state version a decision-path step THREW on (issue #8999). Read by
    // the normal path (stop re-driving a version that throws — the ladder owns
    // it now) and by the watchdog (escalate immediately, as for `unanswered`).
    const faultSignature = useRef<string | null>(null);
    // The armed watchdog, keyed to the STATE VERSION it is watching (issue
    // #2284, review finding 1). Held in a ref rather than torn down by the
    // effect's cleanup on purpose — see the watchdog effect below.
    // `immediate` says the clock was armed at zero: a fault marked on this
    // version AFTER a full-interval arm re-arms it at zero (issue #8999).
    const watchdog = useRef<{
        signature: string;
        timer: number;
        immediate: boolean;
    } | null>(null);
    const disarmWatchdog = useCallback(() => {
        if (watchdog.current) {
            window.clearTimeout(watchdog.current.timer);
            watchdog.current = null;
        }
    }, []);

    // Everything both effects need, rebuilt per render but stable in content.
    const realisationContext: RealisationContext | null =
        botId && botState
            ? {
                  gameId,
                  botId: seatId ?? botId,
                  botState,
                  mutations,
                  owedPayment: owedPaymentMutations,
                  decline: declineMutations,
                  direct: directMutations,
                  // Issue #12022 — the opening hand is put to the Playbook
                  // before it is submitted; at the shipped weight of 0
                  // nothing is asked (`realiseBotAction`).
                  mulliganPlaybook: {
                      ask: () =>
                          askBrainPlaybook(
                              botState,
                              seatId ?? botId,
                              deckKnowledge?.blind,
                              askPlaybook
                          ),
                      weight: playbookTrialWeight(PLAYBOOK_TRIAL),
                  },
              }
            : null;

    // ── The shared dispatch guard ───────────────────────────────────────────
    //
    // A realisation is ATOMIC (ADR 0091 decision 6, issue #1209): `inFlight`
    // used to be written ONLY by the Worker branch, while every direct-mutation
    // branch merely READ it — so each mutation in a multi-step realisation
    // bumped the state seq, re-fired this reactive effect, and let a second
    // decision interleave into a half-built announcement. Every path now runs
    // through this helper, which holds the guard for the WHOLE sequence.
    //
    // On a THROW it retries within `BOT_SUBMIT_RETRY_LIMIT` (with the state
    // re-read, since the retry goes back through the reactive effect) and then
    // stops re-driving, leaving the window to the watchdog. Before #2284 the
    // catch simply cleared the signature and nothing ever re-drove: a rejected
    // mutation changes no state, so no new tick arrives.
    // ── The decision breadcrumb (issue #2470) ───────────────────────────────
    //
    // One record per decision EXIT, successes included: the diagnosis is the
    // RUN, not the single record. A ring of `move` says the Brain was healthy
    // and the bot meant its passes; a ring of `search-error` / `worker-error` /
    // `timeout` says the Brain never answered and the passes the player saw
    // came from the escalation ladder (issue #2450, which could not be
    // root-caused because nothing distinguished the two).
    //
    // Pure observation, off the authoritative path (ADR 0074) — it can only
    // append to a bounded client-side ring, never change what the bot does.
    // The `try` is what makes that literally true rather than nearly true: a
    // throwing store subscriber would otherwise propagate out of `dispatch`
    // AFTER the in-flight guard is set and BEFORE `run()` installs its
    // `.finally`, wedging the driver on a latch nothing clears. An observation
    // ring must not be able to do that.
    //
    // Reads the state through a REF, not through the render closure: `escalate`
    // is a `useCallback([], …)` and so permanently captures the FIRST render's
    // `dispatch` — and on that render `tick` is still loading, so `botState` is
    // `undefined`. Closing over it directly made every breadcrumb reached
    // through the escalation ladder a silent no-op, which is precisely the
    // "recorded nothing" shape this ring exists to remove (review round 2).
    const note = useCallback(
        (
            outcome: AiDecisionOutcome,
            extra: {
                expectedKind: ExpectedInputKind;
                via?: "worker" | "inline";
                moveKind?: Move["kind"];
                actionKind?: BotAction["kind"];
                message?: string;
            },
            /** The board version this decision was taken ON — REQUIRED, and
             *  every caller states it.
             *
             *  It cannot be read here, because "now" and "when the decision was
             *  taken" are different moments for every async caller: a
             *  `submit-error` fires from a promise rejection, and the consult
             *  verdict from a search that ran for up to a full difficulty
             *  budget. A record whose `seq` names a version the decision never
             *  saw cannot be lined up with the board snapshot beside it, which
             *  is the entire job of these two fields.
             *
             *  It was briefly optional, defaulting to the latest committed
             *  state — and the one caller that omitted it was the CONSULT
             *  verdict, i.e. the record type #2450 exists to produce. An
             *  optional correctness argument is one every future call site gets
             *  to lose; a required parameter is one the compiler wins. */
            at: { phase: Phase; seq: number } | undefined
        ) => {
            const state = at;
            if (!state) return;
            try {
                recordAiDecision({
                    outcome,
                    phase: state.phase,
                    seq: state.seq,
                    ...extra,
                });
            } catch {
                // An unrecordable breadcrumb is a lost diagnostic, never a lost
                // move: a throwing store subscriber must not propagate out of
                // `dispatch` between the in-flight guard and `run()`'s
                // `.finally`, which would wedge the driver on a latch nothing
                // clears.
            }
        },
        // Genuinely stable — after the ref indirection this closes over NOTHING
        // render-scoped, which is what lets `escalate`'s frozen closure reach a
        // LIVE writer. Declared to the linter rather than asserted in a comment:
        // a lint suppression here would have silenced the one warning that
        // names this exact hazard.
        []
    );

    // ── The decision-path guard (issue #8999) ───────────────────────────────
    //
    // ONE helper for every entry that can throw: view building, deciding,
    // realising, the ladder. A throw comes back as `DRIVER_FAULT`, never out of
    // the effect — an effect that throws reaches the router's catch boundary
    // and unmounts `<Board>` with this driver inside it, which is a freeze with
    // no ladder and no record. The fault is recorded as a `driver-error`
    // breadcrumb (which entry, the message, the stack head) before the caller
    // decides what the missing answer means.
    //
    // The version comes from the REF, like `dispatch`'s: every caller is
    // synchronous with its decision, and `escalate` is frozen at the first
    // render, where the closure's `botState` does not exist yet.
    const guard = useCallback(
        <T>(
            entry: string,
            expectedKind: ExpectedInputKind | undefined,
            step: () => T
        ): T | DriverFault => {
            try {
                return step();
            } catch (error) {
                reportHandledError(error, `bot-driver-${entry}`);
                const state = botStateRef.current;
                try {
                    recordAiDecision({
                        outcome: "driver-error",
                        message: describeDriverError(entry, error),
                        ...(expectedKind ? { expectedKind } : {}),
                        ...(state
                            ? { phase: state.phase, seq: state.seq }
                            : {}),
                    });
                } catch {
                    // A lost diagnostic, never a lost guard — see `note`.
                }
                return DRIVER_FAULT;
            }
        },
        []
    );

    // A step threw on this state version: hand it to the watchdog NOW, as an
    // `unanswered` window is (issue #8999). Two callers, two needs:
    //
    //   * from the decision EFFECT's own body, marking the version is enough —
    //     the watchdog effect runs after it in the same commit, reads the mark
    //     and arms at zero (a setState there would be a cascading render);
    //   * from a TIMER or a runner (`escalateFault`), the watchdog may already
    //     have armed its full interval for this version: re-run the effects,
    //     and the watchdog — seeing a fault newer than its arm — re-arms at
    //     zero. It never disarms from here: the clock it would kill is the
    //     only thing left running if that re-render never came.
    const escalateFault = useCallback((signature: string) => {
        faultSignature.current = signature;
        setSettleNonce((n) => n + 1);
    }, []);

    const dispatch = useCallback(
        (
            signature: string,
            run: () => Promise<unknown>,
            // issue #2470 — the breadcrumb this submission is worth. `outcome`
            // is recorded the moment the dispatch actually STARTS (never before
            // the in-flight guard below, or the ring would show answers the bot
            // never submitted — a lie in the "looks healthy" direction); the rest
            // is what to say if the submission is REJECTED.
            //
            // The worker branch omits `outcome`: it records the consult's own
            // verdict from inside the run instead, which is strictly more
            // informative than "a dispatch started".
            meta?: {
                expectedKind: ExpectedInputKind;
                outcome?: AiDecisionOutcome;
                moveKind?: Move["kind"];
                actionKind?: BotAction["kind"];
                /** Issue #10470 — the runner names the move it submits to
                 *  the consult path itself (`noteBotMove`). Any other
                 *  submission is no move the search keys, and breaks it. */
                namesItsMove?: true;
            }
        ) => {
            if (inFlight.current) return;
            inFlight.current = true;
            if (!meta?.namesItsMove) breakConsultPath();
            lastSignature.current = signature;
            // The version this submission is being made against, captured ONCE:
            // the rejection below fires from a promise callback, by which time the
            // committed state may have moved on, and a breadcrumb that cannot be
            // lined up with the board it describes is not evidence.
            const at = botStateRef.current
                ? {
                      phase: botStateRef.current.phase,
                      seq: botStateRef.current.seq,
                  }
                : undefined;
            if (meta?.outcome) {
                note(
                    meta.outcome,
                    {
                        expectedKind: meta.expectedKind,
                        moveKind: meta.moveKind,
                        actionKind: meta.actionKind,
                    },
                    at
                );
            }
            // A runner that throws BEFORE returning its promise (issue #8999)
            // skipped the `.finally` below and left `inFlight` latched for
            // good — every later effect run and every watchdog rung bailed on
            // it. It is a driver fault, not a server rejection: release the
            // guard NOW, and escalate from a microtask — the same turn the
            // `.finally` below would have settled in, and never a setState
            // inside the calling effect's body.
            const pending = guard("realise", meta?.expectedKind, run);
            if (pending === DRIVER_FAULT) {
                inFlight.current = false;
                faultSignature.current = signature;
                void Promise.resolve().then(() => {
                    setThinking(false);
                    escalateFault(signature);
                });
                return;
            }
            void pending
                .catch((e: unknown) => {
                    // A rejected move never happened: the consult path no
                    // longer says where the game is (issue #10470).
                    breakConsultPath();
                    // Stale/illegal submissions are rejected server-side; allow
                    // the next state change to re-drive this state. A rejection is
                    // one of the two ways a decision dies silently (the other is a
                    // failed consult) — record it before it is swallowed.
                    if (meta) {
                        note(
                            "submit-error",
                            {
                                expectedKind: meta.expectedKind,
                                moveKind: meta.moveKind,
                                actionKind: meta.actionKind,
                                message:
                                    e instanceof Error ? e.message : String(e),
                            },
                            at
                        );
                    }
                    lastSignature.current = null;
                    if (retrySignature.current !== signature) {
                        retrySignature.current = signature;
                        retries.current = 0;
                    }
                    retries.current += 1;
                })
                .finally(() => {
                    inFlight.current = false;
                    setThinking(false);
                    // Re-run the effects even though no new tick arrived: this is
                    // the only thing that un-latches a failed submission.
                    setSettleNonce((n) => n + 1);
                });
        },
        // Stable for the same reason `note` is, and it matters for the same
        // reason: `escalate` below is frozen at the first render, so a
        // `dispatch` rebuilt every render would leave that ladder calling a
        // first-render copy forever. Everything else it touches is a ref or a
        // setState, both of which React guarantees stable.
        [note, guard, escalateFault]
    );

    // ── Rung 5: the hand-off to the server (issue #9003) ────────────────────
    //
    // The ladder ran out on state version `seq`. The server re-validates the
    // call (the human of this vs-AI game, the seq still current, the Bot still
    // owed), force-advances the Bot's window and files the fault with the
    // diagnostics collected here. A stale or no-longer-owed call is the
    // server's no-op: the game already moved, and nothing was skipped.
    //
    // A REJECTED hand-off is recorded and not retried: every rejection the
    // server makes is permanent for this game (not its player, not vs-AI), and
    // a network failure is the Convex client's to retry. The server deadline
    // is the backstop for a window no client hands off.
    const handOff = useCallback(
        (
            ctx: RealisationContext,
            kind: ExpectedInputKind,
            cause: "ladder-exhausted" | "driver-error"
        ) => {
            const seq = ctx.botState.seq;
            const at = { phase: ctx.botState.phase, seq };
            let diagnostics: unknown;
            try {
                diagnostics = collectStallDiagnostics();
            } catch (cause: unknown) {
                reportHandledError(cause, "stall-diagnostics");
                // A lost diagnostic, never a lost hand-off.
            }
            let pending: Promise<{ advanced: boolean }>;
            try {
                pending = reportStallRef.current({
                    gameId: ctx.gameId,
                    seq,
                    cause,
                    diagnostics,
                });
            } catch (e) {
                pending = Promise.reject(e);
            }
            void pending.then(
                (result) => {
                    if (result?.advanced) {
                        setSkipped((prev) => ({ id: (prev?.id ?? 0) + 1 }));
                    }
                },
                (e: unknown) =>
                    note(
                        "submit-error",
                        {
                            expectedKind: kind,
                            message: `reportStall: ${e instanceof Error ? e.message : String(e)}`,
                        },
                        at
                    )
            );
        },
        [note]
    );

    // ── Rung 1..5: the escalation ladder ────────────────────────────────────
    const escalate = useCallback(
        (
            signature: string,
            // `null` when the bot's own view could not be built (issue #8999):
            // every rung below is computed FROM the view, so none can run, and
            // the walk goes straight to the terminal rung.
            view: BotView | null,
            kind: ExpectedInputKind,
            ctx: RealisationContext
        ) => {
            if (inFlight.current) return;
            if (stuckSignature.current === signature) return;
            if (escalationSignature.current !== signature) {
                escalationSignature.current = signature;
                escalationAttempt.current = 0;
            }

            // Rung 1 — re-run the normal decision path once, to absorb a stale
            // view or a transient Worker failure. Not recorded in the ESCALATION
            // ring: only escalations PAST the first rung are, per the issue. It
            // still carries dispatch meta, so a rung-1 submission the server
            // REJECTS leaves a `submit-error` breadcrumb rather than falling
            // through both rings (issue #2470 review, finding 3). A step that
            // THROWS (issue #8999) is recorded by the guard and falls through
            // exactly like one that produced nothing.
            if (view && escalationAttempt.current === 0) {
                escalationAttempt.current = 1;
                const action = guard("rung 1 decide", kind, () =>
                    decideBotAction(view)
                );
                const runner =
                    action === DRIVER_FAULT
                        ? DRIVER_FAULT
                        : guard("rung 1 realise", kind, () =>
                              realiseBotAction(action, ctx)
                          );
                if (
                    action !== DRIVER_FAULT &&
                    runner &&
                    runner !== DRIVER_FAULT
                ) {
                    dispatch(signature, runner, {
                        expectedKind: kind,
                        actionKind: action.kind,
                    });
                    return;
                }
                // The same view produced the same nothing — waiting another
                // full interval before rung 2 buys nothing, so fall through.
            }

            // Rungs 2-4 — the minimal-legal answer, the CR decline, the pass.
            const built = view
                ? guard("ladder", kind, () => escalationLadder(kind, view))
                : DRIVER_FAULT;
            const ladder = built === DRIVER_FAULT ? [] : built;
            for (
                let i = Math.max(escalationAttempt.current - 1, 0);
                i < ladder.length;
                i++
            ) {
                escalationAttempt.current = i + 2;
                const step = ladder[i];
                const runner = guard(`rung ${step.rung} realise`, kind, () =>
                    realiseBotAction(step.action, ctx)
                );
                if (!runner || runner === DRIVER_FAULT) continue;
                recordAiEscalation({
                    rung: step.rung,
                    expectedKind: kind,
                    action: step.action.kind,
                });
                dispatch(signature, runner, {
                    expectedKind: kind,
                    actionKind: step.action.kind,
                });
                return;
            }

            // Rung 5 — out of legal automatic exits: hand the window to the
            // server (issue #9003). Never a silent no-op, never the player's
            // click. Once per state version.
            stuckSignature.current = signature;
            recordAiEscalation({
                rung: 5,
                expectedKind: kind,
                action: "no legal automatic exit — handed to the server",
            });
            handOff(
                ctx,
                kind,
                faultSignature.current === signature
                    ? "driver-error"
                    : "ladder-exhausted"
            );
        },
        // Everything this closes over is a ref, a stable setState, an argument,
        // or `dispatch` — which is itself stable, and had to become so: this
        // callback is frozen at the FIRST render, and a `dispatch` rebuilt each
        // render would leave the ladder submitting through a first-render copy
        // whose breadcrumb writer closed over a `botState` that did not exist
        // yet (the bug this dependency now makes structurally impossible rather
        // than merely commented). The ladder itself is a pure function of what
        // it is handed. Stable on purpose — the watchdog effect depends on it.
        [dispatch, guard, handOff]
    );

    // ── The normal decision path ────────────────────────────────────────────
    useEffect(() => {
        if (!botId || !botState || !realisationContext) return;
        if (seatId === null) return;
        // `tick === undefined` means the cheap query is still loading — never
        // drive off a `botState` that mounted ahead of its own gate. `tick
        // === null` (no `gameTicks` row exists yet, finding 4) is different:
        // `botOwesInput` already failed OPEN to mount `botState`, so fall
        // through and act directly off it below.
        if (tick === undefined) return;

        // The tick (cheap) can race ahead of the fuller `getPublicState`
        // subscription (fat) it just caused to mount — a freshly-mounted
        // query briefly serves a cached/stale value before catching up. Wait
        // for `botState` to actually reach the tick that triggered this
        // window before acting on it; otherwise the driver could decide off
        // a state the tick has already superseded (issue #1778). No tick row
        // yet (`null`, finding 4) has nothing to race against — proceed.
        if (tick && botState.seq !== tick.seq) return;

        // A new game (Restart Solo / rematch / Switch Game) swaps the `gameId`
        // prop WITHOUT remounting this hook, because `game.route` renders the
        // board unkeyed. The per-game dedupe guards must be reset on the swap,
        // otherwise the prior game's recorded signature — at the SAME low seq
        // the opening mulligan always lands on — collides with the new game's
        // mulligan window and the bot's keep/mull declaration is silently
        // suppressed (the reported freeze, "fixed" only by a page refresh that
        // remounts the hook). A stuck `inFlight` from a search the prior game
        // never settled would block it the same way, so clear both.
        if (lastGameId.current !== gameId) {
            lastGameId.current = gameId;
            lastSignature.current = null;
            inFlight.current = false;
            escalationSignature.current = null;
            retrySignature.current = null;
            stuckSignature.current = null;
            faultSignature.current = null;
            revealWait.current = null;
        }

        // A step already THREW on this state version (issue #8999): the
        // ladder owns the window now. Re-running the same throwing step on
        // every settle would only re-record the same fault.
        if (faultSignature.current === currentSignature) return;

        // Cheap main-thread gate: only consult the Worker when the bot actually
        // owes an action in this window. Owed-ness is the ENGINE's answer
        // (`view.owedInput`, ADR 0047) — see the module header. Both steps are
        // guarded: a throw here used to unmount the board (issue #8999).
        const view = guard("view", tickExpectedKind(tick), () =>
            buildBotView(botState, seatId)
        );
        if (view === DRIVER_FAULT) {
            faultSignature.current = currentSignature;
            return;
        }
        const action = guard("decide", view.owedInput?.kind, () =>
            decideBotAction(view)
        );
        if (action === DRIVER_FAULT) {
            faultSignature.current = currentSignature;
            return;
        }
        if (action.kind === "none") return;

        // De-dupe by TICK version, not the projected state's own `seq` (issue
        // #1778): the tick is what gates the mount/unmount cycle, so it — not
        // `botState.seq`, which the guard above already confirmed matches
        // anyway — is the authoritative "have I already acted on this state"
        // signature. Unlike the pass-only bot, the bot may take several
        // actions in one priority window (play a land, then cast, then pass)
        // — each bumps the seq, so keying on seq lets the next action fire
        // while still guarding against double-submitting the same state.
        // Falls back to `botState.seq` when there is no tick row yet
        // (finding 4) — the very first save this action produces creates the
        // row, so every subsequent render is back on the tick's own `seq`.
        const signature = currentSignature!;
        if (lastSignature.current === signature) return;
        // A submission that kept throwing has spent its retry budget; stop
        // re-driving it here and leave the window to the watchdog, which
        // escalates to a DIFFERENT (legal) answer rather than looping on the
        // one the server keeps rejecting (issue #2284).
        if (
            retrySignature.current === signature &&
            retries.current >= BOT_SUBMIT_RETRY_LIMIT
        ) {
            return;
        }

        // A window the bot cannot answer is not dispatched — it is escalated by
        // the watchdog effect below, immediately (issue #2284). Recorded first:
        // it is a decision EXIT, and one the ring must not describe by silence.
        if (action.kind === "unanswered") {
            note(
                "unanswered",
                { expectedKind: view.owedInput!.kind },
                { phase: botState.phase, seq: botState.seq }
            );
            return;
        }

        // CR 705.2 / ADR 0023, issue #5516 — when the bot is the flipper of a
        // Random Reveal, its ack waits the reveal's full pacing-table duration
        // (the SAME one the overlay plays) instead of the think beat, so the
        // viewer's coin animation is never cut short. Measured from the first
        // time this window is seen: an effect re-run does not restart the clock.
        const head = botState.pendingChoices?.[0];
        let actDelayMs = THINK_DELAY_MS;
        if (head?.kind === "random-reveal" && head.playerId === seatId) {
            if (revealWait.current?.signature !== signature) {
                revealWait.current = { signature, startedAt: Date.now() };
            }
            actDelayMs = Math.max(
                THINK_DELAY_MS,
                sequenceDurationMs(revealRounds(head)) -
                    (Date.now() - revealWait.current.startedAt)
            );
        }

        // Every non-search realisation is submitted directly — the parked
        // payment families, the combat-damage confirmation, the brain-resolved
        // mulligan/choice defaults, the escalation declines. The set is derived
        // from the compile-time-exhaustive `botActionRealisation` (NOT a
        // hand-maintained list): a new mechanic that adds a BotAction kind is a
        // build error until classified, so it can never silently fall through to
        // the Worker and freeze the bot (the recurring class this closes).
        const owedKind = view.owedInput!.kind;
        const realisation = guard("classify", owedKind, () =>
            botActionRealisation(action.kind)
        );
        if (realisation === DRIVER_FAULT) {
            faultSignature.current = signature;
            return;
        }
        if (realisation !== "worker") {
            const runner = guard("realise", owedKind, () =>
                realiseBotAction(action, realisationContext)
            );
            if (runner === DRIVER_FAULT) {
                faultSignature.current = signature;
                return;
            }
            if (runner) {
                dispatch(signature, runner, {
                    expectedKind: view.owedInput!.kind,
                    outcome: "direct",
                    actionKind: action.kind,
                });
            } else {
                // `realiseBotAction` returns null on several branches — the bot
                // decided on an action and NOTHING was submitted. Before this
                // record (issue #2470 review, finding 1) the ring showed the
                // previous decision, a gap, then escalation rungs: exactly the
                // "died leaving no trace" shape this ring exists to remove.
                note(
                    "unrealisable",
                    {
                        expectedKind: view.owedInput!.kind,
                        actionKind: action.kind,
                    },
                    { phase: botState.phase, seq: botState.seq }
                );
            }
            return;
        }

        // Responsiveness gate (issue #113): a trivial priority pass skips the
        // Worker, the think beat and the "thinking" indicator entirely — the bot
        // passes immediately through the existing pass-priority path so routine
        // passes never stall the game. Only the `pass` window is eligible;
        // mulligan / combat declarations are always real decisions and search.
        const think =
            action.kind === "pass"
                ? guard("think gate", owedKind, () =>
                      shouldThink(projectedToGameState(botState), seatId)
                  )
                : true;
        if (think === DRIVER_FAULT) {
            faultSignature.current = signature;
            return;
        }
        if (!think) {
            // Recorded too (issue #2470): this pass never consulted the Brain,
            // so it is NOT evidence about the Brain's health — a ring that did
            // not say so would read as "the search kept choosing to pass".
            // Recorded BY `dispatch`, so a dispatch the in-flight guard
            // suppresses records nothing (review finding 4).
            dispatch(
                signature,
                () => {
                    if (seatId === botId) {
                        noteBotMove(gameId, botState, { kind: "pass" });
                    } else {
                        breakConsultPath(gameId);
                    }
                    return mutations.passPriority({ gameId, playerId: seatId });
                },
                {
                    expectedKind: view.owedInput!.kind,
                    outcome: "skip-pass",
                    moveKind: "pass",
                    namesItsMove: true,
                }
            );
            return;
        }

        // Match difficulty still loading (issue #6916): hold the search until
        // it resolves — the effect re-runs when it does.
        if (matchDifficulty === undefined) return;

        const timer = window.setTimeout(() => {
            if (inFlight.current) return;
            setThinking(true);
            // Difficulty-scaled search budget (issue #114): the player's chosen
            // preset (persisted in localStorage) maps to the search budget. The
            // server move path is untouched — this only tunes how hard the
            // client-side brain thinks.
            // ONE read of the stored difficulty, at the moment of use, for
            // both knobs a preset now carries (issue #2790): the search budget
            // and the opponent-knowledge mode. Reading it here rather than
            // during render is what keeps the two in step — see the
            // `deckKnowledge` memo above.
            // Guarded: a throw here fired from a timer, past
            // `setThinking(true)` and before any dispatch — the indicator
            // stuck on and the window left to the full watchdog interval.
            const knobs = guard("search budget", owedKind, () => {
                const difficulty = matchDifficulty ?? getStoredDifficulty();
                return {
                    difficulty,
                    budget: budgetFor(difficulty),
                    knowledge: knowsOpponent(difficulty)
                        ? deckKnowledge?.informed
                        : deckKnowledge?.blind,
                };
            });
            if (knobs === DRIVER_FAULT) {
                setThinking(false);
                escalateFault(signature);
                return;
            }
            const { difficulty, budget, knowledge } = knobs;
            // Issue #11994 — the game's time bank lends this consult what
            // earlier decisions left unused under their cap; the search draws
            // on it only if it is still contested at its cap.
            const loan = lendForConsult(gameId, botId, budget);
            // The version the SEARCH is about to run on. Captured before the
            // consult, not read when it resolves: a search takes up to a full
            // difficulty budget plus Worker startup, and its verdict —
            // `worker-error`, `timeout`, `no-move`, `move` — is the record type
            // #2450 exists to produce. Filing it under whatever version happens
            // to be committed when it lands is exactly the mismatch that makes
            // a breadcrumb unusable next to the board snapshot.
            const at = { phase: botState.phase, seq: botState.seq };
            // The report this consult belongs to, and when it was posted —
            // both captured BEFORE the consult: a game swapped while the
            // search runs must not file its verdict under the next game.
            const report = searchReport.current;
            const consultStartedAt = telemetryNow();
            // The board the search is about to run on, as counts (issue
            // #10321): its turn, its step and how many permanents stand.
            const board = boardFacts(botState);
            dispatch(
                signature,
                () =>
                    // Issue #10470 — the decisions played since the last
                    // consult, so the Worker continues from its kept tree.
                    takeConsultPath(gameId)
                        .then((steps) =>
                            consultBrain(
                                botState,
                                botId,
                                loan.budget,
                                knowledge,
                                repetition.current,
                                { gameId, steps },
                                askPlaybook
                            )
                        )
                        .then(
                            ({
                                move,
                                trace,
                                outcome,
                                via,
                                message,
                                repetition: remembered,
                                disposed,
                            }) => {
                                // Issue #10006 — the player left or swapped the
                                // game mid-consult: no Brain verdict to record or
                                // report, and no move for a game nobody drives.
                                if (disposed) return undefined;
                                // Issue #3590 — keep the seat's decision history
                                // for the next consult, so an optional loop is not
                                // walked twice through the same position.
                                const recalled = repetition.current;
                                if (remembered) repetition.current = remembered;
                                const consultMs =
                                    telemetryNow() - consultStartedAt;
                                // Issue #11994 — what this decision did to
                                // the game's time bank: credited what it
                                // left under its cap, or debited what it ran
                                // past it.
                                const bank = settleConsult(
                                    gameId,
                                    botId,
                                    budget,
                                    loan.loanMs,
                                    decisionSpendMs(trace, consultMs)
                                );
                                // Issue #9526 — this consult, for the game's
                                // search report.
                                report?.record({
                                    outcome,
                                    via,
                                    consultMs,
                                    difficulty,
                                    postedAt: consultStartedAt,
                                    ...(budget.timeMs === undefined
                                        ? {}
                                        : {
                                              budgetMs: budget.timeMs,
                                              bank: {
                                                  loanMs: loan.loanMs,
                                                  earnedMs: bank.earnedMs,
                                                  spentMs: bank.spentMs,
                                                  extended: bank.extended,
                                              },
                                          }),
                                    ...(board ? { board } : {}),
                                    ...(trace
                                        ? {
                                              search: {
                                                  iterationsRequested:
                                                      trace.iterationsRequested,
                                                  iterationsCompleted:
                                                      trace.iterationsCompleted,
                                                  ...(trace.iterationsKept ===
                                                  undefined
                                                      ? {}
                                                      : {
                                                            iterationsKept:
                                                                trace.iterationsKept,
                                                        }),
                                                  // Issue #10472 — what
                                                  // pondering grew.
                                                  ...(trace.ponder
                                                      ? {
                                                            ponder: trace.ponder,
                                                        }
                                                      : {}),
                                                  elapsedMs: trace.elapsedMs,
                                                  stoppedBy: trace.stoppedBy,
                                                  ...(trace.rolloutProbes ===
                                                  undefined
                                                      ? {}
                                                      : {
                                                            rolloutProbes:
                                                                trace.rolloutProbes,
                                                        }),
                                              },
                                          }
                                        : {}),
                                });
                                // Surface the reasoning to the Debug panel
                                // (client-only). `via` travels with it: a trace the
                                // Worker did not produce came from the degraded
                                // inline path, and the box says so rather than
                                // presenting it as an ordinary decision.
                                //
                                // The consult's own INPUTS travel with it since
                                // issue #3405 — the projection, the seat and the
                                // knowledge. `projectedToGameState` is a pure
                                // function of exactly those three, so the verdict
                                // quiz can reproduce the board the search ran on
                                // and lower it into the `ScenarioSpec` a judgement
                                // is stored as. Captured here, before the driver's
                                // fallbacks move the game on: by the time a tester
                                // opens the box, nothing else still holds the
                                // position this decision was made on.
                                pushAiTrace(trace, via, {
                                    state: botState,
                                    botId,
                                    ...(knowledge ? { knowledge } : {}),
                                });
                                // issue #2470 — the consult's own verdict, recorded
                                // BEFORE the fallbacks below rewrite what happens
                                // next: `no-move` after a healthy search and
                                // `worker-error` after a dead one both arrive here
                                // as `move === null`, and only this says which.
                                note(
                                    outcome,
                                    {
                                        expectedKind: view.owedInput!.kind,
                                        via,
                                        message,
                                        ...(move
                                            ? { moveKind: move.kind }
                                            : {}),
                                    },
                                    at
                                );
                                // Issue #9502 — the same verdict, for the server,
                                // when it says the Brain gave NO answer: the
                                // fallbacks below pass legally, which leaves no
                                // other server trace. Fire-and-forget: a throw or
                                // a rejection is swallowed and changes nothing
                                // about what the bot does next.
                                if (isConsultFailureOutcome(outcome)) {
                                    try {
                                        void reportConsultFailureRef
                                            .current({
                                                gameId,
                                                seq: at.seq,
                                                outcome,
                                                ...(message ? { message } : {}),
                                            })
                                            .catch(() => {});
                                    } catch {
                                        // A lost report, never a lost move.
                                    }
                                }
                                // Safety net for a searched pending choice (issue #1506)
                                // and for a searched engine-raised TARGET selection
                                // (issue #2283): either window suppresses every other
                                // move, so if the search surfaced none the bot would sit
                                // on the frozen priority. Fall back to the minimal-legal
                                // answer the gate already enumerated through the same
                                // authority the search reads. (The watchdog is the
                                // general backstop — this is the cheap local one.)
                                const chosen =
                                    move ??
                                    (action.kind === "search-choice" &&
                                    view.owedChoice
                                        ? botActionToMove(
                                              chooseOwedChoiceAction(
                                                  view.owedChoice
                                              ),
                                              botState,
                                              seatId
                                          )
                                        : action.kind === "search-target" &&
                                            view.owedTarget
                                          ? botActionToMove(
                                                chooseOwedTargetAction(
                                                    view.owedTarget
                                                ),
                                                botState,
                                                seatId
                                            )
                                          : null);
                                if (!chosen) return undefined;
                                // The move answers the version it was searched
                                // on. Once the game has ended or moved on, it
                                // is dropped: the settle below re-runs the
                                // decision on whatever the Bot owes now.
                                const now = tickRef.current;
                                if (now && now.seq !== at.seq) {
                                    breakConsultPath(gameId);
                                    // Never played, so never a repetition.
                                    repetition.current = recalled;
                                    note(
                                        "stale-move",
                                        {
                                            expectedKind: view.owedInput!.kind,
                                            moveKind: chosen.kind,
                                        },
                                        at
                                    );
                                    return undefined;
                                }
                                if (seatId === botId) {
                                    noteBotMove(gameId, botState, chosen);
                                } else {
                                    breakConsultPath(gameId);
                                }
                                return executeMove(chosen, {
                                    gameId,
                                    botId: seatId,
                                    mutations,
                                });
                            }
                        ),
                { expectedKind: view.owedInput!.kind, namesItsMove: true }
            );
        }, actDelayMs);

        return () => window.clearTimeout(timer);
        // `mutations` is rebuilt each render but its callables are stable; depend
        // on the state version (tick + the state it gates) and bot id only.
        // oxlint-disable-next-line react/exhaustive-deps
    }, [
        gameId,
        botId,
        tick,
        botState,
        deckKnowledge,
        matchDifficulty,
        settleNonce,
    ]);

    // ── The watchdog ────────────────────────────────────────────────────────
    //
    // The invariant's only honest signal is **the state version changed**.
    //
    // It used to be `lastSignature.current === signature` — "a dispatch was
    // started for this state version, so the game must be moving" — justified by
    // "a submission that resolved without advancing the game is impossible
    // server-side". That premise is false, twice over (issue #2284 review):
    //
    //   * the Worker branch's runner is `consultBrain(...).then(({move}) =>
    //     chosen ? executeMove(...) : undefined)`. A search that yields `move:
    //     null` with no local fallback RESOLVES having submitted nothing.
    //     `brain-client.ts`'s `worker.onerror` resolves every in-flight consult
    //     with exactly that, so one transient Worker error hit this path;
    //   * `passPriority` (`convex/game.ts`) deliberately returns WITHOUT saving
    //     when the game is over or the caller does not hold priority — reachable at rung 4 in the
    //     CR 510.1c combat-damage sub-flow, where `priority` conflates a window
    //     the pass does not own.
    //
    // In both, nothing threw, so `.catch` never cleared the signature; `.finally`
    // re-rendered, this effect re-ran, its cleanup cleared its own already-armed
    // timer, and the `lastSignature` bail returned before re-arming it. No
    // mutation, therefore no new tick, therefore nothing to ever run again:
    // frozen with no banner and no escalation record — the exact failure this
    // issue exists to eliminate.
    //
    // So the timer lives in a REF keyed to the state version, and is deliberately
    // NOT torn down by the effect's cleanup. A re-render that leaves the state
    // version unchanged (which is what a settled-but-inert submission produces)
    // leaves the running clock alone rather than resetting or cancelling it. It
    // is disarmed only by the state version actually changing, by the bot no
    // longer being owed anything, or by unmount.
    //
    // `lastSignature` keeps its OTHER job — the normal decision path's dedupe,
    // where "I already tried for this state version" is exactly what it means.
    // Only its use as a liveness signal was dishonest.
    useEffect(() => {
        if (!botId || !botState || !realisationContext) {
            disarmWatchdog();
            return;
        }
        if (tick === undefined) {
            disarmWatchdog();
            return;
        }
        if (tick && botState.seq !== tick.seq) {
            disarmWatchdog();
            return;
        }
        // Nothing is the Bot's to answer (ADR 0181) — see `seatId`.
        if (seatId === null) {
            disarmWatchdog();
            return;
        }

        const signature = currentSignature!;
        // Already the terminal rung for this state version: the hand-off to the
        // server is the exit, and burning more timers changes nothing.
        if (stuckSignature.current === signature) {
            disarmWatchdog();
            return;
        }
        // Already watching THIS state version. Leave the running clock alone —
        // re-arming here is what let an inert submission reset (or, via the
        // cleanup, cancel) the watchdog forever. Both checks come BEFORE the
        // view is built: the signature is the state version, so the owed-ness
        // below cannot differ from the run that armed it — and a view that
        // throws (issue #8999) is not rebuilt, and re-recorded, on every settle.
        // The one exception: a full-interval clock armed BEFORE this version
        // faulted is re-armed at zero below, as a fresh `unanswered` would be.
        if (
            watchdog.current?.signature === signature &&
            (watchdog.current.immediate || faultSignature.current !== signature)
        ) {
            return;
        }

        // Guarded (issue #8999). A view that cannot be built still has a window
        // the tick names; every rung is computed from the view, so `escalate`
        // walks straight to the terminal rung. With no tick kind either there
        // is nothing to name — the fault is recorded and the window is left to
        // the server.
        const built = guard("watchdog view", tickExpectedKind(tick), () =>
            buildBotView(botState, seatId)
        );
        const view = built === DRIVER_FAULT ? null : built;
        const owedKind =
            built === DRIVER_FAULT
                ? tickExpectedKind(tick)
                : built.owedInput?.kind;
        // Not our window — nothing to arm. Any leftover rung-5 banner clears
        // on its own: it is keyed to the state version that produced it.
        if (!owedKind) {
            disarmWatchdog();
            return;
        }
        disarmWatchdog();

        // "Nothing owed" while the Expected Input names the bot is a DEFECT, not
        // a slow think: it asserts in development, is recorded, and skips the
        // interval entirely (issue #2284). So is a decision-path THROW (issue
        // #8999) — this version's, recorded by the normal path, or this
        // decision's own; neither is re-decided here.
        const action =
            !view || faultSignature.current === signature
                ? DRIVER_FAULT
                : guard("watchdog decide", owedKind, () =>
                      decideBotAction(view)
                  );
        const escalateImmediately =
            action === DRIVER_FAULT ||
            action.kind === "none" ||
            action.kind === "unanswered";
        if (escalateImmediately && import.meta.env?.DEV) {
            console.error(
                `[vs-AI] bot decided "${action === DRIVER_FAULT ? "driver-error" : action.kind}" ` +
                    `while the engine's Expected Input names it for a "${owedKind}" ` +
                    `window (ADR 0047 / issue #2284). Escalating.`
            );
        }

        const arm = (delay: number) => {
            const timer = window.setTimeout(() => {
                watchdog.current = null;
                // A submission is genuinely in flight: do not interleave into it
                // (ADR 0091 decision 6 — a realisation is atomic), but never
                // simply STOP either. Stopping is the latch, and a consult that
                // never replies (`consultBrain` has no timeout of its own) would
                // otherwise hold the guard forever with no clock left running.
                if (inFlight.current) {
                    arm(BOT_WATCHDOG_MS);
                    return;
                }
                // `escalate` guards its own steps; this guard is the last line
                // for anything else in it (a throwing ring subscriber), so a
                // fault there still re-arms below instead of killing the clock.
                guard("escalate", owedKind, () =>
                    escalate(signature, view, owedKind, realisationContext)
                );
                // Keep watching the SAME state version. If the rung just
                // dispatched also resolves without advancing the game, the next
                // interval walks the ladder further instead of going quiet;
                // if it does advance, this timer is disarmed by the new
                // signature before it ever fires. Rung 5 is terminal. A version
                // that has thrown is a known defect, not a slow think: its next
                // rung does not wait out the interval either (issue #8999).
                if (stuckSignature.current !== signature) {
                    arm(
                        faultSignature.current === signature
                            ? 0
                            : BOT_WATCHDOG_MS
                    );
                }
            }, delay);
            watchdog.current = { signature, timer, immediate: delay === 0 };
        };
        // A Bot flipper's Random Reveal is paced on purpose (the ack below waits
        // the sequence duration), so its window is slow by design, not hung:
        // the watchdog interval starts once that wait is over (issue #5519 — a
        // long Flip Sequence outlasts `BOT_WATCHDOG_MS` by itself).
        const revealHead = botState.pendingChoices?.[0];
        const pacedWaitMs =
            revealHead?.kind === "random-reveal" &&
            revealHead.playerId === seatId
                ? sequenceDurationMs(revealRounds(revealHead))
                : 0;
        arm(escalateImmediately ? 0 : BOT_WATCHDOG_MS + pacedWaitMs);
        // NO cleanup: see the comment above. The timer is owned by the ref, not
        // by this effect run.
        // oxlint-disable-next-line react/exhaustive-deps
    }, [gameId, botId, tick, botState, settleNonce, escalate, disarmWatchdog]);

    // The one place the watchdog is torn down by React: leaving the board.
    useEffect(() => disarmWatchdog, [disarmWatchdog]);

    return {
        thinking,
        skipped,
        // Either query giving up is the same outcome for the player: the bot
        // stops moving. The tick is reported first because it is the one that
        // gates everything else.
        subscriptionError: driverSubscriptionError,
        retrySubscription: retryDriverSubscriptions,
    };
}
