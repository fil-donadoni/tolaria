// `playbook:synthetic rejudge-plan` / `rejudge` (issue #13799): a slice of a
// store's Synthetic Verdicts asked again, and settled by a fixed rule, so the
// store is cleaned without re-judging all of it.
//
// THE SLICE. Synthetic entries chosen by the suspects file
// (`playbook:suspects`, above a confidence if asked), `source.id`,
// `textsRead`, Decision Class or deck — every filter given must hold. One
// entry per position: a position is asked once, by the judge of the first
// entry of the slice standing on it.
//
// THE QUESTION. Each position is asked THREE times by its entry's own judge:
// the same model, effort and texts (each found by its content hash in the
// guidance directory), and the run's own rendering of the position — the
// board the first answer was given on. The prompt is the one this build
// holds: an entry judged under an earlier prompt version is re-judged under
// another source, which the plan names. A position the source runs never
// rendered, or whose texts are gone, is reported, never silently dropped.
//
// THE SETTLING, per position:
//   - 3-0 on another move → OVERWRITTEN: the entry is replaced by the new
//     answer's entry (lowered by the run's `lower` engine half);
//   - 3-0 on the same move → CONFIRMED, the entry unchanged;
//   - anything else, or a unanimous answer that does not lower → an
//     UNSETTLED VERDICT (`GLOSSARY.md`): out of the store, listed in the
//     Unsettled set (`UnsettledVerdict`) until the owner has looked;
//   - a pass with no answer → UNANSWERED, the entry unchanged; a re-run asks
//     only the missing passes.
//
// NEVER TWO SYNTHETIC ENTRIES ON ONE POSITION. An entry id digests the
// judgement's Verdict id, its source and its game; a Synthetic Verdict's id
// holds its answer, so the overwritten entry has a NEW id and `load` would
// upsert it beside the old one. The re-judge therefore writes the whole
// store file again: on a settled position it keeps the one settled entry and
// drops every other synthetic entry; an Unsettled position keeps none.
//
// PRIVATE. Every file it writes names entries and positions: the run
// directory is outside the checkout. The report prints counts only.

import { moveKindOfKey } from "../../convex/gre/ai/playbook/contract";
import {
    playbookPositionIdOf,
    UNSETTLED_VERDICTS_SCHEMA,
    type UnsettledVerdict,
} from "../../convex/gre/ai/playbook/entriesFile";
import {
    syntheticSourceOf,
    type SyntheticProvenance,
    type SyntheticTextRead,
} from "../../convex/gre/ai/playbook/syntheticTypes";
import type { PlaybookEntry } from "../../convex/gre/ai/playbook/types";
import { reviewPositionBlock } from "../../convex/playbookReviewFile";
import { PLAYBOOK_SUSPECTS_SCHEMA } from "./playbook-suspects";
import {
    dealtAcross,
    estimateSpendUsd,
    judgeRow,
    parseGuidanceFile,
    pool,
    seededStream,
    type JudgedRow,
    type SampledRow,
} from "./playbook-synthetic";
import { guidanceBody, sha256, type GuidanceText } from "./verdict-judge";
import type { JudgeModel } from "./verdict-judge-model";

/** Passes per position: a 3-0 settles it, anything else does not. */
export const REJUDGE_PASSES = 3;

/** The Unsettled Verdicts the owner's sample holds by default (50–100). */
export const UNSETTLED_SAMPLE = 75;

/** A store entry; a Synthetic Verdict carries its provenance. */
export type RejudgeStoreEntry = PlaybookEntry & {
    synthetic?: SyntheticProvenance;
};

// ── The slice ────────────────────────────────────────────────────────────────

export type RejudgeFilters = {
    /** Entry ids of the suspects file. */
    suspects?: ReadonlySet<string>;
    sources?: readonly string[];
    /** A text read, by name or content hash. */
    textsRead?: readonly string[];
    classes?: readonly string[];
    decks?: readonly string[];
};

/** The entry ids of a suspects file, those of a neighbour suspect below
 *  `minConfidence` left out. A suspect of the judges alone has no
 *  confidence: two judges disagreeing passes any threshold. */
