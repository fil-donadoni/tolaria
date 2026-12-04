import { useState } from "react";
import type {
    ReviewPosition,
    ReviewRuling,
    ReviewRulingKind,
} from "@convex/gre/ai/playbook/reviewFile";
import { candidateIndexOf } from "@convex/gre/ai/playbook/reviewFile";
import { Button } from "@/components/ui/button";

/**
 * Rule one Synthetic Verdict (issue #11779), the disagreement review's three
 * ways: the model was right; another move is right (the candidate picked
 * here); both stand (the model's move and the one picked). The note is
 * optional. Nothing is sent anywhere: the ruling goes to the page's state
 * and into the file the owner downloads.
 */
export default function PlaybookReviewRuling({
    position,
    ruling,
    onRule,
}: {
    position: ReviewPosition;
    ruling: ReviewRuling | undefined;
    onRule: (ruling: ReviewRuling) => void;
}) {
    const modelAt = candidateIndexOf(
        position.candidates,
        position.model.verdictIndexes
    );
    const others = position.candidates
        .map((c, i) => ({ ...c, i }))
        .filter((c) => c.i !== modelAt);
    const ownerAt =
        ruling?.ownerIndexes === undefined
            ? -1
            : candidateIndexOf(position.candidates, ruling.ownerIndexes);
    const [picked, setPicked] = useState(
        ownerAt >= 0 ? ownerAt : (others[0]?.i ?? -1)
    );
    const [note, setNote] = useState(ruling?.note ?? "");

    function rule(kind: ReviewRulingKind) {
        const trimmed = note.trim();
        onRule({
            positionId: position.positionId,
            ruling: kind,
            ...(kind === "model"
                ? {}
                : { ownerIndexes: position.candidates[picked].verdictIndexes }),
            ...(trimmed ? { note: trimmed } : {}),
        });
    }

    return (
        <form
            aria-label="Rule this Synthetic Verdict"
            className="flex flex-col gap-3 rounded-sm border border-border-accent/40 p-3"
            onSubmit={(event) => event.preventDefault()}
        >
            {others.length > 0 && (
                <fieldset className="flex flex-col gap-1">
                    <legend className="text-label">
                        Your move, for "another move" or "both stand"
                    </legend>
                    {others.map((c) => (
                        <label
                            key={c.i}
                            className="flex items-center gap-2 text-sm text-text"
                        >
                            <input
                                type="radio"
                                name={`owner-move-${position.positionId}`}
                                checked={picked === c.i}
                                onChange={() => setPicked(c.i)}
                            />
                            <span className="break-words">{c.label}</span>
                        </label>
                    ))}
                </fieldset>
            )}
            <label className="flex flex-col gap-1 text-sm text-text">
                Note (optional)
                <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={2}
                    className="rounded-sm border border-border-subtle bg-surface p-2 text-sm"
                />
            </label>
            <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => rule("model")}>
                    The model was right
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={picked < 0}
                    onClick={() => rule("other")}
                >
                    Another move is right
                </Button>
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={picked < 0}
                    onClick={() => rule("both")}
                >
                    Both stand
                </Button>
            </div>
        </form>
    );
}
