/**
 * Shared sub-grammar: the TOP CARD of the controller's library as an object
 * the next sentences read.
 *
 * "[You may] reveal / look at the top card of your library." opens a run; the
 * sentences behind it say what is asked of that one card (its type, a shared
 * creature type, its mana value) and what follows. The card stays on top
 * unless a sentence moves it (CR 701.20b — a revealed card does not leave its
 * zone).
 *
 * The run is read in two steps, so every slot that hands its sentences to
 * `assembleSentences` reads it the same way:
 *
 *  1. `readTopCardSentence` reads ONE sentence into a step;
 *  2. `foldTopCardRuns` folds a window and the steps behind it into one
 *     `topCard` frame, before any other sentence is assembled.
 *
 * What a look showed stays the controller's own (CR 701.20e); only a reveal
 * makes it public (CR 701.20a), and only a revealed card answers "is revealed
 * this way".
 *
 * Fail-closed: a window nothing reads, a step no window opened, and an effect
 * whose "it" could name the card are all refused. The one phrase an effect may
 * read off the card is "that card's mana value".
 */

import { fail, ok, type RuleResult } from "../../rule";
import { PERMANENT_TYPES, type EffectCardFilter } from "../../../cards/types";
import type { EffectSentenceIR, SentenceIR } from "./effectClause";
import { isSelfPhrase } from "./cost";
import {
    descriptorRule,
    librarySearchFilterFromDescriptor,
} from "./targetFilter";

/** Where a sentence puts the card. */
export type TopCardDestinationIR =
    | "hand"
    | "battlefield"
    | "graveyard"
    | "library-bottom";

export interface TopCardMoveIR {
    readonly to: TopCardDestinationIR;
    /** CR 110.5b — "onto the battlefield tapped". */
    readonly tapped: boolean;
    /** "you may put it …". */
    readonly optional: boolean;
}

/** What is asked of the card. */
export type TopCardConditionIR =
    /** CR 205 — "a land card", "an instant or sorcery card". */
    | {
          readonly kind: "matches";
          readonly filter: EffectCardFilter;
          /** The phrase as printed, for the prompts that quote it. */
          readonly card: string;
      }
    /** CR 205.3m — "it shares a creature type with this creature". */
    | { readonly kind: "shares-creature-type" }
    /** CR 202.3 — the triggering spell "has the same mana value". */
    | { readonly kind: "same-mana-value-as-spell" };

/** "[You may] reveal / look at the top card of your library." */
export interface TopCardWindowIR {
    readonly act: "reveal" | "look";
    readonly optional: boolean;
}

/** One sentence behind the window. */
export type TopCardStepIR =
    /** "If it's a <type> card, [you may] put it <where>." */
    | {
          readonly step: "if-put";
          readonly condition: TopCardConditionIR;
          readonly move: TopCardMoveIR;
          readonly shown: boolean;
      }
    /** "If it's a <type> card, you may reveal it and put it into your hand." */
    | {
          readonly step: "if-reveal-to-hand";
          readonly condition: TopCardConditionIR;
      }
    /** "You may reveal that card." / "If it shares …, you may reveal it." */
    | {
          readonly step: "offer-reveal";
          readonly condition: TopCardConditionIR | null;
      }
    /** "If it's a <type> card, <effect>." / "If a <type> card is revealed this
     *  way, <effect>." (`shown`). */
    | {
          readonly step: "if-effect";
          readonly condition: TopCardConditionIR;
          readonly effect: EffectSentenceIR;
          readonly shown: boolean;
      }
    /** "If you do, <effect> if it has the same mana value as the revealed
     *  card." */
    | {
          readonly step: "if-you-do-when";
          readonly condition: TopCardConditionIR;
          readonly effect: EffectSentenceIR;
      }
    /** "Otherwise, [you may] put it <where>." (`unless: null`), or "If you
     *  don't put the card <there>, [you may] put it <where>." */
    | {
          readonly step: "else-put";
          readonly unless: "hand" | "battlefield" | null;
          readonly move: TopCardMoveIR;
      };

/** The run as one instruction. */
export type TopCardIR = {
    readonly window: TopCardWindowIR;
} & (
    | {
          /** A move of the card if it matches, and one if it did not move. */
          readonly then: "put";
          readonly condition: TopCardConditionIR;
          readonly move: TopCardMoveIR;
          /** The card is revealed on its way ("reveal it and put it …"). */
          readonly reveals: boolean;
          readonly fallback?: TopCardMoveIR;
      }
    | {
          /** An effect that happens if the card, once revealed, matches. */
          readonly then: "effect";
          /** The reveal offered of a card only looked at, and to which cards. */
          readonly offer?: { readonly condition: TopCardConditionIR | null };
          /** `null` — whatever the card is ("If you do, …"). */
          readonly condition: TopCardConditionIR | null;
          readonly effect: EffectSentenceIR;
      }
);

