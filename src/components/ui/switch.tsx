import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "@/lib/utils";

/**
 * THE switch (PRD #11621 §I, issue #11623; owner ruling H on issue #11664):
 * an on/off setting that applies at once. base-ui owns the behaviour —
 * `role="switch"`, `aria-checked`, Space / Enter toggle, a hidden input for a
 * `<form>` — and the look is the project's: off is the recessed field with
 * the control edge (the input's boundary, WCAG 1.4.11) and an ivory knob; on
 * is the ivory track with a dark knob — the switch "stays ivory when on"
 * (ruling H). The knob paints `currentColor`, so the shared disabled recipe
 * (`control-disabled`, issue #11625) greys it with the track and its "on"
 * arm keeps an on switch readable once disabled.
 */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
    return (
        <SwitchPrimitive.Root
            data-slot="switch"
            className={cn(
                "inline-flex h-5 w-9 shrink-0 items-center rounded-round border border-border-strong bg-surface-base p-0.5 text-parchment transition-colors outline-none data-[checked]:border-accent data-[checked]:bg-accent data-[checked]:text-surface-base control-disabled",
                className
            )}
            {...props}
        >
            <SwitchPrimitive.Thumb
                data-slot="switch-thumb"
                className="pointer-events-none block size-3.5 rounded-round bg-current transition-transform data-[checked]:translate-x-4"
            />
        </SwitchPrimitive.Root>
    );
}

export { Switch };
