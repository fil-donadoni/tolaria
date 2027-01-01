// One Match, opened from its row or from a report's link.
import { useQuery } from "convex/react";
import { Link } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import {
    exactTime,
    formatName,
    matchEnding,
    matchLength,
    opponentName,
    originName,
} from "@/lib/adminUsers";
import { DIFFICULTY_LABEL } from "@/lib/difficultyLabels";
import Facts from "./facts";
import MatchResult from "./match-result";

export default function MatchPanel({
    userId,
    recordId,
}: {
    userId: Id<"users">;
    recordId: string;
}) {
    const match = useQuery(api.adminUsers.getUserMatch, { userId, recordId });
    if (!match)
        return (
            <Panel>
                <p className="type-body text-text-muted">
                    {match === null ? "Match not found." : "Loading…"}
                </p>
            </Panel>
        );
    const { botDifficulty, limitedOrigin } = match;
    const difficulty =
        botDifficulty === null || botDifficulty === "easy"
            ? botDifficulty
            : DIFFICULTY_LABEL[botDifficulty];
    return (
        <Panel data-match-panel={match._id}>
            <PanelHeader title={`Against ${opponentName(match)}`} />
            <PanelBody>
                <div className="grid gap-x-12 gap-y-2 sm:grid-cols-2">
                    <Facts
                        rows={[
                            ["Result", <MatchResult match={match} />],
                            ["Ended", matchEnding(match)],
                            ["Started", exactTime(match.startedAt)],
                            ["Finished", exactTime(match.finishedAt)],
                            ["Length", matchLength(match)],
                        ]}
                    />
                    <Facts
                        rows={[
                            ["Format", formatName(match.format)],
                            ["Match", `Bo${match.bestOf}`],
                            ["Deck", match.deckName],
                            ...(difficulty
                                ? [["Bot difficulty", difficulty] as const]
                                : []),
                            ...(limitedOrigin
                                ? [
                                      [
                                          "Limited",
                                          originName(limitedOrigin),
                                      ] as const,
                                  ]
                                : []),
                            ...(match.tabletop
                                ? [["Played on", "Tabletop"] as const]
                                : []),
                        ]}
                    />
                </div>
                {match.reportIds.map((report, i) => (
                    <Link
                        key={report}
                        to="/admin/bug-reports"
                        search={{ report } as never}
                        className="text-link type-body self-start"
                    >
                        Report sent from this match
                        {match.reportIds.length > 1 && ` (${i + 1})`}
                    </Link>
                ))}
            </PanelBody>
        </Panel>
    );
}
