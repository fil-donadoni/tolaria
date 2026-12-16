import { createContext, useContext } from "react";
import type { Avatar } from "@convex/lib/avatar";

/** The avatars of the board's seats by seat handle (issue #11678), filled by
 *  `SeatAvatarsProvider`. The default is empty, so a seat drawn outside a
 *  board (a specimen, a provider-free test) shows the initial. */
export const SeatAvatarsContext = createContext<ReadonlyMap<string, Avatar>>(
    new Map()
);

/** The avatar of one seat, or `null` — the seat then shows its initial. */
export function useSeatAvatar(seatId: string): Avatar | null {
    return useContext(SeatAvatarsContext).get(seatId) ?? null;
}
