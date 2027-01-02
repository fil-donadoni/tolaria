// Rows, filters and words of the admin Users page (issue #15571). Pure, so the
// filter algebra and the grid are testable without a table.
import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { FORMAT_LABELS, isFormatId } from "@convex/formatAdmission";
import {
    activityStatus,
    presentHours,
    RECENT_DAYS,
    recentMatchCount,
    type ActivityStatus,
} from "@convex/lib/userActivity";
import { limitedOriginLabel } from "@convex/limited/limitedOrigin";
import { sortRows, type SortState } from "./adminTableSort";
import type { UserRole } from "./adminUsersSearch";

export type AdminUser = FunctionReturnType<
    typeof api.adminUsers.listUsers
>["users"][number];
export type AdminUserDetail = NonNullable<
    FunctionReturnType<typeof api.adminUsers.getUser>
>;
export type AdminUserMatch = FunctionReturnType<
    typeof api.adminUsers.listUserMatches
>["page"][number];
export type UserHabits = FunctionReturnType<
    typeof api.adminUsers.getUserHabits
>;

/** A row with the two numbers that depend on the moment it is read. */
export interface AdminUserRow extends AdminUser {
    recentMatches: number;
    status: ActivityStatus;
}

export function withActivity(user: AdminUser, now: number): AdminUserRow {
    return {
        ...user,
        recentMatches: recentMatchCount(user.matchDays, now),
        status: activityStatus(user, now),
    };
}

export type UserSortKey =
    | "nickname"
    | "email"
    | "status"
    | "matches"
    | "recentMatches"
    | "limitedPlayed"
    | "limitedCreated"
    | "decks"
    | "reports"
    | "lastSeenAt"
    | "lastMatchAt";

export const USER_COLUMNS: { key: UserSortKey; label: string }[] = [
    { key: "nickname", label: "Username" },
    { key: "email", label: "Email" },
    { key: "status", label: "Status" },
    { key: "matches", label: "Matches" },
    { key: "recentMatches", label: "Last 30 days" },
    { key: "limitedPlayed", label: "Limited played" },
    { key: "limitedCreated", label: "Limited created" },
    { key: "decks", label: "Decks" },
    { key: "reports", label: "Reports" },
    { key: "lastSeenAt", label: "Last seen" },
    { key: "lastMatchAt", label: "Last match" },
];

export const STATUS_LABEL: Record<ActivityStatus, string> = {
    new: "New",
    active: "Active",
    fading: "Fading",
    gone: "Gone",
};
/** From coming in to gone: how the Status column sorts. */
const STATUS_ORDER: Record<ActivityStatus, number> = {
    new: 0,
    active: 1,
    fading: 2,
    gone: 3,
};

export function visibleUsers(
    users: readonly AdminUserRow[],
    filters: { text: string; role?: UserRole; status?: ActivityStatus },
    sort: SortState<UserSortKey>
): AdminUserRow[] {
    const q = filters.text.trim().toLowerCase();
    const hits = users.filter(
        (u) =>
            (!filters.role || u.role === filters.role) &&
            (!filters.status || u.status === filters.status) &&
            (q === "" ||
                u.nickname.toLowerCase().includes(q) ||
                (u.email ?? "").toLowerCase().includes(q))
    );
    return sortRows(hits, sort, (u, key) => {
        if (key === "status") return STATUS_ORDER[u.status];
        return u[key] ?? (key === "email" ? "" : 0);
    });
}

export function ago(at: number | null, now: number): string {
    if (at === null) return "never";
    const minutes = Math.round((now - at) / 60_000);
    if (minutes < 10) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 60) return `${days} d ago`;
    return `${Math.round(days / 30)} mo ago`;
}

export function exactTime(at: number | null): string {
    return at === null
        ? "Never"
        : new Date(at).toLocaleString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
          });
}

export function dayLabel(at: number): string {
    return new Date(at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

/** What the page says about how far back its Match numbers go. */
export function countingNote(since: number | null): string {
    return since === null
        ? "No match has been recorded yet."
        : `Matches are counted since ${dayLabel(since)}.`;
}

export function formatName(format: string): string {
    return isFormatId(format) ? FORMAT_LABELS[format] : format;
}

export function originName(origin: string): string {
    return limitedOriginLabel(origin) ?? origin;
}

export function opponentName(match: AdminUserMatch): string {
    if (match.kind === "solo") return "Solo";
    if (match.kind === "bot")
        return match.opponentName ? `${match.opponentName} (Bot)` : "Bot";
    return match.opponentName ?? "Deleted user";
}

const ENDING_LABEL: Record<string, string> = {
    played: "Played out",
    conceded: "Conceded",
    "conceded-self": "They conceded",
    "conceded-opponent": "Opponent conceded",
    timeout: "Timed out",
    "timeout-self": "They ran out of time",
    "timeout-opponent": "Opponent ran out of time",
    fault: "Bot fault",
};

export function endingLabel(key: string): string {
    return ENDING_LABEL[key] ?? key;
}

/** "They conceded, turn 4". */
export function matchEnding(match: AdminUserMatch): string {
    const sided =
        (match.ending === "conceded" || match.ending === "timeout") &&
        match.result !== "none" &&
        match.result !== "draw";
    const label = endingLabel(
        sided
            ? `${match.ending}-${match.result === "loss" ? "self" : "opponent"}`
            : match.ending
    );
    return match.lastTurn === null ? label : `${label}, turn ${match.lastTurn}`;
}

export function matchLength(match: {
    startedAt: number;
    finishedAt: number;
}): string {
    const minutes = Math.max(
        1,
        Math.round((match.finishedAt - match.startedAt) / 60_000)
    );
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface Presence {
    /** `[weekday][hour]` = on how many days the User was here then. Monday
     *  first, in the reader's timezone. */
    grid: number[][];
    /** The fullest cell's count, 0 when there is none. */
    peak: number;
    /** Distinct local days in the last `RECENT_DAYS`. */
    activeDays: number;
    busiest: { weekday: number; hour: number } | null;
}

/** The presence rows, stored by UTC hour, read in local time. */
export function presenceOf(days: UserHabits["days"], now: number): Presence {
    const grid = WEEKDAYS.map(() => Array.from({ length: 24 }, () => 0));
    const recent = new Set<string>();
    // Whole calendar days, today included: a rolling window touches one more.
    const today = new Date(now);
    const since = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - (RECENT_DAYS - 1)
    ).getTime();
    for (const at of days.flatMap(presentHours)) {
        const local = new Date(at);
        grid[(local.getDay() + 6) % 7]![local.getHours()]!++;
        if (at >= since) recent.add(local.toDateString());
    }
    const peak = Math.max(...grid.flat());
    const weekday = grid.findIndex((row) => row.includes(peak));
    return {
        grid,
        peak,
        activeDays: recent.size,
        busiest:
            peak === 0 ? null : { weekday, hour: grid[weekday]!.indexOf(peak) },
    };
}
