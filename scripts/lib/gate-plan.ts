/**
 * The Batch Gate's planner (ADR 0191 §2, issue #12427): what a diff owes the
 * gate, decided from plain data — the changed paths, an import graph, the
 * test files with their vitest projects — and nothing else. `check-gate.ts`
 * reads the tree into these inputs and runs the plan; this module never
 * touches the disk, so `gate-plan.test.ts` pins every decision with a
 * hand-built graph.
 *
 * It sits BESIDE the lane planner (`check-lane.ts`), not in its place: the
 * lane keeps gating until the cut (ADR 0191 § Status).
 *
 * WHAT A DIFF OWES:
 *
 *   - **tests** — the test files that import a changed file DIRECTLY (one
 *     hop, through the same edges `lib/test-reach.ts` reads: imports,
 *     `vi.mock`, file-name literals), plus the test files the diff itself
 *     changes, plus the lane sentinels (`data/lane-sentinels.json`, "the lane
 *     sentinels stay"), plus every test file a PR body declares it repairs.
 *     Not the transitive closure: a test two hops away is Scheduled Health's.
 *   - **harness tests** (`HARNESS_TEST`, under `scripts/`) — only when the
 *     diff touches the harness (`HARNESS_PATH`). A product change one hop
 *     from a harness test does not run it.
 *   - **type-check** — product code only (`tsconfig.app.gate.json`,
 *     `convex/tsconfig.gate.json`, `tsconfig.node.json`): test files are
 *     out, Scheduled Health type-checks them. The harness project
 *     (`tsconfig.scripts.json`, its tests already excluded) joins when the
 *     diff touches the harness.
 *   - **the Bot job** — owed when the diff touches `BOT_GLOBS`, and only
 *     then: refit in the tree and re-record the pins (`bot:refit --derive`),
 *     then the one-hop bot tests under the lane's existing cost budget
 *     (`admitByCost`, `laneBotBudget`). A bot test the diff itself changes
 *     outside the globs runs with the other tests, over the committed
 *     weights; a bot test merely one hop from a non-Bot diff is health's.
 *   - **derived state** — the cheap regeneration (`derive:regenerate
 *     --no-refit`: the lockfile header, `data/catalogue/*`) in the tree,
 *     committing nothing.
 *   - **guards** — only `GUARD_TABLE`'s rows, each admitted by
 *     `admitGuards` on three conditions: it costs seconds
 *     (`GUARD_BUDGET_S`), the diff touches what it reads, and it protects
 *     the product rather than the harness.
 *
 * AND WHAT A FAILURE MEANS: `judgeFailures` — a failing test already red on
 * the base does not fail the gate, unless the PR body declares it repairs
 * that test (`Repairs: <test>`, `parseRepairs`).
 */
import { admitByCost, formatCost, type BotBudget } from "./bot-test-costs";
import { matchesBotGlob } from "./bot-globs";
import { BOT_PIN_TESTS } from "./bot-refit";
import {
    CRASH_LINE,
    failLines,
    stripAnsi,
    UNHANDLED_ERROR_LINE,
} from "./health-evidence";
import {
    changeSeeds,
    type BotProject,
    type RelatedProject,
} from "./test-reach";

/** Every vitest project a gate test can belong to. */
export type GateProject = RelatedProject | BotProject;

const BOT_PROJECTS: ReadonlySet<GateProject> = new Set(["bot-node", "bot-dom"]);

/**
 * A path of the harness: the pipeline's own code, hooks, skills, workflows
 * and the configuration they read. Touching one admits the harness tests
 * and the harness type-check (ADR 0191 §2: "Harness tests run when
 * `scripts/` is touched").
 */
export const HARNESS_PATH =
    /^(scripts\/|\.claude\/|\.husky\/|\.github\/|package\.json$|tolaria\.config\.json$|\.mergify\.yml$|vitest(\.[\w-]+)?\.config\.ts$)/;

/**
 * Whole-tree scanners (issue #12630, owner ruling 2026-12-14): harness tests
 * that read EVERY `CR` line, comment block or test file. They reach the tree,
 * not the diff, so "reads only what the diff touches" (ADR 0191 §2) fails by
 * construction; they police prose and protect no product behaviour. The
 * planner never admits one, whatever the diff (a declared repair still runs
 * it): Scheduled Health runs them and files a `health-red` issue.
 */
