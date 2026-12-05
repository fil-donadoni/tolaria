import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { withSymbols } from "~/lib/oracle-text";

/**
 * THE badge (PRD #11621 §I, issue #11623; owner ruling G on issue #11664):
 * one badge on project tokens, three declared variants —
 *
 *   status — an uppercase label on the panel ground with the strong hairline
 *            ("In progress"); `tone="danger"` for a fault ("Not legal");
 *   count  — a number in a round dark chip with a hairline ("20"): dark, not
 *            ivory, because the ivory fill stays reserved to the primary
 *            action (ruling G);
 *   icon   — the same round dark chip around one icon, for a badge sitting
 *            on a card.
 *
 * Nothing here is shadcn's stock colour any more (`bg-primary`,
 * `bg-secondary`, `bg-destructive/10`, `bg-muted`): the six stock variant
 * NAMES survive only as aliases on project tokens, so no call site moves in
 * this slice (the "expand" step); the call-site migration retires them.
 * Values (radii, hairlines, colours) are today's tokens; changing them is the
 * style PRD's.
 */
const badgeVariants = cva(
    "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden border whitespace-nowrap transition-colors has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 [&>svg]:pointer-events-none [&>svg]:size-3!",
    {
        variants: {
            variant: {
                status: "h-5 rounded-control px-1.5 type-label font-semibold",
                count: "h-6 min-w-6 rounded-round bg-surface-base px-1.5 type-secondary font-bold tabular-nums",
                icon: "size-6 rounded-round bg-surface-base [&>svg]:size-3.5!",
                // Legacy aliases — stock shadcn names on project tokens,
                // kept until the call-site migration retires them.
                default:
                    "h-5 rounded-control border-[var(--hairline-strong)] bg-surface px-2 py-0.5 text-xs font-medium text-parchment",
                secondary:
                    "h-5 rounded-control border-[var(--hairline)] bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted",
                destructive:
                    "h-5 rounded-control border-danger/60 bg-danger/10 px-2 py-0.5 text-xs font-medium text-danger-strong",
                outline:
                    "h-5 rounded-control border-border-strong bg-transparent px-2 py-0.5 text-xs font-medium text-text",
                ghost: "h-5 rounded-control border-transparent bg-transparent px-2 py-0.5 text-xs font-medium text-text-muted",
                link: "h-5 rounded-control border-transparent bg-transparent px-2 py-0.5 text-xs font-medium text-accent-strong underline-offset-4 [a]:hover:underline",
            },
            tone: {
                neutral: "",
                danger: "",
            },
        },
        compoundVariants: [
            {
                variant: "status",
                tone: "neutral",
                className:
                    "border-[var(--hairline-strong)] bg-surface text-parchment",
            },
            {
                variant: ["count", "icon"],
                tone: "neutral",
                className: "border-[var(--hairline-strong)] text-parchment",
            },
            {
                variant: ["status", "count", "icon"],
                tone: "danger",
                className: "border-danger/60 bg-danger/10 text-danger-strong",
            },
        ],
        defaultVariants: {
            variant: "status",
            tone: "neutral",
        },
    }
);

function Badge({
    className,
    variant = "status",
    tone = "neutral",
    render,
    children,
    ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
    return useRender({
        defaultTagName: "span",
        props: mergeProps<"span">(
            {
                className: cn(badgeVariants({ variant, tone }), className),
            },
            // String content renders through the symbol parser (issue #9834).
            { ...props, children: withSymbols(children) }
        ),
        render,
        state: {
            slot: "badge",
            variant,
        },
    });
}

// eslint-disable-next-line react-refresh/only-export-components
export { Badge, badgeVariants };
