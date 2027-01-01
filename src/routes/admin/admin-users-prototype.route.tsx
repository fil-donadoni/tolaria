// PROTOTYPE — throwaway, never merge. The admin Users page the owner chose
// (variant A plus the grouped view of C), on the future `/admin/users`. All
// data is invented (`proto-data.ts`). The first round's three variants are in
// commit 1b525fb1dc.
import { useState } from "react";
import { getRouteApi } from "@tanstack/react-router";
import AdminPageFrame from "@/components/admin/admin-page-frame";
import { PROTO_USERS } from "@/components/admin/prototype-users/proto-data";
import type { UserSortKey } from "@/components/admin/prototype-users/proto-format";
import UserPage from "@/components/admin/prototype-users/user-page";
import UsersList from "@/components/admin/prototype-users/users-list";
import type { SortState } from "@/lib/adminTableSort";

const route = getRouteApi("/admin/users");

export default function AdminUsersPrototypeRoute() {
    const { user: userId } = route.useSearch();
    // Held here so a visit to a user does not lose the list's search and sort.
    const [text, setText] = useState("");
    const [sort, setSort] = useState<SortState<UserSortKey>>({
        key: "lastSeenAt",
        direction: "desc",
    });
    const user = PROTO_USERS.find((u) => u.id === userId);
    return (
        <AdminPageFrame
            title="Users"
            description="Every account, how much it plays and when it was last here."
            wide
        >
            {user ? (
                <UserPage key={user.id} user={user} />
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
