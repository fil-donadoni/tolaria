// Pure half of the admin Users page (issue #15571): the clock arithmetic of
// the presence rows, the 30-day Match count, the activity status and the
// summary of what a User plays. No database, no clock of its own, so the
// server and the page share one definition of each number.
import type { MatchEnding, MatchOpponentKind } from "./userActivityTypes";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** A presence mark is rewritten at most this often while the hour holds. */
export const SEEN_THROTTLE_MS = 15 * 60_000;
/** The window of "Matches lately". */
export const RECENT_DAYS = 30;
/** The days the weekday and hour grid is drawn from. */
export const PRESENCE_DAYS = 90;
/** The Matches the preferences are read from, newest first. */
export const PREFERENCE_MATCHES = 200;

const NEW_DAYS = 14;
const ACTIVE_DAYS = 7;
const FADING_DAYS = 30;

/** Days since the epoch, UTC: the key of a presence row. The page turns it
 *  back into local time, so the stored key never depends on a timezone. */
export function utcDay(at: number): number {
    return Math.floor(at / DAY_MS);
}

/** The bit of `at`'s UTC hour in a presence row's 24-bit mask. */
export function hourBit(at: number): number {
    return 1 << Math.floor((at % DAY_MS) / HOUR_MS);
}

/** The start of every hour a presence row marks, as epoch milliseconds. */
export function presentHours(row: { day: number; hours: number }): number[] {
    const starts: number[] = [];
    for (let hour = 0; hour < 24; hour++) {
        if (row.hours & (1 << hour))
            starts.push(row.day * DAY_MS + hour * HOUR_MS);
    }
    return starts;
}

/** The presence rows of the last `PRESENCE_DAYS` days. */
export function presenceWindow<T extends { day: number }>(
    days: readonly T[],
    now: number
): T[] {
    return days.filter((d) => d.day > utcDay(now) - PRESENCE_DAYS);
}

export interface MatchDay {
    day: number;
    matches: number;
}

/** One more Match on `at`'s day, with the days outside the window dropped:
 *  the list never holds more than `RECENT_DAYS` entries. */
export function addMatchDay(days: readonly MatchDay[], at: number): MatchDay[] {
    const today = utcDay(at);
    const kept = days.filter(
        (d) => d.day > today - RECENT_DAYS && d.day !== today
    );
    const before = days.find((d) => d.day === today)?.matches ?? 0;
    return [...kept, { day: today, matches: before + 1 }];
}

/** Matches in the last `RECENT_DAYS` days. Counted at read time, so a User who
 *  stopped playing falls to zero with no write. */
export function recentMatchCount(
    days: readonly MatchDay[],
    now: number
): number {
    return days
        .filter((d) => d.day > utcDay(now) - RECENT_DAYS)
        .reduce((sum, d) => sum + d.matches, 0);
}

export const ACTIVITY_STATUSES = ["new", "active", "fading", "gone"] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

/** Growing or leaving. A recent sign-up is New whatever they did since. */
export function activityStatus(
    user: { joinedAt: number; lastSeenAt: number | null },
    now: number
): ActivityStatus {
    if (now - user.joinedAt <= NEW_DAYS * DAY_MS) return "new";
    if (user.lastSeenAt === null) return "gone";
    const away = now - user.lastSeenAt;
    if (away <= ACTIVE_DAYS * DAY_MS) return "active";
    return away <= FADING_DAYS * DAY_MS ? "fading" : "gone";
}

/** What `summarizeMatches` reads of a Match Record. */
export interface SummarizedMatch {
    kind: MatchOpponentKind;
    format: string;
    bestOf: 1 | 3;
    deckName: string;
    ending: MatchEnding;
    result: "win" | "loss" | "draw" | "none";
    tabletop?: boolean;
    botDifficulty?: string;
    limitedOrigin?: string;
}

export interface Tally {
    key: string;
    matches: number;
}

export interface MatchSummary {
    matches: number;
    decks: Tally[];
    formats: Tally[];
    bestOf: Tally[];
    opponents: Tally[];
    botDifficulties: Tally[];
    limitedOrigins: Tally[];
    /** How the Matches ended, from this User's side. Tabletop is left out:
     *  conceding is the only way a Tabletop Match ends. */
    endings: Tally[];
}

function tally(values: readonly (string | undefined)[]): Tally[] {
    const counts = new Map<string, number>();
    for (const value of values) {
        if (value !== undefined)
            counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts]
        .map(([key, matches]) => ({ key, matches }))
        .sort((a, b) => b.matches - a.matches || a.key.localeCompare(b.key));
}

/** Whose concession or clock it was matters: conceding often is a sign of
 *  frustration, being conceded to is not. */
function endingKey(match: SummarizedMatch): string | undefined {
    if (match.tabletop) return undefined;
    if (match.ending === "played" || match.ending === "fault")
        return match.ending;
    if (match.result === "none") return match.ending;
    return `${match.ending}-${match.result === "loss" ? "self" : "opponent"}`;
}

export function summarizeMatches(
    matches: readonly SummarizedMatch[]
): MatchSummary {
    return {
        matches: matches.length,
        decks: tally(matches.map((m) => m.deckName)),
        formats: tally(matches.map((m) => m.format)),
        bestOf: tally(matches.map((m) => String(m.bestOf))),
        opponents: tally(matches.map((m) => m.kind)),
        botDifficulties: tally(matches.map((m) => m.botDifficulty)),
        limitedOrigins: tally(matches.map((m) => m.limitedOrigin)),
        endings: tally(matches.map(endingKey)),
    };
}
