// mh1 — black cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Yawgmoth, Thran Physician — {2}{B}{B} Legendary Creature — Human Cleric 2/4
// (MH1 116). Every clause is an already-exercised shape; only the conjunction
// "put a counter on up to one target creature AND draw a card" is beyond the
// grammar (leverage 1, below the hand-tail floor), so the activated ability is
// written by hand from the two halves the compiler lowers on their own.
//
// CR 702.16a — "Protection from Humans" names a subtype: it applies to sources
// that are Humans, parsed by the one `parseProtectionQuality` authority.
//
// The sacrifice ability's target is "up to one": with no target announced the
// ability has no targets and resolves normally, so the card is drawn; with a
// target that has become illegal, CR 608.2b — all of its targets are illegal,
// so the ability doesn't resolve and no card is drawn.
//
// CR 701.34a — the discard ability's proliferate chooses any number of
// permanents and/or players that have a counter.
// hand-tail: Pay 1 life, Sacrifice another creature: Put a -1/-1 counter on up to one target creature and draw a card. (#10550)
export const yawgmothThranPhysician = defineCard(() => ({
    id: "8690cbcc-f8fd-41f7-9e28-e61c12b04014", // MH1 116
    rarity: "mythic",
    name: "Yawgmoth, Thran Physician",
    oracleText:
        "Protection from Humans\nPay 1 life, Sacrifice another creature: Put a -1/-1 counter on up to one target creature and draw a card.\n{B}{B}, Discard a card: Proliferate. (Choose any number of permanents and/or players, then give each another counter of each kind already there.)",
    manaCost: { X: 2, B: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Human", "Cleric"],
    power: 2,
    toughness: 4,
    staticAbilities: ["protection from humans"],
    activatedAbilities: [
        {
            id: "yawgmoth-sacrifice-counter-draw",
            oracleText:
                "Pay 1 life, Sacrifice another creature: Put a -1/-1 counter on up to one target creature and draw a card.",
            cost: {
                life: 1,
                sacrificeFilter: { types: ["Creature"], excludeSource: true },
            },
            useStack: true,
            targetRequirement: {
                type: "Creature",
                count: { min: 0, max: 1 },
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "-1/-1",
                    target: { target: 0 },
                    count: 1,
                },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
        {
            id: "yawgmoth-discard-proliferate",
            oracleText: "{B}{B}, Discard a card: Proliferate.",
            cost: {
                mana: { B: 2 },
                discardFilter: { filter: {}, count: 1 },
            },
            useStack: true,
            effects: [{ op: "proliferate", player: "controller" }],
        },
    ],
}));
