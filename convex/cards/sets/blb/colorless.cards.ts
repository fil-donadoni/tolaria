// blb — colorless cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Heirloom Epic — {1} Artifact — Book. "{4}, {T}: Draw a card. For each mana
// in this ability's activation cost, you may tap an untapped creature you
// control rather than pay that mana. Activate only as a sorcery."
//
// The substitution is the tap-other picker's `substitutesGeneric` shape (the
// one Waterbend, CR 701.67a, rides), narrowed to creatures: each picked
// creature pays one generic pip of the {4}, up to four. The {T} is the
// source's own tap (`tap: true`), not a substitutable mana. Timing is
// `sorcerySpeedOnly` (CR 602.3b).
// hand-tail: {4}, {T}: Draw a card. For each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay that mana. Activate only as a sorcery. (#13499)
export const heirloomEpic = defineCard(() => ({
    id: "7839ce48-0175-494a-ab89-9bdfb7a50cb1",
    name: "Heirloom Epic",
    rarity: "uncommon",
    oracleText:
        "{4}, {T}: Draw a card. For each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay that mana. Activate only as a sorcery.",
    manaCost: { X: 1 },
    types: ["Artifact"],
    subtypes: ["Book"],
    activatedAbilities: [
        {
            id: "heirloom-epic-draw",
            oracleText:
                "{4}, {T}: Draw a card. For each mana in this ability's activation cost, you may tap an untapped creature you control rather than pay that mana. Activate only as a sorcery.",
            cost: {
                mana: { X: 4 },
                tap: true,
                tapOtherFilter: {
                    filter: {
                        types: ["Creature"],
                        controllerRelation: "you",
                    },
                    substitutesGeneric: 4,
                },
            },
            useStack: true,
            sorcerySpeedOnly: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
}));
