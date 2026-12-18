import { useEffect } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import { useShortcutOffer } from "~/hooks/useShortcutOffer";
import { clearShortcutSteps } from "~/lib/shortcut-recorder";
import { publishShortcutOffer } from "~/lib/shortcut-offer-store";

/** Asks the server for the viewer's certified shortcut (`useShortcutOffer`)
 *  and publishes it for the controller's "Repeat ×N" pill. Renders nothing. */
export default function ShortcutOfferSync() {
    const { gameId, playerId, priorityPlayerId, stackCount, feedback } =
        useGameContext();
    const view = useShortcutOffer({
        gameId,
        playerId,
        canPropose: priorityPlayerId === playerId && stackCount === 0,
        seq: feedback?.seq,
    });
    useEffect(() => {
        publishShortcutOffer(view);
        return () => publishShortcutOffer(null);
    }, [view.offer]); // eslint-disable-line react-hooks/exhaustive-deps
    // A game left behind takes its recorded iteration with it.
    useEffect(() => clearShortcutSteps, []);
    return null;
}
