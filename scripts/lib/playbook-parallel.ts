// `bun run playbook:parallel` — the judge half and the report (issue #13803,
// PRD issue #13792). The engine half (`convex/gre/ai/playbook/parallel.ts`,
// run inside the blade vitest config) builds and lowers each Parallel
// Scenario of a rule file; this half puts each one built to the judge —
// `verdicts:judge`'s prompt and model, with no guidance text — and admits it
// only when the judge picks the expected move. Every refusal, of either
// half, is counted by reason.

import {
    PARALLEL_REFUSAL_REASONS,
    type ParallelBuild,
    type ParallelCandidate,
    type ParallelPlaybookEntry,
    type ParallelRefusal,
    type ParallelRefusalReason,
} from "../../convex/gre/ai/playbook/types";
import { JUDGE_PROMPT_VERSION } from "../../convex/gre/ai/verdicts/judgePosition";
import { runJudge, type JudgeAnswer } from "./verdict-judge";
import type { JudgeModel } from "./verdict-judge-model";

export type PlaybookParallelArgs = {
    /** The rule files (`RuleOfEngagementFile` JSON), one rule each. */
    rules: string[];
    /** Where the admitted entries go, as JSON Lines. Never inside the
     *  checkout. */
    out?: string;
    model: string;
    effort: string;
    concurrency: number;
};

export const PLAYBOOK_PARALLEL_USAGE =
    "usage: bun run playbook:parallel -- --rule <rule.json>[,…] [--out <entries.jsonl>] [--model claude-opus-5-5] [--effort high] [--concurrency 4]";

/** `verdicts:judge`'s defaults: the judge the Playbook's Synthetic Verdicts
 *  are read with. */
export const PARALLEL_JUDGE_DEFAULTS = {
    model: "claude-opus-5-5",
    effort: "high",
    concurrency: 4,
} as const;

