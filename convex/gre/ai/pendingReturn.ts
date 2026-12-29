// A TEMPORARY exile — an exiled card a delayed trigger will return to the
// battlefield (issue #6334).
//
// The "blink" idiom (issue #1401) is two Ops in one script: an `exile` that
// `bind`s the card it moves, then a `delayedTrigger` capturing that binding
// whose body `moveZone`s it back from exile to the battlefield (CR 603.7a —
// Flickerwisp, Liberate). Read Op by Op, the first is a removal and the second
// a recovery the leaf evaluator never sees: it reads the card in exile as gone
// for good, so flickering one's own permanent prices as losing it and exiling
// an opposing one as killing it.
//
// Both readers key on the SAME shape, never on a card:
//
//   * `blinkReturnedBindings` — the static read, for the per-slot beneficence
//     sign (`beneficence.ts`): which `exile` binds of a script come back.
//   * `pendingBattlefieldReturns` — the state read, for the evaluator
//     (`evaluate.ts`): which exiled cards a SCHEDULED delayed trigger returns,
//     and to which player.
//
// Fail closed in every clause, so an unread shape keeps today's price: only a
// phase-boundary timing (one that fires on the next such boundary whatever
// happens on the board), only a body-level `moveZone` (not one under an `if`
// or a `forEach`), only a card the payload names that still sits in exile.
//
// A phased-out permanent is the same read for the evaluator (CR 702.26a): it
// returns at its controller's next untap step whatever happens on the board. A
// bundle waiting on a source leaving (`source-leaves`) may never come back and
// stays unread.

import type { DelayedTriggerTiming, EffectOp } from "../../cards/types";
import { evaluateAttackerKeywords } from "../combatRegistry";
import { isCreature, isTapLockedBySummoningSickness } from "../constants";
import type { CardInstanceState, GameState } from "../state";
import type { Phase } from "../types";

/** The timings that fire at the next occurrence of a step or
 *  phase, unconditionally. Every other timing waits on a board event (a
 *  leave, a block, combat damage) that may never come. */
export const PHASE_BOUNDARY_TIMINGS: ReadonlySet<DelayedTriggerTiming> =
    new Set([
        "next-end-step",
        "player-next-turn-end-step",
        "next-end-of-combat",
        "next-draw-step",
        "next-main-phase",
        "next-upkeep",
        "next-cleanup-step",
    ]);

/** A `moveZone` that names its object by `target` (not the zone-wide
 *  `cards` form). */
type ObjectMoveZoneOp = Extract<EffectOp, { op: "moveZone"; target: unknown }>;

/** The body-level `moveZone`s of `body` that put a BOUND card onto the
 *  battlefield from exile, keyed by the binding they read. */
function battlefieldReturnsIn(
    body: readonly EffectOp[]
): Map<string, ObjectMoveZoneOp> {
    const out = new Map<string, ObjectMoveZoneOp>();
    for (let i = 0; i < body.length; i++) {
        const op = body[i];
        if (op.op !== "moveZone" || !("target" in op)) continue;
        if (op.to !== "battlefield") continue;
        const from = "from" in op ? op.from : undefined;
        if (from !== undefined && from !== "exile") continue;
        if (!("ref" in op.target)) continue;
        out.set(op.target.ref, op);
    }
    return out;
}

/** The `bind` names of `effects`' top-level `exile` Ops whose card a
 *  top-level phase-boundary `delayedTrigger` of the SAME script returns to
 *  the battlefield. */
export function blinkReturnedBindings(
    effects: readonly EffectOp[]
): Set<string> {
    const returned = new Set<string>();
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op !== "delayedTrigger") continue;
        if (!PHASE_BOUNDARY_TIMINGS.has(op.timing)) continue;
        const returns = battlefieldReturnsIn(op.effects);
        const entries2 = Object.entries(op.capture ?? {});
        for (let j = 0; j < entries2.length; j++) {
            const [bodyName, source] = entries2[j];
            if (!returns.has(bodyName)) continue;
            if (typeof source !== "object" || !("ref" in source)) continue;
            returned.add(source.ref);
        }
    }
    const exiled = new Set<string>();
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op === "exile" && op.bind && returned.has(op.bind)) {
            exiled.add(op.bind);
        }
    }
    return exiled;
}

/** Whether `ops` is a non-empty list of `forEach`es over the bound set
 *  `ref`, each doing nothing but `op` to `$each` (and, for a return, from
 *  exile to the battlefield). */
function eachMemberOnly(
    ops: readonly EffectOp[],
    ref: string,
    verb: "exile" | "return"
): boolean {
    return (
        ops.length > 0 &&
        ops.every(
            (op) =>
                op.op === "forEach" &&
                op.select.set === "bound" &&
                op.select.ref === ref &&
                op.effects.length > 0 &&
                op.effects.every((e) =>
                    verb === "exile"
                        ? e.op === "exile" &&
                          "ref" in e.target &&
                          e.target.ref === "$each"
                        : e.op === "moveZone" &&
                          "target" in e &&
                          "ref" in e.target &&
                          e.target.ref === "$each" &&
                          e.to === "battlefield" &&
                          (!("from" in e) ||
                              e.from === undefined ||
                              e.from === "exile")
                )
        )
    );
}

