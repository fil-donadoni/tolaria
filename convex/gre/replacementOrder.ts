// CR 616.1 — the affected player's choice of which replacement or prevention
// effect applies first (ADR 0190). This module is the decision SESSION the
// CR 614 apply loop (`gre/replacements.ts`) consults, for an event of any
// family (damage, graveyard-bound, entry, life change, discard, game loss,
// tap, destroy, token creation, counter placement), when the free choice at
// CR 616.1e is owed.
//
// The draw seam (`resolveDrawReplacements`) consults the same session for a
// draw event; the draw step is its own unit of work (`performDrawStepDraw`).
//
// The engine cannot stop in the middle of a damage event: the funnel is pure
// and synchronous, and CR 510.2 forbids dealing part of a simultaneous combat
// damage step. So a choice is discovered by a PROBE: the caller that owns a
// whole unit of work (a stack resolution, a combat damage step) first runs it
// on a throwaway clone of the state inside a probe session. Every owed round
// the ledger cannot answer is recorded as a request and stood in for by the
// conservative order, so the probe runs to the end and finds every open choice
// of the unit at once. Requests found → the real state is untouched and the
// requests become `replacement-order` pending choices (APNAP-ordered, FIFO).
// None found → the unit runs for real inside a live session, reading every
// answer back from the ledger, which it then clears.
//
// The LEDGER (`GameState.replacementOrderDecisions`) is keyed by event
// identity: the event's description (source, recipient, amount, combat-ness)
// plus its occurrence within the unit, so a resumed pass re-derives the same
// key, finds the committed answer and never re-prompts. One entry holds one
// pick per owed round (CR 616.1f), in round order.

import { tryGetDefinition } from "../cards";
import { cloneGameState } from "./clone";
import type {
    CounterPlacedReplacementEvent,
    DamageLifeLossReplacementEvent,
    DamageReplacementEvent,
    DestroyReplacementEvent,
    DiscardReplacementEvent,
    DrawReplacementEvent,
    EntersBattlefieldReplacementEvent,
    GraveyardBoundReplacementEvent,
    LifeChangeReplacementEvent,
    LoseGameReplacementEvent,
    TapReplacementEvent,
    TokenCreatedReplacementEvent,
} from "../cards/types";
import type {
    CardInstanceState,
    GameState,
    PendingChoice,
    ReplacementOrderDecision,
} from "./state";

/** One open CR 616.1e choice a probe found: the event, the round within it
 *  (CR 616.1f), the affected player who chooses, and the options. */
export type ReplacementOrderRequest = {
    eventKey: string;
    round: number;
    chooserId: string;
    options: NonNullable<PendingChoice["options"]>;
    prompt: string;
};

type ReplacementChoiceSession = {
    /** True on a probe clone: an unanswered owed round is recorded, not
     *  stood in for silently. */
    readonly probe: boolean;
    /** Occurrences of each event description within the unit. */
    readonly occurrences: Map<string, number>;
    readonly requests: ReplacementOrderRequest[];
};

/** Keyed by the state object the unit runs on; a probe clone is a distinct
 *  object, so a probe and the real run never share a session. */
const SESSIONS = new WeakMap<GameState, ReplacementChoiceSession>();

/** Runs `run` inside a decision session on `state` and returns the requests
 *  it recorded. A session already open on `state` (a nested resolution: a
 *  triggered mana ability resolved inside a resolution) is reused, so the
 *  occurrence count spans the whole unit; only the outermost session of a
 *  LIVE run clears the ledger when it ends — every answer in it belonged to
 *  this unit. */
export function withReplacementChoiceSession(
    state: GameState,
    probe: boolean,
    run: () => void
): ReplacementOrderRequest[] {
    const open = SESSIONS.get(state);
    if (open !== undefined) {
        run();
        return [];
    }
    const session: ReplacementChoiceSession = {
        probe,
        occurrences: new Map(),
        requests: [],
    };
    SESSIONS.set(state, session);
    try {
        run();
    } finally {
        SESSIONS.delete(state);
        if (!probe) delete state.replacementOrderDecisions;
    }
    return session.requests;
}

/** Runs `run` on a clone of `state` inside a probe session and
 *  returns every open choice it found, APNAP-ordered (CR 616.1, CR 101.4:
 *  the active player's choices first; within a player, discovery order).
 *  `state` itself is never touched. */
export function probeReplacementOrderChoices(
    state: GameState,
    run: (probe: GameState) => void
): ReplacementOrderRequest[] {
    // The search's structural-sharing clone: applying a unit to it never
    // mutates `state`.
    const probe = cloneGameState(state);
    const requests = withReplacementChoiceSession(probe, true, () =>
        run(probe)
    );
    const seat = (playerId: string) =>
        playerId === state.activePlayerId ? 0 : 1;
    return requests
        .map((r, i) => ({ r, i }))
        .sort((a, b) => seat(a.r.chooserId) - seat(b.r.chooserId) || a.i - b.i)
        .map(({ r }) => r);
}

/** True while a session is open on `state`: a nested unit (a resolution run
 *  inside a resolution) belongs to the outer one and is not probed again. */
export function isReplacementChoiceSessionOpen(state: GameState): boolean {
    return SESSIONS.has(state);
}

/** The session open on `state`, if any. Read by the damage apply loop: with
 *  no session the loop never asks and keeps the conservative order. */
export function replacementChoiceSession(
    state: GameState
): ReplacementChoiceSession | undefined {
    return SESSIONS.get(state);
}

/** Identity of an event within the unit: its description plus the
 *  occurrence of that description so far. Called once per event, at the
 *  entry of its family's apply loop, so the probe and the live run number
 *  events alike. */
