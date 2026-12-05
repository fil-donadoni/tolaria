import type { Player } from "~/types/game";
import { ENDURING_STORY_DESIGNATION } from "@convex/cards/designations";
import BoardDesignation from "./board-designation";

/** The Enduring Story designation (CR 702.195 Storied) rendered as a
 *  marker-card tile beside the piles (`board-piles.tsx`) — the sibling of
 *  {@link PlayerCityBlessingTile}, same emblem-style {@link BoardDesignation}
 *  treatment. The designation is per player (`Player.enduringStory`, riding
 *  the projection's `...player` spread), so the tile reads it straight off the
 *  player it is handed. Non-exclusive: both players' tiles can show at once. */
export default function PlayerEnduringStoryTile({
    player,
}: {
    player: Player;
}) {
    if (!player.enduringStory) return null;

    return (
        <div className="relative w-(--card-w-sm) aspect-5/7">
            <BoardDesignation
                designation={ENDURING_STORY_DESIGNATION}
                testId={`enduring-story-tile-${player.id}`}
            />
        </div>
    );
}
