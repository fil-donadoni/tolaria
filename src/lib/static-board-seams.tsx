// The inert seams a read-only board injects (issue #11452): a GRE position
// drawn to be LOOKED at — the admin disagreement review — with nothing on it
// that acts.
//
// `BoardSurface`'s subtree reaches the GRE through four seams the Manual Board
// opened (PRD #2162): the battlefield and player interaction hooks, the pile
// actions and the GameContext. Absent, each falls back to the REAL hook, which
// calls `api.game.*` mutations against the context's `gameId` — here a game
// that does not exist. So every seam is supplied, and every one answers
// "nothing to do": no click handler fires, no menu lists a verb, no pile offers
// a draw. Opening a pile to read it is the pile's own view state, untouched.
//
// The projection is the other half (`convex/verdictPositionView.ts`): it is
// made for a viewer who is no player, so no card carries a legal action and
// the affordances that read them (a flashback button, an exile cast) render
// nothing.

import type { BattlefieldInteractionHook } from "~/hooks/useBattlefieldInteractionContext";
import type { PileActionsSource } from "~/hooks/usePileActionsContext";
import type { PlayerInteractionHook } from "~/hooks/usePlayerInteractionContext";
import type { CardVisualState } from "~/types/battlefield";

const STATIC_VISUAL: CardVisualState = {
    interactive: false,
    enabled: false,
    dimmed: false,
    combatOffset: "",
    ringClass: "",
    badge: null,
};

const noop = () => {};

/** Every permanent drawn as it stands: no ring, no badge, no click. */
export const staticBattlefieldInteraction: BattlefieldInteractionHook = () => ({
    getVisualState: () => STATIC_VISUAL,
    canInteract: () => false,
    handleClick: noop,
    getActivatable: () => [],
    getClickPlan: () => ({ kind: "today" }),
    handleActivateAbility: noop,
    isSelectingOnThisBoard: false,
    overlays: <></>,
    clicksInert: true,
});

/** A nameplate that only shows: not targetable, no life edit, no menu.
 *  `isMe` names the deciding seat, the one drawn at the bottom. */
export function makeStaticPlayerInteraction(
    deciderId: string
): PlayerInteractionHook {
    return (player) => ({
        isMe: player.id === deciderId,
        hasPriority: false,
        isTargetable: false,
        isDamageTargetPickable: false,
        isPlayerPicked: false,
        isDivideTarget: false,
        divideAssigned: 0,
        divideCanPlus: false,
        incDivide: noop,
        decDivide: noop,
        handleClick: noop,
    });
}

/** No pile lists a verb (draw, mill, exile …); opening it still shows it. */
export const staticPileActions: PileActionsSource = () => [];
