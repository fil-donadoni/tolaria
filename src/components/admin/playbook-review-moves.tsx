import { Button } from "@/components/ui/button";
import { HOTKEYS, REVIEW_MOVE_HOTKEYS } from "~/lib/hotkeys";
import type { ReviewCandidateMarks } from "./playbook-review-model";

const ROW =
    "h-auto w-full justify-start whitespace-normal break-words text-left";

/** A double-click's second press lands on the NEXT position's buttons: only
 *  the first press of a run rules. */
const firstPress = (event: { detail: number }, act: () => void) => {
    if (event.detail <= 1) act();
};

/** The candidate moves, one full-width button each, and "Both stand" as the
 *  last row when a model answered. `pairing` = "Both stand" was pressed and
 *  waits for the move that stands beside the model's. */
export default function PlaybookReviewMoves({
    marks,
    pairing,
    onPick,
    onBothStand,
}: {
    marks: readonly ReviewCandidateMarks[];
    pairing: boolean;
    onPick: (index: number) => void;
    onBothStand: () => void;
}) {
    const modelAnswered = marks.some((m) => m.model);
    return (
        <div
            role="group"
            aria-label="Which move is right?"
            className="flex flex-col gap-2"
        >
            {marks.map((m, i) => (
                <Button
                    key={i}
                    type="button"
                    size="large"
                    variant="secondary"
                    data-testid="playbook-review-move"
                    keycap={REVIEW_MOVE_HOTKEYS[i]}
                    disabled={pairing && m.model}
                    onClick={(event) => firstPress(event, () => onPick(i))}
                    className={ROW}
                >
                    <span className="min-w-0">
                        {m.label}
                        {m.model && (
                            <span className="text-signal-self"> · model</span>
                        )}
                        {m.bot && (
                            <span className="text-signal-opponent"> · Bot</span>
                        )}
                        {m.owner && (
                            <span className="text-parchment"> · you</span>
                        )}
                    </span>
                </Button>
            ))}
            {modelAnswered && marks.length > 1 && (
                <Button
                    type="button"
                    size="large"
                    variant={pairing ? "pending" : "secondary"}
                    aria-pressed={pairing}
                    keycap={HOTKEYS.reviewBothStand}
                    onClick={(event) => firstPress(event, onBothStand)}
                    className={ROW}
                >
                    {pairing
                        ? "Both stand: now press the other right move"
                        : "Both stand"}
                </Button>
            )}
        </div>
    );
}
