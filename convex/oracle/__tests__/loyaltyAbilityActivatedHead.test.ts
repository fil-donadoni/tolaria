// "Whenever you activate a loyalty ability" — the loyalty-activation trigger
// head (CR 606.2, CR 606.3).
//
//  1. GOLDEN fixture — a real corpus card compiled whole: Way of the Paradox,
//     whose body also prints CR 305.2's "You may play an additional land this
//     turn" at a trigger, read by the `grantExtraLandDrops` frame (its "may"
//     is the permission, never an `optional` wrapper).
//  2. REFUSALS — the neighbours no fixture reads: the head narrowed to a
//     Chandra planeswalker or to the enchanted planeswalker (other heads), and
//     the intervening-if on the removed loyalty counters (Way of the Mind
//     Sculptor), which the head reads but no condition rule does.

import { describe, expect, it } from "vitest";
import { empowerJaceOps } from "../../cards/abilities/empowerJace";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function unparsedLines(card: ReturnType<typeof oracleCard>): string[] {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed") return [];
    return outcome.gaps.map((gap) => gap.line);
}

const PARADOX_TEXT =
    'When Way of the Paradox enters, empower Jace 5. (Put five loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")\nWhenever you activate a loyalty ability, you gain 1 life. You may play an additional land this turn.';

describe("Loyalty-ability-activated head — golden fixture (CR 606.2)", () => {
    it("Way of the Paradox: the head, then a life gain and CR 305.2's additional land play", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Way of the Paradox",
                manaCost: "{2}{G}",
                typeLine: "Legendary Enchantment",
                oracleText: PARADOX_TEXT,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Way of the Paradox",
                types: ["Enchantment"],
                supertypes: ["Legendary"],
                manaCost: { X: 2, G: 1 },
                oracleText: PARADOX_TEXT,
                compiledTriggeredAbilities: [
                    {
                        id: "way-of-the-paradox-trigger",
                        oracleText:
                            "When Way of the Paradox enters, empower Jace 5.",
                        head: { kind: "entered", scope: "self" },
                        effects: empowerJaceOps(5),
                    },
                    {
                        id: "way-of-the-paradox-trigger-2",
                        oracleText:
                            "Whenever you activate a loyalty ability, you gain 1 life. You may play an additional land this turn.",
                        head: {
                            kind: "loyalty-ability-activated",
                            scope: "you",
                        },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: 1,
                            },
                            {
                                op: "grantExtraLandDrops",
                                player: "controller",
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("Loyalty-ability-activated head — refused neighbours (fail-closed, ADR 0105 § 2)", () => {
    it.each([
        // CR 205.3j — the head narrowed to the planeswalker's subtype is
        // another head (Keral Keep Disciples).
        [
            "Keral Keep Disciples",
            "Creature — Human Monk",
            "Whenever you activate a loyalty ability of a Chandra planeswalker, this creature deals 1 damage to each opponent.",
        ],
        // CR 303.4 — the head narrowed to the Aura's host is another head
        // (Elspeth's Talent).
        [
            "Elspeth's Talent",
            "Enchantment — Aura",
            "Enchant planeswalker\nWhenever you activate a loyalty ability of enchanted planeswalker, creatures you control get +2/+2 and gain vigilance until end of turn.",
        ],
        // CR 603.4 + CR 606.4 — the head is read, the intervening-if on the
        // loyalty counters the cost removed is not.
        [
            "Way of the Mind Sculptor",
            "Legendary Enchantment",
            "Whenever you activate a loyalty ability, if you removed two or more loyalty counters to activate it, draw a card.",
        ],
    ])("%s stays unparsed", (name, typeLine, oracleText) => {
        const card = oracleCard({
            name,
            manaCost: "{1}{U}",
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? { power: "2", toughness: "2" }
                : {}),
        });
        const lines = unparsedLines(card);
        expect(
            lines.some((line) => line.startsWith("Whenever you activate"))
        ).toBe(true);
    });
});
