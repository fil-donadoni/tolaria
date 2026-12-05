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
};

export const PLAYBOOK_EXPORT_USAGE =
    "usage: bun run playbook:export -- [--out <entries.jsonl>] [--rulings <dir>]";

export function parsePlaybookExportArgs(
    argv: readonly string[]
): PlaybookExportArgs {
    const args: PlaybookExportArgs = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === "--out" || flag === "--rulings") {
            const v = argv[i + 1];
            if (v === undefined || v.startsWith("--")) {
                throw new Error(
                    `${flag} needs a value\n${PLAYBOOK_EXPORT_USAGE}`
                );
            }
            if (flag === "--out") args.out = v;
            else args.rulings = v;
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
    lines.push(`  → ${out}`);
    return lines.join("\n");
}
