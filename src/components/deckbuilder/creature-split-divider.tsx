import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "~/lib/utils";

/** The straight line "Split creatures" draws (issue #5399): creatures above,
 *  non-creatures below, each with its count. */
export default function CreatureSplitDivider({
    creatures,
    others,
    className,
}: {
    creatures: number;
    others: number;
    className?: string;
}) {
    return (
        <div
            data-split-divider
            className={cn("relative flex h-6 items-center", className)}
        >
            <span className="absolute inset-x-0 top-1/2 h-px bg-border-strong" />
            <span className="relative z-10 flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-border-strong bg-surface-base px-2 py-0.5 type-label font-semibold text-text-muted">
                <span>
                    <ChevronUp aria-hidden className="inline size-3" />{" "}
                    Creatures {creatures}
                </span>
                <span className="text-text-disabled">·</span>
                <span>
                    <ChevronDown aria-hidden className="inline size-3" />{" "}
                    Non-creatures {others}
                </span>
            </span>
        </div>
    );
}
