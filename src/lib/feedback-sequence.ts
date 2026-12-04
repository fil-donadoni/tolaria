import type { FeedbackEvent } from "@convex/gre/state";

/**
 * Feedback Events on the client (PRD #11621 § A): WHEN a save's declared
 * events play. Pure — the DOM half is `feedback-fx.ts`, the React half
 * `FeedbackEventPlayer`.
 *
 * - **Once, keyed to the save's `seq`.** A list belongs to the save that
 *   produced it; a re-render of the same snapshot never replays it.
 * - **Never on first load or reload.** The first snapshot a mounted board sees
 *   is the baseline: its list describes an action the viewer did not watch.
 * - **One rhythm.** Events of one save play as a sequence, `gapMs` apart at
 *   `speed`; a long sequence never lasts longer than `capMs` — the interval
 *   shrinks instead (a board wipe stays short).
 */
export const FEEDBACK_TIMING = {
    /** Interval between two events of one sequence, at speed 1. */
    gapMs: 250,
    /** Playback speed: every duration is divided by it (0.75 = a third
     *  slower than the nominal values). */
    speed: 0.75,
    /** Longest a sequence's starts may spread, at speed 1. */
    capMs: 1500,
} as const;

/** A nominal duration at the playback speed. */
export function atSpeed(ms: number): number {
    return ms / FEEDBACK_TIMING.speed;
}

/** What the player remembers across snapshots: the newest `seq` it has seen.
 *  `null` before the first snapshot. */
export type FeedbackMemory = { seenSeq: number } | null;

export interface FeedbackSnapshot {
    seq: number;
    events: readonly FeedbackEvent[] | undefined;
}

/** Decides whether a snapshot's events play, and the memory after it. The
 *  first snapshot is the baseline (never played); a snapshot at or below the
 *  newest seen `seq` is a re-render or a stale push (never played). */
export function feedbackToPlay(
    memory: FeedbackMemory,
    snapshot: FeedbackSnapshot
): { play: readonly FeedbackEvent[]; memory: FeedbackMemory } {
    if (memory === null) {
        return { play: [], memory: { seenSeq: snapshot.seq } };
    }
    if (snapshot.seq <= memory.seenSeq) return { play: [], memory };
    return {
        play: snapshot.events ?? [],
        memory: { seenSeq: snapshot.seq },
    };
}

/** An event the board animates (a `summary` only counts what was not
 *  listed — nothing to point at). */
export type PlayableFeedbackEvent = Exclude<FeedbackEvent, { kind: "summary" }>;

export interface ScheduledFeedbackEvent {
    event: PlayableFeedbackEvent;
    /** When it starts, from the moment the snapshot arrived, in whole ms
     *  (what a timer can honour). */
    delayMs: number;
}

/** The interval between two starts for a sequence of `count` events: the
 *  nominal gap, shrunk so the last start never passes the cap. */
export function feedbackGap(count: number): number {
    const gap = atSpeed(FEEDBACK_TIMING.gapMs);
    if (count <= 1) return gap;
    return Math.min(gap, atSpeed(FEEDBACK_TIMING.capMs) / (count - 1));
}

/** The playable events of a save, each with its start, in declared order. */
export function scheduleFeedback(
    events: readonly FeedbackEvent[]
): ScheduledFeedbackEvent[] {
    const playable = events.filter(
        (e): e is PlayableFeedbackEvent => e.kind !== "summary"
    );
    const gap = feedbackGap(playable.length);
    return playable.map((event, i) => ({
        event,
        delayMs: Math.round(i * gap),
    }));
}
