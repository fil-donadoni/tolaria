// `bun run playbook:export` flags and report (ADR 0187). Pure: argv in,
// options or a thrown usage error out; a summary in, report lines out.
//
// The entries are the Playbook — the part of the project that is not
// published with the code — so the export never writes inside the checkout.

import { isAbsolute, relative, resolve, sep } from "node:path";

export type PlaybookExportArgs = {
    /** Where the entries go, as JSON Lines. Never inside the checkout. */
    out?: string;
};

export const PLAYBOOK_EXPORT_USAGE =
    "usage: bun run playbook:export -- [--out <entries.jsonl>]";

export function parsePlaybookExportArgs(
    argv: readonly string[]
): PlaybookExportArgs {
    const args: PlaybookExportArgs = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === "--out") {
            const v = argv[i + 1];
            if (v === undefined || v.startsWith("--")) {
                throw new Error(
                    `--out needs a value\n${PLAYBOOK_EXPORT_USAGE}`
                );
            }
            args.out = v;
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
};

/** The report: counts, then one line per refused Verdict. */
export function formatPlaybookExport(
    summary: PlaybookExportSummary,
    catalogueVersion: string,
    out: string
): string {
    const lines = [
        `playbook:export — catalogue ${catalogueVersion}`,
        `  store Verdicts ${summary.store}: exam side ${summary.exam}, Playbook side ${summary.playbookSide}`,
        `  entries ${summary.entries}, refused ${summary.refusals.length}`,
        ...summary.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`),
        `  → ${out}`,
    ];
    return lines.join("\n");
}
