// Issue #11450 — a creature's body is worth its board characteristics (P/T,
// keywords, abilities), never the mana it costs, on BOTH faces. In play, two
// permanents identical on the board — a vanilla 2/2 Bear token and Grizzly
// Bears, or a token copy and its original (CR 707.2) — are worth the same.
// The one place they differ, a token vanishing once it leaves the
// battlefield (CR 111.7, CR 704.5d), is priced by SIMULATION: the leaf sees
// the token gone after the move and the SBA, so no static discount is owed.
// In hand, the body is the same one discounted: a mana-value term kept on
// the hand face alone would make casting a creature cost value.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, TokenSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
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

/** What moving `id` to `zone` gains p1, on `evaluate`'s scale, after the
 *  state-based actions (CR 704.5d) have run. */
function removalGain(
    state: GameState,
    id: string,
    zone: "hand" | "graveyard"
): number {
    const before = evaluate(state, "p1");
    removePermanentTo(state, id, zone);
    checkStateBasedActions(state);
    return evaluate(state, "p1") - before;
}

/** p2 controls a token copy of Grizzly Bears (the original already gone). */
function boardWithCopy(): { state: GameState; copy: string } {
    const { state, bears } = boardWithBears();
    const [copy] = createTokenPermanents(
        state,
        BEAR_TOKEN,
        "p2",
        1,
        undefined,
        {
            copyOf: { source: bears },
        }
    );
    removePermanentTo(state, "bears", "graveyard");
    return { state, copy };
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
        expect(card).toBe(creatureValueRaw(2, 2, []));
    });

    it("a token copy's fragility stays priced by simulation: bouncing it is a full removal, worth more than bouncing the original", () => {
        const original = boardWithBears();
        const originalGain = removalGain(original.state, "bears", "hand");

        const bounced = boardWithCopy();
        const copyBounceGain = removalGain(bounced.state, bounced.copy, "hand");
        const killed = boardWithCopy();
        const copyKillGain = removalGain(
            killed.state,
            killed.copy,
            "graveyard"
        );

        // CR 704.5d — the token ceases to exist wherever it went, so the
        // bounce takes the whole body: exactly what a kill takes.
        expect(copyBounceGain).toBeCloseTo(copyKillGain, 6);
        expect(copyBounceGain).toBeGreaterThan(originalGain);
    });

    it("in hand, a creature's worth does not read its mana value either", () => {
        // The same vanilla 2/2 printed at {1}{G} and at {6}{G}: one body.
        const atTwo = cardValueById(BEARS.id);
        const pricey: CardDefinition = {
            ...BEARS,
            manaCost: { X: 6, G: 1 },
        };
        const atSeven = withTemporaryDefinition(pricey, () =>
            cardValueById(BEARS.id)
        );
        expect(atSeven).toBe(atTwo);
        expect(atTwo).toBeCloseTo(
            DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount *
                creatureValueRaw(2, 2, []),
            6
        );
    });

    it("casting a vanilla creature is a gain whatever its mana value: in hand it is the discounted board body", () => {
        const pricey: CardDefinition = {
            ...BEARS,
            manaCost: { X: 6, G: 1 },
        };
        withTemporaryDefinition(pricey, () => {
            const { state, bears } = boardWithBears();
            expect(evaluateCreature(state, bears)).toBeGreaterThan(
                cardValueById(BEARS.id)
            );
        });
    });
});
