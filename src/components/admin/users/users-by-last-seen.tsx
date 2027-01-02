// The second view: Users grouped by when they were last seen. Each whole row is
// a link to the page the table opens.
import { getRouteApi, Link } from "@tanstack/react-router";
import { DAY_MS } from "@convex/lib/userActivity";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import type { AdminUserRow } from "@/lib/adminUsers";
import UserAvatar from "./user-avatar";
import UserCount from "./user-count";
import UserRoleBadge from "./user-role-badge";
import UserStatus from "./user-status";
import When from "./when";

const route = getRouteApi("/admin/users");
const GROUPS = [
    { title: "Last 24 hours", from: 0, to: DAY_MS },
    { title: "Last 7 days", from: DAY_MS, to: 7 * DAY_MS },
    { title: "Last 30 days", from: 7 * DAY_MS, to: 30 * DAY_MS },
    { title: "Longer ago or never", from: 30 * DAY_MS, to: Infinity },
];

export default function UsersByLastSeen({
    users,
    now,
}: {
    users: readonly AdminUserRow[];
    now: number;
}) {
    const search = route.useSearch();
    const inGroup = (user: AdminUserRow, from: number, to: number) => {
        const age = user.lastSeenAt === null ? Infinity : now - user.lastSeenAt;
        return age <= to && (age > from || from === 0);
    };
    return GROUPS.map((group) => {
        const members = users.filter((u) => inGroup(u, group.from, group.to));
        if (members.length === 0) return null;
        return (
            <Panel key={group.title}>
                <PanelHeader title={`${group.title} (${members.length})`} />
                <PanelBody className="gap-0">
                    {members.map((u) => (
                        <Link
                            key={u._id}
                            to="/admin/users"
                            search={{ ...search, user: u._id }}
                            data-user-row={u._id}
                            className="flex flex-col gap-3 border-b border-border-subtle px-2 py-3 transition-colors last:border-b-0 hover:bg-muted/50 lg:flex-row lg:items-center lg:gap-4"
                        >
                            <span className="flex min-w-0 flex-1 items-center gap-3">
                                <UserAvatar
                                    user={u}
                                    className="size-10 text-sm"
                                />
                                <span className="flex min-w-0 flex-col">
                                    <span className="flex items-center gap-2">
                                        <span className="truncate type-body font-semibold text-text">
                                            {u.nickname}
                                        </span>
                                        <UserRoleBadge role={u.role} />
                                        <UserStatus status={u.status} />
                                    </span>
                                    <span className="truncate type-secondary text-text-muted">
                                        {u.email ?? "No email on file"}
                                    </span>
                                </span>
                            </span>
                            <span className="grid grid-cols-3 gap-2 lg:flex">
                                <UserCount label="matches" value={u.matches} />
                                <UserCount
                                    label="last 30 d"
                                    value={u.recentMatches}
                                />
                                <UserCount
                                    label="lim. played"
                                    value={u.limitedPlayed}
                                />
                                <UserCount
                                    label="lim. created"
                                    value={u.limitedCreated}
                                />
                                <UserCount label="decks" value={u.decks} />
                                <UserCount label="reports" value={u.reports} />
                            </span>
                            <span className="flex gap-x-4 type-secondary text-text-muted lg:w-40 lg:flex-col lg:pl-4">
                                <span>
                                    Seen <When at={u.lastSeenAt} />
                                </span>
                                <span>
                                    Last match <When at={u.lastMatchAt} />
                                </span>
                            </span>
                        </Link>
                    ))}
                </PanelBody>
            </Panel>
        );
    });
}
