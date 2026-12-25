// "This spell costs {N} less to cast if it targets …" (CR 601.2c / 601.2f) —
// Mystical Dispute's blue spell, Dire Downdraft's attacking or tapped creature —
// through the FULL `game.ts` mutation path: the
// targets are chosen first (`selectTarget`), then the commit prices the cast
// against them (`finalizeTargetSelection` → `getCostModifiers`). Same harness
// discipline as `bolassCitadelCastPath.test.ts`.

import { describe, it, expect } from "vitest";
import { announceCast, selectTarget } from "../game";
import { mysticalDispute } from "../cards/sets/eld/blue.cards";
import { counterspell } from "../cards/sets/lea/blue.cards";
import { lightningBolt } from "../cards/sets/lea/red.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    type GameState,
} from "../gre/state";
import {
    preloadDefinitions,
    withTemporaryDefinition,
    withTemporaryDefinitionAsync,
} from "../cards/registry";
import { getLegalActions, phyrexianLifePipOptions } from "../gre/rules";
import type { CardDefinition } from "../cards/types";
import type { Id } from "../_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "./gameMutationHarness.fixture";
import { getCardByName, getDefinition } from "../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const island = () => getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const bear = () => getCardByName("Grizzly Bears");

// A new hand-written card is absent from the clean-tree catalogue registry.
preloadDefinitions([mysticalDispute()]);

const GAME_ID = "game-1" as Id<"games">;

type Ctx = Parameters<typeof runMutation>[1];

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    phyrexianLifePips?: number;
};

const runAnnounceCast = (
    ctx: Ctx,
    cardInstanceId: string,
    extra: Pick<AnnounceArgs, "phyrexianLifePips"> = {}
) =>
    runMutation<AnnounceArgs, void>(
        announceCast as unknown as Handler<AnnounceArgs, void>,
        ctx,
        { gameId: GAME_ID, playerId: "p1", cardInstanceId, ...extra }
    );

type SelectArgs = {
    gameId: Id<"games">;
    playerId: string;
    targetType: "spell" | "permanent";
    targetId: string;
};

const runSelect = (
    ctx: Ctx,
    targetType: SelectArgs["targetType"],
    targetId: string
) =>
    runMutation<SelectArgs, void>(
        selectTarget as unknown as Handler<SelectArgs, void>,
        ctx,
        { gameId: GAME_ID, playerId: "p1", targetType, targetId }
    );
const runSelectSpell = (ctx: Ctx, targetId: string) =>
    runSelect(ctx, "spell", targetId);
const runSelectPermanent = (ctx: Ctx, targetId: string) =>
    runSelect(ctx, "permanent", targetId);

/** p1 holds Mystical Dispute with `islands` untapped Islands; p2's spells
 *  `blue-spell` (Counterspell) and `red-spell` (Lightning Bolt) are on the
 *  stack. */
