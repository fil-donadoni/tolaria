// PROTOTYPE — throwaway. One block of the stats: title, its control, content.
import type { ReactNode } from "react";
import { Panel } from "~/components/ui/panel";

export default function StatsPanel({
    title,
    control,
    children,
}: {
    title: string;
    control?: ReactNode;
    children: ReactNode;
}) {
    return (
        <Panel density="comfortable" className="flex flex-col gap-4">
            <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
                <h3 className="type-panel-title text-parchment">{title}</h3>
                {control}
            </div>
            {children}
        </Panel>
    );
}
