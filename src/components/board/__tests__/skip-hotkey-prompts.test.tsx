// N answers every decline-type button of a board prompt (issue #10458) and
// each such button draws the N keycap. One test per prompt kind; the shared
// hook's own rules (typing target, topmost, no-op) live in
// `hooks/__tests__/useSkipHotkey.test.tsx`.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import type { PendingChoice } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import PendingChoicePrompt from "../pending-choice-prompt";
import PilePickChoice from "../pile-pick-choice";
import type { PilePickAnswer } from "~/lib/pile-pick-footer";
import NumberAmountInput from "../number-amount-input";

const { mutationSpy } = vi.hoisted(() => ({ mutationSpy: vi.fn() }));
vi.mock("convex/react", () => ({
    useMutation: () => mutationSpy,
}));
vi.mock("~/hooks/useIsPortrait", () => ({
    useIsPortrait: () => true,
}));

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

function board(
    choice: PendingChoice,
    children: React.ReactNode,
    buffer: PendingChoiceBuffer = baseBuffer
) {
    const value = {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [
            { id: "me", name: "Me", life: 20, manaPool: {}, battlefield: [] },
        ],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
        pendingChoices: [choice],
    } as unknown as React.ContextType<typeof GameContext>;
    return (
        <GameContext value={value}>
            <PendingChoiceBufferContext value={buffer}>
                <MinimizedChoiceContext
                    value={{
                        isMinimized: false,
                        minimize: () => {},
                        restore: () => {},
                    }}
                >
                    {children}
                </MinimizedChoiceContext>
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

function prompt(choice: PendingChoice, buffer?: PendingChoiceBuffer) {
    return board(
        choice,
        <PendingChoicePrompt
            choice={choice}
            playerId="me"
            gameId={"game-id" as never}
        />,
        buffer
    );
}

function choiceOf(over: Record<string, unknown>): PendingChoice {
    return {
        stackItemId: "stk",
        step: 0,
        choiceId: "me",
        playerId: "me",
        prompt: "Choose.",
        count: 1,
        ...over,
    } as PendingChoice;
}

/** The pile pick's Focused Choice container, answering as `answer`. */
const pileChoice = (answer: PilePickAnswer) => (
    <PilePickChoice
        collapsed={false}
        onCollapse={() => {}}
        title="Search your library"
        answer={answer}
    >
        <div />
    </PilePickChoice>
);

const pressN = () => fireEvent.keyDown(window, { key: "n" });

/** The N keycap drawn inside the button named `name`. */
function nCap(el: HTMLElement) {
    return Array.from(el.querySelectorAll('[data-slot="keycap"]'))
        .map((cap) => cap.textContent)
        .join("|");
}

describe("N skips — pending choice prompt", () => {
    it("may-pay with a cost: Skip declines", async () => {
        const choice = choiceOf({
            kind: "may-pay",
            cost: { life: 2 },
        });
        const { getByText } = render(prompt(choice));
        expect(nCap(getByText("Skip").closest("button")!)).toContain("N");
        pressN();
        await waitFor(() =>
            expect(mutationSpy).toHaveBeenCalledWith({
                gameId: "game-id",
                playerId: "me",
                accept: false,
            })
        );
    });

    it("may-pay without a cost: No declines", async () => {
        const choice = choiceOf({ kind: "may-pay" });
        const { getByText } = render(prompt(choice));
        expect(nCap(getByText("No").closest("button")!)).toContain("N");
        pressN();
        await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
        expect(mutationSpy.mock.calls[0][0].accept).toBe(false);
    });

    it("land-entry-tapped and draw-replacement decline through their own mutation", async () => {
        for (const kind of ["land-entry-tapped", "draw-replacement"]) {
            mutationSpy.mockReset();
            const { unmount } = render(prompt(choiceOf({ kind })));
            pressN();
            await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
            expect(mutationSpy.mock.calls[0][0].accept).toBe(false);
            unmount();
        }
    });

    it("madness-cast and rebound-cast: Decline", async () => {
        for (const kind of ["madness-cast", "rebound-cast"]) {
            mutationSpy.mockReset();
            const { getByText, unmount } = render(
                prompt(choiceOf({ kind, cardInstanceId: "c1" }))
            );
            expect(nCap(getByText("Decline").closest("button")!)).toContain(
                "N"
            );
            pressN();
            await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
            // Decline, never the Cast (`announceCast` carries a card id).
            expect(mutationSpy.mock.calls[0][0]).toEqual({
                gameId: "game-id",
                playerId: "me",
            });
            unmount();
        }
    });

    it("miracle-reveal: Don't reveal", async () => {
        const { getByText } = render(
            prompt(choiceOf({ kind: "miracle-reveal" }))
        );
        expect(nCap(getByText("Don't reveal").closest("button")!)).toContain(
            "N"
        );
        pressN();
        await waitFor(() =>
            expect(mutationSpy).toHaveBeenCalledWith({
                gameId: "game-id",
                playerId: "me",
                reveal: false,
            })
        );
    });

    it("zero-minimum zone pick: the Skip button's empty answer", async () => {
        const choice = choiceOf({
            kind: "choose-hand-card",
            zone: "hand",
            count: { min: 0, max: 1 },
        });
        const submit = vi.fn(async () => {});
        const { getByText } = render(prompt(choice, { ...baseBuffer, submit }));
        expect(nCap(getByText("Skip").closest("button")!)).toContain("N");
        pressN();
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    });

    it("a pick that cannot be skipped (min 1) ignores N and draws no N cap", () => {
        const choice = choiceOf({
            kind: "choose-hand-card",
            zone: "hand",
            count: 1,
        });
        const { container } = render(prompt(choice));
        pressN();
        expect(mutationSpy).not.toHaveBeenCalled();
        expect(container.textContent).not.toContain("N");
    });

    it("a prompt with no decline (option pick) ignores N", () => {
        const choice = choiceOf({
            kind: "option-pick",
            options: [{ id: "a", label: "A" }],
        });
        render(prompt(choice));
        pressN();
        expect(mutationSpy).not.toHaveBeenCalled();
    });
});

describe("N skips — modal confirms", () => {
    it("library search: Skip submits the empty pick", () => {
        const submit = vi.fn(async () => {});
        const choice = choiceOf({ kind: "search-library" });
        const { getByText } = render(
            board(choice, pileChoice({ mode: "pick", min: 0, max: 1 }), {
                ...baseBuffer,
                submit,
            })
        );
        expect(nCap(getByText("Skip").closest("button")!)).toContain("N");
        pressN();
        expect(submit).toHaveBeenCalledTimes(1);
    });

    it("library search: Done (a card held) and Shuffle (nothing to find) are not skips", () => {
        const submit = vi.fn(async () => {});
        const choice = choiceOf({ kind: "search-library" });
        const held = render(
            board(choice, pileChoice({ mode: "pick", min: 0, max: 1 }), {
                ...baseBuffer,
                buffer: ["c1"],
                submit,
            })
        );
        pressN();
        held.unmount();
        const none = render(
            board(choice, pileChoice({ mode: "pick", min: 0, max: 0 }), {
                ...baseBuffer,
                submit,
            })
        );
        pressN();
        expect(submit).not.toHaveBeenCalled();
        expect(nCap(none.getByText("Shuffle").closest("button")!)).toBe("");
    });

    it("graveyard may-pay: Decline refuses the payment", async () => {
        const choice = choiceOf({ kind: "may-pay", zone: "graveyard" });
        const { getByText } = render(
            board(choice, pileChoice({ mode: "may-pay-return", required: 1 }))
        );
        expect(nCap(getByText("Decline").closest("button")!)).toContain("N");
        pressN();
        await waitFor(() =>
            expect(mutationSpy).toHaveBeenCalledWith({
                gameId: "game-id",
                playerId: "me",
                accept: false,
            })
        );
    });

    it("graveyard may-pay over its board prompt: one N answers once, from the modal", async () => {
        const choice = choiceOf({
            kind: "may-pay",
            zone: "graveyard",
            cost: { life: 2 },
        });
        render(
            board(
                choice,
                <>
                    <PendingChoicePrompt
                        choice={choice}
                        playerId="me"
                        gameId={"game-id" as never}
                    />
                    {pileChoice({ mode: "may-pay-return", required: 1 })}
                </>
            )
        );
        pressN();
        await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
    });

    it("number amount: Decline at 0 on a paying nomination", () => {
        const onSubmit = vi.fn();
        const { getByText } = render(
            <NumberAmountInput
                min={0}
                max={3}
                paysMana
                disabled={false}
                onSubmit={onSubmit}
            />
        );
        expect(nCap(getByText("Decline").closest("button")!)).toContain("N");
        pressN();
        expect(onSubmit).toHaveBeenCalledWith(0);
    });

    it("number amount: a bare nomination or a non-zero amount has no skip", () => {
        const onSubmit = vi.fn();
        const bare = render(
            <NumberAmountInput
                min={0}
                max={3}
                paysMana={false}
                disabled={false}
                onSubmit={onSubmit}
            />
        );
        pressN();
        bare.unmount();
        const paying = render(
            <NumberAmountInput
                min={1}
                max={3}
                paysMana
                disabled={false}
                onSubmit={onSubmit}
            />
        );
        pressN();
        expect(onSubmit).not.toHaveBeenCalled();
        expect(
            paying.container.querySelector('[data-slot="keycap"]')
        ).toBeNull();
    });
});
