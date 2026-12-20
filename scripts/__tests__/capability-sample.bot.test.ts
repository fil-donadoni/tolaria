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
    serializeCapabilitySample,
} from "../lib/capability-sample";

const id = (prefix: string, i: number) =>
    `${prefix}-${String(i).padStart(2, "0")}`;

/** 40 cards tagged `land-enters.enabler`, 5 tagged `.payoff`, and 20
 *  untagged cards the catalogue knows. */
function generatedFixture(): CapabilitiesFile {
    const enablers = Array.from({ length: 40 }, (_, i) => ({
        id: id("prov", i),
        name: `Provider ${id("", i)}`,
        enabler: ["land-enters"],
        payoff: [],
    }));
    const payoffs = Array.from({ length: 5 }, (_, i) => ({
        id: id("req", i),
        name: `Requirer ${id("", i)}`,
        enabler: [],
        payoff: ["land-enters"],
    }));
    return {
        cardsRead: 65,
        rules: [
            { rule: "land-enters.enabler", fires: 40, unread: 0 },
            { rule: "land-enters.payoff", fires: 5, unread: 0 },
        ],
        cards: [...enablers, ...payoffs],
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
        relation: "enabler",
        seed: 7,
        layer: [],
        modelNominations: [],
        nameOf,
        ...over,
    });
}

const range = (prefix: string, from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => id(prefix, from + i));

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
        const sample = draw({ relation: "payoff" });
        expect(ids(sample.precision).sort()).toEqual(
            Array.from({ length: 5 }, (_, i) => id("req", i))
        );
    });

    it("recall draws untagged cards nominated by the layer and by a model, never a tagged one", () => {
        const layer: CapabilityLayerRow[] = [
            // Tagged by the derivator already: not a recall nominee.
            {
                cardId: "prov-00",
                enabler: ["land-enters"],
                payoff: [],
                reviewed: false,
            },
            {
                cardId: "plain-01",
                enabler: ["land-enters"],
                payoff: [],
                reviewed: false,
            },
            {
                cardId: "plain-02",
                enabler: ["land-enters"],
                payoff: [],
                reviewed: false,
            },
            // The other side: no nominee for `enabler`.
            {
                cardId: "plain-03",
                enabler: [],
                payoff: ["land-enters"],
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
            /no derivator rule for go-wide.enabler/
        );
        expect(() => draw({ modelNominations: ["nope"] })).toThrow(
            /nope is not a catalogue card/
        );
    });
});

describe("capability:sample — a family (ADR 0192 Amendment I, point 4)", () => {
    /** Two cards enable a cheat, one variant each; one is only a payoff. */
    const file: CapabilitiesFile = {
        ...generatedFixture(),
        rules: [
            { rule: "cheat.creature-from-hand.enabler", fires: 1, unread: 0 },
            {
                rule: "cheat.creature-from-library.enabler",
                fires: 1,
                unread: 0,
            },
        ],
        cards: [
            {
                id: "prov-00",
                name: "Piper",
                enabler: ["cheat.creature-from-hand"],
                payoff: [],
            },
            {
                id: "prov-01",
                name: "Order",
                enabler: ["land-enters", "cheat.creature-from-library"],
                payoff: [],
            },
            {
                id: "req-00",
                name: "Body",
                enabler: [],
                payoff: ["cheat.creature-from-hand"],
            },
        ],
    };

    it("draws from every variant, each card with the goals it was tagged with", () => {
        const sample = draw({ file, capability: "cheat" });
        expect(sample.fires).toBe(2);
        expect(sample.precision).toEqual([
            {
                cardId: "prov-01",
                name: "Order",
                goals: ["cheat.creature-from-library"],
            },
            {
                cardId: "prov-00",
                name: "Piper",
                goals: ["cheat.creature-from-hand"],
            },
        ]);
    });

    it("the layer nominates by any registry row one of its goals is stored as", () => {
        const layerRow = (cardId: string, enabler: string[]) => ({
            cardId,
            enabler,
            payoff: [],
            reviewed: false,
        });
        const sample = draw({
            file,
            capability: "cheat",
            layer: [
                layerRow("plain-01", ["reanimatable"]),
                layerRow("plain-02", ["big-artifact"]),
                layerRow("plain-03", ["land-enters"]),
            ],
        });
        expect(ids(sample.recall)).toEqual(["plain-01", "plain-02"]);
    });

    it("is read against the yes answers, not the registry rows", () => {
        const sample: CapabilitySampleFile = {
            ...sampleFixture(),
            capability: "cheat",
        };
        const answered = (
            cardId: string,
            yes: boolean
        ): CapabilityLayerRow => ({
            cardId,
            enabler: yes ? [] : ["reanimatable"],
            payoff: [],
            reviewed: true,
            judged: ["cheat.enabler"],
            affirmed: yes ? ["cheat.enabler"] : [],
        });
        const outcome = readCapabilitySample(sample, [
            ...range("p", 0, 28).map((cardId) => answered(cardId, true)),
            ...range("p", 28, 30).map((cardId) => answered(cardId, false)),
            ...range("r", 0, 25).map((cardId) => answered(cardId, false)),
            ...range("r", 25, 30).map((cardId) => answered(cardId, true)),
        ]);
        expect(outcome.precision).toMatchObject({ errors: 2, verdict: "pass" });
        expect(outcome.recall).toMatchObject({ errors: 5, verdict: "pass" });
    });
});

