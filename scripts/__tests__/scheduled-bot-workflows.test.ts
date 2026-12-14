import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// The Bot's scheduled work (ADR 0191 §2, §3, issue #12439): the two blade
// workflows and the Bot-against-Bot smoke run on the clock on GitHub-hosted
// runners, never on a PR or a push, and report through `health:report` (the
// health issue filer) — the filer's own tests cover family, known-red and
// close behaviour (`health-issues.test.ts`).

const REPO = join(__dirname, "..", "..");
const WORKFLOWS = ["blade-census", "blade-robustness", "bot-smoke"] as const;

interface Job {
    "runs-on"?: string;
    steps?: { run?: string }[];
}
interface Workflow {
    on: Record<string, unknown>;
    jobs: Record<string, Job>;
}

function load(name: string): Workflow {
    return parse(
        readFileSync(join(REPO, ".github", "workflows", `${name}.yml`), "utf8")
    ) as Workflow;
}

describe.each(WORKFLOWS)("%s", (name) => {
    const wf = load(name);

    it("runs on a schedule, with no PR or push trigger", () => {
        expect(Object.keys(wf.on)).toContain("schedule");
        for (const trigger of Object.keys(wf.on))
            expect(["schedule", "workflow_dispatch"]).toContain(trigger);
    });

    it("runs every job on a GitHub-hosted runner", () => {
        for (const job of Object.values(wf.jobs))
            expect(String(job["runs-on"])).toMatch(/^ubuntu-/);
    });

    it("reports through health:report", () => {
        const runs = Object.values(wf.jobs)
            .flatMap((j) => j.steps ?? [])
            .map((s) => s.run ?? "");
        expect(runs.some((r) => r.includes("bun run health:report"))).toBe(
            true
        );
    });
});
