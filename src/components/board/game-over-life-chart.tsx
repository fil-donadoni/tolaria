// Both life totals turn by turn, the turning points marked (issue #11685).
// The viewer's line is `signal-self` and solid, the opponent's
// `signal-opponent` and dashed, so the two differ by more than hue. The
// drawing is decorative to a screen reader: the table below it carries the
// same series as text.

import {
    LIFE_CHART_HEIGHT,
    LIFE_CHART_WIDTH,
    lifeChartScale,
    lifeLine,
} from "~/lib/life-chart-geometry";
import { turningPoints, type LifePoint } from "~/lib/life-series";
import { signed } from "~/lib/signed-number";

export default function GameOverLifeChart({
    points,
    selfName,
    opponentName,
}: {
    points: LifePoint[];
    selfName: string;
    opponentName: string;
}) {
    const scale = lifeChartScale(points);
    const turns = turningPoints(points);
    const marked = new Set(turns.map((t) => t.turn));

    return (
        <figure
            data-slot="game-over-life-chart"
            className="flex w-full flex-col gap-1"
        >
            <figcaption className="type-secondary flex flex-wrap justify-center gap-x-4 text-text-muted">
                <span className="flex items-center gap-1.5">
                    <span
                        aria-hidden
                        className="w-4 border-t-2 border-signal-self"
                    />
                    {selfName}
                </span>
                <span className="flex items-center gap-1.5">
                    <span
                        aria-hidden
                        className="w-4 border-t-2 border-dashed border-signal-opponent"
                    />
                    {opponentName}
                </span>
            </figcaption>
            <svg
                aria-hidden
                viewBox={`0 0 ${LIFE_CHART_WIDTH} ${LIFE_CHART_HEIGHT}`}
                className="h-auto w-full"
                fill="none"
            >
                <line
                    x1={0}
                    x2={LIFE_CHART_WIDTH}
                    y1={scale.y(0)}
                    y2={scale.y(0)}
                    className="stroke-border-subtle"
                />
                {points
                    .filter((p) => marked.has(p.turn))
                    .map((p) => (
                        <g key={p.turn} data-turning-point={p.turn}>
                            <line
                                x1={scale.x(p.turn)}
                                x2={scale.x(p.turn)}
                                y1={0}
                                y2={LIFE_CHART_HEIGHT}
                                strokeDasharray="2 3"
                                className="stroke-border-strong"
                            />
                            <circle
                                cx={scale.x(p.turn)}
                                cy={scale.y(p.self)}
                                r={3.5}
                                className="fill-signal-self"
                            />
                            <circle
                                cx={scale.x(p.turn)}
                                cy={scale.y(p.opponent)}
                                r={3.5}
                                className="fill-signal-opponent"
                            />
                        </g>
                    ))}
                <polyline
                    data-series="self"
                    points={lifeLine(points, "self", scale)}
                    strokeWidth={2}
                    className="stroke-signal-self"
                />
                <polyline
                    data-series="opponent"
                    points={lifeLine(points, "opponent", scale)}
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    className="stroke-signal-opponent"
                />
            </svg>
            <div
                aria-hidden
                className="type-secondary flex justify-between text-text-muted"
            >
                <span>Start</span>
                <span>Turn {points.at(-1)?.turn}</span>
            </div>
            <table className="sr-only">
                <caption>Life totals turn by turn</caption>
                <thead>
                    <tr>
                        <th scope="col">Turn</th>
                        <th scope="col">{selfName}</th>
                        <th scope="col">{opponentName}</th>
                    </tr>
                </thead>
                <tbody>
                    {points.map((p) => (
                        <tr key={p.turn}>
                            <th scope="row">
                                {p.turn === 0 ? "Start" : p.turn}
                            </th>
                            <td>{p.self}</td>
                            <td>{p.opponent}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {turns.length > 0 && (
                <ul
                    aria-label="Turning points"
                    className="type-secondary mt-1 text-text-muted"
                >
                    {turns.map((t) => (
                        <li key={t.turn}>
                            Turn {t.turn}:{" "}
                            {[
                                t.selfChange !== 0 &&
                                    `${selfName} ${signed(t.selfChange)}`,
                                t.opponentChange !== 0 &&
                                    `${opponentName} ${signed(t.opponentChange)}`,
                            ]
                                .filter(Boolean)
                                .join(", ")}
                        </li>
                    ))}
                </ul>
            )}
        </figure>
    );
}
