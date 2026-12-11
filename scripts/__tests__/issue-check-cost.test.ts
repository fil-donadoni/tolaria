// Issue check cost (issue #12059, ADR 0156 Amendment X).
import { describe, expect, it } from "vitest";
import { classifyPath } from "../check-lane";
import { normalizePath } from "../lib/queue-plan";
import {
    issueCheckCost,
    labelCheckCost,
    pathCheckCost,
} from "../lib/issue-check-cost";

const cost = (targetFiles: string[] | null, labels: string[] = []) =>
    issueCheckCost({ targetFiles, labels });

describe("issueCheckCost by Target files", () => {
    it("docs → 1", () => {
        expect(cost(["docs/guides/x.md"]).weight).toBe(1);
    });
    it("cards → 1", () => {
        expect(cost(["convex/cards/sets/foo/bar.ts"]).weight).toBe(1);
    });
    it("engine → 2", () => {
        expect(cost(["scripts/lib/queue-plan.ts"]).weight).toBe(2);
    });
    it("skin leaf without layout → 2", () => {
        expect(cost(["src/lib/format-mana.ts"]).weight).toBe(2);
    });
    it("skin reaching layout → 3", () => {
        const r = cost(["src/components/ui/button.tsx"]);
        expect(r.weight).toBe(3);
        expect(r.why).toContain("src/components/ui/button.tsx");
    });
    it("a wildcard under src → 3", () => {
        expect(cost(["src/lib/**"]).weight).toBe(3);
    });
    it("a Bot glob → 3", () => {
        expect(cost(["convex/gre/search.ts"]).weight).toBe(3);
        expect(cost(["convex/gre/ai/**"]).weight).toBe(3);
    });
    it("full → 3", () => {
        expect(
            cost(["package.json", "bun.lock"]).weight
        ).toBeGreaterThanOrEqual(2);
        expect(cost(["some-unknown-dir/x.ts"]).weight).toBe(3);
    });
    it("mixed docs + src/** layout issue → 3, why names the glob", () => {
        const r = cost(["docs/guides/x.md", "src/**"]);
        expect(r.weight).toBe(3);
        expect(r.why).toContain("src/**");
    });
    it("the heaviest file wins", () => {
        expect(cost(["docs/a.md", "scripts/x.ts"]).weight).toBe(2);
    });
});

describe("issueCheckCost by label", () => {
    it.each([
        ["area:docs", 1],
        ["area:ui-ux", 3],
        ["area:game-bot", 3],
        ["area:limited-bot", 3],
        ["area:workflow", 2],
    ] as const)("no Target files, %s → %i", (label, weight) => {
        expect(cost(null, [label]).weight).toBe(weight);
        expect(cost([], [label]).weight).toBe(weight);
        expect(cost(null, [label]).why).toBe(label);
    });
    it("no area label → 2", () => {
        expect(labelCheckCost([]).weight).toBe(2);
    });
    it("Target files beat the label", () => {
        expect(cost(["docs/a.md"], ["area:ui-ux"]).weight).toBe(1);
    });
});

describe("the classifier is imported, not re-implemented", () => {
    const perLane = {
        docs: ["docs/guides/x.md", 1],
        cards: ["convex/cards/sets/foo/bar.ts", 1],
        engine: ["scripts/lib/queue-plan.ts", 2],
        full: ["some-unknown-dir/x.ts", 3],
    } as const;
    it.each(Object.entries(perLane))(
        "%s glob maps the same both ways",
        (lane, [glob, weight]) => {
            expect(classifyPath(glob as string)).toBe(lane);
            expect(pathCheckCost(glob as string).weight).toBe(weight);
        }
    );
    it("skin glob maps the same both ways", () => {
        expect(classifyPath("src/**")).toBe("skin");
        expect(pathCheckCost("src/**").weight).toBe(3);
    });
});

describe("normalised Target files, as queue:plan hands them over", () => {
    const viaPlanner = (raw: string) =>
        pathCheckCost(normalizePath(raw)).weight;
    it.each([
        ["src/lib/**", 3],
        ["src/components/ui/*", 3],
        ["src/components/game/", 3],
        ["convex/gre/ai/**", 3],
        ["src/lib/ai/**", 3],
        ["src/**", 3],
        ["scripts/lib/queue-plan.ts", 2],
        ["docs/guides/x.md", 1],
    ] as const)("%s → %i", (raw, weight) => {
        expect(viaPlanner(raw)).toBe(weight);
    });
});

describe("several area labels", () => {
    it("the heaviest label wins", () => {
        expect(labelCheckCost(["area:docs", "area:ui-ux"]).weight).toBe(3);
        expect(labelCheckCost(["area:docs", "area:workflow"]).weight).toBe(2);
        expect(labelCheckCost(["area:docs"]).weight).toBe(1);
    });
});
