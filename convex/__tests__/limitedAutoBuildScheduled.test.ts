// The write that makes a Limited Pool final builds no Bot deck: it requests
// them, and scheduled mutations build one seat each (issue #15050). Built
// inline, a whole table's Auto-Build could pass Convex's 1 s limit, and the
// last pick of a Draft (or the start of a Sealed) was rolled back.
//
// The registered handlers run against the shared in-memory ctx, with a
// scheduler that records its jobs, so each assertion looks at the table BETWEEN
// two transactions. No wall-clock here: the claim is how many decks one
// mutation builds, read off the rows it stored.
import { beforeAll, describe, expect, it } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
    AUTO_BUILD_MAX_RECHECKS,
    autoPickSeatTimeout,
    getLimitedEvent,
    leaveLimitedEvent,
    openPlayPhaseIfReady,
    startLimitedEvent,
    projectEventSummary,
    submitPick,
} from "../limitedEvents";
import { remove as removeDeck } from "../userDecks";
import {
    makeInMemoryDb,
    type InMemoryRow,
} from "./fixtures/inMemoryDb.fixture";
import {
    BUILD_JOB,
    makeLimitedScheduler,
    RECHECK_JOB,
} from "./fixtures/limitedScheduler.fixture";

const EVENT_ID = "event-15050" as Id<"limitedEvents">;
const SEATS = 8;
const DRAFT_TIMEOUT_MS = 120_000;
type Tables = Record<string, InMemoryRow[]>;

interface EventView {
    completed: boolean;
    seatsWithDeck: number;
    seats: {
        isBot: boolean;
        hasDeck: boolean;
        autoBuiltDeck: { cards: unknown[] } | null;
        deckSummary: unknown;
    }[];
}

function openTable(tables: Tables, userId = "u1") {
    const base = makeInMemoryDb(tables, {
        identitySubject: `${userId}|session1`,
    });
    const jobs = makeLimitedScheduler();
    const ctx = {
        ...(base.ctx as unknown as Record<string, unknown>),
        scheduler: jobs.scheduler,
    } as unknown as MutationCtx;
    const event = () => base.tables.limitedEvents[0];
    return {
        ctx,
        tables: base.tables,
        event,
        ...jobs,
        decks: () => base.tables.limitedAutoBuiltDecks ?? [],
        queued: (name: string) => jobs.jobs.filter((j) => j.name === name),
        view: async () =>
            (await run<{ eventId: string }, EventView>(getLimitedEvent, ctx, {
                eventId: EVENT_ID,
            }))!,
        /** A human's submitted deck, then what `userDecks.create` does next. */
        submitDeck: async (seatIndex: number) => {
            (base.tables.userDecks ??= []).push({
                _id: `deck-${seatIndex}`,
                _creationTime: 1,
                limitedEventId: EVENT_ID,
                limitedSeatId: String(seatIndex),
                cards: [],
                sideboard: [],
            });
            return await openPlayPhaseIfReady(ctx, EVENT_ID, 5);
        },
    };
}
type Table = ReturnType<typeof openTable>;

function run<A, R = null>(fn: unknown, ctx: MutationCtx, args: A): Promise<R> {
    return (
        fn as { _handler: (ctx: MutationCtx, args: A) => Promise<R> }
    )._handler(ctx, args);
}

function openEvent(
    type: "sealed" | "draft",
    packSlots: string[],
    humans: string[]
): Tables {
    return {
        users: ["u1", "u2"].map((id) => ({ _id: id, nickname: id })),
        limitedSeats: [],
        limitedEvents: [
            {
                _id: EVENT_ID,
                createdBy: "u1",
                type,
                status: "open",
                seatCount: SEATS,
                packSlots,
                sealedBoosterCount: 6,
                timerEnabled: false,
                gamesFormat: "bo1",
                seats: Array.from({ length: SEATS }, (_, seatIndex) =>
                    humans[seatIndex] === undefined
                        ? { seatIndex }
                        : {
                              seatIndex,
                              userId: humans[seatIndex],
                              nickname: humans[seatIndex],
                          }
                ),
                createdAt: 0,
                updatedAt: 0,
            },
        ],
    };
}

