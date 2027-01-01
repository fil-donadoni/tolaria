// The list: one toolbar (search, role, status, view) over the sortable table or
// the same Users grouped by when they were last seen.
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { getRouteApi } from "@tanstack/react-router";
import { Clock, Table2 } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
    ACTIVITY_STATUSES,
    type ActivityStatus,
} from "@convex/lib/userActivity";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Panel, PanelBody } from "@/components/ui/panel";
import SegmentedControl from "@/components/ui/segmented-control";
import type { SortState } from "@/lib/adminTableSort";
import {
    countingNote,
    STATUS_LABEL,
    visibleUsers,
    withActivity,
    type UserSortKey,
} from "@/lib/adminUsers";
import {
    USER_ROLES,
    type UserRole,
    type UsersSearch,
} from "@/lib/adminUsersSearch";
import UsersByLastSeen from "./users-by-last-seen";
import UsersTable from "./users-table";

const route = getRouteApi("/admin/users");
const ROLE_LABEL: Record<UserRole, string> = {
    admin: "Admins",
    tester: "Testers",
    player: "Players",
};
const VIEW_OPTIONS = [
    {
        value: "table",
        label: (
            <>
                <Table2 className="size-3.5" aria-hidden /> Table
            </>
        ),
    },
    {
        value: "seen",
        label: (
            <>
                <Clock className="size-3.5" aria-hidden /> By last seen
            </>
        ),
    },
] as const;

export default function UsersList({
    text,
    onText,
    sort,
    onSort,
}: {
    text: string;
    onText: (text: string) => void;
    sort: SortState<UserSortKey>;
    onSort: (sort: SortState<UserSortKey>) => void;
}) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const [now] = useState(() => Date.now());
    const data = useQuery(api.adminUsers.listUsers, {});
    const users = useMemo(
        () => (data?.users ?? []).map((u) => withActivity(u, now)),
        [data, now]
    );
    const filter = (patch: Partial<UsersSearch>) =>
        void navigate({ search: { ...search, ...patch }, replace: true });
    const grouped = search.view === "seen";
    const rows = visibleUsers(
        users,
        { text, role: search.role, status: search.status },
        grouped ? { key: "lastSeenAt", direction: "desc" } : sort
    );
    const count = (keep: (u: (typeof users)[number]) => boolean) =>
        users.filter(keep).length;
    return (
        <>
            <div className="flex flex-wrap items-center gap-3">
                <Input
                    type="text"
                    placeholder="Search username or email…"
                    aria-label="Search by username or email"
                    value={text}
                    onChange={(e) => onText(e.currentTarget.value)}
                    className="sm:max-w-72"
                />
                <SegmentedControl<UserRole | "all">
                    ariaLabel="Filter by role"
                    value={search.role ?? "all"}
                    options={[
                        { value: "all", label: `All ${users.length}` },
                        ...USER_ROLES.map((value) => ({
                            value,
                            label: `${ROLE_LABEL[value]} ${count((u) => u.role === value)}`,
                        })),
                    ]}
                    onChange={(value) =>
                        filter({ role: value === "all" ? undefined : value })
                    }
                />
                <SegmentedControl<ActivityStatus | "all">
                    ariaLabel="Filter by status"
                    className="flex-wrap"
                    itemClassName="whitespace-nowrap"
                    value={search.status ?? "all"}
                    options={[
                        { value: "all", label: "Any status" },
                        ...ACTIVITY_STATUSES.map((value) => ({
                            value,
                            label: `${STATUS_LABEL[value]} ${count((u) => u.status === value)}`,
                        })),
                    ]}
                    onChange={(value) =>
                        filter({ status: value === "all" ? undefined : value })
                    }
                />
                <SegmentedControl<"table" | "seen">
                    ariaLabel="List view"
                    className="sm:ml-auto"
                    itemClassName="inline-flex items-center gap-1.5"
                    value={grouped ? "seen" : "table"}
                    options={VIEW_OPTIONS}
                    onChange={(value) =>
                        filter({ view: value === "seen" ? "seen" : undefined })
                    }
                />
            </div>
            {rows.length === 0 ? (
                <Panel>
                    <PanelBody className="mt-0 py-10">
                        {data ? (
                            <EmptyState message="No user matches these filters." />
                        ) : (
                            <p className="type-body text-text-muted">
                                Loading…
                            </p>
                        )}
                    </PanelBody>
                </Panel>
            ) : grouped ? (
                <UsersByLastSeen users={rows} now={now} />
            ) : (
                <Panel>
                    <PanelBody className="mt-0">
                        <UsersTable users={rows} sort={sort} onSort={onSort} />
                    </PanelBody>
                </Panel>
            )}
            {data && (
                <p className="type-secondary text-text-muted">
                    {rows.length} of {users.length} users.{" "}
                    {countingNote(data.countingSince)}
                </p>
            )}
        </>
    );
}
