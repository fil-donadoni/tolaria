// Effect-clause referents and target groups (issue #10367): the forms one
// Grammar Cluster added to the shared effect-clause grammar.
//
//  1. GOLDEN — a real Oracle card per accepted form, compiled whole:
//     Surveil N (CR 701.25a), "another <permanent> you control" picked on
//     resolution (CR 201.5), "each of up to N target <permanents>" for a
//     counter and for damage (CR 601.2c), "Untap them." after a group pump
//     (CR 608.2c), "Discard your hand" (CR 701.9a), a graveyard sweep
//     returned tapped (CR 110.5b), a first strike counter (CR 122.1b), and
//     the owner's choice of library end (CR 608.2d).
//  2. REFUSALS — the printed neighbours the rules must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const SURVEIL_CARD = oracleCard({
    oracleId: "a7b12df9-fddd-4cd4-8c09-d54a47867ab6",
    name: "Diresight",
    manaCost: "{2}{B}",
    typeLine: "Sorcery",
    oracleText:
        "Surveil 2, then draw two cards. You lose 2 life. (To surveil 2, look at the top two cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)",
    layout: "normal",
});
const SURVEIL_EXPECTED = {
    name: "Diresight",
    types: ["Sorcery"],
    manaCost: { X: 2, B: 1 },
    oracleText:
        "Surveil 2, then draw two cards. You lose 2 life. (To surveil 2, look at the top two cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)",
    effects: [
        {
            op: "scryReorder",
            player: "controller",
            count: 2,
            destination: "graveyard",
        },
        { op: "draw", player: "controller", count: 2 },
        { op: "loseLife", player: "controller", amount: 2 },
    ],
};

