// CR 701.4 — Behold (issue #10531).
//
// "Behold a [quality]" means "Reveal a [quality] card from your hand or choose
// a [quality] permanent you control on the battlefield" (CR 701.4a). The
// action is offered through the may-pay decision as the may-pay-only
// `MayPayLegs.behold` leg (`cards/types.ts` `BeholdCost`): the land-entry
// pay-choice ("As this land enters, you may behold a Jace. If you don't, this
// land enters tapped") and the `mayPay` Op ("you may behold a Dragon. If you
// do, …"). CR 701.4b ("if a [quality] was beheld") is the may-pay's own
// recorded answer: the quality is judged here, once, as the action is taken,
// and nothing re-reads it later.
//
// This module is the ONE authority on WHICH objects can be and are beheld. It
// is pure and reads only the zones it is handed, so the server (`gre/state.ts`
// hands it the live board), the UI's Pay gate and the client Brain (both hand
// it the projected board, ADR 0074) price and pick the leg identically.
//
// WHICH objects: the player's (CR 701.4a: "reveal … or choose"). Choosing a
// permanent shows nothing the table does not already see, while revealing a
// card from hand hands every opponent hidden information (CR 701.20a) — so a
// permanent is the DOMINANT pick and is taken first, without a prompt, the
// way the engine settles every choice with no real branch (ADR 0003). Among
// permanents the pick changes nothing (behold leaves each where it is). The
// one real choice is WHICH hand cards to show once the permanents run short:
// the player is asked exactly when two candidate cards would show different
// cards (distinct definitions) and not all of them have to be shown.

import { tryGetDefinition } from "../cards";
import { matchesPermanentFilter } from "../cards/filters";
import type { FilterMatchContext, MatchablePermanent } from "../cards/filters";
import type { BeholdCost } from "../cards/types";
export { beholdLegText } from "../cards/abilities/upkeepCostLabel";
import { resolveZoneCharacteristics } from "./zoneCharacteristics";

/** The minimal hand-card shape behold reads: the instance id and the
 *  definition id the registry resolves. `CardInstanceState` (server) and the
 *  projected wire card (client) both satisfy it — the may-pay hand leg's
 *  `MayPayHandCard` shape. */
export type BeholdHandCard = { id: string; card: { id?: string } };

/** CR 701.4a — does a card IN HAND have the quality? Read off the card's
 *  characteristics in that zone (CR 113.6c: a static ability that functions
 *  from the hand overrides the printed type line), through the same
 *  permanent-filter matcher the battlefield half uses, so "a Jace" means one
 *  thing on both halves. Fail-closed on an unknown definition. */
export function handCardHasBeholdQuality(
    card: BeholdHandCard,
    leg: BeholdCost
): boolean {
    const defId = card.card.id;
    const def = defId ? tryGetDefinition(defId) : null;
    if (!def) return false;
    const zc = resolveZoneCharacteristics(def, "hand");
    const shape: MatchablePermanent = {
        id: card.id,
        name: def.name,
        types: zc?.types ?? def.types,
        subtypes: zc?.subtypes ?? def.subtypes ?? [],
        supertypes: def.supertypes ?? [],
        staticAbilities: def.staticAbilities ?? [],
    };
    return matchesPermanentFilter(shape, leg.filter);
}

/** CR 701.4a — the hand cards that could be revealed to behold. */
export function beholdHandCandidates<T extends BeholdHandCard>(
    hand: readonly T[],
    leg: BeholdCost
): T[] {
    return hand.filter((c) => handCardHasBeholdQuality(c, leg));
}

/** CR 701.4a — the permanents the beholder controls that could be chosen.
 *  `battlefield` is the beholder's own battlefield ("a [quality] permanent you
 *  control"); `ctx` carries the live readers (colours, supertypes) the caller
 *  resolves, exactly as for the may-pay permanent leg. */
export function beholdPermanentCandidates<T extends MatchablePermanent>(
    battlefield: readonly T[],
    leg: BeholdCost,
    ctx?: FilterMatchContext
): T[] {
    return battlefield.filter((c) =>
        matchesPermanentFilter(c, leg.filter, ctx)
    );
}

/** The candidate objects of one behold, split by the half of CR 701.4a each
 *  belongs to. Ids only: every consumer past candidate discovery reads ids. */
export type BeholdCandidates = {
    permanentIds: string[];
    hand: BeholdHandCard[];
};

/** CR 701.4a — the player can behold iff `count` DISTINCT objects with the
 *  quality exist across the two halves (CR 118.3's "can't pay a cost without
 *  the resources" reading of an all-or-nothing action). */
export function canBeholdFrom(
    candidates: BeholdCandidates,
    leg: BeholdCost
): boolean {
    return candidates.permanentIds.length + candidates.hand.length >= leg.count;
}

/** How many hand cards the beholder must PICK — `0` when there is no real
 *  choice: the permanents (the dominant half) cover the count, the hand holds
 *  no more candidates than are needed, or every candidate card is the same
 *  card (one definition — showing either shows the same thing). */
export function beholdHandPickCount(
    candidates: BeholdCandidates,
    leg: BeholdCost
): number {
    const need = leg.count - candidates.permanentIds.length;
    if (need <= 0) return 0;
    if (candidates.hand.length <= need) return 0;
    const defs = new Set(candidates.hand.map((c) => c.card.id ?? c.id));
    return defs.size > 1 ? need : 0;
}

/** The hand cards the beholder may pick from, or `[]` when no pick is owed
 *  ({@link beholdHandPickCount} is 0). */
export function beholdHandPickCandidateIds(
    candidates: BeholdCandidates,
    leg: BeholdCost
): string[] {
    return beholdHandPickCount(candidates, leg) > 0
        ? candidates.hand.map((c) => c.id)
        : [];
}

/** True when `handIds` is a legal pick: exactly the owed count of distinct
 *  candidate hand cards. Only meaningful while a pick is owed. */
export function beholdHandPickLegal(
    candidates: BeholdCandidates,
    leg: BeholdCost,
    handIds: readonly string[]
): boolean {
    const need = beholdHandPickCount(candidates, leg);
    if (handIds.length !== need) return false;
    if (new Set(handIds).size !== handIds.length) return false;
    const legal = new Set(candidates.hand.map((c) => c.id));
    return handIds.every((id) => legal.has(id));
}

/** CR 701.4a — the objects actually beheld: the permanents first (the
 *  dominant half — nothing hidden is shown), then hand cards, the player's
 *  `handIds` when a pick was owed and given, else the candidates in hand
 *  order. `undefined` when the behold cannot be performed. Returns the two
 *  halves apart because only the hand half has a consequence (the reveal). */
export function beholdSelection(
    candidates: BeholdCandidates,
    leg: BeholdCost,
    handIds?: readonly string[]
): { permanentIds: string[]; revealedIds: string[] } | undefined {
    if (!canBeholdFrom(candidates, leg)) return undefined;
    const permanentIds = candidates.permanentIds.slice(0, leg.count);
    const need = leg.count - permanentIds.length;
    if (need === 0) return { permanentIds, revealedIds: [] };
    const picked =
        handIds &&
        handIds.length > 0 &&
        beholdHandPickLegal(candidates, leg, handIds)
            ? handIds.slice()
            : candidates.hand.slice(0, need).map((c) => c.id);
    return { permanentIds, revealedIds: picked };
}
