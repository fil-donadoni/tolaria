// The Card Menu, the whole path (PRD #11621 §B, issue #11652):
//
//   GRE     — real permanents on a real state;
//   WIRE/UI — the REAL battlefield reads only `projectPublicState`'s output: a
//             left click opens the menu, a second one picks;
//   game.ts — the args the pick sends go to the REGISTERED mutation, which
//             taps for the colour chosen or puts the ability on the stack.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import { activateAbility, tapUntap } from "@convex/game";
import { projectPublicState } from "@convex/gameProjections";
import type { GameState } from "@convex/gre/state";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { PendingChoiceBufferContext } from "~/hooks/usePendingChoiceBuffer";
import { noopPendingChoiceBuffer } from "~/lib/testing/board-context";

const submitted: { name: string; args: Record<string, unknown> }[] = [];
vi.mock("convex/react", () => ({
    useMutation:
        (ref: FunctionReference<"mutation">) =>
        (args: Record<string, unknown>) => {
            submitted.push({ name: getFunctionName(ref), args });
            return Promise.resolve(null);
        },
    useQuery: () => undefined,
}));

// No layout in happy-dom: every permanent is rendered, unplaced.
vi.mock("../spatial-zone", () => ({
    default: ({
        items,
    }: {
        items: { key: string; node: React.ReactNode }[];
    }) => (
        <>
            {items.map((it) => (
                <div key={it.key}>{it.node}</div>
            ))}
        </>
    ),
}));

import BoardBattlefield from "../board-battlefield";

function stateWith(mine: string, theirs: string[] = []): GameState {
    const on = (seat: "p1" | "p2", name: string, id: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: seat,
            ownerId: seat,
            isSummoningSick: false,
        });
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: [on("p1", mine, "subject")] }),
            makePlayer("p2", {
                battlefield: theirs.map((n, i) => on("p2", n, `theirs-${i}`)),
            }),
        ],
    });
}

function renderBoard(state: GameState) {
    const view = projectPublicState(state, 1, "p1");
    const players = view.players as unknown as Player[];
    const ctx = {
        gameId: "game-1",
        playerId: "p1",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: state.phase,
        turn: 1,
        engineTurn: state.turn,
        stackCount: 0,
        stackItems: view.stack,
        allPlayers: players,
    } as unknown as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={ctx}>
            <PendingChoiceBufferContext value={noopPendingChoiceBuffer}>
                <BoardBattlefield player={players[0]} />
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

const clickSubject = (container: HTMLElement) =>
    fireEvent.click(
        container.querySelector('[data-arrow-anchor-permanent="subject"]')!
    );
const pick = (name: string | RegExp) =>
    fireEvent.click(within(document.body).getByRole("menuitem", { name }));

async function serverRuns(
    mutation: unknown,
    expectedName: string,
    state: GameState
): Promise<GameState> {
    expect(submitted).toHaveLength(1);
    expect(submitted[0].name).toBe(expectedName);
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation(
        mutation as Handler<Record<string, unknown>, void>,
        stub.ctx,
        submitted[0].args
    );
    return stub.state();
}

afterEach(() => {
    cleanup();
    submitted.length = 0;
});

describe("Card Menu — GRE → wire → UI → game.ts (issue #11652)", () => {
    it("a dual land's symbol taps it for that colour (CR 305.6)", async () => {
        const state = stateWith("Underground Sea");
        const { container } = renderBoard(state);
        clickSubject(container);
        expect(submitted).toHaveLength(0);
        pick("Black");

        const after = await serverRuns(tapUntap, "game:tapUntap", state);
        expect(after.players[0].manaPool).toMatchObject({ U: 0, B: 1 });
        expect(after.players[0].battlefield[0].isTapped).toBe(true);
    });

    it("a board-dependent source's symbol is the colour the server adds (CR 106.7)", async () => {
        const state = stateWith("Fellwar Stone", ["Forest", "Mountain"]);
        const { container } = renderBoard(state);
        clickSubject(container);
        expect(within(document.body).getAllByRole("menuitem")).toHaveLength(2);
        pick("Red");

        const after = await serverRuns(tapUntap, "game:tapUntap", state);
        expect(after.players[0].manaPool).toMatchObject({ R: 1, G: 0 });
    });

    it("an ability's bar puts it on the stack, its cost paid (CR 602.2)", async () => {
        const state = stateWith("Griselbrand");
        const { container } = renderBoard(state);
        clickSubject(container);
        expect(submitted).toHaveLength(0);
        pick(/Draw seven cards/);

        const after = await serverRuns(
            activateAbility,
            "game:activateAbility",
            state
        );
        expect(after.players[0].life).toBe(13);
        expect(after.stack).toHaveLength(1);
    });
});
