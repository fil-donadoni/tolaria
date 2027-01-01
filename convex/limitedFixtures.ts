// Seeded Limited fixtures for the `check:ui` lane (issue #2822).
//
// WHY THIS EXISTS. `bun run check:ui`'s Limited/Draft walks used to pick
// their subject by LIST POSITION — "the first three rows of whatever
// `TOLARIA_UI_EMAIL` can see" — and `listOpenLimitedEvents`
// (`convex/limitedEvents.ts`) returns every open event on the deployment to
// everyone. So the row count on `/limited`, and which SEAT the Draft Room
// walks measured, were both functions of a month of hand-made events rather
// than of the code under test: the old `check:ui` budget ceilings rotted with
// no `src/` change (the same eight FAILs were recorded twice, days apart, with
// byte-identical numbers — `docs/findings/2671-limited-list-budgets-drifted.md`).
//
// The fix is a fixture the lane CONTROLS: two events addressed by `label`,
// with a hand-pinned pack and pool, so every Limited/Draft reading is a
// function of this file plus the components. Nothing here touches the
// deployment's real events — the lane navigates to a `?label=` filtered view
// (`src/router.tsx`) whose row set is exactly these two.
//
// SHAPE, deliberately mirroring `debugScenarios:seedScenarioDirect`:
//   - an `internalMutation`, so it is reachable only with deploy access
//     (`bunx convex run` / dashboard / MCP) and never from a client — there
//     is no caller identity to gate on, the access control is "can you run
//     internal mutations against this deployment at all";
//   - UPSERT BY LABEL: re-running replaces the labelled rows rather than
//     accumulating duplicates;
//   - the written rows are DEPLOYMENT-LOCAL by design — not in git, so they
//     do not reproduce on a fresh clone. A missing fixture makes the lane
//     print UNWALKED, never fall back to walking some other event.
//
// PER RUN (issue #3626). The lane seeds this itself at bootstrap, for its own
// throwaway account, under labels carrying the run id
// (`ui-gate/<runId>/open`, `ui-gate/<runId>/draft`). Two concurrent runs
// therefore upsert DIFFERENT labels and never drop each other's rows, and the
// rows go away with the account at teardown (`convex/uiGateAccounts.ts`).
// Only a lane address is accepted: this writes events a real account would
// see in its own list.
//
// The cards are PINNED BY NAME rather than dealt by `startDraft`: a seeded
// deal is only as stable as the set's implemented card list, which grows every
// time a card ships — exactly the "the number moved and nobody can attribute
// it" failure this issue is about. A name that stops resolving throws here,
// loudly, at seed time.
import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { tryGetCardByName } from "./cards";
import { resolveCardMeta } from "./limitedCardMeta";
import { deleteSeats, saveSeats } from "./limitedSeatStore";
import { bumpActivity } from "./userActivityStore";
import {
    assignFreeSeat,
    buildEmptySeats,
    fillBotSeats,
} from "./limited/eventLogic";
import type {
    DraftPackCard,
    LimitedEventSeat,
    LimitedPoolCard,
} from "./limited/eventTypes";
import { SCORER_VERSION } from "./limited/scorerVersion";
// The labels live in a dependency-free leaf module, not here: this file is a
// registered Convex function module, so a `scripts/`-side importer of them
// would drag gitignored `convex/_generated` into every PR check. See that
// file's header (issue #2822 review round 2).
import {
    uiGateDraftLabel,
    uiGateFinalPickLabel,
    uiGateOpenLabel,
} from "./limited/uiGateFixtureLabels";
import { isLaneAccountEmail, isRunId } from "./lib/uiGateLaneAccount";

/** Alpha — a checked-in Booster Config (`convex/limited/registry.ts`) and the
 *  set every pinned card below is printed in. Only ever DISPLAYED here (the
 *  packs are hand-built, not generated), but a real code keeps the event's
 *  name and Pack Source row honest. */
const FIXTURE_SET = "lea";
const FIXTURE_SEAT_COUNT = 8;
/** `insertFixtureEvent`'s `packSlots` length — the draft's round count. */
const FIXTURE_PACK_SLOT_COUNT = 3;
/** The one card left in the final-pick fixture's last pack. */
const FIXTURE_FINAL_PICK_NAME = "Fireball";

/** A constant, so a re-seed reproduces the same event rather than a fresh
 *  shuffle. Nothing in the fixture is dealt from it — it exists because
 *  `submitPick` refuses an event with no seed, and a fixture that would break
 *  if someone clicked Pick in it is a trap. */
const FIXTURE_SEED = 20260822;

