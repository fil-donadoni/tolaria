/** The curve itself, drawn through the tops of the bars. Monotone between two
 *  points, so it never dips under the axis or above a bar it passes. */
export default function DeckStatsCurveLine({
    curve,
    max,
}: {
    curve: readonly number[];
    max: number;
}) {
    const y = curve.map((n) => 100 - (n / max) * 100);
    const d = y.slice(1).map((v, i) => v - y[i]);
    // Fritsch–Carlson tangents on a unit step: flat at every peak and valley.
    const m = y.map((_, i) => {
        if (i === 0) return d[0] ?? 0;
        if (i === y.length - 1) return d[i - 1];
        return d[i - 1] * d[i] <= 0
            ? 0
            : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
    });
    const path = y
        .map((v, i) =>
            i === 0
                ? `M 0.5 ${v}`
                : `C ${i - 0.5 + 1 / 3} ${y[i - 1] + m[i - 1] / 3} ${i + 0.5 - 1 / 3} ${v - m[i] / 3} ${i + 0.5} ${v}`
        )
        .join(" ");
    return (
        <svg
            aria-hidden
            viewBox={`0 0 ${curve.length} 100`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-6 h-(--curve-h) w-full overflow-visible"
        >
            <path
                d={path}
                fill="none"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                className="stroke-accent stroke-2"
            />
        </svg>
    );
}