/** The `bind` names of `effects`' controller-chosen picks of its own
 *  battlefield ("exile any number of other nonland permanents you own and
 *  control") that a top-level `forEach` exiles one by one and a top-level
 *  phase-boundary `delayedTrigger` of the SAME script, capturing the picks,
 *  returns to the battlefield ("Return those cards to the battlefield at the
 *  beginning of the next end step", CR 603.7a). The chooser's own permanents
 *  only: a pick that may reach another player's (`allControllers`,
 *  `zoneOwnerId`, `candidates`) is not one. */
export function ownBlinkedPicks(effects: readonly EffectOp[]): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i < effects.length; i++) {
        const pick = effects[i];
        if (
            pick.op !== "choice" ||
            pick.kind !== "choose-permanents" ||
            pick.player !== "controller" ||
            pick.zone !== "battlefield" ||
            pick.bind === undefined ||
            pick.allControllers !== undefined ||
            (pick.zoneOwnerId !== undefined &&
                pick.zoneOwnerId !== "controller") ||
            pick.candidates !== undefined
        ) {
            continue;
        }
        const name = pick.bind;
        const exiled = effects.some(
            (op) => op.op === "forEach" && eachMemberOnly([op], name, "exile")
        );
        const returned = effects.some(
            (op) => op.op === "delayedTrigger" && returnsCapturedPicks(op, name)
        );
        if (exiled && returned) out.add(name);
    }
    return out;
}

/** Whether `op` is one half of a blink of `picks` (`ownBlinkedPicks`): the
 *  `forEach` that exiles them, or the delayed trigger that returns them. The
 *  board the first takes off, the second puts back, so each reads nothing. */
export function isOwnBlinkHalf(
    op: EffectOp,
    picks: ReadonlySet<string>
): boolean {
    if (picks.size === 0) return false;
    if (op.op === "forEach") {
        return (
            op.select.set === "bound" &&
            picks.has(op.select.ref) &&
            eachMemberOnly([op], op.select.ref, "exile")
        );
    }
    if (op.op !== "delayedTrigger") return false;
    let returned = false;
    picks.forEach((name) => {
        if (returnsCapturedPicks(op, name)) returned = true;
    });
    return returned;
}

/** Whether `op` is a phase-boundary delayed trigger whose whole body returns
 *  the picks bound as `name`, captured under any name. */
function returnsCapturedPicks(
    op: Extract<EffectOp, { op: "delayedTrigger" }>,
    name: string
): boolean {
    if (!PHASE_BOUNDARY_TIMINGS.has(op.timing)) return false;
    const captured = Object.entries(op.capture ?? {})
        .filter(
            ([, source]) =>
                typeof source === "object" &&
                source !== null &&
                (("select" in source &&
                    source.select.set === "bound" &&
                    source.select.ref === name) ||
                    ("ref" in source && source.ref === name))
        )
        .map(([alias]) => alias);
    return captured.some((alias) =>
        eachMemberOnly(op.effects, alias, "return")
    );
}

/** The return of a phased-out permanent, at its controller's next untap step
 *  (CR 702.26a). Not an entering: no enters ability fires (CR 702.26d). */
export const PHASE_IN_RETURN = "phase-in";

/** One card that returns to the battlefield on its own: exiled with a scheduled
 *  delayed trigger, or phased out. And the player it returns under. */
export type PendingReturn = {
    card: CardInstanceState;
    to: string;
    /** When it comes back (issue #7791 — whether the card is back before this
     *  turn's combat). */
    timing: DelayedTriggerTiming | typeof PHASE_IN_RETURN;
};

/** Every card that returns to the battlefield on its own. A phased-out
 *  permanent returns under the player it phased out under (CR 702.26a, 702.26d).
 *  An exiled card is one `state.delayedTriggers` will return.
 *  The recipient is the card's OWNER (a `moveZone` with no `controller` — the
 *  DSL's "under its owner's control") or the delayed trigger's controller
 *  (`controller: "controller"`; CR 603.7e — the player who controlled the
 *  ability that created it); any other recipient is not read. */
