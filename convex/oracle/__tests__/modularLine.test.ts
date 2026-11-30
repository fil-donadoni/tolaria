// Modular N keyword line (CR 702.43a, issue #10527).
//
// GOLDEN fixtures — real corpus cards compiled whole: the count rides the one
// `"modular N"` static string the `getDefinition` seam expands
// (`expandModular`, ADR 0054), never dropped. REFUSALS — the neighbours the
// rule must NOT read: a zero count, a variable count, "Modular—Sunburst" (CR
// 702.44c). Fail-closed is pinned, not assumed (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { keywordLineSlot } from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function readLine(line: string) {
    return keywordLineSlot.run(line, parseContext());
}

const MODULAR_1_REMINDER =
    "Modular 1 (This creature enters with a +1/+1 counter on it. When it dies, you may put its +1/+1 counters on target artifact creature.)";

const ARCBOUND_RAVAGER_TEXT = `Sacrifice an artifact: Put a +1/+1 counter on this creature.\n${MODULAR_1_REMINDER}`;

describe("Modular N (CR 702.43a)", () => {
    it("Arcbound Worker: the bare keyword line is `modular 1`", () => {
        expect(
            compiled(
                oracleCard({
                    name: "Arcbound Worker",
                    manaCost: "{1}",
                    typeLine: "Artifact Creature — Construct",
                    power: "0",
                    toughness: "0",
                    oracleText: MODULAR_1_REMINDER,
                })
            )
        ).toEqual({
            name: "Arcbound Worker",
            types: ["Artifact", "Creature"],
            subtypes: ["Construct"],
            manaCost: { X: 1 },
            power: 0,
            toughness: 0,
            oracleText: MODULAR_1_REMINDER,
            staticAbilities: ["modular 1"],
        });
    });

    it("Arcbound Ravager: `modular 1` beside the sacrifice-an-artifact ability", () => {
        expect(
            compiled(
                oracleCard({
                    name: "Arcbound Ravager",
                    manaCost: "{2}",
                    typeLine: "Artifact Creature — Beast",
                    power: "0",
                    toughness: "0",
                    oracleText: ARCBOUND_RAVAGER_TEXT,
                })
            )
        ).toEqual({
            name: "Arcbound Ravager",
            types: ["Artifact", "Creature"],
            subtypes: ["Beast"],
            manaCost: { X: 2 },
            power: 0,
            toughness: 0,
            oracleText: ARCBOUND_RAVAGER_TEXT,
            staticAbilities: ["modular 1"],
            activatedAbilities: [
                {
                    id: "arcbound-ravager-ability",
                    oracleText:
                        "Sacrifice an artifact: Put a +1/+1 counter on this creature.",
                    cost: { sacrificeFilter: { types: ["Artifact"] } },
                    useStack: true,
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
        });
    });

    it("reads each printed count (Arcbound Overseer's Modular 6)", () => {
        const parsed = readLine("Modular 6");
        expect(parsed.ok).toBe(true);
        if (parsed.ok && parsed.value.kind === "keywords")
            expect(parsed.value.keywords.map((k) => k.ability)).toEqual([
                "modular 6",
            ]);
    });

    it.each([
        ["a zero count", "Modular 0"],
        ["a variable count", "Modular X"],
        ["sunburst setting N (CR 702.44c)", "Modular—Sunburst"],
    ])("REFUSES %s", (_why, line) => {
        expect(readLine(line).ok).toBe(false);
    });
});
