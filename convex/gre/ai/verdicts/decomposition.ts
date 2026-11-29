// The decomposition of a Rationale (PRD issue #10083): the Factors one
// attestation's words weighed, the one that dominated, and the condition under
// which the judgement would flip — a record of its own, linked to the
// attestation, in the manner of a Verdict Resolution.
//
// LIFE. Tooling (or a person) PROPOSES a decomposition of an attestation that
// carries a Rationale, and of no other. The attestation's author — and only
// they — then CONFIRMS it, CORRECTS it into their own reading, or REJECTS it.
// A proposed or rejected record counts nowhere; a confirmed one counts with
// its proposal, a corrected one with its correction. A correction keeps the
// proposal beside it, so the rate at which proposals are corrected is a number
// a report can read rather than an impression.
//
// THE CONDITION is a Discriminant (`types.ts`): one of its closed kinds where
// one fits, `other` with the judge's words where none does — and an `other`
// condition is RESIDUE, the count of judgements the kinds cannot yet name.
//
// A FACTOR is a quantity computable from the position alone: never a card, an
// Archetype or a fact of one game (`GLOSSARY.md` § Factor). The mechanical half
// of that rule is the name's shape — lower-case words, so a card name pasted
// as typed ("Exhume") is refused; the judge's confirmation is the other half.
//
// IDENTITY. A decided record is named by everything it says and when — the
// attestation it decomposes, the proposer, the proposal, the decision, the
// correction, both instants — never by where it was entered. The store is
// append-only, so a second decision about the same attestation is a second
// object, and the newest counted one is the one read (`countedDecompositions`).
//
// Pure and dependency-free beyond the identity module, like everything under
// this directory.

import {
    VERDICT_CANONICALISATION,
    VERDICT_HASH_PATTERN,
    canonicalJson,
} from "./identity";
import { sha256Hex } from "./sha256";
import {
    DECOMPOSITION_STATES,
    DISCRIMINANT_KINDS,
    type DecompositionFactor,
    type DecompositionReading,
    type RationaleDecomposition,
    type VerdictAttestation,
} from "./types";

/** A Factor's name: lower-case words joined by single spaces or hyphens
 *  ("exposure", "delay cost", "answer-coverage"). Capitals are refused so a
 *  card or Archetype name pasted as written cannot pass for a quantity. */
export const FACTOR_NAME_PATTERN = /^[a-z][a-z0-9]*(?:[ -][a-z0-9]+)*$/;

/** A proposer: an author (`${deployment}:${userId}`) or a tool's name
 *  (`claude-opus-5-5`) — one token, no spaces. */
export const DECOMPOSITION_PROPOSER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The decision the attestation's author takes over a proposal. */
export type DecompositionDecision =
    | { kind: "confirm" }
    | { kind: "correct"; correction: DecompositionReading }
    | { kind: "reject" };

/** A reading field by field, Factors sorted by name — one meaning, one
 *  encoding, whatever order a form listed them in. */
export function canonicalReading(
    reading: DecompositionReading
): DecompositionReading {
    return {
        factors: reading.factors
            .map(({ name, dependsOnDeckNeeds }) => ({
                name,
                dependsOnDeckNeeds,
            }))
            .sort((a, b) => byString(a.name, b.name)),
        dominant: reading.dominant,
        condition: {
            kind: reading.condition.kind,
            detail: reading.condition.detail,
        },
    };
}

/** Why `attestation` cannot be decomposed, or `null` when it can: only an
 *  attestation that carries a Rationale has words to decompose. */
export function decompositionTargetProblem(
    attestation: Pick<VerdictAttestation, "verdictId" | "rationale">
): string | null {
    if (!VERDICT_HASH_PATTERN.test(attestation.verdictId)) {
        return `${JSON.stringify(attestation.verdictId)} is not a verdict id`;
    }
    if (
        typeof attestation.rationale !== "string" ||
        attestation.rationale.trim() === ""
    ) {
        return "the attestation carries no Rationale to decompose";
    }
    return null;
}

