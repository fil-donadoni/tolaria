// "if it wasn't sacrificed" — the intervening "if" of a put-into-a-graveyard
// head that reads why the permanent left (CR 603.4, CR 701.21a; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — Urza's Miter, compiled whole: the corpus's one printer.
//  3. REFUSALS — "it" needs a head whose permanent was put into a graveyard.
//
// The engine half (which departures fire the expanded ability, and the
// resolution re-check) is
// `cards/__tests__/departedNotSacrificedCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CONDITION_SPAN = "if it wasn't sacrificed";
const MITER_TEXT = `Whenever an artifact you control is put into a graveyard from the battlefield, ${CONDITION_SPAN}, you may pay {3}. If you do, draw a card.`;

const URZAS_MITER: OracleCard = {
    oracleId: "57f0c89c-79ad-4786-9497-c7e668620fc0",
    name: "Urza's Miter",
    manaCost: "{3}",
    typeLine: "Artifact",
    oracleText: MITER_TEXT,
    layout: "normal",
};

describe("departed-not-sacrificed condition (CR 603.4, CR 701.21a)", () => {
    it("reads 'if it wasn't sacrificed'", () => {
        const parsed = read(CONDITION_SPAN);
        expect(parsed.ok && parsed.value).toEqual({
            kind: "departed-not-sacrificed",
        });
    });

    it("refuses the neighbours: the opposite, another cause, another subject", () => {
        for (const span of [
            "if it was sacrificed",
            "if it wasn't destroyed",
            "if they weren't sacrificed",
            "if this artifact wasn't sacrificed",
            "if it wasn't sacrificed this turn",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 603.4, CR 701.21a)", () => {
    it("Urza's Miter compiles whole", () => {
        const outcome = compileCard(URZAS_MITER);
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Urza's Miter",
                types: ["Artifact"],
                manaCost: { X: 3 },
                oracleText: MITER_TEXT,
                triggerDescriptors: [
                    {
                        id: "urza-s-miter-trigger",
                        oracleText: MITER_TEXT,
                        head: {
                            kind: "left-to-graveyard",
                            scope: "yours",
                            filter: { types: ["Artifact"] },
                        },
                        condition: { kind: "departed-not-sacrificed" },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: { X: 3 },
                                prompt: "You may pay {3}. If you do, draw a card",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("refusals — 'it' needs a permanent the head put into a graveyard", () => {
    it.each([
        "When this artifact enters",
        // CR 603.6c — any exit: a permanent that went elsewhere is another form.
        "Whenever an artifact you control leaves the battlefield",
        "At the beginning of your upkeep",
    ])("%s", (head) => {
        const state = (oracleText: string) =>
            compileCard({ ...URZAS_MITER, oracleText }).state;
        // The line compiles without the clause, so the clause is what refuses it.
        expect(state(`${head}, draw a card.`)).toBe("ready");
        expect(state(`${head}, ${CONDITION_SPAN}, draw a card.`)).toBe(
            "unparsed"
        );
    });
});
