// "This spell costs {N} less to cast for each <thing> this turn" (CR 601.2f):
// the spell's own reduction, counted over one of its caster's per-turn
// tallies.
//
//  1. GOLDEN fixture — a real corpus row compiled whole:
//       - card you've cycled or discarded (Hollow One): a cycled card was
//         discarded (CR 702.29a), so it is the one discard tally.
//  2. REFUSALS — the printed neighbours the rule must NOT read: a turn
//     history with no tally the reduction reads stays refused under its own
//     key.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { turnTallySelfCostReductionRule } from "../grammar/shared/staticClause";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) =>
    turnTallySelfCostReductionRule.run(span, parseContext());

describe("turn tally self cost reduction — golden fixture (CR 601.2f)", () => {
    it("Hollow One: {2} less for each card you've cycled or discarded this turn", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "b9e4d34a-ba91-4ad6-b886-daeeda6c9498",
                name: "Hollow One",
                manaCost: "{5}",
                typeLine: "Artifact Creature — Golem",
                oracleText:
                    "This spell costs {2} less to cast for each card you've cycled or discarded this turn.\nCycling {2} ({2}, Discard this card: Draw a card.)",
                power: "4",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const { definition } = outcome;
        expect(definition.manaCost).toEqual({ X: 5 });
        expect(definition.selfCostReduction).toEqual({
            costReduction: {
                perCount: { X: 2 },
                countMode: "cards-discarded-this-turn",
            },
        });
    });
});

describe("turn tally self cost reduction — refusals", () => {
    it.each([
        // A turn history the reduction reads no tally of.
        "This spell costs {1} less to cast for each card you've drawn this turn",
        "This spell costs {3} less to cast for each card you've revealed this turn",
        "This spell costs {1} less to cast for each creature that died this turn",
        // No corpus card prints the discard tally without "cycled or".
        "This spell costs {2} less to cast for each card you've discarded this turn",
        // A coloured or variable amount is not generic mana.
        "This spell costs {U} less to cast for each card you've cycled or discarded this turn",
        // Another player's discards.
        "This spell costs {2} less to cast for each card your opponents have discarded this turn",
        // Not this spell's own cost.
        "Spells you cast cost {2} less to cast for each card you've cycled or discarded this turn",
    ])("refuses %s", (span) => {
        expect(read(span).ok).toBe(false);
    });
});
