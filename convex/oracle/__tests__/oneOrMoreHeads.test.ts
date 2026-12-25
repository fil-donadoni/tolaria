// The shared trigger subject's BATCHED class (ADR 0182, issue #9786): "whenever
// one or more <objects> <verb>" and its player-side twin "whenever you
// attack". A batched subject fires ONCE per event, however many objects
// qualify (CR 603.2c), so each verb is offered the plural subject only where
// the engine already fires once per batch.
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole.
//  2. ONE SUBJECT, MANY VERBS — the same plural subject read behind every verb
//     that takes it, into the same scope and filter.
//  3. REFUSALS — a narrowing the verb's event does not snapshot, a noun the
//     plural grammar does not read, an anaphor a batch cannot name.
//  4. ENGINE — per verb, several qualifying objects in ONE batch fire the
//     compiled ability once, through the real trigger scan; the singular
//     twin fires once per object (CR 603.2c).

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import {
    headPronounReferent,
    triggerHeadRule,
} from "../grammar/shared/triggerHead";
import { readOneOrMoreSubject } from "../grammar/shared/triggerSubject";
import {
    matchOneOrMoreHead,
    ONE_OR_MORE_HEAD_VERBS,
} from "../grammar/shared/triggerSubjectHeads";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const RAZORKIN_HORDECALLER = oracleCard({
    oracleId: "3fc4bdf1-7da3-4f9f-806f-f82cd18ea65f",
    name: "Razorkin Hordecaller",
    manaCost: "{4}{R}",
    typeLine: "Creature — Human Clown Berserker",
    oracleText:
        "Haste\nWhenever you attack, create a 1/1 red Gremlin creature token.",
    power: "4",
    toughness: "4",
});
const SPIDER_MAN_2099 = oracleCard({
    oracleId: "c0280d66-699f-4139-828b-a0f79ae2d20d",
    name: "Spider-Man 2099, Miguel O'Hara",
    manaCost: "{4}{U}",
    typeLine: "Legendary Creature — Spider Human Hero",
    oracleText:
        "When Spider-Man 2099 enters, return up to one target creature to its owner's hand.\nWhenever one or more creatures you control deal combat damage to a player, draw a card.",
    power: "4",
    toughness: "4",
});
const GREAT_FIERCE_BEE = oracleCard({
    oracleId: "37f82ad8-4f0b-4b17-abcc-03f43d4fdf1c",
    name: "Great Fierce Bee",
    manaCost: "{2}{B}",
    typeLine: "Creature — Insect",
    oracleText:
        "Flying\nWhenever one or more other creatures die, scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
    power: "2",
    toughness: "2",
});
const VENGEFUL_TOWNSFOLK = oracleCard({
    oracleId: "c649d5ae-2f38-4737-8123-8069a2ba0bde",
    name: "Vengeful Townsfolk",
    manaCost: "{2}{W}",
    typeLine: "Creature — Human Citizen",
    oracleText:
        "Whenever one or more other creatures you control die, put a +1/+1 counter on this creature.",
    power: "3",
    toughness: "3",
});
const VALLEY_QUESTCALLER = oracleCard({
    oracleId: "81c509b2-3164-47e9-94b3-bdba0487d2f1",
    name: "Valley Questcaller",
    manaCost: "{1}{W}",
    typeLine: "Creature — Rabbit Warrior",
    oracleText:
        "Whenever one or more other Rabbits, Bats, Birds, and/or Mice you control enter, scry 1.\nOther Rabbits, Bats, Birds, and Mice you control get +1/+1.",
    power: "2",
    toughness: "3",
});

