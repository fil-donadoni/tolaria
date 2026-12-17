import type { Player } from "~/types/game";
import type { PlayerInteraction } from "~/hooks/usePlayerInteraction";
import { usePlayerInteractionHook } from "~/hooks/usePlayerInteractionContext";
import { useGameContext } from "~/hooks/useGameContext";
import { isUnderAttack, seatMedallionRing } from "~/lib/board-chrome-v4";
import { useViewportMode, type ViewportMode } from "~/hooks/useViewportMode";
import {
    PORTRAIT_OPPONENT_SEAT_ANCHOR,
    PORTRAIT_VIEWER_CHROME_BOTTOM,
} from "~/lib/portrait-board-bands";
import {
    LANDSCAPE_OPPONENT_SEAT_ANCHOR,
    LANDSCAPE_VIEWER_SEAT_ANCHOR,
} from "~/lib/landscape-board-bands";
import {
    DESKTOP_OPPONENT_SEAT_ANCHOR,
    DESKTOP_VIEWER_SEAT_ANCHOR,
} from "~/lib/desktop-board-bands";
import PlayerNameplate from "./player-nameplate";
import PhoneSeatRing from "./phone-seat-ring";
import PlayerManaPool from "./player-mana-pool";
import PlayerGrantedAbilities from "./player-granted-abilities";
import ViewerRoundDeadline from "./viewer-round-deadline";

type BoardPlayerProps = {
    player: Player;
    /** Anchor on the top edge (opponent) vs the bottom edge (viewer). */
    side: "top" | "bottom";
};

/** Where this seat's chrome anchors on the board, per viewport.
 *
 *  - **desktop**: the full medallion in the left corner of its edge
 *    (issue #13159); the hand bands start right of it.
 *  - **portrait** (issue #13112, layout A): the opponent's ring sits at the
 *    end of their hand strip, left of the piles column — the strip gives up
 *    that room (`PORTRAIT_OPPONENT_HAND_BAND`), so the ring covers no card.
 *    The viewer's ring is the bar's life tab (`controller-life-tab.tsx`); the
 *    board keeps only their floating chrome, pinned to the hand band's top
 *    edge.
 *  - **landscape-compact** (layout B): both rings in the 4rem left rail,
 *    stacked around the midline. Every band is inset by the rail, so nothing
 *    placed in it can overlap a card. */
function seatAnchorClass(side: "top" | "bottom", mode: ViewportMode): string {
    if (mode === "landscape-compact")
        return side === "top"
            ? LANDSCAPE_OPPONENT_SEAT_ANCHOR
            : LANDSCAPE_VIEWER_SEAT_ANCHOR;
    if (mode === "portrait")
        return side === "top"
            ? PORTRAIT_OPPONENT_SEAT_ANCHOR
            : `play-area-center-x -translate-x-1/2 ${PORTRAIT_VIEWER_CHROME_BOTTOM}`;
    return side === "top"
        ? DESKTOP_OPPONENT_SEAT_ANCHOR
        : DESKTOP_VIEWER_SEAT_ANCHOR;
}

/** The viewer's floating chrome: the mana pool plus the player-level
 *  granted-ability controls (issue #2691) and, in a Limited round, its
 *  deadline on a phone (the plaque that carried it is not drawn there).
 *
 *  A zero-height box with an `absolute` stack, so the seat wrapper's in-flow
 *  height stays the plaque's (or ring's) own. `above` grows the stack upward
 *  from the box (desktop, portrait); `below` hangs it under the box
 *  (landscape's rail, where above is the opponent's ring).
 *
 *  `pointer-events-none` on the stack, `pointer-events-auto` on the buttons
 *  themselves (`player-granted-abilities.tsx`): chrome floating over the
 *  battlefield must never swallow a tap meant for the card underneath.
 *
 *  `PlayerGrantedAbilities` is mounted only when the seat holds a grant: it
 *  subscribes to `activatePlayerAbility`, and every seat renders on every
 *  frame, so an unconditional mount would make a Convex client a hard
 *  requirement of the seat chrome (`player-interaction-injection.test.tsx`
 *  renders this tree with no provider). */
