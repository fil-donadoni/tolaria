// Issue #13458 — "destroy target creature an opponent controls that was dealt
// damage this turn", the FULL PATH in one test: GRE announcement
// (`convex/game.ts`) → `dealtDamageThisTurn` carried on `PendingTarget` →
// wire (`projectPublicState`, which must keep both the filter and the
// permanent's `damagedBySources` history) → the client's target highlight
// (`matchesPermanentTargetFilters`) → the accepted pick (`selectTarget`).
// The GRE-only half lives in `convex/gre/__tests__/dealtDamageThisTurn.test.ts`.
import { describe, it, expect } from "vitest";
import { matchesPermanentTargetFilters } from "../card-utils";
import type { CardInstance, PendingTarget, Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import { withTemporaryDefinitionAsync } from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import { announceCast, selectTarget } from "@convex/game";
import type { Id } from "@convex/_generated/dataModel";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getDefinition } from "@convex/cards/index";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";

const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };

const FINISHER: CardDefinition = {
    id: "test-damage-history-finisher",
    rarity: "common",
    name: "Test Damage-History Finisher",
    oracleText:
        "Destroy target creature an opponent controls that was dealt damage this turn.",
    manaCost: { B: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "Creature",
        count: 1,
        controller: "opponent",
        dealtDamageThisTurn: true,
    },
    effects: [{ op: "destroy", target: { target: 0 } }],
};

function board() {
    const bear = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(FINISHER.id, {
                        id: "finisher",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 1, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bear, {
                        id: "hit-bear",
                        controllerId: "p2",
                        ownerId: "p2",
                        damageMarked: 1,
                        damagedBySources: ["some-source"],
                    }),
                    makeInstance(bear, {
                        id: "fresh-bear",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

describe("damage-history target, GRE → game.ts → wire → UI (issue #13458)", () => {
    it("rings only the damaged creature, and the server accepts exactly it", async () => {
        await withTemporaryDefinitionAsync(FINISHER, async () => {
            const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
            const run = (handler: unknown, args: Record<string, unknown>) =>
                runMutation(
                    handler as Handler<Record<string, unknown>, void>,
                    harness.ctx,
                    { ...BASE, ...args }
                );
            await run(announceCast, { cardInstanceId: "finisher" });

            const projected = projectPublicState(harness.state(), 1, "p1");
            const players = projected.players as unknown as Player[];
            const pendingTarget =
                projected.pendingTarget as unknown as PendingTarget;
            const client = (id: string) =>
                players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === id) as unknown as CardInstance;
            const glows = (id: string) =>
                matchesPermanentTargetFilters(
                    client(id),
                    pendingTarget,
                    players,
                    "p1",
                    undefined
                );

            expect(glows("hit-bear")).toBe(true);
            expect(glows("fresh-bear")).toBe(false);

            await expect(
                run(selectTarget, {
                    targetType: "permanent",
                    targetId: "fresh-bear",
                })
            ).rejects.toThrow(/dealt damage this turn/);
            await run(selectTarget, {
                targetType: "permanent",
                targetId: "hit-bear",
            });
            expect(harness.state().stack[0]?.targets).toEqual([
                { type: "permanent", id: "hit-bear" },
            ]);
        });
    });
});
