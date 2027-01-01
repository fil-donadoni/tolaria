// PROTOTYPE — throwaway. One user: identity on top, then four tabs. The tab is
// in the URL, and each tab is what would load its own data when opened.
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import type { ProtoUser } from "./proto-data";
import { RoleBadge, UserAvatar, When } from "./proto-bits";
import { day } from "./proto-format";
import type { DetailTab } from "./proto-search";
import UserGamesTab from "./user-games-tab";
import UserLimitedTab from "./user-limited-tab";
import UserOverviewTab from "./user-overview-tab";
import UserReportsTab from "./user-reports-tab";

const route = getRouteApi("/admin/users");

export default function UserPage({ user }: { user: ProtoUser }) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const show = (tab: DetailTab) =>
        void navigate({
            search: { ...search, tab: tab === "overview" ? undefined : tab },
            replace: true,
        });
    const tabs: [DetailTab, string, number | null][] = [
        ["overview", "Overview", null],
        ["games", "Games", user.games],
        ["limited", "Limited", user.limitedPlayed],
        ["reports", "Reports", user.reportCount],
    ];
    return (
        <div className="flex flex-col gap-6">
            <Link
                to="/admin/users"
                search={{ ...search, user: undefined, tab: undefined }}
                className="text-link type-body self-start"
            >
                <ArrowLeft
                    aria-hidden
                    className="inline size-3.5 align-text-bottom"
                />{" "}
                All users
            </Link>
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
                        <RoleBadge user={user} />
                    </div>
                    <p className="truncate type-body text-text-muted select-text">
                        {user.email ?? "No email on file"}
                    </p>
                    <p className="flex flex-wrap gap-x-4 gap-y-1 type-secondary text-text-muted">
                        <span>Joined {day(user.joinedAt)}</span>
                        <span>
                            Seen <When at={user.lastSeenAt} />
                        </span>
                        <span>
                            Last game <When at={user.lastGameAt} />
                        </span>
                    </p>
                </div>
            </div>
            <Tabs
                value={search.tab ?? "overview"}
                onValueChange={(value) => show(value as DetailTab)}
                className="gap-6"
            >
                <TabsList aria-label="User detail" className="gap-3 sm:gap-5">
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
                <TabsContent value="games">
                    <UserGamesTab user={user} />
                </TabsContent>
                <TabsContent value="limited">
                    <UserLimitedTab user={user} />
                </TabsContent>
                <TabsContent value="reports">
                    <UserReportsTab user={user} />
                </TabsContent>
            </Tabs>
        </div>
    );
}
