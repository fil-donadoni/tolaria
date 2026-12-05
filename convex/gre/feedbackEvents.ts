/**
 * Feedback Events (PRD #11621 § A): the engine declares what an action did —
 * damage dealt, permanents leaving the battlefield and why — so the client
 * plays it instead of guessing from two snapshots.
 *
 * Where they come from: the engine's own internal events. Every
 * `DAMAGE_DEALT` and `PERMANENT_LEFT` is queued on `pendingEvents` and leaves
 * it through one drain (`flushPendingEvents`, plus the untap step's partial
 * drain), which hands the batch to {@link recordFeedbackEvents}. Nothing here
 * re-derives a rule: a damage event IS the CR 120.1 damage the engine dealt,
 * a departure IS the CR 603.6c zone change it performed.
 *
 * Lifetime: `feedbackDraft` (transient) accumulates from load to save;
 * `saveGameState` calls {@link sealFeedbackEvents}, which moves the draft to
 * the persisted `feedbackEvents` — capped, absent when empty — and clears the
 * draft. The next save rewrites the field, so a list never outlives the save
 * that produced it (no event log, `docs/PROJECT.md` § Data model).
 */
import type { GameEvent } from "../cards/types";
import type {
    FeedbackEvent,
    FeedbackLeaveCause,
    GameState,
} from "./state/declarations";

/** Most events one save carries. Past it the tail is counted, not listed
 *  (a `summary` event takes the last slot): a mass wipe still costs a
 *  bounded number of bytes on the row every subscriber reads. */
export const FEEDBACK_EVENT_CAP = 64;

type PermanentLeft = Extract<GameEvent, { type: "PERMANENT_LEFT" }>;

/** CR 701.8 / 701.21 / 704.5g — the cause a departure declares. The engine's
 *  own stamps win (lethal damage, then sacrifice / destroy); otherwise the
 *  landing zone names it. A destroy redirected to exile (CR 614, Rest in
 *  Peace) stays `destroyed`: that is what happened to it. */
export function leaveCause(event: PermanentLeft): FeedbackLeaveCause {
    if (event.lethalDamage) return "lethal-damage";
    if (event.cause === "sacrifice") return "sacrificed";
    if (event.cause === "destroy") return "destroyed";
    if (event.toZone === "exile") return "exiled";
    if (event.toZone === "hand") return "bounced";
    return "other";
}

/** The Feedback Event an internal event declares, or `null` for an event no
 *  feedback kind covers (taps, triggers). */
export function feedbackEventOf(event: GameEvent): FeedbackEvent | null {
    switch (event.type) {
        case "DAMAGE_DEALT": {
            const t = event.target.type;
            if (event.amount <= 0) return null;
            if (t !== "player" && t !== "permanent") return null;
            return {
                kind: "damage",
                sourceId: event.sourceInstanceId,
                target: { type: t, id: event.target.id },
                amount: event.amount,
                combat: event.isCombat,
            };
        }
        case "PERMANENT_LEFT":
            return {
                kind: "left-battlefield",
                permanentId: event.instanceId,
                ownerId: event.ownerId,
                to: event.toZone,
                cause: leaveCause(event),
            };
        case "COUNTER_ADDED":
            return {
                kind: "counter",
                permanentId: event.instanceId,
                counterType: event.counterType,
                delta: event.added,
                total: event.total,
            };
        case "COUNTER_REMOVED":
            return {
                kind: "counter",
                permanentId: event.instanceId,
                counterType: event.counterType,
                delta: -event.removed,
                total: event.remaining,
            };
        case "CARD_DRAWN":
            return event.count > 0
                ? { kind: "draw", playerId: event.playerId, count: event.count }
                : null;
        case "DAMAGE_PREVENTED": {
            const t = event.target.type;
            if (event.amount <= 0) return null;
            if (t !== "player" && t !== "permanent") return null;
            return {
                kind: "damage-prevented",
                target: { type: t, id: event.target.id },
                amount: event.amount,
            };
        }
        default:
            return null;
    }
}

/** Declares a Feedback Event the engine performs without an internal event of
 *  its own (a token created, a spell countered, a regeneration). Same draft,
 *  same cap as {@link recordFeedbackEvents}. */
export function declareFeedbackEvent(
    state: GameState,
    event: FeedbackEvent
): void {
    const draft = (state.feedbackDraft ?? []).slice();
    appendCapped(draft, event);
    state.feedbackDraft = draft;
}

/** Appends the Feedback Events a drained batch declares to the draft. Called
 *  by every drain of `pendingEvents`, in drain order — which is the order the
 *  engine performed them. The draft never exceeds {@link FEEDBACK_EVENT_CAP}:
 *  past it the newest events fold into one trailing `summary`, so a Bot
 *  rollout's clones never carry a growing list either. Copy-on-write: a
 *  cloned state may share the previous array. */
