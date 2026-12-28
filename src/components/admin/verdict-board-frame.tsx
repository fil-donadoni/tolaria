import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The box a Verdict's real board stands in, the same while it loads: the
 *  board lands where its loader was, and nothing around it moves. */
export default function VerdictBoardFrame({
    fill,
    className,
    ...props
}: ComponentProps<"div"> & {
    /** Take the parent's whole height on a desktop, edge to edge. */
    fill: boolean;
}) {
    return (
        <div
            className={cn(
                "relative h-[max(420px,min(80dvh,760px))] min-h-[420px] w-full overflow-hidden",
                fill ? "lg:h-full" : "rounded-sm border border-border-subtle",
                className
            )}
            {...props}
        />
    );
}
