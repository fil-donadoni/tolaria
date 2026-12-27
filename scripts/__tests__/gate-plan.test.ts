/**
 * The Batch Gate's planner (ADR 0191 §2, issue #12427): plain data in — a
 * diff, an import graph, the test files with their projects — owed tests and
 * jobs out; and the already-red filter over a run's failures.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
    admitGuards,
    failuresOf,
    gateSteps,
    GUARD_BUDGET_S,
    GUARD_TABLE,
    HARNESS_TSCONFIG,
    jobSteps,
    judgeFailures,
    oneHopTests,
    parseRedList,
    parseRepairs,
    planGate,
    plannedTestCount,
    PRODUCT_TSCONFIGS,
    type GatePlanInput,
    type GateProject,
    type GuardRow,
} from "../lib/gate-plan";

const ROOT = resolve(__dirname, "..", "..");

/** A hand-built repository: each node's direct edges. */
const GRAPH: Record<string, string[]> = {
    // engine
    "convex/gre/combat.ts": ["convex/gre/state.ts"],
    "convex/gre/__tests__/combat.test.ts": ["convex/gre/combat.ts"],
    "convex/gre/__tests__/state.test.ts": ["convex/gre/state.ts"],
    // two hops from state.ts: through combat.ts
    "convex/gre/__tests__/combatFlow.test.ts": ["convex/gre/__tests__/h.ts"],
    "convex/gre/__tests__/h.ts": ["convex/gre/combat.ts"],
    // cards
    "convex/cards/sets/lea/lightningBolt.ts": [],
    "convex/cards/__tests__/lea.test.ts": [
        "convex/cards/sets/lea/lightningBolt.ts",
    ],
    "convex/cards/__tests__/leaBot.bot.test.ts": [
        "convex/cards/sets/lea/lightningBolt.ts",
    ],
    // Bot
    "convex/gre/ai/policy.ts": [],
    "convex/gre/ai/__tests__/policy.bot.test.ts": ["convex/gre/ai/policy.ts"],
    "convex/gre/ai/__tests__/heavy.bot.test.ts": ["convex/gre/ai/policy.ts"],
    "convex/gre/__tests__/searchCost.bot.test.ts": ["convex/gre/ai/policy.ts"],
    // harness
    "scripts/lib/thing.ts": [],
    "scripts/__tests__/thing.test.ts": ["scripts/lib/thing.ts"],
    "scripts/__tests__/engineProbe.test.ts": ["convex/gre/state.ts"],
    "scripts/__tests__/hook.test.ts": ["name:deny-guard.sh"],
    // whole-tree scanners: reached from almost any diff by their file-name literals
    "scripts/__tests__/cr-citation-ledger.test.ts": [
        "scripts/lib/thing.ts",
        "convex/gre/__tests__/combat.test.ts",
    ],
    // app
    "src/components/Board.tsx": [],
    "src/components/__tests__/Board.test.tsx": ["src/components/Board.tsx"],
    // a deleted module, still named by its key
    "convex/gre/__tests__/gone.test.ts": ["convex/gre/gone"],
    // sentinels
    "src/lib/__tests__/sentinel.test.ts": [],
};

const TESTS = new Map<string, GateProject>([
    ["convex/gre/__tests__/combat.test.ts", "node-engine"],
    ["convex/gre/__tests__/state.test.ts", "node-engine"],
    ["convex/gre/__tests__/combatFlow.test.ts", "node-engine"],
    ["convex/cards/__tests__/lea.test.ts", "node-engine"],
    ["convex/cards/__tests__/leaBot.bot.test.ts", "bot-node"],
    ["convex/gre/ai/__tests__/policy.bot.test.ts", "bot-node"],
    ["convex/gre/ai/__tests__/heavy.bot.test.ts", "bot-node"],
    ["convex/gre/__tests__/searchCost.bot.test.ts", "bot-node"],
    ["scripts/__tests__/thing.test.ts", "node-tooling"],
    ["scripts/__tests__/engineProbe.test.ts", "node-engine"],
    ["scripts/__tests__/hook.test.ts", "node-tooling"],
    ["scripts/__tests__/cr-citation-ledger.test.ts", "node-tooling"],
    ["src/components/__tests__/Board.test.tsx", "dom"],
    ["convex/gre/__tests__/gone.test.ts", "node-engine"],
    ["src/lib/__tests__/sentinel.test.ts", "node-engine"],
    ["convex/oracle/__tests__/gold.test.ts", "node-engine"],
    ["convex/oracle/__tests__/goldenFixtures.test.ts", "node-engine"],
]);

