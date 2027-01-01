/**
 * The mechanism boards' own expectations (issue #13714): boards that are no
 * `must` entry, because their answer tests the engine or the evaluator and not
 * a decision ten players agree on. Every board is run, so an expectation there
 * is never a comment. Same runner and budget as an entry; no known failures: a
 * board the Bot stops passing is a regression.
 */

import { describe, expect, it } from "vitest";
import { runBladeScenario } from "..";
import { MECHANISM_BOARDS } from "./mechanismBoards.helper";

describe("mechanism boards", () => {
    for (const board of MECHANISM_BOARDS) {
        // No timeout: a verdict depends on iterations, never on the clock
        // (issue #6567).
        it(board.label, { timeout: 0 }, () => {
            const result = runBladeScenario(board);
            expect(result.ok, result.failureMessage).toBe(true);
        });
    }
});
