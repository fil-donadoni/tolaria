// The Gate 1 report (PRD issue #10083): does the Factor vocabulary close, and
// is the reasoning conditional often enough to justify a second,
// context-conditional model beside the Brain?
//
// A PURE FUNCTION of the decided decompositions, the author aliases, the
// Reference Judge role and the committed vocabulary. Nothing is tallied
// anywhere: every figure is re-derived on each run, and printed with the
// sample it is a share of.
//
// THE SAMPLE is the Reference Judge's first `GATE1_SAMPLE` counted
// decompositions — one per attestation (`countedDecompositions`: a confirmed
// record counts with its proposal, a corrected one with its correction;
// proposed and rejected records count nowhere), ordered by when that
// attestation was FIRST counted, so a later re-decision changes what a
// Rationale says but never which Rationales are the first fifty. Only the
// Reference Judge's records build the vocabulary; everyone else's Rationales
// — and the Reference Judge's own beyond the sample — only TEST it.
//
// THE FIGURES over the sample:
//   - the vocabulary's size: the closed list once closed, else the Factors
//     the sample names (`factorsInUse`) — what closing would write;
//   - CONDITIONAL dominance (`isConditionalDominance`): the reading weighs a
//     rival Factor against the dominant one AND names, with a Discriminant
//     kind the position states, the context in which the judgement would
//     flip — "this term dominates only under that condition", the shape a
//     linear sum of terms cannot express. An UPPER BOUND: a flip that is a
//     threshold on the dominant Factor alone (a `life` or `mana` condition)
//     counts too, though a linear term might carry it;
//   - RESIDUE: a flip condition no Discriminant kind names (`other`, the
//     judge's free text) — inexpressible today, so never counted conditional;
//   - the vocabulary's Factors that depend on Deck Needs (and those whose
//     dependency counted records dispute);
//   - the CORRECTION RATE: corrected of counted.
//
// THE GATE passes when both hold: the vocabulary holds at most
// `GATE1_FACTOR_CAP` Factors, and at least `GATE1_CONDITIONAL_SHARE` of the
// sample carries a conditional dominance. Below `GATE1_SAMPLE` it is not yet
// evaluable, and says how many Rationales are missing.

import {
    countedDecompositions,
    countedReading,
    factorsInUse,
    isResidueCondition,
    type FactorInUse,
} from "./decomposition";
import { expressibleIn, type FactorVocabulary } from "./factorVocabulary";
import { referenceJudgeOf } from "./grade";
import { personsOf } from "./testerQuality";
import type {
    DecompositionReading,
    RationaleDecomposition,
    VerdictAuthorAlias,
} from "./types";

/** How many Reference Judge Rationales the gate is evaluated on. */
export const GATE1_SAMPLE = 50;

/** The most Factors a passing vocabulary holds: the upper end of the agreed
 *  20–25. */
export const GATE1_FACTOR_CAP = 25;

/** The least share of the sample that must carry a conditional dominance,
 *  as a fraction `[numerator, denominator]` so the comparison is exact. */
export const GATE1_CONDITIONAL_SHARE: readonly [number, number] = [1, 3];

export type Gate1Status = "pass" | "fail" | "not-evaluable";

/** `count` of `of` — every figure carries its sample. */
export type Gate1Tally = { count: number; of: number };

/** How one group of testing Rationales fares in the vocabulary. */
export type Gate1TestingLine = {
    /** A person (aliased accounts one), or the Reference Judge beyond the
     *  sample. */
    who: string;
    rationales: number;
    /** Every Factor named is one of the vocabulary's. */
    expressible: number;
    /** The flip condition is free text. */
    residue: number;
};

