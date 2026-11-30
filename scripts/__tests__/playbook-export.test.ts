// `bun run playbook:export` flags and report (ADR 0187): the entries never
// land inside the checkout, and the report names every refused Verdict.
import { describe, expect, it } from "vitest";
import {
    formatPlaybookExport,
    isInsideCheckout,
    parsePlaybookExportArgs,
} from "../lib/playbook-export";

describe("playbook:export flags", () => {
    it("reads --out and refuses anything else", () => {
        expect(parsePlaybookExportArgs([])).toEqual({});
        expect(parsePlaybookExportArgs(["--out", "/tmp/e.jsonl"])).toEqual({
            out: "/tmp/e.jsonl",
        });
        expect(() => parsePlaybookExportArgs(["--out"])).toThrow(
            /needs a value/
        );
        expect(() => parsePlaybookExportArgs(["--side", "all"])).toThrow(
            /unknown flag/
        );
    });

    it("knows a path inside the checkout from one outside it", () => {
        expect(isInsideCheckout("/repo", "data/x.jsonl", "/repo")).toBe(true);
        expect(isInsideCheckout("/repo", "/repo/convex/x", "/elsewhere")).toBe(
            true
        );
        expect(isInsideCheckout("/repo", "../x.jsonl", "/repo")).toBe(false);
        expect(isInsideCheckout("/repo", "/tmp/x.jsonl", "/repo")).toBe(false);
        expect(isInsideCheckout("/repo", "/repo-other/x", "/repo")).toBe(false);
        expect(isInsideCheckout("/repo", "..notes/x.jsonl", "/repo")).toBe(
            true
        );
    });
});

describe("playbook:export report", () => {
    it("counts both sides and names each refusal", () => {
        const text = formatPlaybookExport(
            {
                store: 10,
                exam: 2,
                playbookSide: 8,
                entries: 7,
                refusals: [
                    { verdictId: "v1-abc", refused: "no candidate agrees" },
                ],
            },
            "cafe",
            "/tmp/e.jsonl"
        );
        expect(text).toContain(
            "store Verdicts 10: exam side 2, Playbook side 8"
        );
        expect(text).toContain("entries 7, refused 1");
        expect(text).toContain("v1-abc: no candidate agrees");
    });
});
