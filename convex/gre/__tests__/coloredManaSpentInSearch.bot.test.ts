// CR 601.2h — the search's casts say which colours paid for them, so a
// permanent asking "if no colored mana was spent to cast it" (Void Mirror)
// counters the spell in the tree as it does on the server. Without the record
// the gate fails closed and the Bot casts into the Mirror as if it were blank.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { applyProbeCast } from "../ai/dominance";
import { buildBladeState } from "../ai/blade/runner";
import { cloneGameState } from "../clone";
import { enumerateMoves, type Move } from "../moves";
import { applyMoveInSearch } from "../search";
import type { GameState } from "../state";

type Cast = Extract<Move, { kind: "cast-spell" }>;

const SOL_RING = "Sol Ring";

/** The Bot holds Sol Ring; `source` is its one mana source. */
function board(source: string | null, withMirror = true): GameState {
    const cards: ScenarioSpec["cards"] = [
        { name: SOL_RING, owner: "me", zone: "hand" },
    ];
    if (source) cards.push({ name: source, owner: "me", zone: "battlefield" });
    if (withMirror)
        cards.push({ name: "Void Mirror", owner: "opp", zone: "battlefield" });
    return buildBladeState({
        label: "colored-mana-spent-unit",
        spec: {
            cards,
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
    });
}

function castOf(state: GameState): Cast {
    const move = enumerateMoves(state, state.players[0].id).find(
        (m): m is Cast => m.kind === "cast-spell"
    );
    if (!move) throw new Error("no Sol Ring cast was enumerated");
    return move;
}

/** How many Void Mirror triggers each search-side cast put on the stack. */
function mirrorTriggers(state: GameState): { tree: number; probe: number } {
    const me = state.players[0].id;
    const move = castOf(state);
    const ringId = getCardByName(SOL_RING).id;
    const count = (s: GameState) =>
        s.stack.filter((i) => (i.card as { id?: string }).id !== ringId).length;
    const tree = cloneGameState(state);
    applyMoveInSearch(tree, me, move);
    const probe = cloneGameState(state);
    expect(applyProbeCast(probe, me, move)).toBe(true);
    return { tree: count(tree), probe: count(probe) };
}

describe("search casts carry the colours spent (CR 601.2h)", () => {
    it("a cast paid from a colourless source triggers the Mirror", () => {
        expect(mirrorTriggers(board("Wastes"))).toEqual({ tree: 1, probe: 1 });
    });

    it("a cast paid from a coloured source does not", () => {
        expect(mirrorTriggers(board("Forest"))).toEqual({ tree: 0, probe: 0 });
    });

    it("floating mana the plan draws on is read by its own colour", () => {
        const colourless = board(null);
        colourless.players[0].manaPool = {
            ...colourless.players[0].manaPool,
            C: 1,
        };
        expect(mirrorTriggers(colourless)).toEqual({ tree: 1, probe: 1 });
        const coloured = board(null);
        coloured.players[0].manaPool = {
            ...coloured.players[0].manaPool,
            G: 1,
        };
        expect(mirrorTriggers(coloured)).toEqual({ tree: 0, probe: 0 });
    });
});
