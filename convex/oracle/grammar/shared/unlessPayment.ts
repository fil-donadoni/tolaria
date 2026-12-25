/**
 * Shared sub-grammar: THE PAYMENT OF A "SACRIFICE IT UNLESS YOU …" RIDER
 * (CR 118.12a, issue #4548).
 *
 * The tail of "sacrifice it unless you <payment>": the one decision the
 * controller makes on resolution, paying to keep the permanent or losing it.
 * The lowering is the `mayPay` + `if not` pair every hand-written punisher
 * already writes (Phyrexian Dreadnought, Treva's Ruins), so each payment here
 * maps onto ONE leg of the shared `CostLegs` vocabulary (ADR 0079) and nothing
 * else — a payment with no leg is refused, never approximated:
 *
 *   - "pay {U}"                        → `mana`
 *   - "discard a card"                 → `hand` (discard)
 *   - "discard a creature card"        → `hand` (discard, one card of the
 *                                        type; read by the `discard` frame
 *                                        only, issue #8589)
 *   - "sacrifice a Forest"             → `permanent` (sacrifice, one)
 *   - "sacrifice any number of creatures with total power 12 or greater"
 *                                      → `permanent` (sacrifice, threshold)
 *   - "return a non-Lair land you control to its owner's hand"
 *                                      → `permanent` (return)
 *   - "return a basic land card from your graveyard to your hand"
 *                                      → `graveyard` (return, one)
 *
 * Fail-closed: "pay N life" is a real printed payment with no fixture, so it
 * stays refused under its own gap key.
 */

import type {
    EffectCardFilter,
    ManaCost,
    MayPayCost,
    PermanentFilter,
} from "../../../cards/types";
import { readManaCost } from "../../manaCost";
import { CARD_TYPE_ADJECTIVES } from "./cost";
import { fail, ok, type RuleContext, type RuleResult } from "../../rule";
import { descriptorRule, permanentFilterFromDescriptor } from "./targetFilter";

export type UnlessPaymentIR =
    /** CR 118.1 — "pay {U}": mana. */
    | { readonly kind: "mana"; readonly mana: ManaCost }
    /** CR 701.9a — "discard a card" / "discard a creature card": one card of
     *  the payer's choice from their hand, of the printed card type when one
     *  is printed (CR 205.2a). */
    | {
          readonly kind: "discard-card";
          readonly filter: EffectCardFilter;
          /** The printed object, "a card" / "a creature card" — the prompt
           *  names it. */
          readonly object: string;
      }
    /** CR 701.21a — "sacrifice a Forest": one permanent of the payer's choice. */
    | { readonly kind: "sacrifice"; readonly filter: PermanentFilter }
    /** CR 701.21a — "sacrifice any number of creatures with total power N or
     *  greater": a variable-size set whose summed power meets the threshold. */
    | {
          readonly kind: "sacrifice-total-power";
          readonly filter: PermanentFilter;
          readonly minTotalPower: number;
      }
    /** CR 400.7 — "return a land you control to its owner's hand". */
    | {
          readonly kind: "return";
          readonly filter: PermanentFilter;
          /** The printed object, "a non-Lair land you control" — the prompt
           *  names it. */
          readonly object: string;
      }
    /** CR 118.12a — "return a basic land card from your graveyard to your
     *  hand": one card of the payer's choice from their own graveyard. */
    | {
          readonly kind: "return-from-graveyard";
          readonly filter: EffectCardFilter;
          /** The printed object, "a basic land card" — the prompt names it. */
          readonly object: string;
      };

const PAY = /^pay (\{.+\})$/;
const SACRIFICE_TOTAL_POWER =
    /^sacrifice any number of (.+) with total power (\d+) or greater$/;
const SACRIFICE_ONE = /^sacrifice an? (.+)$/;
const RETURN_ONE = /^return (an? (.+)) to its owner's hand$/;
/** CR 205.2a — "discard a creature card" / "a nonland card" / "a basic land
 *  card" / "an instant or sorcery card": the printed class of card. */
