// PROTOTYPE — throwaway. The second view: users grouped by when they were last
// seen. Each whole row is a link to the same detail page the table opens.
import { getRouteApi, Link } from "@tanstack/react-router";
import { Panel, PanelBody, PanelHeader } from "~/components/ui/panel";
import { NOW, type ProtoUser } from "./proto-data";
import { RoleBadge, UserAvatar, When } from "./proto-bits";

const route = getRouteApi("/admin/users");
const DAY = 86_400_000;
const GROUPS = [
    { title: "Last 24 hours", from: 0, to: DAY },
    { title: "Last 7 days", from: DAY, to: 7 * DAY },
    { title: "Last 30 days", from: 7 * DAY, to: 30 * DAY },
    { title: "Longer ago or never", from: 30 * DAY, to: Infinity },
];

function inGroup(user: ProtoUser, from: number, to: number): boolean {
    const age = user.lastSeenAt === null ? Infinity : NOW - user.lastSeenAt;
    return age <= to && (age > from || from === 0);
}

function Count({ label, value }: { label: string; value: number }) {
    return (
        <span className="flex flex-col lg:w-20 lg:items-end">
            <span className="type-panel-title text-text">{value}</span>
            <span className="type-secondary text-text-muted">{label}</span>
        </span>
    );
}

export default function UsersByLastSeen({ users }: { users: ProtoUser[] }) {
    const search = route.useSearch();
    return GROUPS.map((group) => {
        const members = users.filter((u) => inGroup(u, group.from, group.to));
        if (members.length === 0) return null;
        return (
            <Panel key={group.title}>
                <PanelHeader title={`${group.title} (${members.length})`} />
                <PanelBody className="gap-0">
                    {members.map((u) => (
                        <Link
                            key={u.id}
                            to="/admin/users"
                            search={{ ...search, user: u.id }}
                            data-user-row={u.id}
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
                                        <RoleBadge user={u} />
                                    </span>
                                    <span className="truncate type-secondary text-text-muted">
                                        {u.email ?? "No email on file"}
                                    </span>
                                </span>
                            </span>
                            <span className="grid grid-cols-3 gap-2 lg:flex">
                                <Count label="games" value={u.games} />
                                <Count
                                    label="lim. played"
                                    value={u.limitedPlayed}
                                />
                                <Count
                                    label="lim. created"
                                    value={u.limitedCreated}
                                />
                                <Count label="decks" value={u.customDecks} />
                                <Count label="reports" value={u.reportCount} />
                            </span>
                            <span className="flex gap-x-4 type-secondary text-text-muted lg:w-36 lg:flex-col lg:pl-4">
                                <span>
                                    Seen <When at={u.lastSeenAt} />
                                </span>
                                <span>
                                    Last game <When at={u.lastGameAt} />
                                </span>
                            </span>
                        </Link>
                    ))}
                </PanelBody>
            </Panel>
        );
    });
}
