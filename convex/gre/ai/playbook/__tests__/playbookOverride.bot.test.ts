// A Playbook proposal that loses on the engine is overridden (ADR 0187
// Decision 2): at the steering weight the search still plays the lethal Bolt.

import { describe, expect, it } from "vitest";
import { runBladeScenario } from "../../blade/runner";
import { inMemoryPlaybook } from "../inMemory";
import { entryProposing, LETHAL_BOLT, STEERING } from "./playbookFixtures";

describe("Playbook root preference: a losing proposal is overridden (ADR 0187 Decision 2)", () => {
    it("a proposal that loses on the engine is overridden", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(LETHAL_BOLT, { kind: "pass" }),
        ]);
        const result = runBladeScenario(
            LETHAL_BOLT,
            STEERING,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);
});
