// Spectacle, full path (CR 702.137a, issue #10529): an opponent's life loss
// crosses the wire as `lifeLostThisTurn`, the client's cast-option picker
// offers the spectacle cost off the projected state, and the real
// `announceCast` mutation pays it — or refuses it when no opponent lost life.

import { describe, expect, it } from "vitest";
import { announceCast } from "@convex/game";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { registerTokenDefinition } from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import { emitLifeLost, type GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { affordableAltCostsForCard } from "../card-utils";
import type { CardInstance, Player } from "~/types/game";

const GAME_ID = "game-1" as Id<"games">;

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    alternativeCostId?: string;
};

// The shape the "Spectacle [cost]" grammar line lowers to (Skewer the
// Critics' costs, a no-target effect so the announcement commits at once).
const PROBE_ID = "test:spectacle-fullpath-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Spectacle Full-Path Probe",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    alternativeCosts: [
        {
            id: "spectacle",
            description: "Spectacle {R}",
            mana: { R: 1 },
            condition: { kind: "opponent-lost-life-this-turn" },
        },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
};
registerTokenDefinition(probe);

/** p1 in its main phase with the probe in hand and exactly {R} floating. */
function board(): GameState {
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PROBE_ID, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    state.players[0].manaPool.R = 1;
    return state;
}

function offeredOnTheWire(state: GameState): string[] {
    const wire = projectPublicState(state, 1, "p1");
    const players = wire.players as unknown as Player[];
    const card = players[0]!.hand.find(
        (c) => (c as CardInstance | null)?.id === "probe"
    ) as CardInstance;
    return affordableAltCostsForCard(
        card,
        "p1",
        players,
        "p1",
        wire.lifeLostThisTurn
    ).map((a) => a.id);
}

describe("Spectacle — GRE → wire → client → game.ts (CR 702.137a)", () => {
    it("an opponent's life loss opens the spectacle cost on the client, and announceCast pays it", async () => {
        const state = board();
        emitLifeLost(state, "p2", 2, true);
        expect(offeredOnTheWire(state)).toContain("spectacle");

        const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
        await runMutation<AnnounceArgs, void>(
            announceCast as unknown as Handler<AnnounceArgs, void>,
            harness.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "probe",
                alternativeCostId: "spectacle",
            }
        );
        const after = harness.state();
        // The spectacle cost {R} was what got paid, not the printed {2}{R}.
        expect(after.players[0].manaPool.R).toBe(0);
        expect(after.stack.some((s) => s.id === "probe")).toBe(true);
    });

    it("with no opponent life loss the client offers nothing and announceCast refuses the spectacle cost", async () => {
        const state = board();
        // The caster's OWN loss is not an opponent's. {2}{R} floating makes
        // the spell castable for its printed cost, so the refusal is the
        // spectacle condition's, not the cast gate's.
        emitLifeLost(state, "p1", 2, true);
        state.players[0].manaPool.R = 3;
        expect(offeredOnTheWire(state)).not.toContain("spectacle");

        const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
        await expect(
            runMutation<AnnounceArgs, void>(
                announceCast as unknown as Handler<AnnounceArgs, void>,
                harness.ctx,
                {
                    gameId: GAME_ID,
                    playerId: "p1",
                    cardInstanceId: "probe",
                    alternativeCostId: "spectacle",
                }
            )
        ).rejects.toThrow("Can't pay the alternative cost");
        expect(harness.state().stack.some((s) => s.id === "probe")).toBe(false);
    });
});
