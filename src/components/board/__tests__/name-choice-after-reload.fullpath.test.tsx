// The new-version notice asks the player to reload in the middle of a name
// choice (issue #15612): the choice has to be there again, and answerable, on
// the page that comes back.
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import type { PendingChoice, Player } from "~/types/game";
import { renderWithBoardContext } from "~/lib/testing/board-context";
import PendingChoicePrompt from "~/components/board/pending-choice-prompt";
import { getCardByName } from "@convex/cards/catalogue";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import {
    applyNameCardSubmit,
    type SubmitNameCardArgs,
} from "@convex/gre/pendingChoiceSubmit";
import { expandState, splitCompactState } from "@convex/gre/serialize";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";

const { mutationSpy } = vi.hoisted(() => ({ mutationSpy: vi.fn() }));
vi.mock("convex/react", () => ({
    useMutation: (ref: FunctionReference<"mutation">) => (args: unknown) =>
        mutationSpy(getFunctionName(ref), args),
}));

/** The game as the server holds it between two requests: the documents
 *  `saveGameState` writes, read back. */
function savedAndLoaded(state: GameState): GameState {
    const { hot, libraries, ...parts } = structuredClone(
        splitCompactState(state)
    );
    return expandState(hot, libraries, parts);
}

/** A page opened on the game: nothing but the server's view of it. */
function openPage(state: GameState): void {
    const view = projectPublicState(state, 1, "p1");
    const choice = view.pendingChoices?.[0] as PendingChoice | undefined;
    if (choice === undefined) throw new Error("the page has no choice to show");
    renderWithBoardContext(
        <PendingChoicePrompt
            choice={choice}
            playerId="p1"
            gameId={"game-id" as never}
        />,
        {
            ctx: {
                playerId: "p1",
                allPlayers: view.players as unknown as Player[],
                pendingChoices: [choice],
            },
        }
    );
}

const nameField = () => screen.getByLabelText<HTMLInputElement>("Card name");

afterEach(() => {
    cleanup();
    mutationSpy.mockReset();
});

it("asks for the name again after a reload, and the answer resolves the spell", async () => {
    const inHand = (name: string, id: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            zone: "hand",
        });
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                hand: [
                    inHand("Grizzly Bears", "bears"),
                    inHand("Lightning Bolt", "bolt"),
                ],
            }),
        ],
    });
    pushSpell(state, getCardByName("Cabal Therapy").id, "p1", [
        { type: "player", id: "p2" },
    ]);
    resolveTopOfStack(state);

    openPage(savedAndLoaded(state));
    fireEvent.change(nameField(), { target: { value: "Grizz" } });

    // The reload: what was typed is gone, the choice is not.
    cleanup();
    const server = savedAndLoaded(state);
    openPage(server);
    expect(screen.getByText("Choose a nonland card name.")).toBeTruthy();
    expect(nameField().value).toBe("");
    expect(nameField().disabled).toBe(false);

    fireEvent.change(nameField(), { target: { value: "grizzly bears" } });
    fireEvent.click(screen.getByRole("button", { name: "Name it" }));
    await waitFor(() => expect(mutationSpy).toHaveBeenCalledTimes(1));
    const [mutation, args] = mutationSpy.mock.calls[0] as [
        string,
        SubmitNameCardArgs,
    ];
    expect(mutation).toBe("game:submitNameCard");
    applyNameCardSubmit(server, args);
    expect(server.pendingChoices ?? []).toEqual([]);
    expect(server.stack).toEqual([]);
    expect(server.players[1].hand.map((c) => c.id)).toEqual(["bolt"]);
});