function disputeState(islands: number): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(mysticalDispute().id, {
                        id: "dispute",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from({ length: islands }, (_, i) =>
                    makeInstance(island().id, {
                        id: `island-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
    });
    const blue = pushSpell(state, counterspell().id, "p2");
    blue.id = "blue-spell";
    const red = pushSpell(state, lightningBolt().id, "p2");
    red.id = "red-spell";
    return state;
}

describe("Mystical Dispute — target-conditional self cost reduction (CR 601.2c / 601.2f)", () => {
    it("targeting a blue spell, the locked-in cost is {U}", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(disputeState(1))]);

        await runAnnounceCast(harness.ctx, "dispute");
        await runSelectSpell(harness.ctx, "blue-spell");

        // The commit parks the cast awaiting mana payment (CR 601.2h) with the
        // total cost locked in (CR 601.2f).
        expect(harness.state().pendingCast?.manaCost).toEqual({ U: 1 });
    });

    it("targeting a non-blue spell, the locked-in cost stays {2}{U}", async () => {
        const harness = makeMutationCtx("p1", [gameStateSeed(disputeState(3))]);

        await runAnnounceCast(harness.ctx, "dispute");
        await runSelectSpell(harness.ctx, "red-spell");

        expect(harness.state().pendingCast?.manaCost).toEqual({ U: 1, X: 2 });
    });
});

/** "This spell costs {1} less to cast if it targets an attacking or tapped
 *  creature.\nDestroy target creature." on a {3}{U} instant. */
const DOWNDRAFT: CardDefinition = {
    id: "test-downdraft",
    rarity: "common",
    name: "Test Downdraft",
    types: ["Instant"],
    manaCost: { X: 3, U: 1 },
    selfCostReduction: {
        costReduction: { X: 1 },
        ifTargets: {
            type: "Creature",
            count: 1,
            combatRoleFilter: ["attacking", "tapped"],
        },
    },
    targetRequirement: { type: "Creature", count: 1 },
    effects: [{ op: "destroy", target: { target: 0 } }],
};

/** "The first instant or sorcery spell you cast each turn costs {U} less to
 *  cast." */
const FIRST_SPELL: CardDefinition = {
    id: "test-first-spell",
    rarity: "common",
    name: "Test First Spell",
    types: ["Enchantment"],
    manaCost: { U: 1 },
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToSpell: () => true,
            onlyAnnouncersNthSpellThisTurn: {
                nth: 1,
                types: ["Instant", "Sorcery"],
            },
            costReduction: { U: 1 },
        },
    ],
};

/** A targeted {U/P} instant. */
const PROBE: CardDefinition = {
    id: "test-probe",
    rarity: "common",
    name: "Test Probe",
    types: ["Instant"],
    manaCost: { phyrexian: { U: 1 } },
    targetRequirement: { type: "Creature", count: 1 },
    effects: [{ op: "tapUntap", action: "tap", target: { target: 0 } }],
};

/** p1 holds `spell` with `islands` untapped Islands (and `beside`); p2 has an
 *  untapped and a tapped creature. */
function creatureState(
    spell: CardDefinition,
    islands: number,
    beside: CardDefinition[] = []
): GameState {
    const p1 = { controllerId: "p1", ownerId: "p1" };
    const p2 = { controllerId: "p2", ownerId: "p2" };
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(spell.id, {
                        id: "spell",
                        ...p1,
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    ...Array.from({ length: islands }, (_, i) =>
                        makeInstance(island().id, { id: `island-${i}`, ...p1 })
                    ),
                    ...beside.map((def) =>
                        makeInstance(def.id, { id: def.id, ...p1 })
                    ),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bear().id, { id: "untapped", ...p2 }),
                    makeInstance(bear().id, {
                        id: "tapped",
                        isTapped: true,
                        ...p2,
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

/** The total locked in for casting `spell` at the creature `targetId`. */
async function lockedIn(state: GameState, targetId: string) {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runAnnounceCast(harness.ctx, "spell");
    await runSelectPermanent(harness.ctx, targetId);
    return harness.state();
}

describe("a permanent the spell targets (CR 601.2c / 601.2f)", () => {
    const cast = (islands: number, targetId: string) =>
        withTemporaryDefinitionAsync(DOWNDRAFT, () =>
            lockedIn(creatureState(DOWNDRAFT, islands), targetId)
        );

    it("a tapped creature earns the reduction", async () => {
        const state = await cast(3, "tapped");
        expect(state.pendingCast?.manaCost).toEqual({ X: 2, U: 1 });
    });

    it("one the spell cannot target earns nothing: the cast is not offered", () => {
        // "{3} less if it targets a tapped permanent", on a spell that targets
        // a creature an opponent controls: the caster's own tapped Island meets
        // the phrase and is no legal target.
        const narrow: CardDefinition = {
            ...DOWNDRAFT,
            selfCostReduction: {
                costReduction: { X: 3 },
                ifTargets: {
                    type: ["Creature", "Land"],
                    count: 1,
                    tappedFilter: "tapped",
                },
            },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
        };
        const offered = (bearTapped: boolean) =>
            withTemporaryDefinition(narrow, () => {
                const state = creatureState(narrow, 2);
                const [caster, opponent] = state.players;
                caster.battlefield[0].isTapped = true;
                opponent.battlefield = opponent.battlefield.filter(
                    (c) => c.id === (bearTapped ? "tapped" : "untapped")
                );
                return getLegalActions(state, caster, caster.hand[0]);
            });
        expect(offered(false)).not.toContain("cast");
        expect(offered(true)).toContain("cast");
    });

    it("an untapped one pays in full", async () => {
        const state = await cast(4, "untapped");
        expect(state.pendingCast?.manaCost).toEqual({ X: 3, U: 1 });
    });
});

describe("a coloured reduction on a Phyrexian pip (CR 107.4f / 118.7c)", () => {
    it("at one life, with no mana, the reduced spell is offered", () => {
        const offered = (beside: CardDefinition[]) =>
            withTemporaryDefinition(PROBE, () =>
                withTemporaryDefinition(FIRST_SPELL, () => {
                    const state = creatureState(PROBE, 0, beside);
                    const caster = state.players[0];
                    caster.life = 1;
                    return {
                        actions: getLegalActions(state, caster, caster.hand[0]),
                        lifePips: phyrexianLifePipOptions(
                            caster,
                            caster.hand[0],
                            PROBE.manaCost!,
                            undefined,
                            state
                        ),
                    };
                })
            );
        const reduced = offered([FIRST_SPELL]);
        expect(reduced.actions).toContain("cast");
        expect(reduced.lifePips).toEqual([0]);
        const plain = offered([]);
        expect(plain.actions).not.toContain("cast");
        expect(plain.lifePips).toEqual([]);
    });

    it("takes the pip paid with mana: the commit owes nothing", async () => {
        const state = await withTemporaryDefinitionAsync(PROBE, () =>
            withTemporaryDefinitionAsync(FIRST_SPELL, async () => {
                const harness = makeMutationCtx("p1", [
                    gameStateSeed(creatureState(PROBE, 0, [FIRST_SPELL])),
                ]);
                await runAnnounceCast(harness.ctx, "spell", {
                    phyrexianLifePips: 0,
                });
                await runSelectPermanent(harness.ctx, "untapped");
                return harness.state();
            })
        );
        expect(state.stack.map((item) => item.id)).toEqual(["spell"]);
        expect(state.players[0].life).toBe(20);
    });
});

describe("Mystical Dispute — pricing probe (CR 601.2f)", () => {
    const priceWith = (
        state: GameState,
        targets?: { type: "spell"; id: string }[]
    ) => {
        const view = makeInstance(mysticalDispute().id, {
            id: "dispute-view",
            controllerId: "p1",
            zone: "hand",
        });
        const cost = normalizeManaCost(mysticalDispute().manaCost ?? {});
        applyCostModifiers(
            cost,
            getCostModifiers(state, view, "spell", undefined, "p1", targets)
        );
        return cost;
    };

    it("a probe with no announced target reduces while a blue spell is on the stack", () => {
        expect(priceWith(disputeState(1))).toEqual({ U: 1 });
    });

    it("a probe with no announced target keeps the full cost on an empty stack", () => {
        const state = disputeState(1);
        state.stack = [];
        expect(priceWith(state)).toEqual({ X: 2, U: 1 });
    });

    it("announced targets decide: red target full, blue target reduced", () => {
        const state = disputeState(1);
        expect(priceWith(state, [{ type: "spell", id: "red-spell" }])).toEqual({
            X: 2,
            U: 1,
        });
        expect(priceWith(state, [{ type: "spell", id: "blue-spell" }])).toEqual(
            { U: 1 }
        );
    });
});