export const WHOLE_TREE_SCANNERS: readonly string[] = [
    "scripts/__tests__/cr-citation-ledger.test.ts",
    "scripts/__tests__/cr-citations.test.ts",
    "scripts/__tests__/cr-source.test.ts",
    "scripts/__tests__/cr-keyword-citations.test.ts",
    "scripts/__tests__/issue-log-comments.test.ts",
    "scripts/__tests__/check-test-hygiene.test.ts",
    "scripts/__tests__/duplicate-test-blocks.test.ts",
];

/** A harness test: one under `scripts/`, whatever its vitest project. A
 *  changed one is itself a harness path, so it always runs. */
export const HARNESS_TEST = /^scripts\//;

/** A guard costing more than this many seconds is health's (the lane's own
 *  budget, `LANE_COST_BUDGET_S`, restated so this module outlives the lane). */
export const GUARD_BUDGET_S = 10;

/** One row of the guard admission table. */
export interface GuardRow {
    id: string;
    /** Measured wall, seconds — the number `admitGuards` compares. */
    costS: number;
    /** Where and when `costS` was measured. */
    measured: string;
    /** What it protects: a `harness` row is never admitted. */
    protects: "product" | "harness";
    /** The paths it reads; the diff must touch one for it to run. */
    reads: RegExp;
    /** The command, over the surviving diff paths it reads. */
    command: (paths: readonly string[]) => string;
    /** Why it guards the product — one line, printed by `--plan`. */
    why: string;
}

/** Single-quote a path so a space or a non-ASCII name survives the shell. */
export function shellQuote(p: string): string {
    return `'${p.replace(/'/g, `'\\''`)}'`;
}

/**
 * THE ADMISSION TABLE. A new row states its measured cost, what it reads and
 * what it protects; `admitGuards` refuses it otherwise, and
 * `gate-plan.test.ts` refuses a row that could never be admitted. Ratchets,
 * censuses and the guards that police the harness are Scheduled Health's.
 */
export const GUARD_TABLE: readonly GuardRow[] = [
    {
        id: "lint(diff)",
        costS: 0.9,
        measured: "2026-12-12, MacBook, oxlint over 4 files (issue #12427)",
        protects: "product",
        reads: /\.[cm]?[jt]sx?$/,
        command: (paths) =>
            `bunx oxlint --no-error-on-unmatched-pattern ${paths.map(shellQuote).join(" ")}`,
        why: "the authority boundary (ADR 0074): no-restricted-imports / no-restricted-syntax over the changed files",
    },
    {
        id: "check:convex-bundle",
        costS: 2.0,
        measured: "2026-12-12, MacBook, warm (issue #12427)",
        protects: "product",
        reads: /^(convex\/|data\/catalogue\/)/,
        command: () => "bun run check:convex-bundle",
        why: "a Convex bundle past the enforced ceiling does not deploy — a Blocking Break (ADR 0191 §1)",
    },
    {
        id: "check:lowering-ratchet",
        costS: 0.1,
        measured: "2026-12-15, MacBook (issue #12485)",
        protects: "product",
        reads: /^convex\/gre\/loweringDispositions\.ts$/,
        command: () => "bun run check:lowering-ratchet",
        why: "only the diff can see a state field parked as pending, and a health run has no diff: past the merge nobody owes its lowering (ADR 0189)",
    },
];

/** A guard admitted for this diff, with its command. */
export interface AdmittedGuard {
    id: string;
    costS: number;
    command: string;
}

/** Why a row stays out of this diff's gate. */
export interface RefusedGuard {
    id: string;
    reason: string;
}

/** The three conditions of ADR 0191 §2, row by row. */
export function admitGuards(
    present: readonly string[],
    table: readonly GuardRow[] = GUARD_TABLE,
    budgetS: number = GUARD_BUDGET_S
): { admitted: AdmittedGuard[]; refused: RefusedGuard[] } {
    const admitted: AdmittedGuard[] = [];
    const refused: RefusedGuard[] = [];
    for (const row of table) {
        if (row.protects !== "product") {
            refused.push({
                id: row.id,
                reason: "protects the harness, not the product — Scheduled Health's",
            });
            continue;
        }
        if (!(row.costS <= budgetS)) {
            refused.push({
                id: row.id,
                reason: `costs ${row.costS} s, over the ${budgetS} s guard budget — Scheduled Health's`,
            });
            continue;
        }
        const read = present.filter((p) => row.reads.test(p));
        if (read.length === 0) {
            refused.push({
                id: row.id,
                reason: "the diff touches nothing it reads",
            });
            continue;
        }
        admitted.push({
            id: row.id,
            costS: row.costS,
            command: row.command(read),
        });
    }
    return { admitted, refused };
}