const importsOf = (id: string) => GRAPH[id] ?? [];

function input(changed: string[], over: Partial<GatePlanInput> = {}) {
    return {
        changed,
        present: changed,
        tests: TESTS,
        importsOf,
        sentinels: [],
        repairs: [],
        botCosts: {
            "convex/gre/ai/__tests__/policy.bot.test.ts": 2_000,
            "convex/gre/ai/__tests__/heavy.bot.test.ts": 90_000,
            "convex/cards/__tests__/leaBot.bot.test.ts": 1_000,
        },
        botBudget: { perFileMs: 30_000, totalMs: 120_000 },
        ...over,
    } satisfies GatePlanInput;
}

const files = (plan: { tests: { file: string }[] }) =>
    plan.tests.map((t) => t.file);

describe("oneHopTests — the direct importers, never the closure", () => {
    it("takes a test importing the changed file and leaves one two hops away", () => {
        expect(
            oneHopTests(TESTS.keys(), importsOf, ["convex/gre/combat.ts"])
        ).toEqual(["convex/gre/__tests__/combat.test.ts"]);
    });

    it("takes a changed test file itself", () => {
        expect(
            oneHopTests(TESTS.keys(), importsOf, [
                "convex/gre/__tests__/combatFlow.test.ts",
            ])
        ).toEqual(["convex/gre/__tests__/combatFlow.test.ts"]);
    });

    it("matches a deleted module by its key and a spawned file by its name", () => {
        expect(
            oneHopTests(TESTS.keys(), importsOf, [
                "convex/gre/gone.ts",
                "tools/deny-guard.sh",
            ])
        ).toEqual([
            "convex/gre/__tests__/gone.test.ts",
            "scripts/__tests__/hook.test.ts",
        ]);
    });
});

