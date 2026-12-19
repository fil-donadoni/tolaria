// The derivator against the owner's judgements (ADR 0192, Decision 6): every
// card judged in a Capability Sample becomes a `reviewed: true` row of the
// Card Capabilities layer, and the derivator must keep reproducing it. This
// is the comparison; `__tests__/reviewedRows.bot.test.ts` runs it over the
// checked-in layer and fails on any disagreement not in
// `KNOWN_REVIEWED_DISAGREEMENTS`.
//
// The layer stores the draft Bot's registry row ids; the derivator speaks of
// goals (ADR 0192 Amendment I, point 4). A row's answer on a goal is whether
// it carries the registry row that goal is stored as (`storedRowOfGoal`:
// `in-graveyard.land` is `lands-in-graveyard`), so only goals a stored row
// maps to are compared: a variant new with its family has no layer answer.
// And a judged card answers only the questions its row lists as `judged`,
// each one side of one goal: what else the row carries, or leaves out, the
// owner was never asked. The list outlives the sample that asked, so a sample
// drawn again keeps the earlier answers as fixtures.
//
// A family sampled whole (`familyQuestion`, Amendment I, point 4) is one
// question per side, `cheat.enabler`: its yes is the question's own, kept in
// the row's `affirmed`, because the registry rows are the draft Bot's and no
// row means "enables some cheat". The derivator's answer to it is whether it
// tags any goal of the family.
//
// A hate question (`ramp.hate`, Amendment I, point 5) is asked of a family
// whole too, its yes kept in `affirmed`: the layer stores no hate. The
// derivator's answer is whether the family's hate rule denies any goal.
//
// The row shape is the layer's own fields, typed here so the play Bot never
// imports from `convex/limited/` (ADR 0192, Consequences).

import {
    familyQuestion,
    sampleGoalKeys,
    storedRowOfGoal,
    type CapabilitySampleRelation,
} from "../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../cards/types";
import {
    CAPABILITY_RULES,
    HATE_RULES,
    capabilityRuleKey,
    familyGoalKeys,
} from "./derive";
import {
    HATE_ROLE,
    ruleGoalsOn,
    ruleSide,
    type CapabilityRule,
    type HateRule,
} from "./types";

/** One Card Capabilities row, as the layer stores it. */
export interface CapabilityLayerRow {
    readonly cardId: string;
    readonly enabler: readonly string[];
    readonly payoff: readonly string[];
    readonly reviewed: boolean;
    /** The questions answered, each a rule's key (`capabilityRuleKey`). */
    readonly judged?: readonly string[];
    /** The questions on a whole family answered YES, each among `judged`. */
    readonly affirmed?: readonly string[];
}

/** What a layer row answers on `goal`'s `relation` side: whether it carries
 *  the registry row the goal is stored as — null for a goal no row maps to. */
export function layerCarries(
    row: Pick<CapabilityLayerRow, "enabler" | "payoff">,
    goal: string,
    relation: "enabler" | "payoff"
): boolean | null {
    const stored = storedRowOfGoal(goal);
    return stored === null ? null : row[relation].includes(stored);
}

/** What the owner answered on `capability`'s `relation` side, or on its
 *  hate, on a row that answers the question (`rowAnswers`): the question's
 *  own yes for a family sampled whole and for every hate question (the layer
 *  stores no hate), else the registry row the goal is stored as. */
export function judgedAnswer(
    row: CapabilityLayerRow,
    capability: string,
    relation: CapabilitySampleRelation
): boolean {
    if (relation === HATE_ROLE) {
        return (row.affirmed ?? []).includes(`${capability}.${HATE_ROLE}`);
    }
    return familyQuestion(capability) === null
        ? layerCarries(row, capability, relation) === true
        : (row.affirmed ?? []).includes(
              capabilityRuleKey(capability, relation)
          );
}

/** Whether the owner answered `rule`'s question on this row's card. */
export function rowAnswers(row: CapabilityLayerRow, rule: string): boolean {
    return row.reviewed && (row.judged ?? []).includes(rule);
}

/** One ruled goal on which a reviewed row and the derivator differ. */
export interface ReviewedDisagreement {
    readonly cardId: string;
    /** `<goal>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** What the rule reads off the definition. */
    readonly derived: boolean;
    /** What the owner answered. */
    readonly reviewed: boolean;
}

/** One ruled goal on which a layer row and the derivator differ. */
export interface LayerDisagreement {
    readonly cardId: string;
    /** `<goal>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** What the rule reads off the definition. */
    readonly derived: boolean;
    /** What the row says. */
    readonly layer: boolean;
}

/** Every disagreement between `rows` — reviewed or not — and `rules`, in
 *  row order then rule order, a family's goals in declaration order. A row whose card has no definition is skipped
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
            const relation = ruleSide(rule);
            const tagged = ruleGoalsOn(rule, def);
            const goals = familyGoalKeys(rule.family);
            for (let g = 0; g < goals.length; g++) {
                const layer = layerCarries(row, goals[g], relation);
                if (layer === null) continue;
                const derived = tagged.includes(goals[g]);
                if (derived !== layer) {
                    out.push({
                        cardId: row.cardId,
                        rule: capabilityRuleKey(goals[g], relation),
                        derived,
                        layer,
                    });
                }
            }
        }
    }
    return out;
}

/** Every disagreement between what the owner answered and what the rules
 *  read, in row order then rule order, a family's goals before the family
 *  itself, the hate questions last: a row is compared on the questions it
 *  lists as judged, and on no other. A hate question is answered for the
 *  family whole: the rule agrees when it denies any of its goals. */
export function reviewedRowDisagreements(
    rows: readonly CapabilityLayerRow[],
    definitionOf: (cardId: string) => ExpandedCardDefinition | null,
    rules: readonly CapabilityRule[] = CAPABILITY_RULES,
    hate: readonly HateRule[] = HATE_RULES
): ReviewedDisagreement[] {
    const out: ReviewedDisagreement[] = [];
    for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const def = row.reviewed ? definitionOf(row.cardId) : null;
        if (def === null) continue;
        for (let k = 0; k < rules.length; k++) {
            const rule = rules[k];
            const relation = ruleSide(rule);
            const tagged = ruleGoalsOn(rule, def);
            const asked = new Set([
                ...familyGoalKeys(rule.family),
                rule.family,
            ]);
            asked.forEach((capability) => {
                const question = capabilityRuleKey(capability, relation);
                if (!rowAnswers(row, question)) return;
                const derived = sampleGoalKeys(capability).some((goal) =>
                    tagged.includes(goal)
                );
                const reviewed = judgedAnswer(row, capability, relation);
                if (derived !== reviewed) {
                    out.push({
                        cardId: row.cardId,
                        rule: question,
                        derived,
                        reviewed,
                    });
                }
            });
        }
        for (let h = 0; h < hate.length; h++) {
            const family = hate[h].family;
            const question = `${family}.${HATE_ROLE}`;
            if (!rowAnswers(row, question)) continue;
            const derived = hate[h].read(def).variants.length > 0;
            const reviewed = judgedAnswer(row, family, HATE_ROLE);
            if (derived !== reviewed) {
                out.push({
                    cardId: row.cardId,
                    rule: question,
                    derived,
                    reviewed,
                });
            }
        }
    }
    return out;
}
