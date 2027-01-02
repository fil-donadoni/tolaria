import type { ReactNode } from "react";

/** Label and value rows. */
export default function Facts({
    rows,
}: {
    rows: readonly (readonly [string, ReactNode])[];
}) {
    return (
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 type-body">
            {rows.map(([label, value]) => (
                <div key={label} className="contents">
                    <dt className="text-text-muted">{label}</dt>
                    <dd className="text-right tabular-nums">{value}</dd>
                </div>
            ))}
        </dl>
    );
}
