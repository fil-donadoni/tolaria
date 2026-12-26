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
import { projectPublicState } from "../gameProjections";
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

    // CR 702.81a / 601.2b — with no land to discard, the retrace creature is
    // cast only under the forage permission, by announcing it.
    it("a retrace creature without a land is cast only by foraging", async () => {
        const state = await inGraveyard(RETRACER);
        expect(actions(state)).toContain("cast");
        expect(
            locateCastSource(state, state.players[0], "other").viaRetrace
        ).toBe(true);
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

// CR 118.8a / 601.2b — "exile six cards from your graveyard" (Abhorrent
// Oculus) is owed beside the forage: both costs are paid.
const EXILER = "test-graveyard-forage-exiler";
registerTokenDefinition({
    id: EXILER,
    name: "Test Graveyard Exiler",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 5,
    toughness: 5,
    additionalCosts: { exileFromGraveyard: { count: 6 } },
} satisfies CardDefinition);

describe("a creature with an additional cost of its own (CR 118.8a)", () => {
    const withOthers = async (others: number, food: boolean) => {
        const state = await granted(food);
        state.players[0].graveyard = [
            makeInstance(EXILER, { id: "exiler", zone: "graveyard", ...mine }),
            ...Array.from({ length: others }, (_, i) =>
                makeInstance(BEAR, {
                    id: `filler-${i}`,
                    zone: "graveyard",
                    ...mine,
                })
            ),
        ];
        return state;
    };

    // CR 118.3 — the graveyard half of forage and the card's own exile pick
    // disjoint cards, never the spell itself: nine others.
    it("is castable by the graveyard half only with nine other cards", async () => {
        expect(actions(await withOthers(9, false))).toContain("cast");
        expect(actions(await withOthers(8, false))).not.toContain("cast");
    });

    it("is castable by the Food half with six other cards, not five", async () => {
        expect(actions(await withOthers(6, true))).toContain("cast");
        expect(actions(await withOthers(5, true))).not.toContain("cast");
    });

    it("the graveyard half exiles nine cards in one pick", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(await withOthers(9, false)),
        ]);
        await runMutation(
            announceCast as unknown as Handler<never, void>,
            harness.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "exiler",
                additionalCostLegId: "forage-exile",
            } as never
        );
        const choice = harness.state().pendingCast?.exileFromGraveyardChoice;
        expect(choice?.count).toBe(9);
    });
});

// CR 118.9b — Detective's Phoenix's own permission covers only its bestow
// cast; the forage permission covers its creature cast.
describe("a card whose own permission is scoped to one cast (CR 118.9b)", () => {
    const phoenixPosition = async () => {
        const phoenix = getCardByName("Detective's Phoenix")!;
        const state = await granted(true);
        state.players[0].graveyard = [
            makeInstance(phoenix.id, {
                id: "phoenix",
                zone: "graveyard",
                ...mine,
            }),
        ];
        state.players[0].manaPool = { R: 3 };
        return state;
    };

    it("is castable as a creature spell under the forage permission", async () => {
        const state = await phoenixPosition();
        expect(actions(state)).toContain("cast");
        const source = locateCastSource(state, state.players[0], "phoenix", {});
        expect(source.card?.id).toBe("phoenix");
        expect(source.graveyardPermission?.additionalCost).toBe("forage");
    });

    it("its bestow cast still runs under its own permission", async () => {
        const state = await phoenixPosition();
        const source = locateCastSource(state, state.players[0], "phoenix", {
            alternativeCostId: "bestow",
        });
        expect(source.card?.id).toBe("phoenix");
        expect(source.graveyardPermission).toBeUndefined();
    });

    // CR 118.9b — the wire says the bestow cast is the card's own and owes no
    // forage, so the client asks no leg for it and keeps its row.
    it("is projected with the bestow cast as its own permission's", async () => {
        const state = await phoenixPosition();
        const slim = projectPublicState(state, 1, "p1").players[0]!
            .graveyard[0]!;
        expect(slim.castKind).toBe("graveyard-permission");
        expect(slim.castCostsForage).toBe(true);
        expect(slim.castOptionsOwnPermission).toEqual(["bestow"]);
        expect(slim.castOptionsRefused).toBeUndefined();
    });

    // CR 118.3 — with no forage payable, the bestow cast still announces.
    it("announces the bestow cast with no forage payable", async () => {
        const phoenix = getCardByName("Detective's Phoenix")!;
        const state = await phoenixPosition();
        const me = state.players[0];
        me.battlefield = me.battlefield.filter((c) => c.id !== "food");
        me.battlefield.push(
            makeInstance(BEAR, { id: "host", zone: "battlefield", ...mine })
        );
        me.graveyard.push(
            ...["evidence-1", "evidence-2"].map((id) =>
                makeInstance(phoenix.id, { id, zone: "graveyard", ...mine })
            )
        );
        expect(actions(state)).toContain("cast");
        const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
        await runMutation(
            announceCast as unknown as Handler<never, void>,
            harness.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "phoenix",
                alternativeCostId: "bestow",
            } as never
        );
        // Announced: it waits for its Aura target (CR 702.103b).
        expect(harness.state().pendingTarget).toMatchObject({
            cardInstanceId: "phoenix",
            alternativeCostId: "bestow",
        });
    });
});
