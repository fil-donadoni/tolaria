// TRK — blue cards, split by colour per ADR 0043. The registry's
// `import * as trk from "./sets/trk/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2).

import { defineCard } from "../../types";

// Anthropological Mission — {2}{U} Enchantment (TRK, issue #14374, standard
// Izzet Spellementals).
//   - "Whenever you cast a noncreature spell, put a quest counter on this
//     enchantment. Draw a card. Then discard a card unless this enchantment
//     has three or more quest counters on it." — a `spell-cast` head over
//     noncreature spells you cast (CR 603.2), a `counters` add (CR 122.1), a
//     `draw`, then an `if` on the live quest count (CR 608.2c — the counter
//     was put first, so the third cast already reads 3) whose `lt` branch
//     discards a card you choose (CR 701.9a).
// hand-tail: Then discard a card unless this enchantment has three or more quest counters on it. (#14374)
export const anthropologicalMission = defineCard(() => ({
    id: "93b458aa-a928-48ef-b685-1306cc65ad06", // TRK 46
    name: "Anthropological Mission",
    rarity: "uncommon",
    oracleText:
        "Whenever you cast a noncreature spell, put a quest counter on this enchantment. Draw a card. Then discard a card unless this enchantment has three or more quest counters on it.",
    manaCost: { X: 2, U: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "anthropological-mission-loot",
            oracleText:
                "Whenever you cast a noncreature spell, put a quest counter on this enchantment. Draw a card. Then discard a card unless this enchantment has three or more quest counters on it.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: "Creature" },
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "quest",
                    target: { ref: "$source" },
                    count: 1,
                },
                { op: "draw", player: "controller", count: 1 },
                {
                    op: "if",
                    predicate: {
                        left: {
                            counters: {
                                of: { ref: "$source" },
                                type: "quest",
                            },
                        },
                        op: "lt",
                        right: 3,
                    },
                    then: [
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card (Anthropological Mission).",
                            bind: "$discarded",
                        },
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$discarded" },
                        },
                    ],
                },
            ],
        },
    ],
}));
