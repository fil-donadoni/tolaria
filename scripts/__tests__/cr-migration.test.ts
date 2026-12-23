import { describe, it, expect } from "vitest";
import { scanCitations } from "../check-cr-citations.ts";
import {
    confirmLine,
    emptyLedger,
    initialLedger,
    ledgerReport,
    baselineSites,
    type Ledger,
} from "../lib/cr-ledger.ts";
import {
    judgementHolds,
    makeJudgement,
    movedMentions,
    parseJudgements,
    planMigration,
    ruleMap,
    serializeJudgements,
    type Judgement,
} from "../lib/cr-migration.ts";
import { rulesOf } from "../lib/cr-rules.ts";

/**
 * Carrying the ledger across a CR sync (ADR 0133 amendment, issue #14188),
 * over two fixture documents: the second inserts section 713, so old 713 and
 * 714 move down one, rewords 100.2 and drops 713.3. The prefix is interpolated
 * so that no line here is a citation of the real tree.
 */
const CR = "CR";

const doc = (lines: string[]) =>
    rulesOf(["1. Game Concepts", ...lines, "Glossary", "Credits"].join("\n"));

const OLD = doc([
    "100. General",
    "100.1. These rules apply to any game. See rule 713.1a.",
    "100.2. To play, each player needs a deck.",
    "713. Substitute Cards",
    "713.1. A substitute card is a game supplement.",
    "713.1a It has no Magic back.",
    "713.1b It is used with sleeves.",
    "713.1c It is put away with rule 714.1.",
    "713.2. Same words.",
    "713.3. A rule the next document drops.",
    "714. Saga Cards",
    "714.1. A Saga has chapters.",
    "714.2. Same words.",
]);
const NEW = doc([
    "100. General",
    "100.1. These rules apply to any game. See rule 714.1a.",
    "100.2. To play, each player needs their own deck.",
    "713. Meld Cards",
    "713.1. A meld card has half a face.",
    "714. Substitute Cards",
    "714.1. A substitute card is a game supplement.",
    "714.1a It has no Magic back.",
    "714.1b It is used with sleeves.",
    "714.1c It is put away with rule 715.1.",
    "714.2. Same words.",
    "715. Saga Cards",
    "715.1. A Saga has chapters.",
    "715.2. Same words.",
]);

const scan = (text: string, file = "convex/a.ts") => {
    const sources = [{ file, text }];
    return { sources, citations: scanCitations(sources, new Set()).citations };
};

function confirmedLedger(text: string): Ledger {
    const { citations } = scan(text);
    return confirmLine(emptyLedger(), citations, OLD, citations).ledger;
}

function plan(
    text: string,
    ledger = confirmedLedger(text),
    judgements: Judgement[] = [],
    file?: string
) {
    return planMigration({
        ...scan(text, file),
        ledger,
        oldRules: OLD,
        newRules: NEW,
        judgements,
    });
}

const judge = (id: string, verdict: Judgement["verdict"], to?: string | null) =>
    makeJudgement({
        id,
        to,
        verdict,
        reason: "read",
        oldRules: OLD,
        newRules: NEW,
    });

/** What `cr:lint` says of the migrated tree against the new document. */
function lint(text: string, ledger: Ledger, base: Ledger = ledger) {
    return ledgerReport({
        citations: scan(text).citations,
        ledger,
        rules: NEW,
        baseBaseline: baselineSites(base),
        widened: null,
    });
}

describe("ruleMap", () => {
    it("follows a rule by its text, and tells equal texts apart by their parent", () => {
        const map = ruleMap(OLD, NEW);
        expect(map.get("713.1a")).toBe("714.1a");
        expect(map.get("713.2")).toBe("714.2");
        expect(map.get("714.2")).toBe("715.2");
        expect(map.get("100.1")).toBe("100.1");
        expect(map.has("713.3")).toBe(false);
        expect(map.has("100.2")).toBe(false);
    });
});

