import { describe, expect, it } from "vitest";
import {
    CONFORM_MARKER,
    conformIssue,
    linkCardNames,
    offlineCardLinker,
    readableTargetFiles,
    renderComment,
    type ConformIssue,
} from "../lib/issue-conform";
import { withCardLinks } from "../lib/gap-issues";
import { declaresTargetFiles } from "../lib/queue-lint";

const BOLT = '[Lightning Bolt](https://scryfall.com/card/b "{R} · Instant")';
const ANGEL =
    '[Serra Angel](https://scryfall.com/card/s "{3}{W}{W} · Creature")';
const LINKS = new Map([
    ["Lightning Bolt", BOLT],
    ["Serra Angel", ANGEL],
]);
const NAMES = ["Lightning Bolt", "Serra Angel", "Island"];

const READY_BODY = "## Problem\n\nx\n\n## Target files\n\n- `src/a.ts`\n";
const issue = (over: Partial<ConformIssue> = {}): ConformIssue => ({
    number: 7,
    body: READY_BODY,
    labels: ["enhancement", "area:ui-ux", "ready-for-agent"],
    ...over,
});
const plan = (i: ConformIssue) =>
    conformIssue(i, { cardNames: NAMES, cardLinks: LINKS });

describe("issue conformance (issue #13719)", () => {
    it("links every bare card name in prose, inline code included, and leaves the rest alone", () => {
        const body = [
            "Cast Lightning Bolt, then `Serra Angel` attacks; Lightning Bolt's damage.",
            `Already linked: ${BOLT}.`,
            "```",
            "Lightning Bolt in a log",
            "```",
            '`withCard("Serra Angel")` stays code.',
            "## Cards",
            "- Lightning Bolt",
        ].join("\n");
        expect(linkCardNames(body, NAMES, LINKS).split("\n")).toEqual([
            `Cast ${BOLT}, then ${ANGEL} attacks; ${BOLT}'s damage.`,
            `Already linked: ${BOLT}.`,
            "```",
            "Lightning Bolt in a log",
            "```",
            '`withCard("Serra Angel")` stays code.',
            "## Cards",
            "- Lightning Bolt",
        ]);
    });

    it("never links the tail of a longer `The Title, Name` card the index lacks (issue #13719)", () => {
        const jace = new Map([["Jace Beleren", "[Jace Beleren](u)"]]);
        const body = "Run The Theorist, Jace Beleren today; Jace Beleren too.";
        expect(linkCardNames(body, ["Jace Beleren"], jace)).toBe(
            "Run The Theorist, Jace Beleren today; [Jace Beleren](u) too."
        );
        // A list of cards is not an epithet: each item is still linked.
        expect(
            linkCardNames("Held: Lightning Bolt, Serra Angel.", NAMES, LINKS)
        ).toBe(`Held: ${BOLT}, ${ANGEL}.`);
    });

    it("never rewrites inside an HTML comment or a marker-delimited block another script regenerates (issue #13719)", () => {
        const body = [
            '<!-- tolaria-health-family {"title":"a shield eating a Lightning Bolt"} -->',
            "<!-- gaps:sync adopted-gaps (ADR 0146): regenerated every run -->",
            "| Serra Angel | grammar |",
            "<!-- /gaps:sync adopted-gaps -->",
            "<!--",
            "Lightning Bolt in a multi-line comment",
            "-->",
            "Prose: Lightning Bolt. Ref link: [Serra Angel][1].",
        ].join("\n");
        const out = linkCardNames(body, NAMES, LINKS).split("\n");
        expect(out.slice(0, 7)).toEqual(body.split("\n").slice(0, 7));
        expect(out[7]).toBe(`Prose: ${BOLT}. Ref link: [Serra Angel][1].`);
    });

    it("a name with no resolved link stays bare: never a guessed URL", () => {
        expect(linkCardNames("Cast Lightning Bolt.", NAMES, new Map())).toBe(
            "Cast Lightning Bolt."
        );
    });

    it("rewrites a plain `Target files:` line into the section the planner reads", () => {
        const under = readableTargetFiles(
            "Intro\n\nTarget files:\nsrc/a.ts\nsrc/b.ts\n\n## Band\n\nP2 — x\n"
        );
        expect(under).toBe(
            "Intro\n\n## Target files\n\nsrc/a.ts\nsrc/b.ts\n\n## Band\n\nP2 — x\n"
        );
        expect(declaresTargetFiles(under!)).toBe(true);
        const inline = readableTargetFiles(
            "Target files: `src/a.ts`, convex/b/**\n"
        );
        expect(inline).toBe(
            "## Target files\n\n- `src/a.ts`\n- `convex/b/**`\n"
        );
        // Inline paths followed at once by more list lines: a blank line ends
        // the section, so those lines are not read as target files.
        expect(
            readableTargetFiles("Target files: src/a.ts\n- [ ] it works\n")
        ).toBe("## Target files\n\n- `src/a.ts`\n\n- [ ] it works\n");
        expect(readableTargetFiles(READY_BODY)).toBeNull();
        expect(readableTargetFiles("Target files: see the PR\n")).toBeNull();
    });

    it("a conforming issue owes nothing and changes nothing", () => {
        expect(plan(issue())).toEqual({
            body: null,
            fixed: [],
            owed: [],
            addLabels: [],
            removeLabels: [],
        });
    });

    it("a queued issue with no radius leaves the queue for triage", () => {
        const p = plan(issue({ body: "## Problem\n\nx\n" }));
        expect(p.addLabels).toEqual(["needs-triage"]);
        expect(p.removeLabels).toEqual(["ready-for-agent"]);
        expect(p.owed.join("\n")).toMatch(/Target files/);
    });

    it("a health-red repair with no radius stays queued: the planner runs it solo (issue #13719)", () => {
        const p = plan(
            issue({
                body: "x",
                labels: [
                    "bug",
                    "area:workflow",
                    "ready-for-agent",
                    "health-red",
                ],
            })
        );
        expect(p.removeLabels).toEqual([]);
        expect(p.addLabels).toEqual([]);
        expect(p.owed.join("\n")).toMatch(/Target files/);
    });

    it("more than one area is owed as exactly one", () => {
        const p = plan(
            issue({
                labels: ["bug", "area:ui-ux", "area:cards", "ready-for-agent"],
            })
        );
        expect(p.owed.join("\n")).toMatch(/exactly one `area:\*`/);
    });

    it("a claimed issue with no radius keeps its labels: only the comment owes it", () => {
        const p = plan(
            issue({
                body: "x",
                labels: [
                    "bug",
                    "area:workflow",
                    "ready-for-agent",
                    "in-progress",
                ],
            })
        );
        expect(p.addLabels).toEqual([]);
        expect(p.removeLabels).toEqual([]);
        expect(p.owed.join("\n")).toMatch(/Target files/);
    });

    it("an unqueued issue owes no radius; a missing area or type sends it to triage", () => {
        const p = plan(issue({ body: "x", labels: [] }));
        expect(p.owed.join("\n")).not.toMatch(/Target files/);
        expect(p.owed.join("\n")).toMatch(/area:\*/);
        expect(p.owed.join("\n")).toMatch(/type/);
        expect(p.addLabels).toEqual(["needs-triage"]);
        // Already in triage: nothing to add; the area is still owed, the type
        // is not — `needs-triage` is itself "a human must type this".
        const triaged = plan(issue({ body: "x", labels: ["needs-triage"] }));
        expect(triaged.addLabels).toEqual([]);
        expect(triaged.owed.join("\n")).toMatch(/area:\*/);
        expect(triaged.owed.join("\n")).not.toMatch(/type/);
    });

    it("a rewrite that makes the radius readable keeps the issue queued", () => {
        const p = plan(
            issue({ body: "Cast Lightning Bolt.\n\nTarget files:\nsrc/a.ts\n" })
        );
        expect(p.body).toBe(`Cast ${BOLT}.\n\n## Target files\n\nsrc/a.ts\n`);
        expect(p.fixed).toHaveLength(2);
        expect(p.owed).toEqual([]);
        expect(p.removeLabels).toEqual([]);
        // Idempotent: the rewritten issue plans nothing.
        expect(plan(issue({ body: p.body! }))).toMatchObject({
            body: null,
            fixed: [],
        });
    });

    it("the comment carries its marker and only what is owed — the same text run after run; none when nothing is", () => {
        const owed = renderComment({ owed: ["add y"] });
        expect(owed).toContain(CONFORM_MARKER);
        expect(owed).toMatch(/add y/);
        expect(renderComment({ owed: [] })).toBeNull();
    });
});

/**
 * `gaps:sync` compares each gap issue's whole body with its own rendering and
 * restores it on any difference. A body this job would still rewrite is
 * therefore rewritten and restored forever.
 */
describe("gaps:sync and issue:conform agree on a gap issue's body", () => {
    const link = offlineCardLinker(NAMES, (n) => LINKS.get(n) ?? null);
    const bare = [
        "Cards held (2): Lightning Bolt, Serra Angel",
        "",
        "## Unlocks",
        "",
        "- hand-tail: Serra Angel",
    ].join("\n");
    const [filing] = withCardLinks(
        [{ kind: "hand-tail", key: "k", body: () => bare } as never],
        link
    );
    const body = filing!.body(1);

    it("renders the prose names linked, so conform has nothing to rewrite", () => {
        expect(body).toContain(`${LINKS.get("Lightning Bolt")}, `);
        expect(plan({ number: 1, body, labels: [] }).body).toBeNull();
    });

    it("leaves a `## Unlocks` key bare: `gaps:sync` reads it back", () => {
        expect(body).toContain("- hand-tail: Serra Angel");
    });
});
