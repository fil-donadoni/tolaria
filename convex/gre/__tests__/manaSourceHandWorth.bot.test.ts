// A non-creature mana source in hand is worth the source it becomes
// (issue #12189, PRD issue #11483, ADR 0151): its hand face reads the `mana`
// term's credit for that source (`manaSourceShapeWorth`, the one pricing) at
// the latent body discount, instead of its mana value through the Latent
// Floor. Its board face leaves the source to the `mana` term, so casting it
// never counts the source twice. CR 605.1a (activated mana abilities),
// CR 605.1b (triggered mana abilities, left unread), CR 106.6 (restricted
// mana).
//
// The evaluation assertions go through `evaluateBreakdown`.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../ai/evalWeights";
import { cardValueById } from "../cardValue";
import { nonCreatureBodyRaw } from "../creatureBody";
import { evaluateBreakdown } from "../evaluate";
import type { CardInstanceState, GameState } from "../state";

const W = DEFAULT_EVAL_WEIGHTS;
const TALISMAN = getCardByName("Talisman of Conviction").id; // {2}, R/W
const MOX = getCardByName("Mox Pearl").id; // {0}, W
const WILD_GROWTH = getCardByName("Wild Growth").id; // {G} aura rider
const PAINLAND = getCardByName("Adarkar Wastes").id; // the Talisman's mana shape on a land

/** The hand face's mana-source worth of one untapped source at `weights`. */
const oneSource = (weights: EvalWeights = W) =>
    weights.latentCreatureDiscount * weights.manaWeight;

/** The committed vector with the hand's deployment schedule off, so the
 *  hand term is the plain sum of its cards' latent worths. */
const FLAT_HAND: EvalWeights = {
    ...W,
    deploymentDelayDecay: 1,
    deploymentLoneDecay: 1,
};

function rockState(zone: "hand" | "battlefield"): GameState {
    const rock: CardInstanceState = makeInstance(TALISMAN, {
        id: "rock",
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
    return makeState({
        players: [
            makePlayer("p1", {
                hand: zone === "hand" ? [rock] : [],
                battlefield: zone === "battlefield" ? [rock] : [],
            }),
            makePlayer("p2", {}),
        ],
    });
}

describe("a non-creature mana source in hand reads its mana-source worth (CR 605.1a)", () => {
    it("a two-colour 2-mana rock reads the hand discount of the mana term's credit, not its 28-point floor", () => {
        expect(cardValueById(TALISMAN)).toBeCloseTo(oneSource(), 9);
        expect(cardValueById(TALISMAN)).not.toBe(nonCreatureBodyRaw(2));
    });

    it("a 0-cost rock reads its source, not the bare 0-MV floor", () => {
        expect(cardValueById(MOX)).toBeCloseTo(oneSource(), 9);
        expect(cardValueById(MOX)).not.toBe(nonCreatureBodyRaw(0));
    });

    it("an aura's mana rider keeps its floor: no board term credits its mana as a source (CR 605.1b)", () => {
        expect(cardValueById(WILD_GROWTH)).toBe(nonCreatureBodyRaw(1));
    });

    it("the hand reading is priced at the evaluation's own mana weights", () => {
        const moved: EvalWeights = { ...FLAT_HAND, manaWeight: 30 };
        expect(
            evaluateBreakdown(rockState("hand"), "p1", moved).self.hand
        ).toBeCloseTo(oneSource(moved), 9);
    });

    it("a land keeps its floor: its body is the mana term on both faces", () => {
        expect(cardValueById(PAINLAND)).toBe(nonCreatureBodyRaw(0));
    });
});

describe("casting a plain rock counts its source once (CR 605.1a)", () => {
    it("moves the evaluation by the mana term's credit less the hand worth spent", () => {
        const held = evaluateBreakdown(rockState("hand"), "p1", FLAT_HAND).self;
        const cast = evaluateBreakdown(
            rockState("battlefield"),
            "p1",
            FLAT_HAND
        ).self;
        // The hand gives up exactly the rock's hand worth.
        expect(held.hand - cast.hand).toBeCloseTo(oneSource(FLAT_HAND), 9);
        // The `mana` term credits the untapped source.
        expect(cast.mana - held.mana).toBeCloseTo(FLAT_HAND.manaWeight, 9);
        // The board face is the permanent's presence alone: the source is
        // the `mana` term's, never read again as the body's worth.
        expect(cast.permanents - held.permanents).toBeCloseTo(
            FLAT_HAND.permanentWeight,
            9
        );
    });
});
