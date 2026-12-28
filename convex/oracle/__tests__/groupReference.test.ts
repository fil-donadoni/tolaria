// CR 608.2c — a second instruction on the set an earlier sentence acted on
// ("Destroy those creatures.", "Untap them.", "They gain flying …") and CR
// 613.1f — "loses all abilities until end of turn" (issue #14325).
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole. The
//     forms the smoke planner cannot stage have theirs in
//     `grammar/fixtures.ts` (Day of Black Sun, Breaching Leviathan, Wrap in Flames, …).
//  2. POSITIONS — the reference is one shared piece: the same words lower the
//     same way behind a group spell, several targets, a trigger.
//  3. REFUSALS — the pronoun and the noun name nothing they were not acted on.
//  4. BEHAVIOUR — the compiled script run through the real stack.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const spell = (oracleText: string, name = "Group Probe") =>
    oracleCard({
        name,
        manaCost: "{X}{B}{B}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const effectsOf = (text: string) => compiled(spell(text)).effects!;
const stateOf = (text: string) => compileCard(spell(text)).state;

describe("a set named back, and the timed ability strip — golden", () => {
    it.each([
        [
            "a target stripped, with base power and toughness",
            oracleCard({
                oracleId: "d2d41f12-18d8-473b-9308-3f02d7d791f0",
                name: "Humble",
                manaCost: "{1}{W}",
                typeLine: "Instant",
                oracleText:
                    "Until end of turn, target creature loses all abilities and has base power and toughness 0/1.",
                layout: "normal",
            }),
            {
                name: "Humble",
                types: ["Instant"],
                manaCost: { X: 1, W: 1 },
                oracleText:
                    "Until end of turn, target creature loses all abilities and has base power and toughness 0/1.",
                effects: [
                    {
                        op: "loseAllAbilities",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "setBasePT",
                        target: { target: 0 },
                        power: 0,
                        toughness: 1,
                        duration: { phase: "end-of-turn" },
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            },
        ],
        [
            "a target stripped, with a colour and a creature type",
            oracleCard({
                oracleId: "74c4c1e2-c50d-4c8f-889a-0d5674dc6d67",
                name: "Turn to Frog",
                manaCost: "{1}{U}",
                typeLine: "Instant",
                oracleText:
                    "Until end of turn, target creature loses all abilities and becomes a blue Frog with base power and toughness 1/1.",
                layout: "normal",
            }),
            {
                name: "Turn to Frog",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText:
                    "Until end of turn, target creature loses all abilities and becomes a blue Frog with base power and toughness 1/1.",
                effects: [
                    {
                        op: "loseAllAbilities",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "setColor",
                        target: { target: 0 },
                        colors: ["U"],
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "setSubtype",
                        target: { target: 0 },
                        subtypes: ["Frog"],
                        family: "creature",
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "setBasePT",
                        target: { target: 0 },
                        power: 1,
                        toughness: 1,
                        duration: { phase: "end-of-turn" },
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            },
        ],
        [
            "an announced player's creatures stripped (plural verb)",
            oracleCard({
                oracleId: "dce202c7-fe8e-462a-858e-7a5a69bd5b6b",
                name: "Sudden Spoiling",
                manaCost: "{1}{B}{B}",
                typeLine: "Instant",
                oracleText:
                    "Split second (As long as this spell is on the stack, players can't cast spells or activate abilities that aren't mana abilities.)\nUntil end of turn, creatures target player controls lose all abilities and have base power and toughness 0/2.",
                layout: "normal",
            }),
            {
                name: "Sudden Spoiling",
                types: ["Instant"],
                manaCost: { X: 1, B: 2 },
                oracleText:
                    "Split second (As long as this spell is on the stack, players can't cast spells or activate abilities that aren't mana abilities.)\nUntil end of turn, creatures target player controls lose all abilities and have base power and toughness 0/2.",
                staticAbilities: ["split second"],
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            filter: { type: "Creature" },
                            controller: { target: 0 },
                        },
                        effects: [
                            {
                                op: "loseAllAbilities",
                                target: { ref: "$each" },
                                duration: { phase: "end-of-turn" },
                            },
                            {
                                op: "setBasePT",
                                target: { ref: "$each" },
                                power: 0,
                                toughness: 2,
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
                targetRequirement: { type: "player", count: 1 },
            },
        ],
        [
            "the strip on a pronoun, in a triggered ability",
            oracleCard({
                oracleId: "f712aed5-d6e0-45d3-ae20-518b765ce9da",
                name: "Merfolk Trickster",
                manaCost: "{U}{U}",
                typeLine: "Creature — Merfolk Wizard",
                oracleText:
                    "Flash\nWhen this creature enters, tap target creature an opponent controls. It loses all abilities until end of turn.",
                power: "2",
                toughness: "2",
                layout: "normal",
            }),
            {
                name: "Merfolk Trickster",
                types: ["Creature"],
                subtypes: ["Merfolk", "Wizard"],
                manaCost: { U: 2 },
                power: 2,
                toughness: 2,
                oracleText:
                    "Flash\nWhen this creature enters, tap target creature an opponent controls. It loses all abilities until end of turn.",
                staticAbilities: ["flash"],
                triggerDescriptors: [
                    {
                        id: "merfolk-trickster-trigger",
                        oracleText:
                            "When this creature enters, tap target creature an opponent controls. It loses all abilities until end of turn.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "tap",
                                target: { target: 0 },
                            },
                            {
                                op: "loseAllAbilities",
                                target: { target: 0 },
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            },
        ],
        [
            "two target slots keep tapped, plural controllers",
            oracleCard({
                oracleId: "32e915fb-3836-4bed-93b1-61c9c3951ad1",
                name: "Sudden Storm",
                manaCost: "{3}{U}",
                typeLine: "Instant",
                oracleText:
                    "Tap up to two target creatures. Those creatures don't untap during their controllers' next untap steps. Scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
                layout: "normal",
            }),
            {
                name: "Sudden Storm",
                types: ["Instant"],
                manaCost: { X: 3, U: 1 },
                oracleText:
                    "Tap up to two target creatures. Those creatures don't untap during their controllers' next untap steps. Scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
                effects: [
                    { op: "tapUntap", action: "tap", target: { target: 0 } },
                    { op: "tapUntap", action: "tap", target: { target: 1 } },
                    { op: "skipNextUntap", target: { target: 0 } },
                    { op: "skipNextUntap", target: { target: 1 } },
                    {
                        op: "scryReorder",
                        player: "controller",
                        count: 1,
                        destination: "library-bottom",
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: { min: 0, max: 2 },
                },
            },
        ],
        [
            "untap them, behind an announced player's sweep, in a triggered ability",
            oracleCard({
                oracleId: "5dba7746-c087-4ec1-92ca-ab9882dea24d",
                name: "Great Oak Guardian",
                manaCost: "{5}{G}",
                typeLine: "Creature — Treefolk",
                oracleText:
                    "Flash (You may cast this spell any time you could cast an instant.)\nReach\nWhen this creature enters, creatures target player controls get +2/+2 until end of turn. Untap them.",
                power: "4",
                toughness: "5",
                layout: "normal",
            }),
            {
                name: "Great Oak Guardian",
                types: ["Creature"],
                subtypes: ["Treefolk"],
                manaCost: { X: 5, G: 1 },
                power: 4,
                toughness: 5,
                oracleText:
                    "Flash (You may cast this spell any time you could cast an instant.)\nReach\nWhen this creature enters, creatures target player controls get +2/+2 until end of turn. Untap them.",
                staticAbilities: ["flash", "reach"],
                triggerDescriptors: [
                    {
                        id: "great-oak-guardian-trigger",
                        oracleText:
                            "When this creature enters, creatures target player controls get +2/+2 until end of turn. Untap them.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: { type: "player", count: 1 },
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    filter: { type: "Creature" },
                                    controller: { target: 0 },
                                },
                                effects: [
                                    {
                                        op: "pump",
                                        target: { ref: "$each" },
                                        power: 2,
                                        toughness: 2,
                                        duration: { phase: "end-of-turn" },
                                    },
                                ],
                                bindAll: "$group1",
                            },
                            {
                                op: "forEach",
                                select: { set: "bound", ref: "$group1" },
                                effects: [
                                    {
                                        op: "tapUntap",
                                        action: "untap",
                                        target: { ref: "$each" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
        [
            "untap those creatures",
            oracleCard({
                oracleId: "7dfe701f-6572-4733-9da5-09397600bba7",
                name: "Tenacity",
                manaCost: "{3}{W}",
                typeLine: "Instant",
                oracleText:
                    "Creatures you control get +1/+1 and gain lifelink until end of turn. Untap those creatures. (Damage dealt by those creatures also causes you to gain that much life.)",
                layout: "normal",
            }),
            {
                name: "Tenacity",
                types: ["Instant"],
                manaCost: { X: 3, W: 1 },
                oracleText:
                    "Creatures you control get +1/+1 and gain lifelink until end of turn. Untap those creatures. (Damage dealt by those creatures also causes you to gain that much life.)",
                effects: [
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
                            {
                                op: "grantAbility",
                                target: { ref: "$each" },
                                ability: "lifelink",
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                        bindAll: "$group1",
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: "$group1" },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "untap",
                                target: { ref: "$each" },
                            },
                        ],
                    },
                ],
            },
        ],
        [
            "they each get +N/+N",
            oracleCard({
                oracleId: "59d9070c-dc60-420e-aa0e-32cfb97dfe88",
                name: "Synchronized Strike",
                manaCost: "{2}{G}",
                typeLine: "Instant",
                oracleText:
                    "Untap up to two target creatures. They each get +2/+2 until end of turn.",
                layout: "normal",
            }),
            {
                name: "Synchronized Strike",
                types: ["Instant"],
                manaCost: { X: 2, G: 1 },
                oracleText:
                    "Untap up to two target creatures. They each get +2/+2 until end of turn.",
                effects: [
                    { op: "tapUntap", action: "untap", target: { target: 0 } },
                    { op: "tapUntap", action: "untap", target: { target: 1 } },
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: 2,
                        toughness: 2,
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "pump",
                        target: { target: 1 },
                        power: 2,
                        toughness: 2,
                        duration: { phase: "end-of-turn" },
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: { min: 0, max: 2 },
                },
            },
        ],
        [
            "each of them gets +N/+N",
            oracleCard({
                oracleId: "506ea048-aca5-439a-a5b5-059ddda0672a",
                name: "Hope and Glory",
                manaCost: "{1}{W}",
                typeLine: "Instant",
                oracleText:
                    "Untap two target creatures. Each of them gets +1/+1 until end of turn.",
                layout: "normal",
            }),
            {
                name: "Hope and Glory",
                types: ["Instant"],
                manaCost: { X: 1, W: 1 },
                oracleText:
                    "Untap two target creatures. Each of them gets +1/+1 until end of turn.",
                effects: [
                    { op: "tapUntap", action: "untap", target: { target: 0 } },
                    { op: "tapUntap", action: "untap", target: { target: 1 } },
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: 1,
                        toughness: 1,
                        duration: { phase: "end-of-turn" },
                    },
                    {
                        op: "pump",
                        target: { target: 1 },
                        power: 1,
                        toughness: 1,
                        duration: { phase: "end-of-turn" },
                    },
                ],
                targetRequirement: { type: "Creature", count: 2 },
            },
        ],
        [
            "a counter on each of them",
            oracleCard({
                oracleId: "73992788-8084-459c-8375-9ccc8579c5d7",
                name: "Succumb to the Cold",
                manaCost: "{2}{U}",
                typeLine: "Instant",
                oracleText:
                    "Tap one or two target creatures an opponent controls. Put a stun counter on each of them. (If a permanent with a stun counter would become untapped, remove one from it instead.)",
                layout: "normal",
            }),
            {
                name: "Succumb to the Cold",
                types: ["Instant"],
                manaCost: { X: 2, U: 1 },
                oracleText:
                    "Tap one or two target creatures an opponent controls. Put a stun counter on each of them. (If a permanent with a stun counter would become untapped, remove one from it instead.)",
                effects: [
                    { op: "tapUntap", action: "tap", target: { target: 0 } },
                    { op: "tapUntap", action: "tap", target: { target: 1 } },
                    {
                        op: "counters",
                        action: "add",
                        counter: "stun",
                        target: { target: 0 },
                        count: 1,
                    },
                    {
                        op: "counters",
                        action: "add",
                        counter: "stun",
                        target: { target: 1 },
                        count: 1,
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: { min: 1, max: 2 },
                    controller: "opponent",
                },
            },
        ],
        [
            "a target opponent's permanents, in a chapter ability",
            oracleCard({
                oracleId: "84d0c616-2fce-47f4-bfdd-783741a63fd2",
                name: "Kiora Bests the Sea God",
                manaCost: "{5}{U}{U}",
                typeLine: "Enchantment — Saga",
                oracleText:
                    "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Create an 8/8 blue Kraken creature token with hexproof.\nII — Tap all nonland permanents target opponent controls. They don't untap during their controller's next untap step.\nIII — Gain control of target permanent an opponent controls. Untap it.",
                layout: "saga",
            }),
            {
                name: "Kiora Bests the Sea God",
                types: ["Enchantment"],
                subtypes: ["Saga"],
                manaCost: { X: 5, U: 2 },
                oracleText:
                    "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Create an 8/8 blue Kraken creature token with hexproof.\nII — Tap all nonland permanents target opponent controls. They don't untap during their controller's next untap step.\nIII — Gain control of target permanent an opponent controls. Untap it.",
                chapterAbilities: [
                    {
                        chapters: [1],
                        oracleText:
                            "I — Create an 8/8 blue Kraken creature token with hexproof.",
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Kraken",
                                    types: ["Creature"],
                                    subtypes: ["Kraken"],
                                    power: 8,
                                    toughness: 8,
                                    colors: ["U"],
                                    staticAbilities: ["hexproof"],
                                },
                                controller: "controller",
                            },
                        ],
                    },
                    {
                        chapters: [2],
                        oracleText:
                            "II — Tap all nonland permanents target opponent controls. They don't untap during their controller's next untap step.",
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    filter: { excludeType: "Land" },
                                    controller: { target: 0 },
                                },
                                effects: [
                                    {
                                        op: "tapUntap",
                                        action: "tap",
                                        target: { ref: "$each" },
                                    },
                                ],
                                bindAll: "$group1",
                            },
                            {
                                op: "forEach",
                                select: { set: "bound", ref: "$group1" },
                                effects: [
                                    {
                                        op: "skipNextUntap",
                                        target: { ref: "$each" },
                                    },
                                ],
                            },
                        ],
                        targetRequirement: {
                            type: "player",
                            count: 1,
                            controller: "opponent",
                        },
                    },
                    {
                        chapters: [3],
                        oracleText:
                            "III — Gain control of target permanent an opponent controls. Untap it.",
                        effects: [
                            {
                                op: "gainControl",
                                target: { target: 0 },
                                controller: "controller",
                            },
                            {
                                op: "tapUntap",
                                action: "untap",
                                target: { target: 0 },
                            },
                        ],
                        targetRequirement: {
                            type: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            count: 1,
                            controller: "opponent",
                        },
                    },
                ],
            },
        ],
    ])("%s", (_form, card, expected) => {
        expect(sortKeys(compiled(card))).toEqual(sortKeys(expected));
    });
});

describe("the set named back is one shared piece (CR 608.2c)", () => {
    const BOUND = { set: "bound", ref: "$group1" };
    const UNTAP = { op: "tapUntap", action: "untap" };

    it("behind a group spell it reads the name the sweep froze, kept across sentences", () => {
        const [sweep, untap, grant] = effectsOf(
            "Creatures you control get +1/+1 until end of turn. Untap them. Those creatures gain flying until end of turn."
        );
        expect(sweep).toMatchObject({ op: "forEach", bindAll: "$group1" });
        expect(untap).toMatchObject({ op: "forEach", select: BOUND });
        expect(grant).toMatchObject({ op: "forEach", select: BOUND });
    });

    it("behind several targets it is one instruction per slot", () => {
        expect(
            effectsOf("Tap two target creatures. Untap those creatures.").slice(
                2
            )
        ).toEqual([
            { ...UNTAP, target: { target: 0 } },
            { ...UNTAP, target: { target: 1 } },
        ]);
    });

    it("in a triggered ability it lowers as in a spell", () => {
        const text =
            "creatures you control get +1/+1 until end of turn. Untap them.";
        const trigger = compiled(
            oracleCard({ oracleText: `When this creature enters, ${text}` })
        ).triggerDescriptors![0]!;
        expect(trigger.effects).toEqual(
            effectsOf(text[0]!.toUpperCase() + text.slice(1))
        );
    });

    it("the X bound of a sweep read back moves onto its filter; alone it stays a guard", () => {
        const strip =
            "Each creature with mana value X or less loses all abilities until end of turn.";
        expect(effectsOf(strip)[0]).toMatchObject({
            effects: [{ op: "if" }],
        });
        expect(effectsOf(`${strip} Destroy those creatures.`)[0]).toMatchObject(
            {
                select: { filter: { manaValueAtMost: { X: true } } },
                effects: [{ op: "loseAllAbilities" }],
            }
        );
    });
});

describe("a set named back — refusals", () => {
    it.each([
        [
            "a pronoun after an unrelated sentence",
            "Creatures you control get +1/+1 until end of turn. Draw a card. Untap them.",
        ],
        [
            "a set the sentence before destroyed (CR 400.7)",
            "Destroy all creatures. Untap those creatures.",
        ],
        [
            "a set the sentence before named back and destroyed",
            "Tap all creatures. Destroy those creatures. Untap them.",
        ],
        [
            "a noun the set was not swept as",
            "Untap all lands you control. Those creatures gain flying until end of turn.",
        ],
        [
            "a group announced before a sweep, the nearer antecedent",
            "Tap two target creatures. Untap all lands you control. Draw a card. Untap those creatures.",
        ],
        [
            "a group announced before tokens were created",
            "Tap two target creatures. Create two 1/1 white Soldier creature tokens. Those creatures gain haste until end of turn.",
        ],
        ["one target, which is no set", "Tap target creature. Untap them."],
        [
            "tokens just created",
            "Create two 1/1 red Warrior creature tokens. They gain haste until end of turn.",
        ],
        ["no set at all", "Destroy those creatures."],
        [
            "one player's untap step, whoever controls the creature by then",
            "Tap all creatures target player controls. Those creatures don't untap during that player's next untap step.",
        ],
        [
            "a combat restriction on a set not read as creatures",
            "Tap all lands. They can't block this turn.",
        ],
        [
            "a sweep's own destination on a set named back",
            "Tap all creatures. Exile them.",
        ],
    ])("%s", (_form, text) => {
        expect(stateOf(text)).toBe("unparsed");
    });

    it("an announced group at a distance, behind a head that names a creature of its own", () => {
        const body =
            "tap two target creatures. Draw a card. Untap those creatures.";
        const stateBehind = (head: string) =>
            compileCard(oracleCard({ oracleText: `${head}, ${body}` })).state;
        expect(stateBehind("When this creature enters")).toBe("ready");
        expect(
            stateBehind("Whenever another creature you control enters")
        ).toBe("unparsed");
    });

    it.each([
        ["no printed duration", "Target creature loses all abilities."],
        [
            "another duration",
            "Target creature loses all abilities until your next turn.",
        ],
        [
            "the verb's number against its subject",
            "Target creature lose all abilities until end of turn.",
        ],
        [
            "two verbs of two numbers",
            "Until end of turn, target creature loses all abilities and have base power and toughness 0/1.",
        ],
        [
            "an unknown creature type",
            "Until end of turn, target creature loses all abilities and becomes a blue Zorp with base power and toughness 1/1.",
        ],
        [
            "an exception",
            "All lands lose all abilities except mana abilities until end of turn.",
        ],
    ])("the timed strip: %s", (_form, text) => {
        expect(stateOf(text)).toBe("unparsed");
    });
});

describe("Day of Black Sun — behaviour", () => {
    const TEXT =
        "Each creature with mana value X or less loses all abilities until end of turn. Destroy those creatures.";

    const creature = (id: string, rest: Partial<CardDefinition>) =>
        ({
            id,
            name: id,
            rarity: "common",
            manaCost: { X: 2 },
            types: ["Creature"],
            power: 2,
            toughness: 2,
            ...rest,
        }) as CardDefinition;

    function resolved(x: number): GameState {
        const day = {
            id: "day-probe",
            rarity: "rare",
            ...compiled(spell(TEXT, "Day Probe")),
        } as CardDefinition;
        const idol = creature("idol", {
            staticAbilities: ["indestructible"],
        });
        const giant = creature("giant", { manaCost: { X: 5 } });
        return withTemporaryDefinition(day, () =>
            withTemporaryDefinition(idol, () =>
                withTemporaryDefinition(giant, () => {
                    const state = makeState({
                        players: [
                            makePlayer("p1", {
                                battlefield: [
                                    makeInstance("idol", {
                                        controllerId: "p1",
                                        id: "mine",
                                    }),
                                ],
                            }),
                            makePlayer("p2", {
                                battlefield: [
                                    makeInstance("idol", {
                                        controllerId: "p2",
                                        id: "theirs",
                                    }),
                                    makeInstance("giant", {
                                        controllerId: "p2",
                                        id: "giant",
                                    }),
                                ],
                            }),
                        ],
                    });
                    pushSpell(state, "day-probe", "p1").chosenX = x;
                    resolveTopOfStack(state);
                    return state;
                })
            )
        );
    }

    const left = (state: GameState) =>
        projectPublicState(state, 1, "p1").players.flatMap((p) =>
            p.battlefield.map((c) => c.id)
        );

    it("X = 2 destroys the indestructible creatures of both players and spares mana value 5", () => {
        expect(left(resolved(2))).toEqual(["giant"]);
    });

    it("X = 1 touches nothing", () => {
        const state = resolved(1);
        expect(left(state)).toEqual(["mine", "theirs", "giant"]);
        expect(state.players[0].battlefield[0]!.staticAbilities).toEqual([
            "indestructible",
        ]);
    });
});
