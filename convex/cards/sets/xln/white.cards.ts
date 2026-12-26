// XLN — white cards, split by colour per ADR 0043. The registry's
// `import * as xln from "./sets/xln/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Settle the Wreckage — {2}{W}{W} Instant. "Exile all attacking creatures
// target player controls. That player may search their library for that many
// basic land cards, put those cards onto the battlefield tapped, then
// shuffle." (CR 701.13 exile, CR 701.23 search.)
//
// One `forEach` sweep over the attacking creatures the targeted player
// controls exiles them and binds each
// snapshot; the search ceiling reads `boundCount` AFTER the sweep, filtered to
// the targeted player as last-known controller (CR 608.2h) — "that many" is
// the creatures actually exiled, not those announced (a replacement that kept
// one off the exile zone is not counted). The search is the targeted player's
// own, "that player" (CR 701.23a), so every search Op names `{ target: 0 }`.
// The search is a "may" (min 0); "basic land card" is the Basic supertype
// (CR 205.4a).
//
// hand-tail: Exile all attacking creatures target player controls. That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle. (#14344)
export const settleTheWreckage = defineCard(() => ({
    id: "9cbd346e-098a-4cf6-a72f-468376fd2e8f",
    rarity: "rare",
    name: "Settle the Wreckage",
    oracleText:
        "Exile all attacking creatures target player controls. That player may search their library for that many basic land cards, put those cards onto the battlefield tapped, then shuffle.",
    manaCost: { X: 2, W: 2 },
    types: ["Instant"],
    targetRequirement: { type: "player", count: 1 },
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: { target: 0 },
                filter: { type: "Creature", isAttacking: true },
            },
            effects: [
                { op: "exile", target: { ref: "$each" }, bind: "$exiled" },
            ],
        },
        {
            op: "choice",
            kind: "search-library",
            player: { target: 0 },
            zone: "library",
            filter: { type: "Land", supertype: "Basic" },
            count: {
                min: 0,
                max: {
                    boundCount: {
                        of: { ref: "$exiled" },
                        controller: { target: 0 },
                    },
                },
            },
            prompt: "Search your library for that many basic land cards.",
            bind: "$found",
        },
        {
            op: "moveZone",
            cards: { ref: "$found" },
            player: { target: 0 },
            from: "library",
            to: "battlefield",
            tapped: true,
        },
        { op: "libraryLook", action: "shuffle", player: { target: 0 } },
    ],
}));
