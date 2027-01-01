/**
 * Shared sub-grammar: COUNTED AMOUNT — a one-shot effect whose magnitude is
 * the size of a set (CR 107.3, CR 608.2h).
 *
 * English prints one instruction three ways, whatever the verb:
 *
 *  - `<effect of N> for each <set>` — "draw a card for each Shrine you control"
 *  - `<effect of X>, where X is [twice ]the number of <set>`
 *  - `<effect> equal to [twice ]the number of <set>` — "draw cards equal to
 *    …", "create a number of … tokens equal to …"; the same spellings also
 *    name "the sacrificed <noun>'s power, toughness or mana value"
 *
 * The third is the second with X unprinted, so {@link equalToAsX} spells it
 * back. What is left is a HEAD, an ordinary sentence with a printed magnitude
 * that the verb's own reader reads, and a SET, which `quantity.ts` reads once.
 * {@link mapMagnitude} is the one list of the verbs whose magnitude a count may
 * replace: a verb joins by a row there and a lowering that resolves the set,
 * never by a pattern of its own.
 */

import type { AmountIR, EffectSentenceIR } from "./effectClause";

/**
 * "<head> for each <set>[ <duration>]". The LAST "for each" is the multiplier;
 * a quote after it would put it inside an ability the sentence grants.
 */
const FOR_EACH = /^(.+) (for each [^"]+?)( until end of turn)?$/;

/** The head and the "for each …" phrase of a multiplied sentence, else null.
 *  A duration printed after the set is the head's (CR 611.2a). */
export function splitForEach(
    span: string
): { readonly head: string; readonly set: string } | null {
    const m = span.match(FOR_EACH);
    return m === null ? null : { head: `${m[1]}${m[3] ?? ""}`, set: m[2]! };
}

/** What "equal to" may name: a set's size, or a characteristic of the one
 *  permanent a cost sacrificed (CR 608.2h), which the X reader reads back. */
const COUNT = String.raw`((?:twice )?the number of [^"]+|the sacrificed [a-z]+(?:'|’)s (?:power|toughness|mana value))`;

/** The "equal to" spellings, each with its X form (CR 107.3). */
const EQUAL_TO: readonly (readonly [RegExp, string])[] = [
    [
        new RegExp(`^(.*)\\b([Dd]raws?|[Mm]ills?) cards equal to ${COUNT}$`),
        "$1$2 X cards",
    ],
    [
        new RegExp(
            `^(.*)\\b([Cc]reate|[Pp]ut) a number of (.+) equal to ${COUNT}$`
        ),
        "$1$2 X $3",
    ],
    [
        new RegExp(`^(.+) (gains?|loses?) life equal to ${COUNT}$`),
        "$1 $2 X life",
    ],
    [
        new RegExp(`^(.+) (deals?) damage to (.+?) equal to ${COUNT}$`),
        "$1 $2 X damage to $3",
    ],
];

/** "<self> deals damage equal to the number of <set> to <recipient>". */
const DAMAGE_COUNT_FIRST = new RegExp(
    `^(.+?) (deals?) damage equal to ${COUNT} to (.+)$`
);

/**
 * An "equal to the number of …" sentence as the X sentence it abbreviates:
 * the head printing X, and the count that defines it. `null` when the sentence
 * is not that shape.
 */
export function equalToAsX(
    span: string
): { readonly head: string; readonly count: string } | null {
    for (const [pattern, head] of EQUAL_TO) {
        const m = span.match(pattern);
        if (m !== null)
            return {
                head: span.replace(pattern, head),
                count: m[m.length - 1]!,
            };
    }
    const m = span.match(DAMAGE_COUNT_FIRST);
    return m === null
        ? null
        : { head: `${m[1]} ${m[2]} X damage to ${m[4]}`, count: m[3]! };
}

/**
 * The sentence with its magnitude replaced by `f`'s answer, or `null` when the
 * sentence carries none a count may stand for, or `f` refuses the printed one.
 *
 * A facet that reads the magnitude a second way (a draw "unless" someone pays,
 * an additional draw) is not scaled by a set, so it answers `null` too.
 */
export function mapMagnitude(
    sentence: EffectSentenceIR,
    f: (printed: AmountIR) => AmountIR | null
): EffectSentenceIR | null {
    switch (sentence.kind) {
        case "draw": {
            if (
                sentence.unlessPays !== undefined ||
                sentence.additional === true
            )
                return null;
            const count = f(sentence.count);
            return count === null ? null : { ...sentence, count };
        }
        case "life":
        case "deal-damage": {
            const amount = f(sentence.amount);
            return amount === null ? null : { ...sentence, amount };
        }
        case "counters":
        case "scry": {
            const count = f(sentence.count);
            return count === null ? null : { ...sentence, count };
        }
        case "mill": {
            const count = f(sentence.count);
            return count === null ? null : { ...sentence, count };
        }
        case "add-mana": {
            if (sentence.anyOneColor === undefined) return null;
            const anyOneColor = f(sentence.anyOneColor);
            return anyOneColor === null ? null : { ...sentence, anyOneColor };
        }
        case "create-token": {
            // CR 111.1 — how many tokens, never their size.
            if (!("count" in sentence)) return null;
            const printed: AmountIR | null =
                sentence.count.kind === "fixed"
                    ? sentence.count
                    : sentence.count.kind === "announced-x"
                      ? { kind: "x" }
                      : null;
            const amount = printed === null ? null : f(printed);
            return amount === null
                ? null
                : {
                      ...sentence,
                      count: { kind: "counted" as const, amount },
                  };
        }
        default:
            return null;
    }
}
