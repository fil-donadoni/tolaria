// One move the search weighed (issue #3404, issue #15005): its rating, how
// much of the search it got, and — for a move the Bot did not make — what
// taking it would have changed.
//
// The change is read off the eval-term deltas between the two positions, not
// off the rating: a tester can check "it would have lost a creature" against
// the board in front of them. When the terms separate the two by nothing, that
// IS the reading (`NO_DIFFERENCE_PHRASE`): the signature of a pick made by a
// tie-break (`/bot-change` phase 0).

import type { CandidateTrace } from "@convex/gre";
import { Star } from "lucide-react";
import { comparePositions } from "~/lib/ai/decision-phrases";
import { ratingOf } from "~/lib/ai/decision-figures";

export default function AiDecisionMove({
    candidate,
    played,
    share,
}: {
    candidate: CandidateTrace;
    /** The move the Bot made; absent when the trace holds no row for it. */
    played?: CandidateTrace;
    share: number;
}) {
    const isPlayed = candidate === played;
    const rating = ratingOf(candidate.score);
    // `unavailable` means `buildTrace` could not replay the move against the
    // root world (issue #1516), so its breakdown is the UNRESOLVED root
    // position: comparing it would describe a position nobody evaluated.
    const comparable = !candidate.unavailable && !played?.unavailable;

    return (
        <li className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-baseline justify-between gap-2">
                {/* `break-words`, not `truncate`: a move label is a sentence,
                    and clipping it cuts the half that says which move. */}
                <span
                    className={`min-w-0 break-words text-text ${isPlayed ? "font-semibold" : ""}`}
                >
                    {isPlayed && (
                        <Star
                            aria-label="Played"
                            className="mr-1 inline size-3 fill-current text-signal-self"
                        />
                    )}
                    {candidate.label}
                </span>
                <span
                    data-ai-rating=""
                    className="type-body shrink-0 font-semibold text-parchment tabular-nums"
                >
                    {rating}
                </span>
            </div>
            <div
                aria-hidden
                className="h-1 overflow-hidden rounded-round bg-[var(--hairline-strong)]"
            >
                <div
                    className={`h-full ${isPlayed ? "bg-signal-self" : "bg-text-muted"}`}
                    style={{ width: `${rating}%` }}
                />
            </div>
            <span className="text-text-disabled">{share}% of the search</span>
            {!isPlayed && played && (
                <span
                    className={`break-words ${comparable ? "text-text-muted" : "text-text-disabled italic"}`}
                >
                    {comparable
                        ? comparePositions(played.eval, candidate.eval).join(
                              ", "
                          )
                        : "not comparable — the search could not replay this move"}
                </span>
            )}
        </li>
    );
}