const ANOTHER_OWN_CARD = oracleCard({
    oracleId: "30868d69-2ba3-4373-9d47-4bc8978f35d1",
    name: "Yarok's Wavecrasher",
    manaCost: "{3}{U}",
    typeLine: "Creature — Elemental",
    oracleText:
        "When this creature enters, return another creature you control to its owner's hand.",
    power: "4",
    toughness: "4",
    layout: "normal",
});
const ANOTHER_OWN_EXPECTED = {
    name: "Yarok's Wavecrasher",
    types: ["Creature"],
    subtypes: ["Elemental"],
    manaCost: { X: 3, U: 1 },
    power: 4,
    toughness: 4,
    oracleText:
        "When this creature enters, return another creature you control to its owner's hand.",
    compiledTriggeredAbilities: [
        {
            id: "yarok-s-wavecrasher-trigger",
            oracleText:
                "When this creature enters, return another creature you control to its owner's hand.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeSource: true },
                    count: 1,
                    prompt: "Return another creature you control to its owner's hand.",
                    bind: "$bounce1",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$bounce1" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    ],
};

const GROUP_COUNTERS_CARD = oracleCard({
    oracleId: "a0ee4faa-1ab0-4b4f-a564-ee2358500daf",
    name: "Gavony Silversmith",
    manaCost: "{3}{W}",
    typeLine: "Creature — Human Soldier",
    oracleText:
        "When this creature enters, put a +1/+1 counter on each of up to two target creatures.",
    power: "2",
    toughness: "3",
    layout: "normal",
});
const GROUP_COUNTERS_EXPECTED = {
    name: "Gavony Silversmith",
    types: ["Creature"],
    subtypes: ["Human", "Soldier"],
    manaCost: { X: 3, W: 1 },
    power: 2,
    toughness: 3,
    oracleText:
        "When this creature enters, put a +1/+1 counter on each of up to two target creatures.",
    compiledTriggeredAbilities: [
        {
            id: "gavony-silversmith-trigger",
            oracleText:
                "When this creature enters, put a +1/+1 counter on each of up to two target creatures.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: { type: "Creature", count: { min: 0, max: 2 } },
            effects: [
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$each" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
};

const GROUP_DAMAGE_CARD = oracleCard({
    oracleId: "e56056dc-637e-4229-ae2c-dfd06d24086b",
    name: "Dual Shot",
    manaCost: "{R}",
    typeLine: "Instant",
    oracleText:
        "Dual Shot deals 1 damage to each of up to two target creatures.",
    layout: "normal",
});
const GROUP_DAMAGE_EXPECTED = {
    name: "Dual Shot",
    types: ["Instant"],
    manaCost: { R: 1 },
    oracleText:
        "Dual Shot deals 1 damage to each of up to two target creatures.",
    effects: [
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [{ op: "dealDamage", amount: 1, to: { ref: "$each" } }],
        },
    ],
    targetRequirement: { type: "Creature", count: { min: 0, max: 2 } },
};

const UNTAP_THEM_CARD = oracleCard({
    oracleId: "4879c8f0-8832-4290-bc71-9838940f75cd",
    name: "Valley Floodcaller",
    manaCost: "{2}{U}",
    typeLine: "Creature — Otter Wizard",
    oracleText:
        "Flash\nYou may cast noncreature spells as though they had flash.\nWhenever you cast a noncreature spell, Birds, Frogs, Otters, and Rats you control get +1/+1 until end of turn. Untap them.",
    power: "2",
    toughness: "2",
    layout: "normal",
});
const UNTAP_THEM_EXPECTED = {
    name: "Valley Floodcaller",
    types: ["Creature"],
    subtypes: ["Otter", "Wizard"],
    manaCost: { X: 2, U: 1 },
    power: 2,
    toughness: 2,
    oracleText:
        "Flash\nYou may cast noncreature spells as though they had flash.\nWhenever you cast a noncreature spell, Birds, Frogs, Otters, and Rats you control get +1/+1 until end of turn. Untap them.",
    staticAbilities: ["flash"],
    compiledTriggeredAbilities: [
        {
            id: "valley-floodcaller-trigger",
            oracleText:
                "Whenever you cast a noncreature spell, Birds, Frogs, Otters, and Rats you control get +1/+1 until end of turn. Untap them.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: ["Creature"] },
            },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: ["Bird", "Frog", "Otter", "Rat"] },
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
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: ["Bird", "Frog", "Otter", "Rat"] },
                    },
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
    compiledStaticEffects: [
        {
            kind: "cast-permission",
            grantee: "controller",
            filter: { excludeType: ["Creature"] },
            asThoughFlash: true,
            oracleText:
                "You may cast noncreature spells as though they had flash.",
            id: "controller-spell-04bb399d",
        },
    ],
};

const DISCARD_HAND_CARD = oracleCard({
    oracleId: "ba995901-bb32-45ed-8af8-f98784b5a9b0",
    name: "One with Nothing",
    manaCost: "{B}",
    typeLine: "Instant",
    oracleText: "Discard your hand.",
    layout: "normal",
});
const DISCARD_HAND_EXPECTED = {
    name: "One with Nothing",
    types: ["Instant"],
    manaCost: { B: 1 },
    oracleText: "Discard your hand.",
    effects: [{ op: "discard", player: "controller" }],
};

const TAPPED_SWEEP_CARD = oracleCard({
    oracleId: "3c075bb6-1831-4521-bd8d-4ed2825ae796",
    name: "World Shaper",
    manaCost: "{3}{G}",
    typeLine: "Creature — Merfolk Shaman",
    oracleText:
        "Whenever this creature attacks, you may mill three cards.\nWhen this creature dies, return all land cards from your graveyard to the battlefield tapped.",
    power: "3",
    toughness: "3",
    layout: "normal",
});
const TAPPED_SWEEP_EXPECTED = {
    name: "World Shaper",
    types: ["Creature"],
    subtypes: ["Merfolk", "Shaman"],
    manaCost: { X: 3, G: 1 },
    power: 3,
    toughness: 3,
    oracleText:
        "Whenever this creature attacks, you may mill three cards.\nWhen this creature dies, return all land cards from your graveyard to the battlefield tapped.",
    compiledTriggeredAbilities: [
        {
            id: "world-shaper-trigger",
            oracleText:
                "Whenever this creature attacks, you may mill three cards.",
            head: { kind: "attacks" },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Mill three cards?",
                    bind: "$may1",
                },
                {
                    op: "if",
                    predicate: { binding: "$may1" },
                    then: [{ op: "mill", player: "controller", count: 3 }],
                },
            ],
        },
        {
            id: "world-shaper-trigger-2",
            oracleText:
                "When this creature dies, return all land cards from your graveyard to the battlefield tapped.",
            head: { kind: "died", scope: "self" },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "graveyard",
                        controller: "controller",
                        filter: { type: "Land" },
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    ],
};

const FIRST_STRIKE_COUNTER_CARD = oracleCard({
    oracleId: "29925297-b6d4-4fc8-a585-1425c1482ec6",
    name: "Sanctuary Smasher",
    manaCost: "{4}{R}{R}",
    typeLine: "Creature — Rhino Beast",
    oracleText:
        "First strike\nCycling {2}{R} ({2}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, put a first strike counter on target creature you control.",
    power: "6",
    toughness: "4",
    layout: "normal",
});
const FIRST_STRIKE_COUNTER_EXPECTED = {
    name: "Sanctuary Smasher",
    types: ["Creature"],
    subtypes: ["Rhino", "Beast"],
    manaCost: { X: 4, R: 2 },
    power: 6,
    toughness: 4,
    oracleText:
        "First strike\nCycling {2}{R} ({2}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, put a first strike counter on target creature you control.",
    staticAbilities: ["first strike"],
    activatedAbilities: [
        {
            id: "cycling",
            oracleText:
                "Cycling {2}{R} ({2}{R}, Discard this card: Draw a card.)",
            cost: {
                mana: { generic: 2, R: 1 },
                discardThis: true,
                cyclingCost: true,
            },
            activateFromHand: true,
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
    compiledTriggeredAbilities: [
        {
            id: "sanctuary-smasher-trigger",
            oracleText:
                "When you cycle this card, put a first strike counter on target creature you control.",
            head: { kind: "cycled" },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "first strike",
                    target: { target: 0 },
                    count: 1,
                },
            ],
        },
    ],
};

const LIBRARY_END_CARD = oracleCard({
    oracleId: "09eec5a2-7835-4b24-9dd1-594612ee9152",
    name: "Misleading Motes",
    manaCost: "{3}{U}",
    typeLine: "Instant",
    oracleText:
        "Target creature's owner puts it on their choice of the top or bottom of their library.",
    layout: "normal",
});
const LIBRARY_END_EXPECTED = {
    name: "Misleading Motes",
    types: ["Instant"],
    manaCost: { X: 3, U: 1 },
    oracleText:
        "Target creature's owner puts it on their choice of the top or bottom of their library.",
    effects: [
        {
            op: "optionChoice",
            player: { ownerOf: { target: 0 } },
            prompt: "Put it on the top or bottom of your library.",
            modes: [
                {
                    id: "top",
                    label: "Top of library",
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "library",
                            position: 1,
                        },
                    ],
                },
                {
                    id: "bottom",
                    label: "Bottom of library",
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "library",
                            position: "bottom",
                        },
                    ],
                },
            ],
        },
    ],
    targetRequirement: { type: "Creature", count: 1 },
};

