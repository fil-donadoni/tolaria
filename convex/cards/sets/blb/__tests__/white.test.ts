// BLB — white cards (ADR 0043 colour split).
//
// Intrepid Rabbit is the catalogue's first Offspring card (CR 702.175, issue
// #2079). The KEYWORD's own proof is `cards/abilities/__tests__/offspring.test.ts`,
// driven on an offspring-only probe so its P/T claims measure one mechanic; what
// this file owes is the shipped card end to end, with its SECOND Oracle line in
// play — the composition, which is exactly what no per-mechanic test sees.
import { describe, it, expect } from "vitest";
import { finalizeTargetSelection } from "../../../../game";
import {
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../../../gre/state";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../../__tests__/setup.helper";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { getDefinition, preloadDefinitions } from "../../../registry";
import { bezaTheBoundingSpring } from "../white.cards";

// ADR 0046 — the subject is resolved through the REGISTRY seam, never by
// importing the module's export: a test that reads the definition object
// directly is blind to every transformation the registry applies on the way
// out (`scripts/__tests__/card-test-seam-boundary.test.ts`).
const intrepidRabbit = getDefinition("4d70b99d-c8bf-4a56-8957-cf587fe60b81");
// A new hand-written card is not in the clean-tree catalogue (ADR 0157).
preloadDefinitions([bezaTheBoundingSpring()]);
const beza = getDefinition("fc310a26-b6a0-4e42-98ab-bdfd7b06cb63");

const RABBIT_ID = "rab1";

/** Casts Intrepid Rabbit through the real commit path, paying its offspring
 *  cost or not, resolves the creature spell and drains its ETB triggers. */
function playRabbit(payOffspring: boolean): GameState {
    const card = makeInstance(intrepidRabbit.id, {
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
        id: RABBIT_ID,
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [card],
                // CR 601.2f — {2}{W} printed, plus {1} for the offspring cost.
                manaPool: {
                    W: 1,
                    U: 0,
                    B: 0,
                    R: 0,
                    G: 0,
                    C: payOffspring ? 3 : 2,
                },
            }),
            makePlayer("p2"),
        ],
    });
    finalizeTargetSelection(
        state,
        {
            playerId: "p1",
            cardInstanceId: RABBIT_ID,
            targetType: "any",
            count: 0,
            selected: [],
            ...(payOffspring ? { kickerPayments: { offspring: 1 } } : {}),
        },
        "p1"
    );
    resolveTopOfStack(state);
    let guard = 0;
    while (guard++ < 32) {
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        if (state.stack.length === 0) break;
        resolveTopOfStack(state);
    }
    expect(guard, "trigger drain did not terminate").toBeLessThan(32);
    return state;
}

const battlefield = (state: GameState): CardInstanceState[] =>
    getPlayer(state, "p1").battlefield;

describe("Intrepid Rabbit (CR 702.175 / 603.2)", () => {
    it("with the offspring cost paid, arrives beside a 1/1 token copy of itself", () => {
        const state = playRabbit(true);
        const tokens = battlefield(state).filter((c) => c.isToken === true);
        expect(tokens, "no offspring token").toHaveLength(1);
        // CR 707.2 — the token presents the Rabbit's own definition, so it
        // carries the name, types, subtypes and rules text with it.
        expect(tokens[0]!.card.id).toBe(intrepidRabbit.id);
        expect(tokens[0]!.subtypes).toEqual(["Rabbit", "Soldier"]);
        // CR 707.2's "except it's 1/1".
        expect(getEffectivePower(state, tokens[0]!)).toBe(1);
        expect(getEffectiveToughness(state, tokens[0]!)).toBe(1);
    });

    it("its own ETB pump is a SEPARATE Oracle line and resolves alongside (CR 603.2)", () => {
        // Two Oracle lines, two `TriggeredAbility` entries, both firing off one
        // PERMANENT_ENTERED event; CR 603.3b's two-part process has their one
        // controller put them on the stack in an order of their own choosing.
        // The pump announces its target when it is put on the stack (CR 603.3d),
        // at which moment the Rabbit is the only creature its controller
        // controls — the token does not exist yet — so it targets the Rabbit.
        const state = playRabbit(true);
        const original = battlefield(state).find((c) => c.id === RABBIT_ID)!;
        expect(getEffectivePower(state, original)).toBe(3 + 1);
        expect(getEffectiveToughness(state, original)).toBe(2 + 1);
        // The pump is a CR 613 layer-7c effect on ONE permanent, so the token
        // it did not target keeps the copy's printed 1/1.
        const token = battlefield(state).find((c) => c.isToken === true)!;
        expect(getEffectivePower(state, token)).toBe(1);
    });

    it("with the offspring cost declined, only the Rabbit arrives", () => {
        const state = playRabbit(false);
        expect(
            battlefield(state).filter((c) => c.isToken === true),
            "a declined offspring cost still made a token"
        ).toHaveLength(0);
        const original = battlefield(state).find((c) => c.id === RABBIT_ID)!;
        expect(original.unkickedCostPayments).toBeUndefined();
        // The second line is unconditional — it fires either way.
        expect(getEffectivePower(state, original)).toBe(3 + 1);
    });
});

// Beza, the Bounding Spring — four independent comparisons with an opponent,
// each read when ITS sentence is performed (CR 608.2c). `lifeTotal` is the
// value member the life sentence needed (CR 119.1).
interface BezaBoard {
    readonly oppLands?: number;
    readonly oppCreatures?: number;
    readonly oppHand?: number;
    readonly oppLife?: number;
    readonly myLands?: number;
    readonly myCreatures?: number;
    readonly myHand?: number;
}

