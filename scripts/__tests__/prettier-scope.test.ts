/**
 * Prettier formats code at commit, and nothing verifies formatting (ADR 0191
 * §7, issue #12438). Formatting drift can no longer fail a landing, and
 * markdown and data JSON are outside Prettier's scope, so the docs lane
 * leaves a hand-aligned table as it was written.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HEALTH_GUARD_STEPS } from "../lib/health-step";

const REPO_ROOT = join(__dirname, "..", "..");

const pkg = JSON.parse(
    readFileSync(join(REPO_ROOT, "package.json"), "utf8")
) as {
    scripts: Record<string, string>;
    "lint-staged": Record<string, string | string[]>;
};

const FORMATTED = ["ts", "tsx", "js", "jsx", "css"];

/** The extensions a `*.ext` / `*.{a,b}` glob names. */
function globExtensions(glob: string): string[] {
    const m = /^\*\.(?:\{([^}]+)\}|([\w]+))$/.exec(glob);
    if (!m) throw new Error(`unexpected lint-staged glob ${glob}`);
    return (m[1] ?? m[2]).split(",");
}

/** A verifying prettier call: `format:check`, or `prettier --check` / `-c`. */
const VERIFIES_FORMAT =
    /format:check|prettier\b[^|&;\n]*\s(--check|-c|--list-different|-l)\b/;

describe("Prettier's scope", () => {
    it("lint-staged formats staged code and CSS only", () => {
        const prettierGlobs = Object.entries(pkg["lint-staged"])
            .filter(([, cmd]) => [cmd].flat().some((c) => /prettier/.test(c)))
            .map(([glob]) => glob);
        const exts = new Set(prettierGlobs.flatMap(globExtensions));
        expect([...exts].sort()).toEqual([...FORMATTED].sort());
    });

    it("`bun run format` reaches code and CSS only", () => {
        expect(pkg.scripts.format).toContain(`"**/*.{${FORMATTED.join(",")}}"`);
    });

    it("prettier ignores markdown and data JSON, so a hand-aligned table survives", async () => {
        const prettier = await import("prettier");
        const ignorePath = join(REPO_ROOT, ".prettierignore");
        const ignored = async (p: string) =>
            (await prettier.getFileInfo(join(REPO_ROOT, p), { ignorePath }))
                .ignored;
        expect(await ignored("docs/agents/quality-gates.md")).toBe(true);
        expect(await ignored("README.md")).toBe(true);
        expect(await ignored("data/verdicts.lock.json")).toBe(true);
        expect(await ignored("src/main.tsx")).toBe(false);
        expect(await ignored("src/index.css")).toBe(false);
    });
});

describe("no gate verifies formatting", () => {
    it("no package script runs a formatting check", () => {
        const offenders = Object.entries(pkg.scripts)
            .filter(([, cmd]) => VERIFIES_FORMAT.test(cmd))
            .map(([name]) => name);
        expect(offenders).toEqual([]);
        expect(pkg.scripts["format:check"]).toBeUndefined();
    });

    it("Scheduled Health runs no formatting check", () => {
        expect(HEALTH_GUARD_STEPS).not.toContain("format:check");
    });

    it("no husky hook, workflow or action runs a formatting check", () => {
        const files = [
            ...readdirSync(join(REPO_ROOT, ".husky"), { withFileTypes: true })
                .filter((d) => d.isFile())
                .map((d) => join(".husky", d.name)),
            ...readdirSync(join(REPO_ROOT, ".github"), { recursive: true })
                .map(String)
                .filter((f) => /\.ya?ml$/.test(f))
                .map((f) => join(".github", f)),
        ];
        const offenders = files.filter((f) =>
            readFileSync(join(REPO_ROOT, f), "utf8")
                .split("\n")
                .filter((l) => !/^\s*#/.test(l))
                .some((l) => VERIFIES_FORMAT.test(l))
        );
        expect(offenders).toEqual([]);
    });
});
