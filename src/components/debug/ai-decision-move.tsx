// One move the search weighed (issue #3404, issue #15005): its rating split
// into its parts, how much of the search it got, and — for a move the Bot did
// not make — how the board right after it differs from the played one's.
//
// The difference is read off the eval-term deltas between the two positions,
// not off the rating: a tester can check "it would have lost a creature"
// against the board in front of them. When the terms separate the two by
// nothing, that IS the reading (`NO_DIFFERENCE_PHRASE`): the signature of a
// pick made by a tie-break (`/bot-change` phase 0).

import type { CandidateTrace } from "@convex/gre";
import { comparePositions } from "~/lib/ai/decision-phrases";
import { RATING_PARTS, ratingOf } from "~/lib/ai/decision-figures";
import AiMoveLabel from "./ai-move-label";

export default function AiDecisionMove({
    candidate,
    played,
    suggested,
    share,
}: {
    candidate: CandidateTrace;
    /** The move the Bot made; absent when the trace holds no row for it. */
    played?: CandidateTrace;
    /** The Playbook's choice. */
    suggested: boolean;
    share: number;
}) {
    const isPlayed = candidate === played;
    const parts = candidate.scoreParts;
    // `unavailable` means `buildTrace` could not replay the move against the
    // root world (issue #1516), so its breakdown is the UNRESOLVED root
    // position: comparing it would describe a position nobody evaluated.
    const comparable = !candidate.unavailable && !played?.unavailable;

    return (
        <li className="flex min-w-0 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
                {/* `break-words`, not `truncate`: a move label is a sentence,
                    and clipping it cuts the half that says which move. */}
                <span
                    className={`min-w-0 break-words text-text ${isPlayed ? "font-semibold" : ""}`}
                >
                    <AiMoveLabel
                        label={candidate.label}
                        suggested={suggested}
                        played={isPlayed}
                    />
                </span>
                <span
                    data-ai-rating=""
                    className="type-panel-title shrink-0 text-parchment tabular-nums"
                >
                    {ratingOf(candidate.score)}
                </span>
            </div>
            <div aria-hidden className="flex h-2 bg-[var(--hairline-strong)]">
                {parts ? (
                    RATING_PARTS.map((part) => (
                        <span
                            key={part.key}
                            className={part.fill}
                            style={{ width: `${parts[part.key] * 100}%` }}
                        />
                    ))
                ) : (
                    <span
                        className="bg-text-disabled"
                        style={{ width: `${candidate.score * 100}%` }}
                    />
                )}
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 text-text-muted tabular-nums">
                {parts && (
                    <span>
                        {RATING_PARTS.filter((p) => ratingOf(parts[p.key]) > 0)
                            .map((p) => `${p.name} ${ratingOf(parts[p.key])}`)
                            .join(" + ")}
                    </span>
                )}
                <span>{share}% of the search</span>
            </div>
            {!isPlayed && played && (
                <span className="break-words text-text-muted">
                    {comparable ? (
                        <>
                            <span className="text-text-disabled">
                                Board right away, against the Bot’s move:
                            </span>{" "}
                            {comparePositions(played.eval, candidate.eval).join(
                                ", "
                            )}
                        </>
                    ) : (
                        <i>
                            not comparable — the search could not replay this
                            move
                        </i>
                    )}
                </span>
            )}
        </li>
    );
}
