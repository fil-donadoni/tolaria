import PlayerAvatar from "@/components/avatar/player-avatar";
import type { AdminUser } from "@/lib/adminUsers";

/** The avatar the User chose, or the initial. `className` sets the size. */
export default function UserAvatar({
    user,
    className,
}: {
    user: Pick<AdminUser, "avatar" | "nickname">;
    className: string;
}) {
    return (
        <span
            className={`relative flex shrink-0 items-center justify-center rounded-round border border-border-accent bg-surface-elevated font-semibold text-parchment ${className}`}
        >
            <PlayerAvatar
                avatar={user.avatar}
                initial={user.nickname.charAt(0).toUpperCase()}
            />
        </span>
    );
}
