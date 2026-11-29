// A Rationale decomposition (PRD issue #10083): proposed for an attestation that
// carries a Rationale, then confirmed, corrected or rejected by its author.
// Only a confirmed or corrected record counts; a correction keeps the proposal.
//
// Pure: `convex/gre/ai/verdicts/decomposition.ts`.

import { describe, expect, it } from "vitest";
import {
    countedDecompositions,
    countedReading,
    decideDecomposition,
    decompositionIdOf,
    decompositionProblems,
    decompositionTargetProblem,
    factorsInUse,
    isResidueCondition,
} from "../verdicts/decomposition";
import type {
    DecompositionReading,
    RationaleDecomposition,
} from "../verdicts/types";

const VERDICT = `v1-${"a".repeat(64)}`;
const OTHER_VERDICT = `v1-${"b".repeat(64)}`;
const AUTHOR = "jovial-guineapig-250:u-judge";

const PROPOSAL: DecompositionReading = {
    factors: [
        { name: "answer coverage", dependsOnDeckNeeds: false },
        { name: "exposure", dependsOnDeckNeeds: false },
    ],
    dominant: "exposure",
    condition: { kind: "stack", detail: "they hold no instant-speed answer" },
};

const CORRECTION: DecompositionReading = {
    factors: [
        { name: "exposure", dependsOnDeckNeeds: false },
        { name: "delay cost", dependsOnDeckNeeds: true },
    ],
    dominant: "delay cost",
    condition: { kind: "other", detail: "unless my clock is already short" },
};

const PROPOSED: RationaleDecomposition = {
    verdictId: VERDICT,
    attestationAuthor: AUTHOR,
    proposer: "claude-opus-5-5",
    proposal: PROPOSAL,
    state: "proposed",
    proposedAt: 1_000,
};

describe("a decomposition is proposed only for an attestation with a Rationale", () => {
    it("refuses an attestation that carries no Rationale, or a blank one", () => {
        expect(decompositionTargetProblem({ verdictId: VERDICT })).toMatch(
            /no Rationale/
        );
        expect(
            decompositionTargetProblem({ verdictId: VERDICT, rationale: "  " })
        ).toMatch(/no Rationale/);
    });

    it("accepts one that carries its words", () => {
        expect(
            decompositionTargetProblem({
                verdictId: VERDICT,
                rationale: "they have Exhume, hold the counter",
            })
        ).toBeNull();
    });
});

describe("what a decomposition may say", () => {
    it("is a decomposition as proposed", () => {
        expect(decompositionProblems(PROPOSED)).toEqual([]);
    });

    it("refuses a card name for a Factor, a dominant Factor it does not name, and an empty condition", () => {
        const problems = decompositionProblems({
            ...PROPOSED,
            proposal: {
                factors: [{ name: "Exhume", dependsOnDeckNeeds: false }],
                dominant: "exposure",
                condition: { kind: "card", detail: " " },
            },
        });
        expect(problems.join("\n")).toMatch(/"Exhume" is not a Factor name/);
        expect(problems.join("\n")).toMatch(/dominant Factor "exposure"/);
        expect(problems.join("\n")).toMatch(/condition says nothing/);
    });

    it("refuses a Factor that does not say whether it depends on Deck Needs", () => {
        const problems = decompositionProblems({
            ...PROPOSED,
            proposal: {
                ...PROPOSAL,
                factors: [
                    { name: "exposure" } as DecompositionReading["factors"][0],
                ],
            },
        });
        expect(problems.join("\n")).toMatch(/Deck Needs/);
    });

    it("an `other` condition is residue; a named kind is not", () => {
        expect(isResidueCondition(CORRECTION)).toBe(true);
        expect(isResidueCondition(PROPOSAL)).toBe(false);
    });
});

