import { describe, it, expect } from "vitest";
import { LADDER_PAIRINGS, type LadderPairing } from "../lib/ladder/pairings";
import {
    buildGamePlan,
    buildHeader,
    filterGamePlan,
    headerMismatches,
    parseRunFile,
    remainingGames,
    orientationZeroOnly,
    toGameRecordFields,
    TIER_SEEDS,
    LADDER_ITERATIONS,
    type LadderGameRecord,
} from "../lib/ladder/plan";
import {
    selectPairingIndices,
    type LadderFilterSpec,
} from "../lib/ladder/filter";
import { PRESET_DECKS } from "../../convex/deckPresets";

/**
 * Ladder run plan — the determinism contract of decision #1895 §2 (issue
 * #1924): derived seeds, paired games, exact resume. These are the properties
 * a strength verdict rests on, so they are pinned here rather than trusted.
 */

const K_SMOKE = TIER_SEEDS.smoke;

// Made-up registry: the plan/filter rules are checked on this, never on the
// live LADDER_PAIRINGS, which the owner may edit (issue #14386).
const FIXTURE_PAIRINGS: LadderPairing[] = [
    { deckA: "d-a", deckB: "d-b", dynamics: ["race"], rung: "R0" },
    { deckA: "d-c", deckB: "d-d", dynamics: ["race", "combo"], rung: "R0" },
    { deckA: "d-e", deckB: "d-f", dynamics: ["stack"], rung: "R1" },
    { deckA: "d-g", deckB: "d-h", dynamics: ["combo"], rung: "R1" },
    { deckA: "d-i", deckB: "d-j", dynamics: ["stack"], rung: "R1" },
    { deckA: "d-k", deckB: "d-l", dynamics: ["combo"], rung: "R2" },
    { deckA: "d-m", deckB: "d-n", dynamics: ["race"], rung: "R2" },
];

function record(gameIndex: number): LadderGameRecord {
    return {
        kind: "game",
        gameIndex,
        pairingIndex: 0,
        seedIndex: 0,
        orientation: 0,
        deckSeat0: "a",
        deckSeat1: "b",
        seed: 1,
        candidateSeat: "S1",
        winnerSeat: "S0",
        candidateWon: false,
        reason: "life",
        turns: 9,
        plies: 100,
        ms: 1,
    };
}

describe("ladder pairing registry (decision #1895 §1)", () => {
    it("every row is tagged with a rung", () => {
        for (const row of LADDER_PAIRINGS) {
            expect(row.rung).toBeDefined();
        }
    });

    it("every row references existing preset decks and declares dynamics", () => {
        const presetIds = new Set(PRESET_DECKS.map((d) => d.presetId));
        for (const row of LADDER_PAIRINGS) {
            expect(presetIds.has(row.deckA), `deckA ${row.deckA}`).toBe(true);
            expect(presetIds.has(row.deckB), `deckB ${row.deckB}`).toBe(true);
            expect(row.dynamics.length).toBeGreaterThan(0);
        }
    });
});

