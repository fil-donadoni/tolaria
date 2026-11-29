// Issue #11230 — "target creature that player or that planeswalker's
// controller controls" (Searing Blaze), the FULL PATH in one test: GRE
// announcement (`convex/game.ts`) → the group hand-off lowering
// `controlledByPriorTarget` into `controlledByPlayerId` → wire
// (`projectPublicState`) → the client's target highlight
// (`matchesPermanentTargetFilters`) → the accepted pick (`selectTarget`).
//
// The lowered filter rides `PendingTarget`; a projection that dropped it would
// ring every creature while the server refuses all but that player's
// (`.claude/rules/gre-development.md` § Frontend wiring analysis). The GRE-only
// half lives in `convex/__tests__/controlledByPriorTarget.test.ts`.
import { describe, it, expect } from "vitest";
import { matchesPermanentTargetFilters } from "../card-utils";
import type { CardInstance, PendingTarget, Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import { withTemporaryDefinitionAsync } from "@convex/cards";
import { announceCast, selectTarget } from "@convex/game";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import {
    CROSS_SLOT_BLAZE,
    crossSlotBlazeBoard,
} from "@convex/__tests__/controlledByPriorTarget.fixture";

const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };

describe("cross-slot controller target, GRE → game.ts → wire → UI (issue #11230)", () => {
    it("after the player pick, rings only that player's creatures, and the server accepts exactly those", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            const run = (handler: unknown, args: Record<string, unknown>) =>
                runMutation(
                    handler as Handler<Record<string, unknown>, void>,
                    harness.ctx,
                    { ...BASE, ...args }
                );
            await run(announceCast, { cardInstanceId: "blaze" });
            await run(selectTarget, { targetType: "player", targetId: "p2" });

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

            expect(glows("their-bear")).toBe(true);
            expect(glows("my-bear")).toBe(false);

            await expect(
                run(selectTarget, {
                    targetType: "permanent",
                    targetId: "my-bear",
                })
            ).rejects.toThrow(/announced player controls/);
            await run(selectTarget, {
                targetType: "permanent",
                targetId: "their-bear",
            });
            expect(harness.state().stack[0]?.targets).toEqual([
                { type: "player", id: "p2" },
                { type: "permanent", id: "their-bear" },
            ]);
        });
    });
});
