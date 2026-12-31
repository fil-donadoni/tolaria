// Trigger heads over spells and objects by colour, type and player (issue #14450).
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole: the
//     cast head's spell class (`readCastSpellFilter`) behind each caster, the
//     sacrifice head's object and the enters head's colour (the shared trigger
//     subject).
//  2. SHARED — the subject phrase read once, behind enters, dies and
//     sacrifice; the colour adjective behind cast and enters.
//  3. REFUSED — the neighbours no reader spells stay `unparsed`.
//  4. ENGINE — the colour the entering permanent has is snapshotted on its
//     event (CR 105.2), the colourless cast head fires on a colourless spell
//     only, and the sacrifice head fires on another Eldrazi only.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CardDefinition,
    GameEvent,
    PermanentView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { emitPermanentEntered, type GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

// you cast a <card type> spell
const PATCHWORK_AUTOMATON: OracleCard = {
    oracleId: "0ba86a50-13df-4b26-8b3a-9e3917ff850f",
    name: "Patchwork Automaton",
    manaCost: "{2}",
    typeLine: "Artifact Creature — Construct",
    oracleText:
        "Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)\nWhenever you cast an artifact spell, put a +1/+1 counter on this creature.",
    power: "1",
    toughness: "1",
    layout: "normal",
};
const PATCHWORK_AUTOMATON_DEFINITION = {
    manaCost: { X: 2 },
    name: "Patchwork Automaton",
    oracleText:
        "Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)\nWhenever you cast an artifact spell, put a +1/+1 counter on this creature.",
    power: 1,
    staticAbilities: ["ward {2}"],
    subtypes: ["Construct"],
    toughness: 1,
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
                filter: { types: ["Artifact"] },
                kind: "spell-cast",
                scope: "you",
            },
            id: "patchwork-automaton-trigger",
            oracleText:
                "Whenever you cast an artifact spell, put a +1/+1 counter on this creature.",
        },
    ],
    types: ["Artifact", "Creature"],
};

// you cast a colorless spell; another colorless creature you control enters
const GLARING_FLESHRAKER: OracleCard = {
    oracleId: "0ffce5e0-6b1d-4d1a-9318-1a1a219df532",
    name: "Glaring Fleshraker",
    manaCost: "{2}{C}",
    typeLine: "Creature — Eldrazi Drone",
    oracleText:
        'Whenever you cast a colorless spell, create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."\nWhenever another colorless creature you control enters, this creature deals 1 damage to each opponent.',
    power: "2",
    toughness: "2",
    layout: "normal",
};
const GLARING_FLESHRAKER_DEFINITION = {
    manaCost: { C: 1, X: 2 },
    name: "Glaring Fleshraker",
    oracleText:
        'Whenever you cast a colorless spell, create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."\nWhenever another colorless creature you control enters, this creature deals 1 damage to each opponent.',
    power: 2,
    subtypes: ["Eldrazi", "Drone"],
    toughness: 2,
    triggerDescriptors: [
        {
            effects: [
                {
                    controller: "controller",
                    op: "createToken",
                    token: {
                        activatedAbilities: [
                            {
                                cost: { sacrifice: true },
                                id: "eldrazi-spawn-token-ability",
                                manaProduced: { C: 1 },
                                oracleText: "Sacrifice this token: Add {C}.",
                                useStack: false,
                            },
                        ],
                        colors: [],
                        name: "Eldrazi Spawn",
                        power: 0,
                        subtypes: ["Eldrazi", "Spawn"],
                        toughness: 1,
                        types: ["Creature"],
                    },
                },
            ],
            head: {
                filter: { excludeColors: ["W", "U", "B", "R", "G"] },
                kind: "spell-cast",
                scope: "you",
            },
            id: "glaring-fleshraker-trigger",
            oracleText:
                'Whenever you cast a colorless spell, create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
        },
        {
            effects: [
                { amount: 1, op: "dealDamage", to: { player: "opponent" } },
            ],
            head: {
                filter: {
                    excludeColors: ["W", "U", "B", "R", "G"],
                    types: ["Creature"],
                },
                kind: "entered",
                scope: "another-yours",
            },
            id: "glaring-fleshraker-trigger-2",
            oracleText:
                "Whenever another colorless creature you control enters, this creature deals 1 damage to each opponent.",
        },
    ],
    types: ["Creature"],
};

