// "When this creature enters, if you cast it, mill four cards. When you do, …"
// — the intervening "if" of a self-enters head that reads the permanent's own
// cast (CR 603.4, CR 601.2i), and the reflexive ability a mill triggers
// (CR 603.12, CR 701.17a).
//
//  1. GOLDEN — Yathan Roadwatcher's whole line, compiled whole.
//  2. REFUSALS — "it" needs an enters head; a pick behind the mill takes no
//     "When you do".
//
// The condition itself, in all its forms: `castProvenanceClause.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const LINE =
    "When this creature enters, if you cast it, mill four cards. When you do, return target creature card with mana value 3 or less from your graveyard to the battlefield.";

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
                    condition: { kind: "was-cast", by: "you" },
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
    it.each([
        LINE.replace("When this creature enters", "Whenever you attack"),
        LINE.replace(
            "When this creature enters",
            "Whenever one or more creatures you control enter"
        ),
        LINE.replace("mill four cards", "target player mills four cards"),
    ])("%s", (oracleText) => {
        const outcome = compileCard(oracleCard({ name: "Probe", oracleText }));
        expect(outcome.state).toBe("unparsed");
    });
});
