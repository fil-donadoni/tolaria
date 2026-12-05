// `bun run playbook:moderate` — the pure half (ADR 0187 Amendment II, issue
// #11718): the flags, the question put to the Judge about one designated
// player's decision, the ruling its answer becomes, and what the report
// counts.
//
// THE QUESTION. The Judge of `playbook:synthetic` (same model, effort and
// Play Guidelines) is shown the board as the player saw it and the numbered
// candidates; it picks its OWN move first, then is told which one the player
// made and rules on it: the player's move stands (its own pick, or one as
// good) or it is an error of a named kind. Its own pick being the player's
// move admits the record whatever it says after (`model-agrees`).
//
// BOTH SIDES ARE MODERATED. A misclick is no better an exam answer than an
// entry; the ruling is all the moderation keeps, never a judgement in the
// Playbook. The export alone keeps the exam side out (`selectAdmittedDesignated`).

import {
    ADMITTING_REASONS,
    DESIGNATED_RULING_SCHEMA,
    MODEL_REJECTING_REASONS,
    MODERATION_PROMPT_VERSION,
    NO_MODEL,
    moderationTally,
    type DesignatedRuling,
    type ModelRejectingReason,
} from "../../convex/gre/ai/playbook/moderation";
import type { DesignatedDecision } from "../../convex/gre/ai/playbook/designated";
import type { ApprovedGuidance } from "./playbook-synthetic";
import { seededStream } from "./playbook-synthetic";
import {
    JUDGE_SYSTEM_PROMPT,
    sha256,
    type GuidanceText,
} from "./verdict-judge";
import type { JudgeCall, JudgeUsage } from "./verdict-judge-model";

// ── Flags ────────────────────────────────────────────────────────────────────

export const PLAYBOOK_MODERATE_COMMANDS = ["plan", "judge", "report"] as const;

export type PlaybookModerateCommand =
    (typeof PLAYBOOK_MODERATE_COMMANDS)[number];

export type PlaybookModerateArgs = {
    command: PlaybookModerateCommand;
    /** The run directory (records, rendered boards) — outside the checkout. */
    run: string;
    /** The rulings directory — outside the checkout; one file per record. */
    rulings: string;
    /** judge: the Playbook checkout holding `guidelines/`. */
    guidance?: string;
    model: string;
    effort: string;
    concurrency: number;
    /** report: rejections in the owner's reading sample. */
    sample: number;
    seed: number;
};

/** The ticket's own number: the reading sample is reproducible. */
export const MODERATE_SEED = 11718;

export const PLAYBOOK_MODERATE_USAGE = `usage: bun run playbook:moderate -- <plan|judge|report> --run <dir> --rulings <dir>   (both outside the checkout)
  plan    reads the unmoderated records from the Verdict Store, renders them, prints the spend
  judge   --guidance <tolaria-playbook checkout> [--model claude-opus-5-5] [--effort high] [--concurrency 4]
  report  [--sample 20] [--seed ${MODERATE_SEED}]`;

