// TRK — colorless cards, split by colour per ADR 0043. The registry's
// `import * as trk from "./sets/trk/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live here.

import { entersOrUpkeepTrigger } from "../../abilities/triggers/entersOrUpkeepTrigger";
import { defineCard, PERMANENT_TYPES } from "../../types";

// Deep Space 9 — {9} Legendary Artifact — Spacecraft (modern Tron, issue
// #10552).
//   - "When Deep Space 9 enters and at the beginning of your upkeep, …" —
//     ONE Oracle line over two events (CR 603.2), the compiled
//     `enters-or-upkeep` head. Body: `exileTopOfLibrary` four, face up
//     (CR 701.13a), `bindAll` the exiled set, then "put all permanent cards
//     exiled this way onto the battlefield" as ONE instruction (CR 608.2c):
//     `forEach { set: "bound", filter: permanent card (CR 110.4a) }` +
//     `simultaneous`, handed whole to the batch return from exile. The cards
//     enter under their owner's (= the controller's) control.
//   - Station (CR 702.184a) and "9+ | Creatures you control get +3/+3."
//     (CR 721.2a) — `stationThresholds`, no P/T box (CR 721.2c).
// hand-tail: When {self} enters and at the beginning of your upkeep, exile the top four cards of your library. Put all permanent cards exiled this way onto the battlefield. (#10552)
export const deepSpace9 = defineCard(() => ({
    id: "76b039c5-e0a1-410a-954b-52f304e31f7f", // TRK 263
    name: "Deep Space 9",
    rarity: "mythic",
    oracleText:
        "When Deep Space 9 enters and at the beginning of your upkeep, exile the top four cards of your library. Put all permanent cards exiled this way onto the battlefield.\nStation (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery.)\n9+ | Creatures you control get +3/+3.",
    manaCost: { X: 9 },
    types: ["Artifact"],
    subtypes: ["Spacecraft"],
    supertypes: ["Legendary"],
    triggeredAbilities: [
        entersOrUpkeepTrigger({
            id: "deep-space-9-exile-four",
            oracleText:
                "When Deep Space 9 enters and at the beginning of your upkeep, exile the top four cards of your library. Put all permanent cards exiled this way onto the battlefield.",
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: 4,
                    bindAll: "$exiled",
                },
                {
                    op: "forEach",
                    select: {
                        set: "bound",
                        ref: "$exiled",
                        filter: { type: [...PERMANENT_TYPES] },
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "exile",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        }),
    ],
    stationThresholds: [
        {
            charge: 9,
            staticEffects: [
                {
                    kind: "pt-buff",
                    applies: (target, source, ctx) =>
                        ctx.isCreature(target) &&
                        target.controllerId === source.controllerId,
                    power: 3,
                    toughness: 3,
                },
            ],
        },
    ],
}));

// Temporal Anomaly — Land (TRK, issue #11577, Pioneer Bant Scapeshift).
//   - "{T}: Add {C}." — a fixed-output mana ability (CR 605.1a, CR 605.3b:
//     no stack), `manaProduced` is the descriptor every mana authority reads.
//   - "{3}{G}, {T}, Sacrifice this land: Mill four cards. You may put a
//     permanent card from among them into your hand. Create a tapped Planet
//     land token named New Planet with "{T}: Add one mana of any color.""
//     — the sacrifice is a cost (CR 118.1, CR 602.2b). `mill` binds the four
//     milled cards (`bindAll`, CR 701.17a) so the "from among them" pick is
//     scoped to THIS mill, never an older graveyard card; the pick is
//     optional (`min: 0`) and takes a permanent card (CR 110.4a). The token
//     (CR 111.1) is a Land — Planet (CR 205.3i), enters tapped
//     (CR 110.5b `entersTapped`), carrying the any-colour mana ability the
//     Treasure token uses (`manaChoices`, CR 605.1a).
// hand-tail: {3}{G}, {T}, Sacrifice this land: Mill four cards. You may put a permanent card from among them into your hand. Create a tapped Planet land token named New Planet with "{T}: Add one mana of any color." (#11577)
export const temporalAnomaly = defineCard(() => ({
    id: "d2000219-0a57-48e6-ab0f-d5ad0fb7bcf6", // TRK
    name: "Temporal Anomaly",
    rarity: "rare",
    oracleText:
        '{T}: Add {C}.\n{3}{G}, {T}, Sacrifice this land: Mill four cards. You may put a permanent card from among them into your hand. Create a tapped Planet land token named New Planet with "{T}: Add one mana of any color."',
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "temporal-anomaly-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
            effects: [{ op: "addMana", mana: { C: 1 } }],
        },
        {
            id: "temporal-anomaly-mill-planet",
            oracleText:
                '{3}{G}, {T}, Sacrifice this land: Mill four cards. You may put a permanent card from among them into your hand. Create a tapped Planet land token named New Planet with "{T}: Add one mana of any color."',
            cost: { mana: { X: 3, G: 1 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 4,
                    bindAll: "$milled",
                },
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: "$milled" }],
                    filter: { type: [...PERMANENT_TYPES] },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a permanent card from among the milled cards into your hand.",
                    bind: "$permanent",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$permanent" },
                    player: "controller",
                    from: "graveyard",
                    to: "hand",
                },
                {
                    op: "createToken",
                    controller: "controller",
                    token: {
                        name: "New Planet",
                        types: ["Land"],
                        subtypes: ["Planet"],
                        entersTapped: true,
                        activatedAbilities: [
                            {
                                id: "new-planet-token-mana",
                                oracleText: "{T}: Add one mana of any color.",
                                cost: { tap: true },
                                useStack: false,
                                manaChoices: [
                                    { W: 1 },
                                    { U: 1 },
                                    { B: 1 },
                                    { R: 1 },
                                    { G: 1 },
                                ],
                            },
                        ],
                    },
                },
            ],
        },
    ],
}));
