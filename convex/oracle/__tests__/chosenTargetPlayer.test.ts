// "Choose target opponent. If they lost life this turn, <A>. Otherwise, <B>."
// — a trigger that announces a player target with a sentence doing nothing
// else, then branches on that player's per-turn life-loss tally, each branch
// naming the chosen player by pronoun (CR 115.1d, CR 119.3, CR 608.2c).
//
//  1. GOLDEN — Thought-Stalker Warlock, compiled whole: the announced
//     opponent, an `if`/`else` over `lifeLostThisTurn` of that target, the
//     reveal-pick-discard branch and the plain discard branch.
//  2. REFUSALS — the corpus neighbours that print the same head over an
//     engine surface the DSL has no shape for, and the head or its branches
//     standing alone.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const WARLOCK_TRIGGER =
    "When this creature enters, choose target opponent. If they lost life this turn, they reveal their hand, you choose a nonland card from it, and they discard that card. Otherwise, they discard a card.";
const WARLOCK = `Menace (This creature can't be blocked except by two or more creatures.)\n${WARLOCK_TRIGGER}`;

function creature(oracleText: string) {
    return oracleCard({
        name: "Test Stalker",
        manaCost: "{2}{B}",
        typeLine: "Creature — Lizard Warlock",
        oracleText,
    });
}

describe("chosen target player — golden (CR 115.1d, CR 119.3)", () => {
    it("Thought-Stalker Warlock: announce, branch on life lost, pick or discard", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "25a63171-a1a0-4c61-ac61-49bb59fe83c1",
                name: "Thought-Stalker Warlock",
                manaCost: "{2}{B}",
                typeLine: "Creature — Lizard Warlock",
                oracleText: WARLOCK,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Thought-Stalker Warlock",
                types: ["Creature"],
                subtypes: ["Lizard", "Warlock"],
                manaCost: { X: 2, B: 1 },
                power: 2,
                toughness: 2,
                oracleText: WARLOCK,
                staticAbilities: ["menace"],
                triggerDescriptors: [
                    {
                        id: "thought-stalker-warlock-trigger",
                        oracleText: WARLOCK_TRIGGER,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "player",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "if",
                                predicate: {
                                    left: {
                                        lifeLostThisTurn: {
                                            of: { target: 0 },
                                        },
                                    },
                                    op: "ge",
                                    right: 1,
                                },
                                then: [
                                    {
                                        op: "reveal",
                                        player: { target: 0 },
                                        zone: "hand",
                                    },
                                    {
                                        op: "choice",
                                        kind: "choose-hand-card",
                                        player: "controller",
                                        zoneOwnerId: { target: 0 },
                                        zone: "hand",
                                        filter: { excludeType: "Land" },
                                        count: 1,
                                        prompt: "Choose a nonland card from that player's hand.",
                                        bind: "$picked1",
                                    },
                                    {
                                        op: "discard",
                                        player: { target: 0 },
                                        cards: { ref: "$picked1" },
                                    },
                                ],
                                else: [
                                    {
                                        op: "choice",
                                        kind: "discard-hand",
                                        player: { target: 0 },
                                        zone: "hand",
                                        count: 1,
                                        prompt: "Discard a card.",
                                        bind: "$discard2",
                                    },
                                    {
                                        op: "discard",
                                        player: { target: 0 },
                                        cards: { ref: "$discard2" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("chosen target player — refusals (fail-closed)", () => {
    const HEAD = "When this creature enters, choose target opponent.";
    const IF_LOST =
        "If they lost life this turn, they reveal their hand, you choose a nonland card from it, and they discard that card.";
    const OTHERWISE = "Otherwise, they discard a card.";
    const refused: readonly (readonly [string, string])[] = [
        // The corpus neighbours: the same head over surfaces with no shape.
        [
            "Sen Triplets (casting from another player's hand)",
            "At the beginning of your upkeep, choose target opponent. This turn, that player can't cast spells or activate abilities and plays with their hand revealed. You may play lands and cast spells from that player's hand this turn.",
        ],
        [
            "Xanathar (playing from another player's library)",
            "At the beginning of your upkeep, choose target opponent. Until end of turn, that player can't cast spells, you may look at the top card of their library any time, you may play the top card of their library, and you may spend mana as though it were mana of any color to cast spells this way.",
        ],
        [
            "Speedbrood Stalker (a secret choice)",
            "When this creature enters, choose target opponent. Secretly choose a creature or planeswalker that player controls. That player sacrifices a creature or planeswalker of their choice, then sacrifices the chosen permanent.",
        ],
        [
            "The Motherlode (energy equal to a count)",
            "When this creature enters, choose target opponent. You get an amount of {E} (energy counters) equal to the number of nonbasic lands that player controls.",
        ],
        // The parts standing alone or out of order.
        ["the head alone", HEAD],
        ["the head with only its if-branch", `${HEAD} ${IF_LOST}`],
        [
            "the branches with no chosen player",
            `When this creature enters, ${IF_LOST.charAt(0).toLowerCase()}${IF_LOST.slice(1)} ${OTHERWISE}`,
        ],
        ["the otherwise before the if", `${HEAD} ${OTHERWISE} ${IF_LOST}`],
        [
            "a condition no row reads (gained life)",
            `${HEAD} If they gained life this turn, they reveal their hand, you choose a nonland card from it, and they discard that card. ${OTHERWISE}`,
        ],
        [
            "a pick filter no row reads",
            `${HEAD} If they lost life this turn, they reveal their hand, you choose a card with mana value 4 or greater from it, and they discard that card. ${OTHERWISE}`,
        ],
        [
            "a second announced target in a branch",
            `${HEAD} ${IF_LOST} Otherwise, target player discards a card.`,
        ],
        [
            "an effect printed before the head",
            `When this creature enters, draw a card. Choose target opponent. ${IF_LOST} ${OTHERWISE}`,
        ],
    ];
    it.each(refused)("refuses %s", (_label, text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });

    it("refuses the head on a spell (a trigger's form only)", () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Sorcery",
                power: undefined,
                toughness: undefined,
                oracleText: `Choose target opponent. ${IF_LOST} ${OTHERWISE}`,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
