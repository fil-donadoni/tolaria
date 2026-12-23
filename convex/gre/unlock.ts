// Unlocking and locking the halves of a permanent split card (CR 709.5e–g,
// ADR 0123 §4).
//
// 709.5e A player who controls a permanent that has one or more locked halves
//        may pay the mana cost of a locked half of that permanent to give that
//        permanent the appropriate unlocked designation. This cost is referred
//        to as an "unlock cost." This is a special action (see rule 116). A
//        player can take this action any time they have priority and the
//        stack is empty during a main phase of their turn.
// 709.5f To unlock half of a permanent, a player chooses a locked half of that
//        permanent, and that permanent is given the appropriate unlocked
//        designation.
// 709.5g To lock half of a permanent, a player chooses an unlocked half of
//        that permanent, and that permanent loses the appropriate unlocked
//        designation.
//
// The designations ride the presented definition id (ADR 0123 §1), so giving
// or removing one is a layer-1 identity swap in place: the
// `faceDown` / `transform` idiom, through
// `rebuildCopiableValuesAndReplayOverlays`. The special action is the morph
// shape (`gre/morph.ts`) with the sorcery-window gate: the cost is solved and
// paid server-side in one shot by the shared auto-tap solver, so the Move
// carries no tap plan.
import { tryGetDefinition } from "../cards";
import {
    lockStateDefinitionId,
    SPLIT_HALF_SIDES,
    type SplitHalfSide,
    unlockedSidesOfPresentedId,
} from "../cards/splitCard";
import type { CardDefinition, GameEvent, ManaCost } from "../cards/types";
import type { AutoTapPlan } from "./autoTap";
import { withdrawFullText } from "./fullText";
import { rebuildCopiableValuesAndReplayOverlays } from "./identitySwap";
import { isSorceryTimingFor } from "./phases";
import { checkStateBasedActionsAfterSpecialAction } from "./sba";
import {
    paySpecialActionManaCost,
    specialActionPaymentPlan,
} from "./specialActionPayment";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import { getPlayer } from "./state";

/** CR 709.5c — the lock state of `card`: its printed parent and the halves
 *  holding an unlocked designation, or `undefined` when `card` is not a
 *  permanent split card presenting a lock state (a face-down permanent
 *  presents its sentinel and has none). */
export function halfLockStateOf(
    card: CardInstanceState
): { parent: CardDefinition; unlocked: SplitHalfSide[] } | undefined {
    if (card.faceDown) return undefined;
    const presentedId = (card.card as { id?: string }).id;
    if (!presentedId) return undefined;
    const state = unlockedSidesOfPresentedId(
        presentedId,
        tryGetDefinition(presentedId) ?? undefined
    );
    if (!state) return undefined;
    const parent = tryGetDefinition(state.parentId);
    if (!parent?.splitHalves) return undefined;
    return { parent, unlocked: state.unlocked };
}

/** CR 709.5c — the halves of `card` that are LOCKED (no unlocked
 *  designation), in printed order. Empty for anything that is not a
 *  permanent split card. */
export function lockedHalvesOf(card: CardInstanceState): SplitHalfSide[] {
    const lock = halfLockStateOf(card);
    if (!lock) return [];
    return SPLIT_HALF_SIDES.filter((side) => !lock.unlocked.includes(side));
}

/** CR 709.5c — the halves of `card` that are UNLOCKED, in printed order. */
export function unlockedHalvesOf(card: CardInstanceState): SplitHalfSide[] {
    return halfLockStateOf(card)?.unlocked.slice() ?? [];
}

/** The printed name of `side` of `card`'s parent — the label a player
 *  chooses a half by (CR 709.5f/g). */
export function halfNameOf(
    card: CardInstanceState,
    side: SplitHalfSide
): string | undefined {
    return halfLockStateOf(card)?.parent.splitHalves?.[side === "left" ? 0 : 1]
        .name;
}

/** CR 709.5e — the unlock cost of `side`: the mana cost of that half, or
 *  `undefined` when the half is not locked or prints no mana cost (CR 118.6:
 *  an absent mana cost is unpayable). */
export function unlockCostOf(
    card: CardInstanceState,
    side: SplitHalfSide
): ManaCost | undefined {
    const lock = halfLockStateOf(card);
    if (!lock || lock.unlocked.includes(side)) return undefined;
    return lock.parent.splitHalves?.[side === "left" ? 0 : 1].manaCost;
}