export type Gate1Report = {
    status: Gate1Status;
    /** The bars the sample missed, empty on a pass or below the sample. */
    failures: string[];
    /** Reference Judge Rationales in the sample, at most `GATE1_SAMPLE`. */
    sample: number;
    /** How many more the gate needs, 0 once evaluable. */
    missing: number;
    referenceJudge: readonly string[];
    vocabulary: {
        state: FactorVocabulary["state"];
        /** The Factors the sample names, with their uses in it. */
        inSample: FactorInUse[];
        /** The vocabulary's size: the closed list's, else `inSample`'s. */
        size: number;
    };
    conditional: Gate1Tally;
    residue: Gate1Tally;
    deckNeeds: { dependent: number; disputed: number; of: number };
    corrections: Gate1Tally;
    /** Rationales that test the vocabulary without shaping it: the Reference
     *  Judge's beyond the sample first, then every other person by name. */
    testing: Gate1TestingLine[];
    /** Why the vocabulary cannot be closed from this report, or `null` when
     *  `closeVocabulary` would write it. */
    closeRefusal: string | null;
};

export type Gate1Input = {
    /** Every decided decomposition the store holds. */
    decompositions: readonly RationaleDecomposition[];
    aliases: readonly VerdictAuthorAlias[];
    /** `tolaria.config.json` § referenceJudge.authors, parsed. */
    referenceJudge: readonly string[];
    vocabulary: FactorVocabulary;
};

/** A reading carries a context-conditional dominance: it weighs a rival
 *  against the dominant Factor, and names the context of the flip with a
 *  Discriminant kind — never `other`, which is residue. */
export function isConditionalDominance(reading: DecompositionReading): boolean {
    return reading.factors.length >= 2 && !isResidueCondition(reading);
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const keyOf = (r: RationaleDecomposition) =>
    `${r.verdictId}\u0000${r.attestationAuthor}`;

/** The counted decompositions in the order their attestations were first
 *  counted — the earliest decision of a confirmed or corrected record about
 *  each — the verdict id, then the author, breaking ties. */
function inFirstCountedOrder(
    records: readonly RationaleDecomposition[]
): RationaleDecomposition[] {
    const firstCounted = new Map<string, number>();
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (countedReading(record) === null) continue;
        const at = record.decidedAt ?? 0;
        const key = keyOf(record);
        const held = firstCounted.get(key);
        if (held === undefined || at < held) firstCounted.set(key, at);
    }
    return countedDecompositions(records).sort(
        (a, b) =>
            (firstCounted.get(keyOf(a)) ?? 0) -
                (firstCounted.get(keyOf(b)) ?? 0) ||
            byString(a.verdictId, b.verdictId) ||
            byString(a.attestationAuthor, b.attestationAuthor)
    );
}

function testingLine(
    who: string,
    records: readonly RationaleDecomposition[],
    names: ReadonlySet<string>
): Gate1TestingLine {
    let expressible = 0;
    let residue = 0;
    for (let i = 0; i < records.length; i++) {
        const reading = countedReading(records[i]);
        if (reading === null) continue;
        if (expressibleIn(reading, names)) expressible += 1;
        if (isResidueCondition(reading)) residue += 1;
    }
    return { who, rationales: records.length, expressible, residue };
}

