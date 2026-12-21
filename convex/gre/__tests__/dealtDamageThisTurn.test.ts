// "Target creature an opponent controls that was dealt damage this turn"
// (issue #13458): the `dealtDamageThisTurn` target filter reads the
// permanent's damage HISTORY this turn (`damagedBySources`), never the damage
// still marked on it — CR 120.3 lists marking as only one result of damage
// dealt to a creature, and regeneration (CR 701.19a) removes the marking, not
// the fact that the creature was dealt damage.
import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type {
    CardDefinition,
    SpellContext,
    TargetRequirement,
} from "../../cards/types";
import { applyOneTargetSelection } from "../../game";
import { advancePhase } from "../phases";
import {
    getLegalTargets,
    NO_TARGETING_SOURCE,
    pendingTargetFiltersFromRequirement,
} from "../rules";
import { compactState, expandState } from "../serialize";
import {
    buildSpellContext,
    moveCard,
    regeneratePermanent,
    removePermanentTo,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const SHOCK_ID = "test-dealt-damage-shock";
const INFECT_SHOCK_ID = "test-dealt-damage-infect-shock";

const REQUIREMENT: TargetRequirement = {
    type: "Creature",
    count: 1,
    controller: "opponent",
    dealtDamageThisTurn: true,
};

beforeAll(() => {
    const shock: CardDefinition = {
        id: SHOCK_ID,
        name: "Test Dealt Damage Shock",
        rarity: "common",
        types: ["Instant"],
    };
    const infectShock: CardDefinition = {
        id: INFECT_SHOCK_ID,
        name: "Test Dealt Damage Infect Shock",
        rarity: "common",
        types: ["Instant"],
        staticAbilities: ["infect"],
    };
    registerTokenDefinition(shock);
    registerTokenDefinition(infectShock);
});

function bear(
    id: string,
    controllerId: string,
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(grizzlyBears().id, {
        id,
        controllerId,
        ownerId: controllerId,
        ...overrides,
    });
}

/** p1 chooses; p2 controls `hit` and `fresh`, p1 controls `mine`. */
function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [bear("mine", "p1")] }),
            makePlayer("p2", {
                battlefield: [bear("hit", "p2"), bear("fresh", "p2")],
            }),
        ],
    });
}

function offeredIds(state: GameState): string[] {
    return getLegalTargets(state, REQUIREMENT, NO_TARGETING_SOURCE, "p1").map(
        (t) => t.id
    );
}

/** The source sits on the stack, where `describeDamageSource` reads its
 *  abilities (infect, CR 120.3d). */
function contextOf(state: GameState, sourceId = SHOCK_ID): SpellContext {
    const source = makeInstance(sourceId, {
        id: `${sourceId}-on-stack`,
        zone: "stack",
        controllerId: "p1",
        ownerId: "p1",
    }) as StackItem;
    state.stack = [...state.stack, source];
    return buildSpellContext(state, source);
}

function shock(state: GameState, id: string, sourceId = SHOCK_ID): void {
    contextOf(state, sourceId).dealDamage({ type: "permanent", id }, 1);
}

describe("CR 120.3 — a creature dealt damage this turn is offered (issue #13458)", () => {
    it("an undamaged creature is not offered", () => {
        expect(offeredIds(board())).toEqual([]);
    });

    it("a damaged creature an opponent controls is offered; the chooser's own is not", () => {
        const state = board();
        shock(state, "hit");
        shock(state, "mine");
        expect(offeredIds(state)).toEqual(["hit"]);
    });

    it("CR 701.19a — regeneration removes the marked damage, not the fact it was dealt", () => {
        const state = board();
        shock(state, "hit");
        const hit = state.players[1].battlefield.find((c) => c.id === "hit")!;
        regeneratePermanent(state, hit, false);
        expect(hit.damageMarked).toBeUndefined();
        expect(offeredIds(state)).toEqual(["hit"]);
    });

    it("CR 120.3d — damage dealt as -1/-1 counters (infect) was dealt all the same", () => {
        const state = board();
        state.players[1].battlefield[0].toughness = 3;
        shock(state, "hit", INFECT_SHOCK_ID);
        const hit = state.players[1].battlefield.find((c) => c.id === "hit")!;
        expect(hit.damageMarked).toBeUndefined();
        expect(offeredIds(state)).toEqual(["hit"]);
    });
});

describe("CR 400.7 — the history belongs to one object, for one turn (issue #13458)", () => {
    it("the next turn ends it", () => {
        const state = board();
        shock(state, "hit");
        const turn = state.turn;
        for (let i = 0; i < 40 && state.turn === turn; i++) advancePhase(state);
        expect(state.turn).toBe(turn + 1);
        expect(offeredIds(state)).toEqual([]);
    });

    it("a permanent that left the battlefield and came back is a new object", () => {
        const state = board();
        shock(state, "hit");
        removePermanentTo(state, "hit", "hand");
        moveCard(state.players[1], "hit", "hand", "battlefield", state);
        expect(state.players[1].battlefield.map((c) => c.id)).toContain("hit");
        expect(offeredIds(state)).toEqual([]);
    });

    it("survives the persistence round trip", () => {
        const state = board();
        shock(state, "hit");
        expect(offeredIds(expandState(compactState(state)))).toEqual(["hit"]);
    });
});

describe("offered set == accepted set (ADR 0068, issue #13458)", () => {
    function pendingBoard(): GameState {
        const state = board();
        shock(state, "hit");
        state.pendingTarget = {
            playerId: "p1",
            cardInstanceId: "src",
            targetType: "Creature",
            // Two slots, so the accepted pick stays readable instead of
            // finalizing a cast this board has no source for.
            count: 2,
            selected: [],
            ...pendingTargetFiltersFromRequirement(REQUIREMENT, undefined),
        };
        return state;
    }

    it("selectTarget refuses an undamaged creature", () => {
        expect(() =>
            applyOneTargetSelection(pendingBoard(), "p1", {
                targetType: "permanent",
                targetId: "fresh",
            })
        ).toThrow("Must target a permanent dealt damage this turn");
    });

    it("selectTarget accepts the damaged one", () => {
        const state = pendingBoard();
        applyOneTargetSelection(state, "p1", {
            targetType: "permanent",
            targetId: "hit",
        });
        expect(state.pendingTarget?.selected.map((t) => t.id)).toEqual(["hit"]);
    });
});
