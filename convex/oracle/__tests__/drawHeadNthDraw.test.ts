// The draw head's ordinal — "Whenever an opponent draws their second card
// each turn" (issue #12792, ADR 0182 §3).
//
// CR 603.2 + CR 121.2 — the draw's ordinal is part of the trigger event, so
// the head reads it as the compiled `card-drawn` head's `nthDrawThisTurn`,
// which the engine tests once against `CardDrawnEvent.drawIndexThisTurn` as
// the card is drawn.
//
//  1. GOLDEN — the accepted form compiled whole and compared with `sortKeys`
//     equality. Faerie Mastermind's own body ("you draw a card", a bare
//     second-person draw) and its activated ability are other gaps, so the
//     golden pairs the head with a body the grammar reads.
//  2. THE HEAD IS NO LONGER A GAP — the whole row stops on another line.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half (first / second / third draw of a turn through the expanded
// ability) is `cards/sets/mom/__tests__/blue.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const HEAD_SPAN = "Whenever an opponent draws their second card each turn";
const TRIGGER = `${HEAD_SPAN}, you draw a card.`;
const GOLDEN_TRIGGER = `${HEAD_SPAN}, you gain 1 life.`;

const FAERIE_MASTERMIND: OracleCard = {
    oracleId: "a984db23-40ea-428d-829f-e944267280f8",
    name: "Faerie Mastermind",
    manaCost: "{1}{U}",
    typeLine: "Creature — Faerie Rogue",
    oracleText: `Flash\nFlying\n${TRIGGER}\n{3}{U}: Each player draws a card.`,
    power: "2",
    toughness: "1",
    layout: "normal",
};

const SECOND_DRAW_HEAD = {
    kind: "card-drawn",
    scope: "opponents",
    nthDrawThisTurn: 2,
} as const;

const LIFE_EFFECT = { op: "gainLife", player: "controller", amount: 1 };

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("draw head, Nth draw each turn — golden (CR 603.2 + CR 121.2)", () => {
    it("an opponent's second draw of the turn — the controller gains life", () => {
        const outcome = compileCard({
            ...FAERIE_MASTERMIND,
            oracleText: GOLDEN_TRIGGER,
        });
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Faerie Mastermind",
                types: ["Creature"],
                subtypes: ["Faerie", "Rogue"],
                manaCost: { X: 1, U: 1 },
                power: 2,
                toughness: 1,
                oracleText: GOLDEN_TRIGGER,
                triggerDescriptors: [
                    {
                        id: "faerie-mastermind-trigger",
                        oracleText: GOLDEN_TRIGGER,
                        head: SECOND_DRAW_HEAD,
                        effects: [LIFE_EFFECT],
                    },
                ],
            })
        );
    });

    it("the head rule reads the span as the ordinal head, with no turn-based exception", () => {
        expect(head(HEAD_SPAN)).toEqual(SECOND_DRAW_HEAD);
    });
});

describe("draw head, Nth draw each turn — the head is no longer a gap", () => {
    it("Faerie Mastermind stops on another line, never its trigger head", () => {
        const outcome = compileCard(FAERIE_MASTERMIND);
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        expect(
            gaps.filter((gap) => gap.attribution?.path.includes("trigger head"))
        ).toEqual([]);
    });
});

describe("draw head, Nth draw each turn — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // The possessive names the drawer: an opponent's draw is never
        // "your" card.
        [
            "a possessive the drawer does not take",
            "Whenever an opponent draws your second card each turn",
        ],
        // Two ordinals are two events the head does not join (Lady Octopus).
        [
            "two ordinals",
            "Whenever you draw your first or second card each turn",
        ],
        // The draw step's own first draw is another count (Wiretapping).
        [
            "the first card of a draw step",
            "Whenever you draw your first card during each of your draw steps",
        ],
    ])("%s: %s", (_form, span) => {
        expect(head(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });
});
