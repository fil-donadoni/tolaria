// Full path for "When you unlock this door" (CR 709.5h), on Walk-In Closet //
// Forgotten Cellar: the registered `unlockHalf` mutation runs through its real
// `_handler` against a stub ctx; the CR 709.5e special action gives the Room
// its right door's designation, the one unlock emitter queues the event, and
// Forgotten Cellar's trigger goes on the stack. The client then reads that
// stack item off `projectPublicState` and names it with
// `getTriggeredAbilityOracleText` — the label the stack row renders — so a
// trigger the projection cannot resolve (an id swap the client never sees,
// a door the derivation never stamped) is caught on the wire, not only in
// the GRE.

import { describe, expect, it } from "vitest";
import { unlockHalf } from "@convex/game";
import { getDefinition } from "@convex/cards";
import { preloadDefinitions } from "@convex/cards/registry";
import { lockStateDefinitionId } from "@convex/cards/splitCard";
import { walkInClosetForgottenCellar } from "@convex/cards/sets/dsk/green.cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { getTriggeredAbilityOracleText } from "../card-utils";

preloadDefinitions([walkInClosetForgottenCellar()]);
const ROOM = walkInClosetForgottenCellar().id;
const FOREST = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id;
const GAME_ID = "game-1" as Id<"games">;
const CELLAR_TEXT =
    "When you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.";

type UnlockArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    side: "left" | "right";
};

/** p1 controls the Room with Walk-In Closet unlocked and five Forests, in
 *  their precombat main phase holding priority with the stack empty. */
function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(ROOM, ["left"]), {
                        id: "room",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    ...[0, 1, 2, 3, 4].map((n) =>
                        makeInstance(FOREST, {
                            id: `forest-${n}`,
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    ),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

async function unlock(side: "left" | "right"): Promise<GameState> {
    const stub = makeMutationCtx("p1", [gameStateSeed(board())]);
    await runMutation<UnlockArgs, void>(
        unlockHalf as unknown as Handler<UnlockArgs, void>,
        stub.ctx,
        { gameId: GAME_ID, playerId: "p1", cardInstanceId: "room", side }
    );
    return stub.state();
}

describe("CR 709.5h — the unlock mutation puts the door's trigger on the stack, and the client names it", () => {
    it("Forgotten Cellar's trigger is on the projected stack with its Oracle text", async () => {
        const state = await unlock("right");
        const projected = projectPublicState(state, 1, "p2");
        const items = projected.stack.filter(
            (item) => item.triggeredAbilityId !== undefined
        );
        expect(items).toHaveLength(1);
        const item = items[0]!;
        expect(
            getTriggeredAbilityOracleText(
                (item.card as { id: string }).id,
                item.triggeredAbilityId!
            )
        ).toBe(CELLAR_TEXT);
    });
});
