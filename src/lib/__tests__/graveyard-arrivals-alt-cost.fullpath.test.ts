// An alternative cost gated on how many cards were put into an opponent's
// graveyard this turn (CR 118.9, issue #14446), full path: the opponent's own
// `cardsPutIntoGraveyardThisTurn` crosses the wire on its player row, the
// client's cast-option picker offers the {0} cost off the projected state, and
// the real `announceCast` mutation pays it — or refuses it below the count.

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
import type { GameState } from "@convex/gre/state";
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

// The shape the conditional mana alternative-cost line lowers to, on a
// no-target effect so the announcement commits at once.
const PROBE_ID = "test:graveyard-arrivals-fullpath-probe";
registerTokenDefinition({
    id: PROBE_ID,
    rarity: "rare",
    name: "Graveyard Arrivals Full-Path Probe",
    manaCost: { X: 2, B: 2 },
    types: ["Instant"],
    alternativeCosts: [
        {
            id: "pay-0",
            description: "Pay {0}",
            mana: {},
            condition: {
                kind: "opponent-cards-put-into-graveyard-this-turn",
                min: 3,
            },
        },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);

/** p1 holds priority on p2's turn with the probe in hand and no mana. */
function board(arrivals: number): GameState {
    const state = makeState({
        activePlayerId: "p2",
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
    state.players[1].cardsPutIntoGraveyardThisTurn = arrivals;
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
        wire.activePlayerId,
        wire.lifeLostThisTurn
    ).map((a) => a.id);
}

async function announce(state: GameState) {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation<AnnounceArgs, void>(
        announceCast as unknown as Handler<AnnounceArgs, void>,
        harness.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "probe",
            alternativeCostId: "pay-0",
        }
    );
    return harness.state();
}

describe("opponent had N or more cards put into their graveyard — GRE → wire → client → game.ts (CR 118.9)", () => {
    it("the third card put there opens the {0} cost on the client, and announceCast pays it", async () => {
        const state = board(3);
        expect(offeredOnTheWire(state)).toContain("pay-0");
        const after = await announce(state);
        expect(after.stack.some((s) => s.id === "probe")).toBe(true);
    });

    it("after two cards the client offers nothing and announceCast refuses the cost", async () => {
        const state = board(2);
        expect(offeredOnTheWire(state)).not.toContain("pay-0");
        await expect(announce(state)).rejects.toThrow();
    });
});
