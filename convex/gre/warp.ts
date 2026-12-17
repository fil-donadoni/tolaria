// Warp (CR 702.185) — a keyword that lets a card be cast from hand for a
// cheaper alternative cost, takes the permanent away again at the beginning of
// the next end step, and leaves the card castable from exile from the FOLLOWING
// turn onward, for as long as it stays there.
//
// 702.185a Warp represents two static abilities that function while the card
//          with warp is on the stack, one of which may create a delayed
//          triggered ability. "Warp [cost]" means "You may cast this card from
//          your hand by paying [cost] rather than its mana cost" and "If this
//          spell's warp cost was paid, exile the permanent this spell becomes
//          at the beginning of the next end step. Its owner may cast this card
//          after the current turn has ended for as long as it remains exiled."
//          Casting a spell for its warp cost follows the rules for paying
//          alternative costs in rules 601.2b and 601.2f-h.
// 702.185b Some effects refer to "warped" cards in exile. A warped card in
//          exile is one that was exiled by the delayed triggered ability
//          created by a warp ability.
// 702.185c Some effects refer to whether "a spell was warped this turn." This
//          means that a spell was cast for its warp cost this turn.
//
// Three halves, three homes:
//   1. The alternative CAST cost is cost-system infra, not this file:
//      `CardDefinition.warp` reuses the `AlternativeCost` shape verbatim (the
//      `dash` precedent — a pure MANA leg), is resolved by
//      `getAlternativeCost` / `affordableAlternativeCosts`
//      (`gre/alternativeCost.ts`) alongside every other alt cost, and is
//      identified at cast commit by reference so the resulting stack item is
//      stamped `warped: true` (`convex/game.ts`, and the cast-mode census
//      `gre/castMode.ts` for the two search executors). That flag rides onto
//      the entering permanent for free — a stack item IS its
//      `CardInstanceState`, the same object, the `evoked`/`dashed` precedent.
//   2. The delayed EXILE is this file, scheduled the moment the permanent
//      enters (`scheduleWarpExile`, called from `finalizeSpellResolution`) and
//      fired by the delayed-trigger infra at the next end step.
//   3. The RECAST permission is derived from the `warpExiledOnTurn` designation
//      at read time, never written into the `castableFromExile*` grant record,
//      so it and a grant coexist. The one shared authority is
//      `exileCastPermission` (`gre/castCost.ts`), which every consumer reads.
//
// Why engine infra and not a `warpTrigger` DSL template the way Dash is
// (`convex/cards/abilities/dash.ts`): CR 400.7. The ability exiles "the
// permanent this spell BECOMES", so at fire time it must decide whether the
// object standing under that id is still the same one — a permanent that left
// the battlefield and returned is a NEW object and must not be chased — and no
// check-time predicate available to a delayed body can ask that question. The
// answer lives in the marker itself: `resetBattlefieldTransientState` clears
// `warped` on the way out, so "still on the battlefield under this id AND still
// `warped`" is exactly CR 400.7's "the same object", in one line. The scheduling
// and firing shape is otherwise Rebound's verbatim (`gre/rebound.ts`): a
// `DelayedTriggerInstance` marker (`warpCardInstanceId`), a synthetic StackItem
// built at fire time (`buildWarpExileTrigger`, `gre/triggers.ts`), and an
// engine-owned resolution branch in `resolveTopOfStackInner`.
import { tryGetDefinition } from "../cards";
import type { CardInstanceState, GameState } from "./state";
import { removePermanentTo } from "./state";

/** CR 702.185 — true iff `def`'s card declares the `warp` keyword. Read off the
 *  registry rather than off a live instance, so it answers for a card in any
 *  zone. The COST half is `CardDefinition.warp`; a card declaring the keyword
 *  without one is a definition bug the Mechanics Registry guard (Guard A) and
 *  the card's own `warp` field together make loud. */
export function hasWarp(cardId: string | undefined): boolean {
    if (!cardId) return false;
    return tryGetDefinition(cardId)?.staticAbilities?.includes("warp") ?? false;
}

/** CR 702.185a — the second static ability, at the moment it can first do
 *  anything: the warp spell has resolved and the permanent it became has just
 *  entered, so "if this spell's warp cost was paid" is decided (the `warped`
 *  marker rode the stack item onto the permanent) and the delayed triggered
 *  ability is created.
 *
 *  Called from `finalizeSpellResolution` (`gre/state.ts`) at the battlefield
 *  entry, and a no-op for a permanent whose spell paid any other cost. The
 *  instance is scheduled EVEN IF the permanent is destroyed in response: the
 *  ability was created by the resolving spell, it triggers at the next end step
 *  regardless, and it simply finds nothing to exile (CR 603.10) — which is why
 *  the liveness question belongs at fire time and not here.
 *
 *  The subject is named by `warpCardInstanceId` alone. `watchInstanceId` is NOT
 *  set: that field belongs to the `leaves-battlefield` timing, and this
 *  instance's timing is `next-end-step`. */
export function scheduleWarpExile(
    state: GameState,
    permanent: CardInstanceState
): void {
    scheduleCastModeDeparture(state, permanent, WARP_EXILE_TRIGGER_ID);
}

