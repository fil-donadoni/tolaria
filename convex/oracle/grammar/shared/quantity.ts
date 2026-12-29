/**
 * Shared sub-grammar: QUANTITY — "a", "two", "X", "for each Goblin you
 * control" (CR 107.1, CR 107.3).
 *
 * ── Why a count is its own sub-grammar ─────────────────────────────────────
 *
 * "For each" collapsed to a constant is one of the competitor's named misparse
 * shapes: the card still does something, and what it does is wrong by a factor
 * of the board. A quantity is therefore a computed expression in the IR or the
 * card does not compile — there is no branch here that turns an unrecognised
 * count phrase into 1.
 *
 * The same three phrases appear at every effect site there is ("Draw two
 * cards", "deals 3 damage", "You gain 2 life", "Sacrifice two creatures",
 * "Remove two carrion counters"), which is why this parses a bare count phrase
 * rather than one site's wrapper. `forEachRule` is the multiplier SUFFIX as its
 * own span, because English puts the noun between the two ("draw a card for
 * each Forest you control") and a rule that tried to span both would have to
 * know the noun.
 */

import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { SELF_MARKER } from "../../normalize";
import type { PlayerRefIR } from "./playerRef";
import { isInvariantPluralSubject } from "./subtypes";
import {
    countedDescriptorRule,
    descriptorRule,
    isSelfPhrase,
    TYPE_NOUNS,
    type DescriptorIR,
} from "./targetFilter";

export const QUANTITY = "quantity";

export type QuantityIR =
    /** A printed cardinal — "a", "one", "two", "3". */
    | { readonly kind: "fixed"; readonly value: number }
    /** CR 107.3 — the announced value of {X}. */
    | { readonly kind: "x" }
    /** CR 107.1 — "for each <descriptor>", a count of matching objects. */
    | { readonly kind: "for-each"; readonly per: DescriptorIR };

/**
 * CR 107.1 — number words Magic prints. Bounded on purpose: Oracle text spells
 * out small numbers and digits everything else, so a word past "twenty" is a
 * phrase we have misread rather than a number we forgot.
 */
const NUMBER_WORDS: ReadonlyMap<string, number> = new Map([
    ["a", 1],
    ["an", 1],
    ["one", 1],
    ["two", 2],
    ["three", 3],
    ["four", 4],
    ["five", 5],
    ["six", 6],
    ["seven", 7],
    ["eight", 8],
    ["nine", 9],
    ["ten", 10],
    ["eleven", 11],
    ["twelve", 12],
    ["thirteen", 13],
    ["fourteen", 14],
    ["fifteen", 15],
    ["sixteen", 16],
    ["seventeen", 17],
    ["eighteen", 18],
    ["nineteen", 19],
    ["twenty", 20],
]);

/** Exposed so a caller that has already split the phrase can reuse the table. */
export function readNumberWord(word: string): number | null {
    const spelled = NUMBER_WORDS.get(word.toLowerCase());
    if (spelled !== undefined) return spelled;
    // A printed digit run. Bounded so a stray year or id cannot become a count.
    return /^\d{1,3}$/.test(word) ? Number(word) : null;
}

/** `"for each <descriptor>"` — the multiplier suffix (CR 107.1). */
export const forEachRule: Rule<QuantityIR> = rule("for-each", (span, ctx) => {
    if (!span.startsWith("for each "))
        return fail('not a "for each" phrase', span);
    const descriptor = countedDescriptorRule.run(
        span.slice("for each ".length),
        ctx
    );
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail('"for each" counts a singular descriptor', span);
    return ok({ kind: "for-each" as const, per: descriptor.value });
});

/**
 * A whole count phrase: a cardinal, `X`, or a "for each" clause.
 *
 * Note there is no "any number of" and no "up to" here — both change the
 * ARITY of the effect (a player choice), not only its magnitude, and folding
 * them into a count would hide the choice.
 */
