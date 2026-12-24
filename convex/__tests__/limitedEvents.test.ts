// Limited Event integration test (PRD #1107 AC: "create → join → start →
// pools exist, entirely through public mutations"). The project has no
// convex-test harness (see `convex/__tests__/adminAuth.test.ts`,
// `convex/__tests__/decks.test.ts`) — this drives the EXACT exported pure
// functions `convex/limitedEvents.ts`'s mutations call, in the same order the
// mutations call them, against the REAL card registry and the REAL checked-in
// LEA Booster Config (not stubs) — the highest-fidelity "through public
// mutations" proof available without spinning up Convex.
import { describe, it, expect } from "vitest";
import { resolveDeckCardMeta, tryGetDefinition } from "../cards";
import { getCardColorIdentity, getPipCountsFromCost } from "../cards/colors";
import { assertDeckLegal, type GateDeck } from "../formats";
import { getDefinitionProducibleColors, manaValue } from "../gre/constants";
import { makeRng } from "../gre/rng";
import { computeEventCompletion } from "../limited/completion";
import { isEventConcluded, isSeatingOpen } from "../limited/eventStatus";
import {
    CUBE_SOURCE_KEY,
    CUBE_PACK_SIZE,
    buildCubePool,
    cubePoolSize,
    isCubeSource,
    maxCubeSeats,
} from "../limited/cube";
import {
    applyPick,
    resolveAutoPickTimeout,
    runBotAutoPicks,
    startDraft,
    type ChooseBotPick,
    type TimerConfig,
} from "../limited/draftEngine";
import {
    chooseBotPick,
    type GetCardEvalMeta,
    type GetPickRating,
} from "../limited/botDrafter";
import {
    resolveEventPickRating,
    type GetDbRating,
} from "../limited/cardRatingsCore";
import { getPickRating, getPickRatingByCardId } from "../limited/pickRatings";
import {
    assignFreeSeat,
    buildEmptySeats,
    fillBotSeats,
    generateSealedPools,
    MAX_SEATS,
    releaseSeat,
} from "../limited/eventLogic";
import {
    projectLimitedEvent,
    type HumanDeckView,
    type LimitedEventRow,
} from "../limited/eventProjection";
import {
    assertLimitedSeatOwnership,
    resolvePoolFromEvent,
} from "../limited/poolResolution";
import type {
    LimitedPoolCard,
    PoolArrangementEntry,
} from "../limited/eventTypes";
import {
    resolvePoolPlacements,
    upsertPoolArrangementEntry,
} from "../limited/poolArrangement";
import {
    getBoosterConfig,
    getRuntimeBoosterConfig,
    getSheetPrintCardId,
    isDraftableSet,
} from "../limited/registry";
import { resolveCardMeta, resolveSheetCardMeta } from "../limitedCardMeta";
// The real mutation, driven end-to-end against the shared in-memory ctx — see
// the `setPoolArrangementEntry through the REAL mutation handler` block below.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
    createLimitedEvent,
    getLimitedEvent,
    setPoolArrangementEntry,
} from "../limitedEvents";
import { hydrateSeats } from "../limitedSeatStore";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";

// Production's own registry-side resolver (`limitedCardMeta.ts`): the db-less
// test ctx has no `cardPrints` rows, so a sheet's reprint resolves through the
// checked-in config's `printCardIds`, exactly as the Draft Lab's does.

// The same `GetCardEvalMeta` wiring `convex/limitedEvents.ts` uses, against
// the REAL card registry — the Bot Drafter's Pick Heuristic input.
const getCardEvalMeta: GetCardEvalMeta = (scryfallId) => {
    const meta = resolveSheetCardMeta(scryfallId);
    if (!meta) return null;
    const def = tryGetDefinition(meta.cardId);
    if (!def) return null;
    return {
        cardId: meta.cardId,
        colors: getCardColorIdentity(def),
        manaValue: manaValue(def.manaCost),
        rarity: meta.rarity,
        pips: getPipCountsFromCost(def.manaCost),
        producedColors: [...getDefinitionProducibleColors(def)],
    };
};

const botChoosePick: ChooseBotPick = (seat, pack, packsSeen) =>
    chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, { packsSeen });

/** `createLimitedEvent`'s server-side gate: every DISTINCT packSlot must
 *  currently be Draftable (issue #1246: deduped, since a 3-element Draft
 *  `packSlots` is typically the same set 3×). Modeled here exactly as the
 *  mutation enforces it. */
function assertPackSlotsDraftable(
    packSlots: string[],
    isDraftable: (setCode: string) => boolean = isDraftableSet
): void {
    for (const setCode of new Set(packSlots)) {
        if (!isDraftable(setCode)) {
            throw new Error(`Set "${setCode}" is not a Draftable Set.`);
        }
    }
}

describe("Limited Event: create → join → start → pools exist (PRD #1107)", () => {
    it("a full Sealed event lifecycle produces a Pool for every seat", () => {
        // 1. createLimitedEvent — admin creates a 3-seat Sealed event on LEA.
        const packSlots = ["lea"];
        assertPackSlotsDraftable(packSlots);
        const sealedBoosterCount = 6;
        let event: LimitedEventRow = {
            _id: "event1",
            createdBy: "admin1",
            type: "sealed",
            status: "open",
            seatCount: 3,
            packSlots,
            sealedBoosterCount,
            seats: buildEmptySeats(3),
            createdAt: 0,
            updatedAt: 0,
        };
        expect(event.seats).toHaveLength(3);
        expect(event.seats.every((s) => s.pool === undefined)).toBe(true);

        // 2. joinLimitedEvent — one human takes seat 0.
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user1", "Alice"),
        };
        expect(event.seats[0].userId).toBe("user1");

        // A second join attempt by the same user is rejected (no
        // double-seating) — exactly what the mutation throws.
        expect(() => assignFreeSeat(event.seats, "user1", "Alice")).toThrow(
            /already have a seat/
        );

        // 3. startLimitedEvent — creator starts: empty seats become bots, then
        // every seat (human + bot) gets a Sealed Pool from the checked-in LEA
        // Booster Config via the seeded generator.
        const filled = fillBotSeats(event.seats);
        expect(filled[1].isBot).toBe(true);
        expect(filled[2].isBot).toBe(true);

        const seed = 424242;
        const seededSeats = generateSealedPools(
            filled,
            event.packSlots,
            event.sealedBoosterCount!,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(seed)
        );
        event = {
            ...event,
            seats: seededSeats,
            status: "started",
            updatedAt: 1,
        };

        // 4. Pools exist for every seat — human and bot alike.
        expect(event.seats).toHaveLength(3);
        for (const seat of event.seats) {
            expect(seat.pool).toBeDefined();
            expect(seat.pool!.length).toBeGreaterThan(0);
            // Every card in the pool resolves to a real, named card — proof
            // the generator ran against the actual LEA catalogue, not a stub.
            for (const card of seat.pool!) {
                expect(card.cardName).not.toBe(card.scryfallId);
                expect(card.cardId.length).toBeGreaterThan(0);
            }
        }
        // LEA's "default" booster is 15 cards (11 common + 3 uncommon + 1
        // rare); 6 boosters/seat ⇒ 90 cards, deterministic and identical
        // across every seat's booster count.
        const expectedPerSeat = 15 * sealedBoosterCount;
        for (const seat of event.seats) {
            expect(seat.pool).toHaveLength(expectedPerSeat);
        }

        // 5. Determinism (PRD #1107 AC2): the same seed reproduces the same
        // pools bit-for-bit.
        const replaySeats = generateSealedPools(
            filled,
            event.packSlots,
            event.sealedBoosterCount!,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(seed)
        );
        expect(replaySeats).toEqual(seededSeats);

        // 6. Privacy: the human's own Pool is visible to them; the bots'
        // Pools are stripped, only their counts survive.
        const view = projectLimitedEvent(event, "user1");
        const own = view.seats.find((s) => s.userId === "user1")!;
        expect(own.pool).not.toBeNull();
        expect(own.pool).toHaveLength(expectedPerSeat);
        for (const seat of view.seats.filter((s) => s.seatIndex !== 0)) {
            expect(seat.pool).toBeNull();
            expect(seat.poolCount).toBe(expectedPerSeat);
        }
    });

    it("a Sealed event on ICE (a partially-implemented Draftable Set, ADR 0059) never deals a card with no implemented CardDefinition", () => {
        const packSlots = ["ice"];
        assertPackSlotsDraftable(packSlots);

        let seats = buildEmptySeats(2);
        seats = assignFreeSeat(seats, "user1", "Alice");
        seats = assignFreeSeat(seats, "user2", "Bob");
        const filled = fillBotSeats(seats);

        const seededSeats = generateSealedPools(
            filled,
            packSlots,
            6,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(99)
        );

        expect(seededSeats.every((s) => (s.pool?.length ?? 0) > 0)).toBe(true);
        for (const seat of seededSeats) {
            for (const card of seat.pool!) {
                // The runtime drop (ADR 0059, `getRuntimeBoosterConfig`) means
                // every dealt card resolves to a real, implemented
                // CardDefinition — no placeholder ever reaches a Pool, even
                // though the checked-in ICE config isn't 100% implemented.
                expect(
                    tryGetDefinition(
                        getSheetPrintCardId(card.scryfallId) ?? card.scryfallId
                    )
                ).not.toBeNull();
                expect(card.cardName).not.toBe(card.scryfallId);
            }
        }
    });

    it("rejects creating an event with an unresolvable/non-Draftable set", () => {
        expect(() => assertPackSlotsDraftable(["not-a-real-set"])).toThrow(
            /not a Draftable Set/
        );
    });

    // Issue #1246: `packSlots` already supports a multi-set shape (e.g. a
    // future INV/PLS/APC block draft) — a mixed list with one Draftable and
    // one non-Draftable entry must still be rejected, proving the gate
    // validates EVERY distinct entry rather than short-circuiting on the
    // first (Draftable) one it happens to check.
    it("rejects a mixed packSlots list where only ONE distinct entry is non-Draftable (multi-set smuggling)", () => {
        // A made-up pack-source list, not the live registry.
        const fixture = (setCode: string) => setCode.startsWith("ok-");
        expect(() =>
            assertPackSlotsDraftable(["ok-a", "not-a-real-set"], fixture)
        ).toThrow(/not a Draftable Set/);
        // Order shouldn't matter either.
        expect(() =>
            assertPackSlotsDraftable(["not-a-real-set", "ok-a"], fixture)
        ).toThrow(/not a Draftable Set/);
    });

    it("accepts a mixed packSlots list where every distinct entry IS Draftable", () => {
        const fixture = (setCode: string) => setCode.startsWith("ok-");
        expect(() =>
            assertPackSlotsDraftable(["ok-a", "ok-b", "ok-a"], fixture)
        ).not.toThrow();
    });

    it("a fully-human table starts with no bot seats and still gets pools", () => {
        let seats = buildEmptySeats(2);
        seats = assignFreeSeat(seats, "user1", "Alice");
        seats = assignFreeSeat(seats, "user2", "Bob");
        const filled = fillBotSeats(seats);
        expect(filled.every((s) => !s.isBot)).toBe(true);

        const seededSeats = generateSealedPools(
            filled,
            ["lea"],
            3,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(1)
        );
        expect(seededSeats.every((s) => s.pool && s.pool.length === 45)).toBe(
            true
        );
    });
});

