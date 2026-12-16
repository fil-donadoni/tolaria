// "At the beginning of each end step, if this creature dealt damage to an
// opponent this turn" — the intervening "if" that reads the source's own
// record of the turn (CR 120.3 + CR 603.4; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — one whole line per accepted form ("this creature", "this
//     Vehicle"), the source named by "it" in the body.
//  3. HEADS — the clause is a fact about the turn so far: any head carries it.
//
// The engine half (which sources fire the expanded ability, and the
// resolution re-check) is
// `cards/__tests__/dealtDamageToOpponentThisTurnCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

function card(oracleText: string, typeLine: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012810",
        name: "Grim Raider",
        manaCost: "{1}{G}",
        typeLine,
        oracleText,
        layout: "normal",
        power: "2",
        toughness: "2",
    };
}

describe("self-dealt-damage-to-opponent-this-turn condition (CR 603.4)", () => {
    it.each(["this creature", "this Vehicle", "{self}"])(
        "reads 'if %s dealt damage to an opponent this turn'",
        (subject) => {
            const parsed = read(
                `if ${subject} dealt damage to an opponent this turn`
            );
            expect(parsed.ok && parsed.value).toEqual({
                kind: "self-dealt-damage-to-opponent-this-turn",
            });
        }
    );

    it("refuses the neighbours: another victim, span of time or subject", () => {
        for (const span of [
            "if this creature dealt damage to a player this turn",
            "if this creature dealt damage to you this turn",
            "if this creature dealt damage to an opponent",
            "if this creature dealt damage to an opponent this combat",
            "if this creature dealt combat damage to an opponent this turn",
            "if it dealt damage to an opponent this turn",
            "if target creature dealt damage to an opponent this turn",
            "if a creature dealt damage to an opponent this turn",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 120.3, CR 603.4)", () => {
    it.each([
        ["this creature", "Creature — Human Monk", ["Creature"]],
        ["this Vehicle", "Artifact — Vehicle", ["Artifact"]],
    ] as const)(
        "'At the beginning of each end step, if %s dealt damage to an opponent this turn' compiles whole",
        (subject, typeLine, types) => {
            const text = `At the beginning of each end step, if ${subject} dealt damage to an opponent this turn, put a +1/+1 counter on it.`;
            const outcome = compileCard(card(text, typeLine));
            expect(outcome.state).toBe("ready");
            const definition =
                outcome.state !== "unparsed" ? outcome.definition : undefined;
            expect(sortKeys(definition?.triggerDescriptors)).toEqual(
                sortKeys([
                    {
                        id: "grim-raider-trigger",
                        oracleText: text,
                        head: {
                            kind: "phase",
                            phase: "END_STEP",
                            scope: "each",
                        },
                        condition: {
                            kind: "self-dealt-damage-to-opponent-this-turn",
                        },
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
                ])
            );
            expect(definition?.types).toEqual(types);
        }
    );
});

describe("heads — a fact about the turn so far", () => {
    it.each([
        "At the beginning of your end step",
        "At the beginning of combat on your turn",
    ])("%s", (head) => {
        const state = compileCard(
            card(
                `${head}, if this creature dealt damage to an opponent this turn, you gain 1 life.`,
                "Creature — Human"
            )
        ).state;
        expect(state).toBe("ready");
    });
});