export function suspectEntryIdsOf(
    text: string,
    name: string,
    minConfidence?: number
): Set<string> {
    const out = new Set<string>();
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === "") continue;
        let s: { schema?: unknown; entryId?: unknown; confidence?: unknown };
        try {
            s = JSON.parse(line) as typeof s;
        } catch {
            throw new Error(`${name}:${i + 1}: not JSON`);
        }
        if (
            s?.schema !== PLAYBOOK_SUSPECTS_SCHEMA ||
            typeof s.entryId !== "string"
        ) {
            throw new Error(
                `${name}:${i + 1}: not a suspect of schema ${PLAYBOOK_SUSPECTS_SCHEMA}`
            );
        }
        const confidence =
            typeof s.confidence === "number" ? s.confidence : null;
        if (
            minConfidence !== undefined &&
            confidence !== null &&
            confidence < minConfidence
        ) {
            continue;
        }
        out.add(s.entryId);
    }
    return out;
}

/** The Synthetic Verdicts of `entries` every given filter holds for, one
 *  per position (the first), in store order. */
export function selectRejudgeSlice(
    entries: readonly RejudgeStoreEntry[],
    filters: RejudgeFilters
): RejudgeStoreEntry[] {
    const out: RejudgeStoreEntry[] = [];
    const positions = new Set<string>();
    for (const e of entries) {
        const s = e.synthetic;
        if (e.source.kind !== "synthetic" || !s) continue;
        if (filters.suspects && !filters.suspects.has(e.id)) continue;
        if (filters.sources && !filters.sources.includes(e.source.id)) continue;
        if (
            filters.textsRead &&
            !s.textsRead.some(
                (t) =>
                    filters.textsRead?.includes(t.name) ||
                    filters.textsRead?.includes(t.sha256)
            )
        ) {
            continue;
        }
        if (filters.classes && !filters.classes.includes(e.decisionClass)) {
            continue;
        }
        if (filters.decks && !filters.decks.includes(s.deck)) continue;
        const at = playbookPositionIdOf(e);
        if (positions.has(at)) continue;
        positions.add(at);
        out.push(e);
    }
    return out;
}

// ── The plan ─────────────────────────────────────────────────────────────────

/** Guidance texts by content hash: the bodies a judge may have read. */
export type GuidanceIndex = ReadonlyMap<string, string>;

/** Every text of `files` (paths and contents of the guidance directory),
 *  indexed by the hash an answer records of what it read: the body. */
export function guidanceIndexOf(
    files: readonly { path: string; text: string }[]
): Map<string, string> {
    const out = new Map<string, string>();
    for (const f of files) {
        for (const body of [
            parseGuidanceFile(f.text).body,
            guidanceBody(f.text),
        ]) {
            out.set(sha256(body), body);
        }
    }
    return out;
}

/** One position of the slice, ready to ask. */
export type RejudgeItem = {
    entryId: string;
    positionId: string;
    /** The entry's source, and the judge's — another one when the entry was
     *  judged under an earlier prompt version. */
    sourceId: string;
    judgeSourceId: string;
    decisionClass: string;
    deck: string;
    plan: string;
    holeKind?: string;
    /** The store's answer: the entry's right moves, and its reasoning. */
    rightIndexes: number[];
    reasoning: string;
    model: string;
    effort: string;
    promptVersion: string;
    textsRead: SyntheticTextRead[];
    texts: GuidanceText[];
    row: SampledRow;
};

/** A position of the slice that is not asked, and why. */
export type RejudgeMissing = {
    entryId: string;
    positionId: string;
    decisionClass: string;
    deck: string;
    reason: string;
};

function sameCandidates(row: SampledRow, entry: PlaybookEntry): boolean {
    const a = row.position.candidates;
    return (
        a.length === entry.candidates.length &&
        a.every((c, i) => c.key === entry.candidates[i].key)
    );
}

/** The slice's positions with their rendering (from the source runs'
 *  `rendered.jsonl`) and their texts, or why one cannot be asked. */
