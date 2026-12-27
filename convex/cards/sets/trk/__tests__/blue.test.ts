// Per-card behavior tests for blue cards in
// `convex/cards/sets/trk/blue.cards.ts` (split by colour per ADR 0043).
//
// Anthropological Mission (issue #14374): "Whenever you cast a noncreature
// spell, put a quest counter on this enchantment. Draw a card. Then discard a
// card unless this enchantment has three or more quest counters on it."
// Driven through the real cast event, trigger scan, stack and Pending Choice.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import {
    emitSpellCastEvent,
    getPlayer,
    resolveTopOfStack,
} from "../../../../gre/state";
import type { CardInstanceState, GameState } from "../../../../gre/state";
import {
    collectTriggers,
    placeTriggersOnStack,
} from "../../../../gre/triggers";
import { applyPendingChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import { preloadDefinitions } from "../../../registry";
import { anthropologicalMission as factory } from "../blue.cards";

const mission = factory();
// A new hand-written card is absent from the clean-tree registry.
preloadDefinitions([mission]);

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // creature {1}{G}
const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b"; // land
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a"; // instant

function card(cardId: string, id: string, extra = {}): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...extra,
    });
}

function board(quest: number): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    card(mission.id, "mission", { counters: { quest } }),
                ],
                hand: [card(FOREST, "hand-forest")],
                library: [card(FOREST, "lib-1"), card(FOREST, "lib-2")],
            }),
            makePlayer("p2"),
        ],
    });
}

/** `caster` casts `cardId`; scans the cast event and resolves the trigger. */
function castAndResolve(
    state: GameState,
    cardId: string,
    caster = "p1"
): number {
    pushSpell(state, cardId, caster);
    emitSpellCastEvent(state, state.stack[state.stack.length - 1]);
    const triggers = collectTriggers(state, state.pendingEvents ?? []);
    state.pendingEvents = [];
    if (triggers.length === 0) return 0;
    placeTriggersOnStack(state, triggers);
    resolveTopOfStack(state);
    return triggers.length;
}

const quest = (s: GameState) =>
    getPlayer(s, "p1").battlefield.find((c) => c.id === "mission")?.counters
        ?.quest ?? 0;

describe("Anthropological Mission — loot until three quest counters (CR 122.1, CR 701.9)", () => {
    it("below three counters: counter, draw, then a discard is owed", () => {
        const state = board(0);
        expect(castAndResolve(state, BOLT)).toBe(1);
        expect(quest(state)).toBe(1);
        const p1 = getPlayer(state, "p1");
        expect(p1.hand.map((c) => c.id)).toContain("lib-1");
        const offer = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["hand-forest"],
        });
        const after = getPlayer(state, "p1");
        expect(after.hand.map((c) => c.id)).toEqual(["lib-1"]);
        expect(after.graveyard.map((c) => c.id)).toContain("hand-forest");
    });

    it("the third counter lands: draw with no discard", () => {
        const state = board(2);
        castAndResolve(state, BOLT);
        expect(quest(state)).toBe(3);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        const p1 = getPlayer(state, "p1");
        expect(p1.hand.map((c) => c.id).sort()).toEqual([
            "hand-forest",
            "lib-1",
        ]);
        expect(p1.graveyard).toHaveLength(0);
    });

    it("a creature spell does not trigger it", () => {
        const state = board(0);
        expect(castAndResolve(state, BEARS)).toBe(0);
        expect(quest(state)).toBe(0);
    });

    it("an opponent's noncreature spell does not trigger it", () => {
        const state = board(0);
        expect(castAndResolve(state, BOLT, "p2")).toBe(0);
        expect(quest(state)).toBe(0);
    });
});
