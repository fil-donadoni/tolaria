// PROTOTYPE (throwaway) — zero-delay tooltip for the pass buttons: pure CSS
// hover, no timer, so it is there the instant the pointer is.
import type { ReactNode } from "react";

type PodTipProps = {
    tip: string;
    className?: string;
    /** where the bubble sits; default above, right-aligned */
    place?: string;
    children: ReactNode;
};

export default function PodTip({
    tip,
    className,
    place = "bottom-full right-0 mb-2",
    children,
}: PodTipProps) {
    return (
        <span className={`group/tip relative flex ${className ?? ""}`}>
            {children}
            <span
                role="tooltip"
                className={`pointer-events-none absolute ${place} z-10 hidden whitespace-nowrap rounded-sm border border-[var(--hairline-strong)] bg-black px-2 py-1 text-xs font-medium text-text-primary group-hover/tip:block`}
            >
                {tip}
            </span>
        </span>
    );
}
