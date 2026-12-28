// PROTOTYPE (throwaway, issue #15005) — four drawings of one fact: how far
// behind the Playbook's move the next two are. One ruler for every decision
// (it spans 2 points, more only when a gap needs it), so a close call looks
// close and two decisions compare by eye.
import { Star } from "lucide-react";
import { formatPolicyMargin } from "~/lib/ai/playbook-phrases";
import type { TraceVariant } from "./trace-variant";

export type GapPoint = { label: string; margin: number; played: boolean };
type ScaleProps = { points: GapPoint[] };

const spanOf = (points: GapPoint[]) =>
    Math.max(2, ...points.map((p) => p.margin));
const gapText = (p: GapPoint, i: number) =>
    i === 0 ? "best" : formatPolicyMargin(p.margin);

function Label({ point, first }: { point: GapPoint; first: boolean }) {
    return (
        <span
            className={`min-w-0 break-words ${first ? "font-semibold text-parchment" : "text-text"}`}
        >
            {point.played && (
                <Star
                    aria-label="Played"
                    className="mr-1 inline size-3 fill-current text-signal-self"
                />
            )}
            {point.label}
        </span>
    );
}

function Ruler({ points }: ScaleProps) {
    const span = spanOf(points);
    return (
        <div className="flex flex-col gap-2">
            <div aria-hidden className="relative mx-3 h-6">
                <div className="absolute inset-x-0 top-1/2 h-px bg-border-strong" />
                {points.map((_, k) => {
                    const i = points.length - 1 - k;
                    return (
                        <span
                            key={i}
                            style={{
                                left: `${(points[i].margin / span) * 100}%`,
                            }}
                            className={`absolute top-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold ${i === 0 ? "bg-accent text-surface-base" : "border border-border-strong bg-surface text-text"}`}
                        >
                            {i + 1}
                        </span>
                    );
                })}
            </div>
            <ol className="flex flex-col gap-0.5">
                {points.map((p, i) => (
                    <li key={i} className="flex items-baseline gap-2">
                        <span className="w-4 shrink-0 text-right text-text-disabled">
                            {i + 1}
                        </span>
                        <span className="flex-1">
                            <Label point={p} first={i === 0} />
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                            {gapText(p, i)}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/** The name sits AT its height: the drop is what separates the moves. A name
 *  that would overlap the one above slides down, tied to its dot by a line. */
function Ladder({ points }: ScaleProps) {
    const span = spanOf(points);
    const DROP = 116;
    const ROW = 34;
    const ys: { dot: number; text: number }[] = [];
    for (const p of points) {
        const dot = (p.margin / span) * DROP;
        const above = ys.at(-1);
        ys.push({ dot, text: above ? Math.max(dot, above.text + ROW) : dot });
    }
    const height = Math.max(DROP, ys.at(-1)!.text) + ROW;
    return (
        <div className="relative" style={{ height }}>
            <svg
                aria-hidden
                width="44"
                height={height}
                className="absolute top-0 left-0 overflow-visible"
            >
                <line
                    x1="8"
                    x2="8"
                    y1="10"
                    y2={DROP + 10}
                    className="stroke-border-strong"
                />
                {points.map((_, i) => (
                    <g key={i}>
                        <polyline
                            points={`8,${ys[i].dot + 10} 20,${ys[i].dot + 10} 32,${ys[i].text + 10} 40,${ys[i].text + 10}`}
                            className={`fill-none ${i === 0 ? "stroke-accent" : "stroke-text-disabled"}`}
                        />
                        <circle
                            cx="8"
                            cy={ys[i].dot + 10}
                            r={i === 0 ? 6 : 4}
                            className={
                                i === 0 ? "fill-accent" : "fill-text-muted"
                            }
                        />
                    </g>
                ))}
            </svg>
            <ol>
                {points.map((p, i) => (
                    <li
                        key={i}
                        style={{ top: ys[i].text }}
                        className="absolute right-0 left-12 flex items-start gap-2 leading-tight"
                    >
                        <span className="line-clamp-2 flex-1 pt-0.5">
                            <Label point={p} first={i === 0} />
                        </span>
                        <span
                            className={`type-body shrink-0 font-semibold tabular-nums ${i === 0 ? "text-parchment" : "text-text"}`}
                        >
                            {gapText(p, i)}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/** The missing length IS the gap, and carries its number. */
function GapBars({ points }: ScaleProps) {
    const span = spanOf(points);
    return (
        <ol className="flex flex-col gap-2">
            {points.map((p, i) => {
                const lost = (p.margin / span) * 88;
                return (
                    <li key={i} className="flex flex-col gap-0.5">
                        <Label point={p} first={i === 0} />
                        <div className="flex h-4 items-center">
                            <div
                                style={{ width: `${88 - lost}%` }}
                                className={`h-full min-w-1 ${i === 0 ? "bg-accent" : "bg-text-disabled"}`}
                            />
                            {i > 0 && (
                                <div
                                    style={{ width: `${lost}%` }}
                                    className="h-full border-y border-r border-dashed border-signal-opponent/70 bg-signal-opponent/10"
                                />
                            )}
                            <span className="ml-1.5 font-semibold whitespace-nowrap tabular-nums">
                                {gapText(p, i)}
                            </span>
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}

function Podium({ points }: ScaleProps) {
    const span = spanOf(points);
    const order = points.length === 3 ? [1, 0, 2] : points.map((_, i) => i);
    return (
        <ol className="flex items-end gap-2">
            {order.map((i) => {
                const p = points[i];
                return (
                    <li
                        key={i}
                        className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center"
                    >
                        <span className="line-clamp-3 w-full">
                            <Label point={p} first={i === 0} />
                        </span>
                        <div
                            style={{ height: 96 - (p.margin / span) * 70 }}
                            className={`type-body flex w-full flex-col items-center justify-start pt-1 font-semibold tabular-nums ${i === 0 ? "bg-accent text-surface-base" : "bg-surface-elevated text-text"}`}
                        >
                            {gapText(p, i)}
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}

const SCALES = { "1": Ruler, "2": Ladder, "3": GapBars, "4": Podium };

export default function GapScale({
    points,
    variant,
}: ScaleProps & { variant: TraceVariant }) {
    const Scale = SCALES[variant];
    return <Scale points={points} />;
}
