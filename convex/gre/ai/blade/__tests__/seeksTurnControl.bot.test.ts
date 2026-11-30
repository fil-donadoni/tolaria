/**
 * Issue #9541: the Bot seeks a Turn Control (CR 723.1, ADR 0181). The two
 * halves of the Mindslaver discriminating pair are the blade suite's; this
 * file runs them alone, one case per seed, so a proof-of-failure finishes in
 * seconds rather than a blade shard.
 */

import { describe, expect, it } from "vitest";
import {
    bladeScenarioAtSeed,
    bladeScenarioSeeds,
    findBladeScenario,
    runBladeScenario,
} from "..";

const TAKES =
    "discriminating pair: takes the opponent's next turn with Mindslaver at its own end step";
const KEEPS =
    "discriminating pair: keeps Mindslaver when the opponent's next turn holds nothing to take";

function entry(label: string) {
    const found = findBladeScenario(label);
    if (!found) throw new Error(`No blade entry "${label}"`);
    return found;
}

describe("seeks a Turn Control worth taking (issue #9541)", () => {
    const takes = entry(TAKES);
    it.each(bladeScenarioSeeds(takes))(
        "activates Mindslaver at the opponent when their next turn holds plays (seed %i)",
        (seed) => {
            const result = runBladeScenario(bladeScenarioAtSeed(takes, seed));
            expect(result.failureMessage).toBe("");
            expect(result.ok).toBe(true);
        }
    );

    const keeps = entry(KEEPS);
    it.each(bladeScenarioSeeds(keeps))(
        "keeps Mindslaver when the opponent's next turn holds nothing (seed %i)",
        (seed) => {
            const result = runBladeScenario(bladeScenarioAtSeed(keeps, seed));
            expect(result.failureMessage).toBe("");
            expect(result.ok).toBe(true);
        }
    );
});
