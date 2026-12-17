// CR 702.195b — an "as long as you have an enduring story" static, read on the
// CLIENT: GRE grant → `projectPublicState` → the board's `effectivePower`
// (`toLayerState`). A layer view that dropped `Player.enduringStory` would draw
// the permanent without the buff the server applies.
import { describe, it, expect } from "vitest";
import { effectivePower } from "../effective-stats";
import type { CardInstance, Player } from "~/types/game";
import type { CardDefinition, CardType } from "@convex/cards/types";
import type { CardInstanceState } from "@convex/gre/state";
import { withTemporaryDefinition } from "@convex/cards/registry";
import { checkStateBasedActions } from "@convex/gre/sba";
import { beginApplyingStaticEffects } from "@convex/gre/state";
import { projectPublicState } from "@convex/gameProjections";
import { makePlayer, makeState } from "@convex/cards/__tests__/setup.helper";

const STORIED_ID = "test-storied-client-702-195";
const STORIED_DEF = {
    id: STORIED_ID,
    name: "Test Storied Client Legend",
    types: ["Creature"] as CardType[],
    subtypes: ["Dwarf"],
    supertypes: ["Legendary"],
    manaCost: { W: 1 },
    power: 2,
    toughness: 2,
    staticAbilities: ["storied"],
    compiledStaticEffects: [
        {
            kind: "pt-buff",
            appliesTo: "self",
            power: 1,
            toughness: 0,
            condition: { kind: "you-have-an-enduring-story" },
        },
    ],
} as unknown as CardDefinition;

function onBattlefield(
    id: string,
    cardId: string,
    types: CardType[],
    staticAbilities: string[] = []
): CardInstanceState {
    return {
        id,
        card: { id: cardId },
        types,
        subtypes: [],
        power: 2,
        toughness: 2,
        staticAbilities,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
    };
}

describe("enduring story on the client board (CR 702.195b)", () => {
    it("the projected designation turns the conditioned buff on in effectivePower", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const legend = onBattlefield(
                "legend",
                STORIED_ID,
                ["Creature"] as CardType[],
                ["storied"]
            );
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            legend,
                            onBattlefield("a1", "def-a1", [
                                "Artifact",
                            ] as CardType[]),
                            onBattlefield("a2", "def-a2", [
                                "Artifact",
                            ] as CardType[]),
                        ],
                    }),
                    makePlayer("p2"),
                ],
            });
            for (const card of state.players[0].battlefield)
                beginApplyingStaticEffects(state, card);
            checkStateBasedActions(state);

            const projected = projectPublicState(state, 1, "p2");
            const players = projected.players as unknown as Player[];
            const slim = players[0].battlefield.find(
                (c) => c.id === "legend"
            ) as CardInstance;
            expect(
                effectivePower(
                    players,
                    slim,
                    projected.emblems,
                    projected.continuousEffects,
                    undefined
                )
            ).toBe(3);
        });
    });
});
