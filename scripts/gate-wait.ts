#!/usr/bin/env bun
/**
 * `bun run gate:wait <PR#>` — wait for the Batch Gate on a PR's head (ADR
 * 0191 §5, issue #12433: a session waits for the gate on its PR head, so it
 * repairs its own break before a batch forms).
 *
 * It blocks in the FOREGROUND for at most `WAIT_S` and exits with the gate's
 * verdict, or 75 "still running" — the contract of `gate:run`: re-run the
 * identical command until an exit code other than 75 comes back, with the
 * Bash tool's `timeout` at its 600000 ms maximum.
 *
 *   0   the gate is green on the PR's current head
 *   1   the gate is red: the failing jobs are printed, with the run to read
 *   75  no verdict yet (no run on the head, or one still going)
 *   2   usage
 *
 * The decision is `gateWait` (`lib/merge-manual.ts`); this file is the I/O.
 */
import { gh } from "./lib/gh";
import { gateWait, type CheckRunView } from "./lib/merge-manual";

const WAIT_S = 480;
const POLL_S = 20;
const STILL_RUNNING = 75;

function headOf(pr: number): string {
    return gh([
        "pr",
        "view",
        String(pr),
        "--json",
        "headRefOid",
        "--jq",
        ".headRefOid",
    ]).trim();
}

function checkRuns(head: string): CheckRunView[] {
    return gh([
        "api",
        "--paginate",
        `repos/{owner}/{repo}/commits/${head}/check-runs?per_page=100`,
        "--jq",
        ".check_runs[] | {id, name, headSha: .head_sha, status, conclusion} | tojson",
    ])
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as CheckRunView);
}

function main(): number {
    const numbers = process.argv.slice(2).filter((a) => /^#?\d+$/.test(a));
    if (numbers.length !== 1) {
        console.error("usage: bun run gate:wait <PR#>");
        return 2;
    }
    const pr = Number(numbers[0].replace(/^#/, ""));
    const deadline = Date.now() + WAIT_S * 1000;
    for (;;) {
        const head = headOf(pr);
        const runs = checkRuns(head);
        const verdict = gateWait(runs, head);
        if (verdict.kind === "green") {
            console.log(
                `gate:wait: PR #${pr} — gate GREEN on head ${head.slice(0, 12)}`
            );
            return 0;
        }
        if (verdict.kind === "red") {
            const red = runs
                .filter(
                    (r) =>
                        r.headSha === head &&
                        r.status === "completed" &&
                        r.conclusion !== "success" &&
                        r.conclusion !== "skipped" &&
                        r.conclusion !== "neutral" &&
                        r.conclusion !== "cancelled"
                )
                .map((r) => `${r.name} (${r.conclusion}, check-run ${r.id})`);
            console.error(
                `✗ gate:wait: PR #${pr} — gate RED (${verdict.conclusion}) on head ${head.slice(0, 12)}\n` +
                    `  red jobs: ${red.join(", ") || "none named"}\n` +
                    `  read one: gh run view --job <check-run id> --log-failed\n` +
                    `  fix it here, push, \`bun run land:ready ${pr}\`, then wait again`
            );
            return 1;
        }
        if (Date.now() + POLL_S * 1000 > deadline) {
            console.log(
                `gate:wait: PR #${pr} — no verdict yet on head ${head.slice(0, 12)}; re-run the same command (exit ${STILL_RUNNING})`
            );
            return STILL_RUNNING;
        }
        Bun.sleepSync(POLL_S * 1000);
    }
}

if (import.meta.main) {
    try {
        process.exit(main());
    } catch (err) {
        console.error(`✗ gate:wait: ${(err as Error).message}`);
        process.exit(1);
    }
}
