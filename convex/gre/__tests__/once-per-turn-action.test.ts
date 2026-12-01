// CR 603.2h — "Do this only once each turn": the ability "triggers only if its
// source's controller has not yet taken the indicated action that turn". The
// gate is the ACTION taken (`TriggeredAbility.oncePerTurnAction` names the
// optional instruction; a "yes" records it on the source's
// `actionsTakenThisTurn`), never a trigger count: a declined "may" spends
// nothing.

import { describe, it, expect } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { GameEvent } from "../../cards/types";
import type { GameState } from "../state";
import { processPendingActionTriggers, resolveTopOfStack } from "../state";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";

const SOURCE_ID = "test-once-per-turn-action-creature";
const ABILITY_ID = "once-per-turn-action-draw";
registerTokenDefinition({
    id: SOURCE_ID,
    name: SOURCE_ID,
    rarity: "common",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        {
            id: ABILITY_ID,
            oracleText:
                "Whenever this creature becomes the target of a spell or ability, you may draw a card. Do this only once each turn.",
            event: "BECAME_TARGET",
            oncePerTurnAction: "$draw",
            matches: (event, self) =>
                event.type === "BECAME_TARGET" &&
                event.target.type === "permanent" &&
                event.target.id === self.id,
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Draw a card?",
                    bind: "$draw",
                },
                {
                    op: "if",
                    predicate: { binding: "$draw" },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
});

function becameTarget(instanceId: string): GameEvent {
    return {
        type: "BECAME_TARGET",
        sourceKind: "spell",
        target: { type: "permanent", id: instanceId },
        targetControllerId: "p1",
        sourceControllerId: "p2",
        sourceInstanceId: "some-stack-item",
    };
}

function setup(): GameState {
    const library = Array.from({ length: 5 }, (_, i) =>
        makeInstance(SOURCE_ID, {
            id: `lib-${i}`,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );
    return makeState({
        players: [
            makePlayer("p1", {
                library,
                battlefield: [
                    makeInstance(SOURCE_ID, {
                        id: "src",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function fire(state: GameState, count = 1): void {
    state.pendingEvents = Array.from({ length: count }, () =>
        becameTarget("src")
    );
    processPendingActionTriggers(state);
}

/** Resolves the top trigger, answering its "may" when it is asked. */
function resolveAnswering(state: GameState, accept: boolean): void {
    resolveTopOfStack(state);
    if ((state.pendingChoices ?? []).length > 0)
        applyMayPaySubmit(state, { playerId: "p1", accept });
}

const handSize = (state: GameState) => state.players[0].hand.length;

describe("Do this only once each turn (CR 603.2h)", () => {
    it("a declined may does not spend the turn: the ability triggers again on the next event", () => {
        const state = setup();
        fire(state);
        expect(state.stack).toHaveLength(1);
        resolveAnswering(state, false);
        expect(handSize(state)).toBe(0);

        fire(state);
        expect(state.stack).toHaveLength(1);
        resolveAnswering(state, true);
        expect(handSize(state)).toBe(1);
    });

    it("once the action is taken the ability does not trigger again that turn, and does next turn", () => {
        const state = setup();
        fire(state);
        resolveAnswering(state, true);
        expect(handSize(state)).toBe(1);
        expect(state.players[0].battlefield[0].actionsTakenThisTurn).toEqual([
            ABILITY_ID,
        ]);

        fire(state);
        expect(state.stack).toHaveLength(0);

        state.phase = "CLEANUP";
        advancePhase(state);
        expect(
            state.players[0].battlefield[0].actionsTakenThisTurn
        ).toBeUndefined();
        fire(state);
        expect(state.stack).toHaveLength(1);
    });

    it("simultaneous events: every trigger goes on the stack, but only the first yes takes the action", () => {
        const state = setup();
        fire(state, 2);
        expect(state.stack).toHaveLength(2);
        resolveAnswering(state, true);
        expect(handSize(state)).toBe(1);
        // The second trigger resolves without offering the action again.
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(handSize(state)).toBe(1);
    });

    it("survives the serialization round-trip — a save/load does not refund the action", () => {
        const state = setup();
        fire(state);
        resolveAnswering(state, true);
        const restored = expandState(compactState(state));
        fire(restored);
        expect(restored.stack).toHaveLength(0);
    });
});
