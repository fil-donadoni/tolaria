// The Bot's Sideboarding between the Games of a vs-AI best-of-three (PRD
// issue #12020): Game 1 ends → the Game-over save schedules the Bot's step →
// the step recognises the deck the human showed, asks for the plan, exchanges
// it through the Sideboarding validation and readies → the human readies →
// Game 2's Library is built from the exchanged Maindeck.
//
// Driven through the REGISTERED handlers (`chooseFirstPlayer`,
// `finalizeGameOver`, `setReady`, the step's `stepContext` / `applyStep` and
// the `run` action) over the shared stub ctx — the repo has no convex-test
// harness — with real catalogue cards. The plans are the in-memory reference
// source (`inMemorySideboardingPlans`) or the remote source over a transport
// that fails, stalls or is not configured.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getFunctionName } from "convex/server";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getCardByName } from "../cards";
import { chooseFirstPlayer, finalizeGameOver, setReady } from "../game";
import {
    applyStep,
    decideBotSideboarding,
    run,
    runBotSideboardingStep,
    stepContext,
    type BotSideboardingDeps,
} from "../botSideboarding";
import type { RegisteredDeckList } from "../gre/ai/opponentDeck";
import {
    inMemorySideboardingPlans,
    type SideboardingPlanRecord,
} from "../gre/ai/playbook/sideboardingPlan";
import { remoteSideboardingPlans } from "../playbookService";
import type { GameState } from "../gre/state";
import type { MatchDeck } from "../matches";
import {
    expandSavedState,
    makeMutationCtx,
    runMutation,
    type MutationStub,
    type Row,
} from "./gameMutationHarness.fixture";

const idOf = (name: string) => getCardByName(name).id;

const ISLAND = idOf("Island");
const BEARS = idOf("Grizzly Bears");
const LIONS = idOf("Savannah Lions");
const COUNTERSPELL = idOf("Counterspell");
const MOUNTAIN = idOf("Mountain");
const BOLT = idOf("Lightning Bolt");
const SHIVAN = idOf("Shivan Dragon");
const REB = idOf("Red Elemental Blast");
const FIREBALL = idOf("Fireball");

const HUMAN = "u1-p1";
const BOT = "u1-p2";
const BOT_DECK_ID = "deck-u1-p2";
const MATCH = "match-1" as Id<"matches">;

const entry = (cardId: string) => ({ cardId, cardName: cardId });
const many = (cardId: string, n: number) =>
    Array.from({ length: n }, () => entry(cardId));

const HUMAN_MAIN = [
    ...many(ISLAND, 3),
    ...many(BEARS, 2),
    ...many(LIONS, 2),
    ...many(COUNTERSPELL, 2),
];
const BOT_MAIN = [...many(MOUNTAIN, 5), ...many(BOLT, 2), ...many(SHIVAN, 2)];
const BOT_SIDE = [...many(REB, 2), entry(FIREBALL)];

/** Two registered lists: the human's, and one sharing none of its cards. */
const LISTS: RegisteredDeckList[] = [
    { slug: "opp-a", cardIds: HUMAN_MAIN.map((c) => c.cardId) },
    {
        slug: "opp-b",
        cardIds: [...many(MOUNTAIN, 4), ...many(FIREBALL, 4)].map(
            (c) => c.cardId
        ),
    },
];

/** The approved plan for the Bot's deck against `opp-a`: both Shivans out,
 *  both Red Elemental Blasts in. */
const PLAN: SideboardingPlanRecord = {
    schema: 1,
    approved: true,
    deck: BOT_DECK_ID,
    opponentDeck: "opp-a",
    out: [{ cardId: SHIVAN, count: 2 }],
    in: [{ cardId: REB, count: 2 }],
};

function seat(id: string, name: string) {
    return {
        id,
        name,
        bgColor: "#000000",
        deck: { id: `deck-${id}`, name: "Deck", format: "freeform" },
        score: 0,
        ready: false,
    };
}

