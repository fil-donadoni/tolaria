// `/admin/users` (issue #15571): every account with its activity, and one User
// opened by `?user=`. Every query behind it is admin-gated server-side.
import { useState } from "react";
import { getRouteApi } from "@tanstack/react-router";
import AdminPageFrame from "@/components/admin/admin-page-frame";
import UserPage from "@/components/admin/users/user-page";
import UsersList from "@/components/admin/users/users-list";
import type { SortState } from "@/lib/adminTableSort";
import type { UserSortKey } from "@/lib/adminUsers";

const route = getRouteApi("/admin/users");

export default function AdminUsersRoute() {
    const { user } = route.useSearch();
    // Held here so a visit to a User does not lose the list's search and sort.
    const [text, setText] = useState("");
    const [sort, setSort] = useState<SortState<UserSortKey>>({
        key: "lastSeenAt",
        direction: "desc",
    });
    return (
        <AdminPageFrame
            title="Users"
            description="Every account, how much it plays and when it was last here."
            wide
        >
            {user ? (
                <UserPage key={user} userId={user} />
            ) : (
                <UsersList
                    text={text}
                    onText={setText}
                    sort={sort}
                    onSort={setSort}
                />
            )}
        </AdminPageFrame>
    );
}
