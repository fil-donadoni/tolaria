// Goblin Game — search-state secrecy (CR 101.4, CR 101.1). Split from
// red.test.ts: determinize is a bot-only module (bot-suite-boundary guard),
// so this test carries the `.bot.test.ts` suffix (issue #15058).

import { describe, it, expect } from "vitest";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../../../../gre/state";
import { applyNumberChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import { determinize } from "../../../../gre/determinize";
import { getDefinition } from "../../../index";

describe("Goblin Game (CR 101.4) — determinization", () => {
    function cast(): GameState {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(
            state,
            getDefinition("cbe6e7e5-ffea-4c6c-8a42-28e695029f24").id,
            "p1"
        );
        resolveTopOfStack(state);
        return state;
    }

    function hide(state: GameState, amount: number): void {
        const head = state.pendingChoices![0];
        applyNumberChoiceSubmit(state, { playerId: head.playerId, amount });
    }

    it("a full-information search state does not let the other player read it", () => {
        const state = cast();
        hide(state, 7);
        const sampled = new Set(
            [0, 0.99].map(
                (r) =>
                    determinize(state, "p2", () => r).stack[0]
                        .collectedChoices!["0:hide-p1"][1]
            )
        );
        expect(sampled.size).toBe(2);
        expect(
            determinize(state, "p1", () => 0).stack[0].collectedChoices![
                "0:hide-p1"
            ][1]
        ).toBe("7");
    });
});
