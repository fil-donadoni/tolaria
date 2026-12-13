// `bun run playbook:exam-export` — the engine half (PRD issue #12502). Not a
// test: a runner the export script spawns, gated on the output path it is
// handed, for the reason `playbook-export.spec.ts` gives (the engine reaches
// `lib.dom`, which a `scripts/` entry cannot import). It reads the committed
// Verdict corpus, takes every Verdict of the exam split (`heldOutVerdicts`,
// read over the WHOLE corpus as `playbook:export` reads it), writes each as
// an exam row (`playbookExamRowOf`: the entry's shape, the Brain's pick per
// seed, the likeness pick when a store is named) and a summary beside them.
//
// The Brain is searched as `verdicts:pick-agreement` searches a locked
// Verdict: PLAYBOOK_EXAM_EXPORT_ITERATIONS (default 400) on the blade's five
// seeds, under no search variant — the shipped weights, the Playbook weight
// 0 — so the store, when named, is read beside the search and never steers it.
//
// Env: PLAYBOOK_EXAM_EXPORT_OUT=<path> (required),
// PLAYBOOK_EXAM_EXPORT_SUMMARY=<path> (required),
// PLAYBOOK_CATALOGUE_VERSION=<hash>, PLAYBOOK_EXAM_EXPORT_STORE=<path>[,…],
// PLAYBOOK_EXAM_EXPORT_CALIBRATION=<path>, PLAYBOOK_EXAM_EXPORT_ITERATIONS.
// Unset — every `bun run test:blade` — it skips. Behaviour is asserted in
// `scripts/__tests__/playbook-exam-export.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../registry";
import { DEFAULT_BLADE_SEED } from "../runner";
import { setSearchVariant } from "../../searchVariant";
import { committedVerdictCorpus } from "../../__tests__/committedVerdictCorpus.fixture";
import { heldOutVerdicts, testPositionKeysOf } from "../../verdicts";
import { playbookJsonLines } from "../../playbook/contract";
import type { PlaybookRefusal } from "../../playbook/entry";
import {
    playbookExamRowOf,
    type PlaybookExamRow,
} from "../../playbook/examExport";
import { playbookOfEnv } from "./playbookFiles.helper";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const OUT = ENV.PLAYBOOK_EXAM_EXPORT_OUT;
const SUMMARY = ENV.PLAYBOOK_EXAM_EXPORT_SUMMARY;

/** The pick agreement's seeds for a locked Verdict (`verdict-search.spec.ts`). */
const SEEDS = [DEFAULT_BLADE_SEED, 1, 2, 3, 4];

describe.runIf(Boolean(OUT && SUMMARY))(
    "playbook exam export — engine half",
    () => {
        it("writes every exam Verdict as a row in the entries' shape", async () => {
            const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
                writeFileSync: (p: string, d: string) => void;
            };
            setSearchVariant(null);
            const iterations = Number(
                ENV.PLAYBOOK_EXAM_EXPORT_ITERATIONS ?? 400
            );
            const { playbook, line } = await playbookOfEnv(
                ENV.PLAYBOOK_EXAM_EXPORT_STORE,
                ENV.PLAYBOOK_EXAM_EXPORT_CALIBRATION
            );
            const { verdicts } = await committedVerdictCorpus(BLADE_SCENARIOS);
            const exam = heldOutVerdicts(
                verdicts,
                testPositionKeysOf(BLADE_SCENARIOS)
            );
            const examIds = new Set(exam.map((v) => v.id));
            const rows: PlaybookExamRow[] = [];
            const refusals: PlaybookRefusal[] = [];
            for (const verdict of exam) {
                const out = playbookExamRowOf(verdict, examIds, {
                    catalogueVersion:
                        ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
                    budget: { iterations, seeds: SEEDS },
                    playbook,
                });
                if ("row" in out) rows.push(out.row);
                else refusals.push(out);
                console.log(
                    `${rows.length + refusals.length}/${exam.length} ${verdict.id}`
                );
            }
            fs.writeFileSync(OUT as string, playbookJsonLines(rows));
            const strict = rows.filter(
                (r) => r.brain.agreed === r.brain.seeds.length
            ).length;
            const read = rows.filter((r) => r.likeness !== undefined);
            fs.writeFileSync(
                SUMMARY as string,
                JSON.stringify({
                    exam: exam.length,
                    rows: rows.length,
                    refusals,
                    iterations,
                    seeds: SEEDS.length,
                    brain: {
                        strict,
                        seedsAgreed: rows.reduce(
                            (n, r) => n + r.brain.agreed,
                            0
                        ),
                        seeds: rows.reduce(
                            (n, r) => n + r.brain.seeds.length,
                            0
                        ),
                    },
                    ...(playbook
                        ? {
                              likeness: {
                                  store: line,
                                  agrees: read.filter((r) => r.likeness?.agrees)
                                      .length,
                                  answered: read.filter(
                                      (r) => r.likeness?.proposed != null
                                  ).length,
                              },
                          }
                        : {}),
                })
            );
            expect(rows.length + refusals.length).toBe(exam.length);
            // No wall-clock ceiling (the blade suite's rule, issue #6567):
            // the exam of 177 at 400 × 5 is hours of search.
        }, 0);
    }
);
