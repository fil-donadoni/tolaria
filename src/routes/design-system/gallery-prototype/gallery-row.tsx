// PROTOTYPE (throwaway) — one row of the component gallery: today | proposed.
import type { ReactNode } from "react";

type GalleryRowProps = {
    id: string;
    title: string;
    rule: string;
    today: ReactNode;
    todayNote: string;
    proposed: ReactNode;
};

const LABEL =
    "text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted";

export default function GalleryRow({
    id,
    title,
    rule,
    today,
    todayNote,
    proposed,
}: GalleryRowProps) {
    return (
        <section
            id={`g-${id}`}
            className="grid grid-cols-1 gap-4 border-t border-[var(--hairline)] py-8 lg:grid-cols-2"
        >
            <header className="lg:col-span-2">
                <h2 className="text-xl font-semibold text-parchment">
                    <span className="mr-2 rounded bg-[#ffe45c] px-1.5 py-0.5 text-sm font-bold text-black">
                        {id}
                    </span>
                    {title}
                </h2>
                <p className="mt-1 max-w-3xl text-sm text-text-muted">{rule}</p>
            </header>
            <div className="flex flex-col gap-3 rounded-lg border border-dashed border-[var(--hairline)] p-4">
                <div className={LABEL}>Today</div>
                {today}
                <p className="text-xs text-text-muted">{todayNote}</p>
            </div>
            <div className="flex flex-col gap-3 rounded-lg border border-[var(--hairline-strong)] bg-white/[0.02] p-4">
                <div className={LABEL}>Proposed</div>
                {proposed}
            </div>
        </section>
    );
}
