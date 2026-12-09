/** The look every phone bottom-nav entry shares (issue #2582, ADR 0101): an
 *  icon over a label filling an equal share of the bar, 44px touch target.
 *  One recipe for the route links, the Me popover trigger and the card search
 *  button (issue #12184) — a fourth hand-copied string is how they drift. */
export const BOTTOM_NAV_ITEM_CLASS =
    "flex min-h-[var(--control-h-coarse)] flex-1 flex-col items-center justify-center gap-0.5 rounded-sm text-text-muted transition-colors hover:text-parchment";
