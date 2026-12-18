// The Arm Census reading (PRD issue #11172, GLOSSARY "Arm Census"): a pure
// function from census records to the numbers and the exit-rule verdict.
// Nothing here searches; it reads what `armCensus.ts` recorded.
//
// - A flip: the arm's chosen move differs from the base arm's on the same
//   position (`ArmReading.flipped`).
// - Signal = Clairvoyant flip rate − Placebo flip rate.
// - Dose capture = (Dose-50% flip rate − Placebo flip rate) ÷ signal.
// - 95% intervals are percentile bootstraps resampled over GAMES, never over
//   decisions: the thirty-odd decisions of one game are not independent
//   evidence. The resampling stream is seeded, so a reading is reproducible.
// - The exit rule, fixed before any data existed: CONTINUE only if, on all
//   decisions, the signal is at least 3 points with an interval excluding
//   zero AND the dose capture is at least one third; otherwise ARCHIVE.
//   Fewer than two games carry no interval and no verdict.
//
// Reported beside, with no threshold: regret (base arm and the Placebo floor),
// the Dose-25% point, the share of Dose flips landing on the Clairvoyant
// Arm's move, the stratum "opponent's list holds counter effects", and the
// breakdowns by format and by Decision Class (of the base arm's move).
//
// A measuring instrument: no weight, preference or root rule is read from
// here (ADR 0186).

import { makeRng } from "@convex/gre/rng";
import { LADDER_VARIANTS } from "@convex/gre/ai/searchVariant";
import {
    CLASS_OF_MOVE_KIND,
    DECISION_CLASSES,
    decisionClassOfKey,
    type DecisionClass,
} from "@convex/gre/ai/verdicts/coverage";
import type { Move } from "@convex/gre";
import { BASE_ARM, type ArmCensusRecord } from "./armCensus";

/** The arms the reading names. */
export const PLACEBO_ARM = LADDER_VARIANTS.placebo.name;
export const CLAIRVOYANT_ARM = LADDER_VARIANTS.clairvoyant.name;
export const DOSE_50_ARM = LADDER_VARIANTS["dose-50"].name;
export const DOSE_25_ARM = LADDER_VARIANTS["dose-25"].name;

/** The arms every record must carry: the exit rule reads all three. */
const REQUIRED_ARMS = [PLACEBO_ARM, CLAIRVOYANT_ARM, DOSE_50_ARM] as const;
/** The arms reported, in order: the required three, then the second dose. */
const READ_ARMS = [...REQUIRED_ARMS, DOSE_25_ARM] as const;
const DOSE_ARMS = [DOSE_50_ARM, DOSE_25_ARM] as const;

/** The exit rule's thresholds (owner decision, fixed in advance). */
export const SIGNAL_THRESHOLD = 0.03;
export const CAPTURE_THRESHOLD = 1 / 3;
/** Below this many games there is nothing to resample over. */
export const MIN_GAMES = 2;
export const DEFAULT_RESAMPLES = 2000;
export const DEFAULT_READING_SEED = 0x11177;
/** Float slack on a threshold: 0.13 − 0.10 is not exactly 0.03. */
const EPSILON = 1e-9;
const CONFIDENCE = 0.95;

/** One census game: its records and what the population says about it. */
export type CensusGame = {
    id: string;
    format: string;
    /** The seats whose list holds counter effects (the population's
     *  `holdsCounters`). A decision is in the stratum when an OPPONENT of
     *  its deciding seat is listed. */
    counterSeats: readonly string[];
    records: readonly ArmCensusRecord[];
};

export type Interval = { lo: number; hi: number };

export type ArmRate = {
    arm: string;
    flips: number;
    /** Records carrying the arm. */
    n: number;
    rate: number;
    /** `null` with fewer than {@link MIN_GAMES} games. */
    interval: Interval | null;
};

export type SliceReading = {
    games: number;
    decisions: number;
    arms: ArmRate[];
    /** Clairvoyant − Placebo flip rate; `null` on an empty slice. */
    signal: number | null;
    interval: Interval | null;
};

