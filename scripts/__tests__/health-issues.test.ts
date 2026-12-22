import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
    fingerprint,
    parseHealthLog,
    parseMarker,
    planHealthReport,
    redTestsFile,
    reportLine,
    runFailures,
    type HealthAction,
    type OpenHealthIssue,
    type RunContext,
    type RunFailures,
    type StepRun,
} from "../lib/health-issues";
import { smokeRow, type SmokeResult } from "../lib/tier1-smoke";

// Scheduled Health files one issue per failure family (ADR 0191 §3,
// issue #12428): failures + open issues in, create / comment / close out.

const ROOT = join(__dirname, "..", "..");
const FIXTURE = join(__dirname, "fixtures", "health-red-2f011fe524f8.log");
/** The recorded log keeps vitest's colours, written as the text `\u001b`:
 *  a raw ESC byte makes the file binary to grep (source-control-bytes.test.ts,
 *  issue #2221). Decoded here, so the parser still reads a coloured log. */
function recordedLog(): string {
    return readFileSync(FIXTURE, "utf8").replaceAll("\\u001b", "\u001b");
}

const A = "convex/gre/__tests__/a.test.ts > suite > fails";
const A2 = "convex/gre/__tests__/a.test.ts > suite > also fails";
const B = "src/lib/__tests__/b.test.ts > b > breaks";

function ctx(
    sha: string,
    at: string,
    lastGreen: string | null = null
): RunContext {
    return { sha, at, repo: "owner/repo", lastGreen };
}

/** A vitest `test` step that failed with `names` (FAIL blocks + summary). */
/** A vitest `test` step that failed with `names` (FAIL blocks + summary),
 *  printing each of `passing` as a passed file. */
function testStep(
    names: readonly string[],
    passing: readonly string[] = []
): StepRun {
    const passed = passing
        .map((f) => ` ✓  node  ${f} (3 tests) 12ms\n`)
        .join("");
    const blocks = names
        .map(
            (n) =>
                ` FAIL  |node| ${n}\nAssertionError: expected 1 to be 2\n ❯ ${n.split(" > ")[0]}:1:1\n`
        )
        .join("\n");
    return {
        step: "test",
        command: "bun run test",
        exit: names.length > 0 ? 1 : 0,
        output: `${passed}\n⎯⎯⎯ Failed Tests ${names.length} ⎯⎯⎯\n\n${blocks}\n Test Files  ${names.length} failed | 9 passed (10)\n      Tests  ${names.length} failed | 90 passed (99)\n`,
    };
}

function failuresOf(
    names: readonly string[],
    passing: readonly string[] = []
): RunFailures {
    return runFailures([testStep(names, passing)]);
}

/** The open issue a `create` action becomes on the tracker. */
function filed(
    a: HealthAction,
    number: number,
    createdAt: string
): OpenHealthIssue {
    if (a.kind !== "create")
        throw new Error(`expected a create, got ${a.kind}`);
    const marker = parseMarker(a.body);
    if (marker === null) throw new Error("the created body carries no marker");
    return { number, createdAt, marker };
}

function kinds(actions: readonly HealthAction[]): string[] {
    return actions.map((a) =>
        a.kind === "create" ? "create" : `${a.kind} #${a.issue}`
    );
}

