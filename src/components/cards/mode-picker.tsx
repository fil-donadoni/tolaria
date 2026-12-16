// surface-form: card-menu
import type { Color, ModeOption } from "@convex/cards/types";
import GameDialog from "~/components/ui/game-dialog";
import AnchoredPicker, {
    AnchoredPickerRow,
} from "@/components/ui/anchored-picker";
import ManaSymbol from "~/components/cards/mana-symbol";
import { formatOracleText } from "~/lib/oracle-text";
import MultiModePicker from "~/components/cards/multi-mode-picker";
import type { ModePickerConstraint } from "~/lib/mode-picker-constraint";
import { Button } from "~/components/ui/button";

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
    variant?: "dialog" | "portal";
    position?: { x: number; y: number };
    onSelect: (modeId: string) => void;
    onCancel: () => void;
    /** ADR 0094 (issue #2264) — present when the mode list declares a
     *  `ModeSelection`: the picker becomes multi-select, sized by
     *  `constraint`, and commits through `onConfirm` instead of `onSelect`.
     *  Absent = pick exactly one, committed on the first click. */
    multiSelect?: {
        constraint: ModePickerConstraint;
        onConfirm: (modeIds: string[]) => void;
    };
};

function ModeRow({
    mode,
    onSelect,
}: {
    mode: PickerMode;
    onSelect: (id: string) => void;
}) {
    return (
        <Button
            variant="ghost"
            key={mode.id}
            type="button"
            onClick={() => onSelect(mode.id)}
            className="flex-col items-start gap-0.5 px-3 py-2.5 text-left font-sans tracking-normal whitespace-normal hover:border-border-strong"
        >
            <span className="flex items-center gap-1.5 type-body font-medium text-text">
                {mode.color && (
                    <ManaSymbol symbol={mode.color} className="size-4" />
                )}
                {formatOracleText(mode.label)}
            </span>
            <span className="text-xs text-text-disabled">
                {formatOracleText(mode.oracleText)}
            </span>
        </Button>
    );
}

function ModePickerPortal({
    modes,
    cardName,
    position,
    onSelect,
    onCancel,
}: ModePickerProps & { position: { x: number; y: number } }) {
    return (
        <AnchoredPicker
            position={position}
            rowCount={modes.length}
            onCancel={onCancel}
            title={cardName}
        >
            {modes.map((mode) => (
                <AnchoredPickerRow
                    key={mode.id}
                    onSelect={() => onSelect(mode.id)}
                >
                    <span className="flex items-center gap-1.5 type-body font-medium text-text">
                        {mode.color && (
                            <ManaSymbol
                                symbol={mode.color}
                                className="size-4"
                            />
                        )}
                        {formatOracleText(mode.label)}
                    </span>
                    <span className="text-xs text-text-disabled">
                        {formatOracleText(mode.oracleText)}
                    </span>
                </AnchoredPickerRow>
            ))}
        </AnchoredPicker>
    );
}

export default function ModePicker({
    modes,
    cardName,
    variant = "dialog",
    position,
    onSelect,
    onCancel,
    multiSelect,
}: ModePickerProps) {
    if (multiSelect) {
        return (
            <MultiModePicker
                modes={modes}
                cardName={cardName}
                constraint={multiSelect.constraint}
                onConfirm={multiSelect.onConfirm}
                onCancel={onCancel}
            />
        );
    }
    if (variant === "portal" && position) {
        return (
            <ModePickerPortal
                modes={modes}
                cardName={cardName}
                position={position}
                onSelect={onSelect}
                onCancel={onCancel}
            />
        );
    }

    return (
        <GameDialog
            open
            onOpenChange={(open) => {
                if (!open) onCancel();
            }}
            title={cardName}
            dismissable
        >
            <div className="flex flex-col gap-1.5 mt-2">
                {modes.map((mode) => (
                    <ModeRow key={mode.id} mode={mode} onSelect={onSelect} />
                ))}
            </div>
        </GameDialog>
    );
}
