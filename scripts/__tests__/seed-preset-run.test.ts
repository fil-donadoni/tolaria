// Where a Preset Deck seed WRITES (issue #3499).
//
// WHY THIS IS A TEST AND NOT A COMMENT. A Preset Deck is a ROW, and the Card
// Definitions its list names are CODE. A release pushes the code and wrote no
// rows, so production had every Psychatog card live and no Psychatog list to
// pick — for as long as nobody looked. Nothing in the suite could see that:
// the seed tool was correct, it was simply never aimed at production, and the
// only evidence of a wrong aim is a row in a deployment no test can reach.
//
// So the aim itself is asserted here: the target's cwd and deployment-selection
// flags are pure, and the chaining of the deploy-time entry point after
// `convex deploy` is a string in a config file.

import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import {
    DEPLOY_KEY_ENV_VARS,
    parsePresetSeedDigest,
    presetSeedOwed,
    presetSetDigest,
    resolveSeedTarget,
    seedPresetArgv,
} from "../lib/seed-preset-run";
import { primaryCheckout } from "../lib/primary-checkout";
import { parseArgs } from "../seed-preset-deck";
import type { PresetPayload } from "../lib/preset-deck-seed";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..", "..");

const PAYLOAD: PresetPayload = {
    name: "Psychatog",
    format: "premodern",
    description: "Premodern Tier 1 — list supplied 2026-08-23.",
    colors: ["U", "B"],
    cards: [],
    sideboard: [],
};

describe("resolveSeedTarget (issue #3499)", () => {
    it("refuses the deploy-time target when the environment names no deploy key", () => {
        const plan = resolveSeedTarget("deployment", {}, "/build");
        expect(plan.cwd).toBeUndefined();
        expect(plan.error).toContain(DEPLOY_KEY_ENV_VARS[0]);
    });

    it("runs in the build's own checkout once a deploy key is present", () => {
        // The point of the target: no `.env.local` anywhere near it. A hosting
        // build has one checkout and one key, and the key is the whole
        // deployment selection.
        const plan = resolveSeedTarget(
            "deployment",
            { CONVEX_DEPLOY_KEY: "prod:tolaria|abc" },
            "/build"
        );
        expect(plan.error).toBeUndefined();
        expect(plan.cwd).toBe("/build");
    });

    it("pins production explicitly, because a PROJECT-scoped key defaults to dev", () => {
        // A deployment-scoped key ignores the flag with a log line; a
        // project-scoped key — the shape a hosting provider is usually given —
        // resolves `convex run` with no selection flag to the project's DEV
        // deployment, silently seeding somewhere the deploy never touched.
        const plan = resolveSeedTarget(
            "deployment",
            { CONVEX_DEPLOY_KEY: "project:tolaria|abc" },
            "/build"
        );
        expect(plan.flags).toContain("--prod");
    });

    it("leaves the local target alone even when a deploy key is in the environment", () => {
        const plan = resolveSeedTarget(
            "local",
            { CONVEX_DEPLOY_KEY: "prod:tolaria|abc" },
            "/build"
        );
        expect(plan.cwd).toBe(primaryCheckout());
        expect(plan.flags).toEqual([]);
    });
});

describe("resolveSeedTarget production (issue #7341)", () => {
    it("writes the linked project's production from the primary checkout, no key needed", () => {
        const plan = resolveSeedTarget("production", {}, "/elsewhere");
        expect(plan.error).toBeUndefined();
        expect(plan.cwd).toBe(primaryCheckout());
        expect(plan.flags).toEqual(["--prod"]);
    });

    it("refuses when a deploy key in the environment would override the CLI login", () => {
        const plan = resolveSeedTarget(
            "production",
            { CONVEX_DEPLOY_KEY: "dev:tolaria|abc" },
            "/elsewhere"
        );
        expect(plan.cwd).toBeUndefined();
        expect(plan.error).toContain("CONVEX_DEPLOY_KEY");
    });
});

