/**
 * Scheduled Health's whole consequence (ADR 0191 §3, issue #12428): a run's
 * result in, tracker actions out. No revert, no bisect, no hold — an issue per
 * failure family, a `still red` comment while it persists, a close when it is
 * green again.
 *
 * A FAILURE FAMILY is the failing step plus the sorted failing test names it
 * groups, hashed into a fingerprint kept in the issue body. Tests are grouped
 * by the unit that fails together — a vitest test FILE, the whole Bot smoke —
 * so two disjoint failures of one run are two issues, and a second test of an
 * already-red file joins the family's issue instead of opening a new one. A
 * step that failed and names no test (a `tsc`, a crash) is a family of its
 * own, keyed by the step alone.
 *
 * An open issue is found again by its fingerprint first, then by a shared
 * failing test (or, for a testless family, the same step): a family whose set
 * grew or shrank keeps its issue, which the comment updates. An open issue no
 * family claims is closed only when the run SAW it green — its test file
 * printed as passing, or its step (a testless or smoke family) run to a
 * verdict — so a run cut short never closes an issue it could not see:
 * `bun run test` stops at its first red suite, and the suites after it said
 * nothing.
 *
 * Everything here is pure: `scripts/health-report.ts` reads the log and the
 * tracker and applies what `planHealthReport` returns.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { BOT_GLOBS, globToRegExp } from "./bot-globs";
import {
    CRASH_LINE,
    failingTestNames,
    stripAnsi,
    UNHANDLED_ERROR_LINE,
    VITEST_FAIL_LINE,
} from "./health-evidence";

/** The label every health issue carries: how the next run finds them. */
export const HEALTH_LABEL = "health-red";

/** The board Priority a new Health issue is born with (owner ruling
 *  2026-12-22, issue #14058). Set once, at creation: a Priority the owner
 *  changes by hand is never written again. */
export const HEALTH_PRIORITY = "P1";

/** The labels a new health issue is filed with, before its area. */
export const HEALTH_ISSUE_LABELS: readonly string[] = [
    "bug",
    "ready-for-agent",
    HEALTH_LABEL,
];

/** The full-suite Bot-against-Bot smoke's step (ADR 0191 §3). */
export const BOT_SMOKE_STEP = "smoke:tier1";

/** The nightly UI walk's step (ADR 0191 §6, issue #12435): its families are
 *  surface families (`lib/ui-nightly.ts`), filed through this same filer by
 *  `bun run ui:nightly-report`, never by `health:report`. */
export const UI_WALK_STEP = "check:ui";

/** Who files a family's issue, and the command that keeps it. */
function filerOf(step: string): { who: string; command: string } {
    return step === UI_WALK_STEP
        ? { who: "The nightly UI walk", command: "ui:nightly-report" }
        : { who: "Scheduled Health", command: "health:report" };
}

/** A red that is already tracked elsewhere and must not count, nor be filed,
 *  while its issue stays open (PRD issue #12421 § Further Notes). */
export interface KnownRed {
    issue: number;
    step: string;
    /** Matches the failing test's name (for the smoke, its matchup). */
    test: RegExp;
    why: string;
}

export const KNOWN_REDS: readonly KnownRed[] = [
    {
        issue: 3590,
        step: BOT_SMOKE_STEP,
        test: /^(?:parallax-replenish vs psychatog|parallax-replenish vs oath-ponza|aluren vs landstill)$/,
        why: "the Bot never leaves an optional loop: three Tier 1 matchups do not terminate",
    },
];

// ─── The log ───────────────────────────────────────────────────────────────

/** One step of a health run, as the log's `===== cmd (exit N) =====` header
 *  and the output under it record it (`lib/health-step.ts`). */
export interface StepRun {
    /** `test`, `check:all`, `smoke:tier1` — the script a `bun run` names. */
    step: string;
    command: string;
    /** null: the step was killed (the header says `exit null`). */
    exit: number | null;
    output: string;
}

const SECTION = /^===== (.+) \(exit (-?\d+|null)\) =====$/gm;

function stepName(command: string): string {
    const run = /^bun run (\S+)/.exec(command);
    if (run) return run[1];
    // The old health's per-project re-run of a failed `test` step.
    const project = /\bvitest run\b.*--project[= ](\S+)/.exec(command);
    if (project) return `retry:${project[1]}`;
    return command;
}

