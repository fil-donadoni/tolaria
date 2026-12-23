// Look at a hand and pick a card from it: "look at target opponent's hand.
// You may choose / exile <a card> from it. …" — the PRIVATE look (CR 400.2)
// heading the same controller's pick a revealed hand heads (CR 701.20a,
// `handRevealPick.test.ts`), with two printed follow-ups: the chosen card
// exiled, then its owner draws (CR 608.2c "If you do"), and the exiled card
// its owner may still play, taxed {2} (CR 601.2f).
//
// Layers:
//
//  1. GOLDEN fixtures — a real corpus card compiled whole, one per accepted
//     form.
//  2. REFUSALS — the neighbours the corpus prints that these rules do not
//     read, so fail-closed is pinned rather than assumed.

import { describe, expect, it } from "vitest";
import type { CardDefinition } from "../../cards/types";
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

function expectDefinition(
    card: ReturnType<typeof oracleCard>,
    expected: Partial<CardDefinition> & Record<string, unknown>
) {
    expect(sortKeys(compiled(card))).toEqual(sortKeys(expected));
}

const OPPONENT = {
    type: "player",
    count: 1,
    controller: "opponent",
} as const;

const LOOK = { op: "lookHand", player: { target: 0 } } as const;

function optionalPick(verb: "choose" | "exile") {
    return {
        op: "choice",
        kind: "choose-hand-card",
        player: "controller",
        zoneOwnerId: { target: 0 },
        zone: "hand",
        filter: { excludeType: "Land" },
        count: { min: 0, max: 1 },
        prompt: `You may ${verb} a nonland card from that player's hand.`,
        bind: "$picked1",
    } as const;
}

const EXILE_PICKED = {
    op: "moveZone",
    cards: { ref: "$picked1" },
    player: { target: 0 },
    from: "hand",
    to: "exile",
} as const;

