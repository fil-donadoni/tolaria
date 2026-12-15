// "if a card left your graveyard this turn" — the intervening "if" over the
// ability controller's graveyard departures (CR 603.4, CR 109.5; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — the corpus cards that print it behind a trigger head, compiled
//     whole.
//  3. REFUSALS — a neighbour phrase keeps its card `unparsed`.
//
// The engine half (when the expanded ability fires, and the resolution
// re-check) is `cards/__tests__/cardLeftYourGraveyardCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CONDITION = { kind: "card-left-your-graveyard-this-turn" };
const CONDITION_SPAN = "if a card left your graveyard this turn";

const PRIMARY_RESEARCH_END_STEP = `At the beginning of your end step, ${CONDITION_SPAN}, draw a card.`;
const PRIMARY_RESEARCH: OracleCard = oracleCard({
    oracleId: "51af3da5-0970-436e-baa6-3171889a40e0",
    name: "Primary Research",
    manaCost: "{4}{W}",
    typeLine: "Enchantment",
    oracleText: `When this enchantment enters, return target nonland permanent card with mana value 3 or less from your graveyard to the battlefield.\n${PRIMARY_RESEARCH_END_STEP}`,
    power: undefined,
    toughness: undefined,
});

const RELIC_RETRIEVER: OracleCard = oracleCard({
    oracleId: "689c41e9-800a-4998-bb04-74bf90141035",
    name: "Relic Retriever",
    manaCost: "{1}{R}",
    typeLine: "Creature — Spirit Monkey",
    oracleText: `First strike\nAt the beginning of each end step, ${CONDITION_SPAN}, create a Treasure token. (It's an artifact with "{T}, Sacrifice this token: Add one mana of any color.")`,
    power: "2",
    toughness: "1",
});

const GAU: OracleCard = oracleCard({
    oracleId: "9e96d12b-8381-4706-8089-3521aa2b5422",
    name: "Gau, Feral Youth",
    manaCost: "{1}{R}",
    typeLine: "Legendary Creature — Human Berserker",
    oracleText: `Rage — Whenever Gau attacks, put a +1/+1 counter on it.\nAt the beginning of each end step, ${CONDITION_SPAN}, Gau deals damage equal to its power to each opponent.`,
});

const LIVING_HISTORY: OracleCard = oracleCard({
    oracleId: "a76adc88-e7db-43e2-8fbf-bae95c0838ef",
    name: "Living History",
    manaCost: "{1}{R}",
    typeLine: "Enchantment",
    oracleText: `When this enchantment enters, create a 2/2 red and white Spirit creature token.\nWhenever you attack, ${CONDITION_SPAN}, target attacking creature gets +2/+0 until end of turn.`,
    power: undefined,
    toughness: undefined,
});

