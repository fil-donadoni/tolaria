import type { PreviewCapabilityRow } from "~/lib/preview-capabilities";

// One side (enabler or payoff) of the Capabilities section: each goal with its
// magnitude and whether the Generated Vector counts it (issue #13164).
export default function CardPreviewCapabilityGoals({
    label,
    rows,
}: {
    label: string;
    rows: PreviewCapabilityRow[];
}) {
    if (rows.length === 0) return null;
    return (
        <div data-capability-side={label.toLowerCase()}>
            <div className="text-text-muted">{label} of</div>
            <ul className="space-y-0.5">
                {rows.map((row) => (
                    <li
                        key={row.goal}
                        data-capability-goal={row.goal}
                        className="flex flex-wrap items-baseline gap-x-2"
                    >
                        <span className="font-mono">{row.goal}</span>
                        {row.magnitude && (
                            <span className="text-text-muted">
                                {row.magnitude.unit}{" "}
                                {Number(row.magnitude.value.toFixed(2))}
                            </span>
                        )}
                        <span
                            className={
                                row.admitted
                                    ? "font-semibold text-success-strong"
                                    : "text-text-muted"
                            }
                        >
                            {row.admitted ? "admitted" : "derived"}
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
