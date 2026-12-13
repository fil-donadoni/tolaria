// `bun run playbook:exam-export` flags and report (PRD issue #12502). Pure:
// argv in, options or a thrown usage error out; a summary in, report lines
// out.
//
// The rows hold the exam's positions and their vectors — material of the
// private Playbook repository's experiment, never published with the code —
// so the export never writes inside the checkout (`isInsideCheckout`).

export type PlaybookExamExportArgs = {
    /** Where the rows go, as JSON Lines. Never inside the checkout. */
    out?: string;
    /** The store's entries files (`playbook:export --out`): each row then
     *  carries the Playbook's likeness pick. Absent: no likeness pick. */
    store?: string[];
    /** The store's fitted curve (`<out>.calibration.json`), read with it. */
    calibration?: string;
    /** The Brain's search budget per seed; absent, 400 (the pick
     *  agreement's). */
    iterations?: number;
};

export const PLAYBOOK_EXAM_EXPORT_USAGE =
    "usage: bun run playbook:exam-export -- [--out <rows.jsonl>] [--store <entries.jsonl>[,…] [--calibration <curve.json>]] [--iterations <n>]";

export function parsePlaybookExamExportArgs(
    argv: readonly string[]
): PlaybookExamExportArgs {
    const args: PlaybookExamExportArgs = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (
            flag !== "--out" &&
            flag !== "--store" &&
            flag !== "--calibration" &&
            flag !== "--iterations"
        ) {
            throw new Error(
                `unknown flag ${flag}\n${PLAYBOOK_EXAM_EXPORT_USAGE}`
            );
        }
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${PLAYBOOK_EXAM_EXPORT_USAGE}`
            );
        }
        if (flag === "--out") args.out = v;
        else if (flag === "--calibration") args.calibration = v;
        else if (flag === "--store") args.store = v.split(",").filter(Boolean);
        else {
            const n = Number(v);
            if (!Number.isInteger(n) || n <= 0) {
                throw new Error(
                    `--iterations needs a positive integer, got ${v}\n${PLAYBOOK_EXAM_EXPORT_USAGE}`
                );
            }
            args.iterations = n;
        }
        i++;
    }
    if (args.calibration !== undefined && args.store === undefined) {
        throw new Error(
            `--calibration is read with a --store only\n${PLAYBOOK_EXAM_EXPORT_USAGE}`
        );
    }
    return args;
}

/** What the engine half writes beside the rows. */
export type PlaybookExamExportSummary = {
    /** Verdicts of the exam split (`heldOutVerdicts`) — a game-named one on
     *  the store side among them is refused, so the Exam Side is `rows`
     *  plus the refusals that are not store-side. */
    exam: number;
    rows: number;
    refusals: { verdictId: string; refused: string }[];
    iterations: number;
    seeds: number;
    brain: { strict: number; seedsAgreed: number; seeds: number };
    /** Present when a store was named. */
    likeness?: { store: string; agrees: number; answered: number };
};

/** The report: counts, the refusals, then the two picks' agreement over the
 *  rows — the paired baseline the experiment is read against. */
export function formatPlaybookExamExport(
    summary: PlaybookExamExportSummary,
    catalogueVersion: string,
    out: string
): string {
    const pct = (a: number, n: number) =>
        n === 0 ? "—" : `${a}/${n} (${((100 * a) / n).toFixed(1)}%)`;
    const lines = [
        `playbook:exam-export — catalogue ${catalogueVersion}`,
        `  exam split ${summary.exam} Verdicts: rows ${summary.rows}, refused ${summary.refusals.length}`,
        ...summary.refusals.map((r) => `    ${r.verdictId}: ${r.refused}`),
        `  Brain alone at ${summary.iterations} iterations × ${summary.seeds} seeds: strict ${pct(summary.brain.strict, summary.rows)}, seeds ${summary.brain.seedsAgreed}/${summary.brain.seeds}`,
    ];
    const l = summary.likeness;
    lines.push(
        l === undefined
            ? "  likeness pick: not read (no --store)"
            : `  likeness pick: ${pct(l.agrees, summary.rows)}, answered ${pct(l.answered, summary.rows)} — ${l.store}`,
        `  → ${out} (outside the checkout: never commit it)`
    );
    return lines.join("\n");
}
