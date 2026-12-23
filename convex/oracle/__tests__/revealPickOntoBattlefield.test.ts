// "Reveal the top N cards of your library. Put a <card> from among them onto
// the battlefield [tapped] and the rest into your graveyard." — the MANDATORY
// pick of ONE card out of a revealed window, put onto the battlefield, with
// the unpicked cards binned in the same sentence (`lookDistribute`).
//
//  1. GOLDENS — real corpus cards compiled whole, `sortKeys` equality, one
//     per argument class of the pick: tapped (Hit It!) and untapped (Cavalier
//     of Thorns' enters line).
//  2. REFUSALS — the neighbours this rule must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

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

const HIT_IT_HASTE = "Creatures you control have haste.";
const HIT_IT_TRIGGER =
    "When this enchantment enters, reveal the top five cards of your library. Put a land card from among them onto the battlefield tapped and the rest into your graveyard.";
const CAVALIER_TRIGGER =
    "When this creature enters, reveal the top five cards of your library. Put a land card from among them onto the battlefield and the rest into your graveyard.";

const probe = (oracleText: string) =>
    oracleCard({
        name: "Probe",
        manaCost: "{2}{G}",
        typeLine: "Enchantment",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

/** A trigger line whose two sentences are `window` then `route`. */
const etb = (window: string, route: string) =>
    probe(`When this enchantment enters, ${window} ${route}`);

describe("reveal, then a mandatory pick onto the battlefield — goldens (CR 608.2c, CR 609.3)", () => {
    it("Hit It!: a land card onto the battlefield tapped, the rest into the graveyard", () => {
        const text = `${HIT_IT_HASTE}\n${HIT_IT_TRIGGER}`;
        const definition = compiled(
            oracleCard({
                name: "Hit It!",
                manaCost: "{1}{R}{G}",
                typeLine: "Enchantment",
                oracleText: text,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Hit It!",
                types: ["Enchantment"],
                manaCost: { X: 1, R: 1, G: 1 },
                oracleText: text,
                compiledStaticEffects: [
                    {
                        kind: "keyword-grant",
                        keyword: "haste",
                        filter: {
                            controllerRelation: "you",
                            types: ["Creature"],
                        },
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "hit-it-trigger",
                        oracleText: HIT_IT_TRIGGER,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "lookDistribute",
                                keepTo: "battlefield",
                                player: "controller",
                                look: 5,
                                take: 1,
                                filter: { type: "Land" },
                                tapped: true,
                                reveal: "window",
                                destination: "graveyard",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Cavalier of Thorns: the untapped pick", () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Cavalier of Thorns",
                        manaCost: "{2}{G}{G}{G}",
                        typeLine: "Creature — Elemental Knight",
                        oracleText: CAVALIER_TRIGGER,
                        power: "5",
                        toughness: "6",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Cavalier of Thorns",
                types: ["Creature"],
                subtypes: ["Elemental", "Knight"],
                manaCost: { X: 2, G: 3 },
                power: 5,
                toughness: 6,
                oracleText: CAVALIER_TRIGGER,
                triggerDescriptors: [
                    {
                        id: "cavalier-of-thorns-trigger",
                        oracleText: CAVALIER_TRIGGER,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "lookDistribute",
                                keepTo: "battlefield",
                                player: "controller",
                                look: 5,
                                take: 1,
                                filter: { type: "Land" },
                                reveal: "window",
                                destination: "graveyard",
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("reveal, then a mandatory pick onto the battlefield — refusals (ADR 0105 § 2)", () => {
    const REVEAL = "reveal the top five cards of your library.";
    const LOOK = "look at the top five cards of your library.";

    it("refuses the mandatory pick from a LOOKED-AT window", () => {
        expect(
            refused(
                etb(
                    LOOK,
                    "Put a land card from among them onto the battlefield tapped and the rest into your graveyard."
                )
            )
        ).toBe(true);
    });

    it("refuses the rest on the bottom of the library", () => {
        expect(
            refused(
                etb(
                    REVEAL,
                    "Put a land card from among them onto the battlefield tapped and the rest on the bottom of your library in a random order."
                )
            )
        ).toBe(true);
    });

    it("refuses a pick of a card that cannot be put onto the battlefield", () => {
        expect(
            refused(
                etb(
                    REVEAL,
                    "Put an instant card from among them onto the battlefield and the rest into your graveyard."
                )
            )
        ).toBe(true);
    });

    it("refuses a plural pick (a different pick count)", () => {
        expect(
            refused(
                etb(
                    REVEAL,
                    "Put any number of land cards from among them onto the battlefield tapped and the rest into your graveyard."
                )
            )
        ).toBe(true);
    });

    it("refuses the mandatory pick with no window before it", () => {
        expect(
            refused(
                probe(
                    "When this enchantment enters, put a land card from among them onto the battlefield tapped and the rest into your graveyard."
                )
            )
        ).toBe(true);
    });
});
