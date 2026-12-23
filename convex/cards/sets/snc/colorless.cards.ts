// Streets of New Capenna (SNC) — colorless cards.
//
// The five SNC "Triomes": non-basic triple-typed lands that enter tapped, tap
// for one of three colors, and have Cycling {3} (CR 702.29). All share the
// `makeTriome` factory (convex/cards/abilities/index.ts). Cycling is the
// engine/cost capability censused in the Mechanics Registry (issue #689).

import { getCardsExiledWith } from "../../../gre/exileLinks";
import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";
import { makeTriome } from "../../abilities";
import { makeVehicle } from "../../abilities/vehicle";

export const jetmirsGarden = defineCard(() =>
    makeTriome({
        id: "26d40e03-6de4-4373-9fbf-04c1dd79e995",
        name: "Jetmir's Garden",
        rarity: "rare",
        colors: ["R", "G", "W"],
    })
);

export const xandersLounge = defineCard(() =>
    makeTriome({
        id: "54f449ff-4025-465e-9ec5-a5cf42c4c9d3",
        name: "Xander's Lounge",
        rarity: "rare",
        colors: ["U", "B", "R"],
    })
);

export const sparasHeadquarters = defineCard(() =>
    makeTriome({
        id: "7363f1fb-9af3-4212-921f-d59533faf0e5",
        name: "Spara's Headquarters",
        rarity: "rare",
        colors: ["G", "W", "U"],
    })
);

export const ziatorasProvingGround = defineCard(() =>
    makeTriome({
        id: "75fdce80-e338-4a50-bdc6-786511feaeef",
        name: "Ziatora's Proving Ground",
        rarity: "rare",
        colors: ["B", "R", "G"],
    })
);

export const raffinesTower = defineCard(() =>
    makeTriome({
        id: "a2c56479-4bee-4edb-80d7-4af010b7c793",
        name: "Raffine's Tower",
        rarity: "rare",
        colors: ["W", "U", "B"],
    })
);

// Unlicensed Hearse — {2} Artifact — Vehicle, */*. "{T}: Exile up to two target
// cards from a single graveyard. / Unlicensed Hearse's power and toughness are
// each equal to the number of cards exiled with it. / Crew 2".
//
// CR 604.3 / 613.4a: the P/T is a characteristic-defining `pt-cda`, re-read at
// every derivation from the linked pile (CR 607.2a, `getCardsExiledWith`), so
// an instant-speed exile resizes it at once and a new object (CR 400.7) starts
// at 0. The CDA defines the stats whether or not it is a creature (CR 604.3a);
// CR 301.7a only gates them as a characteristic of a non-creature Vehicle, so
// `makeVehicle` runs with `ptIsCda` and the crew animation sets no base P/T
// over it. "Up to two ... from a single graveyard" is a 0..2 `card` target
// with `sameController` (the graveyard's owner, CR 108.4a).
//
// hand-tail: Unlicensed Hearse's power and toughness are each equal to the number of cards exiled with it. (#11601)
export const unlicensedHearse = defineCard(() =>
    makeVehicle({
        id: "93ee60f7-31dd-4bc6-b71f-57a1a0d19d20",
        name: "Unlicensed Hearse",
        rarity: "rare",
        manaCost: { X: 2 },
        oracleText:
            "{T}: Exile up to two target cards from a single graveyard.\nUnlicensed Hearse's power and toughness are each equal to the number of cards exiled with it.\nCrew 2 (Tap any number of creatures you control with total power 2 or more: This Vehicle becomes an artifact creature until end of turn.)",
        power: 0,
        toughness: 0,
        ptIsCda: true,
        crew: 2,
        staticEffects: [
            {
                kind: "pt-cda",
                applies: EFFECT_AFFECTS_SELF,
                compute: (source, state) => {
                    const n = getCardsExiledWith(state, source.id).length;
                    return { power: n, toughness: n };
                },
            },
        ],
        activatedAbilities: [
            {
                id: "unlicensed-hearse-exile",
                oracleText:
                    "{T}: Exile up to two target cards from a single graveyard.",
                cost: { tap: true },
                targetRequirement: {
                    type: "card",
                    count: { min: 0, max: 2 },
                    zone: "graveyard",
                    controller: "any",
                    sameController: true,
                },
                useStack: true,
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets", zone: "graveyard" },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$each" },
                                from: "graveyard",
                                to: "exile",
                                linkToSource: true,
                            },
                        ],
                    },
                ],
            },
        ],
    })
);