/** The 15-card booster in front of seat 0. */
const FIXTURE_PACK_NAMES = [
    "Air Elemental",
    "Bad Moon",
    "Black Knight",
    "Bog Wraith",
    "Braingeyser",
    "Counterspell",
    "Craw Wurm",
    "Dark Ritual",
    "Disenchant",
    "Dragon Whelp",
    "Drudge Skeletons",
    "Earth Elemental",
    "Elvish Archers",
    "Fire Elemental",
    "Fireball",
] as const;

/** Seat 0's already-picked pool. Sized like a real mid-draft pool: enough
 *  cards that the pool pane actually scrolls at every viewport (a two-card
 *  pool would make `draft-pool-stop`'s occlusion reading vacuous), few enough
 *  that the seeded document stays small. */
const FIXTURE_POOL_NAMES = [
    "Animate Wall",
    "Ankh of Mishra",
    "Armageddon",
    "Aspect of Wolf",
    "Basalt Monolith",
    "Benalish Hero",
    "Berserk",
    "Birds of Paradise",
    "Black Vise",
    "Blessing",
    "Blue Elemental Blast",
    "Burrowing",
    "Castle",
    "Celestial Prism",
    "Clockwork Beast",
    "Clone",
    "Cockatrice",
    "Conservator",
    "Copper Tablet",
    "Crusade",
    "Crystal Rod",
    "Death Ward",
    "Deathgrip",
    "Demonic Tutor",
] as const;

/** One pinned card as a Pool entry. Resolved through the SAME `resolveCardMeta`
 *  the pure draft engine is injected with (`convex/limitedCardMeta.ts`), so a
 *  fixture entry is byte-identical to a dealt one — including what
 *  `limitedSeatStore`'s intern/expand round-trip rebuilds it into. */
function fixturePoolCard(name: string): LimitedPoolCard {
    const def = tryGetCardByName(name);
    if (!def) {
        throw new Error(
            `ui-gate fixture card "${name}" no longer resolves in the card catalogue — ` +
                `pick a replacement in convex/limitedFixtures.ts and re-run check:ui ` +
                `over the limited-*/draft-* surfaces`
        );
    }
    const meta = resolveCardMeta(def.id);
    return {
        scryfallId: def.id,
        cardId: meta?.cardId ?? def.id,
        cardName: meta?.cardName ?? def.name,
    };
}

/** `pickId`s follow `draftEngine.ts`'s own `r<round>-p<seat>-c<idx>` shape so
 *  a stale `selectedPickId` from a previous run can never collide with a
 *  later round's card — the invariant `LimitedEventSeat.selectedPickId`
 *  documents. */
function fixturePackCard(name: string, index: number): DraftPackCard {
    return { ...fixturePoolCard(name), pickId: `r0-p0-c${index}` };
}

/** Seat 0 is the run's lane account, at a FIXED index — the seat the
 *  Draft Room walks measure. `assignFreeSeat` takes the first free index, so
 *  seating the viewer into freshly-built empty seats always yields 0; the
 *  randomisation `startLimitedEvent` performs (seat order IS pass order) is
 *  deliberately not reproduced, because a fixture that shuffles is not a
 *  fixture. */
function seatViewer(userId: Id<"users">, nickname: string): LimitedEventSeat[] {
    return assignFreeSeat(
        buildEmptySeats(FIXTURE_SEAT_COUNT),
        userId,
        nickname
    );
}

/** Drops the rows a previous seeding of this label left behind — the event,
 *  its `limitedSeats` payload and its `limitedSelections`. Only ever touches
 *  rows carrying this exact fixture label; the deployment's real events have
 *  no label at all and are never read here. */
async function dropFixture(ctx: MutationCtx, label: string): Promise<number> {
    const existing = await ctx.db
        .query("limitedEvents")
        .withIndex("by_label", (q) => q.eq("label", label))
        .collect();
    for (const event of existing) {
        await deleteSeats(ctx, event._id);
        await ctx.db.delete(event._id);
        await bumpActivity(ctx, event.createdBy, "limitedCreated", -1);
    }
    return existing.length;
}

async function insertFixtureEvent(
    ctx: MutationCtx,
    label: string,
    createdBy: Id<"users">,
    type: "draft" | "sealed",
    now: number
): Promise<Id<"limitedEvents">> {
    await bumpActivity(ctx, createdBy, "limitedCreated", 1);
    return await ctx.db.insert("limitedEvents", {
        label,
        createdBy,
        type,
        // Every fixture is inserted OPEN and moved to its final status by the
        // `saveSeats` patch below — that helper is the single writer of the
        // event's `seats` array and its seat child rows, and routing the
        // status through it keeps the two in step by construction.
        status: "open",
        seatCount: FIXTURE_SEAT_COUNT,
        packSlots: Array.from(
            { length: FIXTURE_PACK_SLOT_COUNT },
            () => FIXTURE_SET
        ),
        gamesFormat: "bo3",
        // Timer OFF: a timer-on fixture would schedule real Auto-Pick
        // mutations that mutate the seat between two lane runs, which is the
        // exact class of drift this fixture exists to remove.
        timerEnabled: false,
        seats: [],
        createdAt: now,
        updatedAt: now,
    });
}

