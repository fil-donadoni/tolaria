// Issue #14048 — "two target creatures controlled by different players" (Run
// Away Together), the FULL PATH in one test: GRE announcement
// (`convex/game.ts`) → the pending target carrying `differentControllers` →
// wire (`projectPublicState`) → the client's highlight
// (`matchesPermanentTargetFilters`) → the accepted pick (`selectTarget`)
// → the resolution.
import { describe, it, expect } from "vitest";
import { matchesPermanentTargetFilters } from "../card-utils";
import type { CardInstance, PendingTarget, Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import { withTemporaryDefinitionAsync } from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { announceCast, selectTarget } from "@convex/game";
import { resolveTopOfStack } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { getCardByName } from "@convex/cards";

const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };

const PAIR_BOUNCE: CardDefinition = {
    id: "test-pair-bounce",
    rarity: "common",
    name: "Test Pair Bounce",
    oracleText:
        "Choose two target creatures controlled by different players. Return those creatures to their owners' hands.",
    manaCost: { U: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "Creature",
        count: 2,
        differentControllers: true,
    },
    effects: [
        { op: "moveZone", target: { target: 0 }, to: "hand" },
        { op: "moveZone", target: { target: 1 }, to: "hand" },
    ],
};

function board(theirs: string[]) {
    const bear = (id: string, controllerId: string) =>
        makeInstance(getCardByName("Grizzly Bears").id, {
            id,
            controllerId,
            ownerId: controllerId,
        });
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PAIR_BOUNCE.id, {
                        id: "spell",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [bear("mine-a", "p1"), bear("mine-b", "p1")],
                manaPool: { W: 0, U: 1, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: theirs.map((id) => bear(id, "p2")),
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

describe("two targets controlled by different players, GRE → game.ts → wire → UI (CR 601.2c)", () => {
    it("after the first pick only the other player's creatures ring, and the server accepts exactly those", async () => {
        await withTemporaryDefinitionAsync(PAIR_BOUNCE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(board(["theirs"])),
            ]);
            const run = (handler: unknown, args: Record<string, unknown>) =>
                runMutation(
                    handler as Handler<Record<string, unknown>, void>,
                    harness.ctx,
                    { ...BASE, ...args }
                );
            const glows = (id: string) => {
                const projected = projectPublicState(harness.state(), 1, "p1");
                const players = projected.players as unknown as Player[];
                return matchesPermanentTargetFilters(
                    players
                        .flatMap((p) => p.battlefield)
                        .find((c) => c.id === id) as unknown as CardInstance,
                    projected.pendingTarget as unknown as PendingTarget,
                    players,
                    "p1",
                    undefined
                );
            };
            const pick = (targetId: string) =>
                run(selectTarget, { targetType: "permanent", targetId });

            await run(announceCast, { cardInstanceId: "spell" });
            expect([glows("mine-a"), glows("mine-b"), glows("theirs")]).toEqual(
                [true, true, true]
            );
            await pick("mine-a");
            expect([glows("mine-b"), glows("theirs")]).toEqual([false, true]);
            await expect(pick("mine-b")).rejects.toThrow(/different player/);
            await pick("theirs");

            const state = harness.state();
            expect(state.stack[0]?.targets).toEqual([
                { type: "permanent", id: "mine-a" },
                { type: "permanent", id: "theirs" },
            ]);
            resolveTopOfStack(state);
            expect(state.players[0]!.hand.map((c) => c.id)).toEqual(["mine-a"]);
            expect(state.players[1]!.hand.map((c) => c.id)).toEqual(["theirs"]);
        });
    });

    it("cannot be cast when one player controls every creature", async () => {
        await withTemporaryDefinitionAsync(PAIR_BOUNCE, async () => {
            const harness = makeMutationCtx("p1", [gameStateSeed(board([]))]);
            await expect(
                runMutation(
                    announceCast as unknown as Handler<
                        Record<string, unknown>,
                        void
                    >,
                    harness.ctx,
                    { ...BASE, cardInstanceId: "spell" }
                )
            ).rejects.toThrow(/Illegal action "cast"/);
        });
    });
});
