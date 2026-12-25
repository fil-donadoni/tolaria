// The exile of a library's top, widened three ways (issue #14037):
//
//  - "Choose one of them." between the exile and "you may play that card"
//    (CR 608.2d — the choice is made as the effect is applied);
//  - an exile of "the top X cards …, where X is <count>" (CR 107.3), the count
//    bounded by power (CR 208.1);
//  - "you may exile the top card …. Until end of turn, you may play that
//    card." (CR 608.2c), behind a cast head capped per turn (CR 603.2).
//
// Goldens over real corpus cards, then the refused neighbours (fail-closed,
// ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

function spellEffects(oracleText: string) {
    return compiled({
        name: "Probe",
        manaCost: "{R}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    }).effects;
}

const exile = (count: unknown) => ({
    op: "exileTopOfLibrary",
    player: "controller",
    count,
    bindAll: "$exiled1",
});
const chooseOne = {
    op: "choice",
    kind: "choose-exile-card",
    player: "controller",
    zone: "exile",
    candidates: [{ ref: "$exiled1" }],
    count: 1,
    prompt: "Choose one of the exiled cards.",
    bind: "$chosen2",
};
const grant = (ref: string, window: string) => ({
    op: "grantCastFromExile",
    card: { ref },
    player: "controller",
    window,
    includesLand: true,
});

describe("exile several, choose one, play it (CR 608.2d + CR 305.1)", () => {
    it("Fireglass Mentor: the pick is among the cards this ability exiled", () => {
        const def = compiled({
            name: "Fireglass Mentor",
            manaCost: "{B}{R}",
            typeLine: "Creature — Lizard Warlock",
            oracleText:
                "At the beginning of your second main phase, if an opponent lost life this turn, exile the top two cards of your library. Choose one of them. Until end of turn, you may play that card.",
            power: "2",
            toughness: "1",
        });
        expect(def.triggerDescriptors).toEqual([
            {
                id: "fireglass-mentor-trigger",
                oracleText:
                    "At the beginning of your second main phase, if an opponent lost life this turn, exile the top two cards of your library. Choose one of them. Until end of turn, you may play that card.",
                head: {
                    kind: "phase",
                    phase: "POSTCOMBAT_MAIN",
                    scope: "your",
                },
                condition: {
                    kind: "life-changed-this-turn",
                    player: "opponent",
                    directions: ["lost"],
                    combine: "any",
                },
                effects: [exile(2), chooseOne, grant("$chosen2", "this-turn")],
            },
        ]);
    });

    it("Riverwheel Sweep: until the end of your next turn", () => {
        expect(
            spellEffects(
                "Exile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play that card."
            )
        ).toEqual([
            exile(2),
            chooseOne,
            grant("$chosen2", "until-end-of-your-next-turn"),
        ]);
    });
});

describe("exile the top X, where X is a count (CR 107.3 + CR 208.1)", () => {
    const counted = (filter: object) => ({
        count: { zone: "battlefield", controller: "controller", filter },
    });

    it("Dragonhawk's exile: creatures with power 4 or greater, until your next end step", () => {
        expect(
            spellEffects(
                "Exile the top X cards of your library, where X is the number of creatures you control with power 4 or greater. You may play those cards until your next end step."
            )
        ).toEqual([
            exile(counted({ type: ["Creature"], powerAtLeast: 4 })),
            grant("$exiled1", "until-next-end-step"),
        ]);
    });

    it("an unbounded count is read the same way", () => {
        expect(
            spellEffects(
                "Exile the top X cards of your library, where X is the number of creatures you control. Until the end of your next turn, you may play those cards."
            )
        ).toEqual([
            exile(counted({ type: ["Creature"] })),
            grant("$exiled1", "until-end-of-your-next-turn"),
        ]);
    });

    it("Shamanic Revelation: the power bound counts for a life gain too", () => {
        expect(
            spellEffects(
                "You gain 4 life for each creature you control with power 4 or greater."
            )
        ).toEqual([
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: ["Creature"], powerAtLeast: 4 },
                        times: 4,
                    },
                },
            },
        ]);
    });
});

