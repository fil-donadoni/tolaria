import { useMemo, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { SeatAvatarsContext } from "~/hooks/useSeatAvatar";

/** Subscribes to the avatars of the board's seats (issue #11678) — the
 *  player's own AND the opponent's, so each side sees the other's art. One
 *  small query, two `users` rows. */
export default function SeatAvatarsProvider({
    seatIds,
    children,
}: {
    seatIds: readonly string[];
    children: ReactNode;
}) {
    const rows = useQuery(api.users.seatAvatars, { seatIds: [...seatIds] });
    const byId = useMemo(
        () =>
            new Map(
                (Array.isArray(rows) ? rows : []).map((r) => [
                    r.seatId,
                    r.avatar,
                ])
            ),
        [rows]
    );
    return <SeatAvatarsContext value={byId}>{children}</SeatAvatarsContext>;
}