describe("capability:sample — the hate role (ADR 0192 Amendment I, point 5)", () => {
    /** Two cards deny the graveyard, one of them only to creature cards;
     *  one card only fills its own graveyard. */
    const file: CapabilitiesFile = {
        ...generatedFixture(),
        rules: [
            { rule: "in-graveyard.any.enabler", fires: 1, unread: 0 },
            { rule: "in-graveyard.any.hate", fires: 1, unread: 0 },
            { rule: "in-graveyard.creature.hate", fires: 2, unread: 0 },
        ],
        cards: [
            {
                id: "prov-00",
                name: "Crypt",
                enabler: [],
                payoff: [],
                hate: ["in-graveyard.any", "in-graveyard.creature"],
            },
            {
                id: "prov-01",
                name: "Cage",
                enabler: [],
                payoff: [],
                hate: ["in-graveyard.creature"],
            },
            {
                id: "prov-02",
                name: "Looting",
                enabler: ["in-graveyard.any"],
                payoff: [],
            },
        ],
    };

    it("draws the cards the hate rule tags, from every goal of the family", () => {
        const sample = draw({
            file,
            capability: "in-graveyard",
            relation: "hate",
        });
        expect(sample.relation).toBe("hate");
        expect(sample.fires).toBe(2);
        expect(sample.precision).toEqual([
            {
                cardId: "prov-01",
                name: "Cage",
                goals: ["in-graveyard.creature"],
            },
            {
                cardId: "prov-00",
                name: "Crypt",
                goals: ["in-graveyard.any", "in-graveyard.creature"],
            },
        ]);
    });

    it("the layer stores no hate: only the model nominates the recall half", () => {
        const sample = draw({
            file,
            capability: "in-graveyard",
            relation: "hate",
            layer: [
                {
                    cardId: "plain-01",
                    enabler: ["lands-in-graveyard"],
                    payoff: ["lands-in-graveyard"],
                    reviewed: false,
                },
            ],
            modelNominations: ["plain-02", "prov-00"],
        });
        expect(sample.recall).toEqual([
            {
                cardId: "plain-02",
                name: "Card plain-02",
                nominatedBy: ["model"],
            },
        ]);
    });

    it("refuses a family that declares no hate", () => {
        expect(() =>
            draw({ file, capability: "cheat", relation: "hate" })
        ).toThrow(/no derivator rule for cheat\.hate/);
    });

    it("is read against the hate question's own yes answers", () => {
        const sample: CapabilitySampleFile = {
            ...sampleFixture(),
            // A family with no question on its sides: the hate question is
            // still its own.
            capability: "go-wide",
            relation: "hate",
        };
        const answered = (
            cardId: string,
            yes: boolean
        ): CapabilityLayerRow => ({
            cardId,
            // The registry rows say nothing about hate.
            enabler: [],
            payoff: yes ? [] : ["go-wide"],
            reviewed: true,
            judged: ["go-wide.hate"],
            affirmed: yes ? ["go-wide.hate"] : [],
        });
        const outcome = readCapabilitySample(sample, [
            ...range("p", 0, 26).map((cardId) => answered(cardId, true)),
            ...range("p", 26, 30).map((cardId) => answered(cardId, false)),
            ...range("r", 0, 30).map((cardId) => answered(cardId, false)),
        ]);
        expect(outcome.rule).toBe("go-wide.hate");
        expect(outcome.precision).toMatchObject({ errors: 4, verdict: "miss" });
        expect(outcome.recall).toMatchObject({ errors: 0, verdict: "pass" });
    });
});

