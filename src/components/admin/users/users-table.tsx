// The table view. The whole row opens the User; the name is the real link, for
// the keyboard and for a new tab.
import { getRouteApi, Link } from "@tanstack/react-router";
import AdminSortableHead from "@/components/admin/tool/admin-sortable-head";
import {
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { nextSort, type SortState } from "@/lib/adminTableSort";
import {
    USER_COLUMNS,
    type AdminUserRow,
    type UserSortKey,
} from "@/lib/adminUsers";
import { isRowClick } from "@/lib/rowClick";
import UserAvatar from "./user-avatar";
import UserRoleBadge from "./user-role-badge";
import UserStatus from "./user-status";
import When from "./when";

const route = getRouteApi("/admin/users");
const COUNTS = [
    "matches",
    "recentMatches",
    "limitedPlayed",
    "limitedCreated",
    "decks",
    "reports",
] as const;

export default function UsersTable({
    users,
    sort,
    onSort,
}: {
    users: readonly AdminUserRow[];
    sort: SortState<UserSortKey>;
    onSort: (sort: SortState<UserSortKey>) => void;
}) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    {USER_COLUMNS.map((c) => (
                        <AdminSortableHead
                            key={c.key}
                            label={c.label}
                            direction={
                                sort.key === c.key ? sort.direction : null
                            }
                            onSort={() => onSort(nextSort(sort, c.key))}
                        />
                    ))}
                </TableRow>
            </TableHeader>
            <TableBody>
                {users.map((u) => (
                    <TableRow
                        key={u._id}
                        data-user-row={u._id}
                        onClick={(event) => {
                            if (isRowClick(event))
                                void navigate({
                                    search: { ...search, user: u._id },
                                });
                        }}
                        className="cursor-pointer"
                    >
                        <TableCell>
                            <Link
                                to="/admin/users"
                                search={{ ...search, user: u._id }}
                                className="flex items-center gap-2.5 font-semibold text-text"
                            >
                                <UserAvatar
                                    user={u}
                                    className="size-7 text-xs"
                                />
                                <span className="max-w-56 truncate">
                                    {u.nickname}
                                </span>
                                <UserRoleBadge role={u.role} />
                            </Link>
                        </TableCell>
                        <TableCell className="text-text-muted">
                            <span className="block max-w-60 truncate">
                                {u.email ?? "—"}
                            </span>
                        </TableCell>
                        <TableCell>
                            <UserStatus status={u.status} />
                        </TableCell>
                        {COUNTS.map((key) => (
                            <TableCell key={key} className="tabular-nums">
                                {u[key]}
                            </TableCell>
                        ))}
                        <TableCell>
                            <When at={u.lastSeenAt} />
                        </TableCell>
                        <TableCell>
                            <When at={u.lastMatchAt} />
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
