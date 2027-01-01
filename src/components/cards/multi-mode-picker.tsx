// surface-form: focused-choice
import { useState } from "react";
import ModesCList from "~/components/ui/focused-choice-prototype/modes-c-list";
import { useProtoVariant } from "~/components/ui/focused-choice-prototype/proto-store";
import type { Color, ModeOption } from "@convex/cards/types";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import MultiModeRow from "~/components/cards/multi-mode-row";
import {
    canAddModePick,
    canConfirmModePicks,
    chosenModeIdsFromCounts,
    modePawprintCost,
    modePickerHeading,
    modePickerShortfallNote,
    spentPawprints,
    type ModePickerConstraint,
} from "~/lib/mode-picker-constraint";

type MultiModePickerProps = {
    modes: ReadonlyArray<ModeOption & { color?: Color }>;
    cardName: string;
    /** PROTOTYPE (issue #15260). */
    cardId?: string;
    constraint: ModePickerConstraint;
    /** The chosen ids in printed order, repeats consecutive (CR 700.2d). */
    onConfirm: (modeIds: string[]) => void;
    onCancel: () => void;
};

/** CR 700.2a / 700.2d (ADR 0094, issue #2264) — the mode picker for a mode
 *  list that declares a `ModeSelection`. Unlike the single-mode picker it does
 *  not commit on the first click: the player builds the pick (a counter per
 *  mode when repeats are allowed), the header states the declared count, and
 *  Confirm stays disabled until the count is met — or, under a CR 609.3
 *  shortfall, until every mode that CAN be chosen has been. */
export default function MultiModePicker({
    modes,
    cardName,
    cardId,
    constraint,
    onConfirm,
    onCancel,
}: MultiModePickerProps) {
    const { collapsed, collapse } = useLocalFocusedChoice("Modes");
    const [counts, setCounts] = useState<Record<string, number>>({});
    const step = (modeId: string, delta: number) =>
        setCounts((prev) => ({
            ...prev,
            [modeId]: Math.max(0, (prev[modeId] ?? 0) + delta),
        }));
    const shortfallNote = modePickerShortfallNote(constraint);
    const canConfirm = canConfirmModePicks(constraint, counts);

    const proto = useProtoVariant();
    if (proto === "C" && constraint.repeats) {
        const picked = Object.values(counts).reduce((a, b) => a + b, 0);
        return (
            <FocusedChoice
                collapsed={collapsed}
                onCollapse={collapse}
                title={cardName}
                subtitle={`${modePickerHeading(constraint)}. You may choose the same mode more than once.`}
                counter={`${picked} of ${constraint.max}`}
                cancel={{ label: "Cancel", onClick: onCancel }}
                confirm={{
                    label: "Confirm",
                    disabled: !canConfirm,
                    onClick: () =>
                        onConfirm(chosenModeIdsFromCounts(modes, counts)),
                }}
            >
                <ModesCList
                    modes={modes}
                    counts={counts}
                    constraint={constraint}
                    onStep={step}
                    art={cardId}
                />
            </FocusedChoice>
        );
    }

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title={cardName}
            subtitle={
                constraint.repeats
                    ? `${modePickerHeading(constraint)} — you may choose the same mode more than once`
                    : modePickerHeading(constraint)
            }
            cancel={{ label: "Cancel", onClick: onCancel }}
            confirm={{
                label: "Confirm",
                disabled: !canConfirm,
                onClick: () =>
                    onConfirm(chosenModeIdsFromCounts(modes, counts)),
            }}
        >
            <div className="mx-auto flex w-full max-w-xl flex-col gap-1.5">
                {shortfallNote && (
                    <p data-mode-shortfall className="text-xs text-text-muted">
                        {shortfallNote}
                    </p>
                )}
                {constraint.pawprints && (
                    <p
                        data-mode-pawprint-budget
                        className="text-xs text-text-muted"
                    >
                        {`${spentPawprints(constraint, counts)} of ${constraint.pawprints.budget} pawprints spent`}
                    </p>
                )}
                {modes.map((mode) => (
                    <MultiModeRow
                        key={mode.id}
                        mode={mode}
                        count={counts[mode.id] ?? 0}
                        repeats={constraint.repeats}
                        legal={constraint.legalModeIds.includes(mode.id)}
                        canAdd={canAddModePick(constraint, counts, mode.id)}
                        pawprints={modePawprintCost(constraint, mode.id)}
                        onAdd={() => step(mode.id, 1)}
                        onRemove={() => step(mode.id, -1)}
                    />
                ))}
            </div>
        </FocusedChoice>
    );
}
