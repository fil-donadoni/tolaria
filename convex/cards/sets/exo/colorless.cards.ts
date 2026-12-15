// exo (Exodus) — colorless cards (ADR 0043 colour split). Modern Scryfall
// oracle text is authoritative (ADR 0004). Lands and colourless artifacts
// (no coloured cost) live here per the colour-split convention.

import { defineCard } from "../../types";

// City of Traitors — "When you play another land, sacrifice this land.
// {T}: Add {C}{C}." (CR 603.2 triggered ability, CR 701.21 sacrifice.) The
// trigger sacrifices its own source. Vintage Cube free tranche (issue #675,
// ADR 0041).
// hand-tail: When you play another land, sacrifice this land. (#8505)
export const cityOfTraitors = defineCard(() => ({
    id: "a7a8b6b8-b95f-4014-b17a-a6d44d965995",
    rarity: "rare",
    name: "City of Traitors",
    oracleText:
        "When you play another land, sacrifice this land.\n{T}: Add {C}{C}.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "city-of-traitors-mana",
            oracleText: "{T}: Add {C}{C}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => ctx.addMana({ C: 2 }),
            manaProduced: { C: 2 },
        },
    ],
    triggerDescriptors: [
        {
            id: "city-of-traitors-sac",
            oracleText: "When you play another land, sacrifice this land.",
            head: {
                kind: "entered",
                scope: "another-yours",
                filter: { types: ["Land"] },
                played: true,
            },
            effects: [{ op: "sacrifice", target: { ref: "$source" } }],
        },
    ],
}));
