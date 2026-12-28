// Type-union trigger subjects: "whenever another creature or planeswalker you
// control enters", "whenever a creature or planeswalker you control dies"
// (CR 205.2a — the subject names either card type). The shared subject
// reader takes the union wherever it takes one type; "another", "nontoken"
// and the controller apply to the whole union, and each verb decides whether
// its engine head can carry it.
//
//  1. The SHARED piece — one union read behind several verbs.
//  2. GOLDEN fixtures — a real corpus card compiled whole, one per accepted
//     form.
//  3. The dies union fires on a planeswalker and a creature token, never on
//     an opponent's permanent (CR 700.4 — "dies" is "put into a graveyard
//     from the battlefield").
//  4. REFUSALS — the neighbours the rule must not read (fail-closed).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import { oracleCard } from "./oracle.fixture";

/** Compile a card and return its definition, failing the test if refused. */
function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

describe("type-union trigger subject — the shared piece (CR 205.2a)", () => {
    it("one union, read behind the enters, put-into-a-graveyard and becomes-tapped verbs", () => {
        expect(
            matchSubjectHead(
                "Whenever another creature or planeswalker you control enters"
            )
        ).toEqual({
            kind: "enters",
            scope: "another-yours",
            creaturesOnly: false,
            filter: { types: ["Creature", "Planeswalker"] },
        });
        expect(
            matchSubjectHead(
                "Whenever another artifact or creature you control is put into a graveyard from the battlefield"
            )
        ).toEqual({
            kind: "left-to-graveyard",
            scope: "another-yours",
            filter: { types: ["Artifact", "Creature"] },
        });
        expect(
            matchSubjectHead("Whenever a creature or land becomes tapped")
        ).toEqual({
            kind: "becomes-tapped",
            scope: "any",
            filter: { types: ["Creature", "Land"] },
        });
    });

    it("dies on a union naming a non-creature type is the put-into-a-graveyard head (CR 700.4)", () => {
        expect(
            matchSubjectHead(
                "Whenever another creature or planeswalker you control dies"
            )
        ).toEqual({
            kind: "left-to-graveyard",
            scope: "another-yours",
            filter: { types: ["Creature", "Planeswalker"] },
        });
    });

    it("nontoken applies to the whole union (CR 111.1)", () => {
        expect(
            matchSubjectHead(
                "Whenever another nontoken creature or artifact you control enters"
            )
        ).toEqual({
            kind: "enters",
            scope: "another-yours",
            creaturesOnly: false,
            filter: { types: ["Creature", "Artifact"], isToken: false },
        });
    });
});

const LILIANA_THE_FAULTLESS = oracleCard({
    name: "Liliana the Faultless",
    manaCost: "{W}",
    typeLine: "Legendary Creature — Human Cleric",
    oracleText:
        "Whenever another creature or planeswalker you control enters, you gain 1 life.\n{1}, {T}, Discard a card: Another target creature or planeswalker you control gains hexproof until end of turn.",
    power: "1",
    toughness: "1",
});

const RISING_POPULACE = oracleCard({
    name: "Rising Populace",
    manaCost: "{2}{W}",
    typeLine: "Creature — Human",
    oracleText:
        "Whenever another creature or planeswalker you control dies, put a +1/+1 counter on this creature.",
    power: "2",
    toughness: "2",
});

const VAT_OF_REBIRTH = oracleCard({
    name: "Vat of Rebirth",
    manaCost: "{B}",
    typeLine: "Artifact",
    oracleText:
        "Whenever another artifact or creature you control is put into a graveyard from the battlefield, put an oil counter on this artifact.\n{2}{B}, {T}, Remove four oil counters from this artifact: Return target creature card from your graveyard to the battlefield. Activate only as a sorcery.",
    power: undefined,
    toughness: undefined,
});

const LILIANA_TRIGGER = LILIANA_THE_FAULTLESS.oracleText.split("\n")[0]!;
const LILIANA_ABILITY = LILIANA_THE_FAULTLESS.oracleText.split("\n")[1]!;
const VAT_TRIGGER = VAT_OF_REBIRTH.oracleText.split("\n")[0]!;
const VAT_ABILITY = VAT_OF_REBIRTH.oracleText.split("\n")[1]!;