/** A vs-AI Bo3 at its coin toss, `u1` driving `-p1` and the Bot `-p2`. */
function vsAiMatch(opts: { vsAi?: boolean } = {}): MutationStub {
    const vsAi = opts.vsAi ?? true;
    const players = [seat(HUMAN, "Alice"), seat(BOT, "Bot")];
    const seeds: Row[] = [
        { _id: "u1", __table: "users", nickname: "Alice" },
        {
            _id: "match-1",
            __table: "matches",
            bestOf: 3,
            status: "pregame",
            players,
            currentGameNumber: 1,
            currentGameId: "game-1",
            playDrawChooserId: HUMAN,
            solo: true,
            ...(vsAi ? { vsAi: true } : {}),
            createdAt: 0,
            updatedAt: 0,
        },
        {
            _id: "match-deck-0",
            __table: "matchDecks",
            matchId: "match-1",
            playerId: HUMAN,
            maindeck: HUMAN_MAIN,
            sideboard: [],
        },
        {
            _id: "match-deck-1",
            __table: "matchDecks",
            matchId: "match-1",
            playerId: BOT,
            maindeck: BOT_MAIN,
            sideboard: BOT_SIDE,
        },
        {
            _id: "game-1",
            __table: "games",
            name: "Game",
            matchId: "match-1",
            gameNumber: 1,
            status: "pregame",
            players: players.map(({ id, name, bgColor, deck }) => ({
                id,
                name,
                bgColor,
                deck,
            })),
            solo: true,
            ...(vsAi ? { vsAi: true } : {}),
            createdAt: 0,
            updatedAt: 0,
        },
    ];
    return makeMutationCtx("u1", seeds);
}

const COMPANIONS = [
    "gameStates",
    "gameLibraries",
    "gameCardIds",
    "gameOutsideZones",
    "gameLifeSeries",
];

/** The saved position of `gameId`, expanded as `getLatestGameState` does. */
function savedState(stub: MutationStub, gameId: string): GameState {
    const rows = COMPANIONS.flatMap((t) => stub.table(t));
    const row = stub
        .table("gameStates")
        .find((r) => r.gameId === gameId) as Row;
    expect(row, `${gameId}'s gameStates row`).toBeDefined();
    return expandSavedState(rows, row);
}

/** End the Match's current Game with `winner` winning, after the human's
 *  seat has shown the Bot `show` (its library cards of those ids go to its
 *  graveyard, a public zone). */
async function endGame(
    stub: MutationStub,
    gameId: string,
    winner: string,
    show: string[]
): Promise<void> {
    const state = savedState(stub, gameId);
    const human = state.players.find((p) => p.id === HUMAN)!;
    for (const id of show) {
        const at = [...human.library, ...human.hand].findIndex(
            (c) => c.card.id === id
        );
        if (at === -1) continue;
        const fromLibrary = at < human.library.length;
        const zone = fromLibrary ? human.library : human.hand;
        const [card] = zone.splice(
            fromLibrary ? at : at - human.library.length,
            1
        );
        human.graveyard.push(card!);
    }
    state.gameOver = {
        winnerId: winner,
        loserId: winner === HUMAN ? BOT : HUMAN,
        reason: "concede",
    };
    await finalizeGameOver(stub.ctx, gameId as Id<"games">, 0, state);
}

/** The action ctx the step runs on: its query and mutation run over the same
 *  store, through their registered handlers. */
function actionCtx(stub: MutationStub) {
    const handlers: Record<string, unknown> = {
        "botSideboarding:stepContext": stepContext,
        "botSideboarding:applyStep": applyStep,
    };
    const call = (ref: unknown, args: unknown) => {
        const name = getFunctionName(ref as never);
        const fn = handlers[name];
        if (!fn) throw new Error(`unexpected call to ${name}`);
        return runMutation(fn, stub.ctx, args);
    };
    return { runQuery: call, runMutation: call } as never;
}

/** The scheduled step's arguments, read off the scheduler. */
function scheduledStep(stub: MutationStub, gameNumber: number) {
    const job = stub.scheduled.find(
        (s) =>
            s.name === "botSideboarding:run" &&
            (s.args as { gameNumber: number }).gameNumber === gameNumber
    );
    expect(job, `the Bot's step after Game ${gameNumber}`).toBeDefined();
    return job!.args as {
        matchId: Id<"matches">;
        gameNumber: number;
        shown: string[];
    };
}

