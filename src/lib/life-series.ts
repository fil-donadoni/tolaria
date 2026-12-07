// The end-of-game life chart's data (issue #11685), as pure functions of what
// the public view carries once a game is over: `lifeSeries` — a flat array,
// one value per player per entry, in `players` order; entry 0 is the starting
// totals and entry k the totals as global turn k ended
// (`convex/gre/gameRecord.ts`).

/** One point of the chart: both life totals as global turn `turn` ended
 *  (turn 0 = the start of the game). */
export interface LifePoint {
    turn: number;
    self: number;
    opponent: number;
}

/** A turn on which the life difference moved: what each total did on it. */
export interface TurningPoint {
    turn: number;
    selfChange: number;
    opponentChange: number;
}

/** How many turning points the chart marks. */
export const TURNING_POINT_COUNT = 3;

/** The chart's points from the viewer's side. The series stops at the last
 *  turn that ENDED, so the final point is the game-over totals on the turn
 *  the game ended. Empty when the game recorded no series. */
export function lifePoints(
    series: readonly number[] | undefined,
    seats: { self: number; opponent: number },
    finalTurn: number,
    finalLife: { self: number; opponent: number }
): LifePoint[] {
    const points: LifePoint[] = [];
    const entries = Math.floor((series?.length ?? 0) / 2);
    if (!series || entries === 0) return points;
    for (let turn = 0; turn < Math.min(entries, finalTurn); turn++) {
        points.push({
            turn,
            self: series[turn * 2 + seats.self],
            opponent: series[turn * 2 + seats.opponent],
        });
    }
    points.push({ turn: finalTurn, ...finalLife });
    return points;
}

/** The largest swings: the turns on which the life difference (self minus
 *  opponent) moved most, at most `count` of them, in turn order. A turn that
 *  left the difference where it was is never one; between equal swings the
 *  earlier turn wins. */
export function turningPoints(
    points: readonly LifePoint[],
    count: number = TURNING_POINT_COUNT
): TurningPoint[] {
    return points
        .slice(1)
        .map((point, i) => ({
            turn: point.turn,
            selfChange: point.self - points[i].self,
            opponentChange: point.opponent - points[i].opponent,
        }))
        .filter((p) => p.selfChange !== p.opponentChange)
        .sort(
            (a, b) =>
                Math.abs(b.selfChange - b.opponentChange) -
                    Math.abs(a.selfChange - a.opponentChange) || a.turn - b.turn
        )
        .slice(0, count)
        .sort((a, b) => a.turn - b.turn);
}
