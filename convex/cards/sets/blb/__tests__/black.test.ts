// BLB — black cards (ADR 0043 colour split).
//
// Moonstone Harbinger: "Whenever you gain or lose life during your turn, Bats
// you control get +1/+0 and gain deathtouch until end of turn. This ability
// triggers only once each turn." Driven through the real life-change choke
// points and the trigger scan, resolved through `resolveTopOfStack`.
import { describe, it, expect } from "vitest";
import {
    gainLifeEmitting,
    getPlayer,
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
import { moonstoneHarbinger, thornplateIntimidator } from "../black.cards";
import { finalizeTargetSelection } from "../../../../game";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";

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

describe("Moonstone Harbinger (CR 119.3, CR 603.2)", () => {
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

// Thornplate Intimidator — ETB "target opponent loses 3 life unless they
// sacrifice a nonland permanent of their choice or discard a card" (CR 118.12,
// CR 119.3), through the real cast path and the may-pay answer primitive.
describe("Thornplate Intimidator (CR 118.12, CR 702.175)", () => {
    preloadDefinitions([thornplateIntimidator()]);
    const thornplate = getDefinition("42f66c4a-feaa-4ba6-aa56-955b43329a9e");

    function cast(opts: {
        offspring?: boolean;
        oppHand: number;
        oppPermanents: number;
    }): GameState {
        const card = makeInstance(thornplate.id, {
            id: "thorn",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const hand = Array.from({ length: opts.oppHand }, (_, i) =>
            makeInstance(grizzlyBears.id, {
                id: `h${i}`,
                controllerId: "p2",
                ownerId: "p2",
                zone: "hand",
            })
        );
        const perms = Array.from({ length: opts.oppPermanents }, (_, i) =>
            makeInstance(grizzlyBears.id, {
                id: `b${i}`,
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [card],
                    manaPool: {
                        W: 0,
                        U: 0,
                        B: 1,
                        R: 0,
                        G: 0,
                        C: opts.offspring ? 6 : 3,
                    },
                }),
                makePlayer("p2", { hand, battlefield: perms }),
            ],
        });
        finalizeTargetSelection(
            state,
            {
                playerId: "p1",
                cardInstanceId: "thorn",
                targetType: "any",
                count: 0,
                selected: [],
                ...(opts.offspring ? { kickerPayments: { offspring: 1 } } : {}),
            },
            "p1"
        );
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        return state;
    }

    function settle(state: GameState): void {
        let guard = 0;
        while (
            guard++ < 16 &&
            state.stack.length > 0 &&
            (state.pendingChoices ?? []).length === 0
        )
            resolveTopOfStack(state);
    }

    const life = (s: GameState): number => getPlayer(s, "p2").life;

    it("declining both costs loses 3 life", () => {
        const state = cast({ oppHand: 1, oppPermanents: 1 });
        settle(state);
        const start = life(state);
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        settle(state);
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        settle(state);
        expect(life(state)).toBe(start - 3);
    });

    it("sacrificing a nonland permanent saves the life", () => {
        const state = cast({ oppHand: 1, oppPermanents: 1 });
        settle(state);
        const start = life(state);
        applyMayPaySubmit(state, {
            playerId: "p2",
            accept: true,
            sacrificeIds: ["b0"],
        });
        settle(state);
        // No discard offer is left pending: the sacrifice ended the clause.
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(life(state)).toBe(start);
        expect(getPlayer(state, "p2").battlefield).toHaveLength(0);
    });

    it("discarding a card saves the life", () => {
        const state = cast({ oppHand: 1, oppPermanents: 1 });
        settle(state);
        const start = life(state);
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        settle(state);
        applyMayPaySubmit(state, {
            playerId: "p2",
            accept: true,
            discardIds: ["h0"],
        });
        settle(state);
        expect(life(state)).toBe(start);
        expect(getPlayer(state, "p2").hand).toHaveLength(0);
    });

    it("offspring pays for a 1/1 token copy", () => {
        const state = cast({ offspring: true, oppHand: 0, oppPermanents: 0 });
        for (let i = 0; i < 8 && state.stack.length > 0; i++) {
            resolveTopOfStack(state);
            processPendingActionTriggers(state);
            resolveTriggerOrder(state);
        }
        const tokens = getPlayer(state, "p1").battlefield.filter(
            (c) => c.isToken === true
        );
        expect(tokens).toHaveLength(1);
        expect(getEffectivePower(state, tokens[0]!)).toBe(1);
    });
});