describe("the author's decision", () => {
    it("a proposed or rejected record counts nowhere; a confirmed or corrected one does", () => {
        const rejected = decideDecomposition(
            PROPOSED,
            { kind: "reject" },
            2_000
        );
        const confirmed = decideDecomposition(
            PROPOSED,
            { kind: "confirm" },
            2_000
        );
        const corrected = decideDecomposition(
            PROPOSED,
            { kind: "correct", correction: CORRECTION },
            2_000
        );
        expect(countedReading(PROPOSED)).toBeNull();
        expect(countedReading(rejected)).toBeNull();
        expect(countedReading(confirmed)).toEqual(PROPOSAL);
        expect(countedReading(corrected)?.dominant).toBe("delay cost");
        expect(countedDecompositions([PROPOSED, rejected])).toEqual([]);
        expect(factorsInUse([PROPOSED, rejected])).toEqual([]);
    });

    it("a correction keeps the original proposal beside it", () => {
        const corrected = decideDecomposition(
            PROPOSED,
            { kind: "correct", correction: CORRECTION },
            2_000
        );
        expect(corrected.state).toBe("corrected");
        expect(corrected.proposal).toEqual(PROPOSAL);
        expect(corrected.correction?.dominant).toBe("delay cost");
    });

    it("a correction that changes nothing is refused — that is a confirmation", () => {
        expect(() =>
            decideDecomposition(
                PROPOSED,
                {
                    kind: "correct",
                    correction: {
                        ...PROPOSAL,
                        factors: [...PROPOSAL.factors].reverse(),
                    },
                },
                2_000
            )
        ).toThrow(/that is a confirmation/);
    });

    it("a decided record is never decided again", () => {
        const confirmed = decideDecomposition(
            PROPOSED,
            { kind: "confirm" },
            2_000
        );
        expect(() =>
            decideDecomposition(confirmed, { kind: "reject" }, 3_000)
        ).toThrow(/already confirmed/);
    });
});

describe("which record counts, and the Factors in use", () => {
    const confirmedEarly = decideDecomposition(
        PROPOSED,
        { kind: "confirm" },
        2_000
    );
    const correctedLate = decideDecomposition(
        { ...PROPOSED, proposedAt: 2_500 },
        { kind: "correct", correction: CORRECTION },
        3_000
    );
    const rejectedLater = decideDecomposition(
        { ...PROPOSED, proposedAt: 3_500 },
        { kind: "reject" },
        4_000
    );

    it("the newest counted record of one attestation is the one read; a later rejection cancels nothing", () => {
        // Both listing orders: the store's order must not pick the winner.
        const records = [confirmedEarly, rejectedLater, correctedLate];
        expect(countedDecompositions(records)).toEqual([correctedLate]);
        expect(countedDecompositions([...records].reverse())).toEqual([
            correctedLate,
        ]);
    });

    it("lists each Factor once with its Deck Needs dependency, disputed where counted records disagree", () => {
        const elsewhere = decideDecomposition(
            {
                ...PROPOSED,
                verdictId: OTHER_VERDICT,
                proposal: {
                    factors: [
                        { name: "delay cost", dependsOnDeckNeeds: false },
                    ],
                    dominant: "delay cost",
                    condition: { kind: "life", detail: "above ten life" },
                },
            },
            { kind: "confirm" },
            2_000
        );
        expect(
            factorsInUse([confirmedEarly, correctedLate, elsewhere])
        ).toEqual([
            { name: "delay cost", dependsOnDeckNeeds: "disputed", uses: 2 },
            { name: "exposure", dependsOnDeckNeeds: false, uses: 1 },
        ]);
    });

    it("the id does not move with the order Factors were listed in, and moves with the decision", () => {
        const reordered = {
            ...confirmedEarly,
            proposal: {
                ...PROPOSAL,
                factors: [...PROPOSAL.factors].reverse(),
            },
        };
        expect(decompositionIdOf(reordered)).toBe(
            decompositionIdOf(confirmedEarly)
        );
        expect(
            decompositionIdOf({ ...confirmedEarly, state: "rejected" })
        ).not.toBe(decompositionIdOf(confirmedEarly));
    });
});
