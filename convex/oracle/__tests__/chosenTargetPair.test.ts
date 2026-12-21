// "Choose target creature you control and target creature you don't control.
// … Then those creatures fight each other." — a fight whose two targets are
// announced up front by a sentence that does nothing else, read back later by
// their descriptors (CR 115.1, CR 608.2c, CR 701.14a).
//
//  1. GOLDEN — Longstalk Brawl, compiled whole: the pair's announcement, a
//     gift-gated counter on "the creature you control" and the fight.
//  2. REFUSALS — the head with no fight, the fight with no head, "the
//     creature you control" with no announced creature, the neighbour heads
//     and followers no fixture covers, and the trailing gift's negated twin.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const HEAD =
    "Choose target creature you control and target creature you don't control.";
const FIGHT = "Then those creatures fight each other.";

function spell(oracleText: string) {
    return oracleCard({
        name: "Test Brawl",
        manaCost: "{G}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const LONGSTALK_BRAWL =
    "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nChoose target creature you control and target creature you don't control. Put a +1/+1 counter on the creature you control if the gift was promised. Then those creatures fight each other.";

describe("chosen target pair — golden (CR 115.1, CR 701.14a)", () => {
    it("Longstalk Brawl: the pair, a gift-gated counter on one, the fight", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "adc8976a-0871-4fd6-9c4c-822ba9549b4b",
                name: "Longstalk Brawl",
                manaCost: "{G}",
                typeLine: "Sorcery",
                oracleText: LONGSTALK_BRAWL,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Longstalk Brawl",
                types: ["Sorcery"],
                manaCost: { G: 1 },
                oracleText: LONGSTALK_BRAWL,
                kickers: [
                    {
                        id: "gift",
                        keyword: "gift",
                        description: "Gift a tapped Fish",
                    },
                ],
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: "gift" },
                            op: "ge",
                            right: 1,
                        },
                        then: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Fish",
                                    types: ["Creature"],
                                    subtypes: ["Fish"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["U"],
                                    entersTapped: true,
                                },
                                controller: "opponent",
                            },
                        ],
                    },
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: "gift" },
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
                        ],
                    },
                    {
                        op: "fight",
                        creature: { target: 0 },
                        other: { target: 1 },
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    controller: "you",
                },
                additionalTargetRequirements: [
                    { type: "Creature", count: 1, controller: "opponent" },
                ],
            })
        );
    });
});

describe("chosen target pair — refusals (fail-closed)", () => {
    const refused: readonly (readonly [string, string])[] = [
        [
            "the head with no fight to feed",
            `${HEAD} Put a +1/+1 counter on the creature you control.`,
        ],
        [
            "the fight with no chosen pair before it",
            `Target creature you control gets +1/+1 until end of turn. ${FIGHT}`,
        ],
        [
            '"the creature you control" with no announced creature',
            "Put a +1/+1 counter on the creature you control.",
        ],
        [
            "a head naming an opponent's creature (no fixture)",
            `Choose target creature you control and target creature an opponent controls. ${FIGHT}`,
        ],
        [
            '"the chosen creatures" (no fixture)',
            `${HEAD} Then the chosen creatures fight each other.`,
        ],
        [
            '"the creature you don\'t control" (no fixture)',
            `${HEAD} Put a +1/+1 counter on the creature you don't control. ${FIGHT}`,
        ],
        [
            "an effect printed before the chosen pair",
            `Draw a card. ${HEAD} ${FIGHT}`,
        ],
        ["a second chosen pair before the fight", `${HEAD} ${HEAD} ${FIGHT}`],
    ];
    it.each(refused)("refuses %s", (_label, text) => {
        expect(compileCard(spell(text)).state).toBe("unparsed");
    });

    it("refuses the head on an activated ability (a spell's form only)", () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Artifact",
                power: undefined,
                toughness: undefined,
                oracleText: `{T}: ${HEAD} ${FIGHT}`,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("trailing gift gate (CR 702.174b)", () => {
    const GIFT =
        "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)";

    it("gates the sentence before it on the promise, like the leading form", () => {
        const trailing = compileCard(
            spell(
                `${GIFT}\nTarget player draws a card. You gain 3 life if the gift was promised.`
            )
        );
        const leading = compileCard(
            spell(
                `${GIFT}\nTarget player draws a card. If the gift was promised, you gain 3 life.`
            )
        );
        expect(trailing.state).not.toBe("unparsed");
        expect(leading.state).not.toBe("unparsed");
        if (trailing.state === "unparsed" || leading.state === "unparsed")
            return;
        expect(trailing.definition.effects).toEqual(leading.definition.effects);
    });

    it("refuses the negated trailing twin (no fixture)", () => {
        expect(
            compileCard(
                spell(
                    `${GIFT}\nTarget player draws a card. You gain 3 life if the gift wasn't promised.`
                )
            ).state
        ).toBe("unparsed");
    });
});
