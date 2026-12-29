/**
 * The blade flip census, pure half: the job list, its slices, the rows a run
 * writes, the merge of slices and the diff of two arms.
 *
 * A census arm runs every entry under one search variant. Its unit
 * of work is one (entry, seed) pair: a blade entry's seeds are independent
 * searches, so a pool of workers claiming pairs from one list finishes in
 * total work / workers, where the fixed-shard suite (`shard.ts`) waits for
 * its slowest shard.
 *
 * Deliberately free of the registry and of `./types`: importing either pulls
 * `convex/game.ts` and with it `lib.dom` into the `scripts` tsconfig project,
 * and `scripts/blade-census.ts` imports this module. The runner that reads the
 * real registry is `__tests__/census.spec.ts`; it hands entries in through the
 * structural `CensusEntry`. `knownFailures.ts` is as free of it.
 *
 * Verdicts depend on `iterations` and seeds only. `ms` is reported for
 * planning and for the performance and saturation readings
 * (`censusReadings`), never asserted and never a ceiling.
 */

import {
    mergeRolloutWidth,
    summarizeRolloutWidth,
    formatRolloutWidth,
    type RolloutWidth,
    type RolloutWidthSummary,
} from "../rolloutWidth";
import {
    isKnownFailure,
    KNOWN_FAILURES,
    type KnownFailure,
} from "./knownFailures";

/** What the job list reads of a blade entry. */
export type CensusEntry = {
    label: string;
    budget: { iterations: number };
    seeds?: number[];
};

/** The options of one census arm, as `blade:census` writes them for its
 *  workers (`config.json` in the work directory). */
export type CensusConfig = {
    /** A `LADDER_VARIANTS` name or `no-rule:<mechanism>`; absent = base. */
    variant?: string;
    /** A JS regular expression matched against the label. */
    match?: string;
    /** Exact labels; an unknown label is an error, never silently dropped. */
    entries?: string[];
    /** Overrides every entry's declared budget (a budget sweep). */
    iterations?: number;
    /** After an entry's first red seed, its remaining seeds are skipped. */
    failFast?: boolean;
    /** 1-based static slice of the job list: `{ index: 2, count: 8 }`. */
    slice?: { index: number; count: number };
};

export type CensusJob = {
    /** Position in the full (unsliced) job list: stable across slices. */
    id: number;
    label: string;
    seed: number;
    iterations: number;
};

export type CensusRow = CensusJob & {
    ok: boolean;
    /** Skipped by `failFast` after an earlier red seed of the same entry. */
    skipped?: boolean;
    move: string;
    reason: string;
    mechanism: string | null;
    ms: number;
    /** The search's rollout width (issue #10631): absent on a skipped row
     *  and on rows written before it. A measurement, never a verdict. */
    width?: RolloutWidth;
    /** The root margin gap (`rootMarginReading`): absent on a row with no
     *  gap (one candidate, no trace, a skip) and on rows written before it —
     *  "unknown", never zero. A measurement, never a verdict. */
    marginGap?: number;
    /** Every root candidate at the same mean reward; absent with no trace
     *  and on rows written before it. */
    saturated?: boolean;
    /** Present on a Line's row (`line.ts`): how far the seed followed it,
     *  decision by decision. `ok` is then "followed to its end". */
    line?: CensusLineReading;
};

/** One root candidate as a Line row records it: its tree statistics, from
 *  the Bot's perspective (`CandidateTrace`). */
export type CensusCandidate = {
    label: string;
    visits: number;
    meanReward: number;
    score: number;
};

/** One Bot decision of a Line, as the seed's search saw it. */
export type CensusLineDecision = {
    /** 0-based decision index in the Line. */
    step: number;
    /** The Bot's move matched one of the decision's expected moves. */
    followed: boolean;
    /** The Line's move among the root candidates (the first the decision's
     *  matchers accept); null when the root did not weigh it. */
    expected: CensusCandidate | null;
    /** The candidate the search picked. */
    chosen: CensusCandidate | null;
    /** Which root rule settled the pick (`DecisionTrace.mechanism`):
     *  `mean-reward` / `material-tiebreak` are the search's own argmax. */
    mechanism: string;
    /** Root candidates weighed. */
    candidates: number;
    iterations: number;
    /** The search loop's own wall time (`DecisionTrace.elapsedMs`). */
    ms: number;
    rolloutProbes: number;
};

