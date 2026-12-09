import {
    DECK_CREATION_FORMATS,
    FORMAT_RULES,
    type FormatId,
} from "@convex/formats";
import SelectField from "~/components/ui/select-field";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface FormatSelectProps {
    value: FormatId;
    // When read-only, the Format is fixed and rendered as a static label instead
    // of a control. Two causes: the deck already exists (immutable, ADR 0036), or
    // a Cube is selected — Cube and Format are mutually exclusive, so an active
    // Cube pins the Format to Freeform and locks the control (`lockedReason`).
    readOnly: boolean;
    // Overrides the read-only label's tooltip. Used to explain a Cube-driven lock
    // ("forced to Freeform while a cube is selected") vs the default immutability.
    lockedReason?: string;
    onChange: (format: FormatId) => void;
}

/**
 * The deck Format picker (PRD #509, ADR 0036). Required at creation; immutable
 * once chosen. In create mode it renders a `<select>` sourced from the code-side
 * `FORMAT_RULES` registry; in edit mode (or while a Cube is selected) it shows
 * the chosen Format read-only.
 */
export default function FormatSelect({
    value,
    readOnly,
    lockedReason,
    onChange,
}: FormatSelectProps) {
    if (readOnly) {
        return (
            <div className="flex items-center gap-2 text-sm">
                <span className="type-label text-text-muted">Format</span>
                <ControlTooltip
                    label={
                        lockedReason ??
                        "Format is chosen at creation and cannot be changed"
                    }
                    trigger={
                        <span className="rounded-sm border border-border-subtle/40 bg-surface/60 px-2 py-1 text-text">
                            {FORMAT_RULES[value].label}
                        </span>
                    }
                />
            </div>
        );
    }

    return (
        <label className="flex items-center gap-2 text-sm">
            <span className="type-label text-text-muted">Format</span>
            <SelectField<FormatId>
                value={value}
                onValueChange={onChange}
                options={DECK_CREATION_FORMATS.map((id) => ({
                    value: id,
                    label: FORMAT_RULES[id].label,
                }))}
                className="w-auto"
                aria-label="Deck format"
            />
        </label>
    );
}
