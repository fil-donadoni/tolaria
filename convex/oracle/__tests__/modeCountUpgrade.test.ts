// "Choose one. If <condition>, [you may ]choose <count> instead." (CR 700.2):
// a condition that changes HOW MANY modes are chosen, lowered onto
// `ModeSelection.when`. One reader serves the modal spell and the modal
// triggered ability.
//
//  1. GOLDENS — one real corpus card per accepted condition, compiled whole.
//  2. REFUSALS — the printed neighbours, and a condition read at a moment the
//     engine could not answer it.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { modeCountUpgradeRule } from "../grammar/shared/modeCount";
import { KIRK, PYRRHIC_STRIKE } from "./modeCountUpgradeCards.fixture";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    // Compiled and read whole is not enough: a card stopped short of `ready`
    // is not in the game.
    expect(outcome.state).toBe("ready");
    return outcome;
}

function spell(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const SOUL_TRANSFER = spell(
    "Soul Transfer",
    "{1}{B}{B}",
    "Sorcery",
    "Choose one. If you control an artifact and an enchantment as you cast this spell, you may choose both instead.\n• Exile target creature or planeswalker.\n• Return target creature or planeswalker card from your graveyard to your hand."
);

const PROPHETIC_TITAN = oracleCard({
    name: "Prophetic Titan",
    manaCost: "{4}{U}{R}",
    typeLine: "Creature — Giant Wizard",
    power: "4",
    toughness: "4",
    oracleText:
        "Delirium — When this creature enters, choose one. If there are four or more card types among cards in your graveyard, choose both instead.\n• This creature deals 4 damage to any target.\n• Look at the top four cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.",
});

const COLLECTIVE_OVERRIDE = spell(
    "Collective Override",
    "{2}{W}{U}",
    "Instant",
    "Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• Create a 1/1 colorless Borg artifact creature token for each attacking creature.\n• Draw a card for each attacking creature."
);

const WAIL_OF_THE_FORGOTTEN = spell(
    "Wail of the Forgotten",
    "{U}{B}",
    "Sorcery",
    "Descend 8 — Choose one. If there are eight or more permanent cards in your graveyard as you cast this spell, choose one or more instead.\n• Return target nonland permanent to its owner's hand.\n• Target opponent discards a card.\n• Look at the top three cards of your library. Put one of them into your hand and the rest into your graveyard."
);

describe("a condition on how many modes (CR 700.2a) — modal spells", () => {
    it("Pyrrhic Strike: the additional cost paid makes both mandatory", () => {
        expect(sortKeys(compiled(PYRRHIC_STRIKE).definition)).toEqual(
            sortKeys({
                name: "Pyrrhic Strike",
                types: ["Instant"],
                manaCost: { X: 2, W: 1 },
                oracleText: PYRRHIC_STRIKE.oracleText,
                kickers: [
                    {
                        id: "blight",
                        description: "Blight 2",
                        keyword: "blight",
                        permanent: {
                            action: "blight",
                            filter: { types: ["Creature"] },
                            count: 1,
                            counters: 2,
                        },
                    },
                ],
                modeSelection: {
                    min: 1,
                    max: 1,
                    when: {
                        condition: { additionalCostPaid: "blight" },
                        min: 2,
                        max: 2,
                    },
                },
                modes: [
                    {
                        id: "pyrrhic-strike-mode-1",
                        label: "Destroy target artifact or enchantment",
                        oracleText: "Destroy target artifact or enchantment.",
                        targetRequirement: {
                            type: ["Artifact", "Enchantment"],
                            count: 1,
                        },
                        effects: [{ op: "destroy", target: { target: 0 } }],
                    },
                    {
                        id: "pyrrhic-strike-mode-2",
                        label: "Destroy target creature with mana value 3 or greater",
                        oracleText:
                            "Destroy target creature with mana value 3 or greater.",
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            mvFilter: { min: 3 },
                        },
                        effects: [{ op: "destroy", target: { target: 0 } }],
                    },
                ],
            })
        );
    });

    it("Soul Transfer: two controls clauses must both hold", () => {
        expect(compiled(SOUL_TRANSFER).definition.modeSelection).toEqual({
            min: 1,
            max: 1,
            when: {
                condition: {
                    allOf: [
                        { controls: { types: ["Artifact"] } },
                        { controls: { types: ["Enchantment"] } },
                    ],
                },
                min: 1,
                max: 2,
            },
        });
    });

    it("Collective Override: controlling a commander (CR 903.3d)", () => {
        expect(compiled(COLLECTIVE_OVERRIDE).definition.modeSelection).toEqual({
            min: 1,
            max: 1,
            when: {
                condition: { controlsCommander: true },
                min: 1,
                max: 2,
            },
        });
    });

    it("Wail of the Forgotten: permanent cards in the graveyard (CR 110.4a)", () => {
        expect(
            compiled(WAIL_OF_THE_FORGOTTEN).definition.modeSelection
        ).toEqual({
            min: 1,
            max: 1,
            when: {
                condition: {
                    comparison: {
                        left: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                                filter: {
                                    type: [
                                        "Artifact",
                                        "Battle",
                                        "Creature",
                                        "Enchantment",
                                        "Land",
                                        "Planeswalker",
                                    ],
                                },
                            },
                        },
                        op: "ge",
                        right: 8,
                    },
                },
                min: 1,
                max: 3,
            },
        });
    });
});

