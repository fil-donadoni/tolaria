// The Bot's reading of a player at 0 or less life whom an effect keeps in the
// game (issue #14364): the leaf asks the engine's own replacement (CR 614.1),
// so such a player has not lost; ten poison counters stay a loss.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { WIN_SCORE, evaluate, hasLostGame } from "../evaluate";
import type { GameState, PlayerState } from "../state";

const EXEMPT: CardDefinition = expandDefinition({
    id: "test-zero-life-exemption-bot",
    name: "Test Exemption",
    rarity: "rare",
    manaCost: { B: 1 },
    types: ["Enchantment"],
    oracleText: "You don't lose the game for having 0 or less life.",
    compiledReplacements: [
        {
            kind: "loss-exemption",
            id: "test-loss-exemption",
            oracleText: "You don't lose the game for having 0 or less life.",
            reason: "life-zero",
        },
    ],
});

/** p1's board; the exemption is its only permanent when `exempt`. */
const board = (mine: Partial<PlayerState>, exempt: boolean): GameState =>
    makeState({
        players: [
            makePlayer("p1", {
                battlefield: exempt ? [makeInstance(EXEMPT.id)] : [],
                ...mine,
            }),
            makePlayer("p2"),
        ],
    });

describe("a player at 0 or less life kept in the game (CR 704.5a)", () => {
    it.each([0, -7])("has not lost at %i life", (life) => {
        withTemporaryDefinition(EXEMPT, () => {
            const kept = board({ life }, true);
            expect(hasLostGame(kept, "p1")).toBe(false);
            const value = evaluate(kept, "p1");
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThan(-WIN_SCORE / 2);
            expect(evaluate(kept, "p2")).toBeLessThan(WIN_SCORE / 2);
        });
    });

    it("has lost without the exemption, or with ten poison counters", () => {
        withTemporaryDefinition(EXEMPT, () => {
            for (const state of [
                board({ life: 0 }, false),
                board({ life: 0, poisonCounters: 10 }, true),
            ]) {
                expect(hasLostGame(state, "p1")).toBe(true);
                expect(evaluate(state, "p1")).toBeLessThan(-WIN_SCORE / 2);
            }
        });
    });
});
