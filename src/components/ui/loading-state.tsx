import { useId, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type LoadingStateProps = {
    /** What is loading, for assistive technology only: the loading state
     *  shows no text (owner ruling L, issue #11664). */
    label?: string;
    /** The placeholders, drawn in the shape of what will arrive — `Skeleton`
     *  blocks sized like the content. Omitted: a generic block and two
     *  lines. */
    children?: ReactNode;
    className?: string;
};

/**
 * THE loading state (PRD #11621 §E, page model 5; issue #11635): grey
 * placeholders in the shape of what will arrive and nothing else — no
 * spinner, no "Loading…" line (owner ruling L on issue #11664). The spinner
 * stays for waits with no shape (a busy button, entering a game).
 *
 * The region is a `status` marked `aria-busy`, named by `label` in a
 * visually hidden line it points at (`aria-labelledby`: a `status` takes no
 * name from its content, and the line is also what a live region reads);
 * the `Skeleton` blocks inside are `aria-hidden`.
 */
export default function LoadingState({
    label = "Loading",
    children,
    className,
}: LoadingStateProps) {
    const labelId = useId();
    return (
        <div
            data-slot="loading-state"
            role="status"
            aria-busy="true"
            aria-labelledby={labelId}
            className={cn("flex w-full flex-col gap-2", className)}
        >
            <span id={labelId} className="sr-only">
                {label}
            </span>
            {children ?? (
                <>
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                </>
            )}
        </div>
    );
}