const GOLDENS: readonly (readonly [string, OracleCard, unknown])[] = [
    [
        "whenever you attack \u2014 the player's batched attack (CR 508.3d)",
        RAZORKIN_HORDECALLER,
        {
            manaCost: { R: 1, X: 4 },
            name: "Razorkin Hordecaller",
            oracleText:
                "Haste\nWhenever you attack, create a 1/1 red Gremlin creature token.",
            power: 4,
            staticAbilities: ["haste"],
            subtypes: ["Human", "Clown", "Berserker"],
            toughness: 4,
            triggerDescriptors: [
                {
                    effects: [
                        {
                            controller: "controller",
                            op: "createToken",
                            token: {
                                colors: ["R"],
                                name: "Gremlin",
                                power: 1,
                                subtypes: ["Gremlin"],
                                toughness: 1,
                                types: ["Creature"],
                            },
                        },
                    ],
                    head: {
                        kind: "attacks",
                        oncePerEventBatch: true,
                        scope: "yours",
                    },
                    id: "razorkin-hordecaller-trigger",
                    oracleText:
                        "Whenever you attack, create a 1/1 red Gremlin creature token.",
                },
            ],
            types: ["Creature"],
        },
    ],
    [
        "one or more creatures you control deal combat damage to a player (CR 510.2 + 603.2c)",
        SPIDER_MAN_2099,
        {
            manaCost: { U: 1, X: 4 },
            name: "Spider-Man 2099, Miguel O'Hara",
            oracleText:
                "When Spider-Man 2099 enters, return up to one target creature to its owner's hand.\nWhenever one or more creatures you control deal combat damage to a player, draw a card.",
            power: 4,
            subtypes: ["Spider", "Human", "Hero"],
            supertypes: ["Legendary"],
            toughness: 4,
            triggerDescriptors: [
                {
                    effects: [
                        { op: "moveZone", target: { target: 0 }, to: "hand" },
                    ],
                    head: { kind: "entered", scope: "self" },
                    id: "spider-man-2099-miguel-o-hara-trigger",
                    oracleText:
                        "When Spider-Man 2099 enters, return up to one target creature to its owner's hand.",
                    targetRequirement: {
                        count: { max: 1, min: 0 },
                        type: "Creature",
                    },
                },
                {
                    effects: [{ count: 1, op: "draw", player: "controller" }],
                    head: {
                        combat: true,
                        kind: "damage-dealt",
                        oncePerEventBatch: true,
                        recipient: "player",
                        source: "yours",
                        sourceFilter: { types: ["Creature"] },
                    },
                    id: "spider-man-2099-miguel-o-hara-trigger-2",
                    oracleText:
                        "Whenever one or more creatures you control deal combat damage to a player, draw a card.",
                },
            ],
            types: ["Creature"],
        },
    ],
    [
        "one or more other creatures die, any controller (CR 700.4 + 603.2c)",
        GREAT_FIERCE_BEE,
        {
            manaCost: { B: 1, X: 2 },
            name: "Great Fierce Bee",
            oracleText:
                "Flying\nWhenever one or more other creatures die, scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
            power: 2,
            staticAbilities: ["flying"],
            subtypes: ["Insect"],
            toughness: 2,
            triggerDescriptors: [
                {
                    effects: [
                        {
                            count: 1,
                            destination: "library-bottom",
                            op: "scryReorder",
                            player: "controller",
                        },
                    ],
                    head: {
                        kind: "died",
                        oncePerEventBatch: true,
                        scope: "any-other",
                    },
                    id: "great-fierce-bee-trigger",
                    oracleText:
                        "Whenever one or more other creatures die, scry 1.",
                },
            ],
            types: ["Creature"],
        },
    ],
    [
        "one or more other creatures you control die (CR 700.4 + 603.2c)",
        VENGEFUL_TOWNSFOLK,
        {
            manaCost: { W: 1, X: 2 },
            name: "Vengeful Townsfolk",
            oracleText:
                "Whenever one or more other creatures you control die, put a +1/+1 counter on this creature.",
            power: 3,
            subtypes: ["Human", "Citizen"],
            toughness: 3,
            triggerDescriptors: [
                {
                    effects: [
                        {
                            action: "add",
                            count: 1,
                            counter: "+1/+1",
                            op: "counters",
                            target: { ref: "$source" },
                        },
                    ],
                    head: {
                        kind: "died",
                        oncePerEventBatch: true,
                        scope: "another-yours",
                    },
                    id: "vengeful-townsfolk-trigger",
                    oracleText:
                        "Whenever one or more other creatures you control die, put a +1/+1 counter on this creature.",
                },
            ],
            types: ["Creature"],
        },
    ],
    [
        "one or more other <plural subtype list> you control enter (CR 603.6a + 205.3 + 603.2c)",
        VALLEY_QUESTCALLER,
        {
            compiledStaticEffects: [
                {
                    filter: {
                        controllerRelation: "you",
                        excludeSource: true,
                        subtypes: ["Rabbit", "Bat", "Bird", "Mouse"],
                        types: ["Creature"],
                    },
                    kind: "pt-buff",
                    power: 1,
                    toughness: 1,
                },
            ],
            manaCost: { W: 1, X: 1 },
            name: "Valley Questcaller",
            oracleText:
                "Whenever one or more other Rabbits, Bats, Birds, and/or Mice you control enter, scry 1.\nOther Rabbits, Bats, Birds, and Mice you control get +1/+1.",
            power: 2,
            subtypes: ["Rabbit", "Warrior"],
            toughness: 3,
            triggerDescriptors: [
                {
                    effects: [
                        {
                            count: 1,
                            destination: "library-bottom",
                            op: "scryReorder",
                            player: "controller",
                        },
                    ],
                    head: {
                        filter: {
                            subtypes: ["Rabbit", "Bat", "Bird", "Mouse"],
                        },
                        kind: "entered",
                        oncePerEventBatch: true,
                        scope: "another-yours",
                    },
                    id: "valley-questcaller-trigger",
                    oracleText:
                        "Whenever one or more other Rabbits, Bats, Birds, and/or Mice you control enter, scry 1.",
                },
            ],
            types: ["Creature"],
        },
    ],
];