const REFUSED_GREAT_OAK_GUARDIAN = oracleCard({
    oracleId: "5dba7746-c087-4ec1-92ca-ab9882dea24d",
    name: "Great Oak Guardian",
    manaCost: "{5}{G}",
    typeLine: "Creature — Treefolk",
    oracleText:
        "Flash (You may cast this spell any time you could cast an instant.)\nReach\nWhen this creature enters, creatures target player controls get +2/+2 until end of turn. Untap them.",
    power: "4",
    toughness: "5",
    layout: "normal",
});
const REFUSED_RIVALRY = oracleCard({
    oracleId: "da77cf1b-eaeb-4a60-aa16-a1217ce8b550",
    name: "Rivalry",
    manaCost: "{2}{R}",
    typeLine: "Enchantment",
    oracleText:
        "At the beginning of each player's upkeep, if that player controls more lands than each other player, this enchantment deals 2 damage to them.",
    layout: "normal",
});
const REFUSED_WICKED_GUARDIAN = oracleCard({
    oracleId: "dda70e25-b3c5-444d-9dff-1366771bf881",
    name: "Wicked Guardian",
    manaCost: "{3}{B}",
    typeLine: "Creature — Human Noble",
    oracleText:
        "When this creature enters, you may have it deal 2 damage to another creature you control. If you do, draw a card.",
    power: "4",
    toughness: "2",
    layout: "normal",
});
const REFUSED_DOCKWORKER_DRONE = oracleCard({
    oracleId: "aa704b26-729a-4d0f-b92d-56aadb1e20b9",
    name: "Dockworker Drone",
    manaCost: "{1}{W}",
    typeLine: "Artifact Creature — Robot",
    oracleText:
        "This creature enters with a +1/+1 counter on it.\nWhen this creature dies, put its counters on target creature you control.",
    power: "1",
    toughness: "1",
    layout: "normal",
});
const REFUSED_RUN_OUT_OF_TOWN = oracleCard({
    oracleId: "96189b18-8cab-4709-b3b6-c4f2003829eb",
    name: "Run Out of Town",
    manaCost: "{3}{U}",
    typeLine: "Instant",
    oracleText:
        "The owner of target nonland permanent puts it on their choice of the top or bottom of their library.",
    layout: "normal",
});
const REFUSED_WHEEL_OF_FORTUNE = oracleCard({
    oracleId: "a8abd966-de7b-46a3-8ac7-8747ab35653a",
    name: "Wheel of Fortune",
    manaCost: "{2}{R}",
    typeLine: "Sorcery",
    oracleText: "Each player discards their hand, then draws seven cards.",
    layout: "normal",
});

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function gapSpans(card: OracleCard): string[] {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed") return [];
    return outcome.gaps.map((gap) => gap.attribution?.span ?? gap.reason);
}

