// Flavor-named forms (issue #14015): the flavor/ability-word prefixes CR
// 207.2d names "no special rules meaning", and the clauses behind them.
//
//  1. GOLDEN — Test of Courage (a flavor-named mode, CR 700.2 + CR 207.2d),
//     Voq, Torchbearer (the as-enters copy of a graveyard creature card,
//     CR 707.2 + CR 614.1c, behind a flavor word) and Cecil, Dark Knight
//     (CR 119.1's half-starting-life gate over "untap {self} and transform
//     it", CR 701.26b + CR 701.27a; its back face's CR 508.1k attacking
//     sweep), each compiled whole.
//  2. REFUSALS — the printed neighbours each rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const TEST_OF_COURAGE = oracleCard({
    oracleId: "101b2387-58a1-4ef9-8395-0024713e217b",
    name: "Test of Courage",
    manaCost: "{G}",
    typeLine: "Instant",
    oracleText:
        "Choose one —\n• Alter the Past — Exile target card from a graveyard. You gain 2 life.\n• Obliterate the Transwarp Network — Destroy target artifact or enchantment with mana value 3 or less.",
    power: undefined,
    toughness: undefined,
});

const VOQ_TEXT =
    "Menace\nChoH'a' — You may have Voq enter as a copy of a creature card in a graveyard, except he's a Klingon Spy in addition to his other types and has menace.";

function voqWith(
    oracleText: string,
    typeLine = "Legendary Creature — Klingon Spy"
) {
    return oracleCard({
        oracleId: "1b8be000-e2fd-4157-ace2-7b8603c03fba",
        name: "Voq, Torchbearer",
        manaCost: "{3}{B}",
        typeLine,
        oracleText,
        power: "4",
        toughness: "3",
    });
}

function creature(name: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost: "{1}{B}",
        typeLine: "Creature — Human Knight",
        oracleText,
        power: "2",
        toughness: "2",
    });
}

function instant(name: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost: "{1}{G}",
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const CECIL_ROW = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Cecil, Dark Knight // Cecil, Redeemed Paladin"
)!;

describe("flavor-named forms — golden", () => {
    it("Test of Courage: each flavor-named mode reads as the mode behind it (CR 207.2d)", () => {
        const outcome = compileCard(TEST_OF_COURAGE);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Test of Courage",
                types: ["Instant"],
                manaCost: { G: 1 },
                oracleText:
                    "Choose one —\n• Alter the Past — Exile target card from a graveyard. You gain 2 life.\n• Obliterate the Transwarp Network — Destroy target artifact or enchantment with mana value 3 or less.",
                modes: [
                    {
                        id: "test-of-courage-mode-1",
                        label: "Alter the Past — Exile target card from a graveyard. You gain 2 life",
                        oracleText:
                            "Alter the Past — Exile target card from a graveyard. You gain 2 life.",
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "exile",
                            },
                            { op: "gainLife", player: "controller", amount: 2 },
                        ],
                        targetRequirement: {
                            type: "card",
                            count: 1,
                            zone: "graveyard",
                            controller: "any",
                        },
                    },
                    {
                        id: "test-of-courage-mode-2",
                        label: "Obliterate the Transwarp Network — Destroy target artifact or enchantment with mana value 3 or less",
                        oracleText:
                            "Obliterate the Transwarp Network — Destroy target artifact or enchantment with mana value 3 or less.",
                        effects: [{ op: "destroy", target: { target: 0 } }],
                        targetRequirement: {
                            type: ["Artifact", "Enchantment"],
                            count: 1,
                            mvFilter: { max: 3 },
                        },
                    },
                ],
            })
        );
    });

    it("Voq: enters as a copy of a graveyard creature card, keeping its own subtypes and gaining menace (CR 707.2, CR 707.9a, CR 707.9b)", () => {
        const outcome = compileCard(voqWith(VOQ_TEXT));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Voq, Torchbearer",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Klingon", "Spy"],
                manaCost: { X: 3, B: 1 },
                power: 4,
                toughness: 3,
                oracleText:
                    "Menace\nChoH'a' — You may have Voq enter as a copy of a creature card in a graveyard, except he's a Klingon Spy in addition to his other types and has menace.",
                staticAbilities: ["menace"],
                entersWith: {
                    asEnters: [
                        {
                            kind: "copy",
                            fromGraveyard: { type: "Creature" },
                            opts: {
                                additionalSubtypes: ["Klingon", "Spy"],
                                additionalStaticAbilities: ["menace"],
                            },
                        },
                    ],
                },
            })
        );
    });

    it("Cecil: the half-starting-life gate over untap-and-transform, and the attacking sweep (CR 119.1, CR 508.1k)", () => {
        expect(CECIL_ROW).toBeDefined();
        const outcome = compileCard(CECIL_ROW.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(CECIL_ROW.expected)
        );
        const front = outcome.definition.triggerDescriptors![0]!;
        expect(front.effects![1]).toEqual({
            op: "if",
            predicate: {
                left: { lifeTotal: { of: "controller" } },
                op: "le",
                right: 10,
            },
            then: [
                { op: "tapUntap", action: "untap", target: { ref: "$source" } },
                { op: "transform", target: { ref: "$source" } },
            ],
        });
        const back = outcome.definition.backFace!.triggerDescriptors![0]!;
        expect(back.effects).toEqual([
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature", isAttacking: true },
                    excludeSource: true,
                },
                effects: [
                    {
                        op: "grantAbility",
                        target: { ref: "$each" },
                        ability: "indestructible",
                        duration: { phase: "end-of-turn" },
                    },
                ],
            },
        ]);
    });
});

describe("flavor-named forms — refusals (fail-closed)", () => {
    it("a digit-led mode head is a count, not a flavor name", () => {
        const outcome = compileCard(
            instant(
                "Counted Modes",
                "Choose one —\n• 2 — Draw a card.\n• 3 — You gain 2 life."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("the graveyard copy refuses subtypes the card does not print", () => {
        const outcome = compileCard(
            voqWith(VOQ_TEXT, "Legendary Creature — Human Spy")
        );
        expect(outcome.state).toBe("unparsed");
    });

    it('the graveyard copy refuses "any creature card" with a name exception (Superior Spider-Man\'s form)', () => {
        const outcome = compileCard(
            voqWith(
                "Menace\nMind Swap — You may have Voq enter as a copy of any creature card in a graveyard, except his name is Voq and he's a Klingon Spy in addition to his other types."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("the life gate refuses another comparison", () => {
        const outcome = compileCard(
            creature(
                "Half Knight",
                "Whenever Half Knight deals damage, you lose that much life. Then if your life total is less than half your starting life total, untap Half Knight and transform it."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("the untap chain names only the source", () => {
        const outcome = compileCard(
            creature(
                "Untap Knight",
                "Whenever Untap Knight attacks, untap target creature and transform it."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });

    it('a lone "untap {self}" stays the sentence table\'s, never ambiguous with the frame', () => {
        const outcome = compileCard(
            creature(
                "Vigilant Knight",
                "Whenever Vigilant Knight attacks, untap Vigilant Knight."
            )
        );
        expect(outcome.state).not.toBe("unparsed");
    });

    it("the sweep refuses a blocking role", () => {
        const outcome = compileCard(
            creature(
                "Guard Knight",
                "Whenever Guard Knight blocks, other blocking creatures gain indestructible until end of turn."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
