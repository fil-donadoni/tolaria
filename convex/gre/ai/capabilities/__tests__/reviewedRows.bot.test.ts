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
    enabler: ["land-enters"],
    payoff: [],
    reviewed: true,
    judged: ["land-enters.enabler"],
};
const TRACKER: CapabilityLayerRow = {
    cardId: idOf("Tireless Tracker"),
    enabler: [],
    payoff: ["land-enters"],
    reviewed: true,
    judged: ["land-enters.payoff"],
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
        const refused = { ...TRACKER, payoff: [] };
        expect(reviewedRowDisagreements([refused], definitionOf)).toEqual([
            {
                cardId: TRACKER.cardId,
                rule: "land-enters.payoff",
                derived: true,
                reviewed: false,
            },
        ]);
        // Not reviewed, judged on another question, or on none: nothing asked.
        const silent: CapabilityLayerRow[] = [
            { ...refused, reviewed: false },
            { ...refused, judged: ["land-enters.enabler"] },
            { ...refused, judged: undefined },
        ];
        for (const row of silent) {
            expect(reviewedRowDisagreements([row], definitionOf)).toEqual([]);
        }
    });

    it("a family question is answered by `affirmed`, never by the registry rows the draft Bot reads", () => {
        // Reanimate enables the cheat; the owner's yes is the question's own.
        const yes: CapabilityLayerRow = {
            cardId: idOf("Reanimate"),
            enabler: [],
            payoff: [],
            reviewed: true,
            judged: ["cheat.enabler"],
            affirmed: ["cheat.enabler"],
        };
        expect(reviewedRowDisagreements([yes], definitionOf)).toEqual([]);
        // The same row without the yes is a no, whatever it carries.
        const no = {
            ...yes,
            enabler: ["reanimatable", "cheat-target"],
            affirmed: undefined,
        };
        expect(reviewedRowDisagreements([no], definitionOf)).toEqual([
            {
                cardId: yes.cardId,
                rule: "cheat.enabler",
                derived: true,
                reviewed: false,
            },
        ]);
        // A family that is one goal answers the same way.
        const looting: CapabilityLayerRow = {
            cardId: idOf("Faithless Looting"),
            enabler: [],
            payoff: [],
            reviewed: true,
            judged: ["discard.enabler"],
            affirmed: ["discard.enabler"],
        };
        expect(reviewedRowDisagreements([looting], definitionOf)).toEqual([]);
    });

    it("a hate question is answered by `affirmed`, for the family whole (ADR 0192 Amendment I, point 5)", () => {
        // Blood Moon denies `ramp`; Tormod's Crypt denies every goal of
        // `in-graveyard`. Neither row carries anything on its sides.
        const moon: CapabilityLayerRow = {
            cardId: idOf("Blood Moon"),
            enabler: [],
            payoff: [],
            reviewed: true,
            judged: ["ramp.hate"],
            affirmed: ["ramp.hate"],
        };
        const crypt: CapabilityLayerRow = {
            cardId: idOf("Tormod's Crypt"),
            enabler: [],
            payoff: [],
            reviewed: true,
            judged: ["in-graveyard.hate"],
            affirmed: ["in-graveyard.hate"],
        };
        expect(reviewedRowDisagreements([moon, crypt], definitionOf)).toEqual(
            []
        );
        // The owner's no on a card the rule tags is a disagreement.
        expect(
            reviewedRowDisagreements([{ ...moon, affirmed: [] }], definitionOf)
        ).toEqual([
            {
                cardId: moon.cardId,
                rule: "ramp.hate",
                derived: true,
                reviewed: false,
            },
        ]);
        // And a yes on a card it does not tag.
        const growth: CapabilityLayerRow = {
            ...GROWTH,
            judged: ["ramp.hate"],
            affirmed: ["ramp.hate"],
        };
        expect(reviewedRowDisagreements([growth], definitionOf)).toEqual([
            {
                cardId: GROWTH.cardId,
                rule: "ramp.hate",
                derived: false,
                reviewed: true,
            },
        ]);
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
