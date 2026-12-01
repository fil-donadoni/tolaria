// "put its counters on …" / "move all counters from … onto …" and the
// any-kind counter gates (issue #11428, CR 122.5 / 122.8 / 603.4 / 603.10a).
//
//  1. FORMS — each accepted sentence and condition lowers to the
//     `moveCounters` Op / `has-counters` condition.
//  2. REFUSALS — "its counters" and "if it had counters on it" behind a head
//     that names no departed object stay unparsed.
//  3. BEHAVIOUR — The Ozolith, compiled whole, through the real trigger
//     machinery: a creature that leaves with counters (to the graveyard, or
//     bounced) gives them to it; one with none does not trigger; its combat
//     trigger exists only while it carries a counter.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { expandCompiledTriggers } from "../../cards/compiledTriggers";
import { withTemporaryDefinition } from "../../cards/registry";
import { getCardByName } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const OZOLITH = oracleCard({
    oracleId: "1946ded1-5f53-409f-b0a6-5433bb0357d2",
    name: "The Ozolith",
    manaCost: "{1}",
    typeLine: "Legendary Artifact",
    oracleText:
        "Whenever a creature you control leaves the battlefield, if it had counters on it, put those counters on The Ozolith.\nAt the beginning of combat on your turn, if The Ozolith has counters on it, you may move all counters from The Ozolith onto target creature.",
});

const BEARS = getCardByName("Grizzly Bears").id;

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function effectsOf(oracleText: string, index = 0) {
    return compiled(oracleCard({ name: "Counter Probe", oracleText }))
        .compiledTriggeredAbilities?.[index];
}

function refusalReasons(oracleText: string): string {
    const outcome = compileCard(
        oracleCard({ name: "Counter Probe", oracleText })
    );
    if (outcome.state !== "unparsed")
        throw new Error(`"${oracleText}" compiled: ${outcome.state}`);
    return outcome.gaps.map((g) => g.reason).join("; ");
}

describe("counters of every kind — forms (CR 122.5 / 122.8, issue #11428)", () => {
    it("\"put its counters on target creature you control\" behind the source's dies head puts the departed object's counters", () => {
        const ability = effectsOf(
            "When this creature dies, put its counters on target creature you control."
        );
        expect(ability?.head).toEqual({ kind: "died", scope: "self" });
        expect(ability?.effects).toEqual([
            {
                op: "moveCounters",
                source: { departed: true },
                onto: { target: 0 },
            },
        ]);
    });

    it('"if it had counters on it, put those counters on …" gates on the departed object', () => {
        const ability = effectsOf(
            "When this creature dies, if it had counters on it, put those counters on target creature you control."
        );
        expect(ability?.condition).toEqual({
            kind: "has-counters",
            object: "departed",
        });
        expect(ability?.effects?.[0]).toMatchObject({
            op: "moveCounters",
            source: { departed: true },
        });
    });

    it('"Move all counters from target creature onto another target creature" moves between the two slots', () => {
        const outcome = compiled(
            oracleCard({
                name: "Move Probe",
                typeLine: "Instant",
                oracleText:
                    "Move all counters from target creature onto another target creature.",
            })
        );
        expect(outcome.effects).toEqual([
            {
                op: "moveCounters",
                source: { target: 0 },
                onto: { target: 1 },
            },
        ]);
    });
});

describe("counters of every kind — refusals (issue #11428)", () => {
    it('refuses "its counters" behind a head no object departed on', () => {
        expect(
            refusalReasons(
                "When this creature enters, put its counters on target creature you control."
            )
        ).toMatch(/departed object only behind a leaves-the-battlefield head/);
    });

    it('refuses "if it had counters on it" behind a head no object departed on', () => {
        expect(
            refusalReasons(
                "Whenever this creature attacks, if it had counters on it, draw a card."
            )
        ).toMatch(/needs a leaves-the-battlefield head/);
    });
});

function withOzolith<T>(fn: (id: string) => T): T {
    const id = "test-11428-the-ozolith";
    const definition = expandCompiledTriggers({
        ...compiled(OZOLITH),
        id,
        rarity: "rare",
    } as unknown as CardDefinition);
    return withTemporaryDefinition(definition, () => fn(id));
}

function permanent(
    cardId: string,
    id: string,
    counters?: Record<string, number>
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        ...(counters ? { counters } : {}),
    });
}

function board(battlefield: CardInstanceState[]): GameState {
    return makeState({
        players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

const ozolithCounters = (state: GameState) =>
    state.players[0]!.battlefield.find((c) => c.id === "ozolith")?.counters ??
    {};

/** `leaver` departs to `toZone`; the Ozolith's triggers are put on the stack
 *  from the real events and resolved. Returns how many triggered. */
function depart(
    state: GameState,
    toZone: "graveyard" | "hand" | "exile"
): number {
    removePermanentTo(state, "leaver", toZone);
    const triggers = collectTriggers(state, state.pendingEvents ?? []);
    state.pendingEvents = [];
    state.stack.push(...triggers);
    let guard = 0;
    while (state.stack.length > 0 && guard++ < 5) resolveTopOfStack(state);
    return triggers.length;
}

describe("The Ozolith, compiled (CR 122.8 / 603.4 / 603.10a, issue #11428)", () => {
    it("a creature of yours that dies with counters gives every kind to The Ozolith", () => {
        withOzolith((id) => {
            const state = board([
                permanent(id, "ozolith", { "+1/+1": 1 }),
                permanent(BEARS, "leaver", { "+1/+1": 2, flying: 1 }),
            ]);
            expect(depart(state, "graveyard")).toBe(1);
            expect(ozolithCounters(state)).toEqual({
                "+1/+1": 3,
                flying: 1,
            });
        });
    });

    it("a creature BOUNCED with counters gives them too — leaving, not dying (CR 603.6c)", () => {
        withOzolith((id) => {
            const state = board([
                permanent(id, "ozolith"),
                permanent(BEARS, "leaver", { "+1/+1": 2 }),
            ]);
            expect(depart(state, "hand")).toBe(1);
            expect(ozolithCounters(state)).toEqual({ "+1/+1": 2 });
        });
    });

    it("a creature with no counters does not trigger it (CR 603.4)", () => {
        withOzolith((id) => {
            const state = board([
                permanent(id, "ozolith"),
                permanent(BEARS, "leaver"),
            ]);
            expect(depart(state, "graveyard")).toBe(0);
            expect(ozolithCounters(state)).toEqual({});
        });
    });

    it("its combat trigger fires only while it carries a counter (CR 603.4)", () => {
        withOzolith((id) => {
            const combat = (counters?: Record<string, number>) => {
                const state = board([permanent(id, "ozolith", counters)]);
                return collectTriggers(state, [
                    {
                        type: "PHASE_BEGIN",
                        phase: "BEGINNING_OF_COMBAT",
                        activePlayerId: "p1",
                    },
                ] as never).length;
            };
            expect(combat()).toBe(0);
            expect(combat({ "+1/+1": 1 })).toBe(1);
        });
    });
});