/** How far one seed carried a Line. */
export type CensusLineReading = {
    /** The Line's Bot decisions. */
    steps: number;
    /** The first decision the seed left the Line at; null when followed to
     *  the end. */
    failedAt: number | null;
    /** Every decision the Brain was consulted at, in order: the failing one
     *  last when the seed left the Line by its own move, absent when the game
     *  ended first. A consult with no trace (one legal move) is not recorded. */
    decisions: CensusLineDecision[];
};

/** What `rootMarginReading` reads of a search trace (`DecisionTrace`),
 *  structurally: this module cannot import the search. */
export type RootMarginTrace = {
    /** The chosen candidate's label. */
    chosen: string;
    candidates: readonly {
        label: string;
        meanReward: number;
        meanMargin: number;
    }[];
};

/** How far the chosen root move led, read off one search's trace. */
export type RootMarginReading = {
    /** The chosen candidate's mean margin minus the best other candidate's;
     *  null with no trace, one candidate, or a chosen label no candidate
     *  carries. A `material-tiebreak` pick on a small gap is a coin flip
     *  between seeds, whatever it picked. */
    marginGap: number | null;
    /** Every candidate at the same mean reward (within `SATURATION_EPSILON`):
     *  the outcome cannot rank them, only the margin can. Null with no
     *  trace; false with one candidate, which ties nothing. */
    saturated: boolean | null;
};

/** Mean rewards closer than this are the same reward. */
export const SATURATION_EPSILON = 1e-9;

export function rootMarginReading(
    trace: RootMarginTrace | null | undefined
): RootMarginReading {
    if (!trace) return { marginGap: null, saturated: null };
    const cs = trace.candidates;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < cs.length; i++) {
        lo = Math.min(lo, cs[i].meanReward);
        hi = Math.max(hi, cs[i].meanReward);
    }
    const saturated = cs.length > 1 && hi - lo <= SATURATION_EPSILON;
    const chosenAt = cs.findIndex((c) => c.label === trace.chosen);
    if (chosenAt < 0 || cs.length < 2) return { marginGap: null, saturated };
    let bestOther = -Infinity;
    for (let i = 0; i < cs.length; i++) {
        if (i !== chosenAt) bestOther = Math.max(bestOther, cs[i].meanMargin);
    }
    return { marginGap: cs[chosenAt].meanMargin - bestOther, saturated };
}

/** The reading as `CensusRow` fields: a null field is left off the row, so
 *  a missing gap reads "unknown" exactly as on a row written before it. */
export function rootMarginFields(
    r: RootMarginReading
): Pick<CensusRow, "marginGap" | "saturated"> {
    return {
        ...(r.marginGap === null ? {} : { marginGap: r.marginGap }),
        ...(r.saturated === null ? {} : { saturated: r.saturated }),
    };
}

/** The iterations a row ran: a Line row sums its decisions. */
export function rowIterations(r: CensusRow): number {
    if (!r.line) return r.iterations;
    return r.line.decisions.reduce((n, d) => n + d.iterations, 0);
}

export type CensusMeta = {
    variant: string | null;
    match: string | null;
    iterations: number | null;
    failFast: boolean;
    slices: string[];
    jobs: number;
    wallMs: number;
    cpuMs: number;
    workers: number;
    sha: string | null;
};

export type CensusResult = {
    meta: CensusMeta;
    rows: CensusRow[];
    /** The three readings of the arm, attached by `blade:census` (and
     *  recomputed on `--merge`); absent on a slice written before them. */
    readings?: CensusReadings;
};

/** The blade runner's default seed list, for an entry that declares none. */
export const DEFAULT_CENSUS_SEED = 0xb1ade;

/** Parse `--slice i/n` (1-based). */
export function parseSlice(spec: string): { index: number; count: number } {
    const m = /^(\d+)\/(\d+)$/.exec(spec.trim());
    if (!m) throw new Error(`slice "${spec}" is not i/n`);
    const index = Number(m[1]);
    const count = Number(m[2]);
    if (count < 1 || index < 1 || index > count) {
        throw new Error(`slice "${spec}" needs 1 <= i <= n`);
    }
    return { index, count };
}

/** The entries of `scenarios` the config selects, in registry order. Throws
 *  on a label in `entries` no entry carries. */
