// `bidLife` (issue #15477) — the Op's permanent test (per-Op regime, PRD
// #795): a life bidding between the controller and a rival, one `bidding`
// number-pick per round, the high bidder's life loss (CR 119.3), the boolean
// binding an `if` reads, and the wire format through `projectPublicState`.
// The script is Mages' Contest's: "You and target spell's controller bid
// life. You start the bidding with a bid of 1. … If you win the bidding,
// counter that spell."
import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";
import { applyNumberChoiceSubmit } from "../../pendingChoiceSubmit";
import { projectPublicState } from "../../../gameProjections";
import { validateEffectScript } from "../validate";

const CONTEST: EffectOp[] = [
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
];

const CONTEST_ID = "test-op-bidlife-contest";
const VICTIM_ID = "test-op-bidlife-victim";
registerTokenDefinition({
    id: CONTEST_ID,
    name: CONTEST_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
    targetRequirement: { type: "spell", count: 1 },
    effects: CONTEST,
});
registerTokenDefinition({
    id: VICTIM_ID,
    name: VICTIM_ID,
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
});

/** `victimCaster`'s spell on the stack, p1's contest targeting it on top. */
function contest(victimCaster: "p1" | "p2"): {
    state: GameState;
    victimId: string;
} {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
    });
    const victim = pushSpell(state, VICTIM_ID, victimCaster);
    pushSpell(state, CONTEST_ID, "p1", [{ type: "spell", id: victim.id }]);
    return { state, victimId: victim.id };
}

function bid(state: GameState, playerId: string, amount: number) {
    applyNumberChoiceSubmit(state, { playerId, amount });
}

const life = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!.life;

describe("Effect Script Op: bidLife (issue #15477)", () => {
    it("asks the RIVAL first, the floor at the opening bid, flagged as a bid", () => {
        const { state } = contest("p2");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on the bid
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("number-pick");
        expect(head.playerId).toBe("p2");
        expect(head.numberMin).toBe(1);
        expect(head.bidding).toBe(true);
        expect(head.paysMana).toBeUndefined();
    });

    it("a standing opening bid: the controller wins, loses 1 life, and counters the spell", () => {
        const { state, victimId } = contest("p2");
        resolveTopOfStack(state);
        bid(state, "p2", 1); // the floor — the high bid stands
        expect(life(state, "p1")).toBe(19);
        expect(life(state, "p2")).toBe(20);
        expect(state.stack.some((s) => s.id === victimId)).toBe(false);
        expect(state.players[1].graveyard.map((c) => c.id)).toContain(victimId);
    });

    it("alternates the bidders, each floor the high bid, until a bid stands (CR 119.3)", () => {
        const { state, victimId } = contest("p2");
        resolveTopOfStack(state);
        bid(state, "p2", 3); // tops 1
        let head = state.pendingChoices![0];
        expect(head.playerId).toBe("p1");
        expect(head.numberMin).toBe(3);
        expect(() => bid(state, "p1", 2)).toThrow(); // below the high bid
        bid(state, "p1", 5); // tops 3
        head = state.pendingChoices![0];
        expect(head.playerId).toBe("p2");
        expect(head.numberMin).toBe(5);
        bid(state, "p2", 5); // lets 5 stand
        expect(state.pendingChoices ?? []).toHaveLength(0);
        // Only the high bidder pays, and only the high bid.
        expect(life(state, "p1")).toBe(15);
        expect(life(state, "p2")).toBe(20);
        expect(state.stack.some((s) => s.id === victimId)).toBe(false);
    });

    it("the rival winning: the rival loses the high bid and the spell is not countered", () => {
        const { state, victimId } = contest("p2");
        resolveTopOfStack(state);
        bid(state, "p2", 2);
        bid(state, "p1", 2); // the controller lets the rival's 2 stand
        expect(life(state, "p2")).toBe(18);
        expect(life(state, "p1")).toBe(20);
        expect(state.stack.map((s) => s.id)).toEqual([victimId]);
    });

    it("a rival who is the controller cannot top the opening bid", () => {
        const { state, victimId } = contest("p1");
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(life(state, "p1")).toBe(19);
        expect(state.stack.some((s) => s.id === victimId)).toBe(false);
    });

    it("the bid crosses the wire to both seats with its floor and flag", () => {
        const { state } = contest("p2");
        resolveTopOfStack(state);
        bid(state, "p2", 4);
        for (const viewer of ["p1", "p2"]) {
            const head = projectPublicState(state, 1, viewer)
                .pendingChoices![0];
            expect(head.playerId).toBe("p1");
            expect(head.numberMin).toBe(4);
            expect(head.bidding).toBe(true);
        }
    });

    it("the validator refuses an opening bid that is not a positive integer", () => {
        const host = (effects: EffectOp[]) => ({
            id: CONTEST_ID,
            name: CONTEST_ID,
            targetRequirement: { type: "spell" as const, count: 1 },
            effects,
        });
        const bad = [{ ...CONTEST[0], openingBid: 0 }, CONTEST[1]];
        expect(
            validateEffectScript(host(bad as EffectOp[])).length
        ).toBeGreaterThan(0);
        expect(validateEffectScript(host(CONTEST))).toEqual([]);
    });
});