export const seedUiGateFixtures = internalMutation({
    args: {
        /** The run's lane account (`ui-gate+<runId>@ui-gate.invalid`) — the
         *  user seated at seat 0 of both fixtures. Passed rather than derived
         *  because an internal mutation has no caller identity. */
        email: v.string(),
        /** The run the labels are scoped to (issue #3626). */
        runId: v.string(),
    },
    returns: v.object({
        openEventId: v.id("limitedEvents"),
        draftEventId: v.id("limitedEvents"),
        finalPickEventId: v.id("limitedEvents"),
        replaced: v.number(),
        packSize: v.number(),
        poolSize: v.number(),
    }),
    handler: async (ctx, args) => {
        if (!isRunId(args.runId)) {
            throw new Error(
                `"${args.runId}" is not a lane run id — refusing to seed fixtures under it`
            );
        }
        if (!isLaneAccountEmail(args.email)) {
            throw new Error(
                `"${args.email}" is not a check:ui lane account — fixtures are seeded only for the run's own throwaway account`
            );
        }
        const user = await ctx.db
            .query("users")
            .withIndex("email", (q) => q.eq("email", args.email))
            .unique();
        if (!user) {
            throw new Error(
                `No user with email "${args.email}" on this deployment — the lane registers it before seeding.`
            );
        }

        const openLabel = uiGateOpenLabel(args.runId);
        const draftLabel = uiGateDraftLabel(args.runId);
        const finalPickLabel = uiGateFinalPickLabel(args.runId);
        const now = Date.now();
        const replaced =
            (await dropFixture(ctx, openLabel)) +
            (await dropFixture(ctx, draftLabel)) +
            (await dropFixture(ctx, finalPickLabel));

        // ── Fixture 1: seating still open ────────────────────────────────
        const openEventId = await insertFixtureEvent(
            ctx,
            openLabel,
            user._id,
            "draft",
            now
        );
        await saveSeats(ctx, openEventId, seatViewer(user._id, user.nickname), {
            updatedAt: now,
        });

        // ── Fixture 2: mid-draft, live pack + non-empty pool ─────────────
        const pack = FIXTURE_PACK_NAMES.map(fixturePackCard);
        const pool = FIXTURE_POOL_NAMES.map(fixturePoolCard);
        const draftEventId = await insertFixtureEvent(
            ctx,
            draftLabel,
            user._id,
            "draft",
            now
        );
        const draftSeats = fillBotSeats(
            seatViewer(user._id, user.nickname),
            FIXTURE_SEED
        );
        draftSeats[0] = { ...draftSeats[0], currentPack: pack, pool };
        await saveSeats(ctx, draftEventId, draftSeats, {
            status: "started",
            seed: FIXTURE_SEED,
            scorerVersion: SCORER_VERSION,
            // Round 0 with one pack per seat still in circulation — the state
            // `startDraft` leaves behind (`draftPacksRemaining: seats.length`),
            // so a Pick submitted in this fixture advances the draft normally
            // instead of hitting an impossible count.
            draftRound: 0,
            draftPacksRemaining: FIXTURE_SEAT_COUNT,
            updatedAt: now,
        });

        // ── Fixture 3: the end of the draft, last pick pending ───────────
        // The LAST round's LAST pack, one card left in it, over a full-size
        // pool: `applyPick` empties that pack, takes `draftPacksRemaining` to
        // 0 on the last round of `packSlots`, and completes the draft. The
        // card's `pickId` carries the last round's index so it can never
        // collide with an earlier round's.
        const lastRound = FIXTURE_PACK_SLOT_COUNT - 1;
        const finalPickEventId = await insertFixtureEvent(
            ctx,
            finalPickLabel,
            user._id,
            "draft",
            now
        );
        const finalSeats = fillBotSeats(
            seatViewer(user._id, user.nickname),
            FIXTURE_SEED
        );
        finalSeats[0] = {
            ...finalSeats[0],
            currentPack: [
                {
                    ...fixturePoolCard(FIXTURE_FINAL_PICK_NAME),
                    pickId: `r${lastRound}-p0-c0`,
                },
            ],
            pool,
        };
        await saveSeats(ctx, finalPickEventId, finalSeats, {
            status: "started",
            seed: FIXTURE_SEED,
            scorerVersion: SCORER_VERSION,
            draftRound: lastRound,
            draftPacksRemaining: 1,
            updatedAt: now,
        });

        return {
            openEventId,
            draftEventId,
            finalPickEventId,
            replaced,
            packSize: pack.length,
            poolSize: pool.length,
        };
    },
});
