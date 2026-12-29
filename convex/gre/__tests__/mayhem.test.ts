// Mayhem (CR 702.187): a card its owner discarded this turn may be cast from
// their graveyard for its mayhem cost (702.187b), or, costless, played from
// there (702.187c). Covers the discard memory (`discardedOnTurn`, stamped by
// the one discard choke point), the routes that must NOT stamp, the cast
// through the real commit seams and the `announceCast` mutation, the land
// play, serialization and the wire projection.
import { describe, it, expect } from "vitest";
import {
    discardToGraveyard,
    getPlayer,
    millCards,
    moveCard,
    resolveTopOfStack,
    type GameState,
    type PendingTarget,
} from "../state";
import { getLegalActions } from "../rules";
import { advancePhase } from "../phases";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { compactState, expandState } from "../serialize";
import { applyPlayLandFromAnyZone } from "../playLand";
import {
    graveyardCastMechanism,
    graveyardMechanismKeepsManaCost,
} from "../castCost";
import {
    announceCast,
    castRawManaCost,
    finalizeTargetSelection,
    locateCastSource,
} from "../../game";
import { projectPublicState } from "../../gameProjections";
import {
    getDefinition,
    withTemporaryDefinition,
    withTemporaryDefinitionAsync,
} from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { lightningBolt } from "../../cards/sets/lea/index.cards";

const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** Lightning Bolt ({R}) with "Mayhem {B}": a black pool pays only mayhem. */
const MAYHEM_INSTANT: CardDefinition = {
    ...lightningBolt(),
    id: "test-mayhem-instant",
    mayhem: { B: 1 },
};
/** Grizzly Bears ({1}{G}) with "Mayhem {B}": sorcery timing applies. */
const MAYHEM_CREATURE: CardDefinition = {
    ...grizzlyBears(),
    id: "test-mayhem-creature",
    mayhem: { B: 1 },
};
/** A land with costless "Mayhem" (CR 702.187c). */
const MAYHEM_LAND: CardDefinition = {
    id: "test-mayhem-land",
    name: "Test Mayhem Land",
    rarity: "common",
    types: ["Land"],
    staticAbilities: ["mayhem"],
};
/** A permanent granting a once-per-turn graveyard land play. */
const LAND_PERMISSION: CardDefinition = {
    id: "test-graveyard-land-permission",
    name: "Test Graveyard Land Permission",
    rarity: "rare",
    types: ["Artifact"],
    manaCost: { X: 1 },
    graveyardPlayPermission: { actions: ["play-land"], oncePerTurn: true },
};
/** A madness card with mayhem: the discard goes to exile, not the graveyard. */
const MAYHEM_MADNESS: CardDefinition = {
    ...lightningBolt(),
    id: "test-mayhem-madness",
    mayhem: { B: 1 },
    madness: { R: 1 },
};

function inHand(defId: string, id = "m") {
    return makeInstance(defId, {
        id,
        zone: "hand",
        controllerId: "p1",
        ownerId: "p1",
    });
}

