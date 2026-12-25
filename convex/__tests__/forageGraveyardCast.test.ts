// "You may cast creature spells from your graveyard by foraging in addition to
// paying their other costs. If you cast a spell this way, that creature enters
// with a finality counter on it." (CR 601.2b, CR 701.61a, CR 122.1h).

import { describe, expect, it } from "vitest";
import { activateAbility, announceCast } from "../game";
import { locateCastSource } from "../gre/activation";
import { adventureCastAltCostId } from "../gre/adventure";
import { getCardByName, registerTokenDefinition } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { CardDefinition } from "../cards/types";
import {
    buildSpellContext,
    resolveTopOfStack,
    type GameState,
} from "../gre/state";
import { getLegalActions } from "../gre/rules";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GRANTER = "test-graveyard-forage-granter";
registerTokenDefinition({
    id: GRANTER,
    name: "Test Forage Granter",
    rarity: "common",
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "test-graveyard-forage-grant",
            oracleText: "{T}: Cast creatures from your graveyard by foraging.",
            cost: { tap: true },
            useStack: true,
            effects: [
                {
                    op: "grantGraveyardPlay",
                    player: "controller",
                    actions: ["cast"],
                    cardTypes: ["Creature"],
                    additionalCost: "forage",
                    entersWithCounter: "finality",
                },
            ],
        },
    ],
} satisfies CardDefinition);

const BEAR = "test-graveyard-forage-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Graveyard Bear",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
} satisfies CardDefinition);

const FOOD = "test-graveyard-forage-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test Graveyard Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);

const GAME_ID = "game-1" as Id<"games">;
const mine = { ownerId: "p1", controllerId: "p1" } as const;

function position(food: boolean): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                graveyard: [
                    makeInstance(BEAR, {
                        id: "bear",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
                battlefield: [
                    makeInstance(GRANTER, {
                        id: "granter",
                        zone: "battlefield",
                        ...mine,
                    }),
                    ...(food
                        ? [
                              makeInstance(FOOD, {
                                  id: "food",
                                  zone: "battlefield",
                                  ...mine,
                              }),
                          ]
                        : []),
                ],
                manaPool: { G: 1 },
            }),
            makePlayer("p2"),
        ],
    });
}

/** The state once the permission has resolved. */
async function granted(food: boolean): Promise<GameState> {
    const harness = makeMutationCtx("p1", [gameStateSeed(position(food))]);
    await runMutation(
        activateAbility as unknown as Handler<never, void>,
        harness.ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "granter",
            abilityId: "test-graveyard-forage-grant",
        } as never
    );
    const state = harness.state();
    resolveTopOfStack(state);
    state.priorityPlayerId = "p1";
    return state;
}

const actions = (state: GameState) =>
    getLegalActions(state, state.players[0], state.players[0].graveyard[0]);

describe("graveyard cast by foraging (CR 601.2b)", () => {
    it("is castable with a Food, not without a payable forage", async () => {
        expect(actions(await granted(true))).toContain("cast");
        expect(actions(await granted(false))).not.toContain("cast");
    });

    it("the cast forages, and the creature enters with a finality counter", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(await granted(true)),
        ]);
        await runMutation(
            announceCast as unknown as Handler<never, void>,
            harness.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "bear",
                additionalCostLegId: "forage-sacrifice",
            } as never
        );
        const state = harness.state();
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "granter",
        ]);
        resolveTopOfStack(state);
        const bear = state.players[0].battlefield.find((c) => c.id === "bear");
        expect(bear?.counters?.finality).toBe(1);
    });
});

const RETRACER = "test-graveyard-forage-retracer";
registerTokenDefinition({
    id: RETRACER,
    name: "Test Retrace Bear",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
    staticAbilities: ["retrace"],
} satisfies CardDefinition);

describe("what the forage permission does not take (fail-closed)", () => {
    const inGraveyard = async (definition: string) => {
        const state = await granted(true);
        state.players[0].graveyard = [
            makeInstance(definition, {
                id: "other",
                zone: "graveyard",
                ...mine,
            }),
        ];
        // Enough for any of these cards, so only the permission decides.
        state.players[0].manaPool = { G: 1, R: 3 };
        return state;
    };

    // CR 702.81a — retrace owes its own discard; with no land it is not
    // castable, and never for free.
    it("a retrace creature keeps the retrace cost", async () => {
        expect(actions(await inGraveyard(RETRACER))).not.toContain("cast");
    });

    // CR 601.3e — its Adventure is no creature spell; the creature face is.
    it("an adventurer card's Adventure is not covered", async () => {
        const giant = getCardByName("Bonecrusher Giant")!;
        const state = await inGraveyard(giant.id);
        const locate = (alternativeCostId?: string) =>
            locateCastSource(state, state.players[0], "other", {
                alternativeCostId,
            }).card?.id;
        expect(locate()).toBe("other");
        expect(locate(adventureCastAltCostId(giant))).toBeUndefined();
    });

    // CR 707.10 — a copy is not cast "this way".
    it("a copy of the spell carries no finality rider", async () => {
        const state = await granted(true);
        const spell = {
            ...makeInstance(BEAR, { id: "s", zone: "stack", ...mine }),
            castById: "p1",
            targets: [],
            entryCounterRiders: ["finality"],
        };
        state.stack.push(spell);
        buildSpellContext(state, spell).copyStackItem("s");
        expect(state.stack).toHaveLength(2);
        expect(state.stack[0]?.entryCounterRiders).toBeUndefined();
    });
});
