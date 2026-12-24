// Issue #4764 — every verdict of the committed corpus through the REAL search.
//
//  1. Always-on: the report's formatting on synthetic rows (zero cost).
//  2. The RUNNER (`bun run verdicts:search`, gated by BLADE_VERDICT_SEARCH=1)
//     — the registry, then the Verdict Lock (`committedVerdictCorpus`, the
//     corpus the Weight Fit guard reads), each verdict searched with a fixed
//     `iterations` budget on several seeds, and the agreement printed per
//     verdict, per class and for the timing class the fit no longer carries.
//     Report-only, never a gate.
//
//       bun run verdicts:search
//
//     A registry verdict is searched exactly as its blade entry is — the
//     entry's own budget and seeds. A locked verdict names no budget, so it
//     gets BLADE_VERDICT_SEARCH_ITERATIONS (default 400, the registry's most
//     common budget) on the blade's five seeds.
//     BLADE_VERDICT_SEARCH_SIDE=held-out restricts the run to the Verdicts the
//     Weight Fit never read and prints held-out pick agreement (issue #3982):
//     `bun run verdicts:pick-agreement`, run by hand after `verdicts:promote`.
//     BLADE_VERDICT_SEARCH_SIDE=playbook (issue #14280) reads the store's
//     Verdicts on the Playbook side instead, never the exam: where a constant
//     is set before the exam is read. The held-out
//     run fails unless it searched a verdict and every one searched
//     (`heldOutReceiptRefusals`), so its exit 0 makes the block a receipt.
//     BLADE_VERDICT_SEARCH_SEEDS=<n>[,<n>…] (issue #14269) replaces the locked
//     verdicts' five seeds: a second seed set reads how often a pick moves by
//     chance.
//     Options: BLADE_VERDICT_SEARCH_LABEL=<substring> (filter verdict ids),
//     BLADE_VERDICT_SEARCH_OUT=<path>.json (write rows + text),
//     BLADE_VARIANT=<name from LADDER_VARIANTS> (the A/B arm),
//     BLADE_VERDICT_SEARCH_PLAYBOOK=<entries.jsonl>[,<entries.jsonl>…] (ADR
//     0187: an in-memory Playbook over those entries — the files the service
//     loads — asked on every verdict and read beside the picks; it steers
//     the search only under a variant that weighs it, e.g.
//     `playbook-root-weight-1`), BLADE_VERDICT_SEARCH_PLAYBOOK_POLICY=<dir>
//     (issue #13712: the Playbook proposes with the exported Policy pair in
//     <dir>, read under `playbook-policy-weight-*`),
//     BLADE_VERDICT_SEARCH_PLAYBOOK_CLASSES=<class>[,…] (issue #13712: only
//     the proposals whose move is in those Decision Classes),
//     BLADE_VERDICT_SEARCH_SHARD=<i>/<n> (with a SIDE only: the i-th of n parts,
//     0-based, so n processes read the side between them; each part writes its
//     own BLADE_VERDICT_SEARCH_OUT and the rows are added up by the reader).
//
// It lives HERE, as a blade `*.spec.ts`, for the reason `verdict-report.spec.ts`
// gives: the blade module drags `lib.dom` into any script that imports it.
import { describe, expect, it, onTestFinished } from "vitest";
import { BLADE_SCENARIOS } from "../registry";
import { DEFAULT_BLADE_SEED } from "../runner";
import { LADDER_VARIANTS, setSearchVariant } from "../../searchVariant";
import { committedVerdictCorpus } from "../../__tests__/committedVerdictCorpus.fixture";
import { playbookSideStoreVerdicts } from "../../playbook/storeSide";
import { playbookOfEnv } from "./playbookFiles.helper";
import {
    burnedCountOf,
    formatHeldOutPickAgreement,
    formatPlaybookReading,
    formatVerdictSearchReport,
    heldOutReceiptRefusals,
    searchHeldOutVerdicts,
    searchVerdict,
    testPositionKeysOf,
    verdictsFromRegistry,
    type Verdict,
    type VerdictSearchBudget,
} from "../../verdicts";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const DEFAULT_SEEDS = [DEFAULT_BLADE_SEED, 1, 2, 3, 4];

describe("verdict search report formatting (issue #4764)", () => {
    it("prints the timing class beside the rest, and names a disagreement's picks", () => {
        const text = formatVerdictSearchReport(
            [
                {
                    verdictId: "registry:holds",
                    class: "pass",
                    timing: true,
                    agreed: 1,
                    seeds: 2,
                    picks: ["pass", "cast Impulse"],
                },
                {
                    verdictId: "registry:casts",
                    class: "cast",
                    timing: false,
                    agreed: 2,
                    seeds: 2,
                    picks: ["cast Bolt", "cast Bolt"],
                },
            ],
            "400 iterations"
        );
        expect(text).toContain("timing             : 1/2 (50.0%)");
        expect(text).toContain("everything else    : 2/2 (100.0%)");
        expect(text).toContain("  1/2 T registry:holds");
        expect(text).toContain("picks: pass | cast Impulse");
        expect(text).not.toContain("picks: cast Bolt");
    });
});

