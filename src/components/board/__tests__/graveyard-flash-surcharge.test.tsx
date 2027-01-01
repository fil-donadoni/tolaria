// CR 601.3c — a graveyard cast that owes the conditional-flash surcharge opens
// the cost dialog with the notice, like the hand card does
// (`hand-card-flash-surcharge.test.tsx`). The card is the one the REAL
// `projectPublicState` produces: Rout under a graveyard play permission
// (Yawgmoth's Will), so a field the projection drops fails here.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { CardInstance } from "~/types/game";
import { renderWithBoardContext } from "~/lib/testing/board-context";
import { resetPendingGameIntents } from "~/lib/pending-intent-store";

const announceCast = vi.fn();
vi.mock("convex/react", () => ({ useMutation: () => announceCast }));

import GraveyardFlashbackButton from "../graveyard-flashback-button";
import { projectPublicState } from "@convex/gameProjections";
import {
    MECHANISMS,
    nonHandBoard,
} from "@convex/gre/__tests__/flashSurchargeNonHand.helper";

const [permission] = MECHANISMS;

function renderRout(ownWindow: boolean) {
    const wire = projectPublicState(
        nonHandBoard(permission, 7, ownWindow),
        1,
        "p1"
    );
    const card = wire.players[0].graveyard.find(
        (c) => c?.id === "rider"
    ) as unknown as CardInstance;
    renderWithBoardContext(<GraveyardFlashbackButton card={card} />, {
        ctx: {
            playerId: "p1",
            activePlayerId: ownWindow ? "p1" : "p2",
            priorityPlayerId: "p1",
        },
    });
}

beforeEach(() => {
    cleanup();
    announceCast.mockClear();
    resetPendingGameIntents();
});

describe("graveyard cast owing the conditional-flash surcharge (CR 601.3c)", () => {
    it("shows the notice first, and announces the payment only after Cast", () => {
        renderRout(false);
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        expect(announceCast).not.toHaveBeenCalled();
        expect(screen.getByTestId("cast-cost-flash-surcharge")).toBeTruthy();

        fireEvent.click(
            screen.getAllByRole("button", { name: "Cast" }).at(-1)!
        );
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "rider",
            payFlashSurcharge: true,
        });
    });

    it("asks nothing in the caster's own sorcery window", () => {
        renderRout(true);
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        expect(screen.queryByTestId("cast-cost-flash-surcharge")).toBeNull();
        expect(announceCast).toHaveBeenCalledTimes(1);
    });
});
