// "When this creature enters, if you cast it, mill four cards. When you do, …"
// — the intervening "if" of a self-enters head that reads the permanent's own
// cast (CR 603.4, CR 601.2i), and the reflexive ability a mill triggers
// (CR 603.12, CR 701.17a).
//
//  1. GRAMMAR — `conditionRule` reads "if you cast it"; neighbours are refused.
//  2. GOLDEN — Yathan Roadwatcher's whole line, compiled whole.
//  3. REFUSALS — "it" needs the self-enters head; a pick behind the mill
//     takes no "When you do".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const LINE =
    "When this creature enters, if you cast it, mill four cards. When you do, return target creature card with mana value 3 or less from your graveyard to the battlefield.";

describe("self-was-cast condition (CR 603.4, CR 601.2i)", () => {
    it("reads 'if you cast it'", () => {
        const parsed = read("if you cast it");
        expect(parsed.ok && parsed.value).toEqual({ kind: "self-was-cast" });
    });

    it("refuses the neighbours", () => {
        for (const span of [
            "if you cast it from your hand",
            "if it was cast",
            "if you cast this spell",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden — mill, then a reflexive return (CR 603.12)", () => {
    it("compiles the whole line", () => {
        const outcome = compileCard(
            oracleCard({ name: "Yathan Probe", oracleText: LINE })
        );
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition?.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "yathan-probe-trigger",
                    oracleText: LINE,
                    head: { kind: "entered", scope: "self" },
                    condition: { kind: "was-cast" },
                    effects: [
                        { op: "mill", player: "controller", count: 4 },
                        {
                            op: "reflexiveTrigger",
                            oracleText:
                                "When you do, return target creature card with mana value 3 or less from your graveyard to the battlefield.",
                            targetRequirement: {
                                type: "Creature",
                                count: 1,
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
                    ],
                },
            ])
        );
    });
});

describe("refusals", () => {
    it("'it' behind a head that is not this permanent entering", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                oracleText:
                    "Whenever another creature you control enters, if you cast it, draw a card.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    it.each([
        LINE.replace("When this creature enters", "Whenever you attack"),
        LINE.replace(
            "When this creature enters",
            "Whenever another creature you control enters"
        ),
        LINE.replace("mill four cards", "target player mills four cards"),
    ])("%s", (oracleText) => {
        const outcome = compileCard(oracleCard({ name: "Probe", oracleText }));
        expect(outcome.state).toBe("unparsed");
    });
});
