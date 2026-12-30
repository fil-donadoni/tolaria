// `/coverage` (issue #15240): the counts for everyone, the per-card list for
// admins only — a non-admin's client must not even ask for it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import coverage from "../../../data/corpus-coverage.json";
import {
    COVERAGE_ROWS,
    completeCount,
    completePercent,
    formatCount,
} from "~/lib/corpusCoverage";
import CoverageRoute from "../coverage.route";

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));
vi.mock("convex/react", () => ({ useQuery }));
vi.mock("@convex/_generated/api", () => ({
    api: {
        users: { currentUser: "currentUser" },
        corpusCoverage: { listBotGaps: "listBotGaps" },
    },
}));

const GAPS = [
    {
        oracleId: "1",
        name: "Jump",
        source: "hand-written",
        cause: "never-chosen",
        formats: ["premodern"],
    },
    {
        oracleId: "2",
        name: "Camouflage",
        source: "grammar",
        cause: "position-unmodelled",
        formats: [],
    },
];

function signedInAs(user: { isAdmin?: boolean } | null | undefined): void {
    useQuery.mockImplementation((ref: string) =>
        ref === "currentUser" ? user : GAPS
    );
}

const asked = () => useQuery.mock.calls.map(([ref]) => ref as string);

beforeEach(() => useQuery.mockReset());
afterEach(() => cleanup());

describe("CoverageRoute", () => {
    it("shows any user the total and every Format's percentage", () => {
        signedInAs({});
        const { container, getByText } = render(<CoverageRoute />);
        expect(
            container.querySelector("[data-coverage-total]")?.textContent
        ).toBe(completePercent(coverage.total));
        expect(
            container.querySelectorAll("[data-coverage-format]")
        ).toHaveLength(coverage.formats.length);
        expect(getByText("Premodern")).toBeTruthy();
    });

    /** Everything the counts panels say, the admin list left out. */
    function countsText(): string {
        const { container } = render(<CoverageRoute />);
        container.querySelector("[data-corpus-bot-gaps]")?.remove();
        return container.textContent ?? "";
    }
    const BREAKDOWN = /by hand|from the card's text|playable/i;

    it.each([
        ["a non-admin", {}],
        ["a user still loading", undefined],
    ])("shows %s how many cards are complete, not how", (_who, user) => {
        signedInAs(user);
        const text = countsText();
        for (const counts of [coverage.total, ...coverage.formats])
            expect(text).toContain(
                `${formatCount(completeCount(counts))} of ${formatCount(counts.cards)} cards complete`
            );
        expect(text).not.toMatch(BREAKDOWN);
    });

    it("shows an admin where the cards stand", () => {
        signedInAs({ isAdmin: true });
        const text = countsText();
        for (const { label } of COVERAGE_ROWS) expect(text).toContain(label);
        expect(text).toContain(
            `${formatCount(coverage.formats[0].handWritten)} by hand`
        );
    });

    it.each([
        ["a non-admin", {}],
        ["a user still loading", undefined],
    ])("never asks for the admin list for %s", (_who, user) => {
        signedInAs(user);
        const { container } = render(<CoverageRoute />);
        expect(container.querySelector("[data-corpus-bot-gaps]")).toBeNull();
        expect(asked()).not.toContain("listBotGaps");
    });

    it("gives an admin one tab per reason, showing one reason at a time", () => {
        signedInAs({ isAdmin: true });
        const { getAllByRole, getByRole, queryByText } = render(
            <CoverageRoute />
        );
        expect(getAllByRole("tab").map((t) => t.textContent)).toEqual([
            "Never chosen1",
            "No test position1",
        ]);
        expect(getByRole("tabpanel").textContent).toContain("Jump");
        expect(queryByText("Camouflage")).toBeNull();
        fireEvent.click(getByRole("tab", { name: /No test position/ }));
        expect(getByRole("tabpanel").textContent).toContain("Camouflage");
        expect(queryByText("Jump")).toBeNull();
    });

    it("keeps every tab while searching, each with its matches", () => {
        signedInAs({ isAdmin: true });
        const { getAllByRole, getByLabelText, getByRole } = render(
            <CoverageRoute />
        );
        fireEvent.change(getByLabelText("Search cards by name"), {
            target: { value: "camo" },
        });
        expect(getAllByRole("tab").map((t) => t.textContent)).toEqual([
            "Never chosen0",
            "No test position1",
        ]);
        expect(getByRole("tabpanel").textContent).toContain(
            "No card matches in this tab."
        );
    });
});

describe("completePercent", () => {
    it("rounds down, so 100% means every card", () => {
        const counts = {
            cards: 10_000,
            grammar: 9_999,
            handWritten: 0,
            botGap: 1,
            untested: 0,
        };
        expect(completePercent(counts)).toBe("99.9%");
        expect(completePercent({ ...counts, grammar: 10_000 })).toBe("100.0%");
    });
});
