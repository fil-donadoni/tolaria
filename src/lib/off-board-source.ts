import type { OffBoardSourceCandidate } from "@convex/gre/damageSourceChoice";

const LOCATION_LABEL: Record<OffBoardSourceCandidate["location"], string> = {
    graveyard: "In graveyard",
    exile: "In exile",
    command: "Emblem",
    gone: "No longer in play",
};

/** CR 609.7a — where a source that is neither a permanent nor a spell is now,
 *  under its card in the source pick's list. */
export function offBoardSourceLabel(
    location: OffBoardSourceCandidate["location"]
): string {
    return LOCATION_LABEL[location];
}
