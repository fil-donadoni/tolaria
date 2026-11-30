// SHM — red cards, split by colour per ADR 0043. The registry's
// `import * as shm from "./sets/shm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
// Modern Scryfall oracle text is authoritative (ADR 0004).

import { defineCard } from "../../types";

// Smash to Smithereens — {1}{R} Instant (SHM, modern Boros Burn).
//   - CR 701.8a — destroy moves the artifact to its owner's graveyard.
//   - CR 608.2h — "that artifact's controller" is read from the `$smashed`
//     snapshot taken BEFORE the destroy, so the controller is still dealt 3
//     damage when the artifact survives it (indestructible, regenerated).
//   - CR 608.2b — an illegal lone target means the spell doesn't resolve:
//     no destroy, no damage.
// hand-tail: Destroy target artifact. {self} deals 3 damage to that artifact's controller. (#10571)
export const smashToSmithereens = defineCard(() => ({
    id: "7eda1524-44dd-4f70-ac21-bac51578860e", // SHM 107
    name: "Smash to Smithereens",
    rarity: "common",
    oracleText:
        "Destroy target artifact. Smash to Smithereens deals 3 damage to that artifact's controller.",
    manaCost: { X: 1, R: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Artifact", count: 1 },
    effects: [
        { op: "destroy", target: { target: 0 }, bind: "$smashed" },
        {
            op: "dealDamage",
            amount: 3,
            to: { player: { ref: "$smashed.controller" } },
        },
    ],
}));
