// `capability:sample` (ADR 0192, Decision 6): a Capability Sample is drawn
// reproducibly from the generated file, and a judged sample is read against
// the thresholds the ADR fixed — 27 of 30 right, at most 6 of 30 missed —
// on a hand-worked fixture.

import { describe, expect, it } from "vitest";
import type { CapabilityLayerRow } from "../../convex/gre/ai/capabilities/agreement";
import type { CapabilitySampleFile } from "../../convex/gre/ai/capabilities/sample";
import type { CapabilitiesFile } from "../lib/capabilities-derive";
import {
    drawCapabilitySample,
    formatSampleOutcome,
    parseCapabilitySampleArgs,
    readCapabilitySample,
} from "../lib/capability-sample";

const id = (prefix: string, i: number) =>
    `${prefix}-${String(i).padStart(2, "0")}`;

/** 40 cards tagged `land-enters.provides`, 5 tagged `.requires`, and 20
 *  untagged cards the catalogue knows. */
function generatedFixture(): CapabilitiesFile {
    const providers = Array.from({ length: 40 }, (_, i) => ({
        id: id("prov", i),
        name: `Provider ${id("", i)}`,
        provides: ["land-enters"],
        requires: [],
    }));
    const requirers = Array.from({ length: 5 }, (_, i) => ({
        id: id("req", i),
        name: `Requirer ${id("", i)}`,
        provides: [],
        requires: ["land-enters"],
    }));
    return {
        cardsRead: 65,
        rules: [
            { rule: "land-enters.provides", fires: 40, unread: 0 },
            { rule: "land-enters.requires", fires: 5, unread: 0 },
        ],
        cards: [...providers, ...requirers],
        unread: [],
    };
}

const KNOWN = new Set([
    ...Array.from({ length: 40 }, (_, i) => id("prov", i)),
    ...Array.from({ length: 5 }, (_, i) => id("req", i)),
    ...Array.from({ length: 40 }, (_, i) => id("plain", i)),
]);
const nameOf = (cardId: string) =>
    KNOWN.has(cardId) ? `Card ${cardId}` : null;

function draw(
    over: Partial<Parameters<typeof drawCapabilitySample>[0]> = {}
): CapabilitySampleFile {
    return drawCapabilitySample({
        file: generatedFixture(),
        capability: "land-enters",
        relation: "provides",
        seed: 7,
        layer: [],
        modelNominations: [],
        nameOf,
        ...over,
    });
}

const ids = (cards: readonly { cardId: string }[]) =>
    cards.map((card) => card.cardId);

describe("capability:sample — drawing (ADR 0192)", () => {
    it("the same seed draws the same 30 tagged cards; another seed draws others", () => {
        const once = draw();
        expect(once.precision).toHaveLength(30);
        expect(once.fires).toBe(40);
        expect(draw()).toEqual(once);
        expect(ids(draw({ seed: 8 }).precision)).not.toEqual(
            ids(once.precision)
        );
        // Every drawn card is one the rule tagged.
        for (const card of once.precision)
            expect(card.cardId).toMatch(/^prov-/);
    });

    it("a rule firing on fewer than 30 cards yields all of them", () => {
        const sample = draw({ relation: "requires" });
        expect(ids(sample.precision).sort()).toEqual(
            Array.from({ length: 5 }, (_, i) => id("req", i))
        );
    });

    it("recall draws untagged cards nominated by the layer and by a model, never a tagged one", () => {
        const layer: CapabilityLayerRow[] = [
            // Tagged by the derivator already: not a recall nominee.
            {
                cardId: "prov-00",
                provides: ["land-enters"],
                requires: [],
                reviewed: false,
            },
            {
                cardId: "plain-01",
                provides: ["land-enters"],
                requires: [],
                reviewed: false,
            },
            {
                cardId: "plain-02",
                provides: ["land-enters"],
                requires: [],
                reviewed: false,
            },
            // The other side: no nominee for `provides`.
            {
                cardId: "plain-03",
                provides: [],
                requires: ["land-enters"],
                reviewed: false,
            },
        ];
        const sample = draw({
            layer,
            modelNominations: ["plain-02", "plain-04", "prov-01"],
        });
        expect(sample.recall.map((c) => [c.cardId, c.nominatedBy])).toEqual([
            ["plain-01", ["layer"]],
            ["plain-02", ["layer", "model"]],
            ["plain-04", ["model"]],
        ]);
    });

    it("more than 30 nominees are cut to 30 by the seed", () => {
        const modelNominations = Array.from({ length: 40 }, (_, i) =>
            id("plain", i)
        );
        const once = draw({ modelNominations });
        expect(once.recall).toHaveLength(30);
        expect(draw({ modelNominations })).toEqual(once);
    });

    it("refuses a Capability with no rule and a nomination the catalogue lacks", () => {
        expect(() => draw({ capability: "go-wide" })).toThrow(
            /no derivator rule for go-wide.provides/
        );
        expect(() => draw({ modelNominations: ["nope"] })).toThrow(
            /nope is not a catalogue card/
        );
    });
});

/** A hand-worked sample: 30 precision cards p-00..p-29, 30 recall cards
 *  r-00..r-29. */
function sampleFixture(): CapabilitySampleFile {
    const card = (cardId: string) => ({ cardId, name: `Card ${cardId}` });
    return {
        capability: "land-enters",
        relation: "provides",
        seed: 1,
        fires: 30,
        precision: Array.from({ length: 30 }, (_, i) => card(id("p", i))),
        recall: Array.from({ length: 30 }, (_, i) => ({
            ...card(id("r", i)),
            nominatedBy: ["model" as const],
        })),
    };
}

