// Issue #10325 — the coloured-pip affordability primitive is an EXACT
// assignment, so whether a cost reads as payable never depends on the order the
// lands sit on the battlefield.
//
// CR 601.2g: "If the total cost includes a mana payment, the player then has a
// chance to activate mana abilities". CR 601.2h: "The player pays the total
// cost. ... Partial payments are not allowed. Unpayable costs can't be paid."
// A cost is payable iff SOME way of activating the available mana abilities
// pays it — never only the way a fixed-order greedy happens to try first.

import { describe, expect, it } from "vitest";
import type { Color } from "../../cards/types";
import { getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    consumeColoredAndHybridPips,
    coverColoredAndHybridPips,
    greedyDistinctColorMatch,
} from "../payWith";
import { getLegalActions } from "../rules";
import { canPayCost, manaUnitsFor } from "../manaAvailability";
import type { CardInstanceState, GameState } from "../state";

const set = (...colors: Color[]): Set<Color> => new Set(colors);

function permutations<T>(items: readonly T[]): T[][] {
    if (items.length <= 1) return [items.slice()];
    const out: T[][] = [];
    for (let i = 0; i < items.length; i++) {
        const rest = [...items.slice(0, i), ...items.slice(i + 1)];
        for (const tail of permutations(rest)) out.push([items[i], ...tail]);
    }
    return out;
}

const PSYCHIC_FROG = "68924203-c3d9-41ce-8ca8-c6dd491eb3ca"; // {U}{B}
const TUNDRA = "a03e8c5b-f4ed-4fd7-ba05-db813ccc05eb"; // Plains Island
const UNDERGROUND_SEA = "ff76ac86-8a8a-47fe-9388-8950ca3e26c3"; // Island Swamp

/** Psychic Frog in hand, the two overlapping duals untapped in `landOrder`,
 *  postcombat main, empty stack, p1 active and holding Priority. */
function twoDualBoard(landOrder: readonly string[]): {
    state: GameState;
    frog: CardInstanceState;
} {
    const frog = makeInstance(PSYCHIC_FROG, {
        controllerId: "p1",
        zone: "hand",
    });
    const p1 = makePlayer("p1", {
        hand: [frog],
        battlefield: landOrder.map((id) =>
            makeInstance(id, { controllerId: "p1", zone: "battlefield" })
        ),
    });
    const state = makeState({
        players: [p1, makePlayer("p2")],
        phase: "POSTCOMBAT_MAIN",
    });
    return { state, frog };
}

describe("issue #10325 — exact coloured / hybrid pip assignment (CR 601.2h)", () => {
    it("covers {U}{B} with a {U,B} and a {W,U} source in either order", () => {
        expect(getDefinition(PSYCHIC_FROG).manaCost).toEqual({ U: 1, B: 1 });
        for (const sources of [
            [set("U", "B"), set("W", "U")],
            [set("W", "U"), set("U", "B")],
        ]) {
            expect(coverColoredAndHybridPips(sources, { U: 1, B: 1 }, [])).toBe(
                0
            );
        }
    });

    it("covers {W}{U}{B} with {W,U}, {U,B}, {W,B} in EVERY order", () => {
        const sources = [set("W", "U"), set("U", "B"), set("W", "B")];
        for (const order of permutations(sources)) {
            expect(
                coverColoredAndHybridPips(order, { W: 1, U: 1, B: 1 }, [])
            ).toBe(0);
        }
    });

    it("covers guild-hybrid pips by matching too ({U}{B/G})", () => {
        // {U} first, then the {B/G} pip: the {U,B} dual must stay for {B/G}
        // unless a {G} source can take it.
        for (const order of permutations([set("U", "B"), set("W", "U")])) {
            expect(
                coverColoredAndHybridPips(order, { U: 1 }, [["B", "G"]])
            ).toBe(0);
        }
    });

    it("still refuses a cost no assignment covers", () => {
        for (const order of permutations([set("U", "B"), set("U", "W")])) {
            expect(
                coverColoredAndHybridPips(order, { B: 1, W: 1, U: 1 }, [])
            ).toBeNull();
        }
        expect(
            coverColoredAndHybridPips([set("U", "B")], { U: 1, B: 1 }, [])
        ).toBeNull();
    });

    it("keeps the pre-#10325 leftover on a board the old greedy already paid", () => {
        // {U} goes to the basic Island (least flexible) — the two duals stay.
        const leftover = consumeColoredAndHybridPips(
            [set("U", "B"), set("U"), set("W", "U")],
            { U: 1 },
            []
        );
        expect(leftover).toEqual([set("U", "B"), set("W", "U")]);
    });

    it("matches the maximum number of distinct colours (CR 105.1)", () => {
        // A scarcity-ordered greedy matched two colours here; three are reachable.
        for (const order of permutations([
            set("W", "B"),
            set("U", "B"),
            set("W", "U"),
        ])) {
            expect(greedyDistinctColorMatch(order)).toHaveLength(3);
            expect(greedyDistinctColorMatch(order, 2)).toHaveLength(2);
        }
    });
});

describe("issue #10325 — the castability gate on two overlapping duals (CR 601.2g / 601.2h)", () => {
    for (const landOrder of [
        [UNDERGROUND_SEA, TUNDRA],
        [TUNDRA, UNDERGROUND_SEA],
    ]) {
        const label =
            landOrder[0] === UNDERGROUND_SEA
                ? "Island Swamp first"
                : "Plains Island first";

        it(`offers "cast" for a {U}{B} creature — ${label}`, () => {
            const { state, frog } = twoDualBoard(landOrder);
            expect(getLegalActions(state, state.players[0], frog)).toContain(
                "cast"
            );
        });

        it(`the Bot's canPayCost agrees with the gate — ${label}`, () => {
            const { state } = twoDualBoard(landOrder);
            const p1 = state.players[0];
            expect(canPayCost(manaUnitsFor(state, p1), { U: 1, B: 1 })).toBe(
                true
            );
        });
    }
});
