// The derivator against the owner's judgements (ADR 0192, Decision 6): every
// card judged in a Capability Sample becomes a `reviewed: true` row of the
// Card Capabilities layer, and the derivator must keep reproducing it. This
// is the comparison; `__tests__/reviewedRows.bot.test.ts` runs it over the
// checked-in layer and fails on any disagreement not in
// `KNOWN_REVIEWED_DISAGREEMENTS`.
//
// Only rows with a rule are compared: a Capability the derivator has no rule
// for derives nothing and asserts nothing. And a judged card answers one
// question, the rule of the sample that drew it: what else its row carries,
// or leaves out, the owner was never asked.
//
// The row shape is the layer's own fields, typed here so the play Bot never
// imports from `convex/limited/` (ADR 0192, Consequences).

import type { ExpandedCardDefinition } from "../../../cards/types";
import { CAPABILITY_RULES, capabilityRuleKey } from "./derive";
import {
    capabilitySampleId,
    sampleCardIds,
    type CapabilitySampleFile,
} from "./sample";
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
 *  read, in row order then rule order. The owner answers one question per
 *  drawn card — the rule of the sample that drew it — so a reviewed row is
 *  compared on the rules whose `samples` drew its card, and on no other. */
export function reviewedRowDisagreements(
    rows: readonly CapabilityLayerRow[],
    definitionOf: (cardId: string) => ExpandedCardDefinition | null,
    samples: readonly CapabilitySampleFile[],
    rules: readonly CapabilityRule[] = CAPABILITY_RULES
): ReviewedDisagreement[] {
    const asked = new Set<string>();
    for (let s = 0; s < samples.length; s++) {
        const cardIds = sampleCardIds(samples[s]);
        const rule = capabilitySampleId(samples[s]);
        for (let c = 0; c < cardIds.length; c++) {
            asked.add(`${cardIds[c]} ${rule}`);
        }
    }
    return layerDisagreements(
        rows.filter((row) => row.reviewed),
        definitionOf,
        rules
    )
        .filter(({ cardId, rule }) => asked.has(`${cardId} ${rule}`))
        .map(({ layer, ...rest }) => ({ ...rest, reviewed: layer }));
}
