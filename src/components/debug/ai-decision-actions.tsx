// What a tester can do about one bot decision: judge it, or report it.

import { useMemo, useState } from "react";
import { Button } from "~/components/ui/button";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { markAiTraceJudged, traceQuizSubject } from "~/lib/ai/trace-store";
import { requestAnomalyReport } from "~/lib/ai/anomaly-report";
import { decisionEvidence } from "~/lib/ai/decision-evidence";
import AiDecisionVerdictQuiz from "./ai-decision-verdict-quiz";

export default function AiDecisionActions({
    record,
}: {
    record: AiTraceRecord;
}) {
    const [quizOpen, setQuizOpen] = useState(false);
    const quizSubject = useMemo(() => traceQuizSubject(record), [record]);
    return (
        <>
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
                    <Button
                        variant="secondary"
                        onClick={() => setQuizOpen((open) => !open)}
                        disabled={quizOpen}
                    >
                        Judge this move
                    </Button>
                )}
                <Button
                    variant="destructive"
                    onClick={() =>
                        requestAnomalyReport(record, decisionEvidence(record))
                    }
                >
                    Report anomaly
                </Button>
            </div>

            {quizOpen && !record.judged && (
                // Its own line under the buttons it opens from.
                <div className="min-w-0 basis-full">
                    <AiDecisionVerdictQuiz
                        subject={quizSubject}
                        onJudged={(author) =>
                            markAiTraceJudged(record.id, author)
                        }
                        onClose={() => setQuizOpen(false)}
                    />
                </div>
            )}
        </>
    );
}