/** The auto-tap plan that pays `side`'s unlock cost, or `null` when it cannot
 *  be paid. Shared by {@link canUnlockHalf} and the two commits, so "the
 *  action is offered" and "the payment succeeds" are one decision. */
export function unlockPaymentPlan(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    side: SplitHalfSide
): AutoTapPlan | null {
    const cost = unlockCostOf(card, side);
    if (!cost) return null;
    return specialActionPaymentPlan(state, player, cost);
}

/** CR 709.5e / 116.2 — true iff `player` may take the unlock special action
 *  on `side` of `card` right now: a permanent they CONTROL with that half
 *  locked, while they hold priority in a main phase of their own turn with
 *  the stack empty (`isSorceryTimingFor`, the caster-aware form), outside any
 *  pending payment or choice, with the unlock cost affordable.
 *
 *  Single source of truth for the Bot enumerator (`moves.ts`), the wire
 *  affordance (`unlockableHalves` on the battlefield card,
 *  `gameProjections.ts`) and the `unlockHalf` mutation. */
export function canUnlockHalf(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    side: SplitHalfSide
): boolean {
    if (!isSorceryTimingFor(state, player.id)) return false;
    if (card.controllerId !== player.id) return false;
    if (card.zone !== "battlefield") return false;
    if (
        state.pendingCast ||
        state.pendingActivation ||
        state.pendingCompanionPay ||
        state.pendingTarget ||
        (state.pendingChoices && state.pendingChoices.length > 0)
    ) {
        return false;
    }
    return unlockPaymentPlan(state, player, card, side) !== null;
}

/** The halves of `card` that `player` may unlock right now (CR 709.5e). */
export function unlockableHalvesOf(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): SplitHalfSide[] {
    return lockedHalvesOf(card).filter((side) =>
        canUnlockHalf(state, player, card, side)
    );
}

/** Every (permanent, half) pair `player` may unlock right now — one place the
 *  enumerator and the tests read, so "which halves offer the action" is never
 *  re-derived. */
export function unlockableHalves(
    state: GameState,
    player: PlayerState
): { card: CardInstanceState; side: SplitHalfSide }[] {
    const out: { card: CardInstanceState; side: SplitHalfSide }[] = [];
    const list = player.battlefield;
    for (let i = 0; i < list.length; i++) {
        const card = list[i];
        const sides = unlockableHalvesOf(state, player, card);
        for (let j = 0; j < sides.length; j++) {
            out.push({ card, side: sides[j] });
        }
    }
    return out;
}

/** CR 709.5c / 613.1a — present `card` under the lock state naming
 *  `unlocked`: the designations ride the presented id (ADR 0123 §1), so this
 *  is a layer-1 identity swap IN PLACE — the same object (CR 400.7 needs a zone
 *  change), its own layers 2–7 replayed on top, as a transform does. A no-op
 *  for a permanent that is not a permanent split card, or whose lock state
 *  already is `unlocked`. Returns whether the presented id changed. */
export function setUnlockedHalves(
    state: GameState,
    card: CardInstanceState,
    unlocked: readonly SplitHalfSide[]
): boolean {
    const lock = halfLockStateOf(card);
    if (!lock) return false;
    const targetId = lockStateDefinitionId(lock.parent.id, unlocked);
    if (targetId === (card.card as { id?: string }).id) return false;
    const def = tryGetDefinition(targetId);
    if (!def) return false;
    // CR 613.1c — a full-text effect (layer 3) is withdrawn before layer 1
    // changes under it; the next sync re-applies it over the new identity.
    withdrawFullText(state, card);
    card.card = { id: def.id };
    rebuildCopiableValuesAndReplayOverlays(state, card, {
        types: def.types.slice(),
        subtypes: (def.subtypes ?? []).slice(),
        power: def.power,
        toughness: def.toughness,
        staticAbilities: (def.staticAbilities ?? []).slice(),
    });
    queueUnlockDesignationEvents(state, card, lock.unlocked);
    return true;
}