export function parsePlaybookModerateArgs(
    argv: readonly string[]
): PlaybookModerateArgs {
    const command = argv[0];
    if (
        !(PLAYBOOK_MODERATE_COMMANDS as readonly string[]).includes(
            command ?? ""
        )
    ) {
        throw new Error(
            `the first argument is the phase\n${PLAYBOOK_MODERATE_USAGE}`
        );
    }
    const args: Partial<PlaybookModerateArgs> = {
        command: command as PlaybookModerateCommand,
        model: "claude-opus-5-5",
        effort: "high",
        concurrency: 4,
        sample: 20,
        seed: MODERATE_SEED,
    };
    const value = (i: number, flag: string): string => {
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${PLAYBOOK_MODERATE_USAGE}`
            );
        }
        return v;
    };
    const count = (i: number, flag: string): number => {
        const n = Number(value(i, flag));
        if (!Number.isInteger(n) || n < 1) {
            throw new Error(`${flag} is a positive integer`);
        }
        return n;
    };
    for (let i = 1; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === "--run") args.run = value(i++, flag);
        else if (flag === "--rulings") args.rulings = value(i++, flag);
        else if (flag === "--guidance") args.guidance = value(i++, flag);
        else if (flag === "--model") args.model = value(i++, flag);
        else if (flag === "--effort") args.effort = value(i++, flag);
        else if (flag === "--concurrency") args.concurrency = count(i++, flag);
        else if (flag === "--sample") args.sample = count(i++, flag);
        else if (flag === "--seed") args.seed = count(i++, flag);
        else {
            throw new Error(`unknown flag ${flag}\n${PLAYBOOK_MODERATE_USAGE}`);
        }
    }
    if (!args.run)
        throw new Error(`--run is required\n${PLAYBOOK_MODERATE_USAGE}`);
    if (!args.rulings) {
        throw new Error(`--rulings is required\n${PLAYBOOK_MODERATE_USAGE}`);
    }
    return args as PlaybookModerateArgs;
}

// ── The rows ─────────────────────────────────────────────────────────────────

/** A record the engine half rendered for the model. */
export type RenderedRecord = {
    record: DesignatedDecision;
    judge: {
        board: string;
        /** The candidates as shown: interchangeable twins once. */
        candidates: { label: string; verdictIndexes: number[] }[];
        /** The Decision Classes the candidates span. */
        offeredClasses: string[];
    };
};

/** A record rejected before any question: its position no longer rebuilds,
 *  or it leaves no choice once twins are collapsed. */
export type MechanicalRecord = {
    record: DesignatedDecision;
    refused: "does-not-rebuild" | "no-choice";
    error: string;
};

/** The records no ruling names yet, in order. */
export function unruledRecords(
    records: readonly DesignatedDecision[],
    ruled: ReadonlySet<string>
): DesignatedDecision[] {
    return records.filter((r) => !ruled.has(r.id));
}

// ── The question ─────────────────────────────────────────────────────────────

export const MODERATION_SYSTEM_PROMPT = [
    JUDGE_SYSTEM_PROMPT,
    "",
    "Then you moderate a player's decision in the same position. After your own choice you are told which candidate the player made.",
    'Say "stands" when the player\'s move is your own choice or one as good as it — a move a strong player could make for a good reason.',
    'Say "rejected" only when it is an error, and name its kind: "blunder" (a clearly losing or wasteful move), "misclick" (a move no plan explains, likely made by accident), "concession" (a move that gives the game up), or "misread-position" (the board shown cannot be the game it claims to be, or the move only makes sense on another board).',
    "Explain your ruling on the player's move in one or two sentences.",
].join("\n");

/** The system prompt with the approved Guidelines of the classes offered. */
export function moderationSystemPromptFor(
    texts: readonly GuidanceText[]
): string {
    if (texts.length === 0) return MODERATION_SYSTEM_PROMPT;
    const blocks = texts.map((t) => `## ${t.name}\n${t.text.trim()}`);
    return `${MODERATION_SYSTEM_PROMPT}\n\nGuidance to read before you judge:\n\n${blocks.join("\n\n")}`;
}

/** The shown candidate the player's move is, 1-based, or `null`. */
export function playedShownNumber(row: RenderedRecord): number | null {
    const k = row.judge.candidates.findIndex((c) =>
        c.verdictIndexes.includes(row.record.playedIndex)
    );
    return k < 0 ? null : k + 1;
}

/** The user prompt: the board, the candidates, the player's move. */
export function moderationPromptOf(row: RenderedRecord): string {
    const list = row.judge.candidates
        .map((c, i) => `${i + 1}. ${c.label}`)
        .join("\n");
    const played = playedShownNumber(row);
    return `${row.judge.board}\n\n## Candidates\n${list}\n\nFirst choose your own candidate. Then: the player chose candidate ${played}. Does the player's move stand?`;
}

/** The approved Guideline of every class the candidates span. */
export function guidelinesFor(
    row: RenderedRecord,
    guidance: ApprovedGuidance
): GuidanceText[] {
    const out: GuidanceText[] = [];
    for (const cls of [...row.judge.offeredClasses].sort()) {
        const g = guidance.guidelines.get(cls);
        if (g) out.push(g);
    }
    return out;
}

export const MODERATION_ANSWER_SCHEMA = {
    type: "object",
    properties: {
        candidate: {
            type: "integer",
            minimum: 1,
            description: "The number of the candidate you choose yourself.",
        },
        reasoning: {
            type: "string",
            description:
                "Why your candidate, in a few sentences of your own words.",
        },
        factors: {
            type: "array",
            items: { type: "string" },
            minItems: 3,
            maxItems: 5,
            description:
                "Three to five short factors of the position that decided your choice.",
        },
        playerMove: {
            type: "string",
            enum: ["stands", "rejected"],
            description: "Your ruling on the player's move.",
        },
        rejectReason: {
            type: "string",
            enum: ["none", ...MODEL_REJECTING_REASONS],
            description:
                'The kind of error when the player\'s move is rejected; "none" when it stands.',
        },
        explanation: {
            type: "string",
            description: "Why the player's move stands or is rejected.",
        },
    },
    required: [
        "candidate",
        "reasoning",
        "factors",
        "playerMove",
        "rejectReason",
        "explanation",
    ],
    additionalProperties: false,
} as const;

/** The model's answer, parsed. */
export type ModerationReply = {
    candidate: number;
    reasoning: string;
    factors: string[];
    playerMove: "stands" | "rejected";
    rejectReason: "none" | ModelRejectingReason;
    explanation: string;
    usage?: JudgeUsage;
};

/** `value` as a moderation answer, or a thrown reason. */
export function parseModerationReply(value: unknown): ModerationReply {
    const row = value as Record<string, unknown> | null;
    if (
        !row ||
        typeof row.candidate !== "number" ||
        !Number.isInteger(row.candidate) ||
        typeof row.reasoning !== "string" ||
        !Array.isArray(row.factors) ||
        !row.factors.every((f) => typeof f === "string") ||
        (row.playerMove !== "stands" && row.playerMove !== "rejected") ||
        typeof row.rejectReason !== "string" ||
        !["none", ...MODEL_REJECTING_REASONS].includes(row.rejectReason) ||
        typeof row.explanation !== "string"
    ) {
        throw new Error(
            `the answer is not a moderation answer: ${JSON.stringify(value)?.slice(0, 200)}`
        );
    }
    return {
        candidate: row.candidate,
        reasoning: row.reasoning,
        factors: row.factors as string[],
        playerMove: row.playerMove,
        rejectReason: row.rejectReason as ModerationReply["rejectReason"],
        explanation: row.explanation,
    };
}

/** The seam: tests stub it, `claudeCliCall` binds it. */
export type ModerationModel = (call: JudgeCall) => Promise<ModerationReply>;

// ── The ruling ───────────────────────────────────────────────────────────────

/** Who ruled, and on what texts. */
export type RulingBase = {
    model: string;
    effort: string;
    promptVersion: string;
    textsRead: { name: string; sha256: string }[];
};

function rulingFrame(
    record: DesignatedDecision,
    ruledAt: string
): Pick<
    DesignatedRuling,
    "schema" | "recordId" | "source" | "side" | "gameId" | "seq" | "ruledAt"
> {
    return {
        schema: DESIGNATED_RULING_SCHEMA,
        recordId: record.id,
        source: record.source,
        side: record.side,
        gameId: record.gameId,
        seq: record.seq,
        ruledAt,
    };
}

/** A record rejected before any question. */
export function mechanicalRulingOf(
    row: MechanicalRecord,
    ruledAt: string
): DesignatedRuling {
    return {
        ...rulingFrame(row.record, ruledAt),
        ruling: "rejected",
        reason: row.refused,
        explanation: row.error,
        rightIndexes: [],
        model: NO_MODEL,
        effort: NO_MODEL,
        promptVersion: MODERATION_PROMPT_VERSION,
        textsRead: [],
        modelPickIndexes: [],
        reasoning: "",
        factors: [],
    };
}

/** The ruling `reply` gives on `row`, or why the answer is unusable (no
 *  ruling is written then; the next run asks again). */
export function rulingOfReply(
    row: RenderedRecord,
    reply: ModerationReply,
    base: RulingBase,
    ruledAt: string
): { ruling: DesignatedRuling } | { error: string } {
    const picked = row.judge.candidates[reply.candidate - 1];
    if (!picked) {
        return {
            error: `candidate ${reply.candidate} is not on the ${row.judge.candidates.length}-candidate list`,
        };
    }
    const played = row.judge.candidates.find((c) =>
        c.verdictIndexes.includes(row.record.playedIndex)
    );
    if (!played) return { error: "the played move is not shown" };
    const agrees = picked === played;
    const frame = {
        ...rulingFrame(row.record, ruledAt),
        ...base,
        explanation: reply.explanation,
        modelPickIndexes: [...picked.verdictIndexes].sort((a, b) => a - b),
        reasoning: reply.reasoning,
        factors: reply.factors,
    };
    if (agrees || reply.playerMove === "stands") {
        return {
            ruling: {
                ...frame,
                ruling: "admitted",
                reason: agrees ? ADMITTING_REASONS[0] : ADMITTING_REASONS[1],
                rightIndexes: [...played.verdictIndexes].sort((a, b) => a - b),
            },
        };
    }
    if (reply.rejectReason === "none") {
        return { error: "the player's move is rejected with no reason" };
    }
    return {
        ruling: {
            ...frame,
            ruling: "rejected",
            reason: reply.rejectReason,
            rightIndexes: [],
        },
    };
}

/** One record's outcome: its ruling, or why none was given. */
export type ModerationOutcome = {
    recordId: string;
    ruling?: DesignatedRuling;
    error?: string;
    usage?: JudgeUsage;
};

async function pool<T>(
    jobs: readonly (() => Promise<T>)[],
    concurrency: number
): Promise<T[]> {
    const out: T[] = new Array(jobs.length);
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) {
            const i = next++;
            out[i] = await jobs[i]();
        }
    };
    await Promise.all(
        Array.from({ length: Math.max(1, concurrency) }, () => worker())
    );
    return out;
}

