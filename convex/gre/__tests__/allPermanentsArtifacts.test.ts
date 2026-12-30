// CR 205.1b / 613.1d / 613.7 — "All permanents are artifacts in addition to
// their other types" (Mycosynth Lattice, issue #14430), driven from the
// COMPILED definition: the layer-4 `type-add` reaches lands, keeps every type
// a permanent already has, and sits beside an animation effect in the same
// layer whichever timestamp is earlier — both add, neither replaces.

import { describe, expect, it } from "vitest";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { getDefinition, withTemporaryDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { projectPublicState } from "../../gameProjections";
import { syncLayers2to5 } from "../layers2to5";
import type { CardInstanceState } from "../state";

const LATTICE_ID = "test-14430-all-permanents-artifacts";
const ANIMATOR_ID = "test-14430-land-animator";

const forest = () => getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");

/** Mycosynth Lattice's type line, compiled from its Oracle line. */
function compiledLattice(): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            name: "Mycosynth Lattice",
            manaCost: "{6}",
            typeLine: "Artifact",
            power: undefined,
            toughness: undefined,
            oracleText:
                "All permanents are artifacts in addition to their other types.",
        })
    );
    if (outcome.state !== "ready") throw new Error(outcome.state);
    return {
        ...expandCompiledStatics(
            outcome.definition as unknown as CardDefinition
        ),
        id: LATTICE_ID,
        rarity: "rare",
    };
}

/** "Forests are 1/1 creatures that are still lands" — an animation effect,
 *  another layer-4 type ADD (CR 205.1b). */
const animator: CardDefinition = {
    ...forest(),
    id: ANIMATOR_ID,
    name: "Land Animator",
    types: ["Enchantment"],
    subtypes: [],
    supertypes: [],
    manaCost: { G: 1 },
    staticEffects: [
        {
            kind: "type-add",
            applies: (target) => target.id === "forest",
            types: ["Creature"],
        },
    ],
};

function run(latticeSeq: number, animatorSeq: number) {
    const forestCard = makeInstance(forest().id, {
        id: "forest",
        controllerId: "p2",
        ownerId: "p2",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(LATTICE_ID, {
                        id: "lattice",
                        controllerId: "p1",
                        ownerId: "p1",
                        staticSeq: latticeSeq,
                    }),
                    makeInstance(ANIMATOR_ID, {
                        id: "animator",
                        controllerId: "p1",
                        ownerId: "p1",
                        staticSeq: animatorSeq,
                    }),
                ],
            }),
            makePlayer("p2", { battlefield: [forestCard] }),
        ],
    });
    syncLayers2to5(state);
    return { state, forest: forestCard };
}

const typesOf = (card: CardInstanceState) => [...(card.types ?? [])].sort();

describe("all permanents are artifacts (CR 205.1b / 613.1d)", () => {
    it("a land becomes an artifact land, its land type kept; an animated land is an artifact creature land in either timestamp order (CR 613.7)", () => {
        withTemporaryDefinition(compiledLattice(), () =>
            withTemporaryDefinition(animator, () => {
                for (const [lattice, animation] of [
                    [10, 20],
                    [20, 10],
                ]) {
                    const { state, forest: land } = run(lattice, animation);
                    expect(typesOf(land)).toEqual([
                        "Artifact",
                        "Creature",
                        "Land",
                    ]);
                    expect(land.subtypes).toContain("Forest");
                    // Wire: the client reads the same type line.
                    const projected = projectPublicState(state, 1, "p2");
                    expect(
                        [...(projected.players[1].battlefield[0].types ?? [])]
                            .slice()
                            .sort()
                    ).toEqual(["Artifact", "Creature", "Land"]);
                }
            })
        );
    });

    it("the type goes when the source leaves (CR 611.3b)", () => {
        withTemporaryDefinition(compiledLattice(), () =>
            withTemporaryDefinition(animator, () => {
                const { state, forest: land } = run(10, 20);
                state.players[0].battlefield =
                    state.players[0].battlefield.filter(
                        (card) => card.id !== "lattice"
                    );
                syncLayers2to5(state);
                expect(typesOf(land)).toEqual(["Creature", "Land"]);
            })
        );
    });
});
