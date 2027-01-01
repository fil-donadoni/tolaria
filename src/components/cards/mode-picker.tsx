import type { Color, ModeOption } from "@convex/cards/types";
import type { CardInstance } from "~/types/game";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import MultiModePicker from "~/components/cards/multi-mode-picker";
import type { ModePickerConstraint } from "~/lib/mode-picker-constraint";

/** What the picker renders: the shared {@link ModeOption} display surface, plus
 *  the OPTIONAL colour pip. `color` lives on `SpellMode`, not on the shared
 *  base — a colour choice (Prismatic Ward, Sleight of Mind) is a modal-SPELL
 *  concern, and `AbilityMode` (CR 602.2b, issue #1341) has no such half. The
 *  picker is shared by both, so it reads the field structurally rather than
 *  forcing it onto the base type. */
type PickerMode = ModeOption & { color?: Color };

type ModePickerProps = {
    modes: ReadonlyArray<PickerMode>;
    cardName: string;
    /** Drawn large beside a multi-select list. */
    card?: CardInstance;
    /** The card being cast, or whose ability is activated: the menu opens
     *  beside it. */
    anchor: Element | null;
    onSelect: (modeId: string) => void;
    /** Dismissed, or right after a pick. */
    onClose: () => void;
    /** ADR 0094 (issue #2264) — present when the mode list declares a
     *  `ModeSelection`: the picker becomes multi-select, sized by
     *  `constraint`, and commits through `onConfirm` instead of `onSelect`.
     *  Absent = pick exactly one, committed on the first click. */
    multiSelect?: {
        constraint: ModePickerConstraint;
        onConfirm: (modeIds: string[]) => void;
    };
};

export default function ModePicker({
    modes,
    card,
    cardName,
    anchor,
    onSelect,
    onClose,
    multiSelect,
}: ModePickerProps) {
    if (multiSelect) {
        return (
            <MultiModePicker
                modes={modes}
                card={card}
                cardName={cardName}
                constraint={multiSelect.constraint}
                onConfirm={multiSelect.onConfirm}
                onCancel={onClose}
            />
        );
    }
    return (
        <CardChoiceMenu
            items={modes.map((mode) => ({
                id: mode.id,
                oracleText: mode.color
                    ? `{${mode.color}} ${mode.label}`
                    : mode.label,
                hint: mode.oracleText,
            }))}
            anchor={anchor}
            title={cardName}
            onSelect={({ id }) => onSelect(id)}
            onClose={onClose}
        />
    );
}
