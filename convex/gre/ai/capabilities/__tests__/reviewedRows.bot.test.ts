// The derivator keeps every owner judgement (ADR 0192, Decision 6): each
// reviewed Card Capabilities row is a regression fixture. The checked-in
// layer is read whole; a hand-worked fixture of reviewed rows keeps the test
// load-bearing while the layer holds none, so a rule changed to disagree
// with a judgement reds here.
//
// A judged card answers ONE question: the rule of the sample that drew it.
// The rest of its row was never asked, so it is not compared.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getCardByName, tryGetDefinition } from "../../../../cards";
import capabilityLayer from "../../../../../data/card-profiles/capabilities.json";
import {
    reviewedRowDisagreements,
    type CapabilityLayerRow,
} from "../agreement";
import { KNOWN_REVIEWED_DISAGREEMENTS } from "../reviewedDisagreements";
import type { CapabilitySampleFile } from "../sample";
import type { CapabilityRelation } from "../types";

const definitionOf = (cardId: string) => tryGetDefinition(cardId);
const idOf = (name: string) => getCardByName(name).id;

/** A sample that drew `names`, the derivator having tagged each. */
const drew = (
    capability: string,
    relation: CapabilityRelation,
    names: string[]
): CapabilitySampleFile => ({
    capability,
    relation,
    seed: 1,
    fires: names.length,
    precision: names.map((name) => ({ cardId: idOf(name), name })),
    recall: [],
});

const PROVIDES = drew("land-enters", "provides", [
    "Rampant Growth",
    "Tireless Tracker",
]);
const REQUIRES = drew("land-enters", "requires", ["Tireless Tracker"]);

/** Judged rows as the editor saves them: the sampled Capability answered,
 *  the rest left as it was. Neither row names `value-on-cast` or
 *  `reanimatable`, which the derivator reads on both cards. */
const GROWTH: CapabilityLayerRow = {
    cardId: idOf("Rampant Growth"),
    provides: ["land-enters"],
    requires: [],
    reviewed: true,
};
const TRACKER: CapabilityLayerRow = {
    cardId: idOf("Tireless Tracker"),
    provides: [],
    requires: ["land-enters"],
    reviewed: true,
};

const SAMPLES_DIR = join(
    import.meta.dirname,
    "../../../../../data/capability-samples"
);

/** Every checked-in sample; none before the first is drawn. */
function samples(): CapabilitySampleFile[] {
    if (!existsSync(SAMPLES_DIR)) return [];
    return readdirSync(SAMPLES_DIR)
        .filter((file) => file.endsWith(".json"))
        .map(
            (file) =>
                JSON.parse(
                    readFileSync(join(SAMPLES_DIR, file), "utf8")
                ) as CapabilitySampleFile
        );
}

function layerRows(): CapabilityLayerRow[] {
    return Object.entries(capabilityLayer.capabilities).map(
        ([cardId, row]) => ({ cardId, ...row })
    );
}

const keyOf = (d: { cardId: string; rule: string }) => `${d.cardId} ${d.rule}`;

describe("Capability Sample — reviewed rows are regression fixtures", () => {
    it("a judged row is compared on the rule its sample asked, and on no other", () => {
        expect(
            reviewedRowDisagreements([GROWTH, TRACKER], definitionOf, [
                PROVIDES,
                REQUIRES,
            ])
        ).toEqual([]);
    });

    it("a judgement the derivator does not reproduce is named, under the rule that asked", () => {
        const refused = { ...TRACKER, requires: [] };
        expect(
            reviewedRowDisagreements([refused], definitionOf, [
                PROVIDES,
                REQUIRES,
            ])
        ).toEqual([
            {
                cardId: TRACKER.cardId,
                rule: "land-enters.requires",
                derived: true,
                reviewed: false,
            },
        ]);
        // Not reviewed, or drawn by no sample of that rule: nothing asked.
        expect(
            reviewedRowDisagreements(
                [{ ...refused, reviewed: false }],
                definitionOf,
                [REQUIRES]
            )
        ).toEqual([]);
        expect(
            reviewedRowDisagreements([refused], definitionOf, [PROVIDES])
        ).toEqual([]);
    });

    it("a card of the recall half is asked too", () => {
        const recall: CapabilitySampleFile = {
            ...drew("land-enters", "provides", []),
            recall: [
                {
                    cardId: GROWTH.cardId,
                    name: "Rampant Growth",
                    nominatedBy: ["model"],
                },
            ],
        };
        expect(
            reviewedRowDisagreements(
                [{ ...GROWTH, provides: [] }],
                definitionOf,
                [recall]
            ).map(keyOf)
        ).toEqual([`${GROWTH.cardId} land-enters.provides`]);
    });

    it("the checked-in layer's reviewed rows disagree only where written down", () => {
        const found = reviewedRowDisagreements(
            layerRows(),
            definitionOf,
            samples()
        ).map(keyOf);
        const known = KNOWN_REVIEWED_DISAGREEMENTS.map(keyOf);
        // A new disagreement: a rule now contradicts a judgement.
        expect(found.filter((key) => !known.includes(key))).toEqual([]);
        // A stale line: the rule now reproduces the judgement.
        expect(known.filter((key) => !found.includes(key))).toEqual([]);
    });
});