/** CR 702.109a — Dash's second static ability, created at the same moment and
 *  by the same rule as Warp's (CR 608.3g): "If this spell's dash cost was paid,
 *  return the permanent this spell becomes to its owner's hand at the beginning
 *  of the next end step". Called from `finalizeSpellResolution` as the
 *  permanent is put onto the battlefield, a no-op for a spell whose dash cost
 *  was not paid, and nothing uses the stack until the end step (CR 603.7).
 *
 *  Same instance shape as Warp's, told apart only by `triggerId`: at fire time
 *  the subject carries `dashed` or `warped`, never both (one alternative cost
 *  per cast), and `resolveTopOfStackInner` asks whichever marker it holds. */
export function scheduleDashReturn(
    state: GameState,
    permanent: CardInstanceState
): void {
    scheduleCastModeDeparture(state, permanent, DASH_RETURN_TRIGGER_ID);
}

/** One delayed triggered ability "at the beginning of the next end step" about
 *  the permanent a cast-mode spell became (Warp CR 702.185a, Dash CR 702.109a).
 *
 *  CR 603.7d — "the controller of that delayed triggered ability is the player
 *  who controlled that spell as it resolved", which for a permanent spell is
 *  the player it entered under (CR 110.2). NOT the owner: Warp's "its OWNER may
 *  cast this card" governs the PERMISSION the ability grants, not the ability
 *  itself, and the two genuinely differ for a spell cast by a non-owner
 *  (issue #3000). `applyWarpExile` reads the owner off the exiled card for the
 *  grant, so each clause answers about its own player. */
function scheduleCastModeDeparture(
    state: GameState,
    permanent: CardInstanceState,
    triggerId: string
): void {
    state.nextDelayedSeq = (state.nextDelayedSeq ?? 0) + 1;
    state.delayedTriggers = [
        ...(state.delayedTriggers ?? []),
        {
            id: `delayed-${state.nextDelayedSeq}`,
            sourceCardId: (permanent.card as { id?: string }).id ?? "",
            triggerId,
            controller: permanent.controllerId,
            timing: "next-end-step",
            payload: {},
            warpCardInstanceId: permanent.id,
        },
    ];
}

/** The `triggerId` every warp delayed instance carries. No card definition
 *  declares a `delayedTriggers` entry under it — the body is this module — but
 *  the field is not optional on the instance, and a stable id is what makes a
 *  scheduled warp exile recognisable in a serialized state. */
export const WARP_EXILE_TRIGGER_ID = "warp-exile";

/** The `triggerId` of a scheduled Dash return (CR 702.109a); same reasoning as
 *  {@link WARP_EXILE_TRIGGER_ID}. */
export const DASH_RETURN_TRIGGER_ID = "dash-return";

/** CR 702.185a resolution — "exile the permanent this spell becomes … its owner
 *  may cast this card after the current turn has ended for as long as it
 *  remains exiled".
 *
 *  `permanentId` is the instance the trigger was scheduled against. CR 400.7 is
 *  decided by the two-part find below, and the second half is the load-bearing
 *  one: a permanent that LEFT the battlefield is gone (nothing happens, CR
 *  603.10), and one that left and RETURNED is a new object whose `warped` marker
 *  `resetBattlefieldTransientState` cleared on the way out — so it is found by
 *  id and rejected by the marker, and the original trigger does not chase it.
 *
 *  Returns true iff a permanent was actually exiled. */
export function applyWarpExile(state: GameState, permanentId: string): boolean {
    const subject = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === permanentId && c.warped === true);
    if (!subject) return false;
    // CR 701.13 / 603.10 — the SAME battlefield-departure funnel every other
    // exile effect uses, never a hand-rolled splice: aura/equipment cleanup (CR
    // 704.5m/n), counter loss (CR 122.1e), the PERMANENT_LEFT event that
    // leaves-the-battlefield triggers read, an `exileOnLeave` redirect and the
    // CR 400.7 transient-state reset all live behind it — including the
    // `warped` clear itself, which is why the marker is read ABOVE this call.
    const moved = removePermanentTo(state, permanentId, "exile");
    if (!moved || moved.zone !== "exile") return false;
    // CR 702.185b — "a warped card in exile is one that was exiled by the
    // delayed triggered ability created by a warp ability". This IS that
    // ability, and this is the only moment the fact is observable.
    // CR 702.185a — "its owner may cast this card AFTER THE CURRENT TURN HAS
    // ENDED for as long as it remains exiled": the turn is what the permission
    // is derived from. The recast is an ordinary cast for the printed mana cost
    // and it is not "cast from your hand", so it never warps again and schedules
    // no second exile.
    moved.warpExiledOnTurn = state.turn;
    return true;
}

/** CR 702.109a resolution — "return the permanent this spell becomes to its
 *  owner's hand". `permanentId` is the instance the ability was created
 *  against; CR 400.7 is the same two-part find as Warp's: gone is nothing
 *  (CR 603.10), and one that left and RETURNED is a new object whose `dashed`
 *  marker `resetBattlefieldTransientState` cleared on the way out. The
 *  haste, a static conditional on the same marker, is not asked here: an effect
 *  that removed all abilities removed it, and the return stands (CR 613.1f).
 *
 *  Returns true iff a permanent was actually returned. */
export function applyDashReturn(
    state: GameState,
    permanentId: string
): boolean {
    const subject = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === permanentId && c.dashed === true);
    if (!subject) return false;
    // The funnel every bounce uses: it lands in the card's OWNER's hand.
    const moved = removePermanentTo(state, permanentId, "hand");
    return moved !== null && moved.zone === "hand";
}