/** The Gate 1 report over `input`. */
export function gate1Report(input: Gate1Input): Gate1Report {
    const authors = input.referenceJudge.concat(
        input.decompositions.map((r) => r.attestationAuthor)
    );
    const persons = personsOf(authors, input.aliases);
    const personOf = (a: string) => persons.get(a) ?? a;
    const isJudge = referenceJudgeOf(input.referenceJudge, personOf);

    const judged = inFirstCountedOrder(
        input.decompositions.filter((r) => isJudge(r.attestationAuthor))
    );
    const sampled = judged.slice(0, GATE1_SAMPLE);
    const beyond = judged.slice(GATE1_SAMPLE);
    const readings = sampled.map((r) => countedReading(r)!);

    const inSample = factorsInUse(sampled);
    const vocabularyFactors =
        input.vocabulary.state === "closed"
            ? input.vocabulary.factors.map((f) => ({
                  name: f.name,
                  dependsOnDeckNeeds: f.dependsOnDeckNeeds as
                      | boolean
                      | "disputed",
              }))
            : inSample;
    const names = new Set(vocabularyFactors.map((f) => f.name));
    const size = vocabularyFactors.length;

    const sample = sampled.length;
    const conditional = readings.filter(isConditionalDominance).length;
    const residue = readings.filter(isResidueCondition).length;
    const corrected = sampled.filter((r) => r.state === "corrected").length;
    const dependent = vocabularyFactors.filter(
        (f) => f.dependsOnDeckNeeds === true
    ).length;
    const disputed = vocabularyFactors.filter(
        (f) => f.dependsOnDeckNeeds === "disputed"
    ).length;

    const missing = Math.max(0, GATE1_SAMPLE - sample);
    const failures: string[] = [];
    if (missing === 0) {
        if (size > GATE1_FACTOR_CAP) {
            failures.push(
                `the vocabulary holds ${size} Factors, above ${GATE1_FACTOR_CAP}`
            );
        }
        const [num, den] = GATE1_CONDITIONAL_SHARE;
        if (conditional * den < sample * num) {
            failures.push(
                `${conditional} of ${sample} Rationales carry a conditional dominance, under ${num}/${den}`
            );
        }
    }
    const status: Gate1Status =
        missing > 0 ? "not-evaluable" : failures.length === 0 ? "pass" : "fail";

    const others = new Map<string, RationaleDecomposition[]>();
    const counted = countedDecompositions(
        input.decompositions.filter((r) => !isJudge(r.attestationAuthor))
    );
    for (let i = 0; i < counted.length; i++) {
        const person = personOf(counted[i].attestationAuthor);
        const list = others.get(person) ?? [];
        list.push(counted[i]);
        others.set(person, list);
    }
    const testing: Gate1TestingLine[] = [];
    if (beyond.length > 0) {
        testing.push(
            testingLine(
                `the Reference Judge beyond the first ${GATE1_SAMPLE}`,
                beyond,
                names
            )
        );
    }
    const people = [...others.keys()].sort(byString);
    for (let i = 0; i < people.length; i++) {
        testing.push(testingLine(people[i], others.get(people[i])!, names));
    }

    return {
        status,
        failures,
        sample,
        missing,
        referenceJudge: input.referenceJudge.slice(),
        vocabulary: { state: input.vocabulary.state, inSample, size },
        conditional: { count: conditional, of: sample },
        residue: { count: residue, of: sample },
        deckNeeds: { dependent, disputed, of: size },
        corrections: { count: corrected, of: sample },
        testing,
        closeRefusal: closeRefusalOf(input, missing, inSample),
    };
}

function closeRefusalOf(
    input: Gate1Input,
    missing: number,
    inSample: readonly FactorInUse[]
): string | null {
    if (input.referenceJudge.length === 0) {
        return "no one holds the Reference Judge role (tolaria.config.json § referenceJudge)";
    }
    if (input.vocabulary.state === "closed") {
        return "the vocabulary is already closed";
    }
    if (missing > 0) {
        return `the gate is not yet evaluable: ${missing} more Reference Judge Rationales are needed`;
    }
    const disputed = inSample.filter(
        (f) => f.dependsOnDeckNeeds === "disputed"
    );
    if (disputed.length > 0) {
        return `counted decompositions disagree on whether ${disputed
            .map((f) => `"${f.name}"`)
            .join(", ")} depend on Deck Needs — correct them first`;
    }
    return null;
}

/** The closed vocabulary `report` makes available: the sample's Factors,
 *  named, with their Deck Needs dependency. Throws `closeRefusal`. */
