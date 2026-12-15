// Sunburst (CR 702.44) — a static ability expanded from the bare
// `staticAbilities` string `"sunburst"` at the `getDefinition` seam (ADR
// 0054), the modular shape: a card declares only the string, so the keyword
// can never be printed with nothing enforcing it.
//
// CR 702.44a: "If this object is entering as a creature, ignoring any
// type-changing effects that would affect it, it enters with a +1/+1 counter
// on it for each color of mana spent to cast it. Otherwise, it enters with a
// charge counter on it for each color of mana spent to cast it."
//
// Two fields enforce it, and the expansion declares both:
// - an `entersWith.counters` entry with `count: "sunburst"` — the CR 614.1c
//   entry replacement, counted by `distinctColorsSpent` (cards/entersWith.ts).
//   Its counter TYPE is a static fact of the PRINTED card ("ignoring any
//   type-changing effects"): `+1/+1` on a printed creature, `charge` otherwise.
// - `noteManaSpent: true` — the cast-payment capture of per-colour mana spent
//   that the count reads. Without it the record is never written and
//   every cast counts zero colours.
//
// CR 702.44b (counters only from the stack as a resolving spell) is the entry
// paths' business, not this one's: every non-cast path already hands
// `applyEntersWithCounters` an empty `manaSpentToCast`.
//
// CR 702.44d — each instance works separately: one entry per `"sunburst"`
// string, and repeated entries SUM. Idempotent by counting: a definition that
// already declares as many `"sunburst"` entries as it has instances (the
// hand-written Pentad Prism) gains none, so it never doubles.
//
// Out of scope: CR 702.44c ("Modular—Sunburst", sunburst as a variable for
// another ability) — a different string the grammar refuses.

import type { ExpandedCardDefinition } from "../types";

const SUNBURST_PATTERN = /^sunburst$/i;

/** How many `"sunburst"` instances a definition prints (CR 702.44d). */
export function countSunburst(
    staticAbilities: ReadonlyArray<string> | undefined
): number {
    if (!staticAbilities) return 0;
    let n = 0;
    for (let i = 0; i < staticAbilities.length; i++) {
        if (SUNBURST_PATTERN.test(staticAbilities[i].trim())) n++;
    }
    return n;
}

/** ADR 0054 keyword expansion — per instance of `sunburst`, one CR 702.44a
 *  entry-counter clause, plus the mana-spent capture it counts. Returns the
 *  input unchanged without the keyword or when already complete; never
 *  mutates it; idempotent. */
export function expandSunburst(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const instances = countSunburst(def.staticAbilities);
    if (instances === 0) return def;
    const counters = def.entersWith?.counters ?? [];
    const declared = counters.filter((c) => c.count === "sunburst").length;
    const missing = Math.max(0, instances - declared);
    if (missing === 0 && def.noteManaSpent === true) return def;
    // CR 702.44a — the PRINTED type decides, ignoring type-changing effects.
    const type = def.types.includes("Creature") ? "+1/+1" : "charge";
    return {
        ...def,
        noteManaSpent: true,
        entersWith: {
            ...def.entersWith,
            counters: counters.concat(
                Array.from({ length: missing }, () => ({
                    type,
                    count: "sunburst" as const,
                }))
            ),
        },
    };
}
