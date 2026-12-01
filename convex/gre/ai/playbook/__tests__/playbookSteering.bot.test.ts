// A Playbook proposal the search would not make alone is made (ADR 0187
// Decision 2): the real search through the blade runner, fixed iterations
// and seeds, in the live PUCT arm and in the UCB1 control arm.

import { describe, expect, it } from "vitest";
import { runBladeScenario } from "../../blade/runner";
import type { BladeScenario } from "../../blade/types";
import type { SearchVariant } from "../../searchVariant";
import { inMemoryPlaybook } from "../inMemory";
import { entryProposing, STEERING, THREE_CREATURES } from "./playbookFixtures";

describe("Playbook root preference: a proposal is made (ADR 0187 Decision 2)", () => {
    it("the search alone casts the mana dork, not the Grizzly Bears", () => {
        const alone = runBladeScenario(THREE_CREATURES);
        expect(alone.ok, alone.failureMessage).toBe(true);
    }, 120_000);

    it("a proposal the search would not make alone is made", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const steered = runBladeScenario(
            {
                ...THREE_CREATURES,
                expect: {
                    moves: [{ kind: "cast-spell", card: "Grizzly Bears" }],
                },
            },
            STEERING,
            "search",
            playbook
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
    }, 120_000);

    it("the UCB1 control arm makes the proposal too", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const expectBears: BladeScenario = {
            ...THREE_CREATURES,
            expect: {
                moves: [{ kind: "cast-spell", card: "Grizzly Bears" }],
            },
        };
        const control: SearchVariant = { name: "ucb1", actionPriors: null };
        expect(
            runBladeScenario(expectBears, control).ok,
            "the UCB1 arm alone must not already cast the Bears"
        ).toBe(false);
        const steered = runBladeScenario(
            expectBears,
            { ...STEERING, actionPriors: null },
            "search",
            playbook
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
    }, 120_000);
});
