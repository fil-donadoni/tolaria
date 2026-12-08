// The Playbook's near-tie arm (issue #12048, ADR 0187 Amendment III): the
// proposal decides only among root moves the search holds outcome-equal, and
// never overrules a search that is sure. The real search through the blade
// runner, fixed iterations and seeds.

import { describe, expect, it } from "vitest";
import { runBladeScenario } from "../../blade/runner";
import type { SearchVariant } from "../../searchVariant";
import { inMemoryPlaybook } from "../inMemory";
import {
    entryProposing,
    LETHAL_BOLT,
    THREE_CREATURES,
} from "./playbook.fixture";

const NEAR_TIE: SearchVariant = {
    name: "playbook-near-tie",
    evalWeights: { playbookNearTie: 1 },
};

describe("Playbook near-tie arm (issue #12048)", () => {
    it("takes the proposal among outcome-equal casts", () => {
        // No curve: the near-tie arm reads the proposal, not its pull.
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const result = runBladeScenario(
            {
                ...THREE_CREATURES,
                expect: {
                    moves: [{ kind: "cast-spell", card: "Grizzly Bears" }],
                },
            },
            NEAR_TIE,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);

    it("never overrules a search that is sure: the lethal Bolt stands", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(LETHAL_BOLT, { kind: "pass" }),
        ]);
        const result = runBladeScenario(
            LETHAL_BOLT,
            NEAR_TIE,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);

    it("is off in the shipped vector: the same proposal changes nothing", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const result = runBladeScenario(
            THREE_CREATURES,
            undefined,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);
});
