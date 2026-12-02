// PROTOTYPE (throwaway) — zero-delay tooltip for the pass buttons: pure CSS
// hover, no timer, so it is there the instant the pointer is.
import type { ReactNode } from "react";

type PodTipProps = { tip: string; className?: string; children: ReactNode };

export default function PodTip({ tip, className, children }: PodTipProps) {
    return (
        <span className={`group/tip relative flex ${className ?? ""}`}>
            {children}
            <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full right-0 z-10 mb-2 hidden whitespace-nowrap rounded-sm border border-[var(--hairline-strong)] bg-black px-2 py-1 text-xs font-medium text-text-primary group-hover/tip:block"
            >
                {tip}
            </span>
        </span>
    );
}