describe("parseArgs --prod (issue #7341)", () => {
    it("selects the production target", () => {
        expect(parseArgs(["--all", "--prod"]).target).toBe("production");
    });

    it("refuses --prod together with --deploy", () => {
        expect(() => parseArgs(["--all", "--prod", "--deploy"])).toThrow(
            /--deploy OR --prod/
        );
    });

    it("names a script that sweeps with --prod", () => {
        const pkg = JSON.parse(
            readFileSync(join(ROOT, "package.json"), "utf8")
        ) as { scripts: Record<string, string> };
        expect(pkg.scripts["seed:preset:prod"]).toMatch(/--all --prod$/);
    });
});

describe("seedPresetArgv (issue #3499)", () => {
    it("puts the selection flags before the function and the payload last", () => {
        const argv = seedPresetArgv("psychatog", PAYLOAD, ["--prod"]);
        expect(argv.slice(0, 3)).toEqual(["convex", "run", "--prod"]);
        expect(argv.at(-2)).toBe("decks:seedPresetDirect");
        expect(JSON.parse(argv.at(-1)!)).toMatchObject({
            expectedSlug: "psychatog",
        });
    });
});

describe("parseArgs --deploy (issue #3499)", () => {
    it("defaults to the developer's own deployment", () => {
        expect(parseArgs(["psychatog"]).target).toBe("local");
    });

    it("switches the sweep to the deploy environment's deployment", () => {
        expect(parseArgs(["--all", "--deploy"]).target).toBe("deployment");
    });
});

describe("the hosting build seeds the presets (issue #3499)", () => {
    it("chains the deploy-time sweep AFTER the Convex deploy", () => {
        // Order is the assertion, not presence: seeding before the deploy
        // would write rows against the previous bundle, which is how a list
        // whose last card just landed stays unseedable for one more release.
        const build = (
            JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
                buildCommand: string;
            }
        ).buildCommand;
        const deployAt = build.indexOf("convex deploy");
        const seedAt = build.indexOf("seed:preset:deploy");
        expect(deployAt).toBeGreaterThanOrEqual(0);
        expect(seedAt).toBeGreaterThan(deployAt);
    });

    it("names a script that exists and carries the --deploy flag", () => {
        const pkg = JSON.parse(
            readFileSync(join(ROOT, "package.json"), "utf8")
        ) as { scripts: Record<string, string> };
        expect(pkg.scripts["seed:preset:deploy"]).toContain("--deploy");
        expect(pkg.scripts["seed:preset:deploy"]).toContain("--all");
        // Issue #12432: a deploy with no preset change runs no seed mutation.
        expect(pkg.scripts["seed:preset:deploy"]).toContain("--if-changed");
    });
});

