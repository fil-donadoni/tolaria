// The moderation of a designated player's decision (ADR 0187 Amendment II,
// issue #11718): an agent's ruling on one record of `./designated`, kept
// beside the record and named by its id — the record itself is never
// rewritten — and the ONE gate every export reads before a record becomes an
// entry.
//
// WHAT THE AGENT CHECKS (owner ruling of 2026-12-05). First the position
// itself: a record whose position no longer rebuilds, or that leaves no real
// choice once interchangeable candidates are collapsed, is rejected without
// a model call (`does-not-rebuild`, `no-choice`) — the intake trusts the
// client for the position, so this is where a fabricated or misread one is
// caught. Then the Judge (`bun run playbook:moderate`, the model and the Play
// Guidelines of `playbook:synthetic`) picks its own move and rules on the
// player's: admitted when its own pick is the player's move
// (`model-agrees`) or when it holds the player's move as good as its own
// (`both-stand`); rejected otherwise, with the kind of error it saw.
//
// A RULING IS FINAL. A ruling file is created once and never rewritten
// (`designatedRulingFileName`): a rejected record stays rejected, and a
// re-run asks only the records no ruling names yet.
//
// Pure and runtime-free, as `./designated`: the moderation script and the
// export's script half read it without the engine.

import type { DesignatedDecision } from "./designated";
import type { PlaybookSide } from "./split";
import type { PlaybookSource } from "./source";

/** The ruling layout this module writes. A reader refuses any other. */
export const DESIGNATED_RULING_SCHEMA = 1;

/** The version of the moderation's text — the system prompt, the question
 *  and the answer schema together. Bump it whenever any of them changes;
 *  recorded on every ruling. */
export const MODERATION_PROMPT_VERSION = "moderate-1";

/** The `model` (and `effort`) of a ruling no model gave: the position was
 *  rejected before any question. */
export const NO_MODEL = "none";

/** Why a record is admitted. */
export const ADMITTING_REASONS = ["model-agrees", "both-stand"] as const;

/** The errors the model may name for a move it does not admit. */
export const MODEL_REJECTING_REASONS = [
    "blunder",
    "misclick",
    "concession",
    "misread-position",
] as const;

/** Why a record is rejected: what the model saw, or what failed before it. */
export const REJECTING_REASONS = [
    ...MODEL_REJECTING_REASONS,
    "does-not-rebuild",
    "no-choice",
] as const;

export type AdmittingReason = (typeof ADMITTING_REASONS)[number];
export type ModelRejectingReason = (typeof MODEL_REJECTING_REASONS)[number];
export type RejectingReason = (typeof REJECTING_REASONS)[number];
export type DesignatedRulingReason = AdmittingReason | RejectingReason;

/** One ruling on one record. */
export type DesignatedRuling = {
    schema: typeof DESIGNATED_RULING_SCHEMA;
    /** The record ruled on (`pd1-…`). */
    recordId: string;
    /** Copied from the record, so a report counts without re-reading it. */
    source: PlaybookSource;
    side: PlaybookSide;
    gameId: string;
    seq: number;
    ruling: "admitted" | "rejected";
    reason: DesignatedRulingReason;
    /** Why, in the model's words (or the failure, for a mechanical one). */
    explanation: string;
    /** Admitted: the candidate indexes playing which is right — the played
     *  move and its interchangeable twins. Rejected: empty. */
    rightIndexes: number[];
    model: string;
    effort: string;
    promptVersion: string;
    textsRead: { name: string; sha256: string }[];
    /** The candidate indexes the model's own pick stands for; empty when no
     *  model was asked. */
    modelPickIndexes: number[];
    reasoning: string;
    factors: string[];
    /** ISO time the ruling was given. */
    ruledAt: string;
};

/** The file a ruling is kept in, inside the rulings directory. Throws on
 *  anything that is not a record id, so no stray string names a file. */
export function designatedRulingFileName(recordId: string): string {
    if (!/^pd1-[0-9a-f]{64}$/.test(recordId)) {
        throw new Error(`not a designated decision id: ${recordId}`);
    }
    return `${recordId}.json`;
}

const isIndexList = (v: unknown): v is number[] =>
    Array.isArray(v) && v.every((i) => Number.isInteger(i) && i >= 0);

/** Why `ruling` is not a well-formed ruling, or `null`. */
export function designatedRulingProblem(
    ruling: DesignatedRuling
): string | null {
    if (ruling.schema !== DESIGNATED_RULING_SCHEMA) {
        return `schema ${String(ruling.schema)}, not ${DESIGNATED_RULING_SCHEMA}`;
    }
    if (
        typeof ruling.recordId !== "string" ||
        !/^pd1-[0-9a-f]{64}$/.test(ruling.recordId)
    ) {
        return "the ruling names no record";
    }
    const named = ["model", "effort", "promptVersion", "explanation"] as const;
    for (let i = 0; i < named.length; i++) {
        const value = ruling[named[i]];
        if (typeof value !== "string" || value.length === 0) {
            return `the ruling names no ${named[i]}`;
        }
    }
    if (
        !isIndexList(ruling.rightIndexes) ||
        !isIndexList(ruling.modelPickIndexes)
    ) {
        return "the ruling's indexes are not candidate indexes";
    }
    if (ruling.ruling === "admitted") {
        if (!(ADMITTING_REASONS as readonly string[]).includes(ruling.reason)) {
            return `an admitting ruling cannot give the reason ${ruling.reason}`;
        }
        if (ruling.rightIndexes.length === 0) {
            return "an admitting ruling names the moves it admits";
        }
        if (ruling.model === NO_MODEL) {
            return "only a model admits a record";
        }
        return null;
    }
    if (ruling.ruling !== "rejected") {
        return `ruling ${String(ruling.ruling)} is neither admitted nor rejected`;
    }
    if (!(REJECTING_REASONS as readonly string[]).includes(ruling.reason)) {
        return `a rejecting ruling cannot give the reason ${ruling.reason}`;
    }
    if (ruling.rightIndexes.length > 0) {
        return "a rejecting ruling admits no move";
    }
    return null;
}