describe("planGate — owed tests and jobs", () => {
    it("a card-only diff owes its one-hop tests and no Bot job", () => {
        const plan = planGate(
            input(["convex/cards/sets/lea/lightningBolt.ts"])
        );
        expect(plan.bot.owed).toBe(false);
        expect(files(plan)).toEqual(["convex/cards/__tests__/lea.test.ts"]);
        // the bot test one hop from the card is health's, named
        expect(plan.skipped.map((s) => s.file)).toEqual([
            "convex/cards/__tests__/leaBot.bot.test.ts",
        ]);
        expect(gateSteps(plan).map((s) => s.id)).not.toContain("bot:refit");
    });

    it("a diff touching a Bot glob owes the Bot job: refit, then the reached bot tests under budget", () => {
        const plan = planGate(input(["convex/gre/ai/policy.ts"]));
        expect(plan.bot.owed).toBe(true);
        if (!plan.bot.owed) return;
        expect(plan.bot.tests.map((t) => t.file)).toEqual([
            "convex/gre/ai/__tests__/policy.bot.test.ts",
        ]);
        expect(plan.bot.left.map((l) => l.file).sort()).toEqual([
            "convex/gre/__tests__/searchCost.bot.test.ts", // a pin, re-recorded
            "convex/gre/ai/__tests__/heavy.bot.test.ts", // over perFileS
        ]);
        const ids = gateSteps(plan).map((s) => s.id);
        expect(ids.indexOf("bot:refit")).toBeGreaterThan(-1);
        expect(ids.indexOf("bot:refit")).toBeLessThan(
            ids.indexOf("vitest(bot)")
        );
        expect(plannedTestCount(plan)).toBe(1);
    });

    it("a bot test the diff changes outside the globs runs, with no Bot job", () => {
        const plan = planGate(
            input(["convex/cards/__tests__/leaBot.bot.test.ts"])
        );
        expect(plan.bot.owed).toBe(false);
        expect(files(plan)).toEqual([
            "convex/cards/__tests__/leaBot.bot.test.ts",
        ]);
    });

    it("type-checks product code only; the harness project joins with a harness diff", () => {
        expect(planGate(input(["convex/gre/combat.ts"])).typecheck).toEqual([
            ...PRODUCT_TSCONFIGS,
        ]);
        expect(planGate(input(["scripts/lib/thing.ts"])).typecheck).toEqual([
            ...PRODUCT_TSCONFIGS,
            HARNESS_TSCONFIG,
        ]);
    });

    it("leaves a harness test one hop from a product diff to health, and runs it for a harness diff", () => {
        const product = planGate(input(["convex/gre/state.ts"]));
        expect(files(product)).toEqual(["convex/gre/__tests__/state.test.ts"]);
        expect(product.skipped.map((s) => s.file)).toEqual([
            "scripts/__tests__/engineProbe.test.ts",
        ]);
        const harness = planGate(input(["scripts/lib/thing.ts"]));
        expect(files(harness)).toEqual(["scripts/__tests__/thing.test.ts"]);
    });

    it("runs the sentinels and every declared repair whatever the walk says", () => {
        const plan = planGate(
            input(["src/components/Board.tsx"], {
                sentinels: ["src/lib/__tests__/sentinel.test.ts"],
                repairs: [
                    "convex/gre/__tests__/combatFlow.test.ts > combat > blocks",
                ],
            })
        );
        expect(plan.tests).toEqual([
            {
                file: "convex/gre/__tests__/combatFlow.test.ts",
                project: "node-engine",
                why: "repair",
            },
            {
                file: "src/components/__tests__/Board.test.tsx",
                project: "dom",
                why: "one-hop",
            },
            {
                file: "src/lib/__tests__/sentinel.test.ts",
                project: "node-engine",
                why: "sentinel",
            },
        ]);
    });
});

describe("planGate — the grammar guards (issue #14892)", () => {
    const GOLD = [
        "convex/oracle/__tests__/gold.test.ts",
        "convex/oracle/__tests__/goldenFixtures.test.ts",
    ];

    it("a diff of one grammar file plans both gold tests, with their own reason", () => {
        const plan = planGate(
            input(["convex/oracle/grammar/shared/verbFrames.ts"])
        );
        expect(files(plan)).toEqual(expect.arrayContaining(GOLD));
        for (const t of plan.tests.filter((t) => GOLD.includes(t.file)))
            expect(t.why).toBe("grammar-guard");
    });

    it("a diff outside convex/oracle/** does not gain them", () => {
        const plan = planGate(
            input(["convex/cards/sets/lea/lightningBolt.ts"])
        );
        for (const g of GOLD) expect(files(plan)).not.toContain(g);
    });
});

describe("planGate — a whole-tree scanner is never admitted (issue #12630)", () => {
    const SCANNER = "scripts/__tests__/cr-citation-ledger.test.ts";

    it("a diff touching scripts/ and a bot test adds a CR line: the ledger scan is Scheduled Health's, named", () => {
        const plan = planGate(
            input([
                "scripts/lib/thing.ts",
                "convex/gre/__tests__/combat.test.ts",
            ])
        );
        expect(files(plan)).not.toContain(SCANNER);
        expect(files(plan)).toContain("scripts/__tests__/thing.test.ts");
        const left = plan.skipped.find((s) => s.file === SCANNER);
        expect(left?.reason).toMatch(/whole tree/);
    });

    it("stays out even when the diff edits the scanner itself", () => {
        expect(files(planGate(input([SCANNER])))).not.toContain(SCANNER);
    });

    it("a lane sentinel does not re-admit it", () => {
        const plan = planGate(
            input(["scripts/lib/thing.ts"], { sentinels: [SCANNER] })
        );
        expect(files(plan)).not.toContain(SCANNER);
    });

    it("a declared repair still runs it", () => {
        const plan = planGate(
            input(["scripts/lib/thing.ts"], { repairs: [SCANNER] })
        );
        expect(files(plan)).toContain(SCANNER);
    });
});

