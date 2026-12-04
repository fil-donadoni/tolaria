import { useState } from "react";
import type { ReviewVerdict } from "@convex/verdictReview";
import type { JudgeRuling } from "@convex/verdictResolutions";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import VerdictDisagreementPosition from "./verdict-disagreement-position";
import VerdictDisagreementRuling from "./verdict-disagreement-ruling";
import { rulingLabel, type JudgeDisagreement } from "./verdict-review-model";

/**
 * One owner–model disagreement opened (PRD issue #11330): the rebuilt board,
 * the player's answer on record, each move the model made instead with its
 * reasoning, and the ruling — or the one already given. A standing "I was
 * right" can be changed: it wrote nothing but the ruling row, so a newer
 * ruling supersedes it with nothing to undo. "The model was right" and "both
 * stand" each wrote a Verdict Store object and stay final here. While the
 * Verdicts are still being opened (`verdictLoading`), a missing one is
 * pending, not absent: a loader stands in, never the "not in the store"
 * refusal.
 */
export default function VerdictDisagreementDetail({
    disagreement,
    verdict,
    verdictLoading,
    ruling,
    model,
    promptVersion,
    onBack,
    onRuled,
}: {
    disagreement: JudgeDisagreement;
    verdict: ReviewVerdict | undefined;
    verdictLoading: boolean;
    ruling: JudgeRuling | undefined;
    model: string;
    promptVersion: string;
    onBack: () => void;
    onRuled: (ruling: JudgeRuling["ruling"]) => void;
}) {
    const [changing, setChanging] = useState(false);
    const showForm = ruling === undefined || changing;
    return (
        <section
            data-testid="verdict-disagreement-detail"
            className="flex min-w-0 flex-col gap-4"
        >
            <div>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onBack}
                >
                    Back to the disagreements
                </Button>
            </div>
            {verdict === undefined && verdictLoading ? (
                <p
                    role="status"
                    data-testid="verdict-disagreement-loading"
                    className="flex items-center gap-2 text-sm text-text-muted"
                >
                    <Loader2
                        aria-hidden
                        className="size-4 animate-spin motion-reduce:animate-none"
                    />
                    Opening the Verdict…
                </p>
            ) : verdict === undefined ? (
                <p className="text-sm text-danger-strong">
                    The Verdict {disagreement.verdictId} is not in the store
                    this deployment reads: its board cannot be shown or ruled.
                </p>
            ) : (
                <VerdictDisagreementPosition verdict={verdict} />
            )}
            {disagreement.modelMoves.map((m) => (
                <article
                    key={m.rightIndexes.join()}
                    data-testid="verdict-model-move"
                    className="flex min-w-0 flex-col gap-1 rounded-sm border border-border-subtle p-3"
                >
                    <h3 className="text-sm font-semibold text-text">
                        The model's move (pass {m.pass}): {m.move}
                    </h3>
                    <p className="whitespace-pre-wrap break-words text-sm text-text-muted">
                        {m.reasoning || "No reasoning was recorded."}
                    </p>
                </article>
            ))}
            {ruling !== undefined && (
                <p className="break-words text-sm text-text">
                    {rulingLabel(ruling)}
                    {ruling.note ? ` — ${ruling.note}` : ""}
                </p>
            )}
            {ruling?.ruling === "owner" && !changing && (
                <div>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setChanging(true)}
                    >
                        Change ruling
                    </Button>
                </div>
            )}
            {showForm && verdict !== undefined && (
                <VerdictDisagreementRuling
                    verdictId={disagreement.verdictId}
                    modelMoves={disagreement.modelMoves}
                    model={model}
                    promptVersion={promptVersion}
                    onRuled={onRuled}
                />
            )}
        </section>
    );
}
