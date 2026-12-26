// HOB — colorless cards, split by colour per ADR 0043. The registry's
// `import * as hob from "./sets/hob/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../../../convex/cards/types";

// Elven Passage — "{T}, Pay 1 life, Sacrifice this land: Search your library
// for a basic land card, put it onto the battlefield tapped, then shuffle. You
// may behold an Elf. If you do, untap that land." (CR 701.23 search / 400.7 /
// 701.24 shuffle / 701.4a behold / 701.26 untap; CR 701.4b — "if you do" reads
// the may-pay's recorded behold answer.) The fetched land is snapshotted into
// `$land` by `moveZone`, and the trailing `mayPay` (behold leg, an Elf) gates
// the untap of THAT land, not the sacrificed source.
// hand-tail: {T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. You may behold an Elf. If you do, untap that land. (#14790)
export const elvenPassage = defineCard(() => ({
    id: "dd1fd2ab-2565-4798-a832-fc849df82f74",
    name: "Elven Passage",
    rarity: "rare",
    types: ["Land"],
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. You may behold an Elf. If you do, untap that land.",
    activatedAbilities: [
        {
            id: "elven-passage-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. You may behold an Elf. If you do, untap that land.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land", supertype: "Basic" },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                    tapped: true,
                    bind: "$land",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "mayPay",
                    player: "controller",
                    cost: {
                        behold: { filter: { subtypes: ["Elf"] }, count: 1 },
                    },
                    prompt: "Behold an Elf?",
                    bind: "$beheld",
                },
                {
                    op: "if",
                    predicate: { binding: "$beheld" },
                    then: [
                        {
                            op: "tapUntap",
                            action: "untap",
                            target: { ref: "$land" },
                        },
                    ],
                },
            ],
        },
    ],
}));