/** Ask `model` about every row once, each with its own Guidelines. */
export async function moderateRows(
    rows: readonly RenderedRecord[],
    model: ModerationModel,
    options: {
        model: string;
        effort: string;
        guidance: ApprovedGuidance;
        concurrency: number;
        now: () => string;
        onOutcome?: (o: ModerationOutcome, done: number, total: number) => void;
    }
): Promise<ModerationOutcome[]> {
    let done = 0;
    const jobs = rows.map((row) => async (): Promise<ModerationOutcome> => {
        const texts = guidelinesFor(row, options.guidance);
        const base: RulingBase = {
            model: options.model,
            effort: options.effort,
            promptVersion: MODERATION_PROMPT_VERSION,
            textsRead: texts.map((t) => ({
                name: t.name,
                sha256: sha256(t.text),
            })),
        };
        let outcome: ModerationOutcome;
        try {
            const reply = await model({
                model: options.model,
                effort: options.effort,
                system: moderationSystemPromptFor(texts),
                prompt: moderationPromptOf(row),
                schema: MODERATION_ANSWER_SCHEMA,
            });
            const out = rulingOfReply(row, reply, base, options.now());
            outcome = {
                recordId: row.record.id,
                ...out,
                usage: reply.usage,
            };
        } catch (error) {
            outcome = {
                recordId: row.record.id,
                error: error instanceof Error ? error.message : String(error),
            };
        }
        options.onOutcome?.(outcome, ++done, rows.length);
        return outcome;
    });
    return pool(jobs, options.concurrency);
}

