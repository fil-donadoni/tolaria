// ths — white behavior tests (ADR 0043 colour split).
//
// Elspeth, Sun's Champion (issue #15233): each loyalty ability resolves through
// the real `resolveTopOfStack` path; the emblem is read through the layer
// pipeline and the public projection.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import type { GameState } from "../../../../gre/state";
import {
    createTokenPermanents,
    resolveTopOfStack,
} from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition, preloadDefinitions } from "../../../index";
import { elspethSunsChampion as elspethDefinition } from "../white.cards";

// Base-owned `data/catalogue` (ADR 0157) lacks a card this PR ships.
preloadDefinitions([elspethDefinition()]);

const elspeth = getDefinition("fd5b1633-c41d-42b1-af1b-4a872077ffbd");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const PLUS1 = "elspeth-suns-champion-plus1";
const MINUS3 = "elspeth-suns-champion-minus3";
const MINUS7 = "elspeth-suns-champion-minus7";

function elspethOnBattlefield(loyalty = 4) {
    return makeInstance(elspeth.id, {
        id: "elspeth1",
        controllerId: "p1",
        ownerId: "p1",
        counters: { loyalty },
    });
}

function creature(id: string, owner: "p1" | "p2", power: number) {
    return makeInstance(grizzlyBears.id, {
        id,
        controllerId: owner,
        ownerId: owner,
        power,
        toughness: 2,
    });
}

function activate(state: GameState, abilityId: string): void {
    const source = state.players[0].battlefield.find(
        (c) => c.id === "elspeth1"
    )!;
    state.stack.push({
        ...source,
        zone: "stack",
        castById: "p1",
        abilityId,
    });
    resolveTopOfStack(state);
}

describe("Elspeth, Sun's Champion (CR 306, 114, issue #15233)", () => {
    it("+1: creates three 1/1 white Soldier tokens", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [elspethOnBattlefield()] }),
                makePlayer("p2"),
            ],
        });
        activate(state, PLUS1);
        const tokens = state.players[0].battlefield.filter((c) => c.isToken);
        expect(tokens).toHaveLength(3);
        expect(tokens.every((t) => t.subtypes.includes("Soldier"))).toBe(true);
    });

    it("-3: destroys power 4 or greater on both sides, spares power 3, counts pumped power", () => {
        const pumped = creature("pumped", "p2", 3);
        pumped.counters = { "+1/+1": 1 };
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        elspethOnBattlefield(),
                        creature("mine-big", "p1", 4),
                        creature("mine-three", "p1", 3),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [pumped, creature("theirs-five", "p2", 5)],
                }),
            ],
        });
        activate(state, MINUS3);
        const ids = (i: number) =>
            state.players[i].battlefield.map((c) => c.id).sort();
        expect(ids(0)).toEqual(["elspeth1", "mine-three"]);
        expect(ids(1)).toEqual([]);
    });

    it("-7: the emblem gives +2/+2 and flying, outlives Elspeth, covers later arrivals", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        elspethOnBattlefield(7),
                        creature("mine", "p1", 2),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [creature("theirs", "p2", 2)],
                }),
            ],
        });
        activate(state, MINUS7);
        // Elspeth leaves with 0 loyalty (CR 704.5i); the emblem stays (CR 114.4).
        state.players[0].battlefield = state.players[0].battlefield.filter(
            (c) => c.id !== "elspeth1"
        );
        const [lateRef] = createTokenPermanents(
            state,
            {
                name: "Soldier",
                types: ["Creature"],
                subtypes: ["Soldier"],
                colors: ["W"],
                power: 1,
                toughness: 1,
            },
            "p1",
            1
        );
        const late = { id: typeof lateRef === "string" ? lateRef : lateRef.id };
        const projected = projectPublicState(state, 1, "p1");
        const find = (pl: number, id: string) =>
            projected.players[pl].battlefield.find((c) => c.id === id)!;
        const mine = find(0, "mine");
        expect(getEffectivePower(projected, mine)).toBe(4);
        expect(getEffectiveToughness(projected, mine)).toBe(4);
        expect(mine.staticAbilities).toContain("flying");
        const lateSlim = find(0, late.id);
        expect(getEffectivePower(projected, lateSlim)).toBe(3);
        expect(lateSlim.staticAbilities).toContain("flying");
        // Opponent's creature is unaffected ("you control").
        const theirs = find(1, "theirs");
        expect(getEffectivePower(projected, theirs)).toBe(2);
        expect(theirs.staticAbilities ?? []).not.toContain("flying");
    });
});
