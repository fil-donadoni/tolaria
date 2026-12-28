import { dateLabel, type GuidelineMaterialRow } from "./verdict-review-model";
import { withSymbols } from "~/lib/oracle-text";

/** The standing rulings a Play Guideline is drafted from (PRD issue #11330
 *  story 7): every "I was right", and every other ruling whose note carries
 *  the owner's reasoning — each with its kind, the note, the model's move
 *  and reasoning, and the corrected Verdict when the ruling wrote one. */
export default function VerdictGuidelineMaterial({
    material,
}: {
    material: readonly GuidelineMaterialRow[];
}) {
    return (
        <section
            data-testid="verdict-guideline-material"
            className="flex min-w-0 flex-col gap-2"
        >
            <h3 className="text-label">
                Guideline material ({material.length})
            </h3>
            {material.length === 0 ? (
                <span className="text-sm text-text-disabled">
                    No ruling is Guideline material yet: an "I was right", or
                    any ruling with a note.
                </span>
            ) : (
                <ul className="flex flex-col gap-2">
                    {material.map((r) => (
                        <li
                            key={r._id}
                            data-testid="verdict-guideline-material-row"
                            className="flex min-w-0 flex-col gap-0.5 rounded-sm border border-border-subtle/40 p-2 text-sm"
                        >
                            <span className="text-xs font-medium text-text-muted">
                                {r.kind}
                            </span>
                            {r.note ? (
                                <span className="break-words text-text">
                                    {r.note}
                                </span>
                            ) : null}
                            <span className="break-words text-text">
                                The model played {withSymbols(r.modelMove)}
                            </span>
                            <span className="break-words text-xs text-text-muted">
                                {r.modelReasoning}
                            </span>
                            {r.correctedVerdictId ? (
                                <span className="break-all text-xs text-text-muted">
                                    Corrected Verdict: {r.correctedVerdictId}
                                </span>
                            ) : null}
                            <span className="break-all text-xs text-text-muted">
                                {r.verdictId} · {r.model} ·{" "}
                                {dateLabel(r.createdAt)}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
