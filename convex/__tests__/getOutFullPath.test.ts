// Get Out, mode 2 (CR 108.3, CR 601.2c, issue #14372): "Return one or two
// target creatures and/or enchantments you own to your hand." The `owner`
// filter through the offered set, the `selectTarget` accepted set, resolution
// and the client's highlight predicate.

import { describe, expect, it } from "vitest";
import { announceCast, confirmTargets, selectTarget } from "../game";
import { getDefinition } from "../cards/index";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../gre/rules";
import { resolveTopOfStack, type GameState } from "../gre/state";
import { matchesPermanentTargetFilters } from "../../src/lib/card-utils";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GET_OUT = "5d9471c8-2db9-4ce3-a1e5-42b85134cb8e";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };

/** p1 holds Get Out. `mine` is p1's own creature, `stolen` is owned by p1 and
 *  controlled by p2, `borrowed` is owned by p2 and controlled by p1. */
function board(): GameState {
    const bear = getDefinition(BEARS).id;
    const creature = (id: string, ownerId: string, controllerId: string) =>
        makeInstance(bear, { id, ownerId, controllerId });
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(GET_OUT, {
                        id: "get-out",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    creature("mine", "p1", "p1"),
                    creature("borrowed", "p2", "p1"),
                ],
                manaPool: { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [creature("stolen", "p1", "p2")],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

async function announced() {
    const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
    await runMutation(
        announceCast as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        {
            ...BASE,
            cardInstanceId: "get-out",
            chosenModeIds: ["get-out-mode-2"],
        }
    );
    return harness;
}

type Harness = Awaited<ReturnType<typeof announced>>;

async function pick(harness: Harness, targetId: string): Promise<void> {
    await runMutation(
        selectTarget as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        { ...BASE, targetType: "permanent", targetId }
    );
}

describe("Get Out — creatures you own (CR 108.3)", () => {
    it("offers what you own, whoever controls it", () => {
        const mode = getDefinition(GET_OUT).modes![1]!;
        const offered = getLegalTargets(
            board(),
            mode.targetRequirement!,
            NO_TARGETING_SOURCE,
            "p1"
        ).map((t) => t.id);
        expect(offered.sort()).toEqual(["mine", "stolen"]);
    });

    it("refuses a borrowed creature and returns a stolen one to your hand", async () => {
        const harness = await announced();
        await expect(pick(harness, "borrowed")).rejects.toThrow(
            /permanent you own/
        );
        await pick(harness, "stolen");
        await pick(harness, "mine");
        const state = harness.state();
        resolveTopOfStack(state);
        expect(state.players[0]!.hand.map((c) => c.id).sort()).toEqual([
            "mine",
            "stolen",
        ]);
    });

    it("may stop at one target (CR 601.2c)", async () => {
        const harness = await announced();
        await pick(harness, "mine");
        await runMutation(
            confirmTargets as unknown as Handler<Record<string, unknown>, void>,
            harness.ctx,
            BASE
        );
        expect(harness.state().stack[0]!.targets).toEqual([
            { type: "permanent", id: "mine" },
        ]);
    });

    it("highlights only the owned permanents on the client", async () => {
        const state = (await announced()).state();
        const lit = state.players
            .flatMap((p) => p.battlefield)
            .filter((card) =>
                matchesPermanentTargetFilters(
                    card,
                    state.pendingTarget!,
                    state.players,
                    state.activePlayerId,
                    undefined
                )
            )
            .map((c) => c.id);
        expect(lit.sort()).toEqual(["mine", "stolen"]);
    });
});

describe("hand-written 'you own' abilities (CR 108.3)", () => {
    const offeredBy = (cardId: string) =>
        getLegalTargets(
            board(),
            getDefinition(cardId).activatedAbilities![0]!.targetRequirement!,
            NO_TARGETING_SOURCE,
            "p1"
        )
            .map((t) => t.id)
            .sort();

    it("Despotic Scepter reaches what you own; Obelisk also needs control", () => {
        expect(offeredBy("53e381a4-810e-4b75-aed3-c16cf0eb06fa")).toEqual([
            "mine",
            "stolen",
        ]);
        expect(offeredBy("1ba61ccd-4429-4f7c-b9f3-30867878d88e")).toEqual([
            "mine",
        ]);
    });
});
