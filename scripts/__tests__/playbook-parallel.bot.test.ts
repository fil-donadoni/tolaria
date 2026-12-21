// `bun run playbook:parallel` — the command's seam (issue #13803, PRD issue
// #13792): a Rule of Engagement and its Scenario Specs in, Playbook entries
// of the `parallel` source kind out, each naming the `must` entry it was
// written from; a forced, an unbuildable and a judge-contradicted scenario
// each refused and counted. And the export: once the store holds a Parallel
// Scenario, no original `must` entry is written to the file the Policy is
// fitted on.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../convex/gre/ai/blade/registry";
import type { BladeScenario } from "../../convex/gre/ai/blade/types";
import {
    holdsParallelScenarios,
    mustOriginalKeysOf,
    parallelCandidatesOf,
    parallelSourceOf,
    withoutMustOriginals,
} from "../../convex/gre/ai/playbook/parallel";
import type {
    ParallelBuild,
    PlaybookEntry,
    RuleOfEngagementFile,
} from "../../convex/gre/ai/playbook/types";
import { scenarioKeyOf } from "../../convex/gre/ai/verdicts/identity";
import { JUDGE_PROMPT_VERSION } from "../../convex/gre/ai/verdicts/judgePosition";
import {
    formatPlaybookParallel,
    judgeParallel,
    parallelRefusalCounts,
    parsePlaybookParallelArgs,
} from "../lib/playbook-parallel";
import { judgePromptOf } from "../lib/verdict-judge";
import type { JudgeModel } from "../lib/verdict-judge-model";

/** The first `must` entry with a plain `moves` expectation, no setup, no
 *  pair: the cheapest origin to write from. */
const ORIGIN: BladeScenario = (() => {
    const found = BLADE_SCENARIOS.find(
        (s) =>
            s.tier === "must" &&
            s.expect.moves !== undefined &&
            s.setup === undefined &&
            s.revisit === undefined &&
            s.pairOf === undefined &&
            s.deckKnowledge === undefined
    );
    if (found === undefined) throw new Error("no plain must entry");
    return found;
})();

const SOURCE = parallelSourceOf({
    model: "test-model",
    effort: "high",
    promptVersion: JUDGE_PROMPT_VERSION,
});

/** The origin's board on other life totals: another board, the same rule
 *  (never the must tier's own `life` variant, which is an original). */
function otherBoard(life: number) {
    return { ...ORIGIN.spec, life: { me: life, opp: life } };
}

const RULE: RuleOfEngagementFile = {
    origin: ORIGIN.label,
    rule: "A rule stated in words that name no card.",
    scenarios: [
        {
            id: "taught",
            spec: otherBoard(31),
            bot: ORIGIN.bot,
            expect: ORIGIN.expect as never,
        },
        {
            id: "contradicted",
            spec: otherBoard(37),
            bot: ORIGIN.bot,
            expect: ORIGIN.expect as never,
        },
        {
            id: "forced",
            spec: { cards: [] },
            expect: { moves: [{ kind: "pass" }] },
        },
        {
            id: "unbuildable",
            spec: {
                cards: [
                    {
                        name: "No Card Has This Name",
                        owner: "me",
                        zone: "hand",
                    },
                ],
            },
            expect: { moves: [{ kind: "pass" }] },
        },
        {
            id: "original",
            spec: ORIGIN.spec,
            bot: ORIGIN.bot,
            expect: ORIGIN.expect as never,
        },
    ],
};

/** A judge that answers each prompt by the scenario it renders: the
 *  expected move for `taught`, a move the expectation refuses for
 *  `contradicted`. */
function scriptedJudge(built: ParallelBuild): JudgeModel {
    return async (call) => {
        const c = built.candidates.find(
            (x) => judgePromptOf(x.position) === call.prompt
        );
        if (c === undefined) throw new Error("an unknown prompt");
        const wanted = c.scenarioId !== "contradicted";
        const pick = c.position.candidates.findIndex(
            (x) => x.agrees === wanted
        );
        return {
            candidate: pick + 1,
            reasoning: `answered ${c.scenarioId}`,
            factors: ["a", "b", "c"],
        };
    };
}

async function runCommand(rule: RuleOfEngagementFile) {
    const built = parallelCandidatesOf(rule, BLADE_SCENARIOS, {
        source: SOURCE,
        catalogueVersion: "test",
    });
    const admission = await judgeParallel(built, scriptedJudge(built), {
        model: "test-model",
        effort: "high",
        concurrency: 1,
        builtAt: "test",
    });
    return { built, admission };
}