function nextEventKey(
    session: ReplacementChoiceSession,
    description: string
): string {
    const n = session.occurrences.get(description) ?? 0;
    session.occurrences.set(description, n + 1);
    return `${description}@${n}`;
}

/** A damage event's key: source, recipient, amount and combat-ness. */
export function nextDamageEventKey(
    session: ReplacementChoiceSession,
    event: DamageReplacementEvent
): string {
    return nextEventKey(
        session,
        `${event.sourceInstanceId}>${event.target.type}:${event.target.id}#${event.amount}${event.isCombat ? "c" : ""}`
    );
}

/** A draw event's key: the drawing player, the draw's index this turn and
 *  whether it is the draw step's turn-based draw. */
export function nextDrawEventKey(
    session: ReplacementChoiceSession,
    event: DrawReplacementEvent
): string {
    return nextEventKey(
        session,
        `draw:${event.drawingPlayer}#${event.drawIndexThisTurn}${event.isTurnBasedDrawStepDraw ? "t" : ""}`
    );
}

/** A graveyard-bound event's key: the object and the zone it leaves. */
export function nextGraveyardBoundEventKey(
    session: ReplacementChoiceSession,
    event: GraveyardBoundReplacementEvent
): string {
    return nextEventKey(
        session,
        `graveyard:${event.cardInstanceId}<${event.fromZone}`
    );
}

/** An entry event's key: the object and the player it enters under. */
export function nextEntryEventKey(
    session: ReplacementChoiceSession,
    event: EntersBattlefieldReplacementEvent
): string {
    return nextEventKey(
        session,
        `enter:${event.cardInstanceId}>${event.controllerId}`
    );
}

/** An event of one player or one object: a life change, a discard, a game
 *  loss, a tap, a destruction, a token creation or a counter placement. */
export type SubjectReplacementEvent =
    | LifeChangeReplacementEvent
    | DamageLifeLossReplacementEvent
    | DiscardReplacementEvent
    | LoseGameReplacementEvent
    | TapReplacementEvent
    | DestroyReplacementEvent
    | TokenCreatedReplacementEvent
    | CounterPlacedReplacementEvent;

/** A subject event's key: its kind, the player or object it happens to, and
 *  its amount, reason, token or counter. */
export function nextSubjectEventKey(
    session: ReplacementChoiceSession,
    event: SubjectReplacementEvent
): string {
    switch (event.kind) {
        case "lifegain":
        case "lifeloss":
        case "damage-lifeloss":
            return nextEventKey(
                session,
                `${event.kind}:${event.playerId}#${event.amount}`
            );
        case "discard":
            return nextEventKey(session, `discard:${event.cardInstanceId}`);
        case "lose-game":
            return nextEventKey(
                session,
                `lose-game:${event.playerId}#${event.reason}`
            );
        case "tap":
            return nextEventKey(session, `tap:${event.cardInstanceId}`);
        case "destroy":
            return nextEventKey(session, `destroy:${event.targetInstanceId}`);
        case "token-created":
            return nextEventKey(
                session,
                `token-created:${event.controllerId}:${event.tokenName}#${event.count}`
            );
        case "counter-placed":
            return nextEventKey(
                session,
                `counter-placed:${event.cardInstanceId}:${event.counterType}#${event.count}`
            );
    }
}

/** The committed pick for round `round` of the event keyed `eventKey`. */
export function readReplacementOrderPick(
    state: GameState,
    eventKey: string,
    round: number
): string | undefined {
    const entry = state.replacementOrderDecisions?.find(
        (e) => e.eventKey === eventKey
    );
    return entry?.picks[round];
}

/** Records an open choice on the probe session. */
export function recordReplacementOrderRequest(
    session: ReplacementChoiceSession,
    request: ReplacementOrderRequest
): void {
    session.requests.push(request);
}

/** Commits the answer to a `replacement-order` choice into the ledger: the
 *  pick for its round of its event. */
export function commitReplacementOrderPick(
    state: GameState,
    eventKey: string,
    round: number,
    candidateId: string
): void {
    const ledger: ReplacementOrderDecision[] =
        state.replacementOrderDecisions ?? [];
    let entry = ledger.find((e) => e.eventKey === eventKey);
    if (entry === undefined) {
        entry = { eventKey, picks: [] };
        ledger.push(entry);
    }
    entry.picks[round] = candidateId;
    state.replacementOrderDecisions = ledger;
}

/** What a `replacement-order` choice resumes once the queue is answered. */
export type ReplacementOrderResume = NonNullable<
    PendingChoice["replacementOrder"]
>["resume"];

/** Enqueues `requests` as `replacement-order` pending choices, in the order
 *  given (APNAP), and hands priority to the head's chooser. */
export function enqueueReplacementOrderChoices(
    state: GameState,
    requests: readonly ReplacementOrderRequest[],
    resume: ReplacementOrderResume
): void {
    const queue = state.pendingChoices ?? [];
    for (let i = 0; i < requests.length; i++) {
        const r = requests[i];
        queue.push({
            stackItemId: "",
            step: 0,
            choiceId: `replacement-order-${r.eventKey}-${r.round}`,
            playerId: r.chooserId,
            kind: "replacement-order",
            count: 1,
            options: r.options,
            prompt: r.prompt,
            replacementOrder: {
                eventKey: r.eventKey,
                round: r.round,
                resume,
            },
        });
    }
    state.pendingChoices = queue;
    state.priorityPlayerId = queue[0].playerId;
}

/** A card instance's printed name, for a prompt. */
export function cardNameOf(card: CardInstanceState | undefined): string {
    const printed = card?.card as { id?: string; name?: string } | undefined;
    if (printed?.name !== undefined) return printed.name;
    const def = printed?.id ? tryGetDefinition(printed.id) : undefined;
    return def?.name ?? "a source";
}
