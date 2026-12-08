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
     *  (`playbook:synthetic lower`) — which the curve is fitted over beside
     *  this export's own entries (issue #12048). Never written. */
    store?: string[];
    /** The kinds of variant generated around each `must` entry
     *  (issue #12050): `none`, or a comma-separated list. Absent: every
     *  kind. Checked by the engine half. */
    variants?: string;
};

export const PLAYBOOK_EXPORT_USAGE =
    "usage: bun run playbook:export -- [--out <entries.jsonl>] [--rulings <dir>] [--store <entries.jsonl>[,…]] [--variants none|<kind>[,…]]";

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
        if (
            flag === "--out" ||
            flag === "--rulings" ||
            flag === "--store" ||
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
            else args.store = v.split(",").filter(Boolean);
            i++;
        } else {
            throw new Error(`unknown flag ${flag}\n${PLAYBOOK_EXPORT_USAGE}`);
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
    /** The `must` tier as a source (issue #12050). */
    must?: MustTierExportCounts;
    /** The curve fitted over the whole store (issue #12048). */
    calibration?: PlaybookExportCalibration;
};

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
    /** Entries the fit read: this export's plus the `--store` files'. */
    storeEntries: number;
    units: number;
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
};

/** What the script half selected of the designated records
 *  (`selectAdmittedDesignated`), before the engine half lowered them. */
export type DesignatedExportCounts = {
    records: number;
    exam: number;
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
            `  designated records ${designated.records}: exam side ${designated.exam}, unmoderated ${designated.unmoderated}, rejected ${designated.rejected}, admitted ${designated.admitted}${designated.unreadable > 0 ? `; ${designated.unreadable} unreadable` : ""}`,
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
    const c = summary.calibration;
    if (c !== undefined) {
        lines.push(
            `  curve over ${c.storeEntries} store entries (${c.units} units left out whole: a game, or a must position with its variants): answered ${c.answered}, right ${c.right}`,
            `    p = σ(${c.intercept.toFixed(3)} + ${c.slope.toFixed(3)}·ln(confidence) + ${c.candidatesSlope.toFixed(3)}·ln(candidates))${c.slope > 0 ? "" : " — does not rise with the confidence: pulls nothing"}`,
            ...c.bands.map(
                (b) =>
                    `    confidence ${b.from.toPrecision(3)}–${b.to.toPrecision(3)}: ${b.right}/${b.proposals} right, fitted ${(b.meanFitted * 100).toFixed(1)}%, pull ${(b.meanPull * 100).toFixed(1)}%`
            ),
            `    → ${c.path}`
        );
    }
    lines.push(`  → ${out}`);
    return lines.join("\n");
}
