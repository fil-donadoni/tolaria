/**
 * Shared sub-grammar: THE CONDITIONAL FOLLOW-UP SENTENCE (CR 608.2c) — "[Then
 * ]If <condition>, <instruction> [instead]", read once behind every slot.
 *
 *     "Tap target creature. If you control three or more artifacts, exile
 *      that creature."
 *     "Draw a card. If this spell was cast from a graveyard, draw two cards
 *      instead."
 *
 * The condition is `resolutionConditionRule`'s and the instruction `inner`'s;
 * this rule reads only the words that join them. Without "instead" the
 * condition gates the instruction. With it, printed leading or trailing, the
 * instruction replaces the one before it (`followUpBody`, folded by
 * `assembleSentences`).
 *
 * It is no intervening "if" (CR 603.4): right behind a trigger's event the
 * same words are also checked as the ability would trigger, so the trigger
 * slot runs this rule on a later sentence only.
 *
 * Fail-closed: a condition the shared reader refuses leaves the span to
 * `inner`; a read condition whose instruction is not read fails the span.
 */

import { rule, type Rule, type RuleResult } from "../../rule";
import { withoutAbilityWord, type SentenceIR } from "./effectClause";
import { resolutionConditionRule } from "./resolutionCondition";
import { followUpBody } from "./verbFrames";

export const FOLLOW_UP = "conditional follow-up";

/** Lazy on the condition: it ends at the first comma, and no condition read
 *  here carries one. */
const IF_FRONT = /^(?:Then i|I)f ([^,]+), (.+)$/;

export function followUpSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(FOLLOW_UP, (span, ctx): RuleResult<SentenceIR> => {
        // CR 207.2c — "Metalcraft — If you control …": the word means nothing.
        const front = withoutAbilityWord(span).match(IF_FRONT);
        if (front === null) return inner.run(span, ctx);
        const condition = resolutionConditionRule.run(front[1]!, ctx);
        return condition.ok
            ? followUpBody(condition.value, front[2]!, inner, span, ctx)
            : inner.run(span, ctx);
    });
}
