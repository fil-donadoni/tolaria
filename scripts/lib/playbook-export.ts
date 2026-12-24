// `bun run playbook:export` flags and report (ADR 0187). Pure: argv in,
// options or a thrown usage error out; a summary in, report lines out.
//
// The entries are the Playbook — the part of the project that is not
// published with the code — so the export never writes inside the checkout.

import { isAbsolute, relative, resolve, sep } from "node:path";

export type PlaybookExportArgs = {
    /** Where the entries go, as JSON Lines. Never inside the checkout. */
    out?: string;
    /** The moderation's rulings directory (`playbook:moderate --rulings`).
     *  Absent: no designated player's decision is read at all. */
    rulings?: string;
    /** The store's other entries files — the lowered Synthetic Verdicts
     *  (`playbook:synthetic lower`). Their entries go through the
     *  separability gate with this export's own, and the admitted ones are
     *  written to `out` beside them (issue #12172). Never written. */
    store?: string[];
    /** The Unsettled sets (`playbook:synthetic rejudge`, issue #13799): every
     *  synthetic entry of the `store` files standing on one of their
     *  positions is left out of `out`, until the owner has looked. */
    unsettled?: string[];
    /** The kinds of variant generated around each `must` entry
     *  (issue #12050): `none`, or a comma-separated list. Absent: every
     *  kind. Checked by the engine half. */
    variants?: string;
    /** Write the suite instead of the store (issue #13842): every original
     *  `must` and Must-not entry, the held-out fifth included, no variant —
     *  so none of `store`, `rulings`, `variants`. */
    suite?: boolean;
};

/** The flags only the store export reads: refused beside `--suite`. */
const STORE_ONLY_FLAGS = [
    "--rulings",
    "--store",
    "--unsettled",
    "--variants",
] as const;

export const PLAYBOOK_EXPORT_USAGE =
    "usage: bun run playbook:export -- [--out <entries.jsonl>] [--rulings <dir>] [--store <entries.jsonl>[,…] [--unsettled <unsettled.jsonl>[,…]]] [--variants none|<kind>[,…]]\n       bun run playbook:export -- --suite [--out <suite.jsonl>]";

/** Where the store's fitted curve is written: beside the entries,
 *  `<name>.calibration.json` (issue #12048). */
export function playbookCalibrationPathOf(out: string): string {
    return `${out.replace(/\.jsonl$/, "")}.calibration.json`;
}

export function parsePlaybookExportArgs(
    argv: readonly string[]
): PlaybookExportArgs {
    const args: PlaybookExportArgs = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === "--suite") {
            args.suite = true;
        } else if (
            flag === "--out" ||
            flag === "--rulings" ||
            flag === "--store" ||
            flag === "--unsettled" ||
            flag === "--variants"
        ) {
            const v = argv[i + 1];
            if (v === undefined || v.startsWith("--")) {
                throw new Error(
                    `${flag} needs a value\n${PLAYBOOK_EXPORT_USAGE}`
                );
            }
            if (flag === "--out") args.out = v;
            else if (flag === "--rulings") args.rulings = v;
            else if (flag === "--variants") args.variants = v;
            else if (flag === "--unsettled") {
                args.unsettled = v.split(",").filter(Boolean);
            } else args.store = v.split(",").filter(Boolean);
            i++;
        } else {
            throw new Error(`unknown flag ${flag}\n${PLAYBOOK_EXPORT_USAGE}`);
        }
    }
    if (args.unsettled && !args.store) {
        throw new Error(
            `--unsettled needs --store: it leaves out the store files' Unsettled positions\n${PLAYBOOK_EXPORT_USAGE}`
        );
    }
    if (args.suite) {
        const storeOnly = STORE_ONLY_FLAGS.find((f) => argv.includes(f));
        if (storeOnly !== undefined) {
            throw new Error(
                `--suite takes no ${storeOnly}: the suite is the must tier's originals alone, no store file, no designated record, no variant\n${PLAYBOOK_EXPORT_USAGE}`
            );
        }
    }
    return args;
}

