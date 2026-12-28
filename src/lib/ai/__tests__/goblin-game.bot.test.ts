// Goblin Game through the client Bot's own path (CR 101.4): the state it reads
// is the redacted wire projection, so the other player's hidden number is
// absent, and the Bot's answer must still finish the card in every world it
// searches.

import { describe, it, expect } from "vitest";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../../../convex/cards/__tests__/setup.helper";
import { getDefinition } from "../../../../convex/cards";
import { resolveTopOfStack } from "../../../../convex/gre/state";
import { applyNumberChoiceSubmit } from "../../../../convex/gre/pendingChoiceSubmit";
import { determinize } from "../../../../convex/gre/determinize";
import { enumerateMoves } from "../../../../convex/gre/moves";
import { projectPublicState } from "../../../../convex/gameProjections";
import { projectedToGameState } from "../state-adapter";

describe("Goblin Game — Bot reachability (CR 101.4)", () => {
    it("the Bot answers a number that finishes the card without reading the other", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(
            state,
            getDefinition("cbe6e7e5-ffea-4c6c-8a42-28e695029f24").id,
            "p1"
        );
        resolveTopOfStack(state);
        const first = state.pendingChoices![0];
        applyNumberChoiceSubmit(state, {
            playerId: first.playerId,
            amount: 7,
        });

        const view = projectedToGameState(projectPublicState(state, 1, "p2"));
        expect(JSON.stringify(view.stack[0].collectedChoices)).not.toContain(
            '"7"'
        );
        const world = determinize(view, "p2", () => 0.5);
        const amounts = enumerateMoves(world, "p2").flatMap((m) =>
            m.kind === "number-choice" ? [m.amount] : []
        );
        expect(amounts.length).toBeGreaterThan(1);
        expect(Math.min(...amounts)).toBe(1);

        const head = world.pendingChoices![0];
        applyNumberChoiceSubmit(world, {
            playerId: head.playerId,
            amount: amounts[1],
        });
        expect(world.stack).toHaveLength(0);
        // The sampled number was really applied to the caster.
        expect(world.players[0].life).toBeLessThan(20);
    });
});
