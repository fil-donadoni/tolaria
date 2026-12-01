// The Playbook changes nothing it is not weighed for (ADR 0187 Decision 2):
// the absent one is never asked, and the shipped weight reads a proposal
// without steering the search.

import { describe, expect, it } from "vitest";
import { runBladeScenario } from "../../blade/runner";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { ABSENT_PLAYBOOK } from "../consult";
import { inMemoryPlaybook } from "../inMemory";
import {
    entryProposing,
    picks,
    STEERING,
    THREE_CREATURES,
} from "./playbookFixtures";

describe("Playbook root preference: nothing moves unweighed (ADR 0187 Decision 2)", () => {
    it("the shipped weight reads the proposal and steers nothing", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        expect(
            picks(runBladeScenario(THREE_CREATURES, null, "search"))
        ).toEqual(
            picks(runBladeScenario(THREE_CREATURES, null, "search", playbook))
        );
    }, 120_000);

    it("the absent Playbook leaves `must` entries byte-identical", () => {
        const sample = BLADE_SCENARIOS.filter(
            (s) => s.tier === "must" && !s.revisit
        ).slice(0, 6);
        for (let i = 0; i < sample.length; i++) {
            const scenario = sample[i];
            const today = runBladeScenario(scenario);
            const absent = runBladeScenario(
                scenario,
                STEERING,
                "search",
                ABSENT_PLAYBOOK
            );
            expect(picks(absent), scenario.label).toEqual(picks(today));
        }
    }, 300_000);
});