const DISCARD_TYPED = /^discard (an? ([^,]+) card)$/;
const RETURN_FROM_GRAVEYARD =
    /^return (an? (?:(basic) (\S+)|(\S+))? ?card) from your graveyard to your hand$/;

/**
 * CR 205.2a — the class of card a discard payment names: one card type, its
 * negation ("nonland"), a type with the Basic supertype (CR 205.4a), or either
 * of two types. A subtype ("a Pirate card") or a quality ("a creature card with
 * flying") is `null`.
 */
function readDiscardedClass(words: string): EffectCardFilter | null {
    const type = CARD_TYPE_ADJECTIVES.get(words);
    if (type !== undefined) return { type };
    if (words === "basic land") return { type: "Land", supertype: "Basic" };
    const excludeType = words.startsWith("non")
        ? CARD_TYPE_ADJECTIVES.get(words.slice("non".length))
        : undefined;
    if (excludeType !== undefined) return { excludeType };
    const either = words
        .split(" or ")
        .map((word) => CARD_TYPE_ADJECTIVES.get(word));
    const [first, second] = either;
    return either.length === 2 && first !== undefined && second !== undefined
        ? { type: [first, second] }
        : null;
}

/** Descriptor text → the cost filter, refusing a plural/singular mismatch. */
function filterOf(
    text: string,
    plural: boolean,
    ctx: RuleContext
): RuleResult<PermanentFilter> {
    const descriptor = descriptorRule.run(text, ctx);
    if (!descriptor.ok) return descriptor;
    if ((descriptor.value.plural === true) !== plural)
        return fail(`"${text}" disagrees in number`, text);
    return permanentFilterFromDescriptor(descriptor.value);
}

/**
 * The words after "unless you ", read whole. The span is lowercase-initial, as
 * it sits mid-sentence.
 */
