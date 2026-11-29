// The Gate 1 report (PRD issue #10083): a pure function of the decided
// Rationale decompositions — pass, fail and not yet evaluable — and the
// closing of the Factor vocabulary the proposal door then enforces.
//
// A `.bot.test.ts` because it lives beside the verdict modules' own tests.

import { describe, expect, it } from "vitest";
import {
    FACTOR_VOCABULARY,
    closedVocabularyJson,
    parseFactorVocabulary,
    vocabularyProblems,
    type FactorVocabulary,
} from "../verdicts/factorVocabulary";
import {
    GATE1_SAMPLE,
    closeVocabulary,
    formatGate1Report,
    gate1Report,
    type Gate1Input,
} from "../verdicts/gate1";
import type {
    DecompositionReading,
    RationaleDecomposition,
    VerdictAuthorAlias,
} from "../verdicts/types";

const JUDGE = "jovial-guineapig-250:judge";
const JUDGE_DEV = "dev-a:judge";
const OTTO = "jovial-guineapig-250:otto";
const OPEN: FactorVocabulary = { state: "open" };

const verdictId = (i: number) => `v1-${i.toString(16).padStart(64, "0")}`;

/** A reading over `names`, the first one dominant; `conditional` names the
 *  flip with a Discriminant kind, else free text (residue). */
function reading(
    names: readonly string[],
    conditional: boolean,
    deckNeeds = false
): DecompositionReading {
    return {
        factors: names.map((name) => ({ name, dependsOnDeckNeeds: deckNeeds })),
        dominant: names[0],
        condition: conditional
            ? { kind: "step", detail: "before their combat step" }
            : { kind: "other", detail: "while I am ahead on board" },
    };
}

function confirmed(
    i: number,
    author: string,
    proposal: DecompositionReading,
    decidedAt = 1_000 + i
): RationaleDecomposition {
    return {
        verdictId: verdictId(i),
        attestationAuthor: author,
        proposer: "claude-opus-5-5",
        proposal,
        state: "confirmed",
        proposedAt: 1,
        decidedAt,
    };
}

/** `n` Reference Judge Rationales over a pool of `pool` Factors, the first
 *  `conditional` of them carrying a conditional dominance. */
function judgeSample(
    n: number,
    conditional: number,
    pool = 10
): RationaleDecomposition[] {
    return Array.from({ length: n }, (_, i) =>
        confirmed(
            i,
            JUDGE,
            i < conditional
                ? reading(
                      [`factor ${i % pool}`, `factor ${(i + 1) % pool}`],
                      true
                  )
                : reading([`factor ${i % pool}`], true)
        )
    );
}

const input = (
    decompositions: RationaleDecomposition[],
    extra: Partial<Gate1Input> = {}
): Gate1Input => ({
    decompositions,
    aliases: [],
    referenceJudge: [JUDGE],
    vocabulary: OPEN,
    ...extra,
});

