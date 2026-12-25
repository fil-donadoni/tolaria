// `/admin/verdicts` as tabs (issue #13801): the Playbook review opens by
// default, `?tab=` names the others, one section is mounted at a time (the
// contested list reads the whole store), and a tab change keeps the review.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { reviewPositionBlock } from "@convex/playbookReviewFile";
import { verdictsSearch, type VerdictsSearch } from "~/lib/verdictsTab";
import AdminVerdictsRoute from "../admin-verdicts.route";

let search: VerdictsSearch = {};

vi.mock("@tanstack/react-router", () => ({
    useSearch: () => search,
    useNavigate: () => (to: { search: VerdictsSearch }) => {
        search = to.search;
    },
}));
vi.mock("convex/react", () => ({ useQuery: () => undefined }));
vi.mock("@/components/admin/verdict-disagreement-panel", () => ({
    default: () => <p>disagreements section</p>,
}));
vi.mock("@/components/admin/verdict-review-panel", () => ({
    default: () => <p>contested section</p>,
}));

beforeEach(() => {
    window.localStorage.clear();
    search = {};
});

describe("/admin/verdicts tabs (issue #13801)", () => {
    it("opens on the Playbook review, the first tab, alone", () => {
        render(<AdminVerdictsRoute />);
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
            "Playbook review",
            "Disagreements",
            "Contested",
        ]);
        expect(screen.getByText("No review is loaded")).toBeTruthy();
        expect(screen.queryByText("disagreements section")).toBeNull();
        expect(screen.queryByText("contested section")).toBeNull();
    });

    it("opens the tab the address names", () => {
        search = { tab: "contested" };
        render(<AdminVerdictsRoute />);
        expect(screen.getByText("contested section")).toBeTruthy();
        expect(screen.queryByText("No review is loaded")).toBeNull();
    });

    it("drops an unknown tab, and keeps the default out of the address", () => {
        expect(verdictsSearch({ tab: "nope" })).toEqual({});
        expect(verdictsSearch({ tab: "playbook" })).toEqual({});
        expect(verdictsSearch({ tab: "disagreements" })).toEqual({
            tab: "disagreements",
        });
    });

    it("keeps the rulings over a look at another tab, even when the browser refuses to save", async () => {
        const refuse = vi
            .spyOn(Storage.prototype, "setItem")
            .mockImplementation(() => {
                throw new Error("quota");
            });
        const page = render(<AdminVerdictsRoute />);
        // The router is stood in for: a tab press sets the address, then the
        // page is drawn again.
        const openTab = (name: string) => {
            fireEvent.click(screen.getByRole("tab", { name }));
            page.rerender(<AdminVerdictsRoute />);
        };
        const text = reviewPositionBlock({
            positionId: "g#1",
            decisionClass: "pass",
            pool: "classic",
            deck: "goblins",
            plan: "aggro",
            opponentDeck: "stasis",
            spec: { cards: [] },
            seat: "me",
            candidates: [
                { label: "pass", verdictIndexes: [0] },
                { label: "attack", verdictIndexes: [1] },
            ],
            model: {
                verdictIndexes: [],
                reasoning: "",
                factors: [],
                textsRead: [],
            },
            botPickIndex: -1,
        });
        fireEvent.change(screen.getByLabelText(/Owner sample/), {
            target: { files: [new File([text], "blind.md")] },
        });
        fireEvent.click(
            (await screen.findAllByTestId("playbook-review-move"))[0]
        );
        expect(screen.getByText(/could not keep the review/)).toBeTruthy();
        openTab("Disagreements");
        expect(screen.getByText("disagreements section")).toBeTruthy();
        openTab("Playbook review");
        expect(screen.getByText(/1 of 1 ruled/)).toBeTruthy();
        refuse.mockRestore();
    });
});
