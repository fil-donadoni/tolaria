// A pending choice belongs to the object that is resolving — the one on top of
// the stack (CR 608.1). An activated ability's stack item carries its source's
// id, so two activations of one permanent share an id: the answer must land on
// the TOP one. Written onto the lower one, the top re-raises the same choice
// for ever and the game never leaves the window.
import { describe, it, expect } from "vitest";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { buildActivatedAbilityStackItem } from "../activationCommit";
import { getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const SURVIVAL_OF_THE_FITTEST = "c060c178-3c0e-493f-b6f0-ead5b1d6f191";
const ABILITY_ID = "survival-of-the-fittest-tutor";
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function twoActivationsOfOneSource(): GameState {
    const survival = makeInstance(SURVIVAL_OF_THE_FITTEST, {
        id: "survival",
        controllerId: "p1",
        ownerId: "p1",
    });
    const library = ["bear-1", "bear-2"].map((id) =>
        makeInstance(grizzlyBears().id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );
    const activation = () =>
        buildActivatedAbilityStackItem(survival, {
            castById: "p1",
            abilityId: ABILITY_ID,
        });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [survival], library }),
            makePlayer("p2"),
        ],
        stack: [activation(), activation()],
    });
}

describe("a pending choice answers the resolving stack item (CR 608.1)", () => {
    it("two activations of one source: the top one's search completes", () => {
        const state = twoActivationsOfOneSource();
        expect(state.stack.map((s) => s.id)).toEqual(["survival", "survival"]);

        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("search-library");

        applyPendingChoiceSubmit(state, {
            playerId: head!.playerId,
            stackItemId: head!.stackItemId,
            step: head!.step,
            choiceId: head!.choiceId,
            cardInstanceIds: ["bear-1"],
        });

        const p1 = getPlayer(state, "p1");
        expect(p1.hand.map((c) => c.id)).toEqual(["bear-1"]);
        expect(state.stack).toHaveLength(1);
        // The lower activation is untouched: its own search is still to come.
        expect(state.stack[0].collectedChoices).toBeUndefined();
        expect(state.stack[0].resolutionStep).toBeUndefined();
    });
});
