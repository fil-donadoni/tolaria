// C17 — red cards, split by colour per ADR 0043. The registry's
// `import * as c17 from "./sets/c17/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Kindred Charge — {4}{R}{R} Sorcery. The type is chosen at resolution
// (`chooseCreatureType`, Tsabo's Decree's shape); the `forEach` freezes its
// members first, so a copy just made is never copied in turn. "Those tokens
// gain haste" is a lasting grant with no duration (CR 611.2a), not a copiable
// "except it has haste": a copy of the token does not have it. "Exile them" is
// ONE delayed trigger over every token (CR 603.7a).
// hand-tail: Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of that creature. Those tokens gain haste. Exile them at the beginning of the next end step. (#14789)
export const kindredCharge = defineCard(() => ({
    id: "3e7dc7f0-ba05-4a13-b8e0-7f536fbf0f34",
    name: "Kindred Charge",
    rarity: "rare",
    oracleText:
        "Choose a creature type. For each creature you control of the chosen type, create a token that's a copy of that creature. Those tokens gain haste. Exile them at the beginning of the next end step.",
    manaCost: { X: 4, R: 2 },
    types: ["Sorcery"],
    effects: [
        {
            op: "chooseCreatureType",
            player: "controller",
            prompt: "Choose a creature type (Kindred Charge)",
            bind: "$type",
        },
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature", subtype: { ref: "$type" } },
            },
            effects: [
                {
                    op: "createTokenCopy",
                    source: { ref: "$each" },
                    controller: "controller",
                    bindAll: "$tokens",
                },
            ],
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$tokens" },
            effects: [
                {
                    op: "grantAbility",
                    target: { ref: "$each" },
                    ability: "haste",
                },
            ],
        },
        {
            op: "delayedTrigger",
            timing: "next-end-step",
            oracleText: "Exile them at the beginning of the next end step.",
            capture: { $tokens: { select: { set: "bound", ref: "$tokens" } } },
            effects: [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$tokens" },
                    effects: [{ op: "exile", target: { ref: "$each" } }],
                },
            ],
        },
    ],
}));
