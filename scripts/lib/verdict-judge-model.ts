// The ONE seam between the Judge instrument and a language model
// (`bun run verdicts:judge`, issue #11332, ADR 0187). Everything the
// instrument computes goes through `JudgeModel`; tests stub it, and no test
// reaches `claudeCliModel`, the binding that spawns a real model.
//
// The binding is the route the Judge gate used
// (`docs/research/judge-gate-language-model-vs-brain.md` § The model
// process): `claude -p` from an empty directory outside the repository, with
// no tools, no setting sources, no MCP servers and no session persistence, so
// the model sees the prompt and nothing else — no CLAUDE.md, no memory, no
// hook output. It answers through a JSON schema: a candidate number, its
// reasoning in its own words, and three to five Factors.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve as resolvePath } from "node:path";

/** One question put to the model. */
export type JudgeCall = {
    model: string;
    effort: string;
    system: string;
    prompt: string;
    /** The JSON schema the answer must satisfy (`JUDGE_ANSWER_SCHEMA`). */
    schema: object;
};

/** Token and price figures, when the route reports them. */
export type JudgeUsage = {
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
    durationMs?: number;
};

/** The model's answer, parsed. `candidate` is the 1-based number shown. */
export type JudgeReply = {
    candidate: number;
    reasoning: string;
    factors: string[];
    usage?: JudgeUsage;
};

/** The seam. A rejected promise is an answer that never came. */
export type JudgeModel = (call: JudgeCall) => Promise<JudgeReply>;

export const JUDGE_ANSWER_SCHEMA = {
    type: "object",
    properties: {
        candidate: {
            type: "integer",
            minimum: 1,
            description: "The number of the candidate you choose.",
        },
        reasoning: {
            type: "string",
            description:
                "Why this candidate, in a few sentences of your own words.",
        },
        factors: {
            type: "array",
            items: { type: "string" },
            minItems: 3,
            maxItems: 5,
            description:
                "Three to five short factors of the position that decided your choice.",
        },
    },
    required: ["candidate", "reasoning", "factors"],
    additionalProperties: false,
} as const;

/** `value` as a reply, or a thrown reason. */
export function parseJudgeReply(value: unknown): JudgeReply {
    const row = value as Record<string, unknown> | null;
    if (
        !row ||
        typeof row.candidate !== "number" ||
        !Number.isInteger(row.candidate) ||
        typeof row.reasoning !== "string" ||
        !Array.isArray(row.factors) ||
        !row.factors.every((f) => typeof f === "string")
    ) {
        throw new Error(
            `the answer is not {candidate, reasoning, factors}: ${JSON.stringify(value)?.slice(0, 200)}`
        );
    }
    return {
        candidate: row.candidate,
        reasoning: row.reasoning,
        factors: row.factors as string[],
    };
}

/** The reply inside `claude -p --output-format json`'s envelope: the
 *  structured output when the CLI carries one, else the result text read as
 *  JSON. Usage figures come along when present. */
export function parseClaudeEnvelope(stdout: string): JudgeReply {
    return parseClaudeEnvelopeWith(stdout, parseJudgeReply);
}

/** The reply inside the envelope, parsed by `parse` — the route any answer
 *  schema shares (`parseClaudeEnvelope` is the Judge's). */
export function parseClaudeEnvelopeWith<T>(
    stdout: string,
    parse: (value: unknown) => T
): T & { usage: JudgeUsage } {
    const envelope = JSON.parse(stdout) as Record<string, unknown>;
    if (envelope.is_error === true) {
        throw new Error(
            `the model reported an error: ${String(envelope.result).slice(0, 200)}`
        );
    }
    const body =
        envelope.structured_output ??
        JSON.parse(String(envelope.result ?? "null"));
    const reply = parse(body);
    const usage = envelope.usage as Record<string, unknown> | undefined;
    const input =
        Number(usage?.input_tokens ?? 0) +
        Number(usage?.cache_read_input_tokens ?? 0) +
        Number(usage?.cache_creation_input_tokens ?? 0);
    return {
        ...reply,
        usage: {
            inputTokens: usage ? input : undefined,
            outputTokens:
                usage?.output_tokens !== undefined
                    ? Number(usage.output_tokens)
                    : undefined,
            costUsd:
                typeof envelope.total_cost_usd === "number"
                    ? envelope.total_cost_usd
                    : undefined,
            durationMs:
                typeof envelope.duration_ms === "number"
                    ? envelope.duration_ms
                    : undefined,
        },
    };
}

/** The argv of one isolated `claude -p` call (the prompt goes on stdin). */
export function claudeJudgeArgs(call: JudgeCall): string[] {
    return [
        "-p",
        "--model",
        call.model,
        "--effort",
        call.effort,
        "--tools",
        "",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(call.schema),
        "--system-prompt",
        call.system,
    ];
}

// ── Binding (thin, never called by a test) ───────────────────────────────────

/** A call still running after this long is killed and counted as no
 *  answer, so one hung child cannot stall the run. The Judge gate's slowest
 *  calls took well under a minute. */
export const JUDGE_CALL_TIMEOUT_MS = 10 * 60 * 1000;

/** The real model: one `claude -p` child per call, in a fresh empty
 *  directory under the system temp dir, outside the repository. */
export const claudeCliModel: JudgeModel = (call) =>
    claudeCliCall(call, parseJudgeReply);

