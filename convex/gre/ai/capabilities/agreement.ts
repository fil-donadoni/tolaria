// The derivator against the owner's judgements (ADR 0192, Decision 6): every
// card judged in a Capability Sample becomes a `reviewed: true` row of the
// Card Capabilities layer, and the derivator must keep reproducing it. This
// is the comparison; `__tests__/reviewedRows.bot.test.ts` runs it over the
// checked-in layer and fails on any disagreement not in
// `KNOWN_REVIEWED_DISAGREEMENTS`.
//
// Only rows with a rule are compared: a Capability the derivator has no rule
// for derives nothing and asserts nothing. And a judged card answers only the
// questions its row lists as `judged`, each one side of one Capability: what
// else the row carries, or leaves out, the owner was never asked. The list
// outlives the sample that asked, so a sample drawn again keeps the earlier
// answers as fixtures.
//
// The row shape is the layer's own fields, typed here so the play Bot never
// imports from `convex/limited/` (ADR 0192, Consequences).

import type { ExpandedCardDefinition } from "../../../cards/types";
import { CAPABILITY_RULES, capabilityRuleKey } from "./derive";
import type { CapabilityRule } from "./types";

/** One Card Capabilities row, as the layer stores it. */
export interface CapabilityLayerRow {
    readonly cardId: string;
    readonly provides: readonly string[];
    readonly requires: readonly string[];
    readonly reviewed: boolean;
    /** The questions answered, each a rule's key (`capabilityRuleKey`). */
    readonly judged?: readonly string[];
}

/** Whether the owner answered `rule`'s question on this row's card. */
export function rowAnswers(row: CapabilityLayerRow, rule: string): boolean {
    return row.reviewed && (row.judged ?? []).includes(rule);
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
    definitionOf: (cardId: string) => ExpandedCardDefinition | null,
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

/** Every disagreement between what the owner answered and what the rules
 *  read, in row order then rule order: a row is compared on the questions it
 *  lists as judged, and on no other. */
export function reviewedRowDisagreements(
    rows: readonly CapabilityLayerRow[],
    definitionOf: (cardId: string) => ExpandedCardDefinition | null,
    rules: readonly CapabilityRule[] = CAPABILITY_RULES
): ReviewedDisagreement[] {
    const byCard = new Map(rows.map((row) => [row.cardId, row]));
    return layerDisagreements(
        rows.filter((row) => row.reviewed),
        definitionOf,
        rules
    )
        .filter(({ cardId, rule }) => rowAnswers(byCard.get(cardId)!, rule))
        .map(({ layer, ...rest }) => ({ ...rest, reviewed: layer }));
}
