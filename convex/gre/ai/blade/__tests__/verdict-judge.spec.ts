// `bun run verdicts:judge` — the engine half (issue #11332, ADR 0187). Not a
// test: a runner the Judge script spawns, gated on the output path it is
// handed, for the reason `verdict-promotion.spec.ts` gives (the engine reaches
// `lib.dom`, which a `scripts/` entry cannot import). It reads the committed
// Verdict corpus, keeps the exam side (`heldOutVerdicts`, the side
// `verdicts:pick-agreement` reads) or every Verdict, renders each position
// (`judgePositionOf`) and writes the rows the model half asks.
//
// Env: VERDICT_JUDGE_POSITIONS_OUT=<path> (required), VERDICT_JUDGE_SIDE=all
// (default: the exam side), VERDICT_JUDGE_LABEL=<substring of the verdict id>,
// VERDICT_JUDGE_BUILT_AT=<sha>. Unset — every `bun run test:blade` — it skips.
// The renderer's behaviour is asserted in `judgePositions.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../registry";
import { committedVerdictCorpus } from "../../__tests__/committedVerdictCorpus.fixture";
import { heldOutVerdicts, testPositionKeysOf } from "../../verdicts";
import { judgePositionOf } from "../../verdicts/judgePositions";
import {
    JUDGE_PROMPT_VERSION,
    type JudgePosition,
    type JudgePositionError,
    type JudgePositionsFile,
} from "../../verdicts/judgePosition";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const OUT = ENV.VERDICT_JUDGE_POSITIONS_OUT;

describe.runIf(Boolean(OUT))("verdict judge — engine half", () => {
    it("renders every selected Verdict's position", async () => {
        const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
            writeFileSync: (p: string, d: string) => void;
        };
        const { verdicts } = await committedVerdictCorpus(BLADE_SCENARIOS);
        const label = ENV.VERDICT_JUDGE_LABEL;
        // The split is read over the WHOLE corpus (a Minimal Pair's side is
        // its unit's), then the label filter narrows what is rendered.
        const side =
            ENV.VERDICT_JUDGE_SIDE === "all"
                ? verdicts
                : heldOutVerdicts(
                      verdicts,
                      testPositionKeysOf(BLADE_SCENARIOS)
                  );
        const selected = side.filter((v) => !label || v.id.includes(label));
        const positions: JudgePosition[] = [];
        const errors: JudgePositionError[] = [];
        for (const verdict of selected) {
            const row = judgePositionOf(verdict);
            if ("error" in row) errors.push(row);
            else positions.push(row);
        }
        const file: JudgePositionsFile = {
            promptVersion: JUDGE_PROMPT_VERSION,
            builtAt: ENV.VERDICT_JUDGE_BUILT_AT ?? "unknown",
            positions,
            errors,
        };
        fs.writeFileSync(OUT as string, JSON.stringify(file));
        expect(positions.length + errors.length).toBe(selected.length);
    }, 3_600_000);
});
