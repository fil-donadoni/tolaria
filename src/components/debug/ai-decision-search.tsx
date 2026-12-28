// What the search made of one bot decision (issue #15005): why it settled on
// the move, in a sentence, then the moves it weighed on one 0–100 scale.
//
// The played move first, then the moves the search took most seriously — the
// candidates arrive most-visited first. The rest are in the numbers.

import type { DecisionTrace } from "@convex/gre";
import {
    MECHANISM_SENTENCES,
    isSearchMechanism,
} from "~/lib/ai/decision-phrases";
import { searchShareOf } from "~/lib/ai/decision-figures";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import AiDecisionMove from "./ai-decision-move";

/** How many moves the Bot did not make get a row. */
const MAX_ALTERNATIVES = 3;

export default function AiDecisionSearch({ trace }: { trace: DecisionTrace }) {
    const played = trace.candidates.find((c) => c.label === trace.chosen);
    const alternatives = trace.candidates
        .filter((c) => c.label !== trace.chosen)
        .slice(0, MAX_ALTERNATIVES);
    const rows = played ? [played, ...alternatives] : alternatives;

    return (
        <section
            data-ai-search=""
            className="type-secondary flex min-w-0 flex-col gap-1.5"
        >
            <div className="flex items-center justify-between gap-2">
                <span className="type-label text-text-muted">Search</span>
                {rows.length > 0 && (
                    <ControlTooltip
                        label="How well the search expects the game to go after the move: 0 is lost, 100 is won."
                        trigger={
                            <span className="type-label text-text-disabled">
                                Rating of 100
                            </span>
                        }
                    />
                )}
            </div>
            <span className="break-words text-text-muted">
                {MECHANISM_SENTENCES[trace.mechanism]}
            </span>
            {/* A named rule overrode the search's own argmax. Without this a
                better-rated move losing is unexplainable. */}
            {!isSearchMechanism(trace.mechanism) && (
                <span className="break-words text-text-disabled">
                    (a tie-break decided this, not the ratings)
                </span>
            )}
            {rows.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {rows.map((cand, i) => (
                        <AiDecisionMove
                            key={`${cand.label}-${i}`}
                            candidate={cand}
                            played={played}
                            share={searchShareOf(cand, trace.candidates)}
                        />
                    ))}
                </ul>
            )}
        </section>
    );
}