/**
 * The steps of the LAST run a health log records. A log appends every run of
 * its sha, each opening with `worktree:init`; only the last one is the run's
 * verdict.
 */
export function parseHealthLog(text: string): StepRun[] {
    const headers = [...text.matchAll(SECTION)];
    const steps: StepRun[] = headers.map((m, i) => {
        const start = (m.index ?? 0) + m[0].length;
        const end = headers[i + 1]?.index ?? text.length;
        const command = m[1].trim();
        return {
            step: stepName(command),
            command,
            exit: m[2] === "null" ? null : Number(m[2]),
            output: text.slice(start, end),
        };
    });
    let last = 0;
    steps.forEach((s, i) => {
        if (s.step === "worktree:init") last = i;
    });
    return steps.slice(last);
}

// ─── Failures ──────────────────────────────────────────────────────────────

/** One failing test of a run, with the first lines of its failure. */
export interface FailedTest {
    step: string;
    /** `file > suite > test` for vitest, the matchup for the Bot smoke. */
    name: string;
    /** What fails together: the test file, or the step for the smoke. */
    group: string;
    /** The first lines of its failure, colours stripped. */
    excerpt: string;
}

/** A step that failed without a failing test to show for it. */
export interface StepFailure {
    step: string;
    excerpt: string;
}

export interface RunFailures {
    tests: FailedTest[];
    steps: StepFailure[];
    /** Steps that ran to a verdict: a step-level or smoke family of theirs
     *  that no failure claims is green again. A vitest step is judged only
     *  when it passed — `bun run test` chains its suites and stops at the
     *  first red one, so a red step says nothing of the suites after it. */
    judged: string[];
    /** Test files the run printed as passing (`✓ <file> (N tests)`): a test
     *  family's issue is green again only when its file is here. */
    passedFiles: string[];
}

const EXCERPT_LINES = 6;
const TAIL_LINES = 15;

/** The lines under each vitest FAIL line, keyed by `file > name` (by `file`
 *  for a file that failed to load): the failure's own error, up to the next
 *  block. First occurrence with a body. */
function vitestExcerpts(plain: string): Map<string, string> {
    const lines = plain.split("\n");
    const one = new RegExp(VITEST_FAIL_LINE.source);
    const out = new Map<string, string>();
    for (let i = 0; i < lines.length; i++) {
        const m = one.exec(lines[i]);
        if (!m) continue;
        const key = m[4] === undefined ? m[3] : `${m[3]} > ${m[4].trim()}`;
        if (out.has(key)) continue;
        const body: string[] = [];
        for (
            let j = i + 1;
            j < lines.length && body.length < EXCERPT_LINES;
            j++
        ) {
            const line = lines[j];
            if (/⎯{3,}/.test(line) || one.test(line)) break;
            if (line.trim() !== "") body.push(line.trimEnd());
        }
        if (body.length > 0) out.set(key, body.join("\n"));
    }
    return out;
}

function tail(plain: string, n: number): string {
    return plain
        .split("\n")
        .filter((l) => l.trim() !== "")
        .slice(-n)
        .join("\n");
}