/**
 * The test files one hop from `changed`: a test that IS a changed path, or
 * whose own edges (`importsOf`) name one. Edges are node ids as
 * `lib/test-reach.ts` builds them, so a changed path is matched as itself,
 * as its extension-less key (a deleted module) and as its file name (a
 * literal). Sorted.
 */
export function oneHopTests(
    tests: Iterable<string>,
    importsOf: (id: string) => readonly string[],
    changed: readonly string[]
): string[] {
    const seeds = new Set(changed.flatMap(changeSeeds));
    const out: string[] = [];
    for (const test of tests)
        if (seeds.has(test) || importsOf(test).some((d) => seeds.has(d)))
            out.push(test);
    return out.sort();
}

/** Why a test file is in the plan. */
export type TestReason =
    | "changed"
    | "one-hop"
    | "sentinel"
    | "repair"
    | "grammar-guard";

/**
 * Tests a path pattern always owes, however far they sit from the diff
 * (issue #14892): the gold comparison reads hand-written cards through the
 * compiler, more than one import hop from any grammar file. One row per
 * guard; a new one is a row, never a branch in `planGate`.
 */
export const ALWAYS_TESTS: readonly {
    readonly paths: RegExp;
    readonly tests: readonly string[];
}[] = [
    {
        paths: /^convex\/oracle\//,
        tests: [
            "convex/oracle/__tests__/gold.test.ts",
            "convex/oracle/__tests__/goldenFixtures.test.ts",
        ],
    },
];

export interface PlannedTest {
    file: string;
    project: GateProject;
    why: TestReason;
}

export interface GatePlanInput {
    /** Every changed path, deleted ones included. */
    changed: readonly string[];
    /** The changed paths still in the tree (guards read only these). */
    present: readonly string[];
    /** Every test file in the tree with its vitest project. */
    tests: ReadonlyMap<string, GateProject>;
    /** A node's edges, as `reachIndex` builds them. */
    importsOf: (id: string) => readonly string[];
    /** The lane sentinels' files. */
    sentinels: readonly string[];
    /** The test ids a PR body declares it repairs (`parseRepairs`). */
    repairs: readonly string[];
    /** Bot test file → measured cost, ms (`data/bot-test-costs.json`). */
    botCosts: Readonly<Record<string, number>>;
    /** `laneBotBudget` (`tolaria.config.json`). */
    botBudget: Pick<BotBudget, "perFileMs" | "totalMs">;
    /** The guard admission table (default `GUARD_TABLE`). */
    guards?: readonly GuardRow[];
}

/** The Bot job: owed or not, and why. */
export type BotJob =
    | { owed: false; reason: string }
    | {
          owed: true;
          reason: string;
          /** The refit-and-record command, run before the tests. */
          refit: string;
          /** The admitted bot tests, by path. */
          tests: PlannedTest[];
          /** Reached bot tests the budget or the refit leaves out. */
          left: { file: string; reason: string }[];
      };

export interface GatePlan {
    files: string[];
    harness: boolean;
    /** The non-Bot-job tests: one hop, changed, sentinels, repairs. */
    tests: PlannedTest[];
    /** The tsconfig projects the type-check builds. */
    typecheck: string[];
    bot: BotJob;
    guards: { admitted: AdmittedGuard[]; refused: RefusedGuard[] };
    /** One line per reached test the gate leaves to Scheduled Health. */
    skipped: { file: string; reason: string }[];
    /** Declared repairs naming no test file in the tree: a repair claim the
     *  gate cannot require, so `batch:gate` reds on it. */
    unknownRepairs: string[];
}

/** The product's type-check projects (test files excluded). */
export const PRODUCT_TSCONFIGS = [
    "tsconfig.app.gate.json",
    "convex/tsconfig.gate.json",
    "tsconfig.node.json",
] as const;

/** The harness's type-check project (its tests already excluded). */
export const HARNESS_TSCONFIG = "tsconfig.scripts.json";

/** The refit-and-record command of the Bot job. */
export const BOT_REFIT_COMMAND = "bun run bot:refit --derive";

/** The cheap derived-state regeneration: no refit, which is the Bot job's. */
export const DERIVED_COMMAND = "bun run derive:regenerate --no-refit";

