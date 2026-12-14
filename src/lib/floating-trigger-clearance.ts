/** Right-hand padding a route's bottom band reserves at `md` and up, so its
 *  right-most action is never under the router-root floating bug-report
 *  trigger (`bug-report-floating-button.tsx`, issue #7148). The trigger sits
 *  `md:right-4` in the corner on a `size="icon"` plate: 2rem on a fine
 *  pointer, floored to `--touch-min` (44px) on a coarse one (issue #2792).
 *  Clearance = that inset + that plate + a 0.5rem gap. Below `md` the trigger
 *  rides 8.5rem up, clear of any bottom band — see the phone clearance
 *  below for the rows it can land on instead. */
export const FLOATING_TRIGGER_CLEARANCE =
    "md:pr-[calc(1rem+max(2rem,var(--touch-min))+0.5rem)]";

/** Right-hand padding, below `md` only, for a page row whose right-most
 *  action sits where the phone trigger floats (`right-3`, 8.5rem up): the
 *  Limited event page's table tile put `View Table`'s hit point under it at
 *  390x844 (issue #12666). Clearance = the plate + 0.5rem; the inset is NOT
 *  added because the row already sits inside the page's own padding (1rem),
 *  wider than the trigger's `right-3` (0.75rem), so the real gap is 0.75rem. */
export const FLOATING_TRIGGER_PHONE_CLEARANCE =
    "pr-[calc(max(2rem,var(--touch-min))+0.5rem)] md:pr-0";
