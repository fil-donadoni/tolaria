// FRA — colorless cards, split by colour per ADR 0043. The registry's
// `import * as fra from "./sets/fra/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost:
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import type { ManaCost } from "../../types";

// Roiling Canopy — Land (FRA, issue #8843, modern-metagame). "This land enters
// tapped. Whenever a Forest you control enters, if you control at least five
// other Forests, target creature you control gets +3/+3 until end of turn.
// {T}: Add {G}."
// One Oracle line = one trigger (CR 603.2). The "if" is an intervening-if
// (CR 603.4): checked when the Forest enters AND again on resolution, counting
// Forests other than the one that entered.
// hand-tail: Whenever a Forest you control enters, if you control at least five other Forests, target creature you control gets +3/+3 until end of turn. (#8843)
export const roilingCanopy = defineCard(() => ({
    id: "db61361b-bd12-453e-abc2-bbe09b66e3d9",
    name: "Roiling Canopy",
    rarity: "rare",
    oracleText:
        "This land enters tapped.\nWhenever a Forest you control enters, if you control at least five other Forests, target creature you control gets +3/+3 until end of turn.\n{T}: Add {G}.",
    manaCost: { X: 0 },
    types: ["Land"],
    entersTapped: true,
    activatedAbilities: [
        {
            id: "roiling-canopy-mana",
            oracleText: "{T}: Add {G}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { G: 1 } as ManaCost,
        },
    ],
    triggerDescriptors: [
        {
            id: "roiling-canopy-forest-pump",
            oracleText:
                "Whenever a Forest you control enters, if you control at least five other Forests, target creature you control gets +3/+3 until end of turn.",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { subtypes: "Forest" },
            },
            // CR 603.4 — checked as the Forest enters and again on
            // resolution, never counting the Forest that entered.
            condition: {
                kind: "controls-other-than-entering",
                filter: { subtypes: "Forest" },
                atLeast: 5,
            },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: 3,
                    toughness: 3,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
}));
