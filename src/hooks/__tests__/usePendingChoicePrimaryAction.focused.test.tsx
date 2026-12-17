// Space and the footer's Done commit a choice through ONE primary action. A
// choice answered by arranging cards in its container has nothing in the
// buffer, so it must never be committable from here (issue #11648); a pile
// pick answers from the buffer, so it still is (issue #11650).
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { PendingChoice } from "~/types/game";
import { GameContext } from "../useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "../usePendingChoiceBuffer";
import { usePendingChoicePrimaryAction } from "../usePendingChoicePrimaryAction";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("../useYieldPreferences", () => ({
    useSeatYields: () => ({ optionalAnswers: {} }),
}));

const buffer = (ids: string[]): PendingChoiceBuffer => ({
    buffer: ids,
    toggle: () => {},
    clear: () => {},
    submit: async () => {},
    isPending: false,
    lastError: null,
    reportError: () => {},
    dismissError: () => {},
});

function primary(over: Partial<PendingChoice>, picked: string[]) {
    const choice = {
        stackItemId: "stk",
        step: 0,
        choiceId: "c1",
        playerId: "me",
        count: 1,
        prompt: "Choose",
        ...over,
    } as PendingChoice;
    const value = {
        gameId: "game-id",
        playerId: "me",
        pendingChoices: [choice],
        allPlayers: [],
        stackItems: [],
    } as unknown as React.ContextType<typeof GameContext>;
    return renderHook(() => usePendingChoicePrimaryAction(), {
        wrapper: ({ children }) => (
            <GameContext value={value}>
                <PendingChoiceBufferContext value={buffer(picked)}>
                    {children}
                </PendingChoiceBufferContext>
            </GameContext>
        ),
    }).result.current;
}

describe("usePendingChoicePrimaryAction — Focused Choices", () => {
    it("never commits an ordering choice: its buffer is empty by design", () => {
        expect(
            primary({ kind: "order-top", zone: "library" }, [])?.canConfirm
        ).toBe(false);
        expect(
            primary({ kind: "order-top", zone: "library" }, ["c1"])?.canConfirm
        ).toBe(false);
    });

    it("commits a pile pick from its buffer", () => {
        const search = { kind: "search-library", zone: "library" } as const;
        expect(primary(search, ["c1"])?.canConfirm).toBe(true);
        expect(primary(search, [])?.canConfirm).toBe(false);
    });
});
