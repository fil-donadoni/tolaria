// The creature-in-hand discounts are part of the evaluation VECTOR (issue
// #5012, follow-up of issue #4882): every path that prices a creature not in
// play reads the discounts of the vector the search runs at, never the
// committed ones; and a held creature a board permission lets its holder cast
// "as though it had flash" takes the flash discount (CR 601.3b / 702.8a).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { cardValueById } from "../../cardValue";
import { cardValue, evaluateBreakdown } from "../../evaluate";
import { latentGraveyardValue } from "../graveyardReach";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import { getDefinition } from "../../../cards/index";
import type { CardInstanceState, GameState } from "../../state";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const aluren = () => getDefinition("268403bc-733d-446e-a7c1-abc957c42bc2");

/** The production vector with the two creature discounts moved. `latent` stays
 *  the SAME object, which is the case the graveyard memo must not conflate. */
const HALVED: EvalWeights = {
    ...DEFAULT_EVAL_WEIGHTS,
    latentCreatureDiscount: DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount / 2,
    latentFlashCreatureDiscount:
        DEFAULT_EVAL_WEIGHTS.latentFlashCreatureDiscount / 2,
};

const DISCOUNTS = (w: EvalWeights) => ({
    creature: w.latentCreatureDiscount,
    flash: w.latentFlashCreatureDiscount,
});

function heldBears(withAluren: boolean) {
    const bears = makeInstance(grizzlyBears().id, {
        id: "bears",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [bears],
                battlefield: withAluren
                    ? [
                          makeInstance(aluren().id, {
                              id: "aluren",
                              controllerId: "p1",
                              ownerId: "p1",
                          }),
                      ]
                    : [],
            }),
            makePlayer("p2", {}),
        ],
    });
}

describe("the creature discounts follow the vector (issue #5012)", () => {
    it("cardValueById prices at the discounts it is handed", () => {
        const committed = cardValueById(grizzlyBears().id);
        const halved = cardValueById(
            grizzlyBears().id,
            HALVED.latent,
            "hand",
            DISCOUNTS(HALVED)
        );
        expect(halved).toBeCloseTo(committed / 2, 5);
    });

    it("the graveyard reading agrees with the hand reading under a non-default vector, and the memo keys on the discounts", () => {
        const inGraveyard = makeInstance(grizzlyBears().id, {
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        // Committed discounts FIRST, same `latent` object: a memo keyed by the
        // `latent` identity alone would serve this number to HALVED below.
        const base = latentGraveyardValue(
            inGraveyard,
            DEFAULT_EVAL_WEIGHTS.latent,
            DISCOUNTS(DEFAULT_EVAL_WEIGHTS)
        );
        const halved = latentGraveyardValue(
            inGraveyard,
            DEFAULT_EVAL_WEIGHTS.latent,
            DISCOUNTS(HALVED)
        );
        expect(halved).toBeCloseTo(base / 2, 5);
        const state = heldBears(false);
        // p1 holds the Bears on no land: the lone wait (issue #11473) would
        // take the whole horizon out of the hand face, which the graveyard
        // face never reads. Pinned off, the two faces read one discount.
        const hand = evaluateBreakdown(state, "p1", {
            ...HALVED,
            deploymentLoneDecay: 1,
        }).self.hand;
        expect(halved).toBeCloseTo(hand, 5);
    });

    it("the leaf's graveyard-reach term prices the pile at the evaluating vector", () => {
        // Reanimate in hand = recursion access, so the Hill Giant in the
        // graveyard is credited `graveyardReachFraction` of its latent worth.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(getCardByName("Reanimate").id, {
                            zone: "hand",
                        }),
                    ],
                    graveyard: [
                        makeInstance(getCardByName("Hill Giant").id, {
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "graveyard",
                        }),
                    ],
                }),
                makePlayer("p2", {}),
            ],
        });
        const base = evaluateBreakdown(state, "p1", DEFAULT_EVAL_WEIGHTS).self
            .graveyardReach;
        const halved = evaluateBreakdown(state, "p1", HALVED).self
            .graveyardReach;
        expect(base).toBeGreaterThan(0);
        expect(halved).toBeCloseTo(base / 2, 5);
    });

    it("a permission covers a HAND cast alone: an exiled creature keeps the sorcery-speed discount", () => {
        // The two discounts are pinned apart here: the fitted vector orders
        // them as the refit finds, and an equal or flipped pair would make
        // the permission invisible to a comparison against the committed one.
        const creature = 0.7;
        const flash = 0.9;
        const priced = (state: GameState, card: CardInstanceState) =>
            cardValue(
                state,
                card,
                undefined,
                DEFAULT_EVAL_WEIGHTS.latent,
                undefined,
                creature,
                flash
            );
        const state = heldBears(true);
        const inHand = state.players[0].hand[0];
        const exiled = { ...inHand, zone: "exile" as const };
        expect(priced(state, exiled)).toBeCloseTo(
            priced(heldBears(false), exiled),
            5
        );
        expect(priced(state, inHand)).toBeCloseTo(
            (priced(heldBears(false), inHand) * flash) / creature,
            5
        );
    });

    it("a held creature under a cast-as-though-flash permission takes the flash discount", () => {
        const plain = evaluateBreakdown(
            heldBears(false),
            "p1",
            DEFAULT_EVAL_WEIGHTS
        ).self.hand;
        const permitted = evaluateBreakdown(
            heldBears(true),
            "p1",
            DEFAULT_EVAL_WEIGHTS
        ).self.hand;
        const ratio =
            DEFAULT_EVAL_WEIGHTS.latentFlashCreatureDiscount /
            DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount;
        expect(permitted).toBeCloseTo(plain * ratio, 5);
    });
});
