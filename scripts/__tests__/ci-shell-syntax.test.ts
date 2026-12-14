import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Issue #12637: `scripts/ci/local-backend.sh` did not parse (an apostrophe
// inside a double-quoted `${VAR:?word}` opened a single quote), and the only
// jobs that run it — the Batch Gate's browser smoke and the nightly UI walk —
// never run on a PR head, so every Mergify batch failed in a second. `bash -n`
// parses without running: a script that cannot parse reds here, on the head.

// Named as literals, not only listed from the directory: a literal path is
// an edge the Batch Gate's one-hop walk follows, so a PR touching any one of
// them runs this test on its head.
const SCRIPTS = [
    "scripts/ci/job-worktree.sh",
    "scripts/ci/local-backend.sh",
    "scripts/ci/run-quiet.sh",
    "scripts/ci/setup-bun.sh",
    "scripts/ci/setup-node.sh",
];
const REPO_ROOT = join(__dirname, "..", "..");

describe("scripts/ci/*.sh parse (issue #12637)", () => {
    it("names every shell script in scripts/ci, and nothing else", () => {
        const onDisk = readdirSync(join(REPO_ROOT, "scripts/ci"))
            .filter((f) => f.endsWith(".sh"))
            .map((f) => `scripts/ci/${f}`)
            .sort();
        expect(onDisk).toEqual(SCRIPTS);
    });

    it.each(SCRIPTS)("%s parses under bash -n", (file) => {
        const r = spawnSync("bash", ["-n", join(REPO_ROOT, file)], {
            encoding: "utf8",
            timeout: 10_000,
        });
        expect(r.status, r.error?.message ?? r.stderr).toBe(0);
        expect(r.stderr).toBe("");
    });
});
