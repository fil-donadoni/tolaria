// Pre-game mulligan prompt (CR 103.5, London mulligan). No dom test existed
// before issue #2730's v4 re-skin (`Panel` + the retired card-domain title
// face → the chrome display face) — this covers the declarer/waiting
// branches and pins the display-face title so a future revert back to
// Beleren (ADR 0103 §4: confined to the card domain) is caught here.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
    screen,
} from "@testing-library/react";
import type { Id } from "@convex/_generated/dataModel";
import type { CardInstance, MulliganState, Player } from "~/types/game";
import { preloadDefinitions } from "@convex/cards";
import { serumPowder } from "@convex/cards/sets/dst/colorless.cards";

type MutArgs = Record<string, unknown>;
type MutFn = (args?: MutArgs) => Promise<void>;
const declareMulligan = vi.fn<MutFn>(() => Promise.resolve());

vi.mock("convex/react", () => ({
    useMutation: () => declareMulligan,
    useQuery: () => undefined,
}));

vi.mock("@convex/_generated/api", () => ({
    api: { game: { declareMulligan: { _name: "declareMulligan" } } },
}));

import { handOrderKey, useHandOrder } from "~/hooks/useHandOrder";
import MulliganPrompt from "../mulligan-prompt";

afterEach(cleanup);

function player(over: Partial<Player> = {}): Player {
    return {
        id: "me",
        name: "Me",
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        ...over,
    };
}

function mulligan(over: Partial<MulliganState> = {}): MulliganState {
    return {
        mulligansTaken: [0, 0],
        declarations: [null, null],
        locked: [false, false],
        declaringPlayerId: "me",
        bottoming: false,
        ...over,
    };
}

describe("MulliganPrompt (CR 103.5)", () => {
    it("shows the display-face title for the declaring player, not the retired Beleren card face", () => {
        render(
            <MulliganPrompt
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan()}
                allPlayers={[player(), player({ id: "opp", name: "Opp" })]}
            />
        );
        const title = screen.getByRole("heading", { name: "Keep this hand?" });
        expect(title.className).not.toContain("font-beleren");
    });

    it("lets the declaring player Keep, invoking declareMulligan", () => {
        render(
            <MulliganPrompt
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan()}
                allPlayers={[player(), player({ id: "opp", name: "Opp" })]}
            />
        );
        fireEvent.click(screen.getByRole("button", { name: "Keep" }));
        expect(declareMulligan).toHaveBeenCalledWith({
            gameId: "g1",
            playerId: "me",
            decision: "keep",
        });
    });

    it("offers the exile-hand action only while a card in hand allows it (CR 103.5b)", () => {
        const powder = serumPowder();
        preloadDefinitions([powder]);
        const hand = [{ id: "c1", card: { id: powder.id } }] as CardInstance[];
        const opp = player({ id: "opp", name: "Opp" });
        const { rerender } = render(
            <MulliganPrompt
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan()}
                allPlayers={[player({ hand }), opp]}
            />
        );
        fireEvent.click(
            screen.getByRole("button", { name: /exile hand and draw/i })
        );
        expect(declareMulligan).toHaveBeenCalledWith({
            gameId: "g1",
            playerId: "me",
            decision: "exile-hand",
        });
        rerender(
            <MulliganPrompt
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan()}
                allPlayers={[player(), opp]}
            />
        );
        expect(
            screen.queryByRole("button", { name: /exile hand/i })
        ).toBeNull();
    });

    // Issue #15260 — a hand kept stays sorted for the board; a new one does not.
    it.each([
        ["Keep", "ba"],
        ["Mulligan to 6", "ab"],
    ])("after %s the sorted hand reads %s", async (answer, shown) => {
        const powder = serumPowder();
        preloadDefinitions([powder]);
        const hand = ["a", "b"].map((id) => ({
            id,
            card: { id: powder.id },
        })) as CardInstance[];
        const gameId = "sorted" as Id<"games">;
        const board = renderHook(() =>
            useHandOrder(handOrderKey(gameId, "me"), ["a", "b"])
        );
        act(() => board.result.current.setOrder(["b", "a"]));
        render(
            <MulliganPrompt
                gameId={gameId}
                viewerId="me"
                mulligan={mulligan()}
                allPlayers={[
                    player({ hand }),
                    player({ id: "opp", name: "Opp" }),
                ]}
            />
        );
        await act(async () =>
            fireEvent.click(screen.getByRole("button", { name: answer }))
        );
        expect(board.result.current.order.join("")).toBe(shown);
    });

    it("shows a waiting line naming the declaring opponent, not Beleren", () => {
        render(
            <MulliganPrompt
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan({ declaringPlayerId: "opp" })}
                allPlayers={[player(), player({ id: "opp", name: "Opp" })]}
            />
        );
        const name = screen.getByText("Opp");
        expect(name.className).toContain("text-display");
        expect(name.className).not.toContain("font-beleren");
    });
});
