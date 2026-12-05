import { Slider as SliderPrimitive } from "@base-ui/react/slider";

import { cn } from "@/lib/utils";

/**
 * THE slider (PRD #11621 §I, issue #11623; owner ruling H on issue #11664):
 * a value on a range. base-ui owns the behaviour — `role="slider"` on the
 * thumb's input, arrows / PageUp / PageDown / Home / End step it, pointer
 * drag on the track — and the look is the project's: a hairline track, the
 * ivory fill up to the value, an ivory knob ringed in the ground colour so it
 * reads over the fill. Disabled is the shared recipe on the knob
 * (`control-disabled`, issue #11625) and a muted fill.
 *
 * Pass `defaultValue` / `value` as a number for one thumb, an array for a
 * range; one thumb is rendered per value.
 */
function Slider({
    className,
    defaultValue,
    value,
    min = 0,
    max = 100,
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
                            className="block size-4 rounded-round border-2 border-surface-base bg-accent outline-none control-disabled"
                        />
                    ))}
                </SliderPrimitive.Track>
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}

export { Slider };