export function planRejudge(
    slice: readonly RejudgeStoreEntry[],
    rendered: readonly SampledRow[],
    guidance: GuidanceIndex,
    promptVersion: string
): { items: RejudgeItem[]; missing: RejudgeMissing[] } {
    const byPosition = new Map<string, SampledRow[]>();
    for (const r of rendered) {
        const list = byPosition.get(r.position.positionId) ?? [];
        list.push(r);
        byPosition.set(r.position.positionId, list);
    }
    const items: RejudgeItem[] = [];
    const missing: RejudgeMissing[] = [];
    for (const e of slice) {
        const s = e.synthetic as SyntheticProvenance;
        const positionId = playbookPositionIdOf(e);
        const miss = (reason: string) =>
            missing.push({
                entryId: e.id,
                positionId,
                decisionClass: e.decisionClass,
                deck: s.deck,
                reason,
            });
        const renderings = byPosition.get(positionId) ?? [];
        const row = renderings.find((r) => sameCandidates(r, e));
        if (!row) {
            miss(
                renderings.length === 0
                    ? "no rendered position in the source runs"
                    : "the rendered position's candidates are not the entry's"
            );
            continue;
        }
        const absent = s.textsRead.filter((t) => !guidance.has(t.sha256));
        if (absent.length > 0) {
            miss(
                `texts not in the guidance directory: ${absent.map((t) => t.name).join(", ")}`
            );
            continue;
        }
        items.push({
            entryId: e.id,
            positionId,
            sourceId: e.source.id,
            judgeSourceId: syntheticSourceOf({
                model: s.model,
                effort: s.effort,
                promptVersion,
            }).id,
            decisionClass: e.decisionClass,
            deck: s.deck,
            plan: s.plan,
            ...(s.holeKind ? { holeKind: s.holeKind } : {}),
            rightIndexes: [...e.rightIndexes],
            reasoning: s.reasoning,
            model: s.model,
            effort: s.effort,
            promptVersion,
            textsRead: s.textsRead,
            texts: s.textsRead.map((t) => ({
                name: t.name,
                text: guidance.get(t.sha256) as string,
            })),
            row,
        });
    }
    return { items, missing };
}

function tally<T>(items: readonly T[], key: (t: T) => string): string[] {
    const counts = new Map<string, number>();
    for (const t of items) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
    return [...counts]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .map(([k, n]) => `  ${k.padEnd(28)} ${n}`);
}

/** What the slice asks, before any question: its size per Decision Class
 *  and per deck, the positions not asked, and the list-price estimate. */
export function formatRejudgePlan(
    items: readonly RejudgeItem[],
    missing: readonly RejudgeMissing[]
): string {
    const answers = items.length * REJUDGE_PASSES;
    const moved = items.filter((i) => i.judgeSourceId !== i.sourceId).length;
    const lines = [
        `playbook:synthetic rejudge-plan — ${items.length} position${items.length === 1 ? "" : "s"} to re-judge, ${REJUDGE_PASSES} passes each`,
        "",
        "per Decision Class",
        ...tally(items, (i) => i.decisionClass),
        "",
        "per deck",
        ...tally(items, (i) => i.deck),
    ];
    if (moved > 0) {
        lines.push(
            "",
            `${moved} judged under an earlier prompt version: re-judged under this build's (another source); the old entry leaves where the position settles`
        );
    }
    if (missing.length > 0) {
        lines.push(
            "",
            `not asked: ${missing.length}`,
            ...tally(missing, (m) => m.reason)
        );
    }
    lines.push(
        "",
        `estimate: ${answers} answers, $${estimateSpendUsd(answers).toFixed(2)} list-price equivalent`
    );
    return lines.join("\n");
}

// ── The question ─────────────────────────────────────────────────────────────

/** One pass's answer to one position. */
export type RejudgeAnswer = {
    positionId: string;
    pass: number;
    judged: JudgedRow;
};

/** Ask every item {@link REJUDGE_PASSES} times by its own judge. A pass in
 *  `kept` with an answer is not asked again. */
export async function rejudgeItems(
    items: readonly RejudgeItem[],
    model: JudgeModel,
    options: {
        concurrency: number;
        kept?: readonly RejudgeAnswer[];
        onAnswer?: (a: RejudgeAnswer, done: number, total: number) => void;
    }
): Promise<RejudgeAnswer[]> {
    const kept = (options.kept ?? []).filter((a) => !a.judged.error);
    const have = new Set(kept.map((a) => `${a.positionId}\n${a.pass}`));
    const asks: { item: RejudgeItem; pass: number }[] = [];
    for (const item of items) {
        for (let pass = 1; pass <= REJUDGE_PASSES; pass++) {
            if (!have.has(`${item.positionId}\n${pass}`)) {
                asks.push({ item, pass });
            }
        }
    }
    let done = 0;
    const fresh = await pool(
        asks.map(({ item, pass }) => async (): Promise<RejudgeAnswer> => {
            const judged = await judgeRow(item.row, item.texts, model, {
                model: item.model,
                effort: item.effort,
                promptVersion: item.promptVersion,
            });
            const a = { positionId: item.positionId, pass, judged };
            options.onAnswer?.(a, ++done, asks.length);
            return a;
        }),
        options.concurrency
    );
    return [...kept, ...fresh];
}

