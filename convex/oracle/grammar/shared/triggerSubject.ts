/**
 * Shared sub-grammar: TRIGGER SUBJECT — the one object a trigger head's verb
 * is about, read ONCE and offered to every head verb (ADR 0182).
 *
 * "Whenever a land you control enters", "whenever another Zombie you control
 * dies", "whenever a creature an opponent controls becomes tapped": the verb
 * changes, the subject does not. This module reads the subject — an article,
 * a narrowed noun and an optional controller — into a scope and a filter, and
 * nothing else; `triggerSubjectHeads.ts` pairs it with each verb whose engine
 * head can carry it.
 *
 * The phrase, in printed order:
 *
 *   ("a" | "an" | "another") ["nontoken"] [<colour>] <noun> ["token"]
 *       [" you control" | " an opponent controls" | " you don't control"]
 *       [" with power N or greater|less" | " with mana value N or greater|less"
 *        | " with <keyword>"]
 *
 * The noun is a card type (CR 205.2a), "permanent", "token" (CR 111.1), one
 * permanent subtype (CR 205.3), an "or" list of them, or a subtype followed by
 * "creature" ("a Wizard creature"). Every other word refuses the phrase —
 * "legendary", "modified", "equipped", "face-down", "without flying", "of
 * the chosen type" — so a narrowing nobody reads is never dropped (ADR 0105
 * § 2).
 *
 * Two more subject classes sit beside the phrase above, each read whole:
 *
 *  - the HOST — "enchanted creature", "equipped creature", "enchanted land":
 *    the permanent the source is attached to (`readHostSubject`);
 *  - "THIS OR ANOTHER" — "this creature or another Ally you control": the
 *    source and the phrase above, as one subject (`readSelfOrAnotherSubject`);
 *  - "ONE OR MORE" — "one or more Dragons you control": the phrase above on a
 *    plural noun, whose verb fires once per event however many objects
 *    qualify (CR 603.2c, `readOneOrMoreSubject`).
 *
 * Which of these a head can MATCH is not this module's call: each verb names
 * the filter fields its event snapshots (`triggerSubjectHeads.ts`).
 */

import type { CardType, Color } from "../../../cards/types";
import { readSubtypeList } from "./subtypeList";
import {
    CREATURE_SUBTYPES,
    ENCHANTMENT_SUBTYPES,
    isPermanentSubtype,
    singularOfPermanentSubtype,
} from "./subtypes";
import { keywordVocabulary } from "./keywordVocabulary";
import { COLOR_WORDS, isSelfPhrase } from "./targetFilter";

/**
 * CR 109.2 + CR 109.5 — whose permanent the subject is, relative to the
 * ability's source and its controller. The engine's `PermanentScope` names,
 * as `TriggerSubjectScope` in `triggerHead.ts` already uses them.
 */
export type SubjectScope =
    | "any"
    | "yours"
    | "opponents"
    | "another-yours"
    | "any-other";

/** CR 205.2a — the card types a subject noun names. */
export type SubjectCardType = Extract<
    CardType,
    "Creature" | "Land" | "Artifact" | "Enchantment" | "Planeswalker"
>;

/** The narrowings the subject printed — a `PermanentFilter` subset. */
export interface SubjectFilterIR {
    readonly types?: readonly SubjectCardType[];
    readonly subtypes?: readonly string[];
    readonly isToken?: boolean;
    readonly colors?: readonly Color[];
    readonly powerAtLeast?: number;
    readonly powerAtMost?: number;
    readonly manaValueAtLeast?: number;
    readonly manaValueAtMost?: number;
    /** CR 702.1d — "a creature with flying": one keyword ability, by the
     *  name the Mechanics Registry spells it. */
    readonly requireAbility?: string;
}

export type SubjectFilterKey = keyof SubjectFilterIR;

export interface TriggerSubjectIR {
    readonly scope: SubjectScope;
    readonly filter: SubjectFilterIR;
}

const CARD_TYPE_NOUNS: ReadonlyMap<string, SubjectCardType> = new Map([
    ["creature", "Creature"],
    ["land", "Land"],
    ["artifact", "Artifact"],
    ["enchantment", "Enchantment"],
    ["planeswalker", "Planeswalker"],
]);