describe("a set bounded above by power (CR 208.1)", () => {
    it("Arabella, Abandoned Doll: the damage and the life read the same count", () => {
        const def = compiled({
            name: "Arabella, Abandoned Doll",
            manaCost: "{R}{W}",
            typeLine: "Legendary Artifact Creature — Toy",
            oracleText:
                "Whenever Arabella attacks, it deals X damage to each opponent and you gain X life, where X is the number of creatures you control with power 2 or less.",
            power: "1",
            toughness: "3",
        });
        const amount = {
            count: {
                zone: "battlefield",
                controller: "controller",
                filter: { type: ["Creature"], powerAtMost: 2 },
            },
        };
        expect(def.triggerDescriptors?.[0]?.effects).toEqual([
            { op: "dealDamage", amount, to: { player: "opponent" } },
            { op: "gainLife", player: "controller", amount },
        ]);
    });
});

describe("an optional exile, capped per turn on a cast head (CR 608.2c + CR 603.2)", () => {
    it("Harnesser of Storms: declining exiles nothing and grants nothing", () => {
        const text =
            "Whenever you cast a noncreature or Otter spell, you may exile the top card of your library. Until end of turn, you may play that card. This ability triggers only once each turn.";
        const def = compiled({
            name: "Harnesser of Storms",
            manaCost: "{2}{R}",
            typeLine: "Creature — Otter Wizard",
            oracleText: text,
            power: "1",
            toughness: "4",
        });
        expect(def.triggerDescriptors).toEqual([
            {
                id: "harnesser-of-storms-trigger",
                oracleText: text,
                head: {
                    kind: "spell-cast",
                    scope: "you",
                    filter: {
                        any: [
                            { excludeTypes: ["Creature"] },
                            { subtypes: ["Otter"] },
                        ],
                    },
                },
                maxTriggersPerTurn: 1,
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Exile the top card of your library?",
                        bind: "$may2",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$may2" },
                        then: [exile(1), grant("$exiled1", "this-turn")],
                    },
                ],
            },
        ]);
    });

    it("Whispering Wizard: the cap rides the cast head whatever the body", () => {
        const def = compiled({
            name: "Whispering Wizard",
            manaCost: "{3}{U}",
            typeLine: "Creature — Human Wizard",
            oracleText:
                "Whenever you cast a noncreature spell, create a 1/1 white Spirit creature token with flying. This ability triggers only once each turn.",
            power: "3",
            toughness: "2",
        });
        expect(def.triggerDescriptors?.[0]?.maxTriggersPerTurn).toBe(1);
    });
});

describe("refused neighbours (fail-closed)", () => {
    it.each([
        // a choice nothing reads back
        "Exile the top two cards of your library. Choose one of them.",
        "Exile the top two cards of your library. Choose one of them. Draw a card.",
        // one card exiled: "them" names no set
        "Exile the top card of your library. Choose one of them. You may play that card this turn.",
        // the plural after a choice of one
        "Exile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play those cards.",
        // a choice after nothing, or made twice
        "Choose one of them. You may play that card this turn.",
        "Exile the top two cards of your library. Choose one of them. Choose one of them. You may play that card this turn.",
        // the "spend mana as though" rider on the grant is not read
        "Exile the top three cards of target opponent's library. Choose one of them. Until the end of your next turn, you may play that card, and you may spend mana as though it were mana of any color to cast it.",
        // a random pick is not a choice
        "Exile the top two cards of your library. Choose one of them at random. You may play that card this turn.",
        // a tail that defines an X the exile does not print, and the reverse
        "Exile the top two cards of your library, where X is the number of creatures you control. Until the end of your next turn, you may play those cards.",
        // "that card" after a counted X names no one card
        "Exile the top X cards of your library, where X is the number of creatures you control. You may play that card this turn.",
        // the optional exile of several cards still names no "that card"
        "You may exile the top two cards of your library. You may play that card this turn.",
        // the clause one corpus card prints (Dragonhawk's hand tail)
        "Exile the top two cards of your library. You may play those cards until your next end step. At the beginning of your next end step, Probe deals 2 damage to each opponent for each of those cards that are still exiled.",
    ])("%s", (oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{R}",
                typeLine: "Sorcery",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