/** A ruling file's text as a ruling, or a thrown reason naming `name`. */
export function parseDesignatedRuling(
    text: string,
    name: string
): DesignatedRuling {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        throw new Error(`${name} is not JSON`);
    }
    if (!value || typeof value !== "object") {
        throw new Error(`${name} is not a ruling`);
    }
    const ruling = value as DesignatedRuling;
    const problem = designatedRulingProblem(ruling);
    if (problem !== null) throw new Error(`${name}: ${problem}`);
    if (
        name.endsWith(".json") &&
        !name.endsWith(designatedRulingFileName(ruling.recordId))
    ) {
        throw new Error(`${name} holds the ruling of ${ruling.recordId}`);
    }
    return ruling;
}

/**
 * THE GATE. Why `record` may not become an entry under `ruling`, or `null`
 * when the ruling admits it: a record no ruling names is unmoderated, a
 * ruling of another record or a rejecting one admits nothing, and the moves
 * admitted must hold the one the player made.
 */
export function admittingRulingProblem(
    record: Pick<DesignatedDecision, "id" | "playedIndex" | "candidates">,
    ruling: DesignatedRuling | undefined
): string | null {
    if (ruling === undefined) return "unmoderated: no ruling names the record";
    if (ruling.recordId !== record.id) {
        return `the ruling names another record (${ruling.recordId})`;
    }
    const problem = designatedRulingProblem(ruling);
    if (problem !== null) return `malformed ruling: ${problem}`;
    if (ruling.ruling !== "admitted") return `rejected: ${ruling.reason}`;
    if (!ruling.rightIndexes.includes(record.playedIndex)) {
        return "the admitted moves do not hold the one played";
    }
    if (ruling.rightIndexes.some((i) => i >= record.candidates.length)) {
        return "the ruling admits a move the record does not list";
    }
    return null;
}

/** One source's counts. */
export type ModerationTally = {
    sourceId: string;
    admitted: number;
    rejected: number;
    /** Per reason, admitting and rejecting alike. */
    byReason: Partial<Record<DesignatedRulingReason, number>>;
};

/** The rulings counted per source (sorted by id) and per reason —
 *  aggregates only, never a position. */
export function moderationTally(
    rulings: readonly DesignatedRuling[]
): ModerationTally[] {
    const bySource = new Map<string, ModerationTally>();
    for (let i = 0; i < rulings.length; i++) {
        const r = rulings[i];
        const tally = bySource.get(r.source.id) ?? {
            sourceId: r.source.id,
            admitted: 0,
            rejected: 0,
            byReason: {},
        };
        if (r.ruling === "admitted") tally.admitted++;
        else tally.rejected++;
        tally.byReason[r.reason] = (tally.byReason[r.reason] ?? 0) + 1;
        bySource.set(r.source.id, tally);
    }
    return [...bySource.values()].sort((a, b) =>
        a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0
    );
}

/** What the export takes of the records: the Playbook-side ones a ruling
 *  admits, and the count of every other kind. */
export type DesignatedSelection = {
    admitted: { record: DesignatedDecision; ruling: DesignatedRuling }[];
    records: number;
    exam: number;
    /** Records of a game with a sealed Verdict (`./sealedGames`). */
    sealed: number;
    unmoderated: number;
    rejected: number;
};

/** The records the export may lower: Playbook side, of no sealed game,
 *  admitted. An exam-side record never leaves, whatever its ruling. */
export function selectAdmittedDesignated(
    records: readonly DesignatedDecision[],
    rulings: ReadonlyMap<string, DesignatedRuling>,
    sealedGames: ReadonlySet<string>
): DesignatedSelection {
    const out: DesignatedSelection = {
        admitted: [],
        records: records.length,
        exam: 0,
        sealed: 0,
        unmoderated: 0,
        rejected: 0,
    };
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (record.side !== "playbook") {
            out.exam++;
            continue;
        }
        if (sealedGames.has(record.gameId)) {
            out.sealed++;
            continue;
        }
        const ruling = rulings.get(record.id);
        if (ruling === undefined) {
            out.unmoderated++;
            continue;
        }
        if (admittingRulingProblem(record, ruling) !== null) {
            out.rejected++;
            continue;
        }
        out.admitted.push({ record, ruling });
    }
    return out;
}