/** CR 208.1 / CR 202.3 — a bound on power or mana value, last in the phrase. */
const BOUND = /^(.+) with (power|mana value) (\d+) or (greater|less)$/;

/** CR 702.1d — "with <keyword>", last in the phrase. */
const WITH_KEYWORD = /^(.+) with ([a-z ]+)$/;

/** The keyword a trailing "with <name>" names, and the phrase before it. */
function readKeywordNarrowing(
    phrase: string
): { readonly rest: string; readonly keyword: string } | null {
    const m = WITH_KEYWORD.exec(phrase);
    if (m === null) return null;
    const keyword = keywordVocabulary().get(m[2]!);
    return keyword === undefined
        ? null
        : { rest: m[1]!, keyword: keyword.ability };
}

/** CR 109.5 + CR 102.2 — the controller words, in the order they are tried. */
const SINGULAR_CONTROLLERS: readonly [string, "you" | "opponent"][] = [
    [" you control", "you"],
    [" an opponent controls", "opponent"],
    // CR 102.2 — the engine is two-player (ADR 0010): every permanent you
    // don't control is controlled by your one opponent, which is exactly the
    // `opponents` scope's test (controller is not the source's controller).
    [" you don't control", "opponent"],
];

/** CR 109.5 — the controller words a PLURAL subject prints ("one or more
 *  creatures your opponents control"). */
const PLURAL_CONTROLLERS: readonly [string, "you" | "opponent"][] = [
    [" you control", "you"],
    // CR 102.2 — two-player (ADR 0010): "your opponents" is the one opponent.
    [" your opponents control", "opponent"],
];

const ARTICLE = /^(a|an|another) (.+)$/;

/** CR 603.2c — "one or more [other] <plural noun>": the batched subject. */
const ONE_OR_MORE = /^one or more (other )?(.+)$/;

/** CR 205.3 — a subtype a permanent noun can be built on. */
function isSubjectSubtype(word: string): boolean {
    return isPermanentSubtype(word) || ENCHANTMENT_SUBTYPES.has(word);
}

/** The subtype words of the noun: one subtype, or an "or" list of them. */
function readSubtypes(phrase: string): readonly string[] | null {
    if (isSubjectSubtype(phrase)) return [phrase];
    const list = readSubtypeList(phrase);
    return list !== null &&
        list.conjunction === "or" &&
        list.number === "singular" &&
        list.subtypes.every(isSubjectSubtype)
        ? list.subtypes
        : null;
}

/** The noun (after the article and the "nontoken" / colour words). */
function readNoun(noun: string): SubjectFilterIR | null {
    // CR 111.1 — "a token", "a creature token".
    if (noun === "token") return { isToken: true };
    const tokenSuffix = noun.endsWith(" token");
    const bare = tokenSuffix ? noun.slice(0, -" token".length) : noun;
    const token = tokenSuffix ? { isToken: true } : {};
    if (bare === "permanent") return tokenSuffix ? null : {};
    const cardType = CARD_TYPE_NOUNS.get(bare);
    if (cardType !== undefined) return { types: [cardType], ...token };
    // CR 205.3m — "a Wizard creature": a creature of the subtype.
    if (bare.endsWith(" creature")) {
        const subtype = bare.slice(0, -" creature".length);
        return CREATURE_SUBTYPES.has(subtype)
            ? { types: ["Creature"], subtypes: [subtype], ...token }
            : null;
    }
    if (tokenSuffix) return null;
    const subtypes = readSubtypes(bare);
    return subtypes === null ? null : { subtypes };
}

/** CR 205.2a — the card types a PLURAL subject noun names. */
const PLURAL_CARD_TYPE_NOUNS: ReadonlyMap<string, SubjectCardType> = new Map([
    ["creatures", "Creature"],
    ["lands", "Land"],
    ["artifacts", "Artifact"],
    ["enchantments", "Enchantment"],
    ["planeswalkers", "Planeswalker"],
]);

/**
 * The plural noun of a "one or more" subject: a card type, "permanents",
 * "tokens" / "creature tokens" (CR 111.1), one plural subtype ("Dragons") or
 * an "or" / "and/or" list of them ("Ninjas and/or Rogues", CR 205.3). A
 * subtype spelled the same in both numbers ("Merfolk") is refused: nothing in
 * the word says it is plural.
 */
