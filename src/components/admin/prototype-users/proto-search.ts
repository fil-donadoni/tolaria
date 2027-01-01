// PROTOTYPE — throwaway. The page's URL: list view, role filter, open user and
// its tab all survive a reload and the browser's Back.
export const DETAIL_TABS = ["overview", "games", "limited", "reports"] as const;
export type DetailTab = (typeof DETAIL_TABS)[number];
const ROLES = ["admin", "tester", "player"] as const;

export interface UsersSearch {
    /** Absent = the table. */
    view?: "seen";
    role?: (typeof ROLES)[number];
    user?: string;
    tab?: DetailTab;
}

export function parseUsersSearch(search: Record<string, unknown>): UsersSearch {
    return {
        view: search.view === "seen" ? "seen" : undefined,
        role: ROLES.find((r) => r === search.role),
        user: typeof search.user === "string" ? search.user : undefined,
        tab: DETAIL_TABS.find((t) => t === search.tab),
    };
}
