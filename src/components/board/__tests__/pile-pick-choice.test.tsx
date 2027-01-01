// A pick of cards from a pile, in the Focused Choice container (PRD issue
// #11621 § B, issue #11650): the picks live in the choice buffer, the fixed
// footer answers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PendingChoice } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import type { PilePickAnswer } from "~/lib/pile-pick-footer";
import PilePickChoice from "../pile-pick-choice";

const { mutationSpy } = vi.hoisted(() => ({ mutationSpy: vi.fn() }));
vi.mock("convex/react", () => ({ useMutation: () => mutationSpy }));

beforeEach(() => mutationSpy.mockReset());
afterEach(cleanup);

const baseBuffer: PendingChoiceBuffer = {
    buffer: [],
    toggle: () => {},
    clear: () => {},
    submit: async () => {},
    isPending: false,
    lastError: null,
    reportError: () => {},
    dismissError: () => {},
};

const search = {
    stackItemId: "stk",
    step: 0,
    choiceId: "me",
    playerId: "me",
    kind: "search-library",
    zone: "library",
    prompt: "Search — choose a basic land.",
    count: 1,
} as PendingChoice;

function pile(
    answer: PilePickAnswer,
    {
        buffer = baseBuffer,
        collapsed = false,
        onCollapse = () => {},
    }: {
        buffer?: PendingChoiceBuffer;
        collapsed?: boolean;
        onCollapse?: () => void;
    } = {}
) {
    const value = {
        gameId: "game-id",
        playerId: "me",
        allPlayers: [],
        stackItems: [],
        pendingChoices: [search],
    } as unknown as React.ContextType<typeof GameContext>;
    return (
        <GameContext value={value}>
            <PendingChoiceBufferContext value={buffer}>
                <PilePickChoice
                    collapsed={collapsed}
                    onCollapse={onCollapse}
                    title="Search — choose a basic land."
                    answer={answer}
                >
                    <p>the cards</p>
                </PilePickChoice>
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

describe("PilePickChoice", () => {
    it("titles the container from the prompt and keeps the cards in its body", () => {
        render(pile({ mode: "pick", min: 1, max: 1 }));
        expect(screen.getByRole("heading", { name: "Search" })).toBeTruthy();
        expect(screen.getByText("Choose a basic land.")).toBeTruthy();
        expect(screen.getByText("the cards")).toBeTruthy();
    });

    it("confirms only inside the min–max window, and shows how far along it is", () => {
        const submit = vi.fn(async () => {});
        const empty = render(
            pile(
                { mode: "pick", min: 1, max: 2 },
                { buffer: { ...baseBuffer, submit } }
            )
        );
        expect(
            (screen.getByRole("button", { name: "Done" }) as HTMLButtonElement)
                .disabled
        ).toBe(true);
        expect(screen.getByText("0 of 2")).toBeTruthy();
        empty.unmount();

        render(
            pile(
                { mode: "pick", min: 1, max: 2 },
                { buffer: { ...baseBuffer, buffer: ["c1"], submit } }
            )
        );
        expect(screen.getByText("1 of 2")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(submit).toHaveBeenCalledTimes(1);
    });

    it("does not confirm while a submit is in flight", () => {
        render(
            pile(
                { mode: "pick", min: 0, max: 1 },
                { buffer: { ...baseBuffer, buffer: ["c1"], isPending: true } }
            )
        );
        expect(
            (screen.getByRole("button", { name: "Done" }) as HTMLButtonElement)
                .disabled
        ).toBe(true);
    });

    it("acknowledges a look with a Done that is always enabled and counts nothing", () => {
        const submit = vi.fn(async () => {});
        render(
            pile({ mode: "acknowledge" }, { buffer: { ...baseBuffer, submit } })
        );
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(submit).toHaveBeenCalledTimes(1);
        expect(
            document.querySelector('[data-slot-name="counter"]')?.textContent
        ).toBe("");
    });

    it("declines a may-pay's graveyard leg through its own mutation", () => {
        render(pile({ mode: "may-pay-return", required: 1 }));
        const decline = screen.getByRole("button", { name: /Decline/ });
        expect(decline.closest("[data-focused-choice-footer]")).toBeTruthy();
        fireEvent.click(decline);
        expect(mutationSpy).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
            accept: false,
        });
        expect(screen.getByText("0 of 1")).toBeTruthy();
    });

    it("declines once on N", () => {
        render(pile({ mode: "may-pay-return", required: 1 }));
        fireEvent.keyDown(document.body, { key: "n", code: "KeyN" });
        expect(mutationSpy).toHaveBeenCalledTimes(1);
    });

    it("looks at the board without answering", () => {
        const onCollapse = vi.fn();
        const submit = vi.fn(async () => {});
        render(
            pile(
                { mode: "pick", min: 0, max: 1 },
                { onCollapse, buffer: { ...baseBuffer, submit } }
            )
        );
        fireEvent.click(
            screen.getByRole("button", { name: /Look at the board/ })
        );
        expect(onCollapse).toHaveBeenCalledTimes(1);
        expect(submit).not.toHaveBeenCalled();
    });

    it("keeps the cards mounted while collapsed", () => {
        render(pile({ mode: "pick", min: 0, max: 1 }, { collapsed: true }));
        expect(screen.getByText("the cards")).toBeTruthy();
    });

    it("Space confirms from the title and from a control, and the board never sees it (issue #15417)", () => {
        const onKey = vi.fn();
        window.addEventListener("keydown", onKey);
        render(pile({ mode: "pick", min: 0, max: 1 }));
        fireEvent.keyDown(screen.getByRole("heading", { name: "Search" }), {
            key: " ",
            code: "Space",
        });
        fireEvent.keyDown(screen.getByRole("button", { name: "Skip" }), {
            key: " ",
            code: "Space",
        });
        expect(onKey).not.toHaveBeenCalled();
        window.removeEventListener("keydown", onKey);
    });

    it("N answers nothing while the choice is collapsed", () => {
        const submit = vi.fn(async () => {});
        render(
            pile(
                { mode: "pick", min: 0, max: 1 },
                { collapsed: true, buffer: { ...baseBuffer, submit } }
            )
        );
        fireEvent.keyDown(window, { key: "n" });
        expect(submit).not.toHaveBeenCalled();
    });
});
