import { describe, it, expect } from "vitest";
import type { GameState } from "../../../../gre/state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { collectTriggers } from "../../../../gre/triggers";
import { resolveTopOfStack } from "../../../../gre/state";
import { preloadDefinitions } from "../../../index";
import { arclightPhoenix } from "../red.cards";

preloadDefinitions([arclightPhoenix()]);
const PHOENIX_ID = "787de9ce-02c5-4a17-a88b-d38e83dbeb0b";

// Arclight Phoenix — "At the beginning of combat on your turn, if you've cast
// three or more instant and sorcery spells this turn, return this card from
// your graveyard to the battlefield." (CR 603.4, 113.6m, 601.2i)
describe("Arclight Phoenix (combat recursion from the graveyard)", () => {
    function gyState(
        tally: Partial<Record<"Instant" | "Sorcery" | "Creature", number>>,
        activePlayerId = "p1"
    ): GameState {
        const phoenix = makeInstance(PHOENIX_ID, {
            id: "phoenix",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const total = Object.values(tally).reduce((a, b) => a + (b ?? 0), 0);
        return makeState({
            activePlayerId,
            phase: "BEGINNING_OF_COMBAT",
            players: [
                makePlayer("p1", {
                    graveyard: [phoenix],
                    spellsCastThisTurn: total,
                    spellTypesCastThisTurn: tally,
                }),
                makePlayer("p2"),
            ],
        });
    }
    const combat = (activePlayerId: string) => ({
        type: "PHASE_BEGIN" as const,
        phase: "BEGINNING_OF_COMBAT" as const,
        activePlayerId,
    });

    it("triggers at three instants and sorceries combined", () => {
        const state = gyState({ Instant: 2, Sorcery: 1 });
        expect(collectTriggers(state, [combat("p1")])).toHaveLength(1);
    });

    it("does not trigger at two, nor when the third spell is a creature", () => {
        expect(
            collectTriggers(gyState({ Instant: 1, Sorcery: 1 }), [combat("p1")])
        ).toHaveLength(0);
        expect(
            collectTriggers(gyState({ Instant: 2, Creature: 3 }), [
                combat("p1"),
            ])
        ).toHaveLength(0);
    });

    it("does not trigger on the opponent's turn", () => {
        const state = gyState({ Instant: 3 }, "p2");
        expect(collectTriggers(state, [combat("p2")])).toHaveLength(0);
    });

    it("returns the Phoenix to the battlefield on resolution", () => {
        const state = gyState({ Instant: 3 });
        state.stack.push(...collectTriggers(state, [combat("p1")]));
        resolveTopOfStack(state);
        const p1 = state.players[0];
        expect(p1.battlefield.some((c) => c.id === "phoenix")).toBe(true);
        expect(p1.graveyard.some((c) => c.id === "phoenix")).toBe(false);
    });
});
