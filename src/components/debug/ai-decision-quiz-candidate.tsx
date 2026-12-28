// One candidate in the verdict quiz (issue #3405).
//
// A button, not a radio: the whole row is the target, because the surface has
// to work at 390px with a thumb, and a 13px radio dot beside a sentence-long
// move description is the control nobody hits.
//
// The post-game review draws it as the admin Playbook review does (issue
// #15020); the debug panel keeps its compact row.

import ReviewMoveButton, {
    type ReviewMoveMark,
} from "@/components/admin/review-move-button";
import { useQuizReview } from "./quiz-review-context";
import { withSymbols } from "~/lib/oracle-text";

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
    if (useQuizReview()) {
        const marks: ReviewMoveMark[] = [];
        if (isBotPick) marks.push({ by: "bot", text: "Bot's pick" });
        if (isPlayerPick) marks.push({ by: "player", text: "you" });
        return (
            <li>
                <ReviewMoveButton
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
    return (
        <li>
            <button
                type="button"
                onClick={onSelect}
                disabled={disabled}
                aria-pressed={selected}
                className={`flex w-full items-baseline gap-1.5 rounded-sm border px-1.5 py-1 text-left text-[11px] leading-snug transition-colors disabled:opacity-50 ${
                    selected
                        ? "border-accent text-accent-strong"
                        : "border-border-subtle text-text-muted hover:border-accent hover:text-parchment"
                }`}
            >
                <span className="min-w-0 break-words">
                    {withSymbols(description)}
                </span>
                {isBotPick && (
                    <span className="ml-auto shrink-0 text-[10px] text-signal-self">
                        Bot played this
                    </span>
                )}
            </button>
        </li>
    );
}
