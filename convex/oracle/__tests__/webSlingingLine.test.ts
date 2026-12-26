// The "Web-slinging [cost]" keyword line (CR 702.188a, issue #14347).
//
//  1. GOLDEN fixtures — a real corpus card per accepted cost form: the cost
//     lands on one `CardDefinition.alternativeCosts` entry with a mana leg and
//     a return leg for one TAPPED creature the caster controls.
//  2. REFUSALS — the neighbours the rule must NOT read (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { keywordLineSlot } from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

const reminder = (cost: string) =>
    `(You may cast this spell for ${cost} if you also return a tapped creature you control to its owner's hand.)`;

const RETURN_TAPPED_CREATURE = {
    action: "return",
    filter: { types: "Creature", tapped: true },
    count: 1,
};

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

describe("Web-slinging [cost] — goldens (CR 702.188a)", () => {
    it("Spider-Sense: web-slinging beside a counter for a typed spell or a triggered ability", () => {
        const oracleText = `Web-slinging {U} ${reminder("{U}")}\nCounter target instant spell, sorcery spell, or triggered ability.`;
        expect(
            compiled(
                oracleCard({
                    name: "Spider-Sense",
                    manaCost: "{1}{U}",
                    typeLine: "Instant",
                    oracleText,
                    power: undefined,
                    toughness: undefined,
                })
            )
        ).toEqual({
            name: "Spider-Sense",
            types: ["Instant"],
            manaCost: { X: 1, U: 1 },
            oracleText,
            alternativeCosts: [
                {
                    id: "web-slinging",
                    description: "Web-slinging {U}",
                    mana: { U: 1 },
                    permanent: RETURN_TAPPED_CREATURE,
                },
            ],
            targetRequirement: {
                type: "spell",
                count: 1,
                spellStackKind: "spell-or-triggered-ability",
                spellTypeFilter: ["Instant", "Sorcery"],
            },
            effects: [{ op: "counter", target: { target: 0 } }],
        });
    });

    it("Amazing Spider-Girl: a generic-and-coloured cost on a creature", () => {
        const oracleText = `Web-slinging {2}{W} ${reminder("{2}{W}")}\nFlying, vigilance`;
        expect(
            compiled(
                oracleCard({
                    name: "Amazing Spider-Girl",
                    manaCost: "{3}{W}{W}",
                    typeLine: "Legendary Creature — Spider Human Hero",
                    oracleText,
                    power: "5",
                    toughness: "4",
                })
            )
        ).toMatchObject({
            staticAbilities: ["flying", "vigilance"],
            alternativeCosts: [
                {
                    id: "web-slinging",
                    description: "Web-slinging {2}{W}",
                    mana: { X: 2, W: 1 },
                    permanent: RETURN_TAPPED_CREATURE,
                },
            ],
        });
    });
});

describe("Web-slinging [cost] — refusals (fail-closed)", () => {
    for (const line of [
        "Web-slinging {X}{U}",
        "Web-slinging {W/U}",
        "Web-slinging {U/P}",
        "Web-slinging—Pay 2 life.",
    ]) {
        it(`REFUSES "${line}"`, () => {
            expect(keywordLineSlot.run(line, parseContext()).ok).toBe(false);
        });
    }

    it("a second web-slinging line is a lowering refusal", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Amazing Spider-Girl",
                manaCost: "{3}{W}{W}",
                typeLine: "Legendary Creature — Spider Human Hero",
                oracleText: "Web-slinging {2}{W}\nWeb-slinging {W}",
                power: "5",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("counter a typed spell or an ability (CR 701.6a)", () => {
    it("Sister of Silence: instant spell, sorcery spell, or either kind of ability", () => {
        const definition = compiled(
            oracleCard({
                name: "Sister of Silence",
                manaCost: "{4}{U}",
                typeLine: "Creature — Human Knight",
                oracleText:
                    "Flash\nPsychic Abomination — When this creature enters, counter target instant spell, sorcery spell, activated ability, or triggered ability.",
                power: "3",
                toughness: "3",
            })
        );
        expect(definition.triggerDescriptors).toMatchObject([
            {
                head: { kind: "entered", scope: "self" },
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellStackKind: "any",
                    spellTypeFilter: ["Instant", "Sorcery"],
                },
                effects: [{ op: "counter", target: { target: 0 } }],
            },
        ]);
    });

    it("REFUSES a neighbour that narrows the spell half another way", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Louisoix's Sacrifice",
                manaCost: "{U}",
                typeLine: "Instant",
                oracleText:
                    "Counter target activated ability, triggered ability, or noncreature spell.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