/** A hand-worked sample: 30 precision cards p-00..p-29, 30 recall cards
 *  r-00..r-29. */
function sampleFixture(): CapabilitySampleFile {
    const card = (cardId: string) => ({ cardId, name: `Card ${cardId}` });
    return {
        capability: "land-enters",
        relation: "enabler",
        seed: 1,
        fires: 30,
        precision: Array.from({ length: 30 }, (_, i) => card(id("p", i))),
        recall: Array.from({ length: 30 }, (_, i) => ({
            ...card(id("r", i)),
            nominatedBy: ["model" as const],
        })),
    };
}

/** Reviewed rows: `yes` cards carry `land-enters` on the enabler side. */
function judged(
    yes: readonly string[],
    no: readonly string[]
): CapabilityLayerRow[] {
    return [
        ...yes.map((cardId) => ({
            cardId,
            enabler: ["land-enters"],
            payoff: [],
            reviewed: true,
            judged: ["land-enters.enabler"],
        })),
        ...no.map((cardId) => ({
            cardId,
            enabler: [],
            payoff: [],
            reviewed: true,
            judged: ["land-enters.enabler"],
        })),
    ];
}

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
            enabler: ["land-enters"],
            payoff: [],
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
            enabler: [],
            judged: ["land-enters.payoff"],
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
        expect(text).toContain("land-enters.enabler — pass");
        expect(text).toContain(
            `{ cardId: "p-29", rule: "land-enters.enabler", reason: "" }`
        );
        expect(text).toContain(
            `{ cardId: "r-00", rule: "land-enters.enabler", reason: "" }`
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
                "payoff",
                "--seed",
                "3",
            ])
        ).toMatchObject({
            command: "draw",
            capability: "land-enters",
            relation: "payoff",
            seed: 3,
        });
        expect(
            parseCapabilitySampleArgs([
                "draw",
                "--capability",
                "ramp",
                "--relation",
                "hate",
            ])
        ).toMatchObject({ capability: "ramp", relation: "hate" });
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

describe("capability:sample — Tagger nominates the recall half (issue #13670)", () => {
    it("a Tagger nominee joins the recall half beside the layer's and the model's", () => {
        const sample = draw({
            layer: [
                {
                    cardId: "plain-01",
                    enabler: ["land-enters"],
                    payoff: [],
                    reviewed: false,
                },
            ],
            modelNominations: ["plain-02"],
            // prov-00 is tagged already; "elsewhere" is no catalogue card.
            taggerNominations: ["plain-01", "plain-03", "prov-00", "elsewhere"],
            taggerUpdatedAt: "2026-12-20T10:00:32.812+00:00",
        });
        expect(sample.recall.map((c) => [c.cardId, c.nominatedBy])).toEqual([
            ["plain-01", ["layer", "tagger"]],
            ["plain-02", ["model"]],
            ["plain-03", ["tagger"]],
        ]);
        expect(sample.taggerUpdatedAt).toBe("2026-12-20T10:00:32.812+00:00");
    });

    it("the file records the Tagger file's date, and only when Tagger drew", () => {
        const withTagger = serializeCapabilitySample(
            draw({
                taggerNominations: ["plain-03"],
                taggerUpdatedAt: "2026-12-20T10:00:32.812+00:00",
            })
        );
        expect(withTagger).toContain(
            `"taggerUpdatedAt": "2026-12-20T10:00:32.812+00:00",`
        );
        expect(serializeCapabilitySample(draw())).not.toContain("tagger");
    });

    it("--tagger takes off or a local bulk file; auto is the default", () => {
        const base = ["draw", "--capability", "ramp", "--relation", "enabler"];
        expect(parseCapabilitySampleArgs(base)).toMatchObject({
            tagger: "auto",
        });
        expect(
            parseCapabilitySampleArgs([...base, "--tagger", "off"])
        ).toMatchObject({ tagger: "off" });
        expect(
            parseCapabilitySampleArgs([...base, "--tagger", "tags.jsonl"])
        ).toMatchObject({ tagger: "tags.jsonl" });
    });
});
