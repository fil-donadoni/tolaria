// Follow-up sentences — a sentence that reads what the one before did, or
// how many times its ability has resolved (issue #14051, CR 118.12, CR 608.2c).
//
//   - "you may discard your hand. If you do, <effect>": choosing IS paying,
//     an empty hand included (CR 118.12 + CR 701.9a), so the gate is the answer;
//   - "Then if you control a <descriptor>, <effect>" on a spell: the leading
//     controls gate behind the "Then" the sentence order already says;
//   - "[Then ]<effect> if this is the <ordinal> time this ability has resolved
//     this turn" and its leading twin: the resolving trigger's own tally.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { OTHERWISE_SENTENCE } from "../grammar/shared/effectClause";
import { RESOLUTION_COUNT_GATE } from "../grammar/shared/verbFrames";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

function refusal(oracleText: string, typeLine = "Creature — Bear"): string {
    const outcome = compileCard(
        oracleCard({ name: "Probe", typeLine, oracleText })
    );
    return outcome.state === "unparsed"
        ? `unparsed: ${JSON.stringify(outcome.gaps)}`
        : outcome.state;
}

const BYWAY_BARTERER_TEXT =
    "Menace\nWhenever you expend 4, you may discard your hand. If you do, draw two cards. (You expend 4 as you spend your fourth total mana to cast spells during a turn.)";

const PSYCHIC_WHORL_TEXT =
    "Target opponent discards two cards. Then if you control a Rat, surveil 2. (Look at the top two cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)";

const TEETHING_WURMLET_TEXT =
    "This creature has deathtouch as long as you control three or more artifacts.\nWhenever an artifact you control enters, you gain 1 life. If this is the first time this ability has resolved this turn, put a +1/+1 counter on this creature.";