// ── The settling ─────────────────────────────────────────────────────────────

export type RejudgeOutcome =
    | "overwritten"
    | "confirmed"
    | "unsettled"
    | "unanswered";

const keyOf = (indexes: readonly number[]) =>
    [...indexes].sort((a, b) => a - b).join(",");

/** The fixed rule: three answers on one move settle the position — on the
 *  store's move it is confirmed, on another overwritten; anything else is
 *  Unsettled. Fewer than three answers settle nothing. */
export function settleAnswers(
    rightIndexes: readonly number[],
    answers: readonly {
        answer: { verdictIndexes: readonly number[] };
        error?: string;
    }[]
): { outcome: RejudgeOutcome; verdictIndexes?: number[] } {
    const given = answers.filter(
        (a) => !a.error && a.answer.verdictIndexes.length > 0
    );
    if (given.length < REJUDGE_PASSES) return { outcome: "unanswered" };
    const keys = new Set(given.map((a) => keyOf(a.answer.verdictIndexes)));
    if (keys.size !== 1) return { outcome: "unsettled" };
    const verdictIndexes = [...given[0].answer.verdictIndexes].sort(
        (a, b) => a - b
    );
    return {
        outcome:
            keyOf(verdictIndexes) === keyOf(rightIndexes)
                ? "confirmed"
                : "overwritten",
        verdictIndexes,
    };
}

/** One position settled: its answers in pass order. `refused` is set when
 *  a unanimous new answer did not lower (then it is Unsettled). */
export type RejudgeSettlement = {
    item: RejudgeItem;
    outcome: RejudgeOutcome;
    verdictIndexes?: number[];
    answers: JudgedRow[];
    refused?: string;
    /** The overwriting entry's id. */
    newEntryId?: string;
};

export function settleRejudge(
    items: readonly RejudgeItem[],
    answers: readonly RejudgeAnswer[]
): RejudgeSettlement[] {
    return items.map((item) => {
        const mine = answers
            .filter((a) => a.positionId === item.positionId)
            .sort((a, b) => a.pass - b.pass)
            .map((a) => a.judged);
        return {
            item,
            answers: mine,
            ...settleAnswers(item.rightIndexes, mine),
        };
    });
}

/** The overwritten positions as judged rows for the `lower` engine half:
 *  the first pass's answer (all three name one move). */
export function overwriteRows(
    settlements: readonly RejudgeSettlement[]
): JudgedRow[] {
    return settlements
        .filter((s) => s.outcome === "overwritten")
        .map((s) => {
            const first = s.answers.find((a) => !a.error) as JudgedRow;
            return {
                ...first,
                answer: {
                    ...first.answer,
                    verdictIndexes: s.verdictIndexes as number[],
                },
            };
        });
}

/** The old answer beside the new, per re-judged position: the run's record
 *  for the report. */
export type RejudgeHistory = {
    positionId: string;
    outcome: RejudgeOutcome;
    old: {
        entryId: string;
        sourceId: string;
        rightIndexes: number[];
        reasoning: string;
    };
    new: { sourceId: string; entryId?: string; verdictIndexes?: number[] };
    answers: {
        verdictIndexes: number[];
        move: string | null;
        reasoning: string;
    }[];
    refused?: string;
};

/** The store file again, settled: an overwritten position holds the new
 *  entry in the old one's place, a confirmed one its entry unchanged, an
 *  Unsettled one no synthetic entry — and a settled position no second
 *  synthetic entry. `lowered` holds each overwritten position's new entry,
 *  or the lowering's refusal. */
