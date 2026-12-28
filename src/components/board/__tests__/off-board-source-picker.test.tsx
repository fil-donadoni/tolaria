import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PendingChoice } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import PendingChoicePrompt from "../pending-choice-prompt";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));

const MOGG_FANATIC = "ca2ecfd4-c874-4468-8601-87aa110d5a00";

const CHOICE = {
    stackItemId: "stk",
    step: 0,
    choiceId: "me",
    playerId: "me",
    kind: "pick-source",
    zone: "battlefield-or-stack",
    count: 1,
    candidateIds: ["ogre", "gone:fanatic", "emblem-1"],
    prompt: "Choose a source",
} as PendingChoice;

function renderPrompt(choice: PendingChoice, buffer: string[] = []) {
    const toggle = vi.fn();
    const context = {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [{ id: "me", name: "Me" }],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
        pendingChoices: [choice],
        emblems: [
            {
                id: "emblem-1",
                ownerId: "opp",
                emblemId: "some-emblem",
                name: "Some emblem",
                text: "This emblem deals 5 damage to any target.",
            },
        ],
    } as unknown as React.ContextType<typeof GameContext>;
    const pending: PendingChoiceBuffer = {
        buffer,
        toggle,
        clear: () => {},
        submit: async () => {},
        isPending: false,
        lastError: null,
        reportError: () => {},
        dismissError: () => {},
    };
    render(
        <GameContext value={context}>
            <PendingChoiceBufferContext value={pending}>
                <MinimizedChoiceContext
                    value={{
                        isMinimized: false,
                        minimize: () => {},
                        restore: () => {},
                    }}
                >
                    <PendingChoicePrompt
                        choice={choice}
                        playerId="me"
                        gameId={"game-id" as never}
                    />
                </MinimizedChoiceContext>
            </PendingChoiceBufferContext>
        </GameContext>
    );
    return toggle;
}

describe("a source of your choice that is off the board (CR 609.7a)", () => {
    it("lists each one as its card with where it is now, and a click picks it", () => {
        const toggle = renderPrompt(
            {
                ...CHOICE,
                offBoardCandidates: [
                    {
                        id: "gone:fanatic",
                        cardId: MOGG_FANATIC,
                        location: "graveyard",
                    },
                    {
                        id: "emblem-1",
                        cardId: "some-emblem",
                        location: "command",
                    },
                ],
            },
            ["emblem-1"]
        );
        const fanatic = screen.getByRole("button", {
            name: "Mogg Fanatic — In graveyard",
        });
        expect(fanatic.getAttribute("aria-pressed")).toBe("false");
        expect(
            screen
                .getByRole("button", { name: "Some emblem — Emblem" })
                .getAttribute("aria-pressed")
        ).toBe("true");
        fireEvent.click(fanatic);
        expect(toggle).toHaveBeenCalledWith("gone:fanatic");
    });

    it("shows no list when every candidate is on the board or the stack", () => {
        renderPrompt(CHOICE);
        expect(screen.queryByRole("button", { name: /—/ })).toBeNull();
    });
});
