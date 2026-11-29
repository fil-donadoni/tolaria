// The Factor vocabulary (PRD issue #10083, `GLOSSARY.md` § Factor): the named
// quantities a Rationale may be decomposed into.
//
// OPEN, then CLOSED. While open, a proposal may coin a new Factor — the
// vocabulary is whatever the Reference Judge's counted decompositions name
// (`factorsInUse`). Closing it is the owner's explicit act, taken from the
// Gate 1 report (`gate1.ts`, `bun run verdicts:gate1 -- --close`): it writes
// the closed, named list to `factorVocabulary.json`, the one place it lives.
//
// WHAT CLOSING BINDS. A PROPOSAL — tooling's reading of someone's words —
// must then use the list: every Factor it names is one of the list's, with the
// list's Deck Needs dependency (`vocabularyProblems`, enforced at the proposal
// door). A CORRECTION is never refused: it is what the author meant, and a
// Rationale the list cannot express is the very thing the report counts
// (`expressibleIn`), so refusing it would hide the residue it measures.
//
// Pure: the committed file is parsed once, here; a caller holding another
// vocabulary (a test, the report) passes it in.

import vocabularyJson from "./factorVocabulary.json";
import { FACTOR_NAME_PATTERN } from "./decomposition";
import type { DecompositionFactor, DecompositionReading } from "./types";

/** The vocabulary as committed: open, or closed over a named list. */
export type FactorVocabulary =
    | { state: "open" }
    | {
          state: "closed";
          /** The closed list, sorted by name, each name once. */
          factors: DecompositionFactor[];
          /** How many Reference Judge Rationales it was closed over. */
          closedOver: number;
      };

/** The committed vocabulary's path, from the repository root. */
export const FACTOR_VOCABULARY_PATH =
    "convex/gre/ai/verdicts/factorVocabulary.json";

const isObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);

/** The vocabulary `raw` states. Throws, naming the defect, on anything that
 *  is not one — a malformed list must never read as an open vocabulary. */
export function parseFactorVocabulary(raw: unknown): FactorVocabulary {
    if (!isObject(raw)) {
        throw new Error("the Factor vocabulary is not an object");
    }
    if (raw.state === "open") return { state: "open" };
    if (raw.state !== "closed") {
        throw new Error(
            `the Factor vocabulary's state ${JSON.stringify(raw.state)} is neither "open" nor "closed"`
        );
    }
    const { factors, closedOver } = raw;
    if (!Array.isArray(factors) || factors.length === 0) {
        throw new Error("a closed Factor vocabulary lists its Factors");
    }
    if (typeof closedOver !== "number" || !Number.isInteger(closedOver)) {
        throw new Error(
            "a closed Factor vocabulary says how many Rationales it was closed over"
        );
    }
    const seen = new Set<string>();
    const list: DecompositionFactor[] = [];
    for (let i = 0; i < factors.length; i++) {
        const factor: unknown = factors[i];
        if (
            !isObject(factor) ||
            typeof factor.name !== "string" ||
            !FACTOR_NAME_PATTERN.test(factor.name) ||
            typeof factor.dependsOnDeckNeeds !== "boolean"
        ) {
            throw new Error(
                `the closed Factor vocabulary's entry ${i} is not a named Factor with its Deck Needs dependency`
            );
        }
        if (seen.has(factor.name)) {
            throw new Error(
                `the closed Factor vocabulary names "${factor.name}" twice`
            );
        }
        seen.add(factor.name);
        list.push({
            name: factor.name,
            dependsOnDeckNeeds: factor.dependsOnDeckNeeds,
        });
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { state: "closed", factors: list, closedOver };
}

/** The committed vocabulary — what the proposal door enforces. */
export const FACTOR_VOCABULARY: FactorVocabulary =
    parseFactorVocabulary(vocabularyJson);

/** Why `reading` may not be PROPOSED under `vocabulary`, empty when it may:
 *  nothing while the vocabulary is open; once closed, every Factor named off
 *  the list or with a Deck Needs dependency other than the list's. */
export function vocabularyProblems(
    reading: DecompositionReading,
    vocabulary: FactorVocabulary
): string[] {
    if (vocabulary.state === "open") return [];
    const listed = new Map(
        vocabulary.factors.map((f) => [f.name, f.dependsOnDeckNeeds])
    );
    const problems: string[] = [];
    for (let i = 0; i < reading.factors.length; i++) {
        const { name, dependsOnDeckNeeds } = reading.factors[i];
        const listedDependency = listed.get(name);
        if (listedDependency === undefined) {
            problems.push(
                `"${name}" is not one of the closed vocabulary's ${vocabulary.factors.length} Factors`
            );
        } else if (listedDependency !== dependsOnDeckNeeds) {
            problems.push(
                `the closed vocabulary says "${name}" ${listedDependency ? "depends" : "does not depend"} on Deck Needs`
            );
        }
    }
    return problems;
}

/** Whether every Factor `reading` names is one of `names` — a Rationale the
 *  vocabulary can express. */
export function expressibleIn(
    reading: DecompositionReading,
    names: ReadonlySet<string>
): boolean {
    return reading.factors.every((f) => names.has(f.name));
}

/** The JSON a closed vocabulary is committed as, `factorVocabulary.json`'s
 *  explanatory comment kept. */
export function closedVocabularyJson(
    vocabulary: Extract<FactorVocabulary, { state: "closed" }>,
    comment: string
): string {
    return `${JSON.stringify(
        {
            $comment: comment,
            state: "closed",
            closedOver: vocabulary.closedOver,
            factors: vocabulary.factors.map((f) => ({
                name: f.name,
                dependsOnDeckNeeds: f.dependsOnDeckNeeds,
            })),
        },
        null,
        4
    )}\n`;
}
