// Sacrifice cost-reduction picker SURFACE test (CR 601.2b / 601.2f / 701.21a,
// issue #14046). The parked cast is a real `GameState` pushed through
// `projectPublicState`, so a dropped `zone` / `candidateIds` on the wire would
// fail here, not in a hand-built view.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";

vi.mock("convex/react", () => ({
    useMutation: () => () => Promise.resolve(),
}));
vi.mock("@convex/_generated/api", () => ({
    api: { game: { selectCastExileCost: {}, cancelCast: {} } },
}));
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));

import CastExileCostDialog from "../cast-exile-cost-dialog";

function projectedSacrifice(min: number) {
    const mk = (id: string, name: string) =>
        makeInstance(getCardByName(name)!.id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    mk("land", "Swamp"),
                    mk("bears", "Grizzly Bears"),
                    mk("thopter", "Ornithopter"),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        pendingCast: {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: { X: 5, B: 1 },
            tappedLandIds: [],
            exileFromGraveyardChoice: {
                count: 0,
                excludeInstanceId: "spell",
                zone: "battlefield",
                candidateIds: ["thopter", "bears"],
                offsetGeneric: { min, max: 2 },
            },
        },
    });
    const projected = projectPublicState(state, 1, "p1");
    render(
        <CastExileCostDialog
            choice={projected.pendingCast!.exileFromGraveyardChoice!}
            me={
                projected.players.find(
                    (p) => p.id === "p1"
                ) as unknown as Player
            }
            gameId={"g" as never}
            playerId="p1"
        />
    );
}

describe("CastExileCostDialog — sacrifice cost-reduction mode (CR 601.2f)", () => {
    beforeEach(() => cleanup());

    it("offers the permanents the server named, and says they are sacrificed", () => {
        projectedSacrifice(0);
        expect(
            screen.getByText("Sacrifice permanents to reduce the cost")
        ).toBeTruthy();
        expect(
            screen.getAllByText(/Sacrifice up to 2 permanent\(s\) you control/)
        ).not.toHaveLength(0);
        // The land is on the battlefield too, but is no candidate.
        expect(screen.getAllByTestId("card-image")).toHaveLength(2);
        expect(screen.getByRole("button", { name: /^Sacrifice/ })).toBeTruthy();
        expect(screen.queryByText(/Exile/)).toBeNull();
    });
});