describe("jobSteps — the plan split into the workflow's parallel jobs", () => {
    const ids = (steps: { id: string }[]) => steps.map((s) => s.id);

    it("a Bot diff: the refit and every bot test are the Bot job's, never the tests job's", () => {
        const plan = planGate(
            input(["convex/gre/ai/policy.ts", "convex/gre/combat.ts"])
        );
        expect(ids(jobSteps(plan, "bot"))).toEqual([
            "derived",
            "bot:refit",
            "vitest(bot)",
        ]);
        expect(ids(jobSteps(plan, "tests"))).toEqual(["derived", "vitest"]);
        expect(ids(jobSteps(plan, "types")).slice(0, 2)).toEqual([
            "derived",
            "tsc",
        ]);
    });

    it("no Bot job owed: the Bot job runs nothing and a changed bot test stays with the tests job", () => {
        const plan = planGate(
            input(["convex/cards/__tests__/leaBot.bot.test.ts"])
        );
        expect(jobSteps(plan, "bot")).toEqual([]);
        expect(ids(jobSteps(plan, "tests"))).toEqual([
            "derived",
            "vitest(bot)",
        ]);
    });

    it("the three jobs together run every step of the plan, each once but the derived state", () => {
        for (const changed of [
            ["convex/gre/ai/policy.ts", "convex/gre/combat.ts"],
            ["convex/cards/__tests__/leaBot.bot.test.ts"],
            ["scripts/lib/thing.ts"],
        ]) {
            const plan = planGate(input(changed));
            const split = (["types", "tests", "bot"] as const)
                .flatMap((j) => ids(jobSteps(plan, j)))
                .filter((id) => id !== "derived");
            expect(split.sort()).toEqual(
                ids(gateSteps(plan))
                    .filter((id) => id !== "derived")
                    .sort()
            );
        }
    });

    it("a job with nothing but the derived state runs nothing", () => {
        const plan = planGate(input(["LICENSE"]));
        expect(jobSteps(plan, "tests")).toEqual([]);
    });
});

describe("planGate — a declared repair the tree cannot hold", () => {
    it("names a repair whose test file is not in the tree, and plans nothing for it", () => {
        const plan = planGate(
            input(["src/components/Board.tsx"], {
                repairs: ["convex/gre/__tests__/typo.test.ts > x"],
            })
        );
        expect(plan.unknownRepairs).toEqual([
            "convex/gre/__tests__/typo.test.ts > x",
        ]);
        expect(files(plan)).toEqual([
            "src/components/__tests__/Board.test.tsx",
        ]);
    });
});

