// The time bank (issue #11994): a search that ends before its preset's cap
// credits the difference to the game; a later search still contested at its
// cap draws on it and goes on, up to the preset's ceiling. Every search here
// runs on a scripted clock — each read advances it by a fixed step — so the
// caps are deterministic counts of clock reads, never wall-clock.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { searchWithTrace, type SearchBudget } from "../search";
import {
    DIFFICULTY_BUDGETS,
    LONGEST_SEARCH_TIME_MS,
    SEARCH_CEILING_CAPS,
    searchCeilingMs,
} from "../difficulty";
import {
    EMPTY_SEARCH_BANK,
    bankLoanMs,
    lendFromBank,
    settleBank,
    type BankEntry,
    type SearchBank,
} from "../searchBank";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const BOLT = getCardByName("Lightning Bolt").id;
const MOUNTAIN = getCardByName("Mountain").id;
const GIANT = getCardByName("Hill Giant").id; // 3/3

const SEED = 12345;
/** A preset of the scripted clock's scale: its cap, in clock reads, far
 *  below what its iterations would take. */
const PRESET: SearchBudget = { iterations: 1320, timeMs: 1000 };
const CAP_MS = PRESET.timeMs!;

/** A clock that advances `step` milliseconds per read. */
function scriptedClock(step = 1): () => number {
    let t = 0;
    return () => (t += step);
}

/** Bot p2 at 3 life, a 3/3 attacking, Bolt in hand: bolting the attacker is
 *  the only survival, so the search settles before its cap. */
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

type Decision = "settled" | "contested";

/** One decision of a game: lend from `bank`, search, settle what it spent. */
function decide(
    bank: SearchBank,
    decision: Decision,
    preset: SearchBudget = PRESET,
    step = 1
) {
    const loanMs = bankLoanMs(bank, preset);
    const budget = { ...lendFromBank(bank, preset), now: scriptedClock(step) };
    const { trace, move } =
        decision === "settled"
            ? searchWithTrace(survivalByBolt(), "p2", budget, SEED)
            : searchWithTrace(twoIdenticalLands(), "p1", budget, SEED);
    const settled = settleBank(bank, preset, loanMs, trace!.elapsedMs);
    return { trace: trace!, move, loanMs, ...settled };
}

describe("the time bank — credit earned early, drawn by a contested search (issue #11994)", () => {
    it("two early-stopped searches fund a contested one past its cap by the credit earned", () => {
        let bank = EMPTY_SEARCH_BANK;
        const first = decide(bank, "settled");
        bank = first.bank;
        const second = decide(bank, "settled");
        bank = second.bank;
        expect(first.trace.stoppedBy).toBe("settled");
        expect(second.trace.stoppedBy).toBe("settled");
        const earned = first.entry.earnedMs + second.entry.earnedMs;
        expect(earned).toBeGreaterThan(0);
        expect(bank.creditMs).toBe(earned);
        // Less than the ceiling lifts the cap by: the whole credit is lent.
        expect(earned).toBeLessThan(searchCeilingMs(PRESET)! - CAP_MS);

        const contested = decide(bank, "contested");
        expect(contested.loanMs).toBe(earned);
        expect(contested.trace.stoppedBy).toBe("time");
        // Past its cap by the credit, ending on the first read past it.
        expect(contested.trace.elapsedMs).toBeGreaterThanOrEqual(
            CAP_MS + earned
        );
        expect(contested.trace.elapsedMs).toBeLessThanOrEqual(
            CAP_MS + earned + 1
        );
        expect(contested.entry.extended).toBe(true);
        expect(contested.entry.spentMs).toBe(earned);
        expect(contested.bank.creditMs).toBe(0);
    });

    it("never runs a contested search past the ceiling — 16.6 s at expert", () => {
        const expert = DIFFICULTY_BUDGETS.expert;
        expect(searchCeilingMs(expert)).toBe(16_600);
        expect(LONGEST_SEARCH_TIME_MS).toBe(16_600);
        // Far more credit than the ceiling admits.
        const rich: SearchBank = { creditMs: 10 * expert.timeMs! };
        expect(bankLoanMs(rich, expert)).toBe(
            (SEARCH_CEILING_CAPS - 1) * expert.timeMs!
        );
        // Slow enough that the clock, not the iteration ceiling, ends both.
        const step = 50;
        const unlent = decide(EMPTY_SEARCH_BANK, "contested", expert, step);
        const lent = decide(rich, "contested", expert, step);
        expect(lent.trace.stoppedBy).toBe("time");
        expect(lent.move).not.toBeNull();
        // It ends at the ceiling as an unlent search ends at its cap: on the
        // first clock read past it, never later.
        const overrun = unlent.trace.elapsedMs - expert.timeMs!;
        expect(lent.trace.elapsedMs).toBeGreaterThanOrEqual(16_600);
        expect(lent.trace.elapsedMs - 16_600).toBeLessThanOrEqual(overrun);
        expect(lent.bank.creditMs).toBe(
            rich.creditMs - (lent.trace.elapsedMs - expert.timeMs!)
        );
    });

    it("a contested search with an empty bank stops at its preset's cap, as today", () => {
        const banked = decide(EMPTY_SEARCH_BANK, "contested");
        const today = searchWithTrace(
            twoIdenticalLands(),
            "p1",
            { ...PRESET, now: scriptedClock() },
            SEED
        );
        expect(banked.loanMs).toBe(0);
        expect(banked.trace.stoppedBy).toBe("time");
        expect(banked.trace.elapsedMs).toBe(today.trace!.elapsedMs);
        expect(banked.trace.iterationsCompleted).toBe(
            today.trace!.iterationsCompleted
        );
        expect(banked.move).toEqual(today.move);
        expect(banked.entry.extended).toBe(false);
    });

    it("a search that settles before its cap leaves a loan undrawn", () => {
        const lent = searchWithTrace(
            survivalByBolt(),
            "p2",
            { ...PRESET, loanMs: CAP_MS, now: scriptedClock() },
            SEED
        );
        const unlent = searchWithTrace(
            survivalByBolt(),
            "p2",
            { ...PRESET, now: scriptedClock() },
            SEED
        );
        expect(lent.trace!.stoppedBy).toBe("settled");
        expect(lent.trace!.elapsedMs).toBe(unlent.trace!.elapsedMs);
        expect(lent.trace!.iterationsCompleted).toBe(
            unlent.trace!.iterationsCompleted
        );
        expect(lent.move).toEqual(unlent.move);
    });
});

