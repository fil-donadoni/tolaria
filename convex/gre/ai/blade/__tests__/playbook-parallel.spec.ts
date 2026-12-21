// `bun run playbook:parallel` — the engine half (issue #13803). Not a test: a
// runner the script spawns, gated on the output path it is handed, for the
// reason `verdict-judge.spec.ts` gives (the engine reaches `lib.dom`, which a
// `scripts/` entry cannot import). It reads each rule file, builds and lowers
// its Parallel Scenarios (`parallelCandidatesOf`) and writes what goes to the
// judge and what was refused before it, as one JSON `ParallelBuild`.
//
// Env: PLAYBOOK_PARALLEL_RULES=<rule.json>[,…] (required),
// PLAYBOOK_PARALLEL_BUILT=<path> (required), PLAYBOOK_PARALLEL_SOURCE_ID
// (the judge's source id, `parallelSourceOf`), PLAYBOOK_CATALOGUE_VERSION.
// Unset — every `bun run test:blade` — it skips. Behaviour is asserted in
// `scripts/__tests__/playbook-parallel.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../registry";
import { parallelCandidatesOf } from "../../playbook/parallel";
import type { ParallelBuild, RuleOfEngagementFile } from "../../playbook/types";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const RULES = ENV.PLAYBOOK_PARALLEL_RULES;
const BUILT = ENV.PLAYBOOK_PARALLEL_BUILT;

describe.runIf(Boolean(RULES && BUILT))("playbook parallel — build", () => {
    it("builds and lowers every Parallel Scenario of every rule", async () => {
        const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
            readFileSync: (p: string, e: "utf8") => string;
            writeFileSync: (p: string, d: string) => void;
        };
        const out: ParallelBuild = { candidates: [], refusals: [] };
        let written = 0;
        for (const path of (RULES as string).split(",").filter(Boolean)) {
            const rule = JSON.parse(
                fs.readFileSync(path, "utf8")
            ) as RuleOfEngagementFile;
            if (
                typeof rule.origin !== "string" ||
                typeof rule.rule !== "string" ||
                !Array.isArray(rule.scenarios)
            ) {
                throw new Error(
                    `${path}: not a rule file ({origin, rule, scenarios})`
                );
            }
            written += rule.scenarios.length;
            const built = parallelCandidatesOf(rule, BLADE_SCENARIOS, {
                source: {
                    id: ENV.PLAYBOOK_PARALLEL_SOURCE_ID ?? "parallel:unknown",
                    kind: "parallel",
                },
                catalogueVersion: ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
            });
            out.candidates.push(...built.candidates);
            out.refusals.push(...built.refusals);
        }
        fs.writeFileSync(BUILT as string, JSON.stringify(out));
        expect(out.candidates.length + out.refusals.length).toBe(written);
    }, 0);
});