/** Every reason `reading` says nothing usable, empty when it is a reading. */
export function readingProblems(
    reading: DecompositionReading,
    label = "the reading"
): string[] {
    const problems: string[] = [];
    if (!Array.isArray(reading.factors) || reading.factors.length === 0) {
        return [`${label} names no Factor`];
    }
    const names = new Set<string>();
    const factors = reading.factors as DecompositionFactor[];
    for (let i = 0; i < factors.length; i++) {
        const factor = factors[i];
        if (
            typeof factor?.name !== "string" ||
            !FACTOR_NAME_PATTERN.test(factor.name)
        ) {
            problems.push(
                `${label}: ${JSON.stringify(factor?.name)} is not a Factor name (lower-case words: a quantity, never a card or an Archetype)`
            );
            continue;
        }
        if (typeof factor.dependsOnDeckNeeds !== "boolean") {
            problems.push(
                `${label}: Factor "${factor.name}" does not say whether it depends on Deck Needs`
            );
        }
        if (names.has(factor.name)) {
            problems.push(`${label}: Factor "${factor.name}" is named twice`);
        }
        names.add(factor.name);
    }
    if (typeof reading.dominant !== "string" || !names.has(reading.dominant)) {
        problems.push(
            `${label}: the dominant Factor ${JSON.stringify(reading.dominant)} is not one of its Factors`
        );
    }
    const condition = reading.condition;
    if (
        condition === null ||
        typeof condition !== "object" ||
        !(DISCRIMINANT_KINDS as readonly unknown[]).includes(condition.kind)
    ) {
        problems.push(
            `${label}: the condition is not a Discriminant (${DISCRIMINANT_KINDS.join(", ")})`
        );
    } else if (
        typeof condition.detail !== "string" ||
        condition.detail.trim() === ""
    ) {
        problems.push(`${label}: the condition says nothing`);
    }
    return problems;
}

/**
 * Every reason `record` is not a decomposition, empty when it is one. Checked
 * at the doors AND when a stored object is read back. The author's half of a
 * name is the store's to check (`VERDICT_AUTHOR_PATTERN`), as for a resolution.
 */
export function decompositionProblems(
    record: RationaleDecomposition
): string[] {
    const problems: string[] = [];
    if (!VERDICT_HASH_PATTERN.test(record.verdictId)) {
        problems.push(
            `${JSON.stringify(record.verdictId)} is not a verdict id`
        );
    }
    if (
        typeof record.proposer !== "string" ||
        !DECOMPOSITION_PROPOSER_PATTERN.test(record.proposer)
    ) {
        problems.push(`${JSON.stringify(record.proposer)} is not a proposer`);
    }
    problems.push(...readingProblems(record.proposal, "the proposal"));
    if (!(DECOMPOSITION_STATES as readonly unknown[]).includes(record.state)) {
        problems.push(
            `state ${JSON.stringify(record.state)} is not one of ${DECOMPOSITION_STATES.join(", ")}`
        );
        return problems;
    }
    if (record.state === "corrected") {
        if (record.correction === undefined) {
            problems.push("a corrected decomposition carries its correction");
        } else {
            problems.push(
                ...readingProblems(record.correction, "the correction")
            );
            if (
                canonicalJson(canonicalReading(record.correction)) ===
                canonicalJson(canonicalReading(record.proposal))
            ) {
                problems.push(
                    "the correction is the proposal itself — that is a confirmation"
                );
            }
        }
    } else if (record.correction !== undefined) {
        problems.push(`a ${record.state} decomposition carries no correction`);
    }
    if (record.state === "proposed" && record.decidedAt !== undefined) {
        problems.push("a proposed decomposition has not been decided");
    }
    return problems;
}

/** The record once its author has decided. Throws when the record is not an
 *  open proposal, or the decision does not make a decomposition. */
export function decideDecomposition(
    proposal: RationaleDecomposition,
    decision: DecompositionDecision,
    decidedAt: number
): RationaleDecomposition {
    if (proposal.state !== "proposed") {
        throw new Error(
            `this decomposition is already ${proposal.state}; only a proposal is decided`
        );
    }
    const state =
        decision.kind === "confirm"
            ? "confirmed"
            : decision.kind === "correct"
              ? "corrected"
              : "rejected";
    // Readings canonical, so the decided record is exactly what the store
    // reads back (`verdictStore.ts` encodes them sorted).
    const decided: RationaleDecomposition = {
        ...proposal,
        proposal: canonicalReading(proposal.proposal),
        state,
        ...(decision.kind === "correct"
            ? { correction: canonicalReading(decision.correction) }
            : {}),
        decidedAt,
    };
    const problems = decompositionProblems(decided);
    if (problems.length > 0) {
        throw new Error(`not a decomposition: ${problems.join("; ")}`);
    }
    return decided;
}

