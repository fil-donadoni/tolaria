// Replacement-effect pricing (issue #5362): a damage prevention on a
// non-creature permanent is priced by whom it shields, from its controller's
// seat, on the board it stands on. CR 615.1 (prevention), CR 614.1.
//
// Every assertion goes through `evaluate` / `evaluateBreakdown` /
// `permanentRealisedValue` — the surfaces the search reads.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compiledCounterCountYouPutReplacement } from "../../cards/compiledReplacements";
import { seatCounterYield } from "../ai/counterYield";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { replacementStandingWorth } from "../ai/replacementPricing";
import {
    evaluate,
    evaluateBreakdown,
    permanentRealisedValue,
} from "../evaluate";
import { creatureValueRaw } from "../creatureBody";
import { beginLayer7Pass } from "../layers";
import type { CardInstanceState, GameState } from "../state";

const BEARS = getCardByName("Grizzly Bears").id; // 2/2
const GIANT = getCardByName("Hill Giant").id; // 3/3
const CONFINEMENT = getCardByName("Solitary Confinement").id; // prevent damage to you
const W = DEFAULT_EVAL_WEIGHTS;

/** The committed vector with the hand's lone wait off (issue #11473): the
 *  hand-face parity block holds its card on no land, so the lone wait would
 *  take the whole horizon out of the hand face the board face never reads. */
const NO_LONE_WAIT = { ...W, deploymentLoneDecay: 1 };

function inst(
    cardId: string,
    controllerId: string,
    id: string,
    overrides: Partial<CardInstanceState> = {}
) {
    return makeInstance(cardId, {
        controllerId,
        ownerId: controllerId,
        id,
        ...overrides,
    });
}

function board(
    p1: CardInstanceState[],
    p2: CardInstanceState[],
    hands: { p1?: CardInstanceState[] } = {}
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1, hand: hands.p1 ?? [] }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });
}

const worthOf = (state: GameState, perm: CardInstanceState) =>
    replacementStandingWorth(state, perm, W, beginLayer7Pass(state));

