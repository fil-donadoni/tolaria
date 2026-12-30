// "<effect> unless this creature entered this turn" (Moon-Circuit Hacker) —
// the shared unless-condition rule (`conditionalSentence.ts`) reading the
// ability's own source's entry this turn.
//
// CR 608.2c — the condition is read as the ability resolves, after the
// sentence before it; the effect happens when it does NOT hold. CR 608.2h —
// the source's entry stamp, live or last known once it has left.
//
//  1. GOLDEN — the corpus row, compiled whole (also `GOLDEN_FIXTURES`, which
//     clears the `$source` gate's smoke skip for every card printing it).
//  2. POSITIONS — one reading behind "If you do,", "Then" and a bare sentence.
//  3. REFUSALS — the neighbours this rule must NOT read.
//
// The engine half is `cards/__tests__/sourceNotEnteredThisTurnGate.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const HACKER = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Moon-Circuit Hacker"
)!;

const GATE = {
    objectMatchesFilter: { ref: "$source" },
    filter: { enteredThisTurn: false },
    lastKnown: true,
} as const;

const HEAD = "Whenever this creature deals combat damage to a player, ";

function triggerEffects(text: string) {
    const outcome = compileCard(oracleCard({ oracleText: text }));
    if (outcome.state === "unparsed") return null;
    return outcome.definition.triggerDescriptors?.[0]?.effects ?? null;
}

describe("golden — the source's own entry this turn", () => {
    it('Moon-Circuit Hacker: the discard behind the gate, inside the "if you do"', () => {
        expect(sortKeys(compileCard(HACKER.card))).toEqual(
            sortKeys({
                state: "ready",
                definition: HACKER.expected,
                opsUsed: [
                    "choice",
                    "discard",
                    "draw",
                    "if",
                    "mayPay",
                    "moveZone",
                ],
                slots: ["keyword-line", "triggered"],
            })
        );
    });
});

describe("positions — one gate behind each sentence that carries it", () => {
    it.each([
        [
            "a bare sentence",
            `${HEAD}you gain 1 life unless this creature entered this turn.`,
        ],
        [
            'behind "Then"',
            `${HEAD}draw a card. Then you gain 1 life unless this creature entered this turn.`,
        ],
        [
            'behind "If you do,"',
            `${HEAD}you may draw a card. If you do, you gain 1 life unless this creature entered this turn.`,
        ],
    ])("%s", (_position, text) => {
        const json = JSON.stringify(triggerEffects(text));
        expect(json).toContain(JSON.stringify(GATE));
        expect(json).toContain('"op":"gainLife"');
    });
});

describe('"If you do," — the shared trailing gate sits inside it', () => {
    it("another unless condition: the graveyard count gates the life gain, not the draw", () => {
        expect(
            triggerEffects(
                `${HEAD}you may draw a card. If you do, you gain 1 life unless there are seven or more cards in your graveyard.`
            )
        ).toEqual([
            {
                op: "mayPay",
                player: "controller",
                prompt: "Draw a card?",
                bind: "$may1",
            },
            {
                op: "if",
                predicate: { binding: "$may1" },
                then: [
                    { op: "draw", player: "controller", count: 1 },
                    {
                        op: "if",
                        predicate: {
                            left: {
                                count: {
                                    zone: "graveyard",
                                    controller: "controller",
                                },
                            },
                            op: "lt",
                            right: 7,
                        },
                        then: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            },
        ]);
    });
});

describe("refusals — the neighbours the gate does not read", () => {
    it.each([
        // Another object's entry is not the source's.
        [
            "another object",
            `${HEAD}you gain 1 life unless that creature entered this turn.`,
        ],
        // A count of entries is a question about the board, not the source.
        [
            "any creature",
            `${HEAD}you gain 1 life unless a creature entered this turn.`,
        ],
        // Another time window is another question.
        [
            "another window",
            `${HEAD}you gain 1 life unless this creature entered since your last turn.`,
        ],
    ])("%s", (_form, text) => {
        expect(compileCard(oracleCard({ oracleText: text })).state).toBe(
            "unparsed"
        );
    });

    it("a resolving spell is no permanent that entered", () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Instant",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Draw a card unless this creature entered this turn.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
