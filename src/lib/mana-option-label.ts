import type { Color, ManaCost } from "~/types/cards";
import { colors } from "~/types/cards";
import { getColorOverrideDisplay } from "~/lib/color-override";

/** Every coloured pip an option produces, in colour order: {U:1,B:1} is two
 *  pips, {B:2} is two of the same. */
export function expandPips(cost: ManaCost): Color[] {
    return colors.flatMap((c) => Array.from({ length: cost[c] ?? 0 }, () => c));
}

/** The spoken name of what an option produces — "White", "Blue + Black",
 *  collapsing a repeated colour ("White x2"). The symbols alone are drawn (the
 *  owner's call: the colour's name beside its pip is redundant). */
export function manaOptionLabel(cost: ManaCost): string {
    const named = colors.flatMap((c) => {
        const count = cost[c] ?? 0;
        if (count === 0) return [];
        const name = getColorOverrideDisplay([c])?.name ?? "Colorless";
        return [count > 1 ? `${name} x${count}` : name];
    });
    return named.length > 0 ? named.join(" + ") : "No mana";
}