describe("planMigration", () => {
    it("renumbers a moved citation once and keeps it confirmed", () => {
        const text = `// ${CR} 713.1a then ${CR} 714.1\n// ${CR} 714.1 alone`;
        const { rewritten, ledger, unjudged, renumbered } = plan(text);
        expect(unjudged).toEqual([]);
        expect(renumbered).toBe(3);
        expect(rewritten[0].text).toBe(
            `// ${CR} 714.1a then ${CR} 715.1\n// ${CR} 715.1 alone`
        );
        const report = lint(rewritten[0].text, ledger);
        expect(report.recorded).toBe(3);
        expect(report.unrecorded).toEqual([]);
        expect(report.drifted).toEqual([]);
        expect(report.stale).toEqual([]);
    });

    it("carries a rule whose only change is a renumbered cross-reference", () => {
        const text = `// ${CR} 100.1`;
        const { rewritten, ledger } = plan(text);
        expect(rewritten).toEqual([]);
        expect(lint(text, ledger).recorded).toBe(1);
    });

    it("rewrites the id a comment wrapped onto its next line", () => {
        const text = `/**\n * as in ${CR}\n * 713.1a, no back\n */`;
        expect(plan(text).rewritten[0].text).toBe(
            `/**\n * as in ${CR}\n * 714.1a, no back\n */`
        );
    });

    it("reports a reworded rule instead of carrying it", () => {
        const { unjudged } = plan(`// ${CR} 100.2`);
        expect(unjudged).toMatchObject([
            { id: "100.2", to: "100.2", sites: 1 },
        ]);
        expect(unjudged[0].new).toContain("their own deck");
    });

    it("keeps the confirmation of a rule judged `carry`, reopens `reconfirm`", () => {
        const text = `// ${CR} 100.2`;
        const ledger = confirmedLedger(text);
        const carried = plan(text, ledger, [judge("100.2", "carry", "100.2")]);
        expect(lint(text, carried.ledger).recorded).toBe(1);
        const opened = plan(text, ledger, [
            judge("100.2", "reconfirm", "100.2"),
        ]);
        expect(opened.unjudged).toEqual([]);
        expect(lint(text, opened.ledger).unrecorded).toHaveLength(1);
    });

    it("never turns an unchecked or already-drifted entry into a confirmed one", () => {
        const text = `// ${CR} 713.1a`;
        const baseline = initialLedger(scan(text).citations);
        expect(plan(text, baseline).ledger.entries).toMatchObject([
            { id: "714.1a", status: "baseline" },
        ]);
        const drifted = confirmedLedger(text);
        drifted.entries[0].ruleHash = "0".repeat(16);
        expect(plan(text, drifted).ledger.entries).toEqual([]);
    });

    it("does not record a site the ledger did not have", () => {
        const one = `// ${CR} 713.1a`;
        const { rewritten, ledger } = plan(
            `${one}\n${one}`,
            confirmedLedger(one)
        );
        expect(lint(rewritten[0].text, ledger).unrecorded).toMatchObject([
            { reason: "new-sites", recordedSites: 1 },
        ]);
    });

    it("moves an elided range only when every member moves with it", () => {
        const whole = plan(`// ${CR} 713.1a–c`);
        expect(whole.rewritten[0].text).toBe(`// ${CR} 714.1a–c`);
        const text = `// ${CR} 713.2–3`;
        const split = plan(text);
        expect(split.rewritten).toEqual([]);
        expect(split.ledger.entries).toEqual([]);
        expect(split.byHand).toMatchObject([{ line: 1, id: "713.2" }]);
    });

    it("does not move a slash list whose shorthand names another section", () => {
        const { rewritten, byHand } = plan(`// ${CR} 714/713`);
        expect(rewritten).toEqual([]);
        expect(byHand).toMatchObject([{ id: "714" }]);
    });

    it("stops at a bare section number behind a spaced slash, moved or not", () => {
        for (const [text, id] of [
            [`// ${CR} 714 / 713`, "714"],
            [`// ${CR} 100.1 / 714`, "100.1"],
        ]) {
            const { rewritten, ledger, byHand } = plan(text);
            expect(rewritten).toEqual([]);
            expect(ledger.entries).toEqual([]);
            expect(byHand).toMatchObject([{ id }]);
        }
        const still = plan(`// ${CR} 100.1 / 100`);
        expect(still.byHand).toEqual([]);
        expect(still.ledger.entries).toHaveLength(1);
    });

    it("lists a bare moved section on a line that names the rules, not an issue number", () => {
        const text = `// ${CR} 100.1, then 714\n// issue #714, 714 cards`;
        expect(
            movedMentions({
                ...scan(text),
                oldRules: OLD,
                newRules: NEW,
                judgements: [],
            })
        ).toMatchObject([{ line: 1, id: "714", why: "now 715" }]);
    });

    it("leaves a dropped rule's line to a reader", () => {
        const text = `// ${CR} 713.3`;
        expect(plan(text).unjudged).toMatchObject([{ id: "713.3", to: null }]);
        const judged = plan(text, undefined, [
            judge("713.3", "reconfirm", null),
        ]);
        expect(judged.rewritten).toEqual([]);
        expect(judged.ledger.entries).toEqual([]);
        expect(judged.byHand).toMatchObject([{ id: "713.3" }]);
    });

    it("reports, and does not touch, moved ids it does not own", () => {
        const text = `// ${CR} 713.1a\nconst rule = "713.1a", kept = "100.1";`;
        const mentions = movedMentions({
            ...scan(text),
            oldRules: OLD,
            newRules: NEW,
            judgements: [],
        });
        expect(mentions).toEqual([
            {
                file: "convex/a.ts",
                line: 2,
                id: "713.1a",
                why: "now 714.1a",
            },
        ]);
        expect(plan(text).rewritten[0].text).toContain(`"713.1a"`);
        const exempt = plan(`${CR} 713.1a`, emptyLedger(), [], "scripts/cr.ts");
        expect(exempt.rewritten).toEqual([]);
        expect(exempt.byHand).toMatchObject([{ id: "713.1a" }]);
    });

    it("licenses a renumbered baseline entry and nothing beside it", () => {
        const text = `// ${CR} 713.1a`;
        const { rewritten, ledger } = plan(
            text,
            initialLedger(scan(text).citations)
        );
        const after = `${rewritten[0].text}\n// ${CR} 715.1 added by the branch`;
        const smuggled = initialLedger(scan(after).citations);
        expect(lint(after, smuggled, ledger).grown).toMatchObject([
            { id: "715.1" },
        ]);
    });
});