export function selectCensusEntries<E extends CensusEntry>(
    scenarios: readonly E[],
    config: CensusConfig
): E[] {
    let selected = scenarios.slice();
    if (config.entries) {
        const byLabel = new Map(selected.map((s) => [s.label, s]));
        const missing = config.entries.filter((l) => !byLabel.has(l));
        if (missing.length > 0) {
            throw new Error(
                `census: no entry labelled ${missing.map((l) => JSON.stringify(l)).join(", ")}`
            );
        }
        const wanted = new Set(config.entries);
        selected = selected.filter((s) => wanted.has(s.label));
    }
    if (config.match) {
        const re = new RegExp(config.match);
        selected = selected.filter((s) => re.test(s.label));
    }
    return selected;
}

/** The full job list: one job per (entry, seed), the costliest budgets first
 *  so the pool's tail is short (longest-processing-time order; the budget is
 *  the only cost known before running). Ids follow that order. */
export function buildCensusJobs(
    entries: readonly CensusEntry[],
    config: CensusConfig
): CensusJob[] {
    const jobs: Omit<CensusJob, "id">[] = [];
    for (let k = 0; k < entries.length; k++) {
        const e = entries[k];
        const iterations = config.iterations ?? e.budget.iterations;
        const seeds = e.seeds ?? [DEFAULT_CENSUS_SEED];
        if (seeds.length === 0) {
            throw new Error(`census: "${e.label}" declares an empty seed list`);
        }
        for (let m = 0; m < seeds.length; m++) {
            const seed = seeds[m];
            jobs.push({ label: e.label, seed, iterations });
        }
    }
    // Stable sort: equal budgets keep registry order.
    const ordered = jobs
        .map((j, i) => ({ j, i }))
        .sort((a, b) => b.j.iterations - a.j.iterations || a.i - b.i)
        .map(({ j }) => j);
    return ordered.map((j, id) => ({ id, ...j }));
}

/** The jobs of one static slice: ids congruent to `index - 1` modulo
 *  `count`, so every slice gets a share of the costly head. */
export function sliceCensusJobs(
    jobs: readonly CensusJob[],
    slice: { index: number; count: number } | undefined
): CensusJob[] {
    if (!slice) return jobs.slice();
    return jobs.filter((j) => j.id % slice.count === slice.index - 1);
}

/** One entry's verdict across its rows: red when any seed is red. */
export type CensusEntryVerdict = {
    label: string;
    iterations: number;
    ok: boolean;
    /** Listed in `knownFailures.ts`: its red is no news. */
    known: boolean;
    redSeeds: number[];
    moves: string[];
    ms: number;
};

/** Group rows by (label, iterations), registry-agnostic. */
export function censusVerdicts(
    rows: readonly CensusRow[],
    knownFailures: readonly KnownFailure[] = KNOWN_FAILURES
): CensusEntryVerdict[] {
    const byKey = new Map<string, CensusEntryVerdict>();
    const rList = rows.slice().sort((a, b) => a.id - b.id);
    for (let i = 0; i < rList.length; i++) {
        const r = rList[i];
        const key = `${r.label}\u0000${r.iterations}`;
        let v = byKey.get(key);
        if (!v) {
            v = {
                label: r.label,
                iterations: r.iterations,
                ok: true,
                known: isKnownFailure(r.label, knownFailures),
                redSeeds: [],
                moves: [],
                ms: 0,
            };
            byKey.set(key, v);
        }
        v.ms += r.ms;
        // A fail-fast skip is written `ok: true`: it never reds the entry.
        if (!r.ok) {
            v.ok = false;
            v.redSeeds.push(r.seed);
            v.moves.push(`seed ${r.seed}: ${r.move}`);
        }
    }
    return [...byKey.values()];
}

/** Merge slice results into one arm. Throws when two slices hold the same
 *  job id or disagree on the arm (variant, budget override). */
export function mergeCensusResults(
    parts: readonly CensusResult[]
): CensusResult {
    if (parts.length === 0) throw new Error("census merge: no input");
    const [first] = parts;
    const seen = new Set<number>();
    const rows: CensusRow[] = [];
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const fieldList = [
            "variant",
            "iterations",
            "match",
            "failFast",
        ] as const;
        for (let j = 0; j < fieldList.length; j++) {
            const field = fieldList[j];
            if (p.meta[field] !== first.meta[field]) {
                throw new Error(
                    `census merge: slices disagree on ${field} (${String(first.meta[field])} vs ${String(p.meta[field])})`
                );
            }
        }
        const rList = p.rows;
        for (let j = 0; j < rList.length; j++) {
            const r = rList[j];
            if (seen.has(r.id)) {
                throw new Error(`census merge: job ${r.id} appears twice`);
            }
            seen.add(r.id);
            rows.push(r);
        }
    }
    rows.sort((a, b) => a.id - b.id);
    return {
        meta: {
            ...first.meta,
            slices: parts.flatMap((p) => p.meta.slices),
            jobs: parts.reduce((n, p) => n + p.meta.jobs, 0),
            wallMs: Math.max(...parts.map((p) => p.meta.wallMs)),
            cpuMs: parts.reduce((n, p) => n + p.meta.cpuMs, 0),
            workers: parts.reduce((n, p) => n + p.meta.workers, 0),
        },
        rows,
    };
}