describe("one-or-more trigger subject — golden fixtures (CR 603.2c)", () => {
    it.each(GOLDENS)("%s", (_form, card, expected) => {
        const outcome = compileCard(card);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });
});

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("one-or-more trigger subject — one subject, every verb that takes it", () => {
    it('reads the plural subject once: noun, controller, "other"', () => {
        expect(
            readOneOrMoreSubject("one or more other Goblins you control")
        ).toEqual({
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
        expect(
            readOneOrMoreSubject("one or more creatures your opponents control")
        ).toEqual({ scope: "opponents", filter: { types: ["Creature"] } });
        expect(
            readOneOrMoreSubject("one or more Ninjas and/or Rogues you control")
        ).toEqual({ scope: "yours", filter: { subtypes: ["Ninja", "Rogue"] } });
        expect(readOneOrMoreSubject("one or more creature tokens")).toEqual({
            scope: "any",
            filter: { types: ["Creature"], isToken: true },
        });
    });

    it("offers the same subject to four verbs, each head batched", () => {
        const subject = "Whenever one or more creatures you control";
        expect(head(`${subject} enter`)).toEqual({
            kind: "enters",
            scope: "yours",
            creaturesOnly: true,
            filter: { types: ["Creature"] },
            oneOrMore: true,
        });
        expect(head(`${subject} die`)).toEqual({
            kind: "dies",
            scope: "yours",
            oneOrMore: true,
        });
        expect(head(`${subject} attack`)).toEqual({
            kind: "attacks",
            scope: "yours",
            oneOrMore: true,
        });
        expect(head(`${subject} deal combat damage to a player`)).toEqual({
            kind: "damage-dealt",
            source: "creature-yours",
            recipient: "player",
            combat: true,
            oneOrMore: true,
        });
    });

    it("carries a subtype narrowing behind every verb whose event snapshots it", () => {
        const subject = "Whenever one or more Birds you control";
        expect(head(`${subject} enter`)).toEqual({
            kind: "enters",
            scope: "yours",
            creaturesOnly: false,
            filter: { subtypes: ["Bird"] },
            oneOrMore: true,
        });
        expect(head(`${subject} die`)).toEqual({
            kind: "dies",
            scope: "yours",
            filter: { subtypes: ["Bird"] },
            oneOrMore: true,
        });
        // Kastral, the Windcrested.
        expect(head(`${subject} deal combat damage to a player`)).toEqual({
            kind: "damage-dealt",
            source: "creature-yours",
            recipient: "player",
            combat: true,
            sourceFilter: { subtypes: ["Bird"] },
            oneOrMore: true,
        });
    });

    it("reads the batched attack on both sides: the creatures' words and the player's (CR 508.3d)", () => {
        const batched = { kind: "attacks", scope: "yours", oneOrMore: true };
        // Ancestor Dragon, Shriekwood Devourer, Razorkin Hordecaller.
        expect(
            head("Whenever one or more creatures you control attack")
        ).toEqual(batched);
        expect(head("Whenever you attack with one or more creatures")).toEqual(
            batched
        );
        expect(head("Whenever you attack")).toEqual(batched);
    });

    it("reads what the player attacks with as the batched attack's subject (CR 508.3d)", () => {
        // Hired Claw, Mordor Trebuchet.
        const pairs = [
            ["Lizards", ["Lizard"]],
            ["Goblins and/or Orcs", ["Goblin", "Orc"]],
        ] as const;
        for (const [objects, subtypes] of pairs) {
            const read = head(
                `Whenever you attack with one or more ${objects}`
            );
            expect(read).toEqual({
                kind: "attacks",
                scope: "yours",
                filter: { subtypes },
                oneOrMore: true,
            });
            expect(read).toEqual(
                head(`Whenever one or more ${objects} you control attack`)
            );
        }
    });

    it("offers one plural subject to every batched verb in the frame", () => {
        expect(ONE_OR_MORE_HEAD_VERBS.length).toBeGreaterThanOrEqual(3);
        for (const verb of ONE_OR_MORE_HEAD_VERBS)
            expect(
                matchOneOrMoreHead(
                    `Whenever one or more creatures you control ${verb}`
                ),
                verb
            ).not.toBeNull();
    });
});

/** A one-line probe card carrying `line`. */
const probe = (line: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}",
            typeLine: "Enchantment",
            oracleText: line,
            power: undefined,
            toughness: undefined,
        })
    );