/** One isolated `claude -p` call whose answer `parse` reads — the binding
 *  any answer schema shares. */
export function claudeCliCall<T>(
    call: JudgeCall,
    parse: (value: unknown) => T
): Promise<T & { usage: JudgeUsage }> {
    return new Promise((resolve, reject) => {
        const dir = mkdtempSync(join(tmpdir(), "verdict-judge-"));
        const child = spawn("claude", claudeJudgeArgs(call), {
            cwd: dir,
            stdio: ["pipe", "pipe", "pipe"],
            timeout: JUDGE_CALL_TIMEOUT_MS,
        });
        let out = "";
        let err = "";
        child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
        child.on("error", (error) => {
            rmSync(dir, { recursive: true, force: true });
            reject(error);
        });
        child.on("close", (code) => {
            rmSync(dir, { recursive: true, force: true });
            if (code !== 0) {
                reject(
                    new Error(
                        `claude -p exited ${code}: ${(err || out).slice(0, 300)}`
                    )
                );
                return;
            }
            try {
                resolve(parseClaudeEnvelopeWith(out, parse));
            } catch (error) {
                reject(error);
            }
        });
        child.stdin.end(call.prompt);
    });
}

export class JudgeQuotaError extends Error {}

type CodexEvent = {
    type: string;
    item?: { type: string; text?: string };
    usage?: { input_tokens: number; output_tokens: number };
    error?: { message?: string };
    message?: string;
};

/** One subscription-backed Codex call. The schema lives beside the empty
 *  working directory so the judge starts without project instructions. */
export function codexCliModel(
    binary = process.env.VERDICT_JUDGE_CODEX_BIN ?? "codex"
): JudgeModel {
    const executable = binary.includes("/") ? resolvePath(binary) : binary;
    return async (call) => {
        const dir = mkdtempSync(join(tmpdir(), "verdict-judge-codex-"));
        try {
            const cwd = join(dir, "empty");
            mkdirSync(cwd);
            const schema = join(dir, "answer.json");
            writeFileSync(schema, JSON.stringify(call.schema));
            const env = { ...process.env };
            delete env.OPENAI_API_KEY;
            delete env.CODEX_API_KEY;
            const result = await new Promise<{
                code: number | null;
                out: string;
                err: string;
            }>((resolve, reject) => {
                const child = spawn(
                    executable,
                    [
                        "-a",
                        "never",
                        "exec",
                        "--ignore-user-config",
                        "--ephemeral",
                        "--sandbox",
                        "read-only",
                        "--skip-git-repo-check",
                        "-m",
                        call.model,
                        "-c",
                        `model_reasoning_effort=${JSON.stringify(call.effort)}`,
                        "--output-schema",
                        schema,
                        "--json",
                        "-",
                    ],
                    {
                        cwd,
                        env,
                        stdio: ["pipe", "pipe", "pipe"],
                        timeout: JUDGE_CALL_TIMEOUT_MS,
                    }
                );
                let out = "";
                let err = "";
                child.stdout
                    .setEncoding("utf8")
                    .on("data", (chunk: string) => (out += chunk));
                child.stderr
                    .setEncoding("utf8")
                    .on("data", (chunk: string) => (err += chunk));
                // A CLI that exits before reading stdin reports the cause on close.
                child.stdin.on("error", () => {});
                child.on("error", (error: NodeJS.ErrnoException) => {
                    reject(
                        error.code === "ENOENT"
                            ? new Error(
                                  `Codex CLI not found (${executable}); set VERDICT_JUDGE_CODEX_BIN or --codex-bin to its path`
                              )
                            : error
                    );
                });
                child.on("close", (code) => resolve({ code, out, err }));
                child.stdin.end(`${call.system}\n\n${call.prompt}`);
            });
            return parseCodexResult(result);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    };
}

function parseCodexResult({
    code,
    out,
    err,
}: {
    code: number | null;
    out: string;
    err: string;
}): JudgeReply {
    const events = out
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as CodexEvent);
    const failed = events.findLast((event) => event.type === "turn.failed");
    const detail =
        failed?.error?.message ??
        events.findLast((event) => event.type === "error")?.message ??
        err.trim();
    if (failed || code !== 0) {
        if (/usage[_ ]limit|quota[_ ]exceeded/i.test(detail)) {
            throw new JudgeQuotaError(detail);
        }
        throw new Error(`codex exec exited ${code}: ${detail.slice(0, 300)}`);
    }
    const message = events.findLast(
        (event) =>
            event.type === "item.completed" &&
            event.item?.type === "agent_message"
    )?.item?.text;
    const complete = events.findLast(
        (event) => event.type === "turn.completed"
    );
    if (!complete || !message)
        throw new Error("Codex did not return a final answer");
    const body = JSON.parse(message) as unknown;
    const reply = parseJudgeReply(body);
    if (
        reply.candidate < 1 ||
        reply.factors.length < 3 ||
        reply.factors.length > 5 ||
        Object.keys(body as object).length !==
            JUDGE_ANSWER_SCHEMA.required.length
    ) {
        throw new Error("Codex answer violates the Judge answer schema");
    }
    return {
        ...reply,
        ...(complete.usage
            ? {
                  usage: {
                      inputTokens: complete.usage.input_tokens,
                      outputTokens: complete.usage.output_tokens,
                  },
              }
            : {}),
    };
}
