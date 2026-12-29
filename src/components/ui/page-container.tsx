import type { ReactNode } from "react";
import AmbientPageGround from "@/components/ui/ambient-page-ground";
import PageHeader, { type PageHeaderProps } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

/** The declared page widths: `narrow` for a single column of forms (settings),
 *  `wide` for grids and lists (the deck archive), `full` for a deck laid out
 *  beside its preview column (issue #15161). */
export type PageWidth = "narrow" | "wide" | "full";

const WIDTH_CLASS: Record<PageWidth, string> = {
    narrow: "max-w-2xl",
    wide: "max-w-6xl",
    full: "max-w-[110rem]",
};

type PageContainerProps = PageHeaderProps & {
    width?: PageWidth;
    /** The ground also breathes a slow light from the top (the lobby). */
    livingGround?: boolean;
    /** The page body, under the header. */
    children: ReactNode;
};

/**
 * THE page container (PRD #11621 §E, page model 1; issue #11635): the
 * ambient ground, one of three widths, the one padding, and exactly one
 * `PageHeader` — the header's slots are this component's props, so a page
 * cannot have none or two. Every non-admin page renders through it; the
 * engagement guard (`PAGE_MODEL_PRIMITIVES`, `scripts/lib/ui-census.ts`)
 * counts the routes that do not.
 *
 * The root is a `flex-1` column of the shell's `<main>` (the same claim the
 * settings page had), and the body is a `flex-1` column under the header:
 * a page with little content still owns the full height below the header,
 * so an `EmptyState` (which grows into its container) sits in the middle of
 * the page rather than under the title. No `overflow-*` here: the page
 * grows and `<main>`'s scroller reaches it (`shell-height-claims.guard`).
 */
export default function PageContainer({
    width = "wide",
    livingGround = false,
    children,
    ...header
}: PageContainerProps) {
    return (
        <div
            data-slot="page-container"
            className="relative flex flex-1 flex-col bg-surface-base text-text"
        >
            <AmbientPageGround living={livingGround} />
            <div
                data-slot="page-column"
                data-width={width}
                className={cn(
                    "relative z-10 mx-auto flex w-full flex-1 flex-col gap-6 px-4 py-10 sm:px-8",
                    WIDTH_CLASS[width]
                )}
            >
                <PageHeader {...header} />
                <div
                    data-slot="page-body"
                    className="flex flex-1 flex-col gap-6"
                >
                    {children}
                </div>
            </div>
        </div>
    );
}