// you cast a <subtype> or <subtype> spell
const KAMI_OF_THE_PAINTED_ROAD: OracleCard = {
    oracleId: "1335c655-35f5-4561-8e12-d79124e52ce6",
    name: "Kami of the Painted Road",
    manaCost: "{4}{W}",
    typeLine: "Creature — Spirit",
    oracleText:
        "Whenever you cast a Spirit or Arcane spell, this creature gains protection from the color of your choice until end of turn.",
    power: "3",
    toughness: "3",
    layout: "normal",
};
const KAMI_OF_THE_PAINTED_ROAD_DEFINITION = {
    manaCost: { W: 1, X: 4 },
    name: "Kami of the Painted Road",
    oracleText:
        "Whenever you cast a Spirit or Arcane spell, this creature gains protection from the color of your choice until end of turn.",
    power: 3,
    subtypes: ["Spirit"],
    toughness: 3,
    triggerDescriptors: [
        {
            effects: [
                {
                    modes: [
                        {
                            color: "W",
                            effects: [
                                {
                                    ability: "protection from white",
                                    duration: { phase: "end-of-turn" },
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                },
                            ],
                            id: "protection-white",
                            label: "Protection from white",
                        },
                        {
                            color: "U",
                            effects: [
                                {
                                    ability: "protection from blue",
                                    duration: { phase: "end-of-turn" },
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                },
                            ],
                            id: "protection-blue",
                            label: "Protection from blue",
                        },
                        {
                            color: "B",
                            effects: [
                                {
                                    ability: "protection from black",
                                    duration: { phase: "end-of-turn" },
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                },
                            ],
                            id: "protection-black",
                            label: "Protection from black",
                        },
                        {
                            color: "R",
                            effects: [
                                {
                                    ability: "protection from red",
                                    duration: { phase: "end-of-turn" },
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                },
                            ],
                            id: "protection-red",
                            label: "Protection from red",
                        },
                        {
                            color: "G",
                            effects: [
                                {
                                    ability: "protection from green",
                                    duration: { phase: "end-of-turn" },
                                    op: "grantAbility",
                                    target: { ref: "$source" },
                                },
                            ],
                            id: "protection-green",
                            label: "Protection from green",
                        },
                    ],
                    op: "optionChoice",
                    prompt: "Choose a color (Kami of the Painted Road).",
                },
            ],
            head: {
                filter: { subtypes: ["Spirit", "Arcane"] },
                kind: "spell-cast",
                scope: "you",
            },
            id: "kami-of-the-painted-road-trigger",
            oracleText:
                "Whenever you cast a Spirit or Arcane spell, this creature gains protection from the color of your choice until end of turn.",
        },
    ],
    types: ["Creature"],
};

// you cast a spell with mana value N or greater
const SPIDER_MANIFESTATION: OracleCard = {
    oracleId: "8281f2b9-e81b-48da-812a-8713b2adf8ab",
    name: "Spider Manifestation",
    manaCost: "{1}{R/G}",
    typeLine: "Creature — Spider Avatar",
    oracleText:
        "Reach\n{T}: Add {R} or {G}.\nWhenever you cast a spell with mana value 4 or greater, untap this creature.",
    power: "2",
    toughness: "2",
    layout: "normal",
};
const SPIDER_MANIFESTATION_DEFINITION = {
    activatedAbilities: [
        {
            cost: { tap: true },
            id: "spider-manifestation-mana",
            manaChoices: [{ R: 1 }, { G: 1 }],
            oracleText: "{T}: Add {R} or {G}.",
            useStack: false,
        },
    ],
    manaCost: { X: 1, hybrid: [["R", "G"]] },
    name: "Spider Manifestation",
    oracleText:
        "Reach\n{T}: Add {R} or {G}.\nWhenever you cast a spell with mana value 4 or greater, untap this creature.",
    power: 2,
    staticAbilities: ["reach"],
    subtypes: ["Spider", "Avatar"],
    toughness: 2,
    triggerDescriptors: [
        {
            effects: [
                { action: "untap", op: "tapUntap", target: { ref: "$source" } },
            ],
            head: {
                filter: { manaValueAtLeast: 4 },
                kind: "spell-cast",
                scope: "you",
            },
            id: "spider-manifestation-trigger",
            oracleText:
                "Whenever you cast a spell with mana value 4 or greater, untap this creature.",
        },
    ],
    types: ["Creature"],
};

