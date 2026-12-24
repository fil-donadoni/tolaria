// `bun run playbook:synthetic` — the engine half (ADR 0187 Decision 5, issue
// #11346). Not a test: a runner the script spawns, gated on the phase it is
// handed, for the reason `verdict-judge.spec.ts` gives (the engine reaches
// `lib.dom`, which a `scripts/` entry cannot import).
//
// Two phases:
//
//   render  PLAYBOOK_SYNTH_SELECTION=<selection.jsonl> PLAYBOOK_SYNTH_OUT=<rendered.jsonl>
//           rebuilds each chosen position and renders it for the model
//           (`syntheticJudgePositionOf`: an opening hand by its own window,
//           issue #12023; any other position as `judgePositionOf`): the
//           board, the candidates as shown, and the Decision Classes they span. A position that no longer rebuilds
//           is written to the errors line, never judged.
//           PLAYBOOK_SYNTH_SIDE=exam renders exam-side positions instead, for
//           the owner to rule (issue #13801): `judge` still refuses them.
//   lower   PLAYBOOK_SYNTH_JUDGED=<judged.jsonl> PLAYBOOK_SYNTH_OUT=<entries.jsonl>
//           PLAYBOOK_SYNTH_SUMMARY=<summary.json> PLAYBOOK_SYNTH_ADMITTED=<a,b>
//           PLAYBOOK_SYNTH_HOLE_KINDS=<k,l> PLAYBOOK_CATALOGUE_VERSION=<hash>
//           lowers every judged position to a Synthetic Verdict entry
//           (`syntheticEntryOf`), or records why not.
//
// The games themselves are played by `scripts/playbook-synthetic-worker.ts`:
// self-play lives in `src/lib/ai/selfplay/`, which no `convex/` module may
// import.
//
// Unset — every `bun run test:blade` — it skips. Behaviour is asserted in
// `playbook/__tests__/playbookSynthetic.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { playbookJsonLines } from "../../playbook/contract";
import type { PlaybookRefusal } from "../../playbook/entry";
import {
    examVerdictOf,
    syntheticEntryOf,
    syntheticJudgePositionOf,
    syntheticVerdictOf,
    type SyntheticAnswer,
    type SyntheticPlaybookEntry,
    type SyntheticPosition,
} from "../../playbook/synthetic";
import { decisionClassOfKey } from "../../verdicts/coverage";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const PHASE = ENV.PLAYBOOK_SYNTH_PHASE;
const OUT = ENV.PLAYBOOK_SYNTH_OUT;

type Fs = {
    readFileSync: (p: string, e: "utf8") => string;
    writeFileSync: (p: string, d: string) => void;
};
const fsModule = async () =>
    (await import(/* @vite-ignore */ "node" + ":fs")) as Fs;

describe.runIf(PHASE === "render" && Boolean(OUT))(
    "playbook synthetic — render",
    () => {
        it("renders every chosen position for the model", async () => {
            const fs = await fsModule();
            const rows = fs
                .readFileSync(ENV.PLAYBOOK_SYNTH_SELECTION as string, "utf8")
                .split("\n")
                .filter((l) => l.trim().length > 0)
                .map((l) => JSON.parse(l) as { position: SyntheticPosition });
            const verdictOf =
                ENV.PLAYBOOK_SYNTH_SIDE === "exam"
                    ? examVerdictOf
                    : syntheticVerdictOf;
            const lines: string[] = [];
            const errors: { positionId: string; error: string }[] = [];
            for (const { position } of rows) {
                const shown = syntheticJudgePositionOf(
                    verdictOf(
                        position,
                        { verdictIndexes: [position.botPickIndex] },
                        ""
                    )
                );
                if ("error" in shown) {
                    errors.push({
                        positionId: position.positionId,
                        error: shown.error,
                    });
                    continue;
                }
                // Interchangeable twins shown as ONE candidate leave the model
                // nothing to choose; the entry would be refused anyway.
                if (shown.candidates.length < 2) {
                    errors.push({
                        positionId: position.positionId,
                        error: "one candidate once twins are collapsed",
                    });
                    continue;
                }
                lines.push(
                    JSON.stringify({
                        position,
                        judge: {
                            board: shown.board,
                            candidates: shown.candidates.map((c) => ({
                                label: c.label,
                                verdictIndexes: c.verdictIndexes,
                            })),
                            offeredClasses: [
                                ...new Set(
                                    position.candidates.map(
                                        (c) =>
                                            decisionClassOfKey(c.key) ??
                                            "unclassified"
                                    )
                                ),
                            ].sort(),
                        },
                    })
                );
            }
            fs.writeFileSync(OUT as string, lines.join("\n") + "\n");
            fs.writeFileSync(
                `${OUT as string}.errors.json`,
                JSON.stringify(errors)
            );
            expect(lines.length + errors.length).toBe(rows.length);
        }, 3_600_000);
    }
);

/** One judged position, as the model half writes it. */
type JudgedRow = { position: SyntheticPosition; answer: SyntheticAnswer };

describe.runIf(PHASE === "lower" && Boolean(OUT))(
    "playbook synthetic — lower",
    () => {
        it("lowers every judged position to an entry", async () => {
            const fs = await fsModule();
            const rows = fs
                .readFileSync(ENV.PLAYBOOK_SYNTH_JUDGED as string, "utf8")
                .split("\n")
                .filter((l) => l.trim().length > 0)
                .map((l) => JSON.parse(l) as JudgedRow);
            const admittedClasses = new Set(
                (ENV.PLAYBOOK_SYNTH_ADMITTED ?? "")
                    .split(",")
                    .map((c) => c.trim())
                    .filter(Boolean)
            );
            const holeKinds = new Set(
                (ENV.PLAYBOOK_SYNTH_HOLE_KINDS ?? "")
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean)
            );
            const createdAt = new Date().toISOString();
            const entries: SyntheticPlaybookEntry[] = [];
            const refusals: (PlaybookRefusal & { positionId: string })[] = [];
            for (const row of rows) {
                const out = syntheticEntryOf(row.position, row.answer, {
                    admittedClasses,
                    holeKinds,
                    catalogueVersion:
                        ENV.PLAYBOOK_CATALOGUE_VERSION ?? "unknown",
                    createdAt,
                });
                if ("entry" in out) entries.push(out.entry);
                else
                    refusals.push({
                        ...out,
                        positionId: row.position.positionId,
                    });
            }
            fs.writeFileSync(OUT as string, playbookJsonLines(entries));
            fs.writeFileSync(
                ENV.PLAYBOOK_SYNTH_SUMMARY as string,
                JSON.stringify({
                    judged: rows.length,
                    // What the report counts — never the vectors.
                    entries: entries.map((e) => ({
                        id: e.id,
                        positionId: `${e.game?.gameId}#${e.game?.seq}`,
                        decisionClass: e.decisionClass,
                        gameSource: e.synthetic.gameSource,
                        pool: e.synthetic.pool,
                        plan: e.synthetic.plan,
                        botAgrees: e.synthetic.botAgrees,
                        ...(e.synthetic.holeKind
                            ? { holeKind: e.synthetic.holeKind }
                            : {}),
                    })),
                    refusals,
                })
            );
            expect(entries.length + refusals.length).toBe(rows.length);
        }, 3_600_000);
    }
);
