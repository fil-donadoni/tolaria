import { describe, expect, it } from "vitest";
import { addedLinesByPath, type ConvexDiff } from "../lib/convex-io";
import { bodyCheck, type BodyCheckInput } from "../pr-body-check";
import { LAND_CHECK_NAMES } from "../pr-checks";

// Issue #10394: the PR body's owed lines, decided before the PR exists by the
// code `land:ready` asks them with.

function input(over: Partial<BodyCheckInput>): BodyCheckInput {
    return {
        lane: "engine",
        prBody: "Docs: none (no doc names it)\n",
        prChecks: {},
        convexDiff: { paths: [], added: new Map() },
        addedStateKeys: [],
        ...over,
    };
}

describe("pr:body-check — the owed lines of a PR body (issue #10394)", () => {
    it("passes a short engine-lane body: no proof receipt, no check:ui line, no preset scenario (ADR 0191 §5)", () => {
        expect(bodyCheck(input({}))).toEqual({ refusals: [], notes: [] });
    });

    it("passes a skin-lane (src/**) body with no check:ui line: no PR owes a walk (ADR 0191 §6, issue #12435)", () => {
        expect(bodyCheck(input({ lane: "skin" }))).toEqual({
            refusals: [],
            notes: [],
        });
        expect(LAND_CHECK_NAMES).not.toContain("ui-receipt");
    });

    it("names the Docs line on every lane", () => {
        const { refusals } = bodyCheck(
            input({ lane: "docs", prBody: "no docs line here\n" })
        );
        expect(refusals).toEqual([
            expect.stringMatching(/^docs — .*Docs: none \(<why>\)/),
        ]);
    });

    it("names every missing line at once, the review line and the pr-checks refusals included", () => {
        const { refusals } = bodyCheck(
            input({
                prBody: "",
                reviewRefusal: "no `review:` line",
                prChecks: {
                    "draft-audit": "no `draft:audit:` line",
                    "retired-rows": null,
                    // retired at the cut: never read, whatever it says
                    scenario: "no `## Preset scenario` heading",
                },
            })
        );
        expect(refusals.map((r) => r.split(" — ")[0])).toEqual([
            "docs",
            "review",
            "draft-audit",
        ]);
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

describe("pr:body-check — the Lowering line (ADR 0189, issue #12485)", () => {
    const addedStateKeys = ["CARD_STATE_DISPOSITIONS.shieldedBy"];

    it("refuses a diff that adds a state field and does not say how it lowers", () => {
        const { refusals } = bodyCheck(input({ addedStateKeys }));
        expect(refusals).toEqual([
            expect.stringMatching(
                /^lowering — .*CARD_STATE_DISPOSITIONS\.shieldedBy.*`Lowering: /
            ),
        ]);
    });

    it("accepts the line, and asks nothing of a diff that adds no field", () => {
        const prBody =
            "Docs: none (x)\nLowering: shieldedBy — card.zoneChange.shieldedBy\n";
        expect(bodyCheck(input({ prBody, addedStateKeys })).refusals).toEqual(
            []
        );
        expect(bodyCheck(input({})).refusals).toEqual([]);
    });
});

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
