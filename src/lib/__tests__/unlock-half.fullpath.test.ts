// The unlock special action end to end (CR 709.5e): the GRE predicate decides
// which halves are unlockable, the projection carries them to the controller
// alone, the `unlockHalf` mutation's body (`commitUnlockHalf`, convex/game.ts)
// pays and swaps the presented id, and the next projection shows the new lock
// state with the affordance gone.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "@convex/cards/__tests__/permanentSplitCard.fixture";
import { getCardByName } from "@convex/cards";
import { lockStateDefinitionId } from "@convex/cards/splitCard";
import { projectPublicState } from "@convex/gameProjections";
import { commitUnlockHalf } from "@convex/game";
import type { GameState } from "@convex/gre/state";
import type { CardInstance } from "~/types/game";

registerTestRoom();
const P = TEST_ROOM.id;
const ISLAND = getCardByName("Island").id;

function game(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(P, ["left"]), {
                        id: "room",
                    }),
                    ...Array.from({ length: 4 }, (_, i) =>
                        makeInstance(ISLAND, { id: `island${i}` })
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function seen(state: GameState, viewer: "p1" | "p2"): CardInstance {
    return projectPublicState(state, 1, viewer).players[0].battlefield.find(
        (c) => c.id === "room"
    ) as unknown as CardInstance;
}

describe("CR 709.5e — unlock, GRE → game.ts → projection", () => {
    it("the controller sees the locked door as unlockable; the opponent never does", () => {
        const state = game();
        expect(seen(state, "p1").unlockableHalves).toEqual(["right"]);
        expect(seen(state, "p2").unlockableHalves).toBeUndefined();
    });

    it("the mutation body unlocks the door: the projection presents the printed card and offers nothing more", () => {
        const state = game();
        commitUnlockHalf(state, "p1", "room", "right");
        const after = seen(state, "p1");
        expect((after.card as { id: string }).id).toBe(P);
        expect(after.unlockableHalves).toBeUndefined();
        expect(state.stack).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("the mutation body refuses an unlock outside the controller's turn", () => {
        const state = game();
        state.activePlayerId = "p2";
        state.priorityPlayerId = "p1";
        expect(() => commitUnlockHalf(state, "p1", "room", "right")).toThrow();
    });
});
