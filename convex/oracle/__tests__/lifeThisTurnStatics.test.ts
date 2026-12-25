// Statics and intervening-ifs over the life gained or lost this turn
// (CR 119.3, CR 611.3a, CR 614.1c), issue #14041.
//
//  1. GOLDENS — a real corpus card per accepted form.
//  2. REFUSALS — the neighbours each rule must NOT read.
//
// The engine side is `gre/__tests__/additionalEntryCounters.test.ts` and
// `gre/__tests__/lifeThisTurnStatics.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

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
    expect(outcome.state, JSON.stringify(outcome)).toBe("ready");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return outcome.definition;
}

const bear = (oracleText: string) =>
    card("Test Card", "{1}{G}", "Creature — Bear", oracleText, ["2", "2"]);
const staticsOf = (oracleText: string) =>
    definitionOf(bear(oracleText)).compiledStaticEffects;
const refused = (oracleText: string) =>
    compileCard(bear(oracleText)).state === "unparsed";

const YOU_LOST = {
    kind: "life-changed-this-turn",
    player: "you",
    directions: ["lost"],
    combine: "any",
};
const YOU_GAINED = { ...YOU_LOST, directions: ["gained"] };
const OPPONENT_LOST = { ...YOU_LOST, player: "opponent" };

describe("a static behind a life-this-turn condition (CR 611.3a, CR 119.3)", () => {
    it("Essence Channeler — two keywords while you've lost life", () => {
        const definition = definitionOf(
            card(
                "Essence Channeler",
                "{1}{W}",
                "Creature — Bat Cleric",
                "As long as you've lost life this turn, this creature has flying and vigilance.\nWhenever you gain life, put a +1/+1 counter on this creature.\nWhen this creature dies, put its counters on target creature you control.",
                ["2", "1"]
            )
        );
        expect(definition.compiledStaticEffects).toEqual([
            {
                kind: "keyword-grant",
                appliesTo: "self",
                keyword: "flying",
                condition: YOU_LOST,
            },
            {
                kind: "keyword-grant",
                appliesTo: "self",
                keyword: "vigilance",
                condition: YOU_LOST,
            },
        ]);
        expect(definition.staticAbilities ?? []).toEqual([]);
        expect(definition.triggerDescriptors).toHaveLength(2);
    });

    it("Ulna Alley Shopkeep — the buff in front of its condition, behind the ability word", () => {
        expect(
            staticsOf(
                "Infusion — This creature gets +2/+0 as long as you gained life this turn."
            )
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 2,
                toughness: 0,
                condition: YOU_GAINED,
            },
        ]);
    });

    it("a buff and keywords together, the condition in front", () => {
        expect(
            staticsOf(
                "As long as you gained life this turn, this creature gets +1/+1 and has menace."
            )
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 1,
                toughness: 1,
                condition: YOU_GAINED,
            },
            {
                kind: "keyword-grant",
                appliesTo: "self",
                keyword: "menace",
                condition: YOU_GAINED,
            },
        ]);
    });

    it.each([
        // Another player, tense or turn; a negation; an amount.
        "As long as a player lost life this turn, this creature has flying.",
        "As long as you've lost life last turn, this creature has flying.",
        "As long as you haven't lost life this turn, this creature has flying.",
        "As long as an opponent gained life this turn, this creature has flying.",
        "As long as you've lost 3 or more life this turn, this creature has flying.",
        // A subject that is not the permanent, a body the frame does not read.
        "As long as you've lost life this turn, target creature has flying.",
        "As long as you've lost life this turn, this creature can't be blocked and has flying.",
        "As long as you've lost life this turn, this creature loses flying.",
        // The ability word names one condition only.
        "Infusion — This creature gets +2/+0 as long as you control a Forest.",
        "Infusion — This creature gets +2/+0 as long as an opponent lost life this turn.",
        "Threshold — This creature gets +2/+0 as long as you gained life this turn.",
        // An inner static with no place for a condition is never left ungated.
        "As long as you've lost life this turn, lands you control enter untapped.",
    ])("refuses %s", (text) => {
        expect(refused(text)).toBe(true);
    });
});