describe("health:report plans tracker actions from a run (issue #12428)", () => {
    it("a new family is created as a bug, ready-for-agent, stamped with its area, no board Priority (issue #13737)", () => {
        const plan = planHealthReport({
            ctx: ctx("bbbbbbbbbbbb", "2026-12-13T09:00:00Z", "aaaaaaaaaaaa"),
            failures: failuresOf([A]),
            open: [],
            openKnown: new Set(),
        });
        expect(plan.actions).toHaveLength(1);
        const [a] = plan.actions;
        if (a.kind !== "create") throw new Error(a.kind);
        expect(a.labels).toEqual([
            "bug",
            "ready-for-agent",
            "health-red",
            "area:mechanics",
        ]);
        expect(a.priority).toBe("P1");
        expect(a.body).toContain(`\`${A}\``);
        expect(a.body).toContain("AssertionError: expected 1 to be 2");
        expect(a.body).toContain(
            "https://github.com/owner/repo/compare/aaaaaaaaaaaa...bbbbbbbbbbbb"
        );
        expect(parseMarker(a.body)?.fingerprint).toBe(fingerprint("test", [A]));
    });

    it("a guard step that names no test still declares Target files (issue #14058)", () => {
        const plan = planHealthReport({
            ctx: ctx("bbbbbbbbbbbb", "2026-12-22T09:00:00Z"),
            failures: runFailures([
                {
                    step: "check:ts",
                    command: "bun run check:ts",
                    exit: 1,
                    output: "error TS2304 in scripts/lib/queue-plan.ts(10,1)\n",
                },
            ]),
            open: [],
            openKnown: new Set(),
        });
        const [a] = plan.actions;
        if (a.kind !== "create") throw new Error(a.kind);
        expect(a.body).toMatch(
            /## Target files\n\nscripts\/lib\/queue-plan\.ts/
        );
    });

    it("a UI walk family declares the surface table as Target files (issue #14058)", () => {
        const plan = planHealthReport({
            ctx: ctx("bbbbbbbbbbbb", "2026-12-22T09:00:00Z"),
            failures: runFailures([
                {
                    step: "check:ui",
                    command: "bun run check:ui",
                    exit: 1,
                    output: "FAIL board @ desktop: layout\n",
                },
            ]),
            open: [],
            openKnown: new Set(),
        });
        const [a] = plan.actions;
        if (a.kind !== "create") throw new Error(a.kind);
        expect(a.body).toMatch(
            /## Target files\n\nscripts\/ui-gate\/surfaces\.ts/
        );
    });

    it("two runs with the same failures produce one issue and one comment", () => {
        const first = planHealthReport({
            ctx: ctx("111111111111", "2026-12-13T06:00:00Z"),
            failures: failuresOf([A]),
            open: [],
            openKnown: new Set(),
        });
        expect(kinds(first.actions)).toEqual(["create"]);
        const issue = filed(first.actions[0], 7, "2026-12-13T06:05:00Z");
        const second = planHealthReport({
            ctx: ctx("222222222222", "2026-12-13T09:00:00Z"),
            failures: failuresOf([A]),
            open: [issue],
            openKnown: new Set(),
        });
        expect(kinds(second.actions)).toEqual(["comment #7"]);
        const [c] = second.actions;
        if (c.kind !== "comment") throw new Error(c.kind);
        expect(c.comment).toMatch(/^\*\*still red\*\* on `222222222222`/);
        expect(parseMarker(c.body)?.lastSha).toBe("222222222222");
        // The same sha judged again comments nothing.
        const again = planHealthReport({
            ctx: ctx("222222222222", "2026-12-13T09:30:00Z"),
            failures: failuresOf([A]),
            open: [{ ...issue, marker: parseMarker(c.body)! }],
            openKnown: new Set(),
        });
        expect(again.actions).toEqual([]);
    });

    it("two disjoint failures in one run produce two issues", () => {
        const plan = planHealthReport({
            ctx: ctx("333333333333", "2026-12-13T09:00:00Z"),
            failures: failuresOf([A, B]),
            open: [],
            openKnown: new Set(),
        });
        expect(kinds(plan.actions)).toEqual(["create", "create"]);
        const areas = plan.actions.map((a) =>
            a.kind === "create" ? a.labels.at(-1) : ""
        );
        expect(areas).toEqual(["area:mechanics", "area:ui-ux"]);
        expect(plan.report).toMatchObject({ count: 2, families: 2 });
    });

    it("a family that grows keeps its issue; one green again is closed", () => {
        const a = filed(
            planHealthReport({
                ctx: ctx("111111111111", "2026-12-12T09:00:00Z"),
                failures: failuresOf([A]),
                open: [],
                openKnown: new Set(),
            }).actions[0],
            7,
            "2026-12-12T09:05:00Z"
        );
        const b = filed(
            planHealthReport({
                ctx: ctx("111111111111", "2026-12-12T09:00:00Z"),
                failures: failuresOf([B]),
                open: [],
                openKnown: new Set(),
            }).actions[0],
            8,
            "2026-12-12T09:06:00Z"
        );
        const plan = planHealthReport({
            ctx: ctx("444444444444", "2026-12-13T09:00:00Z"),
            failures: failuresOf([A, A2], ["src/lib/__tests__/b.test.ts"]),
            open: [a, b],
            openKnown: new Set(),
        });
        expect(kinds(plan.actions)).toEqual(["comment #7", "close #8"]);
        const [c] = plan.actions;
        if (c.kind !== "comment") throw new Error(c.kind);
        expect(c.comment).toContain(`Newly red:\n- \`${A2}\``);
        expect(parseMarker(c.body)?.tests).toEqual([A2, A].sort());
        expect(plan.report).toMatchObject({
            count: 2,
            oldestIssue: 7,
            oldestSince: "2026-12-12T09:05:00Z",
        });
        expect(
            reportLine(plan.report, Date.parse("2026-12-13T10:05:00Z"))
        ).toBe(
            "health:report: 2 red in 1 family · oldest red for 1d 1h (issue #7)"
        );
    });

    it("a step the run never judged closes nothing", () => {
        const open = filed(
            planHealthReport({
                ctx: ctx("111111111111", "2026-12-12T09:00:00Z"),
                failures: failuresOf([A]),
                open: [],
                openKnown: new Set(),
            }).actions[0],
            7,
            "2026-12-12T09:05:00Z"
        );
        // `check:all` failed, so `test` never ran: its issue stays open.
        const failures = runFailures([
            {
                step: "check:all",
                command: "bun run check:all",
                exit: 1,
                output: "tsc: error TS2322\n",
            },
        ]);
        const plan = planHealthReport({
            ctx: ctx("555555555555", "2026-12-13T09:00:00Z"),
            failures,
            open: [open],
            openKnown: new Set(),
        });
        expect(kinds(plan.actions)).toEqual(["create"]);
        expect(plan.actions[0]).toMatchObject({
            title: "Health red: check:all fails",
        });
    });

    it("the known red of issue #3590 is listed as known and excluded from the count", () => {
        const result = (
            deckSeat0: string,
            deckSeat1: string,
            reason: SmokeResult["reason"]
        ): SmokeResult =>
            ({
                deckSeat0,
                deckSeat1,
                reason,
                turns: 10,
                plies: 2000,
                seconds: 411,
            }) as SmokeResult;
        const rows = [
            result("parallax-replenish", "psychatog", "max-plies"),
            result("parallax-replenish", "oath-ponza", "timeout"),
            result("aluren", "landstill", "timeout"),
            result("sligh", "stompy", "timeout"),
            result("burn", "zoo", "life"),
        ].map(smokeRow);
        const failures = runFailures([
            {
                step: "smoke:tier1",
                command: "bun run smoke:tier1",
                exit: 1,
                output: `${rows.join("\n")}\n\nFAIL — 4/5 games ended on a harness guard\n`,
            },
        ]);
        const plan = planHealthReport({
            ctx: ctx("666666666666", "2026-12-13T09:00:00Z"),
            failures,
            open: [],
            openKnown: new Set([3590]),
        });
        expect(plan.report.known.map((k) => [k.name, k.issue])).toEqual([
            ["parallax-replenish vs psychatog", 3590],
            ["parallax-replenish vs oath-ponza", 3590],
            ["aluren vs landstill", 3590],
        ]);
        expect(plan.report.count).toBe(1);
        expect(kinds(plan.actions)).toEqual(["create"]);
        expect(
            parseMarker((plan.actions[0] as { body: string }).body)?.tests
        ).toEqual(["sligh vs stompy"]);
        expect(
            reportLine(plan.report, Date.parse("2026-12-13T09:00:00Z"))
        ).toContain("known, not counted: 3 (issue #3590)");
        // Its issue closed, the same freezes count and are filed.
        const closed = planHealthReport({
            ctx: ctx("666666666666", "2026-12-13T09:00:00Z"),
            failures,
            open: [],
            openKnown: new Set(),
        });
        expect(closed.report).toMatchObject({ count: 4, known: [] });
    });

    it("an issue whose test file the run never printed as passing stays open", () => {
        const open = filed(
            planHealthReport({
                ctx: ctx("111111111111", "2026-12-12T09:00:00Z"),
                failures: failuresOf([B]),
                open: [],
                openKnown: new Set(),
            }).actions[0],
            8,
            "2026-12-12T09:05:00Z"
        );
        // `bun run test` stopped at a red suite before B's: B said nothing.
        const cut = planHealthReport({
            ctx: ctx("999999999999", "2026-12-13T09:00:00Z"),
            failures: failuresOf([A]),
            open: [open],
            openKnown: new Set(),
        });
        expect(kinds(cut.actions)).toEqual(["create"]);
        const seen = planHealthReport({
            ctx: ctx("999999999999", "2026-12-13T09:00:00Z"),
            failures: failuresOf([A], ["src/lib/__tests__/b.test.ts"]),
            open: [open],
            openKnown: new Set(),
        });
        expect(kinds(seen.actions)).toEqual(["create", "close #8"]);
    });

    it("a file that failed to load is a failure of its own, beside a named one", () => {
        const step = testStep([A]);
        step.output += `\n⎯⎯⎯ Failed Suites 1 ⎯⎯⎯\n\n FAIL  |node| src/lib/__tests__/c.test.ts [ src/lib/__tests__/c.test.ts ]\nError: Cannot find module './gone'\n`;
        const failures = runFailures([step]);
        expect(failures.tests.map((t) => t.name)).toEqual([
            A,
            "src/lib/__tests__/c.test.ts",
        ]);
        const plan = planHealthReport({
            ctx: ctx("aaaaaaaaaaab", "2026-12-13T09:00:00Z"),
            failures,
            open: [],
            openKnown: new Set(),
        });
        expect(kinds(plan.actions)).toEqual(["create", "create"]);
        expect((plan.actions[1] as { body: string }).body).toContain(
            "Error: Cannot find module './gone'"
        );
    });

    it("a marker survives a body saved with CRLF line endings", () => {
        const [a] = planHealthReport({
            ctx: ctx("111111111111", "2026-12-12T09:00:00Z"),
            failures: failuresOf([A]),
            open: [],
            openKnown: new Set(),
        }).actions;
        const body = (a as { body: string }).body.replace(/\n/g, "\r\n");
        expect(parseMarker(body)?.tests).toEqual([A]);
    });

    it("the red list names every red test, known ones included, and carries the last green forward", () => {
        const red = redTestsFile({
            ctx: ctx("777777777777", "2026-12-13T09:00:00Z"),
            failures: failuresOf([B, A]),
            known: [],
            previous: {
                sha: "x",
                at: "x",
                red: [],
                redSteps: [],
                known: [],
                lastGreen: { sha: "aaaaaaaaaaaa", at: "2026-12-12T00:00:00Z" },
            },
        });
        expect(red.red).toEqual([A, B]);
        expect(red.lastGreen?.sha).toBe("aaaaaaaaaaaa");
        const green = redTestsFile({
            ctx: ctx("888888888888", "2026-12-13T12:00:00Z"),
            failures: failuresOf([]),
            known: [],
            previous: red,
        });
        expect(green).toMatchObject({
            red: [],
            lastGreen: { sha: "888888888888" },
        });
        // Red only on a known red: listed red, yet green for the range.
        const knownOnly = redTestsFile({
            ctx: ctx("999999999999", "2026-12-13T15:00:00Z"),
            failures: {
                tests: [
                    {
                        step: "smoke:tier1",
                        name: "aluren vs landstill",
                        group: "smoke:tier1",
                        excerpt: "",
                    },
                ],
                steps: [],
                judged: [],
                passedFiles: [],
            },
            known: [
                {
                    step: "smoke:tier1",
                    name: "aluren vs landstill",
                    issue: 3590,
                },
            ],
            previous: green,
        });
        expect(knownOnly).toMatchObject({
            red: ["smoke:tier1 > aluren vs landstill"],
            lastGreen: { sha: "999999999999" },
        });
    });
});

