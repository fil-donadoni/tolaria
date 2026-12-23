import { DAY_DESIGNATION, NIGHT_DESIGNATION } from "@convex/cards/designations";
import { useGameContext } from "~/hooks/useGameContext";
import BoardDesignation from "./board-designation";

/** The game's day/night designation (CR 732.1) as its printed marker card. It
 *  belongs to the game, not to a player, so the board mounts ONE tile, beside
 *  the viewer's own piles. Reads `dayNight` from the shared
 *  {@link useGameContext}; renders nothing while it is neither day nor night,
 *  which is every game no daybound or nightbound permanent has touched. */
export default function DayNightTile() {
    const { dayNight } = useGameContext();
    if (dayNight === undefined) return null;

    return (
        <div className="relative w-(--card-w-sm) aspect-5/7">
            <BoardDesignation
                designation={
                    dayNight === "day" ? DAY_DESIGNATION : NIGHT_DESIGNATION
                }
                testId="day-night-tile"
            />
        </div>
    );
}
