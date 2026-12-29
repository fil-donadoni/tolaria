// Bot visibility for Mayhem (CR 702.187), the half of `mayhem.test.ts` that
// touches bot-only modules. The graveyard cast reaches the Bot through the
// generic graveyard-cast loop (`graveyardCastMechanism` answers "mayhem"), the
// costless land play through the graveyard land loop (`getLegalActions`'s
// "play"); both sandboxes pay the mayhem cost and the spell resolves into the
// graveyard with its discard memory gone, so the line terminates.
import { describe, it, expect } from "vitest";
import { enumerateMoves } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import { applyMoveInSearch } from "../search";
import { getPlayer, type GameState } from "../state";
import { withTemporaryDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { lightningBolt } from "../../cards/sets/lea/index.cards";
import { getDefinition } from "../../cards/index";

const swamp = () => getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");

/** Lightning Bolt ({R}) with "Mayhem {B}": only mayhem is payable off a Swamp. */
const MAYHEM_INSTANT: CardDefinition = {
    ...lightningBolt(),
    id: "test-mayhem-instant",
    mayhem: { B: 1 },
};
const MAYHEM_LAND: CardDefinition = {
    id: "test-mayhem-land",
    name: "Test Mayhem Land",
    rarity: "common",
    types: ["Land"],
    staticAbilities: ["mayhem"],
};

function board(defId: string, discardedOnTurn: number | undefined): GameState {
    const owned = { controllerId: "p1", ownerId: "p1" };
    return makeState({
        turn: 2,
        players: [
            makePlayer("p1", {
                graveyard: [
                    makeInstance(defId, {
                        ...owned,
                        id: "gy",
                        zone: "graveyard",
                        ...(discardedOnTurn !== undefined
                            ? { discardedOnTurn }
                            : {}),
                    }),
                ],
                battlefield: [
                    makeInstance(swamp().id, {
                        ...owned,
                        id: "bfLand",
                        zone: "battlefield",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

const castAtOpponent = (state: GameState) =>
    enumerateMoves(state, "p1").find(
        (m) =>
            m.kind === "cast-spell" &&
            m.cardInstanceId === "gy" &&
            m.targets.some((t) => t.type === "player" && t.id === "p2")
    );

const playFromGraveyard = (state: GameState) =>
    enumerateMoves(state, "p1").find(
        (m) => m.kind === "play-land" && m.cardInstanceId === "gy"
    );

describe("Mayhem: Bot visibility (CR 702.187)", () => {
    it("enumerates the mayhem cast of a card discarded this turn", () => {
        withTemporaryDefinition(MAYHEM_INSTANT, () => {
            expect(castAtOpponent(board(MAYHEM_INSTANT.id, 2))).toBeDefined();
        });
    });

    it("enumerates nothing for a card discarded last turn, or never", () => {
        withTemporaryDefinition(MAYHEM_INSTANT, () => {
            expect(castAtOpponent(board(MAYHEM_INSTANT.id, 1))).toBeUndefined();
            expect(
                castAtOpponent(board(MAYHEM_INSTANT.id, undefined))
            ).toBeUndefined();
        });
    });

    it("the greedy sandbox pays {B}, resolves it into the graveyard, and offers no second cast", () => {
        withTemporaryDefinition(MAYHEM_INSTANT, () => {
            const state = board(MAYHEM_INSTANT.id, 2);
            const after = applyMoveForSearch(
                state,
                "p1",
                castAtOpponent(state)!
            );
            expect(getPlayer(after, "p2").life).toBe(17);
            const p1 = getPlayer(after, "p1");
            expect(p1.graveyard.map((c) => c.id)).toEqual(["gy"]);
            expect(p1.battlefield[0].isTapped).toBe(true);
            p1.battlefield[0].isTapped = false;
            expect(castAtOpponent(after)).toBeUndefined();
        });
    });

    it("the ISMCTS sandbox puts the mayhem cast on the stack with no exile rider", () => {
        withTemporaryDefinition(MAYHEM_INSTANT, () => {
            const state = board(MAYHEM_INSTANT.id, 2);
            applyMoveInSearch(state, "p1", castAtOpponent(state)!);
            const item = state.stack.find((s) => s.id === "gy")!;
            expect(item.castFromZone).toBe("graveyard");
            expect(item.exileAnyTimeLeavesStack).toBeUndefined();
            expect(item.exileOnResolve).toBeUndefined();
        });
    });

    it("enumerates the costless-mayhem land play, and the greedy sandbox makes it", () => {
        withTemporaryDefinition(MAYHEM_LAND, () => {
            expect(playFromGraveyard(board(MAYHEM_LAND.id, 1))).toBeUndefined();
            const state = board(MAYHEM_LAND.id, 2);
            const move = playFromGraveyard(state);
            expect(move).toBeDefined();
            const after = applyMoveForSearch(state, "p1", move!);
            const p1 = getPlayer(after, "p1");
            expect(p1.battlefield.some((c) => c.id === "gy")).toBe(true);
            expect(p1.landsPlayedThisTurn).toBe(1);
        });
    });
});