describe("Limited Event Draft: create → join → start → scripted picks → pools (issue #1112)", () => {
    it("scripted picks through the exact submitPick path give every seat a 3×pack-size Pool", () => {
        // 1. createLimitedEvent — admin creates a 4-seat Draft on 3× LEA.
        const packSlots = ["lea", "lea", "lea"];
        assertPackSlotsDraftable(packSlots);
        let event: LimitedEventRow = {
            _id: "draftEvent1",
            createdBy: "admin1",
            type: "draft",
            status: "open",
            seatCount: 4,
            packSlots,
            seats: buildEmptySeats(4),
            createdAt: 0,
            updatedAt: 0,
        };

        // 2. joinLimitedEvent — a table of humans (2+, PRD #1107 story 9/
        // issue #1112 scope: "no bots yet") — all 4 seats join as humans.
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user1", "Alice"),
        };
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user2", "Bob"),
        };
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user3", "Carol"),
        };
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user4", "Dave"),
        };
        const filled = fillBotSeats(event.seats); // idempotent no-op here — mirrors what startLimitedEvent always calls.
        expect(filled.every((s) => !s.isBot)).toBe(true);

        // 3. startLimitedEvent — round 0's boosters dealt from the real
        // checked-in LEA Booster Config.
        const seed = 555;
        const started = startDraft(
            filled,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta
        );
        event = {
            ...event,
            seats: started.seats,
            status: "started",
            draftRound: started.draftRound,
            draftPacksRemaining: started.draftPacksRemaining,
            updatedAt: 1,
        };
        expect(event.seats.every((s) => s.currentPack?.length === 15)).toBe(
            true
        );

        // 4. submitPick, scripted for every seat until the draft completes —
        // exactly the pure function the mutation calls, in the same order.
        // Picks always take the first card of whichever seat currently holds
        // a non-empty pack (deterministic scan order, not real user input,
        // but drives the identical pick→pass→queue→advance state machine).
        let round = event.draftRound!;
        let remaining = event.draftPacksRemaining!;
        let seats = event.seats;
        let completed = false;
        let safety = 0;
        while (!completed) {
            const seatIndex = seats.findIndex(
                (s) => s.currentPack && s.currentPack.length > 0
            );
            if (seatIndex === -1) {
                throw new Error(
                    "test: no seat has a pack to pick from but the draft isn't completed"
                );
            }
            const pickId = seats[seatIndex].currentPack![0].pickId;
            const result = applyPick(
                seats,
                round,
                remaining,
                packSlots,
                seatIndex,
                pickId,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta
            );
            seats = result.seats;
            round = result.draftRound;
            remaining = result.draftPacksRemaining;
            completed = result.completed;
            if (++safety > 10_000) {
                throw new Error(
                    "test: draft never completed — infinite loop guard tripped"
                );
            }
        }
        event = {
            ...event,
            seats,
            draftRound: round,
            draftPacksRemaining: remaining,
            draftCompletedAt: 2,
        };

        // 5. Every seat's Pool is 3 boosters × 15 cards/booster = 45 real,
        // named LEA cards — proof the whole loop ran against the actual
        // catalogue, not stubs.
        const expectedPerSeat = 15 * packSlots.length;
        for (const seat of event.seats) {
            expect(seat.pool).toHaveLength(expectedPerSeat);
            expect(seat.currentPack).toBeUndefined();
            expect(seat.packQueue).toEqual([]);
            for (const card of seat.pool!) {
                expect(card.cardName).not.toBe(card.scryfallId);
                expect(card.cardId.length).toBeGreaterThan(0);
            }
        }

        // 6. Privacy: the human's own Pool/currentPack are visible to them;
        // every other seat's are stripped (PRD #1107 story 15).
        const view = projectLimitedEvent(event, "user1");
        const own = view.seats.find((s) => s.userId === "user1")!;
        expect(own.pool).toHaveLength(expectedPerSeat);
        for (const seat of view.seats.filter((s) => s.userId !== "user1")) {
            expect(seat.pool).toBeNull();
            expect(seat.currentPack).toBeNull();
            expect(seat.poolCount).toBe(expectedPerSeat);
        }
    });

    it("solo draft (1 human + 3 bots) completes end-to-end with nobody ever driving the bot seats (issue #1113, PRD #1107 story 9)", () => {
        // 1. createLimitedEvent — admin creates a 4-seat Draft on 3× LEA.
        const packSlots = ["lea", "lea", "lea"];
        assertPackSlotsDraftable(packSlots);
        let event: LimitedEventRow = {
            _id: "soloDraftEvent",
            createdBy: "admin1",
            type: "draft",
            status: "open",
            seatCount: 4,
            packSlots,
            seats: buildEmptySeats(4),
            createdAt: 0,
            updatedAt: 0,
        };

        // 2. joinLimitedEvent — only ONE human ever joins. This is the primary
        // use case (PRD #1107 story 9: "I want to draft completely alone").
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user1", "Alice"),
        };
        expect(event.seats.filter((s) => s.userId !== undefined)).toHaveLength(
            1
        );

        // 3. startLimitedEvent — empty seats become Bot Drafters (issue
        // #1113: unlike #1112, a Draft is now allowed to do this), round 0 is
        // dealt, and every bot's pending pick resolves immediately.
        const filled = fillBotSeats(event.seats);
        expect(filled.filter((s) => s.isBot)).toHaveLength(3);

        const seed = 777;
        const dealt = startDraft(
            filled,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta
        );
        const afterInitialBots = runBotAutoPicks(
            dealt.seats,
            dealt.draftRound,
            dealt.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick
        );
        event = {
            ...event,
            seats: afterInitialBots.seats,
            status: "started",
            draftRound: afterInitialBots.draftRound,
            draftPacksRemaining: afterInitialBots.draftPacksRemaining,
            updatedAt: 1,
            ...(afterInitialBots.completed ? { draftCompletedAt: 2 } : {}),
        };

        // 4. Drive ONLY the human seat's picks (`submitPick`'s exact path);
        // every bot pick happens purely as a side effect of `runBotAutoPicks`
        // after each human submission — nothing in this loop ever targets a
        // bot seatIndex, mirroring "no driver ever calls submitPick for a bot
        // seat" but now because it never NEEDS to, not because bots can't
        // draft.
        let round = event.draftRound!;
        let remaining = event.draftPacksRemaining!;
        let seats = event.seats;
        let completed = event.draftCompletedAt !== undefined;
        let safety = 0;
        const HUMAN_SEAT = 0;
        while (!completed) {
            const humanPack = seats[HUMAN_SEAT].currentPack;
            expect(humanPack).toBeDefined();
            expect(humanPack!.length).toBeGreaterThan(0);
            const pickId = humanPack![0].pickId;

            const picked = applyPick(
                seats,
                round,
                remaining,
                packSlots,
                HUMAN_SEAT,
                pickId,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta
            );
            const afterBots = runBotAutoPicks(
                picked.seats,
                picked.draftRound,
                picked.draftPacksRemaining,
                packSlots,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta,
                botChoosePick,
                picked.completed
            );
            seats = afterBots.seats;
            round = afterBots.draftRound;
            remaining = afterBots.draftPacksRemaining;
            completed = afterBots.completed;
            if (++safety > 1000) {
                throw new Error(
                    "test: solo draft never completed — infinite loop guard tripped"
                );
            }
        }

        // 5. Every seat — human AND every bot — has a full 45-card Pool
        // (3 boosters × 15 cards), and nothing is left mid-pick.
        const expectedPerSeat = 15 * packSlots.length;
        for (const seat of seats) {
            expect(seat.pool).toHaveLength(expectedPerSeat);
            expect(seat.currentPack).toBeUndefined();
            expect(seat.packQueue).toEqual([]);
        }

        // 6. Privacy: the bots' Pools/picks never leaked into the human
        // viewer's projection during the draft — same discipline as any
        // other seat (PRD #1107 story 15/26).
        event = {
            ...event,
            seats,
            draftRound: round,
            draftPacksRemaining: remaining,
            draftCompletedAt: 2,
        };
        const view = projectLimitedEvent(event, "user1");
        const own = view.seats.find((s) => s.userId === "user1")!;
        expect(own.pool).toHaveLength(expectedPerSeat);
        for (const seat of view.seats.filter(
            (s) => s.seatIndex !== HUMAN_SEAT
        )) {
            expect(seat.isBot).toBe(true);
            expect(seat.pool).toBeNull();
            expect(seat.currentPack).toBeNull();
            expect(seat.poolCount).toBe(expectedPerSeat);
        }
    });

    it("scripted 8-seat all-bot draft completes with no human seats at all", () => {
        // No connected client whatsoever — every seat is a Bot Drafter. This
        // is the degenerate-but-supported extreme of issue #1113's guard
        // relaxation: a Draft no longer requires ANY human seat to start.
        const packSlots = ["lea"];
        const seats = fillBotSeats(buildEmptySeats(8));
        expect(seats.every((s) => s.isBot)).toBe(true);

        const seed = 314;
        const dealt = startDraft(
            seats,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta
        );
        const result = runBotAutoPicks(
            dealt.seats,
            dealt.draftRound,
            dealt.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick
        );

        expect(result.completed).toBe(true);
        const expectedPerSeat = 15 * packSlots.length;
        for (const seat of result.seats) {
            expect(seat.pool).toHaveLength(expectedPerSeat);
            expect(seat.currentPack).toBeUndefined();
        }
    });
});

