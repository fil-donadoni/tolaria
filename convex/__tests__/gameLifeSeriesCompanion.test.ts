// The end-of-game life series lives in its own companion row
// (`gameLifeSeries`, `docs/research/end-of-game-data-io-2026-12-04.md`):
// written only on a save that changed it, skipped by `getPublicState` through
// the writer's projection proof until the game is over, and deleted with the
// rest of the position. Driven through the real seam — `saveGameState`,
// `getLatestGameState`, the registered `getPublicState` handler and
// `deleteGameStateRows` over the shared stub ctx — because a READ SET and a
// WRITE SET are what is under test.
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { makePlayer } from "../cards/__tests__/setup.helper";
import { getPublicState } from "../game";
import { deleteGameStateRows } from "../gameStateRows";
import { getLatestGameState, saveGameState } from "../gameStateStore";
import type { GameState } from "../gre/state";
import {
    makeMutationCtx,
    runMutation,
    type MutationStub,
    type Row,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const P1 = "k17d2x0m3c9v8b7n6m5a4s3d2f1g0h9j8k7";
const P2 = "k17d2x0m3c9v8b7n6m5a4s3d2f1g0h9jbot";

function gameRow(): Row {
    return {
        _id: GAME_ID,
        __table: "games",
        name: "Game",
        status: "playing",
        solo: false,
        vsAi: false,
        players: [{ id: P1 }, { id: P2 }],
        createdAt: 0,
        updatedAt: 0,
    };
}

/** A running game three turns in, with a life series and counts. */
function runningGame(): GameState {
    const p1 = makePlayer(P1, { life: 17 });
    const p2 = makePlayer(P2, { life: 12 });
    p1.gameCounts = {
        cardsDrawn: 2,
        landsPlayed: 3,
        damageDealt: 8,
        lifeGained: 0,
        creaturesLost: 1,
    };
    return {
        players: [p1, p2],
        stack: [],
        turn: 4,
        activePlayerId: P2,
        priorityPlayerId: P2,
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 7,
        rngCounter: 0,
        lifeSeries: [20, 20, 20, 17, 17, 14, 17, 12],
    };
}

async function savedGame(state: GameState): Promise<MutationStub> {
    const stub = makeMutationCtx("u1", [gameRow()]);
    await saveGameState(stub.ctx, GAME_ID, 0, state, null);
    return stub;
}

function writtenTables(stub: MutationStub): string[] {
    return [
        ...new Set(stub.writes.map((w) => stub.doc(w.id).__table as string)),
    ].sort();
}

function gameStatesRow(stub: MutationStub): Row {
    const rows = stub.table("gameStates");
    expect(rows).toHaveLength(1);
    return rows[0];
}

type View = {
    lifeSeries?: number[];
    players: { gameCounts?: unknown }[];
};

async function publicView(stub: MutationStub, viewer: string): Promise<View> {
    return (await runMutation(getPublicState, stub.ctx, {
        gameId: GAME_ID,
        playerId: viewer,
    })) as View;
}

describe("the life series companion row", () => {
    it("is written at the first save, off the hot row, and loads back", async () => {
        const state = runningGame();
        const stub = await savedGame(state);
        const rows = stub.table("gameLifeSeries");
        expect(rows).toHaveLength(1);
        expect(rows[0].series).toEqual(state.lifeSeries);
        expect(
            (gameStatesRow(stub).state as Record<string, unknown>).lifeSeries
        ).toBeUndefined();
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        expect(loaded.state.lifeSeries).toEqual(state.lifeSeries);
        expect(loaded.state.players[0].gameCounts).toEqual(
            state.players[0].gameCounts
        );
    });

    it("is not written by a save that leaves the series unchanged", async () => {
        const stub = await savedGame(runningGame());
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        const next = structuredClone(loaded.state);
        next.players[0].life = 15;
        stub.writes.length = 0;
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        expect(writtenTables(stub)).toEqual(["gameStates", "gameTicks"]);
    });

    it("is rewritten when a turn adds an entry", async () => {
        const stub = await savedGame(runningGame());
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        const next = structuredClone(loaded.state);
        next.lifeSeries = [...next.lifeSeries!, 15, 12];
        stub.writes.length = 0;
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        expect(writtenTables(stub)).toContain("gameLifeSeries");
        const rows = stub.table("gameLifeSeries");
        expect(rows).toHaveLength(1);
        expect(rows[0].series).toEqual(next.lifeSeries);
    });

    it("is inserted once, never twice, by two saves in the same mutation", async () => {
        const first = runningGame();
        delete first.lifeSeries;
        const stub = await savedGame(first);
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        expect(loaded.lifeSeriesRow).toBeNull();
        const next = structuredClone(loaded.state);
        next.lifeSeries = [20, 20];
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        next.lifeSeries = [20, 20, 18, 20];
        await saveGameState(stub.ctx, GAME_ID, 2, next, loaded);
        const rows = stub.table("gameLifeSeries");
        expect(rows).toHaveLength(1);
        expect(rows[0].series).toEqual([20, 20, 18, 20]);
    });

    it("is never inserted for a game with no series", async () => {
        const state = runningGame();
        delete state.lifeSeries;
        const stub = await savedGame(state);
        expect(stub.table("gameLifeSeries")).toHaveLength(0);
        expect(gameStatesRow(stub).publicViewNeedsLifeSeries).toBe(false);
    });

    it("is deleted with the rest of the position", async () => {
        const stub = await savedGame(runningGame());
        await deleteGameStateRows(stub.ctx, GAME_ID);
        expect(stub.table("gameLifeSeries")).toHaveLength(0);
        expect(stub.table("gameStates")).toHaveLength(0);
    });
});

describe("getPublicState and the end-of-game record", () => {
    it("while the game runs: the companion is not read and neither record crosses the wire", async () => {
        const stub = await savedGame(runningGame());
        expect(gameStatesRow(stub).publicViewNeedsLifeSeries).toBe(false);
        for (const viewer of [P1, P2]) {
            stub.queried.length = 0;
            const view = await publicView(stub, viewer);
            expect(stub.queried).not.toContain("gameLifeSeries");
            expect(view.lifeSeries).toBeUndefined();
            for (const p of view.players) {
                expect(p.gameCounts).toBeUndefined();
            }
        }
    });

    it("once the game is over: the companion is read and both records cross the wire", async () => {
        const state = runningGame();
        state.gameOver = { winnerId: P1, loserId: P2, reason: "concede" };
        const stub = await savedGame(state);
        expect(gameStatesRow(stub).publicViewNeedsLifeSeries).toBe(true);
        for (const viewer of [P1, P2]) {
            stub.queried.length = 0;
            const view = await publicView(stub, viewer);
            expect(stub.queried).toContain("gameLifeSeries");
            expect(view.lifeSeries).toEqual(state.lifeSeries);
            expect(view.players[0].gameCounts).toEqual(
                state.players[0].gameCounts
            );
        }
    });
});
