// One candidate in the verdict quiz (issue #3405).
//
// A button, not a radio: the whole row is the target, because the surface has
// to work at 390px with a thumb, and a 13px radio dot beside a sentence-long
// move description is the control nobody hits.
//
// Drawn as the admin Playbook review draws it (issue #15020), one size down in
// the debug panel.

import ReviewMoveButton, {
    type ReviewMoveMark,
} from "@/components/admin/review-move-button";
import { useQuizReview } from "./quiz-review-context";

export default function AiDecisionQuizCandidate({
    description,
    isBotPick,
    isPlayerPick = false,
    selected,
    disabled,
    onSelect,
}: {
    description: string;
    /** The Bot's move — marked, never pre-selected: a quiz that opens with the
     *  Bot's own answer already filled in is a quiz whose easiest gesture
     *  agrees with it. In the post-game review the Bot never played it: it is
     *  what the Brain would have played. */
    isBotPick: boolean;
    /** The move the player made, when the decision was theirs (a Verdict
     *  Proposal, issue #3986). Marked the same way, never pre-selected. */
    isPlayerPick?: boolean;
    selected: boolean;
    disabled: boolean;
    onSelect: () => void;
}) {
    const review = useQuizReview();
    const marks: ReviewMoveMark[] = [];
    if (isBotPick)
        marks.push({
            by: "bot",
            text: review ? "Bot's pick" : "Bot played this",
        });
    if (review && isPlayerPick) marks.push({ by: "player", text: "you" });
    return (
        <li>
            <ReviewMoveButton
                size={review ? "large" : "small"}
                marks={marks}
                selected={selected}
                disabled={disabled}
                onClick={onSelect}
            >
                {description}
            </ReviewMoveButton>
        </li>
    );
}
