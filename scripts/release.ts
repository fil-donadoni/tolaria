#!/usr/bin/env bun
// `bun run release` — a fast-forward, a deploy and one check that the app
// answers (ADR 0191 §4, issue #12434). It replaces the full-gate release of
// ADR 0116: no suite, no repair rounds, no health verdict, no browser step.
//
//   1. fast-forward the release branch to the base tip: a plain refspec
//      `<sha>:refs/heads/<release>`, so git itself refuses a non-fast-forward
//      and nothing here passes `--force`; `--no-verify`, so the pre-push
//      hook's suite does not run either (`releasePushArgs`);
//   2. wait for Vercel's `Vercel` commit status on that sha
//      (scripts/lib/vercel-deploy.ts), redeploying through the Deploy Hook
//      when the last build failed;
//   3. make ONE request to production (`PRODUCTION_URL`) and read that the
//      app's page answers, then call the public `decks:list` on the
//      production Convex deployment (`PRODUCTION_CONVEX_URL`): a list, not
//      an error, a timeout or an empty answer (retried twice first).
//
// A red result never rolls back. A failure after the push opens ONE issue
// naming the release sha and exits non-zero; a re-run on the same
// sha finds that issue open and files no second one. A Sentry alert on the
// error rate of the new release, for its first hour, is the other half
// (docs/guides/github-pipeline.md § release).
//
// Usage:
//   bun run release                # push, wait for the deploy, check the app
//   bun run release --dry-run      # say what would move, push nothing
//   bun run release --deploy-only  # no push: settle the deploy of origin/<release> and check
//   bun run release --pick <sha>   # ship ONE base commit alone (scripts/lib/release-pick.ts)

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    BASE_BRANCH,
    BRANCHES,
    ORIGIN_BASE,
    RELEASE_BRANCH,
} from "./lib/branches";
import { PRODUCT_TSCONFIGS } from "./lib/gate-plan";
import { gh } from "./lib/gh";
import { PickRefusal, releasePick } from "./lib/release-pick";
import {
    readCommitStatuses,
    settleDeploy,
    triggerDeployHook,
} from "./lib/vercel-deploy";

const PROJECT_REPO = process.env.TOLARIA_PROJECT_REPO ?? "fil-donadoni/tolaria";

/** The labels a failed release's issue is filed with. */
export const RELEASE_ISSUE_LABELS: readonly string[] = [
    "bug",
    "ready-for-agent",
    "area:workflow",
];

/** How long the one request to production may take. */
export const APP_CHECK_TIMEOUT_MS = 30_000;

/** What the page of a built app carries: the mount point of `index.html`. */
export const APP_MOUNT_MARKER = 'id="root"';

export interface ReleaseArgs {
    dryRun: boolean;
    deployOnly: boolean;
    /** The one base commit to ship alone; absent = the whole base. */
    pick?: string;
}

/** The flags, pure. An unknown flag is an error: a typo must not push. */
export function parseReleaseArgs(
    argv: readonly string[]
): ReleaseArgs | { error: string } {
    const known = new Set(["--dry-run", "--deploy-only"]);
    const at = argv.indexOf("--pick");
    const pick = at === -1 ? undefined : argv[at + 1];
    if (at !== -1 && !/^[0-9a-f]{7,40}$/.test(pick ?? ""))
        return { error: "--pick needs the sha of a commit on the base" };
    if (at !== -1 && argv.includes("--deploy-only"))
        return { error: "--pick pushes, --deploy-only pushes nothing" };
    const flags = at === -1 ? argv : argv.toSpliced(at, 2);
    const unknown = flags.find((a) => !known.has(a));
    if (unknown !== undefined)
        return {
            error: `unknown argument ${JSON.stringify(unknown)} (usage: release [--dry-run] [--deploy-only | --pick <sha>])`,
        };
    return {
        dryRun: argv.includes("--dry-run"),
        deployOnly: argv.includes("--deploy-only"),
        ...(pick === undefined ? {} : { pick }),
    };
}

