/**
 * `selectRootMove`'s announcement-variant stage never swaps a cast for a
 * sibling variant whose cost loses the mover the game (issue #12078).
 *
 * CR 119.4: a life payment is subtracted from the life total as the cost is
 * paid; CR 704.5a: a player at 0 or less life loses the game. At a root where
 * every line loses, the best mean sits inside `outcomeEps` of zero, so the
 * lethal `X` of a pay-life spell counts as outcome-equal with the argmax, and
 * the resolved margin ranks it first for what it kills. The blade entry below
 * is that root under the Brain alone; this file runs it in seconds so a
 * proof-of-failure does not wait for the blade suite.
 */

import { describe, expect, it } from "vitest";
import { findBladeScenario, runBladeScenario } from "../blade";
import type { BladeScenario } from "../blade/types";

const LOST_ROOT =
    "life X: Toxic Deluge at a lost root sweeps the Elves, never pays to lethal for the Bears";

function entry(label: string): BladeScenario {
    const found = findBladeScenario(label);
    if (!found) throw new Error(`No blade entry "${label}"`);
    return found;
}

describe("announcement-variant: a lethal cost never outranks a survivable one (CR 119.4, 704.5a)", () => {
    it("keeps the X the Bot survives at a root whose every line loses", () => {
        const result = runBladeScenario(entry(LOST_ROOT));
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);
});
