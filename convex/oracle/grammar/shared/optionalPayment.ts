/**
 * Shared sub-grammar: THE ACTION OF "YOU MAY <action>. IF YOU DO, <effect>"
 * THAT IS A COST LEG (CR 118.12, issue #14405).
 *
 * The clause behind "you may", read into one or two legs of the shared
 * `MayPayCost` vocabulary (ADR 0079). Paying a leg is all or nothing (CR
 * 118.3), so the payment itself is the evidence "If you do" reads, and the
 * sentence after it never learns which action came first:
 *
 *   - "pay 2 life"                                  → `life`
 *   - "sacrifice a Blood token" / "another Goblin"  → `permanent` (sacrifice)
 *   - "discard a card or sacrifice a land"          → either of two legs
 *
 * An action the effect grammar reads as a sentence of its own ("return another
 * creature you control to its owner's hand", "draw a card") is not this
 * module's: `optionalSentenceRule` reads it, and the lowering finds the
 * evidence it left.
 *
 * Fail-closed: a leg this module cannot price is null, and the span keeps the
 * refusal the effect grammar gave it.
 */

import type { MayPayCost } from "../../../cards/types";
import type { RuleContext } from "../../rule";
import { readNumberWord } from "./quantity";
import { descriptorRule, permanentFilterFromDescriptor } from "./targetFilter";
import { lowerUnlessPayment, readUnlessPayment } from "./unlessPayment";

/** One way to pay: the printed action and the leg that prices it. */
export interface PaymentLegIR {
    readonly clause: string;
    readonly cost: MayPayCost;
    /** The leg acts on an object of its own, a nearer antecedent for "it" than
     *  the one the trigger head named (CR 608.2h). */
    readonly actsOnObject: boolean;
}

/** CR 119.4 — "pay 2 life", a fixed positive amount. */
const PAY_LIFE = /^pay ([1-9]\d*) life$/;
/** CR 701.21a — one chosen permanent, the source excluded by "another". */
const SACRIFICE = /^sacrifice (an?|another) (.+)$/;
/** The "or" between two actions is the one a verb follows: "a creature or
 *  planeswalker" holds one of its own. */
const BETWEEN_ACTIONS = / or (?=(?:sacrifice|discard|pay) )/;

function readLeg(clause: string, ctx: RuleContext): PaymentLegIR | null {
    const life = clause.match(PAY_LIFE);
    if (life !== null)
        return {
            clause,
            cost: { life: Number(life[1]) },
            actsOnObject: false,
        };
    const sacrifice = clause.match(SACRIFICE);
    if (sacrifice !== null) {
        const descriptor = descriptorRule.run(sacrifice[2]!, ctx);
        if (!descriptor.ok || descriptor.value.plural === true) return null;
        const filter = permanentFilterFromDescriptor(descriptor.value);
        if (!filter.ok || Object.keys(filter.value).length === 0) return null;
        return {
            clause,
            cost: {
                permanent: {
                    action: "sacrifice",
                    filter: {
                        ...filter.value,
                        ...(sacrifice[1] === "another"
                            ? { excludeSource: true }
                            : {}),
                    },
                    count: 1,
                },
            },
            actsOnObject: true,
        };
    }
    const several = clause.match(/^discard (\S+) cards$/);
    const count = several === null ? null : readNumberWord(several[1]!);
    if (count !== null && count >= 2)
        return {
            clause,
            cost: {
                hand: {
                    action: "discard",
                    requirements: [{ filter: {}, count }],
                },
            },
            actsOnObject: true,
        };
    const payment = readUnlessPayment(clause, ctx);
    return payment.ok && payment.value.kind === "discard-card"
        ? {
              clause,
              cost: lowerUnlessPayment(payment.value),
              actsOnObject: true,
          }
        : null;
}

/**
 * The clause behind "you may": one leg, or two joined by "or". A discard alone
 * is `readOptionalHandCost`'s, which reads it before this rule is asked.
 */
export function readOptionalPayment(
    clause: string,
    ctx: RuleContext
): readonly [PaymentLegIR, PaymentLegIR?] | null {
    const parts = clause.split(BETWEEN_ACTIONS);
    if (parts.length > 2) return null;
    const first = readLeg(parts[0]!, ctx);
    if (first === null) return null;
    if (parts.length === 1) return [first];
    const second = readLeg(parts[1]!, ctx);
    return second === null ? null : [first, second];
}
