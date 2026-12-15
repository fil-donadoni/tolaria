// The derivator against the owner's judgements (ADR 0192, Decision 6): every
// card judged in a Capability Sample becomes a `reviewed: true` row of the
// Card Capabilities layer, and the derivator must keep reproducing it. This
// is the comparison; `__tests__/reviewedRows.bot.test.ts` runs it over the
// checked-in layer and fails on any disagreement not in
// `KNOWN_REVIEWED_DISAGREEMENTS`.
//
// Only rows with a rule are compared: a Capability the derivator has no rule
// for derives nothing and asserts nothing. A row is read as the owner's
// answer for EVERY ruled Capability, on both sides — a reviewed row that
// leaves a Capability out says the card does not carry it.
//
// The row shape is the layer's own fields, typed here so the play Bot never
// imports from `convex/limited/` (ADR 0192, Consequences).

import type { CardDefinition } from "../../../cards/types";
import { CAPABILITY_RULES, capabilityRuleKey } from "./derive";
import type { CapabilityRule } from "./types";

/** One Card Capabilities row, as the layer stores it. */
export interface CapabilityLayerRow {
    readonly cardId: string;
    readonly provides: readonly string[];
    readonly requires: readonly string[];
    readonly reviewed: boolean;
}

/** One ruled Capability on which a reviewed row and the derivator differ. */
export interface ReviewedDisagreement {
    readonly cardId: string;
    /** `<capability>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** What the rule reads off the definition. */
    readonly derived: boolean;
    /** What the owner answered. */
    readonly reviewed: boolean;
}

/** One ruled Capability on which a layer row and the derivator differ. */
export interface LayerDisagreement {
    readonly cardId: string;
    /** `<capability>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** What the rule reads off the definition. */
    readonly derived: boolean;
    /** What the row says. */
    readonly layer: boolean;
}

/** Every disagreement between `rows` — reviewed or not — and `rules`, in
 *  row order then rule order. A row whose card has no definition is skipped
 *  (`definitionOf` returns `null`): nothing can be derived for it. */
export function layerDisagreements(
    rows: readonly CapabilityLayerRow[],
    definitionOf: (cardId: string) => CardDefinition | null,
    rules: readonly CapabilityRule[] = CAPABILITY_RULES
): LayerDisagreement[] {
    const out: LayerDisagreement[] = [];
    for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const def = definitionOf(row.cardId);
        if (def === null) continue;
        for (let k = 0; k < rules.length; k++) {
            const rule = rules[k];
            const derived = rule.read(def).fires;
            const side =
                rule.relation === "provides" ? row.provides : row.requires;
            const layer = side.includes(rule.capability);
            if (derived !== layer) {
                out.push({
                    cardId: row.cardId,
                    rule: capabilityRuleKey(rule.capability, rule.relation),
                    derived,
                    layer,
                });
            }
        }
    }
    return out;
}

/** Every disagreement between the REVIEWED rows of `rows` and `rules`, in
 *  row order then rule order — what the owner answered, against what the
 *  rules read. */
export function reviewedRowDisagreements(
    rows: readonly CapabilityLayerRow[],
    definitionOf: (cardId: string) => CardDefinition | null,
    rules: readonly CapabilityRule[] = CAPABILITY_RULES
): ReviewedDisagreement[] {
    return layerDisagreements(
        rows.filter((row) => row.reviewed),
        definitionOf,
        rules
    ).map(({ layer, ...rest }) => ({ ...rest, reviewed: layer }));
}
