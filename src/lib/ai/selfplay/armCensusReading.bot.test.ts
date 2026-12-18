// The Arm Census reading (PRD issue #11172): flip rates, signal, dose capture,
// per-game resampled intervals and the exit rule, on hand-built records. No
// search runs here — the reading is a pure function over records.

import { describe, it, expect } from "vitest";
import { createInitialGameState, type Move } from "@convex/gre";
import { canonicalMoveKey } from "@convex/gre/canonicalMoveKey";
import { presetToPlayerInput } from "./decks";
import type { ArmCensusRecord, ArmReading } from "./armCensus";
import {
    formatArmCensusReading,
    readArmCensus,
    type CensusGame,
    type SliceReading,
} from "./armCensusReading";

type Arm = "placebo" | "clairvoyant" | "dose-50" | "dose-25";

type Spec = {
    /** Arms whose pick differs from the base arm's. */
    flip?: readonly Arm[];
    /** The base arm's move kind (its Decision Class). */
    kind?: string;
    /** Dose arms whose flip lands on the Clairvoyant Arm's move. */
    onClairvoyant?: readonly Arm[];
    seat?: string;
    regret?: Partial<Record<"base" | "placebo", number>>;
    /** Leave the Dose-25% arm out of the record. */
    noDose25?: boolean;
};

const ARMS: readonly Arm[] = ["placebo", "clairvoyant", "dose-50", "dose-25"];

function reading(
    moveKey: string,
    flipped: boolean,
    regret = null as number | null
): ArmReading {
    return { moveKey, rootDecision: null, flipped, regret };
}

function rec(spec: Spec = {}): ArmCensusRecord {
    const kind = spec.kind ?? "pass";
    const baseKey = JSON.stringify({ kind });
    const clairKey = JSON.stringify({ kind, alt: "clairvoyant" });
    const flip = new Set(spec.flip ?? []);
    const arms: Record<string, ArmReading> = {
        base: reading(baseKey, false, spec.regret?.base ?? null),
    };
    for (const arm of ARMS) {
        if (arm === "dose-25" && spec.noDose25) continue;
        let key = baseKey;
        if (flip.has(arm)) {
            key =
                arm === "clairvoyant" || spec.onClairvoyant?.includes(arm)
                    ? clairKey
                    : JSON.stringify({ kind, alt: arm });
        }
        const regret =
            arm === "placebo" ? (spec.regret?.placebo ?? null) : null;
        arms[arm] = reading(key, flip.has(arm), regret);
    }
    return {
        seat: spec.seat ?? "A",
        turn: 1,
        phase: "PRECOMBAT_MAIN",
        seed: 1,
        arms,
        judgeMeans: null,
    };
}

/** `n` records, the first `k[arm]` of them flipped for that arm. */
function block(
    n: number,
    k: Partial<Record<Arm, number>>,
    extra: Spec = {}
): ArmCensusRecord[] {
    const out: ArmCensusRecord[] = [];
    for (let i = 0; i < n; i++) {
        const flip = ARMS.filter((arm) => i < (k[arm] ?? 0));
        out.push(rec({ ...extra, flip }));
    }
    return out;
}

let gameCount = 0;
function game(
    records: readonly ArmCensusRecord[],
    format = "premodern",
    counterSeats: readonly string[] = []
): CensusGame {
    gameCount++;
    return { id: `g${gameCount}`, format, counterSeats, records };
}

function rateOf(slice: SliceReading, arm: string) {
    const row = slice.arms.find((a) => a.arm === arm);
    if (!row) throw new Error(`no row for ${arm}`);
    return row;
}

function width(slice: SliceReading): number {
    if (!slice.interval) throw new Error("no interval");
    return slice.interval.hi - slice.interval.lo;
}

