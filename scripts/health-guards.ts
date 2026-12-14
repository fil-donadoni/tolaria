/**
 * `bun run health:guards` — the guards that are not vitest, run for Scheduled
 * Health (ADR 0191 §2–§3, issue #12436). The Batch Gate admits only the
 * guards that cost seconds and protect the product (`GUARD_TABLE`); the
 * ratchets, censuses, the type-check of test files and the harness policing
 * run here, on the base tip, and REPORT: every step runs whatever the one
 * before said, and its section in the log is `health:report`'s input
 * (`===== bun run <step> (exit N) =====`), so a red one opens a `health-red`
 * issue instead of failing a PR.
 *
 *   bun scripts/health-guards.ts <log-path>
 *
 * Exit 0 always once every step ran: the verdict is the log's, not this
 * process's (the workflow step must not fail the job — the report job reads).
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { HEALTH_GUARD_STEPS } from "./lib/health-step";

const logPath = process.argv[2];
if (!logPath) {
    console.error("usage: bun scripts/health-guards.ts <log-path>");
    process.exit(2);
}

writeFileSync(logPath, "");
for (const step of HEALTH_GUARD_STEPS) {
    const started = Date.now();
    const run = spawnSync("bun", ["run", step], {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
    });
    const exit = run.status === null ? "null" : String(run.status);
    appendFileSync(
        logPath,
        `===== bun run ${step} (exit ${exit}) =====\n${run.stdout ?? ""}${run.stderr ?? ""}\n`
    );
    console.log(
        `- ${step}: exit ${exit} (${Math.round((Date.now() - started) / 1000)} s)`
    );
}
