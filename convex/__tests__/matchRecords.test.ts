// A finished Match leaves a record per User, on every path that finishes one
// (issue #15571). The Match itself is deleted a day later, so a path that
// forgets to record loses it for good: each is driven through its own
// registered handler.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { expireMatchClock, finalizeGameOver, forfeitMatch } from "../game";
import { manualConcedeMatch } from "../gameManual";
import type { GameState } from "../gre/state";
import { deleteMatchCascade } from "../matches";
import { recordReportSent } from "../userActivityStore";
import { makeInMemoryDb, type InMemoryDb } from "./fixtures/inMemoryDb.fixture";

/** The empty zones of a Tabletop seat. */
const ZONES = {
    library: [],
    hand: [],
    battlefield: [],
    graveyard: [],
    exile: [],
    sideboard: [],
};

const T0 = Date.UTC(2027, 0, 20, 12);

type Handler<A> = {
    _handler: (ctx: MutationCtx, args: A) => Promise<unknown>;
};
const run = <A>(fn: unknown, ctx: MutationCtx, args: A) =>
    (fn as Handler<A>)._handler(ctx, args);

const seat = (id: string, deckName: string, score = 0) => ({
    id,
    name: id,
    bgColor: "",
    deck: { id: `deck-${deckName}`, name: deckName, format: "legacy" },
    score,
    ready: false,
});

/** Ada and Bo at a Match, as Ada. */
function table(
    match: Record<string, unknown> = {},
    game: Record<string, unknown> = {}
): InMemoryDb {
    return makeInMemoryDb(
        {
            users: [
                { _id: "ada", nickname: "Ada" },
                { _id: "bo", nickname: "Bo" },
            ],
            matches: [
                {
                    _id: "m1",
                    bestOf: 3,
                    matchFormat: "legacy",
                    status: "playing",
                    players: [seat("ada", "Burn"), seat("bo", "Elves", 1)],
                    currentGameNumber: 2,
                    currentGameId: "g1",
                    createdAt: T0 - 1000,
                    updatedAt: T0 - 1000,
                    ...match,
                },
            ],
            games: [
                {
                    _id: "g1",
                    matchId: "m1",
                    status: "playing",
                    players: [seat("ada", "Burn"), seat("bo", "Elves")],
                    ...game,
                },
            ],
        },
        { identitySubject: "ada|session" }
    );
}

const over = (
    db: InMemoryDb,
    gameOver: Record<string, unknown>,
    turn = 6
): Promise<void> =>
    finalizeGameOver(db.ctx, "g1" as Id<"games">, 1, {
        turn,
        gameOver,
    } as unknown as GameState);

const records = (db: InMemoryDb) => db.tables.matchRecords ?? [];
const recordOf = (db: InMemoryDb, userId: string) =>
    records(db).find((r) => r.userId === userId);
const activityOf = (db: InMemoryDb, userId: string) =>
    (db.tables.userActivity ?? []).find((r) => r.userId === userId);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});
afterEach(() => {
    vi.useRealTimers();
});

describe("a played Match", () => {
    it("is one record each, mirrored, and outlives the Match", async () => {
        const db = table();
        await over(db, { winnerId: "bo", loserId: "ada", reason: "life" });

        expect(records(db)).toHaveLength(2);
        expect(recordOf(db, "ada")).toMatchObject({
            kind: "human",
            opponentId: "bo",
            result: "loss",
            gamesWon: 0,
            gamesLost: 2,
            bestOf: 3,
            format: "legacy",
            deckName: "Burn",
            ending: "played",
            lastTurn: 6,
            startedAt: T0 - 1000,
            finishedAt: T0,
        });
        expect(recordOf(db, "bo")).toMatchObject({
            opponentId: "ada",
            result: "win",
            gamesWon: 2,
            gamesLost: 0,
            deckName: "Elves",
        });
        expect(activityOf(db, "ada")).toMatchObject({
            lastMatchAt: T0,
            human: { win: 0, loss: 1, draw: 0 },
            bot: { win: 0, loss: 0, draw: 0 },
            solo: 0,
        });

        await deleteMatchCascade(db.ctx, "m1" as Id<"matches">);
        expect(db.tables.matches).toEqual([]);
        expect(records(db)).toHaveLength(2);
    });

    it("records nothing when the Bo3 still has a Game to play", async () => {
        const db = table({
            players: [seat("ada", "Burn"), seat("bo", "Elves")],
            currentGameNumber: 1,
        });
        await over(db, { winnerId: "bo", loserId: "ada", reason: "life" });
        expect(db.tables.matches[0].status).toBe("sideboarding");
        expect(records(db)).toEqual([]);
        expect(activityOf(db, "ada")).toBeUndefined();
    });

    it("drawn: no winner on either side", async () => {
        const db = table({ bestOf: 1, currentGameNumber: 1 });
        await over(db, { winnerId: "", loserId: "", reason: "draw" });
        expect(records(db).map((r) => r.result)).toEqual(["draw", "draw"]);
        expect(activityOf(db, "bo")?.human).toMatchObject({ draw: 1 });
    });

    it("tells a clock, a Bot fault and a concession apart", async () => {
        const endingOf = async (gameOver: Record<string, unknown>) => {
            const db = table();
            await over(db, { winnerId: "bo", loserId: "ada", ...gameOver });
            return recordOf(db, "ada")?.ending;
        };
        // An expired clock is stored as a concession with `timedOut`.
        expect(await endingOf({ reason: "concede", timedOut: true })).toBe(
            "timeout"
        );
        expect(await endingOf({ reason: "concede" })).toBe("conceded");
        expect(await endingOf({ reason: "bot-fault" })).toBe("fault");
    });

    it("is not recorded twice when its end is reported again", async () => {
        const db = table();
        const end = { winnerId: "bo", loserId: "ada", reason: "life" };
        await over(db, end);
        db.tables.matches[0].status = "playing";
        await over(db, end);
        expect(records(db)).toHaveLength(2);
        expect(activityOf(db, "ada")?.human).toMatchObject({ loss: 1 });
    });
});

