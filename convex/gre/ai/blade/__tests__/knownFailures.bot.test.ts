/**
 * Known failures (issue #13714, ADR 0070 §2): one tier, and a list of the
 * entries the Bot gets wrong today that cannot go stale. The live list is
 * held against the registry by the integrity suite (`blade.shard-0.spec.ts`)
 * and against the Bot by every blade runner; this proves the two functions
 * those runs ask.
 */
import { describe, expect, it } from "vitest";
import {
    bladeVerdictProblem,
    isKnownFailure,
    knownFailureProblems,
    type KnownFailure,
} from "../knownFailures";

const ROWS: KnownFailure[] = [{ label: "listed", issue: 111 }];
const PASSED = { ok: true, failureMessage: "" };
const FAILED = { ok: false, failureMessage: "seed 1: chose [pass]" };

describe("bladeVerdictProblem — what a blade run's verdict owes", () => {
    it("an entry not on the list must pass", () => {
        expect(bladeVerdictProblem("free", PASSED, { rows: ROWS })).toBe("");
        expect(bladeVerdictProblem("free", FAILED, { rows: ROWS })).toBe(
            "seed 1: chose [pass]"
        );
    });

    it("an entry on the list must fail", () => {
        expect(bladeVerdictProblem("listed", FAILED, { rows: ROWS })).toBe("");
    });

    it("a listed entry that passes is red, and the message says to delete its row", () => {
        const problem = bladeVerdictProblem("listed", PASSED, { rows: ROWS });
        expect(problem).toContain('delete its row "listed"');
        expect(problem).toContain("issue #111");
        expect(problem).toContain("knownFailures.ts");
    });

    it("an experiment leg judges the entries off the list only", () => {
        const opts = { rows: ROWS, experiment: true };
        expect(bladeVerdictProblem("listed", PASSED, opts)).toBe("");
        expect(bladeVerdictProblem("listed", FAILED, opts)).toBe("");
        expect(bladeVerdictProblem("free", FAILED, opts)).toBe(
            "seed 1: chose [pass]"
        );
    });
});

describe("knownFailureProblems — the list names real entries, once, with an issue", () => {
    it("accepts a row that names an entry", () => {
        expect(knownFailureProblems(["listed", "free"], ROWS)).toEqual([]);
    });

    it("reds on a row whose label names no entry", () => {
        const problems = knownFailureProblems(["free"], ROWS);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('"listed" names no blade entry');
    });

    it("reds on a label listed twice, and on a row with no issue", () => {
        expect(
            knownFailureProblems(["listed"], [...ROWS, ...ROWS])
        ).toHaveLength(1);
        expect(
            knownFailureProblems(["listed"], [{ label: "listed", issue: 0 }])
        ).toHaveLength(1);
    });
});

describe("isKnownFailure", () => {
    it("reads the list by exact label", () => {
        expect(isKnownFailure("listed", ROWS)).toBe(true);
        expect(isKnownFailure("list", ROWS)).toBe(false);
    });
});
