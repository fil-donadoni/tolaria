// The Playbook review (issue #11779): an owner sample uploaded, its
// positions listed, one opened on the disagreement review's board, ruled
// with a button, and the file handed back with the ruling written in —
// nothing sent to the server but the stateless board query.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import {
    parseReviewFile,
    reviewPositionBlock,
    type ReviewPosition,
} from "@convex/playbookReviewFile";
import { movesLine } from "../playbook-review-model";
import PlaybookReviewPanel from "../playbook-review-panel";

const mutation = vi.fn();
const queried: unknown[] = [];

vi.mock("convex/react", () => ({
    useQuery: (_ref: unknown, args: unknown) => {
        queried.push(args);
        return undefined;
    },
    useMutation: () => mutation,
    useAction: () => mutation,
}));

vi.mock("@convex/_generated/api", () => {
    const leaf = (name: string): unknown =>
        new Proxy(
            { _name: name },
            {
                get: (target, prop) =>
                    prop === "_name" || typeof prop === "symbol"
                        ? Reflect.get(target, prop)
                        : leaf(String(prop)),
            }
        );
    return { api: leaf("") };
});

function position(id: string, deck = "white-weenie"): ReviewPosition {
    return {
        positionId: id,
        decisionClass: "land-drop",
        pool: "classic",
        deck,
        plan: "aggro",
        opponentDeck: "mono-black",
        spec: { cards: [{ name: "Plains", owner: "me", zone: "hand" }] },
        seat: "me",
        candidates: [
            { label: "pass", verdictIndexes: [0] },
            { label: "play Plains", verdictIndexes: [1] },
        ],
        model: {
            verdictIndexes: [1],
            reasoning: "Develop the mana.",
            factors: ["mana"],
            textsRead: ["guidelines/land-drop"],
        },
        botPickIndex: 0,
    };
}

const TEXT = [
    "# 2 Synthetic Verdicts to read",
    reviewPositionBlock(position("g#1")),
    reviewPositionBlock(position("g#2", "goblins")),
    "",
].join("\n");

let downloaded: Blob | null = null;

beforeEach(() => {
    window.localStorage.clear();
    mutation.mockClear();
    queried.length = 0;
    downloaded = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
        downloaded = blob;
        return "blob:review";
    });
    URL.revokeObjectURL = vi.fn();
});

async function upload(text: string) {
    render(<PlaybookReviewPanel />);
    const input = screen.getByLabelText(/Owner sample/);
    fireEvent.change(input, {
        target: { files: [new File([text], "owner-sample.md")] },
    });
}

describe("Playbook review (issue #11779)", () => {
    it("lists the uploaded positions, rules one with a button, hands the file back", async () => {
        await upload(TEXT);
        await waitFor(() =>
            expect(screen.getAllByTestId("playbook-review-row")).toHaveLength(2)
        );
        // Both moves the owner rules between, in the list and the detail.
        expect(
            screen.getAllByTestId("playbook-review-row")[0].textContent
        ).toContain("Model: play Plains · Bot: pass");
        fireEvent.click(screen.getAllByTestId("playbook-review-row")[0]);
        expect(screen.getByTestId("playbook-review-moves").textContent).toBe(
            "Model: play Plains · Bot: pass"
        );
        expect(screen.getByTestId("playbook-review-detail")).toBeTruthy();
        // The board is the disagreement review's, asked for this spec.
        expect(queried).toContainEqual({
            spec: position("g#1").spec,
            seat: "me",
        });
        expect(screen.getByText("Develop the mana.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "pass" }));
        fireEvent.click(
            screen.getByRole("button", { name: "Another move is right" })
        );
        // The next unruled position opens.
        await waitFor(() =>
            expect(screen.getByText(/goblins vs mono-black/)).toBeTruthy()
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Download with my rulings" })
        );
        expect(downloaded).not.toBeNull();
        const back = parseReviewFile(
            await (downloaded as unknown as Blob).text()
        );
        expect(back.rulings.get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "other",
            ownerIndexes: [0],
        });
        expect(back.rulings.has("g#2")).toBe(false);
        expect(mutation).not.toHaveBeenCalled();
    });

    it("asks for the board after the position's setup steps (issue #13988)", async () => {
        const setup: ReviewPosition["setup"] = [
            {
                kind: "cast",
                card: "Lightning Bolt",
                by: "opp",
                target: "Grizzly Bears",
            },
        ];
        await upload(reviewPositionBlock({ ...position("g#1"), setup }));
        await waitFor(() =>
            expect(screen.getAllByTestId("playbook-review-row")).toHaveLength(1)
        );
        fireEvent.click(screen.getAllByTestId("playbook-review-row")[0]);
        expect(queried).toContainEqual({
            spec: position("g#1").spec,
            setup,
            seat: "me",
        });
    });

    it("says when the model and the Bot played the same move, never for a move in no candidate (issue #11795)", () => {
        const agree = { ...position("g#1"), botPickIndex: 1 };
        expect(movesLine(agree)).toBe("Model and Bot: play Plains");
        const lost = {
            ...position("g#1"),
            botPickIndex: 9,
            model: { ...position("g#1").model, verdictIndexes: [8] },
        };
        expect(movesLine(lost)).toBe(
            "Model: (no candidate) · Bot: (no candidate)"
        );
    });

    it("keeps the review in this browser: a reload resumes it with its rulings (issue #11837)", async () => {
        await upload(TEXT);
        await waitFor(() =>
            expect(screen.getAllByTestId("playbook-review-row")).toHaveLength(2)
        );
        fireEvent.click(screen.getAllByTestId("playbook-review-row")[0]);
        fireEvent.click(
            screen.getByRole("button", { name: "The model was right" })
        );
        cleanup();
        // The page opened again — a reload, or a laptop back from sleep.
        render(<PlaybookReviewPanel />);
        expect(
            screen.getByText(
                /Resumed from this browser: owner-sample.md, 1 of 2 ruled/
            )
        ).toBeTruthy();
        expect(screen.getAllByTestId("playbook-review-row")).toHaveLength(2);
        fireEvent.click(
            screen.getByRole("button", { name: "Clear saved review" })
        );
        expect(screen.queryAllByTestId("playbook-review-row")).toHaveLength(0);
        cleanup();
        render(<PlaybookReviewPanel />);
        expect(screen.queryAllByTestId("playbook-review-row")).toHaveLength(0);
    });

    it("resumes a file ruled in part", async () => {
        const ruledText =
            TEXT +
            '```playbook-ruling\n{"positionId":"g#2","ruling":"model"}\n```\n';
        await upload(ruledText);
        await waitFor(() =>
            expect(
                screen.getByText(/2 Synthetic Verdicts · 1 ruled/)
            ).toBeTruthy()
        );
        expect(screen.getByText(/The model was right/)).toBeTruthy();
    });

    it("names what is wrong with a file it cannot read", async () => {
        await upload("# just prose");
        await waitFor(() =>
            expect(screen.getByText(/no playbook-position block/)).toBeTruthy()
        );
        expect(screen.queryByTestId("playbook-review-row")).toBeNull();
    });
});