/** Nearest-rank quantiles of one sample; all zero on an empty sample. */
export type CensusDistribution = {
    p50: number;
    p90: number;
    p99: number;
    max: number;
    mean: number;
};

/** One arm read three ways, so engine speed and decision quality are
 *  monitored apart. Only `ms` is timed, and only for this report: verdicts
 *  stay iterations-only, no search is ever cut by the clock. */
export type CensusReadings = {
    /** A search above it would not fit the field's clock. */
    thresholdMs: number;
    /** The rows' `ms` come from whatever machine ran the arm (the hosted
     *  matrix in practice): a lab proxy for the trend, never a field figure. */
    note: string;
    correctness: {
        entries: number;
        /** Red entries that are not a known failure (`knownFailures.ts`). */
        redEntries: number;
        /** Searches run: fail-fast skips are not rows of any reading. */
        rows: number;
        redRows: number;
    };
    performance: {
        /** Search wall time per row. */
        ms: CensusDistribution;
        /** Wall time over the row's iteration budget (a Line row: over the
         *  iterations its decisions ran). */
        msPerIteration: CensusDistribution;
        overThreshold: number;
    };
    /** The crossing of the two: `greenOver` is a right decision the field
     *  clock would cut before it is reached, `redUnder` a wrong one more time
     *  would not have bought. */
    saturation: {
        greenUnder: number;
        greenOver: number;
        redUnder: number;
        redOver: number;
    };
    /** How wide the arm's rollout plies are (issue #10631): every row's
     *  probing plies pooled, and each entry's own mean candidates per probing
     *  ply read over entries. Absent when no row carries a width. */
    width?: {
        pooled: RolloutWidthSummary;
        perEntryMean: CensusDistribution;
    };
};

export const CENSUS_MS_NOTE =
    "ms are a lab proxy for the trend (the machine that ran the arm), never a field figure";

function distribution(values: readonly number[]): CensusDistribution {
    if (values.length === 0) return { p50: 0, p90: 0, p99: 0, max: 0, mean: 0 };
    const sorted = values.slice().sort((a, b) => a - b);
    const rank = (q: number) =>
        sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
    return {
        p50: rank(0.5),
        p90: rank(0.9),
        p99: rank(0.99),
        max: sorted[sorted.length - 1],
        mean: sorted.reduce((n, v) => n + v, 0) / sorted.length,
    };
}

/** Correctness, performance and saturation of one arm's rows. A row is over
 *  the threshold when its `ms` is strictly above it. */
export function censusReadings(
    rows: readonly CensusRow[],
    thresholdMs: number,
    knownFailures: readonly KnownFailure[] = KNOWN_FAILURES
): CensusReadings {
    const verdicts = censusVerdicts(rows, knownFailures);
    const ran = rows.filter((r) => !r.skipped);
    const over = (r: CensusRow) => r.ms > thresholdMs;
    const count = (p: (r: CensusRow) => boolean) => ran.filter(p).length;
    return {
        thresholdMs,
        note: CENSUS_MS_NOTE,
        correctness: {
            entries: verdicts.length,
            redEntries: verdicts.filter((v) => !v.ok && !v.known).length,
            rows: ran.length,
            redRows: count((r) => !r.ok),
        },
        performance: {
            ms: distribution(ran.map((r) => r.ms)),
            msPerIteration: distribution(
                ran.map((r) => r.ms / Math.max(1, rowIterations(r)))
            ),
            overThreshold: count(over),
        },
        saturation: {
            greenUnder: count((r) => r.ok && !over(r)),
            greenOver: count((r) => r.ok && over(r)),
            redUnder: count((r) => !r.ok && !over(r)),
            redOver: count((r) => !r.ok && over(r)),
        },
        ...censusWidth(ran),
    };
}