export const quantityRule: Rule<QuantityIR> = subGrammar(
    QUANTITY,
    rule(QUANTITY, (span, ctx) => {
        if (span === "X") return ok({ kind: "x" as const });
        const number = readNumberWord(span);
        if (number !== null)
            return ok({ kind: "fixed" as const, value: number });
        if (span.startsWith("for each ")) return forEachRule.run(span, ctx);
        return fail("not a quantity this grammar knows", span);
    })
);

/**
 * CR 702.179f — "your speed": the speed of the player the effect names "you",
 * 0 for a player with no speed. A player's number rather than a count of
 * objects, so it is no `CountedSetIR`; the effect site reads it as an amount.
 */
export const YOUR_SPEED = "your speed";

/**
 * CR 700.4 — the noun behind "for each creature that died under your control
 * this turn": a death the controller controlled, tokens included. A player's
 * per-turn tally rather than a set of objects still on the battlefield, so no
 * `CountedSetIR`; the effect site reads it as an amount.
 */
export const CREATURE_DIED_UNDER_YOUR_CONTROL_THIS_TURN =
    "creature that died under your control this turn";

/**
 * The SET an effect site counts (CR 608.2h) — the noun phrase behind "for each
 * …" and "the number of …", read by ONE reader ({@link readCountedNoun}) for
 * every verb that takes an amount. The lowering decides which clauses of a
 * descriptor the engine's `count` can express.
 */
export type CountedSetIR =
    | {
          readonly kind: "permanents";
          readonly descriptor: DescriptorIR;
          /**
           * CR 109.2 — "the number of Goblins on the battlefield": no
           * controller clause, so the set is every player's permanents.
           */
          readonly wholeBoard?: true;
      }
    | { readonly kind: "cards-in-hand"; readonly player: CountedPlayerIR }
    /**
     * CR 201.2 + CR 404.1 — "the number of cards named {self} in all
     * graveyards" / "in your graveyard": the cards bearing the name of the
     * card that prints the phrase.
     */
    | { readonly kind: "named-self-in-all-graveyards" }
    | { readonly kind: "named-self-in-your-graveyard" }
    /** CR 404.1 — "creature cards in all graveyards", "cards in their
     *  graveyard": a graveyard scope a descriptor has no clause for. */
    | {
          readonly kind: "graveyard-cards";
          readonly descriptor: DescriptorIR;
          readonly owner: "all" | "they";
      }
    /**
     * CR 115.1 — "the number of Islands target opponent controls":
     * the permanents of an opponent the ability TARGETS, announced as it is
     * put on the stack and counted as it resolves. Its noun phrase is
     * `permanents`, not `descriptor`, so no consumer of the controller's own
     * set can read it by accident: each one must name this kind to count it.
     */
    | {
          readonly kind: "target-opponent-permanents";
          readonly permanents: DescriptorIR;
      }
    /** CR 608.2c — "the number of creatures they control": the permanents of
     *  the player the sentence is about. */
    | {
          readonly kind: "their-permanents";
          readonly permanents: DescriptorIR;
      }
    /** CR 122.1 — "charge counters on this artifact" / "on it". */
    | {
          readonly kind: "source-counters";
          readonly counter: string;
          /** The object is the pronoun "it"; the lowering confirms it is
           *  the source (CR 608.2h). */
          readonly pronoun?: true;
      };

/** Whose hand is counted: a printed player, or "their", the player the
 *  sentence is about. */
export type CountedPlayerIR = PlayerRefIR | { readonly kind: "they" };

