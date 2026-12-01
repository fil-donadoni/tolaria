// Issue #11450 — a creature's REALIZED value on the battlefield reads its board
// characteristics (P/T, keywords, abilities), never the mana it cost. Two
// permanents identical on the board — a vanilla 2/2 Bear token and Grizzly
// Bears, or a token copy and its original (CR 707.2) — are worth the same in
// play. The one place they differ, a token vanishing once it leaves the
// battlefield (CR 111.7, CR 704.5d), is priced by SIMULATION: the leaf sees
// the token gone after the move and the SBA, so no static discount is owed.
// The LATENT value (a card not yet cast) keeps MV as its cost proxy.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import type { TokenSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { cardValueById } from "../cardValue";
import { creatureValueRaw } from "../creatureBody";
import { evaluate, evaluateCreature } from "../evaluate";
import { checkStateBasedActions } from "../sba";
import {
    createTokenPermanents,
    removePermanentTo,
    type CardInstanceState,
    type GameState,
} from "../state";

const BEARS = getCardByName("Grizzly Bears");

const BEAR_TOKEN: TokenSpec = {
    name: "Bear",
    types: ["Creature"],
    subtypes: ["Bear"],
    colors: ["G"],
    power: 2,
    toughness: 2,
};

/** p2 controls Grizzly Bears; p1 owns an empty board. */
function boardWithBears(): { state: GameState; bears: CardInstanceState } {
    const bears = makeInstance(BEARS.id, {
        id: "bears",
        controllerId: "p2",
        ownerId: "p2",
    });
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2", { battlefield: [bears] })],
    });
    return { state, bears };
}

function permanent(state: GameState, id: string): CardInstanceState {
    const found = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id);
    if (!found) throw new Error(`no permanent ${id}`);
    return found;
}

/** What returning `id` to its owner's hand gains p1, on `evaluate`'s scale,
 *  after the state-based actions (CR 704.5d) have run. */
function bounceGain(state: GameState, id: string): number {
    const before = evaluate(state, "p1");
    removePermanentTo(state, id, "hand");
    checkStateBasedActions(state);
    return evaluate(state, "p1") - before;
}

describe("realized creature body ignores mana value (issue #11450)", () => {
    it("a vanilla 2/2 Bear token, Grizzly Bears and a token copy of Grizzly Bears are worth the same in play", () => {
        const { state, bears } = boardWithBears();
        const [token] = createTokenPermanents(state, BEAR_TOKEN, "p2");
        const [copy] = createTokenPermanents(
            state,
            BEAR_TOKEN,
            "p2",
            1,
            undefined,
            { copyOf: { source: bears } }
        );
        const card = evaluateCreature(state, bears);
        expect(evaluateCreature(state, permanent(state, token))).toBe(card);
        expect(evaluateCreature(state, permanent(state, copy))).toBe(card);
        // The body is exactly the MV-0 body: what it costs is not on the board.
        expect(card).toBe(creatureValueRaw(2, 2, 0, []));
    });

    it("a token copy's fragility stays priced by simulation: bouncing it gains more than bouncing the original", () => {
        const original = boardWithBears();
        const originalGain = bounceGain(original.state, "bears");

        const withCopy = boardWithBears();
        const [copy] = createTokenPermanents(
            withCopy.state,
            BEAR_TOKEN,
            "p2",
            1,
            undefined,
            { copyOf: { source: withCopy.bears } }
        );
        removePermanentTo(withCopy.state, "bears", "graveyard");
        const copyGain = bounceGain(withCopy.state, copy);

        expect(copyGain).toBeGreaterThan(originalGain);
    });

    it("the latent (in-hand) value still reads mana value", () => {
        // A card not yet in play must still be cast: MV stays its cost proxy.
        // Pinned at its value before the realized change (production vector).
        expect(cardValueById(BEARS.id)).toBeCloseTo(114.520896, 5);
        expect(creatureValueRaw(2, 2, 2, [])).toBeGreaterThan(
            creatureValueRaw(2, 2, 0, [])
        );
    });
});
