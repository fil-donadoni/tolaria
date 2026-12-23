// The CR 733 shortcut, full path for the Bot on both seats: the enumerated
// `repeat-loop` Move → `executeMove` → the REAL `proposeShortcut` mutation;
// then the non-proposing Bot's gate (`projectPublicState` → `buildBotView` →
// `decideBotAction`), its search answer and its fallback → `executeMove` → the
// REAL `respondToShortcut` mutation. Driven, deterministic — never self-play.
//
//   733.2a  the player with priority proposes a loop; the server derives N.
//   733.2b  the other player accepts or names where they act differently.
//   733.2c  the game advances to the proposed ending point.

import { describe, expect, it } from "vitest";
import { proposeShortcut, respondToShortcut } from "@convex/game";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
    type Row,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { projectPublicState } from "@convex/gameProjections";
import type { GameState } from "@convex/gre/state";
import { enumerateMoves, type Move } from "@convex/gre/moves";
import { applyMoveForSearch } from "@convex/gre/applyMove";
import { searchWithTrace } from "@convex/gre/search";
import { proposeShortcutOnState } from "@convex/gre/shortcut";
import {
    onBattlefield,
    tokenCount,
    twinBoard,
    twinSteps,
} from "@convex/gre/__tests__/shortcutBoard.fixture";
import type { Id } from "@convex/_generated/dataModel";
import { botActionToMove, buildBotView } from "../bot-view";
import { botActionRealisation, decideBotAction } from "../brain";
import { chooseOwedChoiceAction } from "../brain";
import { executeMove, type MoveMutations } from "../executor";

const GAME_ID = "game-1" as Id<"games">;
const ME = "p1";
const OPP = "p2";

type Ctx = Parameters<typeof runMutation>[1];

/** The two shortcut mutations, registered; every other mutation throws. */
function serverMutations(ctx: Ctx, calls: string[]): MoveMutations {
    const real =
        (handler: unknown, name: string) =>
        async (args: Record<string, unknown>) => {
            calls.push(name);
            await runMutation(
                handler as Handler<Record<string, unknown>, void>,
                ctx,
                { gameId: GAME_ID, ...args }
            );
        };
    return new Proxy(
        {
            proposeShortcut: real(proposeShortcut, "proposeShortcut"),
            respondToShortcut: real(respondToShortcut, "respondToShortcut"),
        } as Record<string, unknown>,
        {
            get(target, key: string) {
                if (key in target) return target[key];
                return () => {
                    throw new Error(`unexpected mutation ${key}`);
                };
            },
        }
    ) as unknown as MoveMutations;
}

async function execute(
    rows: Row[],
    move: Move,
    seat: string,
    calls: string[]
): Promise<{ rows: Row[]; state: GameState }> {
    const stub = makeMutationCtx(seat, rows);
    await executeMove(move, {
        gameId: GAME_ID,
        botId: seat,
        mutations: serverMutations(stub.ctx, calls),
    });
    return { rows: stub.savedRows(), state: stub.state() };
}

describe("the Bot proposes a certified loop through the real mutation (CR 733.2a)", () => {
    it("executeMove(repeat-loop) → proposeShortcut queues the response the search applied", async () => {
        const state = twinBoard();
        const loop = enumerateMoves(state, ME).find(
            (m) => m.kind === "repeat-loop"
        );
        expect(loop).toBeDefined();
        const calls: string[] = [];
        const after = await execute([gameStateSeed(state)], loop!, ME, calls);
        expect(calls).toEqual(["proposeShortcut"]);
        expect(after.state.pendingChoices?.[0]).toMatchObject({
            kind: "shortcut-response",
            playerId: OPP,
            shortcut: {
                repetitions:
                    loop!.kind === "repeat-loop" ? loop!.repetitions : -1,
            },
        });
        // The one-ply reading lands on the board the accept leaves.
        expect(tokenCount(applyMoveForSearch(state, ME, loop!), ME)).toBe(
            after.state.pendingChoices![0].shortcut!.repetitions
        );
    });
});

describe("the non-proposing Bot answers the shortcut (CR 733.2b) — no freeze", () => {
    function proposed(): GameState {
        const state = twinBoard();
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        proposeShortcutOnState(state, ME, twinSteps(hostId));
        return state;
    }

    it("the gate hands the window to the search, whose answer the server takes", async () => {
        const state = proposed();
        const view = buildBotView(projectPublicState(state, 1, OPP), OPP);
        const action = decideBotAction(view);
        expect(action).toEqual({ kind: "search-choice" });
        expect(botActionRealisation(action.kind)).toBe("worker");

        const { move } = searchWithTrace(state, OPP, { iterations: 40 }, 3);
        expect(move).toEqual({ kind: "shortcut-response" });
        const calls: string[] = [];
        const after = await execute([gameStateSeed(state)], move!, OPP, calls);
        expect(calls).toEqual(["respondToShortcut"]);
        expect(after.state.pendingChoices ?? []).toHaveLength(0);
        expect(tokenCount(after.state, ME)).toBe(
            state.pendingChoices![0].shortcut!.repetitions
        );
    });

    it("the fallback, when the search yields nothing, is a legal accept", async () => {
        const state = proposed();
        const view = buildBotView(projectPublicState(state, 1, OPP), OPP);
        const fallback = chooseOwedChoiceAction(view.owedChoice!);
        expect(fallback).toEqual({ kind: "shortcut-accept" });
        expect(botActionRealisation(fallback.kind)).toBe("executor");
        const move = botActionToMove(
            fallback,
            projectPublicState(state, 1, OPP),
            OPP
        );
        expect(move).toEqual({ kind: "shortcut-response" });
        const calls: string[] = [];
        const after = await execute([gameStateSeed(state)], move!, OPP, calls);
        expect(calls).toEqual(["respondToShortcut"]);
        expect(after.state.pendingChoices ?? []).toHaveLength(0);
    });
});
