// surface-form: focused-choice
import { useState } from "react";
import type { Color, ModeOption } from "@convex/cards/types";
import type { CardInstance } from "~/types/game";
import CardBesideList from "~/components/cards/card-beside-list";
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
    /** The card whose modes these are, drawn large. */
    card?: CardInstance | { id: string };
    cardName: string;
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
    card,
    cardName,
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

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title={cardName}
            subtitle={
                constraint.repeats
                    ? `${modePickerHeading(constraint)}. You may choose the same mode more than once.`
                    : modePickerHeading(constraint)
            }
            counter={
                // A pawprint list is bounded by its budget, stated below.
                constraint.pawprints
                    ? undefined
                    : `${chosenModeIdsFromCounts(modes, counts).length} of ${constraint.max}`
            }
            cancel={{ label: "Cancel", onClick: onCancel }}
            confirm={{
                label: "Confirm",
                disabled: !canConfirm,
                onClick: () =>
                    onConfirm(chosenModeIdsFromCounts(modes, counts)),
            }}
        >
            <CardBesideList card={card}>
                {shortfallNote && (
                    <p
                        data-mode-shortfall
                        className="type-secondary text-text-muted"
                    >
                        {shortfallNote}
                    </p>
                )}
                {constraint.pawprints && (
                    <p
                        data-mode-pawprint-budget
                        className="type-secondary text-text-muted"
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
            </CardBesideList>
        </FocusedChoice>
    );
}
