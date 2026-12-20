// BLB — black cards (ADR 0043 colour split).
//
// Moonstone Harbinger: "Whenever you gain or lose life during your turn, Bats
// you control get +1/+0 and gain deathtouch until end of turn. This ability
// triggers only once each turn." Driven through the real life-change choke
// points and the trigger scan, resolved through `resolveTopOfStack`.
import { describe, it, expect } from "vitest";
import {
    gainLifeEmitting,
    loseLifeEmitting,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../../__tests__/setup.helper";
import { getDefinition, preloadDefinitions } from "../../../registry";
import { moonstoneHarbinger } from "../black.cards";

// A new hand-written card is not in the clean-tree catalogue (ADR 0157).
preloadDefinitions([moonstoneHarbinger()]);
const harbinger = getDefinition("59e4aa8d-1d06-48db-b205-aa2f1392bbcb");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function board(activePlayerId: string): {
    state: GameState;
    bat: CardInstanceState;
    bears: CardInstanceState;
} {
    const bat = makeInstance(harbinger.id, {
        id: "bat",
        controllerId: "p1",
        ownerId: "p1",
    });
    const bears = makeInstance(grizzlyBears.id, {
        id: "bears",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        activePlayerId,
        priorityPlayerId: activePlayerId,
        players: [
            makePlayer("p1", { battlefield: [bat, bears] }),
            makePlayer("p2"),
        ],
    });
    return { state, bat, bears };
}

function drain(state: GameState): void {
    processPendingActionTriggers(state);
    resolveTriggerOrder(state);
    while (state.stack.length > 0) resolveTopOfStack(state);
}

describe("Moonstone Harbinger (CR 119.3, CR 603.2h)", () => {
    it("gaining life on your turn pumps Bats you control, not other creatures", () => {
        const { state, bat, bears } = board("p1");
        gainLifeEmitting(state, "p1", 2);
        drain(state);
        expect(getEffectivePower(state, bat)).toBe(2);
        expect(getEffectiveToughness(state, bat)).toBe(3);
        expect(getEffectivePower(state, bears)).toBe(2);
    });

    it("losing life on your turn triggers it too", () => {
        const { state, bat } = board("p1");
        loseLifeEmitting(state, "p1", 1);
        drain(state);
        expect(getEffectivePower(state, bat)).toBe(2);
    });

    it("triggers only once each turn", () => {
        const { state, bat } = board("p1");
        gainLifeEmitting(state, "p1", 2);
        drain(state);
        gainLifeEmitting(state, "p1", 2);
        loseLifeEmitting(state, "p1", 1);
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        expect(state.stack).toHaveLength(0);
        expect(getEffectivePower(state, bat)).toBe(2);
    });

    it("does nothing during an opponent's turn", () => {
        const { state, bat } = board("p2");
        gainLifeEmitting(state, "p1", 2);
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        expect(state.stack).toHaveLength(0);
        expect(getEffectivePower(state, bat)).toBe(1);
    });
});