/** CR 709.5h / 709.5i — THE one emitter of the unlock events (ADR 0123 §5).
 *  Compares the designations `card` held BEFORE (`before`; `[]` for a
 *  permanent entering the battlefield) with the ones its presented id names
 *  now, and queues one `PERMANENT_HALF_UNLOCKED` per door GAINED — "regardless
 *  of whether it was given that designation while entering the battlefield or
 *  after" (CR 709.5h) — then `PERMANENT_FULLY_UNLOCKED` when the permanent now
 *  holds both and did not before (CR 709.5i). A lost designation (CR 709.5g)
 *  queues nothing: no rule names a lock trigger.
 *
 *  Called at the two places the presented id gains a designation: the
 *  in-place swap ({@link setUnlockedHalves} — the special action and the
 *  unlock effects) and the CR 709.5d entry (`state.ts`). Never from the action
 *  that caused the grant. */
export function queueUnlockDesignationEvents(
    state: GameState,
    card: CardInstanceState,
    before: readonly SplitHalfSide[]
): void {
    const after = unlockedHalvesOf(card);
    const gained = after.filter((side) => !before.includes(side));
    if (gained.length === 0) return;
    const events: GameEvent[] = gained.map((side) => ({
        type: "PERMANENT_HALF_UNLOCKED",
        permanentId: card.id,
        controllerId: card.controllerId,
        side,
    }));
    // A door was gained, so the pre-state lacked one: holding both now is
    // CR 709.5i's "gets the other" or "gains both".
    if (after.length === SPLIT_HALF_SIDES.length) {
        events.push({
            type: "PERMANENT_FULLY_UNLOCKED",
            permanentId: card.id,
            controllerId: card.controllerId,
        });
    }
    state.pendingEvents = (state.pendingEvents ?? []).concat(events);
}

/** CR 709.5e/5f — give `card` the unlocked designation of `side`. */
export function unlockHalfOf(
    state: GameState,
    card: CardInstanceState,
    side: SplitHalfSide
): boolean {
    const lock = halfLockStateOf(card);
    if (!lock || lock.unlocked.includes(side)) return false;
    return setUnlockedHalves(state, card, [...lock.unlocked, side]);
}

/** CR 709.5g — `card` loses the unlocked designation of `side`. */
export function lockHalfOf(
    state: GameState,
    card: CardInstanceState,
    side: SplitHalfSide
): boolean {
    const lock = halfLockStateOf(card);
    if (!lock || !lock.unlocked.includes(side)) return false;
    return setUnlockedHalves(
        state,
        card,
        lock.unlocked.filter((s) => s !== side)
    );
}

/** The whole CR 709.5e special action as a PURE state transition: re-check
 *  legality, pay the unlock cost, give the designation, restart the pass
 *  cycle and keep priority with the actor (CR 116.3). Nothing is put on the
 *  stack, so no player can respond to the unlock itself (CR 116). Throws on
 *  every illegal input; the `unlockHalf` mutation adds only auth, the clone
 *  and the save. */
export function applyUnlockHalf(
    state: GameState,
    playerId: string,
    cardInstanceId: string,
    side: SplitHalfSide
): void {
    const player = getPlayer(state, playerId);
    const card = player.battlefield.find((c) => c.id === cardInstanceId);
    if (!card) throw new Error("Permanent not found");
    if (!canUnlockHalf(state, player, card, side)) {
        throw new Error("Can't unlock that half right now");
    }
    const plan = unlockPaymentPlan(state, player, card, side);
    const cost = unlockCostOf(card, side);
    if (plan === null || cost === undefined) {
        throw new Error("Can't afford the unlock cost");
    }
    paySpecialActionManaCost(state, player, cost, plan);
    unlockHalfOf(state, card, side);
    checkStateBasedActionsAfterSpecialAction(state, playerId);
}

/** CR 709.5e — the unlock special action inside a search sandbox. The coarse
 *  mana model every sandboxed special action uses (`turnFaceUpInSearch`,
 *  `gre/applyMove.ts`): taps the planned sources without draining the pool —
 *  legality and affordability were established by {@link canUnlockHalf} at
 *  enumeration time. The caller owns SBAs and the priority bookkeeping. */
export function unlockHalfInSearch(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    side: SplitHalfSide
): void {
    const card = player.battlefield.find((c) => c.id === cardInstanceId);
    if (!card) return;
    const plan = unlockPaymentPlan(state, player, card, side);
    if (plan) {
        const tapped = new Set(plan.map((step) => step.cardId));
        const srcList = player.battlefield;
        for (let i = 0; i < srcList.length; i++) {
            const src = srcList[i];
            if (tapped.has(src.id)) src.isTapped = true;
        }
    }
    unlockHalfOf(state, card, side);
}