// a player casts a <non-type> spell; they = the caster
const MAI_SCORNFUL_STRIKER: OracleCard = {
    oracleId: "953a2bd3-5bca-41fc-8785-66b2d7fa381a",
    name: "Mai, Scornful Striker",
    manaCost: "{1}{B}",
    typeLine: "Legendary Creature — Human Noble Ally",
    oracleText:
        "First strike\nWhenever a player casts a noncreature spell, they lose 2 life.",
    power: "2",
    toughness: "2",
    layout: "normal",
};
const MAI_SCORNFUL_STRIKER_DEFINITION = {
    manaCost: { B: 1, X: 1 },
    name: "Mai, Scornful Striker",
    oracleText:
        "First strike\nWhenever a player casts a noncreature spell, they lose 2 life.",
    power: 2,
    staticAbilities: ["first strike"],
    subtypes: ["Human", "Noble", "Ally"],
    supertypes: ["Legendary"],
    toughness: 2,
    triggerDescriptors: [
        {
            effects: [
                { amount: 2, op: "loseLife", player: { ref: "$event.caster" } },
            ],
            head: {
                filter: { excludeTypes: ["Creature"] },
                kind: "spell-cast",
                scope: "any",
            },
            id: "mai-scornful-striker-trigger",
            oracleText:
                "Whenever a player casts a noncreature spell, they lose 2 life.",
        },
    ],
    types: ["Creature"],
};

// an opponent casts a <card type> spell
const CITANUL_DRUID: OracleCard = {
    oracleId: "0d292575-c4ff-427a-953a-abc89e40caa6",
    name: "Citanul Druid",
    manaCost: "{1}{G}",
    typeLine: "Creature — Human Druid",
    oracleText:
        "Whenever an opponent casts an artifact spell, put a +1/+1 counter on this creature.",
    power: "1",
    toughness: "1",
    layout: "normal",
};
const CITANUL_DRUID_DEFINITION = {
    manaCost: { G: 1, X: 1 },
    name: "Citanul Druid",
    oracleText:
        "Whenever an opponent casts an artifact spell, put a +1/+1 counter on this creature.",
    power: 1,
    subtypes: ["Human", "Druid"],
    toughness: 1,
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
                filter: { types: ["Artifact"] },
                kind: "spell-cast",
                scope: "opponent",
            },
            id: "citanul-druid-trigger",
            oracleText:
                "Whenever an opponent casts an artifact spell, put a +1/+1 counter on this creature.",
        },
    ],
    types: ["Creature"],
};

