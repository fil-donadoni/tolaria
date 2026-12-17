import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "~/components/ui/tooltip";
import { useGameContext } from "~/hooks/useGameContext";
import {
    BO3_GAMES_TO_WIN,
    seatMatchScoreSentence,
} from "~/lib/seat-match-score";

type SeatMatchPipsProps = {
    playerId: string;
    /** `tooltip`: the sentence is an instant tooltip too (desktop/tablet). */
    tooltip?: boolean;
    className?: string;
};

/** The seat's Bo3 Game score (issue #13135): two pips, one filled per Game
 *  won. Nothing is drawn outside a Bo3 (the context carries no score). The
 *  score is also text for assistive technology, never colour alone. */
export default function SeatMatchPips({
    playerId,
    tooltip = false,
    className = "",
}: SeatMatchPipsProps) {
    const { matchScore } = useGameContext();
    if (!matchScore) return null;
    const sentence = seatMatchScoreSentence(matchScore, playerId);
    const won = matchScore.scores[playerId] ?? 0;
    const pips = (
        <span
            data-seat-match-pips={playerId}
            role="img"
            aria-label={sentence}
            className={`inline-flex shrink-0 items-center gap-1 ${className}`}
        >
            {Array.from({ length: BO3_GAMES_TO_WIN }, (_, i) => (
                <span
                    key={i}
                    aria-hidden
                    data-pip={i < won ? "won" : "open"}
                    className={`size-2 rounded-round border ${
                        i < won
                            ? "border-text bg-text"
                            : "border-[var(--hairline-strong)] bg-transparent"
                    }`}
                />
            ))}
        </span>
    );
    if (!tooltip) return pips;
    return (
        <Tooltip iconOnly>
            <TooltipTrigger render={pips} />
            <TooltipContent side="bottom">{sentence}</TooltipContent>
        </Tooltip>
    );
}