const ON_THE_BATTLEFIELD = " on the battlefield";
/** CR 102.2 — every opponent's permanents. */
const YOUR_OPPONENTS_CONTROL = " your opponents control";
const THEY_CONTROL = " they control";
/** CR 115.1 — the controller clause naming a targeted opponent. */
const TARGET_OPPONENT_CONTROLS = " target opponent controls";
/** CR 402.3 — the hands a count is printed over; a hand's SIZE is public. */
const CARDS_IN_HAND = /^cards? in (your|their|target opponent's) hand$/;
/** CR 201.2 + CR 404.1 — a name count over the graveyards. */
const NAMED_SELF_IN_GRAVEYARD = new RegExp(
    `^cards? named ${SELF_MARKER.replace(/[{}]/g, "\\$&")} in (your graveyard|all graveyards|each graveyard)$`
);
const GRAVEYARD_SCOPE = / in (all graveyards|each graveyard|their graveyard)$/;
/** CR 122.1 — the tally of ONE printed counter kind on one object. */
const COUNTERS_ON = /^(\S+) counters? on (.+)$/;

/** One word naming a card type, in either number. */
const TYPE_WORD = [...TYPE_NOUNS.keys()].map((noun) => `${noun}s?`).join("|");
/**
 * CR 205.2a — "artifacts and enchantments", "artifact and/or creature card":
 * a counted "and" between card TYPES names the union, the set "or" spells, so
 * the descriptor reads it as that.
 */
const TYPE_AND_LIST = new RegExp(
    `\\b(${TYPE_WORD}),? and(?:/or)? (${TYPE_WORD})\\b`,
    "g"
);
/**
 * Two card types side by side are an INTERSECTION ("artifact creature card",
 * CR 205.2a), which a count's type list, an OR, cannot say.
 */
const STACKED_TYPES = new RegExp(
    `\\b(?:${TYPE_WORD}) (?:${TYPE_WORD})\\b`,
    "i"
);

type GrammaticalNumber = "singular" | "plural";

/**
 * The counted noun phrase itself: "Swamp you control", "Goblins on the
 * battlefield", "cards in your hand", "+1/+1 counters on this creature".
 * `number` is the one the wrapper prints ("for each Swamp", "the number of
 * Swamps"); a descriptor that disagrees is a phrase we have misread.
 */
function readCountedNoun(
    noun: string,
    number: GrammaticalNumber,
    ctx: unknown
): RuleResult<CountedSetIR> {
    const hand = noun.match(CARDS_IN_HAND);
    if (hand !== null) {
        if (noun.startsWith("cards ") !== (number === "plural"))
            return fail("the counted noun disagrees in number", noun);
        return ok({
            kind: "cards-in-hand" as const,
            player:
                hand[1] === "your"
                    ? ({ kind: "you" } as const)
                    : hand[1] === "their"
                      ? ({ kind: "they" } as const)
                      : ({ kind: "target", opponent: true } as const),
        });
    }
    const named = noun.match(NAMED_SELF_IN_GRAVEYARD);
    if (named !== null)
        return ok({
            kind:
                named[1] === "your graveyard"
                    ? ("named-self-in-your-graveyard" as const)
                    : ("named-self-in-all-graveyards" as const),
        });
    const counters = noun.match(COUNTERS_ON);
    if (counters !== null) {
        const object = counters[2]!;
        if (object !== "it" && !isSelfPhrase(object))
            return fail(`"${object}" is not the source of the ability`, noun);
        return ok({
            kind: "source-counters" as const,
            counter: counters[1]!,
            ...(object === "it" ? { pronoun: true as const } : {}),
        });
    }
    if (STACKED_TYPES.test(noun))
        return fail(
            "two stacked card types are an intersection no count can say (CR 205.2a)",
            noun
        );
    const phrase = noun.replace(TYPE_AND_LIST, "$1 or $2");
    const read = (
        span: string,
        reader: Rule<DescriptorIR> = countedDescriptorRule
    ): RuleResult<DescriptorIR> => {
        const descriptor = reader.run(span, ctx);
        if (!descriptor.ok) return descriptor;
        if (
            (descriptor.value.plural === true) !== (number === "plural") &&
            !(number === "plural" && isInvariantPluralSubject(descriptor.value))
        )
            return fail(
                number === "plural"
                    ? '"the number of" counts a plural descriptor'
                    : '"for each" counts a singular descriptor',
                span
            );
        return descriptor;
    };
    /** The descriptor in front of a scope this reader peeled off: it carries
     *  no controller or zone clause of its own. */
    const scoped = (
        suffix: string,
        reader?: Rule<DescriptorIR>
    ): RuleResult<DescriptorIR> => {
        const descriptor = read(phrase.slice(0, -suffix.length), reader);
        if (!descriptor.ok) return descriptor;
        return descriptor.value.controller === undefined &&
            descriptor.value.zone === undefined
            ? descriptor
            : fail(
                  `"${suffix.trim()}" beside another controller or zone clause`,
                  noun
              );
    };
    const graveyard = phrase.match(GRAVEYARD_SCOPE);
    if (graveyard !== null) {
        const cards = scoped(graveyard[0]);
        if (!cards.ok) return cards;
        if (cards.value.card !== true)
            return fail("a graveyard holds cards (CR 404.1)", noun);
        return ok({
            kind: "graveyard-cards" as const,
            descriptor: cards.value,
            owner:
                graveyard[1] === "their graveyard"
                    ? ("they" as const)
                    : ("all" as const),
        });
    }
    if (phrase.endsWith(TARGET_OPPONENT_CONTROLS)) {
        const permanents = scoped(TARGET_OPPONENT_CONTROLS, descriptorRule);
        if (!permanents.ok) return permanents;
        return ok({
            kind: "target-opponent-permanents" as const,
            permanents: permanents.value,
        });
    }
    if (phrase.endsWith(THEY_CONTROL)) {
        const permanents = scoped(THEY_CONTROL);
        if (!permanents.ok) return permanents;
        return ok({
            kind: "their-permanents" as const,
            permanents: permanents.value,
        });
    }
    if (phrase.endsWith(YOUR_OPPONENTS_CONTROL)) {
        const permanents = scoped(YOUR_OPPONENTS_CONTROL);
        if (!permanents.ok) return permanents;
        return ok({
            kind: "permanents" as const,
            descriptor: {
                ...permanents.value,
                controller: "opponent" as const,
            },
        });
    }
    // CR 109.2 — "on the battlefield" is the whole-board scope; behind a
    // controller clause it would contradict it, so that stays refused.
    if (phrase.endsWith(ON_THE_BATTLEFIELD)) {
        const permanents = scoped(ON_THE_BATTLEFIELD);
        if (!permanents.ok) return permanents;
        return ok({
            kind: "permanents" as const,
            descriptor: permanents.value,
            wholeBoard: true as const,
        });
    }
    const descriptor = read(phrase);
    if (!descriptor.ok) return descriptor;
    return ok({
        kind: "permanents" as const,
        descriptor: descriptor.value,
        // CR 109.2 + CR 508.1k — "attacking creatures" names a combat role
        // only a permanent has, whoever controls it.
        ...(descriptor.value.controller === undefined &&
        descriptor.value.zone === undefined &&
        descriptor.value.combatRole !== undefined
            ? { wholeBoard: true as const }
            : {}),
    });
}

/** `"for each Swamp you control"`, `"for each card in target opponent's
 *  hand"` (CR 608.2h). */
export const countedSetRule: Rule<CountedSetIR> = subGrammar(
    "counted set",
    rule<CountedSetIR>("counted set", (span, ctx) =>
        span.startsWith("for each ")
            ? readCountedNoun(span.slice("for each ".length), "singular", ctx)
            : fail('not a "for each" phrase', span)
    )
);

/** CR 608.2h — "the number of Mountains you control": the same counted set,
 *  printed as a plural noun phrase. */
export const numberOfSetRule: Rule<CountedSetIR> = subGrammar(
    "number of set",
    rule<CountedSetIR>("number of set", (span, ctx) =>
        span.startsWith("the number of ")
            ? readCountedNoun(
                  span.slice("the number of ".length),
                  "plural",
                  ctx
              )
            : fail('not a "the number of" phrase', span)
    )
);
