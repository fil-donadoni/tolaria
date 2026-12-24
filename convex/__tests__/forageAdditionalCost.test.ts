// "As an additional cost to cast this spell, forage or pay {B}" (CR 701.61a,
// CR 601.2b, CR 118.8). The caster announces one leg: exile three cards from
// their graveyard, sacrifice a Food, or pay the extra mana. The two forage
// legs queue FORAGED; the mana leg does not.

import { describe, expect, it } from "vitest";
import { announceCast, selectCastExileCost } from "../game";
import { registerTokenDefinition } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { CardDefinition } from "../cards/types";
import type { GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const SPELL = "test-forage-or-pay";
registerTokenDefinition({
    id: SPELL,
    name: "Test Forage Or Pay",
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Instant"],
    additionalCosts: {
        oneOf: [
            {
                id: "forage-exile",
                label: "Forage: exile three cards from your graveyard",
                forage: true,
                exileFromGraveyard: { count: 3 },
            },
            {
                id: "forage-sacrifice",
                label: "Forage: sacrifice a Food",
                forage: true,
                sacrificeFilter: { subtypes: "Food" },
            },
            { id: "pay", label: "Pay {B}", mana: { B: 1 } },
        ],
    },
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
} satisfies CardDefinition);

const FOOD = "test-forage-or-pay-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test Pay Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);

const WATCHER = "test-forage-or-pay-watcher";
registerTokenDefinition({
    id: WATCHER,
    name: "Test Pay Watcher",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "test-forage-pay-watcher",
            oracleText: "Whenever you forage, you gain 2 life.",
            head: { kind: "foraged", scope: "you" },
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ],
} satisfies CardDefinition);

const GAME_ID = "game-1" as Id<"games">;

function position(graveyard = 0): GameState {
    const mine = { ownerId: "p1", controllerId: "p1" } as const;
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(SPELL, { id: "spell", zone: "hand", ...mine }),
                ],
                battlefield: [
                    makeInstance(FOOD, {
                        id: "food",
                        zone: "battlefield",
                        ...mine,
                    }),
                    makeInstance(WATCHER, {
                        id: "watcher",
                        zone: "battlefield",
                        ...mine,
                    }),
                ],
                graveyard: Array.from({ length: graveyard }, (_, i) =>
                    makeInstance(FOOD, {
                        id: `gy${i}`,
                        zone: "graveyard",
                        ...mine,
                    })
                ),
                manaPool: { B: 2 },
            }),
            makePlayer("p2"),
        ],
    });
}

async function cast(additionalCostLegId: string): Promise<GameState> {
    const harness = makeMutationCtx("p1", [gameStateSeed(position())]);
    await runMutation(
        announceCast as unknown as Handler<never, void>,
        harness.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "spell",
            additionalCostLegId,
        } as never
    );
    return harness.state();
}

const foraged = (state: GameState) =>
    state.stack.some((s) => s.triggeredAbilityId === "test-forage-pay-watcher");

describe("forage or pay {B} (CR 601.2b)", () => {
    it("the Food leg sacrifices the Food, charges only the printed {B}", async () => {
        const state = await cast("forage-sacrifice");
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "watcher",
        ]);
        expect(state.players[0].manaPool.B).toBe(1);
        expect(foraged(state)).toBe(true);
    });

    it("the mana leg charges {B}{B} and keeps the Food", async () => {
        const state = await cast("pay");
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "food",
            "watcher",
        ]);
        expect(state.players[0].manaPool.B).toBe(0);
        expect(foraged(state)).toBe(false);
    });

    it("the exile leg parks on three graveyard cards, then exiles them", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(position(3))]);
        const base = { gameId: GAME_ID, playerId: "p1" };
        await runMutation(
            announceCast as unknown as Handler<never, void>,
            harness.ctx,
            {
                ...base,
                cardInstanceId: "spell",
                additionalCostLegId: "forage-exile",
            } as never
        );
        expect(
            harness.state().pendingCast?.exileFromGraveyardChoice?.count
        ).toBe(3);
        await runMutation(
            selectCastExileCost as unknown as Handler<never, void>,
            harness.ctx,
            { ...base, cardInstanceIds: ["gy0", "gy1", "gy2"] } as never
        );
        const state = harness.state();
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "gy0",
            "gy1",
            "gy2",
        ]);
        expect(foraged(state)).toBe(true);
    });
});