export function settledStore(
    store: readonly RejudgeStoreEntry[],
    settlements: readonly RejudgeSettlement[],
    lowered: ReadonlyMap<string, PlaybookEntry | { refused: string }>
): {
    entries: PlaybookEntry[];
    unsettled: UnsettledVerdict[];
    history: RejudgeHistory[];
    settlements: RejudgeSettlement[];
} {
    const final = settlements.map((s): RejudgeSettlement => {
        if (s.outcome !== "overwritten") return s;
        const out = lowered.get(s.item.positionId);
        if (out && !("refused" in out)) return { ...s, newEntryId: out.id };
        return {
            ...s,
            outcome: "unsettled",
            refused: out ? out.refused : "the new answer was not lowered",
        };
    });
    const byPosition = new Map(final.map((s) => [s.item.positionId, s]));
    const entries: PlaybookEntry[] = [];
    for (const e of store) {
        const s =
            e.source.kind === "synthetic"
                ? byPosition.get(playbookPositionIdOf(e))
                : undefined;
        if (!s || s.outcome === "unanswered") {
            entries.push(e);
            continue;
        }
        if (e.id !== s.item.entryId) continue;
        if (s.outcome === "confirmed") entries.push(e);
        else if (s.outcome === "overwritten") {
            entries.push(lowered.get(s.item.positionId) as PlaybookEntry);
        }
    }
    const answersOf = (s: RejudgeSettlement) =>
        s.answers.map((a) => ({
            verdictIndexes: a.answer.verdictIndexes,
            move: a.move,
        }));
    const unsettled: UnsettledVerdict[] = final
        .filter((s) => s.outcome === "unsettled")
        .map((s) => ({
            schema: UNSETTLED_VERDICTS_SCHEMA,
            positionId: s.item.positionId,
            entryId: s.item.entryId,
            sourceId: s.item.sourceId,
            decisionClass: s.item.decisionClass,
            deck: s.item.deck,
            rightIndexes: s.item.rightIndexes,
            answers: answersOf(s),
            ...(s.refused ? { refused: s.refused } : {}),
        }));
    const history: RejudgeHistory[] = final.map((s) => ({
        positionId: s.item.positionId,
        outcome: s.outcome,
        old: {
            entryId: s.item.entryId,
            sourceId: s.item.sourceId,
            rightIndexes: s.item.rightIndexes,
            reasoning: s.item.reasoning,
        },
        new: {
            sourceId: s.item.judgeSourceId,
            ...(s.newEntryId ? { entryId: s.newEntryId } : {}),
            ...(s.verdictIndexes ? { verdictIndexes: s.verdictIndexes } : {}),
        },
        answers: s.answers.map((a) => ({
            verdictIndexes: a.answer.verdictIndexes,
            move: a.move,
            reasoning: a.answer.reasoning,
        })),
        ...(s.refused ? { refused: s.refused } : {}),
    }));
    return { entries, unsettled, history, settlements: final };
}

// ── The report ───────────────────────────────────────────────────────────────

/** The move kind of a candidate of the position (its key's `kind`). */
function kindOf(item: RejudgeItem, indexes: readonly number[]): string {
    const key = item.row.position.candidates[indexes[0]]?.key ?? "";
    return moveKindOfKey(key) ?? "?";
}

type Row = {
    key: string;
    rejudged: number;
    overwritten: number;
    confirmed: number;
    unsettled: number;
    unanswered: number;
    flips: Map<string, number>;
};

function rowsBy(
    settlements: readonly RejudgeSettlement[],
    keyOf: (s: RejudgeSettlement) => string
): Row[] {
    const rows = new Map<string, Row>();
    for (const s of settlements) {
        const key = keyOf(s);
        const r = rows.get(key) ?? {
            key,
            rejudged: 0,
            overwritten: 0,
            confirmed: 0,
            unsettled: 0,
            unanswered: 0,
            flips: new Map<string, number>(),
        };
        r.rejudged++;
        r[s.outcome]++;
        if (s.outcome === "overwritten") {
            const way = `${kindOf(s.item, s.item.rightIndexes)} → ${kindOf(s.item, s.verdictIndexes as number[])}`;
            r.flips.set(way, (r.flips.get(way) ?? 0) + 1);
        }
        rows.set(key, r);
    }
    return [...rows.values()].sort(
        (a, b) => b.rejudged - a.rejudged || (a.key < b.key ? -1 : 1)
    );
}

/** The flips of a row read both ways: the largest block of one direction
 *  (a Guideline's systematic error) beside how many directions they spread
 *  over (noise). */
function flipReading(r: Row): string {
    if (r.overwritten === 0) return "-";
    const [way, n] = [...r.flips].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
    )[0];
    return `${n} of ${r.overwritten} ${way}; ${r.flips.size} direction${r.flips.size === 1 ? "" : "s"}`;
}

