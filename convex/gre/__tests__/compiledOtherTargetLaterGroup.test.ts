// A compiled "up to one other target creature" in a LATER group (CR 115.3):
// the grammar test (`oracle/__tests__/targetSelectors.test.ts`) proves the
// lowering writes `excludePriorTargets`; this one drives that compiled
// requirement through the engine's own group walk, which is what a player
// actually announces against.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    getLegalActions,
    getLegalTargets,
    targetingSourceFromCard,
} from "../rules";
import { excludingPriorTargets } from "../targetGroupWalk";
import {
    compiledLaterOtherGroupSpell,
    laterOtherGroupState,
} from "./compiledOtherTargetLaterGroup.fixture";

describe("compiled 'up to one other target' in a later group (CR 115.3)", () => {
    it("the creature picked for the first group is not legal for the second", () => {
        const def = compiledLaterOtherGroupSpell();
        withTemporaryDefinition(def, () => {
            const state = laterOtherGroupState(def, 2);
            const second = def.additionalTargetRequirements![0]!;
            const source = targetingSourceFromCard(
                state.players[0].hand[0]!,
                true
            );
            const legal = getLegalTargets(
                state,
                excludingPriorTargets(second, [
                    { type: "permanent", id: "bear-0" },
                ]),
                source,
                "p1"
            ).map((t) => t.id);
            expect(legal).toEqual(["bear-1"]);
        });
    });

    it("the second group can be left empty: one creature is enough to cast", () => {
        const def = compiledLaterOtherGroupSpell();
        withTemporaryDefinition(def, () => {
            const state = laterOtherGroupState(def, 1);
            expect(
                getLegalActions(
                    state,
                    state.players[0],
                    state.players[0].hand[0]!
                )
            ).toContain("cast");
        });
    });
});
