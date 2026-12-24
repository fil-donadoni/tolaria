// `bun run playbook:synthetic` — the pure half (ADR 0187 Decision 5, issue
// #11346): which classes are admitted, how the volume is spread over them,
// which positions are judged, which guidance texts each one reads, what the
// run is estimated to cost, and what the report counts.
//
// ADMISSION is the Judge gate's rule (`verdict-judge.ts`): at least
// `JUDGE_MIN_CLASS_N` exam Verdicts in the class and the model ahead of the
// Brain's seed-averaged agreement by at least `JUDGE_MARGIN_POINTS` points —
// applied to `ADMISSION_READING`, the last reading of it.
//
// THE VOLUME goes where the Brain is weak (PRD issue #11330, user story 15):
// an admitted class weighs `1 − Brain agreement`, so the lower the Brain's
// exam agreement the more positions the class gets, and a class the Brain
// already wins gets none — it fails admission, the model not leading it. Within a
// class, positions are spread over the plans the decks are played under —
// evenly, unless a reading of the Brain per Archetype is supplied, in which
// case the same `1 − agreement` weighs them.
//
// A HOLE ROUND (ADR 0187 Amendment IV, issue #12086) is aimed at move kinds
// the store holds no entry of (`playbook:holes`), not at classes: `plan
// --kind` strata are the kinds, each weighing the same, and a position is a
// question at a kind when one of its candidates is of it. The Judge gate's
// classes do not filter it; `lower` admits its answers by kind instead.
//
// THE EXAM SIDE is refused twice: the generator never plays an exam-side
// game for a round (`playSyntheticGame` plays one only when asked for the
// exam, issue #13801), and `assertNoExamSide` refuses a positions
// file holding one before a single question is asked.

import { moveKindOfKey } from "../../convex/gre/ai/playbook/contract";
import { playbookSideOfGame } from "../../convex/gre/ai/playbook/split";
import type {
    SyntheticAnswer,
    SyntheticPosition,
} from "../../convex/gre/ai/playbook/syntheticTypes";
import type { JudgePosition } from "../../convex/gre/ai/verdicts/judgePosition";
import {
    JUDGE_MARGIN_POINTS,
    JUDGE_MIN_CLASS_N,
    judgePromptOf,
    sha256,
    systemPromptFor,
    type GuidanceMap,
    type GuidanceText,
} from "./verdict-judge";
import {
    JUDGE_ANSWER_SCHEMA,
    type JudgeModel,
    type JudgeUsage,
} from "./verdict-judge-model";
import type { SeatedDeck } from "./playbook-synthetic-decks";
import { reviewPositionBlock } from "../../convex/playbookReviewFile";
import {
    syntheticGameIdOf,
    type SyntheticKindTally,
} from "../../src/lib/ai/selfplay/syntheticPositions";

// ── Admission and weighting ──────────────────────────────────────────────────

/** One class of a Judge gate reading: exam Verdicts, and the model's and the
 *  Brain's agreement with the players as shares. */
export type ClassReading = { n: number; model: number; brain: number };

export type AdmissionReading = {
    source: string;
    classes: Record<string, ClassReading>;
};

/** The last reading of the Judge gate's rule: the model column is the arm
 *  each class would use (with its kept Play Guideline where there is one),
 *  the Brain's is its seed-averaged agreement on the corrected exam.
 *  `docs/research/first-play-guidelines.md` § Synthetic Verdict admission. */
export const ADMISSION_READING: AdmissionReading = {
    source: "docs/research/first-play-guidelines.md (af141d670; Brain at bbf165bd7)",
    classes: {
        activate: { n: 10, model: 0.9, brain: 0.54 },
        cast: { n: 29, model: 0.897, brain: 0.545 },
        "declare-attackers": { n: 15, model: 0.933, brain: 0.627 },
        "land-drop": { n: 33, model: 0.96, brain: 0.436 },
        pass: { n: 29, model: 0.966, brain: 0.586 },
        "declare-blockers": { n: 7, model: 0.952, brain: 0.429 },
        "optional-payment": { n: 3, model: 1, brain: 0.667 },
        "resolution-choice": { n: 5, model: 0.8, brain: 0.24 },
    },
};

/** The classes the Judge gate's rule admits on `reading`, sorted. */
export function admittedClasses(reading: AdmissionReading): string[] {
    return Object.entries(reading.classes)
        .filter(
            ([, r]) =>
                r.n >= JUDGE_MIN_CLASS_N &&
                100 * (r.model - r.brain) >= JUDGE_MARGIN_POINTS - 1e-9
        )
        .map(([c]) => c)
        .sort();
}

/** Each admitted class's weight: `1 − Brain agreement`. A class the Brain
 *  already wins is never admitted (the model must lead it by the margin), so
 *  it has no weight and gets no volume. */
export function classWeights(
    reading: AdmissionReading
): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of admittedClasses(reading)) {
        const r = reading.classes[c];
        out[c] = 1 - r.brain;
    }
    return out;
}

/** `total` split by `weights`, whole numbers summing to `total` (largest
 *  remainder; ties by key). A zero weight gets zero. */
export function apportion(
    total: number,
    weights: Record<string, number>
): Record<string, number> {
    const keys = Object.keys(weights).sort();
    const sum = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0);
    const out: Record<string, number> = {};
    if (sum === 0 || total <= 0) {
        for (const k of keys) out[k] = 0;
        return out;
    }
    const exact = keys.map((k) => (total * Math.max(0, weights[k])) / sum);
    keys.forEach((k, i) => (out[k] = Math.floor(exact[i])));
    let left = total - keys.reduce((s, k) => s + out[k], 0);
    const order = keys
        .map((k, i) => ({ k, r: exact[i] - Math.floor(exact[i]) }))
        .filter(({ k }) => weights[k] > 0)
        .sort((a, b) => b.r - a.r || (a.k < b.k ? -1 : 1));
    for (let i = 0; left > 0 && order.length > 0; i++, left--) {
        out[order[i % order.length].k]++;
    }
    return out;
}