/** The decomposition id: `v1-<sha256>` over what the record says and when,
 *  never the deployment it was entered on. */
export function decompositionIdOf(record: RationaleDecomposition): string {
    const encoding = canonicalJson({
        verdictId: record.verdictId,
        attestationAuthor: record.attestationAuthor,
        proposer: record.proposer,
        proposal: canonicalReading(record.proposal),
        state: record.state,
        ...(record.correction === undefined
            ? {}
            : { correction: canonicalReading(record.correction) }),
        ...(record.proposedAt === undefined
            ? {}
            : { proposedAt: record.proposedAt }),
        ...(record.decidedAt === undefined
            ? {}
            : { decidedAt: record.decidedAt }),
    });
    return `${VERDICT_CANONICALISATION}-${sha256Hex(encoding)}`;
}

/** The reading a record COUNTS with, or `null` when it counts nowhere: the
 *  proposal of a confirmed record, the correction of a corrected one. */
export function countedReading(
    record: RationaleDecomposition
): DecompositionReading | null {
    if (record.state === "confirmed") return record.proposal;
    if (record.state === "corrected") return record.correction ?? null;
    return null;
}

/** A condition no Discriminant kind names: the judge's free text. */
export function isResidueCondition(reading: DecompositionReading): boolean {
    return reading.condition.kind === "other";
}

/**
 * The decompositions that count, one per attestation: of every confirmed or
 * corrected record about one (verdict, author), the newest decided — so a
 * later decision supersedes an earlier one, and a rejected proposal never
 * cancels a counted one. Sorted by verdict id, then author.
 */
export function countedDecompositions(
    records: readonly RationaleDecomposition[]
): RationaleDecomposition[] {
    const newest = new Map<string, RationaleDecomposition>();
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (countedReading(record) === null) continue;
        const key = `${record.verdictId}\u0000${record.attestationAuthor}`;
        const held = newest.get(key);
        if (held === undefined || isNewer(record, held)) {
            newest.set(key, record);
        }
    }
    return [...newest.values()].sort(
        (a, b) =>
            byString(a.verdictId, b.verdictId) ||
            byString(a.attestationAuthor, b.attestationAuthor)
    );
}

function isNewer(a: RationaleDecomposition, b: RationaleDecomposition) {
    const ta = a.decidedAt ?? 0;
    const tb = b.decidedAt ?? 0;
    if (ta !== tb) return ta > tb;
    // Equal instants: the id breaks the tie, so the answer is the same in
    // whatever order the store listed them.
    return decompositionIdOf(a) > decompositionIdOf(b);
}

/** One Factor of the vocabulary in use. `dependsOnDeckNeeds` is `"disputed"`
 *  when counted records disagree about it. */
export type FactorInUse = {
    name: string;
    dependsOnDeckNeeds: boolean | "disputed";
    /** How many counted decompositions weigh it. */
    uses: number;
};

/** The Factors in use so far — named by a counted decomposition — with their
 *  Deck Needs dependency, sorted by name. A proposed or rejected record adds
 *  nothing: a Factor nobody confirmed is not in the vocabulary. */
export function factorsInUse(
    records: readonly RationaleDecomposition[]
): FactorInUse[] {
    const byName = new Map<string, FactorInUse>();
    const counted = countedDecompositions(records);
    for (let i = 0; i < counted.length; i++) {
        const reading = countedReading(counted[i]);
        if (reading === null) continue;
        for (let j = 0; j < reading.factors.length; j++) {
            const { name, dependsOnDeckNeeds } = reading.factors[j];
            const held = byName.get(name);
            if (held === undefined) {
                byName.set(name, { name, dependsOnDeckNeeds, uses: 1 });
                continue;
            }
            held.uses += 1;
            if (held.dependsOnDeckNeeds !== dependsOnDeckNeeds) {
                held.dependsOnDeckNeeds = "disputed";
            }
        }
    }
    return [...byName.values()].sort((a, b) => byString(a.name, b.name));
}