async function runStep(
    stub: MutationStub,
    gameNumber: number,
    deps: Partial<BotSideboardingDeps> = {}
) {
    await runBotSideboardingStep(
        actionCtx(stub),
        scheduledStep(stub, gameNumber),
        {
            lists: deps.lists ?? LISTS,
            plans: deps.plans ?? inMemorySideboardingPlans([PLAN]),
        }
    );
}

function botDeck(stub: MutationStub): {
    maindeck: string[];
    sideboard: string[];
} {
    const row = stub.table("matchDecks").find((r) => r.playerId === BOT) as {
        maindeck: { cardId: string }[];
        sideboard: { cardId: string }[];
    };
    return {
        maindeck: row.maindeck.map((c) => c.cardId).sort(),
        sideboard: row.sideboard.map((c) => c.cardId).sort(),
    };
}

const ids = (cards: { cardId: string }[]) => cards.map((c) => c.cardId).sort();

function botSeatReady(stub: MutationStub): boolean {
    const match = stub.doc("match-1") as {
        players: { id: string; ready: boolean }[];
    };
    return match.players.find((p) => p.id === BOT)!.ready;
}

function records(stub: MutationStub) {
    return stub.table("botSideboardings") as unknown as {
        gameNumber: number;
        deck: string;
        shown: string[];
        recognition: { kind: string; slug?: string };
        outcome: string;
        detail?: string;
        planInEffect?: { opponentDeck: string };
    }[];
}

/** The human readies; returns the next Game's id (the Bot never holds it). */
async function humanReadies(stub: MutationStub): Promise<string> {
    const { gameId } = await runMutation<
        { matchId: Id<"matches">; seatId: string; choice: "play" },
        { gameId: string | null }
    >(setReady, stub.asUser("u1"), {
        matchId: MATCH,
        seatId: HUMAN,
        choice: "play",
    });
    expect(gameId, "the next Game is built").not.toBeNull();
    return gameId!;
}

/** Every card id of the Bot's seat at the start of `gameId`: its Library and
 *  the opening hand drawn from it. */
function botLibraryAtStart(stub: MutationStub, gameId: string): string[] {
    const bot = savedState(stub, gameId).players.find((p) => p.id === BOT)!;
    return [...bot.library, ...bot.hand].map((c) => String(c.card.id)).sort();
}

const SHOWN_G1 = [ISLAND, BEARS, LIONS, COUNTERSPELL];

/** Game 1 played and lost by the Bot after the human showed `show`. */
async function afterGame1(show: string[] = SHOWN_G1): Promise<MutationStub> {
    const stub = vsAiMatch();
    await runMutation(chooseFirstPlayer, stub.asUser("u1"), {
        matchId: MATCH,
        choice: "play",
    });
    await endGame(stub, "game-1", HUMAN, show);
    expect(stub.doc("match-1").status).toBe("sideboarding");
    return stub;
}

