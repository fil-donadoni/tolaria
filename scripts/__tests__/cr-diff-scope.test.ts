/**
 * `cr:lint --mine` (issue #13680): the findings of the branch's tree that the
 * merge-base's does not have — what `land:ready` refuses on.
 */
import { describe, expect, it } from "vitest";
import { introducedFindings, type CrFindings } from "../lib/cr-diff-scope";
import type { LedgerEntry, OpenCitation } from "../lib/cr-ledger";

const open = (file: string, sites = 1): OpenCitation => ({
    id: "103.5",
    line: `opening hand in ${file}`,
    sites: Array.from({ length: sites }, (_, i) => ({ file, line: i + 1 })),
    reason: "unrecorded",
    printed: "103.5. …",
});
const entry = (line: string): LedgerEntry => ({
    id: "103.5",
    line,
    sites: 1,
    status: "confirmed",
    ruleHash: "x",
});
const none = (): CrFindings => ({
    unresolved: new Map(),
    keyword: [],
    lifePayment: [],
    subrule: [],
    ledger: {
        unrecorded: [],
        drifted: [],
        grown: [],
        stale: [],
        recorded: 0,
        baselineChecked: true,
        widened: 0,
    },
});

describe("introducedFindings", () => {
    it("drops an open citation the base already has, keeps a new one", () => {
        const head = none();
        const base = none();
        base.ledger.unrecorded = [open("theirs")];
        head.ledger.unrecorded = [open("theirs"), open("mine")];
        expect(introducedFindings(head, base).ledger.unrecorded).toEqual([
            open("mine"),
        ]);
    });

    it("keeps an inherited citation the branch adds a site to", () => {
        const head = none();
        const base = none();
        base.ledger.drifted = [open("a")];
        head.ledger.drifted = [open("a", 2)];
        expect(introducedFindings(head, base).ledger.drifted).toEqual([
            open("a", 2),
        ]);
    });

    it("counts unresolvable ids per file, not per line number", () => {
        const head = none();
        const base = none();
        base.unresolved = new Map([["999.9", [{ file: "a", line: 1 }]]]);
        head.unresolved = new Map([
            [
                "999.9",
                [
                    { file: "a", line: 7 },
                    { file: "b", line: 2 },
                ],
            ],
        ]);
        expect([...introducedFindings(head, base).unresolved]).toEqual([
            ["999.9", [{ file: "b", line: 2 }]],
        ]);
    });

    it.each(["keyword", "lifePayment", "subrule"] as const)(
        "drops an inherited %s hit and keeps a second copy of it",
        (scan) => {
            const hit = { file: "a", text: "wrong line" };
            const head = none();
            const base = none();
            base[scan] = [hit];
            head[scan] = [hit, hit];
            expect(introducedFindings(head, base)[scan]).toEqual([hit]);
        }
    );

    it("drops an inherited stale entry, keeps one the branch stranded", () => {
        const head = none();
        const base = none();
        base.ledger.stale = [entry("inherited")];
        head.ledger.stale = [entry("inherited"), entry("stranded")];
        expect(introducedFindings(head, base).ledger.stale).toEqual([
            entry("stranded"),
        ]);
    });
});
