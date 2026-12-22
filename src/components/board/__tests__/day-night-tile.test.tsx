// The day/night designation UI (CR 731.1). Driven through the real reducer:
// `dayNight` is provided via GameContext as board.tsx threads it off the
// projected state, and `staticGameContext` carries it for the read-only boards.
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { GameContext } from "~/hooks/useGameContext";
import { DAY_DESIGNATION, NIGHT_DESIGNATION } from "@convex/cards/designations";
import DayNightTile from "../day-night-tile";

function renderTile(dayNight?: "day" | "night") {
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
        allPlayers: [],
        dayNight,
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <DayNightTile />
        </GameContext>
    );
}

beforeEach(() => cleanup());

describe("DayNightTile (CR 731.1)", () => {
    it.each([
        ["day", DAY_DESIGNATION, "/front/"],
        ["night", NIGHT_DESIGNATION, "/back/"],
    ] as const)("shows the %s face of the marker card", (when, def, face) => {
        renderTile(when);
        const img = within(screen.getByTestId("day-night-tile")).getByRole(
            "img"
        );
        expect(img.getAttribute("alt")).toBe(def.name);
        expect(img.getAttribute("src")).toContain(def.imagePrintId);
        expect(img.getAttribute("src")).toContain(face);
    });

    it("shows nothing while it is neither day nor night", () => {
        renderTile();
        expect(screen.queryByTestId("day-night-tile")).toBeNull();
    });
});
