// The Verdict review surface's readings (issue #3582, PRD #3574, ADR 0128 §6):
// how a position, its answers and a half-made decision are put into words.
// Pure, so the components only render and the rules are testable without a DOM.

import type {
    PairFilterKind,
    PairListEntry,
    ResolutionDraft,
    ReviewAttestation,
    ReviewPosition,
    ReviewVerdict,
} from "@convex/verdictReview";
import type { JudgeRuling } from "@convex/verdictResolutions";
import type { Phase } from "@convex/gre/types";
import type { VerdictJudgement } from "@convex/gre/ai/verdicts/identity";
import {
    JUDGE_BASELINE_ARM,
    type JudgeResultRead,
} from "@convex/gre/ai/verdicts/judgePosition";
import type {
    Discriminant,
    VerdictAnswer,
} from "@convex/gre/ai/verdicts/types";
import type { ScenarioSeat } from "@/components/debug/scenario-spec-board-model";
import { phaseLabel } from "@/lib/phase-labels";
import { specPositionTurn, turnLabel } from "@/lib/position-turn";

/** "Answer A", "Answer B"… in the order the position lists its verdicts. */
export function answerLetter(index: number): string {
    return String.fromCharCode(65 + index);
}

export type AnswerReading = {
    kind: "Right" | "Forbidden";
    /** The candidate descriptions the answer names, in index order. */
    moves: string[];
};

/** What one answer says, in the candidates' own words. */
export function answerReading(judgement: VerdictJudgement): AnswerReading {
    const { answer, candidates } = judgement;
    const indexes =
        answer.kind === "right" ? answer.rightIndexes : answer.forbiddenIndexes;
    return {
        kind: answer.kind === "right" ? "Right" : "Forbidden",
        moves: [...indexes]
            .sort((a, b) => a - b)
            .map(
                (index) =>
                    candidates[index]?.description ?? `candidate ${index}`
            ),
    };
}

/** For each candidate, which answers name it and how — `["A: right"]`. */
export function candidateMarks(verdicts: readonly ReviewVerdict[]): string[][] {
    const candidates = verdicts[0]?.judgement.candidates ?? [];
    return candidates.map((_, index) =>
        verdicts.flatMap((verdict, v) => {
            const { answer } = verdict.judgement;
            const named =
                answer.kind === "right"
                    ? answer.rightIndexes
                    : answer.forbiddenIndexes;
            return named.includes(index)
                ? [`${answerLetter(v)}: ${answer.kind}`]
                : [];
        })
    );
}

/** Who gave a judgement: the nickname when this deployment knows the
 *  account, the `${deployment}:${userId}` author otherwise. */
export function authorLabel(
    person: Pick<ReviewAttestation, "author" | "nickname">
): string {
    return person.nickname ?? person.author;
}

/** An epoch-ms instant as a short, locale-independent date. */
export function dateLabel(at: number | undefined): string | null {
    return at === undefined ? null : new Date(at).toISOString().slice(0, 10);
}

/** The board's seat names: the seat that owed the decision is named so. */
export function decidingSeatLabels(
    seat: ScenarioSeat
): Record<ScenarioSeat, string> {
    return seat === "me"
        ? { me: "Deciding seat", opp: "Other seat" }
        : { me: "Other seat", opp: "Deciding seat" };
}

/** "Turn 5" — the active seat's own turn (`specPositionTurn`), never the
 *  engine's global count; `null` when the spec names no turn. */
function positionTurnLabel(
    spec: Parameters<typeof specPositionTurn>[0] | undefined
): string | null {
    const reading = spec === undefined ? undefined : specPositionTurn(spec);
    return reading === undefined ? null : turnLabel(reading);
}

/** "Turn 5 · PRECOMBAT_MAIN" — what tells two positions apart in a list. */
export function positionHeadline(position: ReviewPosition): string {
    const spec = position.verdicts[0]?.judgement.spec;
    const parts = [
        positionTurnLabel(spec),
        spec?.phase ?? null,
        `${position.verdicts.length} answers`,
    ].filter((part): part is string => part !== null);
    return parts.join(" · ");
}

/** Where a half-made decision stands. */
export type DraftState =
    | { ready: true; draft: ResolutionDraft }
    | { ready: false; missing: string };