export function pendingBattlefieldReturns(state: GameState): PendingReturn[] {
    const out: PendingReturn[] = [];
    // Two triggers naming one card return it once.
    const seen = new Set<string>();
    const triggerList = state.delayedTriggers ?? [];
    for (let i = 0; i < triggerList.length; i++) {
        const trigger = triggerList[i];
        if (!trigger.effects) continue;
        if (!PHASE_BOUNDARY_TIMINGS.has(trigger.timing)) continue;
        battlefieldReturnsIn(trigger.effects).forEach((op, ref) => {
            // Payload keys are stored without the `$` sigil (Convex reserves
            // it), and re-bound with it at fire time.
            const id = trigger.payload[ref.slice(1)];
            if (typeof id !== "string") return;
            const ownerList = state.players;
            for (let i = 0; i < ownerList.length; i++) {
                const owner = ownerList[i];
                const card = owner.exile.find((c) => c.id === id);
                if (!card || seen.has(card.id)) continue;
                seen.add(card.id);
                const timing = trigger.timing;
                if (op.controller === undefined) {
                    out.push({ card, to: card.ownerId, timing });
                } else if (op.controller === "controller") {
                    out.push({ card, to: trigger.controller, timing });
                }
            }
        });
    }
    const bundleList = state.phasedOut ?? [];
    for (let i = 0; i < bundleList.length; i++) {
        const bundle = bundleList[i];
        if (bundle.returnOn.kind !== "untap-cycle") continue;
        const cardList = bundle.cards;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            out.push({
                card,
                to: card.controllerId,
                timing: PHASE_IN_RETURN,
            });
        }
    }
    return out;
}

/** Issue #7791 — the timings whose return fires AFTER this turn's combat
 *  whenever that combat is still ahead: the end step (CR 513), the cleanup
 *  step (CR 514), the end of combat (CR 511), a named player's next end step,
 *  which is never earlier than this turn's, and a non-active player's untap
 *  step (CR 702.26a), which is the only way `returnMissesBlocks` reads it. `next-upkeep`,
 *  `next-draw-step` and `next-main-phase` can fire before the combat (an
 *  exile in the upkeep returning in the draw step) and are not read. */
const AFTER_COMBAT_RETURN_TIMINGS: ReadonlySet<PendingReturn["timing"]> =
    new Set([
        "next-end-step",
        "player-next-turn-end-step",
        "next-end-of-combat",
        "next-cleanup-step",
        PHASE_IN_RETURN,
    ]);

/** The steps of a turn in which no attacker has been declared yet (CR 506.1,
 *  CR 508.1): its combat is still ahead. */
const BEFORE_ATTACKS: ReadonlySet<Phase> = new Set([
    "UNTAP",
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
]);

/** Issue #7791 — the BLOCKER a pending return keeps out of this turn's
 *  combat: a creature returning to a player who is not the active player
 *  (CR 506.2 — the defending player), after a combat that is still ahead, in
 *  which the active player controls a creature able to attack (untapped, not
 *  held by summoning sickness, CR 302.6, no keyword forbidding the attack).
 *  Such a creature is absent from the
 *  only declare-blockers step (CR 509.1) before it returns, so what the
 *  temporary exile took is exactly its block share for this turn — the
 *  quantity a "can't block" restriction prices (`creatureBlockShareRaw`,
 *  issue #5154). `false` in every other shape, fail closed:
 *
 *   * a creature returning to the ACTIVE player misses its attack only if it
 *     could have attacked, and the exiled instance no longer says so — its
 *     tap and summoning-sickness flags reset on the zone change (CR 400.7);
 *   * an opposing LAND exiled on this turn is instant-speed mana denied,
 *     which `flexibility` already reads off the untapped census. */
export function returnMissesBlocks(
    state: GameState,
    ret: PendingReturn
): boolean {
    if (!isCreature(ret.card)) return false;
    if (ret.to === state.activePlayerId) return false;
    if (!AFTER_COMBAT_RETURN_TIMINGS.has(ret.timing)) return false;
    if (!BEFORE_ATTACKS.has(state.phase)) return false;
    const active = state.players.find((p) => p.id === state.activePlayerId);
    return (
        active?.battlefield.some(
            (c) =>
                isCreature(c) &&
                !c.isTapped &&
                !isTapLockedBySummoningSickness(c) &&
                evaluateAttackerKeywords(c).eligible
        ) ?? false
    );
}

/** Issue #7791 — `state` with every card a pending return puts back on the
 *  battlefield standing there, under the player it returns under, untapped
 *  (a permanent enters untapped unless told otherwise, CR 110.5b), or
 *  `undefined` when nothing is pending. The board the turn's end restores,
 *  read by the evaluation where it looks past this turn: the material
 *  aggregates (the mana base, its development, its colour coverage) and the
 *  Danger Clock's race. A land or a blocker in temporary exile is not lost
 *  for good, and reading it so while its body is credited back priced
 *  Flickerwisp's exile of a Hill Giant as the opponent's curve and clock
 *  gone. Shallow, like `sweptAggregateNetLoss`'s "after" board
 *  (`evaluate.ts`). */
export function stateWithPendingReturns(
    state: GameState
): GameState | undefined {
    const returning = pendingBattlefieldReturns(state);
    if (returning.length === 0) return undefined;
    return {
        ...state,
        players: state.players.map((p) => {
            const mine = returning.filter((r) => r.to === p.id);
            if (mine.length === 0) return p;
            return {
                ...p,
                battlefield: p.battlefield.concat(
                    mine.map((r) => ({
                        ...r.card,
                        controllerId: p.id,
                        isTapped: false,
                    }))
                ),
            };
        }),
    };
}
