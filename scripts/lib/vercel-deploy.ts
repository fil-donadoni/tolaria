// The production deploy of a released sha (issue #11476).
//
// `bun run release` used to end at the fast-forward push: the run went green
// while Vercel was still building the release branch (`vercel.json`'s
// `buildCommand` then: `convex deploy` + `bun run build` + seeds), ~15 minutes on
// 2026-12-01 (issue #12432 cut the build to what a deploy needs) — the owner opened production on a green release and the feature
// it shipped was not there, and a failed build would never have turned the run
// red at all. The release is complete only when production serves the sha.
//
// Vercel's GitHub integration posts a commit status with context `Vercel` on
// every release-branch push: `pending` while it builds, then `success`,
// `failure` or `error`, its `target_url` the deployment's page. This module
// reads that status and decides; `release.ts` only polls and prints.
//
// A RETRY re-checks the deploy only. The push of the promoted sha is kept:
// `release` on a release branch already at the base tip (or `--deploy-only`)
// pushes nothing — it settles the deploy of the release branch's tip,
// redeploying through the Vercel Deploy Hook when the last build failed
// (`VERCEL_DEPLOY_HOOK_URL`, a secret: never printed). The release is no
// longer gated (ADR 0191 §4, issue #12434): this is the wait between the
// fast-forward and the one request to production.

import { gh } from "./gh";

/** The commit-status context Vercel's GitHub integration writes. */
export const VERCEL_STATUS_CONTEXT = "Vercel";

/** How long a release waits for its deploy before the run goes red. Twice the
 *  slowest build seen (~15 min, 2026-11-30 and 2026-12-01). */
export const DEPLOY_TIMEOUT_MS = 30 * 60_000;

/** The gap between two reads of the commit's statuses. */
export const DEPLOY_POLL_MS = 20_000;

/** One row of `GET /repos/{owner}/{repo}/commits/{sha}/statuses`. */
export interface CommitStatus {
    context: string;
    state: string;
    created_at: string;
    target_url: string | null;
    description?: string | null;
}

export type DeployState =
    /** No Vercel status yet (or none since `since`), or the newest is `pending`. */
    | { kind: "waiting"; url: string | null }
    | { kind: "deployed"; url: string | null }
    | { kind: "failed"; state: string; url: string | null };

/**
 * The deploy state of a sha from its commit statuses: the NEWEST `Vercel`
 * row decides (GitHub lists every status ever posted, so an old `failure`
 * stays in the list after a redeploy's `success`). `since` (ms epoch) ignores
 * rows older than a redeploy this run triggered, so the failure that caused
 * the redeploy is not read back as its outcome.
 */
export function deployState(
    statuses: readonly CommitStatus[],
    since?: number
): DeployState {
    const rows = statuses
        .filter((s) => s.context === VERCEL_STATUS_CONTEXT)
        .filter((s) => since === undefined || Date.parse(s.created_at) >= since)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const newest = rows[0];
    if (newest === undefined) return { kind: "waiting", url: null };
    const url = newest.target_url || null;
    if (newest.state === "success") return { kind: "deployed", url };
    if (newest.state === "pending") return { kind: "waiting", url };
    return { kind: "failed", state: newest.state, url };
}

/** The statuses GitHub holds for `sha` (newest first, up to 100). */
export function readCommitStatuses(sha: string): CommitStatus[] {
    const out = gh([
        "api",
        `repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100`,
    ]);
    return JSON.parse(out) as CommitStatus[];
}

/**
 * Asks Vercel to rebuild the release branch through its Deploy Hook. Returns
 * null on success, else why not — the hook URL never appears in either.
 */
export async function triggerDeployHook(
    hookUrl: string | undefined
): Promise<string | null> {
    if (hookUrl === undefined || hookUrl === "")
        return "VERCEL_DEPLOY_HOOK_URL is not set — redeploy from the Vercel dashboard, then re-run release";
    try {
        const res = await fetch(hookUrl, { method: "POST" });
        if (!res.ok) return `the Deploy Hook answered HTTP ${res.status}`;
        return null;
    } catch (cause) {
        return `the Deploy Hook call failed: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
}

export type SettleOutcome =
    | { ok: true; url: string | null }
    | { ok: false; reason: string };

/**
 * Waits for the deploy of `sha` to reach a terminal state. A `failed` newest
 * status on entry is a retry's case: one redeploy through the hook, then the
 * wait reads only statuses posted after it. Pure of process exits: the caller
 * prints and exits.
 */
export async function settleDeploy(
    sha: string,
    io: {
        read: (sha: string) => CommitStatus[];
        redeploy: () => Promise<string | null>;
        sleep: (ms: number) => Promise<void>;
        now: () => number;
        log: (line: string) => void;
    },
    opts: { timeoutMs: number; pollMs: number } = {
        timeoutMs: DEPLOY_TIMEOUT_MS,
        pollMs: DEPLOY_POLL_MS,
    }
): Promise<SettleOutcome> {
    const short = sha.slice(0, 8);
    let since: number | undefined;
    const first = deployState(io.read(sha));
    if (first.kind === "failed") {
        io.log(
            `release: the last deploy of ${short} ended ${first.state}${first.url ? ` (${first.url})` : ""} — redeploying`
        );
        since = io.now();
        const refused = await io.redeploy();
        if (refused !== null)
            return {
                ok: false,
                reason: `deploy of ${short} ${first.state}${first.url ? ` (${first.url})` : ""}; ${refused}`,
            };
    }
    const deadline = io.now() + opts.timeoutMs;
    let state = since === undefined ? first : deployState(io.read(sha), since);
    let announced = false;
    while (state.kind === "waiting") {
        if (io.now() >= deadline)
            return {
                ok: false,
                reason: `deploy of ${short} not finished after ${Math.round(opts.timeoutMs / 60_000)} min${state.url ? ` (${state.url})` : ""} — re-run release to keep waiting`,
            };
        if (!announced) {
            io.log(
                `release: waiting for the Vercel deploy of ${short}${state.url ? ` (${state.url})` : ""}`
            );
            announced = true;
        }
        await io.sleep(opts.pollMs);
        state = deployState(io.read(sha), since);
    }
    if (state.kind === "failed")
        return {
            ok: false,
            reason: `deploy of ${short} ended ${state.state}${state.url ? ` (${state.url})` : ""} — re-run release to redeploy`,
        };
    return { ok: true, url: state.url };
}
