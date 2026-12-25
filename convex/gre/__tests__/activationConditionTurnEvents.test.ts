// CR 602.1b / 602.5 — three more facts an "Activate only if …" restriction
// reads as DATA (`ActivatedAbility.activationCondition`): "an opponent lost
// life this turn" (CR 119.3, `lifeLostThisTurn`), "its power is 3 or greater"
// (CR 208.1, `sourcePower`, through the CR 613.4 layers) and "a Bird entered
// the battlefield under your control this turn" (CR 603.6a, `enteredThisTurn`
// over a per-turn record). Each is driven through the ONE evaluator every
// consumer shares, `activationPreconditionViolation`; the entry record is
// written by the real entry funnel (`emitPermanentEntered`), kept when the
// permanent leaves, cleared at the turn boundary and kept across a save/load.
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
import {
    emitPermanentEntered,
    loseLifeEmitting,
    removePermanentTo,
    type GameState,
} from "../state";

const BEARS = getCardByName("Grizzly Bears").id;
const REFUSED = "Ability cannot be activated right now";

const OPPONENT_LOST_LIFE: ActivationCondition = {
    left: { lifeLostThisTurn: { of: "opponent" } },
    op: "ge",
    right: 1,
};

const POWER_THREE: ActivationCondition = {
    left: { sourcePower: true },
    op: "ge",
    right: 3,
};

const entered = (
    filter: { type?: "Creature" | "Artifact"; subtype?: string[] },
    count = 1
): ActivationCondition => ({
    left: { enteredThisTurn: { of: "controller", filter } },
    op: "ge",
    right: count,
});

const BIRD_OR_RAT = entered({ subtype: ["Bird", "Rat"] });

/** p1 controls the ability's source, a 2/2 creature; p2 controls nothing. */
function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "source",
                        controllerId: "p1",
                        ownerId: "p1",
                        isSummoningSick: false,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

/** Put a creature of one subtype onto `seat`'s battlefield, through the
 *  engine's entry funnel. */
function enter(state: GameState, id: string, subtype: string, seat = 0): void {
    const player = state.players[seat];
    const card = makeInstance(BEARS, {
        id,
        subtypes: [subtype],
        controllerId: player.id,
        ownerId: player.id,
    });
    player.battlefield.push(card);
    emitPermanentEntered(state, card);
}

function violation(state: GameState, condition: ActivationCondition) {
    const source = state.players[0].battlefield.find((c) => c.id === "source")!;
    return activationPreconditionViolation(state, source, {
        id: "gated",
        useStack: true,
        activationCondition: condition,
    });
}

describe("lifeLostThisTurn — activation condition (CR 119.3)", () => {
    it("refuses before an opponent loses life and accepts after", () => {
        const state = board();
        expect(violation(state, OPPONENT_LOST_LIFE)).toBe(REFUSED);
        loseLifeEmitting(state, "p2", 1);
        expect(violation(state, OPPONENT_LOST_LIFE)).toBeNull();
    });

    it("your own life loss is not an opponent's (CR 109.5)", () => {
        const state = board();
        loseLifeEmitting(state, "p1", 3);
        expect(violation(state, OPPONENT_LOST_LIFE)).toBe(REFUSED);
    });
});

describe("sourcePower — activation condition (CR 208.1, CR 613.4)", () => {
    const source = (state: GameState) => state.players[0].battlefield[0];

    it("refuses a 2/2 and accepts it at power 3 through a +1/+1 counter", () => {
        const state = board();
        expect(violation(state, POWER_THREE)).toBe(REFUSED);
        source(state).counters = { "+1/+1": 1 };
        expect(violation(state, POWER_THREE)).toBeNull();
    });

    it("a source that is no longer a creature has no power (CR 208.3)", () => {
        const state = board();
        source(state).power = 3;
        expect(violation(state, POWER_THREE)).toBeNull();
        source(state).types = ["Artifact"];
        expect(violation(state, POWER_THREE)).toBe(REFUSED);
    });
});

