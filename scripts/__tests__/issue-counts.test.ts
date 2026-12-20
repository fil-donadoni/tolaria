import { describe, expect, it } from "vitest";
import {
    countFamily,
    countLabel,
    parseQuery,
    renderFamilies,
} from "../lib/issue-counts";

const ISSUES = [
    ["area:game-bot", "bug", "ready-for-agent"],
    ["area:game-bot", "enhancement", "model:fable", "in-progress", "pr-open"],
    ["area:cards", "enhancement", "hand-tail", "ready-for-agent"],
    ["needs-triage"],
];

describe("issue counts by label family (issue #13707)", () => {
    it("derives the area rows from the labels present and counts the issues wearing none", () => {
        expect(countFamily("area", ISSUES).rows).toEqual([
            { label: "area:game-bot", count: 2 },
            { label: "area:cards", count: 1 },
            { label: "(no area)", count: 1 },
        ]);
    });

    it("counts unlabelled issues as the default model tier", () => {
        expect(countFamily("model", ISSUES).rows).toEqual([
            { label: "model:fable", count: 1 },
            { label: "(no model label: default tier)", count: 3 },
        ]);
    });

    it("keeps a fixed family's zero rows: a zero is an answer", () => {
        const rows = countFamily("status", ISSUES).rows;
        expect(rows[0]).toEqual({ label: "ready-for-agent", count: 2 });
        expect(rows).toContainEqual({ label: "wontfix", count: 0 });
        expect(rows.at(-1)).toEqual({ label: "(no status)", count: 0 });
    });

    it("an issue carrying two labels of a family counts in both rows, never in none", () => {
        const rows = countFamily("type", ISSUES).rows;
        expect(rows).toContainEqual({ label: "enhancement", count: 2 });
        expect(rows).toContainEqual({ label: "hand-tail", count: 1 });
        expect(rows.at(-1)).toEqual({ label: "(no type)", count: 1 });
    });

    it("parses a family, a bare label, a prefixed shorthand, or nothing", () => {
        expect(parseQuery("", ISSUES)).toEqual({ kind: "all" });
        expect(parseQuery("Model", ISSUES)).toEqual({
            kind: "family",
            family: "model",
        });
        expect(parseQuery("game-bot", ISSUES)).toEqual({
            kind: "label",
            label: "area:game-bot",
        });
        expect(parseQuery("fable", ISSUES)).toEqual({
            kind: "label",
            label: "model:fable",
        });
        expect(parseQuery("wontfix", ISSUES)).toEqual({
            kind: "label",
            label: "wontfix",
        });
        expect(parseQuery("nonsense", ISSUES)).toBeNull();
        expect(countLabel("area:game-bot", ISSUES)).toBe(2);
    });

    it("renders one block per family under the open total", () => {
        const out = renderFamilies([countFamily("area", ISSUES)], 4);
        expect(out.split("\n")).toEqual([
            "open issues: 4",
            "",
            "AREA",
            "  area:game-bot     2",
            "  area:cards        1",
            "  (no area)         1",
        ]);
    });
});
