// Full-path integration for the linked-exile play permission (CR 607.2b /
// 601.3 / 305.1 / 118.9 / 119.4 — Valgavoth, Terror Eater: "During your turn,
// you may play cards exiled with Valgavoth. If you cast a spell this way, pay
// life equal to its mana value rather than pay its mana cost."):
// GRE → wire projection → client gate → game.ts → wire projection.
//
//  1. WIRE + CLIENT: the viewer's projection of an opponent's card exiled with
//     Valgavoth carries the holder, the life route and `legalActions`; the
//     client's exile affordance (`exileActionSources`) and picker label read
//     only that.
//  2. game.ts: the REGISTERED `announceCast` handler casts it for life — no
//     mana — and the REGISTERED `playCard` plays a linked land.
//  3. WIRE: after the commit the spell is on the stack under the caster.

import { describe, expect, it } from "vitest";
import { announceCast, playCard } from "@convex/game";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import { holdsExileCastPermission } from "@convex/gre/castCost";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "@convex/gre/state";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { exileActionSources } from "../card-actionable";
import { exileRouteRowLabel } from "../card-utils";
import type { CardInstance } from "~/types/game";

const GAME_ID = "game-1" as Id<"games">;
const VALGAVOTH = getCardByName("Valgavoth, Terror Eater").id;
const WRATH = getCardByName("Wrath of God").id;
const MOUNTAIN = getCardByName("Mountain").id;

type PlayArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
};

function linked(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        zone: "exile",
        exiledBySourceId: "valgavoth",
    });
}

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(VALGAVOTH, {
                        id: "valgavoth",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                exile: [linked(WRATH, "wrath"), linked(MOUNTAIN, "mountain")],
            }),
        ],
    });
}

function projectedExile(state: GameState, viewer: string, id: string) {
    const card = projectPublicState(state, 1, viewer).players[1]!.exile.find(
        (c) => c.id === id
    );
    if (!card) throw new Error(`${id} not projected`);
    return card as unknown as CardInstance;
}

describe("linked-exile play — GRE → wire → client → game.ts (CR 607.2b)", () => {
    it("the holder's client offers Cast (spell) and Play (land), priced in life", () => {
        const state = board();
        const wrath = projectedExile(state, "p1", "wrath");
        expect(holdsExileCastPermission(wrath, "p1")).toBe(true);
        expect(exileActionSources(wrath, "p1")).toEqual({
            legalActions: ["cast"],
        });
        expect(wrath.exileCastRouteChoice).toBeDefined();
        expect(exileRouteRowLabel(wrath.exileCastRouteChoice!, wrath)).toBe(
            "Pay life equal to its mana value"
        );
        const mountain = projectedExile(state, "p1", "mountain");
        expect(
            exileActionSources({ ...mountain, types: ["Land"] }, "p1")
        ).toEqual({ legalActions: ["play"] });
        // The card's owner holds nothing on it.
        expect(
            holdsExileCastPermission(projectedExile(state, "p2", "wrath"), "p2")
        ).toBe(false);
    });

    it("announceCast casts the exiled spell for 4 life and no mana", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
        await runMutation<PlayArgs, void>(
            announceCast as unknown as Handler<PlayArgs, void>,
            harness.ctx,
            { gameId: GAME_ID, playerId: "p1", cardInstanceId: "wrath" }
        );
        const after = harness.state();
        expect(after.players[0]!.life).toBe(16);
        expect(after.stack.map((s) => [s.id, s.controllerId])).toEqual([
            ["wrath", "p1"],
        ]);
        expect(after.players[1]!.exile.map((c) => c.id)).toEqual(["mountain"]);
        const projected = projectPublicState(after, 1, "p1");
        expect(projected.stack.map((s) => s.id)).toEqual(["wrath"]);
    });

    it("playCard plays the exiled land under the land drop", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(board())]);
        await runMutation<PlayArgs, void>(
            playCard as unknown as Handler<PlayArgs, void>,
            harness.ctx,
            { gameId: GAME_ID, playerId: "p1", cardInstanceId: "mountain" }
        );
        const p1 = harness.state().players[0]!;
        expect(p1.battlefield.find((c) => c.id === "mountain")).toMatchObject({
            controllerId: "p1",
            ownerId: "p2",
        });
        expect(p1.landsPlayedThisTurn).toBe(1);
    });
});
