/** Lucide's `Layers` with one sheet in colour: where in the library the cards
 *  go, its top or its bottom. */
export default function LibraryLayersIcon({
    layer,
}: {
    layer: "top" | "bottom";
}) {
    const lit = "fill-secondary-accent stroke-secondary-accent-strong";
    return (
        <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-5 shrink-0"
        >
            {/* Bottom sheet first: the ones above cover it. */}
            <path
                className={layer === "bottom" ? lit : undefined}
                d={
                    layer === "bottom"
                        ? "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17L12.83 17.8a2 2 0 0 1-1.66 0Z"
                        : "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
                }
            />
            <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
            <path
                className={layer === "top" ? lit : undefined}
                d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
            />
        </svg>
    );
}
