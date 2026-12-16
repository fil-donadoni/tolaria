// "When you control no <descriptor>, sacrifice this creature" — a CR 603.8
// state trigger over the controller's own battlefield (CR 109.5; ADR 0182 §3).
//
//  1. GOLDEN — one real corpus card per accepted form, the WHOLE Compiled
//     Definition: a land subtype, a card type, "other" (the source left out,
//     CR 109.1) and "of the chosen color" (CR 614.12a).
//  2. REFUSALS — the neighbours this head must not read, each with the reason
//     it is not a state the engine can answer today.
//  3. ENGINE — the compiled condition through the trigger scan's own reader:
//     "other" leaves out the source and nothing else.

import { describe, expect, it } from "vitest";
import { asEntersColorModes } from "../../cards/abilities/chooseColor";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { resolveTopOfStack, type CardInstanceState } from "../../gre/state";
import { collectStateTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** "permanents" is every permanent type (CR 110.4). */
const PERMANENT_TYPES = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];

const SACRIFICE = [{ op: "sacrifice", target: { ref: "$source" } }];

const BARBARIAN_OUTCAST: OracleCard = {
    oracleId: "49d44e89-b94e-43f7-a996-f50651df9264",
    name: "Barbarian Outcast",
    manaCost: "{1}{R}",
    typeLine: "Creature — Human Barbarian Beast",
    oracleText: "When you control no Swamps, sacrifice this creature.",
    power: "2",
    toughness: "2",
    layout: "normal",
};

const COVETOUS_DRAGON: OracleCard = {
    oracleId: "bf7710cb-70cb-42fb-b840-cc4f385daa7a",
    name: "Covetous Dragon",
    manaCost: "{4}{R}",
    typeLine: "Creature — Dragon",
    oracleText:
        "Flying\nWhen you control no artifacts, sacrifice this creature.",
    power: "6",
    toughness: "5",
    layout: "normal",
};

const EMPEROR_CROCODILE: OracleCard = {
    oracleId: "26eb7ee3-c0b6-4be0-bc80-92952f55a6f9",
    name: "Emperor Crocodile",
    manaCost: "{3}{G}",
    typeLine: "Creature — Crocodile",
    oracleText: "When you control no other creatures, sacrifice this creature.",
    power: "5",
    toughness: "5",
    layout: "normal",
};

const LUREBOUND_SCARECROW: OracleCard = {
    oracleId: "8353f834-678a-4fa1-857a-8bfdfb8d6378",
    name: "Lurebound Scarecrow",
    manaCost: "{3}",
    typeLine: "Artifact Creature — Scarecrow",
    oracleText:
        "As this creature enters, choose a color.\nWhen you control no permanents of the chosen color, sacrifice this creature.",
    power: "4",
    toughness: "4",
    layout: "normal",
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    expect(outcome.state, card.name).toBe("ready");
    return outcome.state === "unparsed" ? undefined : outcome.definition;
}

describe("golden fixtures (CR 603.8, CR 109.5)", () => {
    it("a land subtype — Barbarian Outcast", () => {
        expect(sortKeys(compiled(BARBARIAN_OUTCAST))).toEqual(
            sortKeys({
                name: "Barbarian Outcast",
                types: ["Creature"],
                subtypes: ["Human", "Barbarian", "Beast"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 2,
                oracleText: BARBARIAN_OUTCAST.oracleText,
                triggerDescriptors: [
                    {
                        id: "barbarian-outcast-trigger",
                        oracleText:
                            "When you control no Swamps, sacrifice this creature.",
                        head: { kind: "state" },
                        condition: {
                            kind: "controls",
                            filter: { subtypes: ["Swamp"] },
                            atMost: 0,
                        },
                        effects: SACRIFICE,
                    },
                ],
            })
        );
    });

    it("a card type — Covetous Dragon", () => {
        expect(sortKeys(compiled(COVETOUS_DRAGON))).toEqual(
            sortKeys({
                name: "Covetous Dragon",
                types: ["Creature"],
                subtypes: ["Dragon"],
                manaCost: { X: 4, R: 1 },
                power: 6,
                toughness: 5,
                oracleText: COVETOUS_DRAGON.oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "covetous-dragon-trigger",
                        oracleText:
                            "When you control no artifacts, sacrifice this creature.",
                        head: { kind: "state" },
                        condition: {
                            kind: "controls",
                            filter: { types: ["Artifact"] },
                            atMost: 0,
                        },
                        effects: SACRIFICE,
                    },
                ],
            })
        );
    });

    it('"other" leaves the source out (CR 109.1) — Emperor Crocodile', () => {
        expect(sortKeys(compiled(EMPEROR_CROCODILE))).toEqual(
            sortKeys({
                name: "Emperor Crocodile",
                types: ["Creature"],
                subtypes: ["Crocodile"],
                manaCost: { X: 3, G: 1 },
                power: 5,
                toughness: 5,
                oracleText: EMPEROR_CROCODILE.oracleText,
                triggerDescriptors: [
                    {
                        id: "emperor-crocodile-trigger",
                        oracleText:
                            "When you control no other creatures, sacrifice this creature.",
                        head: { kind: "state" },
                        condition: {
                            kind: "controls",
                            filter: {
                                types: ["Creature"],
                                excludeSource: true,
                            },
                            atMost: 0,
                        },
                        effects: SACRIFICE,
                    },
                ],
            })
        );
    });

    it('"of the chosen color" (CR 614.12a) — Lurebound Scarecrow', () => {
        expect(sortKeys(compiled(LUREBOUND_SCARECROW))).toEqual(
            sortKeys({
                name: "Lurebound Scarecrow",
                types: ["Artifact", "Creature"],
                subtypes: ["Scarecrow"],
                manaCost: { X: 3 },
                power: 4,
                toughness: 4,
                oracleText: LUREBOUND_SCARECROW.oracleText,
                entersWith: { asEnters: [{ kind: "mode" }] },
                modes: asEntersColorModes(),
                triggerDescriptors: [
                    {
                        id: "lurebound-scarecrow-trigger",
                        oracleText:
                            "When you control no permanents of the chosen color, sacrifice this creature.",
                        head: { kind: "state" },
                        condition: {
                            kind: "controls",
                            filter: {
                                types: PERMANENT_TYPES,
                                colorChosenBySource: true,
                            },
                            atMost: 0,
                        },
                        effects: SACRIFICE,
                    },
                ],
            })
        );
    });
});

