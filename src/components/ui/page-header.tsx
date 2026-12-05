import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export type PageBack = {
    /** What the button says — "Back", "Back to decks". */
    label: string;
    onBack: () => void;
};

export type PageHeaderProps = {
    /** The page's one `<h1>`. */
    title: string;
    /** One line under the title: what the page is for. */
    subtitle?: ReactNode;
    /** The way out, drawn as the one back button above the title. */
    back?: PageBack;
    /** The page's own actions, on the title's row, right side. */
    actions?: ReactNode;
};

/**
 * THE page header (PRD #11621 §E, page model 1; issue #11635): title,
 * subtitle, back and actions — four slots, one layout, one text step per
 * slot. Rendered by `PageContainer`, which is the only caller a page needs:
 * a page never writes its own `<h1>` recipe again (six title styles before
 * this, PRD #11621 Problem Statement).
 *
 * The actions wrap under the title on a narrow viewport instead of squeezing
 * it: the title column is `min-w-0` and the row wraps.
 */
export default function PageHeader({
    title,
    subtitle,
    back,
    actions,
}: PageHeaderProps) {
    return (
        <header data-slot="page-header" className="flex flex-col gap-2">
            {back && (
                <div data-slot="page-header-back">
                    <Button variant="ghost" size="small" onClick={back.onBack}>
                        <ArrowLeft aria-hidden />
                        {back.label}
                    </Button>
                </div>
            )}
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
                <div className="flex min-w-0 flex-col gap-1">
                    <h1 className="type-page-title text-parchment">{title}</h1>
                    {subtitle && (
                        <p
                            data-slot="page-header-subtitle"
                            className="type-body text-text-muted"
                        >
                            {subtitle}
                        </p>
                    )}
                </div>
                {actions && (
                    <div
                        data-slot="page-header-actions"
                        className="flex flex-wrap items-center gap-2"
                    >
                        {actions}
                    </div>
                )}
            </div>
        </header>
    );
}