describe("enteredThisTurn — activation condition (CR 603.6a)", () => {
    it("refuses before a listed subtype enters and accepts after", () => {
        const state = board();
        expect(violation(state, BIRD_OR_RAT)).toBe(REFUSED);
        enter(state, "otter", "Otter");
        expect(violation(state, BIRD_OR_RAT)).toBe(REFUSED);
        enter(state, "rat", "Rat");
        expect(violation(state, BIRD_OR_RAT)).toBeNull();
    });

    it("still holds once the permanent has left the battlefield", () => {
        const state = board();
        enter(state, "bird", "Bird");
        removePermanentTo(state, "bird", "graveyard", "destroy");
        expect(violation(state, BIRD_OR_RAT)).toBeNull();
    });

    it("an entry under the opponent's control is not yours (CR 109.5)", () => {
        const state = board();
        enter(state, "bird", "Bird", 1);
        expect(violation(state, BIRD_OR_RAT)).toBe(REFUSED);
    });

    it("counts every entry, two of one type line included", () => {
        const state = board();
        const two = entered({ type: "Creature" }, 2);
        enter(state, "bird-1", "Bird");
        expect(violation(state, two)).toBe(REFUSED);
        enter(state, "bird-2", "Bird");
        expect(violation(state, two)).toBeNull();
        expect(violation(state, entered({ type: "Artifact" }))).toBe(REFUSED);
    });

    it("leaves the same record whichever permanent entered first", () => {
        const rows = (order: readonly string[]) => {
            const state = board();
            for (const subtype of order) enter(state, subtype, subtype);
            return state.players[0].enteredUnderControlThisTurn;
        };
        expect(rows(["Rat", "Bird", "Otter"])).toEqual(
            rows(["Otter", "Rat", "Bird"])
        );
    });

    it("keeps one row per type line, with its count, across a save/load", () => {
        const state = board();
        enter(state, "bird-1", "Bird");
        enter(state, "bird-2", "Bird");
        enter(state, "rat", "Rat");
        const rows = [
            { types: ["Creature"], subtypes: ["Bird"], count: 2 },
            { types: ["Creature"], subtypes: ["Rat"], count: 1 },
        ];
        expect(state.players[0].enteredUnderControlThisTurn).toEqual(rows);
        const reloaded = expandState(compactState(state));
        expect(reloaded.players[0].enteredUnderControlThisTurn).toEqual(rows);
        expect(violation(reloaded, BIRD_OR_RAT)).toBeNull();
    });

    it("ends at the turn boundary", () => {
        const state = board();
        enter(state, "bird", "Bird");
        state.phase = "END_STEP";
        advancePhase(state);
        expect(state.players[0].enteredUnderControlThisTurn).toBeUndefined();
    });
});

describe("activationConditionErrors — the turn-event operands", () => {
    const errorsOf = (left: unknown) =>
        activationConditionErrors({ left, op: "ge", right: 1 });

    it("accepts the three operands", () => {
        for (const condition of [OPPONENT_LOST_LIFE, POWER_THREE, BIRD_OR_RAT])
            expect(activationConditionErrors(condition)).toEqual([]);
    });

    it("reads an entry tally only as a lower bound: it never closes again", () => {
        const left = { enteredThisTurn: { of: "controller" } };
        const errors = (condition: unknown) =>
            activationConditionErrors(condition).length;
        expect(errors({ left, op: "gt", right: 0 })).toBe(0);
        expect(errors({ left, op: "le", right: 0 })).toBe(1);
        expect(errors({ left, op: "eq", right: 1 })).toBe(1);
        expect(errors({ left: 1, op: "ge", right: left })).toBe(1);
    });

    it("refuses an unknown scope, a filter the operand has no reading for, and a false flag", () => {
        expect(errorsOf({ lifeLostThisTurn: { of: "each" } })).toHaveLength(1);
        expect(
            errorsOf({
                lifeLostThisTurn: { of: "opponent", filter: { type: "Land" } },
            })
        ).toHaveLength(1);
        expect(errorsOf({ sourcePower: false })).toHaveLength(1);
        expect(
            errorsOf({
                enteredThisTurn: { of: "controller", filter: { color: "G" } },
            })
        ).toHaveLength(1);
        expect(
            errorsOf({
                enteredThisTurn: { of: "controller", filter: { type: "Bird" } },
            })
        ).toHaveLength(1);
    });
});
