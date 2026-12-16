// surface-form: card-menu
import type { Color, ManaCost } from "~/types/cards";
import { colors } from "~/types/cards";
import { getColorOverrideDisplay } from "~/lib/color-override";
import AnchoredPicker, {
    AnchoredPickerRow,
} from "@/components/ui/anchored-picker";

type ManaChoicePickerProps = {
    choices: ManaCost[];
    /** Anchor point (mouse coords). Omitted when the picker is opened without a
     *  pointer event (e.g. from the ability menu) — `AnchoredPicker` then
     *  centres it on screen instead of pinning to the top-left corner. */
    position?: { x: number; y: number };
    /** Index-aligned with `choices`: whether picking that row sacrifices the
     *  source (CR 605.3a, issue #3630). Omitted when no row does. */
    sacrificeFlags?: readonly boolean[];
    /** Index-aligned with `choices`: what picking that row costs beyond the tap
     *  ("Pay 1 life", "1 damage to you"), null for a free row (CR 605.3a, issue
     *  #12571). Two rows may produce the same mana at different prices. */
    costLabels?: readonly (string | null)[];
    onSelect: (index: number) => void;
    onCancel: () => void;
};

// A choice may be a single pip ({B:2}) or a multi-colour combination
// ({U:1,B:1}). Expand every coloured pip so the row shows the full mana it
// produces, not just the first.
function expandPips(cost: ManaCost): Color[] {
    return colors.flatMap((c) => Array.from({ length: cost[c] ?? 0 }, () => c));
}

// Accessible name for a set of pips — "White", "Blue + Black", collapsing a
// repeated colour ("White x2") so a fixed {W}{W} option reads as one clause
// instead of a stutter. The row shows the symbols alone (the owner's call: the
// colour name beside its pip is redundant); this string is the button's
// `aria-label` only. `getColorOverrideDisplay` is the same colour-name
// primitive `preview-body.ts` already uses for the card-preview panel.
function optionLabel(pips: Color[]): string {
    if (!pips.length) return "No mana";
    const names = pips.map((c) => getColorOverrideDisplay([c])?.name ?? c);
    const counted = new Map<string, number>();
    for (const n of names) counted.set(n, (counted.get(n) ?? 0) + 1);
    return [...counted.entries()]
        .map(([n, count]) => (count > 1 ? `${n} x${count}` : n))
        .join(" + ");
}

export default function ManaChoicePicker({
    choices,
    position,
    sacrificeFlags,
    costLabels,
    onSelect,
    onCancel,
}: ManaChoicePickerProps) {
    return (
        <AnchoredPicker
            position={position}
            rowCount={choices.length}
            onCancel={onCancel}
        >
            {choices.map((cost, i) => {
                const pips = expandPips(cost);
                const costLabel = costLabels?.[i] ?? null;
                const pipLabel = optionLabel(pips);
                const label = costLabel
                    ? `${pipLabel}, ${costLabel}`
                    : pipLabel;
                return (
                    <AnchoredPickerRow
                        key={i}
                        onSelect={() => onSelect(i)}
                        aria-label={label}
                        className="flex-row items-center gap-2"
                    >
                        <span className="flex shrink-0 items-center gap-0.5">
                            {pips.length ? (
                                pips.map((c, p) => (
                                    <img
                                        key={p}
                                        src={`/img/symbols/${c}.svg`}
                                        alt={c}
                                        className="size-6 shrink-0"
                                    />
                                ))
                            ) : (
                                <span className="flex size-6 items-center justify-center text-xs font-semibold text-text/80">
                                    0
                                </span>
                            )}
                        </span>
                        {costLabel && (
                            <span className="text-xs text-text/70">
                                {costLabel}
                            </span>
                        )}
                        {sacrificeFlags?.[i] && (
                            <span className="text-xs text-text/70">
                                Sacrifice
                            </span>
                        )}
                    </AnchoredPickerRow>
                );
            })}
        </AnchoredPicker>
    );
}
