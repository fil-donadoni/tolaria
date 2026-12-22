// "One mana of any type that land | permanent produced" behind a
// tapped-for-mana head (CR 106.1b, CR 605.4a), the "you tap a land | nonland
// permanent for mana" head (CR 106.12), and the "You may put … from among them
// onto the battlefield" pick of a looked-at window (CR 608.2c, CR 110.1).
//
//  1. GOLDENS — real corpus cards compiled whole, `sortKeys` equality, one per
//     accepted form.
//  2. REFUSALS — the neighbours these rules must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const enchantment = (name: string, manaCost: string, oracleText: string) =>
    oracleCard({
        name,
        manaCost,
        typeLine: "Enchantment",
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

const refused = (card: ReturnType<typeof oracleCard>) =>
    compileCard(card).state === "unparsed";

const MANA_FLARE =
    "Whenever a player taps a land for mana, that player adds one mana of any type that land produced.";
const MIRARIS_WAKE_TRIGGER =
    "Whenever you tap a land for mana, add one mana of any type that land produced.";
const KINNAN_TRIGGER =
    "Whenever you tap a nonland permanent for mana, add one mana of any type that permanent produced.";
const KINNAN_ABILITY =
    "{5}{G}{U}: Look at the top five cards of your library. You may put a non-Human creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.";
const ELVISH_REJUVENATOR =
    "When this creature enters, look at the top five cards of your library. You may put a land card from among them onto the battlefield tapped. Put the rest on the bottom of your library in a random order.";

describe("produced-type mana — goldens (CR 106.1b, CR 605.4a)", () => {
    it('Mana Flare: "that player adds" behind "a player taps a land"', () => {
        expect(
            sortKeys(compiled(enchantment("Mana Flare", "{2}{R}", MANA_FLARE)))
        ).toEqual(
            sortKeys({
                name: "Mana Flare",
                types: ["Enchantment"],
                manaCost: { X: 2, R: 1 },
                oracleText: MANA_FLARE,
                triggerDescriptors: [
                    {
                        id: "mana-flare-trigger",
                        oracleText: MANA_FLARE,
                        head: { kind: "tapped-for-mana", scope: "any" },
                        effects: [
                            {
                                op: "addManaOfProducedType",
                                player: { ref: "$event.controllerId" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('Mirari\'s Wake: "add" behind "you tap a land"', () => {
        const definition = compiled(
            enchantment(
                "Mirari's Wake",
                "{3}{G}{W}",
                `Creatures you control get +1/+1.\n${MIRARIS_WAKE_TRIGGER}`
            )
        );
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "mirari-s-wake-trigger",
                    oracleText: MIRARIS_WAKE_TRIGGER,
                    head: {
                        kind: "tapped-for-mana",
                        scope: "yours",
                        filter: { types: "Land" },
                    },
                    effects: [{ op: "addManaOfProducedType" }],
                },
            ])
        );
    });

    it('Kinnan, Bonder Prodigy: "that permanent" behind "you tap a nonland permanent", and a non-Human pick onto the battlefield', () => {
        const text = `${KINNAN_TRIGGER}\n${KINNAN_ABILITY}`;
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Kinnan, Bonder Prodigy",
                        manaCost: "{G}{U}",
                        typeLine: "Legendary Creature — Human Druid",
                        oracleText: text,
                        power: "2",
                        toughness: "2",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Kinnan, Bonder Prodigy",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Druid"],
                manaCost: { U: 1, G: 1 },
                power: 2,
                toughness: 2,
                oracleText: text,
                activatedAbilities: [
                    {
                        id: "kinnan-bonder-prodigy-ability",
                        oracleText: KINNAN_ABILITY,
                        cost: { mana: { X: 5, U: 1, G: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "lookDistribute",
                                keepTo: "battlefield",
                                player: "controller",
                                look: 5,
                                take: 1,
                                filter: {
                                    type: "Creature",
                                    excludeSubtype: "Human",
                                },
                                optional: true,
                                randomBottom: true,
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "kinnan-bonder-prodigy-trigger",
                        oracleText: KINNAN_TRIGGER,
                        head: {
                            kind: "tapped-for-mana",
                            scope: "yours",
                            filter: { excludeTypes: "Land" },
                        },
                        effects: [{ op: "addManaOfProducedType" }],
                    },
                ],
            })
        );
    });

    it("Elvish Rejuvenator: a pick onto the battlefield tapped", () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Elvish Rejuvenator",
                        manaCost: "{2}{G}",
                        typeLine: "Creature — Elf Druid",
                        oracleText: ELVISH_REJUVENATOR,
                        power: "1",
                        toughness: "1",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Elvish Rejuvenator",
                types: ["Creature"],
                subtypes: ["Elf", "Druid"],
                manaCost: { X: 2, G: 1 },
                power: 1,
                toughness: 1,
                oracleText: ELVISH_REJUVENATOR,
                triggerDescriptors: [
                    {
                        id: "elvish-rejuvenator-trigger",
                        oracleText: ELVISH_REJUVENATOR,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "lookDistribute",
                                keepTo: "battlefield",
                                player: "controller",
                                look: 5,
                                take: 1,
                                filter: { type: "Land" },
                                optional: true,
                                tapped: true,
                                randomBottom: true,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("produced-type mana — refusals", () => {
    it('refuses "that land produced" behind a nonland-permanent head', () => {
        expect(
            refused(
                enchantment(
                    "Probe",
                    "{G}",
                    "Whenever you tap a nonland permanent for mana, add one mana of any type that land produced."
                )
            )
        ).toBe(true);
    });

    it('refuses "that permanent produced" behind a land head', () => {
        expect(
            refused(
                enchantment(
                    "Probe",
                    "{G}",
                    "Whenever you tap a land for mana, add one mana of any type that permanent produced."
                )
            )
        ).toBe(true);
    });

    it("refuses the produced type behind a head that tapped nothing", () => {
        expect(
            refused(
                enchantment(
                    "Probe",
                    "{G}",
                    "At the beginning of your upkeep, add one mana of any type that land produced."
                )
            )
        ).toBe(true);
    });

    it('refuses "two mana of any type that land produced"', () => {
        expect(
            refused(
                enchantment(
                    "Probe",
                    "{G}",
                    "Whenever a player taps a land for mana, that player adds two mana of any type that land produced."
                )
            )
        ).toBe(true);
    });

    it("refuses a pick onto the battlefield from a REVEALED window (Aethermage's Touch)", () => {
        expect(
            refused(
                oracleCard({
                    name: "Probe",
                    manaCost: "{2}{G}{U}",
                    typeLine: "Instant",
                    oracleText:
                        "Reveal the top four cards of your library. You may put a creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.",
                    power: undefined,
                    toughness: undefined,
                })
            )
        ).toBe(true);
    });

    it("refuses a pick onto the battlefield after a mill", () => {
        expect(
            refused(
                oracleCard({
                    name: "Probe",
                    manaCost: "{2}{G}",
                    typeLine: "Sorcery",
                    oracleText:
                        "Mill four cards. You may put a permanent card from among them onto the battlefield.",
                    power: undefined,
                    toughness: undefined,
                })
            )
        ).toBe(true);
    });
});
