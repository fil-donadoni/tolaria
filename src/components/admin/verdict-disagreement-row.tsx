import type { ReviewVerdict } from "@convex/verdictReview";
import type { JudgeRuling } from "@convex/verdictResolutions";
import {
    disagreementTitle,
    rulingLabel,
    type JudgeDisagreement,
} from "./verdict-review-model";
import { withSymbols } from "~/lib/oracle-text";

/** One owner–model disagreement in the list: a title saying when the
 *  decision was owed and the two moves, its Decision Class and whether it is
 *  ruled — enough to pick the one to open. */
export default function VerdictDisagreementRow({
    disagreement,
    verdict,
    ruling,
    onOpen,
}: {
    disagreement: JudgeDisagreement;
    verdict: ReviewVerdict | undefined;
    ruling: JudgeRuling | undefined;
    onOpen: () => void;
}) {
    return (
        <li>
            <button
                type="button"
                data-testid="verdict-disagreement-row"
                onClick={onOpen}
                className="flex w-full min-w-0 flex-col gap-1 rounded-sm border border-border-subtle/40 p-3 text-left transition-colors hover:border-border-accent"
            >
                <span
                    data-testid="verdict-disagreement-title"
                    className="break-words text-sm font-semibold text-text"
                >
                    {withSymbols(disagreementTitle(disagreement, verdict))}
                </span>
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span
                        className={`text-xs font-semibold ${
                            ruling === undefined
                                ? "text-danger-strong"
                                : "text-signal-self"
                        }`}
                    >
                        {rulingLabel(ruling)}
                    </span>
                    <span className="text-xs text-text-muted">
                        {disagreement.decisionClass}
                    </span>
                </span>
            </button>
        </li>
    );
}
