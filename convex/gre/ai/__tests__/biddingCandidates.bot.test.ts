// A bid in a life bidding (`bidLife`, issue #15477): the number-pick
// generator answers it with the two bids that decide anything — let the high
// bid stand, or top it by one — on the PendingChoice the engine really builds.
import { describe, it, expect } from "vitest";
import { CHOICE_CANDIDATE_GENERATORS } from "../choiceCandidates";
import { applyMoveInSearch } from "../../search";
import { resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../../cards";

const CONTEST_ID = "test-bot-bidlife-contest";
const VICTIM_ID = "test-bot-bidlife-victim";
registerTokenDefinition({
    id: CONTEST_ID,
    name: CONTEST_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
    targetRequirement: { type: "spell", count: 1 },
    effects: [
        {
            op: "bidLife",
            rival: { controllerOf: { target: 0 } },
            openingBid: 1,
            bind: "$won",
        },
        {
            op: "if",
            predicate: { binding: "$won" },
            then: [{ op: "counter", target: { target: 0 } }],
        },
    ],
});
registerTokenDefinition({
    id: VICTIM_ID,
    name: VICTIM_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
});

function suspendedBid(): GameState {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
    });
    const victim = pushSpell(state, VICTIM_ID, "p2");
    pushSpell(state, CONTEST_ID, "p1", [{ type: "spell", id: victim.id }]);
    resolveTopOfStack(state);
    return state;
}

describe("number-pick candidates for a life-bidding bid (issue #15477)", () => {
    it("offers exactly: let the high bid stand, or top it by one", () => {
        const state = suspendedBid();
        const choice = state.pendingChoices![0];
        expect(choice.bidding).toBe(true);
        const amounts = CHOICE_CANDIDATE_GENERATORS["number-pick"]!(
            state,
            choice
        ).map((c) => (c.move as { amount: number }).amount);
        expect(amounts).toEqual([1, 2]);
    });

    it("the search applies a top: the bid passes to the other bidder at the new floor", () => {
        const state = suspendedBid();
        const choice = state.pendingChoices![0];
        const top = CHOICE_CANDIDATE_GENERATORS["number-pick"]!(
            state,
            choice
        )[1]!;
        applyMoveInSearch(state, "p2", top.move);
        const head = state.pendingChoices![0];
        expect(head.playerId).toBe("p1");
        expect(head.numberMin).toBe(2);
    });
});