// an opponent casts a <colour> or <colour> spell
const SNAKE_PIT: OracleCard = {
    oracleId: "115bd33d-4875-4014-ae9f-0052f5acdbb2",
    name: "Snake Pit",
    manaCost: "{3}{G}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever an opponent casts a blue or black spell, you may create a 1/1 green Snake creature token.",
    layout: "normal",
};
const SNAKE_PIT_DEFINITION = {
    manaCost: { G: 1, X: 3 },
    name: "Snake Pit",
    oracleText:
        "Whenever an opponent casts a blue or black spell, you may create a 1/1 green Snake creature token.",
    triggerDescriptors: [
        {
            effects: [
                {
                    bind: "$may1",
                    op: "mayPay",
                    player: "controller",
                    prompt: "Create a 1/1 green Snake creature token?",
                },
                {
                    op: "if",
                    predicate: { binding: "$may1" },
                    then: [
                        {
                            controller: "controller",
                            op: "createToken",
                            token: {
                                colors: ["G"],
                                name: "Snake",
                                power: 1,
                                subtypes: ["Snake"],
                                toughness: 1,
                                types: ["Creature"],
                            },
                        },
                    ],
                },
            ],
            head: {
                filter: { colors: ["U", "B"] },
                kind: "spell-cast",
                scope: "opponent",
            },
            id: "snake-pit-trigger",
            oracleText:
                "Whenever an opponent casts a blue or black spell, you may create a 1/1 green Snake creature token.",
        },
    ],
    types: ["Enchantment"],
};

// you sacrifice another <subtype>; when you cast this spell
const WRITHING_CHRYSALIS: OracleCard = {
    oracleId: "d27bebc9-348d-4b8e-816a-a4da66fb5618",
    name: "Writhing Chrysalis",
    manaCost: "{2}{R}{G}",
    typeLine: "Creature — Eldrazi Drone",
    oracleText:
        'Devoid (This card has no color.)\nWhen you cast this spell, create two 0/1 colorless Eldrazi Spawn creature tokens with "Sacrifice this token: Add {C}."\nReach\nWhenever you sacrifice another Eldrazi, put a +1/+1 counter on this creature.',
    power: "2",
    toughness: "3",
    layout: "normal",
};
const WRITHING_CHRYSALIS_DEFINITION = {
    manaCost: { G: 1, R: 1, X: 2 },
    name: "Writhing Chrysalis",
    oracleText:
        'Devoid (This card has no color.)\nWhen you cast this spell, create two 0/1 colorless Eldrazi Spawn creature tokens with "Sacrifice this token: Add {C}."\nReach\nWhenever you sacrifice another Eldrazi, put a +1/+1 counter on this creature.',
    power: 2,
    staticAbilities: ["devoid", "reach"],
    subtypes: ["Eldrazi", "Drone"],
    toughness: 3,
    triggerDescriptors: [
        {
            effects: [
                {
                    controller: "controller",
                    count: 2,
                    op: "createToken",
                    token: {
                        activatedAbilities: [
                            {
                                cost: { sacrifice: true },
                                id: "eldrazi-spawn-token-ability",
                                manaProduced: { C: 1 },
                                oracleText: "Sacrifice this token: Add {C}.",
                                useStack: false,
                            },
                        ],
                        colors: [],
                        name: "Eldrazi Spawn",
                        power: 0,
                        subtypes: ["Eldrazi", "Spawn"],
                        toughness: 1,
                        types: ["Creature"],
                    },
                },
            ],
            head: { kind: "spell-cast", scope: "self" },
            id: "writhing-chrysalis-trigger",
            oracleText:
                'When you cast this spell, create two 0/1 colorless Eldrazi Spawn creature tokens with "Sacrifice this token: Add {C}."',
        },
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
                filter: { subtypes: ["Eldrazi"] },
                kind: "sacrificed",
                scope: "another-yours",
            },
            id: "writhing-chrysalis-trigger-2",
            oracleText:
                "Whenever you sacrifice another Eldrazi, put a +1/+1 counter on this creature.",
        },
    ],
    types: ["Creature"],
};

