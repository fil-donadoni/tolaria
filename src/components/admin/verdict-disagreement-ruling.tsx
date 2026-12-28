import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useAction, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import type { JudgeRuling } from "@convex/verdictResolutions";
import {
    RULING_KIND_TEXT,
    rulingMoves,
    type ModelMove,
} from "./verdict-review-model";
import { Checkbox } from "~/components/ui/checkbox";
import { Textarea } from "~/components/ui/textarea";
import { withSymbols } from "~/lib/oracle-text";

type Ruling = JudgeRuling["ruling"];

const RULING_BUTTONS: readonly {
    ruling: Ruling;
    label: string;
    variant: "primary" | "secondary";
}[] = [
    { ruling: "owner", label: RULING_KIND_TEXT.owner, variant: "secondary" },
    { ruling: "model", label: RULING_KIND_TEXT.model, variant: "primary" },
    { ruling: "both", label: RULING_KIND_TEXT.both, variant: "secondary" },
];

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
 * With several model moves (one per Judge run that disagreed), the ones conceded
 * to (or accepted) are ticked, the first by default: one ruling covers them
 * all, the union of their candidate indexes (issue #13820). With none ticked
 * every ruling is refused: each one records the moves it is about. While a
 * ruling is in flight the form is disabled and the pressed button spins; once it lands, `onRuled` hands the
 * ruling back (the panel closes the detail and says what was recorded).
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
    onRuled: (ruling: Ruling) => void;
}) {
    const recordOwner = useMutation(api.verdictResolutions.recordOwnerRuling);
    const concede = useAction(api.verdictReviewActions.concedeToModel);
    const bothStand = useAction(api.verdictReviewActions.bothStand);
    const [ticked, setTicked] = useState<number[]>([0]);
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState<Ruling | null>(null);
    const [error, setError] = useState<string | null>(null);
    const selection = rulingMoves(modelMoves, ticked);

    function toggle(index: number, on: boolean) {
        setTicked((was) =>
            on ? [...new Set([...was, index])] : was.filter((i) => i !== index)
        );
    }

    async function rule(ruling: Ruling) {
        if (saving !== null) return;
        if (selection === null) {
            setError("Tick the model's move this ruling is about.");
            return;
        }
        const provenance = {
            modelMove: selection.move,
            modelReasoning: selection.reasoning,
            model,
            promptVersion,
        };
        if (ruling === "model" && note.trim() === "") {
            setError("Say why the answer on record is wrong.");
            return;
        }
        setSaving(ruling);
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
                    acceptedIndexes: selection.indexes,
                    ...(note.trim() ? { note: note.trim() } : {}),
                    ...provenance,
                });
            } else {
                await concede({
                    verdictId,
                    rightIndexes: selection.indexes,
                    reason: note.trim(),
                    ...provenance,
                });
            }
            onRuled(ruling);
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : "The ruling was refused"
            );
            setSaving(null);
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
                    disabled={saving !== null}
                >
                    <legend className="text-label">
                        The model's moves this ruling is about
                    </legend>
                    {modelMoves.map((m, index) => (
                        <label
                            key={m.rightIndexes.join()}
                            className="flex items-center gap-2 text-sm text-text"
                        >
                            <Checkbox
                                checked={ticked.includes(index)}
                                disabled={saving !== null}
                                onCheckedChange={(on) => toggle(index, on)}
                            />
                            <span className="min-w-0 break-words">
                                {withSymbols(m.move)} (run {m.pass})
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
            <label className="flex flex-col gap-1 text-sm text-text">
                Note — the reason if the model was right, optional otherwise
                <Textarea
                    rows={2}
                    disabled={saving !== null}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                />
            </label>
            {error && (
                <p className="break-words text-xs text-danger-strong">
                    {error}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
                {RULING_BUTTONS.map((b) => (
                    <Button
                        key={b.ruling}
                        type="button"
                        variant={b.variant}
                        disabled={saving !== null}
                        aria-busy={saving === b.ruling}
                        onClick={() => void rule(b.ruling)}
                    >
                        {saving === b.ruling && (
                            <Loader2
                                aria-hidden
                                className="animate-spin motion-reduce:animate-none"
                            />
                        )}
                        {b.label}
                    </Button>
                ))}
                {saving !== null && (
                    <span role="status" className="text-xs text-text-muted">
                        Recording the ruling…
                    </span>
                )}
            </div>
        </form>
    );
}
