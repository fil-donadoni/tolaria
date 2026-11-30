import type { JudgeRuling } from "@convex/verdictResolutions";
import { dateLabel } from "./verdict-review-model";

/** The disagreements ruled "I was right": the material a Play Guideline is
 *  drafted from (PRD issue #11330 story 7) — the model's move, its
 *  reasoning, and the note on why it was wrong. */
export default function VerdictGuidelineMaterial({
    material,
}: {
    material: readonly JudgeRuling[];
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
                    No disagreement has been ruled "I was right" yet.
                </span>
            ) : (
                <ul className="flex flex-col gap-2">
                    {material.map((r) => (
                        <li
                            key={r._id}
                            className="flex min-w-0 flex-col gap-0.5 rounded-sm border border-border-subtle/40 p-2 text-sm"
                        >
                            <span className="break-words text-text">
                                The model played {r.modelMove}
                                {r.note ? ` — ${r.note}` : ""}
                            </span>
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
