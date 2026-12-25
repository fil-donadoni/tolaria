// Dragonhawk, Fate's Tempest (BLB) — the counted exile, and a delayed trigger
// at the CONTROLLER's next end step that counts the exiled cards still there.
// CR 208.1 (power bound), CR 603.7 / 603.7c (delayed trigger, objects that left
// the zone it expects them in), CR 400.7 (a card that left exile and came back
// is a new object).

import { beforeEach, describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition, registerTokenDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { dragonhawkFatesTempest } from "../red.cards";
import { validateAbilityEffectScript } from "../../../../gre/effects/validate";
import { applyMoveForSearch } from "../../../../gre/applyMove";
import { enumerateMoves } from "../../../../gre/moves";
import { fireDelayedTriggers } from "../../../../gre/phases";
import { compactState, expandState } from "../../../../gre/serialize";
import {
    moveCard,
    resolveTopOfStack,
    type GameState,
} from "../../../../gre/state";
import {
    collectTriggers,
    placeTriggersOnStack,
} from "../../../../gre/triggers";

preloadDefinitions([dragonhawkFatesTempest()]);
const hawk = getDefinition("8659789c-6a2c-439f-a348-b9b1b06c55b8");
const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
/** A free sorcery: cast, it never reaches the battlefield, so only its leaving
 *  exile can take it out of the count. */
const FREE_SORCERY = "test-dragonhawk-free-sorcery";
registerTokenDefinition({
    id: FREE_SORCERY,
    name: FREE_SORCERY,
    rarity: "common",
    manaCost: {},
    types: ["Sorcery"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
});

const mine = (defId: string, id: string, over = {}) =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", ...over });

/** p1's Dragonhawk has attacked beside a second 4-power creature and a 2/2:
 *  X = 2, over a library of a free sorcery, a Swamp and a Bears. */
function attacked(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    mine(hawk.id, "hawk"),
                    mine(bears.id, "big", { counters: { "+1/+1": 2 } }),
                    mine(bears.id, "small"),
                ],
                library: [
                    mine(FREE_SORCERY, "spell", { zone: "library" }),
                    mine(swamp.id, "swamp", { zone: "library" }),
                    mine(bears.id, "deep", { zone: "library" }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "POSTCOMBAT_MAIN",
    });
    placeTriggersOnStack(
        state,
        collectTriggers(state, [
            {
                type: "ATTACKERS_DECLARED",
                attackingPlayerId: "p1",
                attackerIds: ["hawk"],
            },
        ])
    );
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
    return state;
}

/** p1 takes the enumerated move that plays or casts `cardId` from exile. */
function playFromExile(state: GameState, cardId: string): GameState {
    const move = enumerateMoves(state, "p1").find(
        (m) => "cardInstanceId" in m && m.cardInstanceId === cardId
    );
    expect(move, `no move plays ${cardId}`).toBeDefined();
    return applyMoveForSearch(state, "p1", move!);
}

function endStepDamage(state: GameState, activePlayerId = "p1"): number {
    state.activePlayerId = activePlayerId;
    fireDelayedTriggers(state, "next-end-step");
    if (state.stack.length > 0) resolveTopOfStack(state);
    return 20 - state.players[1].life;
}

const exileIds = (s: GameState) => s.players[0].exile.map((c) => c.id).sort();

describe("Dragonhawk, Fate's Tempest", () => {
    let state: GameState;
    beforeEach(() => {
        state = attacked();
    });

    it("passes the Effect Script validator", () => {
        expect(
            validateAbilityEffectScript(
                hawk.triggeredAbilities![0]!,
                hawk.name,
                ["PERMANENT_ENTERED", "ATTACKERS_DECLARED"]
            )
        ).toEqual([]);
    });

    it("exiles one card per creature with power 4 or greater, itself included (CR 208.1)", () => {
        expect(exileIds(state)).toEqual(["spell", "swamp"]);
        expect(state.players[0].library.map((c) => c.id)).toEqual(["deep"]);
    });

    it("triggers on its own entry too, as one ability (CR 603.2)", () => {
        const entered = collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "hawk",
                controllerId: "p1",
                cardId: hawk.id,
                types: ["Creature"],
            },
        ]);
        expect(entered).toHaveLength(1);
    });

    it("deals 2 for each card still exiled, across a save (CR 603.7)", () => {
        expect(endStepDamage(expandState(compactState(state)))).toBe(4);
    });

    it("waits for its controller's end step, not the opponent's (CR 603.7)", () => {
        expect(endStepDamage(state, "p2")).toBe(0);
        expect(endStepDamage(state, "p1")).toBe(4);
    });

    it("a spell cast from exile is no longer counted (CR 603.7c)", () => {
        expect(endStepDamage(playFromExile(state, "spell"))).toBe(2);
    });

    it("a land played from exile is no longer counted (CR 603.7c)", () => {
        expect(endStepDamage(playFromExile(state, "swamp"))).toBe(2);
    });

    it("a card that left exile and came back is a new object (CR 400.7)", () => {
        moveCard(state.players[0], "spell", "exile", "hand", state);
        moveCard(state.players[0], "spell", "hand", "exile", state);
        expect(exileIds(state)).toEqual(["spell", "swamp"]);
        expect(endStepDamage(state)).toBe(2);
    });

    it("a card that leaves with the trigger already on the stack is not counted (CR 603.7c)", () => {
        fireDelayedTriggers(state, "next-end-step");
        // The resolving item is the one above: the trigger waits below it.
        state.stack.push({
            ...state.stack[0],
            id: "above",
            delayedPayload: {},
        });
        moveCard(state.players[0], "swamp", "exile", "graveyard", state);
        state.stack.pop();
        resolveTopOfStack(state);
        expect(state.players[1].life).toBe(18);
    });

    it("no card left in exile deals no damage", () => {
        for (const id of ["spell", "swamp"])
            moveCard(state.players[0], id, "exile", "graveyard", state);
        expect(endStepDamage(state)).toBe(0);
    });
});
