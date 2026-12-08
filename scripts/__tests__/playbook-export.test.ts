// `bun run playbook:export` flags and report (ADR 0187): the entries never
// land inside the checkout, and the report names every refused Verdict.
import { describe, expect, it } from "vitest";
import {
    formatPlaybookExport,
    isInsideCheckout,
    parsePlaybookExportArgs,
    playbookCalibrationPathOf,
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
        expect(
            parsePlaybookExportArgs(["--rulings", "/pb/moderation"])
        ).toEqual({ rulings: "/pb/moderation" });
        expect(() => parsePlaybookExportArgs(["--rulings"])).toThrow(
            /needs a value/
        );
        expect(() => parsePlaybookExportArgs(["--side", "all"])).toThrow(
            /unknown flag/
        );
        expect(
            parsePlaybookExportArgs(["--store", "/pb/a.jsonl,/pb/b.jsonl"])
        ).toEqual({ store: ["/pb/a.jsonl", "/pb/b.jsonl"] });
        // Issue #12050 — the must tier's variant kinds, checked by the
        // engine half.
        expect(parsePlaybookExportArgs(["--variants", "none"])).toEqual({
            variants: "none",
        });
        expect(() => parsePlaybookExportArgs(["--variants"])).toThrow(
            /needs a value/
        );
    });

    // Issue #12048 — the curve is written beside the entries.
    it("writes the curve beside the entries", () => {
        expect(playbookCalibrationPathOf("/pb/e.jsonl")).toBe(
            "/pb/e.calibration.json"
        );
        expect(playbookCalibrationPathOf("/pb/e")).toBe(
            "/pb/e.calibration.json"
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

    it("says no designated record was read without --rulings", () => {
        const summary = {
            store: 0,
            exam: 0,
            playbookSide: 0,
            entries: 0,
            refusals: [],
        };
        expect(formatPlaybookExport(summary, "cafe", "/tmp/e.jsonl")).toContain(
            "designated players' records: not read (no --rulings)"
        );
    });

    it("counts the designated records by what the moderation ruled", () => {
        const text = formatPlaybookExport(
            {
                store: 0,
                exam: 0,
                playbookSide: 0,
                entries: 0,
                refusals: [],
                designated: {
                    entries: 3,
                    refusals: [{ verdictId: "pd1-x", refused: "no choice" }],
                },
            },
            "cafe",
            "/tmp/e.jsonl",
            {
                records: 12,
                exam: 2,
                unmoderated: 3,
                rejected: 3,
                admitted: 4,
                unreadable: 0,
            }
        );
        expect(text).toContain(
            "designated records 12: exam side 2, unmoderated 3, rejected 3, admitted 4"
        );
        expect(text).toContain("designated-player entries 3, refused 1");
        expect(text).toContain("pd1-x: no choice");
    });
});

describe("playbook:export curve (issue #12048)", () => {
    it("prints the curve, its counts and its bands", () => {
        const text = formatPlaybookExport(
            {
                store: 0,
                exam: 0,
                playbookSide: 0,
                entries: 0,
                refusals: [],
                calibration: {
                    path: "/pb/e.calibration.json",
                    storeEntries: 100,
                    units: 40,
                    answered: 98,
                    right: 50,
                    intercept: 1.5,
                    slope: 0.25,
                    candidatesSlope: -0.8,
                    bands: [
                        {
                            from: 0.001,
                            to: 0.01,
                            proposals: 49,
                            right: 20,
                            meanFitted: 0.4,
                            meanPull: 0.05,
                        },
                    ],
                },
            },
            "cafe",
            "/pb/e.jsonl"
        );
        expect(text).toContain(
            "curve over 100 store entries (40 units left out whole: a game, or a must position with its variants): answered 98, right 50"
        );
        expect(text).toContain(
            "p = σ(1.500 + 0.250·ln(confidence) + -0.800·ln(candidates))"
        );
        expect(text).toContain(
            "confidence 0.00100–0.0100: 20/49 right, fitted 40.0%, pull 5.0%"
        );
    });
});

describe("playbook:export must tier (issue #12050)", () => {
    it("counts the must positions, the entries, the refusals and the variants", () => {
        const text = formatPlaybookExport(
            {
                store: 0,
                exam: 0,
                playbookSide: 0,
                entries: 0,
                refusals: [],
                must: {
                    positions: 10,
                    heldOut: 2,
                    storeSide: 8,
                    entries: 7,
                    refusals: [
                        {
                            verdictId: "registry:x",
                            refused:
                                "the registry Verdict is refused (predicate): p",
                        },
                    ],
                    variants: {
                        generated: 21,
                        admitted: 15,
                        droppedByBrain: 4,
                        droppedByLowering: 2,
                    },
                },
            },
            "cafe",
            "/pb/e.jsonl"
        );
        expect(text).toContain("must positions 10: held out 2, store side 8");
        expect(text).toContain("must-tier entries 7, refused 1");
        expect(text).toContain(
            "registry:x: the registry Verdict is refused (predicate): p"
        );
        expect(text).toContain(
            "variants 21: admitted 15, dropped 6 (4 the Brain does not answer, 2 that do not lower)"
        );
    });
});
