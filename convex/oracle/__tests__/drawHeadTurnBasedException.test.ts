// The draw head's turn-based-draw exception — "Whenever an opponent draws a
// card except the first one they draw in each of their draw steps" (issue
// #12404, ADR 0182).
//
// CR 504.1 — the draw step's first draw is a turn-based action; the head
// reads the exception as the compiled `card-drawn` head's
// `exceptTurnBasedDraw`, which the engine checks against
// `CardDrawnEvent.isTurnBasedDrawStepDraw`.
//
//  1. GOLDENS — the accepted form on real corpus rows, compiled whole and
//     compared with `sortKeys` equality. The rows' OTHER lines (Leela's
//     "Doctor's companion", Xyris's combat-damage draw) are other gaps, so
//     each golden compiles the printed trigger line alone.
//  2. THE HEAD IS NO LONGER A GAP — every corpus card printing the form,
//     compiled from its whole row, no longer stops on its trigger head.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half (the turn-based draw never fires the expanded ability) is
// `cards/__tests__/triggerHeadWidening.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const LEELA_TRIGGER =
    "Whenever an opponent draws a card except the first one they draw in each of their draw steps, put a +1/+1 counter on Leela.";
const XYRIS_TRIGGER =
    "Whenever an opponent draws a card except the first one they draw in each of their draw steps, create a 1/1 green Snake creature token.";
const BOWMASTERS_TRIGGER =
    "When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, this creature deals 1 damage to any target. Then amass Orcs 1.";

const LEELA: OracleCard = {
    oracleId: "4ae972ea-d5d8-4064-9d91-5b2040d7dcbf",
    name: "Leela, Sevateem Warrior",
    manaCost: "{3}{G}",
    typeLine: "Legendary Creature — Human Warrior",
    oracleText: `${LEELA_TRIGGER}\nDoctor's companion (You can have two commanders if the other is the Doctor.)`,
    power: "3",
    toughness: "3",
    layout: "normal",
};

const XYRIS: OracleCard = {
    oracleId: "8687948c-456b-495b-9b31-f818c65624b6",
    name: "Xyris, the Writhing Storm",
    manaCost: "{2}{G}{U}{R}",
    typeLine: "Legendary Creature — Snake Leviathan",
    oracleText: `Flying\n${XYRIS_TRIGGER}\nWhenever Xyris deals combat damage to a player, you and that player each draw that many cards.`,
    power: "3",
    toughness: "5",
    layout: "normal",
};

const BOWMASTERS: OracleCard = {
    oracleId: "ea5103f5-27e0-4eb1-902c-7f34652d6bf3",
    name: "Orcish Bowmasters",
    manaCost: "{1}{B}",
    typeLine: "Creature — Orc Archer",
    oracleText: `Flash\n${BOWMASTERS_TRIGGER}`,
    power: "1",
    toughness: "1",
    layout: "normal",
};

const EXCEPT_TURN_BASED_DRAW = {
    kind: "card-drawn",
    scope: "opponents",
    exceptTurnBasedDraw: true,
} as const;

const GOLDENS: readonly (readonly [string, OracleCard, object])[] = [
    [
        "an opponent's draw but the draw step's first (CR 504.1) — counters on the source",
        { ...LEELA, oracleText: LEELA_TRIGGER },
        {
            name: "Leela, Sevateem Warrior",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Warrior"],
            manaCost: { X: 3, G: 1 },
            power: 3,
            toughness: 3,
            oracleText: LEELA_TRIGGER,
            triggerDescriptors: [
                {
                    id: "leela-sevateem-warrior-trigger",
                    oracleText: LEELA_TRIGGER,
                    head: EXCEPT_TURN_BASED_DRAW,
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "an opponent's draw but the draw step's first (CR 504.1) — a token",
        { ...XYRIS, oracleText: XYRIS_TRIGGER },
        {
            name: "Xyris, the Writhing Storm",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Snake", "Leviathan"],
            manaCost: { X: 2, U: 1, R: 1, G: 1 },
            power: 3,
            toughness: 5,
            oracleText: XYRIS_TRIGGER,
            triggerDescriptors: [
                {
                    id: "xyris-the-writhing-storm-trigger",
                    oracleText: XYRIS_TRIGGER,
                    head: EXCEPT_TURN_BASED_DRAW,
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Snake",
                                types: ["Creature"],
                                subtypes: ["Snake"],
                                power: 1,
                                toughness: 1,
                                colors: ["G"],
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    ],
];

describe("draw head, turn-based draw excepted — goldens (CR 504.1)", () => {
    it.each(GOLDENS)("%s", (_form, card, expected) => {
        const outcome = compileCard(card);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });
});

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("draw head, turn-based draw excepted — the head is no longer a gap", () => {
    it.each([
        ["Leela, Sevateem Warrior", LEELA],
        ["Xyris, the Writhing Storm", XYRIS],
        ["Orcish Bowmasters", BOWMASTERS],
    ])("%s stops on another line, never its trigger head", (_name, card) => {
        const outcome = compileCard(card);
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        expect(
            gaps.filter((gap) => gap.attribution?.path.includes("trigger head"))
        ).toEqual([]);
    });

    it("CR 603.1b — Orcish Bowmasters' second condition is this head, in a union", () => {
        expect(
            head(
                "When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps"
            )
        ).toEqual({
            kind: "union",
            heads: [head("When this creature enters"), EXCEPT_TURN_BASED_DRAW],
        });
    });
});

describe("draw head, turn-based draw excepted — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // The plain draw head is another cluster's (issue #8494).
        ["the plain opponent draw", "Whenever an opponent draws a card"],
        // CR 500.1 — a turn, not the draw step's turn-based draw (Troi).
        [
            "a draw during your turn",
            "Whenever an opponent draws a card during your turn",
        ],
        // CR 121.1 — an ordinal of the turn's draws (Faerie Mastermind), not
        // the turn-based draw.
        [
            "the second card each turn",
            "Whenever an opponent draws their second card each turn",
        ],
        // The exception names the draw STEP's draw; "each turn" is another.
        [
            "the first one each turn",
            "Whenever an opponent draws a card except the first one they draw each turn",
        ],
        // Only the opponent scope is printed.
        [
            "a player's draw",
            "Whenever a player draws a card except the first one they draw in each of their draw steps",
        ],
    ])("%s: %s", (_form, span) => {
        expect(head(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });
});
