// "When this creature dies, if it isn't a token" — the intervening "if" of a
// "dies" head that reads whether the creature died a token (CR 603.4,
// CR 111.1; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads both printed spellings; its neighbours
//     are refused.
//  2. GOLDEN — one whole line per accepted form ("isn't", "'s not"). The
//     corpus printers (Sphinx of False Conclusions, Vaultborn Tyrant) still
//     stop on their bodies ("create a token that's a copy of it"), so the
//     fixture lines carry a body the grammar already reads.
//  3. REFUSALS — "it" needs a head that introduced one creature that died.
//
// The engine half (which deaths fire the expanded ability, and the resolution
// re-check) is `cards/__tests__/departedNotTokenCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CONDITION_SPAN = "if it isn't a token";

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012776",
        name: "Mirror Beast",
        manaCost: "{3}",
        typeLine: "Creature — Beast",
        oracleText,
        layout: "normal",
        power: "2",
        toughness: "2",
    };
}

describe("departed-not-token condition (CR 603.4, CR 111.1)", () => {
    it.each(["if it isn't a token", "if it's not a token"])(
        "reads '%s'",
        (span) => {
            const parsed = read(span);
            expect(parsed.ok && parsed.value).toEqual({
                kind: "departed-not-token",
            });
        }
    );

    it("refuses the neighbours: the opposite, another subject, another tense", () => {
        for (const span of [
            "if it's a token",
            "if it was a token",
            "if it wasn't a token",
            "if this creature isn't a token",
            "if they aren't tokens",
            "if it isn't a creature",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 603.4, CR 700.4)", () => {
    it.each([
        ["it isn't", "self", "When this creature dies"],
        ["it's not", "self", "When this creature dies"],
        [
            "it isn't",
            "another-yours",
            "Whenever another creature you control dies",
        ],
    ] as const)(
        "'if %s a token' behind a %s dies head compiles whole",
        (subject, scope, head) => {
            const text = `${head}, if ${subject} a token, draw a card.`;
            const outcome = compileCard(card(text));
            expect(outcome.state).toBe("ready");
            const definition =
                outcome.state !== "unparsed" ? outcome.definition : undefined;
            expect(sortKeys(definition?.triggerDescriptors)).toEqual(
                sortKeys([
                    {
                        id: "mirror-beast-trigger",
                        oracleText: text,
                        head: { kind: "died", scope },
                        condition: { kind: "departed-not-token" },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ])
            );
        }
    );
});

describe("refusals — 'it' needs a head that introduced one creature that died", () => {
    it.each([
        "When this creature enters",
        "Whenever one or more creatures you control die",
        "Whenever this creature attacks",
    ])("%s", (head) => {
        const state = (oracleText: string) =>
            compileCard(card(oracleText)).state;
        // The line compiles without the clause, so the clause is what refuses it.
        expect(state(`${head}, draw a card.`)).toBe("ready");
        expect(state(`${head}, ${CONDITION_SPAN}, draw a card.`)).toBe(
            "unparsed"
        );
    });

    it("When enchanted creature dies — the host's death fires on the departure event, which carries no token status", () => {
        const aura = (line: string) =>
            compileCard({
                ...card(`Enchant creature\n${line}`),
                typeLine: "Enchantment — Aura",
                power: undefined,
                toughness: undefined,
            }).state;
        expect(aura("When enchanted creature dies, draw a card.")).toBe(
            "ready"
        );
        expect(
            aura(
                `When enchanted creature dies, ${CONDITION_SPAN}, draw a card.`
            )
        ).toBe("unparsed");
    });
});
