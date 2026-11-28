// A compiled "Whenever you put one or more +1/+1 counters on a creature you
// control" head reaches the engine as a REAL trigger (CR 122.6 + CR 603.2).
//
// `oracle/__tests__/counterPlacementHeads.test.ts` proves the Oracle text
// lowers to the `counters-put` descriptor. It cannot prove WHO the engine
// says put the counters on (`CounterAddedEvent.placedBy`), which is the whole
// head: the controller's own spell on their own creature fires it; an
// opponent's spell on that creature, the controller's spell on an opponent's
// creature, and another counter kind do not.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import {
    buildSpellContext,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../state";

function register(
    id: string,
    card: Parameters<typeof compileCard>[0]
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const definition = {
        ...outcome.definition,
        id,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const STOCKING_THE_PANTRY = register("test-10358-stocking-the-pantry", {
    oracleId: "068b370f-a358-4244-8050-6c81680c55c7",
    name: "Stocking the Pantry",
    manaCost: "{G}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever you put one or more +1/+1 counters on a creature you control, put a supply counter on this enchantment.\n{2}, Remove a supply counter from this enchantment: Draw a card.",
    layout: "normal",
});

const ROCK_ID = "test-10358-rock";
registerTokenDefinition({
    id: ROCK_ID,
    name: "Test Rock",
    rarity: "common",
    manaCost: { X: 1 },
    types: ["Artifact"],
} satisfies CardDefinition);

const BEAR_ID = "test-10358-bear";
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

/** p1 controls the Pantry and `mine`; p2 controls `theirs`. */
function pantryState(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(STOCKING_THE_PANTRY.id, {
                        id: "pantry",
                        controllerId: "p1",
                    }),
                    makeInstance(BEAR_ID, { id: "mine", controllerId: "p1" }),
                    makeInstance(ROCK_ID, { id: "rock", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEAR_ID, { id: "theirs", controllerId: "p2" }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

/** `caster`'s spell puts `count` counters of `kind` on `targetId`, then the
 *  triggers it caused are collected and every one of them resolved. */
function putCounters(
    state: GameState,
    caster: string,
    targetId: string,
    kind: string
): void {
    const item = pushSpell(state, BEAR_ID, caster);
    buildSpellContext(state, item).addCounter(
        { type: "permanent", id: targetId },
        kind,
        2
    );
    state.stack = [];
    processPendingActionTriggers(state);
    while (state.stack.length > 0) {
        if (resolveTopOfStack(state) === null) break;
    }
}

function supply(state: GameState): number {
    const pantry = state.players[0]!.battlefield.find(
        (c) => c.id === "pantry"
    )!;
    return pantry.counters?.supply ?? 0;
}

describe("compiled 'whenever you put one or more +1/+1 counters on a creature you control' (CR 122.6, CR 603.2)", () => {
    it("fires once when the controller's own spell puts +1/+1 counters on their creature", () => {
        const state = pantryState();
        putCounters(state, "p1", "mine", "+1/+1");
        expect(supply(state)).toBe(1);
    });

    it("does not fire when an OPPONENT puts the counters on that creature", () => {
        const state = pantryState();
        putCounters(state, "p2", "mine", "+1/+1");
        expect(supply(state)).toBe(0);
    });

    it("does not fire for a creature the controller does not control", () => {
        const state = pantryState();
        putCounters(state, "p1", "theirs", "+1/+1");
        expect(supply(state)).toBe(0);
    });

    it("does not fire for a noncreature permanent the controller controls", () => {
        const state = pantryState();
        putCounters(state, "p1", "rock", "+1/+1");
        expect(supply(state)).toBe(0);
    });

    it("does not fire for another counter kind", () => {
        const state = pantryState();
        putCounters(state, "p1", "mine", "-1/-1");
        expect(supply(state)).toBe(0);
    });
});
