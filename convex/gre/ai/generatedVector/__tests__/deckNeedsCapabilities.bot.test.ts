// A Capability a card requires is one more requirement of the Deck Needs
// (ADR 0192, Decision 4): unmet at a distance until the move that puts a
// provider in the zone the requirer reads, and met once. The committed
// admission list is empty, so every test admits the rows it reads itself.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import type { GameState } from "../../../state";
import { enumerateMoves, type Move } from "../../../moves";
import { applyMoveInSearch } from "../../../search";
import { buildPositionFromSpec } from "../../blade/build";
import type { AdmittedCapabilityRow } from "../../capabilities/admitted";
import { withCapabilityRules } from "../../capabilities/derive";
import type { CapabilityRule } from "../../capabilities/types";
import { withAdmittedCapabilities, type NeedMeasure } from "../columns";
import { requirementShapes } from "../deckNeeds";
import { generatedVector } from "../generate";
import { countOf, namedEntries } from "../vector";

const bothSides = (goal: string): AdmittedCapabilityRow[] => [
    { goal, relation: "enabler" },
    { goal, relation: "payoff" },
];
const LAND_ENTERS = bothSides("land-enters");

const id = (name: string): string => getCardByName(name).id;

const deck = (cards: Record<string, number>): string[] =>
    Object.entries(cards).flatMap(([name, count]) =>
        new Array<string>(count).fill(id(name))
    );

type Placed = [name: string, zone: "hand" | "battlefield" | "graveyard"];

/** My precombat main with `mine` in place and `library` on top of the
 *  library, first card drawn first. */
function position(mine: Placed[], library: string[] = []): GameState {
    const spec: ScenarioSpec = {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 0,
        cards: [
            ...mine.map(([name, zone]) => ({
                name,
                owner: "me" as const,
                zone,
            })),
            ...library.map((name) => ({
                name,
                owner: "me" as const,
                zone: "library" as const,
            })),
        ],
    };
    return buildPositionFromSpec(spec, undefined, "deck needs: capabilities");
}

const vectorOf = (state: GameState, list: string[]) => {
    const me = state.players[0].id;
    return generatedVector(state, me, undefined, [
        { playerId: me, cardIds: list },
    ]);
};

const needs = (state: GameState, list: string[]): Record<string, number> =>
    Object.fromEntries(
        namedEntries(vectorOf(state, list)).filter(([name]) =>
            name.startsWith("need.")
        )
    );

const measure = (state: GameState, list: string[], name: NeedMeasure): number =>
    countOf(vectorOf(state, list), `need.${name}.self`);

/** Plays the one move of `kind` that `pick` accepts. */
function play<K extends Move["kind"]>(
    state: GameState,
    kind: K,
    pick: (move: Extract<Move, { kind: K }>) => boolean = () => true
): void {
    const me = state.players[0].id;
    const moves = enumerateMoves(state, me).filter(
        (m): m is Extract<Move, { kind: K }> =>
            m.kind === kind && pick(m as Extract<Move, { kind: K }>)
    );
    if (moves.length === 0) throw new Error(`no ${kind} move to play`);
    applyMoveInSearch(state, me, moves[0]);
}