describe("type-union trigger subject — golden fixtures", () => {
    it("another <A> or <B> you control enters (CR 603.6a): Liliana the Faultless", () => {
        expect(sortKeys(compiled(LILIANA_THE_FAULTLESS))).toEqual(
            sortKeys({
                name: "Liliana the Faultless",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Cleric"],
                manaCost: { W: 1 },
                power: 1,
                toughness: 1,
                oracleText: LILIANA_THE_FAULTLESS.oracleText,
                activatedAbilities: [
                    {
                        id: "liliana-the-faultless-ability",
                        oracleText: LILIANA_ABILITY,
                        cost: {
                            mana: { X: 1 },
                            tap: true,
                            discardFilter: { filter: {}, count: 1 },
                        },
                        useStack: true,
                        effects: [
                            {
                                op: "grantAbility",
                                target: { target: 0 },
                                ability: "hexproof",
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                        targetRequirement: {
                            type: ["Creature", "Planeswalker"],
                            count: 1,
                            controller: "you",
                            excludeSource: true,
                        },
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "liliana-the-faultless-trigger",
                        oracleText: LILIANA_TRIGGER,
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature", "Planeswalker"] },
                        },
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("another <A> or <B> you control dies (CR 700.4): Rising Populace", () => {
        expect(sortKeys(compiled(RISING_POPULACE))).toEqual(
            sortKeys({
                name: "Rising Populace",
                types: ["Creature"],
                subtypes: ["Human"],
                manaCost: { X: 2, W: 1 },
                power: 2,
                toughness: 2,
                oracleText: RISING_POPULACE.oracleText,
                triggerDescriptors: [
                    {
                        id: "rising-populace-trigger",
                        oracleText: RISING_POPULACE.oracleText,
                        head: {
                            kind: "left-to-graveyard",
                            scope: "another-yours",
                            filter: { types: ["Creature", "Planeswalker"] },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("another <A> or <B> you control is put into a graveyard from the battlefield (CR 603.6c): Vat of Rebirth", () => {
        expect(sortKeys(compiled(VAT_OF_REBIRTH))).toEqual(
            sortKeys({
                name: "Vat of Rebirth",
                types: ["Artifact"],
                manaCost: { B: 1 },
                oracleText: VAT_OF_REBIRTH.oracleText,
                activatedAbilities: [
                    {
                        id: "vat-of-rebirth-ability",
                        oracleText: VAT_ABILITY,
                        cost: {
                            mana: { X: 2, B: 1 },
                            tap: true,
                            removeCounter: { type: "oil", count: 4 },
                        },
                        useStack: true,
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "battlefield",
                            },
                        ],
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            zone: "graveyard",
                            controller: "you",
                        },
                        sorcerySpeedOnly: true,
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "vat-of-rebirth-trigger",
                        oracleText: VAT_TRIGGER,
                        head: {
                            kind: "left-to-graveyard",
                            scope: "another-yours",
                            filter: { types: ["Artifact", "Creature"] },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "oil",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

const left = (
    overrides: Partial<Extract<GameEvent, { type: "PERMANENT_LEFT" }>>
): GameEvent => ({
    type: "PERMANENT_LEFT",
    instanceId: "other",
    controllerId: "p1",
    ownerId: "p1",
    types: ["Creature"],
    wasAura: false,
    toZone: "graveyard",
    ...overrides,
});

describe("type-union dies — the compiled ability fires on what the words name (CR 700.4)", () => {
    const definition = {
        ...compiled(RISING_POPULACE),
        id: "test-14355-rising-populace",
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    const fired = (event: GameEvent): number => {
        const populace = makeInstance(definition.id, {
            id: "populace",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [populace] }),
                makePlayer("p2"),
            ],
        });
        return collectTriggers(state, [event]).length;
    };

    it("a planeswalker of yours put into a graveyard fires it", () => {
        expect(fired(left({ types: ["Planeswalker"] }))).toBe(1);
    });

    it("a creature token of yours dying fires it (CR 111.7: it reaches the graveyard)", () => {
        expect(fired(left({ isToken: true }))).toBe(1);
    });

    it("an opponent's planeswalker, an enchantment of yours, or an exiled creature does not", () => {
        expect(
            fired(
                left({
                    types: ["Planeswalker"],
                    controllerId: "p2",
                    ownerId: "p2",
                })
            )
        ).toBe(0);
        expect(fired(left({ types: ["Enchantment"] }))).toBe(0);
        expect(fired(left({ toZone: "exile" }))).toBe(0);
    });
});

describe("type-union trigger subject — refusals (fail-closed)", () => {
    it.each([
        // CR 603.2c — a batched departure has no head for a non-creature.
        "Whenever one or more other creatures and/or artifacts you control die",
        "Whenever one or more artifacts and/or creatures you control are put into a graveyard from the battlefield",
        // CR 115.1 — the target head carries the creature type alone.
        "Whenever a creature or planeswalker you control becomes the target of a spell or ability",
        // CR 508.1a — only creatures attack: a union names a non-creature.
        "Whenever another creature or planeswalker you control attacks",
        // CR 208.1 — a power bound is a creature's.
        "Whenever another creature or planeswalker you control with power 2 or greater enters",
        // The same type twice is no union.
        "Whenever another creature or creature you control enters",
        // A token suffix on a union is no printed form.
        "Whenever an artifact or creature token you control enters",
        // CR 201.5 — "this or another" on a union: no fixture pins it.
        "Whenever this creature or another creature or artifact you control enters",
    ])("%s", (span) => {
        expect(matchSubjectHead(span)).toBeNull();
    });
});