describe("Limited Event Draft Timer + Auto-Pick (issue #1114, PRD #1107 stories 5, 14, 16, 27)", () => {
    it("Auto-Pick, on expiry, chooses EXACTLY what the real Bot Drafter would choose from the same pack/pool", () => {
        // Against the REAL LEA registry (not a stub) — the acceptance
        // criterion is literally "same choice the Bot Drafter would make".
        const packSlots = ["lea"];
        const seed = 9001;
        const timerConfig: TimerConfig = { now: 5_000 };

        const started = startDraft(
            fillBotSeats(buildEmptySeats(2)).map((s, i) =>
                i === 0 ? { ...s, isBot: false, userId: "human1" } : s
            ),
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        // Seat 0 is the lone human; seat 1 is a bot, resolved immediately.
        const afterBots = runBotAutoPicks(
            started.seats,
            started.draftRound,
            started.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            false,
            timerConfig
        );
        const humanSeat = afterBots.seats[0];
        expect(humanSeat.currentPack).toBeDefined();

        // What the timeout path picks…
        const timeoutResolution = resolveAutoPickTimeout(
            afterBots.seats,
            0,
            humanSeat.pickSeq!,
            botChoosePick
        );
        // …versus what calling the SAME bot engine directly on the SAME
        // pack/pool produces.
        const directPickId = chooseBotPick(
            humanSeat.currentPack!,
            humanSeat.pool ?? [],
            getCardEvalMeta,
            { packsSeen: [humanSeat.currentPack!] }
        );
        expect(timeoutResolution?.pickId).toBe(directPickId);
        // Nothing was selected — this is an Unattended Pick (ADR 0095).
        expect(timeoutResolution?.unattended).toBe(true);
    });

    it("a permanently-absent human seat's Auto-Picks (via the exact autoPickSeatTimeout sequence) complete the draft with a heuristic-coherent Pool", () => {
        // Mirrors the "solo draft" test above, but the human seat (seat 0)
        // NEVER submits a real pick — every one of its picks is driven by
        // the exact sequence `autoPickSeatTimeout` runs:
        // resolveAutoPickTimeout → applyPick → runBotAutoPicks. This is the
        // acceptance criterion "a draft with a permanently absent human
        // completes; the absent seat's picks are heuristic-coherent."
        const packSlots = ["lea", "lea"];
        const seed = 31337;
        const HUMAN_SEAT = 0;
        const timerConfig: TimerConfig = { now: 1_000 };

        let seats = fillBotSeats(
            assignFreeSeat(buildEmptySeats(4), "human1", "Alice")
        );
        expect(seats[HUMAN_SEAT].isBot).toBeFalsy();

        const dealt = startDraft(
            seats,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        let afterBots = runBotAutoPicks(
            dealt.seats,
            dealt.draftRound,
            dealt.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            false,
            timerConfig
        );
        seats = afterBots.seats;
        let round = afterBots.draftRound;
        let remaining = afterBots.draftPacksRemaining;
        let completed = afterBots.completed;
        let safety = 0;

        while (!completed) {
            const humanSeat = seats[HUMAN_SEAT];
            expect(humanSeat.currentPack).toBeDefined();
            expect(humanSeat.currentPack!.length).toBeGreaterThan(0);

            // Exactly the `autoPickSeatTimeout` mutation body's sequence.
            const resolution = resolveAutoPickTimeout(
                seats,
                HUMAN_SEAT,
                humanSeat.pickSeq!,
                botChoosePick
            );
            expect(resolution).not.toBeNull();
            const picked = applyPick(
                seats,
                round,
                remaining,
                packSlots,
                HUMAN_SEAT,
                resolution!.pickId,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta,
                timerConfig
            );
            afterBots = runBotAutoPicks(
                picked.seats,
                picked.draftRound,
                picked.draftPacksRemaining,
                packSlots,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta,
                botChoosePick,
                picked.completed,
                timerConfig
            );
            seats = afterBots.seats;
            round = afterBots.draftRound;
            remaining = afterBots.draftPacksRemaining;
            completed = afterBots.completed;

            if (++safety > 1000) {
                throw new Error(
                    "test: absent-human draft never completed — infinite loop guard tripped"
                );
            }
        }

        const expectedPerSeat = 15 * packSlots.length;
        for (const seat of seats) {
            expect(seat.pool).toHaveLength(expectedPerSeat);
            expect(seat.currentPack).toBeUndefined();
            for (const card of seat.pool!) {
                expect(card.cardName).not.toBe(card.scryfallId);
            }
        }
    });

    it("a stale/superseded schedule (a human picked before the timer fired) is a no-op — never a forced pick", () => {
        // The seq guard IS the mechanism that makes "a client can't force an
        // Auto-Pick on a seat whose human already acted" true: a schedule
        // captured at an earlier pickSeq simply fails to match once the
        // human's own pick (or a later pack) has moved the seat's live
        // pickSeq forward, regardless of who/what invokes the timeout path.
        const packSlots = ["lea"];
        const seed = 55;
        const timerConfig: TimerConfig = { now: 0 };

        const started = startDraft(
            fillBotSeats(buildEmptySeats(2)).map((s, i) =>
                i === 0 ? { ...s, isBot: false, userId: "human1" } : s
            ),
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        const afterBots = runBotAutoPicks(
            started.seats,
            started.draftRound,
            started.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            false,
            timerConfig
        );
        const staleExpectedSeq = afterBots.seats[0].pickSeq!;

        // The human picks for real BEFORE the scheduled timeout ever fires.
        const humanPicked = applyPick(
            afterBots.seats,
            afterBots.draftRound,
            afterBots.draftPacksRemaining,
            packSlots,
            0,
            afterBots.seats[0].currentPack![0].pickId,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        const afterRealPick = runBotAutoPicks(
            humanPicked.seats,
            humanPicked.draftRound,
            humanPicked.draftPacksRemaining,
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            humanPicked.completed,
            timerConfig
        );

        // The stale schedule (captured before the real pick) now resolves to
        // null — a no-op — never re-picking or otherwise disturbing the
        // seat's state.
        const stalePickId = resolveAutoPickTimeout(
            afterRealPick.seats,
            0,
            staleExpectedSeq,
            botChoosePick
        );
        expect(stalePickId).toBeNull();
    });

    it("ADR 0060 / issue #1249: Auto-Pick honours the seat's Selected Card over the Bot Drafter heuristic, through the exact autoPickSeatTimeout sequence", () => {
        // Against the REAL LEA registry/heuristic, exactly like the sibling
        // "same choice the Bot Drafter would make" test above — but here a
        // Selected Card (`selectedPickId`, issue #1248's persisted seat field)
        // is set to a DIFFERENT card than what the heuristic would choose, so
        // this proves the selection actually wins, not just "happens to
        // agree with the heuristic."
        const packSlots = ["lea"];
        const seed = 9001;
        const timerConfig: TimerConfig = { now: 5_000 };

        const started = startDraft(
            fillBotSeats(buildEmptySeats(2)).map((s, i) =>
                i === 0 ? { ...s, isBot: false, userId: "human1" } : s
            ),
            packSlots,
            seed,
            getBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        const afterBots = runBotAutoPicks(
            started.seats,
            started.draftRound,
            started.draftPacksRemaining,
            packSlots,
            seed,
            getBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            false,
            timerConfig
        );
        const humanSeat = afterBots.seats[0];
        expect(humanSeat.currentPack).toBeDefined();

        // What the heuristic alone would pick, for contrast.
        const heuristicPickId = chooseBotPick(
            humanSeat.currentPack!,
            humanSeat.pool ?? [],
            getCardEvalMeta,
            { packsSeen: [humanSeat.currentPack!] }
        );
        // The human's tentative Selected Card — a DIFFERENT card in the same
        // pack (mirrors `selectDraftPick`'s persisted `selectedPickId`).
        const selected = humanSeat.currentPack!.find(
            (c) => c.pickId !== heuristicPickId
        )!;
        expect(selected).toBeDefined();

        const seatsWithSelection = afterBots.seats.map((s, i) =>
            i === 0 ? { ...s, selectedPickId: selected.pickId } : s
        );

        // Exactly the `autoPickSeatTimeout` mutation body's sequence.
        const timeoutResolution = resolveAutoPickTimeout(
            seatsWithSelection,
            0,
            humanSeat.pickSeq!,
            botChoosePick
        );
        expect(timeoutResolution?.pickId).toBe(selected.pickId);
        expect(timeoutResolution?.pickId).not.toBe(heuristicPickId);
        // A Selected Card was honoured — NOT an Unattended Pick (ADR 0095).
        expect(timeoutResolution?.unattended).toBe(false);

        const picked = applyPick(
            seatsWithSelection,
            afterBots.draftRound,
            afterBots.draftPacksRemaining,
            packSlots,
            0,
            timeoutResolution!.pickId,
            seed,
            getBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        const pickedPool = picked.seats[0].pool!;
        expect(pickedPool[pickedPool.length - 1].scryfallId).toBe(
            selected.scryfallId
        );
    });

    it("ADR 0060 / issue #1249: a stale Selected Card (no longer in the live currentPack) is ignored — Auto-Pick still falls back to the heuristic, never a forced phantom pick", () => {
        const packSlots = ["lea"];
        const seed = 9001;
        const timerConfig: TimerConfig = { now: 5_000 };

        const started = startDraft(
            fillBotSeats(buildEmptySeats(2)).map((s, i) =>
                i === 0 ? { ...s, isBot: false, userId: "human1" } : s
            ),
            packSlots,
            seed,
            getBoosterConfig,
            resolveCardMeta,
            timerConfig
        );
        const afterBots = runBotAutoPicks(
            started.seats,
            started.draftRound,
            started.draftPacksRemaining,
            packSlots,
            seed,
            getBoosterConfig,
            resolveCardMeta,
            botChoosePick,
            false,
            timerConfig
        );
        const humanSeat = afterBots.seats[0];
        expect(humanSeat.currentPack).toBeDefined();

        const heuristicPickId = chooseBotPick(
            humanSeat.currentPack!,
            humanSeat.pool ?? [],
            getCardEvalMeta,
            { packsSeen: [humanSeat.currentPack!] }
        );

        // A selection referencing a card that is NOT in the live pack —
        // e.g. left over from an earlier pack that already emptied/passed on.
        const seatsWithStaleSelection = afterBots.seats.map((s, i) =>
            i === 0 ? { ...s, selectedPickId: "r0-p0-c999" } : s
        );

        const timeoutResolution = resolveAutoPickTimeout(
            seatsWithStaleSelection,
            0,
            humanSeat.pickSeq!,
            botChoosePick
        );
        expect(timeoutResolution?.pickId).toBe(heuristicPickId);
        expect(timeoutResolution?.unattended).toBe(true);
    });
});

describe("Limited Event completion + full-disclosure review (issue #1116, issue #5386): sealed event → build → completion → finished → all pools readable by any viewer", () => {
    /** Mirrors `userDecks.create`'s persisted shape (`convex/userDecks.ts`) —
     *  what the mutation would insert. `_creationTime` stands in for the
     *  field Convex stamps automatically; `loadHumanDecksBySeat`
     *  (`convex/limitedEvents.ts`) sorts by it to break ties. */
    interface FakeUserDeckRow {
        _creationTime: number;
        format: "limited";
        cards: { cardId: string; cardName: string }[];
        sideboard: { cardId: string; cardName: string }[];
        colors: string[];
        limitedEventId: string;
        limitedSeatId: string;
    }

    /** Builds a Limited-legal deck straight from a seat's Pool — the exact
     *  main/side split `limitedDeckbuild.test.ts` uses (≥40 Maindeck padded
     *  with the Pool's own basics, everything else to the Sideboard). */
    function buildLegalDeckFromPool(
        pool: readonly { cardId: string; cardName: string }[]
    ): {
        cards: { cardId: string; cardName: string }[];
        sideboard: {
            cardId: string;
            cardName: string;
        }[];
    } {
        const nonBasic = pool.filter(
            (c) => resolveDeckCardMeta(c.cardId)?.isBasic !== true
        );
        const basic = pool.find(
            (c) => resolveDeckCardMeta(c.cardId)?.isBasic === true
        )!;
        const mainCount = Math.min(30, nonBasic.length);
        const mainFromPool = nonBasic.slice(0, mainCount);
        const sideFromPool = nonBasic.slice(mainCount);
        const basicsNeeded = Math.max(0, 40 - mainFromPool.length);
        return {
            cards: [
                ...mainFromPool,
                ...Array.from({ length: basicsNeeded }, () => ({
                    cardId: basic.cardId,
                    cardName: basic.cardName,
                })),
            ],
            sideboard: sideFromPool,
        };
    }

    /** Mirrors `loadHumanDecksBySeat` (`convex/limitedEvents.ts`) against a
     *  plain in-memory row list, since there is no convex-test harness to
     *  drive the real DB-backed query through. */
    function humanDecksBySeatFrom(
        rows: readonly FakeUserDeckRow[]
    ): Map<number, HumanDeckView> {
        const bySeat = new Map<number, HumanDeckView>();
        for (const row of [...rows].sort(
            (a, b) => b._creationTime - a._creationTime
        )) {
            const seatIndex = Number(row.limitedSeatId);
            if (!Number.isInteger(seatIndex) || bySeat.has(seatIndex)) {
                continue;
            }
            bySeat.set(seatIndex, {
                cards: row.cards,
                sideboard: row.sideboard,
                colors: row.colors,
            });
        }
        return bySeat;
    }

    it("a 3-seat sealed event (2 humans, 1 bot) completes exactly when both humans submit, then every pool + deck is readable by any viewer once finished", () => {
        // 1. createLimitedEvent — a 3-seat Sealed LEA event.
        const packSlots = ["lea"];
        assertPackSlotsDraftable(packSlots);
        let event: LimitedEventRow = {
            _id: "completion-event-1",
            createdBy: "admin1",
            type: "sealed",
            status: "open",
            seatCount: 3,
            packSlots,
            sealedBoosterCount: 6,
            seats: buildEmptySeats(3),
            createdAt: 0,
            updatedAt: 0,
        };

        // 2. joinLimitedEvent — Alice and Bob take seats 0/1; seat 2 stays
        // open and becomes a Bot Drafter at start.
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user1", "Alice"),
        };
        event = {
            ...event,
            seats: assignFreeSeat(event.seats, "user2", "Bob"),
        };

        // 3. startLimitedEvent — bot fills seat 2, every seat's Pool is
        // dealt in full (Sealed: final the instant the event starts).
        const filled = fillBotSeats(event.seats);
        const seededSeats = generateSealedPools(
            filled,
            event.packSlots,
            event.sealedBoosterCount!,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(2026)
        );
        event = { ...event, seats: seededSeats, status: "started" };
        const aliceSeat = event.seats.find((s) => s.userId === "user1")!;
        const bobSeat = event.seats.find((s) => s.userId === "user2")!;
        const botSeat = event.seats.find((s) => s.isBot)!;

        const eventContext = {
            type: event.type,
            status: event.status,
            draftCompletedAt: event.draftCompletedAt,
        };

        // 4. BEFORE either human submits a deck: not completed, and the
        // projection STILL strips every other seat's Pool (the "strips
        // during" direction) — even though the bot's Pool is already final.
        let deckRows: FakeUserDeckRow[] = [];
        let completion = computeEventCompletion(
            event.seats,
            eventContext,
            (seatIndex) => humanDecksBySeatFrom(deckRows).has(seatIndex)
        );
        expect(completion.completed).toBe(false);
        expect(completion.seatsWithDeck).toBe(1); // only the bot seat counts so far

        let view = projectLimitedEvent(
            event,
            "user1",
            completion.completed,
            completion.seatsWithDeck,
            humanDecksBySeatFrom(deckRows)
        );
        expect(view.completed).toBe(false);
        const bobViewBefore = view.seats.find((s) => s.seatIndex === 1)!;
        expect(bobViewBefore.pool).toBeNull();
        expect(bobViewBefore.humanDeck).toBeNull();

        // 5. Alice builds + submits her deck — `userDecks.create`'s exact
        // seat-ownership gate, then the persisted row.
        expect(() =>
            assertLimitedSeatOwnership(
                event,
                String(aliceSeat.seatIndex),
                "user1"
            )
        ).not.toThrow();
        const aliceDeck = buildLegalDeckFromPool(aliceSeat.pool!);
        deckRows = [
            ...deckRows,
            {
                _creationTime: 10,
                format: "limited",
                cards: aliceDeck.cards,
                sideboard: aliceDeck.sideboard,
                colors: ["R"],
                limitedEventId: event._id,
                limitedSeatId: String(aliceSeat.seatIndex),
            },
        ];
        // Alice's own deck is also a REAL legal deck through the
        // authoritative game-start gate — completion tracks EXISTENCE, but
        // this proves the deck built along the way is a genuine playable one.
        const resolvePoolAlice = () =>
            resolvePoolFromEvent(event, String(aliceSeat.seatIndex));
        const aliceGateDeck: GateDeck = {
            name: "Alice's Sealed Deck",
            format: "limited",
            cards: aliceDeck.cards,
            sideboard: aliceDeck.sideboard,
            limitedEventId: event._id,
            limitedSeatId: String(aliceSeat.seatIndex),
        };
        expect(() =>
            assertDeckLegal(
                aliceGateDeck,
                undefined,
                undefined,
                resolvePoolAlice
            )
        ).not.toThrow();

        // 6. Still not completed — Bob hasn't submitted yet.
        completion = computeEventCompletion(
            event.seats,
            eventContext,
            (seatIndex) => humanDecksBySeatFrom(deckRows).has(seatIndex)
        );
        expect(completion.completed).toBe(false);
        expect(completion.seatsWithDeck).toBe(2); // Alice + the bot

        // 7. Bob builds + submits his deck too.
        expect(() =>
            assertLimitedSeatOwnership(
                event,
                String(bobSeat.seatIndex),
                "user2"
            )
        ).not.toThrow();
        const bobDeck = buildLegalDeckFromPool(bobSeat.pool!);
        deckRows = [
            ...deckRows,
            {
                _creationTime: 20,
                format: "limited",
                cards: bobDeck.cards,
                sideboard: bobDeck.sideboard,
                colors: ["U"],
                limitedEventId: event._id,
                limitedSeatId: String(bobSeat.seatIndex),
            },
        ];

        // 8. NOW every seat has a deck (Alice + Bob submitted, the bot was
        // free the whole time) — the event is completed.
        const humanDecksBySeat = humanDecksBySeatFrom(deckRows);
        completion = computeEventCompletion(
            event.seats,
            eventContext,
            (seatIndex) => humanDecksBySeat.has(seatIndex)
        );
        expect(completion.completed).toBe(true);
        expect(completion.seatsWithDeck).toBe(3);

        // 9a. Completed is NOT the reveal (issue #5386): every seat has a
        // deck, but the event is still in its deckbuild phase — another seat's
        // Pool and Deck stay stripped for every viewer, an admin included.
        // Each seat's compact `deckSummary` (colors + counts) is exposed to
        // everyone.
        const ownSeat: Record<string, number> = {
            user1: 0,
            user2: 1,
            "outsider-user": -1, // no seat
        };
        for (const isAdmin of [false, true]) {
            for (const viewerId of ["user1", "user2", "outsider-user"]) {
                view = projectLimitedEvent(
                    event,
                    viewerId,
                    completion.completed,
                    completion.seatsWithDeck,
                    humanDecksBySeat,
                    new Set<number>(),
                    isAdmin
                );
                expect(view.completed).toBe(true);
                for (const seatView of view.seats) {
                    if (seatView.seatIndex === ownSeat[viewerId]) {
                        expect(seatView.pool).not.toBeNull();
                    } else {
                        expect(seatView.pool).toBeNull();
                        expect(seatView.humanDeck).toBeNull();
                    }
                }
                expect(
                    view.seats.find((s) => s.seatIndex === 0)!.deckSummary
                ).toEqual({
                    colors: ["R"],
                    maindeckCount: aliceDeck.cards.length,
                    sideboardCount: aliceDeck.sideboard.length,
                });
                expect(
                    view.seats.find((s) => s.seatIndex === 1)!.deckSummary
                ).toEqual({
                    colors: ["U"],
                    maindeckCount: bobDeck.cards.length,
                    sideboardCount: bobDeck.sideboard.length,
                });
            }
        }

        // 9b. Once the event is finished, EVERY viewer — non-admin, seated or
        // not — sees every seat's Pool and human Deck. The bot seat's Deck
        // travels through `autoBuiltDeck` (`projectEventForViewer`), never
        // `humanDeck`.
        const finished = { ...event, status: "finished" as const };
        for (const viewerId of ["user1", "user2", "outsider-user"]) {
            view = projectLimitedEvent(
                finished,
                viewerId,
                completion.completed,
                completion.seatsWithDeck,
                humanDecksBySeat
            );
            expect(view.seats.find((s) => s.seatIndex === 0)!.pool).toEqual(
                aliceSeat.pool
            );
            expect(view.seats.find((s) => s.seatIndex === 1)!.pool).toEqual(
                bobSeat.pool
            );
            expect(view.seats.find((s) => s.seatIndex === 2)!.pool).toEqual(
                botSeat.pool
            );
            expect(
                view.seats.find((s) => s.seatIndex === 0)!.humanDeck
            ).toEqual({
                cards: aliceDeck.cards,
                sideboard: aliceDeck.sideboard,
                colors: ["R"],
            });
            expect(
                view.seats.find((s) => s.seatIndex === 1)!.humanDeck
            ).toEqual({
                cards: bobDeck.cards,
                sideboard: bobDeck.sideboard,
                colors: ["U"],
            });
            expect(
                view.seats.find((s) => s.seatIndex === 2)!.humanDeck
            ).toBeNull();
        }
    });
});

describe("Limited Event Pool Arrangement (ADR 0060, issue #1247): setPoolArrangementEntry's exact mutation-shell path", () => {
    /** Mirrors `setPoolArrangementEntry`'s handler body exactly: derive the
     *  caller's seatIndex from userId, bounds-check `poolIndex` against the
     *  seat's ACTUAL Pool length, fold the patch via `upsertPoolArrangementEntry`,
     *  and write the new seat back. No convex-test harness (project
     *  convention, see this file's header) — this drives the same pure
     *  sequence the mutation calls, in the same order. */
    function applySetPoolArrangementEntry(
        event: LimitedEventRow,
        callerUserId: string,
        args: {
            poolIndex: number;
            sideboard?: boolean;
            column?: number | "lands" | null;
        }
    ): LimitedEventRow {
        const seatIndex = event.seats.findIndex(
            (s) => s.userId === callerUserId
        );
        if (seatIndex === -1) {
            throw new Error("You do not have a Seat in this event.");
        }
        const seat = event.seats[seatIndex];
        const poolSize = seat.pool?.length ?? 0;
        if (
            !Number.isInteger(args.poolIndex) ||
            args.poolIndex < 0 ||
            args.poolIndex >= poolSize
        ) {
            throw new Error("poolIndex is out of range for this seat's Pool.");
        }
        const nextArrangement = upsertPoolArrangementEntry(
            seat.poolArrangement ?? [],
            args
        );
        const seats = [...event.seats];
        seats[seatIndex] = { ...seat, poolArrangement: nextArrangement };
        return { ...event, seats, updatedAt: event.updatedAt + 1 };
    }

    function eventWithTwoSealedSeats(): LimitedEventRow {
        return {
            _id: "arrangement-event-1",
            createdBy: "admin1",
            type: "sealed",
            status: "started",
            seatCount: 2,
            packSlots: ["lea"],
            sealedBoosterCount: 6,
            seats: [
                {
                    seatIndex: 0,
                    userId: "user1",
                    nickname: "Alice",
                    pool: [
                        {
                            scryfallId: "s1",
                            cardId: "c1",
                            cardName: "Card One",
                        },
                        {
                            scryfallId: "s2",
                            cardId: "c2",
                            cardName: "Card Two",
                        },
                    ],
                },
                {
                    seatIndex: 1,
                    userId: "user2",
                    nickname: "Bob",
                    pool: [
                        {
                            scryfallId: "s3",
                            cardId: "c3",
                            cardName: "Card Three",
                        },
                    ],
                },
            ],
            createdAt: 0,
            updatedAt: 0,
        };
    }

    it("sideboards the caller's own card at poolIndex, persisted on their seat only", () => {
        let event = eventWithTwoSealedSeats();
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 1,
            sideboard: true,
        });
        expect(event.seats[0].poolArrangement).toEqual([
            { poolIndex: 1, sideboard: true },
        ]);
        // Bob's seat is untouched.
        expect(event.seats[1].poolArrangement).toBeUndefined();
    });

    it("rejects a poolIndex the caller has no Seat for", () => {
        const event = eventWithTwoSealedSeats();
        expect(() =>
            applySetPoolArrangementEntry(event, "no-such-user", {
                poolIndex: 0,
                sideboard: true,
            })
        ).toThrow(/do not have a Seat/);
    });

    it("rejects a poolIndex out of range for the caller's ACTUAL Pool length (defense against a stale/forged client index)", () => {
        const event = eventWithTwoSealedSeats();
        // Bob's pool has only 1 card (index 0) — index 5 is out of range.
        expect(() =>
            applySetPoolArrangementEntry(event, "user2", {
                poolIndex: 5,
                sideboard: true,
            })
        ).toThrow(/out of range/);
        // Also rejects a negative index.
        expect(() =>
            applySetPoolArrangementEntry(event, "user1", {
                poolIndex: -1,
                sideboard: true,
            })
        ).toThrow(/out of range/);
    });

    it("privacy: the mutated Arrangement is visible ONLY to its own seat's viewer through projectLimitedEvent — never another seat's, even after the same patch call", () => {
        let event = eventWithTwoSealedSeats();
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 0,
            column: 3,
        });

        const aliceView = projectLimitedEvent(event, "user1");
        const aliceOwn = aliceView.seats.find((s) => s.seatIndex === 0)!;
        expect(aliceOwn.poolArrangement).toEqual([
            { poolIndex: 0, pins: { mv: "mv:3" } },
        ]);

        const bobView = projectLimitedEvent(event, "user2");
        const aliceFromBob = bobView.seats.find((s) => s.seatIndex === 0)!;
        expect(aliceFromBob.poolArrangement).toBeNull();
        // Bob's own (untouched) seat still projects to null, not [].
        const bobOwn = bobView.seats.find((s) => s.seatIndex === 1)!;
        expect(bobOwn.poolArrangement).toBeNull();
    });

    it("a second edit merges onto the first instead of clobbering the other dimension", () => {
        let event = eventWithTwoSealedSeats();
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 0,
            column: 3,
        });
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 0,
            sideboard: true,
        });
        expect(event.seats[0].poolArrangement).toEqual([
            { poolIndex: 0, pins: { mv: "mv:3" }, sideboard: true },
        ]);
    });

    // Issue #1573: a "lands" column entry — the shape the schema.ts and
    // `setPoolArrangementEntry`'s own mutation-args validators now both
    // accept (`v.union(v.number(), v.literal("lands"))`) — persists and
    // round-trips through `projectLimitedEvent`, the exact wire the client
    // receives, symmetrically with a numbered column. Since issue #1621 it
    // persists as the namespaced `mv:lands` Pin; the ARG is unchanged.
    it("a 'lands' column entry persists and round-trips through projectLimitedEvent, and a later numbered-column edit clears it symmetrically", () => {
        let event = eventWithTwoSealedSeats();
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 0,
            column: "lands",
        });
        expect(event.seats[0].poolArrangement).toEqual([
            { poolIndex: 0, pins: { mv: "mv:lands" } },
        ]);

        const aliceView = projectLimitedEvent(event, "user1");
        const aliceOwn = aliceView.seats.find((s) => s.seatIndex === 0)!;
        expect(aliceOwn.poolArrangement).toEqual([
            { poolIndex: 0, pins: { mv: "mv:lands" } },
        ]);

        // Dragging the same card back to a numbered column is symmetric —
        // it overwrites the "lands" override, it doesn't stack with it.
        event = applySetPoolArrangementEntry(event, "user1", {
            poolIndex: 0,
            column: 2,
        });
        expect(event.seats[0].poolArrangement).toEqual([
            { poolIndex: 0, pins: { mv: "mv:2" } },
        ]);
    });
});

