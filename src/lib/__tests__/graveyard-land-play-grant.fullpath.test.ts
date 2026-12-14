// Full-path integration for the per-card graveyard play grant covering lands
// (CR 701.17a / 305.1 / 116.2a — "Mill a card. You may play that card this
// turn."): GRE → wire projection → client gate → game.ts → wire projection.
//
//  1. GRE: a script mills the top card and grants a land-inclusive play grant
//     on it (`grantCastFromGraveyard` with `includesLand`).
//  2. WIRE + CLIENT: the owner's projection of the milled land carries `play`
//     and no `castKind`, which routes the graveyard pile to its Play button
//     (`graveyardActionSources` → "play"); the graveyard's other land carries
//     nothing.
//  3. game.ts: the REGISTERED `playCard` handler plays it from the graveyard
//     under the land drop.
//  4. WIRE: after the commit it is on the battlefield, gone from the graveyard.

import { describe, expect, it } from "vitest";
import { playCard } from "@convex/game";
import { getCardByName, registerTokenDefinition } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { cardHasLegalAction, graveyardActionSources } from "../card-actionable";
import type { CardInstance } from "~/types/game";

const GAME_ID = "game-1" as Id<"games">;
const MOUNTAIN = getCardByName("Mountain").id;
const FOREST = getCardByName("Forest").id;
const MILL_AND_PLAY = "test-fullpath-mill-then-play-that-card";

registerTokenDefinition({
    id: MILL_AND_PLAY,
    name: MILL_AND_PLAY,
    rarity: "common",
    manaCost: {},
    types: ["Sorcery"],
    effects: [
        { op: "mill", player: "controller", count: 1, bindAll: "$milled" },
        {
            op: "grantCastFromGraveyard",
            card: { ref: "$milled" },
            player: "controller",
            window: "this-turn",
            includesLand: true,
        },
    ],
});

type PlayArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
};

function milledBoard(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: [
                    makeInstance(MOUNTAIN, {
                        id: "milled",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    }),
                ],
                graveyard: [
                    makeInstance(FOREST, {
                        id: "old-forest",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, MILL_AND_PLAY, "p1");
    resolveTopOfStack(state);
    return state;
}

function projectedGraveyardCard(state: GameState, id: string): CardInstance {
    const card = projectPublicState(state, 1, "p1").players[0]!.graveyard.find(
        (c) => c.id === id
    );
    if (!card) throw new Error(`${id} not projected`);
    return card as unknown as CardInstance;
}

describe("mill, then play that card — GRE → wire → client → game.ts (CR 305.1)", () => {
    it("the owner's client offers Play on the milled land only", () => {
        const state = milledBoard();
        const milled = projectedGraveyardCard(state, "milled");
        expect(milled.castKind).toBeUndefined();
        expect(graveyardActionSources(milled, 0)).toEqual({
            legalActions: ["play"],
        });
        expect(
            cardHasLegalAction(true, graveyardActionSources(milled, 0))
        ).toBe(true);
        const other = projectedGraveyardCard(state, "old-forest");
        expect(cardHasLegalAction(true, graveyardActionSources(other, 0))).toBe(
            false
        );
    });

    it("playCard plays the milled land from the graveyard under the land drop", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(milledBoard())]);
        await runMutation<PlayArgs, void>(
            playCard as unknown as Handler<PlayArgs, void>,
            harness.ctx,
            { gameId: GAME_ID, playerId: "p1", cardInstanceId: "milled" }
        );
        const after = harness.state();
        const p1 = after.players[0]!;
        expect(p1.landsPlayedThisTurn).toBe(1);
        const projected = projectPublicState(after, 1, "p1").players[0]!;
        expect(projected.battlefield.map((c) => c.id)).toContain("milled");
        expect(projected.graveyard.map((c) => c.id)).not.toContain("milled");
        expect(projected.graveyard.map((c) => c.id)).toContain("old-forest");
    });

    it("playCard refuses the graveyard land the grant does not name", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(milledBoard())]);
        await expect(
            runMutation<PlayArgs, void>(
                playCard as unknown as Handler<PlayArgs, void>,
                harness.ctx,
                {
                    gameId: GAME_ID,
                    playerId: "p1",
                    cardInstanceId: "old-forest",
                }
            )
        ).rejects.toThrow();
    });
});
