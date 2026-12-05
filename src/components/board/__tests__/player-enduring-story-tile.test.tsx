// The Enduring Story designation UI (Storied, CR 702.195). The sibling of the
// City's Blessing tile: an emblem-style marker-card tile beside the piles. The
// designation is per player (`Player.enduringStory`), so the tile reads it off
// the player it is handed.
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { ENDURING_STORY_DESIGNATION } from "@convex/cards/designations";
import PlayerEnduringStoryTile from "../player-enduring-story-tile";

function makePlayer(id: string, enduringStory?: boolean): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        ...(enduringStory ? { enduringStory } : {}),
    };
}

function renderTile(player: Player) {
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
        allPlayers: [player],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <PlayerEnduringStoryTile player={player} />
        </GameContext>
    );
}

beforeEach(() => cleanup());

describe("PlayerEnduringStoryTile (state-designation UI, CR 702.195)", () => {
    it("renders the Enduring Story marker art for a player who has one", () => {
        renderTile(makePlayer("me", true));
        const tile = screen.getByTestId("enduring-story-tile-me");
        const img = within(tile).getByRole("img");
        expect(img.getAttribute("src")).toContain(
            ENDURING_STORY_DESIGNATION.imagePrintId
        );
        expect(img.getAttribute("alt")).toBe(ENDURING_STORY_DESIGNATION.name);
    });

    it("renders nothing for a player without an enduring story", () => {
        renderTile(makePlayer("me"));
        expect(screen.queryByTestId("enduring-story-tile-me")).toBeNull();
    });
});
