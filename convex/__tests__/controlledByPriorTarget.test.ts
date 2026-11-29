// Cross-slot controller directive (CR 601.2c, CR 110.2, issue #11230):
// "deals 1 damage to target player or planeswalker and 1 damage to target
// creature that player or that planeswalker's controller controls" (Searing
// Blaze). The second group's `controlledByPriorTarget` is lowered at the group
// hand-off into the registered `controlledByPlayerId` filter, so the GRE
// offered set (`getLegalTargets`) and the `selectTarget` accepted set read one
// registry key; the resolution re-check (CR 608.2b) refuses a creature that
// changed control in response. The client highlight is the full-path test
// `src/lib/__tests__/controlled-by-prior-target.fullpath.test.ts`; the Bot's
// group enumerator is `convex/gre/__tests__/controlledByPriorTarget.bot.test.ts`.

import { describe, it, expect } from "vitest";
import { announceCast, selectTarget } from "../game";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../gre/rules";
import { withTemporaryDefinitionAsync } from "../cards";
import { controlledByPriorTargetPlayer } from "../gre/targetGroupWalk";
import { resolveTopOfStack, type GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";
import {
    CROSS_SLOT_BLAZE,
    crossSlotBlazeBoard,
} from "./controlledByPriorTarget.fixture";

const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };

type Harness = ReturnType<typeof makeMutationCtx>;

async function announce(harness: Harness): Promise<void> {
    await runMutation(
        announceCast as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        { ...BASE, cardInstanceId: "blaze" }
    );
}

async function pick(
    harness: Harness,
    targetType: "player" | "permanent",
    targetId: string
): Promise<void> {
    await runMutation(
        selectTarget as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        { ...BASE, targetType, targetId }
    );
}

const creatureGroup = CROSS_SLOT_BLAZE.additionalTargetRequirements![0];

describe("controlledByPriorTarget — target creature that player controls (CR 601.2c)", () => {
    it("lowers the announced PLAYER into the next group; selectTarget refuses another player's creature", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            await announce(harness);
            await pick(harness, "player", "p2");
            const pt = harness.state().pendingTarget!;
            expect(pt.controlledByPlayerId).toBe("p2");

            await expect(pick(harness, "permanent", "my-bear")).rejects.toThrow(
                /announced player controls/
            );
            await pick(harness, "permanent", "their-bear");
            expect(harness.state().stack[0]!.targets).toEqual([
                { type: "player", id: "p2" },
                { type: "permanent", id: "their-bear" },
            ]);
        });
    });

    it("the offered set holds only the announced player's creatures", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            await announce(harness);
            await pick(harness, "player", "p1");
            const state = harness.state();
            const offered = getLegalTargets(
                state,
                controlledByPriorTargetPlayer(
                    creatureGroup,
                    state.pendingTarget!.priorSelected!,
                    state
                ),
                NO_TARGETING_SOURCE,
                "p1"
            ).map((t) => t.id);
            expect(offered).toEqual(["my-bear"]);
        });
    });

    it("a PLANESWALKER pick names its controller", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            await announce(harness);
            await pick(harness, "permanent", "sorin");
            expect(harness.state().pendingTarget!.controlledByPlayerId).toBe(
                "p2"
            );
            await expect(pick(harness, "permanent", "my-bear")).rejects.toThrow(
                /announced player controls/
            );
        });
    });

    it("fails closed when no earlier pick names a player", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const state = crossSlotBlazeBoard();
            const group = controlledByPriorTargetPlayer(
                creatureGroup,
                [],
                state
            );
            expect(group.controlledByPlayerId).toBe("");
            expect(
                getLegalTargets(state, group, NO_TARGETING_SOURCE, "p1")
            ).toEqual([]);
        });
    });

    it("CR 608.2b — a creature that changed control in response is an illegal target at resolution", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            await announce(harness);
            await pick(harness, "player", "p2");
            await pick(harness, "permanent", "their-bear");
            const state: GameState = harness.state();
            // p1 takes the creature in response (CR 110.2: control changes,
            // ownership does not).
            const p2 = state.players[1]!;
            const bear = p2.battlefield.find((c) => c.id === "their-bear")!;
            p2.battlefield = p2.battlefield.filter((c) => c !== bear);
            bear.controllerId = "p1";
            state.players[0]!.battlefield.push(bear);

            const lifeBefore = p2.life;
            resolveTopOfStack(state);
            // The player half still resolves; the creature half skips.
            expect(state.players[1]!.life).toBe(lifeBefore - 1);
            const after = state.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === "their-bear")!;
            expect(after.damageMarked ?? 0).toBe(0);
        });
    });

    it("CR 608.2b — a creature still under that player's control takes the damage", async () => {
        await withTemporaryDefinitionAsync(CROSS_SLOT_BLAZE, async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(crossSlotBlazeBoard()),
            ]);
            await announce(harness);
            await pick(harness, "player", "p2");
            await pick(harness, "permanent", "their-bear");
            const state: GameState = harness.state();
            resolveTopOfStack(state);
            const bear = state.players[1]!.battlefield.find(
                (c) => c.id === "their-bear"
            )!;
            expect(bear.damageMarked).toBe(1);
        });
    });
});
