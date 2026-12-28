// CR 616.1 (ADR 0190, issue #11835) — the damage family's RECIPIENT-keyed
// prevention effects as members of the replacement-order choice: the CR 615
// shields keyed to the event's recipient (`TARGET_PREVENTION_STORES`) and
// protection's damage leg (CR 702.16e). Each one has a per-entry
// applicability predicate and a per-entry applier, which the apply loop
// (`applyReplacementsLoop`, `gre/replacements.ts`) calls when the affected
// player picks the entry inside a decision session. An entry nobody picks
// keeps its downstream rank: the funnel tail (`runDamageReplacement`) and the
// sinks apply it after every CR 614 replacement, the conservative order.
//
// Every predicate reads the CURRENT event's recipient: CR 616.1f asks again
// after each modification, so an entry keyed to a creature the damage was
// redirected off stops applying, and one keyed to its new recipient starts.
import type { DamageReplacementEvent } from "../cards/types";
import { STATIC_EFFECT_CTX } from "./layers";
import { findPermanent } from "./lookup";
import {
    getProtectionQualities,
    isProtectedFromSource,
    playerHasProtectionFromEverything,
} from "./protection";
import {
    applyShieldCounterPrevention,
    shieldCounterHolder,
    type ReplacementCandidate,
    type SimultaneousDamageBatch,
} from "./replacements";
import {
    absorbWithTargetShieldAt,
    applyPlayerDamagePreventionAt,
    consumePreventionEffectAt,
    damageSourceObject,
    preventionEffectCovers,
    playerDamagePreventionCovers,
    recipientKeyedSourceShieldCovers,
    recipientPreventionShieldCovers,
    reportSourceShieldPrevention,
    targetPreventionShieldCovers,
    type GameState,
    type PendingPreventionRider,
} from "./state";

export type TargetPreventionCandidate = Extract<
    ReplacementCandidate,
    { candidateClass: "target-prevention" }
>;

/** What an applier needs beyond the event: where a CR 615.5 rider waits
 *  inside a simultaneous damage instance (CR 510.2, combat), and the stored
 *  entries the event's loop already applied (CR 614.5 — one opportunity per
 *  event), which the downstream appliers skip. */
export type TargetCandidateContext = {
    batch?: SimultaneousDamageBatch;
    deferRiders?: PendingPreventionRider[];
    spent: Set<object>;
};

/** The `recipientKeyedSourceShields` entry at `slot`: the slot-th
 *  recipient-keyed shield of `sourcePreventionShields`, the list the
 *  candidate collector counts. */
function recipientKeyedShieldAt(state: GameState, slot: number) {
    let n = 0;
    const shields = state.sourcePreventionShields ?? [];
    for (let i = 0; i < shields.length; i++) {
        if (shields[i].recipientPlayerId === undefined) continue;
        if (n === slot) return shields[i];
        n++;
    }
    return undefined;
}

/** The stored entry a candidate names; undefined for protection, which is a
 *  characteristic, and for the shield counters, which the permanent carries. */
function storedEntryOf(
    state: GameState,
    c: TargetPreventionCandidate
): object | undefined {
    switch (c.store) {
        case "recipientPreventionShields":
            return state.recipientPreventionShields?.[c.slot];
        case "recipientKeyedSourceShields":
            return recipientKeyedShieldAt(state, c.slot);
        case "preventionEffects":
            return state.preventionEffects?.[c.slot];
        case "playerDamagePrevention":
            return state.playerDamagePrevention?.[c.slot];
        case "targetPreventionShields":
            return state.targetPreventionShields?.[c.slot];
        case "protection":
        case "shield-counter":
            return undefined;
    }
}

/** CR 105.1 — the source's colours as it would deal the damage: a
 *  permanent's or stack object's layer-5 colours, else the event's (its last
 *  known information, CR 608.2h). The read `runDamageReplacement` gives a
 *  recipient shield's `sourceColors` arm. */
function liveSourceColors(
    state: GameState,
    event: DamageReplacementEvent
): readonly string[] {
    const live =
        findPermanent(state, event.sourceInstanceId) ??
        state.stack.find((s) => s.id === event.sourceInstanceId);
    return live ? STATIC_EFFECT_CTX.getColors(live) : event.sourceColors;
}

/** CR 702.16e — would protection prevent this event at its current
 *  recipient? A permanent with protection from the source (read off the
 *  source's object, `damageSourceObject`), or a player with protection from
 *  everything (CR 702.16j). */
export function protectionPreventsDamage(
    state: GameState,
    event: DamageReplacementEvent
): boolean {
    if (event.target.type === "player")
        return playerHasProtectionFromEverything(state, event.target.id);
    if (event.target.type !== "permanent") return false;
    const card = findPermanent(state, event.target.id);
    if (card === undefined) return false;
    if (getProtectionQualities(card).length === 0) return false;
    const source = damageSourceObject(state, event.sourceInstanceId);
    return (
        source !== undefined &&
        isProtectedFromSource(card, source.card, source.isSpell)
    );
}

/** Could protection join some damage event's choice now? A cheap
 *  over-approximation for `damageReplacementChoicePossible`: a permanent
 *  with any protection, or a player with protection from everything. */
export function protectionMayPreventDamage(state: GameState): boolean {
    if ((state.playerProtectionFromEverything ?? []).length > 0) return true;
    return state.players.some((p) =>
        p.battlefield.some((c) => getProtectionQualities(c).length > 0)
    );
}