/** `PRODUCTION_URL` as an https URL, or why not. Pure. */
export function productionUrl(
    raw: string | undefined
): { url: string } | { error: string } {
    if (raw === undefined || raw.trim() === "")
        return {
            error: "PRODUCTION_URL is not set — name the production origin (repository variable PRODUCTION_URL)",
        };
    try {
        const u = new URL(raw.trim());
        if (u.protocol !== "https:" && u.protocol !== "http:")
            return { error: `PRODUCTION_URL is not an http(s) URL` };
        return { url: u.toString() };
    } catch {
        return { error: "PRODUCTION_URL is not a URL" };
    }
}

/**
 * The one check, pure of IO: the status and the page of ONE request to
 * production. Null = the app answers. A 200 whose page lacks the app's mount
 * point is a host answering for something else (a Vercel error page).
 */
export function appAnswerRefusal(res: {
    status: number;
    body: string;
}): string | null {
    if (res.status !== 200) return `production answered HTTP ${res.status}`;
    if (!res.body.includes(APP_MOUNT_MARKER))
        return `production answered HTTP 200 without the app's page (no ${APP_MOUNT_MARKER})`;
    return null;
}

/** Makes the one request; null = the app answers, else why not. */
export async function checkAppAnswers(
    url: string,
    doFetch: typeof fetch = fetch
): Promise<string | null> {
    try {
        const res = await doFetch(url, {
            signal: AbortSignal.timeout(APP_CHECK_TIMEOUT_MS),
        });
        return appAnswerRefusal({ status: res.status, body: await res.text() });
    } catch (cause) {
        return `the request to production failed: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
}

/** `PRODUCTION_CONVEX_URL` (the production deployment origin), or why not. */
export function convexUrl(
    raw: string | undefined
): { url: string } | { error: string } {
    if (raw === undefined || raw.trim() === "")
        return {
            error: "PRODUCTION_CONVEX_URL is not set — name the production Convex deployment (repository variable PRODUCTION_CONVEX_URL)",
        };
    try {
        const u = new URL(raw.trim());
        if (u.protocol !== "https:" && u.protocol !== "http:")
            return { error: "PRODUCTION_CONVEX_URL is not an http(s) URL" };
        return { url: u.origin };
    } catch {
        return { error: "PRODUCTION_CONVEX_URL is not a URL" };
    }
}

/**
 * The lobby check, pure of IO: the status and body of ONE `decks:list` query
 * (Convex HTTP API). Null = a non-empty list came back.
 */
export function lobbyAnswerRefusal(res: {
    status: number;
    body: string;
}): string | null {
    let parsed: { status?: string; value?: unknown; errorMessage?: string };
    try {
        parsed = JSON.parse(res.body);
    } catch {
        return res.status !== 200
            ? `production decks:list answered HTTP ${res.status}`
            : "production decks:list answered a body that is not JSON";
    }
    if (res.status !== 200 || parsed.status === "error")
        return `production decks:list failed (HTTP ${res.status}): ${parsed.errorMessage ?? "no message"}`;
    if (!Array.isArray(parsed.value) || parsed.value.length === 0)
        return "production decks:list returned an empty list";
    return null;
}

/** Retries of the lobby query: one dropped answer is not a red release. */
export const LOBBY_CHECK_RETRIES = 2;
export const LOBBY_CHECK_RETRY_DELAY_MS = 5_000;

/**
 * Calls the public `decks:list` on production; null = the lobby loads, else
 * why not. A failed attempt is retried, and only the last refusal counts.
 */
export async function checkLobbyLoads(
    url: string,
    doFetch: typeof fetch = fetch,
    opts: { retries: number; delayMs: number } = {
        retries: LOBBY_CHECK_RETRIES,
        delayMs: LOBBY_CHECK_RETRY_DELAY_MS,
    }
): Promise<string | null> {
    let refusal: string | null = null;
    for (let attempt = 0; attempt <= opts.retries; attempt++) {
        if (attempt > 0 && opts.delayMs > 0)
            await new Promise((r) => setTimeout(r, opts.delayMs));
        try {
            const res = await doFetch(`${url}/api/query`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    path: "decks:list",
                    args: {},
                    format: "json",
                }),
                signal: AbortSignal.timeout(APP_CHECK_TIMEOUT_MS),
            });
            refusal = lobbyAnswerRefusal({
                status: res.status,
                body: await res.text(),
            });
        } catch (cause) {
            refusal = `the decks:list request to production failed: ${cause instanceof Error ? cause.message : String(cause)}`;
        }
        if (refusal === null) return null;
    }
    return refusal;
}

/**
 * The fast-forward push. Plain refspec: git refuses a non-fast-forward on its
 * own, and nothing here ever forces the push (deny-guard §2).
 *
 * `--no-verify`: `.husky/pre-push` runs `check:all` + the full suite on a
 * push to the default branch (issue #2203), and the release runs no suite
 * (ADR 0191 §4) — the commit is already on the base, judged by Scheduled
 * Health. Same exemption as `pushDerivedCommit` (issue #7150).
 */
export function releasePushArgs(sha: string, branch: string): string[] {
    return ["push", "--no-verify", "origin", `${sha}:refs/heads/${branch}`];
}

/** The title of the one issue a release sha owns. */
export function releaseIssueTitle(sha: string): string {
    return `Release ${sha.slice(0, 8)} failed its post-deploy check`;
}

/** The issue body: the sha, what failed, and that nothing was rolled back. */
export function releaseIssueBody(sha: string, reason: string): string {
    return [
        `The release of \`${sha}\` (\`${RELEASE_BRANCH}\`, from \`${BASE_BRANCH}\`) failed after the push.`,
        "",
        `**What failed:** ${reason}`,
        "",
        "Nothing was rolled back (ADR 0191 §4): production may serve this sha, the previous one, or nothing. Repair forward on the base branch and release again, or redeploy from the Vercel dashboard.",
    ].join("\n");
}