describe("the hosting build does only what a deploy needs (issue #12432, ADR 0191 § 4)", () => {
    const build = (
        JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
            buildCommand: string;
        }
    ).buildCommand;
    const pkg = JSON.parse(
        readFileSync(join(ROOT, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };

    it("bundles without type-checking — the gate already ran tsc", () => {
        const bundle = /--cmd '([^']+)'/.exec(build)?.[1] ?? "";
        expect(bundle).toBe("bun run build:deploy");
        expect(pkg.scripts["build:deploy"]).toContain("vite build");
        expect(pkg.scripts["build:deploy"]).not.toMatch(/\btsc\b/);
        // `convex deploy` type-checks `convex/` itself unless told not to.
        expect(build).toMatch(/convex deploy --typecheck disable/);
    });

    it("leaves prints:sync to the scheduled workflow", () => {
        expect(build).not.toContain("prints:sync");
        const workflow = readFileSync(
            join(ROOT, ".github/workflows/prints-sync.yml"),
            "utf8"
        );
        expect(workflow).toMatch(/schedule:/);
        expect(workflow).toContain("bun run prints:sync:deploy");
    });

    // Runs the workflow step's own `run:` block with the sync swapped for
    // `sync` — never the real command: no `bun run`, no deploy key.
    function runSyncStep(sync: string) {
        const workflow = readFileSync(
            join(ROOT, ".github/workflows/prints-sync.yml"),
            "utf8"
        );
        const block =
            /- name: prints:sync\n[\s\S]*?run: \|\n([\s\S]*?)(?:\n\s*- (?:name|uses):|$)/.exec(
                workflow
            )?.[1];
        expect(block).toBeDefined();
        const indent = /^( *)/.exec(block ?? "")?.[1].length ?? 0;
        const script = (block ?? "")
            .split("\n")
            .map((line) => line.slice(indent))
            .join("\n")
            .replace("bun run prints:sync:deploy", sync);
        expect(script).not.toContain("bun run");
        const dir = mkdtempSync(join(tmpdir(), "prints-sync-step-"));
        try {
            const summary = join(dir, "summary.txt");
            const env: NodeJS.ProcessEnv = {
                ...process.env,
                RUNNER_TEMP: dir,
                GITHUB_STEP_SUMMARY: summary,
            };
            delete env.CONVEX_DEPLOY_KEY;
            // GitHub runs `shell: bash` as `bash --noprofile --norc -eo pipefail`.
            const r = spawnSync(
                "bash",
                ["--noprofile", "--norc", "-eo", "pipefail", "-c", script],
                { env, encoding: "utf8", timeout: 10_000 }
            );
            const text = existsSync(summary)
                ? readFileSync(summary, "utf8")
                : "";
            return { r, summary: text };
        } finally {
            rmSync(dir, {
                recursive: true,
                force: true,
                maxRetries: 10,
                retryDelay: 100,
            });
        }
    }

    it("a skipped sync leaves the step green, its summary saying so", () => {
        // the old script's skip: no `scanned` / `SYNC` line at all
        const { r, summary } = runSyncStep(
            "echo 'prints-sync: tables synced for the current definition set, skipping.'"
        );
        expect(r.status, `signal=${r.signal} stderr=${r.stderr}`).toBe(0);
        expect(summary).toContain("no sync line printed");
    });

    it("a failed sync still fails the step", () => {
        const { r } = runSyncStep("(echo 'prints-sync: boom'; exit 3)");
        expect(r.status, `signal=${r.signal} stderr=${r.stderr}`).toBe(3);
    });
});

describe("presetSeedOwed — seed only when a preset changed (issue #12432)", () => {
    const other: PresetPayload = { ...PAYLOAD, name: "Goblins" };
    const set = [
        { slug: "psychatog", payload: PAYLOAD },
        { slug: "goblins", payload: other },
    ];
    const digest = presetSetDigest(set);

    it("owes no seed when the recorded digest matches the set", () => {
        expect(presetSeedOwed(digest, presetSetDigest(set))).toBe(false);
    });

    it("owes a seed when a list's payload changed", () => {
        const changed = presetSetDigest([
            { slug: "psychatog", payload: { ...PAYLOAD, colors: ["U"] } },
            { slug: "goblins", payload: other },
        ]);
        expect(presetSeedOwed(digest, changed)).toBe(true);
    });

    it("owes a seed when a list joined or left the set", () => {
        expect(presetSeedOwed(digest, presetSetDigest(set.slice(0, 1)))).toBe(
            true
        );
    });

    it("reads the CLI's empty output for a null result as never recorded", () => {
        expect(parsePresetSeedDigest("")).toEqual({ digest: null });
        expect(parsePresetSeedDigest('"abc"\n')).toEqual({ digest: "abc" });
        expect(parsePresetSeedDigest("garbage").digest).toBeUndefined();
    });

    it("owes a seed when nothing was recorded or the read failed", () => {
        expect(presetSeedOwed(null, digest)).toBe(true);
        expect(presetSeedOwed(undefined, digest)).toBe(true);
    });

    it("does not depend on sweep order or on key order", () => {
        const reordered = presetSetDigest([
            {
                slug: "goblins",
                payload: {
                    sideboard: [],
                    cards: [],
                    colors: other.colors,
                    description: other.description,
                    format: other.format,
                    name: other.name,
                },
            },
            { slug: "psychatog", payload: PAYLOAD },
        ]);
        expect(reordered).toBe(digest);
    });
});

describe("parseArgs --if-changed (issue #12432)", () => {
    it("is a sweep flag", () => {
        expect(parseArgs(["--all", "--deploy", "--if-changed"]).ifChanged).toBe(
            true
        );
        expect(parseArgs(["--all"]).ifChanged).toBe(false);
    });

    it("refuses a single slug — the digest covers the whole set", () => {
        expect(() => parseArgs(["psychatog", "--if-changed"])).toThrow(
            /needs --all/
        );
    });
});
