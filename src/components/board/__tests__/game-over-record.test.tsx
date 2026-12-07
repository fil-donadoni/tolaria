// The end-of-game screen's record (issue #11685), over the whole path: the
// engine records the life series as turns end, the real `concede` mutation
// ends and saves the game, `getPublicState` projects it, and the screen shows
// it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import type { Id } from "@convex/_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { makeInstance, makePlayer } from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import { concede, getPublicState } from "@convex/game";
import { saveGameState } from "@convex/gameStateStore";
import { beginLifeSeries } from "@convex/gre/gameRecord";
import { advancePhase } from "@convex/gre/phases";
import type { GameState } from "@convex/gre/state";
import type { GameOver, Player } from "~/types/game";

vi.mock("../sideboarding-dialog", () => ({ default: () => null }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

import GameOverDialog from "../game-over-dialog";

const GAME_ID = "game-1" as Id<"games">;
const USER = "u1";
const P1 = `${USER}-p1`;
const P2 = `${USER}-p2`;

afterEach(cleanup);

type View = {
    players: Player[];
    gameOver: GameOver;
    lifeSeries?: number[];
    turn: number;
};

/** A few cards to draw from: an empty library would end the game. */
function deck(owner: string) {
    const forest = getCardByName("Forest").id;
    return Array.from({ length: 5 }, (_, i) =>
        makeInstance(forest, {
            id: `${owner}-forest-${i}`,
            controllerId: owner,
            zone: "library",
        })
    );
}

/** Runs the engine's phases until the global turn number moves. */
function playOutTurn(state: GameState): void {
    const turn = state.turn;
    while (state.turn === turn) advancePhase(state);
}

/** Two turns played by the engine, then P2 concedes. */
async function finishedView(): Promise<View> {
    const state: GameState = {
        players: [
            makePlayer(P1, { library: deck(P1) }),
            makePlayer(P2, { library: deck(P2) }),
        ],
        stack: [],
        turn: 1,
        activePlayerId: P1,
        priorityPlayerId: P1,
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 7,
        rngCounter: 0,
    };
    beginLifeSeries(state);
    state.players[1].life = 14;
    playOutTurn(state);
    state.players[0].life = 17;
    playOutTurn(state);

    const game: Row = {
        _id: GAME_ID,
        __table: "games",
        name: "Game",
        status: "playing",
        solo: true,
        vsAi: false,
        players: [{ id: P1 }, { id: P2 }],
        createdAt: 0,
        updatedAt: 0,
    };
    const user: Row = { _id: USER, __table: "users", nickname: "Filo" };
    const stub = makeMutationCtx(USER, [game, user]);
    await saveGameState(stub.ctx, GAME_ID, 0, state, null);
    await runMutation(concede, stub.ctx, { gameId: GAME_ID, playerId: P2 });
    return (await runMutation(getPublicState, stub.ctx, {
        gameId: GAME_ID,
        playerId: P1,
    })) as View;
}

describe("the end-of-game screen's record", () => {
    it("shows the result, the series, the turning points and the counts", async () => {
        const view = await finishedView();
        render(
            <GameOverDialog
                gameOver={view.gameOver}
                allPlayers={view.players}
                match={null}
                viewerId={P1}
                lifeSeries={view.lifeSeries}
                finalTurn={view.turn}
            />
        );
        const screen = within(document.body);
        expect(screen.getByText("Victory")).toBeTruthy();
        expect(document.body.textContent).toContain("conceded");
        // The actions are in the footer: the scrolling body is its own tab
        // stop (WCAG 2.1.1).
        const body = screen.getByRole("region", { name: "Game summary" });
        expect(body.tabIndex).toBe(0);

        const table = screen.getByRole("table", {
            name: "Life totals turn by turn",
        });
        const rows = within(table)
            .getAllByRole("row")
            .slice(1)
            .map((row) => Array.from(row.children, (cell) => cell.textContent));
        expect(rows).toEqual([
            ["Start", "20", "20"],
            ["1", "20", "14"],
            ["2", "17", "14"],
            ["3", "17", "14"],
        ]);

        const turns = within(
            screen.getByRole("list", { name: "Turning points" })
        ).getAllByRole("listitem");
        expect(turns.map((li) => li.textContent)).toEqual([
            expect.stringMatching(/^Turn 1: .* −6$/),
            expect.stringMatching(/^Turn 2: .* −3$/),
        ]);

        // Only turn 2's draw step has run: the first turn skips its draw
        // (CR 103.8a) and turn 3 stops before reaching it.
        const drawn = within(
            screen.getByRole("table", { name: "Counts per player" })
        ).getByRole("row", { name: /^Cards drawn/ });
        expect(Array.from(drawn.children, (c) => c.textContent)).toEqual([
            "Cards drawn",
            "0",
            "1",
        ]);
    });

    it("shows no chart and no counts for a game that recorded nothing", () => {
        render(
            <GameOverDialog
                gameOver={{ winnerId: P1, loserId: P2, reason: "concede" }}
                allPlayers={
                    [
                        { id: P1, name: "A", life: 20 },
                        { id: P2, name: "B", life: 20 },
                    ] as unknown as Player[]
                }
                match={null}
                viewerId={P1}
            />
        );
        expect(within(document.body).queryByRole("table")).toBeNull();
    });
});
