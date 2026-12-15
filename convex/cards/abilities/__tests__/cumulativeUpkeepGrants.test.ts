// CR 702.24a + CR 113.1 — the cumulative upkeep a card GRANTS, declared as
// data (`cumulativeUpkeepGrants`) and built at the ADR 0155 seam into a grant
// template, so a card file never calls the trigger factory (ADR 0182 §2).

import { describe, expect, it } from "vitest";
import { cumulativeUpkeepTrigger } from "../cumulativeUpkeep";
import { expandEchoCumulativeUpkeep } from "../echoCumulativeUpkeep";
import type { ExpandedCardDefinition, TriggeredAbility } from "../../types";

const granter: ExpandedCardDefinition = {
    id: "test-cu-granter",
    name: "Test CU Granter",
    rarity: "common",
    oracleText: 'Green creatures have "Cumulative upkeep {2}."',
    manaCost: { X: 2 },
    types: ["Enchantment"],
    cumulativeUpkeepGrants: [{ id: "granted-cu", cost: { X: 2 } }],
};

/** An ability's data, closures dropped: what two builds of one trigger share. */
function dataOf(ability: TriggeredAbility | undefined): unknown {
    return JSON.parse(JSON.stringify(ability ?? null));
}

describe("granted cumulative upkeep (CR 702.24a, CR 113.1)", () => {
    it("builds each grant into a template the factory would build, tagged with the keyword", () => {
        const expanded = expandEchoCumulativeUpkeep(granter);
        const template = expanded.triggeredGrantTemplates?.find(
            (t) => t.id === "granted-cu"
        );
        expect(dataOf(template)).toEqual(
            dataOf(
                cumulativeUpkeepTrigger({
                    id: "granted-cu",
                    cost: { X: 2 },
                    costLabel: "{2}",
                })
            )
        );
        expect(template?.keyword).toBe("cumulative-upkeep");
    });

    it("never gives the granting card the trigger itself, and consumes the field", () => {
        const expanded = expandEchoCumulativeUpkeep(granter);
        expect(expanded.triggeredAbilities ?? []).toEqual([]);
        expect(expanded.cumulativeUpkeepGrants).toBeUndefined();
    });
});
