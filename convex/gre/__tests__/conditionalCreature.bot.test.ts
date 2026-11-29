// The conditional creature valuation (issue #11066): a God below its devotion
// (CR 700.5) is not a creature (CR 611.3a — its own static removes the type
// while the condition holds), yet its body and its recurring trigger are what
// it is cast for. On the battlefield it is priced as the creature it is in
// hand — the discounted body with its ability scripts — never at a
// non-creature's `base + MV`, so casting it is not a value loss.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { cardValueById } from "../cardValue";
import { isConditionalCreature } from "../ai/conditionalCreature";
import { permanentRealisedValue } from "../evaluate";
import { syncLayers2to5 } from "../layers2to5";
import type { CardInstanceState, GameState } from "../state";

const XENAGOS = getCardByName("Xenagos, God of Revels").id;
const RED_DEVOTION = getCardByName("Ball Lightning").id;

function board(devotionPermanents: number): {
    state: GameState;
    perm: CardInstanceState;
} {
    const others: CardInstanceState[] = [];
    for (let i = 0; i < devotionPermanents; i++) {
        others.push(
            makeInstance(RED_DEVOTION, {
                id: `red-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
    }
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(XENAGOS, {
                        id: "god",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    ...others,
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    syncLayers2to5(state);
    return { state, perm: state.players[0].battlefield[0]! };
}

describe("conditional creature valuation (CR 700.5, CR 611.3a)", () => {
    it("a God below its devotion is a conditional creature; at seven devotion it is a creature", () => {
        const below = board(0);
        expect(below.perm.types).not.toContain("Creature");
        expect(isConditionalCreature(below.perm)).toBe(true);
        // {R}{G} + two {R}{R}{R} = eight devotion to red and green.
        const above = board(2);
        expect(above.perm.types).toContain("Creature");
        expect(isConditionalCreature(above.perm)).toBe(false);
    });

    it("prices the God below its devotion at no less than its hand face", () => {
        const below = board(0);
        const realised = permanentRealisedValue(below.state, below.perm);
        // Casting moves the card from the hand term to the board term: the
        // board face must not read below the hand face the cast spends.
        expect(realised).toBeGreaterThanOrEqual(cardValueById(XENAGOS));
    });
});