describe("ladder game plan (decision #1895 §2)", () => {
    it("tier sizes: pairings × seeds × 2 orientations, at the full pool", () => {
        // Registry-size-independent on purpose (issue #2689 grew the pool
        // from 6 to 17 rows) — the formula is the thing under test, not a
        // hardcoded pool size.
        expect(
            buildGamePlan(FIXTURE_PAIRINGS, TIER_SEEDS.smoke, 1).length
        ).toBe(FIXTURE_PAIRINGS.length * TIER_SEEDS.smoke * 2);
        expect(
            buildGamePlan(FIXTURE_PAIRINGS, TIER_SEEDS.decision, 1).length
        ).toBe(FIXTURE_PAIRINGS.length * TIER_SEEDS.decision * 2);
    });

    it("derives seeds as baseSeed + pairing*K + seedIndex", () => {
        const plan = buildGamePlan(FIXTURE_PAIRINGS, K_SMOKE, 100);
        for (const g of plan) {
            expect(g.seed).toBe(100 + g.pairingIndex * K_SMOKE + g.seedIndex);
        }
    });

    it("pairs games: both orientations share seed and seating, agents swap", () => {
        const plan = buildGamePlan(FIXTURE_PAIRINGS, K_SMOKE, 7);
        for (let i = 0; i < plan.length; i += 2) {
            const [a, b] = [plan[i], plan[i + 1]];
            expect(a.seed).toBe(b.seed);
            expect(a.deckSeat0).toBe(b.deckSeat0);
            expect(a.deckSeat1).toBe(b.deckSeat1);
            expect(a.candidateSeat).toBe("S1"); // orientation 0
            expect(b.candidateSeat).toBe("S0"); // orientation 1
        }
    });

    it("alternates deck seating by seed parity so both decks play on the play", () => {
        const plan = buildGamePlan(FIXTURE_PAIRINGS, 2, 1);
        const p1 = plan.filter((g) => g.pairingIndex === 1);
        expect(p1[0].deckSeat0).toBe(FIXTURE_PAIRINGS[1].deckA);
        expect(p1[2].deckSeat0).toBe(FIXTURE_PAIRINGS[1].deckB);
    });

    it("is bit-deterministic: same inputs, identical plan", () => {
        expect(
            JSON.stringify(buildGamePlan(FIXTURE_PAIRINGS, K_SMOKE, 42))
        ).toBe(JSON.stringify(buildGamePlan(FIXTURE_PAIRINGS, K_SMOKE, 42)));
    });
});

describe("ladder resume (decision #1895 §3)", () => {
    const header = buildHeader(
        "smoke",
        1,
        null,
        LADDER_ITERATIONS,
        FIXTURE_PAIRINGS
    );

    it("remainingGames returns exactly the not-yet-played entries, in order", () => {
        const plan = buildGamePlan(FIXTURE_PAIRINGS, K_SMOKE, 1);
        const rest = remainingGames(plan, [record(0), record(2)]);
        expect(rest.length).toBe(plan.length - 2);
        expect(rest[0].gameIndex).toBe(1);
        expect(rest[1].gameIndex).toBe(3);
    });

    it("parseRunFile reads header + records and tolerates a torn tail line", () => {
        const lines = [
            JSON.stringify(header),
            JSON.stringify(record(0)),
            '{"kind":"game","gameIndex":1,"trunc', // crash mid-append
        ];
        const parsed = parseRunFile(lines);
        expect(parsed.header.tier).toBe("smoke");
        expect(parsed.records.map((r) => r.gameIndex)).toEqual([0]);
    });

    it("parseRunFile rejects a file that does not start with a v1 header", () => {
        expect(() => parseRunFile([JSON.stringify(record(0))])).toThrow();
    });

    it("headerMismatches flags every config drift and passes an exact match", () => {
        expect(headerMismatches(header, header)).toEqual([]);
        const drifted = buildHeader(
            "decision",
            2,
            "x",
            8,
            FIXTURE_PAIRINGS.slice(0, 1)
        );
        const mismatches = headerMismatches(header, drifted);
        expect(mismatches.join("\n")).toMatch(/tier/);
        expect(mismatches.join("\n")).toMatch(/baseSeed/);
        expect(mismatches.join("\n")).toMatch(/variant/);
        expect(mismatches.join("\n")).toMatch(/iterations/);
        expect(mismatches.join("\n")).toMatch(/pairings/);
    });

    it("headerMismatches flags a totalGames drift even when every other field matches", () => {
        // Same tier/baseSeed/variant/iterations/pairings/filter — only the
        // recorded totalGames differs, the shape a corrupted or hand-edited
        // run file (or a future registry-selection bug in buildHeader) would
        // take. Constructed by hand rather than via buildHeader because
        // buildHeader always derives a self-consistent totalGames.
        const withDriftedCount = {
            ...header,
            totalGames: header.totalGames + 1,
        };
        expect(headerMismatches(header, withDriftedCount)).toEqual([
            `totalGames: file=${header.totalGames} run=${withDriftedCount.totalGames}`,
        ]);
    });
});