describe("judgements", () => {
    it("binds to both texts and dies with them", () => {
        const j = judge("100.2", "carry", "100.2");
        expect(judgementHolds(j, OLD, NEW)).toBe(true);
        expect(judgementHolds(j, OLD, OLD)).toBe(false);
        expect(
            plan(`// ${CR} 100.2`, undefined, [
                { ...j, newHash: "0".repeat(16) },
            ]).unjudged
        ).toHaveLength(1);
    });

    it("refuses an unchanged rule, an unknown target, a targetless carry and no reason", () => {
        expect(() => judge("713.1a", "carry")).toThrow(/did not change/);
        expect(() => judge("100.2", "carry", "999.1")).toThrow(/new document/);
        expect(() => judge("713.3", "carry")).toThrow(/--to/);
        expect(() =>
            makeJudgement({
                id: "100.2",
                to: "100.2",
                verdict: "carry",
                reason: " ",
                oldRules: OLD,
                newRules: NEW,
            })
        ).toThrow(/--reason/);
    });

    it("round-trips, and rejects a row without a verdict", () => {
        const rows = [judge("100.2", "carry", "100.2")];
        expect(parseJudgements(serializeJudgements(rows))).toEqual(rows);
        expect(() =>
            parseJudgements(`{"judgements":[{"id":"100.2","reason":"x"}]}`)
        ).toThrow(/malformed/);
        expect(() =>
            parseJudgements(
                `{"judgements":[{"id":"100.2","verdict":"reconfirm","reason":"x"}]}`
            )
        ).toThrow(/malformed/);
    });
});