describe("playbook:parallel — a rule and its Specs in, entries out (issue #13803)", () => {
    it("admits a scenario the judge answers as expected, as a `parallel` entry naming its origin", async () => {
        const { admission } = await runCommand(RULE);
        expect(admission.entries.map((e) => e.parallel.scenarioId)).toEqual([
            "taught",
        ]);
        const [entry] = admission.entries;
        expect(entry.source).toEqual(SOURCE);
        expect(entry.source.kind).toBe("parallel");
        expect(entry.parallel.origin).toBe(`registry:${ORIGIN.label}`);
        expect(entry.parallel.rule).toBe(RULE.rule);
        expect(entry.parallel.judge?.reasoning).toBe("answered taught");
        expect(entry.game).toBeNull();
        expect(entry.vectors.candidates.length).toBe(entry.candidates.length);
    });

    it("refuses and counts a forced, an unbuildable, a judge-contradicted scenario and an original", async () => {
        const { admission } = await runCommand(RULE);
        const reasonOf = new Map(
            admission.refusals.map((r) => [r.scenarioId, r.reason])
        );
        expect(Object.fromEntries(reasonOf)).toEqual({
            contradicted: "judge-contradicted",
            forced: "forced",
            unbuildable: "unbuildable",
            original: "original",
        });
        expect(parallelRefusalCounts(admission.refusals)).toEqual({
            "unknown-origin": 0,
            unbuildable: 1,
            forced: 1,
            original: 1,
            duplicate: 0,
            "judge-contradicted": 1,
            "judge-unanswered": 0,
        });
        const report = formatPlaybookParallel(admission, "out.jsonl");
        expect(report).toContain("1 of 5 Parallel Scenario(s) admitted");
        expect(report).toContain(`${ORIGIN.label}: 1 of 5 admitted`);
        expect(report).toContain("judge-contradicted 1");
    });

    it("puts only the built scenarios to the judge", async () => {
        const { built } = await runCommand(RULE);
        expect(built.candidates.map((c) => c.scenarioId).sort()).toEqual([
            "contradicted",
            "taught",
        ]);
    });

    it("refuses a spec `scenarioSpecValidator` rejects as unbuildable, naming the path (issue #13879)", () => {
        const [card, ...rest] = ORIGIN.spec.cards;
        const written = (id: string, spec: unknown) => ({
            id,
            spec: spec as BladeScenario["spec"],
            bot: ORIGIN.bot,
            expect: ORIGIN.expect as never,
        });
        const built = parallelCandidatesOf(
            {
                ...RULE,
                scenarios: [
                    written("top", {
                        ...otherBoard(31),
                        players: { me: { life: 3 } },
                    }),
                    written("card", {
                        ...otherBoard(37),
                        cards: [
                            { ...card, castableFromExileBy: "me" },
                            ...rest,
                        ],
                    }),
                ],
            },
            BLADE_SCENARIOS,
            { source: SOURCE, catalogueVersion: "test" }
        );
        expect(built.candidates).toEqual([]);
        expect(
            built.refusals.map((r) => [r.scenarioId, r.reason, r.detail])
        ).toEqual([
            ["top", "unbuildable", "spec.players: extra field"],
            [
                "card",
                "unbuildable",
                "spec.cards[0].castableFromExileBy: extra field",
            ],
        ]);
    });

    it("refuses every scenario of a rule naming no must entry", async () => {
        const stretch = BLADE_SCENARIOS.find((s) => s.tier === "stretch");
        for (const origin of ["no such entry", stretch?.label ?? "-"]) {
            const { admission } = await runCommand({ ...RULE, origin });
            expect(admission.entries).toEqual([]);
            expect(
                parallelRefusalCounts(admission.refusals)["unknown-origin"]
            ).toBe(RULE.scenarios.length);
        }
    });

    it("counts an unanswered judge apart from a contradicting one", async () => {
        const built = parallelCandidatesOf(RULE, BLADE_SCENARIOS, {
            source: SOURCE,
            catalogueVersion: "test",
        });
        const silent: JudgeModel = async () => {
            throw new Error("timed out");
        };
        const admission = await judgeParallel(built, silent, {
            model: "m",
            effort: "e",
            concurrency: 1,
            builtAt: "test",
        });
        expect(admission.entries).toEqual([]);
        expect(
            parallelRefusalCounts(admission.refusals)["judge-unanswered"]
        ).toBe(2);
    });
});

describe("playbook:export with Parallel Scenarios (issue #13803)", () => {
    it("writes no original must entry, nor any entry standing on one, once the store holds a Parallel Scenario", async () => {
        const { admission } = await runCommand(RULE);
        const [parallel] = admission.entries;
        const onOriginal: PlaybookEntry = {
            ...parallel,
            id: "pb1-owner-on-original",
            source: { id: "owner", kind: "owner" },
            position: { spec: ORIGIN.spec, seat: ORIGIN.bot },
        };
        const mustTier: PlaybookEntry = {
            ...parallel,
            id: "pb1-must",
            source: { id: "blade-must", kind: "must-tier" },
            position: { spec: otherBoard(43), seat: "me" },
        };
        const synthetic: PlaybookEntry = {
            ...parallel,
            id: "pb1-synthetic",
            source: { id: "synthetic:x", kind: "synthetic" },
            position: { spec: otherBoard(47), seat: "me" },
        };
        const store = [onOriginal, mustTier, synthetic, parallel];
        expect(holdsParallelScenarios(store)).toBe(true);
        expect(holdsParallelScenarios([onOriginal, mustTier, synthetic])).toBe(
            false
        );
        const keys = mustOriginalKeysOf(BLADE_SCENARIOS);
        expect(keys.has(scenarioKeyOf(onOriginal.position))).toBe(true);
        const out = withoutMustOriginals(store, keys);
        expect(out.kept.map((e) => e.id)).toEqual([synthetic.id, parallel.id]);
        expect(out.dropped.map((d) => d.verdictId)).toHaveLength(2);
        expect(out.kept.some((e) => e.source.kind === "must-tier")).toBe(false);
    });
});

describe("playbook:parallel flags (issue #13803)", () => {
    it("needs a rule file, and takes verdicts:judge's model by default", () => {
        expect(() => parsePlaybookParallelArgs([])).toThrow(/--rule/);
        expect(() => parsePlaybookParallelArgs(["--x", "1"])).toThrow(
            /unknown flag/
        );
        const args = parsePlaybookParallelArgs([
            "--rule",
            "a.json,b.json",
            "--rule",
            "c.json",
        ]);
        expect(args.rules).toEqual(["a.json", "b.json", "c.json"]);
        expect(args.model).toBe("claude-opus-5-5");
    });
});