describe("effect-clause referents and target groups — goldens", () => {
    it.each([
        ["Surveil N, then draw (CR 701.25a)", SURVEIL_CARD, SURVEIL_EXPECTED],
        [
            "another creature you control, picked on resolution (CR 201.5)",
            ANOTHER_OWN_CARD,
            ANOTHER_OWN_EXPECTED,
        ],
        [
            "a counter on each of up to two target creatures (CR 601.2c)",
            GROUP_COUNTERS_CARD,
            GROUP_COUNTERS_EXPECTED,
        ],
        [
            "damage to each of up to two target creatures (CR 601.2c)",
            GROUP_DAMAGE_CARD,
            GROUP_DAMAGE_EXPECTED,
        ],
        [
            "Untap them after a group pump (CR 608.2c)",
            UNTAP_THEM_CARD,
            UNTAP_THEM_EXPECTED,
        ],
        [
            "Discard your hand (CR 701.9a)",
            DISCARD_HAND_CARD,
            DISCARD_HAND_EXPECTED,
        ],
        [
            "a graveyard sweep returned tapped (CR 110.5b)",
            TAPPED_SWEEP_CARD,
            TAPPED_SWEEP_EXPECTED,
        ],
        [
            "a first strike counter (CR 122.1b)",
            FIRST_STRIKE_COUNTER_CARD,
            FIRST_STRIKE_COUNTER_EXPECTED,
        ],
        [
            "the owner's choice of library end (CR 608.2d)",
            LIBRARY_END_CARD,
            LIBRARY_END_EXPECTED,
        ],
    ])("golden — %s", (_form, card, expected) => {
        expect(sortKeys(compiled(card))).toEqual(sortKeys(expected));
    });
});

describe("effect-clause referents and target groups — refusals", () => {
    it("refuses Untap them behind a sweep over an announced player (it would announce the player twice)", () => {
        expect(compileCard(REFUSED_GREAT_OAK_GUARDIAN).state).toBe("unparsed");
    });

    it("refuses them as a damaged player (a plural pronoun, not a player reference)", () => {
        expect(gapSpans(REFUSED_RIVALRY)).toContain("them");
    });

    it("refuses another creature you control as a damage recipient", () => {
        expect(gapSpans(REFUSED_WICKED_GUARDIAN)).toContain(
            "another creature you control"
        );
    });

    it("refuses its counters put on a target (no last-known counter read)", () => {
        expect(gapSpans(REFUSED_DOCKWORKER_DRONE)).toContain(
            "target creature you control"
        );
    });

    it("refuses The owner of target … puts it (only the possessive spelling is read)", () => {
        expect(compileCard(REFUSED_RUN_OUT_OF_TOWN).state).toBe("unparsed");
    });

    it("refuses Each player discards their hand (only the controller's own hand is read)", () => {
        expect(gapSpans(REFUSED_WHEEL_OF_FORTUNE)).toContain(
            "Each player discards their hand"
        );
    });
});