/**
 * The resolution a form holds, or what it still lacks. `accepted` is a
 * verdict id, `null` for "none is right", `undefined` while nothing is
 * chosen. Every verdict not accepted needs a reason: a rejection without one
 * is refused by the server too, and saying so here keeps the button honest.
 */
export function draftState(
    position: ReviewPosition,
    accepted: string | null | undefined,
    reasons: Readonly<Record<string, string>>
): DraftState {
    if (accepted === undefined) {
        return { ready: false, missing: "Choose the right answer, or none." };
    }
    const rejected = position.verdicts
        .map((verdict, index) => ({ verdict, index }))
        .filter(({ verdict }) => verdict.verdictId !== accepted);
    const unexplained = rejected.find(
        ({ verdict }) => (reasons[verdict.verdictId] ?? "").trim() === ""
    );
    if (unexplained !== undefined) {
        return {
            ready: false,
            missing: `Say why Answer ${answerLetter(unexplained.index)} is wrong.`,
        };
    }
    return {
        ready: true,
        draft: {
            positionKey: position.positionKey,
            acceptedVerdictId: accepted,
            rejected: rejected.map(({ verdict }) => ({
                verdictId: verdict.verdictId,
                reason: reasons[verdict.verdictId].trim(),
            })),
        },
    };
}

// ── Minimal Pairs (ADR 0148, issue #4801) ────────────────────────────────────

/** The admin's pair filter: the three groups of classified verdict, and all. */
export const PAIR_FILTERS: readonly {
    id: "all" | PairFilterKind;
    label: string;
}[] = [
    { id: "all", label: "All" },
    { id: "complete-pair", label: "Complete pairs" },
    { id: "incomplete", label: "Incomplete Conditional Verdicts" },
    { id: "absolute", label: "Absolute Verdicts" },
];

export type PairFilter = (typeof PAIR_FILTERS)[number]["id"];

export function filterPairEntries(
    entries: readonly PairListEntry[],
    filter: PairFilter
): PairListEntry[] {
    return filter === "all"
        ? [...entries]
        : entries.filter((entry) => entry.kind === filter);
}

/** "step: opponent's end step" — the WHY, as the pair is named by it. */
export function discriminantLabel(discriminant: Discriminant): string {
    return `${discriminant.kind}: ${discriminant.detail}`;
}

/** What one entry of the pair list is, in a short phrase. */
export function pairEntryLabel(entry: PairListEntry): string {
    switch (entry.kind) {
        case "absolute":
            return "Absolute Verdict";
        case "complete-pair":
            return entry.role === "half"
                ? "Right-hand half of a complete pair"
                : "Anchor of a complete pair";
        case "incomplete":
            return entry.discriminant === undefined
                ? "Incomplete (unclassified, ruled out)"
                : entry.answerKind === "right"
                  ? "Incomplete right-hand half"
                  : "Incomplete Conditional Verdict";
    }
}

const indexesOf = (answer: VerdictAnswer): number[] =>
    [
        ...(answer.kind === "right"
            ? answer.rightIndexes
            : answer.forbiddenIndexes),
    ].sort((x, y) => x - y);

/** Whether `answer` is the answer on record, as a kind and an index set. */
export function isSameAnswer(
    answer: VerdictAnswer,
    recorded: VerdictAnswer
): boolean {
    const mine = indexesOf(answer);
    const theirs = indexesOf(recorded);
    return (
        answer.kind === recorded.kind &&
        mine.length === theirs.length &&
        mine.every((n, i) => n === theirs[i])
    );
}

/**
 * What a judgement of the position carries beside its answer. Classification
 * and the pair link are part of a verdict's identity (ADR 0148), so agreeing
 * with a record means submitting them too — without them the "same" answer is
 * a different verdict at the same position, and the position reads contested
 * against itself. A DIFFERENT answer carries neither: it is the tester's own
 * word, and says nothing about a pair.
 */
export function carriedPairFields(
    answer: VerdictAnswer,
    recorded: VerdictJudgement
): Pick<VerdictJudgement, "classification" | "pairOf"> {
    if (!isSameAnswer(answer, recorded.answer)) return {};
    return {
        ...(recorded.classification === undefined
            ? {}
            : { classification: recorded.classification }),
        ...(recorded.pairOf === undefined ? {} : { pairOf: recorded.pairOf }),
    };
}

// ── Owner–model disagreements (PRD issue #11330, ADR 0187) ───────────────────

