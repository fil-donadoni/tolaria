import { useRef } from "react";
import { cn } from "@/lib/utils";
import { ControlTooltip } from "./control-tooltip";

export type SegmentedControlOption<Value extends string> = {
    value: Value;
    label: React.ReactNode;
    /** One line saying what the segment does, shown in the shared tooltip. */
    hint?: string;
};

type SegmentedControlProps<Value extends string> = {
    /** `readonly` so a call site can pass a `const` literal array without a
     *  cast — the component only ever reads it. */
    options: readonly SegmentedControlOption<Value>[];
    value: Value;
    onChange: (value: Value) => void;
    /** Accessible name for the group (WAI-ARIA radiogroup pattern) — every
     *  call site names what the segments choose ("Filter by card type"),
     *  never a generic default. */
    ariaLabel: string;
    /** Disables every segment (e.g. while a submit is in flight) — the group
     *  stays in the accessibility tree, just non-interactive, matching how
     *  `Button` disables rather than unmounting. */
    disabled?: boolean;
    className?: string;
};

/**
 * Shared segmented-control primitive (ADR 0103 §5/§22, issue #2729).
 *
 * `.segment-pill` / `.segment-active` / `.segment-inactive` (`index.css`,
 * issue #2723) are already the v4 "dark field, hairline, accent focus ring"
 * recipe every segmented control in the app paints with — but there was no
 * shared COMPONENT wrapping them: the lobby controls
 * (`games-format-selector.tsx`, `play-mode-selector.tsx`) hand-roll `role="radiogroup"`/`role="radio"`
 * markup on `bg-accent`/`bg-surface-elevated` directly, each with click-only
 * selection and no roving tabindex. This component is the WAI-ARIA APG radio
 * group pattern (`https://www.w3.org/WAI/ARIA/apg/patterns/radio/`) on top of
 * the same three CSS classes: one tab stop for the group, `ArrowLeft`/
 * `ArrowRight` moving AND selecting between segments, `aria-checked` mirroring
 * the selected value.
 *
 * Every pill choice in the app reaches for this (issue #11628 moved the
 * lobby, deckbuilder and draft ones onto it).
 */
export default function SegmentedControl<Value extends string>({
    options,
    value,
    onChange,
    ariaLabel,
    disabled = false,
    className,
}: SegmentedControlProps<Value>) {
    const groupRef = useRef<HTMLDivElement>(null);

    const focusSegmentAt = (index: number) => {
        const buttons =
            groupRef.current?.querySelectorAll<HTMLButtonElement>(
                '[role="radio"]'
            );
        buttons?.[index]?.focus();
    };

    const handleKeyDown = (
        event: React.KeyboardEvent<HTMLButtonElement>,
        index: number
    ) => {
        if (disabled) return;
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 1 : -1;
        const nextIndex = (index + delta + options.length) % options.length;
        onChange(options[nextIndex].value);
        focusSegmentAt(nextIndex);
    };

    return (
        <div
            ref={groupRef}
            role="radiogroup"
            aria-label={ariaLabel}
            aria-disabled={disabled || undefined}
            className={cn(
                "inline-flex items-center gap-1 rounded-sm border border-border-subtle/40 bg-surface-elevated/20 p-0.5",
                className
            )}
        >
            {options.map((option, index) => {
                const selected = option.value === value;
                // Roving-tabindex fallback (round-2 review fixup, issue
                // #2729): `value` can land on something that matches no
                // option (out-of-range, stale, or an initial empty string) —
                // with a plain `selected ? 0 : -1` that leaves EVERY pill at
                // -1, dropping the whole group out of the tab order. The
                // conventional fix: when nothing is selected, the first
                // option takes the one tab stop instead.
                const noSelection = !options.some((o) => o.value === value);
                const segment = (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={disabled}
                        tabIndex={
                            selected || (noSelection && index === 0) ? 0 : -1
                        }
                        onClick={() => onChange(option.value)}
                        onKeyDown={(event) => handleKeyDown(event, index)}
                        // Disabled is the shared recipe (issue #11625): its
                        // "on" arm keys on `aria-checked`, so the selected
                        // segment still reads once every plate goes grey.
                        className={cn(
                            "segment-pill control-disabled text-xs font-medium",
                            selected ? "segment-active" : "segment-inactive"
                        )}
                    >
                        {option.label}
                    </button>
                );
                return option.hint ? (
                    <ControlTooltip
                        key={option.value}
                        label={option.hint}
                        trigger={segment}
                        iconOnly={false}
                    />
                ) : (
                    segment
                );
            })}
        </div>
    );
}
