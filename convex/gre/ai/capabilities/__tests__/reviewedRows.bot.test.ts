// The derivator keeps every owner judgement (ADR 0192, Decision 6): each
// reviewed Card Capabilities row is a regression fixture. The checked-in
// layer is read whole; a hand-worked fixture of reviewed rows keeps the test
// load-bearing while the layer holds none, so a rule changed to disagree
// with a judgement reds here.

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

/** Reviewed rows as the owner would answer them for every ruled row, each a
 *  mechanical fact (ADR 0192, Decision 3): a basic land puts a land onto the
 *  battlefield and is never cast; a landfall payoff requires one, and is a
 *  creature card (reanimatable, a cheat target, cast) that makes Clues
 *  (sacrifice fodder); a ramp sorcery and a draw instant are cast, and are
 *  instants or sorceries. */
const JUDGED_FIXTURE: CapabilityLayerRow[] = [
    {
        cardId: idOf("Forest"),
        provides: ["land-enters"],
        requires: [],
        reviewed: true,
    },
    {
        cardId: idOf("Tireless Tracker"),
        provides: [
            "reanimatable",
            "cheat-target",
            "value-on-cast",
            "sacrifice-fodder",
        ],
        requires: ["land-enters"],
        reviewed: true,
    },
    {
        cardId: idOf("Rampant Growth"),
        provides: ["value-on-cast", "cheap-spell", "land-enters"],
        requires: [],
        reviewed: true,
    },
    {
        cardId: idOf("Ancestral Recall"),
        provides: ["value-on-cast", "cheap-spell"],
        requires: [],
        reviewed: true,
    },
];

function layerRows(): CapabilityLayerRow[] {
    return Object.entries(capabilityLayer.capabilities).map(
        ([cardId, row]) => ({ cardId, ...row })
    );
}

const keyOf = (d: { cardId: string; rule: string }) => `${d.cardId} ${d.rule}`;

describe("Capability Sample — reviewed rows are regression fixtures", () => {
    it("the derivator agrees with every judged row of the fixture", () => {
        expect(reviewedRowDisagreements(JUDGED_FIXTURE, definitionOf)).toEqual(
            []
        );
    });

    it("an unreviewed row asserts nothing; a reviewed one that disagrees is named", () => {
        const tracker = idOf("Tireless Tracker");
        const disagreeing: CapabilityLayerRow = {
            ...(JUDGED_FIXTURE[1] as CapabilityLayerRow),
            requires: [],
        };
        expect(
            reviewedRowDisagreements(
                [{ ...disagreeing, reviewed: false }],
                definitionOf
            )
        ).toEqual([]);
        expect(reviewedRowDisagreements([disagreeing], definitionOf)).toEqual([
            {
                cardId: tracker,
                rule: "land-enters.requires",
                derived: true,
                reviewed: false,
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
