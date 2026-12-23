import { useEffect, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { ShortcutOffer } from "@convex/gre/types";
import { useRecordedShortcutSteps } from "~/lib/shortcut-recorder";

/**
 * CR 733.2a — the shortcut the server certifies from the iteration the viewer
 * just took by hand, and the call that proposes it. The client re-derives
 * nothing: `offer` is `getShortcutOffer`'s answer verbatim, `null` whenever
 * the server did not certify a loop, so "repeat ×N" appears only on its word
 * and N is its repetition count (`proposeShortcut` takes no count at all).
 *
 * One-shot reads, never a subscription: a subscription would re-read the
 * whole position on every save. The read is asked once per recorded iteration
 * and per save while the viewer could still propose (`seq`), and its answer
 * is dropped the moment the game moves past the `seq` it carries.
 */
export function useShortcutOffer({
    gameId,
    playerId,
    canPropose,
    seq,
}: {
    gameId: Id<"games">;
    playerId: string;
    /** The viewer holds priority over an empty stack — the only moment a
     *  proposal can be made (the server re-checks). */
    canPropose: boolean;
    /** The save the board is showing, when it knows one. */
    seq: number | undefined;
}): { offer: ShortcutOffer | null; propose: () => Promise<void> } {
    const convex = useConvex();
    const proposeShortcut = useMutation(api.game.proposeShortcut);
    const steps = useRecordedShortcutSteps();
    const [offer, setOffer] = useState<ShortcutOffer | null>(null);
    const asking = canPropose && steps.length > 0;

    useEffect(() => {
        // Not asking: `current` below is already null; nothing to fetch.
        if (!asking) return;
        let stale = false;
        convex
            .query(api.game.getShortcutOffer, {
                gameId,
                playerId,
                steps: [...steps],
            })
            .then((answer) => {
                if (!stale) setOffer(answer);
            })
            // Advisory: a refused read is simply no offer.
            .catch(() => {
                if (!stale) setOffer(null);
            });
        return () => {
            stale = true;
        };
    }, [asking, convex, gameId, playerId, steps, seq]);

    const current =
        asking && offer && (seq === undefined || offer.seq === seq)
            ? offer
            : null;

    return {
        offer: current,
        propose: async () => {
            if (!current) return;
            await proposeShortcut({ gameId, playerId, steps: current.steps });
        },
    };
}
