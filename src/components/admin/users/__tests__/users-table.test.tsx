// The whole row opens the User; its link answers for itself (issue #15571).
import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AdminUserRow } from "@/lib/adminUsers";
import UsersTable from "../users-table";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({
        useSearch: () => ({ role: "tester" }),
        useNavigate: () => navigate,
    }),
    Link: ({ children }: { children: ReactNode }) => (
        <a href="#user">{children}</a>
    ),
}));

const NONE = { win: 0, loss: 0, draw: 0 };
const ada: AdminUserRow = {
    _id: "u1" as AdminUserRow["_id"],
    nickname: "Ada",
    email: "ada@example.com",
    avatar: null,
    role: "tester",
    joinedAt: 0,
    lastSeenAt: null,
    lastMatchAt: null,
    matches: 41,
    matchDays: [],
    limitedPlayed: 0,
    limitedCreated: 0,
    decks: 0,
    limitedDecks: 0,
    reports: 0,
    human: NONE,
    bot: NONE,
    solo: 0,
    recentMatches: 0,
    status: "gone",
};

beforeEach(() => {
    navigate.mockClear();
    render(
        <UsersTable
            users={[ada]}
            sort={{ key: "matches", direction: "desc" }}
            onSort={() => undefined}
        />
    );
});

it("opens the User from any cell, keeping the filters", () => {
    fireEvent.click(screen.getByText("41"));
    expect(navigate).toHaveBeenCalledExactlyOnceWith({
        search: { role: "tester", user: "u1" },
    });
});

it("leaves a click on the name to its link", () => {
    fireEvent.click(screen.getByText("Ada"));
    expect(navigate).not.toHaveBeenCalled();
});