describe("Gate 1 report (PRD issue #10083)", () => {
    it("is not yet evaluable below 50 and says how many are missing", () => {
        const report = gate1Report(input(judgeSample(3, 3)));
        expect(report.status).toBe("not-evaluable");
        expect(report.missing).toBe(GATE1_SAMPLE - 3);
        expect(report.closeRefusal).toMatch(/47 more/);
        expect(formatGate1Report(report)).toContain(
            "NOT YET EVALUABLE — 3 of 50 Reference Judge Rationales counted, 47 missing"
        );
    });

    it("passes at a third conditional and a vocabulary within the cap", () => {
        // 17 of 50 is the least that reaches one third.
        const report = gate1Report(input(judgeSample(50, 17)));
        expect(report.status).toBe("pass");
        expect(report.failures).toEqual([]);
        expect(report.vocabulary.size).toBe(10);
        expect(report.conditional).toEqual({ count: 17, of: 50 });
        expect(report.closeRefusal).toBeNull();
    });

    it("fails one Rationale short of a third conditional", () => {
        const report = gate1Report(input(judgeSample(50, 16)));
        expect(report.status).toBe("fail");
        expect(report.failures).toEqual([
            "16 of 50 Rationales carry a conditional dominance, under 1/3",
        ]);
    });

    it("fails when the vocabulary holds more than 25 Factors", () => {
        const at25 = gate1Report(input(judgeSample(50, 50, 25)));
        expect(at25.vocabulary.size).toBe(25);
        expect(at25.status).toBe("pass");
        const at26 = gate1Report(input(judgeSample(50, 50, 26)));
        expect(at26.status).toBe("fail");
        expect(at26.failures).toEqual([
            "the vocabulary holds 26 Factors, above 25",
        ]);
    });

    it("never counts a free-text condition as conditional — it is residue", () => {
        const records = judgeSample(50, 0).map((r, i) =>
            confirmed(i, JUDGE, reading(["exposure", "delay cost"], i >= 20))
        );
        const report = gate1Report(input(records));
        expect(report.residue).toEqual({ count: 20, of: 50 });
        expect(report.conditional).toEqual({ count: 30, of: 50 });
    });

    it("counts Deck Needs Factors, disputed ones apart, and the correction rate", () => {
        const records = judgeSample(50, 17);
        records[0] = confirmed(0, JUDGE, reading(["plan fit"], true, true));
        records[1] = confirmed(1, JUDGE, reading(["factor 9"], true, true));
        records[2] = {
            ...confirmed(2, JUDGE, reading(["factor 2"], true)),
            state: "corrected",
            correction: reading(["factor 3", "factor 2"], true),
        };
        const report = gate1Report(input(records));
        // "factor 9" is also named without Deck Needs elsewhere: disputed.
        expect(report.deckNeeds).toEqual({ dependent: 1, disputed: 1, of: 11 });
        expect(report.corrections).toEqual({ count: 1, of: 50 });
        expect(report.closeRefusal).toMatch(/"factor 9"/);
    });

    it("builds the vocabulary from the Reference Judge alone, joined through an alias", () => {
        const aliases: VerdictAuthorAlias[] = [{ authors: [JUDGE_DEV, JUDGE] }];
        const records = judgeSample(50, 17).map((r, i) =>
            i % 2 === 0 ? { ...r, attestationAuthor: JUDGE_DEV } : r
        );
        // Otto names thirty Factors the judge never used.
        const otto = Array.from({ length: 30 }, (_, i) =>
            confirmed(100 + i, OTTO, reading([`otto ${i}`], true))
        );
        otto.push(confirmed(200, OTTO, reading(["factor 1"], false)));
        const report = gate1Report(input([...records, ...otto], { aliases }));
        expect(report.sample).toBe(50);
        expect(report.vocabulary.size).toBe(10);
        expect(report.status).toBe("pass");
        expect(report.testing).toEqual([
            { who: OTTO, rationales: 31, expressible: 1, residue: 1 },
        ]);
    });

    it("ignores proposed and rejected records", () => {
        const records = judgeSample(49, 17);
        const reject = (r: RationaleDecomposition): RationaleDecomposition => ({
            ...r,
            state: "rejected",
        });
        records.push(reject(confirmed(60, JUDGE, reading(["a", "b"], true))), {
            ...confirmed(61, JUDGE, reading(["c", "d"], true)),
            state: "proposed",
            decidedAt: undefined,
        });
        const report = gate1Report(input(records));
        expect(report.status).toBe("not-evaluable");
        expect(report.sample).toBe(49);
        expect(report.vocabulary.inSample.map((f) => f.name)).not.toContain(
            "a"
        );
    });

    it("takes the first 50 counted, and tests the vocabulary with the rest", () => {
        const records = judgeSample(50, 17);
        // Counted before every other one: it enters the sample, and the
        // sample's last pushes out.
        records.push(confirmed(70, JUDGE, reading(["early bird"], true), 1));
        const report = gate1Report(input(records));
        expect(report.vocabulary.inSample.map((f) => f.name)).toContain(
            "early bird"
        );
        expect(report.testing).toEqual([
            {
                who: "the Reference Judge beyond the first 50",
                rationales: 1,
                expressible: 1,
                residue: 0,
            },
        ]);
    });

    it("prints every figure with its sample size", () => {
        const text = formatGate1Report(gate1Report(input(judgeSample(50, 17))));
        expect(text).toContain("conditional        : 17 of 50 (34%)");
        expect(text).toContain("residue            : 0 of 50 (0%)");
        expect(text).toContain("corrections        : 0 of 50 (0%)");
        expect(text).toContain("deck needs         : 0 of 10 Factors");
        expect(text).toContain(
            "10 Factors (open, named by the sample), over 50"
        );
    });
});

