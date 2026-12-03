/** The two open delays (ms) of the one tooltip (issue #11626): an icon-only
 *  control's tooltip is its only label, so it opens at once; beside visible
 *  text it waits, so a pointer crossing the board flashes nothing. */
export const TOOLTIP_DELAY_ICON_ONLY = 0;
export const TOOLTIP_DELAY_LABELLED = 300;

/** The open delay a tooltip takes: an explicit `delay` wins, else the
 *  icon-only / labelled pair. */
export function tooltipDelay(iconOnly: boolean, delay?: number): number {
    return (
        delay ?? (iconOnly ? TOOLTIP_DELAY_ICON_ONLY : TOOLTIP_DELAY_LABELLED)
    );
}
