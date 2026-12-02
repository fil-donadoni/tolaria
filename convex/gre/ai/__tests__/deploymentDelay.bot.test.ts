// The hand term's deployment delay (`ai/deploymentDelay.ts`): a card in hand
// is discounted by the turns its owner's mana base needs to cast it, read at
// the effective cost (CR 601.2f), one land drop per turn (CR 305.2) and the
// whole base untapping each turn (CR 502.3).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { evaluateBreakdown } from "../../evaluate";
import type { GameState } from "../../state";
import {
    deploymentShare,
    deploymentWaits,
    DEPLOYMENT_WAIT_HORIZON,
    windowMana,
    type DeploymentBase,
} from "../deploymentDelay";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";

const BLIND: EvalWeights = {
    ...DEFAULT_EVAL_WEIGHTS,
    deploymentDelayDecay: 1,
    deploymentLoneDecay: 1,
};

/** The committed vector with only the LONE wait blind (issue #11473). */
const LONE_BLIND: EvalWeights = {
    ...DEFAULT_EVAL_WEIGHTS,
    deploymentLoneDecay: 1,
};

function base(over: Partial<DeploymentBase> = {}): DeploymentBase {
    return {
        firstWindowMana: 3,
        perTurnMana: 3,
        landsInHand: 0,
        libraryLandShare: 0,
        firstWindowLandDrops: 0,
        firstWindowDraws: 0,
        ...over,
    };
}

describe("deployment schedule (CR 601.2f, CR 305.2, CR 502.3)", () => {
    it("three mana a turn deploys four one-drops in two turns and four three-drops in four", () => {
        expect(
            deploymentWaits([1, 1, 1, 1], [5, 5, 5, 5], base()).queue
        ).toEqual([0, 0, 0, 1]);
        expect(
            deploymentWaits([3, 3, 3, 3], [5, 5, 5, 5], base()).queue
        ).toEqual([0, 1, 2, 3]);
    });

    it("places the most valuable card first", () => {
        // A one-drop and a three-drop on three mana: the three-drop is worth
        // more, so it takes this turn and the one-drop waits.
        expect(deploymentWaits([1, 3], [4, 9], base()).queue).toEqual([1, 0]);
        expect(deploymentWaits([1, 3], [9, 4], base()).queue).toEqual([0, 1]);
    });

    it("a land in hand adds one mana from the window it can be played in", () => {
        const twoLands = base({
            firstWindowMana: 2,
            perTurnMana: 2,
            landsInHand: 1,
        });
        expect(windowMana(twoLands, 0)).toBe(2);
        expect(windowMana(twoLands, 1)).toBe(3);
        // One land in hand: the third window has no second land to play.
        expect(windowMana(twoLands, 2)).toBe(3);
        expect(windowMana({ ...twoLands, firstWindowLandDrops: 1 }, 0)).toBe(3);
        // The expected lands among the draws, one draw a turn (CR 504.1).
        expect(
            windowMana(base({ libraryLandShare: 0.5, firstWindowDraws: 1 }), 1)
        ).toBe(4);
    });

    it("the queue wait never charges the turns a card needs on its own", () => {
        // A lone seven-drop on three mana, a lone three-drop a land away: each
        // waits for mana, not for another card, and is charged nothing.
        expect(deploymentWaits([7], [5], base()).queue).toEqual([0]);
        expect(
            deploymentWaits(
                [3],
                [5],
                base({ firstWindowMana: 2, perTurnMana: 2, landsInHand: 1 })
            ).queue
        ).toEqual([0]);
        // Two three-drops behind that land drop: the second queues a turn.
        expect(
            deploymentWaits(
                [3, 3],
                [5, 5],
                base({ firstWindowMana: 2, perTurnMana: 2, landsInHand: 2 })
            ).queue
        ).toEqual([0, 1]);
        expect(DEPLOYMENT_WAIT_HORIZON).toBe(4);
        expect(deploymentShare(0, 0.5)).toBe(1);
        expect(deploymentShare(2, 0.5)).toBe(0.25);
    });
});

