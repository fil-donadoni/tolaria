import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
    codexCliModel,
    JUDGE_ANSWER_SCHEMA,
    JudgeQuotaError,
} from "../lib/verdict-judge-model";

const call = {
    model: "test-model",
    effort: "high",
    system: "Judge instructions",
    prompt: "Position",
    schema: JUDGE_ANSWER_SCHEMA,
};

async function withCli(
    output: string,
    check: (bin: string, dir: string) => Promise<void>
): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "stub-codex-"));
    const bin = join(dir, "codex");
    try {
        writeFileSync(bin, "#!/bin/sh\n" + output, { mode: 0o700 });
        await check(bin, dir);
    } finally {
        rmSync(dir, {
            recursive: true,
            force: true,
            maxRetries: 10,
            retryDelay: 100,
        });
    }
}

describe("Codex Judge CLI", () => {
    it("uses the supplied schema and reads the structured answer", async () => {
        await withCli(
            `[ -z "$(ls -A)" ] || exit 1
[ "$*" = "-a never exec --ignore-user-config --ephemeral --sandbox read-only --skip-git-repo-check -m test-model -c model_reasoning_effort=\\"high\\" --output-schema \${14} --json -" ] || exit 2
test -s "\${14}" || exit 3
grep -q '"additionalProperties":false' "\${14}" || exit 4
[ "$(cat)" = "$(printf 'Judge instructions\\n\\nPosition')" ] || exit 5
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"candidate\\":1,\\"reasoning\\":\\"Reason\\",\\"factors\\":[\\"a\\",\\"b\\",\\"c\\"]}"}}' '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":5}}'
`,
            async (bin) => {
                await expect(codexCliModel(bin)(call)).resolves.toMatchObject({
                    candidate: 1,
                    reasoning: "Reason",
                    factors: ["a", "b", "c"],
                    usage: { inputTokens: 10, outputTokens: 5 },
                });
            }
        );
    });

    it("rejects a malformed answer", async () => {
        await withCli(
            `printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"candidate\\":1}"}}' '{"type":"turn.completed"}'\n`,
            async (bin) => {
                await expect(codexCliModel(bin)(call)).rejects.toThrow(
                    /candidate, reasoning, factors/
                );
            }
        );
    });

    it("classifies a subscription quota refusal", async () => {
        await withCli(
            `printf '%s\\n' '{"type":"turn.failed","error":{"message":"You’ve hit your usage limit. Try again at 18:00."}}'\nexit 1\n`,
            async (bin) => {
                await expect(codexCliModel(bin)(call)).rejects.toBeInstanceOf(
                    JudgeQuotaError
                );
            }
        );
    });

    it("stops a run on quota refusal and only asks for missing answers on retry", async () => {
        await withCli(
            `state="$(dirname "$0")"
prompt="$(cat)"
printf '%s\\n' "$prompt" | grep '^board ' >> "$state/calls"
if [ ! -f "$state/resume" ] && printf '%s' "$prompt" | grep -q 'board two'; then
    printf '%s\\n' '{"type":"turn.failed","error":{"message":"You have hit your usage limit."}}'
    exit 1
fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"candidate\\":1,\\"reasoning\\":\\"Reason\\",\\"factors\\":[\\"a\\",\\"b\\",\\"c\\"]}"}}' '{"type":"turn.completed"}'
`,
            async (bin, dir) => {
                const positions = join(dir, "positions.json");
                const out = join(dir, "detector.json");
                const calls = join(dir, "calls");
                writeFileSync(
                    positions,
                    JSON.stringify({
                        promptVersion: "test",
                        builtAt: "test",
                        errors: [],
                        positions: ["one", "two", "three"].map((id) => ({
                            verdictId: id,
                            decisionClass: "cast",
                            indifferent: false,
                            board: `board ${id}`,
                            candidates: [
                                {
                                    label: "cast",
                                    verdictIndexes: [0],
                                    agrees: true,
                                },
                            ],
                        })),
                    })
                );
                const run = () =>
                    spawnSync(
                        "bun",
                        [
                            "scripts/verdicts-judge.ts",
                            "--backend",
                            "codex",
                            "--model",
                            "test-model",
                            "--codex-bin",
                            bin,
                            "--positions",
                            positions,
                            "--out",
                            out,
                            "--concurrency",
                            "1",
                        ],
                        { encoding: "utf8" }
                    );
                const first = run();
                expect(first.stderr).toBe("");
                expect(first.status).toBe(0);
                expect(first.stdout).toContain("Saved 1/3 answers");
                expect(existsSync(out)).toBe(false);
                expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
                    "board one",
                    "board two",
                ]);
                writeFileSync(join(dir, "resume"), "");
                const second = run();
                expect(second.stderr).toBe("");
                expect(second.status).toBe(0);
                expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
                    "board one",
                    "board two",
                    "board two",
                    "board three",
                ]);
                const result = JSON.parse(readFileSync(out, "utf8"));
                expect(result.kind).toBe("codex-detector");
                expect(
                    result.answers.map(
                        (answer: { verdictId: string }) => answer.verdictId
                    )
                ).toEqual(["one", "two", "three"]);
            }
        );
    });
});
