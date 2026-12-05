/**
 * THE menu row (PRD #11621 §I, owner ruling J on issue #11664): one row for
 * the dropdown menu, the context menu and the select list — optional icon,
 * label, optional shortcut keycap, a separator, a destructive item last. The
 * check mark is only ever a selected-state mark on the RIGHT, never an
 * action's icon. The in-game Card Menu stays its own form (PRD §B).
 *
 * These strings are today's context-menu recipe moved here verbatim (issue
 * #11623): the context menu, the dropdown menu and the select popup all read
 * them, so the three can never drift into three rows again. Values (row
 * height, gap, colours) are today's; changing them is the style PRD's.
 *
 * v4 (ADR 0103 §5, issue #2731): rows sit on the `--menu-row-h` floor —
 * `min-h`, not `h`, so a wrapping label still grows the row instead of
 * clipping — inside a hairline frame at the panel radius, laid out as a
 * `--menu-row-gap` flex column so rows get real spacing.
 */

/** The popup frame every menu-like list paints. */
export const MENU_POPUP_CLASS =
    "flex w-fit max-h-(--available-height) min-w-36 origin-(--transform-origin) flex-col gap-[var(--menu-row-gap)] overflow-x-hidden overflow-y-auto rounded-panel border border-[var(--hairline)] bg-popover p-1 text-popover-foreground shadow-md duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95";

/** The geometry and highlight every row shares. */
const MENU_ROW_BASE =
    "relative flex min-h-[var(--menu-row-h)] cursor-default items-center gap-1.5 rounded-md py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/** An action row: icon, label, shortcut. `data-variant="destructive"` turns
 *  it into the danger row. */
export const MENU_ITEM_CLASS = `${MENU_ROW_BASE} px-1.5 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:data-highlighted:bg-destructive/10 data-[variant=destructive]:data-highlighted:text-destructive focus:*:[svg]:text-accent-foreground data-[variant=destructive]:*:[svg]:text-destructive`;

/** A row with a selected-state mark: room on the right for the check. */
export const MENU_INDICATOR_ITEM_CLASS = `${MENU_ROW_BASE} pr-8 pl-1.5`;

/** Where the selected-state check sits: always on the right. */
export const MENU_INDICATOR_SLOT_CLASS =
    "pointer-events-none absolute right-2 flex items-center";

/** A row that opens a submenu. */
export const MENU_SUB_TRIGGER_CLASS = `${MENU_ROW_BASE} px-1.5 data-open:bg-accent data-open:text-accent-foreground data-popup-open:bg-accent data-popup-open:text-accent-foreground`;

export const MENU_LABEL_CLASS =
    "px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7";

export const MENU_SEPARATOR_CLASS = "-mx-1 my-1 h-px bg-[var(--hairline)]";

export const MENU_SHORTCUT_CLASS = "ml-auto";
