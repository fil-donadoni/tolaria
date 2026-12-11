import { describe, it, expect } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BASE_BRANCH, RELEASE_BRANCH } from "../lib/branches";
import { CORPUS_EXCLUSION_ENV } from "../lib/corpus-exclusion";
import { decodeStatus } from "../lib/health-verdict-store";
import {
    DEFAULT_FIX_ATTEMPTS,
    HEALTH_GATE_ARGS,
    loopDecision,
    repairQueueStep,
    parseFixBound,
    parseShaArg,
    promotableShaRefusal,
    publishVerdict,
    pushRefusal,
    reconcileRecord,
    recordRoot,
    releaseDecision,
    skippedBrowserProof,
    type HealthRecord,
    type LoopInputs,
} from "../release";
import { issueWorktree } from "../lib/issue-worktree";
import {
    githubVerdictStore,
    type GhRunner,
    type Verdict,
} from "../lib/health-verdict-store";

/**
 * `bun run release` (ADR 0116) — the one decision it makes is pure: the
 * release branch moves iff the last health record is GREEN and is about the
 * exact base tip being promoted. Everything else is git plumbing.
 */
describe("release refuses a Contained RED tip (ADR 0163 §6, issue #8074)", () => {
    const tip = "a".repeat(40);
    const stored = decodeStatus({
        sha: tip,
        state: "failure",
        description:
            "RED · test:bot · huawei · contained · tests: scripts/__tests__/a.test.ts",
        targetUrl: null,
        createdAt: null,
    });

    it("the store's Contained RED wins over this machine's green record, and refuses", () => {
        expect(stored?.redClass).toBe("contained");
        const d = releaseDecision(
            tip,
            reconcileRecord(tip, { sha: tip, status: "green" }, stored)
        );
        expect(d).toMatchObject({ kind: "refuse", red: true });
    });
});

describe("release — releaseDecision", () => {
    const tip = "a".repeat(40);
    const other = "b".repeat(40);
    const green: HealthRecord = { sha: tip, status: "green" };

    it("releases a green record on the base tip", () => {
        expect(releaseDecision(tip, green)).toEqual({
            kind: "release",
            sha: tip,
        });
    });

    it("refuses when no health record exists", () => {
        const d = releaseDecision(tip, null);
        expect(d.kind).toBe("refuse");
    });

    it("refuses a green record about a DIFFERENT sha — an older tip's green is not this tip's", () => {
        const d = releaseDecision(tip, { ...green, sha: other });
        expect(d.kind).toBe("refuse");
        expect(d.kind === "refuse" && d.reason).toMatch(/not the base tip/);
    });

    it("refuses a red record and names the failed step and log", () => {
        const d = releaseDecision(tip, {
            sha: tip,
            status: "red",
            failedStep: "test",
            log: "/x/health.log",
        });
        expect(d.kind).toBe("refuse");
        expect(d.kind === "refuse" && d.reason).toMatch(/RED/);
        expect(d.kind === "refuse" && d.reason).toMatch(/failed at test/);
        expect(d.kind === "refuse" && d.reason).toMatch(/health\.log/);
    });

    it("refuses an INFRA record as unrepairable — no fixer for a tip never shown wrong (issue #4938)", () => {
        const d = releaseDecision(tip, {
            sha: tip,
            status: "infra",
            failedStep: "test",
        });
        expect(d).toEqual({
            kind: "refuse",
            reason: expect.stringMatching(/INFRA/),
            red: false,
        });
    });

    it("promotes on an INFRA at a browser step: it measured nothing, and the offline gates passed (issue #8760)", () => {
        const infra: HealthRecord = {
            sha: tip,
            status: "infra",
            failedStep: "check:game-download",
        };
        expect(releaseDecision(tip, infra)).toEqual({
            kind: "release",
            sha: tip,
        });
        expect(pushRefusal(tip, infra)).toBeNull();
        expect(skippedBrowserProof(infra)).toBe("check:game-download");
        // A verdict only the store holds reads the same way.
        expect(
            releaseDecision(
                tip,
                reconcileRecord(tip, null, {
                    sha: tip,
                    status: "infra",
                    step: "check:game-download",
                })
            )
        ).toEqual({ kind: "release", sha: tip });
    });

    it("still refuses what is no skipped browser proof (issue #8760)", () => {
        const at = (failedStep?: string) => ({ failedStep, sha: tip });
        // The tree failed the browser step: a RED, handed to the fixer.
        expect(
            releaseDecision(tip, {
                ...at("check:game-download"),
                status: "red",
            })
        ).toMatchObject({ kind: "refuse", red: true });
        // An INFRA before the browser step ran: nothing proves the offline half.
        for (const step of ["test", "worktree:init", undefined]) {
            const infra: HealthRecord = { ...at(step), status: "infra" };
            expect(skippedBrowserProof(infra), String(step)).toBeNull();
            expect(pushRefusal(tip, infra), String(step)).toMatch(/INFRA/);
        }
        // About another sha: no evidence about this tip.
        expect(
            pushRefusal(tip, {
                sha: "b".repeat(40),
                status: "infra",
                failedStep: "check:game-download",
            })
        ).toMatch(/not the base tip/);
        expect(skippedBrowserProof(null)).toBeNull();
    });

    it("a skipped browser proof promotes without the fixer, even with --no-fix off (issue #8760)", () => {
        const decision = releaseDecision(tip, {
            sha: tip,
            status: "infra",
            failedStep: "check:game-download",
        });
        expect(
            loopDecision({
                tip,
                decision,
                verdict: null,
                attempt: 1,
                maxAttempts: 3,
                interactive: true,
                fixEnabled: true,
            })
        ).toEqual({ kind: "release", sha: tip });
    });

    it("refuses a still-running record — never races another health run", () => {
        const d = releaseDecision(tip, { sha: tip, status: "running" });
        expect(d.kind).toBe("refuse");
        expect(d.kind === "refuse" && d.reason).toMatch(/RUNNING/);
    });
});

