// A creature its own trigger sacrifices at the beginning of the end
// step is gone by the end of the turn it entered: in hand it is worth the one
// attack it gets first, never the standing body it never becomes. The Bot-play
// sweep's `never-chosen › Creature [haste,trample] › sacrifice` Bot Gap was the
// hand term pricing that body whole, so holding the card beat any attack.

import { describe, expect, it } from "vitest";
import { phaseTrigger } from "../../../cards/abilities/triggers/phaseTrigger";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { ExpandedCardDefinition } from "../../../cards/types";
import { cardValueById } from "../../cardValue";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import {
    endStepAttackValue,
    endStepSelfSacrificeWeight,
} from "../cardScriptValue";
import { playBotReach } from "../botReach";
import { contextFreeGrounding } from "../grounding";

/** A 3/1 trample, haste creature sacrificed at the beginning of the end step. */
const DOOMED_HASTY: ExpandedCardDefinition = {
    id: "end-step-sac-test:hasty",
    name: "End Step Sacrifice Hasty",
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Creature"],
    subtypes: ["Elemental"],
    power: 3,
    toughness: 1,
    staticAbilities: ["trample", "haste"],
    triggeredAbilities: [
        phaseTrigger({
            id: "end-step-sac-test:hasty-trigger",
            oracleText:
                "At the beginning of the end step, sacrifice this creature.",
            phase: "END_STEP",
            scope: "each",
            effects: [{ op: "sacrifice", target: { ref: "$source" } }],
        }),
    ],
};

/** The same body with no trigger: it stays. */
const STANDING_HASTY: ExpandedCardDefinition = {
    ...DOOMED_HASTY,
    id: "end-step-sac-test:standing",
    name: "End Step Sacrifice Standing",
    triggeredAbilities: undefined,
};

/** The doomed body without haste: gone before it could ever attack. */
const DOOMED_SLOW: ExpandedCardDefinition = {
    ...DOOMED_HASTY,
    id: "end-step-sac-test:slow",
    name: "End Step Sacrifice Slow",
    staticAbilities: ["trample"],
};

/** The doomed body whose trigger asks a board question first: an
 *  intervening "if" the latent reading cannot answer. */
const DOOMED_GATED: ExpandedCardDefinition = {
    ...DOOMED_HASTY,
    id: "end-step-sac-test:gated",
    name: "End Step Sacrifice Gated",
    triggeredAbilities: [
        phaseTrigger({
            id: "end-step-sac-test:gated-trigger",
            oracleText:
                "At the beginning of the end step, if you control no other creatures, sacrifice this creature.",
            phase: "END_STEP",
            scope: "each",
            interveningIf: () => true,
            effects: [{ op: "sacrifice", target: { ref: "$source" } }],
        }),
    ],
};

describe("end-step self-sacrifice in the hand term", () => {
    it("weighs the body as gone, and prices the hasty one at one attack", () => {
        withTemporaryDefinition(DOOMED_HASTY, () => {
            expect(endStepSelfSacrificeWeight(DOOMED_HASTY)).toBe(1);
            const lifeSwing = contextFreeGrounding().latent.weights.lifeSwing;
            expect(endStepAttackValue(DOOMED_HASTY)).toBeCloseTo(3 * lifeSwing);
            // The held price: the discounted attack alone — the body is gone
            // and the trigger's flat self-cost is not charged a second time.
            expect(cardValueById(DOOMED_HASTY.id)).toBeCloseTo(
                DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount * 3 * lifeSwing
            );
        });
    });

    it("prices it well below the body that stays", () => {
        withTemporaryDefinition(DOOMED_HASTY, () =>
            withTemporaryDefinition(STANDING_HASTY, () => {
                expect(cardValueById(DOOMED_HASTY.id)).toBeLessThan(
                    cardValueById(STANDING_HASTY.id) / 2
                );
            })
        );
    });

    it("gives a body with no haste no attack, and prices it at nothing", () => {
        withTemporaryDefinition(DOOMED_SLOW, () => {
            expect(endStepSelfSacrificeWeight(DOOMED_SLOW)).toBe(1);
            expect(endStepAttackValue(DOOMED_SLOW)).toBe(0);
            expect(cardValueById(DOOMED_SLOW.id)).toBe(0);
        });
    });

    it("leaves a body whose departure a condition decides whole", () => {
        expect(endStepSelfSacrificeWeight(DOOMED_GATED)).toBe(0);
        expect(endStepAttackValue(DOOMED_GATED)).toBe(0);
    });

    it("leaves a body with no end-step trigger whole", () => {
        expect(endStepSelfSacrificeWeight(STANDING_HASTY)).toBe(0);
        expect(endStepAttackValue(STANDING_HASTY)).toBe(0);
    });

    // The Bot Gap's own measure: the sweep poses the card in both main phases
    // and reads `played` once the search casts it.
    it("played — the Bot-play sweep casts the hasty doomed body", () => {
        withTemporaryDefinition(DOOMED_HASTY, () => {
            expect(playBotReach(DOOMED_HASTY).outcome).toBe("played");
        });
    });
});