export function closeVocabulary(
    report: Gate1Report
): Extract<FactorVocabulary, { state: "closed" }> {
    if (report.closeRefusal !== null) {
        throw new Error(`cannot close the vocabulary: ${report.closeRefusal}`);
    }
    return {
        state: "closed",
        closedOver: report.sample,
        factors: report.vocabulary.inSample.map((f) => ({
            name: f.name,
            dependsOnDeckNeeds: f.dependsOnDeckNeeds === true,
        })),
    };
}

const share = ({ count, of }: Gate1Tally) =>
    of === 0
        ? `${count} of ${of}`
        : `${count} of ${of} (${Math.round((100 * count) / of)}%)`;

/** On an evaluated gate over an open vocabulary: the size read is what
 *  closing would write, and the gate holds once it is closed. */
const openNote = (report: Gate1Report) =>
    report.vocabulary.state === "open"
        ? " (vocabulary still open: the gate stands once it is closed)"
        : "";

/** The report as the command prints it. */
export function formatGate1Report(report: Gate1Report): string {
    const [num, den] = GATE1_CONDITIONAL_SHARE;
    const verdict =
        report.status === "not-evaluable"
            ? `NOT YET EVALUABLE — ${report.sample} of ${GATE1_SAMPLE} Reference Judge Rationales counted, ${report.missing} missing`
            : report.status === "pass"
              ? `PASS over ${report.sample} Reference Judge Rationales${openNote(report)}`
              : `FAIL over ${report.sample} Reference Judge Rationales: ${report.failures.join("; ")}${openNote(report)}`;
    const lines = [
        "== Gate 1 (PRD issue #10083)",
        `  gate               : ${verdict}`,
        `  reference judge    : ${report.referenceJudge.length === 0 ? "none configured" : report.referenceJudge.join(", ")}`,
        `  bars               : at most ${GATE1_FACTOR_CAP} Factors AND at least ${num}/${den} of ${GATE1_SAMPLE} Rationales with a conditional dominance`,
        `  vocabulary         : ${report.vocabulary.size} Factors (${report.vocabulary.state}${report.vocabulary.state === "open" ? ", named by the sample" : ""}), over ${report.sample} Rationales`,
        `  conditional        : ${share(report.conditional)} — a rival Factor and a flip condition a Discriminant kind names`,
        `  residue            : ${share(report.residue)} — the flip condition is free text (Discriminant kind \`other\`)`,
        `  deck needs         : ${report.deckNeeds.dependent} of ${report.deckNeeds.of} Factors depend on Deck Needs${report.deckNeeds.disputed > 0 ? `, ${report.deckNeeds.disputed} disputed` : ""}`,
        `  corrections        : ${share(report.corrections)} counted proposals corrected by their author`,
        "",
        "== Factors in the sample — name, uses of the sample, Deck Needs",
    ];
    if (report.vocabulary.inSample.length === 0) lines.push("  (none)");
    for (let i = 0; i < report.vocabulary.inSample.length; i++) {
        const f = report.vocabulary.inSample[i];
        lines.push(
            `  ${f.name.padEnd(28)} ${String(f.uses).padStart(3)} of ${report.sample}  ${f.dependsOnDeckNeeds === "disputed" ? "disputed" : f.dependsOnDeckNeeds ? "depends" : "-"}`
        );
    }
    lines.push(
        "",
        "== Testing the vocabulary — never shaping it (expressible: every Factor is in the vocabulary)"
    );
    if (report.testing.length === 0) lines.push("  (none)");
    for (let i = 0; i < report.testing.length; i++) {
        const t = report.testing[i];
        lines.push(
            `  ${t.who}: expressible ${share({ count: t.expressible, of: t.rationales })}, residue ${share({ count: t.residue, of: t.rationales })}`
        );
    }
    lines.push(
        "",
        report.closeRefusal === null
            ? `close the vocabulary: bun run verdicts:gate1 -- --close (writes the ${report.vocabulary.size} Factors above as the closed list)`
            : `close the vocabulary: not available — ${report.closeRefusal}`
    );
    return lines.join("\n");
}
