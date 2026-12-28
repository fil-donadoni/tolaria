// "The amount of life you gained this turn" — one amount read in several
// positions (CR 119.3, CR 107.3), issue #14352.
//
//  1. GOLDENS — a real corpus card per accepted form. The forms whose smoke
//     scenario cannot gain life first are `GOLDEN_FIXTURES` rows
//     (`grammar/fixtures.ts`), checked by `goldenFixtures.test.ts`.
//  2. ONE READER — the "where X is …" tail behind a target's mana-value bound
//     and behind a pump's amount.
//  3. REFUSALS — the neighbours the rule must NOT read.
//
// The engine side is `gre/__tests__/lifeGainedManaValueBound.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";

const MOSEO_CARD: OracleCard = {
    oracleId: "c2e2f21a-0338-44d7-96a5-5a277f0ec419",
    name: "Moseo, Vein's New Dean",
    manaCost: "{2}{B}",
    typeLine: "Legendary Creature — Bird Skeleton Warlock",
    oracleText:
        'Flying\nWhen Moseo enters, create a 1/1 black and green Pest creature token with "Whenever this token attacks, you gain 1 life."\nInfusion — At the beginning of your end step, if you gained life this turn, return up to one target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.',
    power: "2",
    toughness: "1",
    layout: "normal",
};

const MOSEO_DEFINITION = {
    name: "Moseo, Vein's New Dean",
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Bird", "Skeleton", "Warlock"],
    manaCost: {
        X: 2,
        B: 1,
    },
    power: 2,
    toughness: 1,
    oracleText:
        'Flying\nWhen Moseo enters, create a 1/1 black and green Pest creature token with "Whenever this token attacks, you gain 1 life."\nInfusion — At the beginning of your end step, if you gained life this turn, return up to one target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.',
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "moseo-vein-s-new-dean-trigger",
            oracleText:
                'When Moseo enters, create a 1/1 black and green Pest creature token with "Whenever this token attacks, you gain 1 life."',
            head: {
                kind: "entered",
                scope: "self",
            },
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Pest",
                        types: ["Creature"],
                        subtypes: ["Pest"],
                        power: 1,
                        toughness: 1,
                        colors: ["B", "G"],
                        triggeredAbilities: [
                            {
                                id: "pest-token-ability",
                                oracleText:
                                    "Whenever this token attacks, you gain 1 life.",
                                effects: [
                                    {
                                        op: "gainLife",
                                        player: "controller",
                                        amount: 1,
                                    },
                                ],
                                event: "ATTACKERS_DECLARED",
                            },
                        ],
                    },
                    controller: "controller",
                },
            ],
        },
        {
            id: "moseo-vein-s-new-dean-trigger-2",
            oracleText:
                "Infusion — At the beginning of your end step, if you gained life this turn, return up to one target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
            head: {
                kind: "phase",
                phase: "END_STEP",
                scope: "your",
            },
            condition: {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained"],
                combine: "any",
            },
            targetRequirement: {
                type: "Creature",
                count: {
                    min: 0,
                    max: 1,
                },
                mvFilter: {
                    max: {
                        lifeGainedThisTurn: "controller",
                    },
                },
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "moveZone",
                    target: {
                        target: 0,
                    },
                    to: "battlefield",
                },
            ],
        },
    ],
};

const CELESTINE_CARD: OracleCard = {
    oracleId: "6503ed78-6499-47f6-856b-ee1003ce4a4f",
    name: "Celestine, the Living Saint",
    manaCost: "{4}{W}",
    typeLine: "Legendary Creature — Human Warrior",
    oracleText:
        "Flying, lifelink\nHealing Tears — At the beginning of your end step, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
    power: "3",
    toughness: "4",
    layout: "normal",
};

const CELESTINE_DEFINITION = {
    name: "Celestine, the Living Saint",
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Human", "Warrior"],
    manaCost: {
        X: 4,
        W: 1,
    },
    power: 3,
    toughness: 4,
    oracleText:
        "Flying, lifelink\nHealing Tears — At the beginning of your end step, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
    staticAbilities: ["flying", "lifelink"],
    triggerDescriptors: [
        {
            id: "celestine-the-living-saint-trigger",
            oracleText:
                "Healing Tears — At the beginning of your end step, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
            head: {
                kind: "phase",
                phase: "END_STEP",
                scope: "your",
            },
            targetRequirement: {
                type: "Creature",
                count: 1,
                mvFilter: {
                    max: {
                        lifeGainedThisTurn: "controller",
                    },
                },
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "moveZone",
                    target: {
                        target: 0,
                    },
                    to: "battlefield",
                },
            ],
        },
    ],
};

const LEO_CARD: OracleCard = {
    oracleId: "088166b8-5b0b-4ba9-9b0d-358ae523f336",
    name: "General Leo Cristophe",
    manaCost: "{4}{W}",
    typeLine: "Legendary Creature — Human Soldier",
    oracleText:
        "When General Leo Cristophe enters, return up to one target creature card with mana value 3 or less from your graveyard to the battlefield. Then put a +1/+1 counter on General Leo Cristophe for each creature you control.",
    power: "2",
    toughness: "2",
    layout: "normal",
};