/** The width reading of the rows that carry one. */
function censusWidth(
    rows: readonly CensusRow[]
): Pick<CensusReadings, "width"> {
    const measured = rows.filter((r) => r.width !== undefined);
    if (measured.length === 0) return {};
    const byLabel = new Map<string, RolloutWidth[]>();
    for (let i = 0; i < measured.length; i++) {
        const r = measured[i];
        const list = byLabel.get(r.label) ?? [];
        list.push(r.width!);
        byLabel.set(r.label, list);
    }
    const means: number[] = [];
    byLabel.forEach((ws) => {
        const s = summarizeRolloutWidth(mergeRolloutWidth(ws));
        if (s.plies > 0) means.push(s.mean);
    });
    return {
        width: {
            pooled: summarizeRolloutWidth(
                mergeRolloutWidth(measured.map((r) => r.width))
            ),
            perEntryMean: distribution(means),
        },
    };
}

/** The arm with its readings attached (replacing any a slice carried: a
 *  merge reads the joined rows afresh). */
export function withCensusReadings(
    result: CensusResult,
    thresholdMs: number
): CensusResult {
    return { ...result, readings: censusReadings(result.rows, thresholdMs) };
}

export type CensusFlip = {
    label: string;
    iterations: number;
    redSeeds: number[];
    moves: string[];
};

/** A row's margin gap under which a `material-tiebreak` pick is thin: the
 *  coin-flip bound of the reward-saturation research note
 *  (`docs/research/reward-saturation-selection.md`). Report-only. */
export const CENSUS_THIN_GAP = 5;

/** One (entry, seed) row both arms settled by `material-tiebreak` on the
 *  same pick, whose gap fell under the threshold from at or above it. */
export type CensusThinRow = {
    label: string;
    iterations: number;
    seed: number;
    move: string;
    baseGap: number;
    variantGap: number;
};

export type CensusDiff = {
    /** Green in the base arm, red in the variant: the census's answer. */
    newReds: CensusFlip[];
    /** Red in the base arm, green in the variant. */
    fixed: CensusFlip[];
    /** Red in both. */
    stillRed: CensusFlip[];
    /** Entries only one arm ran (a different selection): never compared. */
    unmatched: string[];
    /** Rows made thin without flipping (`CensusThinRow`). */
    madeThin: CensusThinRow[];
    /** The threshold `madeThin` was read at. */
    thinGap: number;
    /** Rows both arms settled by `material-tiebreak` on the same pick whose
     *  gap one arm does not carry (a result file written before the field):
     *  unknown, never compared as zero. */
    gapUnknown: number;
};

/** The flips between a base arm and a variant arm, by (label, iterations),
 *  and the rows made thin, by (label, iterations, seed). */
export function diffCensus(
    base: CensusResult,
    variant: CensusResult,
    thinGap: number = CENSUS_THIN_GAP
): CensusDiff {
    const key = (v: CensusEntryVerdict) => `${v.label}\u0000${v.iterations}`;
    const baseBy = new Map(censusVerdicts(base.rows).map((v) => [key(v), v]));
    const varBy = new Map(censusVerdicts(variant.rows).map((v) => [key(v), v]));
    const diff: CensusDiff = {
        newReds: [],
        fixed: [],
        stillRed: [],
        unmatched: [],
        thinGap,
        ...thinRows(base.rows, variant.rows, thinGap),
    };
    const flip = (v: CensusEntryVerdict): CensusFlip => ({
        label: v.label,
        iterations: v.iterations,
        redSeeds: v.redSeeds,
        moves: v.moves,
    });
    varBy.forEach((v, k) => {
        const b = baseBy.get(k);
        if (!b) {
            diff.unmatched.push(`${v.label} @${v.iterations}`);
            return;
        }
        if (b.ok && !v.ok) diff.newReds.push(flip(v));
        else if (!b.ok && v.ok) diff.fixed.push(flip(b));
        else if (!b.ok && !v.ok) diff.stillRed.push(flip(v));
    });
    baseBy.forEach((b, k) => {
        if (!varBy.has(k)) diff.unmatched.push(`${b.label} @${b.iterations}`);
    });
    return diff;
}

const TIEBREAK = "material-tiebreak";

/** The made-thin half of the diff: rows matched by (label, iterations, seed),
 *  both decided by `material-tiebreak`, the same pick on both arms. */
