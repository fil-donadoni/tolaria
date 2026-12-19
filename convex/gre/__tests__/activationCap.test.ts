// The per-turn activation cap (CR 602.5 — a player can't begin to activate a
// prohibited ability; CR 602.5b — "Activate only once each turn" is such a
// restriction) has two spellings on `ActivatedAbility`: `oncePerTurn` (N = 1)
// and `maxActivationsPerTurn` (N ≥ 2). Every consumer reads them through ONE
// derived cap, `activationCap`, so the two can never disagree about which
// wins — and declaring both is refused outright.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { ActivatedAbility } from "../../cards/types";
import { activationPreconditionViolation } from "../activationPrecondition";
import { activationCap, activationCapShapeViolation } from "../activationCap";
import { enumerateMoves } from "../moves";
import type { CardInstanceState, GameState } from "../state";

const BEAR = getCardByName("Grizzly Bears").id;
const BATTLEFLIES = getCardByName("Phyrexian Battleflies").id;
const PUMP = "phyrexian-battleflies-pump";

function ability(fields: Partial<ActivatedAbility>): ActivatedAbility {
    return {
        id: "capped",
        oracleText: "{1}: Draw a card.",
        cost: { mana: { generic: 1 } },
        useStack: true,
        ...fields,
    } as ActivatedAbility;
}

/** A Grizzly Bears that carries Phyrexian Battleflies' capped pump as a
 *  GRANTED ability (the `card-abilities` origin) — the grant must keep the
 *  cap. */
function grantedPumpState(used: number): GameState {
    const bear: CardInstanceState = makeInstance(BEAR, {
        controllerId: "p1",
        ownerId: "p1",
        id: "bear",
        isSummoningSick: false,
        ...(used > 0 ? { activationsThisTurn: { [PUMP]: used } } : {}),
        grantedActivatedAbilities: [
            {
                sourceCardId: BATTLEFLIES,
                abilityId: PUMP,
                origin: "card-abilities",
                auraId: "grantor",
                seq: 1,
            },
        ],
    });
    return makeState({
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [bear],
                manaPool: { W: 0, U: 0, B: 5, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2"),
        ],
    });
}

function pumpOffered(state: GameState): boolean {
    return enumerateMoves(state, "p1").some(
        (m) => m.kind === "activate-ability" && m.abilityId === PUMP
    );
}

describe("activationCap — one reader for both cap spellings (CR 602.5)", () => {
    it("reads oncePerTurn as a cap of 1 and maxActivationsPerTurn as N", () => {
        expect(activationCap(ability({ oncePerTurn: true }))).toBe(1);
        expect(activationCap(ability({ maxActivationsPerTurn: 3 }))).toBe(3);
        expect(activationCap(ability({}))).toBeUndefined();
    });

    it("refuses an ability declaring both spellings", () => {
        expect(
            activationCapShapeViolation(
                ability({ oncePerTurn: true, maxActivationsPerTurn: 3 })
            )
        ).not.toBeNull();
    });

    it("refuses a numeric cap below 2 — a cap of 1 is spelled oncePerTurn", () => {
        expect(
            activationCapShapeViolation(ability({ maxActivationsPerTurn: 1 }))
        ).not.toBeNull();
        expect(
            activationCapShapeViolation(ability({ maxActivationsPerTurn: 2 }))
        ).toBeNull();
        expect(
            activationCapShapeViolation(ability({ oncePerTurn: true }))
        ).toBeNull();
    });
});

describe("the precondition authority enforces both spellings (CR 602.5)", () => {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
    });

    it("rejects the second activation of a oncePerTurn ability", () => {
        const once = ability({ oncePerTurn: true });
        const fresh = makeInstance(BEAR, { controllerId: "p1" });
        const used = makeInstance(BEAR, {
            controllerId: "p1",
            activationsThisTurn: { capped: 1 },
        });
        expect(activationPreconditionViolation(state, fresh, once)).toBeNull();
        expect(activationPreconditionViolation(state, used, once)).toBe(
            "Activate only once each turn"
        );
    });

    it("allows the second and rejects the third of a twice-each-turn ability", () => {
        const twice = ability({ maxActivationsPerTurn: 2 });
        const once = makeInstance(BEAR, {
            controllerId: "p1",
            activationsThisTurn: { capped: 1 },
        });
        const twiceUsed = makeInstance(BEAR, {
            controllerId: "p1",
            activationsThisTurn: { capped: 2 },
        });
        expect(activationPreconditionViolation(state, once, twice)).toBeNull();
        expect(activationPreconditionViolation(state, twiceUsed, twice)).toBe(
            "Activate no more than 2 times each turn"
        );
    });
});

describe("a granted capped ability keeps its cap (CR 602.5b)", () => {
    it("offers the second activation and withholds the third", () => {
        expect(pumpOffered(grantedPumpState(1))).toBe(true);
        expect(pumpOffered(grantedPumpState(2))).toBe(false);
    });
});