/** One move the model made where the player made another, with why. */
export type ModelMove = {
    /** The pass it was given on (1-based). */
    pass: number;
    move: string;
    reasoning: string;
    /** The Verdict's candidate indexes the move stands for — interchangeable
     *  twins are shown once and stand for all of them. */
    rightIndexes: number[];
};

/** What one ruling records of the model's moves it is about (issue #13820):
 *  the union of their candidate indexes, their moves joined, their
 *  reasonings one paragraph each — or null when none is ticked. `ticked`
 *  holds indexes into `moves`, in any order; the result keeps `moves` order. */
export function rulingMoves(
    moves: readonly ModelMove[],
    ticked: readonly number[]
): { indexes: number[]; move: string; reasoning: string } | null {
    const chosen = moves.filter((_, i) => ticked.includes(i));
    if (chosen.length === 0) return null;
    return {
        indexes: [...new Set(chosen.flatMap((m) => m.rightIndexes))].sort(
            (a, b) => a - b
        ),
        move: chosen.map((m) => m.move).join(" / "),
        reasoning: chosen.map((m) => m.reasoning).join("\n\n"),
    };
}

/** One exam Verdict the loaded Judge result answers differently. */
export type JudgeDisagreement = {
    verdictId: string;
    decisionClass: string;
    /** Each distinct move the model made against the player, first pass first. */
    modelMoves: ModelMove[];
};

/** A loaded Judge result file: what the review lists, or why it cannot. */
export type JudgeResultLoad =
    | { ok: true; result: JudgeResultRead; disagreements: JudgeDisagreement[] }
    | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** The text of a `verdicts:judge --out` file, read: refused whole when it is
 *  not one, so a wrong file never lists a partial set of disagreements. */
export function loadJudgeResult(text: string): JudgeResultLoad {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return { ok: false, error: "The file is not JSON." };
    }
    if (
        !isRecord(raw) ||
        !Array.isArray(raw.positions) ||
        !Array.isArray(raw.answers) ||
        typeof raw.model !== "string" ||
        typeof raw.promptVersion !== "string"
    ) {
        return {
            ok: false,
            error: "The file is not a verdicts:judge result: it needs model, promptVersion, positions and answers.",
        };
    }
    const result = raw as JudgeResultRead;
    for (const answer of result.answers) {
        if (
            !isRecord(answer) ||
            typeof answer.verdictId !== "string" ||
            typeof answer.arm !== "string" ||
            typeof answer.agrees !== "boolean" ||
            (answer.pick !== null && typeof answer.pick !== "number")
        ) {
            return { ok: false, error: "An answer in the file is malformed." };
        }
    }
    return { ok: true, result, disagreements: judgeDisagreementsOf(result) };
}

/**
 * Exactly the Verdicts where the model, reading no guidance text, picked a
 * move the player's answer does not allow — on any pass. An answer that never
 * came (no pick) is no move, so it is no disagreement either. Sorted by
 * Decision Class, then Verdict id.
 */
export function judgeDisagreementsOf(
    result: JudgeResultRead
): JudgeDisagreement[] {
    const positions = new Map(result.positions.map((p) => [p.verdictId, p]));
    const byVerdict = new Map<string, JudgeDisagreement>();
    const answers = result.answers
        .filter((a) => a.arm === JUDGE_BASELINE_ARM && a.pick !== null)
        .filter((a) => !a.agrees)
        .sort((a, b) => a.pass - b.pass);
    for (const answer of answers) {
        const position = positions.get(answer.verdictId);
        const shown = position?.candidates[(answer.pick as number) - 1];
        if (position === undefined || shown === undefined) continue;
        const entry = byVerdict.get(answer.verdictId) ?? {
            verdictId: answer.verdictId,
            decisionClass: position.decisionClass,
            modelMoves: [],
        };
        const rightIndexes = [...shown.verdictIndexes].sort((x, y) => x - y);
        const seen = entry.modelMoves.some(
            (m) => m.rightIndexes.join() === rightIndexes.join()
        );
        if (!seen) {
            entry.modelMoves.push({
                pass: answer.pass,
                move: answer.move ?? shown.label,
                reasoning: answer.reasoning,
                rightIndexes,
            });
        }
        byVerdict.set(answer.verdictId, entry);
    }
    return [...byVerdict.values()].sort((a, b) =>
        a.decisionClass === b.decisionClass
            ? a.verdictId < b.verdictId
                ? -1
                : 1
            : a.decisionClass < b.decisionClass
              ? -1
              : 1
    );
}