describe("pairing-subset filter (issue #2681)", () => {
    it("null filter selects every registry index", () => {
        const idx = selectPairingIndices(FIXTURE_PAIRINGS, null);
        expect(idx.size).toBe(FIXTURE_PAIRINGS.length);
        for (let i = 0; i < FIXTURE_PAIRINGS.length; i++)
            expect(idx.has(i)).toBe(true);
    });

    it("selects by dynamics tag, matching every row that carries it", () => {
        const filter: LadderFilterSpec = {
            kind: "dynamics",
            values: ["combo"],
        };
        const idx = selectPairingIndices(FIXTURE_PAIRINGS, filter);
        const expected = new Set(
            FIXTURE_PAIRINGS.map((p, i) =>
                p.dynamics.includes("combo") ? i : -1
            ).filter((i) => i >= 0)
        );
        expect(idx).toEqual(expected);
        expect(idx.size).toBeGreaterThan(0);
    });

    it("selects by deckA:deckB, in either order", () => {
        const row = FIXTURE_PAIRINGS[2];
        const forward = selectPairingIndices(FIXTURE_PAIRINGS, {
            kind: "pairings",
            values: [`${row.deckA}:${row.deckB}`],
        });
        const reversed = selectPairingIndices(FIXTURE_PAIRINGS, {
            kind: "pairings",
            values: [`${row.deckB}:${row.deckA}`],
        });
        expect(forward).toEqual(new Set([2]));
        expect(reversed).toEqual(new Set([2]));
    });

    it("throws on a value that matches no row — never runs an empty plan silently", () => {
        expect(() =>
            selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "dynamics",
                values: ["nonexistent-dynamic"],
            })
        ).toThrow(/no registry row matches/);
        expect(() =>
            selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "pairings",
                values: ["nope:nope"],
            })
        ).toThrow(/no registry row matches/);
    });

    it(
        "filterGamePlan preserves gameIndex, seed and every other field untouched — " +
            "a filtered run's records are the EXACT subset of an unfiltered run's " +
            "(the hard-part identity contract of issue #2681)",
        () => {
            const seedsPerPairing = TIER_SEEDS.smoke;
            const fullPlan = buildGamePlan(
                FIXTURE_PAIRINGS,
                seedsPerPairing,
                100
            );
            const filter: LadderFilterSpec = {
                kind: "dynamics",
                values: ["combo"],
            };
            const allowed = selectPairingIndices(FIXTURE_PAIRINGS, filter);
            // Snapshot an INDEPENDENT copy of the full plan before filtering.
            // filterGamePlan returns the same object references it was given
            // (a plain Array#filter), so building byGameIndex from fullPlan
            // itself — even after calling filterGamePlan — would compare
            // every filtered record against itself: a buggy filter that
            // renumbers gameIndex IN PLACE would pass this test vacuously.
            // Cloning here is what makes the assertion below able to fail.
            const byGameIndex = new Map(
                structuredClone(fullPlan).map((g) => [g.gameIndex, g])
            );
            const filtered = filterGamePlan(fullPlan, allowed);

            expect(filtered.length).toBeGreaterThan(0);
            expect(filtered.length).toBeLessThan(fullPlan.length);
            // Element-wise identical to the matching rows of the FULL plan.
            for (const g of filtered) {
                expect(allowed.has(g.pairingIndex)).toBe(true);
                expect(g).toEqual(byGameIndex.get(g.gameIndex));
            }
            // No row outside the filter leaks in.
            for (const g of filtered)
                expect(allowed.has(g.pairingIndex)).toBe(true);
            // The full plan's rows for those pairings are ALL present (no dropped
            // seed/orientation within a selected pairing).
            const expectedCount = fullPlan.filter((g) =>
                allowed.has(g.pairingIndex)
            ).length;
            expect(filtered.length).toBe(expectedCount);
        }
    );

    it("buildHeader records the filter and totalGames reflects the FILTERED count", () => {
        const filter: LadderFilterSpec = {
            kind: "dynamics",
            values: ["combo"],
        };
        const allowed = selectPairingIndices(FIXTURE_PAIRINGS, filter);
        const header = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            filter
        );
        expect(header.filter).toEqual(filter);
        expect(header.totalGames).toBe(allowed.size * TIER_SEEDS.smoke * 2);
        // The registry itself is still recorded in full (drift detection needs it).
        expect(header.pairings.length).toBe(FIXTURE_PAIRINGS.length);
    });

    it(
        "selects by rung, preserving the FULL registry's index identity — " +
            "R1 keeps its registry positions, not renumbered from 0 (issue #2689)",
        () => {
            const r1Indices = FIXTURE_PAIRINGS.map((p, i) =>
                p.rung === "R1" ? i : -1
            ).filter((i) => i >= 0);
            const idx = selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "rung",
                values: ["R1"],
            });
            expect(idx).toEqual(new Set(r1Indices));
            // The hard-part identity contract, spelled out: every selected
            // index must be its row's own position in FIXTURE_PAIRINGS, not a
            // position in some re-packed R1-only subset.
            for (const i of idx) expect(FIXTURE_PAIRINGS[i].rung).toBe("R1");
        }
    );

    it("a rung selects exactly the rows tagged with it (issue #2689)", () => {
        expect(
            selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "rung",
                values: ["R1"],
            })
        ).toEqual(new Set([2, 3, 4]));
        expect(
            selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "rung",
                values: ["R2"],
            })
        ).toEqual(new Set([5, 6]));
    });

    it("an unknown rung value throws, like an unknown pairing/dynamics value", () => {
        expect(() =>
            selectPairingIndices(FIXTURE_PAIRINGS, {
                kind: "rung",
                values: ["R99"],
            })
        ).toThrow(/no registry row matches/);
    });

    it("every row carries a rung", () => {
        for (const row of FIXTURE_PAIRINGS) {
            expect(["R0", "R1", "R2"]).toContain(row.rung);
        }
    });

    it("headerMismatches flags a filter change across resume", () => {
        const noFilter = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            null
        );
        const withFilter = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            { kind: "dynamics", values: ["combo"] }
        );
        expect(headerMismatches(noFilter, noFilter)).toEqual([]);
        expect(headerMismatches(withFilter, withFilter)).toEqual([]);
        const mismatches = headerMismatches(noFilter, withFilter);
        expect(mismatches.join("\n")).toMatch(/filter/);
    });
});

