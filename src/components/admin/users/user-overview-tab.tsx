// Overview: the list's numbers, when the User is here, how their Matches went,
// what they prefer, then the last five Matches.
import { useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { presenceWindow, recentMatchCount } from "@convex/lib/userActivity";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import {
    countingNote,
    presenceOf,
    type AdminUserDetail,
} from "@/lib/adminUsers";
import type { UserTab } from "@/lib/adminUsersSearch";
import MatchesTable from "./matches-table";
import PresenceGrid from "./presence-grid";
import UserPreferences from "./user-preferences";
import UserResults from "./user-results";

export default function UserOverviewTab({
    user,
    onShow,
}: {
    user: AdminUserDetail;
    onShow: (tab: UserTab) => void;
}) {
    const [now] = useState(() => Date.now());
    const read = useQuery(api.adminUsers.getUserHabits, { userId: user._id });
    const habits = read && { ...read, days: presenceWindow(read.days, now) };
    const latest = usePaginatedQuery(
        api.adminUsers.listUserMatches,
        { userId: user._id },
        { initialNumItems: 5 }
    );
    const presence = habits && presenceOf(habits.days, now);
    const numbers: [string, number | string][] = [
        ["Matches", user.matches],
        ["Matches, last 30 days", recentMatchCount(user.matchDays, now)],
        ["Active days, last 30", presence?.activeDays ?? "…"],
        ["Limited played", user.limitedPlayed],
        ["Limited created", user.limitedCreated],
        ["Decks", user.decks],
        ["Limited decks", user.limitedDecks],
        ["Reports sent", user.reports],
    ];
    return (
        <div className="flex flex-col gap-6">
            <Panel>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4 lg:grid-cols-8">
                    {numbers.map(([label, value]) => (
                        <div
                            key={label}
                            className="flex flex-col-reverse justify-end"
                        >
                            <dt className="type-secondary text-text-muted">
                                {label}
                            </dt>
                            <dd className="type-page-title text-parchment">
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
            </Panel>
            <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
                <Panel>
                    <PanelHeader title="When they are here" />
                    <PanelBody>
                        {presence ? (
                            <PresenceGrid presence={presence} />
                        ) : (
                            <p className="type-body text-text-muted">
                                Loading…
                            </p>
                        )}
                    </PanelBody>
                </Panel>
                <Panel>
                    <PanelHeader title="Results" />
                    <PanelBody>
                        <UserResults user={user} />
                        {user.solo > 0 && (
                            <p className="type-secondary text-text-muted">
                                Plus {user.solo} solo{" "}
                                {user.solo === 1 ? "match" : "matches"}, with no
                                winner.
                            </p>
                        )}
                    </PanelBody>
                </Panel>
            </div>
            {user.matches === 0 ? (
                <Panel>
                    <p className="type-body text-text-muted">
                        No finished matches. {countingNote(user.countingSince)}
                    </p>
                </Panel>
            ) : (
                <>
                    {habits && <UserPreferences habits={habits} />}
                    <Panel>
                        <PanelHeader title="Latest matches" />
                        <PanelBody>
                            <MatchesTable matches={latest.results} />
                            <Button
                                variant="secondary"
                                className="self-start"
                                onClick={() => onShow("matches")}
                            >
                                All matches
                            </Button>
                        </PanelBody>
                    </Panel>
                </>
            )}
        </div>
    );
}
