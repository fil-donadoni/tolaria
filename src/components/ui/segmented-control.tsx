import { useRef } from "react";
import { cn } from "@/lib/utils";
import { ControlTooltip } from "./control-tooltip";

export type SegmentedControlOption<Value extends string> = {
    value: Value;
    label: React.ReactNode;
    /** Accessible name, when the visible label alone does not say enough. */
    ariaLabel?: string;
    /** One line saying what the segment does, shown in the shared tooltip. */
    hint?: string;
    /** Already dealt with (a ruled position): the segment's edge and label
     *  turn `signal-self`, and the edge stays so while it is selected. */
    done?: boolean;
    /** `data-*` hooks the segment carries (walks and tests). */
    data?: Record<`data-${string}`, string>;
};

type SegmentedControlProps<Value extends string> = Omit<
    React.ComponentProps<"div">,
    "onChange"
> & {
    /** `readonly` so a call site can pass a `const` literal array without a
     *  cast — the component only ever reads it. */
    options: readonly SegmentedControlOption<Value>[];
    /** `undefined` = nothing chosen yet (an optional filter). */
    value: Value | undefined;
    /** Also fires on a click of the already-selected segment, so an optional
     *  filter can clear itself. */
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
    /** Layout classes every segment takes (equal widths, a taller rung). */
    itemClassName?: string;
};

/**
 * THE segmented control (ADR 0103 §5/§22, issue #2729; PRD #11621 §I): every
 * single-choice pill group — a filter, a format or scope picker, a mode switch
 * in place. Sibling views of a page are `tabs.tsx` instead.
 *
 * The WAI-ARIA APG radio group pattern
 * (`https://www.w3.org/WAI/ARIA/apg/patterns/radio/`) on the `.segment-pill` /
 * `.segment-active` / `.segment-inactive` recipes (`index.css`): one tab stop
 * for the group, the four arrows moving AND selecting between segments,
 * `aria-checked` mirroring the selected value.
 */
export default function SegmentedControl<Value extends string>({
    options,
    value,
    onChange,
    ariaLabel,
    disabled = false,
    className,
    itemClassName,
    ...groupProps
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
        const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
        const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
        if (!forward && !back) return;
        event.preventDefault();
        const delta = forward ? 1 : -1;
        const nextIndex = (index + delta + options.length) % options.length;
        onChange(options[nextIndex].value);
        focusSegmentAt(nextIndex);
    };

    return (
        <div
            {...groupProps}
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
                        {...option.data}
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={option.ariaLabel}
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
                            selected ? "segment-active" : "segment-inactive",
                            option.done && "border-signal-self",
                            option.done &&
                                !selected &&
                                "text-signal-self hover:text-signal-self-strong",
                            itemClassName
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
