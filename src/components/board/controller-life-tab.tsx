import type { Player } from "~/types/game";
import { usePlayerInteractionHook } from "~/hooks/usePlayerInteractionContext";
import { useGameContext } from "~/hooks/useGameContext";
import { isUnderAttack, seatMedallionRing } from "~/lib/board-chrome-v4";
import PhoneSeatRing from "./phone-seat-ring";

type ControllerLifeTabProps = {
    me: Player;
};

/** The viewer's seat on a portrait phone (issue #13112, layout A): the bar's
 *  first cell IS the viewer's seat ring, life inside it, lit in the self hue
 *  on the viewer's turn.
 *
 *  It owns "own life always visible" — the total lives on the bottom edge
 *  itself — and life shows once per seat: the opponent's total is on their own
 *  ring at the end of their hand strip, not a subline here.
 *
 *  The ring is the viewer's player surface: the target-arrow anchor, and a
 *  tap targets the viewer while they are a legal target or a damage-target
 *  candidate (the shared interaction controller, provider-injected like the
 *  board's seats so a Manual Board's life stepper reaches it); otherwise a tap
 *  opens the counters sheet. The divide-as-you-choose stepper lives in the
 *  divide dialog instead (`divide-target-list.tsx`). */
export default function ControllerLifeTab({ me }: ControllerLifeTabProps) {
    const useInteraction = usePlayerInteractionHook();
    const interaction = useInteraction(me);
    const { combat, activePlayerId, playerId } = useGameContext();

    return (
        <div className="flex h-[3.25rem] min-w-0 items-center justify-center">
            <PhoneSeatRing
                player={me}
                interaction={interaction}
                ring={seatMedallionRing(activePlayerId, playerId, me.id)}
                lifeAt="inside"
                underAttack={isUnderAttack(combat, me.id, activePlayerId)}
                className="h-full w-full"
            />
        </div>
    );
}