/** Whether `path` (resolved from `cwd`) lies inside `root`. */
export function isInsideCheckout(
    root: string,
    path: string,
    cwd: string = process.cwd()
): boolean {
    const rel = relative(resolve(root), resolve(cwd, path));
    return (
        rel === "" ||
        (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
    );
}

/** What the engine half writes beside the entries. */
export type PlaybookExportSummary = {
    store: number;
    exam: number;
    playbookSide: number;
    entries: number;
    refusals: { verdictId: string; refused: string }[];
    /** The designated players' admitted records the engine half was handed:
     *  how many became entries, and why the others did not. */
    designated?: {
        entries: number;
        refusals: { verdictId: string; refused: string }[];
    };
    /** The `must` tier as a source (issue #12050); absent when the store
     *  holds Parallel Scenarios, which keep every original out. */
    must?: MustTierExportCounts;
    /** Present when the store holds Parallel Scenarios (issue #13803): how
     *  many were offered to the gate, and how many store-file entries were
     *  withheld as originals. */
    parallel?: { entries: number; withheldFromStoreFiles: number };
    /** The separability gate over the whole store (issue #12172). */
    separability?: PlaybookExportSeparability;
    /** The curve fitted over the whole store (issue #12048). */
    calibration?: PlaybookExportCalibration;
};

/** What the engine half reports of the separability gate
 *  (`playbookSeparabilityGate`, `separabilityCensus`). */
export type PlaybookExportSeparability = {
    epsilon: number;
    /** Entries the gate read: this export's plus the `--store` files'. */
    offered: number;
    fromStoreFiles: number;
    kept: number;
    refusals: { verdictId: string; refused: string }[];
    census: {
        refusedEntries: number;
        refusedJudgements: number;
        bySource: { source: string; entries: number }[];
        rows: {
            key: string;
            declared: boolean;
            judgements: number;
            entries: number;
        }[];
    };
};

/** One source kind's share of the fit's questions
 *  (`playbookReliabilityBySource`). */
export type PlaybookExportSourceRow = {
    source: string;
    proposals: number;
    right: number;
    slope: number;
    bands: { proposals: number; right: number }[];
};

/** What the engine half reports of the suite (`mustSuiteExport`). */
export type PlaybookSuiteSummary = {
    positions: number;
    entries: number;
    refusals: { verdictId: string; reason: string; refused: string }[];
    byReason: { reason: string; count: number }[];
};

/** The `--suite` report: the counts, the refusals by reason, one line per
 *  refused original. */
export function formatPlaybookSuite(
    summary: PlaybookSuiteSummary,
    catalogueVersion: string,
    out: string
): string {
    const reasons = summary.byReason
        .map((r) => `${r.reason} ${r.count}`)
        .join(", ");
    return [
        `playbook:export --suite — catalogue ${catalogueVersion}`,
        `  must and Must-not originals ${summary.positions}: entries ${summary.entries}, refused ${summary.refusals.length}${reasons.length > 0 ? ` (${reasons})` : ""}`,
        ...summary.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`),
        `  → ${out} (the suite: read it with python -m policy.rules --suite)`,
    ].join("\n");
}

/** What the engine half reports of the must tier (`mustTierExport`). */
export type MustTierExportCounts = {
    positions: number;
    heldOut: number;
    storeSide: number;
    entries: number;
    refusals: { verdictId: string; refused: string }[];
    variants: {
        generated: number;
        admitted: number;
        droppedByBrain: number;
        droppedByLowering: number;
    };
};

/** What the engine half reports of the curve it fitted: the store it read,
 *  the leave-one-out counts, the curve and its reliability bands. */
export type PlaybookExportCalibration = {
    path: string;
    /** Entries the fit read: every one the gate admitted. */
    storeEntries: number;
    units: number;
    /** Game questions asked back; a must-tier entry is never one. */
    questions: number;
    answered: number;
    right: number;
    intercept: number;
    slope: number;
    candidatesSlope: number;
    bands: {
        from: number;
        to: number;
        proposals: number;
        right: number;
        meanFitted: number;
        meanPull: number;
    }[];
    /** The questions by the source of the entry asked, and by the source of
     *  the proposal's nearest supporter. */
    byAskedSource: PlaybookExportSourceRow[];
    bySupporterSource: PlaybookExportSourceRow[];
};

/** What the script half selected of the designated records
 *  (`selectAdmittedDesignated`), before the engine half lowered them. */
export type DesignatedExportCounts = {
    records: number;
    exam: number;
    sealed: number;
    unmoderated: number;
    rejected: number;
    admitted: number;
    unreadable: number;
};

/** The report: counts, then one line per refused Verdict, then the
 *  designated players' records when a rulings directory was read. */
export function formatPlaybookExport(
    summary: PlaybookExportSummary,
    catalogueVersion: string,
    out: string,
    designated?: DesignatedExportCounts
): string {
    const lines = [
        `playbook:export — catalogue ${catalogueVersion}`,
        `  store Verdicts ${summary.store}: exam side ${summary.exam}, Playbook side ${summary.playbookSide}`,
        `  entries ${summary.entries}, refused ${summary.refusals.length}`,
        ...summary.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`),
    ];
    if (designated === undefined) {
        lines.push("  designated players' records: not read (no --rulings)");
    } else {
        const lowered = summary.designated ?? { entries: 0, refusals: [] };
        lines.push(
            `  designated records ${designated.records}: exam side ${designated.exam}, sealed games ${designated.sealed}, unmoderated ${designated.unmoderated}, rejected ${designated.rejected}, admitted ${designated.admitted}${designated.unreadable > 0 ? `; ${designated.unreadable} unreadable` : ""}`,
            `  designated-player entries ${lowered.entries}, refused ${lowered.refusals.length}`,
            ...lowered.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`)
        );
    }
    const m = summary.must;
    if (m !== undefined) {
        const v = m.variants;
        lines.push(
            `  must positions ${m.positions}: held out ${m.heldOut}, store side ${m.storeSide}`,
            `  must-tier entries ${m.entries}, refused ${m.refusals.length}`,
            ...m.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`),
            `  variants ${v.generated}: admitted ${v.admitted}, dropped ${v.droppedByBrain + v.droppedByLowering} (${v.droppedByBrain} the Brain does not answer, ${v.droppedByLowering} that do not lower)`
        );
    }
    const p = summary.parallel;
    if (p !== undefined) {
        lines.push(
            `  Parallel Scenarios ${p.entries}: the must tier is not exported, every original held out (${p.withheldFromStoreFiles} --store entries withheld)`
        );
    }
    const g = summary.separability;
    if (g !== undefined) {
        lines.push(
            `  separability gate at ε = ${g.epsilon} over ${g.offered} entries (${g.fromStoreFiles} from --store files): kept ${g.kept}, refused ${g.refusals.length} (${g.census.refusedJudgements} judgements)${g.census.bySource.length > 0 ? ` — ${g.census.bySource.map((r) => `${r.source} ${r.entries}`).join(", ")}` : ""}`,
            ...g.census.rows.map(
                (r) =>
                    `    ${r.declared ? `declared pair, discriminant ${r.key}` : r.key}: ${r.judgements} judgements, ${r.entries} entries`
            ),
            ...g.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`)
        );
    }
    const c = summary.calibration;
    if (c !== undefined) {
        const share = (r: { proposals: number; right: number }) =>
            r.proposals === 0
                ? "–"
                : `${Math.round((100 * r.right) / r.proposals)}%`;
        const bySource = (label: string, rows: PlaybookExportSourceRow[]) =>
            rows.map(
                (r) =>
                    `    ${label} ${r.source}: ${r.right}/${r.proposals} right, slope ${r.slope.toFixed(3)}, by confidence fifth ${r.bands.map(share).join(" / ")}`
            );
        lines.push(
            `  curve on ${c.questions} game questions against ${c.storeEntries} store entries (${c.units} units, each left out whole when asked: a game, or a must position with its variants): answered ${c.answered}, right ${c.right}`,
            `    p = σ(${c.intercept.toFixed(3)} + ${c.slope.toFixed(3)}·ln(confidence) + ${c.candidatesSlope.toFixed(3)}·ln(candidates))${c.slope > 0 ? "" : " — does not rise with the confidence: pulls nothing"}`,
            ...c.bands.map(
                (b) =>
                    `    confidence ${b.from.toPrecision(3)}–${b.to.toPrecision(3)}: ${b.right}/${b.proposals} right, fitted ${(b.meanFitted * 100).toFixed(1)}%, pull ${(b.meanPull * 100).toFixed(1)}%`
            ),
            ...bySource("asked of", c.byAskedSource),
            ...bySource("nearest supporter", c.bySupporterSource),
            `    → ${c.path}`
        );
    }
    lines.push(
        g !== undefined && g.fromStoreFiles > 0
            ? `  → ${out} (the whole store: load it alone)`
            : `  → ${out}`
    );
    return lines.join("\n");
}