const LEO_DEFINITION = {
    name: "General Leo Cristophe",
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Human", "Soldier"],
    manaCost: {
        X: 4,
        W: 1,
    },
    power: 2,
    toughness: 2,
    oracleText:
        "When General Leo Cristophe enters, return up to one target creature card with mana value 3 or less from your graveyard to the battlefield. Then put a +1/+1 counter on General Leo Cristophe for each creature you control.",
    triggerDescriptors: [
        {
            id: "general-leo-cristophe-trigger",
            oracleText:
                "When General Leo Cristophe enters, return up to one target creature card with mana value 3 or less from your graveyard to the battlefield. Then put a +1/+1 counter on General Leo Cristophe for each creature you control.",
            head: {
                kind: "entered",
                scope: "self",
            },
            targetRequirement: {
                type: "Creature",
                count: {
                    min: 0,
                    max: 1,
                },
                mvFilter: {
                    max: 3,
                },
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "moveZone",
                    target: {
                        target: 0,
                    },
                    to: "battlefield",
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: {
                        ref: "$source",
                    },
                    count: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: {
                                type: ["Creature"],
                            },
                        },
                    },
                },
            ],
        },
    ],
};

function definitionOf(oracle: OracleCard) {
    const outcome = compileCard(oracle);
    expect(outcome.state, JSON.stringify(outcome)).toBe("ready");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return outcome.definition;
}

const card = (
    name: string,
    typeLine: string,
    oracleText: string
): OracleCard => ({
    oracleId: "00000000-0000-0000-0000-000000000000",
    name,
    manaCost: "{2}{B}",
    typeLine,
    oracleText,
    ...(typeLine.startsWith("Creature") ? { power: "2", toughness: "2" } : {}),
    layout: "normal",
});

const refused = (typeLine: string, oracleText: string) =>
    compileCard(card("Test Card", typeLine, oracleText)).state;

const LIFE_GAINED = { lifeGainedThisTurn: { of: "controller" } };

describe("the life gained this turn bounds a target's mana value (CR 119.3, CR 107.3)", () => {
    it("Moseo, Vein's New Dean — behind the intervening if, up to one target", () => {
        expect(definitionOf(MOSEO_CARD)).toEqual(MOSEO_DEFINITION);
    });

    it("Celestine, the Living Saint — one target", () => {
        expect(definitionOf(CELESTINE_CARD)).toEqual(CELESTINE_DEFINITION);
    });
});

describe("up to one target card returned from your graveyard to the battlefield (CR 601.2c)", () => {
    it("General Leo Cristophe — a printed bound", () => {
        expect(definitionOf(LEO_CARD)).toEqual(LEO_DEFINITION);
    });
});

describe("one reader behind two positions (CR 107.3)", () => {
    it("the same tail is a target's bound and a pump's amount", () => {
        const bound =
            definitionOf(CELESTINE_CARD).triggerDescriptors?.[0]
                ?.targetRequirement;
        expect(bound?.mvFilter).toEqual({
            max: { lifeGainedThisTurn: "controller" },
        });
        const pump = compileCard(
            card(
                "Fortifying Draught",
                "Instant",
                "You gain 2 life. Target creature gets +X/+X until end of turn, where X is the amount of life you gained this turn."
            )
        );
        // `ready`: the pump validates the amount (CR 119.3) and its golden
        // fixture clears the smoke skip.
        expect(pump.state, JSON.stringify(pump)).toBe("ready");
        if (pump.state === "unparsed") return;
        expect(pump.definition.effects?.[1]).toEqual({
            op: "pump",
            target: { target: 0 },
            power: LIFE_GAINED,
            toughness: LIFE_GAINED,
            duration: { phase: "end-of-turn" },
        });
    });
});

describe("refusals — the neighbours (fail-closed)", () => {
    const RETURN =
        "At the beginning of your end step, return target creature card with mana value X or less from your graveyard to the battlefield, where X is";
    it("another player's tally is another amount", () => {
        expect(
            refused(
                "Creature — Bear",
                `${RETURN} the amount of life an opponent gained this turn.`
            )
        ).toBe("unparsed");
    });
    it("the life LOST this turn is another amount", () => {
        expect(
            refused(
                "Creature — Bear",
                `${RETURN} the amount of life you lost this turn.`
            )
        ).toBe("unparsed");
    });
    it("an exact mana value X is not the bound this tail defines", () => {
        expect(
            refused(
                "Creature — Bear",
                "At the beginning of your end step, return target creature card with mana value X from your graveyard to the battlefield, where X is the amount of life you gained this turn."
            )
        ).toBe("unparsed");
    });
    it("a head that prints no X defines nothing", () => {
        expect(
            refused(
                "Creature — Bear",
                "At the beginning of your end step, return target creature card with mana value 3 or less from your graveyard to the battlefield, where X is the amount of life you gained this turn."
            )
        ).toBe("unparsed");
    });
});