describe("deck needs — a required Capability (ADR 0192): land-enters", () => {
    const LIST = deck({ "Lotus Cobra": 1, Exploration: 1, Forest: 4 });

    it("is unmet at a distance until the source of extra lands is in play", () => {
        withAdmittedCapabilities(LAND_ENTERS, () => {
            // Still in the library: draw it, cast it.
            const undrawn = position([["Lotus Cobra", "battlefield"]]);
            expect(measure(undrawn, LIST, "requirements")).toBe(1);
            expect(measure(undrawn, LIST, "met")).toBe(0);
            expect(measure(undrawn, LIST, "distanceMin")).toBe(2);

            const drawn = position([
                ["Lotus Cobra", "battlefield"],
                ["Exploration", "hand"],
            ]);
            expect(measure(drawn, LIST, "met")).toBe(0);
            expect(measure(drawn, LIST, "distance1")).toBe(1);

            const played = position([
                ["Lotus Cobra", "battlefield"],
                ["Exploration", "battlefield"],
            ]);
            expect(measure(played, LIST, "met")).toBe(1);
        });
    });

    it("the turn's own land drop supplies nothing: a Forest in play meets no Need", () => {
        withAdmittedCapabilities(LAND_ENTERS, () => {
            const state = position([
                ["Lotus Cobra", "battlefield"],
                ["Forest", "battlefield"],
            ]);
            const list = deck({ "Lotus Cobra": 1, Forest: 4 });
            expect(measure(state, list, "met")).toBe(0);
            expect(measure(state, list, "unreachable")).toBe(1);
        });
    });

    it("a sorcery supplies from hand, where it works, and nothing once it is spent", () => {
        withAdmittedCapabilities(LAND_ENTERS, () => {
            const list = deck({ "Lotus Cobra": 1, "Rampant Growth": 1 });
            const held = position([
                ["Lotus Cobra", "battlefield"],
                ["Rampant Growth", "hand"],
            ]);
            expect(measure(held, list, "met")).toBe(1);
            const spent = position([
                ["Lotus Cobra", "battlefield"],
                ["Rampant Growth", "graveyard"],
            ]);
            expect(measure(spent, list, "met")).toBe(0);
            expect(measure(spent, list, "unreachable")).toBe(1);
            const undrawn = position([["Lotus Cobra", "battlefield"]]);
            expect(measure(undrawn, list, "distance1")).toBe(1);
        });
    });

    it("the nearest provider counts, whichever zone each works from", () => {
        withAdmittedCapabilities(LAND_ENTERS, () => {
            // Exploration in hand is a cast away; Rampant Growth beside it
            // is ready. Listed in both orders.
            const state = position([
                ["Lotus Cobra", "battlefield"],
                ["Exploration", "hand"],
                ["Rampant Growth", "hand"],
            ]);
            const names = ["Lotus Cobra", "Exploration", "Rampant Growth"];
            const list = names.map(id);
            expect(measure(state, list, "met")).toBe(1);
            expect(measure(state, [...list].reverse(), "met")).toBe(1);
        });
    });

    it("two providers for one requirement are one met Need", () => {
        withAdmittedCapabilities(LAND_ENTERS, () => {
            const state = position([
                ["Lotus Cobra", "battlefield"],
                ["Exploration", "battlefield"],
                ["Knight of the Reliquary", "battlefield"],
            ]);
            const list = [...LIST, id("Knight of the Reliquary")];
            expect(measure(state, list, "requirements")).toBe(1);
            expect(measure(state, list, "met")).toBe(1);
        });
    });

    it("the shape census names the requirement, only while it is read", () => {
        const cobra = getDefinition(id("Lotus Cobra"));
        withAdmittedCapabilities([], () =>
            expect(requirementShapes(cobra, LIST)).not.toContain(
                "read.capability"
            )
        );
        withAdmittedCapabilities(LAND_ENTERS, () =>
            expect(requirementShapes(cobra, LIST)).toContain("read.capability")
        );
    });

    it("contributes only while both sides of the row are admitted", () => {
        const state = position([
            ["Lotus Cobra", "battlefield"],
            ["Exploration", "battlefield"],
        ]);
        // The same list OBJECT throughout: what was derived under one
        // admission list is never read back under another.
        withAdmittedCapabilities([], () =>
            expect(needs(state, LIST)).toEqual({})
        );
        withAdmittedCapabilities(LAND_ENTERS, () =>
            expect(needs(state, LIST)).toEqual({
                "need.requirements.self": 1,
                "need.met.self": 1,
            })
        );
        for (const row of LAND_ENTERS) {
            withAdmittedCapabilities([row], () =>
                expect(needs(state, LIST)).toEqual({})
            );
        }
        withAdmittedCapabilities([], () =>
            expect(needs(state, LIST)).toEqual({})
        );
    });
});