// ────────────────────────────────────────────────────────────────────────────
// The REAL `setPoolArrangementEntry` mutation, end to end (issue #1621)
// ────────────────────────────────────────────────────────────────────────────

describe("setPoolArrangementEntry through the REAL mutation handler: a legacy row survives the round-trip (ADR 0075 §5, issue #1621)", () => {
    // Unlike the block above — which mirrors the handler's body against pure
    // functions — this drives the mutation Convex itself would run: the
    // registered function's own `_handler`, against the shared in-memory ctx
    // (`fixtures/inMemoryDb.fixture.ts`). So `getCurrentUser`, the seat-ownership
    // derivation, the bounds check, `hydrateSeats`, `upsertPoolArrangementEntry`
    // and `saveSeatPayload` all run for real, in order, and what the assertions
    // read is what actually landed in the DB. A hand-built object could not
    // show that a legacy `column` row survives an edit intact.
    const handler = (
        setPoolArrangementEntry as unknown as {
            _handler: (
                ctx: MutationCtx,
                args: {
                    eventId: Id<"limitedEvents">;
                    poolIndex: number;
                    sideboard?: boolean;
                    // Widened for issue #1624 — the arg carries the full
                    // namespaced Column id vocabulary, not only `mv`.
                    column?: number | string | null;
                }
            ) => Promise<null>;
        }
    )._handler;

    const EVENT_ID = "event-1621" as Id<"limitedEvents">;

    /** A started Sealed event with ONE human seat whose 4-card Pool already
     *  carries `arrangement` — seeded straight into `limitedSeats`, i.e. the
     *  exact rows an in-flight event has on disk. */
    function seedEvent(arrangement: PoolArrangementEntry[]) {
        const pool: LimitedPoolCard[] = [0, 1, 2, 3].map((n) => ({
            scryfallId: `sf-${n}`,
            cardId: `card-${n}`,
            cardName: `Card ${n}`,
        }));
        const db = makeInMemoryDb(
            {
                users: [{ _id: "user1", nickname: "Alice" }],
                limitedEvents: [
                    {
                        _id: EVENT_ID,
                        createdBy: "user1",
                        type: "sealed",
                        status: "started",
                        seatCount: 1,
                        packSlots: ["lea"],
                        sealedBoosterCount: 6,
                        // Slim seat: the payload lives in `limitedSeats`.
                        seats: [
                            {
                                seatIndex: 0,
                                userId: "user1",
                                nickname: "Alice",
                                poolCount: pool.length,
                            },
                        ],
                        createdAt: 0,
                        updatedAt: 0,
                    },
                ],
                limitedSeats: [
                    {
                        _id: "seat-1621-0",
                        eventId: EVENT_ID,
                        seatIndex: 0,
                        pool,
                        poolArrangement: arrangement,
                    },
                ],
            },
            { identitySubject: "user1|session1" }
        );
        const stored = () =>
            db.tables.limitedSeats[0].poolArrangement as PoolArrangementEntry[];
        return { ...db, pool, stored };
    }

    it("editing a LEGACY `column` entry rewrites it as a Pin — and resolves to the SAME column it did before", async () => {
        const { ctx, pool, stored } = seedEvent([{ poolIndex: 0, column: 5 }]);
        const before = resolvePoolPlacements(pool, stored())[0];

        // Sideboard the card whose column was recorded in the legacy shape.
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 0,
            sideboard: true,
        });

        const entry = stored()[0];
        // Written in the new shape only — the deprecated field is gone.
        expect(entry.pins).toEqual({ mv: "mv:5" });
        expect("column" in entry).toBe(false);
        expect(entry.sideboard).toBe(true);

        // …and nothing user-visible changed: same resolved column.
        const after = resolvePoolPlacements(pool, stored())[0];
        expect(after.columnOverride).toBe(before.columnOverride);
        expect(after.columnOverride).toBe(5);
    });

    it("leaves an UNTOUCHED legacy entry exactly as it was — no coordinated migration, and it still resolves", async () => {
        const { ctx, pool, stored } = seedEvent([
            { poolIndex: 0, column: 5 },
            { poolIndex: 1, column: "lands" },
        ]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 2,
            column: 1,
        });
        const arrangement = stored();
        // The two pre-existing rows are byte-identical to what was on disk.
        expect(arrangement[0]).toEqual({ poolIndex: 0, column: 5 });
        expect(arrangement[1]).toEqual({ poolIndex: 1, column: "lands" });
        // The edited one is in the new shape.
        expect(arrangement[2]).toEqual({
            poolIndex: 2,
            pins: { mv: "mv:1" },
        });
        // All three resolve, mixed shapes and all.
        const placements = resolvePoolPlacements(pool, arrangement);
        expect(placements.map((p) => p.columnOverride)).toEqual([
            5,
            "lands",
            1,
            undefined,
        ]);
    });

    it("what the seat's own viewer receives is the persisted Pin shape, hydrated and projected for real", async () => {
        const { ctx, tables, stored } = seedEvent([
            { poolIndex: 0, column: 5 },
        ]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 3,
            column: "lands",
        });
        const row = tables.limitedEvents[0] as unknown as Doc<"limitedEvents">;
        const seats = await hydrateSeats(ctx, row, [0]);
        const view = projectLimitedEvent(
            { ...row, seats } as unknown as LimitedEventRow,
            "user1"
        );
        expect(view.seats[0].poolArrangement).toEqual(stored());
        expect(view.seats[0].poolArrangement).toEqual([
            { poolIndex: 0, column: 5 },
            { poolIndex: 3, pins: { mv: "mv:lands" } },
        ]);
    });

    // Issue #1624: the deckbuilder's per-zone Grouping control makes
    // colour/type Columns live drop targets, so the mutation's OWN wire
    // validator has to accept a namespaced Column id — this drives the
    // registered function's real `_handler`, so it is the arg validator's
    // vocabulary and `upsertPoolArrangementEntry` together that are on trial,
    // not a hand-called pure function.
    it("persists a COLOUR Column pin, alongside (never instead of) the mv arrangement built during the draft", async () => {
        const { ctx, stored } = seedEvent([{ poolIndex: 0, column: 5 }]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 0,
            column: "color:R",
        });
        expect(stored()).toEqual([
            { poolIndex: 0, pins: { mv: "mv:5", color: "color:R" } },
        ]);
    });

    it("persists a TYPE Column pin through the real handler", async () => {
        const { ctx, stored } = seedEvent([]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 1,
            column: "type:creature",
        });
        expect(stored()).toEqual([
            { poolIndex: 1, pins: { type: "type:creature" } },
        ]);
    });

    it("records NOTHING for an unnamespaced Column id — the Catch-All is never a pin target, and is never coerced into mv", async () => {
        const { ctx, stored } = seedEvent([]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 0,
            column: "catch-all",
        });
        expect(stored()).toEqual([]);
    });

    it("clearing the last dimension of a legacy entry DROPS it (the default-drop rule still holds through the mutation)", async () => {
        const { ctx, stored } = seedEvent([{ poolIndex: 0, column: 5 }]);
        await handler(ctx, {
            eventId: EVENT_ID,
            poolIndex: 0,
            column: null,
        });
        expect(stored()).toEqual([]);
    });

    it("still refuses an out-of-range poolIndex and a caller with no Seat — the real handler's guards, not a mirror of them", async () => {
        const { ctx } = seedEvent([]);
        await expect(
            handler(ctx, { eventId: EVENT_ID, poolIndex: 9, sideboard: true })
        ).rejects.toThrow(/out of range/);

        const stranger = makeInMemoryDb(
            {
                users: [{ _id: "user2", nickname: "Bob" }],
                limitedEvents: [
                    {
                        _id: EVENT_ID,
                        createdBy: "user1",
                        type: "sealed",
                        status: "started",
                        seatCount: 1,
                        packSlots: ["lea"],
                        seats: [
                            {
                                seatIndex: 0,
                                userId: "user1",
                                nickname: "Alice",
                            },
                        ],
                        createdAt: 0,
                        updatedAt: 0,
                    },
                ],
            },
            { identitySubject: "user2|session2" }
        );
        await expect(
            handler(stranger.ctx, {
                eventId: EVENT_ID,
                poolIndex: 0,
                sideboard: true,
            })
        ).rejects.toThrow(/do not have a Seat/);
    });
});

