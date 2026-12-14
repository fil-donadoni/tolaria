#!/usr/bin/env bun
/**
 * `bun scripts/pr-gate.ts` — the I/O of `.github/workflows/pr-gate.yml`
 * (issue #5637, ADR 0156 §3): posts `trusted-author` on a PR's head sha, the
 * status the base's ruleset requires beside `gate`. The decision is
 * `lib/pr-gate.ts`'s `trustedAuthorStatus`; this file reads GitHub and writes
 * the status, nothing else. It runs the BASE's code and never fetches the
 * PR's tree: the PR is data (author, file list).
 *
 * Since the cut (ADR 0191 §3, issue #12645) it reads no health verdict and
 * holds nothing: no `base-health`, no `declared-repair`, no `queue:held`
 * hold, requeue or own-red label. A `queue:held` the pre-cut hold left on a
 * PR is removed (`gatePlan`).
 *
 * Which PRs:
 *  - `pull_request_target` — the event's PR (`GITHUB_EVENT_PATH`);
 *  - any other event (the scheduled sweep, `workflow_dispatch`, a `status`
 *    write) — every open PR labelled `ready-to-land`;
 *  - `--pr <N>` — that PR, whatever the event (a hand-run re-gate).
 *
 * Env: `GITHUB_REPOSITORY` (else the origin remote), `TRUSTED_AUTHORS` (the
 * repository variable), `GH_TOKEN` (statuses: write), and the run's
 * `GITHUB_SERVER_URL` / `GITHUB_RUN_ID` for the status's link. `--dry-run`
 * prints and posts nothing. A PR whose status cannot be read or written is
 * reported and skipped, and the run exits 1.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { originRepo, realGh, type GhRunner } from "./lib/health-verdict-store";
import {
    gatePlan,
    gatePrOf,
    parseTrustedAuthors,
    PR_FILES_JQ,
    prFilesApiPath,
    queuedPrs,
    trustedAuthorStatus,
    type GateStatus,
    type RestPr,
} from "./lib/pr-gate";

const ROOT = join(import.meta.dir, "..");

function gh(run: GhRunner, args: string[]): string {
    const r = run(args);
    if (r.status !== 0)
        throw new Error(
            `gh ${args.slice(0, 3).join(" ")} failed (exit ${r.status}): ${r.stderr.trim()}`
        );
    return r.stdout;
}

/** NDJSON from a paginated `gh api … --jq '.[] | …'`. */
function ghLines<T>(run: GhRunner, path: string, jq: string): T[] {
    return gh(run, ["api", "--paginate", path, "--jq", jq])
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as T);
}

/** Every path the PR touches; a rename contributes its old name too. */
function prFiles(run: GhRunner, repo: string, pr: number): string[] {
    return ghLines<string>(run, prFilesApiPath(repo, pr), PR_FILES_JQ);
}

function argValue(flag: string): string | undefined {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] : undefined;
}

function prsToGate(run: GhRunner, repo: string): RestPr[] {
    const one = argValue("--pr");
    if (one !== undefined) {
        if (!/^\d+$/.test(one)) throw new Error(`--pr wants a number: ${one}`);
        return [JSON.parse(gh(run, ["api", `repos/${repo}/pulls/${one}`]))];
    }
    if (process.env.GITHUB_EVENT_NAME === "pull_request_target") {
        const path = process.env.GITHUB_EVENT_PATH;
        if (!path) throw new Error("GITHUB_EVENT_PATH is unset");
        return [JSON.parse(readFileSync(path, "utf8")).pull_request];
    }
    return queuedPrs(
        ghLines<RestPr>(
            run,
            `repos/${repo}/pulls?state=open&per_page=100`,
            ".[] | tojson"
        )
    );
}

function post(
    run: GhRunner,
    repo: string,
    sha: string,
    s: GateStatus,
    targetUrl: string | null
): void {
    const args = [
        "api",
        "-X",
        "POST",
        `repos/${repo}/statuses/${sha}`,
        "-f",
        `state=${s.state}`,
        "-f",
        `context=${s.context}`,
        "-f",
        `description=${s.description}`,
    ];
    if (targetUrl) args.push("-f", `target_url=${targetUrl}`);
    gh(run, args);
}

function main(): number {
    const run = realGh;
    const dryRun = process.argv.includes("--dry-run");
    const repo = process.env.GITHUB_REPOSITORY || originRepo(ROOT);
    const trusted = parseTrustedAuthors(process.env.TRUSTED_AUTHORS);
    const { GITHUB_SERVER_URL: server, GITHUB_RUN_ID: runId } = process.env;
    const targetUrl =
        server && runId ? `${server}/${repo}/actions/runs/${runId}` : null;

    const prs = prsToGate(run, repo);
    if (prs.length === 0) {
        console.log("pr-gate: no PR to gate");
        return 0;
    }
    console.log(
        `pr-gate: ${trusted.length} trusted author(s); ${prs.length} PR(s)`
    );
    let failed = 0;
    for (const raw of prs) {
        try {
            const s = trustedAuthorStatus(
                gatePrOf(raw, prFiles(run, repo, raw.number)),
                trusted
            );
            console.log(
                `PR #${raw.number} @ ${raw.head.sha.slice(0, 8)}: ${s.context} ${s.state} — ${s.description}`
            );
            if (!dryRun) post(run, repo, raw.head.sha, s, targetUrl);
        } catch (e) {
            failed++;
            console.error(`PR #${raw.number}: ${(e as Error).message}`);
        }
        const { removeLabels } = gatePlan({
            labels: (raw.labels ?? []).map((l) => l.name),
        });
        if (removeLabels.length === 0) continue;
        console.log(
            `PR #${raw.number}: removing ${removeLabels.join(", ")} — nothing holds a PR since the cut`
        );
        if (dryRun) continue;
        try {
            gh(run, [
                "pr",
                "edit",
                String(raw.number),
                "--repo",
                repo,
                "--remove-label",
                removeLabels.join(","),
            ]);
        } catch (e) {
            failed++;
            console.error(`PR #${raw.number}: ${(e as Error).message}`);
        }
    }
    return failed === 0 ? 0 : 1;
}

process.exit(main());
