// The owner's reading file for Synthetic Verdicts (issue #11779): positions
// read back from the markdown, rulings written in beside them, the rest of
// the text kept, and a file ruled in part resuming where it stopped.
import { describe, expect, it } from "vitest";
import {
    candidateIndexOf,
    parseReviewFile,
    reviewFileWithRulings,
    reviewPositionBlock,
    type ReviewPosition,
} from "../playbookReviewFile";

function position(id: string): ReviewPosition {
    return {
        positionId: id,
        decisionClass: "land-drop",
        pool: "classic",
        deck: "white-weenie",
        plan: "aggro",
        opponentDeck: "mono-black",
        spec: { cards: [{ name: "Plains", owner: "me", zone: "hand" }] },
        seat: "me",
        candidates: [
            { label: "pass", verdictIndexes: [0] },
            { label: "play Plains", verdictIndexes: [1, 2] },
        ],
        model: {
            verdictIndexes: [1, 2],
            reasoning: "Develop the mana.",
            factors: ["mana"],
            textsRead: ["guidelines/land-drop"],
        },
        botPickIndex: 0,
    };
}

const FILE = [
    "# 2 Synthetic Verdicts to read",
    "",
    "## 1. aggro",
    "prose kept as is",
    reviewPositionBlock(position("g#1")),
    "",
    "## 2. aggro",
    reviewPositionBlock(position("g#2")),
    "",
].join("\n");

describe("the Playbook owner-sample file (issue #11779)", () => {
    it("reads every position block in order, with no ruling yet", () => {
        const file = parseReviewFile(FILE);
        expect(file.positions.map((p) => p.positionId)).toEqual(["g#1", "g#2"]);
        expect(file.positions[0]).toEqual(position("g#1"));
        expect(file.rulings.size).toBe(0);
    });

    it("carries a position's setup steps through parser and writer (issue #13988)", () => {
        const setup: ReviewPosition["setup"] = [
            { kind: "declare-attackers", cards: ["Grizzly Bears"] },
            {
                kind: "declare-blockers",
                blocks: [{ blocker: "Scaled Wurm", attacker: "Grizzly Bears" }],
            },
        ];
        const text = [
            reviewPositionBlock({ ...position("g#1"), setup }),
            reviewPositionBlock(position("g#2")),
        ].join("\n");
        const ruled = reviewFileWithRulings(
            text,
            new Map([["g#1", { positionId: "g#1", ruling: "model" }]])
        );
        const { positions, rulings } = parseReviewFile(ruled);
        expect(positions[0].setup).toEqual(setup);
        expect(positions[1]).not.toHaveProperty("setup");
        expect(rulings.get("g#1")?.ruling).toBe("model");
        expect(reviewFileWithRulings(ruled, new Map())).toBe(text);
    });

    it("refuses setup steps that are not a list of steps (issue #13988)", () => {
        const withSetup = (setup: unknown) =>
            "```playbook-position\n" +
            JSON.stringify({ ...position("x"), setup }) +
            "\n```";
        for (const bad of [null, "cast", { kind: "cast" }, ["cast"], [{}]]) {
            expect(() => parseReviewFile(withSetup(bad))).toThrow(/setup/);
        }
        expect(parseReviewFile(withSetup([])).positions[0].setup).toEqual([]);
    });

    it("writes rulings beside their positions and reads them back", () => {
        const ruled = reviewFileWithRulings(
            FILE,
            new Map([
                [
                    "g#2",
                    {
                        positionId: "g#2",
                        ruling: "other",
                        ownerIndexes: [0],
                        note: "hold it",
                    },
                ],
            ])
        );
        expect(ruled).toContain("prose kept as is");
        expect(ruled.indexOf("playbook-ruling")).toBeGreaterThan(
            ruled.indexOf('"positionId":"g#2"')
        );
        const back = parseReviewFile(ruled);
        expect(back.rulings.get("g#2")).toEqual({
            positionId: "g#2",
            ruling: "other",
            ownerIndexes: [0],
            note: "hold it",
        });
        // Ruled again: the old ruling block is replaced, never duplicated.
        const again = reviewFileWithRulings(
            ruled,
            new Map([
                ["g#1", { positionId: "g#1", ruling: "model" }],
                [
                    "g#2",
                    { positionId: "g#2", ruling: "both", ownerIndexes: [0] },
                ],
            ])
        );
        expect(again.match(/```playbook-ruling/g)).toHaveLength(2);
        expect(parseReviewFile(again).rulings.get("g#2")?.ruling).toBe("both");
        // No rulings: the original text, byte for byte.
        expect(reviewFileWithRulings(FILE, new Map())).toBe(FILE);
    });

    it("refuses a file with no position, a malformed block or a stray ruling", () => {
        expect(() => parseReviewFile("# nothing here")).toThrow(
            /no playbook-position/
        );
        expect(() =>
            parseReviewFile("```playbook-position\n{not json\n```")
        ).toThrow(/not JSON/);
        expect(() =>
            parseReviewFile(
                "```playbook-position\n" +
                    JSON.stringify({ ...position("x"), candidates: [] }) +
                    "\n```"
            )
        ).toThrow(/candidates/);
        expect(() =>
            parseReviewFile(
                FILE +
                    '\n```playbook-ruling\n{"positionId":"nope","ruling":"model"}\n```'
            )
        ).toThrow(/names no position/);
        expect(() =>
            parseReviewFile(
                FILE +
                    '\n```playbook-ruling\n{"positionId":"g#1","ruling":"other"}\n```'
            )
        ).toThrow(/names no candidate/);
        expect(() =>
            parseReviewFile(
                FILE +
                    '\n```playbook-ruling\n{"positionId":"g#1","ruling":"both","ownerIndexes":[9]}\n```'
            )
        ).toThrow(/names no candidate/);
    });

    it("reads a file saved with Windows line endings", () => {
        const crlf = FILE.replace(/\n/g, "\r\n");
        expect(parseReviewFile(crlf).positions).toHaveLength(2);
    });

    it("finds the candidate row a move's indexes fall in", () => {
        const { candidates } = position("g");
        expect(candidateIndexOf(candidates, [2])).toBe(1);
        expect(candidateIndexOf(candidates, [0])).toBe(0);
        expect(candidateIndexOf(candidates, [9])).toBe(-1);
    });
});
