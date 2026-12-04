import { useEffect, useLayoutEffect, useRef } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import {
    feedbackToPlay,
    scheduleFeedback,
    type FeedbackMemory,
} from "~/lib/feedback-sequence";
import {
    holdLandedCard,
    leaveTravelMs,
    playFeedbackEvent,
    snapshotPermanents,
    type PermanentCache,
} from "~/lib/feedback-fx";

/** How long after a commit the board's permanents are re-measured: past the
 *  slot spring's settle, so a card that was mid-FLIP is cached where it
 *  stopped, not where it started. */
const RESETTLE_MS = 450;

/**
 * Plays each save's Feedback Events once (PRD #11621 § A). Renders nothing:
 * after every commit it (1) asks `feedbackToPlay` whether this snapshot's
 * list is new — never the first snapshot a mounted board sees, never the same
 * `seq` twice — (2) schedules the sequence against the board AS THE PREVIOUS
 * COMMIT LEFT IT (a departed permanent is gone from the DOM by now), and
 * (3) re-measures the board for the next one.
 */
export default function FeedbackEventPlayer() {
    const { feedback } = useGameContext();
    const memory = useRef<FeedbackMemory>(null);
    const cache = useRef<PermanentCache>(new Map());
    const timers = useRef(new Set<number>());
    const resettle = useRef<number | undefined>(undefined);

    useLayoutEffect(() => {
        if (feedback) {
            const decision = feedbackToPlay(memory.current, feedback);
            memory.current = decision.memory;
            const previous = cache.current;
            for (const { event, delayMs } of scheduleFeedback(decision.play)) {
                holdLandedCard(event, delayMs + leaveTravelMs());
                const timer = window.setTimeout(() => {
                    timers.current.delete(timer);
                    playFeedbackEvent(event, previous);
                }, delayMs);
                timers.current.add(timer);
            }
        }
        cache.current = snapshotPermanents();
        window.clearTimeout(resettle.current);
        resettle.current = window.setTimeout(() => {
            cache.current = snapshotPermanents();
        }, RESETTLE_MS);
    });

    useEffect(() => {
        const pending = timers.current;
        return () => {
            for (const timer of pending) window.clearTimeout(timer);
            pending.clear();
            window.clearTimeout(resettle.current);
        };
    }, []);

    return null;
}
