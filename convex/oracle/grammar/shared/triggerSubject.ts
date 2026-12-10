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
 *       [" with power N or greater|less" | " with mana value N or greater|less"]
 *
 * The noun is a card type (CR 205.2a), "permanent", "token" (CR 111.1), one
 * permanent subtype (CR 205.3), an "or" list of them, or a subtype followed by
 * "creature" ("a Wizard creature"). Every other word refuses the phrase —
 * "legendary", "modified", "equipped", "face-down", "with flying", "of the
 * chosen type" — so a narrowing nobody reads is never dropped (ADR 0105 § 2).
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
} from "./subtypes";
import { COLOR_WORDS } from "./targetFilter";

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

/** CR 109.5 + CR 102.2 — the controller words, in the order they are tried. */
const CONTROLLERS: readonly [string, "you" | "opponent"][] = [
    [" you control", "you"],
    [" an opponent controls", "opponent"],
    // CR 102.2 — the engine is two-player (ADR 0010): every permanent you
    // don't control is controlled by your one opponent, which is exactly the
    // `opponents` scope's test (controller is not the source's controller).
    [" you don't control", "opponent"],
];

const ARTICLE = /^(a|an|another) (.+)$/;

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
    const another = article[1] === "another";
    let rest = article[2]!;

    let bound: Partial<SubjectFilterIR> = {};
    const boundMatch = BOUND.exec(rest);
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
    for (const [words, who] of CONTROLLERS) {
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

    const noun = readNoun(rest);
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
