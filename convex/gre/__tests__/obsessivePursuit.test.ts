// Obsessive Pursuit, the compiled card, through the real trigger scan and
// stack (issue #14319).
//
//   CR 701.21a — "To sacrifice a permanent, its controller moves it from the
//   battlefield directly to its owner's graveyard."

import { describe, expect, it } from "vitest";
import { getDefinition, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { emitAttackersDeclaredEvents } from "../phases";
import { removePermanentTo, resolveTopOfStack } from "../state";
import { collectTriggers, placeTriggersOnStack } from "../triggers";
import type { GameEvent } from "../../cards/types";

const PURSUIT = getDefinition("e837e29c-d241-43c8-8f45-05056e082b60");
const BEAR = "test-14319-pursuit-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Pursuit Bear",
    rarity: "common",
    types: ["Creature"],
    power: 2,
    toughness: 2,
});

const own = (id: string, definition: string) =>
    makeInstance(definition, { id, controllerId: "p1", ownerId: "p1" });

function board(fodder: number) {
    return makeState({
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [
                    own("pursuit", PURSUIT.id),
                    own("attacker", BEAR),
                    ...Array.from({ length: fodder }, (_, i) =>
                        own(`fodder${i}`, BEAR)
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function attackAfterSacrificing(sacrifices: number) {
    const state = board(sacrifices);
    for (let i = 0; i < sacrifices; i++)
        removePermanentTo(state, `fodder${i}`, "graveyard", "sacrifice");
    state.phase = "DECLARE_ATTACKERS";
    state.combat = {
        attackerIds: ["attacker"],
        confirmed: true,
        blockerAssignments: {},
        blockersConfirmed: false,
    };
    state.players[0].battlefield.find((c) => c.id === "attacker")!.isAttacking =
        true;
    // The one attacking creature is the one legal target (CR 603.3d).
    emitAttackersDeclaredEvents(state);
    resolveTopOfStack(state);
    return projectPublicState(state, 1, "p1").players[0].battlefield.find(
        (c) => c.id === "attacker"
    )!;
}

describe("Obsessive Pursuit (CR 701.21a)", () => {
    it("puts one counter per sacrifice, without lifelink below three", () => {
        const attacker = attackAfterSacrificing(2);
        expect(attacker.counters?.["+1/+1"]).toBe(2);
        expect(attacker.staticAbilities).not.toContain("lifelink");
    });

    it("also grants lifelink at three", () => {
        const attacker = attackAfterSacrificing(3);
        expect(attacker.counters?.["+1/+1"]).toBe(3);
        expect(attacker.staticAbilities).toContain("lifelink");
    });

    it.each<[string, GameEvent]>([
        [
            "on entering",
            {
                type: "PERMANENT_ENTERED",
                instanceId: "pursuit",
                controllerId: "p1",
                cardId: PURSUIT.id,
                types: ["Enchantment"],
            },
        ],
        [
            "at its controller's upkeep",
            { type: "PHASE_BEGIN", phase: "UPKEEP", activePlayerId: "p1" },
        ],
    ])("loses 1 life and creates a Clue %s", (_, event) => {
        const state = board(0);
        const triggers = collectTriggers(state, [event]);
        expect(triggers).toHaveLength(1);
        placeTriggersOnStack(state, triggers);
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(19);
        expect(
            state.players[0].battlefield.filter((c) =>
                c.subtypes.includes("Clue")
            )
        ).toHaveLength(1);
    });
});
