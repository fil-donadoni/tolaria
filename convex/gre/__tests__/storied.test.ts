// Storied and the enduring story designation (CR 702.195).
//   702.195a — a static ability: "any time" its controller controls three or
//              more artifacts, Sagas and/or legendary permanents, they have an
//              enduring story for the rest of the game.
//   702.195b — the designation: a marker other rules read, held by any number
//              of players at once.
//   702.195c — after a player gets it, continuous effects are reapplied before
//              trigger conditions are checked.
// Plus the card-data reads (the `you-have-an-enduring-story` compiled static
// condition, the `hasEnduringStory` Effect Script predicate), persistence and
// the wire.
import { describe, it, expect } from "vitest";
import type { CardInstanceState, GameState } from "../state";
import type { CardDefinition, CardType, TokenSpec } from "../../cards/types";
import {
    beginApplyingStaticEffects,
    buildSpellContext,
    createTokenPermanents,
} from "../state";
import { checkStateBasedActions } from "../sba";
import { getEffectivePower } from "../layers";
import {
    ENDURING_STORY_THRESHOLD,
    countsTowardStoried,
    grantEnduringStory,
    hasEnduringStory,
} from "../enduringStory";
import { compactState, expandState } from "../serialize";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition, withTemporaryDefinition } from "../../cards";
import { projectPublicState } from "../../gameProjections";
import { runEffectScript } from "../effects/interpreter";
import { validateEffectScript } from "../effects/validate";

/** A legendary 2/2 with Storied whose two compiled statics read the
 *  designation: "As long as you have an enduring story, this creature gets
 *  +1/+0 and has vigilance." */
const STORIED_ID = "test-storied-legend-702-195";
const STORIED_DEF = {
    id: STORIED_ID,
    name: "Test Storied Legend",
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
        {
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: "vigilance",
            condition: { kind: "you-have-an-enduring-story" },
        },
    ],
} as unknown as CardDefinition;

/** A battlefield permanent with the given characteristics. */
function permanent(
    id: string,
    controllerId: string,
    shape: {
        types?: CardType[];
        subtypes?: string[];
        staticAbilities?: string[];
        cardId?: string;
    } = {}
): CardInstanceState {
    return {
        id,
        card: { id: shape.cardId ?? `def-${id}` },
        types: shape.types ?? (["Creature"] as CardType[]),
        subtypes: shape.subtypes ?? [],
        power: 1,
        toughness: 1,
        staticAbilities: shape.staticAbilities ?? [],
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        isTapped: false,
    };
}

const artifact = (id: string, controllerId = "p1") =>
    permanent(id, controllerId, { types: ["Artifact"] as CardType[] });

/** The Storied legend itself, its statics stamped (CR 613.7a) as at entry. */
function storiedLegend(controllerId = "p1"): CardInstanceState {
    return {
        ...permanent("storied", controllerId, {
            cardId: STORIED_ID,
            types: ["Creature"] as CardType[],
            subtypes: ["Dwarf"],
            staticAbilities: ["storied"],
        }),
        power: 2,
        toughness: 2,
    };
}

/** A two-player board; each permanent's statics are stamped as at entry
 *  unless `stamp` is false (a board that bypassed every entry site). */
function boardState(
    p1: CardInstanceState[],
    p2: CardInstanceState[] = [],
    stamp = true
) {
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });
    if (stamp)
        for (const card of [...p1, ...p2])
            beginApplyingStaticEffects(state, card);
    return state;
}

const TREASURE: TokenSpec = {
    name: "Treasure",
    types: ["Artifact"] as CardType[],
    subtypes: ["Treasure"],
    colors: [],
};

describe("Storied — which permanents count (CR 702.195a)", () => {
    it("counts artifacts, Sagas and legendary permanents, each once", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            expect(countsTowardStoried(artifact("a"))).toBe(true);
            expect(
                countsTowardStoried(
                    permanent("s", "p1", {
                        types: ["Enchantment"] as CardType[],
                        subtypes: ["Saga"],
                    })
                )
            ).toBe(true);
            // Legendary through the printed supertype of its definition.
            expect(countsTowardStoried(storiedLegend())).toBe(true);
            expect(countsTowardStoried(permanent("bear", "p1"))).toBe(false);
        });
    });

    it("reads a layer-4 Legendary grant on a nonlegendary permanent", () => {
        const bear = permanent("bear", "p1");
        bear.grantedSupertypes = [{ supertype: "Legendary", sourceId: "x" }];
        expect(countsTowardStoried(bear)).toBe(true);
    });
});

