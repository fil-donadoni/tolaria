// One User: identity on top, then the tabs. Each tab loads its own data, only
// when opened.
import { useState } from "react";
import { useQuery } from "convex/react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { api } from "@convex/_generated/api";
import { activityStatus } from "@convex/lib/userActivity";
import { Panel } from "@/components/ui/panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { dayLabel } from "@/lib/adminUsers";
import type { UserTab } from "@/lib/adminUsersSearch";
import UserAvatar from "./user-avatar";
import UserDecksTab from "./user-decks-tab";
import UserLimitedTab from "./user-limited-tab";
import UserMatchesTab from "./user-matches-tab";
import UserOverviewTab from "./user-overview-tab";
import UserReportsTab from "./user-reports-tab";
import UserRoleBadge from "./user-role-badge";
import UserStatus from "./user-status";
import When from "./when";

const route = getRouteApi("/admin/users");

export default function UserPage({ userId }: { userId: string }) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [now] = useState(() => Date.now());
    const user = useQuery(api.adminUsers.getUser, { userId });
    const show = (tab: UserTab) =>
        void navigate({
            search: {
                ...search,
                tab: tab === "overview" ? undefined : tab,
                match: undefined,
                deck: undefined,
            },
            replace: true,
        });
    const back = (
        <Link
            to="/admin/users"
            search={{
                view: search.view,
                role: search.role,
                status: search.status,
            }}
            className="text-link type-body self-start"
        >
            <ArrowLeft
                aria-hidden
                className="inline size-3.5 align-text-bottom"
            />{" "}
            All users
        </Link>
    );
    if (!user)
        return (
            <div className="flex flex-col gap-6">
                {back}
                <Panel>
                    <p className="type-body text-text-muted">
                        {user === null ? "User not found." : "Loading…"}
                    </p>
                </Panel>
            </div>
        );
    const tabs: [UserTab, string, number | null][] = [
        ["overview", "Overview", null],
        ["matches", "Matches", user.matches],
        ["limited", "Limited", user.limitedPlayed],
        ["decks", "Decks", user.decks],
        ["reports", "Reports", user.reports],
    ];
    return (
        <div className="flex flex-col gap-6">
            {back}
            <div className="flex items-center gap-4 sm:gap-6">
                <UserAvatar
                    user={user}
                    className="size-20 text-2xl sm:size-28"
                />
                <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h2 className="type-section-title break-all text-parchment sm:type-page-title">
                            {user.nickname}
                        </h2>
                        <UserRoleBadge role={user.role} />
                        <UserStatus status={activityStatus(user, now)} />
                    </div>
                    <p className="truncate type-body text-text-muted select-text">
                        {user.email ?? "No email on file"}
                    </p>
                    <p className="flex flex-wrap gap-x-4 gap-y-1 type-secondary text-text-muted">
                        <span>Joined {dayLabel(user.joinedAt)}</span>
                        <span>
                            Seen <When at={user.lastSeenAt} />
                        </span>
                        <span>
                            Last match <When at={user.lastMatchAt} />
                        </span>
                    </p>
                </div>
            </div>
            <Tabs
                value={search.tab ?? "overview"}
                onValueChange={(value) => show(value as UserTab)}
                className="gap-6"
            >
                <TabsList
                    aria-label="User detail"
                    className="gap-3 overflow-x-auto sm:gap-5"
                >
                    {tabs.map(([key, label, count]) => (
                        <TabsTrigger key={key} value={key}>
                            {label}
                            {count !== null && (
                                <span className="type-secondary font-normal text-text-muted tabular-nums">
                                    {count}
                                </span>
                            )}
                        </TabsTrigger>
                    ))}
                </TabsList>
                <TabsContent value="overview">
                    <UserOverviewTab user={user} onShow={show} />
                </TabsContent>
                <TabsContent value="matches">
                    <UserMatchesTab user={user} />
                </TabsContent>
                <TabsContent value="limited">
                    <UserLimitedTab user={user} />
                </TabsContent>
                <TabsContent value="decks">
                    <UserDecksTab user={user} />
                </TabsContent>
                <TabsContent value="reports">
                    <UserReportsTab user={user} />
                </TabsContent>
            </Tabs>
        </div>
    );
}
