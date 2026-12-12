import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * The two custom restrictions the linter carries (issue #12423, ADR 0191 §7)
 * still fire under Oxlint, where they must and nowhere else:
 *
 *   - ADR 0046, the registry seam: production code never imports a set module
 *     (`no-restricted-imports`); tests and the set modules themselves may;
 *   - issue #10126, no `for…of` in the engine the Brain searches
 *     (`tolaria/no-for-of`, a rule of `scripts/oxlint/tolaria-plugin.js`);
 *     the rest of the tree, tests and the set modules may loop as they like.
 *
 * Each fixture is linted with the REPO's own `.oxlintrc.json` and plugin,
 * copied into a scratch tree so the fixture paths match the config's globs
 * exactly as a real file would — a config edit that drops either rule, or
 * widens an exemption over production code, reds here.
 */
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const OXLINT = path.join(REPO_ROOT, "node_modules", ".bin", "oxlint");
const PLUGIN = "scripts/oxlint/tolaria-plugin.js";

const SET_IMPORT = (rel: string) =>
    `import { lightningBolt } from "${rel}cards/sets/lea";\nexport const card = lightningBolt;\n`;
const FOR_OF =
    "export function sum(xs: number[]): number {\n    let n = 0;\n    for (const x of xs) n += x;\n    return n;\n}\n";

/** Fixture path → its source. */
const FIXTURES: Record<string, string> = {
    "convex/gre/seamBypass.ts": SET_IMPORT("../"),
    "src/lib/seamBypass.ts": SET_IMPORT("../../convex/"),
    "convex/gre/__tests__/seamFixture.test.ts": SET_IMPORT("../../"),
    "convex/cards/sets/lea/reexport.ts": SET_IMPORT("../../../"),
    "convex/gre/loop.ts": FOR_OF,
    "convex/cards/loop.ts": FOR_OF,
    "src/lib/loop.ts": FOR_OF,
    "convex/gre/__tests__/loop.test.ts": FOR_OF,
    "convex/cards/sets/lea/loop.ts": FOR_OF,
};

interface Finding {
    file: string;
    rule: string;
}

let scratch = "";
let findings: Finding[] = [];

beforeAll(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-restrictions-"));
    for (const rel of [".oxlintrc.json", PLUGIN]) {
        fs.mkdirSync(path.dirname(path.join(scratch, rel)), {
            recursive: true,
        });
        fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(scratch, rel));
    }
    for (const [rel, text] of Object.entries(FIXTURES)) {
        fs.mkdirSync(path.dirname(path.join(scratch, rel)), {
            recursive: true,
        });
        fs.writeFileSync(path.join(scratch, rel), text);
    }
    const r = spawnSync(OXLINT, ["--format", "json", "."], {
        cwd: scratch,
        encoding: "utf8",
        // A wedged linter must red, never hang the worker (spawnSync blocks
        // it, so vitest's own timeout cannot fire).
        timeout: 20_000,
    });
    if (r.error || r.signal) {
        throw new Error(
            `oxlint did not finish: ${String(r.error ?? r.signal)}\n${r.stderr}`
        );
    }
    findings = parseFindings(r.stdout);
});

afterAll(() => {
    if (scratch)
        fs.rmSync(scratch, {
            recursive: true,
            force: true,
            maxRetries: 10,
            retryDelay: 100,
        });
});

function parseFindings(stdout: string): Finding[] {
    const report = JSON.parse(stdout) as {
        diagnostics: { code: string; filename: string }[];
    };
    return report.diagnostics.map((d) => ({
        file: d.filename.split(path.sep).join("/"),
        // `eslint(no-restricted-imports)` / `tolaria(no-for-of)` → bare id.
        rule: d.code.replace(/^[\w-]+\((.*)\)$/, "$1"),
    }));
}

function rulesAt(file: string): string[] {
    return findings
        .filter((f) => f.file === file)
        .map((f) => f.rule)
        .sort();
}

describe("ADR 0046 — a set module is reached through the registry seam", () => {
    it.each(["convex/gre/seamBypass.ts", "src/lib/seamBypass.ts"])(
        "flags the set-module import in production code (%s)",
        (file) => {
            expect(rulesAt(file)).toEqual(["no-restricted-imports"]);
        }
    );

    it.each([
        "convex/gre/__tests__/seamFixture.test.ts",
        "convex/cards/sets/lea/reexport.ts",
    ])("leaves a test or a set module alone (%s)", (file) => {
        expect(rulesAt(file)).toEqual([]);
    });
});

describe("issue #10126 — no `for…of` in the engine", () => {
    it.each(["convex/gre/loop.ts", "convex/cards/loop.ts"])(
        "flags the loop in engine code (%s)",
        (file) => {
            expect(rulesAt(file)).toEqual(["no-for-of"]);
        }
    );

    it.each([
        "src/lib/loop.ts",
        "convex/gre/__tests__/loop.test.ts",
        "convex/cards/sets/lea/loop.ts",
    ])("leaves the loop alone outside the engine (%s)", (file) => {
        expect(rulesAt(file)).toEqual([]);
    });
});
