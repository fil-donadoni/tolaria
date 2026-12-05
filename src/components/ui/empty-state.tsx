import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
    /** What's empty — the one line every call site already had. */
    message: ReactNode;
    /** Optional second line — a hint on how to fill the empty space. */
    description?: ReactNode;
    /** Optional single action offered from the empty state (e.g. a Button). */
    action?: ReactNode;
    className?: string;
};

/**
 * The ONE empty state (issue #2592, PRD #2405 D51): "nothing to show here
 * yet" content, used inside whatever layout the caller already has (a Panel
 * body, a dialog, a grid pane, a zone header, a `PageContainer` body).
 * Deliberately NOT its own shell-filling page frame — the page frame is
 * `PageContainer` and this composes inside it exactly like `Banner` does.
 *
 * It CENTRES ITSELF in its container, horizontally and vertically (PRD
 * #11621 §E, page model 5; issue #11635; owner ruling L on issue #11664:
 * "centred title, one line of hint, at most one action"). It grows into the
 * free space of a flex or grid container (`flex-1`, `self-stretch`) and
 * centres its lines inside the box it gets, so a caller never adds its own
 * `text-center` / `items-center` wrapper again. A plain block parent with a
 * fixed height gives it no free space to grow into: make that parent a flex
 * column. No `h-full`: beside a sibling (a heading, a toolbar) a 100% height
 * would overflow the container by the sibling's height.
 *
 * A caller's `className` lands on the root, so a text-size/colour override
 * (`text-xs`, `deck-list.tsx`'s dashed-border recipe) still reaches the
 * message line through inheritance.
 */
export default function EmptyState({
    message,
    description,
    action,
    className,
}: EmptyStateProps) {
    return (
        <div
            data-slot="empty-state"
            className={cn(
                "flex flex-1 flex-col items-center justify-center self-stretch text-center text-sm text-text-muted",
                className
            )}
        >
            <p>{message}</p>
            {description && (
                <p className="mt-1 text-xs text-text-disabled">{description}</p>
            )}
            {action && <div className="mt-3">{action}</div>}
        </div>
    );
}