function thinRows(
    baseRows: readonly CensusRow[],
    variantRows: readonly CensusRow[],
    thinGap: number
): Pick<CensusDiff, "madeThin" | "gapUnknown"> {
    const key = (r: CensusRow) =>
        `${r.label}\u0000${r.iterations}\u0000${r.seed}`;
    const baseBy = new Map<string, CensusRow>();
    for (let i = 0; i < baseRows.length; i++) {
        const r = baseRows[i];
        if (!r.skipped) baseBy.set(key(r), r);
    }
    const madeThin: CensusThinRow[] = [];
    let gapUnknown = 0;
    const vList = variantRows.slice().sort((a, b) => a.id - b.id);
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        const b = baseBy.get(key(v));
        if (!b || v.skipped) continue;
        if (b.mechanism !== TIEBREAK || v.mechanism !== TIEBREAK) continue;
        if (b.move !== v.move) continue;
        if (b.marginGap === undefined || v.marginGap === undefined) {
            gapUnknown++;
            continue;
        }
        if (b.marginGap >= thinGap && v.marginGap < thinGap) {
            madeThin.push({
                label: v.label,
                iterations: v.iterations,
                seed: v.seed,
                move: v.move,
                baseGap: b.marginGap,
                variantGap: v.marginGap,
            });
        }
    }
    return { madeThin, gapUnknown };
}

