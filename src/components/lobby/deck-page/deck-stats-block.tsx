import type { ReactNode } from "react";
import { Panel } from "~/components/ui/panel";

/** One block of the deck page's statistics: title, its control, content. */
export default function DeckStatsBlock({
    title,
    control,
    children,
}: {
    title: string;
    control?: ReactNode;
    children: ReactNode;
}) {
    return (
        <Panel
            density="comfortable"
            role="region"
            aria-label={title}
            className="flex flex-col gap-4"
        >
            <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
                <h3 className="type-panel-title text-parchment">{title}</h3>
                {control}
            </div>
            {children}
        </Panel>
    );
}
