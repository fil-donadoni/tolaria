// One root candidate, in the search's own numbers, named (inside
// `AiDecisionNumbers`).
//
// It stays the diagnostic of record: when two target choices show the SAME
// hand/creature terms, the spell's effect was never simulated (e.g. casting
// Braingeyser on the human, or Giant Growth on the player's creature). The
// words above it cannot show that — only the per-term numbers can.

import type { CandidateTrace } from "@convex/gre";
import { Star } from "lucide-react";
import { ratingOf } from "~/lib/ai/decision-figures";
import AiFigure from "./ai-figure";
import AiTermTable from "./ai-term-table";

export default function AiCandidateRow({
    cand,
    played,
}: {
    cand: CandidateTrace;
    played?: CandidateTrace;
}) {
    const isPlayed = cand === played;
    const { margin, danger } = cand.eval;
    return (
        // The played move opens with the numbers; the others are a tap away.
        <details
            open={isPlayed}
            className="min-w-0 border-l-2 border-border-strong pl-2"
        >
            <summary className="cursor-pointer break-words text-text">
                {isPlayed && (
                    <Star
                        aria-label="Played"
                        className="mr-1 inline size-3 fill-current text-signal-self"
                    />
                )}
                {cand.label}
            </summary>
            <dl className="mt-1 flex flex-col gap-0.5">
                <AiFigure
                    name="Rating"
                    value={`${ratingOf(cand.score)} of 100`}
                    hint="What the pick is read from: the playouts' result blended with the position right after the move."
                />
                <AiFigure
                    name="Result of the playouts"
                    value={`${ratingOf(cand.meanReward)} of 100`}
                    hint="How the games played out after this move went, on average."
                />
                {cand.oneplyReward !== undefined && (
                    <AiFigure
                        name="Position right after"
                        value={`${ratingOf(cand.oneplyReward)} of 100`}
                        hint="How the position looks as soon as the move resolves, before any playout."
                    />
                )}
                <AiFigure
                    name="Times played out"
                    value={`${cand.visits}`}
                    hint="How many times the search tried this move."
                />
                <AiFigure
                    name="Times available"
                    value={`${cand.avail}`}
                    hint="How many times the move was a legal option when the search came through."
                />
                <AiFigure
                    name="Lead on the board"
                    value={`${Math.round(margin * 10) / 10}`}
                    hint="The Bot's total below less the opponent's; above zero the Bot is ahead."
                />
                {danger !== 0 && (
                    <AiFigure
                        name="Race"
                        value={`${danger > 0 ? "+" : ""}${Math.round(danger)}`}
                        hint="The danger clock: below zero the Bot is losing the race."
                    />
                )}
            </dl>
            {cand.unavailable ? (
                <span className="italic">
                    The search could not replay this move, so its position was
                    not evaluated.
                </span>
            ) : (
                <AiTermTable cand={cand} played={played} />
            )}
        </details>
    );
}
