// Statics that say what a permanent IS (issue #14044):
//   "Enchanted permanent is a colorless Food artifact with "<ability>" and
//    loses all other card types and abilities." (Sugar Coat)
//   "Other creatures are Food artifacts in addition to their other types and
//    have "<ability>"." (Ygra, Eater of All)
//
//  1. READING — each type phrase, as the layers it lowers to.
//  2. REFUSALS — the neighbours the frames do not read.
//  3. ENGINE — the compiled card on a board, and what the clients read.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { getEffectiveColors } from "../../cards/effectiveColors";
import { PERMANENT_TYPES, type CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectiveActivatedAbilities } from "../../gre/activatedAbilities";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { checkStateBasedActions } from "../../gre/sba";
import {
    beginApplyingStaticEffects,
    processPendingActionTriggers,
    recomputeContinuousEffects,
    removePermanentTo,
    stopApplyingStaticEffects,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const SUGAR_COAT_LINE =
    'Enchanted permanent is a colorless Food artifact with "{2}, {T}, Sacrifice this artifact: You gain 3 life" and loses all other card types and abilities.';
const YGRA_LINE =
    'Other creatures are Food artifacts in addition to their other types and have "{2}, {T}, Sacrifice this permanent: You gain 3 life."';

const YGRA = oracleCard({
    oracleId: "test-ygra",
    name: "Ygra, Eater of All",
    manaCost: "{3}{B}{G}",
    typeLine: "Legendary Creature — Elemental Cat",
    oracleText: `Ward—Sacrifice a Food.\n${YGRA_LINE}\nWhenever a Food is put into a graveyard from the battlefield, put two +1/+1 counters on Ygra.`,
    power: "6",
    toughness: "6",
});

function aura(line: string, enchant = "creature"): OracleCard {
    return oracleCard({
        oracleId: "test-aura",
        name: "Test Aura",
        manaCost: "{1}{U}",
        typeLine: "Enchantment — Aura",
        oracleText: `Enchant ${enchant}\n${line}`,
        power: undefined,
        toughness: undefined,
    });
}

function equipment(line: string): OracleCard {
    return oracleCard({
        oracleId: "test-equipment",
        name: "Test Equipment",
        manaCost: "{1}",
        typeLine: "Artifact — Equipment",
        oracleText: `${line}\nEquip {2}`,
        power: undefined,
        toughness: undefined,
    });
}

function setStatic(line: string): OracleCard {
    return oracleCard({
        oracleId: "test-set",
        name: "Test Set",
        manaCost: "{2}{G}",
        typeLine: "Enchantment",
        oracleText: line,
        power: undefined,
        toughness: undefined,
    });
}

const SUGAR_COAT = aura(SUGAR_COAT_LINE, "creature or Food");

function ready(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name}: ${outcome.state} ${JSON.stringify(outcome)}`
        );
    return outcome.definition;
}

const statics = (card: OracleCard) => ready(card).compiledStaticEffects;

const HOST = { appliesTo: "host" } as const;
/** CR 205.1a — every permanent card type but the ones named. */
const allBut = (...kept: string[]) => ({
    kind: "type-remove",
    ...HOST,
    types: [
        "Artifact",
        "Battle",
        "Creature",
        "Enchantment",
        "Land",
        "Planeswalker",
        "Kindred",
    ].filter((type) => !kept.includes(type)),
});
const add = (...types: string[]) => ({ kind: "type-add", ...HOST, types });
const pt = (power: number, toughness: number) => ({
    kind: "pt-set",
    ...HOST,
    power,
    toughness,
});
const creatureTypes = (...subtypes: string[]) => ({
    kind: "subtype-set",
    ...HOST,
    subtypes,
    family: "creature",
});
const has = (keyword: string) => ({ kind: "keyword-grant", ...HOST, keyword });
const LOSS = { kind: "ability-loss", ...HOST };

describe("a type phrase on an enchanted permanent", () => {
    it("Sugar Coat: replaces the card types and the abilities, and keeps its own grant", () => {
        const definition = ready(SUGAR_COAT);
        expect(definition.compiledStaticEffects).toEqual([
            allBut("Artifact"),
            add("Artifact"),
            {
                kind: "subtype-set",
                ...HOST,
                subtypes: ["Food"],
                family: "artifact",
            },
            { kind: "color-set", ...HOST, colors: [] },
            LOSS,
            {
                kind: "activated-grant",
                ...HOST,
                abilityId: "test-aura-granted",
            },
        ]);
        expect(definition.grantTemplates).toEqual([
            {
                id: "test-aura-granted",
                oracleText:
                    "{2}, {T}, Sacrifice this artifact: You gain 3 life.",
                cost: { mana: { X: 2 }, tap: true, sacrifice: true },
                useStack: true,
                effects: [{ op: "gainLife", player: "controller", amount: 3 }],
            },
        ]);
    });

    it.each([
        [
            "a creature card type replaces the others (CR 205.1a)",
            "Enchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1.",
            [
                allBut("Creature"),
                creatureTypes("Frog"),
                { kind: "color-set", ...HOST, colors: ["U"] },
                LOSS,
                pt(1, 1),
            ],
        ],
        [
            "creature types alone leave the card types (CR 205.1a)",
            "Enchanted creature is a Treefolk with base power and toughness 0/4 and loses all abilities.",
            [creatureTypes("Treefolk"), LOSS, pt(0, 4)],
        ],
        [
            "two creature types, nothing else",
            "Enchanted creature is a Demon Spirit.",
            [creatureTypes("Demon", "Spirit")],
        ],
        [
            '"artifact creature" keeps the other card types (CR 205.1b)',
            "Enchanted creature is an Insect artifact creature with base power and toughness 0/1.",
            [add("Artifact"), creatureTypes("Insect"), pt(0, 1)],
        ],
        [
            "… unless the sentence takes them",
            "Enchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.",
            [
                allBut("Artifact", "Creature"),
                add("Artifact"),
                creatureTypes("Insect"),
                LOSS,
                pt(0, 1),
                has("indestructible"),
            ],
        ],
        [
            '"It" carries the subject into a second sentence',
            "Enchanted creature is a Citizen with base power and toughness 1/1. It has defender and loses all other abilities.",
            [creatureTypes("Citizen"), LOSS, pt(1, 1), has("defender")],
        ],
        [
            "a restriction beside the type",
            "Enchanted creature is a Spirit and can't attack or block.",
            [
                creatureTypes("Spirit"),
                expect.objectContaining({ kind: "attack-restriction" }),
                expect.objectContaining({ kind: "block-restriction" }),
            ],
        ],
        [
            "colours added with the types (CR 105.3)",
            "Enchanted creature gets -1/-1 and is a black Zombie in addition to its other colors and types.",
            [
                { kind: "subtype-add", ...HOST, subtypes: ["Zombie"] },
                { kind: "color-grant", ...HOST, colors: ["B"] },
                { kind: "pt-buff", ...HOST, power: -1, toughness: -1 },
            ],
        ],
        [
            "abilities lost, nothing gained",
            "Enchanted creature gets -5/-0 and loses all abilities.",
            [LOSS, { kind: "pt-buff", ...HOST, power: -5, toughness: 0 }],
        ],
        [
            "a base P/T alone (CR 613.4b)",
            "Enchanted creature has base power and toughness 0/2.",
            [pt(0, 2)],
        ],
    ])("%s", (_label, line, expected) => {
        expect(statics(aura(line))).toEqual(expected);
    });

    it("a land type set takes the rules text's abilities (CR 305.7)", () => {
        expect(
            statics(
                aura(
                    "Enchanted permanent is a colorless Forest land.",
                    "permanent"
                )
            )
        ).toEqual([
            allBut("Land"),
            add("Land"),
            { kind: "subtype-set", ...HOST, subtypes: ["Forest"] },
            { kind: "color-set", ...HOST, colors: [] },
            LOSS,
        ]);
    });

    it("an animated land stays a land and keeps its land types (CR 205.1b)", () => {
        const expected = [
            add("Creature"),
            { kind: "subtype-add", ...HOST, subtypes: ["Elemental"] },
            { kind: "color-set", ...HOST, colors: ["G"] },
            pt(6, 4),
        ];
        expect(
            statics(
                aura(
                    "Enchanted land is a 6/4 green Elemental creature. It's still a land.",
                    "land"
                )
            )
        ).toEqual(expected);
        expect(
            statics(
                aura(
                    "Enchanted land is a 6/4 green Elemental creature that's still a land.",
                    "land"
                )
            )
        ).toEqual(expected);
        expect(
            statics(
                aura(
                    "Enchanted land is a 4/4 Elemental creature with reach and haste. It's still a land.",
                    "land"
                )
            )
        ).toEqual([
            add("Creature"),
            { kind: "subtype-add", ...HOST, subtypes: ["Elemental"] },
            pt(4, 4),
            has("reach"),
            has("haste"),
        ]);
    });

    it("every basic land type, added (CR 305.7)", () => {
        expect(
            statics(
                aura(
                    "Enchanted land is every basic land type in addition to its other types.",
                    "land"
                )
            )
        ).toEqual([
            {
                kind: "subtype-add",
                ...HOST,
                subtypes: ["Plains", "Island", "Swamp", "Mountain", "Forest"],
            },
        ]);
    });
});

describe("a type phrase on an equipped creature", () => {
    it("a pump, a keyword and a creature type", () => {
        expect(
            statics(
                equipment(
                    "Equipped creature gets +1/+0, has flying, and is a Bird in addition to its other types."
                )
            )
        ).toEqual([
            { kind: "subtype-add", ...HOST, subtypes: ["Bird"] },
            { kind: "pt-buff", ...HOST, power: 1, toughness: 0 },
            has("flying"),
        ]);
    });

    it("a quoted trigger whose closing comma belongs to the sentence", () => {
        const definition = ready(
            equipment(
                'Equipped creature gets +1/+1, has "Whenever this creature deals combat damage to a player, draw a card," and is a Rogue in addition to its other types.'
            )
        );
        expect(definition.compiledStaticEffects).toEqual([
            { kind: "subtype-add", ...HOST, subtypes: ["Rogue"] },
            { kind: "pt-buff", ...HOST, power: 1, toughness: 1 },
            {
                kind: "triggered-grant",
                ...HOST,
                abilityId: "test-equipment-granted",
            },
        ]);
        expect(definition.triggerGrantDescriptors?.[0]?.oracleText).toBe(
            "Whenever this creature deals combat damage to a player, draw a card."
        );
    });
});

describe("types added to a set (CR 205.1b)", () => {
    it("Ygra: every other creature, with the quoted ability", () => {
        const filter = { types: ["Creature"], excludeSource: true };
        expect(statics(YGRA)).toEqual([
            { kind: "type-add", filter, types: ["Artifact"] },
            { kind: "subtype-add", filter, subtypes: ["Food"] },
            {
                kind: "activated-grant",
                filter,
                abilityId: "ygra-eater-of-all-granted",
            },
        ]);
    });

    it.each([
        [
            "Other creatures have base power and toughness 2/2 and are Bears in addition to their other types.",
            { types: ["Creature"], excludeSource: true },
            [
                { kind: "subtype-add", subtypes: ["Bear"] },
                { kind: "pt-set", power: 2, toughness: 2 },
            ],
        ],
        [
            "All permanents are enchantments in addition to their other types.",
            { types: [...PERMANENT_TYPES] },
            [{ kind: "type-add", types: ["Enchantment"] }],
        ],
        [
            "Creatures you control are Slivers in addition to their other creature types.",
            { types: ["Creature"], controllerRelation: "you" },
            [{ kind: "subtype-add", subtypes: ["Sliver"] }],
        ],
    ])("%s", (line, filter, expected) => {
        expect(statics(setStatic(line))).toEqual(
            expected.map((effect) => ({ ...effect, filter }))
        );
    });
});

describe("refused", () => {
    it.each([
        [
            "a renamed creature",
            "Enchanted creature is a Citizen with base power and toughness 1/1 named Humble Merchant.",
        ],
        [
            "the chosen type",
            "Enchanted creature is the chosen type in addition to its other types.",
        ],
        [
            "a creature type that is no creature type",
            "Enchanted creature is an Island.",
        ],
        [
            "an artifact type on no artifact",
            "Enchanted creature is a Food creature.",
        ],
        [
            "other abilities with none printed",
            "Enchanted creature gets -1/-0 and loses all other abilities.",
        ],
        [
            "card types lost and none printed",
            "Enchanted creature loses all other card types and abilities.",
        ],
        [
            "a variable base P/T",
            "Enchanted creature is a Bird with base power and toughness X/X.",
        ],
        [
            "a colour the types clause does not keep",
            "Enchanted creature is a black Zombie in addition to its other types.",
        ],
        [
            "a supertype",
            "Enchanted creature is a legendary Soldier in addition to its other types.",
        ],
        ["every creature type", "Enchanted creature is every creature type."],
        ["a second type phrase", "Enchanted creature is a Bird and is a Cat."],
        [
            "a predicate no frame reads",
            "Enchanted creature is a Bird and is goaded.",
        ],
        [
            "the Aura named inside the quote",
            'Enchanted creature is a Bird with "{1}: Return this Aura to its owner\'s hand."',
        ],
    ])("%s", (_label, line) => {
        expect(compileCard(aura(line)).state).toBe("unparsed");
    });

    it("a new creature with no P/T, and a permanent of no known type (CR 208.1)", () => {
        expect(
            compileCard(
                aura(
                    "Enchanted artifact is a creature in addition to its other types.",
                    "artifact"
                )
            ).state
        ).toBe("unparsed");
        expect(
            compileCard(aura("Enchanted permanent is a Demon.", "permanent"))
                .state
        ).toBe("unparsed");
    });

    it.each([
        ["types replaced", "Creatures you control are Slivers."],
        [
            "a set the sentence empties (CR 613.6)",
            "Nonartifact creatures you control are artifacts in addition to their other types.",
        ],
        [
            "a second sentence",
            "Creatures you control are artifacts in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.",
        ],
        [
            "the chosen type",
            "Creatures you control are the chosen type in addition to their other types.",
        ],
        [
            "an unread plural",
            "Creatures you control are Harpies in addition to their other types.",
        ],
    ])("over a set: %s", (_label, line) => {
        expect(compileCard(setStatic(line)).state).toBe("unparsed");
    });

    it("the Equipment named inside the quote", () => {
        expect(
            compileCard(
                equipment(
                    'Equipped creature has "{T}: Destroy this Equipment" and is a Bird in addition to its other types.'
                )
            ).state
        ).toBe("unparsed");
    });
});

// ── Engine ─────────────────────────────────────────────────────────────────

const HOST_BODY: CardDefinition = {
    id: "test-is-host",
    name: "Test Is Host",
    rarity: "common",
    manaCost: { R: 1 },
    types: ["Artifact", "Creature"],
    subtypes: ["Equipment", "Goblin"],
    staticAbilities: ["flying"],
    power: 3,
    toughness: 3,
    activatedAbilities: [
        {
            id: "test-is-host-ping",
            oracleText: "{T}: You gain 1 life.",
            cost: { tap: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
};

function definitionOf(card: OracleCard): CardDefinition {
    return {
        ...ready(card),
        id: `test-is-${card.oracleId}`,
        rarity: "rare",
    } as CardDefinition;
}

function permanent(state: GameState, id: string): CardInstanceState {
    const found = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id);
    if (found === undefined) throw new Error(`no ${id}`);
    return found;
}

/** p1's `card` as "source", attached to p2's 3/3 flying artifact Goblin
 *  "host" when `attached`. */
function onBoard(
    card: OracleCard,
    attached: boolean,
    run: (state: GameState) => void
): void {
    const def = definitionOf(card);
    withTemporaryDefinition(expandDefinition(def), () =>
        withTemporaryDefinition(expandDefinition(HOST_BODY), () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(def.id, {
                                id: "source",
                                controllerId: "p1",
                                ...(attached ? { attachedTo: "host" } : {}),
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(HOST_BODY.id, {
                                id: "host",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            beginApplyingStaticEffects(state, permanent(state, "source"));
            run(state);
        })
    );
}

const activatedIds = (state: GameState, id: string) =>
    getEffectiveActivatedAbilities(permanent(state, id)).map(
        (a) => a.ability.id
    );

describe("Sugar Coat on a board (CR 205.1a, 613.1)", () => {
    it("the host is a colorless Food artifact with one ability, and nothing else", () => {
        onBoard(SUGAR_COAT, true, (state) => {
            const host = permanent(state, "host");
            expect(host.types).toEqual(["Artifact"]);
            // CR 205.1a — the artifact types are replaced; the creature types
            // go with the card type.
            expect(host.subtypes).toEqual(["Food"]);
            expect(getEffectiveColors(host)).toEqual([]);
            expect(host.staticAbilities).toEqual([]);
            expect(activatedIds(state, "host")).toEqual(["test-aura-granted"]);
        });
    });

    it("its Aura stays on: a Food is a legal host (CR 704.5m)", () => {
        onBoard(SUGAR_COAT, true, (state) => {
            checkStateBasedActions(state);
            expect(permanent(state, "source").attachedTo).toBe("host");
        });
    });

    it("takes an attacker out of combat (CR 506.4)", () => {
        onBoard(SUGAR_COAT, true, (state) => {
            state.combat = {
                attackerIds: ["host"],
                blockerAssignments: {},
            } as unknown as GameState["combat"];
            checkStateBasedActions(state);
            expect(state.combat?.attackerIds).toEqual([]);
        });
    });

    it("gives everything back when it leaves", () => {
        onBoard(SUGAR_COAT, true, (state) => {
            stopApplyingStaticEffects(state, permanent(state, "source"));
            const host = permanent(state, "host");
            expect(host.types).toEqual(["Artifact", "Creature"]);
            expect(host.subtypes).toEqual(["Equipment", "Goblin"]);
            expect(getEffectiveColors(host)).toEqual(["R"]);
            expect(host.staticAbilities).toEqual(["flying"]);
            expect(activatedIds(state, "host")).toEqual(["test-is-host-ping"]);
        });
    });

    it("the clients read the same permanent", () => {
        onBoard(SUGAR_COAT, true, (state) => {
            const seen = projectPublicState(state, 1, "p2").players[1]!
                .battlefield[0]!;
            expect(seen.types).toEqual(["Artifact"]);
            expect(seen.subtypes).toEqual(["Food"]);
            expect(getEffectiveColors(seen)).toEqual([]);
        });
    });
});

describe("Frogify and its neighbours on a board", () => {
    it("a creature that was an artifact is a 1/1 blue Frog and no artifact", () => {
        onBoard(
            aura(
                "Enchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1."
            ),
            true,
            (state) => {
                const host = permanent(state, "host");
                expect(host.types).toEqual(["Creature"]);
                expect(host.subtypes).toEqual(["Frog"]);
                expect(getEffectiveColors(host)).toEqual(["U"]);
                expect(host.staticAbilities).toEqual([]);
                expect(activatedIds(state, "host")).toEqual([]);
                expect([
                    getEffectivePower(state, host),
                    getEffectiveToughness(state, host),
                ]).toEqual([1, 1]);
            }
        );
    });

    it("creature types alone leave the artifact and its artifact type", () => {
        onBoard(
            aura("Enchanted creature is a Demon Spirit."),
            true,
            (state) => {
                const host = permanent(state, "host");
                expect(host.types).toEqual(["Artifact", "Creature"]);
                expect(host.subtypes).toEqual(["Equipment", "Demon", "Spirit"]);
                expect(host.staticAbilities).toEqual(["flying"]);
            }
        );
    });
});

describe("Ygra, Eater of All on a board (CR 205.1b)", () => {
    it("the other creatures are Foods too, and Ygra is not", () => {
        onBoard(YGRA, false, (state) => {
            const host = permanent(state, "host");
            expect(host.types).toEqual(["Artifact", "Creature"]);
            expect(host.subtypes).toEqual(["Equipment", "Goblin", "Food"]);
            expect(host.staticAbilities).toEqual(["flying"]);
            expect(activatedIds(state, "host")).toEqual([
                "test-is-host-ping",
                "ygra-eater-of-all-granted",
            ]);
            expect(permanent(state, "source").subtypes).not.toContain("Food");
        });
    });

    it("counts a creature that dies as a Food (CR 603.10a)", () => {
        onBoard(YGRA, false, (state) => {
            recomputeContinuousEffects(state);
            removePermanentTo(state, "host", "graveyard");
            processPendingActionTriggers(state);
            expect(state.stack.map((i) => i.triggerSourceId)).toEqual([
                "source",
            ]);
        });
    });
});

describe("the order of two type changes (CR 613.7, 613.8a)", () => {
    const FROGIFY = aura(
        "Enchanted creature loses all abilities and is a blue Frog creature with base power and toughness 1/1."
    );
    const EVENING = setStatic(
        "All permanents are enchantments in addition to their other types."
    );

    /** `first` then `second` start applying; the Aura is on "host". */
    function inOrder(
        cards: readonly [OracleCard, OracleCard],
        run: (host: CardInstanceState) => void
    ): void {
        const defs = cards.map((card, i) => ({
            ...definitionOf(card),
            id: `test-is-order-${i}`,
        }));
        withTemporaryDefinition(expandDefinition(defs[0]!), () =>
            withTemporaryDefinition(expandDefinition(defs[1]!), () =>
                withTemporaryDefinition(expandDefinition(HOST_BODY), () => {
                    const state = makeState({
                        players: [
                            makePlayer("p1", {
                                battlefield: defs.map((def, i) =>
                                    makeInstance(def.id, {
                                        id: `s${i}`,
                                        controllerId: "p1",
                                        ...(def.subtypes?.includes("Aura")
                                            ? { attachedTo: "host" }
                                            : {}),
                                    })
                                ),
                            }),
                            makePlayer("p2", {
                                battlefield: [
                                    makeInstance(HOST_BODY.id, {
                                        id: "host",
                                        controllerId: "p2",
                                    }),
                                ],
                            }),
                        ],
                    });
                    beginApplyingStaticEffects(state, permanent(state, "s0"));
                    beginApplyingStaticEffects(state, permanent(state, "s1"));
                    run(permanent(state, "host"));
                })
            )
        );
    }

    it("a Frog that was a Food already is no Food; one that becomes a Food after is both", () => {
        inOrder([YGRA, FROGIFY], (host) => {
            expect(host.types).toEqual(["Creature"]);
            expect(host.subtypes).toEqual(["Frog"]);
        });
        inOrder([FROGIFY, YGRA], (host) => {
            expect([...host.types].sort()).toEqual(["Artifact", "Creature"]);
            // The type line has Artifact again, so its own artifact type shows.
            expect(host.subtypes).toEqual(["Equipment", "Frog", "Food"]);
        });
    });

    it("what is no longer a creature is out of Ygra's set at either timestamp", () => {
        for (const cards of [
            [YGRA, SUGAR_COAT],
            [SUGAR_COAT, YGRA],
        ] as const)
            inOrder(cards, (host) => {
                expect(host.types).toEqual(["Artifact"]);
                expect(
                    getEffectiveActivatedAbilities(host).map(
                        (a) => a.ability.id
                    )
                ).toEqual(["test-aura-granted"]);
            });
    });

    it('"All permanents" waits for no type change', () => {
        inOrder([EVENING, FROGIFY], (host) =>
            expect(host.types).toEqual(["Creature"])
        );
        inOrder([FROGIFY, EVENING], (host) =>
            expect(host.types).toEqual(["Creature", "Enchantment"])
        );
    });
});