describe("wt:new — issueWorktree", () => {
    it("derives the sibling worktree and the branch from the issue number", () => {
        expect(issueWorktree("/Users/x/tolaria", 3124, "feat")).toEqual({
            branch: "feat/issue-3124",
            worktree: "/Users/x/tolaria-issue-3124",
        });
        expect(issueWorktree("/Users/x/tolaria", 7, "fix").branch).toBe(
            "fix/issue-7"
        );
    });
});

/**
 * The bounded fix loop (PRD issue #3197). `release` no longer ENDS on a RED
 * verdict — it hands the tip to the fixer and re-gates what comes back, up to
 * a bound. The whole branch is pure, so every path below is reached without
 * running a gate, spawning an agent, or touching a remote.
 */
describe("release — loopDecision", () => {
    const tip = "a".repeat(40);
    const next = "c".repeat(40);

    const gated = (last: HealthRecord | null): LoopInputs => ({
        tip,
        decision: releaseDecision(tip, last),
        verdict: null,
        attempt: 1,
        maxAttempts: DEFAULT_FIX_ATTEMPTS,
        interactive: true,
        fixEnabled: true,
    });
    const red: HealthRecord = {
        sha: tip,
        status: "red",
        failedStep: "test",
        log: "/x/health.log",
    };

    it("promotes on the first pass when the tip is green — nothing is spawned", () => {
        expect(loopDecision(gated({ sha: tip, status: "green" }))).toEqual({
            kind: "release",
            sha: tip,
        });
    });

    it("a repair-proof GREEN on the tip does not promote on its own: refused, not repairable (ADR 0116, issue #7657)", () => {
        const d = loopDecision(
            gated({ sha: tip, status: "green", proof: "repair" })
        );
        expect(d.kind).toBe("stop");
        expect((d as { reason: string }).reason).toMatch(
            /repair proof .* not the full gate/
        );
        // A refusal that is no RED: the fixer is never spawned for it.
        expect(
            releaseDecision(tip, { sha: tip, status: "green", proof: "repair" })
        ).toMatchObject({ kind: "refuse", red: false });
    });

    it("hands a RED tip to the fixer when there are rounds left and a terminal", () => {
        const decision = releaseDecision(tip, red);
        expect(loopDecision(gated(red))).toEqual({
            kind: "fix",
            sha: tip,
            // The handover names why this round went to the fixer.
            reason: decision.kind === "refuse" ? decision.reason : "",
        });
    });

    it("refuses without a terminal, and names the command to run by hand", () => {
        const d = loopDecision({ ...gated(red), interactive: false });
        expect(d.kind).toBe("stop");
        // The observed hole: `release` run from inside another Claude session
        // would have grilled into a pipe (issue #3187's session).
        expect(d.kind === "stop" && d.reason).toMatch(/bun run health:fix/);
        expect(d.kind === "stop" && d.reason).toMatch(/RED/);
    });

    it("refuses on the LAST round rather than starting a fix it cannot re-gate", () => {
        const d = loopDecision({
            ...gated(red),
            attempt: DEFAULT_FIX_ATTEMPTS,
        });
        expect(d.kind).toBe("stop");
        expect(d.kind === "stop" && d.reason).toMatch(
            /out of fix rounds \(3\)/
        );
    });

    it("still fixes on the round before the bound", () => {
        expect(
            loopDecision({ ...gated(red), attempt: DEFAULT_FIX_ATTEMPTS - 1 })
                .kind
        ).toBe("fix");
    });

    it("--no-fix reproduces today's refusal EXACTLY — same reason, nothing spawned", () => {
        const decision = releaseDecision(tip, red);
        const d = loopDecision({ ...gated(red), fixEnabled: false });
        expect(d).toEqual({
            kind: "stop",
            reason: decision.kind === "refuse" ? decision.reason : "",
        });
    });

    it("a refusal that is NOT a RED verdict just refuses, unchanged, even with rounds left", () => {
        // A missing record, a record about another sha, and a RUNNING one are
        // not repairable: the last would race another gate holding the sha.
        for (const last of [
            null,
            { sha: "b".repeat(40), status: "green" } as HealthRecord,
            { sha: tip, status: "running" } as HealthRecord,
        ]) {
            const decision = releaseDecision(tip, last);
            const d = loopDecision(gated(last));
            expect(d).toEqual({
                kind: "stop",
                reason: decision.kind === "refuse" ? decision.reason : "",
            });
        }
    });

    it("a landed verdict buys another round and names the PR", () => {
        const d = loopDecision({
            ...gated(red),
            verdict: {
                sha: tip,
                outcome: "handed-off",
                pr: 3187,
                note: "two lines",
            },
        });
        expect(d.kind).toBe("retry");
        expect(d.kind === "retry" && d.note).toMatch(/round 1/);
        expect(d.kind === "retry" && d.note).toMatch(/PR #3187/);
    });

    it("a handed-off-partial verdict buys another round and names the class-guard issue (issue #6552)", () => {
        const d = loopDecision({
            ...gated(red),
            verdict: {
                sha: tip,
                outcome: "handed-off-partial",
                pr: 3187,
                classGuardIssue: 6548,
            },
        });
        expect(d.kind).toBe("retry");
        expect(d.kind === "retry" && d.note).toMatch(/issue #6548/);
    });

    it("a stuck verdict ends the loop and carries the fixer's note", () => {
        const d = loopDecision({
            ...gated(red),
            verdict: {
                sha: tip,
                outcome: "stuck",
                note: "could not reproduce the red at the tip",
            },
        });
        expect(d.kind).toBe("stop");
        expect(d.kind === "stop" && d.reason).toMatch(/STUCK/);
        expect(d.kind === "stop" && d.reason).toMatch(/could not reproduce/);
    });

    it("a verdict is read BEFORE the bound and the terminal — a stuck fixer ends round 1", () => {
        // Fail-closed: nothing about a verdict that is not `landed` may leave
        // the loop able to promote. `parseVerdict` has already collapsed an
        // absent, malformed or mis-sha'd file into exactly this shape.
        const d = loopDecision({
            ...gated(red),
            interactive: false,
            attempt: 99,
            verdict: { sha: next, outcome: "stuck", note: "no verdict file" },
        });
        expect(d.kind).toBe("stop");
        expect(d.kind === "stop" && d.reason).toMatch(/STUCK/);
    });
});

describe("release — parseFixBound", () => {
    it("defaults to three rounds", () => {
        expect(parseFixBound(["bun", "release"])).toEqual({
            max: DEFAULT_FIX_ATTEMPTS,
        });
    });

    it("--max-fix-attempts=N moves the bound", () => {
        expect(parseFixBound(["--max-fix-attempts=5"])).toEqual({ max: 5 });
        expect(parseFixBound(["--max-fix-attempts=2"])).toEqual({ max: 2 });
    });

    it("refuses a bound of one, which would be --no-fix under a name promising the opposite", () => {
        // A round is a gate plus at most one fix, and a fix is only worth
        // starting when a later round can re-gate what it landed.
        const d = parseFixBound(["--max-fix-attempts=1"]);
        expect(d).toHaveProperty("error");
        expect("error" in d && d.error).toMatch(/--no-fix/);
    });

    it("refuses a garbage bound rather than silently defaulting", () => {
        // A typo that fell back to three would run two more gates than the
        // maintainer asked for, silently.
        for (const bad of ["0", "-1", "2.5", "many", ""]) {
            expect(parseFixBound([`--max-fix-attempts=${bad}`])).toHaveProperty(
                "error"
            );
        }
    });
});

describe("the fix loop's dependency cannot vanish silently (PR #3209 deleted it once)", () => {
    /**
     * Issue #3199 shipped `scripts/health-fix.ts` and its test in PR #3207.
     * PR #3209 — a `convex/cards` change that touched neither — landed a
     * rebase that DELETED both, and the `package.json` entry with them. The
     * deletion was invisible: the module and the only suite that imported it
     * went together, so nothing on the base branch was left to fail. It
     * surfaced two PRs later, as `Cannot find module './health-fix'` in a
     * `land` rebase.
     *
     * The loop in `release.ts` spawns that script. This is the guard that
     * fails on the base branch the moment it goes missing again, from a suite
     * that is not the one deleted with it.
     */
    const root = join(__dirname, "..", "..");

    it("ships scripts/health-fix.ts", () => {
        expect(existsSync(join(root, "scripts", "health-fix.ts"))).toBe(true);
    });

    it("keeps the `health:fix` entry point — the manual path out of a RED marker", () => {
        const pkg = JSON.parse(
            readFileSync(join(root, "package.json"), "utf8")
        ) as { scripts: Record<string, string> };
        expect(pkg.scripts["health:fix"]).toBe("bun scripts/health-fix.ts");
    });
});

/**
 * Release through the verdict store (issue #5466): a RED written by the other
 * machine refuses here, and the release's own verdict is written back.
 */
describe("release — reconcileRecord (store vs local last.json)", () => {
    const tip = "a".repeat(40);
    const redByHuawei: Verdict = {
        sha: tip,
        status: "red",
        step: "test:bot",
        machine: "huawei",
    };

    it("a stored RED refuses even with no local record, naming step and machine", () => {
        const d = releaseDecision(tip, reconcileRecord(tip, null, redByHuawei));
        expect(d).toMatchObject({ kind: "refuse", red: true });
        expect(d.kind === "refuse" && d.reason).toMatch(
            /RED.*test:bot.*huawei/
        );
    });

    it("a stored RED beats a local running or green record about the same sha", () => {
        for (const status of ["running", "green"] as const)
            expect(
                reconcileRecord(tip, { sha: tip, status }, redByHuawei)?.status
            ).toBe("red");
    });

    it("a stored repair-proof GREEN (its step marked) is read as such, and refused (issue #7657)", () => {
        const rec = reconcileRecord(tip, null, {
            sha: tip,
            status: "green",
            step: "repair: failing files + 2 unreached steps green",
            machine: "macbook",
        });
        expect(rec).toMatchObject({ status: "green", proof: "repair" });
        expect(releaseDecision(tip, rec)).toMatchObject({
            kind: "refuse",
            red: false,
        });
    });

    it("a stored GREEN whose browser step passed stands in for a missing local record", () => {
        const rec = reconcileRecord(tip, null, {
            sha: tip,
            status: "green",
            browser: "green",
        });
        expect(releaseDecision(tip, rec)).toEqual({
            kind: "release",
            sha: tip,
        });
    });

    it("a stored verdict about ANOTHER sha is not evidence", () => {
        expect(
            reconcileRecord(tip, null, { ...redByHuawei, sha: "b".repeat(40) })
        ).toBeNull();
    });
});

describe("release — publishVerdict", () => {
    const tip = "c".repeat(40);

    it("writes nothing for a running record or one the store already holds", () => {
        const calls: Verdict[] = [];
        const store = () =>
            ({
                write: (v: Verdict) => (calls.push(v), { written: true }),
            }) as never;
        publishVerdict(store, { sha: tip, status: "running" }, null);
        publishVerdict(
            store,
            { sha: tip, status: "green" },
            { sha: tip, status: "green" }
        );
        expect(calls).toEqual([]);
    });
});

describe("release — publishVerdict through the github backend (fake gh)", () => {
    it("POSTs the commit status for the released tip", () => {
        const tip = "d".repeat(40);
        const posts: string[][] = [];
        const run: GhRunner = (args) => {
            if (args[1] === "-X") posts.push(args);
            return { status: 0, stdout: "{}", stderr: "" };
        };
        const store = () => githubVerdictStore({ repo: "owner/tolaria", run });
        publishVerdict(store, { sha: tip, status: "green" }, null);
        expect(posts).toHaveLength(1);
        expect(posts[0]).toContain(`repos/owner/tolaria/statuses/${tip}`);
        expect(posts[0]).toContain("state=success");
        expect(posts[0].some((a) => a.startsWith("description=GREEN"))).toBe(
            true
        );
    });
});

describe("release — pushRefusal, the last word before the push (issue #5647)", () => {
    const tip = "a".repeat(40);

    it("lets a GREEN record about the sha through", () => {
        expect(pushRefusal(tip, { sha: tip, status: "green" })).toBeNull();
    });

    it.each(["red", "infra", "running"] as const)(
        "refuses a %s record — the release branch moves only to a GREEN tip",
        (status) => {
            expect(pushRefusal(tip, { sha: tip, status })).toMatch(/health is/);
        }
    );

    it("refuses a GREEN record about another sha, and no record at all", () => {
        expect(
            pushRefusal(tip, { sha: "b".repeat(40), status: "green" })
        ).toMatch(/not the base tip/);
        expect(pushRefusal(tip, null)).toMatch(/no health record/);
    });
});

describe("release.yml — dispatch under the release Environment (issue #5647)", () => {
    const yml = readFileSync(
        join(__dirname, "..", "..", ".github", "workflows", "release.yml"),
        "utf8"
    );

    it("runs only through `bun run release`, never a raw push, under the Environment", () => {
        expect(yml).toMatch(/^\s+environment: release$/m);
        expect(yml).toMatch(/bun run release --no-fix --gate-only/);
        expect(yml).not.toMatch(/git push/);
    });

    it("the push step is skipped on a dry run", () => {
        expect(yml).toMatch(
            /if: \$\{\{ !inputs\.dry_run && !inputs\.deploy_only \}\}\n\s+run: bun run release --no-fix\n/
        );
        expect(yml).toMatch(
            /if: \$\{\{ inputs\.dry_run && !inputs\.deploy_only \}\}\n\s+run: bun run release --no-fix --gate-only/
        );
    });

    // Issue #11476: a retry of the deploy alone never gates, never runs under
    // the default-on dry run (it can redeploy production), and both steps
    // that can reach Vercel carry the Deploy Hook secret for a redeploy.
    it("deploy_only runs the deploy step alone, with the Deploy Hook secret", () => {
        expect(yml).toMatch(
            /if: \$\{\{ inputs\.deploy_only && !inputs\.dry_run \}\}\n\s+run: bun run release --deploy-only\n/
        );
        expect(
            yml.match(
                /VERCEL_DEPLOY_HOOK_URL: \$\{\{ secrets\.VERCEL_DEPLOY_HOOK_URL \}\}/g
            )
        ).toHaveLength(2);
    });
});

/**
 * What `release` asks health for (issue #6143): the offline gate and the
 * release-only browser step — `--release` makes `health-main` run
 * `check:game-download` (`health-release-steps.test.ts` drives it) — and no
 * `check:ui` walk. The retired `--ui-all` is refused by `health-main`, so a
 * release spawning it would never reach a GREEN.
 */
describe("release — the health gate it spawns (issue #6143)", () => {
    it("is --release on the base tip: the browser step, never the full walk", () => {
        expect(HEALTH_GATE_ARGS).toContain("--release");
        expect(HEALTH_GATE_ARGS).not.toContain("--ui-all");
        expect(HEALTH_GATE_ARGS.some((a) => /check:ui/.test(a))).toBe(false);
    });
});

describe("release — recordRoot (issue #5647)", () => {
    it("is the primary checkout from a job worktree, cwd inside the primary", () => {
        expect(recordRoot("/m/tolaria/.git", "/m/_work/job")).toBe(
            "/m/tolaria"
        );
        expect(recordRoot(".git", "/m/tolaria")).toBe("/m/tolaria");
    });
});

describe("release — refuses in seconds with the primary off the base branch (issue #6132)", () => {
    it("names the branch and the fix, before any fetch or gate", () => {
        // A primary checkout on a branch that is not base: the deployment
        // `convex dev` pushes from it would serve other code to the walk.
        const repo = mkdtempSync(join(tmpdir(), "release-off-base-"));
        try {
            const off = `${BASE_BRANCH}-not`;
            const git = (...args: string[]) =>
                execFileSync("git", args, { cwd: repo, stdio: "pipe" });
            git("init", "-q", "-b", off);
            git(
                "-c",
                "user.email=t@example.invalid",
                "-c",
                "user.name=t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "init"
            );
            // Bounded: a spawned child that hung would outlive the test's
            // own timeout (no remote here, so a fetch would fail, not hang).
            // The hosted lane sets the corpus exclusion, which `release`
            // refuses first (exit 1): the child runs without it.
            const env = { ...process.env };
            delete env[CORPUS_EXCLUSION_ENV];
            const r = spawnSync(
                "bun",
                [resolve(__dirname, "..", "release.ts"), "--dry-run"],
                { cwd: repo, env, encoding: "utf8", timeout: 30_000 }
            );
            expect(r.status).toBe(2);
            expect(r.stderr).toContain(`on \`${off}\`, not \`${BASE_BRANCH}\``);
            expect(r.stderr).toContain(`switch ${BASE_BRANCH}`);
        } finally {
            rmSync(repo, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 100,
            });
        }
    });
});

// Issue #7990: `landed` no longer means the base moved. The next round gates
// the repair's tip, so `release` waits on the queue first.
describe("repairQueueStep — what the queue made of the fixer's PR", () => {
    const at = (
        state: "open" | "merged" | "closed",
        landFailed = false,
        waitedMs = 0
    ) =>
        repairQueueStep({
            pr: { number: 7, state, landFailed },
            waitedMs,
            maxMs: 1000,
        });

    it("merged → the next round", () => {
        expect(at("merged").kind).toBe("merged");
    });

    it("open within the bound → wait", () => {
        expect(at("open", false, 999).kind).toBe("wait");
    });

    it("closed, land-failed or past the bound → stop, naming the PR", () => {
        for (const step of [
            at("closed"),
            at("open", true),
            at("open", false, 1000),
        ])
            expect(step).toMatchObject({
                kind: "stop",
                reason: expect.stringContaining("#7"),
            });
    });
});

describe("release --sha=<sha> promotes an already-proven sha (issue #12398)", () => {
    it("parses the flag; absent is the tip, a non-sha is an error", () => {
        expect(parseShaArg(["--dry-run"])).toEqual({ sha: null });
        expect(parseShaArg(["--sha=abc1234def"])).toEqual({
            sha: "abc1234def",
        });
        expect(parseShaArg(["--sha=not-a-sha"])).toHaveProperty("error");
        expect(parseShaArg(["--sha="])).toHaveProperty("error");
    });

    it("accepts a sha behind the tip, refuses one off the base history or behind the release branch", () => {
        const repo = mkdtempSync(join(tmpdir(), "release-sha-"));
        try {
            const git = (...args: string[]) =>
                execFileSync(
                    "git",
                    [
                        "-c",
                        "user.email=t@example.invalid",
                        "-c",
                        "user.name=t",
                        ...args,
                    ],
                    { cwd: repo, encoding: "utf8", stdio: "pipe" }
                ).trim();
            const commit = (m: string) => {
                git("commit", "-q", "--allow-empty", "-m", m);
                return git("rev-parse", "HEAD");
            };
            git("init", "-q", "-b", "work");
            const old = commit("old");
            const released = commit("released");
            const proven = commit("proven");
            const tip = commit("tip");
            git("checkout", "-q", "-b", "side", released);
            const side = commit("side");
            git("update-ref", `refs/remotes/origin/${BASE_BRANCH}`, tip);
            git(
                "update-ref",
                `refs/remotes/origin/${RELEASE_BRANCH}`,
                released
            );

            expect(promotableShaRefusal(proven, repo)).toBeNull();
            expect(promotableShaRefusal(tip, repo)).toBeNull();
            expect(promotableShaRefusal(released, repo)).toBeNull();
            expect(promotableShaRefusal(side, repo)).toMatch(
                /not on the history/
            );
            expect(promotableShaRefusal(old, repo)).toMatch(
                /does not descend from/
            );
        } finally {
            rmSync(repo, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 100,
            });
        }
    });
});