describe("a condition on how many modes (CR 700.2b) — modal triggers", () => {
    it("Captain James T. Kirk: an empty hand opens one or more", () => {
        expect(sortKeys(compiled(KIRK).definition)).toEqual(
            sortKeys({
                name: "Captain James T. Kirk",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Officer"],
                manaCost: { X: 2, R: 1 },
                power: 2,
                toughness: 2,
                oracleText: KIRK.oracleText,
                triggerDescriptors: [
                    {
                        id: "captain-james-t-kirk-trigger",
                        oracleText: KIRK.oracleText,
                        head: { kind: "enters-or-attacks" },
                        effects: [],
                        modeSelection: {
                            min: 1,
                            max: 1,
                            when: {
                                condition: {
                                    comparison: {
                                        left: {
                                            count: {
                                                zone: "hand",
                                                controller: "controller",
                                            },
                                        },
                                        op: "le",
                                        right: 0,
                                    },
                                },
                                min: 1,
                                max: 3,
                            },
                        },
                        modes: [
                            {
                                id: "captain-james-t-kirk-trigger-mode-1",
                                label: "Discard a card, then draw a card",
                                oracleText: "Discard a card, then draw a card.",
                                effects: [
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
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
                                    },
                                ],
                            },
                            {
                                id: "captain-james-t-kirk-trigger-mode-2",
                                label: "Create a 1/1 red Officer creature token",
                                oracleText:
                                    "Create a 1/1 red Officer creature token.",
                                effects: [
                                    {
                                        op: "createToken",
                                        controller: "controller",
                                        token: {
                                            name: "Officer",
                                            types: ["Creature"],
                                            subtypes: ["Officer"],
                                            colors: ["R"],
                                            power: 1,
                                            toughness: 1,
                                        },
                                    },
                                ],
                            },
                            {
                                id: "captain-james-t-kirk-trigger-mode-3",
                                label: "Creatures you control get +1/+0 until end of turn",
                                oracleText:
                                    "Creatures you control get +1/+0 until end of turn.",
                                effects: [
                                    {
                                        op: "forEach",
                                        select: {
                                            set: "permanents",
                                            zone: "battlefield",
                                            controller: "controller",
                                            filter: { type: "Creature" },
                                        },
                                        effects: [
                                            {
                                                op: "pump",
                                                target: { ref: "$each" },
                                                power: 1,
                                                toughness: 0,
                                                duration: {
                                                    phase: "end-of-turn",
                                                },
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Prophetic Titan: card types among the graveyard make both mandatory", () => {
        expect(
            compiled(PROPHETIC_TITAN).definition.triggerDescriptors?.[0]
                ?.modeSelection
        ).toEqual({
            min: 1,
            max: 1,
            when: {
                condition: {
                    comparison: {
                        left: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                                countTypes: true,
                            },
                        },
                        op: "ge",
                        right: 4,
                    },
                },
                min: 2,
                max: 2,
            },
        });
    });
});

describe("one reader, two positions", () => {
    const upgrade = (
        condition: string,
        at: "spell" | "trigger",
        tail = "you may choose both instead.",
        modeCount = 2
    ) =>
        modeCountUpgradeRule(at, modeCount).run(
            `Choose one. If ${condition}, ${tail}`,
            parseContext()
        );

    it("reads the same clause to the same value behind both", () => {
        const spellRead = upgrade("you control an artifact", "spell");
        const triggerRead = upgrade("you control an artifact", "trigger");
        expect(spellRead.ok).toBe(true);
        expect(triggerRead).toEqual(spellRead);
    });

    // CR 601.2a — the card being cast has left the hand (or the graveyard)
    // before its modes are chosen; the engine still counts it there.
    it.each([
        "you have no cards in hand",
        "there are four or more card types among cards in your graveyard",
    ])("refuses %s on a spell, reads it on a trigger", (condition) => {
        expect(upgrade(condition, "spell").ok).toBe(false);
        expect(upgrade(condition, "trigger").ok).toBe(true);
    });

    it.each([
        "this spell's additional cost was paid",
        "you control an artifact as you cast this spell",
    ])("refuses %s on a trigger: no cast to ask about", (condition) => {
        expect(upgrade(condition, "trigger").ok).toBe(false);
        expect(upgrade(condition, "spell").ok).toBe(true);
    });

    it.each([
        // "Any number" prints no floor of one; the announcement
        // needs one.
        "choose any number instead.",
        "choose two instead.",
        "you may choose one or more instead.",
        "choose three instead.",
    ])("refuses the count %s", (tail) => {
        // Three modes, so "two" is not refused for want of a third.
        expect(upgrade("you control an artifact", "spell", tail, 3).ok).toBe(
            false
        );
    });

    it('"both" names two modes', () => {
        expect(
            modeCountUpgradeRule("spell", 3).run(
                "Choose one. If you control an artifact, choose both instead.",
                parseContext()
            ).ok
        ).toBe(false);
    });
});