/**
 * Corpus mode — `--orientations 1` (issue #1929).
 *
 * A null run's two orientations are the SAME game: with no variant installed
 * both seats run the identical config, so only the candidate label differs.
 * The 2026-08-23 decision run confirmed it across all 340 pairs (identical
 * winner, turns and plies), which also means its aggregate 50.0% was
 * arithmetic rather than a measurement. When such a run exists to generate a
 * calibration corpus, the replay is half the machine time for no information.
 */
describe("corpus mode: orientation-0-only plan (issue #1929)", () => {
    const K = TIER_SEEDS.smoke;
    const full = buildGamePlan(FIXTURE_PAIRINGS, K, 1);

    it("keeps exactly half the games — one per (pairing, seed) pair", () => {
        const corpus = orientationZeroOnly(full);
        expect(corpus.length).toBe(full.length / 2);
        expect(corpus.length).toBe(FIXTURE_PAIRINGS.length * K);
        expect(corpus.every((g) => g.orientation === 0)).toBe(true);
        // Every pair is represented exactly once.
        const keys = corpus.map((g) => `${g.pairingIndex}|${g.seedIndex}`);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("leaves every surviving row element-wise identical to the full plan", () => {
        // The identity guarantee that makes a corpus run comparable to a full
        // one: filtering happens AFTER buildGamePlan, so gameIndex and seed
        // are still derived as an unfiltered run derives them — never
        // renumbered to close the gaps.
        const corpus = orientationZeroOnly(full);
        for (const g of corpus) {
            expect(g).toEqual(full[g.gameIndex]);
        }
        // gameIndex therefore stays even-valued and gappy, not 0..n-1.
        expect(corpus.map((g) => g.gameIndex)).toEqual(
            full.filter((g) => g.orientation === 0).map((g) => g.gameIndex)
        );
    });

    it("halves the header's totalGames and resume refuses to mix the two", () => {
        const paired = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            null,
            2
        );
        const corpus = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            null,
            1
        );
        expect(corpus.totalGames).toBe(paired.totalGames / 2);
        expect(headerMismatches(corpus, corpus)).toEqual([]);
        // Resuming a corpus file as a paired run (or the reverse) is a
        // DIFFERENT experiment and must be refused, not silently continued.
        expect(headerMismatches(paired, corpus).join("\n")).toMatch(
            /orientations/
        );
    });

    it("a corpus run can be resumed — the reconstructed header round-trips", () => {
        // scripts/ladder.ts's --resume branch re-derives the header it EXPECTS
        // from the fields it read out of the file, then diffs the two. Every
        // field it forgets to pass through therefore reads as drift and
        // refuses a legitimate crash-recovery resume. `orientations` was
        // exactly that: reconstructed as the default 2 against a file saying
        // 1, so no corpus run could ever be resumed — the failure mode of a
        // multi-hour run that dies at hour 20.
        const fromFile = buildHeader(
            "decision",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS,
            null,
            1
        );
        const reconstructed = buildHeader(
            fromFile.tier,
            fromFile.baseSeed,
            fromFile.variant,
            fromFile.iterations,
            FIXTURE_PAIRINGS,
            fromFile.filter ?? null,
            fromFile.orientations ?? 2
        );
        expect(headerMismatches(fromFile, reconstructed)).toEqual([]);
    });

    it("treats a pre-#1929 header (no orientations field) as paired", () => {
        const legacy = buildHeader(
            "smoke",
            1,
            null,
            LADDER_ITERATIONS,
            FIXTURE_PAIRINGS
        );
        const withoutField = { ...legacy };
        delete withoutField.orientations;
        expect(headerMismatches(withoutField, legacy)).toEqual([]);
    });
});