const WINDOW = /^(You may )?(reveal|look at) the top card of your library$/i;
const DESTINATION =
    "(into your hand|onto the battlefield(?: tapped)?|into your graveyard|on the bottom of your library)";
const IF_IT_IS = /^If (?:it's|that card is) (an? .+? card), (.+)$/;
const IF_SHOWN = /^If (an? .+? card) is revealed this way, (.+)$/;
const PUT = new RegExp(`^(you may )?put (?:it|that card) ${DESTINATION}$`);
const REVEAL_TO_HAND =
    /^you may reveal (?:it|that card) and put it into your hand$/;
const OFFER_REVEAL = "You may reveal that card";
const SHARES_TYPE =
    /^If it shares a creature type with (.+), you may reveal it$/;
const ELSE_PUT = new RegExp(
    `^Otherwise, (you may )?put (?:it|that card) ${DESTINATION}$`
);
const UNLESS_PUT = new RegExp(
    `^If you don't put (?:the card|it) (onto the battlefield|into your hand), (you may )?put it ${DESTINATION}$`
);
/** CR 202.3 — Counterbalance's comparison: "it" is the triggering spell. */
const IF_YOU_DO_SAME_VALUE =
    /^If you do, (counter that spell) if it has the same mana value as the revealed card$/;

/** CR 202.3 — the one phrase an effect behind the window reads off the card. */
const ITS_VALUE = "that card's mana value";
/** Words that may name the card, or an object the effect handled: which one is
 *  not decided here, so the effect is refused. */
const POINTS_BACK =
    /\b(?:it|its|he|she|they|them|their|that card|that creature|that permanent|the card|the revealed card|this way)\b/i;

const capital = (span: string) => span[0]!.toUpperCase() + span.slice(1);

function destination(printed: string, optional: boolean): TopCardMoveIR {
    const tapped = printed.endsWith(" tapped");
    const to = printed.startsWith("into your hand")
        ? "hand"
        : printed.startsWith("onto the battlefield")
          ? "battlefield"
          : printed === "into your graveyard"
            ? "graveyard"
            : "library-bottom";
    return { to, tapped, optional };
}

/** "a land card" → what the card must be (CR 205.2a, CR 205.3, CR 205.4a). */
function readCondition(
    card: string,
    ctx: unknown
): RuleResult<TopCardConditionIR> {
    // CR 110.4a — "permanent card": any of the types a permanent can have.
    if (card === "a permanent card")
        return ok({
            kind: "matches",
            filter: { type: [...PERMANENT_TYPES] },
            card,
        });
    const descriptor = descriptorRule.run(card.replace(/^an? /, ""), ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail(`"${card}" is not one card`, card);
    // CR 205.2a — "an artifact creature card" is both, and a filter reads its
    // list as either: several types or subtypes are read off an or-list alone.
    const { types = [], subtypes = [] } = descriptor.value;
    const alternatives = card.split(/, or |, | or /).length;
    if (Math.max(types.length, subtypes.length) > 1)
        if (types.length + subtypes.length !== alternatives)
            return fail(
                `"${card}" stacks types a filter reads as either`,
                card
            );
    const filter = librarySearchFilterFromDescriptor(descriptor.value);
    if (!filter.ok) return filter;
    if (Object.keys(filter.value).length === 0)
        return fail(`"${card}" asks nothing of the card`, card);
    if (typeof filter.value.manaValueAtMost === "object")
        return fail(`"${card}" bounds the card by X`, card);
    return ok({ kind: "matches", filter: filter.value, card });
}

/** True when nothing in an effect's words but its value can name the card. */
export function namesOnlyItsValue(text: string): boolean {
    return !POINTS_BACK.test(
        text
            .split(ITS_VALUE)
            .join("")
            .replace(/"[^"]*"/g, "")
    );
}

/** True when some amount of the sentence is "that card's mana value". */
export function readsItsValue(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const amount = node as { kind?: unknown; noun?: unknown };
    if (amount.kind === "acted-on-characteristic" && amount.noun === "card")
        return true;
    return Object.values(node).some(readsItsValue);
}

/** True when the sentence, at either casing, carries its own "You may". */
export function printsTopCardOffer(span: string): boolean {
    return WINDOW.test(span) || capital(span) === OFFER_REVEAL;
}

/**
 * One sentence of the run, `null` for a sentence that prints none of its
 * shapes. `readEffect` is the site-free sentence grammar.
 */
export function readTopCardSentence(
    span: string,
    ctx: unknown,
    readEffect: (sentence: string) => RuleResult<SentenceIR>
): RuleResult<SentenceIR> | null {
    const step = (value: TopCardStepIR): RuleResult<SentenceIR> =>
        ok({ role: "top-card-step" as const, step: value });
    const window = span.match(WINDOW);
    if (window !== null)
        return ok({
            role: "top-card-window" as const,
            window: {
                act:
                    window[2]!.toLowerCase() === "reveal"
                        ? ("reveal" as const)
                        : ("look" as const),
                optional: window[1] !== undefined,
            },
        });
    if (span === OFFER_REVEAL)
        return step({ step: "offer-reveal", condition: null });
    const shares = span.match(SHARES_TYPE);
    if (shares !== null)
        return isSelfPhrase(shares[1]!)
            ? step({
                  step: "offer-reveal",
                  condition: { kind: "shares-creature-type" },
              })
            : fail(`"${shares[1]}" is not the ability's source`, span);
    const otherwise = span.match(ELSE_PUT);
    if (otherwise !== null)
        return step({
            step: "else-put",
            unless: null,
            move: destination(otherwise[2]!, otherwise[1] !== undefined),
        });
    const unless = span.match(UNLESS_PUT);
    if (unless !== null)
        return step({
            step: "else-put",
            unless: unless[1] === "into your hand" ? "hand" : "battlefield",
            move: destination(unless[3]!, unless[2] !== undefined),
        });
    const isCard = span.match(IF_IT_IS);
    const shown = isCard === null ? span.match(IF_SHOWN) : null;
    const branch = isCard ?? shown;
    if (branch === null) return null;
    const condition = readCondition(branch[1]!, ctx);
    if (!condition.ok) return condition;
    const body = branch[2]!;
    const put = body.match(PUT);
    if (put !== null)
        return step({
            step: "if-put",
            condition: condition.value,
            move: destination(put[2]!, put[1] !== undefined),
            shown: shown !== null,
        });
    if (REVEAL_TO_HAND.test(body) && shown === null)
        return step({ step: "if-reveal-to-hand", condition: condition.value });
    if (!namesOnlyItsValue(body))
        return fail(`"${body}" may name the top card by a pronoun`, span);
    const effect = plainEffect(readEffect(capital(body)), span);
    return effect.ok
        ? step({
              step: "if-effect",
              condition: condition.value,
              effect: effect.value,
              shown: shown !== null,
          })
        : effect;
}

/** "If you do, counter that spell if it has the same mana value as the
 *  revealed card": read before the generic "If you do", whose inner sentence
 *  would have to know the card. */
export function readTopCardIfYouDo(
    span: string,
    readEffect: (sentence: string) => RuleResult<SentenceIR>
): RuleResult<SentenceIR> | null {
    const sameValue = span.match(IF_YOU_DO_SAME_VALUE);
    if (sameValue === null) return null;
    const effect = plainEffect(readEffect(capital(sameValue[1]!)), span);
    if (!effect.ok) return effect;
    return ok({
        role: "top-card-step" as const,
        step: {
            step: "if-you-do-when" as const,
            condition: { kind: "same-mana-value-as-spell" as const },
            effect: effect.value,
        },
    });
}

function plainEffect(
    read: RuleResult<SentenceIR>,
    span: string
): RuleResult<EffectSentenceIR> {
    if (!read.ok) return read;
    return read.value.role === "effect"
        ? ok(read.value.effect)
        : fail(`the top card gates an effect, not a ${read.value.role}`, span);
}

/**
 * Fold every window and the steps behind it into one `topCard` frame; the
 * other sentences pass through untouched, and a step with no window is a
 * reason to refuse the line.
 */
export function foldTopCardRuns(
    sentences: readonly SentenceIR[]
): readonly SentenceIR[] | string {
    const out: SentenceIR[] = [];
    for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i]!;
        if (sentence.role === "top-card-step")
            return "a sentence about the top card follows no look at it or reveal of it";
        let window: TopCardWindowIR;
        if (sentence.role === "top-card-window") window = sentence.window;
        else if (
            sentence.role === "then-chain" &&
            sentence.topCard !== undefined
        ) {
            const { topCard, ...chain } = sentence;
            out.push(chain);
            window = topCard;
        } else {
            out.push(sentence);
            continue;
        }
        const run = foldRun(window, sentences.slice(i + 1));
        if (typeof run === "string") return run;
        i += run.taken;
        out.push({
            role: "effect",
            effect: { frames: [{ frame: "topCard", ...run.value }] },
        });
    }
    return out;
}

