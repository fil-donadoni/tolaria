import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { avatarSeatIds } from "@convex/lib/avatar";
import LoadingScreen from "~/components/ui/loading-screen";
import PregameRoll from "./pregame-roll";
import SeatAvatarsProvider from "./seat-avatars-provider";

type PregameDialogProps = {
    matchId: Id<"matches">;
    /** The viewer's seat id — resolves whether this client chooses, waits, or
     *  watches the Bot start. */
    viewerId: string;
};

/** The first screen of a Match: who starts (CR 103.1). The Match sits in
 *  "pregame" with the player who chooses already recorded as
 *  `playDrawChooserId`; once the choice is in, the Match flips to "playing" and
 *  the game route swaps this for the board. Only a Match's first game comes
 *  here: later ones are chosen by the previous game's loser while sideboarding. */
export default function PregameDialog({
    matchId,
    viewerId,
}: PregameDialogProps) {
    const match = useQuery(api.matches.getMatch, { matchId });
    if (!match || match.playDrawChooserId === undefined) {
        return <LoadingScreen />;
    }
    const bot = match.vsAi
        ? (match.players.find((p) => p.id.endsWith("-p2")) ?? null)
        : null;
    return (
        <SeatAvatarsProvider
            seatIds={avatarSeatIds(
                match.players.map((p) => p.id),
                match.vsAi
            )}
            bot={bot}
        >
            <PregameRoll
                key={match.matchId}
                match={match}
                chooserId={match.playDrawChooserId}
                viewerId={viewerId}
            />
        </SeatAvatarsProvider>
    );
}
