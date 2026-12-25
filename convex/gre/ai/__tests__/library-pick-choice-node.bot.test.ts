// `choose-library-card` as an in-tree decision node (CR 701.20e, issue #14640): a pick
// among the cards the chooser looked at in its OWN library. Without a generator
// the minimal-legal default answered it: nothing for a "you may", and the WORST
// card for a mandatory pick, the adversarial answer another player's pick wants.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import type { GameState, PendingChoice } from "../../state";
import { choiceCandidates, isSearchableChoiceNode } from "../choiceCandidates";

const LIBRARY = ["Forest", "Grizzly Bears", "Craw Wurm", "Grizzly Bears"];

function board(over: Partial<PendingChoice>): {
    state: GameState;
    choice: PendingChoice;
} {
    const choice = {
        choiceId: "pick",
        stackItemId: "s",
        step: 0,
        playerId: "p1",
        kind: "choose-library-card",
        zone: "library",
        candidateIds: ["lib1", "lib2", "lib3"],
        count: { min: 0, max: 1 },
        prompt: "Pick.",
        ...over,
    } as PendingChoice;
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: LIBRARY.map((name, i) =>
                    makeInstance(getCardByName(name).id, {
                        id: `lib${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
        pendingChoices: [choice],
    });
    return { state, choice };
}

const answers = (over: Partial<PendingChoice>) => {
    const { state, choice } = board(over);
    return choiceCandidates(state, choice).map(
        (c) => (c.move as { cardInstanceIds: string[] }).cardInstanceIds
    );
};

describe("choose-library-card over the chooser's own window", () => {
    it("offers each distinct candidate best first, then the empty pick", () => {
        // One branch for the two Bears; the Forest is no candidate.
        expect(answers({})).toEqual([["lib2"], ["lib1"], []]);
    });

    it("a mandatory pick has no empty answer", () => {
        expect(answers({ count: 1 })).toEqual([["lib2"], ["lib1"]]);
    });

    it("a two-card pick fills the lead's set with the next best", () => {
        const sets = answers({ count: { min: 0, max: 2 } });
        expect(sets[0]).toHaveLength(2);
        expect(sets[0]).toContain("lib2");
        expect(sets[sets.length - 1]).toEqual([]);
        for (const set of sets) expect(set.length).toBeLessThanOrEqual(2);
    });

    it("a short pool offers no illegal short pick", () => {
        expect(answers({ candidateIds: ["lib1"], count: 2 })).toEqual([]);
    });

    it("another player's window, or a categorised pick, stays off the tree", () => {
        for (const over of [
            { playerId: "p2", zoneOwnerId: "p1" },
            {
                categories: [{ label: "Creature", eligibleIds: ["lib1"] }],
            } as unknown as Partial<PendingChoice>,
        ]) {
            const { choice } = board(over);
            expect(isSearchableChoiceNode(choice)).toBe(false);
            expect(answers(over)).toEqual([]);
        }
        expect(isSearchableChoiceNode(board({}).choice)).toBe(true);
    });
});