describe("deck needs — a required Capability read in the graveyard", () => {
    // Stand-ins for the cheat family's reanimation reading, on the cards
    // these tests are about.
    const REANIMATABLE: CapabilityRule[] = [
        {
            family: "cheat",
            role: "meets",
            read: (def) => ({
                variants: def.types.includes("Creature")
                    ? ["creature-from-graveyard"]
                    : [],
                unread: [],
            }),
        },
        {
            family: "cheat",
            role: "needs",
            read: (def) => ({
                needs:
                    def.name === "Reanimate"
                        ? [
                              {
                                  variant: "creature-from-graveyard",
                                  asks: {
                                      from: "hand",
                                      suppliedIn: "graveyard",
                                  },
                              },
                          ]
                        : [],
                unread: [],
            }),
        },
    ];
    const LIST = deck({
        Reanimate: 1,
        Griselbrand: 1,
        "Faithless Looting": 1,
        Swamp: 4,
        Mountain: 1,
    });

    it("Faithless Looting meets Reanimate's need on the discard of Griselbrand, not before", () => {
        withCapabilityRules(REANIMATABLE, () =>
            withAdmittedCapabilities(
                bothSides("cheat.creature-from-graveyard"),
                () => {
                    const state = position(
                        [
                            ["Reanimate", "hand"],
                            ["Griselbrand", "hand"],
                            ["Faithless Looting", "hand"],
                            ["Mountain", "battlefield"],
                        ],
                        ["Swamp", "Swamp"]
                    );
                    const me = state.players[0].id;
                    const unmet = (): void => {
                        expect(measure(state, LIST, "requirements")).toBe(1);
                        expect(measure(state, LIST, "met")).toBe(0);
                        expect(measure(state, LIST, "distance1")).toBe(1);
                    };
                    unmet();
                    play(state, "cast-spell");
                    expect(state.stack).toHaveLength(1);
                    unmet();
                    // Whoever holds priority passes until Looting resolves.
                    for (
                        let i = 0;
                        i < 2 && !state.pendingChoices?.length;
                        i++
                    ) {
                        applyMoveInSearch(state, state.priorityPlayerId!, {
                            kind: "pass",
                        });
                    }
                    // Two cards drawn, the discard still to choose.
                    expect(state.pendingChoices).toHaveLength(1);
                    unmet();
                    const griselbrand = state.players[0].hand.find(
                        (c) => String(c.card.id) === id("Griselbrand")
                    )!.id;
                    const swamp = state.players[0].hand.find(
                        (c) => String(c.card.id) === id("Swamp")
                    )!.id;
                    const choice = state.pendingChoices![0];
                    applyMoveInSearch(state, me, {
                        kind: "resolution-choice",
                        stackItemId: choice.stackItemId,
                        step: choice.step,
                        choiceId: choice.choiceId,
                        cardInstanceIds: [griselbrand, swamp],
                    });
                    expect(
                        state.players[0].graveyard.map((c) => c.id)
                    ).toContain(griselbrand);
                    expect(measure(state, LIST, "met")).toBe(1);
                    expect(measure(state, LIST, "distance1")).toBe(0);
                }
            )
        );
    });
});

