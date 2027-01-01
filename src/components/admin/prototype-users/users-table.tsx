// PROTOTYPE — throwaway. The table view. The whole row opens the user; the
// name is the real link, for the keyboard and for "open in a new tab".
import type { MouseEvent } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import AdminSortableHead from "~/components/admin/tool/admin-sortable-head";
import {
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import { nextSort, type SortState } from "~/lib/adminTableSort";
import type { ProtoUser } from "./proto-data";
import { RoleBadge, UserAvatar, When } from "./proto-bits";
import { USER_COLUMNS, type UserSortKey } from "./proto-format";

const route = getRouteApi("/admin/users");

export default function UsersTable({
    users,
    sort,
    onSort,
}: {
    users: ProtoUser[];
    sort: SortState<UserSortKey>;
    onSort: (sort: SortState<UserSortKey>) => void;
}) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const openRow = (event: MouseEvent, id: string) => {
        // The link answers for itself; a drag that selected text is no click.
        if (event.target instanceof Element && event.target.closest("a"))
            return;
        if (window.getSelection()?.toString()) return;
        void navigate({ search: { ...search, user: id } });
    };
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
                        key={u.id}
                        data-user-row={u.id}
                        onClick={(event) => openRow(event, u.id)}
                        className="cursor-pointer"
                    >
                        <TableCell>
                            <Link
                                to="/admin/users"
                                search={{ ...search, user: u.id }}
                                className="flex items-center gap-2.5 font-semibold text-text"
                            >
                                <UserAvatar
                                    user={u}
                                    className="size-7 text-xs"
                                />
                                <span className="max-w-56 truncate">
                                    {u.nickname}
                                </span>
                                <RoleBadge user={u} />
                            </Link>
                        </TableCell>
                        <TableCell className="text-text-muted">
                            <span className="block max-w-60 truncate">
                                {u.email ?? "—"}
                            </span>
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {u.games}
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {u.limitedPlayed}
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {u.limitedCreated}
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {u.customDecks}
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {u.reportCount}
                        </TableCell>
                        <TableCell>
                            <When at={u.lastSeenAt} />
                        </TableCell>
                        <TableCell>
                            <When at={u.lastGameAt} />
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