function foldRun(
    window: TopCardWindowIR,
    behind: readonly SentenceIR[]
): { readonly value: TopCardIR; readonly taken: number } | string {
    const first = behind[0];
    const second = behind[1];
    // CR 608.2c — "If you do, <effect>": the reveal was the thing done.
    if (first?.role === "if-you-do")
        return window.act === "reveal" &&
            window.optional &&
            namesOnlyItsValue(first.text)
            ? {
                  value: {
                      window,
                      then: "effect",
                      condition: null,
                      effect: first.effect,
                  },
                  taken: 1,
              }
            : '"If you do" follows no optional reveal of the top card it reads';
    // CR 608.2c — a plain effect behind a mandatory reveal, when it reads the
    // card; one that does not leaves the reveal read by nothing.
    if (first?.role === "effect")
        return window.act === "reveal" &&
            !window.optional &&
            readsItsValue(first.effect)
            ? {
                  value: {
                      window,
                      then: "effect",
                      condition: null,
                      effect: first.effect,
                  },
                  taken: 1,
              }
            : "a look at or a reveal of the top card is read by no sentence behind it";
    if (first?.role !== "top-card-step")
        return "a look at or a reveal of the top card is not followed by what happens to it";
    const { step } = first;
    switch (step.step) {
        case "if-you-do-when":
            return window.act === "reveal" && window.optional
                ? {
                      value: {
                          window,
                          then: "effect",
                          condition: step.condition,
                          effect: step.effect,
                      },
                      taken: 1,
                  }
                : '"the revealed card" follows no optional reveal';
        case "if-effect":
            return window.act === "reveal" && step.shown === window.optional
                ? {
                      value: {
                          window,
                          then: "effect",
                          condition: step.condition,
                          effect: step.effect,
                      },
                      taken: 1,
                  }
                : "an effect asks the type of a card nothing revealed";
        case "offer-reveal":
            return foldOffer(window, step.condition, second);
        case "if-put":
        case "if-reveal-to-hand":
            return foldPut(window, step, second);
        case "else-put":
            return '"Otherwise" follows no route of the top card';
    }
}