/** CR 616.1e — does the candidate `c` apply to `event` now? An entry the
 *  event already used (`spent`) does not (CR 614.5). The CR 615.12 lock is
 *  the caller's: every candidate here is a prevention. */
export function targetCandidateApplies(
    state: GameState,
    c: TargetPreventionCandidate,
    event: DamageReplacementEvent,
    spent: ReadonlySet<object>,
    batch?: SimultaneousDamageBatch
): boolean {
    if (event.amount <= 0) return false;
    if (c.store === "protection") return protectionPreventsDamage(state, event);
    // CR 122.1c — the recipient carries a shield counter.
    if (c.store === "shield-counter")
        return shieldCounterHolder(state, event, batch) !== undefined;
    const entry = storedEntryOf(state, c);
    if (entry === undefined || spent.has(entry)) return false;
    const target = event.target;
    switch (c.store) {
        case "recipientPreventionShields":
            return (
                (target.type === "player" || target.type === "permanent") &&
                recipientPreventionShieldCovers(
                    state,
                    state.recipientPreventionShields![c.slot],
                    target,
                    event.isCombat,
                    liveSourceColors(state, event)
                )
            );
        case "recipientKeyedSourceShields":
            return recipientKeyedSourceShieldCovers(
                state,
                recipientKeyedShieldAt(state, c.slot)!,
                event.sourceInstanceId,
                event.isCombat,
                target
            );
        case "preventionEffects":
            return (
                target.type === "player" &&
                preventionEffectCovers(
                    state,
                    state.preventionEffects![c.slot],
                    event.sourceInstanceId,
                    target.id
                )
            );
        case "playerDamagePrevention":
            return (
                target.type === "player" &&
                playerDamagePreventionCovers(
                    state,
                    state.playerDamagePrevention![c.slot],
                    target.id,
                    event.sourceInstanceId,
                    event.sourceStaticAbilities
                )
            );
        case "targetPreventionShields":
            return (
                (target.type === "player" || target.type === "permanent") &&
                targetPreventionShieldCovers(
                    state.targetPreventionShields![c.slot],
                    target.type,
                    target.id
                )
            );
    }
}

/** Applies the candidate `c`, which applies to `event`, as the affected
 *  player's pick: the event that is left, or null when the whole event is
 *  prevented. Each applier is the one the downstream path runs for that
 *  entry, so a pick changes only WHEN the entry applies. */
export function applyTargetCandidate(
    state: GameState,
    c: TargetPreventionCandidate,
    event: DamageReplacementEvent,
    ctx: TargetCandidateContext
): DamageReplacementEvent | null {
    switch (c.store) {
        // CR 615.1a — turn-scoped, never spent: the event is prevented.
        case "recipientPreventionShields":
        case "protection":
            return null;
        // CR 122.1c — prevented, and one shield counter removed.
        case "shield-counter":
            applyShieldCounterPrevention(state, event, false, ctx.batch);
            return null;
        case "recipientKeyedSourceShields": {
            const shield = recipientKeyedShieldAt(state, c.slot);
            if (shield !== undefined)
                reportSourceShieldPrevention(
                    state,
                    shield,
                    event.sourceInstanceId,
                    event.isCombat,
                    event.target,
                    event.amount
                );
            return null;
        }
        case "preventionEffects":
            consumePreventionEffectAt(
                state,
                c.slot,
                {
                    amount: event.amount,
                    sourceControllerId: event.sourceControllerId,
                },
                ctx.deferRiders
            );
            return null;
        case "playerDamagePrevention": {
            const { remaining, shield } = applyPlayerDamagePreventionAt(
                state,
                c.slot,
                event.amount
            );
            if (shield !== undefined) ctx.spent.add(shield);
            return remaining > 0 ? { ...event, amount: remaining } : null;
        }
        case "targetPreventionShields": {
            const remaining = absorbWithTargetShieldAt(
                state,
                c.slot,
                event.amount
            );
            return remaining > 0 ? { ...event, amount: remaining } : null;
        }
    }
}

/** The option label of a candidate, naming the clause it applies. */
export function targetCandidateLabel(
    state: GameState,
    c: TargetPreventionCandidate,
    event: DamageReplacementEvent,
    names: { source: string; recipient: string }
): string {
    const combat = event.isCombat ? "combat " : "";
    switch (c.store) {
        case "recipientPreventionShields":
            return `Prevention shield: prevent all ${combat}damage that would be dealt to ${names.recipient} this turn`;
        case "recipientKeyedSourceShields":
            return `Prevention shield: prevent all damage ${names.source} would deal to ${names.recipient} this turn`;
        case "preventionEffects": {
            const rider = state.preventionEffects?.[c.slot]?.then;
            return `Prevention shield: prevent this damage${rider === undefined ? "" : ` and deal ${event.amount} damage to ${names.source}'s controller`}`;
        }
        case "protection":
            return "Protection: prevent this damage";
        case "shield-counter":
            return `Shield counter on ${names.recipient}: prevent this damage and remove a shield counter`;
        case "playerDamagePrevention":
            return state.playerDamagePrevention?.[c.slot]?.mode === "half-down"
                ? "Prevention shield: prevent half this damage, rounded down"
                : "Prevention shield: prevent this damage";
        case "targetPreventionShields":
            return `Prevention shield: prevent the next ${state.targetPreventionShields?.[c.slot]?.remaining ?? 0} damage to ${names.recipient}`;
    }
}
