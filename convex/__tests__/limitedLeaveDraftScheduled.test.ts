// Leaving a running Draft makes no pick (issue #15273): the mutation marks the
// Seat dropped, and scheduled mutations make the picks nobody is left to make,
// a bounded number each. Made inline, the last human's Leave played the rest
// of the whole table's Draft and passed Convex's 1 s limit.
//
// Real handlers over the shared in-memory ctx. No wall-clock: the claim is how
// many picks one mutation makes, read off the Pools it stored.
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
    AUTO_DRIVEN_PICKS_PER_STEP,
    beginDraft,
    cancelLimitedEvent,
    leaveLimitedEvent,
    startLimitedEvent,
    submitPick,
} from "../limitedEvents";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";
import {
    BUILD_JOB,
    makeLimitedScheduler,
    PICKS_JOB,
} from "./fixtures/limitedScheduler.fixture";

const EVENT_ID = "event-15273" as Id<"limitedEvents">;
const SEATS = 8;
const CARDS_PER_SEAT = 45;

interface SeatRow {
    seatIndex: number;
    pool?: unknown[];
    currentPack?: { pickId: string }[];
}

function run(fn: unknown, ctx: MutationCtx, args: unknown): Promise<unknown> {
    return (
        fn as {
            _handler: (ctx: MutationCtx, args: unknown) => Promise<unknown>;
        }
    )._handler(ctx, args);
}

function openTable(humans: string[]) {
    const base = makeInMemoryDb(
        {
            users: ["u1", "u2"].map((id) => ({ _id: id, nickname: id })),
            limitedSeats: [],
            limitedEvents: [
                {
                    _id: EVENT_ID,
                    createdBy: "u1",
                    type: "draft",
                    status: "open",
                    seatCount: SEATS,
                    packSlots: ["lea", "lea", "lea"],
                    timerEnabled: false,
                    gamesFormat: "bo1",
                    seats: Array.from({ length: SEATS }, (_, seatIndex) => ({
                        seatIndex,
                        ...(humans[seatIndex] && {
                            userId: humans[seatIndex],
                            nickname: humans[seatIndex],
                        }),
                    })),
                    createdAt: 0,
                    updatedAt: 0,
                },
            ],
        },
        { identitySubject: "u1|session1" }
    );
    const jobs = makeLimitedScheduler();
    const ctx = {
        ...(base.ctx as unknown as Record<string, unknown>),
        scheduler: jobs.scheduler,
    } as unknown as MutationCtx;
    const event = () => base.tables.limitedEvents[0];
    const rows = () => base.tables.limitedSeats as unknown as SeatRow[];
    const seatIndexOf = (userId: string) =>
        (event().seats as { seatIndex: number; userId?: string }[]).find(
            (s) => s.userId === userId
        )!.seatIndex;
    const picksMade = () =>
        rows().reduce((n, r) => n + (r.pool?.length ?? 0), 0);
    return {
        ctx,
        event,
        rows,
        reads: base.reads,
        jobs: jobs.jobs,
        runNext: jobs.runNext,
        queued: (name: string) => jobs.jobs.filter((j) => j.name === name),
        rowOf: (userId: string) =>
            rows().find((r) => r.seatIndex === seatIndexOf(userId))!,
        picksMade,
        /** Runs every queued picks job; returns the most picks one step made. */
        drainPicks: async () => {
            let most = 0;
            for (let step = 0; ; step++) {
                if (step > 100) throw new Error("the picks chain never ends");
                const before = picksMade();
                if (!(await jobs.runNext(ctx, PICKS_JOB))) return most;
                most = Math.max(most, picksMade() - before);
            }
        },
    };
}

async function startedDraft(humans: string[]) {
    const t = openTable(humans);
    await run(startLimitedEvent, t.ctx, { eventId: EVENT_ID });
    return t;
}

const leave = (t: ReturnType<typeof openTable>) =>
    run(leaveLimitedEvent, t.ctx, { eventId: EVENT_ID });

describe("leaving a running Draft (issue #15273)", () => {
    it("only marks the Seat: no pick made, no Seat payload read", async () => {
        const t = await startedDraft(["u1"]);
        expect(t.queued(PICKS_JOB)).toHaveLength(0);
        const rowsBefore = structuredClone(t.rows());
        const readsBefore = t.reads.length;

        await leave(t);

        expect(t.rows()).toEqual(rowsBefore);
        expect(JSON.stringify(t.reads.slice(readsBefore))).not.toContain(
            "limitedSeats"
        );
        expect(t.event().draftCompletedAt).toBeUndefined();
        expect(t.queued(PICKS_JOB)[0].delayMs).toBe(0);
    });

    it("scheduled steps finish the Draft, a bounded number of picks each", async () => {
        const t = await startedDraft(["u1"]);
        await leave(t);
        const most = await t.drainPicks();

        expect(most).toBeGreaterThan(0);
        expect(most).toBeLessThanOrEqual(AUTO_DRIVEN_PICKS_PER_STEP);
        expect(t.event().draftCompletedAt).toEqual(expect.any(Number));
        for (const row of t.rows()) {
            expect(row.pool).toHaveLength(CARDS_PER_SEAT);
        }
        // Hands over to the deck builds: every Seat, the dropped one included.
        expect(t.queued(BUILD_JOB)[0].args.seatIndexes).toHaveLength(SEATS);
    });

    it("a lost step is retried", async () => {
        const t = await startedDraft(["u1"]);
        await leave(t);
        const first = t.jobs.findIndex((j) => j.name === PICKS_JOB);
        t.jobs.splice(first, 1);

        await t.drainPicks();
        expect(t.event().draftCompletedAt).toEqual(expect.any(Number));
    });

    it("a step on an event closed meanwhile makes no pick and ends the chain", async () => {
        const t = await startedDraft(["u1"]);
        await leave(t);
        await t.runNext(t.ctx, PICKS_JOB);
        await run(cancelLimitedEvent, t.ctx, { eventId: EVENT_ID });
        const before = t.picksMade();

        await t.drainPicks();
        expect(t.picksMade()).toBe(before);
        expect(t.event().status).toBe("finished");
    });

    it("a dropped Seat cannot pick from the pack it still holds", async () => {
        const t = await startedDraft(["u1"]);
        await leave(t);
        const pickId = t.rowOf("u1").currentPack![0].pickId;
        await expect(
            run(submitPick, t.ctx, { eventId: EVENT_ID, pickId })
        ).rejects.toThrow(/dropped/);
    });

    it("with another human seated, the steps stop at the pack they hold", async () => {
        const t = await startedDraft(["u1", "u2"]);
        await leave(t);
        await t.drainPicks();

        expect(t.event().draftCompletedAt).toBeUndefined();
        expect(t.rowOf("u1").pool!.length).toBeGreaterThan(0);
        expect(t.rowOf("u2").pool ?? []).toHaveLength(0);
        expect(t.rowOf("u2").currentPack!.length).toBeGreaterThan(0);
    });

    it("a table left empty during the intro is dealt within the same bound", async () => {
        const t = openTable(["u1"]);
        await run(startLimitedEvent, t.ctx, {
            eventId: EVENT_ID,
            withCountdown: true,
        });
        await leave(t);
        await run(beginDraft, t.ctx, { eventId: EVENT_ID });
        expect(t.picksMade()).toBeGreaterThan(0);
        expect(t.picksMade()).toBeLessThanOrEqual(AUTO_DRIVEN_PICKS_PER_STEP);

        await t.drainPicks();
        expect(t.event().draftCompletedAt).toEqual(expect.any(Number));
    });
});