describe("one-or-more trigger subject — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // CR 205.3 — an irregular plural no fixture has measured.
        [
            "an unmeasured irregular plural the player attacks with",
            "Whenever you attack with one or more Elves",
        ],
        // The declaration carries the attackers' type line, nothing else.
        [
            "a supertype the player attacks with (Amazing Alliance)",
            "Whenever you attack with one or more legendary creatures",
        ],
        [
            "a negated subtype the player attacks with (Anim Pakal)",
            "Whenever you attack with one or more non-Gnome creatures",
        ],
        [
            "a power bound the player attacks with (Jolene)",
            "Whenever you attack with one or more creatures with power 4 or greater",
        ],
        [
            "a keyword the player attacks with (Lulu)",
            "Whenever you attack with one or more other creatures with flying",
        ],
        [
            "a counter clause the player attacks with (Metropolis Angel)",
            "Whenever you attack with one or more creatures with counters on them",
        ],
        // CR 603.2c — a threshold on the declaration is not "one or more".
        [
            "a count the player attacks with (Spinneret and Spiderling)",
            "Whenever you attack with two or more Spiders",
        ],
        // The died event snapshots no token flag.
        [
            "nontoken behind die",
            "Whenever one or more nontoken creatures you control die",
        ],
        // The combat-damage head takes only your creatures.
        [
            "combat damage by an opponent's creatures",
            "Whenever one or more creatures your opponents control deal combat damage to a player",
        ],
        // A plural spelled as its singular says nothing of its number.
        [
            "an invariant plural",
            "Whenever one or more Merfolk you control enter",
        ],
        // Two card types on one noun.
        [
            "a two-type noun",
            "Whenever one or more artifact creatures you control enter",
        ],
        // A plural controller nobody prints on a batched verb.
        [
            "an opponent's, singular",
            "Whenever one or more creatures an opponent controls die",
        ],
        // The player attacking a narrower defender.
        ["a narrowed defender", "Whenever you attack a player"],
        // "and" names objects that are all the subtypes at once.
        [
            'an "and" list',
            "Whenever one or more Humans and Warriors you control enter",
        ],
    ])("%s is not read", (_label, span) => {
        expect(head(span)).toBeNull();
    });

    it('a batched head names no object for "it" (CR 608.2h)', () => {
        // The per-creature twins name the attacker / the creature dealing
        // damage; the batched heads name a set.
        expect(
            headPronounReferent(
                head("Whenever a creature you control attacks")!
            )
        ).toBe("combatant");
        for (const span of [
            "Whenever you attack",
            "Whenever one or more creatures you control attack",
            "Whenever one or more creatures you control deal combat damage to a player",
        ])
            expect(headPronounReferent(head(span)!), span).toBeNull();
    });

    it.each([
        // CR 608.2h — the batch names no one creature for "it".
        "Whenever one or more creatures you control deal combat damage to a player, put a +1/+1 counter on it.",
        // "that creature" behind a batch is a guess among the set.
        "Whenever one or more creatures you control attack, that creature gets +1/+0 until end of turn.",
        // "that much" would read the first event of the batch.
        "Whenever one or more creatures you control deal combat damage to a player, you gain that much life.",
        // "that card" names one card; the batch put several there.
        "Whenever one or more creatures you control die, return that card to its owner's hand.",
    ])("%s", (line) => {
        expect(probe(line).state).toBe("unparsed");
    });
});