export function readUnlessPayment(
    span: string,
    ctx: RuleContext
): RuleResult<UnlessPaymentIR> {
    const pay = span.match(PAY);
    if (pay !== null) {
        const mana = readManaCost(pay[1]!);
        if (!mana.ok) return fail(mana.reason, mana.fragment);
        // CR 107.3 — a trigger announces no {X}, so a variable symbol would be
        // paid as nothing: only a fixed cost is read.
        if (Object.values(mana.cost).some((count) => typeof count !== "number"))
            return fail("a variable cost is not announced here", span);
        return ok({ kind: "mana" as const, mana: mana.cost });
    }
    if (span === "discard a card")
        return ok({
            kind: "discard-card" as const,
            filter: {},
            object: "a card",
        });
    const typed = span.match(DISCARD_TYPED);
    if (typed !== null) {
        const filter = readDiscardedClass(typed[2]!);
        if (filter === null)
            return fail(`"${typed[2]}" is not a class of card types`, span);
        // The article agrees with the type word ("an artifact card").
        if (typed[1]!.startsWith("an ") !== /^[aeiou]/.test(typed[2]!))
            return fail(`"${typed[1]}" — the article disagrees`, span);
        return ok({
            kind: "discard-card" as const,
            filter,
            object: typed[1]!,
        });
    }

    const threshold = span.match(SACRIFICE_TOTAL_POWER);
    if (threshold !== null) {
        const filter = filterOf(threshold[1]!, true, ctx);
        if (!filter.ok) return filter;
        // The threshold is a sum of POWER (CR 208.3): only creatures have one,
        // and a threshold of 0 is paid by sacrificing nothing.
        if (
            JSON.stringify(filter.value) !== '{"types":["Creature"]}' ||
            Number(threshold[2]) < 1
        )
            return fail("a total-power threshold is read over creatures", span);
        return ok({
            kind: "sacrifice-total-power" as const,
            filter: filter.value,
            minTotalPower: Number(threshold[2]),
        });
    }

    const sacrifice = span.match(SACRIFICE_ONE);
    if (sacrifice !== null) {
        const filter = filterOf(sacrifice[1]!, false, ctx);
        if (!filter.ok) return filter;
        return ok({ kind: "sacrifice" as const, filter: filter.value });
    }

    const fromGraveyard = span.match(RETURN_FROM_GRAVEYARD);
    if (fromGraveyard !== null) {
        // "a [basic] [<type>] card": a card-type adjective and the Basic
        // supertype (CR 205.4a) are the only qualifiers read; anything else
        // fails the type lookup and is refused.
        // "basic" always qualifies a card type ("a basic land card"), never
        // stands alone.
        const [, object, basic, basicType, plainType] = fromGraveyard;
        const typeWord = basicType ?? plainType;
        const filter: EffectCardFilter = {};
        if (typeWord !== undefined) {
            const type = CARD_TYPE_ADJECTIVES.get(typeWord);
            if (type === undefined)
                return fail(`"${typeWord}" is not a card type`, span);
            filter.type = type;
        }
        if (basic !== undefined) filter.supertype = "Basic";
        return ok({
            kind: "return-from-graveyard" as const,
            filter,
            object: object!,
        });
    }

    const back = span.match(RETURN_ONE);
    if (back !== null) {
        // The payer returns a permanent THEY control; the cost leg's pool is
        // the payer's own battlefield, so "you control" is the leg itself and
        // is checked, then dropped from the filter.
        const descriptor = descriptorRule.run(back[2]!, ctx);
        if (!descriptor.ok) return descriptor;
        const { controller, ...rest } = descriptor.value;
        if (controller !== "you")
            return fail("a return cost returns permanents you control", span);
        if (rest.plural === true)
            return fail(`"${back[2]}" disagrees in number`, span);
        const filter = permanentFilterFromDescriptor(rest);
        if (!filter.ok) return filter;
        return ok({
            kind: "return" as const,
            filter: filter.value,
            object: back[1]!,
        });
    }

    return fail(`"${span}" is not an unless-payment this grammar reads`, span);
}

/** Payment IR → the `mayPay` Op's cost (ADR 0079). */
export function lowerUnlessPayment(payment: UnlessPaymentIR): MayPayCost {
    switch (payment.kind) {
        case "mana":
            return payment.mana;
        case "discard-card":
            return {
                hand: {
                    action: "discard",
                    requirements: [{ filter: payment.filter, count: 1 }],
                },
            };
        case "sacrifice":
            return {
                permanent: {
                    action: "sacrifice",
                    filter: payment.filter,
                    count: 1,
                },
            };
        case "sacrifice-total-power":
            return {
                permanent: {
                    action: "sacrifice",
                    filter: payment.filter,
                    count: { minTotalPower: payment.minTotalPower },
                },
            };
        case "return":
            return {
                permanent: {
                    action: "return",
                    filter: payment.filter,
                    count: 1,
                },
            };
        case "return-from-graveyard":
            return {
                graveyard: {
                    action: "return",
                    filter: payment.filter,
                    count: 1,
                },
            };
    }
}

/** The prompt the payer reads: the payment, then the loss it avoids. */
export function unlessPaymentPrompt(
    payment: UnlessPaymentIR,
    selfName: string
): string {
    const ask = ((): string => {
        switch (payment.kind) {
            case "mana":
                return "Pay the cost";
            case "discard-card":
                return `Discard ${payment.object}`;
            case "sacrifice":
                return "Sacrifice a permanent";
            case "sacrifice-total-power":
                return `Sacrifice creatures with total power ${payment.minTotalPower} or greater`;
            case "return":
                return `Return ${payment.object} to its owner's hand`;
            case "return-from-graveyard":
                return `Return ${payment.object} from your graveyard to your hand`;
        }
    })();
    return `${ask}, or sacrifice ${selfName}?`;
}
