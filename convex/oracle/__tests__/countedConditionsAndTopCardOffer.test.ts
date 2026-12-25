// Counted and controlled conditions, the off-turn tapped entry, the attacking
// return from the graveyard and the offer of a looked-at top card, issue
// #14042.
//
//  1. GOLDENS — a real corpus card per accepted form.
//  2. REFUSALS — the neighbours each rule must NOT read.
//
// The engine side is `gre/__tests__/controlledCountStatics.test.ts`,
// `gre/__tests__/returnAttackingFromGraveyard.test.ts` and
// `gre/__tests__/topCardOffer.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string,
    pt?: [string, string]
): OracleCard {
    return {
        oracleId: "00000000-0000-0000-0000-000000000000",
        name,
        manaCost,
        typeLine,
        oracleText,
        ...(pt !== undefined ? { power: pt[0], toughness: pt[1] } : {}),
        layout: "normal",
    };
}

function definitionOf(oracle: OracleCard) {
    const outcome = compileCard(oracle);
    if (outcome.state === "unparsed") throw new Error(JSON.stringify(outcome));
    return outcome.definition;
}

const bear = (oracleText: string) =>
    card("Test Card", "{1}{G}", "Creature — Rat", oracleText, ["2", "2"]);
const spell = (oracleText: string) =>
    card("Test Spell", "{1}{U}", "Instant", oracleText);
const staticsOf = (oracleText: string) =>
    definitionOf(bear(oracleText)).compiledStaticEffects;
const refused = (oracle: OracleCard) =>
    compileCard(oracle).state === "unparsed";

const controls = (filter: object, atLeast = 1) => ({
    kind: "controls",
    filter,
    atLeast,
});

describe("a static behind what a player controls (CR 611.3a)", () => {
    it("Druid of the Spade — a buff and a keyword while you control a token", () => {
        const definition = definitionOf(
            card(
                "Druid of the Spade",
                "{2}{G}",
                "Creature — Rabbit Druid",
                "As long as you control a token, this creature gets +2/+0 and has trample.",
                ["2", "3"]
            )
        );
        const condition = controls({ isToken: true });
        expect(definition.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 2,
                toughness: 0,
                condition,
            },
            {
                kind: "keyword-grant",
                appliesTo: "self",
                keyword: "trample",
                condition,
            },
        ]);
    });

    it("reads both word orders, the count and the ability word alike", () => {
        const three = controls({ types: ["Artifact"] }, 3);
        const grant = {
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: "flying",
            condition: three,
        };
        for (const text of [
            "As long as you control three or more artifacts, this creature has flying.",
            "This creature has flying as long as you control three or more artifacts.",
            "Metalcraft — This creature has flying as long as you control three or more artifacts.",
        ])
            expect(staticsOf(text), text).toEqual([grant]);
    });

    it("'another' leaves the source out of the count", () => {
        expect(
            staticsOf(
                "This creature gets +1/+1 as long as you control another Rat."
            )
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 1,
                toughness: 1,
                condition: controls({ subtypes: ["Rat"], excludeSource: true }),
            },
        ]);
    });

    it.each([
        ["you control a snow land", 1],
        ["you control four or more snow lands", 4],
    ])("a supertype narrows the count: %j (CR 205.4a)", (tail, atLeast) => {
        expect(
            staticsOf(`This creature has trample as long as ${tail}.`)
        ).toMatchObject([
            {
                condition: controls(
                    { types: ["Land"], supertypes: ["Snow"] },
                    atLeast
                ),
            },
        ]);
    });

    it.each([
        "This creature gets +1/+1 as long as you control no other creatures.",
        "This creature gets +1/+1 as long as you control exactly one creature.",
        "This creature gets +1/+1 as long as you control another Merfolk or an Island.",
        // An ability word names one condition: this is not Metalcraft's.
        "Metalcraft — This creature gets +1/+1 as long as you control three or more creatures.",
        // CR 702.8a — flash functions where the card is played from, which no
        // battlefield grant reaches.
        "This creature has flash as long as you control a Desert.",
        "This spell has flash as long as you control a Merfolk.",
    ])("refuses %j", (text) => {
        expect(refused(bear(text))).toBe(true);
    });

    it("quarantines a conditional grant of a keyword whose trigger an expander builds", () => {
        const outcome = compileCard(
            bear("This creature has mentor as long as you control a token.")
        );
        expect(outcome.state).toBe("quarantine");
    });
});

describe("'gets +N/+N for each <permanent> you control' (CR 613.4c)", () => {
    it("counts the others the noun names, under its controller's control", () => {
        expect(
            staticsOf(
                "This creature gets +1/+0 for each other Rat you control."
            )
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 1,
                toughness: 0,
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        subtypes: ["Rat"],
                        excludeSource: true,
                        controllerRelation: "you",
                    },
                },
            },
        ]);
    });

    it.each([
        "This creature gets +1/+0 for each other Rat.",
        "This creature gets +1/+0 for each Rat an opponent controls.",
        "This creature gets +1/+0 for each basic land type among lands you control.",
    ])("refuses %j", (text) => {
        expect(refused(bear(text))).toBe(true);
    });
});