describe("closing the Factor vocabulary (PRD issue #10083)", () => {
    const closedFromSample = () =>
        parseFactorVocabulary(
            JSON.parse(
                closedVocabularyJson(
                    closeVocabulary(gate1Report(input(judgeSample(50, 17)))),
                    "test"
                )
            )
        );

    it("writes the sample's Factors as a closed, named list", () => {
        const closed = closedFromSample();
        expect(closed).toMatchObject({ state: "closed", closedOver: 50 });
        expect(closed.state === "closed" && closed.factors).toEqual(
            Array.from({ length: 10 }, (_, i) => ({
                name: `factor ${i}`,
                dependsOnDeckNeeds: false,
            }))
        );
    });

    it("refuses a proposal off the closed list, or with another Deck Needs dependency", () => {
        const closed = closedFromSample();
        expect(
            vocabularyProblems(reading(["factor 1", "factor 2"], true), closed)
        ).toEqual([]);
        expect(vocabularyProblems(reading(["tempo"], true), closed)).toEqual([
            '"tempo" is not one of the closed vocabulary\'s 10 Factors',
        ]);
        expect(
            vocabularyProblems(reading(["factor 1"], true, true), closed)
        ).toEqual([
            'the closed vocabulary says "factor 1" does not depend on Deck Needs',
        ]);
        expect(vocabularyProblems(reading(["tempo"], true), OPEN)).toEqual([]);
    });

    it("reads the closed list once closed, and refuses to close it twice", () => {
        // A list that is not the sample's: "tempo" is in it, "factor 9" not,
        // and "plan fit" depends on Deck Needs.
        const closed: FactorVocabulary = {
            state: "closed",
            closedOver: 50,
            factors: [
                ...Array.from({ length: 9 }, (_, i) => ({
                    name: `factor ${i}`,
                    dependsOnDeckNeeds: false,
                })),
                { name: "plan fit", dependsOnDeckNeeds: true },
                { name: "tempo", dependsOnDeckNeeds: false },
            ],
        };
        const records = judgeSample(50, 17);
        records.push(
            confirmed(80, OTTO, reading(["tempo"], true)),
            confirmed(81, OTTO, reading(["factor 9"], true))
        );
        const report = gate1Report(input(records, { vocabulary: closed }));
        expect(report.vocabulary).toMatchObject({ state: "closed", size: 11 });
        expect(report.deckNeeds).toEqual({ dependent: 1, disputed: 0, of: 11 });
        expect(report.testing).toEqual([
            { who: OTTO, rationales: 2, expressible: 1, residue: 0 },
        ]);
        expect(() => closeVocabulary(report)).toThrow(/already closed/);
    });

    it("parses the committed vocabulary, and refuses a malformed one", () => {
        expect(["open", "closed"]).toContain(FACTOR_VOCABULARY.state);
        expect(() => parseFactorVocabulary({ state: "shut" })).toThrow();
        expect(() =>
            parseFactorVocabulary({
                state: "closed",
                closedOver: 50,
                factors: [{ name: "Exhume", dependsOnDeckNeeds: false }],
            })
        ).toThrow(/entry 0/);
    });
});