describe("deployment schedule: the lone wait (issue #11473)", () => {
    it("is the first window whose whole mana covers the card on its own", () => {
        // A three-drop on two lands, a third in hand: castable next window.
        const waits = deploymentWaits(
            [3],
            [5],
            base({ firstWindowMana: 2, perTurnMana: 2, landsInHand: 1 })
        );
        expect(waits.lone).toEqual([1]);
        expect(waits.queue).toEqual([0]);
    });

    it("is the whole horizon when no window within it covers the card", () => {
        // A seven-drop on three mana, no land to come: never castable inside
        // the horizon, so it waits all of it, not nothing.
        const waits = deploymentWaits([7], [5], base());
        expect(waits.lone).toEqual([DEPLOYMENT_WAIT_HORIZON]);
        expect(waits.queue).toEqual([0]);
    });

    it("is zero for every card of a hand its base covers one at a time", () => {
        expect(
            deploymentWaits([1, 1, 1, 1], [5, 5, 5, 5], base()).lone
        ).toEqual([0, 0, 0, 0]);
        expect(
            deploymentWaits([3, 3, 3, 3], [5, 5, 5, 5], base()).lone
        ).toEqual([0, 0, 0, 0]);
    });
});

/** `p1`, the active player in their main phase, holds one `held` on
 *  `forests` Forests (the first `tapped` of them tapped) and no land in hand.
 *  Its library holds `libraryForests` Forests and nothing else (none: its
 *  base never grows); `landsPlayed` land drops are spent this turn. */
