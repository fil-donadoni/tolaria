import type { ReviewPosition } from "@convex/playbookReviewFile";
import { modelAnswered } from "./playbook-review-model";

/** What the model said about the position; nothing on a blind file, where no
 *  model was asked. */
export default function PlaybookReviewReasoning({
    position,
}: {
    position: ReviewPosition;
}) {
    if (!modelAnswered(position)) return null;
    const { reasoning, factors, textsRead } = position.model;
    return (
        <article className="flex min-w-0 flex-col gap-1 border-t border-[var(--hairline)] pt-3">
            <h3 className="type-panel-title text-text">
                The model's reasoning
            </h3>
            <p className="whitespace-pre-wrap break-words type-body text-text-muted">
                {reasoning || "No reasoning was recorded."}
            </p>
            {factors.length > 0 && (
                <p className="break-words type-secondary text-text-muted">
                    Factors: {factors.join("; ")}
                </p>
            )}
            <p className="break-words type-secondary text-text-muted">
                Texts read: {textsRead.join(", ") || "none"}
            </p>
        </article>
    );
}
