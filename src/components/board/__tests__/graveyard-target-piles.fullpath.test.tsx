// Which graveyards a target may be picked from (CR 108.4a — issue #2202): the
// graveyard's OWNER stands in as the controller. Asserted through the reducer:
// a real `GameState` with a parked graveyard `pendingTarget`, pushed through
// `projectPublicState`, drives the real picker, so a dropped `controller` or
// `activePlayerId` reds here too.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import type { PendingTarget } from "@convex/gre/state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { renderWithBoardContext } from "~/lib/testing/board-context";
import GraveyardTargetDialog from "../graveyard-target-dialog";

const selectTarget = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: () => selectTarget,
}));
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));

const MOUNTAIN = "eace2c85-976c-425e-9800-5a6ccbd91b56";

/** A `{p1, p2}` board, `p1` active, `chooser` holding a graveyard target under
 *  `controller`, projected for the chooser. Each graveyard holds one card. */
function projectedTarget(
    chooser: "p1" | "p2",
    controller: PendingTarget["controller"]
) {
    const graveyardCard = (ownerId: string) =>
        makeInstance(MOUNTAIN, {
            id: `gy-${ownerId}`,
            controllerId: ownerId,
            ownerId,
            zone: "graveyard",
        });
    const state = makeState({
        players: [
            makePlayer("p1", { graveyard: [graveyardCard("p1")] }),
            makePlayer("p2", { graveyard: [graveyardCard("p2")] }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: chooser,
        pendingTarget: {
            playerId: chooser,
            cardInstanceId: "source",
            targetType: "card",
            zone: "graveyard",
            controller,
            count: 1,
            selected: [],
        },
    });
    return projectPublicState(state, 1, chooser);
}

/** Mounts the picker as the chooser sees it; true when `owner`'s graveyard is
 *  offered and a click on its card submits that graveyard's owner. */
function offersGraveyard(
    chooser: "p1" | "p2",
    controller: PendingTarget["controller"],
    owner: "p1" | "p2"
): boolean {
    cleanup();
    selectTarget.mockClear();
    const wire = projectedTarget(chooser, controller);
    renderWithBoardContext(
        <GraveyardTargetDialog
            pendingTarget={wire.pendingTarget!}
            allPlayers={wire.players as unknown as Player[]}
            stack={[]}
            gameId={"g1" as never}
            playerId={chooser}
            activePlayerId={wire.activePlayerId}
        />
    );
    const tab = screen.queryByText(
        owner === chooser ? "My graveyard" : "Opponent's graveyard"
    );
    if (tab) fireEvent.click(tab);
    fireEvent.click(screen.getByTestId("card-image").closest("button")!);
    expect(selectTarget).toHaveBeenCalledTimes(1);
    const picked = selectTarget.mock.calls[0][0];
    expect(picked).toMatchObject({
        playerId: chooser,
        targetType: "graveyard-card",
        targetId: `gy-${picked.targetPlayerId}`,
    });
    return picked.targetPlayerId === owner;
}

describe("graveyard target picker: whose graveyard (issue #2202, CR 108.4a)", () => {
    beforeEach(() => {
        cleanup();
    });

    it.each([
        ["the active chooser", "p1", { p1: true, p2: false }],
        ["the non-active chooser", "p2", { p1: true, p2: false }],
    ] as const)(
        'controller "active" offers only the active player\'s graveyard for %s',
        (_label, chooser, expected) => {
            expect(offersGraveyard(chooser, "active", "p1")).toBe(expected.p1);
            expect(offersGraveyard(chooser, "active", "p2")).toBe(expected.p2);
        }
    );

    it.each([
        ["you", "p2", { p1: false, p2: true }],
        ["opponent", "p2", { p1: true, p2: false }],
        ["any", "p2", { p1: true, p2: true }],
        [undefined, "p2", { p1: true, p2: true }],
    ] as const)(
        "controller %s keeps its relationship for chooser %s",
        (controller, chooser, expected) => {
            expect(offersGraveyard(chooser, controller, "p1")).toBe(
                expected.p1
            );
            expect(offersGraveyard(chooser, controller, "p2")).toBe(
                expected.p2
            );
        }
    );
});
