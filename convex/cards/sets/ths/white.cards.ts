// ths — white cards (ADR 0043 colour split).

import { defineCard } from "../../types";
import { ELSPETH_SUNS_CHAMPION_EMBLEM_ID } from "../../emblems";
import { SOLDIER_TOKEN } from "../../sharedTokens";

// Elspeth, Sun's Champion — {4}{W}{W} Legendary Planeswalker — Elspeth, loyalty 4.
// "+1: Create three 1/1 white Soldier creature tokens.
//  −3: Destroy all creatures with power 4 or greater.
//  −7: You get an emblem with "Creatures you control get +2/+2 and have flying.""
//
// The −3 is a `forEach` over every battlefield creature with `powerAtLeast: 4`,
// read through the layer pipeline (CR 613.4), so a pump or counter counts and
// power 3 is spared; both players' creatures are swept (CR 701.8).
// The −7 emblem lives in `emblems.ts` as closures, which no Grammar Rule can
// emit (ADR 0162), so the card is hand-written.
// hand-tail: You get an emblem with "Creatures you control get +2/+2 and have flying." (#15233)
export const elspethSunsChampion = defineCard(() => ({
    id: "fd5b1633-c41d-42b1-af1b-4a872077ffbd",
    name: "Elspeth, Sun's Champion",
    rarity: "mythic",
    oracleText:
        '+1: Create three 1/1 white Soldier creature tokens.\n\u22123: Destroy all creatures with power 4 or greater.\n\u22127: You get an emblem with "Creatures you control get +2/+2 and have flying."',
    manaCost: { X: 4, W: 2 },
    types: ["Planeswalker"],
    supertypes: ["Legendary"],
    subtypes: ["Elspeth"],
    loyalty: 4,
    activatedAbilities: [
        {
            id: "elspeth-suns-champion-plus1",
            cost: { loyalty: 1 },
            useStack: true,
            oracleText: "+1: Create three 1/1 white Soldier creature tokens.",
            effects: [
                {
                    op: "createToken",
                    token: SOLDIER_TOKEN,
                    controller: "controller",
                    count: 3,
                },
            ],
        },
        {
            id: "elspeth-suns-champion-minus3",
            cost: { loyalty: -3 },
            useStack: true,
            oracleText:
                "\u22123: Destroy all creatures with power 4 or greater.",
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: ["Creature"], powerAtLeast: 4 },
                    },
                    effects: [{ op: "destroy", target: { ref: "$each" } }],
                },
            ],
        },
        {
            id: "elspeth-suns-champion-minus7",
            cost: { loyalty: -7 },
            useStack: true,
            oracleText:
                '\u22127: You get an emblem with "Creatures you control get +2/+2 and have flying."',
            effects: [
                { op: "emblem", emblem: ELSPETH_SUNS_CHAMPION_EMBLEM_ID },
            ],
        },
    ],
}));
