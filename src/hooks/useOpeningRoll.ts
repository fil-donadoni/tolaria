import { useCallback, useEffect, useState } from "react";
import { D20_THROW_MS } from "~/lib/d20-throw";
import { markOpeningRollSeen, openingRollSeen } from "~/lib/session";
import { useMotionAllowed } from "./useMotionAllowed";

/** The second die leaves the hand this much later. */
export const SECOND_DIE_DELAY_MS = 180;

/** The clock of a match's opening roll (issue #11681): `landed` turns true when
 *  both dice are down, at once when the player skips, has motion off, or has
 *  already seen this match's roll (a reload, a reconnect). */
export function useOpeningRoll(matchId: string): {
    landed: boolean;
    skip: () => void;
} {
    const motionAllowed = useMotionAllowed();
    const [down, setDown] = useState(() => openingRollSeen(matchId));
    useEffect(() => {
        markOpeningRollSeen(matchId);
    }, [matchId]);
    useEffect(() => {
        if (down) return;
        const timer = setTimeout(
            () => setDown(true),
            D20_THROW_MS + SECOND_DIE_DELAY_MS
        );
        return () => clearTimeout(timer);
    }, [down]);
    const skip = useCallback(() => setDown(true), []);
    return { landed: down || !motionAllowed, skip };
}