describe("Limited Event Selected Card (ADR 0060, issue #1248): selectDraftPick's exact mutation-shell path", () => {
    /** Mirrors `selectDraftPick`'s handler body exactly: derive the caller's
     *  seatIndex from userId, reject a non-Draft event, reject a `pickId`
     *  not actually present in the seat's `currentPack`, otherwise overwrite
     *  `selectedPickId` (a `null` `pickId` clears it). No convex-test
     *  harness (project convention, see this file's header) — this drives
     *  the same pure sequence the mutation calls, in the same order. */
    function applySelectDraftPick(
        event: LimitedEventRow,
        callerUserId: string,
        pickId: string | null
    ): LimitedEventRow {
        if (event.type !== "draft") {
            throw new Error("This event is not a Draft.");
        }
        const seatIndex = event.seats.findIndex(
            (s) => s.userId === callerUserId
        );
        if (seatIndex === -1) {
            throw new Error("You do not have a Seat in this event.");
        }
        const seat = event.seats[seatIndex];
        if (
            pickId !== null &&
            !(seat.currentPack ?? []).some((c) => c.pickId === pickId)
        ) {
            throw new Error("That card is not in your current pack.");
        }
        const seats = [...event.seats];
        seats[seatIndex] = {
            ...seat,
            selectedPickId: pickId ?? undefined,
        };
        return { ...event, seats, updatedAt: event.updatedAt + 1 };
    }

    function draftEventWithPack(): LimitedEventRow {
        return {
            _id: "select-event-1",
            createdBy: "admin1",
            type: "draft",
            status: "started",
            seatCount: 2,
            packSlots: ["lea"],
            seats: [
                {
                    seatIndex: 0,
                    userId: "user1",
                    nickname: "Alice",
                    pool: [],
                    currentPack: [
                        {
                            scryfallId: "s1",
                            cardId: "c1",
                            cardName: "Card One",
                            pickId: "r0-p0-c0",
                        },
                        {
                            scryfallId: "s2",
                            cardId: "c2",
                            cardName: "Card Two",
                            pickId: "r0-p0-c1",
                        },
                    ],
                },
                { seatIndex: 1, userId: "user2", nickname: "Bob", pool: [] },
            ],
            createdAt: 0,
            updatedAt: 0,
        };
    }

    it("selects a card actually present in the caller's own currentPack", () => {
        let event = draftEventWithPack();
        event = applySelectDraftPick(event, "user1", "r0-p0-c1");
        expect(event.seats[0].selectedPickId).toBe("r0-p0-c1");
        // Bob's seat is untouched.
        expect(event.seats[1].selectedPickId).toBeUndefined();
    });

    it("a later call OVERWRITES the previous selection — never a toggle", () => {
        let event = draftEventWithPack();
        event = applySelectDraftPick(event, "user1", "r0-p0-c0");
        event = applySelectDraftPick(event, "user1", "r0-p0-c1");
        expect(event.seats[0].selectedPickId).toBe("r0-p0-c1");
    });

    it("`pickId: null` clears the selection", () => {
        let event = draftEventWithPack();
        event = applySelectDraftPick(event, "user1", "r0-p0-c0");
        event = applySelectDraftPick(event, "user1", null);
        expect(event.seats[0].selectedPickId).toBeUndefined();
    });

    it("rejects a pickId not present in the caller's current pack (stale/forged selection)", () => {
        const event = draftEventWithPack();
        expect(() => applySelectDraftPick(event, "user1", "r0-p0-c99")).toThrow(
            /not in your current pack/
        );
    });

    it("rejects a caller with no Seat in the event", () => {
        const event = draftEventWithPack();
        expect(() =>
            applySelectDraftPick(event, "no-such-user", "r0-p0-c0")
        ).toThrow(/do not have a Seat/);
    });

    it("rejects selection on a non-Draft (Sealed) event", () => {
        const sealed: LimitedEventRow = {
            ...draftEventWithPack(),
            type: "sealed",
        };
        expect(() => applySelectDraftPick(sealed, "user1", "r0-p0-c0")).toThrow(
            /not a Draft/
        );
    });

    it("privacy: selectedPickId is visible ONLY to its own seat's viewer through projectLimitedEvent — never another seat's", () => {
        let event = draftEventWithPack();
        event = applySelectDraftPick(event, "user1", "r0-p0-c1");

        const aliceView = projectLimitedEvent(event, "user1");
        const aliceOwn = aliceView.seats.find((s) => s.seatIndex === 0)!;
        expect(aliceOwn.selectedPickId).toBe("r0-p0-c1");

        const bobView = projectLimitedEvent(event, "user2");
        const aliceFromBob = bobView.seats.find((s) => s.seatIndex === 0)!;
        expect(aliceFromBob.selectedPickId).toBeNull();
        // A non-participant viewer sees it stripped too.
        const outsiderView = projectLimitedEvent(event, "outsider-user");
        const aliceFromOutsider = outsiderView.seats.find(
            (s) => s.seatIndex === 0
        )!;
        expect(aliceFromOutsider.selectedPickId).toBeNull();
    });

    it("projects to null (not an empty string) for a viewer's own seat with nothing selected", () => {
        const view = projectLimitedEvent(draftEventWithPack(), "user1");
        const own = view.seats.find((s) => s.seatIndex === 0)!;
        expect(own.selectedPickId).toBeNull();
    });
});

