import type { Avatar } from "@convex/lib/avatar";
import PlayerAvatar from "~/components/avatar/player-avatar";

// The player's portrait in the app header (PRD #11670, issues #11691, #11678):
// a round ringed medallion carrying the chosen card art, or the nickname's
// initial while none is set. Decorative: the nickname is written beside it.
export default function ProfileMedallion({
    nickname,
    avatar = null,
}: {
    nickname: string;
    avatar?: Avatar | null;
}) {
    return (
        // short-viewport:h-6/w-6 (issue #2056): on a landscape phone this is
        // the nav row's tallest element, so it shrinks to hold the 40px band.
        <div
            aria-hidden
            data-profile-medallion
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-round border-2 border-accent bg-surface-elevated text-base font-bold text-parchment shadow-resting inset-shadow-bevel short-viewport:h-6 short-viewport:w-6 short-viewport:border short-viewport:text-xs"
        >
            <PlayerAvatar
                avatar={avatar}
                initial={nickname.charAt(0).toUpperCase()}
            />
        </div>
    );
}