describe("the Verdict Grade through the search (PRD issue #10083)", () => {
    it("lists an Indifferent verdict and keeps it out of every tally", () => {
        const text = formatVerdictSearchReport(
            [
                {
                    verdictId: "store:clear",
                    class: "cast",
                    timing: false,
                    agreed: 2,
                    seeds: 2,
                    picks: [],
                },
                {
                    verdictId: "store:shrug",
                    class: "cast",
                    timing: false,
                    agreed: 0,
                    seeds: 0,
                    picks: [],
                    indifferent: true,
                },
            ],
            "400 iterations"
        );
        expect(text).toContain("— 1 verdicts, 400 iterations");
        expect(text).toContain("all                : 2/2 (100.0%)");
        expect(text).toContain("indifferent        : 1 verdicts");
        expect(text).toContain("    IND   store:shrug");
    });

    // A real registry position, searched once at its own budget: the move the
    // Bot plays there is made an accepted alternative of a Preferred verdict
    // naming another move right — agreement on every seed — while the same
    // verdict ungraded disagrees.
    it("counts the Bot's pick of an accepted alternative as agreement", () => {
        const entry = [...BLADE_SCENARIOS]
            .filter((s) => s.tier === "must")
            .sort((a, b) => a.budget.iterations - b.budget.iterations)
            .map((s) => ({
                s,
                v: verdictsFromRegistry([s]).verdicts[0] as Verdict | undefined,
            }))
            .find(
                ({ v }) =>
                    v?.answer.kind === "right" &&
                    v.answer.rightIndexes.length === 1 &&
                    v.candidates.length >= 2
            );
        if (entry === undefined || entry.v === undefined) {
            throw new Error("no single-right must entry to search");
        }
        const { s, v } = entry;
        const budget = {
            iterations: s.budget.iterations,
            seeds: [(s.seeds ?? [DEFAULT_BLADE_SEED])[0]],
        };
        const played = (v.answer as { rightIndexes: number[] }).rightIndexes[0];
        const other = played === 0 ? 1 : 0;
        const moved: Verdict = {
            ...v,
            answer: { kind: "right", rightIndexes: [other] },
        };
        expect(searchVerdict(moved, budget).agreed).toBe(0);
        expect(
            searchVerdict(
                {
                    ...moved,
                    reading: { grade: "preferred", acceptedIndexes: [played] },
                },
                budget
            ).agreed
        ).toBe(1);
        const shrug = searchVerdict(
            { ...moved, reading: { grade: "indifferent" } },
            budget
        );
        expect(shrug).toMatchObject({ indifferent: true, seeds: 0 });
    });
});

const RUN = ENV.BLADE_VERDICT_SEARCH === "1";

