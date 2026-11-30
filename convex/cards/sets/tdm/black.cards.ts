// TDM — black cards, split by colour per ADR 0043. The registry's
// `import * as tdm from "./sets/tdm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Strategic Betrayal — {1}{B} Sorcery. The targeted opponent picks the
// creature (a `choose-permanents` pick over their own battlefield — not a
// target, so hexproof does not bar it), which is exiled (CR 701.13a); then
// their whole graveyard moves to exile (`moveZone`'s whole-zone shape, the
// Tormod's Crypt Op).
// hand-tail: Target opponent exiles a creature they control and their graveyard. (#10580)
export const strategicBetrayal = defineCard(() => ({
    id: "95617742-548d-464a-bb89-a858ffa9018f",
    rarity: "uncommon",
    name: "Strategic Betrayal",
    oracleText:
        "Target opponent exiles a creature they control and their graveyard.",
    manaCost: { X: 1, B: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "player", count: 1, controller: "opponent" },
    effects: [
        {
            op: "choice",
            kind: "choose-permanents",
            player: { target: 0 },
            zone: "battlefield",
            filter: { type: "Creature" },
            count: 1,
            prompt: "Strategic Betrayal: exile a creature you control.",
            bind: "$betrayed",
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$betrayed" },
            effects: [{ op: "exile", target: { ref: "$each" } }],
        },
        {
            op: "moveZone",
            player: { target: 0 },
            from: "graveyard",
            to: "exile",
        },
    ],
}));