describe("Arm Census reading", () => {
    it("hand-built records give the flip rates, the signal and the dose capture", () => {
        const r = readArmCensus([
            game(
                block(10, {
                    placebo: 1,
                    clairvoyant: 4,
                    "dose-50": 2,
                    "dose-25": 1,
                })
            ),
            game(
                block(10, {
                    placebo: 1,
                    clairvoyant: 2,
                    "dose-50": 2,
                    "dose-25": 2,
                })
            ),
        ]);
        expect(r.games).toBe(2);
        expect(r.decisions).toBe(20);
        expect(rateOf(r.whole, "placebo")).toMatchObject({ flips: 2, n: 20 });
        expect(rateOf(r.whole, "placebo").rate).toBeCloseTo(0.1, 12);
        expect(rateOf(r.whole, "clairvoyant").rate).toBeCloseTo(0.3, 12);
        expect(rateOf(r.whole, "dose-50").rate).toBeCloseTo(0.2, 12);
        expect(r.whole.signal).toBeCloseTo(0.2, 12);
        expect(r.doseCapture).toBeCloseTo(0.5, 12);
        // The Dose-25% point, beside: (0.15 − 0.10) ÷ 0.20.
        expect(r.dose25Capture).toBeCloseTo(0.25, 12);
    });

    it("reports regret, the Dose flips landing on the Clairvoyant move, and the format split", () => {
        const r = readArmCensus([
            game([
                rec({
                    flip: ["clairvoyant", "dose-50"],
                    onClairvoyant: ["dose-50"],
                    regret: { base: 0.2, placebo: 0.1 },
                }),
                rec({
                    flip: ["clairvoyant", "dose-50"],
                    regret: { base: 0.4 },
                }),
                rec({ flip: ["placebo"], regret: { placebo: 0.3 } }),
            ]),
            game([rec({ flip: ["clairvoyant", "dose-25"] })], "modern"),
        ]);
        expect(r.regret.base.n).toBe(2);
        expect(r.regret.base.mean).toBeCloseTo(0.3, 12);
        expect(r.regret.placebo.n).toBe(2);
        expect(r.regret.placebo.mean).toBeCloseTo(0.2, 12);
        const dose50 = r.doseOnClairvoyant.find((d) => d.arm === "dose-50")!;
        expect(dose50).toMatchObject({ flips: 2, onClairvoyant: 1 });
        expect(dose50.share).toBeCloseTo(0.5, 12);
        // Both flipped, to different moves: the Dose flip is not on the Clairvoyant move.
        const dose25 = r.doseOnClairvoyant.find((d) => d.arm === "dose-25")!;
        expect(dose25).toMatchObject({ flips: 1, onClairvoyant: 0 });
        expect(Object.keys(r.byFormat).sort()).toEqual(["modern", "premodern"]);
        expect(r.byFormat.premodern.decisions).toBe(3);
        expect(r.byFormat.modern.decisions).toBe(1);
    });

    describe("the exit rule", () => {
        it("is CONTINUE exactly at the boundary: 3 points with an interval above zero, capture one third", () => {
            const games = [0, 1, 2].map(() =>
                game(
                    block(100, { placebo: 10, clairvoyant: 13, "dose-50": 11 })
                )
            );
            const r = readArmCensus(games);
            expect(r.whole.signal).toBeCloseTo(0.03, 12);
            expect(r.whole.interval!.lo).toBeGreaterThan(0);
            expect(r.doseCapture).toBeCloseTo(1 / 3, 12);
            expect(r.verdict).toBe("CONTINUE");
            expect(r.reasons).toEqual([]);
        });

        it("is ARCHIVE just under the signal threshold", () => {
            const games = [0, 1, 2].map(() =>
                game(
                    block(1000, {
                        placebo: 100,
                        clairvoyant: 129,
                        "dose-50": 110,
                    })
                )
            );
            const r = readArmCensus(games);
            expect(r.whole.interval!.lo).toBeGreaterThan(0);
            expect(r.doseCapture!).toBeGreaterThan(1 / 3);
            expect(r.verdict).toBe("ARCHIVE");
            expect(r.reasons).toHaveLength(1);
            expect(r.reasons[0]).toMatch(/signal/);
        });

        it("is ARCHIVE just under one third of capture", () => {
            const games = [0, 1, 2].map(() =>
                game(
                    block(1000, {
                        placebo: 100,
                        clairvoyant: 130,
                        "dose-50": 109,
                    })
                )
            );
            const r = readArmCensus(games);
            expect(r.whole.signal!).toBeGreaterThanOrEqual(0.03);
            expect(r.whole.interval!.lo).toBeGreaterThan(0);
            expect(r.verdict).toBe("ARCHIVE");
            expect(r.reasons).toHaveLength(1);
            expect(r.reasons[0]).toMatch(/capture/);
        });

        it("is ARCHIVE when the interval touches zero, the points on the boundary", () => {
            const r = readArmCensus([
                game(
                    block(100, { placebo: 10, clairvoyant: 16, "dose-50": 12 })
                ),
                game(
                    block(100, { placebo: 10, clairvoyant: 10, "dose-50": 10 })
                ),
            ]);
            expect(r.whole.signal).toBeCloseTo(0.03, 12);
            expect(r.doseCapture).toBeCloseTo(1 / 3, 12);
            expect(r.whole.interval!.lo).toBe(0);
            expect(r.verdict).toBe("ARCHIVE");
            expect(r.reasons).toHaveLength(1);
            expect(r.reasons[0]).toMatch(/interval/);
        });
    });

    it("resamples over games: thirty decisions of one game count as one unit, not thirty", () => {
        // The same sixty decisions, grouped two ways. Resampled over
        // decisions, both groupings would read one interval; over games, two
        // games of thirty are two units and sixty games are sixty.
        const grouped = readArmCensus([
            game(block(30, { clairvoyant: 24 })),
            game(block(30, { clairvoyant: 6 })),
        ]);
        const spread = readArmCensus(
            Array.from({ length: 60 }, (_, i) =>
                game(block(1, { clairvoyant: i < 30 ? 1 : 0 }))
            )
        );
        expect(grouped.whole.signal).toBeCloseTo(spread.whole.signal!, 12);
        expect(width(spread.whole)).toBeLessThan(0.5 * width(grouped.whole));
    });

    it("is deterministic: the same records and seed give the same interval", () => {
        const games = () => [
            game(block(20, { placebo: 2, clairvoyant: 8 })),
            game(block(20, { placebo: 3, clairvoyant: 3 })),
            game(block(20, { placebo: 1, clairvoyant: 6 })),
        ];
        expect(readArmCensus(games()).whole.interval).toEqual(
            readArmCensus(games()).whole.interval
        );
    });

    it("the stratum and the Decision Class breakdowns sum back to the whole", () => {
        const r = readArmCensus([
            // B's list holds counter effects: A's decisions are in the stratum.
            game(
                [
                    ...block(
                        6,
                        { placebo: 1, clairvoyant: 3, "dose-50": 2 },
                        { kind: "cast-spell", seat: "A" }
                    ),
                    ...block(
                        4,
                        { clairvoyant: 1 },
                        { kind: "play-land", seat: "B" }
                    ),
                ],
                "premodern",
                ["B"]
            ),
            game(
                [
                    ...block(
                        5,
                        { placebo: 2, clairvoyant: 2, "dose-50": 1 },
                        { kind: "declare-blockers", seat: "A" }
                    ),
                    ...block(
                        3,
                        { clairvoyant: 2, "dose-50": 1 },
                        { kind: "pass", seat: "B" }
                    ),
                    ...block(
                        2,
                        { clairvoyant: 1 },
                        { kind: "land-entry", seat: "A" }
                    ),
                ],
                "modern"
            ),
            game(
                [rec({ kind: "not-a-move-kind", flip: ["clairvoyant"] })],
                "modern",
                ["A", "B"]
            ),
        ]);
        const sumsBack = (slices: SliceReading[]) => {
            expect(slices.reduce((s, x) => s + x.decisions, 0)).toBe(
                r.decisions
            );
            for (const arm of ["placebo", "clairvoyant", "dose-50"]) {
                const whole = rateOf(r.whole, arm);
                const parts = slices.map((x) =>
                    x.arms.find((a) => a.arm === arm)
                );
                expect(parts.reduce((s, p) => s + (p?.flips ?? 0), 0)).toBe(
                    whole.flips
                );
                expect(parts.reduce((s, p) => s + (p?.n ?? 0), 0)).toBe(
                    whole.n
                );
            }
        };
        expect(r.decisions).toBe(21);
        expect(r.stratum.holds.decisions).toBe(7);
        expect(r.stratum.without.decisions).toBe(14);
        sumsBack([r.stratum.holds, r.stratum.without]);
        expect(r.byClass["land-drop"].decisions).toBe(6);
        expect(r.byClass["cast"].decisions).toBe(6);
        expect(r.byClass["unclassified"].decisions).toBe(1);
        sumsBack(Object.values(r.byClass));
        sumsBack(Object.values(r.byFormat));
    });

    it("classes a record by the canonical key the harness writes, not only a hand-built one", () => {
        const state = createInitialGameState(
            [
                presetToPlayerInput("mono-red-burn", 0, "A"),
                presetToPlayerInput("mono-red-burn", 1, "B"),
            ],
            1
        );
        const land = state.players[0].hand[0].id;
        const moves: Move[] = [
            { kind: "play-land", cardInstanceId: land },
            { kind: "pass" },
        ];
        const records = moves.map((move) => {
            const r = rec();
            r.arms.base.moveKey = canonicalMoveKey(move, state, "A");
            return r;
        });
        const r = readArmCensus([game(records), game(records)]);
        expect(Object.keys(r.byClass).sort()).toEqual(
            ["land-drop", "pass"].sort()
        );
    });

    it("an empty or single-game input reports not enough games", () => {
        for (const games of [
            [],
            [game(block(200, { placebo: 10, clairvoyant: 60, "dose-50": 40 }))],
            // A game with no decision is no game.
            [
                game(
                    block(200, { placebo: 10, clairvoyant: 60, "dose-50": 40 })
                ),
                game([]),
            ],
        ]) {
            const r = readArmCensus(games);
            expect(r.verdict).toBe("NOT ENOUGH GAMES");
            expect(r.whole.interval).toBeNull();
            expect(formatArmCensusReading(r)).toMatch(/not enough games/i);
        }
    });

    it("refuses a census that lacks an arm the exit rule reads", () => {
        const noDose = rec();
        delete noDose.arms["dose-50"];
        expect(() => readArmCensus([game([noDose]), game([rec()])])).toThrow(
            /dose-50/
        );
        // The Dose-25% arm is beside the rule: its absence is read, not refused.
        const r = readArmCensus([
            game(block(4, { clairvoyant: 2 }, { noDose25: true })),
            game(block(4, { clairvoyant: 1 }, { noDose25: true })),
        ]);
        expect(r.dose25Capture).toBeNull();
    });

    it("prints one report carrying the verdict and the numbers", () => {
        const r = readArmCensus([
            game(block(100, { placebo: 10, clairvoyant: 20, "dose-50": 15 })),
            game(
                block(100, { placebo: 10, clairvoyant: 22, "dose-50": 14 }),
                "modern"
            ),
        ]);
        const text = formatArmCensusReading(r);
        expect(text).toMatch(/Verdict: CONTINUE/);
        expect(text).toMatch(/signal 11\.0 points/);
        expect(text).toMatch(/premodern/);
        expect(text).toMatch(/Decision Class/);
    });
});
