// One root candidate, in the search's own numbers, named (inside
// `AiDecisionNumbers`).
//
// It stays the diagnostic of record: when two target choices show the SAME
// hand/creature terms, the spell's effect was never simulated (e.g. casting
// Braingeyser on the human, or Giant Growth on the player's creature). The
// words above it cannot show that — only the per-term numbers can.

import type { CandidateTrace } from "@convex/gre";
import { ratingOf } from "~/lib/ai/decision-figures";
import AiFigure from "./ai-figure";
import AiMoveLabel from "./ai-move-label";
import AiTermTable from "./ai-term-table";

export default function AiCandidateRow({
    cand,
    played,
    suggested,
}: {
    cand: CandidateTrace;
    played?: CandidateTrace;
    /** The Playbook's choice. */
    suggested: boolean;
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
                <AiMoveLabel
                    label={cand.label}
                    suggested={suggested}
                    played={isPlayed}
                />
            </summary>
            <dl className="mt-1 flex flex-col gap-0.5">
                <AiFigure
                    name="Rating"
                    value={`${ratingOf(cand.score)} of 100`}
                    hint="What the pick is read from: the board next turn blended with the board right away, plus the Playbook's push."
                />
                <AiFigure
                    name="Board next turn"
                    value={`${ratingOf(cand.meanReward)} of 100`}
                    hint="The board at the Bot's next turn, averaged over the simulations of this move."
                />
                {cand.oneplyReward !== undefined && (
                    <AiFigure
                        name="Board right away"
                        value={`${ratingOf(cand.oneplyReward)} of 100`}
                        hint="The board as soon as the move resolves, before any simulation."
                    />
                )}
                {!!cand.scoreParts?.playbook && (
                    <AiFigure
                        name="Playbook's push"
                        value={`+${ratingOf(cand.scoreParts.playbook)}`}
                        hint="What being the Playbook's choice added to the rating."
                    />
                )}
                <AiFigure
                    name="Times simulated"
                    value={`${cand.visits}`}
                    hint="How many times the search tried this move."
                />
                <AiFigure
                    name="Times available"
                    value={`${cand.avail}`}
                    hint="How many times the move was a legal option when the search came through."
                />
                {/* A move that could not be replayed holds the unresolved
                    root's evaluation: not a reading of this move. */}
                {!cand.unavailable && (
                    <AiFigure
                        name="Lead on the board"
                        value={`${Math.round(margin * 10) / 10}`}
                        hint="The Bot's total below less the opponent's; above zero the Bot is ahead."
                    />
                )}
                {!cand.unavailable && danger !== 0 && (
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