function readPluralNoun(noun: string): SubjectFilterIR | null {
    if (noun === "tokens") return { isToken: true };
    const tokenSuffix = noun.endsWith(" tokens");
    const bare = tokenSuffix ? noun.slice(0, -" tokens".length) : noun;
    if (tokenSuffix)
        return bare === "creature"
            ? { types: ["Creature"], isToken: true }
            : null;
    if (bare === "permanents") return {};
    const cardType = PLURAL_CARD_TYPE_NOUNS.get(bare);
    if (cardType !== undefined) return { types: [cardType] };
    const one = singularOfPermanentSubtype(bare);
    if (one !== null) return { subtypes: [one] };
    const list = readSubtypeList(bare);
    return list !== null &&
        list.number === "plural" &&
        list.conjunction !== "and"
        ? { subtypes: list.subtypes }
        : null;
}

/** The scope the article and the controller words name together. */
function scopeOf(
    another: boolean,
    controller: "you" | "opponent" | undefined
): SubjectScope | null {
    if (controller === undefined) return another ? "any-other" : "any";
    if (controller === "you") return another ? "another-yours" : "yours";
    // "another creature an opponent controls" — the source is never an
    // opponent's, so "another" adds nothing; no printed form, so refused.
    return another ? null : "opponents";
}

/**
 * The subject phrase read whole, or `null` when any word of it is outside the
 * grammar above.
 */
export function readTriggerSubject(phrase: string): TriggerSubjectIR | null {
    const article = ARTICLE.exec(phrase);
    if (article === null) return null;
    return readNarrowedSubject(
        article[2]!,
        article[1] === "another",
        SINGULAR_CONTROLLERS,
        readNoun
    );
}

/**
 * CR 603.2c — "one or more [other] <plural noun> [you control | your
 * opponents control]": the same narrowings as the singular phrase, on a
 * plural noun. Which verbs can fire ONCE for the whole set is each verb's
 * call (`triggerSubjectHeads.ts`), never this reader's.
 */
export function readOneOrMoreSubject(phrase: string): TriggerSubjectIR | null {
    const m = ONE_OR_MORE.exec(phrase);
    if (m === null) return null;
    const subject = readNarrowedSubject(
        m[2]!,
        m[1] !== undefined,
        PLURAL_CONTROLLERS,
        readPluralNoun
    );
    // CR 702.1d — a keyword narrowing is read on the singular subject only:
    // no plural form the corpus prints pairs one with a verb whose head can
    // carry it ("one or more creatures you control with flying deal combat
    // damage" — the damage head reads no keyword), so none is accepted.
    return subject?.filter.requireAbility === undefined ? subject : null;
}

/** Everything after the determiner: bound, controller, "nontoken", colour,
 *  noun — the same in both numbers but for the controller words and the noun. */
function readNarrowedSubject(
    phrase: string,
    another: boolean,
    controllers: readonly [string, "you" | "opponent"][],
    nounOf: (noun: string) => SubjectFilterIR | null
): TriggerSubjectIR | null {
    let rest = phrase;

    let bound: Partial<SubjectFilterIR> = {};
    const keyword = readKeywordNarrowing(rest);
    if (keyword !== null) {
        rest = keyword.rest;
        bound = { requireAbility: keyword.keyword };
    }
    const boundMatch = keyword === null ? BOUND.exec(rest) : null;
    if (boundMatch !== null) {
        rest = boundMatch[1]!;
        const n = Number(boundMatch[3]);
        const floor = boundMatch[4] === "greater";
        bound =
            boundMatch[2] === "power"
                ? floor
                    ? { powerAtLeast: n }
                    : { powerAtMost: n }
                : floor
                  ? { manaValueAtLeast: n }
                  : { manaValueAtMost: n };
    }

    let controller: "you" | "opponent" | undefined;
    for (const [words, who] of controllers) {
        if (rest.endsWith(words)) {
            controller = who;
            rest = rest.slice(0, -words.length);
            break;
        }
    }
    const scope = scopeOf(another, controller);
    if (scope === null) return null;

    // CR 111.1 — "nontoken": the subject is a card, not a token.
    const nontoken = rest.startsWith("nontoken ");
    if (nontoken) rest = rest.slice("nontoken ".length);
    // CR 105.2 — one colour word narrows the subject's colour.
    let colors: readonly Color[] | undefined;
    const firstSpace = rest.indexOf(" ");
    if (firstSpace > 0) {
        const colour = COLOR_WORDS.get(rest.slice(0, firstSpace));
        if (colour !== undefined) {
            colors = [colour];
            rest = rest.slice(firstSpace + 1);
        }
    }

    const noun = nounOf(rest);
    if (noun === null) return null;
    if (nontoken && noun.isToken === true) return null;
    // A bound on power is a creature's (CR 208.1): the noun must name one.
    if (
        (bound.powerAtLeast !== undefined || bound.powerAtMost !== undefined) &&
        !namesCreature(noun)
    )
        return null;
    return {
        scope,
        filter: {
            ...noun,
            ...(nontoken ? { isToken: false } : {}),
            ...(colors !== undefined ? { colors } : {}),
            ...bound,
        },
    };
}