export type RegretReading = { mean: number | null; n: number };

export type DoseOnClairvoyant = {
    arm: string;
    flips: number;
    /** Flips whose move is the Clairvoyant Arm's move on that position. */
    onClairvoyant: number;
    share: number | null;
};

export type CensusVerdict = "CONTINUE" | "ARCHIVE" | "NOT ENOUGH GAMES";

export type ArmCensusReading = {
    verdict: CensusVerdict;
    /** Why the verdict is not CONTINUE; empty when it is. */
    reasons: string[];
    games: number;
    decisions: number;
    resamples: number;
    seed: number;
    whole: SliceReading;
    /** Dose-50% capture of the signal; `null` when the signal is not
     *  positive. */
    doseCapture: number | null;
    /** The Dose-25% point, beside the rule. */
    dose25Capture: number | null;
    regret: { base: RegretReading; placebo: RegretReading };
    doseOnClairvoyant: DoseOnClairvoyant[];
    stratum: { holds: SliceReading; without: SliceReading };
    byFormat: Record<string, SliceReading>;
    byClass: Record<string, SliceReading>;
};

export type ReadingOptions = { resamples?: number; seed?: number };

/** Flips and carried counts per read arm, one game's (or one resample's). */
type Tally = { flips: number[]; n: number[]; decisions: number };

function emptyTally(): Tally {
    return {
        flips: READ_ARMS.map(() => 0),
        n: READ_ARMS.map(() => 0),
        decisions: 0,
    };
}

function addRecord(tally: Tally, record: ArmCensusRecord): void {
    tally.decisions++;
    for (let i = 0; i < READ_ARMS.length; i++) {
        const reading = record.arms[READ_ARMS[i]];
        if (reading === undefined) continue;
        tally.n[i]++;
        if (reading.flipped) tally.flips[i]++;
    }
}

function addTally(into: Tally, from: Tally): void {
    into.decisions += from.decisions;
    for (let i = 0; i < READ_ARMS.length; i++) {
        into.flips[i] += from.flips[i];
        into.n[i] += from.n[i];
    }
}

const PLACEBO = READ_ARMS.indexOf(PLACEBO_ARM);
const CLAIRVOYANT = READ_ARMS.indexOf(CLAIRVOYANT_ARM);

function rateAt(tally: Tally, i: number): number {
    return tally.n[i] === 0 ? NaN : tally.flips[i] / tally.n[i];
}

function signalOf(tally: Tally): number {
    return rateAt(tally, CLAIRVOYANT) - rateAt(tally, PLACEBO);
}

/** The percentile interval of `values`, NaN dropped; `null` when none is
 *  left. Linear interpolation between order statistics. */
function percentileInterval(values: number[]): Interval | null {
    const v = values.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
    if (v.length === 0) return null;
    const at = (p: number) => {
        const h = (v.length - 1) * p;
        const lo = Math.floor(h);
        const hi = Math.ceil(h);
        return v[lo] + (h - lo) * (v[hi] - v[lo]);
    };
    const tail = (1 - CONFIDENCE) / 2;
    return { lo: at(tail), hi: at(1 - tail) };
}

/** Read one slice: per-game tallies of the decisions it holds. Games with no
 *  decision in the slice are not units of it. */
