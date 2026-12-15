// "At end of combat, if this creature attacked or blocked this combat" — the
// end-of-combat head (CR 511.2) and the intervening "if" that reads the
// source's own part in that combat (CR 603.4; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — one whole line per accepted form ("this creature", "this
//     Vehicle"). The corpus printers (the Clockwork cycle, Kjeldoran Home
//     Guard, Daredevil Dragster) still stop on their bodies, so the fixture
//     lines carry a body the grammar already reads.
//  3. REFUSALS — "this combat" needs the end-of-combat head.
//
// The engine half (which sources fire the expanded ability, and the
// resolution re-check) is
// `cards/__tests__/attackedOrBlockedThisCombatCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CONDITION_SPAN = "if this creature attacked or blocked this combat";

function card(oracleText: string, typeLine: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012738",
        name: "Combat Veteran",
        manaCost: "{3}",
        typeLine,
        oracleText,
        layout: "normal",
        power: "2",
        toughness: "2",
    };
}

describe("self-attacked-or-blocked-this-combat condition (CR 603.4)", () => {
    it.each(["this creature", "this Vehicle", "{self}"])(
        "reads 'if %s attacked or blocked this combat'",
        (subject) => {
            const parsed = read(
                `if ${subject} attacked or blocked this combat`
            );
            expect(parsed.ok && parsed.value).toEqual({
                kind: "self-attacked-or-blocked-this-combat",
            });
        }
    );

    it("refuses the neighbours: one half, another span of time, another subject", () => {
        for (const span of [
            "if this creature attacked this combat",
            "if this creature blocked this combat",
            "if this creature attacked or blocked this turn",
            "if this creature attacked and blocked this combat",
            "if it attacked or blocked this combat",
            "if target creature attacked or blocked this combat",
            "if a creature attacked or blocked this combat",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 511.2, CR 603.4)", () => {
    it.each([
        [
            "this creature",
            "Artifact Creature — Beast",
            ["Artifact", "Creature"],
        ],
        ["this Vehicle", "Artifact — Vehicle", ["Artifact"]],
    ] as const)(
        "'At end of combat, if %s attacked or blocked this combat' compiles whole",
        (subject, typeLine, types) => {
            const text = `At end of combat, if ${subject} attacked or blocked this combat, you gain 1 life.`;
            const outcome = compileCard(card(text, typeLine));
            expect(outcome.state).toBe("ready");
            const definition =
                outcome.state !== "unparsed" ? outcome.definition : undefined;
            expect(sortKeys(definition?.triggerDescriptors)).toEqual(
                sortKeys([
                    {
                        id: "combat-veteran-trigger",
                        oracleText: text,
                        head: {
                            kind: "phase",
                            phase: "END_OF_COMBAT",
                            scope: "each",
                        },
                        condition: {
                            kind: "self-attacked-or-blocked-this-combat",
                        },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: 1,
                            },
                        ],
                    },
                ])
            );
            expect(definition?.types).toEqual(types);
        }
    );
});

describe("refusals — 'this combat' needs the end-of-combat head", () => {
    it.each([
        "At the beginning of your end step",
        "At the beginning of combat on your turn",
        "Whenever this creature attacks",
    ])("%s", (head) => {
        const state = (oracleText: string) =>
            compileCard(card(oracleText, "Artifact Creature — Beast")).state;
        // The line compiles without the clause, so the clause is what refuses it.
        expect(state(`${head}, you gain 1 life.`)).toBe("ready");
        expect(state(`${head}, ${CONDITION_SPAN}, you gain 1 life.`)).toBe(
            "unparsed"
        );
    });
});