describe("against the Bot and alone", () => {
    const solo = {
        bestOf: 1,
        currentGameNumber: 1,
        solo: true,
        players: [seat("ada-p1", "Burn"), seat("ada-p2", "Elves")],
    };

    it("vs Bot: one record, the Bot's name and the lobby's difficulty", async () => {
        const db = table({
            ...solo,
            vsAi: true,
            lobbyBotDifficulty: "hard",
        });
        await over(db, {
            winnerId: "ada-p1",
            loserId: "ada-p2",
            reason: "bot-fault",
        });
        expect(records(db)).toHaveLength(1);
        expect(records(db)[0]).toMatchObject({
            userId: "ada",
            kind: "bot",
            botName: "ada-p2",
            botDifficulty: "hard",
            result: "win",
            ending: "fault",
        });
        expect(records(db)[0].opponentId).toBeUndefined();
        expect(activityOf(db, "ada")?.bot).toMatchObject({ win: 1 });
    });

    it("solo: one record with no result", async () => {
        const db = table(solo);
        await over(db, {
            winnerId: "ada-p2",
            loserId: "ada-p1",
            reason: "life",
        });
        expect(records(db)).toHaveLength(1);
        expect(records(db)[0]).toMatchObject({ kind: "solo", result: "none" });
        expect(activityOf(db, "ada")).toMatchObject({
            solo: 1,
            human: { win: 0, loss: 0, draw: 0 },
        });
    });
});

describe("a Match ended outside the game", () => {
    it("forfeit", async () => {
        const db = table();
        await run(forfeitMatch, db.ctx, { matchId: "m1", playerId: "ada" });
        expect(recordOf(db, "ada")).toMatchObject({
            result: "loss",
            ending: "conceded",
            gamesLost: 2,
        });
        expect(recordOf(db, "bo")).toMatchObject({ result: "win" });
    });

    it("Match Clock", async () => {
        const db = table();
        db.tables.gameTicks = [
            {
                _id: "t1",
                gameId: "g1",
                clock: {
                    players: [
                        { playerId: "ada", remainingMs: 1000 },
                        { playerId: "bo", remainingMs: 1000 },
                    ],
                    runningPlayerId: "ada",
                    runningSince: T0 - 5000,
                },
            },
        ];
        await run(expireMatchClock, db.ctx, { gameId: "g1", playerId: "ada" });
        expect(recordOf(db, "ada")).toMatchObject({
            result: "loss",
            ending: "timeout",
        });
    });

    it("Tabletop concede", async () => {
        const db = table({}, { mode: "manual" });
        db.tables.manualStates = [
            {
                _id: "s1",
                gameId: "g1",
                seq: 1,
                state: {
                    players: [
                        { id: "ada", name: "Ada", ...ZONES },
                        { id: "bo", name: "Bo", ...ZONES },
                    ],
                },
            },
        ];
        await run(manualConcedeMatch, db.ctx, {
            gameId: "g1",
            playerId: "ada",
        });
        expect(records(db)).toHaveLength(2);
        expect(recordOf(db, "bo")).toMatchObject({
            result: "win",
            ending: "conceded",
            tabletop: true,
        });
    });
});

describe("reports and their Match", () => {
    it("links one filed during the Match and one filed after it, to its sender only", async () => {
        const db = table();
        db.tables.bugReports = [
            { _id: "r1", userId: "ada", matchId: "m1" },
            { _id: "other", userId: "ada", matchId: "m9" },
        ];
        await over(db, { winnerId: "bo", loserId: "ada", reason: "life" });
        expect(recordOf(db, "ada")?.reportIds).toEqual(["r1"]);
        expect(recordOf(db, "bo")?.reportIds).toBeUndefined();

        await recordReportSent(
            db.ctx,
            "ada" as Id<"users">,
            "r2" as Id<"bugReports">,
            "m1" as Id<"matches">
        );
        expect(recordOf(db, "ada")?.reportIds).toEqual(["r1", "r2"]);
        expect(activityOf(db, "ada")?.reports).toBe(1);
    });
});