describe("an optional whole-hand discard: choosing is paying (CR 118.12)", () => {
    it("golden: Byway Barterer — 'If you do' gates on the answer, the discard and the draw behind it", () => {
        const def = definitionOf(
            oracleCard({
                oracleId: "a864b032-6e1a-4211-ad6e-54a5a5c7321b",
                name: "Byway Barterer",
                manaCost: "{2}{R}",
                typeLine: "Creature — Raccoon Rogue",
                oracleText: BYWAY_BARTERER_TEXT,
                power: "3",
                toughness: "3",
            })
        );
        expect(sortKeys(def)).toEqual(
            sortKeys({
                name: "Byway Barterer",
                types: ["Creature"],
                subtypes: ["Raccoon", "Rogue"],
                manaCost: { X: 2, R: 1 },
                power: 3,
                toughness: 3,
                oracleText: BYWAY_BARTERER_TEXT,
                staticAbilities: ["menace"],
                triggerDescriptors: [
                    {
                        id: "byway-barterer-trigger",
                        oracleText:
                            "Whenever you expend 4, you may discard your hand. If you do, draw two cards.",
                        head: { kind: "expend", scope: "you", amount: 4 },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Discard your hand?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    { op: "discard", player: "controller" },
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 2,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("refuses the neighbour that may leave nothing paid: a single discard picked from the hand is the hand-cost fold, never the answer gate", () => {
        // A draw leaves no evidence and is no whole-hand discard either.
        expect(
            refusal(
                "When this creature enters, you may draw a card. If you do, discard a card."
            )
        ).toMatch(/leaves no evidence it was paid/);
    });
});

describe("the spell's controls gate behind 'Then' (CR 608.2c)", () => {
    it("golden: Psychic Whorl — the discard, then surveil gated on a Rat", () => {
        const def = definitionOf(
            oracleCard({
                oracleId: "3df4eb80-e8dd-4a9e-bd8a-b4b23fb9de6c",
                name: "Psychic Whorl",
                manaCost: "{2}{B}",
                typeLine: "Sorcery",
                oracleText: PSYCHIC_WHORL_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(def.effects).toEqual([
            {
                op: "choice",
                kind: "discard-hand",
                player: { target: 0 },
                zone: "hand",
                count: 2,
                prompt: "Discard two cards.",
                bind: "$discard1",
            },
            {
                op: "discard",
                player: { target: 0 },
                cards: { ref: "$discard1" },
            },
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { subtype: "Rat" },
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [
                    {
                        op: "scryReorder",
                        player: "controller",
                        count: 2,
                        destination: "graveyard",
                    },
                ],
            },
        ]);
        expect(def.targetRequirement).toEqual({
            type: "player",
            count: 1,
            controller: "opponent",
        });
    });

    it("refuses 'Then if you control' with a count the spell's controls clause does not read", () => {
        expect(
            refusal(
                "Draw a card. Then if you control ten or more creatures, draw a card.",
                "Sorcery"
            )
        ).toContain("unparsed");
    });
});

describe("the resolution-count gate (CR 608.2b, CR 608.2c)", () => {
    it("golden fixture: Harvestrite Host — the trailing form, registered for the smoke form it clears", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (row) => row.card.name === "Harvestrite Host"
        );
        expect(fixture?.rule).toBe(RESOLUTION_COUNT_GATE);
        const outcome = compileCard(fixture!.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture!.expected)
        );
    });

    it("golden fixture: Teething Wurmlet — the leading form, its gated counter a smoke form of its own", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (row) => row.card.name === "Teething Wurmlet"
        );
        expect(fixture?.rule).toBe(RESOLUTION_COUNT_GATE);
        const outcome = compileCard(fixture!.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture!.expected)
        );
    });

    it("golden: Teething Wurmlet — the leading form gates the counter on the first resolution", () => {
        const def = definitionOf(
            oracleCard({
                oracleId: "a44ceede-9934-4d4e-8b8c-e087b3ef74d4",
                name: "Teething Wurmlet",
                manaCost: "{G}",
                typeLine: "Creature — Wurm",
                oracleText: TEETHING_WURMLET_TEXT,
                power: "1",
                toughness: "1",
            })
        );
        expect(def.triggerDescriptors?.[0]?.effects).toEqual([
            { op: "gainLife", player: "controller", amount: 1 },
            {
                op: "if",
                predicate: {
                    left: { abilityResolutionCount: true },
                    op: "eq",
                    right: 1,
                },
                then: [
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { ref: "$source" },
                        count: 1,
                    },
                ],
            },
        ]);
    });

    it("refuses a joined ordinal, an ordinal past third, and the replacement form ending 'instead'", () => {
        for (const text of [
            "Whenever another creature you control enters, create a Treasure token if this is the first or second time this ability has resolved this turn.",
            "Whenever a land you control enters, you gain 1 life. If this is the fourth time this ability has resolved this turn, draw a card.",
            "Whenever a land you control enters, you gain 1 life. If this is the second time this ability has resolved this turn, draw a card instead.",
        ])
            expect(refusal(text), text).toContain("unparsed");
    });

    it("refuses the gate at an activated ability: only a triggered ability's resolutions are tallied", () => {
        expect(
            refusal(
                "{T}: You gain 1 life. If this is the second time this ability has resolved this turn, draw a card."
            )
        ).toContain("unparsed");
    });
});

describe("'If you do' on your own return, and its 'Otherwise' (CR 118.12)", () => {
    it("golden fixture: Mistbreath Elder — the pick is the evidence: a counter if it found a creature, else the option to return the source", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (row) => row.card.name === "Mistbreath Elder"
        );
        expect(fixture?.rule).toBe(OTHERWISE_SENTENCE);
        const outcome = compileCard(fixture!.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture!.expected)
        );
        const gate = outcome.definition.triggerDescriptors?.[0]?.effects?.[2];
        expect(gate).toMatchObject({
            op: "if",
            predicate: { picksNonEmpty: { ref: "$bounce1" } },
        });
    });

    it("an 'If you do' with no 'Otherwise' gates the return alone", () => {
        const def = definitionOf(
            oracleCard({
                name: "Probe",
                oracleText:
                    "At the beginning of your upkeep, return another creature you control to its owner's hand. If you do, draw a card.",
            })
        );
        expect(def.triggerDescriptors?.[0]?.effects?.[2]).toEqual({
            op: "if",
            predicate: { picksNonEmpty: { ref: "$bounce1" } },
            then: [{ op: "draw", player: "controller", count: 1 }],
        });
    });

    it("refuses 'Otherwise' behind no 'If you do', and behind an action that is not your own", () => {
        for (const text of [
            "At the beginning of your upkeep, draw a card. Otherwise, you may return this creature to its owner's hand.",
            "At the beginning of your upkeep, target opponent sacrifices a creature of their choice. If you do, draw a card. Otherwise, you gain 1 life.",
            "At the beginning of your upkeep, return another creature you control to its owner's hand. Otherwise, you gain 1 life.",
        ])
            expect(refusal(text), text).toContain("unparsed");
    });
});