/** The whole Compiled Definition of `card`; a refusal fails with its gaps. */
function definitionOf(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${outcome.state}: ${JSON.stringify(outcome)}`);
    return sortKeys(outcome.definition);
}

describe("card-left-your-graveyard-this-turn condition (CR 603.4)", () => {
    it("reads 'if a card left your graveyard this turn'", () => {
        const parsed = read(CONDITION_SPAN);
        expect(parsed.ok && parsed.value).toEqual(CONDITION);
    });

    it("refuses the neighbours: a typed card, a count, another graveyard, a whole game", () => {
        for (const span of [
            "if a creature card left your graveyard this turn",
            "if one or more cards left your graveyard this turn",
            "if three or more cards left your graveyard this turn",
            "if a card left a graveyard this turn",
            "if a card left an opponent's graveyard this turn",
            "if no cards left your graveyard this turn",
            "if a card left your graveyard",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixtures (CR 603.4, CR 109.5)", () => {
    it("Primary Research: behind its controller's end step", () => {
        expect(definitionOf(PRIMARY_RESEARCH)).toEqual(
            sortKeys({
                name: "Primary Research",
                types: ["Enchantment"],
                manaCost: { X: 4, W: 1 },
                oracleText: PRIMARY_RESEARCH.oracleText,
                triggerDescriptors: [
                    {
                        id: "primary-research-trigger",
                        oracleText:
                            "When this enchantment enters, return target nonland permanent card with mana value 3 or less from your graveyard to the battlefield.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            count: 1,
                            excludeTypes: ["Land"],
                            mvFilter: { max: 3 },
                            zone: "graveyard",
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "battlefield",
                            },
                        ],
                    },
                    {
                        id: "primary-research-trigger-2",
                        oracleText: PRIMARY_RESEARCH_END_STEP,
                        head: {
                            kind: "phase",
                            phase: "END_STEP",
                            scope: "your",
                        },
                        condition: CONDITION,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("Relic Retriever: behind each end step", () => {
        const color = (symbol: string) => ({ [symbol]: 1 });
        expect(definitionOf(RELIC_RETRIEVER)).toEqual(
            sortKeys({
                name: "Relic Retriever",
                types: ["Creature"],
                subtypes: ["Spirit", "Monkey"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 1,
                oracleText: RELIC_RETRIEVER.oracleText,
                staticAbilities: ["first strike"],
                triggerDescriptors: [
                    {
                        id: "relic-retriever-trigger",
                        oracleText: `At the beginning of each end step, ${CONDITION_SPAN}, create a Treasure token.`,
                        head: {
                            kind: "phase",
                            phase: "END_STEP",
                            scope: "each",
                        },
                        condition: CONDITION,
                        effects: [
                            {
                                op: "createToken",
                                controller: "controller",
                                token: {
                                    name: "Treasure",
                                    types: ["Artifact"],
                                    subtypes: ["Treasure"],
                                    activatedAbilities: [
                                        {
                                            id: "treasure-token-mana",
                                            oracleText:
                                                "{T}, Sacrifice this artifact: Add one mana of any color.",
                                            cost: {
                                                tap: true,
                                                sacrifice: true,
                                            },
                                            useStack: false,
                                            manaChoices: [
                                                "W",
                                                "U",
                                                "B",
                                                "R",
                                                "G",
                                            ].map(color),
                                        },
                                    ],
                                    imagePrintId:
                                        "284ec798-2725-4741-8748-578c259d0623",
                                },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Living History: behind a head that is no phase", () => {
        expect(definitionOf(LIVING_HISTORY)).toEqual(
            sortKeys({
                name: "Living History",
                types: ["Enchantment"],
                manaCost: { X: 1, R: 1 },
                oracleText: LIVING_HISTORY.oracleText,
                triggerDescriptors: [
                    {
                        id: "living-history-trigger",
                        oracleText:
                            "When this enchantment enters, create a 2/2 red and white Spirit creature token.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "createToken",
                                controller: "controller",
                                token: {
                                    name: "Spirit",
                                    types: ["Creature"],
                                    subtypes: ["Spirit"],
                                    power: 2,
                                    toughness: 2,
                                    colors: ["R", "W"],
                                },
                            },
                        ],
                    },
                    {
                        id: "living-history-trigger-2",
                        oracleText: `Whenever you attack, ${CONDITION_SPAN}, target attacking creature gets +2/+0 until end of turn.`,
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            oncePerEventBatch: true,
                        },
                        condition: CONDITION,
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            combatRoleFilter: ["attacking"],
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { target: 0 },
                                power: 2,
                                toughness: 0,
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("the condition is no longer a gap", () => {
    it("Gau, Feral Youth stops on its damage body, never its condition", () => {
        const outcome = compileCard(GAU);
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        expect(gaps.map((gap) => gap.reason)).toEqual([
            expect.stringContaining('"its power"'),
        ]);
    });
});

describe("refusals — a neighbour phrase keeps its card unparsed", () => {
    it.each([
        "if a creature card left your graveyard this turn",
        "if three or more cards left your graveyard this turn",
    ])("%s", (neighbour) => {
        const oracleText = `At the beginning of your end step, ${neighbour}, draw a card.`;
        expect(compileCard({ ...PRIMARY_RESEARCH, oracleText }).state).toBe(
            "unparsed"
        );
    });
});
