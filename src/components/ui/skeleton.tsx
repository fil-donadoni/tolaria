import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * THE loading placeholder (PRD #11621 §I, issue #11623; owner ruling L on
 * issue #11664): "loading is placeholders only" — where the shape of what
 * will arrive is known, the page draws grey blocks in that shape and nothing
 * else, no spinner and no text. The caller sizes each block to the content
 * it stands in for (`h-20 w-full` art, `h-3 w-2/3` a line of text).
 *
 * The block is the project hairline fill at the control radius, pulsing;
 * `motion-reduce` holds it still. `aria-hidden`: a placeholder carries no
 * content — the region that is loading says so (`aria-busy`).
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="skeleton"
            aria-hidden
            className={cn(
                "animate-pulse rounded-control bg-[var(--hairline)] motion-reduce:animate-none",
                className
            )}
            {...props}
        />
    );
}

export { Skeleton };
