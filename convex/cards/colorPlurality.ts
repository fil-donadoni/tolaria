import type { Color } from "./types";

const FIVE_COLORS: readonly Color[] = ["W", "U", "B", "R", "G"];

/**
 * CR 105.1 + CR 105.2 — whether `color` is STRICTLY the most common of the
 * five: its tally exceeds every other colour's, so a tie for the most (five
 * zeros included) fails. `tally(c, cap)` counts the permanents that are `c`;
 * a multicoloured one counts for each of its colours. It may stop at `cap`:
 * a rival that reaches the chosen colour's count has already spoiled it.
 *
 * The one comparison behind "isn't the most common color … or is tied" (a
 * trigger's state, `compiledTriggers.ts`) and "is the most common color …
 * but isn't tied" (the anthem printed beside it), so the two sides of one
 * card never disagree.
 */
export function isStrictlyMostCommonColor(
    color: Color,
    tally: (color: Color, cap: number) => number
): boolean {
    const most = tally(color, Infinity);
    return FIVE_COLORS.every((c) => c === color || tally(c, most) < most);
}
