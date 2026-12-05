// `bun run playbook:moderate` — the engine half (ADR 0187 Amendment II, issue
// #11718). Not a test: a runner the script spawns, gated on the files it is
// handed, for the reason `verdict-judge.spec.ts` gives (the engine reaches
// `lib.dom`, which a `scripts/` entry cannot import).
//
//   PLAYBOOK_MODERATE_RECORDS=<records.jsonl> PLAYBOOK_MODERATE_OUT=<rendered.jsonl>
//
// Rebuilds each designated record's position and renders it for the model
// (`judgePositionOf`): the board as the player saw it, the candidates as
// shown, the Decision Classes they span. A record whose position no longer
// rebuilds, or that leaves one shown candidate once interchangeable twins
// are collapsed, goes to `<out>.mechanical.jsonl` — rejected without a
// question.
//
// Unset — every `bun run test:blade` — it skips. Behaviour is asserted in
// `playbook/__tests__/playbookModeration.bot.test.ts` and
// `scripts/__tests__/playbook-moderate.test.ts`.
import { describe, expect, it } from "vitest";
import type { DesignatedDecision } from "../../playbook/designated";
import { designatedVerdictOf } from "../../playbook/designatedEntry";
import { decisionClassOfKey } from "../../verdicts/coverage";
import { judgePositionOf } from "../../verdicts/judgePositions";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const RECORDS = ENV.PLAYBOOK_MODERATE_RECORDS;
const OUT = ENV.PLAYBOOK_MODERATE_OUT;

type Fs = {
    readFileSync: (p: string, e: "utf8") => string;
    writeFileSync: (p: string, d: string) => void;
};

describe.runIf(Boolean(RECORDS && OUT))("playbook moderate — render", () => {
    it("renders every unmoderated record for the model", async () => {
        const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as Fs;
        const records = fs
            .readFileSync(RECORDS as string, "utf8")
            .split("\n")
            .filter((l) => l.trim().length > 0)
            .map((l) => JSON.parse(l) as DesignatedDecision);
        const rendered: string[] = [];
        const mechanical: string[] = [];
        for (const record of records) {
            const shown = judgePositionOf(
                designatedVerdictOf(record, [record.playedIndex])
            );
            if ("error" in shown) {
                mechanical.push(
                    JSON.stringify({
                        record,
                        refused: "does-not-rebuild",
                        error: shown.error,
                    })
                );
                continue;
            }
            if (
                !shown.candidates.some((c) =>
                    c.verdictIndexes.includes(record.playedIndex)
                )
            ) {
                mechanical.push(
                    JSON.stringify({
                        record,
                        refused: "does-not-rebuild",
                        error: "the played move is not among the rebuilt position's candidates",
                    })
                );
                continue;
            }
            if (shown.candidates.length < 2) {
                mechanical.push(
                    JSON.stringify({
                        record,
                        refused: "no-choice",
                        error: "one candidate once interchangeable twins are collapsed",
                    })
                );
                continue;
            }
            rendered.push(
                JSON.stringify({
                    record,
                    judge: {
                        board: shown.board,
                        candidates: shown.candidates.map((c) => ({
                            label: c.label,
                            verdictIndexes: c.verdictIndexes,
                        })),
                        offeredClasses: [
                            ...new Set(
                                record.candidates.map(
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
        const lines = (rows: string[]) =>
            rows.length === 0 ? "" : rows.join("\n") + "\n";
        fs.writeFileSync(OUT as string, lines(rendered));
        fs.writeFileSync(
            `${OUT as string}.mechanical.jsonl`,
            lines(mechanical)
        );
        expect(rendered.length + mechanical.length).toBe(records.length);
    }, 3_600_000);
});
