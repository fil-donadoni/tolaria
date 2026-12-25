// Streets of New Capenna (SNC) — colorless cards.
//
// The five SNC "Triomes": non-basic triple-typed lands that enter tapped, tap
// for one of three colors, and have Cycling {3} (CR 702.29). All share the
// `makeTriome` factory (convex/cards/abilities/index.ts). Cycling is the
// engine/cost capability censused in the Mechanics Registry (issue #689).

import { getCardsExiledWith } from "../../../gre/exileLinks";
import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";
import { makeVehicle } from "../../abilities/vehicle";

// Unlicensed Hearse — {2} Artifact — Vehicle, */*. "{T}: Exile up to two target
// cards from a single graveyard. / Unlicensed Hearse's power and toughness are
// each equal to the number of cards exiled with it. / Crew 2".
//
// CR 604.3 / 613.4a: the P/T is a characteristic-defining `pt-cda`, re-read at
// every derivation from the linked pile (CR 607.2a, `getCardsExiledWith`), so
// an instant-speed exile resizes it at once and a new object (CR 400.7) starts
// at 0. The printed 0/0 `makeVehicle` needs is only the placeholder the CDA
// overrides (CR 604.3), crewed or not. "Up to two ... from a single
// graveyard" is a 0..2 `card` target with `sameController`: one graveyard, one
// owner (CR 108.4a).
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
                        op: "moveZone",
                        target: { target: 0 },
                        to: "exile",
                        linkToSource: true,
                    },
                    {
                        op: "moveZone",
                        target: { target: 1 },
                        to: "exile",
                        linkToSource: true,
                    },
                ],
            },
        ],
    })
);
