// A refused activation from the hand, the graveyard or exile reaches the
// board's error banner (issue #15678), as one from the battlefield does: these
// surfaces wrote it to the console, so the player saw nothing and clicked again.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";

const refusal = new ConvexError("No legal targets available");
const mutation = vi.fn((_args: unknown) => Promise.reject(refusal));
vi.mock("convex/react", () => ({ useMutation: () => mutation }));
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));
vi.mock("../card-tilt-3d", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import GreHandCard from "../gre-hand-card";
import GraveyardActivateButton from "../graveyard-activate-button";
import { GameContext } from "~/hooks/useGameContext";
import { PendingChoiceBufferContext } from "~/hooks/usePendingChoiceBuffer";
import { resetPendingGameIntents } from "~/lib/pending-intent-store";
import {
    makeGameContextValue,
    makeTestPlayer,
    noopPendingChoiceBuffer,
} from "~/lib/testing/board-context";
import { render } from "@testing-library/react";
import { getCardByName } from "@convex/cards";
import type { CardInstance } from "~/types/game";

const reportError = vi.fn();

function mount(ui: React.ReactElement, hand: CardInstance[] = []) {
    return render(
        <GameContext
            value={makeGameContextValue({
                allPlayers: [makeTestPlayer({ hand })],
            })}
        >
            <PendingChoiceBufferContext
                value={{ ...noopPendingChoiceBuffer, reportError }}
            >
                {ui}
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

beforeEach(() => {
    cleanup();
    reportError.mockClear();
    mutation.mockClear();
    resetPendingGameIntents();
});

describe("a refused activation says why", () => {
    it("from the hand", async () => {
        const card: CardInstance = {
            id: "cycler",
            card: { id: getCardByName("Raugrin Triome").id },
            types: ["Land"],
            controllerId: "me",
            ownerId: "me",
            zone: "hand",
            isTapped: false,
        };
        mount(<GreHandCard card={card} />, [card]);
        fireEvent.click(
            screen.getByTestId("card-image").closest("[data-board-hand-card]")!
        );
        await waitFor(() => expect(reportError).toHaveBeenCalledWith(refusal));
        expect(mutation.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "cycler",
            abilityId: "cycling",
        });
    });

    it("from the graveyard or exile", async () => {
        mount(
            <GraveyardActivateButton
                cardInstanceId="ghoul"
                abilities={[{ id: "return", oracleText: "{B}: Return." }]}
            />
        );
        fireEvent.click(screen.getByRole("button", { name: "Activate" }));
        await waitFor(() => expect(reportError).toHaveBeenCalledWith(refusal));
    });
});