describe("admitGuards — seconds, the diff's own paths, the product", () => {
    const row = (over: Partial<GuardRow>): GuardRow => ({
        id: "g",
        costS: 1,
        measured: "test",
        protects: "product",
        reads: /^convex\//,
        command: (paths) => `guard ${paths.join(" ")}`,
        why: "test",
        ...over,
    });

    it("admits a cheap product guard over the diff paths it reads", () => {
        const { admitted } = admitGuards(
            ["convex/a.ts", "src/b.tsx"],
            [row({})]
        );
        expect(admitted).toEqual([
            { id: "g", costS: 1, command: "guard convex/a.ts" },
        ]);
    });

    it("refuses a harness guard, an over-budget guard and an untouched guard", () => {
        const { admitted, refused } = admitGuards(
            ["convex/a.ts"],
            [
                row({ id: "harness", protects: "harness" }),
                row({ id: "slow", costS: GUARD_BUDGET_S + 1 }),
                row({ id: "untouched", reads: /^src\// }),
            ]
        );
        expect(admitted).toEqual([]);
        expect(refused.map((r) => r.id)).toEqual([
            "harness",
            "slow",
            "untouched",
        ]);
    });

    it("admits every row of the table for a diff touching what it reads", () => {
        const { admitted, refused } = admitGuards([
            "convex/gre/loweringDispositions.ts",
        ]);
        expect(refused).toEqual([]);
        expect(admitted.map((g) => g.id)).toEqual(GUARD_TABLE.map((g) => g.id));
    });
});

describe("judgeFailures — tests already red on the base", () => {
    const T = "convex/gre/__tests__/combat.test.ts > combat > blocks";

    it("ignores a failure red on the base", () => {
        expect(
            judgeFailures({ failing: [T], redOnBase: [T], repairs: [] })
        ).toEqual({ ok: true, counted: [], ignored: [T], unattributed: null });
    });

    it("requires a failure red on the base that the PR declares repaired", () => {
        expect(
            judgeFailures({ failing: [T], redOnBase: [T], repairs: [T] })
        ).toMatchObject({ ok: false, counted: [T], ignored: [] });
    });

    it("fails on a failure not red on the base", () => {
        expect(
            judgeFailures({
                failing: [T],
                redOnBase: ["convex/gre/__tests__/combat.test.ts > other"],
                repairs: [],
            })
        ).toMatchObject({ ok: false, counted: [T] });
    });

    it("a whole-file entry names every test in the file; a dead run forgives nothing", () => {
        const file = "convex/gre/__tests__/combat.test.ts";
        expect(
            judgeFailures({ failing: [T], redOnBase: [file], repairs: [] }).ok
        ).toBe(true);
        expect(
            judgeFailures({
                failing: [T],
                redOnBase: [file],
                repairs: [],
                unattributed: "the run died",
            })
        ).toMatchObject({ ok: false, counted: [T] });
    });
});

describe("the gate's inputs from text", () => {
    it("parseRepairs reads every `Repairs:` line", () => {
        expect(
            parseRepairs(
                "Fixes it.\n\nRepairs: `a.test.ts > x`\nrepairs: b.test.ts\n"
            )
        ).toEqual(["a.test.ts > x", "b.test.ts"]);
    });

    it("parseRedList reads a JSON array or one id per line", () => {
        expect(parseRedList('["a.test.ts > x"]')).toEqual(["a.test.ts > x"]);
        expect(parseRedList("# red\na.test.ts > x\n\nb.test.ts\n")).toEqual([
            "a.test.ts > x",
            "b.test.ts",
        ]);
    });

    it("parseRedList reads Scheduled Health's red-tests file: its `red` ids and its red steps", () => {
        expect(
            parseRedList(
                JSON.stringify({
                    sha: "abc",
                    at: "2026-12-13T10:00:00Z",
                    red: ["a.test.ts > x"],
                    redSteps: ["check:all"],
                    known: [],
                    lastGreen: null,
                })
            )
        ).toEqual(["a.test.ts > x"]);
        expect(() => parseRedList('{"sha":"abc"}')).toThrow(/red/);
    });

    it("failuresOf names failing tests and whole files, and flags a run that died", () => {
        const out = [
            " FAIL  |node-engine| convex/a.test.ts > s > t",
            " FAIL  |node-engine| convex/b.test.ts",
            " Test Files  2 failed (2)",
        ].join("\n");
        expect(failuresOf(out, 1)).toEqual({
            failing: ["convex/a.test.ts > s > t", "convex/b.test.ts"],
            unattributed: null,
        });
        expect(
            failuresOf("Error: Worker exited unexpectedly", 1).unattributed
        ).toMatch(/died/);
        expect(failuresOf("boom", 1).unattributed).toMatch(/no summary/);
    });
});

describe("the product type-check holds no test file", () => {
    it.each(PRODUCT_TSCONFIGS)("%s lists no *.test.* file", (config) => {
        const r = spawnSync(
            "node",
            [
                resolve(ROOT, "node_modules/typescript/bin/tsc"),
                "-p",
                config,
                "--listFilesOnly",
            ],
            { cwd: ROOT, encoding: "utf8", timeout: 60_000 }
        );
        expect(r.status).toBe(0);
        const listed = r.stdout.split("\n").filter((l) => l.includes(ROOT));
        expect(listed.length).toBeGreaterThan(0);
        expect(listed.filter((l) => /\.test\.tsx?$/.test(l))).toEqual([]);
    });
});