function table(title: string, rows: readonly Row[]): string[] {
    return [
        title,
        `  ${"".padEnd(28)} ${"re-judged".padStart(9)} ${"flipped".padStart(7)} ${"confirmed".padStart(9)} ${"unsettled".padStart(9)} ${"unanswered".padStart(10)}  largest block of flips; directions`,
        ...rows.map(
            (r) =>
                `  ${r.key.padEnd(28)} ${String(r.rejudged).padStart(9)} ${String(r.overwritten).padStart(7)} ${String(r.confirmed).padStart(9)} ${String(r.unsettled).padStart(9)} ${String(r.unanswered).padStart(10)}  ${flipReading(r)}`
        ),
    ];
}

/** Counts only, so it may be quoted: per Decision Class and per deck,
 *  re-judged, overwritten (flipped), confirmed, Unsettled; the flips read
 *  as a block and as a spread side by side; the positions not asked. */
export function formatRejudgeReport(
    settlements: readonly RejudgeSettlement[],
    missing: readonly RejudgeMissing[]
): string {
    const all = rowsBy(settlements, () => "all");
    const usage = settlements
        .flatMap((s) => s.answers)
        .reduce((sum, a) => sum + (a.usage?.costUsd ?? 0), 0);
    const lines = [
        `playbook:synthetic rejudge — ${settlements.length} positions`,
        "",
        ...table("all", all),
        "",
        ...table(
            "per Decision Class",
            rowsBy(settlements, (s) => s.item.decisionClass)
        ),
        "",
        ...table(
            "per deck",
            rowsBy(settlements, (s) => s.item.deck)
        ),
    ];
    const refused = settlements.filter((s) => s.refused).length;
    if (refused > 0) {
        lines.push(
            "",
            `${refused} unanimous answer${refused === 1 ? "" : "s"} did not lower: Unsettled`
        );
    }
    if (missing.length > 0) {
        lines.push(
            "",
            `not asked: ${missing.length}`,
            ...tally(missing, (m) => m.reason)
        );
    }
    lines.push("", `usage $${usage.toFixed(2)} list-price equivalent`);
    return lines.join("\n");
}

/** At most `n` Unsettled Verdicts for the owner, seeded, dealt across the
 *  strata of Decision Class × deck so no single one fills the sample — the
 *  review file the owner reads on `/admin/verdicts`, each position with its
 *  three answers. The board's "model" mark is the store's answer. PRIVATE. */
export function unsettledOwnerSample(
    settlements: readonly RejudgeSettlement[],
    n: number,
    seed: number
): string {
    const stratum = (s: RejudgeSettlement) =>
        `${s.item.decisionClass} · ${s.item.deck}`;
    const picked = dealtAcross(
        settlements.filter((s) => s.outcome === "unsettled"),
        stratum,
        seededStream(seed)
    ).slice(0, n);
    const out = [
        `# ${picked.length} Unsettled Verdict${picked.length === 1 ? "" : "s"} to read`,
        "",
        "Upload this file to the Playbook review on /admin/verdicts. The model mark is the store's answer before the re-judge; the three answers of the re-judge are listed above each board. Private: never committed.",
        "",
    ];
    picked.forEach((s, i) => {
        const p = s.item.row.position;
        const shown = s.item.row.judge.candidates;
        const labelOf = (indexes: readonly number[]) =>
            shown.find((c) => c.verdictIndexes.some((x) => indexes.includes(x)))
                ?.label ?? "?";
        out.push(
            `## ${i + 1}. ${stratum(s)} — ${p.plan} (${p.deck} vs ${p.opponentDeck}) — ${p.positionId}`,
            "",
            "```",
            s.item.row.judge.board,
            "```",
            "",
            ...shown.map(
                (c, k) =>
                    `${k + 1}. ${c.label}${c.verdictIndexes.some((x) => s.item.rightIndexes.includes(x)) ? "  ← store" : ""}${c.verdictIndexes.includes(p.botPickIndex) ? "  ← Bot" : ""}`
            ),
            "",
            `**Store.** ${labelOf(s.item.rightIndexes)} — ${s.item.reasoning}`,
            "",
            ...s.answers.flatMap((a, k) => [
                `**Answer ${k + 1}.** ${a.move ?? "?"} — ${a.answer.reasoning}`,
                "",
            ]),
            ...(s.refused ? [`Did not lower: ${s.refused}`, ""] : []),
            reviewPositionBlock({
                positionId: p.positionId,
                decisionClass: s.item.decisionClass,
                pool: p.pool,
                deck: p.deck,
                plan: p.plan,
                opponentDeck: p.opponentDeck,
                spec: p.spec,
                seat: "me",
                candidates: shown,
                model: {
                    verdictIndexes: s.item.rightIndexes,
                    reasoning: s.item.reasoning,
                    factors: [],
                    textsRead: s.item.textsRead.map((t) => t.name),
                },
                botPickIndex: p.botPickIndex,
            }),
            ""
        );
    });
    return out.join("\n");
}

