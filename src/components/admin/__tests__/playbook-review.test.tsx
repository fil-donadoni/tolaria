// The Playbook review (issue #11779, one screen since issue #13801): an owner
// sample uploaded, each position on the disagreement review's board, ruled by
// pressing the move, and the file handed back with the rulings written in —
// nothing sent to the server but the stateless board query.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
    parseReviewFile,
    reviewPositionBlock,
    type ReviewPosition,
} from "@convex/playbookReviewFile";
import { usePlaybookReview } from "~/hooks/usePlaybookReview";
import { reviewCandidateMarks } from "../playbook-review-model";
import PlaybookReview from "../playbook-review";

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

/** The review as the page holds it: the state above, the screen below. */
function Harness() {
    return <PlaybookReview review={usePlaybookReview()} />;
}

async function upload(text: string) {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText(/Owner sample/), {
        target: { files: [new File([text], "owner-sample.md")] },
    });
    await screen.findByText(/ruled ·/);
}

const moves = () => screen.getAllByTestId("playbook-review-move");
const at = () =>
    screen.getByRole("radio", { checked: true }).getAttribute("aria-label");
const both = () => screen.getByRole("button", { name: /Both stand/ });

async function rulings() {
    fireEvent.click(
        screen.getByRole("button", { name: "Download with my rulings" })
    );
    expect(downloaded).not.toBeNull();
    return parseReviewFile(await (downloaded as unknown as Blob).text())
        .rulings;
}

const threeMoves = (id: string): ReviewPosition => ({
    ...position(id),
    candidates: [
        ...position(id).candidates,
        { label: "cast Bolt", verdictIndexes: [2, 3] },
    ],
});

