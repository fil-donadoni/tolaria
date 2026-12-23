// The proposal restricted to some Decision Classes (issue #13712): the class
// is the proposed move's, a proposal outside the list is no proposal, and what
// the Playbook says beside it is untouched.

import { describe, expect, it } from "vitest";
import type { Move } from "../../../moves";
import type { Playbook, PlaybookQuestion } from "../consult";
import { decisionClassesOfText, playbookInClasses } from "../classGate";

const MOVES = [
    { kind: "pass" },
    { kind: "cast-spell" },
    { kind: "play-land" },
] as unknown as Move[];
const QUESTION = { moves: MOVES } as unknown as PlaybookQuestion;

/** Proposes the candidate at `index`; `null` names a hole of the store. */
function proposing(index: number | null): Playbook {
    let uncovered: readonly string[] | undefined;
    return {
        kind: "in-memory",
        get uncovered() {
            return uncovered;
        },
        propose: () => {
            uncovered = index === null ? ["may-pay"] : undefined;
            return index === null
                ? null
                : {
                      index,
                      nearestDistance: 0,
                      support: [],
                      confidence: 1,
                      candidateCount: MOVES.length,
                      pull: 1,
                  };
        },
    };
}

describe("a proposal restricted to Decision Classes (issue #13712)", () => {
    it("keeps a proposal whose move is in a listed class, and drops the rest", () => {
        const picks = [0, 1, 2].map(
            (i) =>
                playbookInClasses(proposing(i), ["pass", "land-drop"]).propose(
                    QUESTION
                )?.index ?? null
        );
        expect(picks).toEqual([0, null, 2]);
    });

    it("still names the hole the Playbook answered with", () => {
        const gated = playbookInClasses(proposing(null), ["pass"]);
        expect(gated.propose(QUESTION)).toBeNull();
        expect(gated.uncovered).toEqual(["may-pay"]);
        expect(gated.kind).toBe("in-memory");
    });

    it("reads a comma list, and refuses an unknown or empty one", () => {
        expect(decisionClassesOfText("pass,declare-attackers")).toEqual([
            "pass",
            "declare-attackers",
        ]);
        expect(() => decisionClassesOfText("pass,attack")).toThrow(/attack/);
        expect(() => decisionClassesOfText("")).toThrow(/names no/);
    });
});
