// The "and" chain — "<effect> and <effect>" (CR 608.2c, issue #14404): the
// twin of the ", then" chain.
//
//  1. GOLDEN — one real corpus card compiled whole per accepted form. The two
//     forms the smoke sweep cannot stage (an attach onto the permanent just
//     returned, a restriction on the source) are GOLDEN_FIXTURES rows.
//  2. EQUIVALENCE — the joined sentence lowers to the script the full-stop
//     form does, at a spell, a triggered and an activated site.
//  3. REFUSALS — a half that governs the other, a pronoun with no referent of
//     the head's own, an X the first half can change.
//  4. BEHAVIOUR — the compiled cards through the real interpreter.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateBlockerEligibility } from "../../gre/combat";
import {
    resolveTopOfStack,
    type GameState,
    type StackItem,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const GOLDENS: readonly {
    readonly form: string;
    readonly card: OracleCard;
    readonly expected: CompiledDefinition;
}[] = [
    {
        form: "and you gain N life",
        card: {
            oracleId: "334a98c0-9a16-4145-8f5b-bdf017afe73f",
            name: "Windgrace Acolyte",
            manaCost: "{4}{B}",
            typeLine: "Creature — Cat Warrior",
            oracleText:
                "Flying\nWhen this creature enters, mill three cards and you gain 3 life.",
            layout: "normal",
            power: "3",
            toughness: "2",
        },
        expected: {
            name: "Windgrace Acolyte",
            types: ["Creature"],
            subtypes: ["Cat", "Warrior"],
            manaCost: { X: 4, B: 1 },
            power: 3,
            toughness: 2,
            oracleText:
                "Flying\nWhen this creature enters, mill three cards and you gain 3 life.",
            staticAbilities: ["flying"],
            triggerDescriptors: [
                {
                    id: "windgrace-acolyte-trigger",
                    oracleText:
                        "When this creature enters, mill three cards and you gain 3 life.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        { op: "mill", player: "controller", count: 3 },
                        { op: "gainLife", player: "controller", amount: 3 },
                    ],
                },
            ],
        },
    },
    {
        form: "and you gain N life, behind an intervening if",
        card: {
            oracleId: "22a33139-a730-4792-9dd5-2c0f99f96855",
            name: "Vitu-Ghazi Inspector",
            manaCost: "{1}{G}",
            typeLine: "Creature — Elf Detective",
            oracleText:
                "As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nReach\nWhen this creature enters, if evidence was collected, put a +1/+1 counter on target creature and you gain 2 life.",
            layout: "normal",
            power: "1",
            toughness: "3",
        },
        expected: {
            name: "Vitu-Ghazi Inspector",
            types: ["Creature"],
            subtypes: ["Elf", "Detective"],
            manaCost: { X: 1, G: 1 },
            power: 1,
            toughness: 3,
            oracleText:
                "As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nReach\nWhen this creature enters, if evidence was collected, put a +1/+1 counter on target creature and you gain 2 life.",
            staticAbilities: ["reach"],
            triggerDescriptors: [
                {
                    id: "vitu-ghazi-inspector-trigger",
                    oracleText:
                        "When this creature enters, if evidence was collected, put a +1/+1 counter on target creature and you gain 2 life.",
                    head: { kind: "entered", scope: "self" },
                    condition: {
                        kind: "kicker-paid",
                        kickerId: "collect-evidence",
                    },
                    targetRequirement: { type: "Creature", count: 1 },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    additionalCostPaid: "collect-evidence",
                                },
                                op: "ge",
                                right: 1,
                            },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { target: 0 },
                                    count: 1,
                                },
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: 2,
                                },
                            ],
                        },
                    ],
                },
            ],
            kickers: [
                {
                    id: "collect-evidence",
                    description: "Collect evidence 6",
                    keyword: "collect-evidence",
                    collectEvidence: 6,
                },
            ],
        },
    },
    {
        form: "the second verb of a target player",
        card: {
            oracleId: "c6207f6a-a624-4754-88f5-dbe700c841ff",
            name: "Sign in Blood",
            manaCost: "{B}{B}",
            typeLine: "Sorcery",
            oracleText: "Target player draws two cards and loses 2 life.",
            layout: "normal",
        },
        expected: {
            name: "Sign in Blood",
            types: ["Sorcery"],
            manaCost: { B: 2 },
            oracleText: "Target player draws two cards and loses 2 life.",
            effects: [
                { op: "draw", player: { target: 0 }, count: 2 },
                { op: "loseLife", player: { target: 0 }, amount: 2 },
            ],
            targetRequirement: { type: "player", count: 1 },
        },
    },
    {
        form: "the second verb of each player",
        card: {
            oracleId: "0d3bebc6-662a-4cd4-ad1e-aeed0c5e04f6",
            name: "Stormfist Crusader",
            manaCost: "{B}{R}",
            typeLine: "Creature — Human Knight",
            oracleText:
                "Menace\nAt the beginning of your upkeep, each player draws a card and loses 1 life.",
            layout: "normal",
            power: "2",
            toughness: "2",
        },
        expected: {
            name: "Stormfist Crusader",
            types: ["Creature"],
            subtypes: ["Human", "Knight"],
            manaCost: { B: 1, R: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Menace\nAt the beginning of your upkeep, each player draws a card and loses 1 life.",
            staticAbilities: ["menace"],
            triggerDescriptors: [
                {
                    id: "stormfist-crusader-trigger",
                    oracleText:
                        "At the beginning of your upkeep, each player draws a card and loses 1 life.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "draw",
                                    player: { ref: "$each" },
                                    count: 1,
                                },
                            ],
                        },
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "loseLife",
                                    player: { ref: "$each" },
                                    amount: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "a serial list",
        card: {
            oracleId: "0a88d1b1-ac3c-41da-b3f5-b689af0e45d7",
            name: "Mind Drain",
            manaCost: "{2}{B}",
            typeLine: "Sorcery",
            oracleText:
                "Target opponent discards two cards, mills a card, and loses 1 life. You gain 1 life. (To mill a card, a player puts the top card of their library into their graveyard.)",
            layout: "normal",
        },
        expected: {
            name: "Mind Drain",
            types: ["Sorcery"],
            manaCost: { X: 2, B: 1 },
            oracleText:
                "Target opponent discards two cards, mills a card, and loses 1 life. You gain 1 life. (To mill a card, a player puts the top card of their library into their graveyard.)",
            effects: [
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: { target: 0 },
                    zone: "hand",
                    count: 2,
                    prompt: "Discard two cards.",
                    bind: "$discard1",
                },
                {
                    op: "discard",
                    player: { target: 0 },
                    cards: { ref: "$discard1" },
                },
                { op: "mill", player: { target: 0 }, count: 1 },
                { op: "loseLife", player: { target: 0 }, amount: 1 },
                { op: "gainLife", player: "controller", amount: 1 },
            ],
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
        },
    },
    {
        form: "and draw N cards",
        card: {
            oracleId: "38513660-260f-4663-b199-6473fa004a3b",
            name: "Setessan Champion",
            manaCost: "{2}{G}",
            typeLine: "Creature — Human Warrior",
            oracleText:
                "Constellation — Whenever an enchantment you control enters, put a +1/+1 counter on this creature and draw a card.",
            layout: "normal",
            power: "1",
            toughness: "3",
        },
        expected: {
            name: "Setessan Champion",
            types: ["Creature"],
            subtypes: ["Human", "Warrior"],
            manaCost: { X: 2, G: 1 },
            power: 1,
            toughness: 3,
            oracleText:
                "Constellation — Whenever an enchantment you control enters, put a +1/+1 counter on this creature and draw a card.",
            triggerDescriptors: [
                {
                    id: "setessan-champion-trigger",
                    oracleText:
                        "Constellation — Whenever an enchantment you control enters, put a +1/+1 counter on this creature and draw a card.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { types: ["Enchantment"] },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                        { op: "draw", player: "controller", count: 1 },
                    ],
                },
            ],
        },
    },
    {
        form: "one X defined for both halves",
        card: {
            oracleId: "9aab386c-d48c-4611-b757-aa69b26cc1b1",
            name: "Camaraderie",
            manaCost: "{4}{G}{W}",
            typeLine: "Sorcery",
            oracleText:
                "You gain X life and draw X cards, where X is the number of creatures you control. Creatures you control get +1/+1 until end of turn.",
            layout: "normal",
        },
        expected: {
            name: "Camaraderie",
            types: ["Sorcery"],
            manaCost: { X: 4, W: 1, G: 1 },
            oracleText:
                "You gain X life and draw X cards, where X is the number of creatures you control. Creatures you control get +1/+1 until end of turn.",
            effects: [
                {
                    op: "gainLife",
                    player: "controller",
                    amount: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Creature"] },
                        },
                    },
                },
                {
                    op: "draw",
                    player: "controller",
                    count: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Creature"] },
                        },
                    },
                },
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$each" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "and create a token",
        card: {
            oracleId: "d4a9d63a-5a8a-4f51-9e49-43d6dc3234b1",
            name: "Greedy Freebooter",
            manaCost: "{B}",
            typeLine: "Creature — Human Pirate",
            oracleText:
                'When this creature dies, scry 1 and create a Treasure token. (To scry 1, look at the top card of your library. You may put that card on the bottom. A Treasure token is an artifact with "{T}, Sacrifice this token: Add one mana of any color.")',
            layout: "normal",
            power: "1",
            toughness: "1",
        },
        expected: {
            name: "Greedy Freebooter",
            types: ["Creature"],
            subtypes: ["Human", "Pirate"],
            manaCost: { B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                'When this creature dies, scry 1 and create a Treasure token. (To scry 1, look at the top card of your library. You may put that card on the bottom. A Treasure token is an artifact with "{T}, Sacrifice this token: Add one mana of any color.")',
            triggerDescriptors: [
                {
                    id: "greedy-freebooter-trigger",
                    oracleText:
                        "When this creature dies, scry 1 and create a Treasure token.",
                    head: { kind: "died", scope: "self" },
                    effects: [
                        {
                            op: "scryReorder",
                            player: "controller",
                            count: 1,
                            destination: "library-bottom",
                        },
                        {
                            op: "createToken",
                            token: {
                                name: "Treasure",
                                types: ["Artifact"],
                                subtypes: ["Treasure"],
                                activatedAbilities: [
                                    {
                                        id: "treasure-token-mana",
                                        oracleText:
                                            "{T}, Sacrifice this artifact: Add one mana of any color.",
                                        cost: { tap: true, sacrifice: true },
                                        useStack: false,
                                        manaChoices: [
                                            { W: 1 },
                                            { U: 1 },
                                            { B: 1 },
                                            { R: 1 },
                                            { G: 1 },
                                        ],
                                    },
                                ],
                                imagePrintId:
                                    "284ec798-2725-4741-8748-578c259d0623",
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "draw, and create tokens",
        card: {
            oracleId: "a5cbd257-c836-493e-bb1a-76242619dea2",
            name: "Big Score",
            manaCost: "{3}{R}",
            typeLine: "Instant",
            oracleText:
                'As an additional cost to cast this spell, discard a card.\nDraw two cards and create two Treasure tokens. (They\'re artifacts with "{T}, Sacrifice this token: Add one mana of any color.")',
            layout: "normal",
        },
        expected: {
            name: "Big Score",
            types: ["Instant"],
            manaCost: { X: 3, R: 1 },
            oracleText:
                'As an additional cost to cast this spell, discard a card.\nDraw two cards and create two Treasure tokens. (They\'re artifacts with "{T}, Sacrifice this token: Add one mana of any color.")',
            effects: [
                { op: "draw", player: "controller", count: 2 },
                {
                    op: "createToken",
                    token: {
                        name: "Treasure",
                        types: ["Artifact"],
                        subtypes: ["Treasure"],
                        activatedAbilities: [
                            {
                                id: "treasure-token-mana",
                                oracleText:
                                    "{T}, Sacrifice this artifact: Add one mana of any color.",
                                cost: { tap: true, sacrifice: true },
                                useStack: false,
                                manaChoices: [
                                    { W: 1 },
                                    { U: 1 },
                                    { B: 1 },
                                    { R: 1 },
                                    { G: 1 },
                                ],
                            },
                        ],
                        imagePrintId: "284ec798-2725-4741-8748-578c259d0623",
                    },
                    controller: "controller",
                    count: 2,
                },
            ],
            additionalCosts: { discard: { filter: {}, count: 1 } },
        },
    },
    {
        form: "and can't be blocked this turn",
        card: {
            oracleId: "4c7f3fbf-6b68-492f-893d-853c73cfa463",
            name: "Distortion Strike",
            manaCost: "{U}",
            typeLine: "Sorcery",
            oracleText:
                "Target creature gets +1/+0 until end of turn and can't be blocked this turn.\nRebound (If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)",
            layout: "normal",
        },
        expected: {
            name: "Distortion Strike",
            types: ["Sorcery"],
            manaCost: { U: 1 },
            oracleText:
                "Target creature gets +1/+0 until end of turn and can't be blocked this turn.\nRebound (If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)",
            staticAbilities: ["rebound"],
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: 1,
                    toughness: 0,
                    duration: { phase: "end-of-turn" },
                },
                {
                    op: "restrictCombat",
                    restriction: "cant-be-blocked",
                    target: { target: 0 },
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
    {
        form: "and scry",
        card: {
            oracleId: "748003fd-84c5-4c99-b146-d7d382eef64d",
            name: "Holy Cow",
            manaCost: "{2}{W}",
            typeLine: "Creature — Ox Angel",
            oracleText:
                "Flash\nFlying\nWhen this creature enters, you gain 2 life and scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
            layout: "normal",
            power: "2",
            toughness: "2",
        },
        expected: {
            name: "Holy Cow",
            types: ["Creature"],
            subtypes: ["Ox", "Angel"],
            manaCost: { X: 2, W: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Flash\nFlying\nWhen this creature enters, you gain 2 life and scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
            staticAbilities: ["flash", "flying"],
            triggerDescriptors: [
                {
                    id: "holy-cow-trigger",
                    oracleText:
                        "When this creature enters, you gain 2 life and scry 1.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        { op: "gainLife", player: "controller", amount: 2 },
                        {
                            op: "scryReorder",
                            player: "controller",
                            count: 1,
                            destination: "library-bottom",
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "a created token, and the attach",
        card: {
            oracleId: "ffa3b20b-d77b-43d5-86ac-6a591df1877f",
            name: "Auxiliary Boosters",
            manaCost: "{4}{W}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "When this Equipment enters, create a 2/2 colorless Robot artifact creature token and attach this Equipment to it.\nEquipped creature gets +1/+2 and has flying.\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)",
            layout: "normal",
        },
        expected: {
            name: "Auxiliary Boosters",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { X: 4, W: 1 },
            oracleText:
                "When this Equipment enters, create a 2/2 colorless Robot artifact creature token and attach this Equipment to it.\nEquipped creature gets +1/+2 and has flying.\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)",
            activatedAbilities: [
                {
                    id: "auxiliary-boosters-equip",
                    oracleText: "Equip {3}",
                    cost: { mana: { generic: 3 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            triggerDescriptors: [
                {
                    id: "auxiliary-boosters-trigger",
                    oracleText:
                        "When this Equipment enters, create a 2/2 colorless Robot artifact creature token and attach this Equipment to it.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Robot",
                                types: ["Artifact", "Creature"],
                                subtypes: ["Robot"],
                                power: 2,
                                toughness: 2,
                                colors: [],
                            },
                            controller: "controller",
                            bind: "$that1",
                        },
                        { op: "attach", target: { ref: "$that1" } },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 2 },
                { kind: "keyword-grant", appliesTo: "host", keyword: "flying" },
            ],
        },
    },
    {
        form: "two counters of different kinds",
        card: {
            oracleId: "dfa8415d-2474-46ca-b92f-6e12e3268cf5",
            name: "Unexpected Fangs",
            manaCost: "{1}{B}",
            typeLine: "Instant",
            oracleText:
                "Put a +1/+1 counter and a lifelink counter on target creature.",
            layout: "normal",
        },
        expected: {
            name: "Unexpected Fangs",
            types: ["Instant"],
            manaCost: { X: 1, B: 1 },
            oracleText:
                "Put a +1/+1 counter and a lifelink counter on target creature.",
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: 1,
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "lifelink",
                    target: { target: 0 },
                    count: 1,
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    },
];

function definitionOf(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.name}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const sorcery = (oracleText: string) =>
    oracleCard({
        name: "And Probe",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
const creature = (oracleText: string) =>
    oracleCard({ name: "And Probe", oracleText });
const equipment = (oracleText: string) =>
    oracleCard({
        name: "And Probe",
        typeLine: "Artifact — Equipment",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

const uncapital = (text: string) => text[0]!.toLowerCase() + text.slice(1);

/** The script and the announcement of `text` at each of the three sites. */
function atEverySite(text: string) {
    const spell = definitionOf(sorcery(text));
    const trigger = definitionOf(
        creature(`When this creature enters, ${uncapital(text)}`)
    ).triggerDescriptors![0]!;
    const activated = definitionOf(creature(`{T}: ${text}`))
        .activatedAbilities![0]!;
    return [spell, trigger, activated].map((site) =>
        sortKeys({
            effects: site.effects,
            targets: site.targetRequirement ?? null,
        })
    );
}

describe("and chain — goldens (CR 608.2c)", () => {
    it.each(GOLDENS)("$form: $card.name", ({ card, expected }) => {
        expect(sortKeys(definitionOf(card))).toEqual(sortKeys(expected));
    });
});

describe("and chain — the full-stop script, at every site (CR 608.2c)", () => {
    it.each([
        [
            "Mill three cards and you gain 3 life.",
            "Mill three cards. You gain 3 life.",
        ],
        [
            "Put a +1/+1 counter on target creature and draw a card.",
            "Put a +1/+1 counter on target creature. Draw a card.",
        ],
        [
            "Target creature gets +1/+0 until end of turn and can't be blocked this turn.",
            "Target creature gets +1/+0 until end of turn. It can't be blocked this turn.",
        ],
        [
            "Put a +1/+1 counter and a lifelink counter on target creature.",
            "Put a +1/+1 counter on target creature. Put a lifelink counter on it.",
        ],
        [
            "Each opponent discards a card, mills two cards, and loses 1 life.",
            "Each opponent discards a card. Each opponent mills two cards. Each opponent loses 1 life.",
        ],
    ])("%s", (joined, stopped) => {
        expect(atEverySite(joined)).toEqual(atEverySite(stopped));
    });

    it("an elided player is the announced target, not the head's player (CR 115.1)", () => {
        const [trigger] = definitionOf(
            creature(
                "Whenever this creature deals combat damage to a player, target player draws a card and loses 1 life."
            )
        ).triggerDescriptors!;
        expect(trigger!.effects).toEqual([
            { op: "draw", player: { target: 0 }, count: 1 },
            { op: "loseLife", player: { target: 0 }, amount: 1 },
        ]);
    });

    it.each([
        [
            "put a +1/+1 counter on this creature and it gains haste until end of turn.",
            "grantAbility",
        ],
        ["put a +1/+1 counter on this creature and untap it.", "tapUntap"],
        [
            "tap target creature and put a +1/+1 counter on this creature. It gains haste until end of turn.",
            null,
        ],
    ])(
        "behind the source, a pronoun never names the entering creature or a target: %s",
        (body, op) => {
            const outcome = compileCard(
                creature(
                    `Whenever another creature you control enters, ${body}`
                )
            );
            if (op === null) return expect(outcome.state).toBe("unparsed");
            if (outcome.state === "unparsed") throw new Error("unparsed");
            expect(
                outcome.definition.triggerDescriptors![0]!.effects![1]
            ).toMatchObject({ op, target: { ref: "$source" } });
        }
    );

    it("a delay in front of the pair delays both halves (CR 603.7a)", () => {
        const { effects } = definitionOf(
            sorcery(
                "Whenever a creature you control enters this turn, each opponent loses 1 life and you gain 1 life."
            )
        );
        expect(effects).toHaveLength(1);
        expect(effects![0]).toMatchObject({
            op: "delayedTrigger",
            effects: [{ op: "loseLife" }, { op: "gainLife" }],
        });
    });

    it("a gate in front of the pair gates both halves", () => {
        const { effects } = definitionOf(
            sorcery("If you control a creature, mill two cards and scry 1.")
        );
        expect(effects).toHaveLength(1);
        expect(effects![0]).toMatchObject({
            op: "if",
            then: [{ op: "mill" }, { op: "scryReorder" }],
        });
    });
});

describe("and chain — refusals (fail-closed)", () => {
    it.each([
        [
            "an option of the second half alone",
            sorcery("Mill two cards and target opponent may draw a card."),
        ],
        [
            "a delay of the second half alone",
            sorcery(
                "Scry 1 and draw a card at the beginning of the next turn's upkeep."
            ),
        ],
        [
            "a pronoun behind a target and a created token",
            sorcery(
                "Untap target creature, create a 1/1 white Soldier creature token, and put a +1/+1 counter on it."
            ),
        ],
        [
            "a subject printed in the middle of a list",
            sorcery(
                "Draw a card, target creature gets +1/+0 until end of turn, and can't be blocked this turn."
            ),
        ],
        [
            "a possessive behind the source",
            creature(
                "Whenever another creature you control enters, put a +1/+1 counter on this creature and you gain life equal to its power."
            ),
        ],
        [
            "a pronoun behind a created token",
            creature(
                "When this creature enters, create a 1/1 white Soldier creature token and put a +1/+1 counter on it."
            ),
        ],
        [
            "a pronoun behind a card the head exiled",
            creature(
                "Whenever this creature attacks, exile the top card of your library and put a +1/+1 counter on it."
            ),
        ],
        [
            "a pronoun for a target that left (CR 400.7)",
            sorcery("Destroy target creature and put a +1/+1 counter on it."),
        ],
        [
            "a bare instruction behind another subject",
            creature(
                "When this creature enters, it deals 1 damage to you and draw a card."
            ),
        ],
        [
            "an X the first half changes (CR 608.2h)",
            sorcery(
                "You gain X life and draw X cards, where X is the number of cards in your hand."
            ),
        ],
        [
            "an attach behind several tokens",
            equipment(
                "When this Equipment enters, create two 1/1 white Soldier creature tokens and attach this Equipment to it."
            ),
        ],
        [
            "an attach behind nothing that entered",
            equipment(
                "When this Equipment enters, scry 1 and attach this Equipment to it."
            ),
        ],
        [
            "a creature's own attach (CR 301.5)",
            creature(
                "When this creature enters, create a 1/1 white Soldier creature token and attach this Equipment to it."
            ),
        ],
        [
            "a restriction on a group",
            sorcery(
                "Creatures you control get +1/+0 until end of turn and can't be blocked this turn."
            ),
        ],
    ])("%s", (_what, card) => {
        expect(compileCard(card).state).toBe("unparsed");
    });
});

const fixture = (name: string) => {
    const row = GOLDEN_FIXTURES.find((f) => f.card.name === name)!;
    return registered(definitionOf(row.card), row.card.oracleId);
};
const golden = (name: string) => {
    const row = GOLDENS.find((g) => g.card.name === name)!;
    return registered(definitionOf(row.card), row.card.oracleId);
};
const registered = (definition: CompiledDefinition, id: string) =>
    ({ ...definition, id, rarity: "common" }) as CardDefinition;

function pushTrigger(
    state: GameState,
    definition: CardDefinition,
    event: GameEvent,
    targets?: StackItem["targets"]
): void {
    const source = state.players[0].battlefield.find((c) => c.id === "source")!;
    state.stack.push({
        ...source,
        id: "trigger",
        zone: "stack",
        castById: "p1",
        triggeredAbilityId: definition.triggerDescriptors![0]!.id,
        triggerSourceId: "source",
        triggerEvent: event,
        targets,
    } as StackItem);
    resolveTopOfStack(state);
}

describe("and chain — behaviour", () => {
    const bears = getCardByName("Grizzly Bears")!.id;

    it("Sign in Blood: the target draws, then loses the life; the caster does neither", () => {
        const definition = golden("Sign in Blood");
        withTemporaryDefinition(definition, () => {
            const library = [1, 2, 3].map((n) =>
                makeInstance(bears, {
                    id: `card${n}`,
                    ownerId: "p2",
                    controllerId: "p2",
                    zone: "library",
                })
            );
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2", { library })],
            });
            const [before, theirs] = state.players.map((p) => p.life);
            pushSpell(state, definition.id, "p1", [
                { type: "player", id: "p2" },
            ]);
            resolveTopOfStack(state);
            expect(state.players[1].hand).toHaveLength(2);
            expect(state.players[1].life).toBe(theirs! - 2);
            expect(state.players[0].life).toBe(before);
            expect(state.players[0].hand).toHaveLength(0);
        });
    });

    const enters = {
        type: "PERMANENT_ENTERED",
        cardId: "source",
        controllerId: "p1",
    } as unknown as GameEvent;

    function formalwear(cardStillThere: boolean) {
        const definition = fixture("Pre-War Formalwear");
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(definition.id, {
                                id: "source",
                                ownerId: "p1",
                                controllerId: "p1",
                            }),
                            makeInstance(bears, {
                                id: "bystander",
                                ownerId: "p1",
                                controllerId: "p1",
                            }),
                        ],
                        graveyard: cardStillThere
                            ? [
                                  makeInstance(bears, {
                                      id: "dead",
                                      ownerId: "p1",
                                      controllerId: "p1",
                                      zone: "graveyard",
                                  }),
                              ]
                            : [],
                    }),
                    makePlayer("p2"),
                ],
            });
            pushTrigger(state, definition, enters, [
                { type: "graveyard-card", id: "dead", playerId: "p1" },
            ] as unknown as StackItem["targets"]);
            return projectPublicState(state, 1, "p1").players[0]!.battlefield;
        });
    }

    it("Pre-War Formalwear: the returned creature enters equipped (CR 701.3a)", () => {
        const battlefield = formalwear(true);
        const returned = battlefield.filter(
            (c) => c.id !== "source" && c.id !== "bystander"
        );
        expect(returned).toHaveLength(1);
        expect(battlefield.find((c) => c.id === "source")!.attachedTo).toBe(
            returned[0]!.id
        );
    });

    it("Pre-War Formalwear: no creature entered, the Equipment stays unattached (CR 608.2b)", () => {
        const battlefield = formalwear(false);
        expect(battlefield).toHaveLength(2);
        expect(
            battlefield.find((c) => c.id === "source")!.attachedTo
        ).toBeUndefined();
    });

    it("Elusive Spellfist: the source, and no other attacker, can't be blocked (CR 509.1b)", () => {
        const definition = fixture("Elusive Spellfist");
        withTemporaryDefinition(definition, () => {
            const attacker = (id: string, card: string) =>
                makeInstance(card, {
                    id,
                    ownerId: "p1",
                    controllerId: "p1",
                    isAttacking: true,
                });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            attacker("source", definition.id),
                            attacker("other", bears),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(bears, {
                                id: "blocker",
                                ownerId: "p2",
                                controllerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            pushTrigger(state, definition, {
                type: "SPELL_CAST",
                casterId: "p1",
            } as unknown as GameEvent);
            const eligible = (id: string) =>
                validateBlockerEligibility(
                    state.players[0].battlefield.find((c) => c.id === id)!,
                    state.players[1].battlefield[0]!,
                    state.players[1].battlefield,
                    state
                ).eligible;
            expect(eligible("source")).toBe(false);
            expect(eligible("other")).toBe(true);
        });
    });
});