/**
 * True when every object the filter admits is a creature: the noun is the
 * creature type, or every subtype it lists is a creature type (CR 205.3m).
 */
export function namesCreature(filter: SubjectFilterIR): boolean {
    if (filter.types !== undefined) return filter.types.includes("Creature");
    return (
        filter.subtypes !== undefined &&
        filter.subtypes.every((s) => CREATURE_SUBTYPES.has(s))
    );
}

/** The noun after "enchanted" / "equipped": a card type, or "permanent". */
export type HostNoun = SubjectCardType | "permanent";

/**
 * CR 301.5a + CR 303.4b — "equipped creature", "enchanted land": the object
 * the source is attached to. The noun narrows nothing: attachment already
 * guarantees it (an Aura's enchant ability, CR 303.4a; an Equipment equips
 * only a creature, CR 301.5), so it is kept only to check the verb against.
 */
export interface HostSubjectIR {
    readonly noun: HostNoun;
}

const HOST = /^(enchanted|equipped) (creature|land|artifact|permanent)$/;

/** The host phrase read whole, or `null`. */
export function readHostSubject(phrase: string): HostSubjectIR | null {
    const m = HOST.exec(phrase);
    if (m === null) return null;
    const noun: HostNoun =
        m[2] === "permanent" ? "permanent" : CARD_TYPE_NOUNS.get(m[2]!)!;
    // CR 301.5 — an Equipment can't legally be attached to anything that
    // isn't a creature: "equipped land" names nothing.
    if (m[1] === "equipped" && noun !== "Creature") return null;
    return { noun };
}

/** The subject phrase "<self> or another <subject>". */
const SELF_OR_ANOTHER = /^(.+?) or (another .+)$/;

/**
 * CR 201.5 + CR 109.2 — "this creature or another Ally you control": the
 * source and every OTHER permanent the phrase names. Read as the phrase
 * without "another" ("an Ally you control"), which is the same set exactly
 * when the source is itself one of them — a fact of the card's printed type
 * line the lowering checks (`lower.ts`, `selfOrAnotherRefusal`), never this
 * grammar. A keyword narrows the OTHER half alone ("this creature or another
 * creature you control with flying", CR 702.1d): the head carries it with the
 * source exempt from it (CR 201.5, the engine head's `orSelf`). Nothing else
 * may narrow the phrase: a token flag, a colour or a power bound would narrow
 * the other half alone too, and no head exempts the source from those yet,
 * so the phrase is refused.
 */
export function readSelfOrAnotherSubject(
    phrase: string
): TriggerSubjectIR | null {
    const m = SELF_OR_ANOTHER.exec(phrase);
    if (m === null || !isSelfPhrase(m[1]!)) return null;
    const other = readTriggerSubject(m[2]!);
    if (other === null) return null;
    const scope: SubjectScope | null =
        other.scope === "another-yours"
            ? "yours"
            : other.scope === "any-other"
              ? "any"
              : null;
    if (scope === null) return null;
    const readable = Object.keys(other.filter).every(
        (k) => k === "types" || k === "subtypes" || k === "requireAbility"
    );
    return readable ? { scope, filter: other.filter } : null;
}
