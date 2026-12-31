// Castability gate vs. the cast announcement: every announced target group
// (CR 601.2c) must be fillable before `getLegalActions` offers `cast`, through
// the SAME predicate `announceCast` runs (`firstUnfillableCastGroup`).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { getLegalActions, targetingSourceFromCard } from "../rules";
import { modeHasLegalTargets } from "../modeAnnouncement";
import { firstUnfillableCastGroup } from "../kicker";

const BEARS = getCardByName("Grizzly Bears").id;

const base: Pick<CardDefinition, "rarity" | "manaCost" | "types"> = {
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Instant"],
};

function castable(
    def: CardDefinition,
    creatures: number,
    ownCreatures = 0
): boolean {
    const spell = makeInstance(def.id, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [spell],
                battlefield: Array.from({ length: ownCreatures }, (_, i) =>
                    makeInstance(BEARS, { id: `own-${i}`, controllerId: "p1" })
                ),
            }),
            makePlayer("p2", {
                battlefield: Array.from({ length: creatures }, (_, i) =>
                    makeInstance(BEARS, { id: `bear-${i}`, controllerId: "p2" })
                ),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    state.players[0].manaPool.R = 5;
    return getLegalActions(state, state.players[0], spell).includes("cast");
}

describe("cast gate reads every announced group (CR 601.2c)", () => {
    it("is not offered when an additional group has no legal candidate", () => {
        const def: CardDefinition = {
            ...base,
            id: "cast-gate-test:empty-later-group",
            name: "Gate Empty Later Group",
            targetRequirement: { type: "Creature", count: 1 },
            additionalTargetRequirements: [{ type: "Planeswalker", count: 1 }],
            effects: [],
        };
        withTemporaryDefinition(def, () => {
            expect(castable(def, 2)).toBe(false);
        });
    });

    it("'another target' (CR 115.3) needs distinct candidates: 1 creature no, 2 yes", () => {
        const def: CardDefinition = {
            ...base,
            id: "cast-gate-test:another-target",
            name: "Gate Another Target",
            targetRequirement: { type: "Creature", count: 1 },
            additionalTargetRequirements: [
                { type: "Creature", count: 1, excludePriorTargets: true },
            ],
            effects: [],
        };
        withTemporaryDefinition(def, () => {
            expect(castable(def, 1)).toBe(false);
            expect(castable(def, 2)).toBe(true);
        });
    });

    it("single-choice modal: castable only once some mode fills all its groups (CR 700.2a)", () => {
        const def: CardDefinition = {
            ...base,
            id: "cast-gate-test:modal",
            name: "Gate Modal",
            modes: [
                {
                    id: "needs-walker",
                    label: "Walker",
                    oracleText: "x",
                    targetRequirement: { type: "Creature", count: 1 },
                    additionalTargetRequirements: [
                        { type: "Planeswalker", count: 1 },
                    ],
                    effects: [],
                },
                {
                    id: "two-creatures",
                    label: "Two",
                    oracleText: "y",
                    targetRequirement: { type: "Creature", count: 1 },
                    additionalTargetRequirements: [
                        {
                            type: "Creature",
                            count: 1,
                            excludePriorTargets: true,
                        },
                    ],
                    effects: [],
                },
            ],
        };
        withTemporaryDefinition(def, () => {
            expect(castable(def, 1)).toBe(false);
            expect(castable(def, 2)).toBe(true);
        });
    });

    it("multi-choice modal: castable only when enough modes have legal targets (CR 700.2a)", () => {
        const modes: CardDefinition["modes"] = [
            {
                id: "walker",
                label: "Walker",
                oracleText: "x",
                targetRequirement: { type: "Planeswalker", count: 1 },
                effects: [],
            },
            {
                id: "creature",
                label: "Creature",
                oracleText: "y",
                targetRequirement: { type: "Creature", count: 1 },
                effects: [],
            },
        ];
        const oneOrBoth: CardDefinition = {
            ...base,
            id: "cast-gate-test:one-or-both",
            name: "Gate One Or Both",
            modes,
            modeSelection: { min: 1, max: 2 },
        };
        const chooseTwo: CardDefinition = {
            ...base,
            id: "cast-gate-test:choose-two",
            name: "Gate Choose Two",
            modes,
            modeSelection: { min: 2, max: 2 },
        };
        withTemporaryDefinition(oneOrBoth, () => {
            expect(castable(oneOrBoth, 0)).toBe(false);
            expect(castable(oneOrBoth, 1)).toBe(true);
        });
        withTemporaryDefinition(chooseTwo, () => {
            expect(castable(chooseTwo, 0)).toBe(false);
        });
    });

    it("a kicker-gated group stays out of an unkicked cast (CR 702.33g)", () => {
        const def: CardDefinition = {
            ...base,
            id: "cast-gate-test:kicker-gated",
            name: "Gate Kicker Gated",
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {1}",
                    mana: { generic: 1 },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
            additionalTargetRequirements: [
                {
                    type: "Planeswalker",
                    count: 1,
                    announcedOnlyIfKicked: true,
                },
            ],
            effects: [],
        };
        withTemporaryDefinition(def, () => {
            expect(castable(def, 1)).toBe(true);
        });
    });

    it("a pair bound by its controllers is measured by how many fit together", () => {
        const pair = (
            relation: "sameController" | "differentControllers"
        ): CardDefinition => ({
            ...base,
            id: `cast-gate-test:${relation}`,
            name: `Gate ${relation}`,
            targetRequirement: { type: "Creature", count: 2, [relation]: true },
            effects: [],
        });
        const apart = pair("differentControllers");
        withTemporaryDefinition(apart, () => {
            expect(castable(apart, 2, 0)).toBe(false);
            expect(castable(apart, 0, 2)).toBe(false);
            expect(castable(apart, 1, 1)).toBe(true);
        });
        const together = pair("sameController");
        withTemporaryDefinition(together, () => {
            expect(castable(together, 1, 1)).toBe(false);
            expect(castable(together, 2, 0)).toBe(true);
        });
    });

    it("a mode whose pair no board can fill is not choosable (CR 700.2a)", () => {
        const choosable = (controllers: [string, string]) => {
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2")],
            });
            controllers.forEach((controllerId, at) =>
                state.players
                    .find((p) => p.id === controllerId)!
                    .battlefield.push(
                        makeInstance(BEARS, { id: `b${at}`, controllerId })
                    )
            );
            return modeHasLegalTargets(
                state,
                {
                    id: "pair",
                    targetRequirement: {
                        type: "Creature",
                        count: 2,
                        differentControllers: true,
                    },
                },
                targetingSourceFromCard(
                    makeInstance(BEARS, { id: "source", controllerId: "p1" }),
                    false
                ),
                "p1",
                undefined
            );
        };
        expect(choosable(["p2", "p2"])).toBe(false);
        expect(choosable(["p1", "p2"])).toBe(true);
    });

    it("the shared predicate reports the first short group", () => {
        const one = [{ id: "a" }];
        const groups = [
            { type: "Creature", count: 1 },
            { type: "Creature", count: 1, excludePriorTargets: true },
        ] as const;
        expect(
            firstUnfillableCastGroup(
                makeState(),
                groups,
                () => one,
                () => 1
            )
        ).toEqual({ group: 1, kind: "short" });
    });
});
