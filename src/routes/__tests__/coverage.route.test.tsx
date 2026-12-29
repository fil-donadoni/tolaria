// `/coverage` (issue #15240): the counts for everyone, the per-card list for
// admins only — a non-admin's client must not even ask for it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import coverage from "../../../data/corpus-coverage.json";
import { completePercent } from "~/lib/corpusCoverage";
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

    it.each([
        ["a non-admin", {}],
        ["a user still loading", undefined],
    ])("never asks for the admin list for %s", (_who, user) => {
        signedInAs(user);
        const { container } = render(<CoverageRoute />);
        expect(container.querySelector("[data-corpus-bot-gaps]")).toBeNull();
        expect(asked()).not.toContain("listBotGaps");
    });

    it("lists the gaps by reason for an admin, and filters by name", () => {
        signedInAs({ isAdmin: true });
        const { container, getByLabelText, queryByText } = render(
            <CoverageRoute />
        );
        expect(
            container.querySelector('[data-bot-gap-cause="never-chosen"]')
                ?.textContent
        ).toContain("Jump");
        fireEvent.change(getByLabelText("Search cards by name"), {
            target: { value: "camo" },
        });
        expect(queryByText("Jump")).toBeNull();
        expect(queryByText("Camouflage")).toBeTruthy();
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