describe("the time bank — a game's total search time (issue #11994)", () => {
    it("never exceeds the searches times the preset's cap, beyond each search's overrun past what it was granted", () => {
        const script: Decision[] = [
            "settled",
            "contested",
            "settled",
            "settled",
            "contested",
            "contested",
            "settled",
            "contested",
        ];
        let bank = EMPTY_SEARCH_BANK;
        const entries: (BankEntry & { spent: number; granted: number })[] = [];
        for (const decision of script) {
            const d = decide(bank, decision);
            expect(d.bank.creditMs).toBeGreaterThanOrEqual(0);
            entries.push({
                ...d.entry,
                spent: d.trace.elapsedMs,
                granted: CAP_MS + d.loanMs,
            });
            bank = d.bank;
        }
        // The bank lent: at least one contested search ran past its cap.
        expect(entries.some((e) => e.extended)).toBe(true);
        const total = entries.reduce((sum, e) => sum + e.spent, 0);
        const unfunded = entries.reduce((sum, e) => sum + e.unfundedMs, 0);
        expect(total).toBeLessThanOrEqual(script.length * CAP_MS + unfunded);
        // What the credit did not pay is only a search's overrun past the
        // cap it was granted — never a loan the credit did not hold.
        for (const e of entries) {
            expect(e.unfundedMs).toBeLessThanOrEqual(
                Math.max(0, e.spent - e.granted)
            );
        }
    });
});

describe("the time bank — the fixed-iteration path is untouched (issue #11994)", () => {
    it("lends nothing to an untimed budget and credits it nothing", () => {
        const untimed: SearchBudget = { iterations: 200 };
        const rich: SearchBank = { creditMs: 5000 };
        expect(bankLoanMs(rich, untimed)).toBe(0);
        expect(lendFromBank(rich, untimed)).toBe(untimed);
        expect(settleBank(rich, untimed, 0, 10).bank).toBe(rich);
    });

    it("an untimed search with a loan answers exactly as without one, and never reads the clock for it", () => {
        const plain = searchWithTrace(
            twoIdenticalLands(),
            "p1",
            { iterations: 200 },
            SEED
        );
        let reads = 0;
        const lent = searchWithTrace(
            twoIdenticalLands(),
            "p1",
            { iterations: 200, loanMs: 50, now: () => ++reads },
            SEED
        );
        // Once at the start, once for `elapsedMs`: no cap, no deadline.
        expect(reads).toBe(2);
        expect(lent.move).toEqual(plain.move);
        expect(lent.trace!.stoppedBy).toBe(plain.trace!.stoppedBy);
        expect(lent.trace!.iterationsCompleted).toBe(
            plain.trace!.iterationsCompleted
        );
        expect(lent.trace!.candidates).toEqual(plain.trace!.candidates);
    });
});
