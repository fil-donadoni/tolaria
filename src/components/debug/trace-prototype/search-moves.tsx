// PROTOTYPE (throwaway, issue #15005) — the search tab: each move's rating and
// the three things it is the sum of, so a move the Playbook lifted shows it.
import type { CandidateTrace, DecisionTrace } from "@convex/gre";
import { Star } from "lucide-react";
import { ratingOf, searchShareOf } from "~/lib/ai/decision-figures";
import {
    MECHANISM_SENTENCES,
    comparePositions,
} from "~/lib/ai/decision-phrases";

const PARTS = [
    { key: "playouts", name: "Playouts", bar: "bg-accent" },
    { key: "position", name: "Position", bar: "bg-text-disabled" },
    { key: "playbook", name: "Playbook", bar: "bg-signal-target" },
] as const;

export default function SearchMoves({ trace }: { trace: DecisionTrace }) {
    const played = trace.candidates.find((c) => c.label === trace.chosen);
    const rows = [
        ...(played ? [played] : []),
        ...trace.candidates.filter((c) => c !== played).slice(0, 3),
    ];
    const partsOf = (c: CandidateTrace) =>
        c.scoreParts ?? { playouts: c.score, position: 0, playbook: 0 };
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
                <span className="text-text">
                    {MECHANISM_SENTENCES[trace.mechanism]}
                </span>
                <span className="flex flex-wrap gap-x-3 text-text-muted">
                    Rating, out of 100 =
                    {PARTS.map((p) => (
                        <span key={p.key} className="flex items-center gap-1">
                            <span className={`size-2 ${p.bar}`} /> {p.name}
                        </span>
                    ))}
                </span>
            </div>
            {rows.map((c, i) => {
                const parts = partsOf(c);
                return (
                    <div key={i} className="flex flex-col gap-1">
                        <div className="flex items-baseline justify-between gap-2">
                            <span
                                className={`min-w-0 break-words text-text ${c === played ? "font-semibold" : ""}`}
                            >
                                {c === played && (
                                    <Star
                                        aria-label="Played"
                                        className="mr-1 inline size-3 fill-current text-signal-self"
                                    />
                                )}
                                {c.label}
                            </span>
                            <span className="type-panel-title shrink-0 text-parchment tabular-nums">
                                {ratingOf(c.score)}
                            </span>
                        </div>
                        <div
                            aria-hidden
                            className="flex h-2 bg-[var(--hairline-strong)]"
                        >
                            {PARTS.map((p) => (
                                <span
                                    key={p.key}
                                    className={p.bar}
                                    style={{ width: `${parts[p.key] * 100}%` }}
                                />
                            ))}
                        </div>
                        <span className="flex justify-between gap-2 text-text-muted tabular-nums">
                            <span>
                                {PARTS.filter(
                                    (p) => ratingOf(parts[p.key]) !== 0
                                )
                                    .map(
                                        (p) =>
                                            `${p.name} ${ratingOf(parts[p.key])}`
                                    )
                                    .join(" + ")}
                            </span>
                            <span className="shrink-0">
                                {searchShareOf(c, trace.candidates)}% of the
                                search
                            </span>
                        </span>
                        {c !== played && played && !c.unavailable && (
                            <span className="text-text-disabled">
                                {comparePositions(played.eval, c.eval).join(
                                    ", "
                                )}
                            </span>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
