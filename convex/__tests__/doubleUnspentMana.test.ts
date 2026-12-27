// "{3}, {T}: Double the amount of each type of unspent mana you have."
// (Doubling Cube). CR 701.10f — the player adds, for each type, as much mana as
// they already have; CR 605.1a — it could add mana and has no target, so it is
// a mana ability and never uses the stack.
//
// Driven through the registered `activateManaAbility` / `tapUntap` handlers on
// the compiled definition.

import { beforeAll, describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { getCardByName } from "../cards";
import { preloadDefinitions } from "../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { activateManaAbility, cancelCast, tapUntap } from "../game";
import { projectPublicState } from "../gameProjections";
import type { GameState, PlayerState } from "../gre/state";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const CUBE = getCardByName("Doubling Cube");
const FOREST = getCardByName("Forest");

beforeAll(() => {
    preloadDefinitions([CUBE, FOREST]);
});

type Args = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    abilityId?: string;
};

function board(
    pool: Partial<PlayerState>,
    cube: { isTapped?: boolean } = {}
): GameState {
    const own = (defId: string, id: string, extra = {}) =>
        makeInstance(defId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            ...extra,
        });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    own(CUBE.id, "cube", cube),
                    ...[0, 1, 2, 3, 4].map((i) =>
                        own(FOREST.id, `forest-${i}`, { isTapped: true })
                    ),
                ],
                ...pool,
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function call(handler: unknown, state: GameState, args: Partial<Args>) {
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    const run = runMutation<Args, void>(
        handler as Handler<Args, void>,
        stub.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "cube",
            ...args,
        }
    );
    return { run, state: () => stub.state() };
}

const activate = (state: GameState) =>
    call(activateManaAbility, state, {
        abilityId: CUBE.activatedAbilities![0]!.id,
    });

const pool = (state: GameState) => state.players[0]!.manaPool;

describe("double each type of unspent mana (CR 701.10f)", () => {
    it("doubles what is left once the {3} is paid, without the stack", async () => {
        const { run, state } = activate(board({ manaPool: { G: 5 } }));
        await run;
        const after = state();
        expect(pool(after).G).toBe(4);
        expect(after.stack).toHaveLength(0);
        const seen = projectPublicState(after, 1, "p2").players[0]!;
        expect(seen.battlefield.find((c) => c.id === "cube")?.isTapped).toBe(
            true
        );
    });

    it("doubles each type by its own amount, mana bearing a restriction included", async () => {
        const { run, state } = activate(
            board({
                manaPool: { G: 3, R: 0, C: 0 },
                restrictedMana: [
                    { color: "R", amount: 2, restriction: "creature-spell" },
                    { color: "C", amount: 1, restriction: "artifact-spell" },
                ],
            })
        );
        await run;
        const after = state();
        expect(pool(after)).toMatchObject({ G: 0, R: 2, C: 1 });
        // The doubled half is new mana: the restriction stays on the old.
        expect(after.players[0]!.restrictedMana).toHaveLength(2);
    });

    it("no source that made the mana can take it back afterwards (CR 106.4)", async () => {
        const { run, state } = activate(board({ manaPool: { G: 5 } }));
        await run;
        for (const id of ["cube", "forest-0", "forest-4"])
            await expect(
                call(tapUntap, state(), { cardInstanceId: id }).run
            ).rejects.toThrow();
    });

    it("cancelling the cast it was activated during untaps no source (CR 734.1)", async () => {
        const state = board({ manaPool: { G: 5 } });
        state.players[0]!.hand = [
            makeInstance(FOREST.id, {
                id: "spell",
                controllerId: "p1",
                ownerId: "p1",
            }),
        ];
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: { X: 9 },
            tappedLandIds: [0, 1, 2, 3, 4].map((i) => `forest-${i}`),
        };
        const doubled = activate(state);
        await doubled.run;
        const cancelled = call(cancelCast, doubled.state(), {});
        await cancelled.run;
        const after = cancelled.state();
        expect(after.pendingCast).toBeUndefined();
        expect(pool(after).G).toBe(4);
        expect(after.players[0]!.battlefield.every((c) => c.isTapped)).toBe(
            true
        );
    });

    it("an unpaid {3} or a tapped source activates nothing", async () => {
        await expect(
            activate(board({ manaPool: { G: 2 } })).run
        ).rejects.toThrow("Not enough mana");
        await expect(
            activate(board({ manaPool: { G: 5 } }, { isTapped: true })).run
        ).rejects.toThrow("Card already tapped");
    });
});
