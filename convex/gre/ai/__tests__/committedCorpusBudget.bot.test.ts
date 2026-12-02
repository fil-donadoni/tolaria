// A hook or test that rebuilds the committed Verdict corpus takes its timeout
// from the corpus, never from a literal (issue #11546): the corpus grows with
// every `verdicts:exam` and every blade entry, and a budget fixed at one size
// reds the gate the day the corpus or the machine's load outgrows it — as the
// 60 s hook in `verdicts.bot.test.ts` did at 188 locked verdicts.
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { committedCorpusBudgetMs } from "./committedVerdictCorpus.fixture";
import { VERDICT_LOCK_PATH, serializeVerdictLock } from "../verdicts";

const REPO = resolve(__dirname, "../../../..");

function botTestFiles(dir: string): string[] {
    const out: string[] = [];
    const walk = (d: string) => {
        const entries = readdirSync(d, { withFileTypes: true });
        for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            if (e.name === "node_modules" || e.name.startsWith(".")) continue;
            const path = join(d, e.name);
            if (e.isDirectory()) walk(path);
            else if (e.name.endsWith(".bot.test.ts")) out.push(path);
        }
    };
    walk(dir);
    return out;
}

/** A timeout passed as a numeric literal to `it` / `beforeAll` / … — the
 *  closing `}, 60_000);` shape every call site in this repo uses. */
const LITERAL_TIMEOUT = /\},\s*\d[\d_]*\s*\)/;

/** The files that rebuild the committed corpus but budget a literal. */
function literalCorpusBudgets(
    files: readonly { path: string; text: string }[]
): string[] {
    return files
        .filter(
            (f) =>
                /\bcommittedVerdictCorpus\(/.test(f.text) &&
                // A literal, or no budget at all (the project's 60 s default).
                (LITERAL_TIMEOUT.test(f.text) ||
                    !/\bcommittedCorpusBudgetMs\(/.test(f.text))
        )
        .map((f) => f.path);
}

describe("the committed-corpus budget (issue #11546)", () => {
    it("no bot test that rebuilds the committed corpus budgets it with a literal", () => {
        const files = ["convex", "scripts"]
            .flatMap((d) => botTestFiles(join(REPO, d)))
            // This file's own examples are the shapes it refuses.
            .filter((path) => path !== __filename)
            .map((path) => ({
                path: relative(REPO, path),
                text: readFileSync(path, "utf8"),
            }));
        const readers = files.filter((f) =>
            /\bcommittedVerdictCorpus\(/.test(f.text)
        );
        expect(readers.length).toBeGreaterThan(0);
        expect(
            literalCorpusBudgets(files),
            "time the hook or test with committedCorpusBudgetMs(<rebuilds>), not a literal"
        ).toEqual([]);
    });

    it("refuses a reader with a literal timeout or none, and passes one with the budget", () => {
        const reader = "const c = await committedVerdictCorpus();";
        expect(
            literalCorpusBudgets([
                {
                    path: "a",
                    text: `it("x", async () => { ${reader} }, 60_000);`,
                },
                {
                    path: "b",
                    text: `it("x", async () => { ${reader} }, committedCorpusBudgetMs(1));`,
                },
                { path: "c", text: `it("x", () => {}, 60_000);` },
                { path: "d", text: `it("x", async () => { ${reader} });` },
            ])
        ).toEqual(["a", "d"]);
    });

    it("grows with the lock and with the rebuilds", () => {
        const root = mkdtempSync(join(tmpdir(), "corpus-budget-"));
        try {
            mkdirSync(join(root, "data"));
            const lockOf = (n: number) =>
                serializeVerdictLock({
                    verdictIds: Array.from(
                        { length: n },
                        (_, i) => `v1-${i.toString(16).padStart(64, "0")}`
                    ),
                    packHash: "0".repeat(64),
                });
            writeFileSync(join(root, VERDICT_LOCK_PATH), lockOf(10));
            const small = committedCorpusBudgetMs(1, [], root);
            writeFileSync(join(root, VERDICT_LOCK_PATH), lockOf(20));
            const large = committedCorpusBudgetMs(1, [], root);
            expect(large).toBeGreaterThan(small);
            expect(committedCorpusBudgetMs(2, [], root)).toBeGreaterThan(large);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