describe("Look at a hand, pick a card — golden fixtures (CR 400.2, CR 701.13a)", () => {
    it("chosen card exiled, then its owner draws: Salt Vampire", () => {
        const line =
            "When this creature enters, look at target opponent's hand. You may choose a nonland card from it. If you do, that player exiles that card, then draws a card.";
        const text = `Lifelink\n${line}`;
        expectDefinition(
            oracleCard({
                name: "Salt Vampire",
                manaCost: "{1}{B}",
                typeLine: "Creature — Vampire Shapeshifter",
                oracleText: text,
                power: "2",
                toughness: "2",
            }),
            {
                name: "Salt Vampire",
                types: ["Creature"],
                subtypes: ["Vampire", "Shapeshifter"],
                manaCost: { X: 1, B: 1 },
                power: 2,
                toughness: 2,
                oracleText: text,
                staticAbilities: ["lifelink"],
                triggerDescriptors: [
                    {
                        id: "salt-vampire-trigger",
                        oracleText: line,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: OPPONENT,
                        effects: [
                            LOOK,
                            optionalPick("choose"),
                            {
                                op: "if",
                                predicate: {
                                    picksNonEmpty: { ref: "$picked1" },
                                },
                                then: [
                                    EXILE_PICKED,
                                    {
                                        op: "draw",
                                        player: { target: 0 },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            }
        );
    });

    it("exiled card its owner may play, taxed {2}: Zero, Incorporeal Sensate", () => {
        const line =
            "When Zero enters, look at target opponent's hand. You may exile a nonland card from it. For as long as that card remains exiled, its owner may play it. A spell cast this way costs {2} more to cast.";
        const text = `Lifelink\n${line}`;
        const outcome = compiled(
            oracleCard({
                name: "Zero, Incorporeal Sensate",
                manaCost: "{1}{W/B}{W/B}",
                typeLine: "Legendary Artifact Creature — Medusan Scientist",
                oracleText: text,
                power: "2",
                toughness: "2",
            })
        );
        expect(sortKeys(outcome.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "zero-incorporeal-sensate-trigger",
                    oracleText: line,
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: OPPONENT,
                    effects: [
                        LOOK,
                        optionalPick("exile"),
                        EXILE_PICKED,
                        {
                            op: "grantCastFromExile",
                            card: { ref: "$picked1" },
                            player: { target: 0 },
                            window: "while-exiled",
                            includesLand: true,
                            costIncrease: { X: 2 },
                        },
                    ],
                },
            ])
        );
    });
});

describe("Look at a hand, then the reveal's routes — golden fixture (CR 400.2, CR 701.9b)", () => {
    it("chosen card discarded, then its owner draws, any player: Oildeep Gearhulk", () => {
        // The look heads the same "If you do" discard-then-draw route a
        // revealed hand's optional pick takes (`handRevealPick.test.ts`).
        const line =
            "When this creature enters, look at target player's hand. You may choose a card from it. If you do, that player discards that card, then draws a card.";
        const outcome = compiled(
            oracleCard({
                name: "Oildeep Gearhulk",
                manaCost: "{U}{U}{B}{B}",
                typeLine: "Artifact Creature — Construct",
                oracleText: `Lifelink, ward {1}\n${line}`,
                power: "4",
                toughness: "4",
            })
        );
        expect(sortKeys(outcome.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "oildeep-gearhulk-trigger",
                    oracleText: line,
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: { type: "player", count: 1 },
                    effects: [
                        LOOK,
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zoneOwnerId: { target: 0 },
                            zone: "hand",
                            count: { min: 0, max: 1 },
                            prompt: "You may choose a card from that player's hand.",
                            bind: "$picked1",
                        },
                        {
                            op: "if",
                            predicate: { picksNonEmpty: { ref: "$picked1" } },
                            then: [
                                {
                                    op: "discard",
                                    player: { target: 0 },
                                    cards: { ref: "$picked1" },
                                },
                                { op: "draw", player: { target: 0 }, count: 1 },
                            ],
                        },
                    ],
                },
            ])
        );
    });
});

describe("Look at a hand and pick — refusals (fail-closed neighbours)", () => {
    const refused: readonly [string, string][] = [
        [
            "a look no pick follows, then an unread pick verb",
            "When this creature enters, look at target opponent's hand. You may put a nonland card from it on top of their library.",
        ],
        [
            "a look at your own hand",
            "When this creature enters, look at your hand. You may exile a nonland card from it.",
        ],
        [
            "an exile from a looked-at hand with no filter row",
            "When this creature enters, look at target opponent's hand. You may exile a nonlegendary, nonland card from it.",
        ],
        [
            "an exile until this leaves, from a looked-at hand",
            "When this creature enters, look at target opponent's hand. You may exile a nonland card from it until this creature leaves the battlefield.",
        ],
        [
            "the owner's play grant with no tax",
            "When this creature enters, look at target opponent's hand. You may exile a nonland card from it. For as long as that card remains exiled, its owner may play it.",
        ],
        [
            "the tax with no owner's play grant",
            "When this creature enters, look at target opponent's hand. You may exile a nonland card from it. A spell cast this way costs {2} more to cast.",
        ],
        [
            "the owner's play grant behind a chosen-then-exiled card",
            "When this creature enters, look at target opponent's hand. You may choose a nonland card from it. If you do, that player exiles that card, then draws a card. For as long as that card remains exiled, its owner may play it. A spell cast this way costs {2} more to cast.",
        ],
        [
            "an optional exile from a revealed hand",
            "When this creature enters, target opponent reveals their hand. You may exile a nonland card from it.",
        ],
        [
            "a mandatory pick from a looked-at hand",
            "When this creature enters, look at target opponent's hand. You choose a nonland card from it. That player discards that card.",
        ],
        [
            "an exile-then-draw behind a mandatory pick",
            "Target opponent reveals their hand. You choose a nonland card from it. If you do, that player exiles that card, then draws a card.",
        ],
    ];
    it.each(refused)("refuses %s", (_label, oracleText) => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Creature — Human",
                oracleText,
                power: "1",
                toughness: "1",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