describe("'enters tapped if it's not your turn' (CR 614.1d)", () => {
    it("Eddymurk Crab — the off-turn entry and a group of two targets to tap", () => {
        const definition = definitionOf(
            card(
                "Eddymurk Crab",
                "{5}{U}{U}",
                "Creature — Elemental Crab",
                "Flash\nThis spell costs {1} less to cast for each instant and sorcery card in your graveyard.\nThis creature enters tapped if it's not your turn.\nWhen this creature enters, tap up to two target creatures.",
                ["5", "5"]
            )
        );
        expect(definition.entersTappedUnlessYourTurn).toBe(true);
        expect(definition.entersTapped).toBeUndefined();
        expect(definition.triggerDescriptors).toMatchObject([
            {
                targetRequirement: {
                    type: "Creature",
                    count: { min: 0, max: 2 },
                },
                effects: [
                    { op: "tapUntap", action: "tap", target: { target: 0 } },
                    { op: "tapUntap", action: "tap", target: { target: 1 } },
                ],
            },
        ]);
    });

    it.each([
        "This creature enters tapped if it's your turn.",
        "Creatures enter tapped if it's not your turn.",
    ])("refuses %j", (text) => {
        expect(refused(bear(text))).toBe(true);
    });
});

describe("tapping a group of targets (CR 601.2c)", () => {
    it("Terashi's Cry — one tap per announced slot", () => {
        const definition = definitionOf(
            spell("Tap up to three target creatures.")
        );
        expect(definition.effects).toEqual(
            [0, 1, 2].map((target) => ({
                op: "tapUntap",
                action: "tap",
                target: { target },
            }))
        );
    });

    it("refuses the untap lock over the whole group", () => {
        expect(
            refused(
                spell(
                    "Tap up to two target creatures. Those creatures don't untap during their controller's next untap step."
                )
            )
        ).toBe(true);
    });
});

describe("'return this card … tapped and attacking' (CR 113.6m, CR 508.4)", () => {
    const LINE =
        "you may pay {2}{B}. If you do, return this card from your graveyard to the battlefield tapped and attacking.";

    it("Persistent Marshstalker — functions from the graveyard, one firing per declaration", () => {
        const definition = definitionOf(
            card(
                "Persistent Marshstalker",
                "{1}{B}",
                "Creature — Rat Berserker",
                `This creature gets +1/+0 for each other Rat you control.\nThreshold — Whenever you attack with one or more Rats, if there are seven or more cards in your graveyard, ${LINE}`,
                ["3", "1"]
            )
        );
        expect(definition.triggerDescriptors).toMatchObject([
            {
                zone: "graveyard",
                head: {
                    kind: "attacks",
                    scope: "yours",
                    filter: { subtypes: ["Rat"] },
                    oncePerEventBatch: true,
                },
                condition: { kind: "graveyard-count", atLeast: 7 },
                effects: [
                    { op: "mayPay" },
                    {
                        op: "if",
                        then: [
                            {
                                op: "moveZone",
                                target: { ref: "$source" },
                                to: "battlefield",
                                tapped: true,
                                attacking: true,
                            },
                        ],
                    },
                ],
            },
        ]);
    });

    it.each([
        // Fired once per attacker: the graveyard scan fans nothing out.
        `Whenever a Rat you control attacks, ${LINE}`,
        "Whenever you attack with one or more Rats, return this card from your graveyard to the battlefield attacking.",
    ])("refuses %j", (text) => {
        expect(refused(bear(text))).toBe(true);
    });
});

describe("the offer of a looked-at top card (CR 701.20e)", () => {
    const OFFER =
        "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped.";
    const spellOps = (text: string) => definitionOf(spell(text)).effects;
    const look = {
        op: "libraryLook",
        action: "look",
        player: "controller",
        count: 1,
        bind: "$window1",
    };
    const pick = {
        op: "choice",
        kind: "choose-library-card",
        candidates: [{ ref: "$window1" }],
        filter: { type: "Land" },
        count: { min: 0, max: 1 },
        bind: "$put2",
    };
    const put = {
        op: "moveZone",
        cards: { ref: "$put2" },
        from: "library",
        to: "battlefield",
        tapped: true,
    };
    const toHand = {
        op: "moveZone",
        cards: { ref: "$window1" },
        from: "library",
        to: "hand",
    };

    it("offers the land and leaves any other card on top", () => {
        expect(spellOps(OFFER)).toHaveLength(3);
        expect(spellOps(OFFER)).toMatchObject([look, pick, put]);
    });

    it.each([
        "Otherwise, put it into your hand.",
        "If you don't put the card onto the battlefield, put it into your hand.",
    ])("%j sends what is still in the library to the hand", (fallback) => {
        expect(spellOps(`${OFFER} ${fallback}`)).toMatchObject([
            look,
            pick,
            put,
            toHand,
        ]);
    });

    it("Fecund Greenshell — watches its own entry whatever its P/T, and the others' (CR 201.5, CR 208.1)", () => {
        const definition = definitionOf(
            card(
                "Fecund Greenshell",
                "{3}{G}{G}",
                "Creature — Elemental Turtle",
                `Reach\nAs long as you control ten or more lands, creatures you control get +2/+2.\nWhenever this creature or another creature you control with toughness greater than its power enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. Otherwise, put it into your hand.`,
                ["4", "6"]
            )
        );
        expect(definition.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                filter: { types: ["Creature"], controllerRelation: "you" },
                power: 2,
                toughness: 2,
                condition: controls({ types: ["Land"] }, 10),
            },
        ]);
        expect(definition.triggerDescriptors?.[0]?.head).toEqual({
            kind: "entered",
            scope: "yours",
            filter: { types: ["Creature"], toughnessGreaterThanPower: true },
            orSelf: true,
        });
    });

    it.each([
        "Look at the top card of your library.",
        "If it's a land card, you may put it onto the battlefield.",
        "Look at the top card of your library. If it's a creature card, you may put it onto the battlefield.",
        "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. Otherwise, put it into your graveyard.",
        "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. Draw a card. Otherwise, put it into your hand.",
        "Draw a card. If you don't put the card onto the battlefield, put it into your hand.",
    ])("refuses %j", (text) => {
        expect(refused(spell(text))).toBe(true);
    });
});
