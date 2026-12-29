// Bot full path for a mana ability that needs priority (issue #15134):
// enumerated Move -> `executeMove` -> the REAL `game.ts` mutations, against
// the search's own application of the same Move.
//
//   602.5e  "Activate only as an instant": only while its controller has
//           priority.
//   605.3a  A mana ability is activated whenever its controller has priority.
//
// Lion's Eye Diamond in response to its own Wheel of Fortune goes through
// `tapUntap`; the server and the search must agree on the hand, the graveyard
// and the mana. Rhystic Cave's mana is its script's: `activateManaAbility`
// asks its color, as the search's application does.

import { describe, expect, it } from "vitest";
import { activateManaAbility, tapUntap } from "@convex/game";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import type { GameState } from "@convex/gre/state";
import { cloneGameState } from "@convex/gre/clone";
import { enumerateMoves, type Move } from "@convex/gre/moves";
import { applyMoveInSearch } from "@convex/gre/search";
import { buildPositionFromSpec } from "@convex/gre/ai/blade/build";
import { findBladeScenario } from "@convex/gre/ai/blade/registry";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import type { Id } from "@convex/_generated/dataModel";
import { executeMove, type MoveMutations } from "../executor";

const GAME_ID = "game-1" as Id<"games">;
const WHEEL_LABEL =
    "fast mana: cracks Lion's Eye Diamond in response to its own Wheel of Fortune";

function position(cards?: ScenarioSpec["cards"]): GameState {
    const scenario = findBladeScenario(WHEEL_LABEL);
    if (!scenario) throw new Error("missing blade entry");
    const spec = cards ? { ...scenario.spec, cards, stack: [] } : scenario.spec;
    return buildPositionFromSpec(spec, scenario.setup, WHEEL_LABEL);
}

type Ctx = Parameters<typeof runMutation>[1];
const real =
    (handler: unknown, ctx: Ctx, calls: string[], name: string) =>
    async (args: Record<string, unknown>) => {
        calls.push(name);
        await runMutation(
            handler as Handler<Record<string, unknown>, void>,
            ctx,
            { gameId: GAME_ID, ...args }
        );
    };

/** `MoveMutations` bound to the REGISTERED handlers this flow uses; every
 *  other mutation throws. */
function serverMutations(ctx: Ctx, calls: string[]): MoveMutations {
    return new Proxy(
        {
            tapUntap: real(tapUntap, ctx, calls, "tapUntap"),
            activateManaAbility: real(
                activateManaAbility,
                ctx,
                calls,
                "activateManaAbility"
            ),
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

async function onServer(
    state: GameState,
    move: Move,
    calls: string[]
): Promise<GameState> {
    const bot = state.players[0].id;
    const stub = makeMutationCtx(bot, [gameStateSeed(state)]);
    await executeMove(move, {
        gameId: GAME_ID,
        botId: bot,
        mutations: serverMutations(stub.ctx, calls),
    });
    return stub.state();
}

function inSearch(state: GameState, move: Move): GameState {
    const next = cloneGameState(state);
    applyMoveInSearch(next, next.players[0].id, move);
    return next;
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id).sort();
const pool = (state: GameState) =>
    Object.fromEntries(
        Object.entries(state.players[0].manaPool).filter(([, n]) => n > 0)
    );

describe("a mana ability that needs priority, through the real mutations (CR 602.5e / 605.3a, issue #15134)", () => {
    it("Lion's Eye Diamond over its own Wheel of Fortune: the server and the search agree", async () => {
        const state = position();
        const move = enumerateMoves(state, state.players[0].id).find(
            (m) => m.kind === "activate-mana-ability"
        );
        expect(move).toBeDefined();
        const calls: string[] = [];
        const server = await onServer(state, move!, calls);
        const search = inSearch(state, move!);
        expect(calls).toEqual(["tapUntap"]);
        expect(server.players[0].hand).toEqual([]);
        expect(ids(server.players[0].graveyard)).toHaveLength(3);
        expect(ids(search.players[0].hand)).toEqual(
            ids(server.players[0].hand)
        );
        expect(ids(search.players[0].graveyard)).toEqual(
            ids(server.players[0].graveyard)
        );
        expect(ids(search.players[0].battlefield)).toEqual(
            ids(server.players[0].battlefield)
        );
        expect(pool(search)).toEqual(pool(server));
        expect(Object.values(pool(server))).toEqual([3]);
        expect(server.stack).toHaveLength(1);
        expect(server.priorityPlayerId).toBe(state.players[0].id);
    });

    it("Rhystic Cave: activateManaAbility taps it and asks its color, as the search does", async () => {
        const state = position([
            { name: "Rhystic Cave", owner: "me", zone: "battlefield" },
            { name: "Forest", owner: "me", zone: "battlefield" },
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Plains", owner: "opp", zone: "library", count: 10 },
        ]);
        const move = enumerateMoves(state, state.players[0].id).find(
            (m) => m.kind === "activate-mana-ability"
        );
        expect(move).toBeDefined();
        const calls: string[] = [];
        const server = await onServer(state, move!, calls);
        const search = inSearch(state, move!);
        expect(calls).toEqual(["activateManaAbility"]);
        const asked = (s: GameState) =>
            s.pendingChoices?.map((c) => [c.kind, c.playerId]);
        expect(asked(server)).toEqual([["option-pick", state.players[0].id]]);
        expect(asked(search)).toEqual(asked(server));
        const tapped = (s: GameState) =>
            s.players[0].battlefield.filter((c) => c.isTapped).map((c) => c.id);
        expect(tapped(search)).toEqual(tapped(server));
        expect(server.priorityPlayerId).toBe(search.priorityPlayerId);
    });
});