describe("refused neighbours", () => {
    it.each([
        // CR 205.4a — the battlefield row carries no live supertypes, so the
        // count would read zero and the state would always be true.
        ["a supertype", "When you control no snow lands"],
        // The engine's `opponent` subject asks whether SOME opponent controls
        // none; this clause asks it of all of them.
        ["every opponent at once", "When your opponents control no creatures"],
        ["one opponent", "When an opponent controls no creatures"],
        [
            "a counter clause",
            "When you control no permanents with phylactery counters on them",
        ],
        [
            "a second state",
            "When you control no permanents other than this creature and have no cards in hand",
        ],
        ["a singular noun", "When you control no Swamp"],
        ["a verb that does not agree", "When you controls no Swamps"],
        [
            "a state trigger printed as an event",
            "Whenever you control no Swamps",
        ],
        [
            "a second gate",
            "When you control no Swamps, if you control a creature",
        ],
        [
            "a colour no line chooses",
            "When you control no permanents of the chosen color",
        ],
    ])("%s", (_what, head) => {
        expect(
            compileCard(
                oracleCard({ oracleText: `${head}, sacrifice this creature.` })
            ).state
        ).toBe("unparsed");
    });

    it('"other" behind an intervening "if" keeps its own gap', () => {
        expect(
            compileCard(
                oracleCard({
                    oracleText:
                        "At the beginning of your upkeep, if you control no other creatures, draw a card.",
                })
            ).state
        ).toBe("unparsed");
    });
});

describe("the compiled state through the trigger scan (CR 603.8)", () => {
    const OTHER = getCardByName("Grizzly Bears")!.id;
    const GREEN = OTHER;
    const BLUE = getCardByName("Flying Men")!.id;

    /** The compiled card on p1's side among `mine`, `theirs` on p2's; the
     *  stack after one state scan and after its one ability resolved. */
    function run(
        card: OracleCard,
        source: Partial<CardInstanceState>,
        mine: string[],
        theirs: string[] = []
    ) {
        const definition = {
            ...compiled(card)!,
            id: `compiled-13018-${card.name}`,
            rarity: "common" as const,
        } as CardDefinition;
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(definition.id, {
                                id: "source",
                                ...source,
                            }),
                            ...mine.map((id, i) =>
                                makeInstance(id, { id: `mine${i}` })
                            ),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: theirs.map((id, i) =>
                            makeInstance(id, {
                                id: `theirs${i}`,
                                controllerId: "p2",
                                ownerId: "p2",
                            })
                        ),
                    }),
                ],
            });
            state.stack.push(...collectStateTriggers(state));
            const fired = state.stack.length;
            if (fired > 0) resolveTopOfStack(state);
            return {
                fired,
                survives: state.players[0].battlefield.some(
                    (c) => c.id === "source"
                ),
            };
        });
    }

    it("the source alone is no OTHER creature, and neither is an opponent's", () => {
        expect(run(EMPEROR_CROCODILE, {}, [], [OTHER])).toEqual({
            fired: 1,
            survives: false,
        });
    });

    it("a second creature you control holds the state off", () => {
        expect(run(EMPEROR_CROCODILE, {}, [OTHER])).toEqual({
            fired: 0,
            survives: true,
        });
    });

    it("the chosen color is counted on the controller's own side", () => {
        const green = { chosenModeId: "G" };
        expect(run(LUREBOUND_SCARECROW, green, [GREEN]).fired).toBe(0);
        expect(run(LUREBOUND_SCARECROW, green, [BLUE], [GREEN])).toEqual({
            fired: 1,
            survives: false,
        });
    });
});