function seatOf(tables: Tables, userId: string) {
    const slim = (
        tables.limitedEvents[0].seats as {
            seatIndex: number;
            userId?: string;
            pickSeq?: number;
        }[]
    ).find((s) => s.userId === userId)!;
    const payload = tables.limitedSeats.find(
        (r) => r.seatIndex === slim.seatIndex
    ) as { pool?: unknown[]; currentPack?: { pickId: string }[] } | undefined;
    return { ...slim, ...payload };
}

const start = (t: Table) =>
    run(startLimitedEvent, t.ctx, { eventId: EVENT_ID });

/** Nothing built, everything asked for: what a Pool-final write leaves. */
async function expectDecksRequestedNotBuilt(t: Table, seatCount: number) {
    expect(t.decks()).toHaveLength(0);
    const [job, ...others] = t.queued(BUILD_JOB);
    expect(others).toHaveLength(0);
    expect(job.args.seatIndexes).toHaveLength(seatCount);
    // The view reports them pending, and builds none of them either.
    const view = await t.view();
    const bots = view.seats.filter((s) => s.isBot);
    expect(bots.length).toBeGreaterThan(0);
    for (const seat of bots) {
        expect(seat.autoBuiltDeck).toBeNull();
        expect(seat.deckSummary).toBeNull();
        expect(seat.hasDeck).toBe(false);
    }
    expect(view.completed).toBe(false);
    // The hub's list row counts the same decks as the event page.
    const summary = await summaryOf(t);
    expect(summary.seatsWithDeck).toBe(view.seatsWithDeck);
    expect(summary.seats.some((s) => s.isBot && s.hasDeck)).toBe(false);
}

const summaryOf = (t: Table) =>
    projectEventSummary(
        t.ctx,
        t.event() as unknown as Doc<"limitedEvents">,
        "u1"
    );

/** Runs the build chain, checking that no step stores more than one deck. */
async function buildOneSeatPerStep(t: Table) {
    let before = t.decks().length;
    await t.drainBuilds(t.ctx, () => {
        const now = t.decks().length;
        expect(now - before).toBeLessThanOrEqual(1);
        before = now;
    });
}

describe("the last pick of a Draft (1 human, 7 Bots)", () => {
    /** The table one card short of the end, reached through the real picks. */
    let beforeLastPick: Tables;

    beforeAll(async () => {
        const t = openTable(
            openEvent(
                "draft",
                ["vintage-cube", "vintage-cube", "vintage-cube"],
                ["u1"]
            )
        );
        await start(t);
        while ((seatOf(t.tables, "u1").pool?.length ?? 0) < 44) {
            await run(submitPick, t.ctx, {
                eventId: EVENT_ID,
                pickId: seatOf(t.tables, "u1").currentPack![0].pickId,
            });
        }
        expect(t.queued(BUILD_JOB)).toHaveLength(0);
        beforeLastPick = structuredClone(t.tables);
    }, DRAFT_TIMEOUT_MS);

    it("submitPick completes the draft and builds no deck", async () => {
        const t = openTable(beforeLastPick);
        const [last, ...none] = seatOf(t.tables, "u1").currentPack!;
        expect(none).toHaveLength(0);
        await run(submitPick, t.ctx, {
            eventId: EVENT_ID,
            pickId: last.pickId,
        });

        expect(t.event().draftCompletedAt).toEqual(expect.any(Number));
        expect(seatOf(t.tables, "u1").pool).toHaveLength(45);
        await expectDecksRequestedNotBuilt(t, 7);

        await buildOneSeatPerStep(t);
        expect(t.decks()).toHaveLength(7);
        const view = await t.view();
        for (const seat of view.seats.filter((s) => s.isBot)) {
            expect(seat.autoBuiltDeck!.cards.length).toBeGreaterThanOrEqual(40);
            expect(seat.hasDeck).toBe(true);
        }
        expect((await summaryOf(t)).seatsWithDeck).toBe(7);
        // The human still owes a deck, so the table still waits.
        expect(t.event().status).toBe("started");
    });

    it("an Auto-Pick of the last card does the same", async () => {
        const tables = structuredClone(beforeLastPick);
        tables.limitedEvents[0].timerEnabled = true;
        const t = openTable(tables);
        const seat = seatOf(t.tables, "u1");
        await run(autoPickSeatTimeout, t.ctx, {
            eventId: EVENT_ID,
            seatIndex: seat.seatIndex,
            expectedSeq: seat.pickSeq ?? 0,
        });

        expect(t.event().draftCompletedAt).toEqual(expect.any(Number));
        await expectDecksRequestedNotBuilt(t, 7);
    });
});