/** Reviewed rows: `yes` cards carry `land-enters` on the provides side. */
function judged(
    yes: readonly string[],
    no: readonly string[]
): CapabilityLayerRow[] {
    return [
        ...yes.map((cardId) => ({
            cardId,
            provides: ["land-enters"],
            requires: [],
            reviewed: true,
            judged: ["land-enters.provides"],
        })),
        ...no.map((cardId) => ({
            cardId,
            provides: [],
            requires: [],
            reviewed: true,
            judged: ["land-enters.provides"],
        })),
    ];
}

const range = (prefix: string, from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => id(prefix, from + i));

describe("capability:sample — reading a judged sample (ADR 0192)", () => {
    it("27 of 30 right and 6 of 30 missed passes", () => {
        const rows = judged(
            [...range("p", 0, 27), ...range("r", 0, 6)],
            [...range("p", 27, 30), ...range("r", 6, 30)]
        );
        const outcome = readCapabilitySample(sampleFixture(), rows);
        expect(outcome.precision).toMatchObject({
            drawn: 30,
            judged: 30,
            errors: 3,
            allowed: 3,
            verdict: "pass",
        });
        expect(outcome.recall).toMatchObject({
            errors: 6,
            allowed: 6,
            verdict: "pass",
        });
        expect(outcome.verdict).toBe("pass");
    });

    it("26 of 30 right misses on precision; 7 of 30 missed misses on recall", () => {
        const wrongPrecision = judged(range("p", 0, 26), [
            ...range("p", 26, 30),
            ...range("r", 0, 30),
        ]);
        const one = readCapabilitySample(sampleFixture(), wrongPrecision);
        expect(one.precision).toMatchObject({ errors: 4, verdict: "miss" });
        expect(one.recall.verdict).toBe("pass");
        expect(one.verdict).toBe("miss");

        const missedRecall = judged(
            [...range("p", 0, 30), ...range("r", 0, 7)],
            range("r", 7, 30)
        );
        const two = readCapabilitySample(sampleFixture(), missedRecall);
        expect(two.precision.verdict).toBe("pass");
        expect(two.recall).toMatchObject({ errors: 7, verdict: "miss" });
        expect(two.verdict).toBe("miss");
    });

    it("an unreviewed or missing row leaves the sample incomplete", () => {
        const rows = judged(range("p", 0, 29), range("r", 0, 30));
        rows.push({
            cardId: "p-29",
            provides: ["land-enters"],
            requires: [],
            reviewed: false,
        });
        const outcome = readCapabilitySample(sampleFixture(), rows);
        expect(outcome.precision).toMatchObject({
            judged: 29,
            verdict: "incomplete",
        });
        expect(ids(outcome.precision.unjudged)).toEqual(["p-29"]);
        expect(outcome.verdict).toBe("incomplete");
    });

    it("a card judged only on another question is still to be judged here", () => {
        const rows = judged(range("p", 0, 30), range("r", 0, 30));
        // Reviewed in another sample: its silence on this side is no answer.
        rows[29] = {
            ...rows[29],
            provides: [],
            judged: ["land-enters.requires"],
        };
        const { precision } = readCapabilitySample(sampleFixture(), rows);
        expect(precision).toMatchObject({ judged: 29, errors: 0 });
        expect(ids(precision.unjudged)).toEqual(["p-29"]);
    });

    it("a half under 30 cards is held to the same rate, rounded down", () => {
        const small: CapabilitySampleFile = {
            ...sampleFixture(),
            precision: sampleFixture().precision.slice(0, 10),
            recall: sampleFixture().recall.slice(0, 10),
        };
        // 10 cards: 1 wrong allowed (3 in 30), 2 missed allowed (6 in 30).
        const rows = judged(
            [...range("p", 0, 9), ...range("r", 0, 2)],
            ["p-09", ...range("r", 2, 10)]
        );
        const outcome = readCapabilitySample(small, rows);
        expect(outcome.precision).toMatchObject({ allowed: 1, errors: 1 });
        expect(outcome.recall).toMatchObject({ allowed: 2, errors: 2 });
        expect(outcome.verdict).toBe("pass");
    });

    it("a pass prints the disagreements the regression ledger owes", () => {
        const rows = judged(
            [...range("p", 0, 29), "r-00"],
            ["p-29", ...range("r", 1, 30)]
        );
        const text = formatSampleOutcome(
            readCapabilitySample(sampleFixture(), rows)
        );
        expect(text).toContain("land-enters.provides — pass");
        expect(text).toContain(
            `{ cardId: "p-29", rule: "land-enters.provides", reason: "" }`
        );
        expect(text).toContain(
            `{ cardId: "r-00", rule: "land-enters.provides", reason: "" }`
        );
    });
});

describe("capability:sample — flags", () => {
    it("parses draw and read, and refuses what it does not know", () => {
        expect(
            parseCapabilitySampleArgs([
                "draw",
                "--capability",
                "land-enters",
                "--relation",
                "requires",
                "--seed",
                "3",
            ])
        ).toMatchObject({
            command: "draw",
            capability: "land-enters",
            relation: "requires",
            seed: 3,
        });
        expect(
            parseCapabilitySampleArgs(["read", "--sample", "s.json"])
        ).toEqual({ command: "read", sample: "s.json", profiles: undefined });
        expect(() =>
            parseCapabilitySampleArgs([
                "draw",
                "--capability",
                "x",
                "--relation",
                "both",
            ])
        ).toThrow(/--relation must be one of/);
        expect(() => parseCapabilitySampleArgs(["judge"])).toThrow(
            /unknown command judge/
        );
    });
});
