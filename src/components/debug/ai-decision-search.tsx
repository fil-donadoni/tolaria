// What the search made of one bot decision (issue #15005): why it settled on
// the move, in a sentence, then the moves it weighed, each rating drawn as the
// sum it is.
//
// The played move first, then the moves the search took most seriously — the
// candidates arrive most-visited first. The rest are in the numbers.

import type { DecisionTrace } from "@convex/gre";
import {
    MECHANISM_SENTENCES,
    isSearchMechanism,
} from "~/lib/ai/decision-phrases";
import { RATING_PARTS, searchShareOf } from "~/lib/ai/decision-figures";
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
            className="type-secondary flex min-w-0 flex-col gap-3"
        >
            <div className="flex flex-col gap-1.5">
                <span className="break-words text-text">
                    {MECHANISM_SENTENCES[trace.mechanism]}
                </span>
                {/* A named rule overrode the search's own argmax. Without this
                    a better-rated move losing is unexplainable. */}
                {!isSearchMechanism(trace.mechanism) && (
                    <span className="break-words text-text-disabled">
                        (a tie-break decided this, not the ratings)
                    </span>
                )}
                <dl
                    aria-label="What a rating is the sum of"
                    className="flex flex-col gap-0.5 text-text-muted"
                >
                    {RATING_PARTS.map((part) => (
                        <div
                            key={part.key}
                            className="flex items-baseline gap-1.5"
                        >
                            <dt className="flex shrink-0 items-baseline gap-1.5 text-text">
                                <span
                                    aria-hidden
                                    className={`size-2 ${part.fill}`}
                                />
                                {part.name}
                            </dt>
                            <dd className="min-w-0">{part.meaning}</dd>
                        </div>
                    ))}
                </dl>
            </div>
            {rows.length > 0 && (
                <div className="flex flex-col gap-1">
                    <ControlTooltip
                        label="What the pick is read from. 0 is lost, 50 is even, 100 is won."
                        trigger={
                            <span className="type-label self-end text-text-disabled">
                                Rating of 100
                            </span>
                        }
                    />
                    <ul className="flex flex-col gap-3">
                        {rows.map((cand, i) => (
                            <AiDecisionMove
                                key={`${cand.label}-${i}`}
                                candidate={cand}
                                played={played}
                                suggested={
                                    cand.label === trace.playbook?.proposal
                                }
                                share={searchShareOf(cand, trace.candidates)}
                            />
                        ))}
                    </ul>
                </div>
            )}
        </section>
    );
}