// another <colour> creature you control enters
const SAGES_ROW_DENIZEN: OracleCard = {
    oracleId: "fc59aa9a-3abd-4479-a63e-ef0eeb35b5f2",
    name: "Sage's Row Denizen",
    manaCost: "{2}{U}",
    typeLine: "Creature — Vedalken Wizard",
    oracleText:
        "Whenever another blue creature you control enters, target player mills two cards.",
    power: "2",
    toughness: "3",
    layout: "normal",
};
const SAGES_ROW_DENIZEN_DEFINITION = {
    manaCost: { U: 1, X: 2 },
    name: "Sage's Row Denizen",
    oracleText:
        "Whenever another blue creature you control enters, target player mills two cards.",
    power: 2,
    subtypes: ["Vedalken", "Wizard"],
    toughness: 3,
    triggerDescriptors: [
        {
            effects: [{ count: 2, op: "mill", player: { target: 0 } }],
            head: {
                filter: { colors: ["U"], types: ["Creature"] },
                kind: "entered",
                scope: "another-yours",
            },
            id: "sage-s-row-denizen-trigger",
            oracleText:
                "Whenever another blue creature you control enters, target player mills two cards.",
            targetRequirement: { count: 1, type: "player" },
        },
    ],
    types: ["Creature"],
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
    return outcome.definition;
}

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Head Probe",
            manaCost: "{1}{B}",
            typeLine: "Creature — Human",
            oracleText,
            power: "2",
            toughness: "2",
        })
    );
}

function headOf(oracleText: string): unknown {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
    return outcome.definition.triggerDescriptors?.[0]?.head;
}

describe("cast / sacrifice / enters heads by colour, type and player — goldens (CR 603.2)", () => {
    it.each([
        [
            "Patchwork Automaton",
            PATCHWORK_AUTOMATON,
            PATCHWORK_AUTOMATON_DEFINITION,
        ],
        [
            "Glaring Fleshraker",
            GLARING_FLESHRAKER,
            GLARING_FLESHRAKER_DEFINITION,
        ],
        [
            "Kami of the Painted Road",
            KAMI_OF_THE_PAINTED_ROAD,
            KAMI_OF_THE_PAINTED_ROAD_DEFINITION,
        ],
        [
            "Spider Manifestation",
            SPIDER_MANIFESTATION,
            SPIDER_MANIFESTATION_DEFINITION,
        ],
        [
            "Mai, Scornful Striker",
            MAI_SCORNFUL_STRIKER,
            MAI_SCORNFUL_STRIKER_DEFINITION,
        ],
        ["Citanul Druid", CITANUL_DRUID, CITANUL_DRUID_DEFINITION],
        ["Snake Pit", SNAKE_PIT, SNAKE_PIT_DEFINITION],
        [
            "Writhing Chrysalis",
            WRITHING_CHRYSALIS,
            WRITHING_CHRYSALIS_DEFINITION,
        ],
        ["Sage's Row Denizen", SAGES_ROW_DENIZEN, SAGES_ROW_DENIZEN_DEFINITION],
    ] as const)("compiles %s whole", (_name, card, definition) => {
        const outcome = compileCard(card);
        expect(outcome.state).toBe("ready");
        expect(sortKeys(compiled(card))).toEqual(sortKeys(definition));
    });

    it.each([
        // CR 105.2c — a colourless spell has none of the five colours.
        [
            "Whenever an opponent casts a colorless spell, you gain 1 life.",
            {
                kind: "spell-cast",
                scope: "opponent",
                filter: { excludeColors: ["W", "U", "B", "R", "G"] },
            },
        ],
        // CR 105.2b — multicolored is a count of colours, two or more.
        [
            "Whenever a player casts a multicolored spell, you gain 1 life.",
            {
                kind: "spell-cast",
                scope: "any",
                filter: { colorCountAtLeast: 2 },
            },
        ],
        // CR 202.3e — the bound beside a class: both narrow the one spell.
        [
            "Whenever you cast a noncreature spell with mana value 3 or greater, you gain 1 life.",
            {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: ["Creature"], manaValueAtLeast: 3 },
            },
        ],
        [
            "Whenever a player casts a spell with mana value 3 or less, you gain 1 life.",
            {
                kind: "spell-cast",
                scope: "any",
                filter: { manaValueAtMost: 3 },
            },
        ],
        // Two classes on different fields: either, as `any`.
        [
            "Whenever you cast a creature or Spacecraft spell, you gain 1 life.",
            {
                kind: "spell-cast",
                scope: "you",
                filter: {
                    any: [
                        { types: ["Creature"] },
                        { subtypes: ["Spacecraft"] },
                    ],
                },
            },
        ],
        // CR 701.21a + CR 109.2 — "another" excludes the source.
        [
            "Whenever you sacrifice another permanent, you gain 1 life.",
            { kind: "sacrificed", scope: "another-yours" },
        ],
    ])("reads %s", (text, head) => {
        expect(headOf(text)).toEqual(head);
    });
});

