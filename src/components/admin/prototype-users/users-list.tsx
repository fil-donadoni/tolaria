// PROTOTYPE — throwaway. The list: one toolbar (search, role, view) over the
// sortable table or the same users grouped by when they were last seen.
import { getRouteApi } from "@tanstack/react-router";
import { Clock, Table2 } from "lucide-react";
import EmptyState from "~/components/ui/empty-state";
import { Input } from "~/components/ui/input";
import { Panel, PanelBody } from "~/components/ui/panel";
import SegmentedControl from "~/components/ui/segmented-control";
import type { SortState } from "~/lib/adminTableSort";
import { COUNTING_SINCE, PROTO_USERS } from "./proto-data";
import {
    day,
    roleOf,
    visibleUsers,
    type RoleFilter,
    type UserSortKey,
} from "./proto-format";
import UsersByLastSeen from "./users-by-last-seen";
import UsersTable from "./users-table";

const route = getRouteApi("/admin/users");

const ROLE_OPTIONS = (
    [
        ["all", "All"],
        ["admin", "Admins"],
        ["tester", "Testers"],
        ["player", "Players"],
    ] as const
).map(([value, label]) => ({
    value,
    label: `${label} ${
        value === "all"
            ? PROTO_USERS.length
            : PROTO_USERS.filter((u) => roleOf(u) === value).length
    }`,
}));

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
    const role: RoleFilter = search.role ?? "all";
    const grouped = search.view === "seen";
    const rows = visibleUsers(
        PROTO_USERS,
        text,
        role,
        grouped ? { key: "lastSeenAt", direction: "desc" } : sort
    );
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
                <SegmentedControl<RoleFilter>
                    ariaLabel="Filter by role"
                    value={role}
                    options={ROLE_OPTIONS}
                    onChange={(value) =>
                        void navigate({
                            search: {
                                ...search,
                                role: value === "all" ? undefined : value,
                            },
                            replace: true,
                        })
                    }
                />
                <SegmentedControl<"table" | "seen">
                    ariaLabel="List view"
                    className="sm:ml-auto"
                    itemClassName="inline-flex items-center gap-1.5"
                    value={grouped ? "seen" : "table"}
                    options={VIEW_OPTIONS}
                    onChange={(value) =>
                        void navigate({
                            search: {
                                ...search,
                                view: value === "seen" ? "seen" : undefined,
                            },
                            replace: true,
                        })
                    }
                />
            </div>
            {rows.length === 0 ? (
                <Panel>
                    <PanelBody className="mt-0 py-10">
                        <EmptyState message="No user matches these filters." />
                    </PanelBody>
                </Panel>
            ) : grouped ? (
                <UsersByLastSeen users={rows} />
            ) : (
                <Panel>
                    <PanelBody className="mt-0">
                        <UsersTable users={rows} sort={sort} onSort={onSort} />
                    </PanelBody>
                </Panel>
            )}
            <p className="type-secondary text-text-muted">
                {rows.length} of {PROTO_USERS.length} users. Games are counted
                since {day(COUNTING_SINCE)}.
            </p>
        </>
    );
}