/** The test file an id names: `file > suite > test` or a bare file. */
export function testFileOf(id: string): string {
    const at = id.indexOf(" > ");
    return at === -1 ? id : id.slice(0, at);
}

/** Build the gate plan. Pure: every input is data. */
export function planGate(input: GatePlanInput): GatePlan {
    const files = [...input.changed];
    const changedSet = new Set(files);
    const harness = files.some((p) => HARNESS_PATH.test(p));
    const botOwed = files.some(matchesBotGlob);
    const projectOf = (f: string) => input.tests.get(f);

    const planned = new Map<string, PlannedTest>();
    const botReached: string[] = [];
    const skipped: { file: string; reason: string }[] = [];

    for (const file of oneHopTests(
        input.tests.keys(),
        input.importsOf,
        files
    )) {
        const project = projectOf(file)!;
        const why: TestReason = changedSet.has(file) ? "changed" : "one-hop";
        if (WHOLE_TREE_SCANNERS.includes(file))
            skipped.push({
                file,
                reason: "a whole-tree scanner (it reads the whole tree, not the diff; prose, not product) — Scheduled Health's",
            });
        else if (HARNESS_TEST.test(file) && !harness)
            skipped.push({
                file,
                reason: "a harness test, and the diff touches no harness path — Scheduled Health's",
            });
        else if (BOT_PROJECTS.has(project)) {
            if (botOwed) botReached.push(file);
            else if (why === "changed")
                planned.set(file, { file, project, why });
            else
                skipped.push({
                    file,
                    reason: "a bot test one hop from a diff that touches no Bot glob — Scheduled Health's",
                });
        } else planned.set(file, { file, project, why });
    }

    // A declared repair and a sentinel run WHATEVER the walk and the Bot
    // budget say: taken out of the Bot job's candidates, never left by it.
    const always = (file: string, why: TestReason) => {
        const project = projectOf(file);
        if (project === undefined) return;
        const prior = planned.get(file);
        if (prior === undefined || prior.why === "one-hop")
            planned.set(file, { file, project, why });
        const i = botReached.indexOf(file);
        if (i !== -1) botReached.splice(i, 1);
        const j = skipped.findIndex((s) => s.file === file);
        if (j !== -1) skipped.splice(j, 1);
    };
    const unknownRepairs = input.repairs.filter(
        (id) => projectOf(testFileOf(id)) === undefined
    );
    for (const id of input.repairs) always(testFileOf(id), "repair");
    for (const file of input.sentinels)
        if (!WHOLE_TREE_SCANNERS.includes(file)) always(file, "sentinel");
    for (const row of ALWAYS_TESTS)
        if (files.some((p) => row.paths.test(p)))
            for (const file of row.tests) always(file, "grammar-guard");

    let bot: BotJob;
    if (!botOwed)
        bot = {
            owed: false,
            reason: "the diff touches no Bot glob (BOT_GLOBS)",
        };
    else {
        const pins = new Set<string>(BOT_PIN_TESTS);
        const left: { file: string; reason: string }[] = [];
        const candidates = botReached.filter((f) => {
            if (!pins.has(f)) return true;
            left.push({
                file: f,
                reason: "a pin the refit just re-recorded — its assertion is the recording",
            });
            return false;
        });
        const adm = admitByCost(candidates, input.botCosts, input.botBudget);
        for (const o of adm.overFile)
            left.push({
                file: o.file,
                reason: `costs ${formatCost(o.ms)}, over laneBotBudget.perFileS — Scheduled Health's`,
            });
        for (const o of adm.overTotal)
            left.push({
                file: o.file,
                reason: `costs ${formatCost(o.ms)}, past laneBotBudget.totalS once the cheaper files were in — Scheduled Health's`,
            });
        for (const f of adm.unmeasured)
            left.push({
                file: f,
                reason: "unmeasured, and no room left for its presumed cost — Scheduled Health's",
            });
        bot = {
            owed: true,
            reason: `the diff touches the Bot globs: ${files.filter(matchesBotGlob).join(", ")}`,
            refit: BOT_REFIT_COMMAND,
            tests: [...adm.admitted].sort().map((file) => ({
                file,
                project: projectOf(file)!,
                why: changedSet.has(file) ? "changed" : "one-hop",
            })),
            left,
        };
    }

    return {
        files,
        harness,
        tests: [...planned.values()].sort((a, b) =>
            a.file < b.file ? -1 : a.file > b.file ? 1 : 0
        ),
        typecheck: harness
            ? [...PRODUCT_TSCONFIGS, HARNESS_TSCONFIG]
            : [...PRODUCT_TSCONFIGS],
        bot,
        guards: admitGuards(input.present, input.guards ?? GUARD_TABLE),
        skipped,
        unknownRepairs,
    };
}

