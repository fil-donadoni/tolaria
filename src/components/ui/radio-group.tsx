import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { cn } from "@/lib/utils";

/**
 * THE radio group (PRD #11621 §I, issue #11623; owner ruling H on issue
 * #11664): one choice among a few, all visible. base-ui owns the behaviour —
 * `role="radiogroup"` / `role="radio"`, one tab stop, arrows move AND select,
 * a hidden input for a `<form>`. The look is the checkbox's discipline
 * (`checkbox.tsx`): the recessed field with the control edge, an ivory dot
 * when chosen. The dot paints `currentColor`, so the shared disabled recipe
 * (`control-disabled`, issue #11625) greys it with the ring and its "on" arm
 * keeps the chosen radio readable once disabled.
 *
 * A pill-shaped choice is the segmented control, not this (PRD §I: "the
 * segmented control for pill choices").
 */
function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
    return (
        <RadioGroupPrimitive
            data-slot="radio-group"
            className={cn("flex flex-col gap-2", className)}
            {...props}
        />
    );
}

function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
    return (
        <RadioPrimitive.Root
            data-slot="radio-group-item"
            className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-round border border-border-strong bg-surface-base text-accent transition-colors outline-none data-[checked]:border-accent control-disabled",
                className
            )}
            {...props}
        >
            <RadioPrimitive.Indicator
                data-slot="radio-group-indicator"
                className="size-2 rounded-round bg-current data-unchecked:hidden"
            />
        </RadioPrimitive.Root>
    );
}

export { RadioGroup, RadioGroupItem };
