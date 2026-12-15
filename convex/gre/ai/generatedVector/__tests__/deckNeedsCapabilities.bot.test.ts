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

const bothSides = (capability: string): AdmittedCapabilityRow[] => [
    { capability, relation: "provides" },
    { capability, relation: "requires" },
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
        expect(requirementShapes(cobra, LIST)).not.toContain("read.capability");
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
        expect(needs(state, LIST)).toEqual({});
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
        expect(needs(state, LIST)).toEqual({});
    });
});

describe("deck needs — a required Capability read in the graveyard", () => {
    // The registry's reanimation row has no derivation rule yet (issue
    // #3609); these two stand in for it, on the cards they are about.
    const REANIMATABLE: CapabilityRule[] = [
        {
            capability: "reanimatable",
            relation: "provides",
            read: (def) => ({
                fires: def.types.includes("Creature"),
                unread: [],
            }),
        },
        {
            capability: "reanimatable",
            relation: "requires",
            read: (def) =>
                def.name === "Reanimate"
                    ? {
                          fires: true,
                          asks: { from: "hand", suppliedIn: "graveyard" },
                          unread: [],
                      }
                    : { fires: false, unread: [] },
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
            withAdmittedCapabilities(bothSides("reanimatable"), () => {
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
                for (let i = 0; i < 2 && !state.pendingChoices?.length; i++) {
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
                expect(state.players[0].graveyard.map((c) => c.id)).toContain(
                    griselbrand
                );
                expect(measure(state, LIST, "met")).toBe(1);
                expect(measure(state, LIST, "distance1")).toBe(0);
            })
        );
    });
});