// ── Flags ────────────────────────────────────────────────────────────────────

export const REJUDGE_COMMANDS = ["rejudge-plan", "rejudge"] as const;

export type RejudgeArgs = {
    command: (typeof REJUDGE_COMMANDS)[number];
    run: string;
    /** rejudge-plan: the store's synthetic entries files. */
    store: string[];
    /** rejudge-plan: the run directories whose `rendered.jsonl` the
     *  positions were judged on. */
    from: string[];
    /** rejudge-plan: the Playbook checkout holding the texts read. */
    guidance?: string;
    suspects?: string;
    minConfidence?: number;
    sources?: string[];
    textsRead?: string[];
    classes?: string[];
    decks?: string[];
    concurrency: number;
    sample: number;
    seed: number;
};

export const REJUDGE_USAGE = `usage: bun run playbook:synthetic -- rejudge-plan --run <new dir outside the checkout>
          --store <synthetic entries.jsonl>[,…] --from <run dir>[,…] --guidance <tolaria-playbook checkout>
          [--suspects <suspects.jsonl> [--min-confidence X]] [--source <id>[,…]] [--texts-read <name|sha256>[,…]]
          [--class <Decision Class>[,…]] [--deck <deck id>[,…]]
       bun run playbook:synthetic -- rejudge --run <dir> [--concurrency 4] [--sample ${UNSETTLED_SAMPLE}] [--seed 13799]`;

export function isRejudgeCommand(command: string | undefined): boolean {
    return (REJUDGE_COMMANDS as readonly string[]).includes(command ?? "");
}

export function parseRejudgeArgs(argv: readonly string[]): RejudgeArgs {
    const [command, ...rest] = argv;
    if (!isRejudgeCommand(command)) {
        throw new Error(
            `unknown command ${command ?? "(none)"}\n${REJUDGE_USAGE}`
        );
    }
    const args: Omit<RejudgeArgs, "run"> & { run?: string } = {
        command: command as RejudgeArgs["command"],
        store: [],
        from: [],
        concurrency: 4,
        sample: UNSETTLED_SAMPLE,
        seed: 13799,
    };
    const list = (v: string) => v.split(",").filter(Boolean);
    const positive = (v: string, flag: string) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1) {
            throw new Error(`${flag} must be a positive integer, got ${v}`);
        }
        return n;
    };
    for (let i = 0; i < rest.length; i += 2) {
        const flag = rest[i];
        const v = rest[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(`${flag} needs a value\n${REJUDGE_USAGE}`);
        }
        if (flag === "--run") args.run = v;
        else if (flag === "--store") args.store.push(...list(v));
        else if (flag === "--from") args.from.push(...list(v));
        else if (flag === "--guidance") args.guidance = v;
        else if (flag === "--suspects") args.suspects = v;
        else if (flag === "--min-confidence") {
            const x = Number(v);
            if (!Number.isFinite(x)) {
                throw new Error(`--min-confidence must be a number, got ${v}`);
            }
            args.minConfidence = x;
        } else if (flag === "--source") args.sources = list(v);
        else if (flag === "--texts-read") args.textsRead = list(v);
        else if (flag === "--class") args.classes = list(v);
        else if (flag === "--deck") args.decks = list(v);
        else if (flag === "--concurrency") args.concurrency = positive(v, flag);
        else if (flag === "--sample") args.sample = positive(v, flag);
        else if (flag === "--seed") args.seed = positive(v, flag);
        else throw new Error(`unknown flag ${flag}\n${REJUDGE_USAGE}`);
    }
    if (!args.run) throw new Error(`--run is required\n${REJUDGE_USAGE}`);
    if (args.command === "rejudge-plan") {
        if (args.store.length === 0) {
            throw new Error(`rejudge-plan needs --store\n${REJUDGE_USAGE}`);
        }
        if (args.from.length === 0) {
            throw new Error(`rejudge-plan needs --from\n${REJUDGE_USAGE}`);
        }
        if (!args.guidance) {
            throw new Error(`rejudge-plan needs --guidance\n${REJUDGE_USAGE}`);
        }
    }
    return args as RejudgeArgs;
}