export function recordFeedbackEvents(
    state: GameState,
    events: readonly GameEvent[]
): void {
    let draft: FeedbackEvent[] | undefined;
    for (let i = 0; i < events.length; i++) {
        const feedback = feedbackEventOf(events[i]);
        if (!feedback) continue;
        draft ??= (state.feedbackDraft ?? []).slice();
        appendCapped(draft, feedback);
    }
    if (draft) state.feedbackDraft = draft;
}

function summaryOf(
    a: FeedbackEvent,
    b: FeedbackEvent
): Extract<FeedbackEvent, { kind: "summary" }> {
    const tally = (e: FeedbackEvent) =>
        e.kind === "summary"
            ? e
            : {
                  damage: e.kind === "damage" ? 1 : 0,
                  leftBattlefield: e.kind === "left-battlefield" ? 1 : 0,
                  other:
                      e.kind === "damage" || e.kind === "left-battlefield"
                          ? 0
                          : 1,
              };
    const x = tally(a);
    const y = tally(b);
    return {
        kind: "summary",
        damage: x.damage + y.damage,
        leftBattlefield: x.leftBattlefield + y.leftBattlefield,
        other: x.other + y.other,
    };
}

function appendCapped(draft: FeedbackEvent[], event: FeedbackEvent): void {
    const last = draft[draft.length - 1];
    if (last?.kind === "summary" || draft.length >= FEEDBACK_EVENT_CAP) {
        draft[draft.length - 1] = summaryOf(last, event);
        return;
    }
    draft.push(event);
}

/** CR 704.5g / 704.5h — stamps the departure the lethal-damage (or
 *  deathtouch) state-based action just performed, so its Feedback Event reads
 *  `lethal-damage` instead of a destroy effect. The newest queued destroy of
 *  `instanceId` is that departure; nothing to stamp when the destroy was
 *  replaced (regeneration, indestructible). */
export function markLethalDamageDeparture(
    state: GameState,
    instanceId: string
): void {
    const events = state.pendingEvents;
    if (!events) return;
    for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        if (e.type !== "PERMANENT_LEFT" || e.instanceId !== instanceId) {
            continue;
        }
        if (e.cause !== "destroy") return;
        state.pendingEvents = events.map((x, j) =>
            j === i ? { ...e, lethalDamage: true } : x
        );
        return;
    }
}

/** The persistence seam's half (`saveGameState`): the draft becomes this
 *  save's `feedbackEvents` — replacing whatever the loaded snapshot carried —
 *  and the draft is cleared, so a second save in the same mutation declares
 *  only what happened after the first. */
export function sealFeedbackEvents(state: GameState): void {
    const draft = state.feedbackDraft;
    // An empty list is never written: the field is absent instead.
    if (draft && draft.length > 0) state.feedbackEvents = draft;
    else delete state.feedbackEvents;
    delete state.feedbackDraft;
}

/** The viewer's copy of a save's Feedback Events, rebuilt field by field so
 *  nothing the engine may add to an event later crosses the wire unvetted.
 *  Every field is public (see `FeedbackEvent`): the same list for every
 *  seat. */
export function projectFeedbackEvents(
    events: readonly FeedbackEvent[] | undefined
): FeedbackEvent[] | undefined {
    if (!events || events.length === 0) return undefined;
    return events.map((e): FeedbackEvent => {
        switch (e.kind) {
            case "damage":
                return {
                    kind: "damage",
                    sourceId: e.sourceId,
                    target: { type: e.target.type, id: e.target.id },
                    amount: e.amount,
                    combat: e.combat,
                };
            case "left-battlefield":
                return {
                    kind: "left-battlefield",
                    permanentId: e.permanentId,
                    ownerId: e.ownerId,
                    to: e.to,
                    cause: e.cause,
                };
            case "counter":
                return {
                    kind: "counter",
                    permanentId: e.permanentId,
                    counterType: e.counterType,
                    delta: e.delta,
                    total: e.total,
                };
            case "token-created":
                return { kind: "token-created", permanentId: e.permanentId };
            case "draw":
                return { kind: "draw", playerId: e.playerId, count: e.count };
            case "spell-countered":
                return {
                    kind: "spell-countered",
                    spellId: e.spellId,
                    ownerId: e.ownerId,
                };
            case "damage-prevented":
                return {
                    kind: "damage-prevented",
                    target: { type: e.target.type, id: e.target.id },
                    amount: e.amount,
                };
            case "regenerated":
                return { kind: "regenerated", permanentId: e.permanentId };
            case "equipped":
            case "aura-attached":
                return {
                    kind: e.kind,
                    attachmentId: e.attachmentId,
                    host: { type: e.host.type, id: e.host.id },
                };
            case "linked-exile":
                return {
                    kind: "linked-exile",
                    phase: e.phase,
                    sourceId: e.sourceId,
                    hostId: e.hostId,
                    ownerId: e.ownerId,
                };
            case "summary":
                return {
                    kind: "summary",
                    damage: e.damage,
                    leftBattlefield: e.leftBattlefield,
                    other: e.other,
                };
        }
    });
}