describe("the Bot's Sideboarding — Game 1 → Sideboarding → Game 2 (PRD issue #12020)", () => {
    it("Game 2's Library is built from the Maindeck the plan exchanged", async () => {
        const stub = await afterGame1();
        await runStep(stub, 1);
        const game2 = await humanReadies(stub);

        const library = botLibraryAtStart(stub, game2);
        expect(library.filter((id) => id === REB)).toHaveLength(2);
        expect(library).not.toContain(SHIVAN);
        expect(library).toHaveLength(BOT_MAIN.length);
    });

    it("conserves the pool and the Maindeck size", async () => {
        const stub = await afterGame1();
        await runStep(stub, 1);

        const after = botDeck(stub);
        expect(after.maindeck).toHaveLength(BOT_MAIN.length);
        expect([...after.maindeck, ...after.sideboard].sort()).toEqual(
            ids([...BOT_MAIN, ...BOT_SIDE])
        );
        expect(after.sideboard).toEqual([FIREBALL, SHIVAN, SHIVAN].sort());
    });

    it("readies the Bot's seat and records the deck it recognised and the plan it applied", async () => {
        const stub = await afterGame1();
        expect(botSeatReady(stub)).toBe(false);
        await runStep(stub, 1);

        expect(botSeatReady(stub)).toBe(true);
        const [record] = records(stub);
        expect(record).toMatchObject({
            gameNumber: 1,
            deck: BOT_DECK_ID,
            recognition: { kind: "recognised", slug: "opp-a" },
            outcome: "applied",
            planInEffect: { opponentDeck: "opp-a" },
        });
        expect(record!.shown).toEqual([...SHOWN_G1].sort());
    });

    it("schedules nothing for a Match no Bot plays", async () => {
        const stub = vsAiMatch({ vsAi: false });
        await runMutation(chooseFirstPlayer, stub.asUser("u1"), {
            matchId: MATCH,
            choice: "play",
        });
        await endGame(stub, "game-1", HUMAN, SHOWN_G1);
        expect(stub.doc("match-1").status).toBe("sideboarding");
        expect(
            stub.scheduled.filter((s) => s.name === "botSideboarding:run")
        ).toEqual([]);
    });

    it("an ill-fitting plan is refused whole: the Maindeck stays, the seat readies", async () => {
        const stub = await afterGame1();
        await runStep(stub, 1, {
            plans: inMemorySideboardingPlans([
                {
                    ...PLAN,
                    out: [
                        { cardId: SHIVAN, count: 2 },
                        { cardId: BOLT, count: 1 },
                    ],
                    in: [{ cardId: REB, count: 3 }],
                },
            ]),
        });

        expect(botDeck(stub)).toEqual({
            maindeck: ids(BOT_MAIN),
            sideboard: ids(BOT_SIDE),
        });
        expect(botSeatReady(stub)).toBe(true);
        expect(records(stub)[0]).toMatchObject({
            outcome: "refused",
            detail: expect.stringContaining(REB),
        });
        expect(records(stub)[0]!.planInEffect).toBeUndefined();
    });

    it("the second step keeps the plan already in the deck, from the Match's evidence", async () => {
        const stub = await afterGame1();
        await runStep(stub, 1);
        const game2 = await humanReadies(stub);
        // Game 2: the human shows nothing new, and loses — 1–1.
        await endGame(stub, game2, BOT, []);
        expect(stub.doc("match-1").status).toBe("sideboarding");
        expect(scheduledStep(stub, 2).shown).toEqual([]);
        await runStep(stub, 2);

        const second = records(stub).find((r) => r.gameNumber === 2)!;
        expect(second).toMatchObject({
            recognition: { kind: "recognised", slug: "opp-a" },
            outcome: "kept",
            planInEffect: { opponentDeck: "opp-a" },
        });
        expect(second.shown).toEqual([...SHOWN_G1].sort());
        const game3 = await humanReadies(stub);
        const library = botLibraryAtStart(stub, game3);
        expect(library.filter((id) => id === REB)).toHaveLength(2);
        expect(library).not.toContain(SHIVAN);
    });
});

