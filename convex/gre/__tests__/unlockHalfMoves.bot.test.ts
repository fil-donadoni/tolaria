// CR 709.5e — the unlock special action on a permanent split card (ADR 0123
// §4): the morph shape (per-permanent, the permanent's own cost, no tap plan)
// with the sorcery-window gate. Every assertion reads the Bot's enumerator,
// which shares its predicate with the mutation and the wire affordance.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "../../cards/__tests__/permanentSplitCard.fixture";
import { lockStateDefinitionId } from "../../cards/splitCard";
import type { SplitHalfSide } from "../../cards/splitCard";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves, type Move } from "../moves";
import type { CardInstanceState, GameState } from "../state";
import { applyUnlockHalf } from "../unlock";

registerTestRoom();
const P = TEST_ROOM.id;
const ISLAND = getCardByName("Island").id;
const BEARS = getCardByName("Grizzly Bears").id;

const idOf = (c: { card: unknown }): string | undefined =>
    (c.card as { id?: string }).id;

function room(
    unlocked: SplitHalfSide[],
    controllerId = "p1"
): CardInstanceState {
    return makeInstance(lockStateDefinitionId(P, unlocked), {
        id: "room",
        controllerId,
        ownerId: controllerId,
    });
}

function islands(n: number, controllerId = "p1"): CardInstanceState[] {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(ISLAND, {
            id: `island-${controllerId}-${i}`,
            controllerId,
            ownerId: controllerId,
        })
    );
}

/** p1 controls the Room with `unlocked` and `lands` Islands; the right door
 *  (Test Archive) costs {3}{U}, the left (Test Vestibule) {1}{W}. */
function position(
    unlocked: SplitHalfSide[],
    lands = 4,
    overrides: Partial<GameState> = {}
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [room(unlocked), ...islands(lands)],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bears",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        ...overrides,
    });
}

const unlockMoves = (state: GameState, playerId = "p1"): Move[] =>
    enumerateMoves(state, playerId).filter((m) => m.kind === "unlock-half");

describe("CR 709.5e — the unlock Move is enumerated in the sorcery window", () => {
    it("offers the locked door the controller can pay for, in their own main phase with the stack empty", () => {
        const state = position(["left"]);
        expect(unlockMoves(state)).toEqual([
            { kind: "unlock-half", cardInstanceId: "room", side: "right" },
        ]);
    });

    it("offers it in the POSTCOMBAT main phase too", () => {
        const state = position(["left"], 4, { phase: "POSTCOMBAT_MAIN" });
        expect(unlockMoves(state)).toHaveLength(1);
    });

    it("is absent outside a main phase", () => {
        const state = position(["left"], 4, { phase: "BEGINNING_OF_COMBAT" });
        expect(unlockMoves(state)).toEqual([]);
    });

    it("is absent while the stack is not empty", () => {
        const state = position(["left"]);
        state.stack.push({
            ...makeInstance(getCardByName("Lightning Bolt").id, {
                id: "bolt",
                controllerId: "p2",
                ownerId: "p2",
                zone: "stack",
            }),
            castById: "p2",
            targets: [],
        });
        expect(unlockMoves(state)).toEqual([]);
    });

    it("is absent on the opponent's turn, even holding priority", () => {
        const state = position(["left"], 4, {
            activePlayerId: "p2",
            priorityPlayerId: "p1",
        });
        expect(unlockMoves(state)).toEqual([]);
    });

    it("is absent when the locked door's mana cost cannot be paid", () => {
        const state = position(["left"], 3);
        expect(unlockMoves(state)).toEqual([]);
    });

    it("offers one Move per locked door when neither is unlocked", () => {
        const state = position([], 6);
        expect(
            unlockMoves(state).map((m) => (m as { side: string }).side)
        ).toEqual(["right"]);
        // {1}{W} is unpayable from Islands alone; a Plains makes it payable.
        state.players[0].battlefield.push(
            makeInstance(getCardByName("Plains").id, { id: "plains" })
        );
        expect(
            unlockMoves(state).map((m) => (m as { side: string }).side)
        ).toEqual(["left", "right"]);
    });

    it("offers nothing on a permanent with both doors unlocked", () => {
        const state = position(["left", "right"]);
        expect(idOf(state.players[0].battlefield[0])).toBe(P);
        expect(unlockMoves(state)).toEqual([]);
    });

    it("offers its controller nothing for the opponent's Room on their own turn", () => {
        const state = position([], 6);
        const theirs = state.players[0].battlefield.shift()!;
        theirs.controllerId = "p2";
        theirs.ownerId = "p2";
        state.players[1].battlefield.push(theirs);
        expect(unlockMoves(state, "p1")).toEqual([]);
    });
});

describe("CR 709.5e / 116 — taking the unlock special action", () => {
    it("swaps the presented id to the new lock state, pays the cost and keeps the stack empty and priority with the actor", () => {
        const state = position(["left"]);
        state.passCount = 1;
        applyUnlockHalf(state, "p1", "room", "right");
        const permanent = state.players[0].battlefield.find(
            (c) => c.id === "room"
        )!;
        expect(idOf(permanent)).toBe(P);
        expect(permanent.staticAbilities).toEqual(
            expect.arrayContaining(["hexproof", "indestructible"])
        );
        expect(
            state.players[0].battlefield.filter((c) => c.isTapped)
        ).toHaveLength(4);
        expect(state.stack).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p1");
        expect(state.passCount).toBe(0);
    });

    it("from `#room:` the unlocked door is the only one presented", () => {
        const state = position([], 4);
        applyUnlockHalf(state, "p1", "room", "right");
        const permanent = state.players[0].battlefield[0];
        expect(idOf(permanent)).toBe(lockStateDefinitionId(P, ["right"]));
        expect(permanent.staticAbilities).toEqual(["indestructible"]);
    });

    it("refuses an illegal unlock — the opponent's turn", () => {
        const state = position(["left"], 4, {
            activePlayerId: "p2",
            priorityPlayerId: "p1",
        });
        expect(() => applyUnlockHalf(state, "p1", "room", "right")).toThrow();
    });

    it("the search sandbox applies the same swap with no stack item", () => {
        const state = position(["left"]);
        const next = applyMoveForSearch(state, "p1", {
            kind: "unlock-half",
            cardInstanceId: "room",
            side: "right",
        });
        expect(idOf(next.players[0].battlefield[0])).toBe(P);
        expect(next.stack).toHaveLength(0);
        expect(next.priorityPlayerId).toBe("p1");
    });
});
