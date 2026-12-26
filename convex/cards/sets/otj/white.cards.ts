// OTJ — white cards, split by colour per ADR 0043. The registry's
// `import * as otj from "./sets/otj/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, PERMANENT_TYPES } from "../../types";

// Nurturing Pixie — {W} Creature — Faerie Rogue, 1/1 (hand tail, issue #14323,
// parent PRD #14296). "Flying\nWhen this creature enters, return up to one
// target non-Faerie, nonland permanent you control to its owner's hand. If a
// permanent was returned this way, put a +1/+1 counter on this creature."
//
// "up to one target" is a REAL target chosen when the trigger goes on the
// stack (CR 603.3d), `count 0..1`; `excludeSubtypes` is "non-Faerie" (CR 205.3)
// and `excludeTypes` is "nonland". The return is a `moveZone` binding the moved
// object; the counter is gated on that binding (CR 608.2c — "if a permanent was
// returned this way" asks whether the return happened): no target chosen, or a
// target that left, binds nothing and the counter is not put.
// hand-tail: When this creature enters, return up to one target non-Faerie, nonland permanent you control to its owner's hand. If a permanent was returned this way, put a +1/+1 counter on this creature. (#14323)
export const nurturingPixie = defineCard(() => ({
    id: "0fe155f6-888b-41a0-a9a0-be7bea998718",
    name: "Nurturing Pixie",
    rarity: "uncommon",
    oracleText:
        "Flying\nWhen this creature enters, return up to one target non-Faerie, nonland permanent you control to its owner's hand. If a permanent was returned this way, put a +1/+1 counter on this creature.",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Faerie", "Rogue"],
    power: 1,
    toughness: 1,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "nurturing-pixie-etb",
            oracleText:
                "When this creature enters, return up to one target non-Faerie, nonland permanent you control to its owner's hand. If a permanent was returned this way, put a +1/+1 counter on this creature.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: { min: 0, max: 1 },
                controller: "you",
                excludeTypes: "Land",
                excludeSubtypes: "Faerie",
            },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "hand",
                    bind: "$returned",
                },
                {
                    op: "if",
                    predicate: {
                        boundMatchesFilter: { ref: "$returned" },
                        filter: {},
                    },
                    then: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
}));
