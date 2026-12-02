import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import type { JudgeRuling } from "@convex/verdictResolutions";
import type { ModelMove } from "./verdict-review-model";

type Ruling = JudgeRuling["ruling"];

const RECORDED_TEXT: Record<Ruling, string> = {
    owner: "Recorded: your answer stands, kept as Guideline material.",
    model: "Recorded: the corrected Verdict and its resolution. The next verdicts:exam puts it on the exam in the old one's place.",
    both: "Recorded: both moves stand — graded Preferred with the model's move accepted, or Indifferent when your answer only ruled the model's move out. The next verdicts:exam reads the grade.",
};

/**
 * Rule one owner–model disagreement (PRD issue #11330, ADR 0187), three ways:
 *
 * - "I was right": the Verdict is unchanged; the note (optional) and the
 *   model's move and reasoning are kept as Play Guideline material.
 * - "The model was right": ONE act writes the corrected Verdict and the
 *   Verdict Resolution accepting it over the answer on record, with the
 *   reason. The old Verdict stays in the Verdict Store; the next
 *   `verdicts:exam` puts the corrected one in its place on the exam.
 * - "Both stand": the Verdict is unchanged; the owner attests it again with
 *   the Verdict Grade Preferred and the model's move as an accepted
 *   alternative, so every agreement measure counts that move as agreement
 *   from the next promotion on. The note is optional.
 *
 * With several model moves (one per pass that disagreed), the one conceded
 * to (or accepted) is chosen. Disabled while a ruling is in flight, and after one lands.
 */
export default function VerdictDisagreementRuling({
    verdictId,
    modelMoves,
    model,
    promptVersion,
    onRuled,
}: {
    verdictId: string;
    modelMoves: readonly ModelMove[];
    model: string;
    promptVersion: string;
    onRuled: () => void;
}) {
    const recordOwner = useMutation(api.verdictResolutions.recordOwnerRuling);
    const concede = useAction(api.verdictReviewActions.concedeToModel);
    const bothStand = useAction(api.verdictReviewActions.bothStand);
    const [chosen, setChosen] = useState(0);
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState(false);
    const [recorded, setRecorded] = useState<Ruling | null>(null);
    const [error, setError] = useState<string | null>(null);
    const move = modelMoves[chosen] ?? modelMoves[0];
    const provenance = {
        modelMove: move.move,
        modelReasoning: move.reasoning,
        model,
        promptVersion,
    };

    async function rule(ruling: Ruling) {
        if (saving || recorded !== null) return;
        if (ruling === "model" && note.trim() === "") {
            setError("Say why the answer on record is wrong.");
            return;
        }
        setSaving(true);
        setError(null);
        try {
            if (ruling === "owner") {
                await recordOwner({
                    verdictId,
                    ...(note.trim() ? { note: note.trim() } : {}),
                    ...provenance,
                });
            } else if (ruling === "both") {
                await bothStand({
                    verdictId,
                    acceptedIndexes: move.rightIndexes,
                    ...(note.trim() ? { note: note.trim() } : {}),
                    ...provenance,
                });
            } else {
                await concede({
                    verdictId,
                    rightIndexes: move.rightIndexes,
                    reason: note.trim(),
                    ...provenance,
                });
            }
            setRecorded(ruling);
            onRuled();
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : "The ruling was refused"
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <form
            aria-label="Rule this disagreement"
            className="flex flex-col gap-3 rounded-sm border border-border-accent/40 p-3"
            onSubmit={(event) => event.preventDefault()}
        >
            {modelMoves.length > 1 && (
                <fieldset
                    className="flex flex-col gap-1"
                    disabled={saving || recorded !== null}
                >
                    <legend className="text-label">The model's move</legend>
                    {modelMoves.map((m, index) => (
                        <label
                            key={m.rightIndexes.join()}
                            className="flex items-center gap-2 text-sm text-text"
                        >
                            <input
                                type="radio"
                                name={`model-move-${verdictId}`}
                                checked={chosen === index}
                                onChange={() => setChosen(index)}
                            />
                            {m.move} (pass {m.pass})
                        </label>
                    ))}
                </fieldset>
            )}
            <label className="flex flex-col gap-1 text-sm text-text">
                Note — the reason if the model was right, optional otherwise
                <textarea
                    rows={2}
                    disabled={saving || recorded !== null}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    className="input-field w-full px-2 py-1 text-sm"
                />
            </label>
            {error && (
                <p className="break-words text-xs text-danger-strong">
                    {error}
                </p>
            )}
            {recorded === null ? (
                <div className="flex flex-wrap gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void rule("owner")}
                    >
                        I was right
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        disabled={saving}
                        onClick={() => void rule("model")}
                    >
                        The model was right
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void rule("both")}
                    >
                        Both stand
                    </Button>
                </div>
            ) : (
                <p className="text-sm text-text-muted">
                    {RECORDED_TEXT[recorded]}
                </p>
            )}
        </form>
    );
}