function viewerFloatingChrome(
    player: Player,
    placement: "above" | "below",
    phone: boolean
) {
    const grants = player.grantedAbilities?.length ? (
        <PlayerGrantedAbilities player={player} />
    ) : null;
    const deadline = phone ? (
        <ViewerRoundDeadline playerId={player.id} />
    ) : null;
    if (placement === "below") {
        return (
            <div className="relative h-0">
                <div className="pointer-events-none absolute left-0 top-1 flex flex-col items-start gap-1">
                    {deadline}
                    {grants}
                    <div className="relative w-full">
                        <PlayerManaPool player={player} placement="below" />
                    </div>
                </div>
            </div>
        );
    }
    return (
        <div className="relative h-0">
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1">
                <div className="relative w-full">
                    <PlayerManaPool player={player} />
                </div>
                {grants}
                {deadline}
            </div>
        </div>
    );
}

/** Player-facing chrome for the spatial board (PRD #249): the seat's plaque
 *  (desktop) or ring (phone), wired to the shared `usePlayerInteraction`
 *  controller so a click dispatches the SAME `selectTarget` / choice-buffer
 *  toggle as the classic `player-life.tsx`.
 *
 *  The plaque or ring carries `data-arrow-anchor-player`, so it is the
 *  target-arrow anchor — exactly one per player, which the arrow publisher
 *  measures. On a portrait phone the viewer's anchor is the bar's ring, so
 *  this component draws none for that seat. */
export default function BoardPlayer({ player, side }: BoardPlayerProps) {
    // Read WHICH interaction hook to call (provider-supplied, else the real
    // `usePlayerInteraction`) and call it right here, unconditionally — see
    // `usePlayerInteractionContext.ts` for why the hook itself, not its
    // result, is what's injected (issue #2169).
    const useInteraction = usePlayerInteractionHook();
    const interaction: PlayerInteraction = useInteraction(player);
    const mode = useViewportMode();
    // CR 506.2 — the `attacked` plaque state (ADR 0103), derived HERE rather
    // than inside the presentational plaque, which the provider-free classic
    // chrome (`player-life.tsx`) also renders.
    const { combat, activePlayerId, playerId } = useGameContext();
    const underAttack = isUnderAttack(combat, player.id, activePlayerId);
    const isViewer = player.id === playerId;
    // The ring lights on this seat's turn (issue #11676), from the projected
    // `activePlayerId` — never from priority.
    const ring = seatMedallionRing(activePlayerId, playerId, player.id);
    const anchor = `absolute z-10 ${seatAnchorClass(side, mode)}`;

    if (mode === "desktop") {
        // Relative wrapper so the floating mana pool anchors to the plaque
        // (its absolute `bottom-full` / `top-full` need a positioned
        // ancestor).
        return (
            <div className={anchor}>
                {isViewer ? (
                    viewerFloatingChrome(player, "above", false)
                ) : (
                    // Hung from the seat's left edge: end-aligned, a wide pool
                    // would grow off the screen's left side.
                    <PlayerManaPool player={player} placement="below" />
                )}
                <PlayerNameplate
                    player={player}
                    interaction={interaction}
                    underAttack={underAttack}
                    medallionRing={ring}
                />
            </div>
        );
    }

    if (mode === "portrait" && side === "bottom") {
        return (
            <div className={anchor}>
                {viewerFloatingChrome(player, "above", true)}
            </div>
        );
    }

    // A phone seat: the ring, with the pool hung where the rail or band has
    // room for it — the opponent's along the rail (landscape) or below the
    // ring over their battlefield (portrait), the viewer's down the rail.
    const landscape = mode === "landscape-compact";
    return (
        <div className={anchor}>
            {!isViewer && (
                <PlayerManaPool
                    player={player}
                    placement={landscape ? "above" : undefined}
                />
            )}
            <PhoneSeatRing
                player={player}
                interaction={interaction}
                ring={ring}
                lifeAt={landscape ? "below" : "inside"}
                underAttack={underAttack}
            />
            {isViewer && viewerFloatingChrome(player, "below", true)}
        </div>
    );
}
