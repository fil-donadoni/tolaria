// The board's wiring of a collapsible graveyard target (issue #12181): `C`
// drives the picker the real `Board` mounts, and nothing reaches the server.
// The picker itself is covered by `graveyard-target-dialog.test.tsx`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getCardByName } from "@convex/cards";
import type { Player } from "~/types/game";

const h = vi.hoisted(() => ({
    state: undefined as unknown,
    mutations: 0,
}));
vi.mock("convex/react", async () => {
    const { mockUseQueries } =
        await import("~/lib/testing/convex-react-query-mock");
    const resolve = () => h.state;
    return {
        useQuery: resolve,
        useQueries: mockUseQueries(resolve),
        useMutation: () => async () => {
            h.mutations++;
        },
        useAction: () => async () => {},
    };
});
vi.mock("~/lib/image-preload", () => ({ preloadCardImages: () => {} }));
vi.mock("../controller", () => ({ default: () => null }));
vi.mock("../auto-pass-controller", () => ({ default: () => null }));
vi.mock("../pause-menu-dialog", () => ({ default: () => null }));
vi.mock("../board-notices", () => ({ default: () => null }));
vi.mock("../board-background", () => ({ default: () => null }));
vi.mock("../vs-ai-driver", () => ({ default: () => null }));
vi.mock("../board-surface", () => ({ default: () => null }));

import Board from "../board";

function seat(id: string, graveyard: unknown[] = []): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard,
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    } as unknown as Player;
}

afterEach(cleanup);

describe("Board: a graveyard target collapses on C", () => {
    it("C hides the picker, C brings it back, and no mutation is sent", async () => {
        const emperor = getCardByName("Emperor of Bones").id;
        h.state = {
            players: [
                seat("opp"),
                seat("me", [
                    {
                        id: "g1",
                        card: { id: getCardByName("Grizzly Bears").id },
                        controllerId: "me",
                        ownerId: "me",
                        zone: "graveyard",
                        types: ["Creature"],
                    },
                ]),
            ],
            activePlayerId: "me",
            priorityPlayerId: "me",
            phase: "BEGINNING_OF_COMBAT",
            turn: 1,
            stack: [
                {
                    id: "trig1",
                    card: { id: emperor },
                    triggeredAbilityId: "emperor-of-bones-exile",
                    controllerId: "me",
                },
            ],
            pendingTarget: {
                playerId: "me",
                kind: "trigger",
                cardInstanceId: "trig1",
                targetType: "card",
                zone: "graveyard",
                controller: "any",
                count: { min: 0, max: 1 },
                selected: [],
            },
        };
        render(
            <Board
                gameId={"game-id" as never}
                playerId="me"
                solo={false}
                vsAi={false}
                showAllCards={false}
                debugAllActions={false}
                onSwitchGame={() => {}}
            />
        );
        const pressC = () =>
            fireEvent.keyDown(window, { key: "c", code: "KeyC" });

        // The board waits for its cards' Sets before it mounts.
        expect(await screen.findByRole("dialog")).toBeTruthy();
        const before = h.mutations;
        pressC();
        expect(screen.queryByRole("dialog")).toBeNull();
        pressC();
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(h.mutations).toBe(before);
    });
});
