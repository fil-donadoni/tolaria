// The admin Users page's URL (issue #15571): list view and filters, the open
// User, their tab, and the Match or deck open inside it. All of it survives a
// reload and the browser's Back.
import {
    ACTIVITY_STATUSES,
    type ActivityStatus,
} from "@convex/lib/userActivity";

export const USER_TABS = [
    "overview",
    "matches",
    "limited",
    "decks",
    "reports",
] as const;
export type UserTab = (typeof USER_TABS)[number];

export const USER_ROLES = ["admin", "tester", "player"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface UsersSearch {
    /** Absent = the table. */
    view?: "seen";
    role?: UserRole;
    status?: ActivityStatus;
    user?: string;
    /** Absent = the overview. */
    tab?: UserTab;
    match?: string;
    deck?: string;
}

const text = (value: unknown) =>
    typeof value === "string" && value !== "" ? value : undefined;

export function parseUsersSearch(search: Record<string, unknown>): UsersSearch {
    return {
        view: search.view === "seen" ? "seen" : undefined,
        role: USER_ROLES.find((r) => r === search.role),
        status: ACTIVITY_STATUSES.find((s) => s === search.status),
        user: text(search.user),
        tab: USER_TABS.find((t) => t === search.tab),
        match: text(search.match),
        deck: text(search.deck),
    };
}