describe("Storied — the enduring story is granted (CR 702.195a)", () => {
    it("grants at three qualifying permanents through the SBA backstop, the Storied one included", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState(
                [storiedLegend(), artifact("a1"), artifact("a2")],
                [],
                false
            );
            expect(ENDURING_STORY_THRESHOLD).toBe(3);
            expect(hasEnduringStory(state, "p1")).toBe(false);
            checkStateBasedActions(state);
            expect(hasEnduringStory(state, "p1")).toBe(true);
            expect(hasEnduringStory(state, "p2")).toBe(false);
        });
    });

    it("does not grant at two qualifying permanents, nor for nonqualifying ones", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState([
                storiedLegend(),
                artifact("a1"),
                permanent("bear-1", "p1"),
                permanent("bear-2", "p1"),
            ]);
            checkStateBasedActions(state);
            expect(hasEnduringStory(state, "p1")).toBe(false);
        });
    });

    it("does not grant without a Storied permanent", () => {
        const state = boardState([
            artifact("a1"),
            artifact("a2"),
            artifact("a3"),
        ]);
        checkStateBasedActions(state);
        expect(hasEnduringStory(state, "p1")).toBe(false);
    });

    it("counts the permanents the Storied permanent's CONTROLLER controls", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            // p2's three artifacts do not count for p1's Storied legend.
            const state = boardState(
                [storiedLegend()],
                [
                    artifact("b1", "p2"),
                    artifact("b2", "p2"),
                    artifact("b3", "p2"),
                ]
            );
            checkStateBasedActions(state);
            expect(hasEnduringStory(state, "p1")).toBe(false);
            expect(hasEnduringStory(state, "p2")).toBe(false);
        });
    });

    it("a token entering as the third grants it with no SBA sweep", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState([storiedLegend(), artifact("a1")]);
            createTokenPermanents(state, { ...TREASURE }, "p1");
            expect(hasEnduringStory(state, "p1")).toBe(true);
        });
    });

    it("a static that starts applying and makes the third artifact grants it at once", () => {
        const ANTHEM_ID = "test-creatures-are-artifacts-702-195";
        const ANTHEM_DEF = {
            id: ANTHEM_ID,
            name: "Test Creatures Are Artifacts",
            types: ["Enchantment"] as CardType[],
            subtypes: [],
            manaCost: { U: 1 },
            staticAbilities: [],
            compiledStaticEffects: [
                {
                    kind: "type-add",
                    types: ["Artifact"],
                    filter: { types: ["Creature"] },
                },
            ],
        } as unknown as CardDefinition;
        withTemporaryDefinition(STORIED_DEF, () =>
            withTemporaryDefinition(ANTHEM_DEF, () => {
                // The legend counts (legendary); the two bears do not yet.
                const state = boardState([
                    storiedLegend(),
                    permanent("bear-1", "p1"),
                    permanent("bear-2", "p1"),
                ]);
                expect(hasEnduringStory(state, "p1")).toBe(false);
                const anthem = permanent("anthem", "p1", {
                    cardId: ANTHEM_ID,
                    types: ["Enchantment"] as CardType[],
                });
                state.players[0].battlefield.push(anthem);
                beginApplyingStaticEffects(state, anthem);
                // No SBA sweep: the bears became artifacts as the static
                // started applying, and the count was read right then.
                expect(state.players[0].battlefield[1].types).toContain(
                    "Artifact"
                );
                expect(hasEnduringStory(state, "p1")).toBe(true);
            })
        );
    });

    it("lasts for the rest of the game once given", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState([
                storiedLegend(),
                artifact("a1"),
                artifact("a2"),
            ]);
            checkStateBasedActions(state);
            state.players[0].battlefield = [];
            checkStateBasedActions(state);
            expect(hasEnduringStory(state, "p1")).toBe(true);
        });
    });
});

describe("Enduring story — the designation (CR 702.195b)", () => {
    it("any number of players may have it at once; granting is idempotent", () => {
        const state = makeState();
        expect(grantEnduringStory(state, "p1")).toBe(true);
        expect(grantEnduringStory(state, "p1")).toBe(false);
        expect(grantEnduringStory(state, "p2")).toBe(true);
        expect(hasEnduringStory(state, "p1")).toBe(true);
        expect(hasEnduringStory(state, "p2")).toBe(true);
    });

    it("survives a save/load round-trip", () => {
        const state = makeState();
        grantEnduringStory(state, "p2");
        const expanded = expandState(compactState(state));
        expect(hasEnduringStory(expanded, "p2")).toBe(true);
        expect(hasEnduringStory(expanded, "p1")).toBe(false);
    });
});

