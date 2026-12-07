// The player's portrait in the app header (PRD #11670, issue #11691): a round
// ringed medallion. No avatar can be chosen yet (issue #11678), so it carries
// the nickname's initial. Decorative: the nickname is written beside it.
export default function ProfileMedallion({ nickname }: { nickname: string }) {
    return (
        // short-viewport:h-6/w-6 (issue #2056): on a landscape phone this is
        // the nav row's tallest element, so it shrinks to hold the 40px band.
        <div
            aria-hidden
            data-profile-medallion
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-round border-2 border-accent bg-surface-elevated text-base font-bold text-parchment shadow-resting inset-shadow-bevel short-viewport:h-6 short-viewport:w-6 short-viewport:border short-viewport:text-xs"
        >
            {nickname.charAt(0).toUpperCase()}
        </div>
    );
}
