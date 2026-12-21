// CR 602.1b — the per-turn player tallies an "Activate only if …" restriction
// reads as DATA (`ActivatedAbility.activationCondition`): "three or more cards
// left your graveyard this turn" (CR 400.7, `cardsLeftGraveyardThisTurn`) and
// "you've sacrificed a Food this turn" (CR 701.21a, `sacrificedThisTurn` over
// the per-turn sacrifice record), joined by `anyOf` for "A or if B". Each
// reading is driven through the ONE evaluator every consumer shares,
// `activationPreconditionViolation`; the sacrifice record is written by the
// real departure funnel (`removePermanentTo`), cleared at the turn boundary
// and kept across a save/load.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { ActivationCondition } from "../../cards/types";
import {
    activationConditionErrors,
    activationPreconditionViolation,
} from "../activationPrecondition";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";
import { removePermanentTo, type GameState } from "../state";

const BEARS = getCardByName("Grizzly Bears").id;
const REFUSED = "Ability cannot be activated right now";

const LEFT_THREE: ActivationCondition = {
    left: { cardsLeftGraveyardThisTurn: { of: "controller" } },
    op: "ge",
    right: 3,
};

const SACRIFICED_FOOD: ActivationCondition = {
    left: {
        sacrificedThisTurn: { of: "controller", filter: { subtype: "Food" } },
    },
    op: "ge",
    right: 1,
};

const EITHER: ActivationCondition = { anyOf: [LEFT_THREE, SACRIFICED_FOOD] };

/** An artifact token of one subtype, controlled by `owner`. */
function token(id: string, subtype: string, owner: "p1" | "p2") {
    return makeInstance(BEARS, {
        id,
        types: ["Artifact"],
        subtypes: [subtype],
        isToken: true,
        controllerId: owner,
        ownerId: owner,
    });
}

/** p1 controls the ability's source, a Food and a Clue; p2 a Food. */
function board(): GameState {
    const source = makeInstance(BEARS, {
        id: "source",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    source,
                    token("food", "Food", "p1"),
                    token("clue", "Clue", "p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [token("their-food", "Food", "p2")],
            }),
        ],
    });
}

function violation(state: GameState, condition: ActivationCondition) {
    const source = state.players[0].battlefield.find((c) => c.id === "source")!;
    return activationPreconditionViolation(state, source, {
        id: "tally-draw",
        useStack: true,
        activationCondition: condition,
    });
}

describe("cardsLeftGraveyardThisTurn — activation condition (CR 400.7)", () => {
    it("refuses at two cards and accepts at three", () => {
        const state = board();
        state.players[0].leftGraveyardThisTurn = 2;
        expect(violation(state, LEFT_THREE)).toBe(REFUSED);
        state.players[0].leftGraveyardThisTurn = 3;
        expect(violation(state, LEFT_THREE)).toBeNull();
    });

    it("reads YOUR graveyard (CR 109.5), never the opponent's", () => {
        const state = board();
        state.players[1].leftGraveyardThisTurn = 5;
        expect(violation(state, LEFT_THREE)).toBe(REFUSED);
    });
});

describe("sacrificedThisTurn — activation condition (CR 701.21a)", () => {
    it("refuses before a Food is sacrificed and accepts after", () => {
        const state = board();
        expect(violation(state, SACRIFICED_FOOD)).toBe(REFUSED);
        removePermanentTo(state, "food", "graveyard", "sacrifice");
        expect(violation(state, SACRIFICED_FOOD)).toBeNull();
    });

    it("a sacrificed Clue does not match the Food filter; an unfiltered count does", () => {
        const state = board();
        removePermanentTo(state, "clue", "graveyard", "sacrifice");
        expect(violation(state, SACRIFICED_FOOD)).toBe(REFUSED);
        expect(
            violation(state, {
                left: { sacrificedThisTurn: { of: "controller" } },
                op: "ge",
                right: 1,
            })
        ).toBeNull();
    });

    it("a destroyed Food was not sacrificed", () => {
        const state = board();
        removePermanentTo(state, "food", "graveyard", "destroy");
        expect(violation(state, SACRIFICED_FOOD)).toBe(REFUSED);
    });

    it("the opponent's sacrifice is theirs, not yours (CR 109.5)", () => {
        const state = board();
        removePermanentTo(state, "their-food", "graveyard", "sacrifice");
        expect(violation(state, SACRIFICED_FOOD)).toBe(REFUSED);
        expect(
            violation(state, {
                left: {
                    sacrificedThisTurn: {
                        of: "opponent",
                        filter: { subtype: "Food" },
                    },
                },
                op: "ge",
                right: 1,
            })
        ).toBeNull();
    });

    it("records the last known types and subtypes, kept across a save/load", () => {
        const state = board();
        removePermanentTo(state, "food", "graveyard", "sacrifice");
        expect(state.players[0].sacrificedThisTurn).toEqual([
            { types: ["Artifact"], subtypes: ["Food"] },
        ]);
        const reloaded = expandState(compactState(state));
        expect(reloaded.players[0].sacrificedThisTurn).toEqual([
            { types: ["Artifact"], subtypes: ["Food"] },
        ]);
        expect(violation(reloaded, SACRIFICED_FOOD)).toBeNull();
    });

    it("ends at the turn boundary", () => {
        const state = board();
        removePermanentTo(state, "food", "graveyard", "sacrifice");
        state.phase = "END_STEP";
        advancePhase(state);
        expect(state.players[0].sacrificedThisTurn).toBeUndefined();
    });
});

describe("anyOf — 'Activate only if A or if B' (CR 602.1b)", () => {
    it("refuses when neither holds", () => {
        const state = board();
        state.players[0].leftGraveyardThisTurn = 2;
        expect(violation(state, EITHER)).toBe(REFUSED);
    });

    it("accepts on the graveyard reading alone", () => {
        const state = board();
        state.players[0].leftGraveyardThisTurn = 3;
        expect(violation(state, EITHER)).toBeNull();
    });

    it("accepts on the sacrifice reading alone", () => {
        const state = board();
        removePermanentTo(state, "food", "graveyard", "sacrifice");
        expect(violation(state, EITHER)).toBeNull();
    });
});

describe("activationConditionErrors — the tally operands and anyOf", () => {
    it("accepts both readings joined by anyOf", () => {
        expect(activationConditionErrors(EITHER)).toEqual([]);
    });

    it("refuses an anyOf of fewer than two comparisons", () => {
        expect(activationConditionErrors({ anyOf: [LEFT_THREE] })).toEqual([
            "activationCondition.anyOf must list two or more comparisons",
        ]);
    });

    it("refuses an unknown player scope and an unreadable filter key", () => {
        expect(
            activationConditionErrors({
                left: { cardsLeftGraveyardThisTurn: { of: "each" } },
                op: "ge",
                right: 3,
            })
        ).toHaveLength(1);
        expect(
            activationConditionErrors({
                left: {
                    sacrificedThisTurn: {
                        of: "controller",
                        filter: { color: "G" },
                    },
                },
                op: "ge",
                right: 1,
            })
        ).toHaveLength(1);
        expect(
            activationConditionErrors({
                left: {
                    sacrificedThisTurn: {
                        of: "controller",
                        filter: { type: "Food" },
                    },
                },
                op: "ge",
                right: 1,
            })
        ).toHaveLength(1);
    });
});