/** Whether an open issue with this title already exists (read by `gh`). */
function releaseIssueOpen(title: string): boolean {
    const out = gh([
        "issue",
        "list",
        "--repo",
        PROJECT_REPO,
        "--state",
        "open",
        "--search",
        `"${title}" in:title`,
        "--json",
        "title",
        "--limit",
        "20",
    ]);
    return (JSON.parse(out) as { title: string }[]).some(
        (i) => i.title === title
    );
}

/** Opens the release's one issue, unless it is already open. Returns the
 *  number, or null when one stood. Its board Priority is the owner's to set
 *  (issue #13737). */
function openReleaseIssue(sha: string, reason: string): number | null {
    const title = releaseIssueTitle(sha);
    if (releaseIssueOpen(title)) {
        console.error(
            `release: an open issue already names ${sha.slice(0, 8)}`
        );
        return null;
    }
    const dir = mkdtempSync(join(tmpdir(), "release-issue-"));
    try {
        const path = join(dir, "body.md");
        writeFileSync(path, releaseIssueBody(sha, reason));
        const url = gh([
            "issue",
            "create",
            "--repo",
            PROJECT_REPO,
            "--title",
            title,
            "--body-file",
            path,
            ...RELEASE_ISSUE_LABELS.flatMap((l) => ["--label", l]),
        ]).trim();
        const n = Number(/\/issues\/(\d+)/.exec(url)?.[1]);
        if (!Number.isInteger(n))
            throw new Error(`gh issue create printed no issue url: ${url}`);
        return n;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { encoding: "utf8", cwd });
    if (r.status !== 0)
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

/**
 * The type check of a picked tree: no gate saw the fix without the commits it
 * landed on top of. The gate's own product projects: a test file may be red on
 * the release branch already, and it does not ship. Null = it compiles.
 */
function typecheckPick(dir: string): string | null {
    const steps = [
        ["bun", "run", "worktree:init"],
        ["bun", "run", "tsc", "-b", ...PRODUCT_TSCONFIGS],
    ];
    for (const [cmd, ...args] of steps) {
        const r = spawnSync(cmd, args, { cwd: dir, stdio: "inherit" });
        if (r.status !== 0)
            return `\`${[cmd, ...args].join(" ")}\` failed on it`;
    }
    return null;
}

/** Waits until production serves `sha`; null = it does, else why not. */
async function awaitDeploy(sha: string): Promise<string | null> {
    const outcome = await settleDeploy(sha, {
        read: readCommitStatuses,
        redeploy: () => triggerDeployHook(process.env.VERCEL_DEPLOY_HOOK_URL),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: () => Date.now(),
        log: (line) => console.log(line),
    });
    return outcome.ok
        ? null
        : `${RELEASE_BRANCH} is at ${sha.slice(0, 8)} but production is not: ${outcome.reason}`;
}

/** The failure path: one issue, a non-zero exit. */
function fail(sha: string, reason: string): never {
    console.error(`release: ${reason}`);
    try {
        const n = openReleaseIssue(sha, reason);
        if (n !== null) console.error(`release: opened issue #${n}`);
    } catch (err) {
        console.error(
            `release: could not open the issue — ${(err as Error).message}`
        );
    }
    process.exit(1);
}

async function main(): Promise<void> {
    const cwd = process.cwd();
    const args = parseReleaseArgs(process.argv.slice(2));
    if ("error" in args) {
        console.error(`release: ${args.error}`);
        process.exit(2);
    }
    const target = productionUrl(process.env.PRODUCTION_URL);
    if ("error" in target && !args.dryRun) {
        console.error(`release: ${target.error}`);
        process.exit(2);
    }

    const convex = convexUrl(process.env.PRODUCTION_CONVEX_URL);
    if ("error" in convex && !args.dryRun) {
        console.error(`release: ${convex.error}`);
        process.exit(2);
    }

    git(["fetch", "origin", BASE_BRANCH, RELEASE_BRANCH, "-q"], cwd);
    const releaseTip = git(["rev-parse", `origin/${RELEASE_BRANCH}`], cwd);
    const baseTip = git(["rev-parse", ORIGIN_BASE], cwd);
    let sha = args.deployOnly ? releaseTip : baseTip;
    const ahead = git(
        ["rev-list", "--count", `origin/${RELEASE_BRANCH}..${ORIGIN_BASE}`],
        cwd
    );
    console.log(
        `release: ${ORIGIN_BASE} @ ${baseTip.slice(0, 8)} is ${ahead} commit(s) ahead of origin/${RELEASE_BRANCH} @ ${releaseTip.slice(0, 8)}`
    );
    if (args.pick !== undefined) {
        try {
            sha = releasePick({
                cwd,
                ref: args.pick,
                branches: BRANCHES,
                dryRun: args.dryRun,
                check: typecheckPick,
                log: (line) =>
                    console.log(
                        `release: ${args.dryRun ? "--dry-run — " : ""}${line}`
                    ),
            });
        } catch (err) {
            console.error(
                err instanceof PickRefusal
                    ? `release: nothing pushed — ${err.message}`
                    : `release: the pick failed, read both branches before a retry — ${(err as Error).message}`
            );
            process.exit(1);
        }
        if (args.dryRun) return;
    } else if (args.dryRun) {
        console.log(
            args.deployOnly || sha === releaseTip
                ? `release: --dry-run — nothing to push; would settle the deploy of ${releaseTip.slice(0, 8)} and check the app`
                : `release: --dry-run — would fast-forward ${RELEASE_BRANCH} to ${sha.slice(0, 8)}, wait for the deploy and check the app`
        );
        return;
    }

    if (args.pick === undefined && !args.deployOnly && sha !== releaseTip) {
        git(releasePushArgs(sha, RELEASE_BRANCH), cwd);
        console.log(
            `release: ${RELEASE_BRANCH} → ${sha.slice(0, 8)} (fast-forward)`
        );
    }

    let deployFailure: string | null;
    try {
        deployFailure = await awaitDeploy(sha);
    } catch (err) {
        // A transient `gh` failure mid-wait is still a failure after the push.
        deployFailure = `the deploy of ${sha.slice(0, 8)} could not be read: ${(err as Error).message}`;
    }
    if (deployFailure !== null) fail(sha, deployFailure);
    if ("error" in target) process.exit(2);
    const answerFailure = await checkAppAnswers(target.url);
    if (answerFailure !== null) fail(sha, answerFailure);
    if ("error" in convex) process.exit(2);
    const lobbyFailure = await checkLobbyLoads(convex.url);
    if (lobbyFailure !== null) fail(sha, lobbyFailure);
    console.log(
        `release: complete — production serves ${sha.slice(0, 8)}, the app answers and the lobby loads`
    );
}

if (import.meta.main) {
    await main();
}
