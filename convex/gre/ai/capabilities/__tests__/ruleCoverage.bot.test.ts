// Every UNBOUNDED Capability Registry row has a derivation rule on both
// sides (ADR 0192, Decision 3); a BOUNDED row (`reanimatable-mv-2` and its
// kin) has none, for the reason written below. Whether a tagged provider
// carries its row's magnitude is `rules.bot.test.ts`'s.

import { describe, expect, it } from "vitest";
import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import { CAPABILITY_RULES, capabilityRuleKey } from "../derive";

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

    // A bounded row is a mana-value ceiling on its base row's requirer, read by
    // the draft Bot's matcher (`capabilitySatisfiedBy`); the play Bot reads the
    // base row and its magnitude instead, so a ceiling written as a rule would
    // be the threshold ADR 0192 Decision 3 forbids.
    it("a bounded row has no rule on either side", () => {
        const bounded = CAPABILITY_REGISTRY.filter((row) => row.bound !== null);
        expect(bounded.length).toBeGreaterThan(0);
        const ruledBounded = bounded
            .flatMap((row) => [
                capabilityRuleKey(row.id, "provides"),
                capabilityRuleKey(row.id, "requires"),
            ])
            .filter((key) => ruled.has(key));
        expect(ruledBounded).toEqual([]);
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
