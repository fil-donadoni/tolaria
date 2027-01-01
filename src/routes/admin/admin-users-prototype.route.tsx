// PROTOTYPE — throwaway, never merge. Three variants of the admin Users page
// (list + detail), switchable via `?variant=`, on the future `/admin/users`.
// `?user=<id>` opens a user. All data is invented (`proto-data.ts`).
import { getRouteApi } from "@tanstack/react-router";
import AdminPageFrame from "@/components/admin/admin-page-frame";
import type { VariantKey } from "@/components/admin/prototype-users/proto-bits";
import { PROTO_USERS } from "@/components/admin/prototype-users/proto-data";
import PrototypeSwitcher from "@/components/admin/prototype-users/prototype-switcher";
import VariantALedger from "@/components/admin/prototype-users/variant-a-ledger";
import VariantBSidePanel from "@/components/admin/prototype-users/variant-b-side-panel";
import VariantCActivity from "@/components/admin/prototype-users/variant-c-activity";

const route = getRouteApi("/admin/users");
const VARIANTS = [
    { key: "A", name: "Ledger + own page" },
    { key: "B", name: "Table + side panel" },
    { key: "C", name: "By activity, inline" },
];

export default function AdminUsersPrototypeRoute() {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const variant = search.variant ?? "A";
    const user = PROTO_USERS.find((u) => u.id === search.user) ?? null;
    return (
        <AdminPageFrame
            title="Users"
            description="Every account, how much it plays and when it was last here."
            wide
        >
            {variant === "A" && <VariantALedger user={user} />}
            {variant === "B" && <VariantBSidePanel user={user} />}
            {variant === "C" && <VariantCActivity user={user} />}
            <PrototypeSwitcher
                variants={VARIANTS}
                current={variant}
                onChange={(key) =>
                    void navigate({
                        search: { ...search, variant: key as VariantKey },
                    })
                }
            />
        </AdminPageFrame>
    );
}
