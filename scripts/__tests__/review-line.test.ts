// Issue #12430 (ADR 0191 §5): the review line parser, the hand-off refusal and
// the counting.
import { describe, expect, it } from "vitest";
import {
    countReviewLines,
    isDocsOnly,
    owesReviewLine,
    parseReviewLine,
    reviewLineRefusal,
} from "../lib/review-line";

const GOOD = "review: high · opus · blocking 1 · minor 3";

describe("parseReviewLine", () => {
    it("reads a well-formed line out of a body", () => {
        expect(parseReviewLine(`Closes #1\n\n${GOOD}\nDocs: none (x)`)).toEqual(
            {
                kind: "ok",
                line: { level: "high", model: "opus", blocking: 1, minor: 3 },
            }
        );
    });

    it("names the missing field", () => {
        const r = parseReviewLine("review: high · opus · blocking 1");
        expect(r).toEqual({
            kind: "malformed",
            reason: "field missing (minor M)",
        });
    });

    it("refuses an unknown level and a non-numeric count", () => {
        expect(
            parseReviewLine("review: hard · opus · blocking 0 · minor 0")
        ).toMatchObject({ kind: "malformed" });
        expect(
            parseReviewLine("review: low · opus · blocking x · minor 0")
        ).toMatchObject({ kind: "malformed" });
    });

    it("a body with no line is missing", () => {
        expect(parseReviewLine("Closes #1")).toEqual({ kind: "missing" });
    });
});

describe("reviewLineRefusal", () => {
    it("refuses a code PR without the line, naming the shape", () => {
        expect(reviewLineRefusal("Closes #1", true)).toMatch(
            /no `review:` line.*review: <level> · <model> · blocking N · minor M/
        );
    });

    it("refuses a code PR with a malformed line, naming the field", () => {
        expect(
            reviewLineRefusal("review: high · opus · minor 1", true)
        ).toMatch(/malformed — field missing/);
    });

    it("passes a code PR with the line", () => {
        expect(reviewLineRefusal(GOOD, true)).toBeNull();
    });

    it("a docs-only PR owes none", () => {
        expect(isDocsOnly(["docs/guides/a.md"])).toBe(true);
        expect(isDocsOnly(["docs/guides/a.md", "scripts/x.ts"])).toBe(false);
        expect(isDocsOnly([])).toBe(false);
        expect(reviewLineRefusal("Closes #1", false)).toBeNull();
    });

    it("a generated data-only PR owes none, a code PR does", () => {
        expect(owesReviewLine(["data/bot-test-costs.json"])).toBe(false);
        expect(owesReviewLine(["data/x.json", "docs/a.md"])).toBe(false);
        expect(owesReviewLine(["data/x.json", "scripts/x.ts"])).toBe(true);
        expect(owesReviewLine([])).toBe(true);
    });
});

describe("countReviewLines", () => {
    it("totals by level and model and counts the lines it cannot read", () => {
        const t = countReviewLines([
            GOOD,
            "review: high · sonnet · blocking 0 · minor 2",
            "review: low · opus · blocking 2 · minor 0",
            "no line",
            "review: high · opus · minor 1",
        ]);
        expect(t.counted).toBe(3);
        expect(t.uncounted).toBe(2);
        expect(t.byLevel.high).toEqual({ prs: 2, blocking: 1, minor: 5 });
        expect(t.byModel.opus).toEqual({ prs: 2, blocking: 3, minor: 3 });
    });
});
