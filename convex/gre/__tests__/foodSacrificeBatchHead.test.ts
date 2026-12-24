// "Whenever you sacrifice one or more Foods" (CR 603.2c): one firing for the
// Foods sacrificed together, none for a non-Food.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { processPendingActionTriggers } from "../state";

const FOOD = "test-14038-batch-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test Batch Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);

const WATCHER = "test-14038-batch-watcher";
registerTokenDefinition({
    id: WATCHER,
    name: "Test Batch Watcher",
    rarity: "common",
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-14038-batch-watcher",
            oracleText:
                "Whenever you sacrifice one or more Foods, you gain 1 life.",
            head: {
                kind: "sacrificed",
                scope: "yours",
                filter: { subtypes: "Food" },
                oncePerEventBatch: true,
            },
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
} satisfies CardDefinition);

function firings(subtypes: string[]): number {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(WATCHER, {
                        id: "watcher",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    state.pendingEvents = subtypes.map((subtype, i) => ({
        type: "PERMANENT_LEFT" as const,
        instanceId: `gone-${i}`,
        controllerId: "p1",
        ownerId: "p1",
        types: ["Artifact"],
        subtypes: [subtype],
        wasAura: false,
        toZone: "graveyard" as const,
        cause: "sacrifice" as const,
    }));
    processPendingActionTriggers(state);
    return state.stack.length;
}

describe("one or more Foods sacrificed (CR 603.2c)", () => {
    it("two Foods sacrificed together fire once", () => {
        expect(firings(["Food", "Food"])).toBe(1);
    });

    it("a non-Food artifact does not fire it", () => {
        expect(firings(["Clue"])).toBe(0);
    });
});
