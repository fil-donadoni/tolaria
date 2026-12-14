import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Issue #12637: `scripts/ci/local-backend.sh` did not parse (an apostrophe
// inside a double-quoted `${VAR:?word}` opened a single quote), and the only
// jobs that run it — the Batch Gate's browser smoke and the nightly UI walk —
// never run on a PR head, so every Mergify batch failed in a second. `bash -n`
// parses without running: a script that cannot parse reds here, on the head.

const CI_DIR = join(__dirname, "..", "ci");
const SCRIPTS = readdirSync(CI_DIR).filter((f) => f.endsWith(".sh"));

describe("scripts/ci/*.sh parse (issue #12637)", () => {
    it("finds the shell scripts the hosted jobs run", () => {
        expect(SCRIPTS).toContain("local-backend.sh");
    });

    it.each(SCRIPTS)("%s parses under bash -n", (file) => {
        const r = spawnSync("bash", ["-n", join(CI_DIR, file)], {
            encoding: "utf8",
            timeout: 10_000,
        });
        expect(r.stderr).toBe("");
        expect(r.status).toBe(0);
    });
});
