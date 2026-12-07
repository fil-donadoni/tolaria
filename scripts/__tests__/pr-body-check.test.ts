import { describe, expect, it } from "vitest";
import { addedLinesByPath, type ConvexDiff } from "../lib/convex-io";
import { bodyCheck, type BodyCheckInput } from "../pr-body-check";

// Issue #10394: the PR body's owed lines, decided before the PR exists by the
// code `land:ready` asks them with.

const HEAD = "c60da68ac6a1b2c3d4e5f60718293a4b5c6d7e8f";

function input(over: Partial<BodyCheckInput>): BodyCheckInput {
    return {
        lane: "engine",
        prBody: "proof: none owed (a budget change)\n\nDocs: none (no doc names it)\n",
        head: HEAD,
        prChecks: {},
        uiInvalid: false,
        uiOwed: () => false,
        convexDiff: { paths: [], added: new Map() },
        ...over,
    };
}

describe("pr:body-check — the owed lines of a PR body (issue #10394)", () => {
    it("passes a complete engine-lane body", () => {
        expect(bodyCheck(input({}))).toEqual({ refusals: [], notes: [] });
    });

    it("names the proof line a code-lane body without a receipt owes — PR #10392's miss", () => {
        const { refusals } = bodyCheck(input({ prBody: "Docs: none (x)\n" }));
        expect(refusals).toHaveLength(1);
        expect(refusals[0]).toMatch(/^proof — /);
        expect(refusals[0]).toContain("proof: none owed (<reason>)");
    });

    it("owes no proof line on a docs or cards lane", () => {
        for (const lane of ["docs", "cards"] as const)
            expect(
                bodyCheck(input({ lane, prBody: "Docs: none (x)\n" })).refusals
            ).toEqual([]);
    });

    it("names the Docs line on every lane", () => {
        const { refusals } = bodyCheck(
            input({ lane: "docs", prBody: "no docs line here\n" })
        );
        expect(refusals).toEqual([
            expect.stringMatching(/^docs — .*Docs: none \(<why>\)/),
        ]);
    });

    it("names every missing line at once, pr-checks refusals included", () => {
        const { refusals } = bodyCheck(
            input({
                prBody: "",
                prChecks: {
                    scenario: "no `## Preset scenario` heading",
                    "retired-rows": null,
                },
            })
        );
        expect(refusals.map((r) => r.split(" — ")[0])).toEqual([
            "proof",
            "docs",
            "scenario",
        ]);
    });

    it("refuses a DOM diff that owes no walk and states no line", () => {
        const { refusals } = bodyCheck(
            input({ uiInvalid: true, uiOwed: () => false })
        );
        expect(refusals).toEqual([
            expect.stringMatching(
                /^ui — .*check:ui: no walk owed \(<reason>\)/
            ),
        ]);
    });

    it("lets an owed walk through with a note: the batch walks it after the PR", () => {
        const r = bodyCheck(input({ uiInvalid: true, uiOwed: () => true }));
        expect(r.refusals).toEqual([]);
        expect(r.notes).toEqual([expect.stringMatching(/ui-owed/)]);
    });

    it("never reads the walk verdict when the ui receipt check passed", () => {
        const owed = () => {
            throw new Error("read");
        };
        expect(bodyCheck(input({ uiOwed: owed })).refusals).toEqual([]);
    });
});

function diffOf(added: Record<string, string[]>): ConvexDiff {
    return {
        paths: Object.keys(added),
        added: new Map(Object.entries(added)),
    };
}

const refused = (added: Record<string, string[]>) =>
    bodyCheck(input({ convexDiff: diffOf(added) })).refusals;

const NAMES_THE_LINE = [
    expect.stringMatching(
        /^convex-io — .*`Convex I\/O: none \(<why>\)`.*docs\/agents\/convex-io\.md/
    ),
];

describe("pr:body-check — the Convex I/O line (ADR 0188, issue #11454)", () => {
    const SCHEMA = { "convex/schema.ts": ["    nickname: v.string(),"] };

    it("refuses a schema diff without the line, naming it", () => {
        expect(refused(SCHEMA)).toEqual(NAMES_THE_LINE);
    });

    it("reaches a schema diff that adds no line", () => {
        const convexDiff = { paths: ["convex/schema.ts"], added: new Map() };
        expect(bodyCheck(input({ convexDiff })).refusals).toEqual(
            NAMES_THE_LINE
        );
    });

    it("accepts a `Convex I/O: none (<why>)` line on a reaching diff", () => {
        const prBody =
            "proof: none owed (x)\nDocs: none (x)\nConvex I/O: none (a rename)\n";
        expect(
            bodyCheck(input({ prBody, convexDiff: diffOf(SCHEMA) })).refusals
        ).toEqual([]);
    });

    it("owes nothing on a pure GRE, cards or docs diff", () => {
        expect(
            refused({
                "convex/gre/state.ts": ["    pile.take(2).collect();"],
                "convex/cards/sets/lea/red.ts": ["    query(state);"],
                "docs/agents/convex-io.md": ["ctx.db.get(id)"],
            })
        ).toEqual([]);
    });

    it("reaches a server file by what it adds, convex/limited shells included", () => {
        for (const [path, line] of [
            ["convex/game.ts", "        const row = await ctx.db"],
            ["convex/users.ts", "export const me = query({"],
            ["convex/limited/archetypeCatalogue.ts", "    .collect();"],
        ])
            expect(refused({ [path]: [line] })).toEqual(NAMES_THE_LINE);
    });

    it("reaches a new useQuery( call under src/", () => {
        expect(
            refused({
                "src/hooks/useDecks.ts": ["    useQuery(api.decks.list)"],
            })
        ).toEqual(NAMES_THE_LINE);
    });

    it("ignores comments, test files and lines that touch no document", () => {
        expect(
            refused({
                "convex/game.ts": ["    // reads ctx.db once", "    n += 1;"],
                "convex/__tests__/game.test.ts": ["    await ctx.db.get(id);"],
                "src/components/A.tsx": ["    useMutation(api.game.pass);"],
            })
        ).toEqual([]);
    });

    it("reads the added lines of a -U0 diff by path", () => {
        const diff = [
            "diff --git a/convex/a.ts b/convex/a.ts",
            "--- a/convex/a.ts",
            "+++ b/convex/a.ts",
            "@@ -1 +1,2 @@",
            "-old",
            "+new",
            "+++ counter;",
            "diff --git a/src/gone.ts b/src/gone.ts",
            "--- a/src/gone.ts",
            "+++ /dev/null",
            "@@ -1 +0,0 @@",
            "-useQuery(x)",
        ].join("\n");
        expect([...addedLinesByPath(diff)]).toEqual([
            ["convex/a.ts", ["new", "++ counter;"]],
        ]);
    });
});
