import { requestBugReport } from "~/lib/bug-report-requests";
import { OVERFLOW_ROW_CLASS } from "~/components/chrome/overflow-row-class";
import { cn } from "~/lib/utils";

/**
 * "Report a bug" as a popover row: the trigger's home on a phone (issue
 * #12679), where nothing may float over the page. `onSelect` closes the menu,
 * and runs first: the dialog belongs to the router-root `BugReportHost`, not
 * to the menu it was asked from.
 */
export default function BugReportMenuItem({
    onSelect,
}: {
    onSelect: () => void;
}) {
    return (
        <button
            type="button"
            onClick={() => {
                onSelect();
                requestBugReport();
            }}
            className={cn(OVERFLOW_ROW_CLASS, "w-full text-left")}
        >
            Report a bug
        </button>
    );
}
