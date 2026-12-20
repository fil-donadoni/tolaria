// A compiled "Whenever this creature becomes tapped, it deals 1 damage to any
// target" head reaches the engine as a TARGETED trigger (CR 603.3d).
//
// The descriptor carries its `targetRequirement`; the `tapped` head's factory
// must forward it onto the rebuilt ability, or the trigger goes on the stack
// with no target and its `{ target: 0 }` damage lands nowhere. So the real
// Goblin Medics row is compiled, registered, tapped through the engine's tap
// choke point, and its raised target selection answered through `game.ts`.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { finalizeTargetSelection } from "../../game";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import {
    processPendingActionTriggers,
    resolveTopOfStack,
    tapPermanent,
    type GameState,
} from "../state";

const MEDICS_ID = "test-tapped-target-goblin-medics";
const BEAR_ID = "test-tapped-target-bear";

const outcome = compileCard(
    oracleCard({
        name: "Goblin Medics",
        manaCost: "{2}{R}",
        typeLine: "Creature — Goblin Shaman",
        oracleText:
            "Whenever this creature becomes tapped, it deals 1 damage to any target.",
        power: "1",
        toughness: "1",
    })
);
if (outcome.state === "unparsed")
    throw new Error(`Goblin Medics unparsed: ${JSON.stringify(outcome.gaps)}`);
registerTokenDefinition({
    ...outcome.definition,
    id: MEDICS_ID,
    rarity: "common",
} as CardDefinition);
registerTokenDefinition({
    id: BEAR_ID,
    name: "Test Bear",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
} satisfies CardDefinition);

function tapMedics(): GameState {
    const state = makeState({
        activePlayerId: "p1",
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [makeInstance(MEDICS_ID, { id: "medics" })],
            }),
            makePlayer("p2", {
                life: 20,
                battlefield: [
                    makeInstance(BEAR_ID, {
                        id: "bear",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
    const medics = state.players[0]!.battlefield[0]!;
    tapPermanent(state, medics);
    processPendingActionTriggers(state);
    return state;
}

describe("compiled 'becomes tapped' head with a target (CR 603.3d)", () => {
    it("asks its controller for a target as the trigger goes on the stack", () => {
        const state = tapMedics();
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "goblin-medics-trigger",
        ]);
        expect(state.pendingTarget?.kind).toBe("trigger");
        expect(state.pendingTarget?.playerId).toBe("p1");
    });

    it("deals 1 damage to the chosen player", () => {
        const state = tapMedics();
        const pending = state.pendingTarget!;
        pending.selected = [{ type: "player", id: "p2" }];
        finalizeTargetSelection(state, pending, "p1");
        expect(state.stack[0]?.targets).toEqual([{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        expect(state.players[1]!.life).toBe(19);
        expect(state.players[0]!.life).toBe(20);
    });

    it("deals 1 damage to the chosen creature", () => {
        const state = tapMedics();
        const pending = state.pendingTarget!;
        pending.selected = [{ type: "permanent", id: "bear" }];
        finalizeTargetSelection(state, pending, "p1");
        resolveTopOfStack(state);
        const bear = state.players[1]!.battlefield.find((c) => c.id === "bear");
        expect(bear?.damageMarked).toBe(1);
        expect(state.players[1]!.life).toBe(20);
    });
});