describe("replacement pricing — damage prevention (issue #5362)", () => {
    it("CR 615.1: a shield around its controller reads positive against attackers and zero against none", () => {
        const sc = inst(CONFINEMENT, "p1", "sc");
        const attacked = board([sc], [inst(GIANT, "p2", "giant")]);
        const quiet = board([sc], []);
        expect(worthOf(attacked, sc)).toBeCloseTo(3 * W.lifeWeight, 6);
        expect(worthOf(quiet, sc)).toBe(0);
    });

    it("direction: the same shield on the OTHER side reads negative for the side it does not protect", () => {
        const mine = inst(CONFINEMENT, "p1", "sc");
        const theirs = inst(CONFINEMENT, "p2", "sc2");
        const giantP2 = inst(GIANT, "p2", "g2");
        const bearsP1 = inst(BEARS, "p1", "b1");
        const withMine = board([mine, bearsP1], [giantP2]);
        const withTheirs = board([bearsP1], [giantP2, theirs]);
        const bare = board([bearsP1], [giantP2]);
        // p1's shield: p1 is better off than with no shield.
        expect(evaluate(withMine, "p1")).toBeGreaterThan(
            evaluate(bare, "p1") + 0
        );
        expect(worthOf(withMine, mine)).toBeGreaterThan(0);
        // p2's shield protects p2 from p1's Bears (2 power): worth to p2.
        expect(worthOf(withTheirs, theirs)).toBeCloseTo(2 * W.lifeWeight, 6);
        // And p1 reads that same board lower than the bare one on that term.
        expect(
            evaluateBreakdown(withTheirs, "p1").opp.permanents
        ).toBeGreaterThan(evaluateBreakdown(bare, "p1").opp.permanents);
    });

    it("board-relative: the same card reads different on a different board", () => {
        const sc = inst(CONFINEMENT, "p1", "sc");
        const big = board(
            [sc],
            [inst(GIANT, "p2", "a"), inst(GIANT, "p2", "b")]
        );
        const small = board([sc], [inst(BEARS, "p2", "a")]);
        expect(worthOf(big, sc)).toBeGreaterThan(worthOf(small, sc));
    });

    it("the removal lens carries the worth once: its removal costs what the reading adds", () => {
        const base = getDefinition(CONFINEMENT);
        // Still a measured shield (the body keeps the same face), but its
        // predicate matches nothing, so the reading is zero.
        const blind = {
            ...base,
            replacementEffects: [
                { ...base.replacementEffects![0], appliesTo: () => false },
            ],
        };
        const sc = inst(CONFINEMENT, "p1", "sc");
        const state = board([sc], [inst(GIANT, "p2", "giant")]);
        const read = permanentRealisedValue(state, sc, W);
        const unread = withTemporaryDefinition(blind as never, () =>
            permanentRealisedValue(state, sc, W)
        );
        expect(read - unread).toBeCloseTo(worthOf(state, sc), 6);
        expect(read - unread).toBeGreaterThan(0);
    });

    it("a symmetric prevention (shields both players) reads zero here — PRD #5160 owns it", () => {
        const base = getDefinition(CONFINEMENT);
        const symmetric = {
            ...base,
            replacementEffects: [
                {
                    ...base.replacementEffects![0],
                    appliesTo: (event: {
                        kind: string;
                        target: { type: string };
                    }) =>
                        event.kind === "damage" &&
                        event.target.type === "player",
                },
            ],
        };
        const sc = inst(CONFINEMENT, "p1", "sc");
        const state = board([sc], [inst(GIANT, "p2", "g")]);
        // The attacker must exist on BOTH sides for both players to be hit.
        const both = board(
            [sc, inst(GIANT, "p1", "g1")],
            [inst(GIANT, "p2", "g")]
        );
        withTemporaryDefinition(symmetric as never, () => {
            expect(worthOf(both, sc)).toBe(0);
            expect(worthOf(state, sc)).not.toBe(0); // one-sided on this board
        });
    });

    it("redirection and `other` read zero (fail neutral)", () => {
        const base = getDefinition(CONFINEMENT);
        for (const kind of ["redirection", "other"] as const) {
            const variant = {
                ...base,
                replacementEffects: [
                    { ...base.replacementEffects![0], damageEffectKind: kind },
                ],
            };
            const sc = inst(CONFINEMENT, "p1", "sc");
            const state = board([sc], [inst(GIANT, "p2", "g")]);
            withTemporaryDefinition(variant as never, () => {
                expect(worthOf(state, sc)).toBe(0);
            });
        }
    });

    it("an unhandled eventKind reads zero", () => {
        const base = getDefinition(CONFINEMENT);
        const variant = {
            ...base,
            replacementEffects: [
                {
                    ...base.replacementEffects![0],
                    eventKind: "lifegain" as const,
                },
            ],
        };
        const sc = inst(CONFINEMENT, "p1", "sc");
        const state = board([sc], [inst(GIANT, "p2", "g")]);
        withTemporaryDefinition(variant as never, () => {
            expect(worthOf(state, sc)).toBe(0);
        });
    });

    it("hand face and board face agree: the card in hand is worth what it adds once entered", () => {
        // Only the replacement is readable on this variant, so the two faces
        // differ by nothing but the board-presence weight.
        const base = getDefinition(CONFINEMENT);
        const only = {
            ...base,
            triggeredAbilities: [],
            staticEffects: [],
            drawStepReplacement: undefined,
        };
        withTemporaryDefinition(only as never, () => {
            const handCard = inst(CONFINEMENT, "p1", "sc", { zone: "hand" });
            const giant = inst(GIANT, "p2", "giant");
            const inHand = board([], [giant], { p1: [handCard] });
            const inPlay = board(
                [{ ...handCard, zone: "battlefield" }],
                [giant]
            );
            const empty = board([], [giant]);
            const handTerm =
                evaluateBreakdown(inHand, "p1", NO_LONE_WAIT).self.hand -
                evaluateBreakdown(empty, "p1", NO_LONE_WAIT).self.hand;
            const boardTerm =
                evaluateBreakdown(inPlay, "p1").self.permanents -
                evaluateBreakdown(empty, "p1").self.permanents;
            const entered = worthOf(inPlay, inPlay.players[0].battlefield[0]);
            expect(entered).toBeCloseTo(3 * W.lifeWeight, 6);
            expect(boardTerm - W.permanentWeight).toBeCloseTo(handTerm, 6);
            expect(handTerm).toBeCloseTo(entered, 6);
        });
    });

    it("a host-scoped Aura shield keeps its hand value (not measured in hand: the host is not chosen yet)", () => {
        const ward = getCardByName("Artifact Ward").id;
        const bears = inst(BEARS, "p1", "bears");
        const withCard = board([bears], [], {
            p1: [inst(ward, "p1", "ward", { zone: "hand" })],
        });
        const without = board([bears], []);
        expect(
            evaluateBreakdown(withCard, "p1").self.hand -
                evaluateBreakdown(without, "p1").self.hand
        ).toBeGreaterThan(0);
    });
});

