// Synthetic Case card (CR 720, issue #14349), shared by the GRE, Bot and client
// wire tests: one "Solved" section holding every kind of ability CR 702.169a
// names (static, triggered, activated), which no printed Case does.

import { registerTokenDefinition } from "..";
import { lifeChangedTrigger } from "../abilities/triggers/lifeChangedTrigger";

export const CASE_ID = "test-case-all-abilities";
export const CASE_BEAR_ID = "test-case-bear-2-2";
export const CASE_TRIGGER_ID = "test-case-gain";
export const CASE_DRAW_ID = "test-case-draw";
export const CASE_MANA_ID = "test-case-mana";

registerTokenDefinition({
    id: CASE_ID,
    name: "Case of the Test Suite",
    rarity: "uncommon",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    subtypes: ["Case"],
    caseSections: {
        toSolve: {
            oracleText: "To solve — You've gained 5 or more life this turn.",
            condition: {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained"],
                combine: "any",
                atLeast: 5,
            },
        },
        solved: {
            staticEffects: [
                {
                    kind: "pt-buff",
                    applies: (target, source) =>
                        target.controllerId === source.controllerId &&
                        target.types.includes("Creature"),
                    power: 1,
                    toughness: 1,
                },
                {
                    kind: "keyword-grant",
                    applies: (target, source) =>
                        target.controllerId === source.controllerId &&
                        target.types.includes("Creature"),
                    keyword: "flying",
                },
            ],
            triggeredAbilities: [
                lifeChangedTrigger({
                    id: CASE_TRIGGER_ID,
                    oracleText: "Whenever you gain life, draw a card.",
                    scope: "your",
                    directions: ["gained"],
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                }),
            ],
            activatedAbilities: [
                {
                    id: CASE_DRAW_ID,
                    oracleText: "{T}: Draw a card.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
                {
                    id: CASE_MANA_ID,
                    oracleText: "{T}: Add {C}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
            ],
        },
    },
});

registerTokenDefinition({
    id: CASE_BEAR_ID,
    name: "Test Case Bear",
    rarity: "common",
    manaCost: { generic: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
});