describe("deck needs — a goal in the graveyard (ADR 0192, Amendment I, point 7): in-graveyard.land", () => {
    const LANDS_IN_GRAVEYARD = bothSides("in-graveyard.land");
    const KNIGHT: Placed = ["Knight of the Reliquary", "battlefield"];
    // Crop Rotation sacrifices a land: an enabler that is no land card.
    const LIST = deck({
        "Knight of the Reliquary": 1,
        "Crop Rotation": 1,
        Forest: 4,
    });

    it("is met by a land card in the graveyard, whoever put it there", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () => {
            const state = position([KNIGHT, ["Forest", "graveyard"]]);
            expect(measure(state, LIST, "requirements")).toBe(1);
            expect(measure(state, LIST, "met")).toBe(1);
            // No other card of this list enables the goal: it is met all the same.
            const noEnabler = deck({
                "Knight of the Reliquary": 1,
                Forest: 4,
            });
            expect(measure(state, noEnabler, "met")).toBe(1);
        });
    });

    it("is not met by an enabler lying there, spent", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () => {
            const state = position([KNIGHT, ["Crop Rotation", "graveyard"]]);
            expect(measure(state, LIST, "met")).toBe(0);
            expect(measure(state, LIST, "unreachable")).toBe(1);
        });
    });

    it("an enabler that is itself a land card meets it once it lies there", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () => {
            const list = deck({ "Knight of the Reliquary": 1, Wasteland: 1 });
            const inPlay = position([KNIGHT, ["Wasteland", "battlefield"]]);
            expect(measure(inPlay, list, "met")).toBe(0);
            expect(measure(inPlay, list, "distance1")).toBe(1);
            const spent = position([KNIGHT, ["Wasteland", "graveyard"]]);
            expect(measure(spent, list, "met")).toBe(1);
        });
    });

    it("with no land card there, the nearest enabler of the list sets the distance", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () => {
            // A land card in hand or in play is no step by itself.
            const undrawn = position([
                KNIGHT,
                ["Forest", "hand"],
                ["Forest", "battlefield"],
            ]);
            expect(measure(undrawn, LIST, "distanceMin")).toBe(2);
            const held = position([KNIGHT, ["Crop Rotation", "hand"]]);
            expect(measure(held, LIST, "distanceMin")).toBe(1);
            // One enabler spent, the other still in the library.
            const list = [...LIST, id("Zuran Orb")];
            const spent = position([KNIGHT, ["Crop Rotation", "graveyard"]]);
            expect(measure(spent, list, "distanceMin")).toBe(2);
            expect(measure(spent, list, "met")).toBe(0);
        });
    });

    // In the graveyard, with the Knight in play and no land card there.
    const lyingThere = (name: string, read: NeedMeasure): number => {
        const list = deck({
            "Knight of the Reliquary": 1,
            [name]: 1,
            Mountain: 4,
        });
        const state = position([KNIGHT, [name, "graveyard"]]);
        expect(measure(state, list, "met")).toBe(0);
        return measure(state, list, read);
    };

    it.each([
        ["flashback", "Lava Dart"],
        ["retrace", "Raven's Crime"],
        ["harmonize", "Winternight Stories"],
        ["an ability whose cost enables", "Stitchwing Skaab"],
        ["an ability whose effect enables", "Maestros Initiate"],
        ["an ability that returns the card to play", "Rotting Rats"],
    ])("an enabler still usable from there is one use away: %s", (_, name) => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () =>
            expect(lyingThere(name, "distance1")).toBe(1)
        );
    });

    it("a graveyard ability that enables nothing leaves the enabler spent", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () =>
            expect(lyingThere("Seasoned Pyromancer", "unreachable")).toBe(1)
        );
    });

    it("a search shortens it by finding an enabler, not a land card", () => {
        withAdmittedCapabilities(LANDS_IN_GRAVEYARD, () => {
            const fetchable = (tutor: string): number => {
                const list = [...LIST, id(tutor)];
                const state = position([KNIGHT, [tutor, "hand"]]);
                expect(measure(state, list, "distance2")).toBe(1);
                return measure(state, list, "fetchable");
            };
            // Finds an instant; finds a basic land.
            expect(fetchable("Mystical Tutor")).toBe(1);
            expect(fetchable("Lay of the Land")).toBe(0);
        });
    });
});

describe("deck needs — a goal in the graveyard (ADR 0192, Amendment I, point 7): in-graveyard.creature", () => {
    const CREATURES_IN_GRAVEYARD = bothSides("in-graveyard.creature");
    // Mortivore counts creature cards in graveyards; Griselbrand puts no
    // card anywhere, so it is no enabler.
    const MORTIVORE: Placed = ["Mortivore", "battlefield"];
    const LIST = deck({ Mortivore: 1, Griselbrand: 1, Swamp: 4 });

    it("is met by a creature card lying in the graveyard, whoever put it there", () => {
        withAdmittedCapabilities(CREATURES_IN_GRAVEYARD, () => {
            const state = position([MORTIVORE, ["Griselbrand", "graveyard"]]);
            expect(measure(state, LIST, "requirements")).toBe(1);
            expect(measure(state, LIST, "met")).toBe(1);
        });
    });

    it("is not met by a card of another kind lying there", () => {
        withAdmittedCapabilities(CREATURES_IN_GRAVEYARD, () => {
            const state = position([MORTIVORE, ["Swamp", "graveyard"]]);
            expect(measure(state, LIST, "requirements")).toBe(1);
            expect(measure(state, LIST, "met")).toBe(0);
        });
    });
});