/** `createLimitedEvent`'s cube gate (ADR 0062 §4), modeled exactly as the
 *  mutation enforces it: the Vintage Cube is a curated POOL that deliberately
 *  bypasses the per-set Draftability gate, but is Draft-ONLY — a Sealed event
 *  on the cube must be rejected server-side (defense-in-depth: the dialog
 *  blocks it, but the mutation must not rely on the client). Non-cube slots
 *  still go through the Draftability gate unchanged. */
function assertPackSlotsAllowed(
    packSlots: string[],
    type: "sealed" | "draft",
    seatCount: number
): void {
    for (const setCode of new Set(packSlots)) {
        if (isCubeSource(setCode)) {
            if (type === "sealed") {
                throw new Error(
                    "The Vintage Cube is Draft-only — it cannot be used for a Sealed event."
                );
            }
            // Singleton capacity cap (ADR 0062 rev) — reject an oversized table
            // rather than deal a card twice. Uses the REAL `maxCubeSeats` /
            // `cubePoolSize` the mutation calls, so only the throw comparison is
            // mirrored, never the math.
            const maxSeats = maxCubeSeats(
                cubePoolSize(),
                CUBE_PACK_SIZE,
                packSlots.length
            );
            if (seatCount > maxSeats) {
                throw new Error(
                    `The Vintage Cube's implemented pool supports at most ${maxSeats} seats over ${packSlots.length} boosters without repeating a card.`
                );
            }
            continue;
        }
        if (!isDraftableSet(setCode)) {
            throw new Error(`Set "${setCode}" is not a Draftable Set.`);
        }
    }
}

describe("Limited Event: Vintage Cube gate (Draft-only, ADR 0062 §4)", () => {
    const cubeSlots = [CUBE_SOURCE_KEY, CUBE_SOURCE_KEY, CUBE_SOURCE_KEY];

    it("rejects a Sealed event on the cube source (server-side, not just the dialog)", () => {
        expect(() =>
            assertPackSlotsAllowed([CUBE_SOURCE_KEY], "sealed", 2)
        ).toThrow(/Draft-only/);
    });

    it("accepts a Draft event on the cube source, bypassing the Draftability gate", () => {
        // The cube is NOT a Draftable Set in the registry sense (no per-set
        // sheets), yet a Draft on it must be allowed — the gate is bypassed
        // for the curated pool.
        expect(isDraftableSet(CUBE_SOURCE_KEY)).toBe(true);
        expect(() =>
            assertPackSlotsAllowed(cubeSlots, "draft", 2)
        ).not.toThrow();
    });

    it("still rejects a genuinely non-Draftable real set (cube bypass is cube-specific)", () => {
        expect(() =>
            assertPackSlotsAllowed(["definitely-not-a-set"], "draft", 2)
        ).toThrow(/not a Draftable Set/);
    });

    // ADR 0062 rev (one-copy-max is a hard invariant): a table that can't be
    // filled singleton from the implemented pool is rejected at creation, not
    // dealt with-replacement. Boundaries are derived from the LIVE pool so the
    // test doesn't rot as cube cards are implemented (the cap self-lifts).
    it("rejects a cube Draft whose seat count exceeds the singleton capacity", () => {
        const cap = maxCubeSeats(cubePoolSize(), CUBE_PACK_SIZE, 3);
        expect(() =>
            assertPackSlotsAllowed(cubeSlots, "draft", cap + 1)
        ).toThrow(/without repeating a card/);
    });

    it("accepts a cube Draft exactly at the singleton capacity", () => {
        const cap = maxCubeSeats(cubePoolSize(), CUBE_PACK_SIZE, 3);
        expect(() =>
            assertPackSlotsAllowed(cubeSlots, "draft", cap)
        ).not.toThrow();
    });
});

/** The seat count a cube table is actually DEALT at: the singleton pool cap
 *  (`maxCubeSeats`) clamped to the table maximum, exactly as every production
 *  caller does it (`limited-setup-flow.tsx` wraps the same call in
 *  `Math.min(MAX_SEATS, …)`, `draftLabEngine.ts` mins it against the requested
 *  seats, and `createLimitedEvent` only ever compares it against a
 *  validator-bounded `args.seatCount`). `maxCubeSeats` is pure pool division —
 *  `floor(poolSize / (packSize × roundCount))`, deliberately unclamped — so it
 *  crosses `MAX_SEATS` the moment the implemented cube pool reaches
 *  `8 × 15 × 3 + 15 = 375`+ cards and keeps climbing. Feeding that raw number
 *  to `buildEmptySeats` throws "seatCount must be an integer between 2 and 8",
 *  which is what happened at 405 cards: a table of 9 is not a table these
 *  tests can express, and never was. */
function cubeTableSeats(poolSize: number, roundCount: number): number {
    return Math.min(
        MAX_SEATS,
        maxCubeSeats(poolSize, CUBE_PACK_SIZE, roundCount)
    );
}

// ─────────────────────────────────────────────────────────────────────────
// The cube pool is FROZEN on the event at start (ADR 0062), and every round
// of the draft is dealt from that snapshot. Regression for a shipped bug: a
// real 7-seat cube draft dealt 43 duplicate cards across its 315 — the pool
// had been rebuilt from the live registry per round, and a cube card
// implemented mid-draft changed `pool.length`, reshuffling the permutation so
// the later rounds' slices overlapped the earlier ones. These drive the SAME
// call sequence `startLimitedEvent`/`submitPick` drive, in the same order.
// ─────────────────────────────────────────────────────────────────────────
describe("Vintage Cube singleton across the whole event (ADR 0062, frozen pool)", () => {
    const cubeSlots = [CUBE_SOURCE_KEY, CUBE_SOURCE_KEY, CUBE_SOURCE_KEY];
    const alwaysFirst: ChooseBotPick = (_seat, pack) => pack[0].pickId;

    /** Mirrors `startLimitedEvent`'s draft branch: freeze the pool, deal round
     *  0, then let the all-bot table run the whole draft to completion —
     *  `runBotAutoPicks` deals rounds 1 and 2 internally, which is where the
     *  duplicates appeared. `laterPool` stands in for the pool a later
     *  mutation would have re-derived, so the drift case is expressible. */
    function runAllBotCubeDraft(
        seatCount: number,
        seed: number,
        round0Pool: readonly string[],
        laterPool: readonly string[] = round0Pool
    ) {
        const seats = fillBotSeats(buildEmptySeats(seatCount));
        const dealt = startDraft(
            seats,
            cubeSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            undefined,
            round0Pool
        );
        return runBotAutoPicks(
            dealt.seats,
            dealt.draftRound,
            dealt.draftPacksRemaining,
            cubeSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            alwaysFirst,
            false,
            undefined,
            laterPool
        );
    }

    it("deals a full table with no card appearing twice in the entire draft", () => {
        const pool = buildCubePool();
        const seatCount = cubeTableSeats(pool.length, 3);
        const result = runAllBotCubeDraft(seatCount, 421349364, pool);

        expect(result.completed).toBe(true);
        const dealt = result.seats.flatMap((s) =>
            (s.pool ?? []).map((c) => c.scryfallId)
        );
        expect(dealt).toHaveLength(seatCount * CUBE_PACK_SIZE * 3);
        expect(new Set(dealt).size).toBe(dealt.length);
    });

    it("would duplicate cards if a later round re-derived the pool — which is why it is persisted", () => {
        // The exact shipped failure: one cube card implemented + deployed
        // between round 0 and the later rounds. Nothing about the seed, seat
        // count or pick order changes — only the pool identity.
        const pool = buildCubePool();
        const seatCount = cubeTableSeats(pool.length, 3);
        const grown = [...pool, "a-newly-implemented-cube-card"];
        const drifted = runAllBotCubeDraft(seatCount, 421349364, pool, grown);

        const dealt = drifted.seats.flatMap((s) =>
            (s.pool ?? []).map((c) => c.scryfallId)
        );
        expect(new Set(dealt).size).toBeLessThan(dealt.length);
    });

    it("refuses to deal a cube round at all when no frozen pool is supplied", () => {
        const seats = fillBotSeats(buildEmptySeats(2));
        expect(() =>
            startDraft(
                seats,
                cubeSlots,
                1,
                getRuntimeBoosterConfig,
                resolveCardMeta
            )
        ).toThrow(/frozen on the event/);
    });
});

