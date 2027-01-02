import { Badge } from "@/components/ui/badge";
import type { UserRole } from "@/lib/adminUsersSearch";

/** A plain player carries no badge. */
export default function UserRoleBadge({ role }: { role: UserRole }) {
    return role === "player" ? null : <Badge>{role}</Badge>;
}
