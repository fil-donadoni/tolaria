// The unlock special action's buttons (CR 709.5e): one per half the
// projection lists, each dispatching `unlockHalf` for its side.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";

const unlockHalf = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: () => unlockHalf,
}));
vi.mock("@convex/_generated/api", () => ({
    api: { game: { unlockHalf: { _name: "unlockHalf" } } },
}));

import UnlockHalfButtons from "../unlock-half-buttons";

function renderButtons(sides: ("left" | "right")[]) {
    const value = {
        gameId: "game-id" as never,
        playerId: "p1",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [] as Player[],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <UnlockHalfButtons cardInstanceId="room" sides={sides} />
        </GameContext>
    );
}

describe("UnlockHalfButtons (CR 709.5e)", () => {
    beforeEach(() => {
        unlockHalf.mockClear();
        cleanup();
    });

    it("renders one button per unlockable door", () => {
        renderButtons(["left", "right"]);
        expect(screen.getAllByRole("button")).toHaveLength(2);
    });

    it("dispatches unlockHalf for the clicked door's side", () => {
        renderButtons(["right"]);
        fireEvent.click(
            screen.getByRole("button", { name: "Unlock right door" })
        );
        expect(unlockHalf).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "p1",
            cardInstanceId: "room",
            side: "right",
        });
    });
});