function readSlice(
    perGame: readonly Tally[],
    resamples: number,
    seed: number
): SliceReading {
    const units = perGame.filter((t) => t.decisions > 0);
    const total = emptyTally();
    for (const t of units) addTally(total, t);

    let armIntervals: (Interval | null)[] = READ_ARMS.map(() => null);
    let interval: Interval | null = null;
    if (units.length >= MIN_GAMES) {
        const rng = makeRng(seed);
        const armDraws: number[][] = READ_ARMS.map(() => []);
        const signalDraws: number[] = [];
        for (let r = 0; r < resamples; r++) {
            const sample = emptyTally();
            for (let g = 0; g < units.length; g++) {
                addTally(sample, units[Math.floor(rng() * units.length)]);
            }
            for (let i = 0; i < READ_ARMS.length; i++) {
                armDraws[i].push(rateAt(sample, i));
            }
            signalDraws.push(signalOf(sample));
        }
        armIntervals = armDraws.map(percentileInterval);
        interval = percentileInterval(signalDraws);
    }

    const arms: ArmRate[] = [];
    for (let i = 0; i < READ_ARMS.length; i++) {
        if (total.n[i] === 0) continue;
        arms.push({
            arm: READ_ARMS[i],
            flips: total.flips[i],
            n: total.n[i],
            rate: total.flips[i] / total.n[i],
            interval: armIntervals[i],
        });
    }
    const signal = total.decisions > 0 ? signalOf(total) : null;
    return {
        games: units.length,
        decisions: total.decisions,
        arms,
        signal,
        interval,
    };
}

function captureOf(slice: SliceReading, doseArm: string): number | null {
    const dose = slice.arms.find((a) => a.arm === doseArm);
    const placebo = slice.arms.find((a) => a.arm === PLACEBO_ARM);
    if (!dose || !placebo || slice.signal === null) return null;
    if (slice.signal <= 0) return null;
    return (dose.rate - placebo.rate) / slice.signal;
}

/** A partition of every game's records by `keyOf`, read slice by slice. */
function readPartition(
    games: readonly CensusGame[],
    keyOf: (game: CensusGame, record: ArmCensusRecord) => string,
    resamples: number,
    seed: number
): Record<string, SliceReading> {
    const tallies = new Map<string, Tally[]>();
    games.forEach((game, g) => {
        for (const record of game.records) {
            const key = keyOf(game, record);
            let perGame = tallies.get(key);
            if (!perGame) {
                perGame = games.map(emptyTally);
                tallies.set(key, perGame);
            }
            addRecord(perGame[g], record);
        }
    });
    const out: Record<string, SliceReading> = {};
    for (const [key, perGame] of tallies) {
        out[key] = readSlice(perGame, resamples, seed);
    }
    return out;
}

function inStratum(game: CensusGame, record: ArmCensusRecord): boolean {
    return game.counterSeats.some((seat) => seat !== record.seat);
}

/** The Decision Class of a recorded move key. The harness writes canonical
 *  keys (`canonicalMoveKey`: a JSON list of `[field, value]` pairs), which
 *  `decisionClassOfKey` (a `{ kind }` object) does not parse; both are read. */
function classOfKey(key: string): DecisionClass | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(key);
    } catch {
        return null;
    }
    if (!Array.isArray(parsed)) return decisionClassOfKey(key);
    const pair = parsed.find(
        (p): p is [string, unknown] => Array.isArray(p) && p[0] === "kind"
    );
    const kind = pair?.[1];
    if (typeof kind !== "string") return null;
    return CLASS_OF_MOVE_KIND[kind as Move["kind"]] ?? null;
}

function classOf(record: ArmCensusRecord): string {
    const key = record.arms[BASE_ARM]?.moveKey ?? null;
    return (key === null ? null : classOfKey(key)) ?? "unclassified";
}

function meanRegret(games: readonly CensusGame[], arm: string): RegretReading {
    let sum = 0;
    let n = 0;
    for (const game of games) {
        for (const record of game.records) {
            const regret = record.arms[arm]?.regret;
            if (regret === null || regret === undefined) continue;
            sum += regret;
            n++;
        }
    }
    return { mean: n === 0 ? null : sum / n, n };
}

