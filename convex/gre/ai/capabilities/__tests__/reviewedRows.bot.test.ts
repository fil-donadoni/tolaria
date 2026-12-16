// The derivator keeps every owner judgement (ADR 0192, Decision 6): each
// reviewed Card Capabilities row is a regression fixture. The checked-in
// layer is read whole; a hand-worked fixture of reviewed rows keeps the test
// load-bearing while the layer holds none, so a rule changed to disagree
// with a judgement reds here.
//
// A judged card answers only the questions its row lists as `judged`: the
// rest of the row was never asked, so it is not compared.

import { describe, expect, it } from "vitest";
import { getCardByName, tryGetDefinition } from "../../../../cards";
import capabilityLayer from "../../../../../data/card-profiles/capabilities.json";
import {
    reviewedRowDisagreements,
    type CapabilityLayerRow,
} from "../agreement";
import { KNOWN_REVIEWED_DISAGREEMENTS } from "../reviewedDisagreements";

const definitionOf = (cardId: string) => tryGetDefinition(cardId);
const idOf = (name: string) => getCardByName(name).id;

/** Judged rows as the editor saves them: the sampled Capability answered,
 *  the rest left as it was. Neither row names `value-on-cast` or
 *  `reanimatable`, which the derivator reads on both cards. */
const GROWTH: CapabilityLayerRow = {
    cardId: idOf("Rampant Growth"),
    provides: ["land-enters"],
    requires: [],
    reviewed: true,
    judged: ["land-enters.provides"],
};
const TRACKER: CapabilityLayerRow = {
    cardId: idOf("Tireless Tracker"),
    provides: [],
    requires: ["land-enters"],
    reviewed: true,
    judged: ["land-enters.requires"],
};

function layerRows(): CapabilityLayerRow[] {
    return Object.entries(capabilityLayer.capabilities).map(
        ([cardId, row]) => ({ cardId, ...row })
    );
}

const keyOf = (d: { cardId: string; rule: string }) => `${d.cardId} ${d.rule}`;

describe("Capability Sample — reviewed rows are regression fixtures", () => {
    it("a judged row is compared on the questions it lists, and on no other", () => {
        expect(
            reviewedRowDisagreements([GROWTH, TRACKER], definitionOf)
        ).toEqual([]);
    });

    it("a judgement the derivator does not reproduce is named, under the rule that asked", () => {
        const refused = { ...TRACKER, requires: [] };
        expect(reviewedRowDisagreements([refused], definitionOf)).toEqual([
            {
                cardId: TRACKER.cardId,
                rule: "land-enters.requires",
                derived: true,
                reviewed: false,
            },
        ]);
        // Not reviewed, judged on another question, or on none: nothing asked.
        const silent: CapabilityLayerRow[] = [
            { ...refused, reviewed: false },
            { ...refused, judged: ["land-enters.provides"] },
            { ...refused, judged: undefined },
        ];
        for (const row of silent) {
            expect(reviewedRowDisagreements([row], definitionOf)).toEqual([]);
        }
    });

    it("the checked-in layer's reviewed rows disagree only where written down", () => {
        const found = reviewedRowDisagreements(layerRows(), definitionOf).map(
            keyOf
        );
        const known = KNOWN_REVIEWED_DISAGREEMENTS.map(keyOf);
        // A new disagreement: a rule now contradicts a judgement.
        expect(found.filter((key) => !known.includes(key))).toEqual([]);
        // A stale line: the rule now reproduces the judgement.
        expect(known.filter((key) => !found.includes(key))).toEqual([]);
    });
});
