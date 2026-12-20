/**
 * `cr:lint --mine` (issue #13680): the findings of a full `cr:lint` run that
 * THIS branch introduces — what `land:ready` refuses on. A finding the base
 * already carries belongs to Scheduled Health, never to an innocent PR.
 */
import { describe, expect, it } from "vitest";
import { scopeToDiff, type CrFindings } from "../lib/cr-diff-scope";
import { entryKey, type LedgerEntry } from "../lib/cr-ledger";

const open = (file: string) => ({
    id: "103.5",
    line: "// rule 103.5 opening hand",
    sites: [{ file, line: 1 }],
    reason: "unrecorded" as const,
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
const diff = (over: Partial<Parameters<typeof scopeToDiff>[1]> = {}) => ({
    changed: new Set(["src/mine.ts"]),
    removedLines: [] as string[],
    baseKeys: new Set<string>(),
    ...over,
});

describe("scopeToDiff", () => {
    it("keeps an unledgered citation in a file the branch changed", () => {
        const all = none();
        all.ledger.unrecorded = [open("src/mine.ts"), open("src/theirs.ts")];
        const mine = scopeToDiff(all, diff());
        expect(mine.ledger.unrecorded.map((c) => c.sites[0].file)).toEqual([
            "src/mine.ts",
        ]);
    });

    it("keeps an unresolvable id and a wrong-keyword hit only in changed files", () => {
        const all = none();
        all.unresolved = new Map([
            ["999.9", [{ file: "src/mine.ts", line: 1 }]],
            ["998.8", [{ file: "src/theirs.ts", line: 1 }]],
        ]);
        all.keyword = [{ file: "src/theirs.ts" }, { file: "src/mine.ts" }];
        const mine = scopeToDiff(all, diff());
        expect([...mine.unresolved.keys()]).toEqual(["999.9"]);
        expect(mine.keyword).toEqual([{ file: "src/mine.ts" }]);
    });

    it("keeps a stale entry the branch added (confirmed, then reformatted)", () => {
        const all = none();
        all.ledger.stale = [entry("// rule 103.5 before prettier")];
        expect(scopeToDiff(all, diff()).ledger.stale).toHaveLength(1);
    });

    it("keeps a stale base entry whose citation line the branch removed", () => {
        const e = entry("// rule 103.5 old wording");
        const all = none();
        all.ledger.stale = [e];
        const mine = scopeToDiff(
            all,
            diff({
                baseKeys: new Set([entryKey(e.id, e.line)]),
                removedLines: ["    // rule 103.5 old wording"],
            })
        );
        expect(mine.ledger.stale).toEqual([e]);
    });

    it("drops a stale entry the base already carries and the branch never touched", () => {
        const e = entry("// rule 103.5 someone else's");
        const all = none();
        all.ledger.stale = [e];
        const mine = scopeToDiff(
            all,
            diff({ baseKeys: new Set([entryKey(e.id, e.line)]) })
        );
        expect(mine.ledger.stale).toEqual([]);
    });
});
