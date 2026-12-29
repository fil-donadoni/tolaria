/**
 * Blade SEQUENCE entries (issue #10470, ADR 0185) — `sequence.ts`. Two
 * consecutive Bot decisions through the live Brain request path, the second
 * on the tree the first kept, asserted with and without it. A sequence listed
 * in `knownFailures.ts` must fail, every other one must pass.
 */

import { describe, expect, it } from "vitest";
import { bladeVerdictProblem } from "../knownFailures";
import { runBladeSequence } from "../sequence";
import { BLADE_SEQUENCES } from "../sequences";

describe("blade sequences (tree reuse)", () => {
    for (const entry of BLADE_SEQUENCES) {
        it(entry.label, () => {
            const result = runBladeSequence(entry);
            const problem = bladeVerdictProblem(entry.label, result);
            expect(problem, problem).toBe("");
        });
    }
});