function loneCard(
    held: string,
    forests: number,
    {
        tapped = 0,
        landsPlayed = 0,
        libraryForests = 0,
    }: { tapped?: number; landsPlayed?: number; libraryForests?: number } = {}
): GameState {
    const forest = getCardByName("Forest")!.id;
    return makeState({
        activePlayerId: "p1",
        players: [
            makePlayer("p1", {
                landsPlayedThisTurn: landsPlayed,
                hand: [
                    makeInstance(getCardByName(held)!.id, {
                        id: "held",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from({ length: forests }, (_, i) =>
                    makeInstance(forest, {
                        id: `forest-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        isTapped: i < tapped,
                    })
                ),
                library: Array.from({ length: libraryForests }, (_, i) =>
                    makeInstance(forest, {
                        id: `library-forest-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
}

/** Three untapped lands (Plains, or `lands`), three copies of `held` in hand
 *  (Savannah Lions by default), a land-free library; the opponent holds a
 *  Trinisphere when `taxed`. */
function lionsHand(
    taxed: boolean,
    active: "p1" | "p2" = "p1",
    held = "Savannah Lions",
    lands = ["Plains", "Plains", "Plains"]
): GameState {
    const lions = getCardByName(held)!;
    const trinisphere = getCardByName("Trinisphere")!;
    return makeState({
        activePlayerId: active,
        players: [
            makePlayer("p1", {
                hand: [0, 1, 2].map((i) =>
                    makeInstance(lions.id, {
                        id: `lion-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    })
                ),
                battlefield: lands.map((name, i) =>
                    makeInstance(getCardByName(name)!.id, {
                        id: `plains-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2", {
                battlefield: taxed
                    ? [
                          makeInstance(trinisphere.id, {
                              id: "trinisphere",
                              controllerId: "p2",
                              ownerId: "p2",
                          }),
                      ]
                    : [],
            }),
        ],
    });
}

describe("hand term: deployment delay (CR 601.2f)", () => {
    it("a tax that spreads a hand over three turns lowers its worth; blind, it does not", () => {
        const untaxed = evaluateBreakdown(lionsHand(false), "p1").self.hand;
        const taxed = evaluateBreakdown(lionsHand(true), "p1").self.hand;
        const d = DEFAULT_EVAL_WEIGHTS.deploymentDelayDecay;
        // Untaxed, the three Lions fit this turn's three mana; at three mana
        // each, one a turn: waits 0, 1 and 2.
        expect(taxed).toBeCloseTo((untaxed / 3) * (1 + d + d * d), 6);
        expect(taxed).toBeLessThan(untaxed);
        // The same two boards with the decay at 1 read the hands alike.
        expect(evaluateBreakdown(lionsHand(true), "p1", BLIND).self.hand).toBe(
            evaluateBreakdown(lionsHand(false), "p1", BLIND).self.hand
        );
    });

    it("the mana spent this turn delays the rest of the hand to the next one", () => {
        const state = lionsHand(false);
        state.players[0].battlefield[0].isTapped = true;
        state.players[0].battlefield[1].isTapped = true;
        const untapped = evaluateBreakdown(lionsHand(false), "p1").self.hand;
        const spent = evaluateBreakdown(state, "p1").self.hand;
        const d = DEFAULT_EVAL_WEIGHTS.deploymentDelayDecay;
        // One Plains left this turn: one Lion now, two next turn.
        expect(spent).toBeCloseTo((untapped / 3) * (1 + 2 * d), 6);
        // On the opponent's turn the whole base untaps first (CR 502.3).
        const theirTurn = lionsHand(false, "p2");
        theirTurn.players[0].battlefield[0].isTapped = true;
        expect(evaluateBreakdown(theirTurn, "p1").self.hand).toBeCloseTo(
            untapped,
            6
        );
    });

    it("a land the census reads as no source still counts as one mana", () => {
        // A fetch land not yet cracked: three lands, three one-drops, all
        // castable by the turn after the fetch is cracked.
        const fetched = lionsHand(false, "p2", "Savannah Lions", [
            "Plains",
            "Plains",
            "Wooded Foothills",
        ]);
        expect(evaluateBreakdown(fetched, "p1").self.hand).toBeCloseTo(
            evaluateBreakdown(lionsHand(false, "p2"), "p1").self.hand,
            6
        );
    });

    it("a hand of instants is held by choice and takes no delay (CR 304.1)", () => {
        const untaxed = evaluateBreakdown(
            lionsHand(false, "p1", "Lightning Bolt"),
            "p1"
        ).self.hand;
        const taxed = evaluateBreakdown(
            lionsHand(true, "p1", "Lightning Bolt"),
            "p1"
        ).self.hand;
        expect(taxed).toBeCloseTo(untaxed, 6);
    });
});

describe("hand term: the lone wait, cost read as delay (issue #11473)", () => {
    const lone = DEFAULT_EVAL_WEIGHTS.deploymentLoneDecay;
    const hand = (state: GameState, weights?: EvalWeights) =>
        evaluateBreakdown(state, "p1", weights).self.hand;

    it("the same card keeps its whole worth castable now and the decayed worth a window later", () => {
        // A two-drop on two untapped Forests: castable now, lone wait 0.
        const now = loneCard("Grizzly Bears", 2);
        expect(hand(now)).toBeCloseTo(hand(now, LONE_BLIND), 6);
        // One Forest, this turn's land drop spent, a library of Forests: the
        // second land comes next turn, and the Bears with it.
        const later = loneCard("Grizzly Bears", 1, {
            landsPlayed: 1,
            libraryForests: 5,
        });
        expect(hand(later)).toBeCloseTo(hand(later, LONE_BLIND) * lone, 6);
        expect(hand(later)).toBeLessThan(hand(later, LONE_BLIND));
    });

    it("reads the whole base: mana tapped this turn never delays a lone card (CR 500.5)", () => {
        // Two Forests, both tapped: the Bears waits for the untap, not for
        // its base, and keeps its whole worth.
        const spent = loneCard("Grizzly Bears", 2, { tapped: 2 });
        expect(hand(spent)).toBeCloseTo(hand(spent, BLIND), 6);
    });

    it("a card no window covers within the horizon takes the whole horizon's discount", () => {
        // A six-drop on two Forests, no land to come.
        const stuck = loneCard("Craw Wurm", 2);
        expect(hand(stuck)).toBeCloseTo(
            hand(stuck, LONE_BLIND) * lone ** DEPLOYMENT_WAIT_HORIZON,
            6
        );
        expect(hand(stuck)).toBeLessThan(hand(stuck, LONE_BLIND));
    });

    it("leaves the queue reading unchanged when every card is castable on its own", () => {
        // Three one-drops on three Plains, taxed or not: each castable alone
        // in the first window, so the lone decay moves nothing.
        const harsh: EvalWeights = {
            ...DEFAULT_EVAL_WEIGHTS,
            deploymentLoneDecay: 0.5,
        };
        for (const taxed of [false, true]) {
            expect(hand(lionsHand(taxed), harsh)).toBeCloseTo(
                hand(lionsHand(taxed)),
                6
            );
            expect(hand(lionsHand(taxed), harsh)).toBeCloseTo(
                hand(lionsHand(taxed), LONE_BLIND),
                6
            );
        }
    });
});
