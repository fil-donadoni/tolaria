// CR 602.1b — an "Activate only if …" restriction on a MANA ability, carried
// as DATA (`ActivatedAbility.activationCondition`) rather than a `canActivate`
// closure: "Activate only if this land entered this turn or if you control a
// basic land." Two operands the restriction reads — the source's own entry
// stamp (CR 400.7, `sourceEnteredThisTurn`) and a battlefield count filtered
// by the Basic supertype (CR 205.4c) — and the mana-tap sites that must honour
// the gate (CR 605.1a): the option list every payment path reads and the
// mana-ability lookup the tap mutations read.
import { describe, expect, it } from "vitest";
import { makeInstance, makeState } from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    ActivatedAbility,
    ActivationCondition,
    CardDefinition,
} from "../../cards/types";
import {
    activationConditionErrors,
    activationConditionHolds,
} from "../activationPrecondition";
import {
    getActivatedManaAbility,
    getManaTapOptionsDetailed,
    manaGateBattlefields,
    manaGateStateView,
} from "../constants";
import { validateAbilityEffectScript } from "../effects/validate";
import type { CardInstanceState, GameState } from "../state";

const PLAINS = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed").id;
const TURN = 5;

const ENTERED: ActivationCondition = {
    left: { sourceEnteredThisTurn: true },
    op: "ge",
    right: 1,
};

const CONTROLS_BASIC: ActivationCondition = {
    left: {
        count: {
            zone: "battlefield",
            controller: "controller",
            filter: { type: ["Land"], supertype: "Basic" },
        },
    },
    op: "ge",
    right: 1,
};

const EITHER: ActivationCondition = { anyOf: [ENTERED, CONTROLS_BASIC] };

/** A land whose only mana ability is gated by `EITHER`. */
const GATED_LAND_ID = "test-gated-mana-land";
const gatedAbility: ActivatedAbility = {
    id: "gated-mana",
    oracleText:
        "{T}: Add {W} or {U}. Activate only if this land entered this turn or if you control a basic land.",
    cost: { tap: true },
    useStack: false,
    manaChoices: [{ W: 1 }, { U: 1 }],
    activationCondition: EITHER,
};
const gatedLand: CardDefinition = {
    id: GATED_LAND_ID,
    name: "Gated Test Land",
    rarity: "common",
    manaCost: {},
    types: ["Land"],
    oracleText: gatedAbility.oracleText,
    activatedAbilities: [gatedAbility],
};

function board(
    entered: number | undefined,
    second: "plains" | "nonbasic" | "none"
): { state: GameState; land: CardInstanceState } {
    const land = makeInstance(GATED_LAND_ID, {
        id: "gated",
        controllerId: "p1",
        ...(entered !== undefined ? { enteredOnTurn: entered } : {}),
    });
    const state = makeState();
    state.turn = TURN;
    const others =
        second === "plains"
            ? [makeInstance(PLAINS, { id: "plains", controllerId: "p1" })]
            : second === "nonbasic"
              ? [
                    makeInstance(GATED_LAND_ID, {
                        id: "other",
                        controllerId: "p1",
                        enteredOnTurn: TURN - 2,
                    }),
                ]
              : [];
    state.players[0].battlefield = [land, ...others];
    return { state, land };
}

function holds(
    condition: ActivationCondition,
    entered: number | undefined,
    second: "plains" | "nonbasic" | "none"
): boolean {
    return withTemporaryDefinition(gatedLand, () => {
        const { state, land } = board(entered, second);
        return activationConditionHolds(
            manaGateStateView(state),
            land as never,
            condition
        );
    });
}

describe("sourceEnteredThisTurn operand (CR 400.7)", () => {
    it("holds on the turn the source entered", () => {
        expect(holds(ENTERED, TURN, "none")).toBe(true);
    });
    it("does not hold for a source that entered on an earlier turn", () => {
        expect(holds(ENTERED, TURN - 1, "none")).toBe(false);
    });
    it("fails closed on a source with no entry stamp", () => {
        expect(holds(ENTERED, undefined, "none")).toBe(false);
    });
    it("is accepted by the activation-time grammar, as the literal true only", () => {
        expect(activationConditionErrors(ENTERED)).toEqual([]);
        expect(
            activationConditionErrors({
                left: { sourceEnteredThisTurn: false },
                op: "ge",
                right: 1,
            }).length
        ).toBeGreaterThan(0);
    });
});

describe("a battlefield count filtered by supertype (CR 205.4c)", () => {
    it("counts a basic land", () => {
        expect(holds(CONTROLS_BASIC, TURN - 1, "plains")).toBe(true);
    });
    it("does not count a nonbasic land", () => {
        expect(holds(CONTROLS_BASIC, TURN - 1, "nonbasic")).toBe(false);
    });
    it("accepts a literal supertype and refuses any other word", () => {
        expect(activationConditionErrors(CONTROLS_BASIC)).toEqual([]);
        expect(
            activationConditionErrors({
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { supertype: "Grizzly" },
                    },
                },
                op: "ge",
                right: 1,
            }).length
        ).toBeGreaterThan(0);
    });
});

describe("a mana ability's activationCondition at the mana-tap sites (CR 605.1a)", () => {
    function produced(entered: number | undefined, second: "plains" | "none") {
        return withTemporaryDefinition(gatedLand, () => {
            const { state, land } = board(entered, second);
            return {
                options: getManaTapOptionsDetailed(
                    land,
                    "p1",
                    manaGateBattlefields(state)
                ).flatMap((o) => Object.keys(o.mana)),
                ability:
                    getActivatedManaAbility(land, manaGateStateView(state))
                        ?.id ?? null,
            };
        });
    }

    it("offers the gated colours while the condition holds", () => {
        expect(produced(TURN, "none")).toEqual({
            options: ["W", "U"],
            ability: "gated-mana",
        });
        expect(produced(TURN - 1, "plains")).toEqual({
            options: ["W", "U"],
            ability: "gated-mana",
        });
    });

    it("drops the gated ability while it does not", () => {
        expect(produced(TURN - 1, "none")).toEqual({
            options: [],
            ability: null,
        });
    });

    it("is a valid declaration on a mana ability", () => {
        expect(validateAbilityEffectScript(gatedAbility, "Gated")).toEqual([]);
    });
});
