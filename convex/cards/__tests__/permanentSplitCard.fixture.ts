// A PERMANENT split card (CR 709.5) for tests: two doors whose costs and
// keywords differ, so every characteristic CR 709.5 suppresses is observable
// on its own — which no shipped Room offers. The lock-state tests build it
// through the real authoring seam, `defineSplitCard`, and register it through
// the real hydration funnel, `preloadDefinitions`, which is what mints its
// `#left` / `#right` stack twins.

import { preloadDefinitions } from "../registry";
import { defineSplitCard } from "../splitCard";

/** Two doors on one shared `Enchantment — Room` type line, each with its own
 *  cost and a keyword that functions on the battlefield — so every
 *  characteristic CR 709.5 suppresses (name, mana cost, rules text) differs
 *  between the halves and is observable on its own. */
export const TEST_ROOM = defineSplitCard({
    id: "test-permanent-split-vestibule-archive",
    rarity: "common",
    oracleText: "Hexproof\nIndestructible",
    halves: [
        {
            name: "Test Vestibule",
            manaCost: { X: 1, W: 1 },
            types: ["Enchantment"],
            subtypes: ["Room"],
            oracleText: "Hexproof",
            staticAbilities: ["hexproof"],
        },
        {
            name: "Test Archive",
            manaCost: { X: 3, U: 1 },
            types: ["Enchantment"],
            subtypes: ["Room"],
            oracleText: "Indestructible",
            staticAbilities: ["indestructible"],
        },
    ],
});

/** Registers {@link TEST_ROOM} and its stack twins. Idempotent. */
export function registerTestRoom(): void {
    preloadDefinitions([TEST_ROOM]);
}
