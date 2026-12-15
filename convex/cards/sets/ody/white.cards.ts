// ody — white cards (ADR 0043 colour split).

import { defineCard, PERMANENT_TYPES } from "../../types";

// Karmic Justice — {2}{W} Enchantment (Odyssey #26, rare).
// "Whenever a spell or ability an opponent controls destroys a noncreature
//  permanent you control, you may destroy target permanent that opponent
//  controls."
//
// CR 603.3d — "target permanent that opponent controls" is announced as the
// trigger goes on the stack; the "you may" is answered on resolution
// (CR 603.5). `controller: "opponent"`: in a two-player game the one opponent
// is the player whose spell or ability did the destroying.
export const karmicJustice = defineCard(() => ({
    id: "c2ffb8e7-7ae3-4846-b3da-ca6b4598eb7c",
    rarity: "rare",
    name: "Karmic Justice",
    oracleText:
        "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, you may destroy target permanent that opponent controls.",
    manaCost: { X: 2, W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "karmic-justice-destroy",
            oracleText:
                "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, you may destroy target permanent that opponent controls.",
            head: {
                kind: "left",
                scope: "yours",
                filter: { excludeTypes: ["Creature"] },
                destroyedBy: "opponent",
            },
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Destroy target permanent that opponent controls?",
                    bind: "$may1",
                },
                {
                    op: "if",
                    predicate: { binding: "$may1" },
                    then: [{ op: "destroy", target: { target: 0 } }],
                },
            ],
        },
    ],
}));
