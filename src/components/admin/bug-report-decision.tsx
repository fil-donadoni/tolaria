// The Bot decision a report was opened from (issue #15034): the log "Copy
// decision" gives, on the private admin page only. Its position is read by
// `bun run bug-report:pull <id> --decision`, which lowers it to a scenario.
import { useState } from "react";
import type { ReportedBotDecision } from "@convex/bugReportConsent";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";

export default function BugReportDecision({
    decision,
}: {
    decision: ReportedBotDecision;
}) {
    const [copied, setCopied] = useState(false);
    const copy = () =>
        void copyText(decision.log).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    return (
        <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between">
                <span className="text-label">
                    Reported Bot decision
                    {decision.seq === undefined ? "" : ` · seq ${decision.seq}`}
                </span>
                <Button type="button" variant="secondary" onClick={copy}>
                    {copied ? "Copied!" : "Copy decision"}
                </Button>
            </div>
            <pre className="max-h-[60vh] overflow-auto rounded-sm border border-border-subtle p-2 font-mono text-xs whitespace-pre-wrap text-text">
                {decision.log}
            </pre>
        </div>
    );
}