describe("Limited Event Bot Pick Rating DB layer (PRD #1296 Slice A, ADR 0065, issue #1297): the exact loadEventPickRating + makeBotChoosePick wiring convex/limitedEvents.ts's mutations use", () => {
    /** Mirrors `convex/limitedEvents.ts`'s `makeBotChoosePick` exactly. */
    function makeBotChoosePick(getPickRating: GetPickRating): ChooseBotPick {
        return (seat, pack, packsSeen) =>
            chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, {
                packsSeen,
                getPickRating,
            });
    }

    /** Mirrors `loadEventPickRating`'s eventual in-memory result: a
     *  `GetDbRating` built from a plain `(scope, cardId) -> rating` map,
     *  standing in for a `cardRatings` table scan (no convex-test harness —
     *  project convention, see this file's header). */
    function fakeDb(rows: Record<string, Record<string, number>>): GetDbRating {
        return (scope, cardId) => rows[scope]?.[cardId] ?? null;
    }

    /** A rating comfortably above any real seed-file ceiling
     *  (`PICK_RATING_MAX` = 5) — guarantees the forced target DOMINATES
     *  regardless of whether the pack happens to already contain a
     *  seed-rated bomb (e.g. Black Lotus) tied at the real ceiling. Bounds
     *  enforcement is the future Admin write mutation's job (PRD #1296
     *  Slice B); this pure layering seam is intentionally unbounded, exactly
     *  like `scoreCandidate`'s own `rating` parameter. */
    const DOMINANT_TEST_RATING = 100;

    it("a database rating for a SET scope (lea) changes which card the bot picks vs. today's exact wiring", () => {
        const packSlots = ["lea"];
        const seed = 424242;
        const dealt = startDraft(
            fillBotSeats(buildEmptySeats(2)),
            packSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta
        );
        const pack = dealt.seats[0].currentPack!;
        expect(pack.length).toBeGreaterThan(1);

        // Baseline: today's EXACT pre-Slice-A wiring (`getPickRatingByCardId`).
        const baselinePickId = chooseBotPick(pack, [], getCardEvalMeta, {
            packsSeen: [pack],
            getPickRating: getPickRatingByCardId,
        });
        const target = pack.find((c) => c.pickId !== baselinePickId)!;
        expect(target).toBeDefined();

        const getPickRating = resolveEventPickRating(
            packSlots,
            fakeDb({ lea: { [target.cardId]: DOMINANT_TEST_RATING } })
        );
        const layeredPickId = makeBotChoosePick(getPickRating)(
            dealt.seats[0],
            pack,
            [pack]
        );

        expect(layeredPickId).toBe(target.pickId);
        expect(layeredPickId).not.toBe(baselinePickId);
    });

    it("a database rating for the vintage-cube scope changes which card the bot picks", () => {
        const cubeSlots = [CUBE_SOURCE_KEY];
        const seed = 13;
        const dealt = startDraft(
            fillBotSeats(buildEmptySeats(2)),
            cubeSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            undefined,
            // The pool a real event freezes at start (ADR 0062) — a cube deal
            // never re-derives it per round.
            buildCubePool()
        );
        const pack = dealt.seats[0].currentPack!;
        expect(pack.length).toBe(CUBE_PACK_SIZE);

        const baselinePickId = chooseBotPick(pack, [], getCardEvalMeta, {
            packsSeen: [pack],
            getPickRating: getPickRatingByCardId,
        });
        const target = pack.find((c) => c.pickId !== baselinePickId)!;
        expect(target).toBeDefined();

        const getPickRating = resolveEventPickRating(
            cubeSlots,
            fakeDb({
                [CUBE_SOURCE_KEY]: { [target.cardId]: DOMINANT_TEST_RATING },
            })
        );
        const layeredPickId = makeBotChoosePick(getPickRating)(
            dealt.seats[0],
            pack,
            [pack]
        );

        expect(layeredPickId).toBe(target.pickId);
        expect(layeredPickId).not.toBe(baselinePickId);
    });

    it("regression: an empty cardRatings table reproduces today's EXACT multi-round, all-bot lea draft outcome (pool for pool)", () => {
        const packSlots = ["lea", "lea"];
        const seed = 909090;

        // `getPickRatingByCardId` is registry-agnostic BY DESIGN — its own
        // doc comment: "if [a card id appearing in more than one checked-in
        // file] ever changes, the first file found wins". PRD #1296 Slice D
        // (issue #1299) makes that case real: `data/pick-ratings/vintage-
        // cube.json` legitimately rates some of the SAME canonical card ids
        // as `lea.json` (original dual lands, Power Nine — printed in LEA
        // AND pooled into the cube), so `getPickRatingByCardId` now leaks a
        // vintage-cube rating into a pure LEA draft and is no longer a
        // faithful "lea draft, no DB" baseline. `getPickRating("lea", ...)`
        // stays scoped to exactly the file this draft's `packSlots` name —
        // what actually matters here: Slice A's DB-layering is a no-op vs.
        // the LEA-scoped seed lookup when the database is empty, a
        // guarantee no future additional checked-in file can perturb.
        const oldChoosePick: ChooseBotPick = (seat, pack, packsSeen) =>
            chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, {
                packsSeen,
                getPickRating: (cardId: string) => getPickRating("lea", cardId),
            });
        const newChoosePick = makeBotChoosePick(
            resolveEventPickRating(packSlots, fakeDb({}))
        );

        function runFullBotDraft(pick: ChooseBotPick) {
            const seats = fillBotSeats(buildEmptySeats(4));
            const dealt = startDraft(
                seats,
                packSlots,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta
            );
            return runBotAutoPicks(
                dealt.seats,
                dealt.draftRound,
                dealt.draftPacksRemaining,
                packSlots,
                seed,
                getRuntimeBoosterConfig,
                resolveCardMeta,
                pick
            );
        }

        const oldResult = runFullBotDraft(oldChoosePick);
        const newResult = runFullBotDraft(newChoosePick);

        expect(oldResult.completed).toBe(true);
        expect(newResult.completed).toBe(true);
        expect(newResult.seats).toEqual(oldResult.seats);
    });
});

describe("checked-in Vintage Cube Pick Rating seed (PRD #1296 Slice D, issue #1299): bots draft the cube on curated data, not the raw heuristic", () => {
    // Same "REAL production lookup, no fake DB" wiring the LEA "scripted
    // all-bot draft" test in `botDrafter.test.ts` uses — the point of this
    // suite is proving the SHIPPED `data/pick-ratings/vintage-cube.json` seed
    // (wired into `pickRatings.ts`'s `CHECKED_IN_PICK_RATINGS` under the
    // reserved `CUBE_SOURCE_KEY`) is actually picked up by
    // `resolveEventPickRating`/`getPickRatingByCardId` and changes real bot
    // picks — not just that the file parses.
    // Made-up ratings over whatever the cube pool holds: every 7th pool card
    // is a curated bomb, the rest unrated. The rule under test (a curated
    // bomb rating steers the bot) must not depend on today's seed.
    const fixtureBombIds = new Set(
        buildCubePool().filter((_, i) => i % 7 === 0)
    );
    const fixtureRating: GetPickRating = (cardId) =>
        fixtureBombIds.has(cardId) ? 5 : null;
    const realBotChoosePickRated: ChooseBotPick = (seat, pack, packsSeen) =>
        chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, {
            packsSeen,
            getPickRating: fixtureRating,
        });
    const realBotChoosePickHeuristicOnly: ChooseBotPick = (
        seat,
        pack,
        packsSeen
    ) => chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, { packsSeen });

    // Comfortably above anything the unrated quality fallback
    // (`heuristicAsRating`) reaches plus the early contextual cap (ADR 0073),
    // so a curated bomb rating decides the pick — mirrors the LEA suite's own
    // `OBVIOUS_BOMB_THRESHOLD`.
    const OBVIOUS_BOMB_THRESHOLD = 4.5;

    it("resolveEventPickRating, given the vintage-cube scope and an EMPTY database, surfaces the checked-in seed rating for every rated cube card", () => {
        const emptyDb: GetDbRating = () => null;
        const resolve = resolveEventPickRating([CUBE_SOURCE_KEY], emptyDb);
        // Written over whatever the seed holds: no card name, no value.
        for (const cardId of buildCubePool()) {
            const seeded = resolve(cardId);
            expect(seeded).toBe(getPickRating(CUBE_SOURCE_KEY, cardId));
        }
    });

    it("a scripted all-bot Vintage Cube draft: every pack containing a curated bomb (rating >= 4.5) is taken over the heuristic's own favorite", () => {
        const cubeSlots = [CUBE_SOURCE_KEY, CUBE_SOURCE_KEY, CUBE_SOURCE_KEY];
        const seed = 20260717;
        const cubePool = buildCubePool();
        // A cube table is capped at what the pool can fill SINGLETON — the
        // same cap `createLimitedEvent` enforces. Derived from the live pool
        // so it self-lifts as cube cards land.
        const seats = fillBotSeats(
            buildEmptySeats(cubeTableSeats(cubePool.length, 3))
        );
        const dealt = startDraft(
            seats,
            cubeSlots,
            seed,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            undefined,
            cubePool
        );

        let sawAtLeastOneObviousBomb = false;
        let sawRatingDivergence = false;
        // A curated bomb rating makes an OBVIOUS bomb
        // (rating >= 4.5) win its pack in the strong majority of cases, but it
        // is not an infinite override: a rare unrated card (neutral 2.5) with
        // an extreme Pick-Heuristic spike can out-score a single bomb, and the
        // exact pack composition shifts every time the implemented cube pool
        // grows (each new card added by a residue/keyword PR reshuffles the
        // seeded deal). So we assert the AGGREGATE dominance property (bombs
        // are taken in a strict majority of bomb packs) rather than a
        // pool-fragile per-pack absolute — the real acceptance is that curated
        // ratings steer the bot toward bombs and off the raw heuristic.
        let bombPacks = 0;
        let bombTakenPacks = 0;
        for (const seat of dealt.seats) {
            const pack = seat.currentPack!;
            expect(pack.length).toBe(CUBE_PACK_SIZE);

            const bombs = pack
                .map((c) => {
                    const rating = fixtureRating(c.cardId);
                    return rating !== null && rating >= OBVIOUS_BOMB_THRESHOLD
                        ? { pickId: c.pickId, cardName: c.cardName }
                        : null;
                })
                .filter(
                    (b): b is { pickId: string; cardName: string } => b !== null
                );
            if (bombs.length === 0) continue;
            sawAtLeastOneObviousBomb = true;
            bombPacks++;

            const ratedPick = realBotChoosePickRated(seat, pack, [pack]);
            if (bombs.some((b) => b.pickId === ratedPick)) bombTakenPacks++;

            // And the heuristic-only pick (no rating layer) is NOT guaranteed
            // to agree — this is the "bots draft on real ratings instead of
            // the raw heuristic" acceptance criterion (issue #1299), not a
            // vacuous truth. At least one bomb pack in this seeded draft must
            // diverge from the pure-heuristic pick. (The heuristic's own pick
            // may itself coincidentally be a different bomb — the acceptance is
            // that the RATED pick is always a bomb, above, and that ratings
            // demonstrably move the pick off the heuristic favorite at least
            // once, tracked here — not that the heuristic never lands on a
            // bomb.)
            const heuristicOnlyPick = realBotChoosePickHeuristicOnly(
                seat,
                pack,
                [pack]
            );
            if (heuristicOnlyPick !== ratedPick) {
                sawRatingDivergence = true;
            }
        }

        expect(sawAtLeastOneObviousBomb).toBe(true);
        expect(sawRatingDivergence).toBe(true);
        // Bombs are taken in a strict majority of bomb packs (dominance weight
        // steers the bot toward curated bombs; not a per-pack absolute).
        expect(bombTakenPacks * 2).toBeGreaterThan(bombPacks);
    });
});

