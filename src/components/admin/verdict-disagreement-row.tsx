import type { JudgeRuling } from "@convex/verdictResolutions";
import { rulingLabel, type JudgeDisagreement } from "./verdict-review-model";

/** One owner–model disagreement in the list: its Decision Class, the model's
 *  move, and whether it is ruled — enough to pick the one to open. */
export default function VerdictDisagreementRow({
    disagreement,
    ruling,
    onOpen,
}: {
    disagreement: JudgeDisagreement;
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
                <span className="break-words text-sm text-text">
                    Model:{" "}
                    {disagreement.modelMoves.map((m) => m.move).join(" / ")}
                </span>
            </button>
        </li>
    );
}
