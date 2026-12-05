// The cold payload leaves the hot `gameStates` row (issue #10897): the cardId
// string table becomes ONE append-only table per Game (`gameCardIds`), the
// outside-the-game zones (CR 400.11) move to their own companion
// (`gameOutsideZones`), and a battlefield permanent's `base*` fields travel
// only when they differ from the card definition.
//
// Driven through the real seam — `saveGameState`, `getLatestGameState` and the
// registered `getPublicState` handler over the shared stub ctx — because a
// READ SET and a WRITE SET are what is under test.
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getAllCards } from "../cards";
import { getAllCatalogueCards } from "../cards/catalogue";
import { makeInstance, makePlayer } from "../cards/__tests__/setup.helper";
import { getPublicState } from "../game";
import { projectPublicState } from "../gameProjections";
import { getLatestGameState, saveGameState } from "../gameStateStore";
import {
    compactState,
    expandState,
    isSharedCardIdState,
    splitCompactState,
    type CompactLibraries,
} from "../gre/serialize";
import {
    recomputeContinuousEffects,
    type CardInstanceState,
    type GameState,
} from "../gre/state";
import {
    makeMutationCtx,
    runMutation,
    type MutationStub,
    type Row,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
// Seat handles at their real length: a vs-AI Game's seats are user ids.
const HUMAN = "k17d2x0m3c9v8b7n6m5a4s3d2f1g0h9j8k7";
const BOT = "k17d2x0m3c9v8b7n6m5a4s3d2f1g0h9jbot";
const BASE_KEYS = [
    "baseStaticAbilities",
    "baseControllerId",
    "baseTypes",
    "baseSubtypes",
] as const;

/** Sixty distinct printed cards with no ability text, so the projection of
 *  the fixture exercises zones and identities, not card logic. */
function plainCardIds(): string[] {
    const plain = getAllCatalogueCards()
        .filter(
            (d) =>
                (d.types.includes("Creature") || d.types.includes("Land")) &&
                !d.id.startsWith("token:") &&
                !d.activatedAbilities?.length &&
                !d.triggeredAbilities?.length &&
                !d.staticEffects?.length &&
                !d.staticAbilities?.length &&
                !d.replacementEffects?.length
        )
        .map((d) => d.id)
        .sort();
    expect(plain.length).toBeGreaterThanOrEqual(60);
    return plain.slice(0, 60);
}

function zoneOf(
    owner: string,
    zone: CardInstanceState["zone"],
    ids: string[],
    tag: string
): CardInstanceState[] {
    return ids.map((cardId, i) =>
        makeInstance(cardId, {
            id: `${owner.slice(-3)}-${tag}-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone,
        })
    );
}

/** A late-game vs-AI position: 14 permanents per seat, a hand, a graveyard,
 *  a library and a sideboard, over sixty distinct card ids. */
function lateGame(): GameState {
    const ids = plainCardIds();
    const seat = (owner: string, deck: string[]) => {
        const player = makePlayer(owner, {
            battlefield: zoneOf(owner, "battlefield", deck.slice(0, 14), "bf"),
            hand: zoneOf(owner, "hand", deck.slice(14, 18), "hand"),
            graveyard: zoneOf(owner, "graveyard", deck.slice(18, 24), "gy"),
            library: zoneOf(owner, "library", deck.slice(24, 30), "lib"),
        });
        player.outsideGame = zoneOf(owner, "exile", deck.slice(26, 30), "sb");
        return player;
    };
    const state: GameState = {
        players: [seat(HUMAN, ids.slice(0, 30)), seat(BOT, ids.slice(30))],
        stack: [],
        turn: 11,
        activePlayerId: HUMAN,
        priorityPlayerId: HUMAN,
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 7,
        rngCounter: 40,
    };
    // The derivation captures every permanent's `base*` fields, as in play.
    recomputeContinuousEffects(state);
    return state;
}

/** The hot row in the format before this change: the cardId table inline
 *  (library ids excluded, ADR 0179), the holders inline, every `base*`
 *  field written whole. */
function previousFormatHotBytes(state: GameState): number {
    const hot = compactState({
        ...state,
        players: state.players.map((p) => ({ ...p, library: [] })),
    });
    const players = hot.players as Record<string, unknown>[];
    players.forEach((player, i) => {
        delete player.library;
        const fat = state.players[i].battlefield;
        (player.battlefield as Record<string, unknown>[]).forEach((c, j) => {
            delete c.bd;
            delete c.baseControllerId;
            for (const key of BASE_KEYS) {
                const value = fat[j][key];
                if (value) c[key] = value;
            }
        });
    });
    hot.libraryCounts = state.players.map((p) => p.library.length);
    return JSON.stringify(hot).length;
}

function gameRow(): Row {
    return {
        _id: GAME_ID,
        __table: "games",
        name: "Game",
        status: "playing",
        solo: false,
        vsAi: false,
        players: [{ id: HUMAN }, { id: BOT }],
        createdAt: 0,
        updatedAt: 0,
    };
}

async function savedGame(state: GameState): Promise<MutationStub> {
    const stub = makeMutationCtx("u1", [gameRow()]);
    await saveGameState(stub.ctx, GAME_ID, 0, state, null);
    return stub;
}

function rowOf(stub: MutationStub, table: string): Row {
    const rows = stub.table(table);
    expect(rows).toHaveLength(1);
    return rows[0];
}

/** The tables a run of writes touched. */
function writtenTables(stub: MutationStub): string[] {
    return [
        ...new Set(stub.writes.map((w) => stub.doc(w.id).__table as string)),
    ].sort();
}

function publicState(ctx: MutationCtx, playerId: string): Promise<unknown> {
    return runMutation(getPublicState, ctx, { gameId: GAME_ID, playerId });
}

/** What the single-row document projects: the reference every split read
 *  must reproduce byte for byte. */
function referenceProjection(state: GameState, seq: number, viewer: string) {
    return JSON.stringify(
        projectPublicState(expandState(compactState(state)), seq, viewer, false)
    );
}

function withoutSideboards(state: GameState): GameState {
    const copy = structuredClone(state);
    for (const p of copy.players) delete p.outsideGame;
    return copy;
}

describe("hot row size (issue #10897)", () => {
    it("is at least 40% smaller than the previous format on a late-game position", () => {
        const state = lateGame();
        const before = previousFormatHotBytes(state);
        const after = JSON.stringify(splitCompactState(state).hot).length;
        expect(after).toBeLessThanOrEqual(before * 0.6);
    });
});

describe("base* fields coalesce against the definition (issue #10897)", () => {
    function wireRoundTrip(state: GameState): GameState {
        const { hot, libraries, outsideGame, cardIds } = JSON.parse(
            JSON.stringify(splitCompactState(state))
        ) as ReturnType<typeof splitCompactState>;
        return expandState(hot, libraries, { cardIds, outsideGame });
    }

    it("a permanent whose base fields equal the definition round-trips and stores one bit set", () => {
        const state = lateGame();
        const permanent = state.players[0].battlefield[0];
        expect(permanent.baseTypes).toBeDefined();
        expect(permanent.baseControllerId).toBe(HUMAN);
        const compact = (
            splitCompactState(state).hot.players as {
                battlefield: Record<string, unknown>[];
            }[]
        )[0].battlefield[0];
        for (const key of BASE_KEYS) expect(compact[key]).toBeUndefined();
        expect(wireRoundTrip(state)).toEqual(state);
    });

    it("diverged base fields — a copy effect, a control change — round-trip exactly", () => {
        const state = lateGame();
        const copy = state.players[0].battlefield[1];
        // CR 707.2 — a copy's base characteristics are the copied card's.
        copy.baseTypes = ["Artifact", "Creature"];
        copy.baseSubtypes = ["Golem"];
        copy.baseStaticAbilities = ["Flying"];
        // CR 613.1b — put onto the battlefield under the opponent's control.
        state.players[0].battlefield[2].baseControllerId = BOT;
        // An id that names no seat is kept as it is.
        state.players[0].battlefield[3].baseControllerId = "someone-else";
        const compact = (
            splitCompactState(state).hot.players as {
                battlefield: Record<string, unknown>[];
            }[]
        )[0].battlefield;
        expect(compact[2].baseControllerId).toBe(1);
        expect(wireRoundTrip(state)).toEqual(state);
    });

    it("the single-row document round-trips the same position", () => {
        const state = lateGame();
        state.players[1].battlefield[0].baseControllerId = HUMAN;
        state.players[1].battlefield[1].baseTypes = [];
        expect(
            expandState(JSON.parse(JSON.stringify(compactState(state))))
        ).toEqual(state);
    });
});

describe("saveGameState writes the cold companions only on change (issue #10897)", () => {
    it("a save that adds no cardId and touches no holder writes only the hot row and the tick", async () => {
        const stub = await savedGame(lateGame());
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        const next = structuredClone(loaded.state) as GameState;
        next.players[0].life = 13;
        next.players[0].battlefield[0].isTapped = true;
        stub.writes.length = 0;
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        expect(writtenTables(stub)).toEqual(["gameStates", "gameTicks"]);
    });

    it("a card brought in from outside the game rewrites that companion", async () => {
        const stub = await savedGame(lateGame());
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        const next = structuredClone(loaded.state) as GameState;
        const wished = next.players[0].outsideGame!.shift()!;
        next.players[0].hand.push({ ...wished, zone: "hand" });
        stub.writes.length = 0;
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        expect(writtenTables(stub)).toEqual([
            "gameOutsideZones",
            "gameStates",
            "gameTicks",
        ]);
        const reloaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        expect(reloaded.state).toEqual(
            expandState(compactState(next as GameState))
        );
    });

    it("a new cardId appends to the Game's table and keeps every earlier index", async () => {
        const stub = await savedGame(lateGame());
        const before = [...(rowOf(stub, "gameCardIds").ids as string[])];
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        const next = structuredClone(loaded.state) as GameState;
        const newcomer = getAllCards().find(
            (d) => d.types.includes("Creature") && !before.includes(d.id)
        )!;
        next.players[1].battlefield.push(
            makeInstance(newcomer.id, {
                id: "bot-new",
                controllerId: BOT,
                ownerId: BOT,
            })
        );
        stub.writes.length = 0;
        await saveGameState(stub.ctx, GAME_ID, 1, next, loaded);
        expect(writtenTables(stub)).toContain("gameCardIds");
        expect(writtenTables(stub)).not.toContain("gameLibraries");
        expect(rowOf(stub, "gameCardIds").ids).toEqual([
            ...before,
            newcomer.id,
        ]);
    });
});

describe("getPublicState reads the outside-the-game companion only when the projection needs it (issue #10897)", () => {
    it("reads no holder when no seat has one, same projection", async () => {
        const state = withoutSideboards(lateGame());
        const stub = await savedGame(state);
        expect(rowOf(stub, "gameStates").publicViewNeedsOutsideGame).toBe(
            false
        );
        for (const viewer of [HUMAN, BOT]) {
            stub.queried.length = 0;
            const projected = await publicState(stub.ctx, viewer);
            expect(stub.queried).not.toContain("gameOutsideZones");
            expect(stub.queried).toContain("gameCardIds");
            expect(JSON.stringify(projected)).toBe(
                referenceProjection(state, 0, viewer)
            );
        }
    });

    it("reads the holder when its owner's view shows it (CR 400.11a), same projection", async () => {
        const state = lateGame();
        const stub = await savedGame(state);
        expect(rowOf(stub, "gameStates").publicViewNeedsOutsideGame).toBe(true);
        stub.queried.length = 0;
        const projected = await publicState(stub.ctx, HUMAN);
        expect(stub.queried).toContain("gameOutsideZones");
        expect(JSON.stringify(projected)).toBe(
            referenceProjection(state, 0, HUMAN)
        );
        expect(
            (projected as { players: { outsideGame?: unknown[] }[] }).players[0]
                .outsideGame
        ).toHaveLength(4);
    });

    it("refuses to persist a view expanded without the holders", async () => {
        const stub = await savedGame(withoutSideboards(lateGame()));
        const { hot, cardIds } = splitCompactState(lateGame());
        const opaque = expandState(hot, "opaque-libraries", {
            cardIds,
            outsideGame: "opaque-outside-game",
        });
        await expect(
            saveGameState(
                stub.ctx,
                GAME_ID,
                1,
                opaque,
                await getLatestGameState(stub.ctx, GAME_ID)
            )
        ).rejects.toThrow(/opaque/);
    });
});

describe("a row in the previous format (issue #10897)", () => {
    it("loads, projects the same, and is rewritten in the new format at its next save", async () => {
        const state = lateGame();
        // The ADR 0179 split as it was stored: a hot half and a library
        // companion, each with its own cardId table.
        const hot = compactState({
            ...state,
            players: state.players.map((p) => ({ ...p, library: [] })),
        });
        for (const p of hot.players as Record<string, unknown>[]) {
            delete p.library;
        }
        hot.libraryCounts = state.players.map((p) => p.library.length);
        const libraryOnly = compactState(state);
        const libraries: CompactLibraries = {
            v: 2,
            libraries: (
                libraryOnly.players as {
                    library: CompactLibraries["libraries"][number];
                }[]
            ).map((p) => p.library),
            cardPool: libraryOnly.cardPool as string[],
        };
        const stub = makeMutationCtx("u1", [
            gameRow(),
            {
                _id: "gs-1",
                __table: "gameStates",
                gameId: GAME_ID,
                seq: 3,
                state: hot,
                publicViewNeedsLibrary: true,
                solo: false,
                vsAi: false,
                updatedAt: 0,
            },
            {
                _id: "lib-1",
                __table: "gameLibraries",
                gameId: GAME_ID,
                payload: libraries,
            },
        ]);
        expect(JSON.stringify(await publicState(stub.ctx, HUMAN))).toBe(
            referenceProjection(state, 3, HUMAN)
        );
        const loaded = (await getLatestGameState(stub.ctx, GAME_ID))!;
        expect(loaded.state).toEqual(expandState(compactState(state)));
        await saveGameState(stub.ctx, GAME_ID, 4, loaded.state, loaded);
        expect(
            isSharedCardIdState(
                stub.doc("gs-1").state as Record<string, unknown>
            )
        ).toBe(true);
        expect(stub.table("gameCardIds")).toHaveLength(1);
        expect(stub.table("gameOutsideZones")).toHaveLength(1);
        // The save stamps the Expected Input (ADR 0047); nothing else moves.
        const reloaded = stub.state();
        delete reloaded.expectedInput;
        expect(reloaded).toEqual(expandState(compactState(state)));
    });
});