export function parsePlaybookParallelArgs(
    argv: readonly string[]
): PlaybookParallelArgs {
    const args: PlaybookParallelArgs = {
        rules: [],
        ...PARALLEL_JUDGE_DEFAULTS,
    };
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const v = argv[i + 1];
        if (
            flag !== "--rule" &&
            flag !== "--out" &&
            flag !== "--model" &&
            flag !== "--effort" &&
            flag !== "--concurrency"
        ) {
            throw new Error(`unknown flag ${flag}\n${PLAYBOOK_PARALLEL_USAGE}`);
        }
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${PLAYBOOK_PARALLEL_USAGE}`
            );
        }
        i++;
        if (flag === "--rule") args.rules.push(...v.split(",").filter(Boolean));
        else if (flag === "--out") args.out = v;
        else if (flag === "--model") args.model = v;
        else if (flag === "--effort") args.effort = v;
        else {
            const n = Number(v);
            if (!Number.isInteger(n) || n < 1) {
                throw new Error(
                    `--concurrency needs a positive integer\n${PLAYBOOK_PARALLEL_USAGE}`
                );
            }
            args.concurrency = n;
        }
    }
    if (args.rules.length === 0) {
        throw new Error(`--rule is required\n${PLAYBOOK_PARALLEL_USAGE}`);
    }
    return args;
}

/** What the command ends on: the admitted entries and every refusal. */
export type ParallelAdmission = {
    entries: ParallelPlaybookEntry[];
    refusals: ParallelRefusal[];
};

/** `built`'s candidates admitted by the judge's `answers` (one per
 *  candidate, by Verdict id): an answer picking an expected move admits the
 *  entry, carrying the judgement; any other answer refuses it. The engine
 *  half's refusals come first, unchanged. */
export function admitParallel(
    built: ParallelBuild,
    answers: readonly JudgeAnswer[]
): ParallelAdmission {
    const byVerdict = new Map(answers.map((a) => [a.verdictId, a]));
    const entries: ParallelPlaybookEntry[] = [];
    const refusals: ParallelRefusal[] = [...built.refusals];
    for (const candidate of built.candidates) {
        const answer = byVerdict.get(candidate.entry.verdictId);
        const refuse = (reason: ParallelRefusalReason, detail: string) =>
            refusals.push({
                origin: originLabelOf(candidate),
                scenarioId: candidate.scenarioId,
                reason,
                detail,
            });
        if (answer === undefined || answer.pick === null || answer.error) {
            refuse(
                "judge-unanswered",
                answer?.error ?? "the judge gave no answer"
            );
            continue;
        }
        if (!answer.agrees) {
            refuse(
                "judge-contradicted",
                `the judge picked ${answer.pick}. ${answer.move ?? "?"}, a move the expectation does not accept`
            );
            continue;
        }
        entries.push({
            ...candidate.entry,
            parallel: {
                ...candidate.entry.parallel,
                judge: {
                    model: answer.model,
                    effort: answer.effort,
                    promptVersion: answer.promptVersion,
                    reasoning: answer.reasoning,
                    factors: answer.factors,
                },
            },
        });
    }
    return { entries, refusals };
}

/** Every candidate of `built` put to the judge once, with no guidance text
 *  (`runJudge`'s baseline arm), then admitted (`admitParallel`). */
export async function judgeParallel(
    built: ParallelBuild,
    model: JudgeModel,
    options: {
        model: string;
        effort: string;
        concurrency: number;
        builtAt: string;
        onAnswer?: (answer: JudgeAnswer, done: number, total: number) => void;
    }
): Promise<ParallelAdmission> {
    const answers = await runJudge(
        {
            promptVersion: JUDGE_PROMPT_VERSION,
            builtAt: options.builtAt,
            positions: built.candidates.map((c) => c.position),
            errors: [],
        },
        model,
        {
            model: options.model,
            effort: options.effort,
            passes: 1,
            guidance: [],
            concurrency: options.concurrency,
            onAnswer: options.onAnswer,
        }
    );
    return admitParallel(built, answers);
}

/** Refusals counted by reason, every reason listed (zeros included), in
 *  `PARALLEL_REFUSAL_REASONS` order. */
export function parallelRefusalCounts(
    refusals: readonly ParallelRefusal[]
): Record<ParallelRefusalReason, number> {
    const out = Object.fromEntries(
        PARALLEL_REFUSAL_REASONS.map((r) => [r, 0])
    ) as Record<ParallelRefusalReason, number>;
    for (const r of refusals) out[r.reason]++;
    return out;
}

/** The report: per origin, scenarios offered and admitted; the refusals by
 *  reason; then one line per refusal. */
export function formatPlaybookParallel(
    admission: ParallelAdmission,
    out: string
): string {
    const origins = new Map<string, { offered: number; admitted: number }>();
    const row = (origin: string) => {
        const r = origins.get(origin) ?? { offered: 0, admitted: 0 };
        origins.set(origin, r);
        return r;
    };
    for (const e of admission.entries) {
        const r = row(e.parallel.origin.replace(/^registry:/, ""));
        r.offered++;
        r.admitted++;
    }
    for (const r of admission.refusals) row(r.origin).offered++;
    const counts = parallelRefusalCounts(admission.refusals);
    const offered = admission.entries.length + admission.refusals.length;
    return [
        `playbook:parallel — ${admission.entries.length} of ${offered} Parallel Scenario(s) admitted → ${out}`,
        ...[...origins.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(
                ([origin, r]) =>
                    `  ${origin}: ${r.admitted} of ${r.offered} admitted`
            ),
        `  refused ${admission.refusals.length}: ${PARALLEL_REFUSAL_REASONS.map((r) => `${r} ${counts[r]}`).join(", ")}`,
        ...admission.refusals.map(
            (r) => `    ${r.origin} #${r.scenarioId} — ${r.reason}: ${r.detail}`
        ),
    ].join("\n");
}

function originLabelOf(candidate: ParallelCandidate): string {
    return candidate.entry.parallel.origin.replace(/^registry:/, "");
}