// ── The report ───────────────────────────────────────────────────────────────

/** The report: per source, admitted and rejected, then per reason —
 *  aggregates only, never a position or an account's games. */
export function formatModerationReport(input: {
    rulings: readonly DesignatedRuling[];
    unmoderated: number;
}): string {
    const tallies = moderationTally(input.rulings);
    const admitted = tallies.reduce((s, t) => s + t.admitted, 0);
    const rejected = tallies.reduce((s, t) => s + t.rejected, 0);
    const lines = [
        `playbook:moderate report — ${input.rulings.length} rulings: ${admitted} admitted, ${rejected} rejected; ${input.unmoderated} records unmoderated`,
    ];
    for (const t of tallies) {
        const reasons = Object.entries(t.byReason)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([r, n]) => `${r} ${n}`)
            .join(", ");
        lines.push(
            `  ${t.sourceId}: admitted ${t.admitted}, rejected ${t.rejected} (${reasons})`
        );
    }
    return lines.join("\n");
}

function shuffled<T>(items: readonly T[], next: () => number): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** `n` rejections, seeded, as a page the owner reads: board, candidates, the
 *  player's and the model's move, the reason. PRIVATE — it holds positions
 *  of a player's games, so it is written outside the checkout. A rejection
 *  given before any question (no board) is listed by its reason only. */
export function rejectionSample(
    rulings: readonly DesignatedRuling[],
    rendered: ReadonlyMap<string, RenderedRecord>,
    n: number,
    seed: number
): string {
    const rejected = rulings.filter((r) => r.ruling === "rejected");
    const picked = shuffled(rejected, seededStream(seed)).slice(0, n);
    const out = [
        `# ${picked.length} rejected decisions to read`,
        "",
        "A rejection is final; this sample is for reading how the moderation rules. Private: never committed.",
        "",
    ];
    picked.forEach((r, i) => {
        out.push(`## ${i + 1}. ${r.reason} — ${r.recordId}`, "");
        const row = rendered.get(r.recordId);
        if (row) {
            out.push(
                "```",
                row.judge.board,
                "```",
                "",
                ...row.judge.candidates.map(
                    (c, k) =>
                        `${k + 1}. ${c.label}${c.verdictIndexes.includes(row.record.playedIndex) ? "  ← player" : ""}${c.verdictIndexes.some((x) => r.modelPickIndexes.includes(x)) ? "  ← model" : ""}`
                ),
                ""
            );
        }
        out.push(
            `**Ruling.** ${r.explanation}`,
            "",
            ...(r.reasoning
                ? [`**Model's own choice.** ${r.reasoning}`, ""]
                : []),
            `Model: ${r.model} ${r.effort}, ${r.promptVersion}`,
            ""
        );
    });
    return out.join("\n");
}