describe("additional counters on other permanents as they enter (CR 614.1c)", () => {
    const entry = (over: Record<string, unknown>) => ({
        kind: "additional-entry-counters",
        id: expect.any(String),
        oracleText: expect.any(String),
        filter: { types: "Creature", controllerRelation: "you" },
        counterType: "+1/+1",
        count: 1,
        ...over,
    });

    it("Gev, Scaled Scorch — one per opponent who lost life", () => {
        const definition = definitionOf(
            card(
                "Gev, Scaled Scorch",
                "{B}{R}",
                "Legendary Creature — Lizard Mercenary",
                "Ward—Pay 2 life.\nOther creatures you control enter with an additional +1/+1 counter on them for each opponent who lost life this turn.\nWhenever you cast a Lizard spell, Gev deals 1 damage to target opponent.",
                ["3", "2"]
            )
        );
        expect(definition.compiledStaticEffects).toEqual([
            entry({
                filter: {
                    types: "Creature",
                    controllerRelation: "you",
                    excludeSource: true,
                },
                count: { perOpponentWhoLostLifeThisTurn: 1 },
            }),
        ]);
    });

    it.each([
        [
            // Deanna Troi, Psychic Counsel
            "Other creatures you control enter with an additional +1/+1 counter on them.",
            {
                filter: {
                    types: "Creature",
                    controllerRelation: "you",
                    excludeSource: true,
                },
            },
        ],
        [
            // Dragonstorm Globe
            "Each Dragon you control enters with an additional +1/+1 counter on it.",
            {
                filter: {
                    types: "Creature",
                    subtypes: "Dragon",
                    controllerRelation: "you",
                },
            },
        ],
        [
            // Grumgully, the Generous
            "Each other non-Human creature you control enters with an additional +1/+1 counter on it.",
            {
                filter: {
                    types: "Creature",
                    excludeSubtypes: ["Human"],
                    controllerRelation: "you",
                    excludeSource: true,
                },
            },
        ],
        [
            // Oath of Gideon
            "Each planeswalker you control enters with an additional loyalty counter on it.",
            {
                filter: { types: "Planeswalker", controllerRelation: "you" },
                counterType: "loyalty",
            },
        ],
        [
            // Vampire Socialite
            "As long as an opponent lost life this turn, each other Vampire you control enters with an additional +1/+1 counter on it.",
            {
                filter: {
                    types: "Creature",
                    subtypes: "Vampire",
                    controllerRelation: "you",
                    excludeSource: true,
                },
                condition: OPPONENT_LOST,
            },
        ],
        [
            "Other creatures you control enter with two additional +1/+1 counters on them.",
            {
                filter: {
                    types: "Creature",
                    controllerRelation: "you",
                    excludeSource: true,
                },
                count: 2,
            },
        ],
    ])("%s", (text, over) => {
        expect(staticsOf(text)).toEqual([entry(over)]);
    });

    it.each([
        // Another count, a rider, a choice of counters.
        "Other creatures you control enter with an additional +1/+1 counter on them for each creature that died this turn.",
        "Other creatures you control enter with X additional +1/+1 counters on them.",
        "Other creatures you control enter with an additional +1/+1 counter on them if you gained life this turn.",
        "Other creatures you control enter with an additional +1/+1 counter on them until end of turn.",
        "Each creature you control enters with your choice of an additional +1/+1 counter on it.",
        // Everybody's permanents, an opponent's, one permanent, a card.
        "Creatures enter with an additional +1/+1 counter on them.",
        "Creatures your opponents control enter with an additional +1/+1 counter on them.",
        "Target creature you control enters with an additional +1/+1 counter on it.",
        "Each creature card you control enters with an additional +1/+1 counter on it.",
        // A mismatched number: one subject, the other's pronoun.
        "Each Dragon you control enters with an additional +1/+1 counter on them.",
        "Other creatures you control enter with an additional +1/+1 counter on it.",
        // Without "additional" it is another sentence.
        "Other creatures you control enter with a +1/+1 counter on them.",
    ])("refuses %s", (text) => {
        expect(refused(text)).toBe(true);
    });
});

describe("the intervening-if over life gained or lost this turn (CR 603.4)", () => {
    const read = (span: string) => {
        const parsed = conditionRule.run(span, parseContext());
        return parsed.ok ? parsed.value : null;
    };

    it("Lunar Convocation — you gained life; you gained and lost life", () => {
        const definition = definitionOf(
            card(
                "Lunar Convocation",
                "{W}{B}",
                "Enchantment",
                "At the beginning of your end step, if you gained life this turn, each opponent loses 1 life.\nAt the beginning of your end step, if you gained and lost life this turn, create a 1/1 black Bat creature token with flying.\n{1}{B}, Pay 2 life: Draw a card."
            )
        );
        expect(definition.triggerDescriptors?.map((d) => d.condition)).toEqual([
            YOU_GAINED,
            { ...YOU_GAINED, directions: ["gained", "lost"], combine: "all" },
        ]);
    });

    it("an amount is the least the tally must reach", () => {
        expect(read("if you gained 3 or more life this turn")).toEqual({
            ...YOU_GAINED,
            atLeast: 3,
        });
        expect(read("if an opponent lost 3 or more life this turn")).toEqual({
            ...OPPONENT_LOST,
            atLeast: 3,
        });
    });

    it.each([
        "if you gained 0 or more life this turn",
        "if you gained 1 or more life this turn",
        "if you gained three or more life this turn",
        "if you gained 3 or less life this turn",
        "if you gained exactly 3 life this turn",
        "if you gained X or more life this turn",
        "if your opponents lost 3 or more life this turn",
        "if you gained or lost 3 or more life this turn",
        "if you didn't gain life this turn",
        "if you gained life last turn",
    ])("refuses %s", (span) => {
        expect(read(span)).toBeNull();
    });
});
