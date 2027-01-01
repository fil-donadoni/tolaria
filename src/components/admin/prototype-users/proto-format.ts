// PROTOTYPE — throwaway. Text helpers and the sort shared by the variants.
import type { SortState } from "~/lib/adminTableSort";
import { sortRows } from "~/lib/adminTableSort";
import { NOW, type ProtoUser } from "./proto-data";

export type UserSortKey =
    | "nickname"
    | "email"
    | "games"
    | "limitedPlayed"
    | "limitedCreated"
    | "customDecks"
    | "reportCount"
    | "lastSeenAt"
    | "lastGameAt";

export const USER_COLUMNS: {
    key: UserSortKey;
    label: string;
    numeric: boolean;
}[] = [
    { key: "nickname", label: "Username", numeric: false },
    { key: "email", label: "Email", numeric: false },
    { key: "games", label: "Games", numeric: true },
    { key: "limitedPlayed", label: "Limited played", numeric: true },
    { key: "limitedCreated", label: "Limited created", numeric: true },
    { key: "customDecks", label: "Decks", numeric: true },
    { key: "reportCount", label: "Reports", numeric: true },
    { key: "lastSeenAt", label: "Last seen", numeric: false },
    { key: "lastGameAt", label: "Last game", numeric: false },
];

export function ago(at: number | null): string {
    if (at === null) return "never";
    const minutes = Math.round((NOW - at) / 60_000);
    if (minutes < 10) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 60) return `${days} d ago`;
    return `${Math.round(days / 30)} mo ago`;
}

export function exact(at: number | null): string {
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

export function day(at: number): string {
    return new Date(at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

export function wld(r: { w: number; l: number; d: number }): string {
    return `${r.w}–${r.l}–${r.d}`;
}

export type RoleFilter = "all" | "admin" | "tester" | "player";

/** An admin is listed as an admin only, though every admin is a tester. */
export function roleOf(user: ProtoUser): Exclude<RoleFilter, "all"> {
    return user.role ?? "player";
}

export function visibleUsers(
    users: ProtoUser[],
    search: string,
    role: RoleFilter,
    sort: SortState<UserSortKey>
): ProtoUser[] {
    const q = search.trim().toLowerCase();
    const hits = users.filter(
        (u) =>
            (role === "all" || roleOf(u) === role) &&
            (q === "" ||
                u.nickname.toLowerCase().includes(q) ||
                (u.email ?? "").includes(q))
    );
    return sortRows(hits, sort, (u, key) => {
        const value = u[key];
        return value ?? (key === "email" ? "" : 0);
    });
}