function formatMs(ms: number): string {
    const s = Math.round(ms / 1000);
    return s < 120
        ? `${s}s`
        : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

function formatDistribution(d: CensusDistribution, digits: number): string {
    const f = (v: number) => v.toFixed(digits);
    return `p50 ${f(d.p50)}, p90 ${f(d.p90)}, p99 ${f(d.p99)}, max ${f(d.max)}, mean ${f(d.mean)}`;
}

/** The three readings, one block each. */
export function formatCensusReadings(r: CensusReadings): string[] {
    const c = r.correctness;
    const p = r.performance;
    const s = r.saturation;
    const t = `${r.thresholdMs}ms`;
    return [
        `correctness: red entries ${c.redEntries}/${c.entries}, red rows ${c.redRows}/${c.rows}`,
        `performance: ms ${formatDistribution(p.ms, 0)}`,
        `             ms/iteration ${formatDistribution(p.msPerIteration, 2)}`,
        `             rows over ${t}: ${p.overThreshold}/${c.rows}`,
        `saturation (threshold ${t}): green over ${s.greenOver}, red under ${s.redUnder}, green under ${s.greenUnder}, red over ${s.redOver}`,
        `note: ${r.note}`,
    ].concat(
        r.width
            ? [
                  `rollout width: pooled ${formatRolloutWidth(r.width.pooled)}`,
                  `               per-entry mean candidates per probing ply ${formatDistribution(r.width.perEntryMean, 2)}`,
              ]
            : []
    );
}

/** The human summary of one arm: totals, timing, the readings when
 *  attached, every red entry. A known failure is counted on its own line: the
 *  weekly census reports `red entries` as news. */
export function formatCensusSummary(
    result: CensusResult,
    knownFailures: readonly KnownFailure[] = KNOWN_FAILURES
): string {
    const verdicts = censusVerdicts(result.rows, knownFailures);
    const red = verdicts.filter((v) => !v.ok && !v.known);
    const known = verdicts.filter((v) => v.known);
    const redSeeds = red.reduce((n, v) => n + v.redSeeds.length, 0);
    const m = result.meta;
    const lines = [
        `blade:census variant=${m.variant ?? "base"}` +
            (m.iterations ? ` iterations=${m.iterations}` : "") +
            (m.match ? ` match=/${m.match}/` : "") +
            (m.failFast ? " fail-fast" : "") +
            (m.sha ? ` sha=${m.sha.slice(0, 10)}` : ""),
        `entries ${verdicts.length}, jobs ${result.rows.length}, red entries ${red.length} (${redSeeds} seeds)`,
        ...(known.length > 0
            ? [
                  `known failures ${known.length}: ${known.filter((v) => !v.ok).length} still failing, ${known.filter((v) => v.ok).length} passing`,
              ]
            : []),
        `wall ${formatMs(m.wallMs)}, cpu ${formatMs(m.cpuMs)}, workers ${m.workers}`,
    ].concat(result.readings ? formatCensusReadings(result.readings) : []);
    for (let i = 0; i < red.length; i++) {
        const v = red[i];
        lines.push(`  RED ${v.label} @${v.iterations} — ${v.moves.join("; ")}`);
    }
    return lines.concat(formatLineCensus(result.rows)).join("\n");
}

/** One Line at one budget, read over its seeds. */
export type CensusLineSummary = {
    label: string;
    iterations: number;
    seeds: number;
    /** Seeds whose first decision followed the Line. */
    firstMove: number;
    /** Seeds that followed it to its end. */
    end: number;
    /** Per seed, the decision it left the Line at (1-based), or "end". */
    stops: string[];
    /** Iterations per second of search loop, over every decision run. */
    iterationsPerSecond: number;
};

/** The Line rows of an arm, one summary per (Line, budget). */
export function lineCensusSummaries(
    rows: readonly CensusRow[]
): CensusLineSummary[] {
    const by = new Map<string, CensusRow[]>();
    const ordered = rows.slice().sort((a, b) => a.id - b.id);
    for (let i = 0; i < ordered.length; i++) {
        const r = ordered[i];
        if (!r.line) continue;
        const key = `${r.label}\u0000${r.iterations}`;
        const list = by.get(key) ?? [];
        list.push(r);
        by.set(key, list);
    }
    const out: CensusLineSummary[] = [];
    by.forEach((list) => {
        const decisions = list.flatMap((r) => r.line!.decisions);
        const its = decisions.reduce((n, d) => n + d.iterations, 0);
        const ms = decisions.reduce((n, d) => n + d.ms, 0);
        out.push({
            label: list[0].label,
            iterations: list[0].iterations,
            seeds: list.length,
            firstMove: list.filter((r) => r.line!.failedAt !== 0).length,
            end: list.filter((r) => r.line!.failedAt === null).length,
            stops: list.map(
                (r) =>
                    `seed ${r.seed}: ${r.line!.failedAt === null ? "end" : `decision ${r.line!.failedAt + 1}`}`
            ),
            iterationsPerSecond: ms > 0 ? (its * 1000) / ms : 0,
        });
    });
    return out;
}

/** The Line block of an arm's summary; empty when it ran no Line. */
export function formatLineCensus(rows: readonly CensusRow[]): string[] {
    const summaries = lineCensusSummaries(rows);
    if (summaries.length === 0) return [];
    return ["lines (first move / end, of seeds):"].concat(
        summaries.map(
            (s) =>
                `  ${s.label} @${s.iterations} — first ${s.firstMove}/${s.seeds}, end ${s.end}/${s.seeds}, ${s.iterationsPerSecond.toFixed(0)} it/s — ${s.stops.join("; ")}`
        )
    );
}

/** The human rendering of a diff, new reds first. */
export function formatCensusDiff(diff: CensusDiff): string {
    const section = (title: string, flips: CensusFlip[]) =>
        flips.length === 0
            ? []
            : [`${title} (${flips.length}):`].concat(
                  flips.map(
                      (f) =>
                          `  ${f.label} @${f.iterations} — ${f.redSeeds.length} seeds: ${f.moves.join("; ")}`
                  )
              );
    const newSeeds = diff.newReds.reduce((n, f) => n + f.redSeeds.length, 0);
    const thin = diff.madeThin;
    const t = diff.thinGap;
    return [
        `new reds ${diff.newReds.length} (${newSeeds} seeds), fixed ${diff.fixed.length}, still red ${diff.stillRed.length}, unmatched ${diff.unmatched.length}, made thin ${thin.length}`,
    ]
        .concat(
            section("NEW RED (green in base)", diff.newReds),
            section("FIXED (red in base)", diff.fixed),
            section("STILL RED", diff.stillRed),
            thin.length === 0
                ? []
                : [
                      `MADE THIN (${thin.length}; material-tiebreak on both arms, same pick, root margin gap under ${t}, was ${t} or more):`,
                  ].concat(
                      thin.map(
                          (r) =>
                              `  ${r.label} @${r.iterations} seed ${r.seed} — ${r.move}: gap ${r.baseGap.toFixed(1)} → ${r.variantGap.toFixed(1)}`
                      )
                  ),
            diff.gapUnknown
                ? [
                      `gap unknown on ${diff.gapUnknown} same-pick tie-break rows (an arm written without the field): not compared`,
                  ]
                : [],
            diff.unmatched.length
                ? [
                      `unmatched (run by one arm only): ${diff.unmatched.join("; ")}`,
                  ]
                : []
        )
        .join("\n");
}
