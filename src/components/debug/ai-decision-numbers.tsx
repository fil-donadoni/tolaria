// Every figure behind one bot decision, named (issue #15005): how the search
// ran, then each move it weighed. The diagnostic of record, behind a
// disclosure — the box above says what happened.

import type { DecisionTrace } from "@convex/gre";
import { STOP_SENTENCES } from "~/lib/ai/decision-figures";
import AiCandidateRow from "./ai-candidate-row";
import AiFigure from "./ai-figure";

export default function AiDecisionNumbers({ trace }: { trace: DecisionTrace }) {
    const played = trace.candidates.find((c) => c.label === trace.chosen);
    const count = trace.candidates.length;
    return (
        <details
            data-ai-decision-numbers=""
            className="type-secondary min-w-0 text-text-muted"
        >
            <summary className="cursor-pointer">
                All the numbers — {count} {count === 1 ? "move" : "moves"}
            </summary>
            <div className="mt-1 flex flex-col gap-2">
                <dl className="flex flex-col gap-0.5">
                    <AiFigure
                        name="Simulations"
                        value={`${trace.iterationsCompleted} of ${trace.iterationsRequested}`}
                    />
                    {/* Issue #10470 — a decision that kept some does not replay
                        from its board alone (ADR 0185). */}
                    {!!trace.iterationsKept && (
                        <AiFigure
                            name="Kept from the last decision"
                            value={`${trace.iterationsKept}`}
                        />
                    )}
                    {/* Issue #10472 — the decision also depends on how long
                        the human took. */}
                    {trace.ponder && (
                        <AiFigure
                            name="Kept from your turn to think"
                            value={`${trace.ponder.kept} of ${trace.ponder.iterations}`}
                        />
                    )}
                    <AiFigure
                        name="Stopped because"
                        value={STOP_SENTENCES[trace.stoppedBy]}
                    />
                    <AiFigure
                        name="Time"
                        value={`${Math.round(trace.elapsedMs)} ms`}
                    />
                    <AiFigure name="Decided by" value={trace.mechanism} />
                    {trace.selectionRule && (
                        <AiFigure
                            name="Search rule"
                            value={trace.selectionRule}
                        />
                    )}
                </dl>
                {trace.candidates.map((cand, i) => (
                    <AiCandidateRow
                        key={`${cand.label}-${i}`}
                        cand={cand}
                        played={played}
                        suggested={cand.label === trace.playbook?.proposal}
                    />
                ))}
            </div>
        </details>
    );
}