// ── Engine half ────────────────────────────────────────────────────────────

/** Registers `card`'s compiled definition and puts it on p1's battlefield
 *  beside two bears of p1's. */
function board(card: OracleCard, id: string): GameState {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    const definition = {
        ...outcome.definition,
        id: `test-9786-${id}`,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    const source = makeInstance(definition.id, {
        id,
        controllerId: "p1",
        ownerId: "p1",
    });
    const bear = (bearId: string) =>
        makeInstance(getCardByName("Grizzly Bears").id, {
            id: bearId,
            controllerId: "p1",
            ownerId: "p1",
        });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [source, bear("b1"), bear("b2")],
            }),
            makePlayer("p2", { battlefield: [] }),
        ],
    });
}

/** A one-line probe creature, so the singular twin of each head. */
const twin = (oracleText: string) => oracleCard({ name: "Twin", oracleText });

const combatDamage = (sourceInstanceId: string): GameEvent => ({
    type: "DAMAGE_DEALT",
    sourceInstanceId,
    sourceControllerId: "p1",
    target: { type: "player", id: "p2" },
    amount: 2,
    isCombat: true,
    sourceTypes: ["Creature"],
});

const died = (creatureInstanceId: string): GameEvent => ({
    type: "CREATURE_DIED",
    creatureInstanceId,
    creatureControllerId: "p1",
    creatureTypes: ["Creature"],
    creaturePower: 2,
    creatureToughness: 2,
    damagedBySources: [],
});

const enteredRabbit = (instanceId: string): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId,
    controllerId: "p1",
    types: ["Creature"],
    subtypes: ["Rabbit"],
});

const attack: GameEvent = {
    type: "ATTACKERS_DECLARED",
    attackingPlayerId: "p1",
    attackerIds: ["b1", "b2"],
};

describe("one-or-more trigger subject — one firing per batch, per verb (CR 603.2c)", () => {
    it("deal combat damage: two creatures in one damage step fire it once; the singular head twice (CR 510.2)", () => {
        const events = [combatDamage("b1"), combatDamage("b2")];
        expect(
            collectTriggers(board(SPIDER_MAN_2099, "spidey"), events)
        ).toHaveLength(1);
        expect(
            collectTriggers(
                board(
                    twin(
                        "Whenever a creature you control deals combat damage to a player, draw a card."
                    ),
                    "twin-damage"
                ),
                events
            )
        ).toHaveLength(2);
    });

    it("attack: one declaration of two attackers fires it once; the per-creature head twice (CR 508.3d, 508.3a)", () => {
        expect(
            collectTriggers(board(RAZORKIN_HORDECALLER, "razorkin"), [attack])
        ).toHaveLength(1);
        expect(
            collectTriggers(
                board(
                    twin(
                        "Whenever a creature you control attacks, draw a card."
                    ),
                    "twin-attack"
                ),
                [attack]
            )
        ).toHaveLength(2);
    });

    it("die: two of your creatures dying at once fire it once; the singular head twice (CR 700.4)", () => {
        const events = [died("b1"), died("b2")];
        expect(
            collectTriggers(board(VENGEFUL_TOWNSFOLK, "townsfolk"), events)
        ).toHaveLength(1);
        expect(
            collectTriggers(
                board(
                    twin(
                        "Whenever another creature you control dies, draw a card."
                    ),
                    "twin-die"
                ),
                events
            )
        ).toHaveLength(2);
    });

    it("enter: two Rabbits entering at once fire it once; the singular head twice (CR 603.6a)", () => {
        const events = [enteredRabbit("b1"), enteredRabbit("b2")];
        expect(
            collectTriggers(board(VALLEY_QUESTCALLER, "questcaller"), events)
        ).toHaveLength(1);
        expect(
            collectTriggers(
                board(
                    twin(
                        "Whenever another Rabbit you control enters, draw a card."
                    ),
                    "twin-enter"
                ),
                events
            )
        ).toHaveLength(2);
    });
});