describe("release — a GREEN that ran no browser step is not a release verdict (issue #12398)", () => {
    const tip = "a".repeat(40);

    it("refuses the offline GREEN a release stored before its browser step, and one batch health stored", () => {
        const offlineOnly = decodeStatus({
            sha: tip,
            state: "success",
            description: "GREEN · - · huawei · browser: owed",
            targetUrl: null,
            createdAt: null,
        });
        const batch = decodeStatus({
            sha: tip,
            state: "success",
            description: "GREEN · - · huawei",
            targetUrl: null,
            createdAt: null,
        });
        for (const stored of [offlineOnly, batch])
            expect(
                releaseDecision(tip, reconcileRecord(tip, null, stored))
            ).toMatchObject({ kind: "refuse", red: false });
    });

    it("releases on the GREEN whose browser step passed, and on a local record saying so", () => {
        const done = decodeStatus({
            sha: tip,
            state: "success",
            description: "GREEN · - · huawei · browser: green",
            targetUrl: null,
            createdAt: null,
        });
        expect(done?.browser).toBe("green");
        expect(releaseDecision(tip, reconcileRecord(tip, null, done))).toEqual({
            kind: "release",
            sha: tip,
        });
        expect(
            releaseDecision(tip, {
                sha: tip,
                status: "green",
                browser: "green",
            })
        ).toEqual({ kind: "release", sha: tip });
    });
});
