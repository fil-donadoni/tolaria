// CR 602.2b — a targeted ability with no legal target can't be activated, so
// the hand and graveyard listings do not offer it, as the battlefield menu does
// not (issue #15678). Boards go through the real projection and the real view
// reducer.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { getCardByName } from "@convex/cards";
import { withTemporaryDefinition } from "@convex/cards/registry";
import {
    boseijuWhoEndures,
    otawaraSoaringCity,
} from "@convex/cards/sets/neo/colorless.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardInstance, Player } from "~/types/game";
import {
    buildTriggerStateView,
    getExileStackAbilities,
    getGraveyardStackAbilities,
    getHandStackAbilities,
    getStackAbilities,
} from "~/lib/card-utils";

/** The ids offered on `cardId` in hand, with lands enough to pay for them and
 *  `theirs` on the opponent's battlefield. */
function offered(cardId: string, land: string, theirs: string[]): string[] {
    const on = (name: string, id: string, controllerId: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId,
            ownerId: controllerId,
        });
    const state = makeState({
        players: [
            makePlayer("me", {
                hand: [
                    makeInstance(cardId, {
                        id: "channeler",
                        controllerId: "me",
                        ownerId: "me",
                        zone: "hand",
                    }),
                ],
                battlefield: [0, 1, 2, 3].map((i) => on(land, `l${i}`, "me")),
            }),
            makePlayer("them", {
                battlefield: theirs.map((n, i) => on(n, `t${i}`, "them")),
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "me",
        priorityPlayerId: "me",
    });
    const wire = projectPublicState(state, 1, "me") as unknown as {
        players: Player[];
    };
    const card = wire.players[0].hand[0] as unknown as CardInstance;
    return getHandStackAbilities(
        card,
        "PRECOMBAT_MAIN",
        buildTriggerStateView(wire.players, "me")
    ).map((a) => a.id);
}

describe("a channel ability in hand is offered only with a target (CR 602.2b)", () => {
    it("Otawara: nothing but lands on the battlefield, not offered", () => {
        expect(offered(otawaraSoaringCity().id, "Island", ["Island"])).toEqual(
            []
        );
    });

    it("Otawara: a creature on the battlefield, offered", () => {
        expect(
            offered(otawaraSoaringCity().id, "Island", ["Grizzly Bears"])
        ).toEqual(["otawara-channel"]);
    });

    it("Boseiju: the opponent has only basic lands, not offered", () => {
        expect(offered(boseijuWhoEndures().id, "Forest", ["Island"])).toEqual(
            []
        );
    });

    it("Boseiju: the opponent has a nonbasic land, offered", () => {
        expect(
            offered(boseijuWhoEndures().id, "Forest", ["Polluted Delta"])
        ).toEqual(["boseiju-channel"]);
    });
});

describe("a graveyard ability is offered only with a target (CR 602.2b)", () => {
    // No printed card targets a permanent from the graveyard yet.
    const recurring = {
        ...getCardByName("Grizzly Bears"),
        id: "graveyard-targeter",
        activatedAbilities: [
            {
                id: "destroy",
                oracleText: "{0}: Destroy target artifact.",
                cost: {},
                useStack: true,
                activateFromGraveyard: true,
                targetRequirement: { type: "Artifact" as const, count: 1 },
                effects: [{ op: "destroy" as const, target: { target: 0 } }],
            },
        ],
    };

    const offeredFromGraveyard = (theirs: string[]) =>
        withTemporaryDefinition(recurring, () => {
            const state = makeState({
                players: [
                    makePlayer("me", {
                        graveyard: [
                            makeInstance(recurring.id, {
                                id: "source",
                                controllerId: "me",
                                zone: "graveyard",
                            }),
                        ],
                    }),
                    makePlayer("them", {
                        battlefield: theirs.map((n, i) =>
                            makeInstance(getCardByName(n).id, {
                                id: `t${i}`,
                                controllerId: "them",
                            })
                        ),
                    }),
                ],
                phase: "PRECOMBAT_MAIN",
                activePlayerId: "me",
                priorityPlayerId: "me",
            });
            const wire = projectPublicState(state, 1, "me") as unknown as {
                players: Player[];
            };
            return getGraveyardStackAbilities(
                wire.players[0].graveyard[0],
                "PRECOMBAT_MAIN",
                buildTriggerStateView(wire.players, "me")
            ).map((a) => a.id);
        });

    it("only a creature on the battlefield, not offered", () => {
        expect(offeredFromGraveyard(["Grizzly Bears"])).toEqual([]);
    });

    it("an artifact on the battlefield, offered", () => {
        expect(offeredFromGraveyard(["Black Lotus"])).toEqual(["destroy"]);
    });
});

describe("an exile ability is offered only with a target (CR 602.2b)", () => {
    // No printed card grants an exiled card a targeted ability yet.
    const granter = {
        ...getCardByName("Grizzly Bears"),
        id: "exile-granter",
        activatedAbilities: [
            {
                id: "destroy",
                oracleText: "{0}: Destroy target artifact.",
                cost: {},
                useStack: true,
                activateFromExile: true,
                targetRequirement: { type: "Artifact" as const, count: 1 },
                effects: [{ op: "destroy" as const, target: { target: 0 } }],
            },
        ],
    };

    const offeredFromExile = (theirs: string[]) =>
        withTemporaryDefinition(granter, () => {
            const state = makeState({
                players: [
                    makePlayer("me", {
                        exile: [
                            makeInstance(getCardByName("Grizzly Bears").id, {
                                id: "source",
                                controllerId: "me",
                                zone: "exile",
                                grantedActivatedAbilities: [
                                    {
                                        sourceCardId: granter.id,
                                        abilityId: "destroy",
                                        origin: "card-abilities",
                                        seq: 1,
                                    },
                                ],
                            }),
                        ],
                    }),
                    makePlayer("them", {
                        battlefield: theirs.map((n, i) =>
                            makeInstance(getCardByName(n).id, {
                                id: `t${i}`,
                                controllerId: "them",
                            })
                        ),
                    }),
                ],
                phase: "PRECOMBAT_MAIN",
                activePlayerId: "me",
                priorityPlayerId: "me",
            });
            const wire = projectPublicState(state, 1, "me") as unknown as {
                players: Player[];
            };
            return getExileStackAbilities(
                wire.players[0].exile[0],
                "PRECOMBAT_MAIN",
                buildTriggerStateView(wire.players, "me"),
                []
            ).map((a) => a.id);
        });

    it("only a creature on the battlefield, not offered", () => {
        expect(offeredFromExile(["Grizzly Bears"])).toEqual([]);
    });

    it("an artifact on the battlefield, offered", () => {
        expect(offeredFromExile(["Black Lotus"])).toEqual(["destroy"]);
    });
});

describe("an excluded supertype is read live (CR 205.4a)", () => {
    /** Hallowed Ground ("Return target nonsnow land you control") beside one
     *  snow land, which Melting ("All lands are no longer
     *  snow.") may have made nonsnow. */
    const offeredBeside = (melted: boolean) => {
        const state = makeState({
            players: [
                makePlayer("me", {
                    battlefield: [
                        makeInstance(getCardByName("Hallowed Ground").id, {
                            id: "ground",
                            controllerId: "me",
                        }),
                        makeInstance(getCardByName("Snow-Covered Plains").id, {
                            id: "land",
                            controllerId: "me",
                        }),
                    ],
                    manaPool: { W: 2, U: 0, B: 0, R: 0, G: 0, C: 0 },
                }),
                makePlayer("them", {
                    battlefield: melted
                        ? [
                              makeInstance(getCardByName("Melting").id, {
                                  id: "melting",
                                  controllerId: "them",
                              }),
                          ]
                        : [],
                }),
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "me",
            priorityPlayerId: "me",
        });
        const wire = projectPublicState(state, 1, "me") as unknown as {
            players: Player[];
        };
        return getStackAbilities(
            wire.players[0].battlefield[0],
            "PRECOMBAT_MAIN",
            true,
            buildTriggerStateView(wire.players, "me")
        ).map((a) => a.id);
    };

    it("a snow land is no target for it", () => {
        expect(offeredBeside(false)).toEqual([]);
    });

    it("a snow land made nonsnow is one", () => {
        expect(offeredBeside(true)).toEqual(["hallowed-ground-bounce"]);
    });
});
