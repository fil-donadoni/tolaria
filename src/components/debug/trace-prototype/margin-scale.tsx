// PROTOTYPE (throwaway, issue #15005) — the Playbook's three moves on one
// line, spaced by how far behind the suggestion each one is.
import { Star } from "lucide-react";
import { formatPolicyMargin } from "~/lib/ai/playbook-phrases";

export default function MarginScale({
    move,
    played,
    runnersUp,
}: {
    move: string;
    played: string;
    runnersUp: { label: string; margin: number }[];
}) {
    // The ruler always spans at least 2 points, so a close call LOOKS close.
    const span = Math.max(2, ...runnersUp.map((r) => r.margin));
    const points = [{ label: move, margin: 0 }, ...runnersUp];
    return (
        <div className="flex flex-col gap-2">
            <div aria-hidden className="relative mx-3 h-6">
                <div className="absolute inset-x-0 top-1/2 h-px bg-border-strong" />
                {points
                    .map((p, i) => ({ ...p, i }))
                    .reverse()
                    .map(({ label, margin, i }) => (
                        <span
                            key={`${label}-${i}`}
                            style={{ left: `${(margin / span) * 100}%` }}
                            className={`absolute top-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold ${i === 0 ? "bg-accent text-surface-base" : "border border-border-strong bg-surface text-text"}`}
                        >
                            {i + 1}
                        </span>
                    ))}
            </div>
            <ol className="flex flex-col gap-0.5">
                {points.map((p, i) => (
                    <li
                        key={`${p.label}-${i}`}
                        className="flex items-baseline gap-2"
                    >
                        <span className="w-4 shrink-0 text-right text-text-disabled">
                            {i + 1}
                        </span>
                        <span
                            className={`min-w-0 flex-1 break-words text-text ${i === 0 ? "font-semibold" : ""}`}
                        >
                            {p.label}
                            {p.label === played && (
                                <Star className="ml-1 inline size-3 fill-current text-signal-self" />
                            )}
                        </span>
                        <span className="shrink-0 font-semibold text-text tabular-nums">
                            {i === 0 ? "best" : formatPolicyMargin(p.margin)}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    );
}
