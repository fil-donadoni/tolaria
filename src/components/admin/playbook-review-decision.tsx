import { withSymbols } from "~/lib/oracle-text";
import { useState } from "react";
import type { ReviewPosition, ReviewRuling } from "@convex/playbookReviewFile";
import { Textarea } from "@/components/ui/textarea";
import { usePlaybookReviewHotkeys } from "~/hooks/usePlaybookReviewHotkeys";
import PlaybookReviewMoves from "./playbook-review-moves";
import PlaybookReviewReasoning from "./playbook-review-reasoning";
import {
    bothStandRuling,
    reviewCandidateMarks,
    reviewRulingLabel,
    rulingOfMove,
} from "./playbook-review-model";

/**
 * Rule one position (issue #11779, one press since issue #13801): the move IS
 * the button. The model's own move says the model was right, any other says
 * that move is right instead. "Both stand" is a choice of its own: with one
 * other move it rules at once, with more it waits for the one that stands
 * beside the model's. The note goes with the press. Nothing is sent anywhere:
 * the ruling goes to the page's state and into the file the owner downloads.
 */
export default function PlaybookReviewDecision({
    position,
    ruling,
    onRule,
}: {
    position: ReviewPosition;
    ruling: ReviewRuling | undefined;
    onRule: (ruling: ReviewRuling) => void;
}) {
    const [note, setNote] = useState(ruling?.note ?? "");
    const [pairing, setPairing] = useState(false);
    const marks = reviewCandidateMarks(position, ruling);

    function pick(index: number) {
        const next = pairing
            ? bothStandRuling(position, index, note)
            : rulingOfMove(position, index, note);
        if (next === null) return;
        // The last position stays open once ruled: the next press is a plain
        // correction, not a second "both stand".
        setPairing(false);
        onRule(next);
    }

    function bothStand() {
        // The key works without its row: nothing to stand beside, no pairing.
        if (!marks.some((m) => m.model)) return;
        const others = marks.flatMap((m, i) => (m.model ? [] : [i]));
        const only =
            others.length === 1
                ? bothStandRuling(position, others[0], note)
                : null;
        if (only !== null) onRule(only);
        else setPairing(!pairing);
    }

    usePlaybookReviewHotkeys({ moves: marks.length, pick, bothStand });

    return (
        <div className="flex flex-col gap-3">
            <p className="break-words type-secondary text-text-muted">
                {position.deck} vs {position.opponentDeck} ({position.pool}) ·{" "}
                {position.plan} · {position.decisionClass}
            </p>
            {ruling !== undefined && (
                <p className="break-words type-body text-text">
                    Your ruling:{" "}
                    {withSymbols(reviewRulingLabel(position, ruling))}
                </p>
            )}
            <label className="flex flex-col gap-1 type-secondary text-text-muted">
                Note (optional, saved with the move you press)
                <Textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={2}
                />
            </label>
            <PlaybookReviewMoves
                marks={marks}
                pairing={pairing}
                onPick={pick}
                onBothStand={bothStand}
            />
            <PlaybookReviewReasoning position={position} />
        </div>
    );
}
