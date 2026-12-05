// The info blue is a BANNER-ONLY hue (issue #11675, PRD #11670): a second
// component adopting it would blur "information" with whatever that component
// means. Source sweep over tracked files; the token is declared in index.css
// and consumed by the Banner primitive alone.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../.."
);
const ALLOWED = new Set([
    "src/index.css",
    "src/components/ui/banner.tsx",
    "src/components/ui/__tests__/banner.test.tsx",
    "src/__tests__/banner-only-hue.test.ts",
    "src/__tests__/design-tokens.test.ts",
]);
const HUE =
    /(?:--color-info\b|\b(?:bg|text|border(?:-[lrtbxy])?|ring|fill|stroke|from|to|via|outline|divide|shadow|decoration|caret|accent)-info(?:-strong)?\b)/;

function trackedSources(): string[] {
    return execFileSync("git", ["ls-files", "src"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
    })
        .split("\n")
        .filter((f) => /\.(tsx?|css)$/.test(f));
}

describe("info hue is banner-only (issue #11675)", () => {
    it("no file but the Banner primitive spells the info colour", () => {
        const offenders = trackedSources()
            .filter((f) => !ALLOWED.has(f))
            .filter((f) =>
                HUE.test(readFileSync(path.join(REPO_ROOT, f), "utf8"))
            );
        expect(offenders).toEqual([]);
    });

    it("the Banner primitive does use it (the sweep is not vacuous)", () => {
        const src = readFileSync(
            path.join(REPO_ROOT, "src/components/ui/banner.tsx"),
            "utf8"
        );
        expect(src).toMatch(HUE);
    });
});