/** A filler permanent/card built off Beza's own definition: only its zone,
 *  types and owner matter to the comparisons. */
function filler(
    id: string,
    owner: "p1" | "p2",
    zone: CardInstanceState["zone"],
    types: CardInstanceState["types"]
): CardInstanceState {
    return makeInstance(beza.id, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone,
        types,
        isSummoningSick: false,
    });
}

const many = (
    n: number | undefined,
    make: (i: number) => CardInstanceState
): CardInstanceState[] => Array.from({ length: n ?? 0 }, (_, i) => make(i));

/** Casts Beza through the real commit path with `board` around it, resolves
 *  the spell and drains the ETB trigger. */
function castBeza(board: BezaBoard): GameState {
    const card = makeInstance(beza.id, {
        id: "beza1",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    card,
                    ...many(board.myHand, (i) =>
                        filler(`my-hand-${i}`, "p1", "hand", ["Land"])
                    ),
                ],
                library: [filler("my-top", "p1", "library", ["Land"])],
                battlefield: [
                    ...many(board.myLands, (i) =>
                        filler(`my-land-${i}`, "p1", "battlefield", ["Land"])
                    ),
                    ...many(board.myCreatures, (i) =>
                        filler(`my-cr-${i}`, "p1", "battlefield", ["Creature"])
                    ),
                ],
                manaPool: { W: 2, U: 0, B: 0, R: 0, G: 0, C: 2 },
            }),
            makePlayer("p2", {
                life: board.oppLife ?? 20,
                hand: many(board.oppHand, (i) =>
                    filler(`opp-hand-${i}`, "p2", "hand", ["Land"])
                ),
                battlefield: [
                    ...many(board.oppLands, (i) =>
                        filler(`opp-land-${i}`, "p2", "battlefield", ["Land"])
                    ),
                    ...many(board.oppCreatures, (i) =>
                        filler(`opp-cr-${i}`, "p2", "battlefield", ["Creature"])
                    ),
                ],
            }),
        ],
    });
    finalizeTargetSelection(
        state,
        {
            playerId: "p1",
            cardInstanceId: "beza1",
            targetType: "any",
            count: 0,
            selected: [],
        },
        "p1"
    );
    resolveTopOfStack(state);
    let guard = 0;
    while (guard++ < 32) {
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        if (state.stack.length === 0) break;
        resolveTopOfStack(state);
    }
    expect(guard, "trigger drain did not terminate").toBeLessThan(32);
    return state;
}

const tokensNamed = (state: GameState, name: string): CardInstanceState[] =>
    getPlayer(state, "p1").battlefield.filter(
        (c) => c.isToken === true && c.subtypes.includes(name)
    );

// Beza herself is a creature her controller controls when the trigger resolves,
// so "more creatures" needs the opponent to hold two.
describe("Beza, the Bounding Spring (CR 608.2c / 109.5 / 119.1)", () => {
    it("with an opponent ahead on every count, makes a Treasure, gains 4, makes two Fish and draws", () => {
        const state = castBeza({
            oppLands: 2,
            oppCreatures: 2,
            oppHand: 3,
            oppLife: 21,
        });
        const me = getPlayer(state, "p1");
        expect(tokensNamed(state, "Treasure")).toHaveLength(1);
        expect(me.life).toBe(24);
        expect(tokensNamed(state, "Fish")).toHaveLength(2);
        // The cast spell left the hand; the one draw is the library's top card.
        expect(me.hand.map((c) => c.id)).toEqual(["my-top"]);
    });

    it("with the opponent behind or level on every count, does nothing", () => {
        const state = castBeza({
            oppLands: 1,
            myLands: 1,
            oppCreatures: 1,
            myCreatures: 2,
            oppHand: 1,
            myHand: 1,
            oppLife: 20,
        });
        const me = getPlayer(state, "p1");
        expect(tokensNamed(state, "Treasure")).toHaveLength(0);
        expect(tokensNamed(state, "Fish")).toHaveLength(0);
        expect(me.life).toBe(20);
        expect(me.hand).toHaveLength(1);
    });

    it("each sentence reads only its own comparison: lands alone give only the Treasure", () => {
        const state = castBeza({ oppLands: 1 });
        expect(tokensNamed(state, "Treasure")).toHaveLength(1);
        expect(tokensNamed(state, "Fish")).toHaveLength(0);
        expect(getPlayer(state, "p1").life).toBe(20);
        expect(getPlayer(state, "p1").hand).toHaveLength(0);
    });

    it("life alone gives only the 4 life, and a tie in life gives none", () => {
        expect(castBeza({ oppLife: 21 }).players[0]!.life).toBe(24);
        expect(castBeza({ oppLife: 20 }).players[0]!.life).toBe(20);
        expect(tokensNamed(castBeza({ oppLife: 21 }), "Treasure")).toHaveLength(
            0
        );
    });

    it("creatures alone give only the two Fish; hand alone gives only the card", () => {
        const fish = castBeza({ oppCreatures: 2 });
        expect(tokensNamed(fish, "Fish")).toHaveLength(2);
        expect(getPlayer(fish, "p1").hand).toHaveLength(0);
        const draw = castBeza({ oppHand: 1 });
        expect(getPlayer(draw, "p1").hand).toHaveLength(1);
        expect(tokensNamed(draw, "Fish")).toHaveLength(0);
    });
});