function doseOnClairvoyant(
    games: readonly CensusGame[],
    arm: string
): DoseOnClairvoyant | null {
    let carried = 0;
    let flips = 0;
    let onClairvoyant = 0;
    for (const game of games) {
        for (const record of game.records) {
            const dose = record.arms[arm];
            if (dose === undefined) continue;
            carried++;
            if (!dose.flipped) continue;
            flips++;
            // A flipped Dose move equal to the Clairvoyant Arm's move means
            // the Clairvoyant Arm flipped too: the key comparison is enough.
            if (record.arms[CLAIRVOYANT_ARM]?.moveKey === dose.moveKey) {
                onClairvoyant++;
            }
        }
    }
    if (carried === 0) return null;
    return {
        arm,
        flips,
        onClairvoyant,
        share: flips === 0 ? null : onClairvoyant / flips,
    };
}

/** Throw on a record that lacks an arm the exit rule reads: a census run
 *  without it cannot be read, and silently skipping it would bias the
 *  rates. */
function assertRequiredArms(games: readonly CensusGame[]): void {
    for (const game of games) {
        for (const record of game.records) {
            for (const arm of [BASE_ARM, ...REQUIRED_ARMS]) {
                if (record.arms[arm] === undefined) {
                    throw new Error(
                        `Arm Census reading: game ${game.id} has a record ` +
                            `with no "${arm}" arm; the exit rule reads ` +
                            `${REQUIRED_ARMS.join(", ")} on every decision.`
                    );
                }
            }
        }
    }
}

function exitRule(
    whole: SliceReading,
    capture: number | null
): { verdict: CensusVerdict; reasons: string[] } {
    if (whole.games < MIN_GAMES || whole.interval === null) {
        return {
            verdict: "NOT ENOUGH GAMES",
            reasons: [
                `${whole.games} game(s) with a decision; the interval ` +
                    `resamples over games and needs at least ${MIN_GAMES}`,
            ],
        };
    }
    const reasons: string[] = [];
    const signal = whole.signal ?? NaN;
    if (!(signal >= SIGNAL_THRESHOLD - EPSILON)) {
        reasons.push(
            `signal ${points(signal)} points is under ` +
                `${points(SIGNAL_THRESHOLD)}`
        );
    }
    if (!(whole.interval.lo > 0)) {
        reasons.push(
            `the signal's interval [${points(whole.interval.lo)}, ` +
                `${points(whole.interval.hi)}] does not exclude zero`
        );
    }
    if (capture === null || !(capture >= CAPTURE_THRESHOLD - EPSILON)) {
        reasons.push(
            `dose capture ${capture === null ? "undefined" : capture.toFixed(3)} ` +
                `is under one third`
        );
    }
    return { verdict: reasons.length === 0 ? "CONTINUE" : "ARCHIVE", reasons };
}

/** Read an Arm Census: the numbers, the slices and the exit-rule verdict. */
export function readArmCensus(
    games: readonly CensusGame[],
    options: ReadingOptions = {}
): ArmCensusReading {
    assertRequiredArms(games);
    const resamples = options.resamples ?? DEFAULT_RESAMPLES;
    const seed = options.seed ?? DEFAULT_READING_SEED;

    const perGame = games.map((game) => {
        const tally = emptyTally();
        for (const record of game.records) addRecord(tally, record);
        return tally;
    });
    const whole = readSlice(perGame, resamples, seed);
    const doseCapture = captureOf(whole, DOSE_50_ARM);
    const { verdict, reasons } = exitRule(whole, doseCapture);

    const stratum = readPartition(
        games,
        (game, record) => (inStratum(game, record) ? "holds" : "without"),
        resamples,
        seed
    );
    const empty = readSlice([], resamples, seed);

    return {
        verdict,
        reasons,
        games: whole.games,
        decisions: whole.decisions,
        resamples,
        seed,
        whole,
        doseCapture,
        dose25Capture: captureOf(whole, DOSE_25_ARM),
        regret: {
            base: meanRegret(games, BASE_ARM),
            placebo: meanRegret(games, PLACEBO_ARM),
        },
        doseOnClairvoyant: DOSE_ARMS.map((arm) =>
            doseOnClairvoyant(games, arm)
        ).filter((d): d is DoseOnClairvoyant => d !== null),
        stratum: {
            holds: stratum.holds ?? empty,
            without: stratum.without ?? empty,
        },
        byFormat: readPartition(games, (game) => game.format, resamples, seed),
        byClass: readPartition(
            games,
            (_game, record) => classOf(record),
            resamples,
            seed
        ),
    };
}