describe("the shared pieces, read once behind each head", () => {
    // CR 109.2 — the trigger subject "another Eldrazi" narrows the enters,
    // dies and sacrifice heads alike.
    it.each([
        [
            "Whenever another Eldrazi you control enters, you gain 1 life.",
            "another-yours",
        ],
        [
            "Whenever another Eldrazi you control dies, you gain 1 life.",
            "another-yours",
        ],
        [
            "Whenever you sacrifice another Eldrazi, you gain 1 life.",
            "another-yours",
        ],
    ])("%s", (text, scope) => {
        const head = headOf(text) as { scope: string; filter?: unknown };
        expect(head.scope).toBe(scope);
        expect(head.filter).toEqual({ subtypes: ["Eldrazi"] });
    });

    // CR 105.2c — "colorless" is one adjective, behind the cast head and the
    // enters head.
    it("colorless behind cast and behind enters", () => {
        const none = ["W", "U", "B", "R", "G"];
        expect(
            headOf("Whenever you cast a colorless spell, you gain 1 life.")
        ).toEqual({
            kind: "spell-cast",
            scope: "you",
            filter: { excludeColors: none },
        });
        expect(
            headOf(
                "Whenever a colorless creature you control enters, you gain 1 life."
            )
        ).toEqual({
            kind: "entered",
            scope: "yours",
            filter: { types: ["Creature"], excludeColors: none },
        });
    });
});

