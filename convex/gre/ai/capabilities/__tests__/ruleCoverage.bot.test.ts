// Every UNBOUNDED Capability Registry row has a derivation rule on both
// sides (ADR 0192, Decision 3); a BOUNDED row (`reanimatable-mv-2` and its
// kin) has none, by the written reason below. Whether a tagged provider
// carries its row's magnitude is `rules.bot.test.ts`'s.

import { describe, expect, it } from "vitest";
import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import { CAPABILITY_RULES, capabilityRuleKey } from "../derive";

/** Why a bounded row has no rule: it is a mana-value ceiling on its base
 *  row's requirer, read by the draft Bot's matcher
 *  (`capabilitySatisfiedBy`); the play Bot reads the base row and its
 *  magnitude instead, so a ceiling written as a rule would be the threshold
 *  ADR 0192 Decision 3 forbids. */
const BOUNDED_ROW_REASON =
    "a mana-value ceiling on its base row, the draft Bot's: the play Bot reads the base row's magnitude";

const ruled = new Set(
    CAPABILITY_RULES.map((r) => capabilityRuleKey(r.capability, r.relation))
);

describe("Capability rule coverage (ADR 0192)", () => {
    it("every unbounded registry row has a rule for each side", () => {
        const missing = CAPABILITY_REGISTRY.filter((row) => row.bound === null)
            .flatMap((row) => [
                capabilityRuleKey(row.id, "provides"),
                capabilityRuleKey(row.id, "requires"),
            ])
            .filter((key) => !ruled.has(key));
        expect(missing).toEqual([]);
    });

    it("a bounded row has no rule, for the written reason", () => {
        const bounded = CAPABILITY_REGISTRY.filter((row) => row.bound !== null);
        expect(bounded.length).toBeGreaterThan(0);
        expect(BOUNDED_ROW_REASON).not.toBe("");
        expect(
            bounded.filter((row) =>
                CAPABILITY_RULES.some((r) => r.capability === row.id)
            )
        ).toEqual([]);
    });

    it("every rule reads a registry row", () => {
        const ids = new Set(CAPABILITY_REGISTRY.map((row) => row.id));
        expect(
            CAPABILITY_RULES.filter((r) => !ids.has(r.capability)).map((r) =>
                capabilityRuleKey(r.capability, r.relation)
            )
        ).toEqual([]);
    });
});
