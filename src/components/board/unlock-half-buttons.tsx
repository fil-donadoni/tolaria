import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { SplitHalfSide } from "@convex/cards/splitCard";
import { useGameContext } from "~/hooks/useGameContext";
import { V4_ZONE_CTA_HOSTED } from "~/lib/board-chrome-v4";

/** CR 709.5e — the unlock special action: "A player who controls a permanent
 *  that has one or more locked halves may pay the mana cost of a locked half
 *  of that permanent to give that permanent the appropriate unlocked
 *  designation." One button per half the projection's `unlockableHalves`
 *  lists (the viewer controls it, it is their main phase with the stack
 *  empty, and that half's mana cost is affordable — `canUnlockHalf`,
 *  `convex/gre/unlock.ts`); the server re-validates regardless. Shaped like
 *  {@link TurnFaceUpButton}: a special action (CR 116), not an ability, so
 *  it is a bottom-edge CTA rather than a row of the ability menu. CR 709.5j
 *  calls a half of a Room a "door", the word the label uses. */
export default function UnlockHalfButtons({
    cardInstanceId,
    sides,
}: {
    cardInstanceId: string;
    sides: readonly SplitHalfSide[];
}) {
    const { gameId, playerId } = useGameContext();
    const unlockHalf = useMutation(api.game.unlockHalf);
    const [busy, setBusy] = useState(false);

    return (
        <div className="absolute inset-x-0 bottom-0 z-30 flex flex-col gap-px">
            {sides.map((side) => (
                <button
                    key={side}
                    type="button"
                    disabled={busy}
                    onClick={async (e) => {
                        // The permanent sits inside the battlefield's
                        // click/drag surface; without this the same click
                        // would also select the permanent.
                        e.stopPropagation();
                        if (busy) return;
                        setBusy(true);
                        try {
                            await unlockHalf({
                                gameId,
                                playerId,
                                cardInstanceId,
                                side,
                            });
                        } catch {
                            // Server-side guard rejected (the window closed,
                            // mana no longer affordable) — the affordance
                            // disappears on the next state update.
                        } finally {
                            setBusy(false);
                        }
                    }}
                    className={V4_ZONE_CTA_HOSTED}
                >
                    {side === "left" ? "Unlock left door" : "Unlock right door"}
                </button>
            ))}
        </div>
    );
}
