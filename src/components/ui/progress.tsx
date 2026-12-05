import { Progress as ProgressPrimitive } from "@base-ui/react/progress";

import { cn } from "@/lib/utils";

/**
 * THE progress bar (PRD #11621 §I, issue #11623): a wait whose share done is
 * known (an import, a download). base-ui owns the semantics —
 * `role="progressbar"` with `aria-valuenow` / `aria-valuemin` /
 * `aria-valuemax`, and an indeterminate state for `value={null}` — and the
 * look is the project's: a hairline track and the ivory fill. Name it with
 * `aria-label` (or a visible label beside it).
 *
 * A wait with no known share and no known shape is the spinner
 * (`spinner.tsx`); a wait whose SHAPE is known is the skeleton
 * (`skeleton.tsx`, owner ruling L on issue #11664).
 */
function Progress({ className, ...props }: ProgressPrimitive.Root.Props) {
    return (
        <ProgressPrimitive.Root
            data-slot="progress"
            className={cn("w-full", className)}
            {...props}
        >
            <ProgressPrimitive.Track
                data-slot="progress-track"
                className="relative block h-1.5 w-full overflow-hidden rounded-round bg-[var(--hairline-strong)]"
            >
                <ProgressPrimitive.Indicator
                    data-slot="progress-indicator"
                    className="block h-full bg-accent transition-all data-indeterminate:w-1/3 data-indeterminate:animate-pulse"
                />
            </ProgressPrimitive.Track>
        </ProgressPrimitive.Root>
    );
}

export { Progress };