/** "Look …. You may reveal that card. If a <type> card is revealed this way,
 *  <effect>." and Kinship's "…, you may reveal it. If you do, <effect>." */
function foldOffer(
    window: TopCardWindowIR,
    offered: TopCardConditionIR | null,
    next: SentenceIR | undefined
): { readonly value: TopCardIR; readonly taken: number } | string {
    if (window.act !== "look")
        return "a revealed top card is offered to be revealed again";
    const offer = { condition: offered };
    if (offered !== null)
        return next?.role === "if-you-do" && namesOnlyItsValue(next.text)
            ? {
                  value: {
                      window,
                      then: "effect",
                      offer,
                      condition: null,
                      effect: next.effect,
                  },
                  taken: 2,
              }
            : 'the offer to reveal the top card is not followed by "If you do, …"';
    return next?.role === "top-card-step" &&
        next.step.step === "if-effect" &&
        next.step.shown
        ? {
              value: {
                  window,
                  then: "effect",
                  offer,
                  condition: next.step.condition,
                  effect: next.step.effect,
              },
              taken: 2,
          }
        : 'the offer to reveal the top card is not followed by "If a <type> card is revealed this way, …"';
}

/** A route of the card, with the route it takes otherwise. */
function foldPut(
    window: TopCardWindowIR,
    step: Extract<TopCardStepIR, { step: "if-put" | "if-reveal-to-hand" }>,
    next: SentenceIR | undefined
): { readonly value: TopCardIR; readonly taken: number } | string {
    const reveals = step.step === "if-reveal-to-hand";
    const move: TopCardMoveIR = reveals
        ? { to: "hand", tapped: false, optional: true }
        : step.move;
    if (window.act === "look") {
        if (window.optional || !move.optional)
            return "a card only looked at is put somewhere by an offer alone";
        if (!reveals && move.to !== "battlefield")
            return "an unrevealed top card is offered to the battlefield alone";
    } else if (
        move.optional ||
        step.step !== "if-put" ||
        step.shown !== window.optional
    )
        return "a revealed top card is put where the sentence says";
    const base = {
        window,
        then: "put" as const,
        condition: step.condition,
        move,
        reveals,
    };
    const unless =
        next?.role === "revealed-pick-unless-put"
            ? {
                  unless: "battlefield" as const,
                  move: { to: "hand", tapped: false, optional: false } as const,
              }
            : next?.role === "top-card-step" && next.step.step === "else-put"
              ? next.step
              : null;
    if (unless === null) return { value: base, taken: 1 };
    // CR 608.2c — "If you don't put the card <there>" names the offer's own
    // destination, and only an offer can be declined.
    if (unless.unless !== null && (!move.optional || unless.unless !== move.to))
        return '"If you don\'t put the card …" names another move than the one offered';
    if (unless.move.to === move.to || unless.move.tapped)
        return "the top card's two routes are one";
    // CR 608.2c — behind a declinable reveal, "otherwise" also covers a card
    // nobody saw.
    if (window.optional)
        return '"Otherwise" behind an optional reveal is not read';
    return { value: { ...base, fallback: unless.move }, taken: 2 };
}
