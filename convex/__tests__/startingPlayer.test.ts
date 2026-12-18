// CR 103.1 — "The player chosen to take the first turn is the starting
// player." The engine records it once, where the first turn's active player is
// chosen, and nothing afterwards changes it: an extra turn (CR 500.7) moves the
// turn holder and the turn counts, never who started.
import { describe, expect, it } from "vitest";
import { buildInitialGameState, type PlayerInput } from "../game";
import { createInitialGameState } from "../gre/setup";
import { compactState, expandState } from "../gre/serialize";
import { buildStateFromScenario, specFromState } from "../gre/scenarioBuilder";
import { normalizeScenarioSpec } from "../debugScenarioSpec";
import { getCardByName } from "../cards";

const MOUNTAIN = getCardByName("Mountain").id;

function seat(id: string): PlayerInput {
    return {
        id,
        name: id.toUpperCase(),
        bgColor: "#000",
        deck: {
            id: `${id}-deck`,
            name: "Deck",
            format: "vintage-cube",
            cards: Array.from({ length: 10 }, () => ({
                cardId: MOUNTAIN,
                cardName: MOUNTAIN,
            })),
            sideboard: [],
        },
    };
}

describe("the starting player is recorded at game start (CR 103.1)", () => {
    it("a solo / two-player start records turn 1's active player", () => {
        const state = createInitialGameState([seat("p1"), seat("p2")], 7);
        expect(state.activePlayerId).toBe("p1");
        expect(state.startingPlayerId).toBe("p1");
    });

    it("a later game of a match records the chosen player, not seat 0", () => {
        const state = buildInitialGameState([seat("p1"), seat("p2")], "p2");
        expect(state.activePlayerId).toBe("p2");
        expect(state.startingPlayerId).toBe("p2");
    });

    it("a game started with no chosen player records seat 0", () => {
        const state = buildInitialGameState([seat("p1"), seat("p2")]);
        expect(state.startingPlayerId).toBe("p1");
    });

    it("survives the persisted snapshot", () => {
        const state = buildInitialGameState([seat("p1"), seat("p2")], "p2");
        const back = expandState(compactState(state));
        expect(back.startingPlayerId).toBe("p2");
    });
});

describe("a Scenario Spec lowers the starting player (CR 103.1, ADR 0189)", () => {
    function base() {
        return createInitialGameState([seat("p1"), seat("p2")], 7);
    }

    it("round-trips through specFromState → buildStateFromScenario", () => {
        const source = buildStateFromScenario(base(), {
            cards: [],
            turn: 5,
            activePlayer: "opp",
            startingPlayer: "opp",
        });
        expect(source.startingPlayerId).toBe("p2");
        const { spec } = specFromState(source, { mySeatId: "p1" });
        expect(spec.startingPlayer).toBe("opp");
        const rebuilt = buildStateFromScenario(base(), spec);
        expect(rebuilt.startingPlayerId).toBe("p2");
    });

    it("survives the spec normalizer", () => {
        const spec = normalizeScenarioSpec({
            cards: [],
            startingPlayer: "opp",
        });
        expect(spec.startingPlayer).toBe("opp");
    });

    it("a spec without it rebuilds a position that does not know who started", () => {
        // The base game's own starting player belongs to the game the spec is
        // loaded over, not to the position the spec describes.
        const rebuilt = buildStateFromScenario(base(), {
            cards: [],
            turn: 5,
        });
        expect(rebuilt.startingPlayerId).toBeUndefined();
        expect(
            specFromState(rebuilt, { mySeatId: "p1" }).spec
        ).not.toHaveProperty("startingPlayer");
    });
});