/** `quota` spread over plans by `weights`, never past a plan's `supply`:
 *  what a short plan cannot take goes to the others, in weight. */
export function spreadOverPlans(
    quota: number,
    supply: Record<string, number>,
    weights: Record<string, number>
): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of Object.keys(supply)) out[p] = 0;
    let open = Object.keys(supply).filter(
        (p) => supply[p] > 0 && (weights[p] ?? 0) > 0
    );
    let left = quota;
    while (left > 0 && open.length > 0) {
        const share = apportion(
            left,
            Object.fromEntries(open.map((p) => [p, weights[p]]))
        );
        let placed = 0;
        for (const p of open) {
            const take = Math.min(share[p], supply[p] - out[p]);
            out[p] += take;
            placed += take;
        }
        left -= placed;
        open = open.filter((p) => out[p] < supply[p]);
        if (placed === 0) break;
    }
    return out;
}

// ── Selection ────────────────────────────────────────────────────────────────

/** The first of `kinds` one of `position`'s candidates is of, or `null`: the
 *  hole kind a hole round counts the position under. */
export function holeKindOfPosition(
    position: Pick<SyntheticPosition, "candidates">,
    kinds: readonly string[]
): string | null {
    const offered = new Set(
        position.candidates.map((c) => moveKindOfKey(c.key))
    );
    return kinds.find((k) => offered.has(k)) ?? null;
}

/** A hole round's strata: every kind weighs the same. */
export function holeKindWeights(
    kinds: readonly string[]
): Record<string, number> {
    return Object.fromEntries(kinds.map((k) => [k, 1]));
}

/** A chosen position with what the model is shown (the render phase). */
export type SampledRow = {
    position: SyntheticPosition;
    judge: {
        board: string;
        candidates: { label: string; verdictIndexes: number[] }[];
        /** The Decision Classes the candidates span. */
        offeredClasses: string[];
    };
};

/** A deterministic stream in [0, 1) (mulberry32). */
export function seededStream(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function shuffled<T>(items: readonly T[], next: () => number): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** `rows` reordered so the decks take turns — first each deck's first row,
 *  then each deck's second, … (decks in order of first appearance, rows
 *  within a deck in their given order) — so a quota smaller than the supply
 *  still reaches every deck. */
export function byDeckInTurn<
    R extends { position: Pick<SyntheticPosition, "deck"> },
>(rows: readonly R[]): R[] {
    const decks = new Map<string, R[]>();
    for (const r of rows) {
        decks.set(r.position.deck, [...(decks.get(r.position.deck) ?? []), r]);
    }
    const out: R[] = [];
    for (let i = 0; out.length < rows.length; i++) {
        for (const list of decks.values())
            if (i < list.length) out.push(list[i]);
    }
    return out;
}

/** Throws when any row's game is on the exam side of the split. */
export function assertNoExamSide(
    rows: readonly { position: Pick<SyntheticPosition, "gameId"> }[]
): void {
    const exam = rows.filter(
        (r) => playbookSideOfGame(r.position.gameId) === "exam"
    );
    if (exam.length > 0) {
        throw new Error(
            `${exam.length} position(s) come from exam-side games (first: ${exam[0].position.gameId}) — no exam-side position is ever judged (ADR 0187 Decision 8)`
        );
    }
}

export type SelectionPlan<R> = {
    /** Positions planned per stratum (a class, or a hole kind), then per
     *  plan. */
    byClass: Record<string, Record<string, number>>;
    /** What the sample holds per stratum class and plan (after the per-game
     *  cap). */
    supply: Record<string, Record<string, number>>;
    selected: R[];
};

/**
 * Choose the positions to judge: `total` apportioned over the admitted
 * classes by weight (a class short of positions passing the rest of its
 * quota to the others), each class's quota spread over plans, positions drawn
 * at random (seeded) with at most `perGameCap` of one class from one game —
 * two decisions of a game are near-copies — and the decks of a plan taking
 * turns, so every deck that supplied a position is drawn from.
 */
export function selectPositions<R extends { position: SyntheticPosition }>(
    rows: readonly R[],
    options: {
        total: number;
        weights: Record<string, number>;
        planWeights?: Record<string, number>;
        perGameCap: number;
        seed: number;
        /** The stratum a position is counted under (default: its
         *  `stratumClass`); `null` leaves it out. */
        stratumOf?: (position: SyntheticPosition) => string | null;
    }
): SelectionPlan<R> {
    assertNoExamSide(rows);
    const stratumOf =
        options.stratumOf ?? ((p: SyntheticPosition) => p.stratumClass);
    const next = seededStream(options.seed);
    const pools = new Map<string, Map<string, R[]>>();
    const perGame = new Map<string, number>();
    for (const row of shuffled(rows, next)) {
        const cls = stratumOf(row.position);
        if (cls === null || !(cls in options.weights)) continue;
        const gameKey = `${row.position.gameId}|${cls}`;
        const used = perGame.get(gameKey) ?? 0;
        if (used >= options.perGameCap) continue;
        perGame.set(gameKey, used + 1);
        const byPlan = pools.get(cls) ?? new Map<string, R[]>();
        const list = byPlan.get(row.position.plan) ?? [];
        list.push(row);
        byPlan.set(row.position.plan, list);
        pools.set(cls, byPlan);
    }
    // A class short of positions passes the rest of its quota to the others,
    // in weight — the same rule as plans within a class.
    const classSupply = Object.fromEntries(
        Object.keys(options.weights).map((cls) => [
            cls,
            [...(pools.get(cls)?.values() ?? [])].reduce(
                (s, l) => s + l.length,
                0
            ),
        ])
    );
    const quotas = spreadOverPlans(options.total, classSupply, options.weights);
    const byClass: SelectionPlan<R>["byClass"] = {};
    const supply: SelectionPlan<R>["supply"] = {};
    const selected: R[] = [];
    for (const cls of Object.keys(quotas).sort()) {
        const byPlan = pools.get(cls) ?? new Map<string, R[]>();
        const planSupply = Object.fromEntries(
            [...byPlan].map(([p, l]) => [p, l.length])
        );
        supply[cls] = planSupply;
        const planWeights = Object.fromEntries(
            Object.keys(planSupply).map((p) => [
                p,
                options.planWeights?.[p] ?? 1,
            ])
        );
        const split = spreadOverPlans(quotas[cls], planSupply, planWeights);
        byClass[cls] = split;
        for (const [plan, n] of Object.entries(split)) {
            selected.push(...byDeckInTurn(byPlan.get(plan) ?? []).slice(0, n));
        }
    }
    return { byClass, supply, selected };
}