function board(opts: {
    defId: string;
    black?: number;
    extraHand?: number;
    turn?: number;
}): GameState {
    const filler = Array.from({ length: opts.extraHand ?? 0 }, (_, i) =>
        inHand(grizzlyBears().id, `f${i}`)
    );
    return makeState({
        turn: opts.turn ?? 1,
        players: [
            makePlayer("p1", {
                hand: [inHand(opts.defId), ...filler],
                manaPool: { W: 0, U: 0, B: opts.black ?? 1, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function discardIt(state: GameState, id = "m"): void {
    expect(
        discardToGraveyard(state, "p1", id, {
            kind: "effect",
            controllerId: "p1",
        })
    ).toBe(true);
}

const graveyardCard = (state: GameState, id = "m") =>
    getPlayer(state, "p1").graveyard.find((c) => c.id === id);

function canCast(state: GameState, id = "m", casterId = "p1"): boolean {
    const card = graveyardCard(state, id);
    expect(card).toBeDefined();
    return getLegalActions(
        state,
        getPlayer(state, "p1"),
        card!,
        false,
        casterId
    ).includes("cast");
}

describe("Mayhem (CR 702.187)", () => {
    describe("the discard memory (CR 702.187b: discarded this turn)", () => {
        it("a discard into the graveyard stamps the turn", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id, turn: 4 });
                discardIt(state);
                expect(graveyardCard(state)?.discardedOnTurn).toBe(4);
            });
        });

        it("a discard paid as a cost stamps too", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                expect(
                    discardToGraveyard(state, "p1", "m", { kind: "cost" })
                ).toBe(true);
                expect(canCast(state)).toBe(true);
            });
        });

        it("a madness discard goes to exile and stamps nothing", () => {
            withTemporaryDefinition(MAYHEM_MADNESS, () => {
                const state = board({ defId: MAYHEM_MADNESS.id });
                discardIt(state);
                const exiled = getPlayer(state, "p1").exile.find(
                    (c) => c.id === "m"
                );
                expect(exiled).toBeDefined();
                expect(exiled?.discardedOnTurn).toBeUndefined();
            });
        });

        it("a cleanup discard to hand size stamps, and the card is castable in that cleanup step (CR 514.1, 514.3a)", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id, extraHand: 7 });
                expect(state.turn).toBe(1);
                state.phase = "END_STEP";
                advancePhase(state);
                const head = state.pendingChoices![0];
                expect(head.kind).toBe("discard-hand");
                applyPendingChoiceSubmit(state, {
                    playerId: "p1",
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: ["m"],
                });
                // Stamped with the turn of the cleanup step (this test's board
                // has no trigger, so the step ended and the turn moved on).
                expect(graveyardCard(state)?.discardedOnTurn).toBe(1);
            });
        });

        it("CR 514.3a: a player receiving priority in that cleanup step may cast it", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                state.phase = "CLEANUP";
                discardIt(state);
                expect(canCast(state)).toBe(true);
            });
        });
    });

    describe("the cast permission (CR 702.187b)", () => {
        it("discarded this turn: castable for the mayhem cost, under the mayhem mechanism", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                const card = graveyardCard(state)!;
                expect(canCast(state)).toBe(true);
                expect(
                    graveyardCastMechanism(
                        state,
                        getPlayer(state, "p1"),
                        card,
                        "p1"
                    )
                ).toBe("mayhem");
                expect(castRawManaCost(state, card, "graveyard")).toEqual({
                    B: 1,
                });
                expect(
                    locateCastSource(state, getPlayer(state, "p1"), "m")
                ).toMatchObject({ zone: "graveyard" });
            });
        });

        it("not castable on the next turn", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                state.turn += 1;
                expect(canCast(state)).toBe(false);
                expect(
                    locateCastSource(state, getPlayer(state, "p1"), "m").card
                ).toBeUndefined();
            });
        });

        it("not castable when milled into the graveyard", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            library: [
                                makeInstance(MAYHEM_INSTANT.id, {
                                    id: "m",
                                    zone: "library",
                                    controllerId: "p1",
                                    ownerId: "p1",
                                }),
                            ],
                            manaPool: { W: 0, U: 0, B: 1, R: 0, G: 0, C: 0 },
                        }),
                        makePlayer("p2"),
                    ],
                    activePlayerId: "p1",
                    priorityPlayerId: "p1",
                });
                expect(millCards(state, "p1", 1)).toEqual(["m"]);
                expect(canCast(state)).toBe(false);
            });
        });

        it("not castable after it left the graveyard and came back the same turn (CR 400.7)", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                const p1 = getPlayer(state, "p1");
                moveCard(p1, "m", "graveyard", "hand", state);
                expect(
                    p1.hand.find((c) => c.id === "m")?.discardedOnTurn
                ).toBeUndefined();
                moveCard(p1, "m", "hand", "graveyard");
                expect(canCast(state)).toBe(false);
            });
        });

        it("cast for mayhem, it resolves into the graveyard and is not castable again", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                const pt: PendingTarget = {
                    playerId: "p1",
                    cardInstanceId: "m",
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                };
                finalizeTargetSelection(state, pt, "p1");
                const item = state.stack.find((s) => s.id === "m");
                expect(item).toBeDefined();
                expect(item?.exileOnResolve).toBeUndefined();
                expect(item?.exileAnyTimeLeavesStack).toBeUndefined();
                // The mayhem cost {B} was paid, not the printed {R}.
                expect(getPlayer(state, "p1").manaPool.B).toBe(0);
                resolveTopOfStack(state);
                expect(getPlayer(state, "p2").life).toBe(17);
                expect(graveyardCard(state)).toBeDefined();
                expect(graveyardCard(state)?.discardedOnTurn).toBeUndefined();
                expect(canCast(state)).toBe(false);
            });
        });

        it("only the owner can use it: an opponent gets no cast and no affordance", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                state.priorityPlayerId = "p2";
                expect(canCast(state, "m", "p2")).toBe(false);
                expect(
                    graveyardCastMechanism(
                        state,
                        getPlayer(state, "p1"),
                        graveyardCard(state)!,
                        "p2"
                    )
                ).toBeUndefined();
                const projected = projectPublicState(state, 1, "p2");
                const slim = projected.players[0].graveyard.find(
                    (c) => c.id === "m"
                );
                expect(slim?.castKind).toBeUndefined();
            });
        });

        it("timing rules still apply: a creature is cast at sorcery speed only", () => {
            withTemporaryDefinition(MAYHEM_CREATURE, () => {
                const state = board({ defId: MAYHEM_CREATURE.id });
                discardIt(state);
                expect(canCast(state)).toBe(true);
                state.phase = "DECLARE_ATTACKERS";
                expect(canCast(state)).toBe(false);
            });
        });

        it("CR 118.9a: mayhem [cost] is an alternative cost; costless mayhem keeps the mana cost", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () =>
                withTemporaryDefinition(MAYHEM_LAND, () => {
                    const costed = makeInstance(MAYHEM_INSTANT.id);
                    const costless = makeInstance(MAYHEM_LAND.id);
                    expect(
                        graveyardMechanismKeepsManaCost("mayhem", costed)
                    ).toBe(false);
                    expect(
                        graveyardMechanismKeepsManaCost("mayhem", costless)
                    ).toBe(true);
                })
            );
        });

        it("full path: the announceCast mutation casts the discarded creature for {B}", async () => {
            type Args = {
                gameId: Id<"games">;
                playerId: string;
                cardInstanceId: string;
            };
            await withTemporaryDefinitionAsync(MAYHEM_CREATURE, async () => {
                const state = board({ defId: MAYHEM_CREATURE.id });
                discardIt(state);
                const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
                await runMutation<Args, void>(
                    announceCast as unknown as Handler<Args, void>,
                    harness.ctx,
                    {
                        gameId: "game-1" as Id<"games">,
                        playerId: "p1",
                        cardInstanceId: "m",
                    }
                );
                const after = harness.state();
                expect(after.stack.map((s) => s.id)).toEqual(["m"]);
                expect(getPlayer(after, "p1").manaPool.B).toBe(0);
                expect(getPlayer(after, "p1").graveyard).toHaveLength(0);
            });
        });
    });

    describe("costless mayhem plays a land (CR 702.187c)", () => {
        function landBoard(): GameState {
            const state = board({ defId: MAYHEM_LAND.id });
            discardIt(state);
            return state;
        }
        const canPlay = (state: GameState) =>
            getLegalActions(
                state,
                getPlayer(state, "p1"),
                graveyardCard(state)!
            ).includes("play");

        it("a discarded mayhem land is played from the graveyard as the land play", () => {
            withTemporaryDefinition(MAYHEM_LAND, () => {
                const state = landBoard();
                expect(canPlay(state)).toBe(true);
                expect(canCast(state)).toBe(false);
                const p1 = getPlayer(state, "p1");
                expect(applyPlayLandFromAnyZone(state, p1, "m")).not.toBeNull();
                expect(p1.battlefield.some((c) => c.id === "m")).toBe(true);
                expect(p1.landsPlayedThisTurn).toBe(1);
            });
        });

        it("the land's own mayhem spends no once-per-turn graveyard land permission", () => {
            withTemporaryDefinition(MAYHEM_LAND, () =>
                withTemporaryDefinition(LAND_PERMISSION, () => {
                    const state = landBoard();
                    const p1 = getPlayer(state, "p1");
                    p1.battlefield.push(
                        makeInstance(LAND_PERMISSION.id, {
                            id: "perm",
                            zone: "battlefield",
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    );
                    expect(
                        applyPlayLandFromAnyZone(state, p1, "m")
                    ).not.toBeNull();
                    expect(
                        state.graveyardPlayPermissionUsesThisTurn ?? []
                    ).toEqual([]);
                })
            );
        });

        it("not when the land drop is spent, nor at instant speed, nor next turn", () => {
            withTemporaryDefinition(MAYHEM_LAND, () => {
                const spent = landBoard();
                getPlayer(spent, "p1").landsPlayedThisTurn = 1;
                expect(canPlay(spent)).toBe(false);

                const combat = landBoard();
                combat.phase = "DECLARE_ATTACKERS";
                expect(canPlay(combat)).toBe(false);

                const later = landBoard();
                later.turn += 1;
                expect(canPlay(later)).toBe(false);
            });
        });

        it("the projection offers the graveyard Play affordance", () => {
            withTemporaryDefinition(MAYHEM_LAND, () => {
                const projected = projectPublicState(landBoard(), 1, "p1");
                const slim = projected.players[0].graveyard.find(
                    (c) => c.id === "m"
                );
                expect(slim?.legalActions).toContain("play");
                expect(slim?.castKind).toBeUndefined();
            });
        });
    });

    describe("serialization and the wire", () => {
        it("discardedOnTurn survives compact/expand", () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id, turn: 3 });
                discardIt(state);
                const round = expandState(compactState(state));
                expect(graveyardCard(round)?.discardedOnTurn).toBe(3);
                expect(canCast(round)).toBe(true);
            });
        });

        it('projectPublicState tags the owner\'s card castKind "mayhem" with the cast', () => {
            withTemporaryDefinition(MAYHEM_INSTANT, () => {
                const state = board({ defId: MAYHEM_INSTANT.id });
                discardIt(state);
                const projected = projectPublicState(state, 1, "p1");
                const slim = projected.players[0].graveyard.find(
                    (c) => c.id === "m"
                );
                expect(slim?.castKind).toBe("mayhem");
                expect(slim?.legalActions).toContain("cast");
            });
        });
    });
});