/** The `--project` flags one gate project needs (`dom` is two projects,
 *  issue #10106). */
export function projectFlags(project: GateProject): string[] {
    return project === "dom"
        ? ["--project", "dom", "--project", "dom-shared"]
        : ["--project", project];
}

/** One shell step of the plan, in the order `check-gate.ts` runs them. */
export interface GateStep {
    id: string;
    command: string;
    /** A vitest step: its failures go through `judgeFailures`. */
    tests: boolean;
}

/** Files per vitest invocation, far under any argument limit. */
const FILES_PER_RUN = 200;

function vitestSteps(
    id: string,
    tests: readonly PlannedTest[],
    env: string
): GateStep[] {
    const steps: GateStep[] = [];
    for (let i = 0; i < tests.length; i += FILES_PER_RUN) {
        const chunk = tests.slice(i, i + FILES_PER_RUN);
        const projects = [...new Set(chunk.map((t) => t.project))].sort();
        const flags = projects.flatMap(projectFlags).join(" ");
        const n = Math.ceil(tests.length / FILES_PER_RUN);
        steps.push({
            id: n === 1 ? id : `${id} ${i / FILES_PER_RUN + 1}/${n}`,
            command: `${env}bunx vitest run ${flags} ${chunk.map((t) => shellQuote(t.file)).join(" ")}`,
            tests: true,
        });
    }
    return steps;
}

/**
 * The plan as shell steps: derived state first (the tree the rest tests),
 * then the refit when the Bot job is owed (the weights the Bot tests read),
 * then the type-check, the guards and the tests.
 */
export function gateSteps(plan: GatePlan): GateStep[] {
    const steps: GateStep[] = [
        { id: "derived", command: DERIVED_COMMAND, tests: false },
    ];
    if (plan.bot.owed)
        steps.push({ id: "bot:refit", command: plan.bot.refit, tests: false });
    steps.push({
        id: "tsc",
        command: `bun run tsc -b ${plan.typecheck.join(" ")} --noEmit --builders ${plan.typecheck.length}`,
        tests: false,
    });
    for (const g of plan.guards.admitted)
        steps.push({ id: g.id, command: g.command, tests: false });
    const bots = plan.tests.filter((t) => BOT_PROJECTS.has(t.project));
    const general = plan.tests.filter((t) => !BOT_PROJECTS.has(t.project));
    steps.push(...vitestSteps("vitest", general, ""));
    const botTests = [...bots, ...(plan.bot.owed ? plan.bot.tests : [])];
    steps.push(...vitestSteps("vitest(bot)", botTests, "TOLARIA_BOT_FAST=1 "));
    return steps;
}

/** The workflow's parallel jobs over one plan (`gate.yml`, ADR 0191 §2). */
export const GATE_JOBS = ["types", "tests", "bot"] as const;
export type GateJob = (typeof GATE_JOBS)[number];

/**
 * The steps ONE job of the gate workflow runs, so the jobs together run the
 * whole plan and each runs alone on its own runner:
 *
 *   - `types` — the type-check and the admitted guards;
 *   - `tests` — the general tests, and the bot tests the diff itself changed
 *     when no Bot job is owed (they read the committed weights);
 *   - `bot` — the Bot job when owed: the refit, then EVERY bot test of the
 *     plan, so none reads weights the refit is still writing elsewhere.
 *
 * Each job regenerates the derived state first, in its own tree; a job with
 * nothing else to run runs nothing.
 */
export function jobSteps(plan: GatePlan, job: GateJob): GateStep[] {
    const mine = gateSteps(plan).filter((s) => {
        if (s.id === "derived") return false;
        const bot = s.id === "bot:refit" || s.id.startsWith("vitest(bot)");
        if (bot) return job === (plan.bot.owed ? "bot" : "tests");
        if (s.tests) return job === "tests";
        return job === "types";
    });
    if (mine.length === 0) return [];
    return [{ id: "derived", command: DERIVED_COMMAND, tests: false }, ...mine];
}

/** How many test files the plan runs, Bot job included. */
export function plannedTestCount(plan: GatePlan): number {
    return plan.tests.length + (plan.bot.owed ? plan.bot.tests.length : 0);
}