describe("health:report reads a recorded health log (issue #12428)", () => {
    it("takes the last run's steps and its failing test", () => {
        const steps = parseHealthLog(recordedLog());
        expect(steps.map((s) => `${s.step}:${s.exit}`)).toContain("test:1");
        const f = runFailures(steps);
        expect(f.tests.map((t) => t.name)).toEqual([
            "convex/gre/__tests__/dreadnought-stifle.bot.test.ts > choice nodes — Stifle + Phyrexian Dreadnought (issue #1425) > a PROTECTED Dreadnought (Stifle in hand) is valued far above a naked one",
        ]);
        expect(f.steps).toEqual([]);
    });

    let dir: string | null = null;
    afterEach(() => {
        if (dir)
            rmSync(dir, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 100,
            });
        dir = null;
    });

    it("--dry-run prints the issue it would file and writes nothing", () => {
        dir = mkdtempSync(join(tmpdir(), "health-report-test-"));
        const out = join(dir, "red-tests.json");
        const log = join(dir, "health.log");
        writeFileSync(log, recordedLog());
        const r = spawnSync(
            "bun",
            [
                "scripts/health-report.ts",
                "--log",
                log,
                "--sha",
                "2f011fe524f8",
                "--at",
                "2026-12-13T09:00:00Z",
                "--out",
                out,
                "--dry-run",
                "--offline",
            ],
            { cwd: ROOT, encoding: "utf8", timeout: 30_000 }
        );
        expect(r.status, `${r.signal ?? ""}\n${r.stderr}`).toBe(0);
        expect(r.stdout).toContain(
            "=== would CREATE: Health red: dreadnought-stifle.bot.test.ts: 1 red"
        );
        expect(r.stdout).toContain(
            "labels: bug, ready-for-agent, health-red, area:game-bot"
        );
        expect(r.stdout).toContain(
            "AssertionError: expected 5.736943500000042 to be greater than 229.51305649999995"
        );
        expect(r.stdout).toContain("health:report: 1 red in 1 family");
        expect(() => readFileSync(out)).toThrow();
    });
});
