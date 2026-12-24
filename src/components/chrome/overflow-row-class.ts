/** The look of one row in an overflow popover, shared by the row that
 *  navigates (`OverflowNavLink`) and the one that acts
 *  (`BugReportMenuItem`). `min-h-[var(--menu-row-h)]` is ADR 0103 §5's 44px
 *  floor at every pointer and viewport. */
export const OVERFLOW_ROW_CLASS =
    "flex min-h-[var(--menu-row-h)] items-center rounded-sm px-3 py-1.5 text-xs text-text-muted transition-colors hover:bg-surface-raised hover:text-parchment";
