// A compiled "Whenever a creature you control with a +1/+1 counter on it
// attacks" head reaches the engine as a REAL trigger (CR 122.1 + CR 508.3a).
//
// `oracle/__tests__/counterPlacementHeads.test.ts` proves the Oracle text
// lowers to the `attacks` descriptor with `withCounter`. It cannot prove the
// rebuilt ability FIRES once per attacker that carries the counter and never
// for one that does not, so each test compiles the real Oracle row, registers
// it, and drives it through the real attack emitter, trigger scan and stack.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { emitAttackersDeclaredEvents } from "../phases";
import { resolveTopOfStack, type GameState } from "../state";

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

const TENURED_INKCASTER = register("test-10358-tenured-inkcaster", {
    oracleId: "780536da-2923-48e7-916a-61c701382d28",
    name: "Tenured Inkcaster",
    manaCost: "{4}{B}",
    typeLine: "Creature — Vampire Warlock",
    oracleText:
        "When this creature enters, put a +1/+1 counter on target creature.\nWhenever a creature you control with a +1/+1 counter on it attacks, each opponent loses 1 life and you gain 1 life.",
    power: "2",
    toughness: "2",
    layout: "normal",
});

/**
 * p1 controls the Inkcaster (not attacking) and three attackers: `a1` and
 * `a2` carry +1/+1 counters, `a3` carries only a -1/-1 counter. A head that
 * ignored the counter would fire three times; a batch head would fire once.
 */
function attackState(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [
                    makeInstance(TENURED_INKCASTER.id, {
                        id: "src",
                        controllerId: "p1",
                    }),
                    makeInstance(TENURED_INKCASTER.id, {
                        id: "a1",
                        controllerId: "p1",
                        counters: { "+1/+1": 1 },
                    }),
                    makeInstance(TENURED_INKCASTER.id, {
                        id: "a2",
                        controllerId: "p1",
                        counters: { "+1/+1": 2 },
                    }),
                    makeInstance(TENURED_INKCASTER.id, {
                        id: "a3",
                        controllerId: "p1",
                        counters: { "-1/-1": 1 },
                    }),
                ],
            }),
            makePlayer("p2", { life: 20 }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "DECLARE_ATTACKERS",
        combat: {
            attackerIds: ["a1", "a2", "a3"],
            confirmed: true,
            blockersConfirmed: false,
            blockerAssignments: {},
        },
    });
}

function resolveAll(state: GameState): void {
    while (state.stack.length > 0) {
        if (resolveTopOfStack(state) === null) break;
    }
}

describe("compiled 'a creature you control with a +1/+1 counter on it attacks' (CR 122.1, CR 508.3a)", () => {
    it("fires once per attacker carrying a +1/+1 counter, from every Inkcaster, never for the one without", () => {
        const state = attackState();
        emitAttackersDeclaredEvents(state);

        // Four Inkcasters see the declaration; each fires for a1 and a2 only.
        const named = state.stack
            .map((item) => item.triggerEvent)
            .map((event) =>
                event?.type === "ATTACKERS_DECLARED"
                    ? event.attackerIds.join(",")
                    : null
            )
            .sort();
        expect(named).toEqual(["a1", "a1", "a1", "a1", "a2", "a2", "a2", "a2"]);
    });

    it("each firing drains 1 and gains 1", () => {
        const state = attackState();
        emitAttackersDeclaredEvents(state);
        resolveAll(state);

        expect(state.players[0]!.life).toBe(28);
        expect(state.players[1]!.life).toBe(12);
    });
});