describe("a Sealed table", () => {
    it("startLimitedEvent deals the Pools and builds no deck", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        expect(t.event().status).toBe("started");
        await expectDecksRequestedNotBuilt(t, 7);
        await buildOneSeatPerStep(t);
        expect(t.decks()).toHaveLength(7);
    });

    it("a Leave after Pool-final requests the dropped Seat's deck and builds none", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1", "u2"]));
        await start(t);
        await t.drainBuilds(t.ctx);
        expect(t.decks()).toHaveLength(6);

        await run(leaveLimitedEvent, t.ctx, { eventId: EVENT_ID });
        expect(t.decks()).toHaveLength(6);
        const dropped = seatOf(t.tables, "u1").seatIndex;
        expect(t.queued(BUILD_JOB)[0].args.seatIndexes).toEqual([dropped]);

        await t.drainBuilds(t.ctx);
        expect(t.decks()).toHaveLength(7);
    });

    it("deleting the deck a dropped Seat had submitted requests an Auto-Built one", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1", "u2"]));
        await start(t);
        await t.drainBuilds(t.ctx);
        const { seatIndex } = seatOf(t.tables, "u1");
        await t.submitDeck(seatIndex);
        Object.assign(t.tables.userDecks[0], { userId: "u1" });
        await run(leaveLimitedEvent, t.ctx, { eventId: EVENT_ID });
        expect(t.queued(BUILD_JOB)).toHaveLength(0);

        await run(removeDeck, t.ctx, { id: `deck-${seatIndex}` });
        await t.drainBuilds(t.ctx);
        expect(t.decks().map((d) => d.seatIndex)).toContain(seatIndex);
    });

    it("running a build step twice stores one deck and leaves it unchanged", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        const job = structuredClone(t.queued(BUILD_JOB)[0]);
        await t.runNext(t.ctx, BUILD_JOB);
        const once = structuredClone(t.decks());
        expect(once).toHaveLength(1);
        t.jobs.splice(0, t.jobs.length, job);
        await t.runNext(t.ctx, BUILD_JOB);
        expect(t.decks()).toEqual(once);
    });
});

describe("the play phase opens once, on whichever deck comes last", () => {
    async function expectPlayingOnRound1(t: Table) {
        expect(t.event().status).toBe("playing");
        const rounds = structuredClone(t.event().rounds);
        expect(rounds).toHaveLength(1);
        // Every further request finds the phase open and changes nothing.
        await openPlayPhaseIfReady(t.ctx, EVENT_ID, 99);
        while (await t.runNext(t.ctx, RECHECK_JOB));
        await t.drainBuilds(t.ctx);
        expect(t.event().rounds).toEqual(rounds);
        expect(t.decks()).toHaveLength(7);
        expect(new Set(t.decks().map((d) => d.seatIndex)).size).toBe(7);
    }

    it("the human's deck comes in while the Bots' are still building", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        await t.runNext(t.ctx, BUILD_JOB);
        expect(await t.submitDeck(0)).toBe(false);
        expect(t.event().status).toBe("started");
        await buildOneSeatPerStep(t);
        await expectPlayingOnRound1(t);
    });

    it("the human's deck comes in after the Bots'", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        await t.drainBuilds(t.ctx);
        expect(t.event().status).toBe("started");
        expect(await t.submitDeck(0)).toBe(true);
        await expectPlayingOnRound1(t);
    });
});