// ── Guidance ─────────────────────────────────────────────────────────────────

/** A guidance file split into its header fields and its body. */
export function parseGuidanceFile(text: string): {
    header: Record<string, string>;
    body: string;
} {
    const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
    if (!m) return { header: {}, body: text };
    const header: Record<string, string> = {};
    for (const line of m[1].split("\n")) {
        const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
        if (!kv) continue;
        header[kv[1]] = kv[2].replace(/\s+#.*$/, "").replace(/^"|"$/g, "");
    }
    return { header, body: m[2] };
}

/** The approved texts, by Decision Class and by plan. Only
 *  `status: approved` is read; the model reads the body, never the header. */
export type ApprovedGuidance = {
    guidelines: Map<string, GuidanceText>;
    primers: Map<string, GuidanceText>;
};

/** The approved Guidelines and Primers among `files` (paths relative to the
 *  Playbook checkout: `guidelines/<class>.md`, `primers/<plan>.md`). */
export function approvedGuidance(
    files: readonly { path: string; text: string }[]
): ApprovedGuidance {
    const out: ApprovedGuidance = { guidelines: new Map(), primers: new Map() };
    for (const f of files) {
        const { header, body } = parseGuidanceFile(f.text);
        if (header.status !== "approved") continue;
        if (f.path.startsWith("guidelines/") && header.decisionClass) {
            out.guidelines.set(header.decisionClass, {
                name: `guidelines/${header.decisionClass}`,
                text: body,
            });
        } else if (f.path.startsWith("primers/") && header.archetype) {
            out.primers.set(header.archetype, {
                name: `primers/${header.archetype}`,
                text: body,
            });
        }
    }
    return out;
}

/** What one position's model reads: the approved Guideline of every class
 *  its candidates span (the class of the answer is not known before it is
 *  given), then the Primer — the text the run's guidance map names for the
 *  position (an opening-hand round: the deck's own Deck Primer, issue
 *  #12023), else the approved Primer of the deciding deck's plan. */
export function textsFor(
    row: SampledRow,
    guidance: ApprovedGuidance,
    map?: GuidanceMap
): GuidanceText[] {
    const out: GuidanceText[] = [];
    for (const cls of [...row.judge.offeredClasses].sort()) {
        const g = guidance.guidelines.get(cls);
        if (g) out.push(g);
    }
    const p =
        map?.byVerdict.get(row.position.positionId) ??
        guidance.primers.get(row.position.plan);
    if (p) out.push(p);
    return out;
}

/** Throws unless `map` names a text for every row — a hand of an
 *  opening-hand round that read no Deck Primer would be judged blind. */
export function assertMapCovers(
    rows: readonly SampledRow[],
    map: GuidanceMap
): void {
    const missing = rows.filter(
        (r) => !map.byVerdict.has(r.position.positionId)
    );
    if (missing.length > 0) {
        throw new Error(
            `the guidance map ${map.name} names no text for ${missing.length} position(s) (first: ${missing[0].position.positionId})`
        );
    }
}

// ── Cost ─────────────────────────────────────────────────────────────────────

/** List price of one Opus answer at effort high with guidance read, as
 *  measured: $20.68 over the 678 answers of issue #11343's kept runs
 *  (`docs/research/first-play-guidelines.md`). */
export const MEASURED_COST_PER_ANSWER_USD = 20.68 / 678;

export function estimateSpendUsd(
    answers: number,
    perAnswer = MEASURED_COST_PER_ANSWER_USD
): number {
    return answers * perAnswer;
}

// ── The model ────────────────────────────────────────────────────────────────

/** One judged position, as the lower phase reads it. */
export type JudgedRow = {
    position: SyntheticPosition;
    answer: SyntheticAnswer;
    /** The shown candidate's label the model picked (for the owner's read). */
    move: string | null;
    error?: string;
    usage?: JudgeUsage;
};

export async function pool<T>(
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

/** Ask `model` one row once, reading `texts`: the answer mapped to the
 *  Verdict candidates the picked shown candidate stands for, or the error. */
export async function judgeRow(
    row: SampledRow,
    texts: readonly GuidanceText[],
    model: JudgeModel,
    options: { model: string; effort: string; promptVersion: string }
): Promise<JudgedRow> {
    const shownPosition: JudgePosition = {
        verdictId: row.position.positionId,
        decisionClass: row.position.stratumClass,
        indifferent: false,
        board: row.judge.board,
        candidates: row.judge.candidates.map((c) => ({
            ...c,
            agrees: false,
        })),
    };
    const base = {
        model: options.model,
        effort: options.effort,
        promptVersion: options.promptVersion,
        textsRead: texts.map((t) => ({
            name: t.name,
            sha256: sha256(t.text),
        })),
    };
    try {
        const reply = await model({
            model: options.model,
            effort: options.effort,
            system: systemPromptFor(texts),
            prompt: judgePromptOf(shownPosition),
            schema: JUDGE_ANSWER_SCHEMA,
        });
        const shown = row.judge.candidates[reply.candidate - 1];
        return {
            position: row.position,
            answer: {
                ...base,
                reasoning: reply.reasoning,
                factors: reply.factors,
                verdictIndexes: shown ? shown.verdictIndexes : [],
            },
            move: shown?.label ?? null,
            usage: reply.usage,
            ...(shown
                ? {}
                : {
                      error: `candidate ${reply.candidate} is not on the ${row.judge.candidates.length}-candidate list`,
                  }),
        };
    } catch (error) {
        return {
            position: row.position,
            answer: {
                ...base,
                reasoning: "",
                factors: [],
                verdictIndexes: [],
            },
            move: null,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

/** Ask `model` every row once, each with its own texts. Refuses the whole
 *  batch, before any question, when a row comes from an exam-side game. */
export async function judgeRows(
    rows: readonly SampledRow[],
    model: JudgeModel,
    options: {
        model: string;
        effort: string;
        promptVersion: string;
        guidance: ApprovedGuidance;
        /** Per position, the text it reads in place of its plan's Primer. */
        guidanceMap?: GuidanceMap;
        concurrency: number;
        onAnswer?: (row: JudgedRow, done: number, total: number) => void;
    }
): Promise<JudgedRow[]> {
    assertNoExamSide(rows);
    let done = 0;
    const jobs = rows.map((row) => async (): Promise<JudgedRow> => {
        const texts = textsFor(row, options.guidance, options.guidanceMap);
        const judged = await judgeRow(row, texts, model, options);
        options.onAnswer?.(judged, ++done, rows.length);
        return judged;
    });
    return pool(jobs, options.concurrency);
}

// ── Games ────────────────────────────────────────────────────────────────────

/** One game of the plan, decks seated. */
export type PlannedGame = {
    pool: string;
    deckA: SeatedDeck;
    deckB: SeatedDeck;
    seed: number;
    iterations: number;
};

/** `games` games: every unordered pair of distinct decks within a pool,
 *  shuffled (seeded), seats ordered by a coin of the same stream; past the
 *  last pair the list starts over with fresh seeds. */
export function planGames(
    decks: readonly SeatedDeck[],
    options: { games: number; seed: number; iterations: number }
): PlannedGame[] {
    const byPool = new Map<string, SeatedDeck[]>();
    for (const d of decks) {
        byPool.set(d.pool, [...(byPool.get(d.pool) ?? []), d]);
    }
    const pairs: [SeatedDeck, SeatedDeck][] = [];
    for (const list of [...byPool.values()]) {
        const sorted = [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
        for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) {
                pairs.push([sorted[i], sorted[j]]);
            }
        }
    }
    pairs.sort(([a, b], [c, d]) =>
        `${a.id}|${b.id}` < `${c.id}|${d.id}` ? -1 : 1
    );
    const next = seededStream(options.seed);
    const out: PlannedGame[] = [];
    if (pairs.length === 0) return out;
    let round: [SeatedDeck, SeatedDeck][] = [];
    while (out.length < options.games) {
        if (round.length === 0) round = shuffled(pairs, next);
        const [x, y] = round.shift() as [SeatedDeck, SeatedDeck];
        const flip = next() < 0.5;
        out.push({
            pool: x.pool,
            deckA: flip ? y : x,
            deckB: flip ? x : y,
            seed: options.seed + out.length,
            iterations: options.iterations,
        });
    }
    return out;
}

/** A vertical round's games (issue #12192): `focus` seated in every game,
 *  against every deck of its own pool in turn — itself included, the mirror —
 *  each pass over the field shuffled (seeded), seats ordered by a coin of the
 *  same stream; past the last opponent the field starts over with fresh
 *  seeds. The list for `games` is a prefix of the list for any larger
 *  `games`, so a run asked for more games resumes the one it extends. */
export function planFocusedGames(
    focus: SeatedDeck,
    decks: readonly SeatedDeck[],
    options: { games: number; seed: number; iterations: number }
): PlannedGame[] {
    const field = decks
        .filter((d) => d.pool === focus.pool)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    const next = seededStream(options.seed);
    const out: PlannedGame[] = [];
    let round: SeatedDeck[] = [];
    while (out.length < options.games) {
        if (round.length === 0) round = shuffled(field, next);
        const opponent = round.shift() as SeatedDeck;
        const flip = next() < 0.5;
        out.push({
            pool: focus.pool,
            deckA: flip ? opponent : focus,
            deckB: flip ? focus : opponent,
            seed: options.seed + out.length,
            iterations: options.iterations,
        });
    }
    return out;
}

/** A field round's games (issue #13712): every deck takes the focus seat in
 *  turn, against a deck of its own pool, itself included. Each pass over the
 *  decks is shuffled (seeded), so a round stopped early still covers the field
 *  evenly; each deck walks its own field without repeating an opponent until
 *  it has met them all. The list for `games` is a prefix of the list for any
 *  larger `games`. */
export function planFieldGames(
    decks: readonly SeatedDeck[],
    options: { games: number; seed: number; iterations: number }
): { focus: string; game: PlannedGame }[] {
    const sorted = [...decks].sort((a, b) => (a.id < b.id ? -1 : 1));
    const next = seededStream(options.seed);
    const fields = new Map<string, SeatedDeck[]>();
    const out: { focus: string; game: PlannedGame }[] = [];
    if (sorted.length === 0) return out;
    let round: SeatedDeck[] = [];
    while (out.length < options.games) {
        if (round.length === 0) round = shuffled(sorted, next);
        const focus = round.shift() as SeatedDeck;
        let field = fields.get(focus.id) ?? [];
        if (field.length === 0) {
            field = shuffled(
                sorted.filter((d) => d.pool === focus.pool),
                next
            );
        }
        const opponent = field.shift() as SeatedDeck;
        fields.set(focus.id, field);
        const flip = next() < 0.5;
        out.push({
            focus: focus.id,
            game: {
                pool: focus.pool,
                deckA: flip ? opponent : focus,
                deckB: flip ? focus : opponent,
                seed: options.seed + out.length,
                iterations: options.iterations,
            },
        });
    }
    return out;
}

// ── Report ───────────────────────────────────────────────────────────────────

/** What the lower phase writes beside the entries. */
export type LowerSummary = {
    judged: number;
    entries: {
        id: string;
        positionId: string;
        decisionClass: string;
        gameSource: string;
        pool: string;
        plan: string;
        botAgrees: boolean;
        /** The hole kind the entry came in through (ADR 0187 Amendment IV). */
        holeKind?: string;
    }[];
    refusals: { verdictId: string; refused: string; positionId: string }[];
};

function tally<T>(items: readonly T[], key: (t: T) => string) {
    const out = new Map<string, number>();
    for (const t of items) out.set(key(t), (out.get(key(t)) ?? 0) + 1);
    return [...out].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The run's counts: entries per Decision Class, plan, pool and source kind,
 *  the refusals by reason, the Bot's agreement with the model, and usage. */
export function formatSyntheticReport(input: {
    games: { written: number; played: number; decided: number; exam: number };
    sampled: number;
    selected: number;
    judged: readonly JudgedRow[];
    summary: LowerSummary;
}): string {
    const { summary, judged } = input;
    const spend = judged.reduce((s, r) => s + (r.usage?.costUsd ?? 0), 0);
    const failed = judged.filter((r) => r.error !== undefined).length;
    const lines: string[] = [];
    lines.push(
        `games      : ${input.games.written} written, ${input.games.exam} on the exam side (never played), ${input.games.played} played, ${input.games.decided} decided`
    );
    lines.push(
        `positions  : ${input.sampled} sampled, ${input.selected} judged (${failed} without a usable answer)`
    );
    lines.push(
        `entries    : ${summary.entries.length} (${summary.refusals.length} refused)`
    );
    lines.push(
        `usage      : $${spend.toFixed(2)} list-price equivalent (subscription usage through the claude CLI, not billed)`
    );
    const block = (title: string, rows: [string, number][]) => {
        lines.push("", title);
        for (const [k, n] of rows) lines.push(`  ${k.padEnd(24)} ${n}`);
    };
    block(
        "entries per Decision Class",
        tally(summary.entries, (e) => e.decisionClass)
    );
    if (summary.entries.some((e) => e.holeKind)) {
        block(
            "entries per hole kind (admitted by kind, ADR 0187 Amendment IV)",
            tally(
                summary.entries.filter((e) => e.holeKind),
                (e) => e.holeKind as string
            )
        );
    }
    block(
        "entries per Archetype (plan)",
        tally(summary.entries, (e) => e.plan)
    );
    block(
        "entries per pool",
        tally(summary.entries, (e) => e.pool)
    );
    block(
        "entries per source kind",
        tally(summary.entries, (e) => `synthetic / ${e.gameSource}`)
    );
    block(
        "refused, by reason",
        tally(summary.refusals, (r) =>
            r.refused.startsWith("Decision Class")
                ? r.refused
                : r.refused.slice(0, 60)
        )
    );
    lines.push("", "the Bot's own move agrees with the model, per class");
    for (const [cls] of tally(summary.entries, (e) => e.decisionClass)) {
        const rows = summary.entries.filter((e) => e.decisionClass === cls);
        const agree = rows.filter((e) => e.botAgrees).length;
        lines.push(
            `  ${cls.padEnd(24)} ${agree}/${rows.length} (${((100 * agree) / rows.length).toFixed(1)}%)`
        );
    }
    lines.push("", "the Bot's own move agrees with the model, per plan");
    for (const [plan] of tally(summary.entries, (e) => e.plan)) {
        const rows = summary.entries.filter((e) => e.plan === plan);
        const agree = rows.filter((e) => e.botAgrees).length;
        lines.push(
            `  ${plan.padEnd(24)} ${agree}/${rows.length} (${((100 * agree) / rows.length).toFixed(1)}%)`
        );
    }
    return lines.join("\n");
}

/** A position of the owner's sample, with the stratum it was drawn from. */
export type OwnerSampleRow<R> = { row: R; stratum: string };

/** "<the Bot's Decision Class> → <the verb of the model's move>": the shape
 *  of one disagreement, e.g. `activate → pass`. */
export function disagreementShape(
    position: Pick<SyntheticPosition, "stratumClass" | "candidates">,
    modelIndexes: readonly number[]
): string {
    const move = position.candidates[modelIndexes[0]]?.description ?? "?";
    return `${position.stratumClass} → ${move.split(" ", 1)[0]}`;
}

/** How many agreements a sample of `n` carries: a spot check that the model
 *  does not err when it agrees with the Bot, never padding — 4 of 30, at
 *  least 1, at most 5. */
export function ownerSampleAgreements(n: number): number {
    return Math.min(5, Math.max(1, Math.round(n / 8)));
}

/** `rows` grouped by `keyOf`, each group shuffled, then dealt one per group
 *  in turn, the largest group first: no single group can fill a short take. */
export function dealtAcross<R>(
    rows: readonly R[],
    keyOf: (r: R) => string,
    next: () => number
): R[] {
    const groups = new Map<string, R[]>();
    for (const r of rows) {
        const k = keyOf(r);
        const g = groups.get(k);
        if (g) g.push(r);
        else groups.set(k, [r]);
    }
    const ordered = [...groups]
        .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
        .map(([, g]) => shuffled(g, next));
    const out: R[] = [];
    for (let i = 0; out.length < rows.length; i++) {
        for (const g of ordered) if (i < g.length) out.push(g[i]);
    }
    return out;
}

/**
 * The owner's reading sample: disagreements with the Bot, which are what the
 * owner's ruling teaches, and a handful of agreements. Of `n`, all but
 * {@link ownerSampleAgreements} are disagreements — half from the most
 * frequent shape (who is right there, the Bot or the model?), the rest dealt
 * across the other shapes; a part short of positions leaves its share to the
 * other. Agreements never stand in for missing disagreements: a batch with
 * few disagreements gives a shorter sample (an unfilled agreement slot does
 * go to a disagreement). Seeded.
 */
export function stratifiedOwnerSample<
    R extends {
        position: Pick<
            SyntheticPosition,
            "stratumClass" | "candidates" | "botPickIndex"
        >;
        judged: { answer: Pick<SyntheticAnswer, "verdictIndexes"> };
    },
>(rows: readonly R[], n: number, seed: number): OwnerSampleRow<R>[] {
    const next = seededStream(seed);
    const agrees = (r: R) =>
        r.judged.answer.verdictIndexes.includes(r.position.botPickIndex);
    const shapeOf = (r: R) =>
        disagreementShape(r.position, r.judged.answer.verdictIndexes);
    const counts = new Map<string, number>();
    for (const r of rows) {
        if (!agrees(r))
            counts.set(shapeOf(r), (counts.get(shapeOf(r)) ?? 0) + 1);
    }
    const top = [...counts].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
    )[0]?.[0];
    const topRows = shuffled(
        rows.filter((r) => !agrees(r) && shapeOf(r) === top),
        next
    );
    const otherRows = dealtAcross(
        rows.filter((r) => !agrees(r) && shapeOf(r) !== top),
        shapeOf,
        next
    );
    const agreeRows = shuffled(rows.filter(agrees), next);
    // An agreement slot no agreement fills goes to a disagreement; the
    // reverse never happens.
    const agreements = Math.min(ownerSampleAgreements(n), n, agreeRows.length);
    const disagreements = n - agreements;
    const half = Math.ceil(disagreements / 2);
    const fromTop = Math.min(
        topRows.length,
        Math.max(half, disagreements - otherRows.length)
    );
    const fromOther = Math.min(otherRows.length, disagreements - fromTop);
    return [
        ...topRows.slice(0, fromTop).map((row) => ({
            row,
            stratum: `disagreement ${top}`,
        })),
        ...otherRows
            .slice(0, fromOther)
            .map((row) => ({ row, stratum: "other disagreement" })),
        ...agreeRows
            .slice(0, agreements)
            .map((row) => ({ row, stratum: "agreement with the Bot" })),
    ];
}

/**
 * A hole round's reading sample (ADR 0187 Amendment IV): the owner's hand
 * review stands in for the Judge gate there, so every kind the round aimed at
 * is read — `n` split evenly over `kinds`, each share drawn as
 * {@link stratifiedOwnerSample} draws a whole batch's. A kind short of
 * positions gives a shorter share; its stratum names the kind.
 */
export function holeOwnerSample<
    R extends {
        position: Pick<
            SyntheticPosition,
            "stratumClass" | "candidates" | "botPickIndex"
        >;
        judged: { answer: Pick<SyntheticAnswer, "verdictIndexes"> };
    },
>(
    rows: readonly R[],
    kinds: readonly string[],
    n: number,
    seed: number
): OwnerSampleRow<R>[] {
    const share = Math.ceil(n / Math.max(1, kinds.length));
    return kinds.flatMap((kind) =>
        stratifiedOwnerSample(
            rows.filter((r) => holeKindOfPosition(r.position, kinds) === kind),
            share,
            seed
        ).map(({ row, stratum }) => ({ row, stratum: `${kind}: ${stratum}` }))
    );
}

/** `n` entries, seeded, as a page the owner reads: board, candidates, the
 *  model's move, its reasoning and Factors. PRIVATE — it holds entries, so
 *  it is written outside the checkout and never crosses back. */
export function ownerSample(
    rows: readonly (SampledRow & {
        judged: JudgedRow;
        decisionClass: string;
    })[],
    n: number,
    seed: number,
    /** A hole round's kinds: every kind is read ({@link holeOwnerSample}). */
    holeKinds: readonly string[] = []
): string {
    const picked =
        holeKinds.length > 0
            ? holeOwnerSample(rows, holeKinds, n, seed)
            : stratifiedOwnerSample(rows, n, seed);
    const out: string[] = [
        `# ${picked.length} Synthetic Verdicts to read`,
        "",
        "Upload this file to the Playbook review on /admin/verdicts to read each position on the board and rule on it; the file it hands back holds your rulings. Private: never committed.",
        "",
    ];
    picked.forEach(({ row: r, stratum }, i) => {
        out.push(
            `## ${i + 1}. ${stratum} — ${r.position.plan} (${r.position.deck} vs ${r.position.opponentDeck}) — ${r.position.positionId}`,
            "",
            "```",
            r.judge.board,
            "```",
            "",
            ...r.judge.candidates.map(
                (c, k) =>
                    `${k + 1}. ${c.label}${c.verdictIndexes.some((x) => r.judged.answer.verdictIndexes.includes(x)) ? "  ← model" : ""}${c.verdictIndexes.includes(r.position.botPickIndex) ? "  ← Bot" : ""}`
            ),
            "",
            `**Reasoning.** ${r.judged.answer.reasoning}`,
            "",
            `**Factors.** ${r.judged.answer.factors.join("; ")}`,
            "",
            `Texts read: ${r.judged.answer.textsRead.map((t) => t.name).join(", ") || "none"}`,
            "",
            reviewPositionBlock({
                positionId: r.position.positionId,
                decisionClass: r.decisionClass,
                pool: r.position.pool,
                deck: r.position.deck,
                plan: r.position.plan,
                opponentDeck: r.position.opponentDeck,
                spec: r.position.spec,
                seat: "me",
                candidates: r.judge.candidates,
                model: {
                    verdictIndexes: r.judged.answer.verdictIndexes,
                    reasoning: r.judged.answer.reasoning,
                    factors: r.judged.answer.factors,
                    textsRead: r.judged.answer.textsRead.map((t) => t.name),
                },
                botPickIndex: r.position.botPickIndex,
            }),
            ""
        );
    });
    return out.join("\n");
}

/** The two deck ids a Bot-against-Bot game id names
 *  (`bvb:<pool>:<deckA>:<deckB>:<seed>:<iterations>`). */
export function decksOfGameId(gameId: string): [string, string] | null {
    const parts = gameId.split(":");
    return parts.length === 6 && parts[0] === "bvb"
        ? [parts[2], parts[3]]
        : null;
}

/** Decided games per deck id, from the written games. */
export function decidedByDeck(
    games: readonly { gameId: string; decided: boolean }[]
): Map<string, number> {
    const out = new Map<string, number>();
    for (const g of games) {
        if (!g.decided) continue;
        for (const id of decksOfGameId(g.gameId) ?? []) {
            out.set(id, (out.get(id) ?? 0) + 1);
        }
    }
    return out;
}

/**
 * Games that bring every deck up to `minDecided` decided games: a deck short
 * of it gets `ceil(shortfall / decidedRate)` games (a share of games ends
 * undecided), against the pool-mate most short itself — one game serves two
 * short decks where it can — else a pool-mate drawn at random. Seeds are
 * drawn until the game id is new and on the Playbook side: an exam-side game
 * would never be played. Seat order by coin. Deterministic in `seed`.
 */
export function planTopUp(
    decks: readonly SeatedDeck[],
    decided: ReadonlyMap<string, number>,
    options: {
        minDecided: number;
        decidedRate: number;
        seed: number;
        iterations: number;
        takenIds: ReadonlySet<string>;
    }
): PlannedGame[] {
    const rate = Math.min(1, Math.max(0.25, options.decidedRate));
    const need = new Map<string, number>();
    for (const d of decks) {
        const short = options.minDecided - (decided.get(d.id) ?? 0);
        if (short > 0) need.set(d.id, Math.ceil(short / rate));
    }
    const next = seededStream(options.seed);
    const taken = new Set(options.takenIds);
    const byId = new Map(decks.map((d) => [d.id, d]));
    const out: PlannedGame[] = [];
    const mostShort = (ids: string[]): string | undefined =>
        ids
            .filter((id) => (need.get(id) ?? 0) > 0)
            .sort(
                (a, b) =>
                    (need.get(b) ?? 0) - (need.get(a) ?? 0) || (a < b ? -1 : 1)
            )[0];
    for (;;) {
        const x = mostShort([...need.keys()]);
        if (x === undefined) break;
        const deck = byId.get(x) as SeatedDeck;
        const mates = decks
            .filter((d) => d.pool === deck.pool && d.id !== x)
            .map((d) => d.id);
        if (mates.length === 0) {
            need.delete(x);
            continue;
        }
        const y = mostShort(mates) ?? mates[Math.floor(next() * mates.length)];
        const flip = next() < 0.5;
        const [a, b] = flip
            ? [byId.get(y) as SeatedDeck, deck]
            : [deck, byId.get(y) as SeatedDeck];
        let game: PlannedGame;
        do {
            game = {
                pool: deck.pool,
                deckA: a,
                deckB: b,
                seed: 1 + Math.floor(next() * 2 ** 31),
                iterations: options.iterations,
            };
        } while (
            taken.has(syntheticGameIdOf(game)) ||
            playbookSideOfGame(syntheticGameIdOf(game)) !== "playbook"
        );
        taken.add(syntheticGameIdOf(game));
        out.push(game);
        for (const id of [x, y]) {
            const n = need.get(id) ?? 0;
            if (n > 0) need.set(id, n - 1);
        }
    }
    return out;
}

// ── Supply per move kind (issue #12173) ─────────────────────────────────────

/** A written game as the kind census reads it. A game written before the
 *  census existed (or killed at its time limit) carries no `byKind`. */
export type KindCensusGame = {
    gameId: string;
    decided: boolean;
    byKind?: Record<string, SyntheticKindTally>;
};

/** One move kind over a whole sample. */
export type KindCensusRow = {
    /** Games that asked the kind at least once. */
    games: number;
    decisions: number;
    /** Positions KEPT: those of decided games, the supply `plan` draws on. */
    positions: number;
    skipped: Record<string, number>;
    blockers: Record<string, number>;
};

function addInto(into: Record<string, number>, from: Record<string, number>) {
    for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n;
}

/** Every move kind the sample's games asked, summed over the games. */
export function kindCensus(
    games: readonly KindCensusGame[]
): Map<string, KindCensusRow> {
    const out = new Map<string, KindCensusRow>();
    for (const g of games) {
        for (const [kind, t] of Object.entries(g.byKind ?? {})) {
            const row = out.get(kind) ?? {
                games: 0,
                decisions: 0,
                positions: 0,
                skipped: {},
                blockers: {},
            };
            row.games++;
            row.decisions += t.decisions;
            if (g.decided) row.positions += t.positions;
            addInto(row.skipped, t.skipped as Record<string, number>);
            addInto(row.blockers, t.blockers ?? {});
            out.set(kind, row);
        }
    }
    return out;
}

const byCountDesc = (r: Record<string, number>): string =>
    Object.entries(r)
        .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
        .map(([k, n]) => `${k} ${n}`)
        .join(", ") || "—";

/** The census as the sample prints it: one line per kind (the `kinds` asked
 *  for first, a kind no game asked included), its refusals by kind and, for
 *  `stack-not-lowerable`, by blocking field. `games` = games with a census:
 *  one written before it existed counts in `without`. */
export function formatKindCensus(
    games: readonly KindCensusGame[],
    kinds: readonly string[] = []
): string[] {
    const census = kindCensus(games);
    const without = games.filter((g) => !g.byKind).length;
    const order = [
        ...kinds,
        ...[...census.keys()].filter((k) => !kinds.includes(k)).sort(),
    ];
    const lines = [
        `decisions per move kind (the kind the Bot played), over ${games.length - without} games${without > 0 ? ` (${without} written without a census)` : ""}:`,
        `  ${"kind".padEnd(22)} ${"games".padStart(5)} ${"decisions".padStart(9)} ${"kept".padStart(6)}   refused`,
    ];
    for (const kind of order) {
        const row = census.get(kind);
        if (!row) {
            lines.push(
                `  ${kind.padEnd(22)} ${"0".padStart(5)} ${"0".padStart(9)} ${"0".padStart(6)}   no game asked it`
            );
            continue;
        }
        const blockers =
            Object.keys(row.blockers).length > 0
                ? ` [stack blocked by: ${byCountDesc(row.blockers)}]`
                : "";
        lines.push(
            `  ${kind.padEnd(22)} ${String(row.games).padStart(5)} ${String(row.decisions).padStart(9)} ${String(row.positions).padStart(6)}   ${byCountDesc(row.skipped)}${blockers}`
        );
    }
    return lines;
}

// ── Undecided games by cause (issue #13552) ────────────────────────────────

/** A written game as the undecided census reads it. `error` is the message a
 *  `search-error` / `resolution-error` game ended on; a game written before
 *  issue #13552 has none. */
export type UndecidedCensusGame = {
    side: string;
    decided: boolean;
    reason: string;
    error?: string;
};

/** The played games (exam side excluded) that ended undecided, by reason —
 *  and an error reason by message, so a round names each distinct Bot or
 *  engine defect it hit instead of a bare count. */
export function formatUndecidedCensus(
    games: readonly UndecidedCensusGame[]
): string[] {
    const played = games.filter((g) => g.side !== "exam");
    const undecided = played.filter((g) => !g.decided);
    const share =
        played.length > 0 ? (100 * undecided.length) / played.length : 0;
    const byReason = new Map<string, Record<string, number>>();
    for (const g of undecided) {
        const messages = byReason.get(g.reason) ?? {};
        if (g.reason.endsWith("-error")) {
            const m = g.error ?? "(no message)";
            messages[m] = (messages[m] ?? 0) + 1;
        }
        byReason.set(g.reason, messages);
    }
    const count = (reason: string) =>
        undecided.filter((g) => g.reason === reason).length;
    return [
        `undecided: ${undecided.length} of ${played.length} played games (${share.toFixed(1)}%)`,
        ...[...byReason.entries()]
            .sort(([a], [b]) => count(b) - count(a) || (a < b ? -1 : 1))
            .map(([reason, messages]) =>
                Object.keys(messages).length > 0
                    ? `  ${reason} ${count(reason)}: ${byCountDesc(messages)}`
                    : `  ${reason} ${count(reason)}`
            ),
    ];
}

/** The deck ids of the games that asked `kind` at least once, decided or
 *  not: the decks a `sample --kind` round plays more of. */
export function decksAskingKind(
    games: readonly KindCensusGame[],
    kind: string
): Set<string> {
    const out = new Set<string>();
    for (const g of games) {
        if ((g.byKind?.[kind]?.decisions ?? 0) === 0) continue;
        for (const id of decksOfGameId(g.gameId) ?? []) out.add(id);
    }
    return out;
}

/**
 * A `sample --kind` round: `perDeck` more games for every deck in `askers`,
 * paired with each other first (`planTopUp`'s most-short pool-mate), so a
 * game between two decks that ask a kind is the commonest. Fresh Playbook-
 * side seeds, deterministic in `seed`.
 */
export function planKindTopUp(
    decks: readonly SeatedDeck[],
    askers: ReadonlySet<string>,
    options: {
        perDeck: number;
        seed: number;
        iterations: number;
        takenIds: ReadonlySet<string>;
    }
): PlannedGame[] {
    const owed = new Map(
        decks.map((d) => [d.id, askers.has(d.id) ? 0 : options.perDeck])
    );
    return planTopUp(decks, owed, {
        minDecided: options.perDeck,
        decidedRate: 1,
        seed: options.seed,
        iterations: options.iterations,
        takenIds: options.takenIds,
    });
}

// ── A game's limit in CPU time (issue #13552) ───────────────────────────────

/** The CPU time `ps -o time=` prints for a process, in milliseconds: macOS
 *  `MMM:SS.ss` (minutes past sixty), Linux `[[DD-]HH:]MM:SS`. Null when the
 *  text is no time — the process has already exited. A game's limit is read
 *  in CPU time, so a host asleep or shared with other work does not turn a
 *  game that is still progressing into a timeout. */
export function psCpuTimeMs(text: string): number | null {
    const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim());
    if (!m) return null;
    const [, days, hours, minutes, seconds] = m;
    const s =
        Number(days ?? 0) * 86_400 +
        Number(hours ?? 0) * 3_600 +
        Number(minutes) * 60 +
        Number(seconds);
    return Math.round(s * 1000);
}
