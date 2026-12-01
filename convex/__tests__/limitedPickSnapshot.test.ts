// The frozen pick layer of a Limited Draft (issue #10902): the round-0 deal
// stores the event's `cardRatings` / `cardCapabilities` / `cardArchetypes`
// rows, kept to the cards it can deal, in ONE `limitedPickSnapshots` row, and
// every later pick reads that row instead of collecting the scope tables.
//
// Read-set and equivalence properties, so the real `startLimitedEvent` /
// `submitPick` handlers run against the shared in-memory ctx (no convex-test
// harness in this repo).
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { startLimitedEvent, submitPick } from "../limitedEvents";
import {
    makeInMemoryDb,
    type InMemoryRow,
} from "./fixtures/inMemoryDb.fixture";
import { buildCubePool } from "../limited/cube";
import type { LimitedEventSeat } from "../limited/eventTypes";

const EVENT_ID = "event-10902" as Id<"limitedEvents">;
// Two rounds: a whole draft, including a round deal after the start, at
// two-thirds of a three-round draft's cost.
const PACK_SLOTS = ["vintage-cube", "vintage-cube"];
/** A whole draft runs every Bot pick through the real handlers. */
const DRAFT_TIMEOUT_MS = 120_000;
const SCOPE_TABLES = ["cardRatings", "cardArchetypes", "cardCapabilities"];

type Handler<A> = { _handler: (ctx: MutationCtx, args: A) => Promise<null> };
const runStart = (ctx: MutationCtx) =>
    (
        startLimitedEvent as unknown as Handler<{
            eventId: Id<"limitedEvents">;
        }>
    )._handler(ctx, { eventId: EVENT_ID });
const runSubmit = (ctx: MutationCtx, pickId: string) =>
    (
        submitPick as unknown as Handler<{
            eventId: Id<"limitedEvents">;
            pickId: string;
        }>
    )._handler(ctx, { eventId: EVENT_ID, pickId });

/** Database overrides strong enough to move Bot picks: an inverted rating
 *  for a slice of the cube (its best cards rated 0, the rest 5), Archetype
 *  and Capability rows for some pool cards, and a Capability row for a card
 *  outside the cube (which the snapshot must drop). */
function overrideRows(): Record<string, InMemoryRow[]> {
    const pool = buildCubePool();
    const cardRatings = pool.slice(0, 300).map((cardId, i) => ({
        _id: `rating-${i}`,
        scope: "vintage-cube",
        cardId,
        rating: i % 2 === 0 ? 0 : 5,
    }));
    const cardArchetypes = pool.slice(0, 60).map((cardId, i) => ({
        _id: `arch-${i}`,
        scope: "vintage-cube",
        cardId,
        archetypes: ["aggro"],
        reviewed: true,
        rationale: "a long census rationale",
    }));
    const cardCapabilities = [
        ...pool.slice(60, 120).map((cardId, i) => ({
            _id: `cap-${i}`,
            cardId,
            provides: ["cheap-spell"],
            requires: [],
            reviewed: true,
            rationale: "a long census rationale",
        })),
        {
            _id: "cap-outside",
            cardId: "not-in-this-cube",
            provides: ["cheap-spell"],
            requires: [],
            reviewed: true,
        },
    ];
    return { cardRatings, cardArchetypes, cardCapabilities };
}

function makeCtx(overrides: Record<string, InMemoryRow[]> = overrideRows()) {
    const base = makeInMemoryDb(
        {
            users: [{ _id: "u1", nickname: "Alice" }],
            limitedEvents: [
                {
                    _id: EVENT_ID,
                    createdBy: "u1",
                    type: "draft",
                    status: "open",
                    name: "Snapshot draft",
                    seatCount: 4,
                    packSlots: PACK_SLOTS,
                    timerEnabled: false,
                    seats: [
                        { seatIndex: 0, userId: "u1", nickname: "Alice" },
                        { seatIndex: 1 },
                        { seatIndex: 2 },
                        { seatIndex: 3 },
                    ],
                    createdAt: 0,
                    updatedAt: 0,
                },
            ],
            limitedSeats: [],
            ...overrides,
        },
        { identitySubject: "u1|session1" }
    );
    const ctx = {
        ...(base.ctx as unknown as Record<string, unknown>),
        scheduler: { runAfter: async () => {} },
    } as unknown as MutationCtx;
    return { ctx, tables: base.tables, reads: base.reads };
}

function storedSeat(tables: Record<string, InMemoryRow[]>, seatIndex: number) {
    const slim = (tables.limitedEvents[0].seats as Record<string, unknown>[])[
        seatIndex
    ];
    const payload = (tables.limitedSeats ?? []).find(
        (r) => r.seatIndex === seatIndex
    );
    return { ...slim, ...(payload ?? {}) } as Record<string, unknown> &
        LimitedEventSeat;
}