describe("a lost build", () => {
    it("is requested again by the recheck, and the event still reaches the play phase", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        await t.runNext(t.ctx, BUILD_JOB);
        await t.submitDeck(0);
        // Every queued build dies, as one that timed out does: not retried.
        const lose = () => {
            const kept = t.jobs.filter((j) => j.name !== BUILD_JOB);
            t.jobs.splice(0, t.jobs.length, ...kept);
        };
        lose();
        await t.runNext(t.ctx, RECHECK_JOB);
        expect(t.queued(BUILD_JOB)[0].args.seatIndexes).toHaveLength(6);
        await t.drainBuilds(t.ctx);
        expect(t.decks()).toHaveLength(7);
        expect(t.event().status).toBe("playing");
    });

    it("a lost last step is recovered too: the recheck opens the phase", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        while (t.decks().length < 7) await t.runNext(t.ctx, BUILD_JOB);
        t.tables.userDecks = [
            {
                _id: "deck-0",
                limitedEventId: EVENT_ID,
                limitedSeatId: "0",
                cards: [],
            },
        ];
        t.jobs.splice(
            0,
            t.jobs.length,
            ...t.jobs.filter((j) => j.name === RECHECK_JOB)
        );
        expect(t.event().status).toBe("started");
        await t.runNext(t.ctx, RECHECK_JOB);
        expect(t.event().status).toBe("playing");
    });

    it("one seat whose build always fails does not keep the others unbuilt", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        const poisoned = (
            t.queued(BUILD_JOB)[0].args.seatIndexes as number[]
        )[0];
        for (;;) {
            const [build] = t.queued(BUILD_JOB);
            if (build) {
                // The poisoned seat's step dies and schedules nothing.
                if ((build.args.seatIndexes as number[])[0] === poisoned)
                    t.jobs.splice(t.jobs.indexOf(build), 1);
                else await t.runNext(t.ctx, BUILD_JOB);
            } else if (!(await t.runNext(t.ctx, RECHECK_JOB))) break;
        }
        expect(t.decks()).toHaveLength(6);
        expect(t.decks().map((d) => d.seatIndex)).not.toContain(poisoned);
    });

    it("a build that never succeeds is asked for a bounded number of times, each later than the last", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        const delays: number[] = [];
        for (;;) {
            const [recheck] = t.queued(RECHECK_JOB);
            if (!recheck) break;
            delays.push(recheck.delayMs);
            expect(delays.length).toBeLessThanOrEqual(AUTO_BUILD_MAX_RECHECKS);
            await t.runNext(t.ctx, RECHECK_JOB);
        }
        expect(delays).toHaveLength(AUTO_BUILD_MAX_RECHECKS);
        expect(delays).toEqual([...new Set(delays)].sort((a, b) => a - b));
    });
});

describe("a legacy event, whose decks were never requested", () => {
    it("still shows every Bot's deck, built on demand", async () => {
        const t = openTable(openEvent("sealed", ["lea"], ["u1"]));
        await start(t);
        delete t.event().autoBuildRequestedAt;
        expect(t.decks()).toHaveLength(0);
        const bots = (await t.view()).seats.filter((s) => s.isBot);
        expect(bots).toHaveLength(7);
        for (const seat of bots) {
            expect(seat.autoBuiltDeck!.cards.length).toBeGreaterThanOrEqual(40);
            expect(seat.hasDeck).toBe(true);
        }
    });
});
