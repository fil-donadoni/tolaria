// "if they entered or were cast from a graveyard" — the intervening "if" of an
// enters head that reads where the entering permanents came from (CR 603.4,
// CR 601.2a; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — the accepted form compiled whole behind Twilight Diviner's own
//     head ("one or more other creatures you control enter").
//  3. THE CONDITION IS NO LONGER A GAP — Twilight Diviner's line stops on
//     another part of the line, never its condition.
//  4. REFUSALS — "they" needs a head that introduced the entering permanents.
//
// The engine half (which entrants fire the expanded ability, and the
// resolution re-check) is `cards/__tests__/enteredOrCastFromGraveyardCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const HEAD_SPAN = "Whenever one or more other creatures you control enter";
const CONDITION_SPAN = "if they entered or were cast from a graveyard";
const GOLDEN_LINE = `${HEAD_SPAN}, ${CONDITION_SPAN}, draw a card.`;

const GOLDEN: OracleCard = oracleCard({
    name: "Graveyard Entry Probe",
    oracleText: GOLDEN_LINE,
});

const TWILIGHT_DIVINER: OracleCard = {
    oracleId: "05d7222b-cc08-4f1f-8e35-6058599572ba",
    name: "Twilight Diviner",
    manaCost: "{2}{B}",
    typeLine: "Creature — Elf Cleric",
    oracleText: `When this creature enters, surveil 2. (Look at the top two cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)\n${HEAD_SPAN}, ${CONDITION_SPAN}, create a token that's a copy of one of them. This ability triggers only once each turn.`,
    power: "3",
    toughness: "3",
    layout: "normal",
};

describe("entered-or-cast-from-graveyard condition (CR 603.4, CR 601.2a)", () => {
    it("reads 'if they entered or were cast from a graveyard'", () => {
        const parsed = read(CONDITION_SPAN);
        expect(parsed.ok && parsed.value).toEqual({
            kind: "entered-or-cast-from-graveyard",
        });
    });

    it("refuses the neighbours: one half alone, a named graveyard", () => {
        for (const span of [
            "if they entered from a graveyard",
            "if they were cast from a graveyard",
            "if they entered or were cast from your graveyard",
            "if they entered or were cast from exile",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 603.4, CR 601.2a)", () => {
    it("one or more other creatures entering, gated on a graveyard origin", () => {
        const outcome = compileCard(GOLDEN);
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition?.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "graveyard-entry-probe-trigger",
                    oracleText: GOLDEN_LINE,
                    head: {
                        kind: "entered",
                        scope: "another-yours",
                        filter: { types: ["Creature"] },
                        oncePerEventBatch: true,
                    },
                    condition: { kind: "entered-or-cast-from-graveyard" },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ])
        );
    });
});

describe("the condition is no longer a gap", () => {
    it("Twilight Diviner stops on another part of its copy line", () => {
        const outcome = compileCard(TWILIGHT_DIVINER);
        expect(outcome.state).toBe("unparsed");
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        expect(gaps.length).toBeGreaterThan(0);
        for (const gap of gaps)
            expect(gap.attribution?.path ?? []).not.toContain("condition");
    });
});

describe("refusals — 'they' needs a head that introduced the entering permanents", () => {
    it.each([
        `When this creature enters, ${CONDITION_SPAN}, draw a card.`,
        `Whenever another creature you control enters, ${CONDITION_SPAN}, draw a card.`,
        `At the beginning of your upkeep, ${CONDITION_SPAN}, draw a card.`,
    ])("%s", (oracleText) => {
        const outcome = compileCard({ ...GOLDEN, oracleText });
        expect(outcome.state).toBe("unparsed");
    });
});