// ─────────────────────────────────────────────────────────────────────────
// Already red on the base (ADR 0191 §2)
// ─────────────────────────────────────────────────────────────────────────

/** A PR body line declaring a repair: `Repairs: <file> [> suite > test]`. */
const REPAIR_LINE = /^[ \t]*Repairs:[ \t]*(.+?)[ \t]*$/gim;

/** The test ids a PR body declares it repairs, backticks dropped, unique. */
export function parseRepairs(body: string): string[] {
    const out = new Set<string>();
    for (const m of body.matchAll(REPAIR_LINE)) {
        const id = m[1].replace(/^`+|`+$/g, "").trim();
        if (id !== "") out.add(id);
    }
    return [...out];
}

/** The red-on-base list: Scheduled Health's red-tests file (its `red` ids,
 *  `lib/health-issues.ts` `RedTestsFile`), a JSON array of ids, or one id per
 *  line (`#` comments and blank lines ignored). */
export function parseRedList(text: string): string[] {
    const trimmed = text.trim();
    if (trimmed.startsWith("{")) {
        const red = (JSON.parse(trimmed) as { red?: unknown }).red;
        if (!Array.isArray(red) || red.some((x) => typeof x !== "string"))
            throw new Error(
                "the red-tests file must carry `red`, an array of strings"
            );
        return red as string[];
    }
    if (trimmed.startsWith("[")) {
        const parsed: unknown = JSON.parse(trimmed);
        if (!Array.isArray(parsed) || parsed.some((x) => typeof x !== "string"))
            throw new Error("the red-on-base list must be an array of strings");
        return parsed as string[];
    }
    return trimmed
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "" && !l.startsWith("#"));
}

/**
 * Does list entry `entry` name failing test `id`? Exactly, or as the whole
 * file it is in (`file` names every `file > …`). A whole-file failure (a
 * suite that did not load) is named only by its file.
 */
export function names(entry: string, id: string): boolean {
    return entry === id || id.startsWith(`${entry} > `);
}

export interface FailureVerdict {
    ok: boolean;
    /** Failures that fail the gate. */
    counted: string[];
    /** Failures red on the base and not declared repaired: forgiven. */
    ignored: string[];
    /** Why no failure of the run could be forgiven, when one is. */
    unattributed: string | null;
}

/**
 * The gate's verdict over a run's failures. A failure red on the base is
 * forgiven, unless the PR declares it repairs that test — then the test must
 * pass. A run that died (`unattributed`) forgives nothing: its failures
 * cannot be told apart from a new break.
 */
export function judgeFailures(input: {
    failing: readonly string[];
    redOnBase: readonly string[];
    repairs: readonly string[];
    unattributed?: string | null;
}): FailureVerdict {
    const unattributed = input.unattributed ?? null;
    const counted: string[] = [];
    const ignored: string[] = [];
    for (const id of [...new Set(input.failing)].sort()) {
        const repaired = input.repairs.some((e) => names(e, id));
        const red = input.redOnBase.some((e) => names(e, id));
        if (red && !repaired && unattributed === null) ignored.push(id);
        else counted.push(id);
    }
    return {
        ok: unattributed === null && counted.length === 0,
        counted,
        ignored,
        unattributed,
    };
}

/**
 * The failing test ids of a vitest run's output (`file > suite > test`, or
 * the bare file for a suite that failed to load), and why the run's failures
 * cannot all be attributed, when they cannot: it died, it printed no
 * summary, or it exited non-zero with no FAIL line.
 */
export function failuresOf(
    output: string,
    exitCode: number
): { failing: string[]; unattributed: string | null } {
    const plain = stripAnsi(output);
    const failing = [
        ...new Set(
            failLines(plain).map((l) =>
                l.name === undefined ? l.file : `${l.file} > ${l.name}`
            )
        ),
    ].sort();
    const crash = CRASH_LINE.exec(plain) ?? UNHANDLED_ERROR_LINE.exec(plain);
    let unattributed: string | null = null;
    if (crash) unattributed = `the run died: ${crash[0].trim().slice(0, 200)}`;
    else if (exitCode !== 0 && !/^\s*Test Files\s/m.test(plain))
        unattributed = "the run printed no summary";
    else if (exitCode !== 0 && failing.length === 0)
        unattributed = "the run failed and no FAIL line names a test";
    return { failing, unattributed };
}