describe.runIf(RUN)("verdicts through the search (runner)", () => {
    it("searches every committed verdict and prints the agreement", async () => {
        // Fail-loud, as the blade suite's own BLADE_VARIANT is: a typo would
        // otherwise report the default rule under the variant's name.
        const variantName = ENV.BLADE_VARIANT;
        if (variantName) {
            const variant = LADDER_VARIANTS[variantName];
            if (!variant)
                throw new Error(`BLADE_VARIANT "${variantName}" is unknown`);
            setSearchVariant(variant);
            onTestFinished(() => setSearchVariant(null));
        }
        const iterations = Number(ENV.BLADE_VERDICT_SEARCH_ITERATIONS ?? 400);
        const seedText = ENV.BLADE_VERDICT_SEARCH_SEEDS;
        const seeds = seedText?.split(",").map(Number) ?? DEFAULT_SEEDS;
        if (seedText !== undefined && !/^\d+(,\d+)*$/.test(seedText)) {
            throw new Error(
                `BLADE_VERDICT_SEARCH_SEEDS "${seedText}" is not a comma-separated list of seeds`
            );
        }
        const label = ENV.BLADE_VERDICT_SEARCH_LABEL;
        const byId = new Map<string, (typeof BLADE_SCENARIOS)[number]>(
            BLADE_SCENARIOS.map((s) => [`registry:${s.label}`, s])
        );
        const budgetOf = (id: string): VerdictSearchBudget => {
            const entry = byId.get(id);
            return entry
                ? {
                      iterations: entry.budget.iterations,
                      seeds: entry.seeds ?? [DEFAULT_BLADE_SEED],
                  }
                : { iterations, seeds };
        };
        const { playbook, line } = await playbookOfEnv(
            ENV.BLADE_VERDICT_SEARCH_PLAYBOOK,
            ENV.BLADE_VERDICT_SEARCH_PLAYBOOK_CALIBRATION,
            ENV.BLADE_VERDICT_SEARCH_PLAYBOOK_POLICY,
            ENV.BLADE_VERDICT_SEARCH_PLAYBOOK_CLASSES
        );
        // A Policy variant with no Policy would report the Brain, or the
        // likeness reading, under the Policy's name.
        if (
            variantName?.startsWith("playbook-policy-") &&
            !(playbook && ENV.BLADE_VERDICT_SEARCH_PLAYBOOK_POLICY)
        ) {
            throw new Error(
                `BLADE_VARIANT=${variantName} reads the Playbook Policy: name the store (BLADE_VERDICT_SEARCH_PLAYBOOK) and the Policy's directory (BLADE_VERDICT_SEARCH_PLAYBOOK_POLICY)`
            );
        }
        const playbookLine = playbook
            ? `${line}; variant ${variantName ?? "none"}`
            : "";
        if (playbookLine) console.log(playbookLine);
        const { verdicts } = await committedVerdictCorpus(BLADE_SCENARIOS);
        const side = ENV.BLADE_VERDICT_SEARCH_SIDE;
        if (side && side !== "held-out" && side !== "playbook") {
            throw new Error(
                `BLADE_VERDICT_SEARCH_SIDE "${side}" is neither held-out nor playbook`
            );
        }
        const heldOut = side === "held-out";
        const shardText = ENV.BLADE_VERDICT_SEARCH_SHARD;
        const [index, of] = (shardText ?? "0/1").split("/").map(Number);
        if (
            !Number.isInteger(index) ||
            !Number.isInteger(of) ||
            index < 0 ||
            index >= of ||
            (shardText !== undefined && !side)
        ) {
            throw new Error(
                `BLADE_VERDICT_SEARCH_SHARD "${shardText}" is not <i>/<n> with 0 <= i < n on one side (BLADE_VERDICT_SEARCH_SIDE)`
            );
        }
        const selected = (
            side === "playbook"
                ? playbookSideStoreVerdicts(
                      verdicts,
                      testPositionKeysOf(BLADE_SCENARIOS)
                  ).filter((_, i) => i % of === index)
                : verdicts
        ).filter((v) => !label || v.id.includes(label));
        const log = (row: ReturnType<typeof searchVerdict>) => {
            console.log(
                `${`${row.agreed}/${row.seeds}`.padStart(5)} ${row.timing ? "T" : " "} ${row.verdictId}`
            );
            return row;
        };
        // The split is read over the WHOLE corpus (a Minimal Pair's side is its
        // unit's); the label filter does not apply to a held-out run.
        const rows = heldOut
            ? searchHeldOutVerdicts(
                  verdicts,
                  testPositionKeysOf(BLADE_SCENARIOS),
                  (v) => budgetOf(v.id),
                  (v, budget) => log(searchVerdict(v, budget, playbook)),
                  { index, of }
              )
            : selected.map((verdict) =>
                  log(searchVerdict(verdict, budgetOf(verdict.id), playbook))
              );
        const budgetLine = `registry entries at their own budget and seeds, locked verdicts at ${iterations} iterations × ${seeds.length} seeds${seedText ? ` (${seedText})` : ""}${of > 1 ? `; SHARD ${index}/${of} ONLY, not the whole side` : ""}`;
        const agreement = heldOut
            ? formatHeldOutPickAgreement(
                  rows,
                  budgetLine,
                  burnedCountOf(verdicts, testPositionKeysOf(BLADE_SCENARIOS))
              )
            : formatVerdictSearchReport(rows, budgetLine);
        const text = playbook
            ? `${agreement}\n\n${playbookLine}\n${formatPlaybookReading(rows)}`
            : agreement;
        console.log(`\n${text}`);
        const outPath = ENV.BLADE_VERDICT_SEARCH_OUT;
        if (outPath) {
            const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
                writeFileSync: (p: string, d: string) => void;
            };
            fs.writeFileSync(
                outPath,
                JSON.stringify({ text, rows }, null, 2) + "\n"
            );
        }
        if (heldOut) expect(heldOutReceiptRefusals(rows)).toEqual([]);
        else expect(rows.length).toBe(selected.length);
        // No wall-clock ceiling (as the blade suite, issue #6567): the run is
        // synchronous, so a timeout cannot interrupt it — vitest lets the body
        // finish and then fails it for having taken long. The exam of 177
        // took 4 h 25 min on a loaded machine (issue #11347) and tripped the
        // old 3-hour cap after writing every row.
    }, 0);
});
