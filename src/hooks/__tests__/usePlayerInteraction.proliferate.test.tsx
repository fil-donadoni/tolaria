// Issue #10532 — a proliferate pick (CR 701.34a: "choose any number of
// permanents and/or players that have a counter") is a `choose-permanents`
// choice whose PLAYERS ride `candidatePlayerIds`: their nameplates must be
// pickable, through the same client buffer as the permanent picks.
//
// Full path: the choice is raised by the REAL engine (the `proliferate` Op
// resolving off the stack), pushed through the REAL wire projection
// (`projectPublicState`) and handed to the REAL hook through a real
// `GameContext` — no hand-built view.

import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "@convex/cards";
import type { EffectOp } from "@convex/cards/types";
import { projectPublicState } from "@convex/gameProjections";
import { resolveTopOfStack } from "@convex/gre/state";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { usePlayerInteraction } from "../usePlayerInteraction";

vi.mock("convex/react", () => ({
    useMutation: () => async () => {},
}));
vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
        isPending: false,
        lastError: null,
        dismissError: vi.fn(),
    }),
}));
vi.mock("~/hooks/useDivideBuffer", () => ({
    useDivideBuffer: () => ({
        active: false,
        remaining: 0,
        get: () => 0,
        inc: vi.fn(),
        dec: vi.fn(),
    }),
}));

const SPELL = "test-only-proliferate-spell-ui";
registerTokenDefinition({
    id: SPELL,
    name: SPELL,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: [{ op: "proliferate", player: "controller" }] satisfies EffectOp[],
});

type Ctx = React.ContextType<typeof GameContext>;

/** Ids of the nameplates the hook marks pickable for `viewerId`, after p1
 *  proliferates over a board where `poisoned` players carry poison. */
function pickableSeats(
    viewerId: string,
    poisoned: string[]
): { kind: string | undefined; seats: string[] } {
    const bears = makeInstance(getCardByName("Grizzly Bears").id, {
        id: "bears",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        counters: { "+1/+1": 1 },
    });
    const state = makeState({
        players: ["p1", "p2"].map((id) =>
            makePlayer(id, {
                ...(id === "p1" ? { battlefield: [bears] } : {}),
                ...(poisoned.includes(id) ? { poisonCounters: 1 } : {}),
            })
        ),
    });
    pushSpell(state, SPELL, "p1");
    resolveTopOfStack(state);

    const projected = projectPublicState(state, 1, viewerId);
    const allPlayers = projected.players as unknown as Player[];
    const ctx = {
        gameId: "game-id" as never,
        playerId: viewerId,
        activePlayerId: projected.activePlayerId,
        priorityPlayerId: projected.priorityPlayerId,
        phase: projected.phase,
        turn: 1,
        engineTurn: projected.turn,
        stackCount: 0,
        stackItems: [],
        allPlayers,
        pendingChoices: projected.pendingChoices,
        showAllCards: false,
        debugAllActions: false,
    } as unknown as NonNullable<Ctx>;
    const wrapper = ({ children }: { children: ReactNode }) => (
        <GameContext value={ctx}>{children}</GameContext>
    );
    return {
        kind: projected.pendingChoices?.[0]?.kind,
        seats: allPlayers
            .filter(
                (p) =>
                    renderHook(() => usePlayerInteraction(p), { wrapper })
                        .result.current.isDamageTargetPickable
            )
            .map((p) => p.id),
    };
}

describe("usePlayerInteraction — proliferate's player candidates (CR 701.34a, issue #10532)", () => {
    it("rings every player with a counter for the chooser", () => {
        expect(pickableSeats("p1", ["p1", "p2"])).toEqual({
            kind: "choose-permanents",
            seats: ["p1", "p2"],
        });
    });

    it("does not ring a player without a counter", () => {
        expect(pickableSeats("p1", ["p2"]).seats).toEqual(["p2"]);
    });

    it("rings nothing for a viewer who is not the chooser", () => {
        expect(pickableSeats("p2", ["p1", "p2"]).seats).toEqual([]);
    });
});