/** A vitest file result that passed: ` ✓  proj  file (N tests) 12ms`. */
const PASSED_FILE =
    /^\s*✓\s+(?:\|[^|\n]+\|\s+|[\w@.:/-]+\s+(?=\S+\.(?:test|spec)\.[cm]?[jt]sx?\s))?(\S+\.(?:test|spec)\.[cm]?[jt]sx?)\s+\(/gm;

/** The test files a vitest output prints as passing. */
export function passedTestFiles(output: string): string[] {
    return [
        ...new Set(
            [...stripAnsi(output).matchAll(PASSED_FILE)].map((m) => m[1])
        ),
    ].sort();
}

/** The Bot smoke's FREEZE rows (`lib/tier1-smoke.ts` `smokeRow`). */
function smokeFreezes(plain: string): { name: string; row: string }[] {
    const out: { name: string; row: string }[] = [];
    for (const m of plain.matchAll(/^FREEZE (\S+ vs \S+)\s.*$/gm))
        out.push({ name: m[1], row: m[0].trimEnd() });
    return out;
}

function isVitestStep(s: StepRun): boolean {
    return (
        /^(?:test(?::|$)|retry:)/.test(s.step) || /\bvitest\b/.test(s.command)
    );
}

/**
 * What a run's steps say failed. A vitest project whose re-run passed
 * (`retry:<project>`) clears that project's failures from the `test` step.
 */
export function runFailures(steps: readonly StepRun[]): RunFailures {
    const tests: FailedTest[] = [];
    const failedSteps: StepFailure[] = [];
    const judged: string[] = [];
    const passed = new Set<string>();
    const greenRetries = new Set(
        steps
            .filter((s) => s.step.startsWith("retry:") && s.exit === 0)
            .map((s) => s.step.slice("retry:".length))
    );
    for (const s of steps) {
        if (isVitestStep(s))
            for (const f of passedTestFiles(s.output)) passed.add(f);
        if (s.step.startsWith("retry:")) continue;
        const plain = stripAnsi(s.output);
        if (s.exit === 0) {
            judged.push(s.step);
            continue;
        }
        if (s.step === BOT_SMOKE_STEP) {
            const freezes = smokeFreezes(plain);
            for (const f of freezes)
                tests.push({
                    step: s.step,
                    name: f.name,
                    group: s.step,
                    excerpt: f.row,
                });
            if (/^(?:PASS|FAIL) — /m.test(plain)) judged.push(s.step);
            if (freezes.length === 0)
                failedSteps.push({
                    step: s.step,
                    excerpt: tail(plain, TAIL_LINES),
                });
            continue;
        }
        if (!isVitestStep(s)) {
            judged.push(s.step);
            failedSteps.push({
                step: s.step,
                excerpt: tail(plain, TAIL_LINES),
            });
            continue;
        }
        const excerpts = vitestExcerpts(plain);
        const cleared = new Set<string>();
        const unloaded = new Set<string>();
        for (const m of plain.matchAll(VITEST_FAIL_LINE)) {
            const project = (m[1] ?? m[2])?.trim();
            if (m[4] === undefined) unloaded.add(m[3]);
            else if (project && greenRetries.has(project))
                cleared.add(`${m[3]} > ${m[4].trim()}`);
        }
        const names = failingTestNames(plain).filter((n) => !cleared.has(n));
        for (const name of names)
            tests.push({
                step: s.step,
                name,
                group: name.slice(0, name.indexOf(" > ")),
                excerpt: excerpts.get(name) ?? "",
            });
        // A file that failed to load names no test: the file is the failure.
        for (const file of [...unloaded].sort())
            if (!names.some((n) => n.startsWith(`${file} > `)))
                tests.push({
                    step: s.step,
                    name: file,
                    group: file,
                    excerpt: excerpts.get(file) ?? "",
                });
        const crash =
            CRASH_LINE.exec(plain) ?? UNHANDLED_ERROR_LINE.exec(plain);
        const named = tests.some((t) => t.step === s.step);
        const everyFailureCleared = !named && cleared.size > 0 && !crash;
        if (everyFailureCleared) judged.push(s.step);
        if (crash || (!named && !everyFailureCleared))
            failedSteps.push({
                step: s.step,
                excerpt: crash ? crash[0].trim() : tail(plain, TAIL_LINES),
            });
    }
    return {
        tests,
        steps: failedSteps,
        judged,
        passedFiles: [...passed].sort(),
    };
}

// ─── Families ──────────────────────────────────────────────────────────────

export interface FailureFamily {
    step: string;
    /** The test file, the smoke step, or the step for a testless family. */
    group: string;
    /** Sorted, unique. Empty for a step that failed without naming one. */
    tests: string[];
    fingerprint: string;
    /** `name → first lines`, or the step's output tail under the step. */
    excerpts: { name: string; text: string }[];
}

export function fingerprint(step: string, tests: readonly string[]): string {
    return createHash("sha256")
        .update([step, ...[...tests].sort()].join("\n"))
        .digest("hex")
        .slice(0, 16);
}

/** Whether `test` of `step` is a known red whose issue is still open. */
export function knownRedOf(
    step: string,
    test: string,
    openKnown: ReadonlySet<number>,
    known: readonly KnownRed[] = KNOWN_REDS
): KnownRed | undefined {
    return known.find(
        (k) => k.step === step && k.test.test(test) && openKnown.has(k.issue)
    );
}

export interface Families {
    families: FailureFamily[];
    /** The failing tests a known red covers: listed, never counted. */
    known: { step: string; name: string; issue: number }[];
}

/** A run's failures grouped into families, known reds set apart. */
export function failureFamilies(
    failures: RunFailures,
    openKnown: ReadonlySet<number>,
    known: readonly KnownRed[] = KNOWN_REDS
): Families {
    const groups = new Map<string, FailedTest[]>();
    const knownOut: Families["known"] = [];
    for (const t of failures.tests) {
        const k = knownRedOf(t.step, t.name, openKnown, known);
        if (k) {
            knownOut.push({ step: t.step, name: t.name, issue: k.issue });
            continue;
        }
        const key = `${t.step}\n${t.group}`;
        groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    const families: FailureFamily[] = [];
    for (const members of groups.values()) {
        const tests = [...new Set(members.map((m) => m.name))].sort();
        const { step, group } = members[0];
        families.push({
            step,
            group,
            tests,
            fingerprint: fingerprint(step, tests),
            excerpts: tests.map((name) => ({
                name,
                text: members.find((m) => m.name === name)?.excerpt ?? "",
            })),
        });
    }
    for (const f of failures.steps)
        families.push({
            step: f.step,
            group: f.step,
            tests: [],
            fingerprint: fingerprint(f.step, []),
            excerpts: [{ name: f.step, text: f.excerpt }],
        });
    families.sort((a, b) =>
        `${a.step}\n${a.group}`.localeCompare(`${b.step}\n${b.group}`)
    );
    return { families, known: knownOut };
}

// ─── Area ──────────────────────────────────────────────────────────────────

const BOT_PATTERNS = BOT_GLOBS.map(globToRegExp);

/** The `area:*` a family is stamped with, read from what fails. */
export function familyArea(f: Pick<FailureFamily, "step" | "group">): string {
    if (f.step === BOT_SMOKE_STEP) return "area:game-bot";
    if (f.step === UI_WALK_STEP) return "area:ui-ux";
    const path = f.group;
    if (/(?:^|\/)limited\//.test(path)) return "area:limited-bot";
    if (
        /\.bot\.test\.[cm]?[jt]sx?$/.test(path) ||
        BOT_PATTERNS.some((p) => p.test(path.replace(/__tests__\//, "")))
    )
        return "area:game-bot";
    if (path.startsWith("convex/cards/")) return "area:cards";
    if (path.startsWith("convex/")) return "area:mechanics";
    if (path.startsWith("src/")) return "area:ui-ux";
    if (/^(?:scripts|\.claude|\.github)\//.test(path)) return "area:workflow";
    return "area:infra";
}

// ─── The issue body ────────────────────────────────────────────────────────

/** What the body's marker keeps: how the next run finds the family again. */
export interface FamilyMarker {
    fingerprint: string;
    step: string;
    group: string;
    tests: string[];
    /** The last sha the family was seen red on. */
    lastSha: string;
}

const MARKER_PREFIX = "<!-- tolaria-health-family ";

/** The marker line: JSON with every `>` escaped, so no test name closes the
 *  comment early. */
export function renderMarker(m: FamilyMarker): string {
    return `${MARKER_PREFIX}${JSON.stringify(m).replace(/>/g, "\\u003e")} -->`;
}

export function parseMarker(body: string): FamilyMarker | null {
    const line = body.split(/\r?\n/).find((l) => l.startsWith(MARKER_PREFIX));
    if (!line || !line.endsWith(" -->")) return null;
    try {
        const m = JSON.parse(
            line.slice(MARKER_PREFIX.length, -" -->".length)
        ) as FamilyMarker;
        if (
            typeof m.fingerprint !== "string" ||
            typeof m.step !== "string" ||
            !Array.isArray(m.tests)
        )
            return null;
        return m;
    } catch {
        return null;
    }
}

/** An open health issue, as the tracker returns it. */
export interface OpenHealthIssue {
    number: number;
    createdAt: string;
    marker: FamilyMarker;
}

export interface RunContext {
    sha: string;
    /** ISO time of the run. */
    at: string;
    repo: string;
    /** The sha of the last green run, when one is recorded. */
    lastGreen: string | null;
}

const BODY_MAX = 60_000;

function short(sha: string): string {
    return sha.slice(0, 12);
}

/** A fence the excerpt cannot close from inside. */
function fenced(text: string): string {
    return `~~~~text\n${text.replace(/~{4,}/g, "~~~")}\n~~~~`;
}

export function rangeLine(ctx: RunContext): string {
    return ctx.lastGreen === null
        ? "unknown — no green run recorded"
        : `[\`${short(ctx.lastGreen)}..${short(ctx.sha)}\`](https://github.com/${ctx.repo}/compare/${ctx.lastGreen}...${ctx.sha})`;
}

function familyLabel(f: FailureFamily): string {
    if (f.tests.length === 0)
        return `\`${f.step}\` failed without naming a test`;
    const n = `${f.tests.length} test${f.tests.length === 1 ? "" : "s"}`;
    return f.group === f.step
        ? `\`${f.step}\` · ${n}`
        : `\`${f.group}\` · ${n}`;
}

export function issueTitle(f: FailureFamily): string {
    if (f.step === UI_WALK_STEP)
        return `UI walk red: ${f.group}: ${f.tests.length} cell${f.tests.length === 1 ? "" : "s"}`;
    const what =
        f.tests.length === 0
            ? `${f.step} fails`
            : f.group === f.step
              ? `${f.step}: ${f.tests.length} red`
              : `${f.group.split("/").pop()}: ${f.tests.length} red`;
    return `Health red: ${what}`;
}

/** The surfaces a UI family's cells name (`<surface> @ <viewport>…`). */
function uiSurfacesOf(tests: readonly string[]): string[] {
    return [...new Set(tests.map((t) => t.split(" @ ")[0]))].sort();
}

function testList(tests: readonly string[]): string {
    return tests.map((t) => `- \`${t.replace(/`/g, "'")}\``).join("\n");
}

/** Repo paths a failure's excerpts name, in first-seen order (issue #14058). */
function excerptFiles(f: FailureFamily): string[] {
    const seen = new Set<string>();
    for (const e of f.excerpts) {
        for (const m of e.text.matchAll(
            /(?:^|[\s"'`(])((?:scripts|convex|src|docs|\.github)\/[\w./@-]+\.(?:json|[cm]?[jt]sx?|md|ya?ml)(?![\w.]))/g
        )) {
            if (existsSync(m[1])) seen.add(m[1]);
            if (seen.size >= 5) return [...seen];
        }
    }
    return [...seen];
}

/** The script file a `bun run <step>` names in package.json, if any. */
function stepScriptFiles(step: string): string[] {
    try {
        const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
            scripts?: Record<string, string>;
        };
        const cmd = pkg.scripts?.[step] ?? "";
        return [
            ...new Set(
                [...cmd.matchAll(/\bscripts\/[\w./-]+\.[cm]?[jt]s\b/g)]
                    .map((m) => m[0])
                    .filter((p) => existsSync(p))
            ),
        ];
    } catch {
        return [];
    }
}

/**
 * The `Target files` a Health issue declares (issue #14058): the test file
 * the family names; else, for the UI walk, the surface table; else the files
 * its output names; else the script behind its step. Never empty for a
 * family that names a step: an issue with no files runs solo in the queue.
 */
function targetFiles(f: FailureFamily): string[] {
    if (f.group !== f.step && /\.[cm]?[jt]sx?$/.test(f.group)) return [f.group];
    if (f.step === UI_WALK_STEP) return ["scripts/ui-gate/surfaces.ts"];
    const named = excerptFiles(f);
    if (named.length > 0) return named;
    return stepScriptFiles(f.step);
}

export function issueBody(f: FailureFamily, ctx: RunContext): string {
    const marker = renderMarker({
        fingerprint: f.fingerprint,
        step: f.step,
        group: f.group,
        tests: f.tests,
        lastSha: ctx.sha,
    });
    const head = [
        marker,
        "## What is red",
        "",
        `${filerOf(f.step).who} found this red on \`${short(ctx.sha)}\` (${ctx.at}): ${familyLabel(f)}.`,
        "",
        `- **step:** \`${f.step}\``,
        `- **fingerprint:** \`${f.fingerprint}\``,
        `- **commits since the last green run:** ${rangeLine(ctx)}`,
        "",
    ];
    if (f.tests.length > 0)
        head.push("### Failing tests", "", testList(f.tests), "");
    const files = targetFiles(f);
    const foot = [
        "## What to do",
        "",
        f.step === UI_WALK_STEP
            ? `Repair forward: make every cell above pass on the base branch (ADR 0191 §6). \`bun run check:ui --surface=${uiSurfacesOf(f.tests).join(",")}\` walks them by hand. \`bun run ui:nightly-report\` (issue #12435) comments here while the family stays red and closes this issue when a night walks it green.`
            : "Repair forward: make the family pass on the base branch. No revert, no bisect (ADR 0191 §3) — read the commit range above for the cause. `bun run health:report` (issue #12428) comments here while the family stays red and closes this issue when a run sees it green.",
        "",
        ...(files.length > 0 ? ["## Target files", "", ...files, ""] : []),
    ].join("\n");
    const room = BODY_MAX - head.join("\n").length - foot.length - 200;
    const excerpts: string[] = [];
    let used = 0;
    for (const e of f.excerpts) {
        if (e.text === "") continue;
        const block = `**${e.name.replace(/`/g, "'")}**\n\n${fenced(e.text)}\n`;
        if (used + block.length > room) {
            excerpts.push(
                `_… ${f.excerpts.length - excerpts.length} more not shown_\n`
            );
            break;
        }
        excerpts.push(block);
        used += block.length;
    }
    return [
        ...head,
        ...(excerpts.length > 0
            ? ["### First lines of each failure", "", ...excerpts]
            : []),
        foot,
    ].join("\n");
}

// ─── The plan ──────────────────────────────────────────────────────────────

export type HealthAction =
    | {
          kind: "create";
          family: FailureFamily;
          title: string;
          body: string;
          labels: string[];
          /** The board Priority it is born with; set once, at creation. */
          priority: typeof HEALTH_PRIORITY;
      }
    | {
          kind: "comment";
          issue: number;
          family: FailureFamily;
          comment: string;
          /** The title and body for the family as this run sees it, the
           *  marker moved to this run. */
          title: string;
          body: string;
      }
    | { kind: "close"; issue: number; comment: string };

export interface HealthReport {
    sha: string;
    at: string;
    /** Red tests that count (known reds excluded); a testless family is one. */
    count: number;
    families: number;
    known: Families["known"];
    /** When the oldest red that counts was first filed; null when none is. */
    oldestSince: string | null;
    oldestIssue: number | null;
}

export interface HealthPlan {
    actions: HealthAction[];
    report: HealthReport;
}

function intersects(a: readonly string[], b: readonly string[]): boolean {
    const set = new Set(a);
    return b.some((x) => set.has(x));
}

function matches(issue: OpenHealthIssue, f: FailureFamily): boolean {
    const m = issue.marker;
    if (m.step !== f.step) return false;
    if (f.tests.length === 0 || m.tests.length === 0)
        return f.tests.length === 0 && m.tests.length === 0;
    return intersects(m.tests, f.tests);
}

/** Whether the run saw an unclaimed family green: its test file printed as
 *  passing, or — for a step-level or smoke family — its step judged. */
function seenGreen(m: FamilyMarker, failures: RunFailures): boolean {
    return m.tests.length > 0 && m.group !== m.step
        ? failures.passedFiles.includes(m.group)
        : failures.judged.includes(m.step);
}

function stillRedComment(
    issue: OpenHealthIssue,
    f: FailureFamily,
    ctx: RunContext
): string {
    const added = f.tests.filter((t) => !issue.marker.tests.includes(t));
    const gone = issue.marker.tests.filter((t) => !f.tests.includes(t));
    return [
        `**still red** on \`${short(ctx.sha)}\` (${ctx.at}) — ${familyLabel(f)}.`,
        ...(added.length > 0 ? ["", "Newly red:", testList(added)] : []),
        ...(gone.length > 0 ? ["", "Green again:", testList(gone)] : []),
        "",
        `Commits since the last green run: ${rangeLine(ctx)}`,
    ].join("\n");
}

/**
 * The tracker actions of one run: a family with no open issue is created, a
 * family found again is commented (once per sha), an open issue no family
 * claims is closed when its step was judged.
 */
export function planHealthReport(input: {
    ctx: RunContext;
    failures: RunFailures;
    open: readonly OpenHealthIssue[];
    openKnown: ReadonlySet<number>;
    known?: readonly KnownRed[];
}): HealthPlan {
    const { ctx, failures, open } = input;
    const { families, known } = failureFamilies(
        failures,
        input.openKnown,
        input.known
    );
    const actions: HealthAction[] = [];
    const used = new Set<number>();
    const since: { at: string; issue: number | null }[] = [];
    const claim = (f: FailureFamily): OpenHealthIssue | undefined =>
        open.find(
            (i) => !used.has(i.number) && i.marker.fingerprint === f.fingerprint
        ) ?? open.find((i) => !used.has(i.number) && matches(i, f));
    for (const f of families) {
        const issue = claim(f);
        if (issue === undefined) {
            actions.push({
                kind: "create",
                family: f,
                title: issueTitle(f),
                body: issueBody(f, ctx),
                labels: [...HEALTH_ISSUE_LABELS, familyArea(f)],
                priority: HEALTH_PRIORITY,
            });
            since.push({ at: ctx.at, issue: null });
            continue;
        }
        used.add(issue.number);
        since.push({ at: issue.createdAt, issue: issue.number });
        if (issue.marker.lastSha === ctx.sha) continue;
        actions.push({
            kind: "comment",
            issue: issue.number,
            family: f,
            comment: stillRedComment(issue, f, ctx),
            title: issueTitle(f),
            body: issueBody(f, ctx),
        });
    }
    for (const issue of open) {
        if (used.has(issue.number)) continue;
        if (!seenGreen(issue.marker, failures)) continue;
        actions.push({
            kind: "close",
            issue: issue.number,
            comment: `**green again** on \`${short(ctx.sha)}\` (${ctx.at}): no test of this family failed at \`${issue.marker.step}\`. Closed by \`bun run ${filerOf(issue.marker.step).command}\`.`,
        });
    }
    const oldest = [...since].sort((a, b) => a.at.localeCompare(b.at))[0];
    return {
        actions,
        report: {
            sha: ctx.sha,
            at: ctx.at,
            count: families.reduce(
                (n, f) => n + Math.max(1, f.tests.length),
                0
            ),
            families: families.length,
            known,
            oldestSince: oldest?.at ?? null,
            oldestIssue: oldest?.issue ?? null,
        },
    };
}

// ─── The red list the gate planner reads ───────────────────────────────────

/** Written on every run; the gate planner reads `red`, the next run reads
 *  `lastGreen`. */
export interface RedTestsFile {
    sha: string;
    at: string;
    /** Every test red on `sha`, known reds included: a PR is not charged
     *  for any of them. `file > suite > test`, or `<step> > <matchup>`. */
    red: string[];
    /** Steps that failed without naming a test. */
    redSteps: string[];
    known: Families["known"];
    lastGreen: { sha: string; at: string } | null;
}

export function redTestsFile(input: {
    ctx: RunContext;
    failures: RunFailures;
    known: Families["known"];
    previous: RedTestsFile | null;
}): RedTestsFile {
    const { ctx, failures } = input;
    const red = [
        ...new Set(
            failures.tests.map((t) =>
                t.group === t.step ? `${t.step} > ${t.name}` : t.name
            )
        ),
    ].sort();
    const redSteps = [...new Set(failures.steps.map((s) => s.step))].sort();
    // A run red only on known reds is green for the commit range: the range
    // must start somewhere while a tracked red stands.
    const isKnown = new Set(input.known.map((k) => `${k.step} > ${k.name}`));
    const green = red.every((t) => isKnown.has(t)) && redSteps.length === 0;
    return {
        sha: ctx.sha,
        at: ctx.at,
        red,
        redSteps,
        known: input.known,
        lastGreen: green
            ? { sha: ctx.sha, at: ctx.at }
            : (input.previous?.lastGreen ?? null),
    };
}

function duration(ms: number): string {
    const h = Math.floor(ms / 3_600_000);
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
}

/** The run report's line: how many tests are red and how long the oldest. */
export function reportLine(r: HealthReport, now: number): string {
    const knownPart =
        r.known.length > 0
            ? ` · known, not counted: ${r.known.length} (${[...new Set(r.known.map((k) => `issue #${k.issue}`))].join(", ")})`
            : "";
    if (r.count === 0) return `health:report: green — 0 red${knownPart}`;
    const age =
        r.oldestSince === null
            ? ""
            : ` · oldest red for ${duration(Math.max(0, now - Date.parse(r.oldestSince)))}${r.oldestIssue === null ? " (filed now)" : ` (issue #${r.oldestIssue})`}`;
    return `health:report: ${r.count} red in ${r.families} famil${r.families === 1 ? "y" : "ies"}${age}${knownPart}`;
}