/**
 * `toGameRecordFields` — the single record constructor (issue #1929). Both
 * dispatch paths (the sequential loop and the worker process) go through it
 * precisely so a record cannot depend on which one played the game; the
 * worker's hand-written literal silently dropping `marginSamples` is what
 * made a 680-game corpus useless.
 */
describe("toGameRecordFields (issue #1929)", () => {
    const plan = buildGamePlan(FIXTURE_PAIRINGS, TIER_SEEDS.smoke, 1)[0];
    const outcome = {
        winnerSeat: "S0" as const,
        candidateWon: false,
        reason: "life",
        turns: 12,
        plies: 240,
        marginSamples: [{ turn: 1, margin: 40 }],
    };

    it("carries every outcome field through, plan fields included", () => {
        const rec = toGameRecordFields(plan, outcome, 99);
        expect(rec).toEqual({ ...plan, ...outcome, ms: 99 });
    });

    it("propagates an outcome field it was never told about", () => {
        // The actual regression guard: the constructor spreads the outcome, so
        // a field added to LadderGameOutcome later reaches the run file with
        // no edit here. A version that re-listed fields by hand would drop
        // this and stay green.
        const extended = { ...outcome, futureField: [1, 2, 3] };
        const rec = toGameRecordFields(
            plan,
            extended as unknown as typeof outcome,
            0
        );
        expect((rec as unknown as Record<string, unknown>).futureField).toEqual(
            [1, 2, 3]
        );
    });
});
