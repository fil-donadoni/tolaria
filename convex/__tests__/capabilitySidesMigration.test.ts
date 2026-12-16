// Stored Capability rows move onto their sides (ADR 0192 Amendment I, point
// 2): a `cardCapabilities` row or a frozen `limitedPickSnapshots` row saved
// with the legacy `provides`/`requires` pair is read on its sides before the
// backfill runs, and the backfill rewrites it — the cheat and trigger rows
// swapped, the judged questions following their card. Run against the shared
// in-memory ctx (no convex-test harness in this repo).
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
    loadProfileLayerRows,
    migrateCardCapabilitySides,
} from "../limited/cardProfiles";
import {
    loadPickLayerSnapshot,
    migratePickSnapshotSides,
} from "../limitedPickSnapshotStore";
import {
    makeInMemoryDb,
    type InMemoryRow,
} from "./fixtures/inMemoryDb.fixture";

type Handler<A, R> = { _handler: (ctx: MutationCtx, args: A) => Promise<R> };

const runCapabilities = (ctx: MutationCtx) =>
    (
        migrateCardCapabilitySides as unknown as Handler<
            Record<string, never>,
            { migrated: number }
        >
    )._handler(ctx, {});

const runSnapshots = (ctx: MutationCtx, cursor: string | null) =>
    (
        migratePickSnapshotSides as unknown as Handler<
            { cursor: string | null },
            { migrated: number; isDone: boolean; cursor: string }
        >
    )._handler(ctx, { cursor });

/** Animate Dead as the census stored it before the rename: the reanimation
 *  row is the one its enabler states, so it moves to the enabler side; the
 *  graveyard rows it is the payoff of stay where `requires` put them. */
const LEGACY_ANIMATE_DEAD: InMemoryRow = {
    _id: "cap-animate-dead",
    cardId: "8fd7861d-925f-4b4c-a4ab-60be6f43d50b",
    provides: [],
    requires: ["reanimatable", "self-mills"],
    reviewed: true,
    judged: ["reanimatable.requires", "self-mills.requires"],
};

/** Griselbrand as stored before the rename: what it `provides` on the
 *  reanimation and trigger rows it is the payoff of. */
const LEGACY_GRISELBRAND: InMemoryRow = {
    _id: "cap-griselbrand",
    cardId: "griselbrand",
    provides: ["reanimatable", "value-on-etb", "cheap-spell"],
    requires: [],
    reviewed: false,
};

const SIDES_ANIMATE_DEAD = {
    enabler: ["reanimatable"],
    payoff: ["self-mills"],
};
const SIDES_GRISELBRAND = {
    enabler: ["cheap-spell"],
    payoff: ["reanimatable", "value-on-etb"],
};

describe("cardCapabilities on its sides (ADR 0192 Amendment I)", () => {
    it("a legacy row reads on its sides before the backfill, the cheat and trigger rows swapped", async () => {
        const { ctx } = makeInMemoryDb({
            cardCapabilities: [LEGACY_ANIMATE_DEAD, LEGACY_GRISELBRAND],
        });
        const { capabilities } = await loadProfileLayerRows(ctx, []);
        expect(capabilities).toEqual([
            {
                cardId: LEGACY_ANIMATE_DEAD.cardId,
                ...SIDES_ANIMATE_DEAD,
                reviewed: true,
                judged: [
                    "cheat.creature-from-graveyard.enabler",
                    "in-graveyard.any.payoff",
                ],
            },
            {
                cardId: LEGACY_GRISELBRAND.cardId,
                ...SIDES_GRISELBRAND,
                reviewed: false,
            },
        ]);
    });

    it("the backfill writes the sides, drops the legacy pair, and a second run patches nothing", async () => {
        const db = makeInMemoryDb({
            cardCapabilities: [LEGACY_ANIMATE_DEAD, LEGACY_GRISELBRAND],
        });
        expect(await runCapabilities(db.ctx)).toEqual({ migrated: 2 });
        const [animateDead, griselbrand] = db.tables.cardCapabilities;
        expect(animateDead).toMatchObject({
            ...SIDES_ANIMATE_DEAD,
            judged: [
                "cheat.creature-from-graveyard.enabler",
                "in-graveyard.any.payoff",
            ],
        });
        expect(animateDead.provides).toBeUndefined();
        expect(animateDead.requires).toBeUndefined();
        expect(griselbrand).toMatchObject(SIDES_GRISELBRAND);

        const writes = db.writes.length;
        expect(await runCapabilities(db.ctx)).toEqual({ migrated: 0 });
        expect(db.writes.length).toBe(writes);
    });
});

const EVENT_ID = "event-13072" as Id<"limitedEvents">;

/** A snapshot frozen before the rename. */
const LEGACY_SNAPSHOT: InMemoryRow = {
    _id: "snapshot-13072",
    eventId: EVENT_ID,
    ratings: [],
    capabilities: [
        {
            cardId: LEGACY_GRISELBRAND.cardId,
            provides: LEGACY_GRISELBRAND.provides,
            requires: [],
            reviewed: false,
        },
    ],
    archetypes: [],
};

describe("limitedPickSnapshots on its sides (ADR 0192 Amendment I)", () => {
    it("a snapshot frozen before the rename reads on its sides", async () => {
        const { ctx } = makeInMemoryDb({
            limitedPickSnapshots: [LEGACY_SNAPSHOT],
        });
        const snapshot = await loadPickLayerSnapshot(ctx, EVENT_ID);
        expect(snapshot?.capabilities).toEqual([
            {
                cardId: LEGACY_GRISELBRAND.cardId,
                ...SIDES_GRISELBRAND,
                reviewed: false,
            },
        ]);
    });

    it("the paged backfill rewrites it once and reports the walk done", async () => {
        const db = makeInMemoryDb({
            limitedPickSnapshots: [LEGACY_SNAPSHOT],
        });
        const first = await runSnapshots(db.ctx, null);
        expect(first).toMatchObject({ migrated: 1, isDone: true });
        expect(db.tables.limitedPickSnapshots[0].capabilities).toEqual([
            {
                cardId: LEGACY_GRISELBRAND.cardId,
                ...SIDES_GRISELBRAND,
                reviewed: false,
            },
        ]);
        expect(await runSnapshots(db.ctx, null)).toMatchObject({
            migrated: 0,
            isDone: true,
        });
    });
});
