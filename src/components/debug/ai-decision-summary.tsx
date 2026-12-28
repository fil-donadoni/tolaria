// One bot decision, read in plain language (issue #3404, PRD #3397).
//
// The order is deliberate (issue #15005): what it played, what the Playbook
// suggested, what the search made of the moves — then, and only behind a
// disclosure, the numbers.

import { Star } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { useMemo, useState } from "react";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { markAiTraceJudged, traceQuizSubject } from "~/lib/ai/trace-store";
import { requestAnomalyReport } from "~/lib/ai/anomaly-report";
import AiDecisionNumbers from "./ai-decision-numbers";
import AiDecisionPlaybook from "./ai-decision-playbook";
import AiDecisionSearch from "./ai-decision-search";
import AiDecisionVerdictQuiz from "./ai-decision-verdict-quiz";
import DebugButton from "./debug-button";

export default function AiDecisionSummary({
    record,
}: {
    record: AiTraceRecord;
}) {
    const [quizOpen, setQuizOpen] = useState(false);
    const quizSubject = useMemo(() => traceQuizSubject(record), [record]);
    const { trace, via } = record;

    return (
        <div className="type-secondary flex min-w-0 flex-col gap-2 rounded-control border border-border-subtle p-2">
            <div className="flex items-baseline justify-between gap-2">
                {/* `break-words`, not `truncate`: this is the most important
                    line in the box and a move label is a sentence ("Cast
                    Lightning Bolt targeting Grizzly Bears") — clipping it in a
                    400px phone sheet cuts exactly the half that says which
                    move was taken. */}
                <span className="type-body min-w-0 font-semibold break-words text-text">
                    <Star
                        aria-label="Played"
                        className="mr-1 inline size-3 fill-current text-signal-self"
                    />
                    {trace.chosen}
                </span>
                {via !== "worker" && (
                    // The degraded path (issue #3040): the Worker was gone, so
                    // the search ran on the main thread under whatever budget
                    // survived. A decision taken there is not evidence about
                    // the bot's preferences in the way a normal one is.
                    <ControlTooltip
                        label="This decision did not come from the Brain worker — it ran inline on the main thread, because the worker was unavailable, had exhausted its respawn budget, or does not exist in this environment."
                        trigger={
                            <span className="shrink-0 rounded-sm border border-signal-pending px-1 text-signal-pending">
                                fallback
                            </span>
                        }
                    />
                )}
            </div>

            {/* ADR 0187 Decision 2 — what the Playbook proposed, when one
                was consulted. */}
            {trace.playbook && <AiDecisionPlaybook playbook={trace.playbook} />}
            <AiDecisionSearch trace={trace} />
            <AiDecisionNumbers trace={trace} />

            {/* Judging and reporting are the same gesture from the same place
                (issue #3405): the tester is already looking at the decision,
                and asking them to find a second surface to say something about
                it is how a blunder stays unreported. */}
            <div className="flex flex-wrap items-center gap-1">
                {record.judged ? (
                    <span className="text-signal-self">
                        Judged
                        {record.judged.author
                            ? ` by ${record.judged.author}`
                            : ""}
                    </span>
                ) : (
                    <DebugButton
                        onClick={() => setQuizOpen((open) => !open)}
                        disabled={quizOpen}
                    >
                        Judge this move
                    </DebugButton>
                )}
                <DebugButton onClick={() => requestAnomalyReport(record)}>
                    Report anomaly
                </DebugButton>
            </div>

            {quizOpen && !record.judged && (
                <AiDecisionVerdictQuiz
                    subject={quizSubject}
                    onJudged={(author) => markAiTraceJudged(record.id, author)}
                    onClose={() => setQuizOpen(false)}
                />
            )}
        </div>
    );
}