describe("Enduring story in a scenario (debug surface)", () => {
    it("a seeded seat has it, and a capture lowers it back", () => {
        const built = buildStateFromScenario(makeState(), {
            cards: [],
            enduringStory: { opp: true },
        });
        expect(hasEnduringStory(built, built.players[0].id)).toBe(false);
        expect(hasEnduringStory(built, built.players[1].id)).toBe(true);
        const { spec } = specFromState(built, {
            mySeatId: built.players[0].id,
        });
        expect(spec.enduringStory).toEqual({ opp: true });
    });
});

describe("Enduring story — continuous effects reapplied on the grant (CR 702.195c)", () => {
    it("an 'as long as you have an enduring story' grant applies the instant it is given", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState([storiedLegend(), artifact("a1")]);
            const legend = state.players[0].battlefield[0];
            expect(legend.staticAbilities).not.toContain("vigilance");

            createTokenPermanents(state, { ...TREASURE }, "p1");

            // No SBA sweep, no stable-point resync: the layer-6 grant is
            // already on the permanent a trigger scan would read next.
            expect(legend.staticAbilities).toContain("vigilance");
            expect(getEffectivePower(state, legend)).toBe(3);
        });
    });
});

describe("hasEnduringStory Effect Script predicate (CR 702.195b)", () => {
    const SPELL_ID = "test-plain-sorcery-702-195";
    registerTokenDefinition({
        id: SPELL_ID,
        name: "Plain Test Sorcery",
        types: ["Sorcery"] as CardType[],
        subtypes: [],
        manaCost: {},
        staticAbilities: [],
        effects: [],
    } as unknown as CardDefinition);

    const SCRIPT = [
        {
            op: "if",
            predicate: { hasEnduringStory: "controller" },
            then: [{ op: "gainLife", player: "controller", amount: 5 }],
            else: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ] as unknown as Parameters<typeof runEffectScript>[1];

    function runIf(state: GameState) {
        const item = pushSpell(state, SPELL_ID, "p1");
        runEffectScript(buildSpellContext(state, item), SCRIPT);
        state.stack.pop();
    }

    it("takes `then` when the controller has an enduring story", () => {
        const state = makeState();
        grantEnduringStory(state, "p1");
        const before = state.players[0].life;
        runIf(state);
        expect(state.players[0].life).toBe(before + 5);
    });

    it("takes `else` when the controller does not", () => {
        const state = makeState();
        grantEnduringStory(state, "p2");
        const before = state.players[0].life;
        runIf(state);
        expect(state.players[0].life).toBe(before + 1);
    });

    function validate(predicate: unknown) {
        return validateEffectScript({
            id: "test-storied-validate-702-195",
            name: "Storied Validate Probe",
            effects: [
                {
                    op: "if",
                    predicate,
                    then: [{ op: "gainLife", player: "controller", amount: 1 }],
                },
            ],
        } as unknown as Parameters<typeof validateEffectScript>[0]);
    }

    it("passes the static validator; a malformed form is refused", () => {
        expect(validate({ hasEnduringStory: "controller" })).toEqual([]);
        expect(
            validate({ hasEnduringStory: "everyone" }).length
        ).toBeGreaterThan(0);
    });
});

describe("Enduring story crosses the wire (client surface)", () => {
    it("survives projectPublicState, and the conditioned buff reads the same there", () => {
        withTemporaryDefinition(STORIED_DEF, () => {
            const state = boardState([
                storiedLegend(),
                artifact("a1"),
                artifact("a2"),
            ]);
            checkStateBasedActions(state);
            const legend = state.players[0].battlefield[0];
            expect(getEffectivePower(state, legend)).toBe(3);

            const projected = projectPublicState(state, 1, "p2");
            expect(projected.players[0].enduringStory).toBe(true);
            expect(projected.players[1].enduringStory).toBeUndefined();
            const slim = projected.players[0].battlefield.find(
                (c) => c.id === legend.id
            )!;
            expect(getEffectivePower(projected, slim)).toBe(3);
        });
    });
});