function points(x: number): string {
    return (x * 100).toFixed(1);
}

function intervalText(interval: Interval | null): string {
    return interval === null
        ? "no interval"
        : `95% [${points(interval.lo)}, ${points(interval.hi)}]`;
}

function sliceLine(name: string, slice: SliceReading): string {
    const rates = slice.arms
        .map((a) => `${a.arm} ${a.flips}/${a.n}`)
        .join(", ");
    const signal =
        slice.signal === null
            ? "no signal"
            : `signal ${points(slice.signal)} points, ${intervalText(slice.interval)}`;
    return `- ${name}: ${slice.games} games, ${slice.decisions} decisions; ${signal}; ${rates}`;
}

/** The order a breakdown prints in: Decision Classes as the census lists
 *  them, anything else after, by name. */
function orderedKeys(record: Record<string, SliceReading>): string[] {
    const known = DECISION_CLASSES.filter((c) => c in record) as string[];
    const rest = Object.keys(record)
        .filter((k) => !known.includes(k))
        .sort();
    return [...known, ...rest];
}

/** One report a research note can quote. */
export function formatArmCensusReading(reading: ArmCensusReading): string {
    const lines: string[] = [];
    const verdict =
        reading.verdict === "NOT ENOUGH GAMES"
            ? "Verdict: not enough games"
            : `Verdict: ${reading.verdict}`;
    lines.push(`**${verdict}**`);
    for (const reason of reading.reasons) lines.push(`- ${reason}`);
    lines.push("");
    lines.push(
        `${reading.games} games, ${reading.decisions} decisions; ` +
            `${reading.resamples} resamples over games, seed ${reading.seed}.`
    );
    lines.push("");
    lines.push("Flip rates (all decisions):");
    for (const a of reading.whole.arms) {
        lines.push(
            `- ${a.arm}: ${a.flips}/${a.n} = ${points(a.rate)}%, ${intervalText(a.interval)}`
        );
    }
    const signal = reading.whole.signal;
    lines.push(
        signal === null
            ? "- no signal"
            : `- signal ${points(signal)} points, ${intervalText(reading.whole.interval)}`
    );
    const capture = (x: number | null) =>
        x === null ? "undefined" : x.toFixed(3);
    lines.push(`- dose capture (Dose-50%): ${capture(reading.doseCapture)}`);
    lines.push("");
    lines.push("Beside, no threshold:");
    lines.push(`- Dose-25% point: ${capture(reading.dose25Capture)}`);
    const regret = (r: RegretReading) =>
        r.mean === null ? `none (n=0)` : `${r.mean.toFixed(4)} (n=${r.n})`;
    lines.push(`- regret, base arm: ${regret(reading.regret.base)}`);
    lines.push(`- regret, Placebo floor: ${regret(reading.regret.placebo)}`);
    for (const d of reading.doseOnClairvoyant) {
        lines.push(
            `- ${d.arm} flips on the Clairvoyant move: ${d.onClairvoyant}/${d.flips}`
        );
    }
    lines.push("");
    lines.push("Stratum (opponent's list holds counter effects):");
    lines.push(sliceLine("holds", reading.stratum.holds));
    lines.push(sliceLine("without", reading.stratum.without));
    lines.push("");
    lines.push("By format:");
    for (const key of orderedKeys(reading.byFormat)) {
        lines.push(sliceLine(key, reading.byFormat[key]));
    }
    lines.push("");
    lines.push("By Decision Class (of the base arm's move):");
    for (const key of orderedKeys(reading.byClass)) {
        lines.push(sliceLine(key, reading.byClass[key]));
    }
    return lines.join("\n");
}
