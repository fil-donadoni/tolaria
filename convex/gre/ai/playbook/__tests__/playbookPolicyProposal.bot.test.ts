// The root proposal read off the Policy's answer (PRD issue #13792, issue
// #13809): the Policy's top candidate is the proposal, its pull is read off
// the margin curve the answer carries, and the likeness reading rides beside
// it pulling nothing. An answer with no Policy — none held, an uncovered
// question, an answer of an older contract — proposes nothing, and the remote
// Playbook names it absent (`no-policy`).

import { describe, expect, it } from "vitest";
import { playbookPolicyPull, policyProposalOfAnswer } from "../calibration";
import {
    PLAYBOOK_CONTRACT_VERSION,
    type PlaybookAnswer,
    type PlaybookPolicyCurve,
} from "../contract";
import { remotePlaybook } from "../remote";
import { moveKey } from "../../../search";
import type { PlaybookSupport } from "../source";
import { rootMoves, THREE_CREATURES } from "./playbook.fixture";

const CURVE: PlaybookPolicyCurve = {
    intercept: -0.5,
    slope: 1.25,
    candidatesSlope: -0.1,
};

function support(entryId: string, distance: number): PlaybookSupport {
    return {
        entryId,
        distance,
        moveDistance: 0,
        source: { kind: "owner", id: entryId },
    };
}

/** A three-candidate answer whose likeness reading proposes candidate 0 and
 *  whose Policy scores `scores`. */
function answerWith(scores: number[] | null): PlaybookAnswer {
    const top =
        scores === null
            ? null
            : scores.reduce((best, s, i) => (s > scores[best] ? i : best), 0);
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates: [
            { index: 0, support: [support("a", 2), support("b", 3)] },
            { index: 1, support: [] },
            { index: 2, support: [support("c", 4)] },
        ],
        proposal: 0,
        confidence: 0.75,
        uncovered: null,
        curve: null,
        policy:
            scores === null
                ? null
                : { scores, proposal: top, curve: { ...CURVE } },
    };
}

describe("the Policy's proposal at the root (issue #13809)", () => {
    it("proposes the Policy's top candidate, the likeness reading beside it", () => {
        const proposal = policyProposalOfAnswer(answerWith([0.1, -0.2, 0.9]));
        expect(proposal?.index).toBe(2);
        expect(proposal?.candidateCount).toBe(3);
        expect(proposal?.policy?.margin).toBeCloseTo(0.8, 12);
        expect(proposal?.policy?.likeness).toEqual({
            index: 0,
            confidence: 0.75,
        });
        // The entries behind the Policy's move, from the likeness reading.
        expect(proposal?.support.map((s) => s.entryId)).toEqual(["c"]);
        expect(proposal?.nearestDistance).toBe(2);
    });

    // Issue #15005 — the decision box shows what came right below.
    it("names the next two candidates, best first, each with its margin", () => {
        const runnersUp = (scores: number[]) =>
            policyProposalOfAnswer({
                ...answerWith(scores),
                candidates: scores.map((_, index) => ({ index, support: [] })),
            })?.policy?.runnersUp;
        expect(runnersUp([1, 4, 2.5, 3])).toEqual([
            { index: 3, margin: 1 },
            { index: 2, margin: 1.5 },
        ]);
        // A tie goes to the lower index, as the proposal's does.
        expect(runnersUp([2, 2, 2])).toEqual([
            { index: 1, margin: 0 },
            { index: 2, margin: 0 },
        ]);
        expect(runnersUp([2, 5])).toEqual([{ index: 0, margin: 3 }]);
        expect(runnersUp([5])).toEqual([]);
    });

    it("pulls what the margin curve says, above chance", () => {
        const proposal = policyProposalOfAnswer(answerWith([0.1, -0.2, 0.9]));
        const margin = 0.9 - 0.1;
        const p =
            1 /
            (1 +
                Math.exp(
                    -(
                        CURVE.intercept +
                        CURVE.slope * margin +
                        CURVE.candidatesSlope * Math.log(3)
                    )
                ));
        expect(proposal?.pull).toBeCloseTo((p - 1 / 3) / (1 - 1 / 3), 12);
        expect(proposal?.pull).toBeGreaterThan(0);
    });

    it("a sure proposal pulls more than a close call", () => {
        const sure = policyProposalOfAnswer(answerWith([0, 0, 3]))!;
        const close = policyProposalOfAnswer(answerWith([0, 0, 0.3]))!;
        expect(sure.pull).toBeGreaterThan(close.pull);
    });

    it("pulls nothing at or below chance, on one candidate, or under a curve that falls", () => {
        expect(playbookPolicyPull({ ...CURVE, intercept: -2 }, 0, 3)).toBe(0);
        expect(playbookPolicyPull(CURVE, 5, 1)).toBe(0);
        expect(playbookPolicyPull({ ...CURVE, slope: -1 }, 5, 3)).toBe(0);
    });

    it("no Policy in the answer: nothing is proposed, the likeness reading pulls nothing", () => {
        expect(policyProposalOfAnswer(answerWith(null))).toBeNull();
    });

    it("an answer of an older contract (no `policy` field) proposes nothing", () => {
        const { policy: _policy, ...older } = answerWith([0.1, -0.2, 0.9]);
        void _policy;
        expect(
            policyProposalOfAnswer({
                ...older,
                contract: 6,
            } as unknown as PlaybookAnswer)
        ).toBeNull();
    });
});

describe("the remote Playbook reads the Policy (issue #13809)", () => {
    const { state, botId, moves } = rootMoves(THREE_CREATURES);
    const question = { state, seatId: botId, moves };
    const keys = moves.map(moveKey);
    const scores = moves.map((_, i) => (i === moves.length - 1 ? 2 : 0));

    function answerFor(policy: PlaybookAnswer["policy"]): PlaybookAnswer {
        return {
            contract: PLAYBOOK_CONTRACT_VERSION,
            candidates: moves.map((_, index) => ({
                index,
                support: index === 0 ? [support("a", 1)] : [],
            })),
            proposal: 0,
            confidence: 1,
            uncovered: null,
            curve: { k: 5, intercept: 30, slope: 1, candidatesSlope: 0 },
            policy,
        };
    }

    it("the proposal is the Policy's, not the likeness reading's", () => {
        const playbook = remotePlaybook({
            answered: true,
            keys,
            answer: answerFor({
                scores,
                proposal: moves.length - 1,
                curve: { ...CURVE },
            }),
            ms: 5,
        });
        const proposal = playbook.propose(question);
        expect(proposal?.index).toBe(moves.length - 1);
        expect(proposal?.policy?.likeness?.index).toBe(0);
        expect(proposal?.pull).toBeGreaterThan(0);
        expect(playbook.absence).toBeUndefined();
    });

    it("an answer with no Policy is absent (`no-policy`), even with a likeness proposal and its curve", () => {
        const playbook = remotePlaybook({
            answered: true,
            keys,
            answer: answerFor(null),
            ms: 5,
        });
        expect(playbook.propose(question)).toBeNull();
        expect(playbook.absence).toBe("no-policy");
    });

    it("an answer of an older contract is absent (`no-policy`)", () => {
        const { policy: _policy, ...older } = answerFor(null);
        void _policy;
        const playbook = remotePlaybook({
            answered: true,
            keys,
            answer: { ...older, contract: 6 } as unknown as PlaybookAnswer,
            ms: 5,
        });
        expect(playbook.propose(question)).toBeNull();
        expect(playbook.absence).toBe("no-policy");
    });
});
