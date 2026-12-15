// Trigger suppression through the COMPILED catalogue cards, end to end:
// Oracle line → grammar → `compiledStaticEffects` → `resolveCompiledStatic`
// → the trigger scan (`processPendingActionTriggers` → `collectTriggers`).
// The mechanism's edges live in `triggerSuppression.test.ts`; this file only
// proves the shipped cards reach it.

import { describe, expect, it } from "vitest";
import {
    getPlayer,
    processPendingActionTriggers,
    putHandCardOntoBattlefield,
    removePermanentTo,
    type GameState,
} from "../state";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { ExpandedCardDefinition } from "../../cards/types";

const TORPOR_ORB = "953610f6-ea96-4e71-969f-50ecac09c091";
const HUSHBRINGER = "663b3e6f-1099-4de8-a0a7-6f1919c38010";

const BEAR = "test-11397c-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Bear",
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
} satisfies ExpandedCardDefinition);

/** "Whenever a creature enters or dies, you gain 1 life." */
const WATCHER = "test-11397c-watcher";
registerTokenDefinition({
    id: WATCHER,
    name: "Test Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        {
            id: "test-11397c-watcher-trigger",
            oracleText: "Whenever a creature enters or dies, you gain 1 life.",
            event: ["PERMANENT_ENTERED", "CREATURE_DIED"],
            matches: (event) =>
                event.type === "CREATURE_DIED" ||
                (event.type === "PERMANENT_ENTERED" &&
                    event.types.includes("Creature")),
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies ExpandedCardDefinition);

function board(battlefield: string[], hand: string[] = []): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: battlefield.map((id, i) =>
                    makeInstance(id, {
                        id: `bf-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
                hand: hand.map((id, i) =>
                    makeInstance(id, {
                        id: `hand-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
}

function stackedCount(state: GameState): number {
    processPendingActionTriggers(state);
    return state.stack.length;
}

describe("trigger suppression — compiled catalogue cards (full path)", () => {
    it("Torpor Orb stops a creature's entry from triggering", () => {
        const state = board([TORPOR_ORB, WATCHER], [BEAR]);
        expect(putHandCardOntoBattlefield(state, "p1", "hand-0")).toBe(true);
        expect(stackedCount(state)).toBe(0);
    });

    it("Torpor Orb leaves a creature's death alone", () => {
        const state = board([TORPOR_ORB, WATCHER, BEAR]);
        removePermanentTo(state, "bf-2", "graveyard");
        expect(stackedCount(state)).toBe(1);
    });

    it("Hushbringer stops a creature's death from triggering", () => {
        const state = board([HUSHBRINGER, WATCHER, BEAR]);
        removePermanentTo(state, "bf-2", "graveyard");
        expect(stackedCount(state)).toBe(0);
        expect(getPlayer(state, "p1").graveyard).toHaveLength(1);
    });
});
