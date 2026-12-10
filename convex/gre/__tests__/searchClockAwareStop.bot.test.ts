// The clock-aware early stop (issue #11993): under a time cap, the settle
// rule's "iterations that remain" are the smaller of the iteration budget's
// remainder and what the clock still allows at the search's measured rate
// (`clockAwareRemaining`). Every search here runs on a scripted clock — each
// read advances it by one millisecond — so the time cap is a deterministic
// count of clock reads, never wall-clock.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    CLOCK_RATE_MIN_SEARCH_SHARE,
    clockAwareRemaining,
    searchWithTrace,
} from "../search";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const BOLT = getCardByName("Lightning Bolt").id;
const MOUNTAIN = getCardByName("Mountain").id;
const GIANT = getCardByName("Hill Giant").id; // 3/3

const SEED = 12345;
/** `expert`'s iteration count: far more than the scripted cap allows. */
const ITERATIONS = 1320;
/** The scripted cap, in clock reads. */
const CAP_MS = 1000;

/** A clock that advances one millisecond per read. */
function scriptedClock(): () => number {
    let t = 0;
    return () => ++t;
}

/** Bot p2 at 3 life, a 3/3 attacking, Bolt in hand: bolting the attacker is
 *  the only survival, so the root pick is dominant (the early stop's own
 *  fixture in `decisionTrace.bot.test.ts`). */
function survivalByBolt() {
    return makeState({
        phase: "DECLARE_BLOCKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p2",
        players: [
            makePlayer("p1", {
                life: 6,
                battlefield: [
                    makeInstance(GIANT, {
                        controllerId: "p1",
                        ownerId: "p1",
                        id: "ogre",
                        isSummoningSick: false,
                        isAttacking: true,
                        isTapped: true,
                    }),
                ],
            }),
            makePlayer("p2", {
                name: "Bot",
                life: 3,
                hand: [
                    makeInstance(BOLT, {
                        controllerId: "p2",
                        ownerId: "p2",
                        id: "bolt1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(MOUNTAIN, {
                        controllerId: "p2",
                        ownerId: "p2",
                        id: "m1",
                    }),
                ],
            }),
        ],
        combat: {
            attackerIds: ["ogre"],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: true,
        },
    });
}

/** Two identical lands to play: outcome-equal, never settled. */
function twoIdenticalLands() {
    return makeState({
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                name: "Bot",
                hand: ["m1", "m2"].map((id) =>
                    makeInstance(MOUNTAIN, {
                        controllerId: "p1",
                        ownerId: "p1",
                        id,
                        zone: "hand",
                    })
                ),
            }),
            makePlayer("p2", { name: "You" }),
        ],
    });
}

describe("clock-aware early stop — a timed search (issue #11993)", () => {
    it('stops "settled" before its time cap on a dominant pick', () => {
        const { trace, move } = searchWithTrace(
            survivalByBolt(),
            "p2",
            { iterations: ITERATIONS, timeMs: CAP_MS, now: scriptedClock() },
            SEED
        );
        expect(trace!.stoppedBy).toBe("settled");
        expect(trace!.elapsedMs).toBeLessThan(CAP_MS);
        expect(trace!.iterationsCompleted).toBeLessThan(ITERATIONS);
        // The settled pick is the right one: bolt the attacker.
        expect(move?.kind).toBe("cast-spell");
        if (move?.kind !== "cast-spell") throw new Error("kind");
        expect(move.targets[0]?.id).toBe("ogre");
    });

    it("runs to the time cap on a contested root", () => {
        const { trace } = searchWithTrace(
            twoIdenticalLands(),
            "p1",
            { iterations: ITERATIONS, timeMs: CAP_MS, now: scriptedClock() },
            SEED
        );
        expect(trace!.stoppedBy).toBe("time");
        expect(trace!.elapsedMs).toBeGreaterThanOrEqual(CAP_MS);
    });
});

describe("clock-aware early stop — an untimed search is untouched (issue #11993)", () => {
    it("reads the clock only to time itself, and answers as with no clock", () => {
        let reads = 0;
        const now = () => ++reads;
        const timedOnlyForStats = searchWithTrace(
            survivalByBolt(),
            "p2",
            { iterations: 200, now },
            SEED
        );
        // Once at the start, once for `elapsedMs`: never per iteration.
        expect(reads).toBe(2);
        const plain = searchWithTrace(
            survivalByBolt(),
            "p2",
            { iterations: 200 },
            SEED
        );
        expect(timedOnlyForStats.move).toEqual(plain.move);
        expect(timedOnlyForStats.trace!.stoppedBy).toBe(plain.trace!.stoppedBy);
        expect(timedOnlyForStats.trace!.iterationsCompleted).toBe(
            plain.trace!.iterationsCompleted
        );
    });
});

describe("clockAwareRemaining — the iterations a timed search can still run (issue #11993)", () => {
    it("is the clock's estimate at the measured rate, rounded up, when the budget allows more", () => {
        // 100 iterations in 2000 of 8300 ms: 6300 ms left at 0.05 per ms.
        expect(clockAwareRemaining(1220, 100, 2000, 8300)).toBe(315);
        expect(clockAwareRemaining(1220, 100, 2001, 8300)).toBe(315);
    });

    it("is the budget's remainder when that is the smaller", () => {
        expect(clockAwareRemaining(50, 100, 2000, 8300)).toBe(50);
    });

    it("keeps the budget's remainder while the rate is still unreliable", () => {
        // 10 iterations in 100 of 8300 ms projects 820 more: 10 is 1.2% of
        // the search, under the share the rate is trusted from.
        expect(10 / (10 + 820)).toBeLessThan(CLOCK_RATE_MIN_SEARCH_SHARE);
        expect(clockAwareRemaining(1310, 10, 100, 8300)).toBe(1310);
        // Nothing measured yet: no rate at all.
        expect(clockAwareRemaining(1320, 0, 0, 8300)).toBe(1320);
        expect(clockAwareRemaining(1319, 1, 0, 8300)).toBe(1319);
    });

    it("trusts the rate from the measured share on", () => {
        // 30 iterations in 3000 of 8300 ms: 53 more, 30 of 83 = 36%.
        expect(clockAwareRemaining(1290, 30, 3000, 8300)).toBe(53);
        // Exactly at the share: 10 done, 90 left.
        expect(clockAwareRemaining(1310, 10, 1000, 10000)).toBe(90);
    });
});
