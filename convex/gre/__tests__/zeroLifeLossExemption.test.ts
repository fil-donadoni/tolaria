// "You don't lose the game for having 0 or less life" (issue #14364): the
// compiled `loss-exemption` replacement. It switches off the state-based
// action of CR 704.5a alone; every other way of losing still applies.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { checkGameOverSBA } from "../sba";
import { resolveTopOfStack, type GameState, type PlayerState } from "../state";

const EXEMPT: CardDefinition = expandDefinition({
    id: "test-zero-life-exemption",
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

const LOSE_SPELL: CardDefinition = expandDefinition({
    id: "test-lose-spell",
    name: "Test Lose Spell",
    rarity: "rare",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    oracleText: "You lose the game.",
    effects: [{ op: "loseGame", player: "controller" }],
});

/** p1 controls the exemption; both seats as given. */
function board(
    mine: Partial<PlayerState>,
    theirs: Partial<PlayerState> = {}
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [makeInstance(EXEMPT.id, { id: "exempt" })],
                ...mine,
            }),
            makePlayer("p2", theirs),
        ],
    });
}

const loser = (state: GameState): string | undefined => {
    checkGameOverSBA(state);
    return state.gameOver?.loserId;
};

describe("no loss for 0 or less life (CR 704.5a)", () => {
    it.each([0, -7])("its controller plays on at %i life", (life) => {
        withTemporaryDefinition(EXEMPT, () => {
            expect(loser(board({ life }))).toBeUndefined();
        });
    });

    it("its controller loses once it has left the battlefield", () => {
        withTemporaryDefinition(EXEMPT, () => {
            expect(loser(board({ life: 0, battlefield: [] }))).toBe("p1");
        });
    });

    it("the opponent still loses at 0 life", () => {
        withTemporaryDefinition(EXEMPT, () => {
            expect(loser(board({ life: -1 }, { life: 0 }))).toBe("p2");
        });
    });
});

describe("the other ways of losing, at 0 or less life (CR 104.3)", () => {
    it("ten poison counters (CR 704.5c)", () => {
        withTemporaryDefinition(EXEMPT, () => {
            const state = board({ life: 0, poisonCounters: 10 });
            expect(loser(state)).toBe("p1");
            expect(state.gameOver?.reason).toBe("poison");
        });
    });

    it("a draw from an empty library (CR 704.5b)", () => {
        withTemporaryDefinition(EXEMPT, () => {
            const state = board({ life: 0, hasDrawnFromEmpty: true });
            expect(loser(state)).toBe("p1");
            expect(state.gameOver?.reason).toBe("decked");
        });
    });

    it("an effect that says its controller loses (CR 104.3e)", () => {
        withTemporaryDefinition(EXEMPT, () =>
            withTemporaryDefinition(LOSE_SPELL, () => {
                const state = board({ life: 0 });
                pushSpell(state, LOSE_SPELL.id, "p1");
                resolveTopOfStack(state);
                expect(loser(state)).toBe("p1");
            })
        );
    });
});
