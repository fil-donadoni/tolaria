// "Draw that many cards" — the count-noun twin of "that much" (issue #11412,
// CR 120.3 / 121.1 / 510.1).
//
//  1. GOLDENS — every accepted form is a real corpus card, compiled whole and
//     compared with `sortKeys` equality: the self combat-damage head (Fear of
//     Failed Tests), the self "is dealt damage" head (Illusory Ambusher), the
//     "you may" form behind "a creature you control deals combat damage"
//     (Starwinder), and the "then discard a card" sequence (April). The
//     "you may" form under the self head, Cold-Eyed Selkie, is a
//     `GOLDEN_FIXTURES` row (`goldenFixtures.test.ts` compares it whole): under
//     the `mayPay` gate the canned smoke scenario reads `$event.amount` as a
//     runtime snapshot, so the fixture is what lets the form reach `ready`.
//  2. REFUSALS — "that many" behind a head that carries no amount: the
//     lowering site binds nothing, so the line stays `unparsed` rather than
//     drawing 0. Terrasymbiosis's counters-put head is one of them until it
//     carries `COUNTER_ADDED.added`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: ReturnType<typeof oracleCard>) =>
    compileCard(card).state === "unparsed";

const DRAW_EVENT_AMOUNT = {
    op: "draw",
    player: "controller",
    count: { ref: "$event.amount" },
};

describe("draw that many cards — goldens (issue #11412)", () => {
    it("Fear of Failed Tests: behind the self combat-damage head, 'that many' is the damage dealt", () => {
        const oracleText =
            "Whenever this creature deals combat damage to a player, draw that many cards.";
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Fear of Failed Tests",
                        manaCost: "{4}{U}",
                        typeLine: "Enchantment Creature — Nightmare",
                        oracleText,
                        power: "2",
                        toughness: "7",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Fear of Failed Tests",
                types: ["Enchantment", "Creature"],
                subtypes: ["Nightmare"],
                manaCost: { X: 4, U: 1 },
                power: 2,
                toughness: 7,
                oracleText,
                compiledTriggeredAbilities: [
                    {
                        id: "fear-of-failed-tests-trigger",
                        oracleText,
                        head: { kind: "combat-damage-to-player" },
                        effects: [DRAW_EVENT_AMOUNT],
                    },
                ],
            })
        );
    });

    it("Illusory Ambusher: behind 'is dealt damage', 'that many' is the damage taken", () => {
        const trigger =
            "Whenever this creature is dealt damage, draw that many cards.";
        const oracleText = `Flash (You may cast this spell any time you could cast an instant.)\n${trigger}`;
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Illusory Ambusher",
                        manaCost: "{4}{U}",
                        typeLine: "Creature — Cat Illusion",
                        oracleText,
                        power: "4",
                        toughness: "1",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Illusory Ambusher",
                types: ["Creature"],
                subtypes: ["Cat", "Illusion"],
                manaCost: { X: 4, U: 1 },
                power: 4,
                toughness: 1,
                oracleText,
                staticAbilities: ["flash"],
                compiledTriggeredAbilities: [
                    {
                        id: "illusory-ambusher-trigger",
                        oracleText: trigger,
                        head: { kind: "damage-taken", scope: "self" },
                        effects: [DRAW_EVENT_AMOUNT],
                    },
                ],
            })
        );
    });

    it("Starwinder: 'you may draw that many cards' gates the draw behind a may, each creature's damage its own amount", () => {
        const trigger =
            "Whenever a creature you control deals combat damage to a player, you may draw that many cards.";
        const oracleText = `${trigger}\nWarp {2}{U}{U} (You may cast this card from your hand for its warp cost. Exile this creature at the beginning of the next end step, then you may cast it from exile on a later turn.)`;
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Starwinder",
                        manaCost: "{5}{U}{U}",
                        typeLine: "Creature — Leviathan",
                        oracleText,
                        power: "7",
                        toughness: "7",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Starwinder",
                types: ["Creature"],
                subtypes: ["Leviathan"],
                manaCost: { X: 5, U: 2 },
                power: 7,
                toughness: 7,
                oracleText,
                staticAbilities: ["warp"],
                warp: {
                    id: "warp",
                    description: "Warp {2}{U}{U}",
                    mana: { X: 2, U: 2 },
                },
                compiledTriggeredAbilities: [
                    {
                        id: "starwinder-trigger",
                        oracleText: trigger,
                        head: {
                            kind: "damage-dealt",
                            source: "yours",
                            sourceFilter: { types: ["Creature"] },
                            recipient: "player",
                            combat: true,
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Draw that many cards?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [DRAW_EVENT_AMOUNT],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("April, Reporter of the Weird: 'draw that many cards, then discard a card' reads the amount in the sequence's first half", () => {
        const oracleText =
            "Whenever April deals combat damage to a player, draw that many cards, then discard a card.";
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "April, Reporter of the Weird",
                        manaCost: "{2}{U}",
                        typeLine: "Legendary Creature — Human Detective",
                        oracleText,
                        power: "2",
                        toughness: "2",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "April, Reporter of the Weird",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Detective"],
                manaCost: { X: 2, U: 1 },
                power: 2,
                toughness: 2,
                oracleText,
                compiledTriggeredAbilities: [
                    {
                        id: "april-reporter-of-the-weird-trigger",
                        oracleText,
                        head: { kind: "combat-damage-to-player" },
                        effects: [
                            DRAW_EVENT_AMOUNT,
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zone: "hand",
                                count: 1,
                                prompt: "Discard a card.",
                                bind: "$discard1",
                            },
                            {
                                op: "discard",
                                player: "controller",
                                cards: { ref: "$discard1" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("draw that many cards — refusals (issue #11412)", () => {
    it("refuses 'that many' behind a head that carries no amount", () => {
        expect(
            refused(
                oracleCard({
                    name: "Amountless Attacker",
                    oracleText:
                        "Whenever this creature attacks, draw that many cards.",
                })
            )
        ).toBe(true);
    });

    it("refuses 'that many' behind the counters-put head: it carries no amount yet", () => {
        expect(
            refused(
                oracleCard({
                    name: "Terrasymbiosis",
                    manaCost: "{2}{G}",
                    typeLine: "Enchantment",
                    oracleText:
                        "Whenever you put one or more +1/+1 counters on a creature you control, you may draw that many cards.",
                    power: undefined,
                    toughness: undefined,
                })
            )
        ).toBe(true);
    });
});
