import { Bug } from "lucide-react";
import { requestBugReport } from "~/lib/bug-report-requests";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/**
 * "Report a problem" in the card preview (issue #9162): visible to EVERY
 * viewer, not the admin-only Engine view, and opening the in-app bug report
 * (never GitHub) with this card as its subject. Same bug icon as
 * `BugReportButton`, so the two read as one affordance.
 */
export default function CardPreviewReportButton({
    cardName,
    cardId,
}: {
    cardName: string;
    cardId?: string | null;
}) {
    return (
        <ControlTooltip
            label="Report a problem"
            trigger={
                <Button
                    variant="ghost"
                    size="small"
                    type="button"
                    data-preview-report
                    aria-label={`Report a problem with ${cardName}`}
                    onClick={() => requestBugReport({ cardName, cardId })}
                    className="gap-1"
                >
                    <Bug className="h-3.5 w-3.5" aria-hidden />
                    Report a problem
                </Button>
            }
        />
    );
}