// Count-modifying replacements (issue #13239): a doubler's standing worth is
// the count its own `replace` adds to one representative creation, signed by
// whose creation its `appliesTo` matches. CR 614.1a, CR 111.2, CR 122.6.
describe("replacement pricing — token and counter counts (issue #13239)", () => {
    const PROCESSION = getCardByName("Anointed Procession").id; // token doubler
    const ADRIX = getCardByName("Adrix and Nev, Twincasters").id; // creature doubler
    const LOADING_ZONE = getCardByName("Loading Zone").id; // counter doubler
    const MICHELANGELO = getCardByName("Michelangelo, Weirdness to 11").id; // +1 counter
    // One more 1/1 creature token, priced as `createToken` prices it.
    const ONE_TOKEN = W.latent.tokens * creatureValueRaw(1, 1, []);
    // One more +1/+1 counter, priced as the `counters` Op prices it.
    const ONE_COUNTER = W.latent.pump * 2;

    it("CR 614.1a / 111.2: a token doubler under its controller reads one more token on a board with no token makers", () => {
        const doubler = inst(PROCESSION, "p1", "ap");
        const state = board([doubler], []);
        expect(worthOf(state, doubler)).toBeCloseTo(ONE_TOKEN, 6);
    });

    it("a creature doubler is priced too: the gate is past damage shields and non-creatures", () => {
        const adrix = inst(ADRIX, "p1", "an");
        const state = board([adrix], []);
        expect(worthOf(state, adrix)).toBeCloseTo(ONE_TOKEN, 6);
    });

    it("CR 122.6: a counter doubler and a plus-one counter replacement each read one more +1/+1 counter", () => {
        const zone = inst(LOADING_ZONE, "p1", "lz");
        const mikey = inst(MICHELANGELO, "p1", "mk");
        expect(worthOf(board([zone], []), zone)).toBeCloseTo(ONE_COUNTER, 6);
        expect(worthOf(board([mikey], []), mikey)).toBeCloseTo(ONE_COUNTER, 6);
    });

    it("CR 122.6: a doubler of the counters I put reads one more counter, and only my placements yield double", () => {
        const base = getDefinition(LOADING_ZONE);
        const byPlacer = {
            ...base,
            replacementEffects: [
                compiledCounterCountYouPutReplacement({
                    kind: "counter-count-you-put",
                    id: "test-placer-doubler",
                    oracleText: "",
                    outcome: { kind: "multiply-count", factor: 2 },
                }),
            ],
        };
        const doubler = inst(LOADING_ZONE, "p1", "lz");
        const state = board([doubler], []);
        withTemporaryDefinition(byPlacer as never, () => {
            expect(worthOf(state, doubler)).toBeCloseTo(ONE_COUNTER, 6);
            // Counters I put on an opponent's creature are doubled too; the
            // opponent's own are not, on either side.
            const mine = seatCounterYield(state, "p1");
            const theirs = seatCounterYield(state, "p2");
            expect([
                mine(true, "+1/+1", 2),
                mine(false, "-1/-1", 2),
                theirs(true, "+1/+1", 2),
                theirs(false, "-1/-1", 2),
            ]).toEqual([4, 4, 2, 2]);
        });
    });

    it("under the opponent's control a doubler reads against the evaluating side", () => {
        const base = getDefinition(PROCESSION);
        const blind = {
            ...base,
            replacementEffects: [
                { ...base.replacementEffects![0], appliesTo: () => false },
            ],
        };
        const doubler = inst(PROCESSION, "p2", "ap");
        const state = board([], [doubler]);
        const read = evaluate(state, "p1");
        const unread = withTemporaryDefinition(blind as never, () =>
            evaluate(state, "p1")
        );
        expect(read - unread).toBeCloseTo(-ONE_TOKEN, 6);
    });

    it("a doubler scoped to the OTHER side's creations reads negative to its controller", () => {
        const base = getDefinition(PROCESSION);
        const original = base.replacementEffects![0];
        const foreign = {
            ...base,
            replacementEffects: [
                {
                    ...original,
                    appliesTo: (
                        event: { kind: string; controllerId: string },
                        self: { controllerId: string }
                    ) =>
                        event.kind === "token-created" &&
                        event.controllerId !== self.controllerId,
                },
            ],
        };
        const doubler = inst(PROCESSION, "p1", "ap");
        const state = board([doubler], []);
        withTemporaryDefinition(foreign as never, () => {
            expect(worthOf(state, doubler)).toBeCloseTo(-ONE_TOKEN, 6);
        });
    });

    it("a symmetric doubler (every player's tokens) nets zero", () => {
        const base = getDefinition(PROCESSION);
        const symmetric = {
            ...base,
            replacementEffects: [
                {
                    ...base.replacementEffects![0],
                    appliesTo: (event: { kind: string }) =>
                        event.kind === "token-created",
                },
            ],
        };
        const doubler = inst(PROCESSION, "p1", "ap");
        const state = board([doubler], []);
        withTemporaryDefinition(symmetric as never, () => {
            expect(worthOf(state, doubler)).toBe(0);
        });
    });

    it("the removal lens carries the worth once: removing an opposing doubler costs its controller what the reading adds", () => {
        const base = getDefinition(PROCESSION);
        const blind = {
            ...base,
            replacementEffects: [
                { ...base.replacementEffects![0], appliesTo: () => false },
            ],
        };
        const doubler = inst(PROCESSION, "p2", "ap");
        const state = board([], [doubler]);
        const read = permanentRealisedValue(state, doubler, W);
        const unread = withTemporaryDefinition(blind as never, () =>
            permanentRealisedValue(state, doubler, W)
        );
        expect(read - unread).toBeCloseTo(ONE_TOKEN, 6);
    });
});