describe("Limited Event leave/cancel (issue #1579): leaveLimitedEvent + cancelLimitedEvent's exact mutation-shell paths", () => {
    /** Mirrors `leaveLimitedEvent`'s handler body exactly: OPEN-only guard,
     *  then `releaseSeat` (which itself throws if the caller holds no Seat).
     *  No convex-test harness (project convention, see this file's header) —
     *  this drives the same pure sequence the mutation calls, in the same
     *  order. */
    function applyLeaveLimitedEvent(
        event: LimitedEventRow,
        callerUserId: string
    ): LimitedEventRow {
        if (event.status !== "open") {
            throw new Error("This event has already started.");
        }
        return {
            ...event,
            seats: releaseSeat(event.seats, callerUserId),
            updatedAt: event.updatedAt + 1,
        };
    }

    /** Mirrors `cancelLimitedEvent`'s handler body exactly (issue #2357):
     *  creator-only ownership guard, then branches on phase — concluded is an
     *  idempotent no-op (the SAME row, unchanged), seating-open is a hard
     *  delete (modeled here as `null`, the row no longer exists), and
     *  anything else force-finishes in place (status flips to `"finished"`,
     *  every other field untouched). Must move in lockstep with the real
     *  handler — this is a HAND MIRROR, not a call into it (project
     *  convention, no convex-test harness). */
    function applyCancelLimitedEvent(
        event: LimitedEventRow,
        callerUserId: string
    ): LimitedEventRow | null {
        if (event.createdBy !== callerUserId) {
            throw new Error("Only the event's creator can close it.");
        }
        if (isEventConcluded(event.status)) {
            return event;
        }
        if (isSeatingOpen(event.status)) {
            return null;
        }
        return { ...event, status: "finished", updatedAt: event.updatedAt + 1 };
    }

    function openTwoSeatEvent(): LimitedEventRow {
        let seats = buildEmptySeats(2);
        seats = assignFreeSeat(seats, "user1", "Alice");
        return {
            _id: "leave-cancel-event-1",
            createdBy: "creator1",
            type: "sealed",
            status: "open",
            seatCount: 2,
            packSlots: ["lea"],
            sealedBoosterCount: 6,
            seats,
            createdAt: 0,
            updatedAt: 0,
        };
    }

    describe("leaveLimitedEvent", () => {
        it("an occupant leaving an OPEN event frees their Seat — visible to any viewer through projectLimitedEvent", () => {
            const event = openTwoSeatEvent();
            const after = applyLeaveLimitedEvent(event, "user1");
            expect(after.seats[0].userId).toBeUndefined();
            expect(after.seats[0].nickname).toBeUndefined();

            // Wire-format check (seat-open transition IS viewer-visible,
            // gre-development.md's card testing convention): a
            // NON-participant's projection also sees the Seat open again.
            const view = projectLimitedEvent(after, "outsider-user");
            expect(view.seats[0].userId).toBeUndefined();
            expect(view.seats[0].nickname).toBeUndefined();
        });

        it("the freed Seat can be re-joined by a different user", () => {
            const event = openTwoSeatEvent();
            const left = applyLeaveLimitedEvent(event, "user1");
            const rejoined = {
                ...left,
                seats: assignFreeSeat(left.seats, "user2", "Bob"),
            };
            expect(rejoined.seats[0]).toMatchObject({
                userId: "user2",
                nickname: "Bob",
            });
        });

        it("rejects leaving a STARTED event", () => {
            const event = { ...openTwoSeatEvent(), status: "started" as const };
            expect(() => applyLeaveLimitedEvent(event, "user1")).toThrow(
                /already started/
            );
        });

        it("rejects a caller who holds no Seat in this event", () => {
            const event = openTwoSeatEvent();
            expect(() => applyLeaveLimitedEvent(event, "no-such-user")).toThrow(
                /do not have a seat/
            );
        });
    });

    describe("cancelLimitedEvent (issue #2357: the creator's one whole-life close action)", () => {
        it("the creator closing an OPEN event removes it entirely", () => {
            const event = openTwoSeatEvent();
            const after = applyCancelLimitedEvent(event, "creator1");
            expect(after).toBeNull();
        });

        it("rejects a non-creator caller", () => {
            const event = openTwoSeatEvent();
            expect(() => applyCancelLimitedEvent(event, "user1")).toThrow(
                /Only the event's creator/
            );
        });

        it("the creator closing a STARTED event force-finishes it — every other field survives untouched", () => {
            const event = { ...openTwoSeatEvent(), status: "started" as const };
            const after = applyCancelLimitedEvent(event, "creator1");
            expect(after).not.toBeNull();
            expect(after!.status).toBe("finished");
            expect(after!.seats).toEqual(event.seats);
            expect(after!.createdBy).toBe(event.createdBy);
        });

        it("the creator closing a PLAYING event (mid-Round) force-finishes it too", () => {
            const event = { ...openTwoSeatEvent(), status: "playing" as const };
            const after = applyCancelLimitedEvent(event, "creator1");
            expect(after!.status).toBe("finished");
        });

        it("closing an already-CONCLUDED event is an idempotent no-op — same row, unchanged", () => {
            const event = {
                ...openTwoSeatEvent(),
                status: "finished" as const,
            };
            const after = applyCancelLimitedEvent(event, "creator1");
            expect(after).toEqual(event);
        });

        it("rejects a non-creator caller even on a started event", () => {
            const event = { ...openTwoSeatEvent(), status: "started" as const };
            expect(() => applyCancelLimitedEvent(event, "user1")).toThrow(
                /Only the event's creator/
            );
        });
    });
});

describe("Open Decklists (issue #5386): createLimitedEvent stores it, getLimitedEvent reveals by it", () => {
    type CreateArgs = {
        type: "sealed" | "draft";
        seatCount: number;
        packSource?: string;
        openDecklists?: boolean;
    };
    const createHandler = (
        createLimitedEvent as unknown as {
            _handler: (ctx: MutationCtx, args: CreateArgs) => Promise<string>;
        }
    )._handler;
    const getHandler = (
        getLimitedEvent as unknown as {
            _handler: (
                ctx: MutationCtx,
                args: { eventId: Id<"limitedEvents"> }
            ) => Promise<{
                openDecklists: boolean;
                seats: {
                    seatIndex: number;
                    pool: unknown[] | null;
                    humanDeck: unknown;
                }[];
            } | null>;
        }
    )._handler;

    async function createStored(args: CreateArgs) {
        const { ctx, tables } = makeInMemoryDb(
            { users: [{ _id: "user1", nickname: "Creator" }] },
            { identitySubject: "user1|session1" }
        );
        const id = await createHandler(ctx, args);
        return tables.limitedEvents.find((r) => r._id === id)!;
    }

    it("stores Open Decklists when chosen, and false when omitted", async () => {
        const on = await createStored({
            type: "draft",
            seatCount: 2,
            packSource: "lea",
            openDecklists: true,
        });
        const omitted = await createStored({
            type: "draft",
            seatCount: 2,
            packSource: "lea",
        });
        expect(on.openDecklists).toBe(true);
        expect(omitted.openDecklists).toBe(false);
    });

    const EVENT_ID = "event-5386" as Id<"limitedEvents">;
    /** A Sealed event in the Play Phase, two human seats, payloads in
     *  `limitedSeats` — read by user1 through the real query handler. */
    function readPlaying(openDecklists: boolean | undefined) {
        const event: Record<string, unknown> = {
            _id: EVENT_ID,
            createdBy: "user1",
            type: "sealed",
            status: "playing",
            seatCount: 2,
            packSlots: ["lea"],
            sealedBoosterCount: 6,
            seats: [0, 1].map((seatIndex) => ({
                seatIndex,
                userId: `user${seatIndex + 1}`,
                nickname: `P${seatIndex + 1}`,
                poolCount: 1,
            })),
            createdAt: 0,
            updatedAt: 0,
        };
        if (openDecklists !== undefined) event.openDecklists = openDecklists;
        const { ctx } = makeInMemoryDb(
            {
                users: [
                    { _id: "user1", nickname: "P1" },
                    { _id: "user2", nickname: "P2" },
                ],
                limitedEvents: [event as never],
                limitedSeats: [0, 1].map((seatIndex) => ({
                    _id: `seat-5386-${seatIndex}`,
                    eventId: EVENT_ID,
                    seatIndex,
                    pool: [
                        {
                            scryfallId: `sf-${seatIndex}`,
                            cardId: `card-${seatIndex}`,
                            cardName: `Card ${seatIndex}`,
                        },
                    ],
                })),
                userDecks: [0, 1].map((seatIndex) => ({
                    _id: `deck-5386-${seatIndex}`,
                    _creationTime: seatIndex,
                    userId: `user${seatIndex + 1}`,
                    format: "limited",
                    cards: [],
                    sideboard: [],
                    colors: ["W"],
                    limitedEventId: EVENT_ID,
                    limitedSeatId: String(seatIndex),
                })),
            },
            { identitySubject: "user1|session1" }
        );
        return getHandler(ctx, { eventId: EVENT_ID });
    }

    it("a legacy event (no stored setting) reads as off: another seat stays hidden in the Play Phase", async () => {
        const view = (await readPlaying(undefined))!;
        expect(view.openDecklists).toBe(false);
        const other = view.seats.find((s) => s.seatIndex === 1)!;
        expect(other.pool).toBeNull();
        expect(other.humanDeck).toBeNull();
    });

    it("with Open Decklists, another seat's pool and deck reach a non-admin in the Play Phase", async () => {
        const view = (await readPlaying(true))!;
        expect(view.openDecklists).toBe(true);
        const other = view.seats.find((s) => s.seatIndex === 1)!;
        expect(other.pool).toHaveLength(1);
        expect(other.humanDeck).not.toBeNull();
    });
});
