import { useMemo, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { botSeatAvatar, type Avatar } from "@convex/lib/avatar";
import { SeatAvatarsContext } from "~/hooks/useSeatAvatar";

/** Subscribes to the avatars of the board's seats (issue #11678) — the
 *  player's own AND the opponent's, so each side sees the other's art. One
 *  small query, two `users` rows. */
export default function SeatAvatarsProvider({
    seatIds,
    bot,
    children,
}: {
    seatIds: readonly string[];
    /** The Bot's seat of a vs-AI game: it has no profile, so it carries the art
     *  of the planeswalker it is named after (issue #11679). */
    bot?: { id: string; name: string } | null;
    children: ReactNode;
}) {
    const rows = useQuery(api.users.seatAvatars, { seatIds: [...seatIds] });
    const botId = bot?.id;
    const botName = bot?.name;
    const byId = useMemo(() => {
        const map = new Map<string, Avatar>(
            (Array.isArray(rows) ? rows : []).map((r) => [r.seatId, r.avatar])
        );
        const botAvatar =
            botId !== undefined && botName !== undefined
                ? botSeatAvatar(botName)
                : null;
        if (botId !== undefined && botAvatar) map.set(botId, botAvatar);
        return map;
    }, [rows, botId, botName]);
    return <SeatAvatarsContext value={byId}>{children}</SeatAvatarsContext>;
}
