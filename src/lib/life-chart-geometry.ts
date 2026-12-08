// Where the end-of-game life chart's points land, in the units of its SVG
// `viewBox` (issue #11685).

import type { LifePoint } from "./life-series";

export const LIFE_CHART_WIDTH = 280;
export const LIFE_CHART_HEIGHT = 120;
/** Room kept on every side for a marker drawn on an extreme point. */
const INSET = 6;

export interface LifeChartScale {
    x: (turn: number) => number;
    y: (life: number) => number;
}

/** The scale that fits `points`: turns left to right, life bottom to top,
 *  zero always on the chart. */
export function lifeChartScale(points: readonly LifePoint[]): LifeChartScale {
    const lives = points.flatMap((p) => [p.self, p.opponent]);
    const low = Math.min(0, ...lives);
    const span = Math.max(0, ...lives) - low || 1;
    const lastTurn = points.at(-1)?.turn || 1;
    return {
        x: (turn) => INSET + (turn / lastTurn) * (LIFE_CHART_WIDTH - 2 * INSET),
        y: (life) =>
            LIFE_CHART_HEIGHT -
            INSET -
            ((life - low) / span) * (LIFE_CHART_HEIGHT - 2 * INSET),
    };
}

/** The `points` attribute of one player's polyline. */
export function lifeLine(
    points: readonly LifePoint[],
    seat: "self" | "opponent",
    scale: LifeChartScale
): string {
    return points
        .map((p) => `${scale.x(p.turn)},${scale.y(p[seat])}`)
        .join(" ");
}
