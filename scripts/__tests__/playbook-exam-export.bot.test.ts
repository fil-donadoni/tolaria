// `playbook:exam-export` (PRD issue #12502): an exam Verdict leaves as one
// row in the Playbook entries' shape — the position's and each candidate's
// Generated Vector, the right index, the Verdict id, its Decision Class —
// with the Brain's pick per seed and, when a store is read, the likeness
// pick; a store-side Verdict is refused. Then the script half's flags and
// report.

import { describe, expect, it } from "vitest";
import { playbookExamRowOf } from "../../convex/gre/ai/playbook/examExport";
import {
    entryProposing,
    fullPullPlaybook,
    THREE_CREATURES,
} from "../../convex/gre/ai/playbook/__tests__/playbook.fixture";
import { verdictsFromRegistry } from "../../convex/gre/ai/verdicts";
import type { Verdict } from "../../convex/gre/ai/verdicts/types";
import {
    formatPlaybookExamExport,
    parsePlaybookExamExportArgs,
} from "../lib/playbook-exam-export";

const BUDGET = { iterations: THREE_CREATURES.budget.iterations, seeds: [1] };

/** The three-creature board as a game-less Verdict: casting a one-drop
 *  is right. On the exam exactly when the exam split holds its id. */
function oneDropVerdict(): Verdict {
    const v = verdictsFromRegistry([THREE_CREATURES]).verdicts[0];
    if (!v) throw new Error("the fixture yields no verdict");
    return v;
}

describe("an exam Verdict as a row (PRD issue #12502)", () => {
    it("carries the entry's shape, the Brain's pick and the likeness pick", () => {
        const verdict = oneDropVerdict();
        const bears = fullPullPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const out = playbookExamRowOf(verdict, new Set([verdict.id]), {
            catalogueVersion: "test",
            budget: BUDGET,
            playbook: bears,
        });
        if (!("row" in out)) throw new Error(`refused: ${out.refused}`);
        const { row } = out;
        expect(row.side).toBe("exam");
        expect(row.verdictId).toBe(verdict.id);
        expect(row.decisionClass).toBe("cast");
        expect(row.catalogueVersion).toBe("test");
        expect(row.vectors.position.length).toBeGreaterThan(0);
        expect(row.vectors.candidates).toHaveLength(verdict.candidates.length);
        const oneDrops = verdict.candidates.flatMap((c, i) =>
            /Elvish Mystic|Savannah Lions/.test(c.description) ? [i] : []
        );
        expect(oneDrops).toHaveLength(2);
        expect(row.rightIndexes).toEqual(oneDrops);
        // Which of the two tied one-drops wins is the refit's (issue #14650).
        const { picks, ...brain } = row.brain;
        expect(brain).toEqual({
            iterations: BUDGET.iterations,
            seeds: BUDGET.seeds,
            agreed: 1,
        });
        expect(picks).toHaveLength(1);
        expect(oneDrops).toContain(picks[0]);
        const proposed = row.likeness?.proposed;
        expect(proposed).not.toBeNull();
        expect(verdict.candidates[proposed as number].description).toMatch(
            /Grizzly Bears/
        );
        expect(row.likeness?.agrees).toBe(false);
    }, 240_000);

    it("carries no likeness pick when no store is read", () => {
        const verdict = oneDropVerdict();
        const out = playbookExamRowOf(verdict, new Set([verdict.id]), {
            catalogueVersion: "test",
            budget: BUDGET,
        });
        if (!("row" in out)) throw new Error(`refused: ${out.refused}`);
        expect(out.row.likeness).toBeUndefined();
        expect(out.row.brain.picks).toHaveLength(1);
    }, 240_000);

    it("refuses a store-side Verdict", () => {
        const verdict = oneDropVerdict();
        const out = playbookExamRowOf(verdict, new Set(), {
            catalogueVersion: "test",
            budget: BUDGET,
        });
        expect(out).toEqual({
            verdictId: verdict.id,
            refused:
                "a store-side Verdict: the exam export holds the Exam Side only",
        });
    });
});

describe("playbook:exam-export flags", () => {
    it("reads the out path, the store, its curve and the budget", () => {
        expect(
            parsePlaybookExamExportArgs([
                "--out",
                "/tmp/x.jsonl",
                "--store",
                "a.jsonl,b.jsonl",
                "--calibration",
                "a.calibration.json",
                "--iterations",
                "50",
            ])
        ).toEqual({
            out: "/tmp/x.jsonl",
            store: ["a.jsonl", "b.jsonl"],
            calibration: "a.calibration.json",
            iterations: 50,
        });
        expect(parsePlaybookExamExportArgs([])).toEqual({});
    });

    it("refuses an unknown flag, a missing value, a bad budget, a curve with no store", () => {
        expect(() => parsePlaybookExamExportArgs(["--seed", "1"])).toThrow(
            /unknown flag --seed/
        );
        expect(() => parsePlaybookExamExportArgs(["--out"])).toThrow(
            /--out needs a value/
        );
        expect(() =>
            parsePlaybookExamExportArgs(["--iterations", "0"])
        ).toThrow(/positive integer/);
        expect(() =>
            parsePlaybookExamExportArgs(["--calibration", "c.json"])
        ).toThrow(/with a --store only/);
    });
});

describe("playbook:exam-export report", () => {
    it("prints the counts, the refusals and both picks' agreement", () => {
        const text = formatPlaybookExamExport(
            {
                exam: 3,
                rows: 2,
                refusals: [{ verdictId: "store:x", refused: "indifferent" }],
                iterations: 400,
                seeds: 5,
                brain: { strict: 1, seedsAgreed: 6, seeds: 10 },
                likeness: {
                    store: "Playbook: 9 entries",
                    agrees: 2,
                    answered: 2,
                },
            },
            "abc",
            "/tmp/rows.jsonl"
        );
        expect(text).toContain("exam split 3 Verdicts: rows 2, refused 1");
        expect(text).toContain("    store:x: indifferent");
        expect(text).toContain(
            "Brain alone at 400 iterations × 5 seeds: strict 1/2 (50.0%), seeds 6/10"
        );
        expect(text).toContain("likeness pick: 2/2 (100.0%), answered 2/2");
        const bare = formatPlaybookExamExport(
            {
                exam: 0,
                rows: 0,
                refusals: [],
                iterations: 400,
                seeds: 5,
                brain: { strict: 0, seedsAgreed: 0, seeds: 0 },
            },
            "abc",
            "/tmp/rows.jsonl"
        );
        expect(bare).toContain("likeness pick: not read (no --store)");
    });
});
