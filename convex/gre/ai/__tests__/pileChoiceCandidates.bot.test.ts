// The two halves of a "separate into two piles" effect (ADR 0053) are in-tree
// decision nodes: the divider's split and the chooser's pick. With no
// generator the search's settle stopped at the split, so a pile spell was
// scored as a card spent for nothing and the Bot never cast one.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { choiceCandidates } from "../choiceCandidates";
import { playBotReach } from "../botReach";

function doOrDieAtThreeCreatures() {
    const doOrDie = getCardByName("Do or Die")!;
    const bodies = ["Serra Angel", "Grizzly Bears", "Ornithopter"].map(
        (name, i) =>
            makeInstance(getCardByName(name)!.id, {
                id: `pile-body-${i}`,
                controllerId: "p2",
                ownerId: "p2",
                zone: "battlefield",
            })
    );
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2", { battlefield: bodies })],
    });
    pushSpell(state, doOrDie.id, "p1", [{ type: "player", id: "p2" }]);
    resolveTopOfStack(state);
    return state;
}

describe("pile division candidates (ADR 0053)", () => {
    it("opens several splits for the divider, one of them everything in one pile", () => {
        const state = doOrDieAtThreeCreatures();
        const divide = state.pendingChoices![0]!;
        expect(divide.kind).toBe("divide-piles");
        const piles = choiceCandidates(state, divide).map((c) =>
            c.move.kind === "resolution-choice"
                ? c.move.cardInstanceIds.length
                : -1
        );
        expect(piles).toContain(3);
        expect(new Set(piles).size).toBeGreaterThan(1);
    });

    it("opens both piles for the chooser", () => {
        const state = doOrDieAtThreeCreatures();
        const divide = state.pendingChoices![0]!;
        applyPendingChoiceSubmit(state, {
            playerId: divide.playerId,
            stackItemId: divide.stackItemId,
            step: divide.step,
            choiceId: divide.choiceId,
            cardInstanceIds: ["pile-body-0"],
        });
        const pick = state.pendingChoices![0]!;
        expect(pick.kind).toBe("pick-pile");
        expect(
            choiceCandidates(state, pick).map((c) =>
                c.move.kind === "resolution-choice"
                    ? c.move.cardInstanceIds
                    : []
            )
        ).toEqual([["A"], ["B"]]);
    });
});

describe("playBotReach on a pile split", () => {
    it("plays Do or Die at the opponent's creatures", () => {
        expect(playBotReach(getCardByName("Do or Die")!).outcome).toBe(
            "played"
        );
    });

    it("plays Death or Glory at a graveyard worth splitting", () => {
        expect(playBotReach(getCardByName("Death or Glory")!).outcome).toBe(
            "played"
        );
    });
});