describe("regression guard: the Bot never stalls the Sideboarding step (PRD issue #12020)", () => {
    // In the shape of the mulligan-window guard (issue #12022): whatever the
    // recognition or the service does, the Bot's Maindeck stays as it
    // registered, its seat readies, and the human's ready builds the next
    // Game from that Maindeck.

    async function expectUnchangedAndPlayable(stub: MutationStub) {
        expect(botDeck(stub)).toEqual({
            maindeck: ids(BOT_MAIN),
            sideboard: ids(BOT_SIDE),
        });
        expect(botSeatReady(stub)).toBe(true);
        const game2 = await humanReadies(stub);
        expect(botLibraryAtStart(stub, game2)).toEqual(ids(BOT_MAIN));
    }

    const CONFIG = { url: "http://playbook.invalid", key: "k" };

    const cases: {
        name: string;
        show?: string[];
        plans: () => BotSideboardingDeps["plans"];
        outcome: string;
        detail?: string;
    }[] = [
        {
            name: "an unknown deck",
            show: [],
            plans: () => inMemorySideboardingPlans([PLAN]),
            outcome: "unknown-deck",
        },
        {
            name: "no plan for the pair",
            plans: () => inMemorySideboardingPlans([]),
            outcome: "no-plan",
        },
        {
            name: "an unconfigured service",
            plans: () => remoteSideboardingPlans(fetch as never, null),
            outcome: "absent",
            detail: "unconfigured",
        },
        {
            name: "an unreachable service",
            plans: () =>
                remoteSideboardingPlans(async () => {
                    throw new Error("service unreachable");
                }, CONFIG),
            outcome: "absent",
            detail: "failed",
        },
        {
            name: "a service that never answers",
            plans: () =>
                remoteSideboardingPlans(
                    () => new Promise(() => {}),
                    CONFIG,
                    20
                ),
            outcome: "absent",
            detail: "timeout",
        },
    ];

    for (const c of cases) {
        it(`${c.name}: the Maindeck stays, the seat readies, the next Game builds`, async () => {
            const stub = await afterGame1(c.show);
            await runStep(stub, 1, { plans: c.plans() });
            expect(records(stub)[0]).toMatchObject({
                outcome: c.outcome,
                ...(c.detail ? { detail: c.detail } : {}),
            });
            await expectUnchangedAndPlayable(stub);
        });
    }

    describe("the registered `run` action, with no service configured", () => {
        const saved: Record<string, string | undefined> = {};
        beforeEach(() => {
            for (const k of ["PLAYBOOK_SERVICE_URL", "PLAYBOOK_SERVICE_KEY"]) {
                saved[k] = process.env[k];
                delete process.env[k];
            }
        });
        afterEach(() => {
            for (const [k, value] of Object.entries(saved)) {
                if (value === undefined) delete process.env[k];
                else process.env[k] = value;
            }
        });

        it("readies the seat with the Maindeck as it registered", async () => {
            const stub = await afterGame1();
            await runMutation(
                run,
                actionCtx(stub) as unknown as MutationCtx,
                scheduledStep(stub, 1)
            );
            expect(records(stub)).toHaveLength(1);
            await expectUnchangedAndPlayable(stub);
        });
    });

    it("an answer after the step closed changes nothing and is recorded late", async () => {
        const stub = await afterGame1();
        const game2 = await humanReadies(stub);
        await runStep(stub, 1);

        expect(records(stub)[0]).toMatchObject({ outcome: "late" });
        expect(botDeck(stub)).toEqual({
            maindeck: ids(BOT_MAIN),
            sideboard: ids(BOT_SIDE),
        });
        expect(botLibraryAtStart(stub, game2)).toEqual(ids(BOT_MAIN));
    });
});

describe("decideBotSideboarding — a different plan replaces the one in effect", () => {
    it("undoes the earlier plan before applying the new one: two plans never stack", () => {
        const deck: MatchDeck = {
            id: BOT_DECK_ID,
            name: "Deck",
            format: "freeform",
            // The deck as `PLAN` left it.
            maindeck: [...many(MOUNTAIN, 5), ...many(BOLT, 2), ...many(REB, 2)],
            sideboard: [...many(SHIVAN, 2), entry(FIREBALL)],
        };
        const decision = decideBotSideboarding(
            deck,
            {
                opponentDeck: "opp-a",
                out: PLAN.out,
                in: PLAN.in,
            },
            {
                kind: "answered",
                plan: {
                    deck: BOT_DECK_ID,
                    opponentDeck: "opp-b",
                    out: [{ cardId: BOLT, count: 1 }],
                    in: [{ cardId: FIREBALL, count: 1 }],
                },
            }
        );
        expect(decision.outcome).toBe("applied");
        expect(decision.planInEffect?.opponentDeck).toBe("opp-b");
        expect(ids(decision.nextDeck!.maindeck)).toEqual(
            ids([
                ...many(MOUNTAIN, 5),
                entry(BOLT),
                ...many(SHIVAN, 2),
                entry(FIREBALL),
            ])
        );
        expect(ids(decision.nextDeck!.sideboard)).toEqual(
            ids([...many(REB, 2), entry(BOLT)])
        );
    });
});