describe("cast / sacrifice / enters heads — refusals stay fail-closed (ADR 0105 § 2)", () => {
    it.each([
        // A class word no reader spells: no filter field says it.
        "Whenever you cast a historic spell, you gain 1 life.",
        "Whenever you cast a legendary spell, you gain 1 life.",
        "Whenever you cast a kicked spell, you gain 1 life.",
        // CR 716.3a — an Adventure's characteristics are not read.
        "Whenever you cast an Adventure spell, you gain 1 life.",
        // Two types on one noun are both, which an any-of list cannot say.
        "Whenever you cast an artifact creature spell, you gain 1 life.",
        // A noun shared by both "or" classes would narrow one half only.
        "Whenever you cast a Beast or Bird creature spell, you gain 1 life.",
        "Whenever you cast a red instant or sorcery spell, you gain 1 life.",
        "Whenever an opponent casts a green or white creature spell, you gain 1 life.",
        // Three classes joined by "or".
        "Whenever you cast an artifact or creature or enchantment spell, you gain 1 life.",
        // A colour adjective beside a colour word.
        "Whenever you cast a colorless red spell, you gain 1 life.",
        // CR 701.21a — only your own permanents can be sacrificed by you.
        "Whenever you sacrifice a creature an opponent controls, you gain 1 life.",
        // The departure event snapshots no colour.
        "Whenever you sacrifice a colorless permanent, you gain 1 life.",
        "Whenever a colorless creature dies, you gain 1 life.",
        // "Multicolored" is no subject word.
        "Whenever a multicolored creature enters, you gain 1 life.",
    ])("refuses %s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});

describe("cast / sacrifice / enters heads — engine", () => {
    function withCard<T>(card: OracleCard, fn: (id: string) => T): T {
        const id = `test-14450-${card.name.toLowerCase().replace(/\W+/g, "-")}`;
        const definition = {
            ...compiled(card),
            id,
            rarity: "common",
        } as unknown as CardDefinition;
        return withTemporaryDefinition(definition, () => fn(id));
    }

    function creature(id: string, manaCost: CardDefinition["manaCost"]) {
        return {
            id,
            name: id,
            rarity: "common",
            manaCost,
            types: ["Creature"],
            subtypes: ["Eldrazi"],
            power: 1,
            toughness: 1,
        } as CardDefinition;
    }

    /** The triggers the scan finds when `arrival` enters under p1 beside
     *  Glaring Fleshraker, announced by the real emitter. */
    function enters(arrival: CardDefinition): number {
        return withCard(GLARING_FLESHRAKER, (id) =>
            withTemporaryDefinition(arrival, () => {
                const raker = makeInstance(id, {
                    id: "raker",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const entered = makeInstance(arrival.id, {
                    id: "arrival",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const state: GameState = makeState({
                    players: [
                        makePlayer("p1", { battlefield: [raker, entered] }),
                        makePlayer("p2"),
                    ],
                });
                emitPermanentEntered(state, entered);
                return collectTriggers(state, state.pendingEvents ?? []).length;
            })
        );
    }

    it("Glaring Fleshraker: another colorless creature entering fires it (CR 105.2c)", () => {
        expect(enters(creature("test-14450-colorless", { X: 2 }))).toBe(1);
    });

    it("Glaring Fleshraker: a green creature entering does not", () => {
        expect(enters(creature("test-14450-green", { G: 1 }))).toBe(0);
    });

    it("an enters event without the colour snapshot fails a colour filter closed", () => {
        const ability = resolveCompiledTrigger(
            compiled(GLARING_FLESHRAKER).triggerDescriptors![1]!
        );
        const self = { id: "raker", controllerId: "p1" } as PermanentView;
        const event = {
            type: "PERMANENT_ENTERED",
            instanceId: "arrival",
            controllerId: "p1",
            cardId: "x",
            types: ["Creature"],
        } as unknown as GameEvent;
        expect(ability.matches(event, self)).toBe(false);
        expect(
            ability.matches({ ...event, colors: [] } as GameEvent, self)
        ).toBe(true);
    });

    it("Glaring Fleshraker: a colorless spell fires the cast head, a red one does not", () => {
        const ability = resolveCompiledTrigger(
            compiled(GLARING_FLESHRAKER).triggerDescriptors![0]!
        );
        const self = { id: "raker", controllerId: "p1" } as PermanentView;
        const cast = (spellColors: string[]) =>
            ({
                type: "SPELL_CAST",
                casterId: "p1",
                spellInstanceId: "spell",
                spellCardId: "probe",
                spellTypes: ["Artifact"],
                spellSubtypes: [],
                spellColors,
            }) as unknown as GameEvent;
        expect(ability.matches(cast([]), self)).toBe(true);
        expect(ability.matches(cast(["R"]), self)).toBe(false);
    });

    it("Writhing Chrysalis: another Eldrazi sacrificed fires it, itself or a non-Eldrazi does not (CR 701.21a)", () => {
        const ability = resolveCompiledTrigger(
            compiled(WRITHING_CHRYSALIS).triggerDescriptors![1]!
        );
        const self = {
            id: "chrysalis",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
        } as unknown as PermanentView;
        const left = (over: Record<string, unknown>): GameEvent =>
            ({
                type: "PERMANENT_LEFT",
                instanceId: "spawn",
                controllerId: "p1",
                ownerId: "p1",
                types: ["Creature"],
                subtypes: ["Eldrazi", "Spawn"],
                isToken: true,
                toZone: "graveyard",
                cause: "sacrifice",
                ...over,
            }) as unknown as GameEvent;
        expect(ability.matches(left({}), self)).toBe(true);
        expect(ability.matches(left({ instanceId: "chrysalis" }), self)).toBe(
            false
        );
        expect(ability.matches(left({ subtypes: ["Goblin"] }), self)).toBe(
            false
        );
        expect(ability.matches(left({ cause: "destroy" }), self)).toBe(false);
    });
});
