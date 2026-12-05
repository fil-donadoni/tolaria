import { Slider as SliderPrimitive } from "@base-ui/react/slider";

import { cn } from "@/lib/utils";

/**
 * THE slider (PRD #11621 §I, issue #11623; owner ruling H on issue #11664):
 * a value on a range. base-ui owns the behaviour — `role="slider"` on the
 * thumb's input, arrows / PageUp / PageDown / Home / End step it, pointer
 * drag on the track — and the look is the project's: a hairline track, the
 * ivory fill up to the value, an ivory knob ringed in the ground colour so it
 * reads over the fill. Disabled is the shared recipe on the knob
 * (`control-disabled`) and a muted fill.
 *
 * Pass `defaultValue` / `value` as a number for one thumb, an array for a
 * range; one thumb is rendered per value.
 *
 * Two corrections to base-ui's hidden range input (issue #11841), the thumb's
 * real keyboard target: (1) it is `position: fixed` inline, which the
 * `check:ui` probe reads as stranded off-screen — `!absolute` pins it to the
 * thumb it overlays, still clipped invisible; (2) `aria-label` on the root
 * names only the group, so each thumb's input gets the label too (a range's
 * two knobs say which end they set).
 */
function thumbLabel(
    label: string | undefined,
    index: number,
    count: number
): string | undefined {
    if (label === undefined || count === 1) return label;
    if (count === 2) return `${label}, ${index === 0 ? "minimum" : "maximum"}`;
    return `${label}, ${index + 1} of ${count}`;
}

function Slider({
    className,
    defaultValue,
    value,
    min = 0,
    max = 100,
    "aria-label": ariaLabel,
    ...props
}: SliderPrimitive.Root.Props) {
    const values = Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [value ?? defaultValue ?? min];
    return (
        <SliderPrimitive.Root
            data-slot="slider"
            className={cn("w-full data-disabled:cursor-not-allowed", className)}
            defaultValue={defaultValue}
            value={value}
            min={min}
            max={max}
            aria-label={ariaLabel}
            {...props}
        >
            <SliderPrimitive.Control className="flex h-5 w-full touch-none items-center select-none">
                <SliderPrimitive.Track
                    data-slot="slider-track"
                    className="relative h-1 w-full rounded-round bg-[var(--hairline-strong)]"
                >
                    <SliderPrimitive.Indicator
                        data-slot="slider-range"
                        className="rounded-round bg-accent data-disabled:bg-border-strong"
                    />
                    {values.map((_, index) => (
                        <SliderPrimitive.Thumb
                            key={index}
                            data-slot="slider-thumb"
                            aria-label={thumbLabel(
                                ariaLabel,
                                index,
                                values.length
                            )}
                            className="block size-4 [&_input]:absolute! rounded-round border-2 border-surface-base bg-accent outline-none control-disabled"
                        />
                    ))}
                </SliderPrimitive.Track>
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}

export { Slider };