function humanIndex(tables: Record<string, InMemoryRow[]>): number {
    return (tables.limitedEvents[0].seats as { userId?: string }[]).findIndex(
        (s) => s.userId === "u1"
    );
}

/** Drafts to the end, the human always taking the first card of its pack;
 *  `afterStart` runs between the start and the first pick. Returns every
 *  seat's Pool, in pick order. */
async function draftToEnd(
    afterStart: (tables: Record<string, InMemoryRow[]>) => void = () => {},
    overrides?: Record<string, InMemoryRow[]>
) {
    const { ctx, tables } = makeCtx(overrides);
    await runStart(ctx);
    afterStart(tables);
    for (let guard = 0; guard < 100; guard++) {
        if (tables.limitedEvents[0].draftCompletedAt !== undefined) break;
        const human = storedSeat(tables, humanIndex(tables));
        await runSubmit(ctx, human.currentPack![0].pickId);
    }
    expect(tables.limitedEvents[0].draftCompletedAt).toBeDefined();
    return [0, 1, 2, 3].map((i) =>
        (storedSeat(tables, i).pool ?? []).map((c) => c.scryfallId)
    );
}

describe("the frozen pick layer of a Draft (issue #10902)", () => {
    // The event seed (`freshSeed`) and seat shuffle read `Math.random`: pinned,
    // so two drafts compared below deal the same packs to the same seats.
    beforeEach(() => {
        vi.spyOn(Math, "random").mockReturnValue(0.37);
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("the round-0 deal stores the event's override rows, kept to its cards, rationale dropped", async () => {
        const { ctx, tables } = makeCtx();
        await runStart(ctx);
        const rows = tables.limitedPickSnapshots ?? [];
        expect(rows).toHaveLength(1);
        const snapshot = rows[0] as unknown as {
            eventId: string;
            ratings: unknown[];
            capabilities: { cardId: string; rationale?: string }[];
            archetypes: { rationale?: string }[];
        };
        expect(snapshot.eventId).toBe(EVENT_ID);
        expect(snapshot.ratings).toHaveLength(300);
        expect(snapshot.archetypes).toHaveLength(60);
        expect(snapshot.capabilities).toHaveLength(60);
        expect(
            snapshot.capabilities.some((c) => c.cardId === "not-in-this-cube")
        ).toBe(false);
        expect(JSON.stringify(snapshot)).not.toContain("rationale");
    });

    it("a pick on a snapshotted event reads no scope table, and the snapshot once", async () => {
        const { ctx, tables, reads } = makeCtx();
        await runStart(ctx);
        reads.length = 0;
        await runSubmit(
            ctx,
            storedSeat(tables, humanIndex(tables)).currentPack![0].pickId
        );
        const tablesRead = reads.map((r) => r.table);
        for (const table of SCOPE_TABLES) {
            expect(tablesRead).not.toContain(table);
        }
        expect(
            tablesRead.filter((t) => t === "limitedPickSnapshots")
        ).toHaveLength(1);
    });

    it(
        "Bot picks over a full draft are identical with and without the snapshot when no rating changed",
        async () => {
            const withSnapshot = await draftToEnd();
            // An event started before the snapshot existed: no row, so every
            // pick after round 0 reads the live scope tables.
            const legacy = await draftToEnd((tables) => {
                tables.limitedPickSnapshots = [];
            });
            expect(withSnapshot).toEqual(legacy);
            expect(
                withSnapshot.every(
                    (pool) =>
                        pool.length === 15 * PACK_SLOTS.length &&
                        pool.every((id) => typeof id === "string")
                )
            ).toBe(true);
        },
        DRAFT_TIMEOUT_MS
    );

    it(
        "the override rows move Bot picks (the equivalence above is not vacuous)",
        async () => {
            expect(await draftToEnd(() => {}, {})).not.toEqual(
                await draftToEnd()
            );
        },
        DRAFT_TIMEOUT_MS
    );

    it(
        "an edit after start reaches a legacy event's picks but never a snapshotted one's",
        async () => {
            const invert = (tables: Record<string, InMemoryRow[]>) => {
                for (const row of tables.cardRatings) {
                    row.rating = row.rating === 0 ? 5 : 0;
                }
            };
            const baseline = await draftToEnd();
            const edited = await draftToEnd(invert);
            expect(edited).toEqual(baseline);
            const legacyEdited = await draftToEnd((tables) => {
                tables.limitedPickSnapshots = [];
                invert(tables);
            });
            expect(legacyEdited).not.toEqual(baseline);
        },
        DRAFT_TIMEOUT_MS
    );
});
