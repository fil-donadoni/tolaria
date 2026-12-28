import { cn } from "@/lib/utils";

const SIZE_CLASS = {
    sm: "size-4 border-2",
    default: "size-5 border-2",
    large: "size-10 border-3",
} as const;

/**
 * THE spinner (PRD #11621 §I "one spinner", issue #11623): a wait with no
 * known shape and no known share — entering a game, a busy button. Where the
 * content's shape IS known the page draws placeholders instead
 * (`skeleton.tsx`, owner ruling L on issue #11664); where the share done is
 * known, the progress bar.
 *
 * The ring is the recipe the shell loader and the card-image loader used to
 * each hand-write (issue #11623): a faint accent ring with the text colour
 * running round it. `large` stands alone in the centre of a big empty box, a
 * board on its way. With a `label` it announces itself (`role="status"`);
 * without one it is decoration beside a visible message, so it stays out of
 * the accessibility tree rather than reading "Loading" twice.
 */
function Spinner({
    size = "default",
    label,
    className,
}: {
    size?: keyof typeof SIZE_CLASS;
    /** The accessible name; omit when visible text already says it. */
    label?: string;
    className?: string;
}) {
    return (
        <span
            data-slot="spinner"
            role={label ? "status" : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            className={cn(
                "inline-block shrink-0 animate-spin rounded-round border-border-accent/40 border-t-text",
                SIZE_CLASS[size],
                className
            )}
        />
    );
}

export { Spinner };
