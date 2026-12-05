import { describe, expect, it } from "vitest";
import type { FeedbackEvent } from "@convex/gre/state";
import {
    FEEDBACK_TIMING,
    atSpeed,
    feedbackGap,
    feedbackToPlay,
    scheduleFeedback,
} from "../feedback-sequence";

const hit = (n: number): FeedbackEvent => ({
    kind: "damage",
    sourceId: `s${n}`,
    target: { type: "player", id: "p2" },
    amount: 1,
    combat: false,
});

describe("feedbackToPlay — once per save, never on first load", () => {
    it("the first snapshot a board sees is the baseline, even with events", () => {
        const first = feedbackToPlay(null, { seq: 4, events: [hit(1)] });
        expect(first.play).toEqual([]);
        expect(first.memory).toEqual({ seenSeq: 4 });
    });

    it("a newer save plays its list, once", () => {
        const next = feedbackToPlay(
            { seenSeq: 4 },
            { seq: 5, events: [hit(1)] }
        );
        expect(next.play).toEqual([hit(1)]);
        const again = feedbackToPlay(next.memory, {
            seq: 5,
            events: [hit(1)],
        });
        expect(again.play).toEqual([]);
    });

    it("a stale push (an older seq) plays nothing and keeps the newest seq", () => {
        const stale = feedbackToPlay(
            { seenSeq: 9 },
            { seq: 8, events: [hit(1)] }
        );
        expect(stale).toEqual({ play: [], memory: { seenSeq: 9 } });
    });
});

describe("scheduleFeedback — one rhythm", () => {
    it("events start one gap apart at the playback speed (250 ms at 0.75)", () => {
        expect(FEEDBACK_TIMING).toEqual({
            gapMs: 250,
            speed: 0.75,
            capMs: 1500,
        });
        expect(
            scheduleFeedback([hit(1), hit(2), hit(3)]).map((s) => s.delayMs)
        ).toEqual([0, 333, 667]);
    });

    it("a long sequence never spreads past the cap: the gap shrinks", () => {
        const many = Array.from({ length: 40 }, (_, n) => hit(n));
        const schedule = scheduleFeedback(many);
        expect(schedule.at(-1)!.delayMs).toBe(Math.round(atSpeed(1500)));
        expect(feedbackGap(40)).toBeLessThan(atSpeed(250));
    });

    it("a summary is counted, not played", () => {
        const schedule = scheduleFeedback([
            hit(1),
            { kind: "summary", damage: 3, leftBattlefield: 2, other: 0 },
        ]);
        expect(schedule.map((s) => s.event.kind)).toEqual(["damage"]);
    });
});
