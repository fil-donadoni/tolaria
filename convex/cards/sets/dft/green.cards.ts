// dft — green cards (ADR 0043 colour split).
import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";
import { makeVehicle } from "../../abilities/vehicle";

// Lumbering Worldwagon — {2}{G} Artifact — Vehicle, */4. "This Vehicle's power
// is equal to the number of lands you control. / Whenever this Vehicle enters
// or attacks, you may search your library for a basic land card, put it onto
// the battlefield tapped, then shuffle. / Crew 4".
//
// CR 604.3 / 613.4a: the power is a characteristic-defining `pt-cda`, re-read
// at every derivation, so a land entering or leaving resizes it at once; the
// printed 0/4 `makeVehicle` needs is the base the CDA adds onto (CR 301.7a:
// only a creature has P/T, so the CDA shows only while crewed).
// CR 603.2 / 603.6a / 508.3a: ONE trigger over the source's own entry and
// attack (`enters-or-attacks`). CR 701.23b: a "may search" for a stated
// quality never compels the find; the whole "may search ... then shuffle"
// sequence sits behind one `mayPay`, the shuffle being CR 701.24.
// hand-tail: This Vehicle's power is equal to the number of lands you control. (#14360)
export const lumberingWorldwagon = defineCard(() =>
    makeVehicle({
        id: "9f989c59-7b2a-4036-9ea2-cd0c7e85c15b",
        name: "Lumbering Worldwagon",
        rarity: "rare",
        manaCost: { X: 2, G: 1 },
        oracleText:
            "This Vehicle's power is equal to the number of lands you control.\nWhenever this Vehicle enters or attacks, you may search your library for a basic land card, put it onto the battlefield tapped, then shuffle.\nCrew 4 (Tap any number of creatures you control with total power 4 or more: This Vehicle becomes an artifact creature until end of turn.)",
        power: 0,
        toughness: 4,
        crew: 4,
        staticEffects: [
            {
                kind: "pt-cda",
                applies: EFFECT_AFFECTS_SELF,
                compute: (source, state) => {
                    let lands = 0;
                    for (const player of state.players) {
                        for (const card of player.battlefield) {
                            if (
                                card.controllerId === source.controllerId &&
                                card.types.includes("Land")
                            ) {
                                lands++;
                            }
                        }
                    }
                    return { power: lands, toughness: 0 };
                },
            },
        ],
        triggerDescriptors: [
            {
                id: "lumbering-worldwagon-fetch",
                oracleText:
                    "Whenever this Vehicle enters or attacks, you may search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
                head: { kind: "enters-or-attacks" },
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Search your library for a basic land card?",
                        bind: "$search",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$search" },
                        then: [
                            {
                                op: "choice",
                                kind: "search-library",
                                player: "controller",
                                zone: "library",
                                filter: { type: "Land", supertype: "Basic" },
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
                            },
                            {
                                op: "libraryLook",
                                action: "shuffle",
                                player: "controller",
                            },
                        ],
                    },
                ],
            },
        ],
    })
);