/** The ruling that stands on each Verdict: the newest one given. `rulings`
 *  is in any order. */
export function standingRulings(
    rulings: readonly JudgeRuling[]
): Map<string, JudgeRuling> {
    const out = new Map<string, JudgeRuling>();
    for (const ruling of rulings) {
        const held = out.get(ruling.verdictId);
        if (held === undefined || ruling.createdAt > held.createdAt) {
            out.set(ruling.verdictId, ruling);
        }
    }
    return out;
}

/**
 * A disagreement's title in the list: when the decision was owed and the two
 * moves that part — "Turn 5 · Main 1 — You: Pass priority · Model: Cast
 * Lightning Bolt". Before its Verdict is opened (or when the store lacks
 * it), only the model's move is known.
 */
export function disagreementTitle(
    disagreement: JudgeDisagreement,
    verdict: ReviewVerdict | undefined
): string {
    const model = `Model: ${disagreement.modelMoves.map((m) => m.move).join(" / ")}`;
    if (verdict === undefined) return model;
    const { spec } = verdict.judgement;
    const situation = [
        positionTurnLabel(spec),
        // A spec's phase is free text; `phaseLabel` title-cases any it lacks.
        spec.phase === undefined ? null : phaseLabel(spec.phase as Phase),
    ].filter((part): part is string => part !== null);
    const reading = answerReading(verdict.judgement);
    const you = `${reading.kind === "Right" ? "You" : "You forbade"}: ${reading.moves.join(" / ")}`;
    return [situation.join(" · "), `${you} · ${model}`]
        .filter((part) => part !== "")
        .join(" — ");
}

/** What a ruling just recorded did, said once it lands. */
export const RULING_RECORDED_TEXT: Record<JudgeRuling["ruling"], string> = {
    owner: "Recorded: your answer stands, kept as Guideline material.",
    model: "Recorded: the corrected Verdict and its resolution. The next verdicts:exam puts it on the exam in the old one's place.",
    both: "Recorded: both moves stand — graded Preferred with the model's move accepted, or Indifferent when your answer only ruled the model's move out. The next verdicts:exam reads the grade.",
};

/**
 * The Verdict with each candidate's description naming the cards it picks in
 * the rebuilt position (`positionView`'s `candidateCards`): the stored
 * "resolve choice (1 card)" becomes "resolve choice (1 card): Wheel of
 * Fortune". Unchanged until the names arrive, and for a candidate naming none.
 */
export function withCandidateCards(
    verdict: ReviewVerdict,
    candidateCards: readonly (readonly string[])[] | undefined
): ReviewVerdict {
    if (candidateCards === undefined) return verdict;
    const candidates = verdict.judgement.candidates.map((c, i) => {
        const names = candidateCards[i] ?? [];
        return names.length === 0
            ? c
            : { ...c, description: `${c.description}: ${names.join(", ")}` };
    });
    return { ...verdict, judgement: { ...verdict.judgement, candidates } };
}

/** What a standing ruling says, in a few words. */
export function rulingLabel(ruling: JudgeRuling | undefined): string {
    if (ruling === undefined) return "Not ruled";
    switch (ruling.ruling) {
        case "owner":
            return "I was right — Guideline material";
        case "model":
            return "The model was right — corrected";
        case "both":
            return "Both stand — the model's move accepted too";
    }
}

/** A ruling's kind, in the owner's own words on the ruling buttons. */
export const RULING_KIND_TEXT: Record<JudgeRuling["ruling"], string> = {
    owner: "I was right",
    model: "The model was right",
    both: "Both stand",
};

/** One Guideline material row: the standing ruling and its kind. */
export type GuidelineMaterialRow = JudgeRuling & { kind: string };

/** The standing rulings a Play Guideline is distilled from, newest first:
 *  every "I was right", noted or not, and any other ruling whose note
 *  carries the owner's reasoning. */
export function guidelineMaterial(
    rulings: readonly JudgeRuling[]
): GuidelineMaterialRow[] {
    return [...standingRulings(rulings).values()]
        .filter((r) => r.ruling === "owner" || (r.note?.trim() ?? "") !== "")
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((r) => ({ ...r, kind: RULING_KIND_TEXT[r.ruling] }));
}