describe("Playbook review (issue #11779)", () => {
    it("opens the first position, rules it with one press, opens the next, hands the file back", async () => {
        await upload(TEXT);
        expect(at()).toBe("Position 1");
        // The board is the disagreement review's, asked for this spec.
        expect(queried).toContainEqual({
            spec: position("g#1").spec,
            seat: "me",
        });
        expect(screen.getByText("Develop the mana.")).toBeTruthy();
        expect(moves().map((m) => m.textContent)).toEqual([
            expect.stringContaining("pass · Bot"),
            expect.stringContaining("play Plains · model"),
        ]);
        fireEvent.click(moves()[0]);
        expect(at()).toBe("Position 2");
        expect(screen.getByText(/goblins vs mono-black/)).toBeTruthy();
        expect(screen.getByText(/1 of 2 ruled/)).toBeTruthy();
        const back = await rulings();
        expect(back.get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "other",
            ownerIndexes: [0],
        });
        expect(back.has("g#2")).toBe(false);
        expect(mutation).not.toHaveBeenCalled();
    });

    it("reads a press on the model's own move as the model being right, with the note", async () => {
        await upload(TEXT);
        fireEvent.change(screen.getByLabelText(/Note/), {
            target: { value: " the land first " },
        });
        fireEvent.click(moves()[1]);
        expect((await rulings()).get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "model",
            note: "the land first",
        });
        // The note was that position's, not the next one's.
        expect(
            (screen.getByLabelText(/Note/) as HTMLTextAreaElement).value
        ).toBe("");
    });

    it("rules both stand in one press when only one other move is offered (issue #13801)", async () => {
        await upload(TEXT);
        fireEvent.click(both());
        expect((await rulings()).get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "both",
            ownerIndexes: [0],
        });
        expect(at()).toBe("Position 2");
    });

    it("both stand waits for the other move when several are offered (issue #13801)", async () => {
        await upload(reviewPositionBlock(threeMoves("g#1")));
        fireEvent.click(both());
        expect(both().getAttribute("aria-pressed")).toBe("true");
        expect((moves()[1] as HTMLButtonElement).disabled).toBe(true);
        // The model's own move cannot stand beside itself, by key either.
        fireEvent.keyDown(window, { key: "2" });
        expect(screen.getByText(/0 of 1 ruled/)).toBeTruthy();
        fireEvent.click(moves()[2]);
        expect((await rulings()).get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "both",
            ownerIndexes: [2, 3],
        });
    });

    it("rules by the number key and B, never while a note is typed or a key is held (issue #13801)", async () => {
        await upload(TEXT);
        fireEvent.keyDown(screen.getByLabelText(/Note/), { key: "1" });
        fireEvent.keyDown(window, { key: "1", repeat: true });
        fireEvent.keyDown(window, { key: "9" });
        expect(screen.getByText(/0 of 2 ruled/)).toBeTruthy();
        fireEvent.keyDown(window, { key: "1" });
        fireEvent.keyDown(window, { key: "b" });
        const back = await rulings();
        expect(back.get("g#1")?.ruling).toBe("other");
        expect(back.get("g#2")?.ruling).toBe("both");
    });

    it("a double-click rules one position, not the next one too (issue #13801)", async () => {
        await upload(TEXT);
        fireEvent.click(moves()[0], { detail: 1 });
        fireEvent.click(moves()[0], { detail: 2 });
        expect(screen.getByText(/1 of 2 ruled/)).toBeTruthy();
    });

    it("a blind file shows neither a model nor both stand (issue #13801)", async () => {
        const blind = {
            ...position("g#1"),
            botPickIndex: -1,
            model: {
                verdictIndexes: [],
                reasoning: "No model was asked.",
                factors: [],
                textsRead: [],
            },
        };
        await upload(reviewPositionBlock(blind));
        expect(moves()).toHaveLength(2);
        expect(screen.queryByRole("button", { name: /Both stand/ })).toBeNull();
        expect(screen.queryByText("No model was asked.")).toBeNull();
        expect(screen.queryByText(/· (model|Bot)/)).toBeNull();
        fireEvent.click(moves()[1]);
        expect((await rulings()).get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "other",
            ownerIndexes: [1],
        });
    });

    it("B does nothing on a blind file: a move still rules (issue #13801)", async () => {
        const blind = {
            ...position("g#1"),
            model: { ...position("g#1").model, verdictIndexes: [] },
        };
        await upload(reviewPositionBlock(blind));
        fireEvent.keyDown(window, { key: "b" });
        fireEvent.click(moves()[0]);
        expect((await rulings()).get("g#1")?.ruling).toBe("other");
    });

    it("a correction after both stand is a plain ruling (issue #13801)", async () => {
        await upload(reviewPositionBlock(threeMoves("g#1")));
        fireEvent.click(both());
        fireEvent.click(moves()[0]);
        expect((await rulings()).get("g#1")?.ruling).toBe("both");
        fireEvent.click(moves()[2]);
        expect((await rulings()).get("g#1")).toEqual({
            positionId: "g#1",
            ruling: "other",
            ownerIndexes: [2, 3],
        });
    });

    it("clears only after a confirm, and no key rules behind it (issue #13801)", async () => {
        await upload(TEXT);
        fireEvent.click(moves()[0]);
        const ask = () =>
            fireEvent.click(
                screen.getByRole("button", { name: "Clear saved review" })
            );
        ask();
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog.textContent).toContain("1 ruling");
        fireEvent.keyDown(dialog, { key: "1" });
        expect(screen.getByText(/1 of 2 ruled/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Clear" }));
        expect(screen.getByText("No review is loaded")).toBeTruthy();
    });

    it("goes back to a ruled position, shows its ruling and changes it", async () => {
        await upload(TEXT);
        fireEvent.click(moves()[0]);
        fireEvent.click(screen.getByRole("radio", { name: /Position 1/ }));
        expect(
            screen.getByText(/Your ruling: Another move: pass/)
        ).toBeTruthy();
        fireEvent.click(moves()[1]);
        expect((await rulings()).get("g#1")?.ruling).toBe("model");
        // The last one ruled stays on the board, and the file asks to go back.
        fireEvent.click(moves()[1]);
        expect(screen.getByText(/all ruled, download the file/)).toBeTruthy();
        expect(moves()).toHaveLength(2);
    });

    it("marks a ruled position green in the numbers, as the prototype did", async () => {
        await upload(TEXT);
        const green = (name: RegExp) =>
            screen
                .getByRole("radio", { name })
                .className.split(" ")
                .includes("border-signal-self");
        expect(green(/Position 1/)).toBe(false);
        fireEvent.click(moves()[0]);
        expect(green(/Position 1, ruled/)).toBe(true);
        expect(green(/Position 2/)).toBe(false);
    });

    it("draws the mana symbols of the move a ruling names", async () => {
        const floating = position("g#1");
        floating.candidates[0].label = "float {R}{G} from Gruul Turf";
        await upload(reviewPositionBlock(floating));
        fireEvent.click(
            moves().find((move) => move.textContent?.includes("Gruul Turf"))!
        );
        const ruling = screen.getByText(/Your ruling:/);
        expect(ruling.querySelectorAll("img[data-symbol]")).toHaveLength(2);
        expect(ruling.textContent).not.toContain("{");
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
        expect(queried).toContainEqual({
            spec: position("g#1").spec,
            setup,
            seat: "me",
        });
    });

    it("marks no candidate for a move the file does not list (issue #11795)", () => {
        const lost = {
            ...position("g#1"),
            botPickIndex: 9,
            model: { ...position("g#1").model, verdictIndexes: [8] },
        };
        expect(
            reviewCandidateMarks(lost, undefined).some((m) => m.model || m.bot)
        ).toBe(false);
    });

    it("keeps the review in this browser: a reload resumes it at the next one to rule (issue #11837)", async () => {
        await upload(TEXT);
        fireEvent.click(moves()[1]);
        cleanup();
        // The page opened again — a reload, or a laptop back from sleep.
        render(<Harness />);
        expect(
            screen.getByText(
                /1 of 2 ruled · owner-sample.md · resumed from this browser/
            )
        ).toBeTruthy();
        expect(at()).toBe("Position 2");
        fireEvent.click(
            screen.getByRole("button", { name: "Clear saved review" })
        );
        fireEvent.click(await screen.findByRole("button", { name: "Clear" }));
        expect(screen.getByText("No review is loaded")).toBeTruthy();
        cleanup();
        render(<Harness />);
        expect(screen.getByText("No review is loaded")).toBeTruthy();
    });

    it("resumes a file ruled in part", async () => {
        await upload(
            TEXT +
                '```playbook-ruling\n{"positionId":"g#1","ruling":"model"}\n```\n'
        );
        expect(screen.getByText(/1 of 2 ruled/)).toBeTruthy();
        expect(at()).toBe("Position 2");
    });

    it("names what is wrong with a file it cannot read", async () => {
        render(<Harness />);
        fireEvent.change(screen.getByLabelText(/Owner sample/), {
            target: { files: [new File(["# just prose"], "x.md")] },
        });
        expect(
            await screen.findByText(/no playbook-position block/)
        ).toBeTruthy();
        expect(screen.queryByTestId("playbook-review-move")).toBeNull();
    });
});
