/**
 * What a static ability says a permanent IS (CR 205.1, 105.3, 613.4b): the
 * verb phrases behind "Enchanted <noun>", "Equipped creature" and a described
 * set, one phrase at a time.
 *
 *   "is a colorless Food artifact with "<ability>" and loses all other card
 *    types and abilities"
 *   "loses all abilities and is a blue Frog creature with base power and
 *    toughness 1/1"
 *   "is a 6/4 green Elemental creature. It's still a land"
 *   "gets +1/+0 and is a Monk in addition to its other types"
 *   "are Food artifacts in addition to their other types and have "<ability>""
 *
 * This module knows no keyword and no quoted ability: both are read by the
 * static clause, which imports it. A phrase it does not name is handed back,
 * and a type phrase it cannot place in a layer is refused whole.
 */

import {
    ARTIFACT_SUBTYPES,
    BASIC_LAND_SUBTYPE_ORDER,
    CREATURE_SUBTYPES,
    LAND_SUBTYPES,
    singularOfPermanentSubtype,
} from "./subtypes";
import { fail, ok, type RuleResult } from "../../rule";
import type { CardType, Color } from "../../../cards/types";

/** One layer-4, -5, -6 or -7b effect on the permanents a static names. */
export type CharacteristicEffectIR =
    /** CR 613.1d layer 4 — card types taken away, then added. */
    | {
          readonly kind: "card-types";
          /** The types the subject does not already have by being the
           *  subject: "enchanted CREATURE" is one. Saying it again would look
           *  to CR 613.8a like a type the effect gives. */
          readonly add: readonly CardType[];
          /** CR 205.1a — every card type but these is taken away. */
          readonly keepOnly?: readonly CardType[];
      }
    /** CR 613.1d layer 4 — subtypes added, or set within one family. */
    | {
          readonly kind: "subtypes";
          readonly mode: "add" | "set";
          readonly subtypes: readonly string[];
          readonly family: SubtypeFamily;
      }
    /** CR 105.3 / 613.1e layer 5. An empty `set` is colorless. */
    | {
          readonly kind: "colors";
          readonly mode: "add" | "set";
          readonly colors: readonly Color[];
      }
    /** CR 613.1f layer 6 — every ability the permanent had is gone. */
    | { readonly kind: "ability-loss" }
    /** CR 613.4b layer 7b. */
    | {
          readonly kind: "pt-set";
          readonly power: number;
          readonly toughness: number;
      };

export type SubtypeFamily = "creature" | "artifact" | "land";

/** The verbs a predicate opens with, singular and plural. */
const VERBS = "gets?|has|have|is|are|loses?|can't|doesn't|don't";
/** What joins two predicates of one subject. "It" repeats the
 *  subject in a later sentence, or behind a comma. */
const JOINT = new RegExp(
    `(?:, and it |, and | and it |, | and |\\. It )(?=(?:${VERBS}) )`
);

/**
 * "gets +2/+2, has flying, and is a Demon …" → one string per predicate, each
 * opening with its own verb. A quoted ability is one opaque token: the words
 * inside it join nothing. A comma printed inside the closing quotation mark
 * belongs to the sentence, not to the ability.
 */
export function splitPredicates(text: string): readonly string[] {
    const quotes: string[] = [];
    const masked = text.replace(/"([^"]+)"/g, (_all, inner: string) => {
        const comma = inner.endsWith(",");
        quotes.push(comma ? inner.slice(0, -1) : inner);
        return `⟦${quotes.length - 1}⟧${comma ? "," : ""}`;
    });
    return masked
        .split(JOINT)
        .map((part) =>
            part.replace(
                /⟦(\d+)⟧/g,
                (_all, index: string) => `"${quotes[Number(index)]!}"`
            )
        );
}

/** The quoted ability as Oracle text prints an ability: with its full stop. */
export function quotedSentence(inner: string): string {
    return /[.!?]$/.test(inner) ? inner : `${inner}.`;
}

const COLOR_WORDS: ReadonlyMap<string, Color> = new Map<string, Color>([
    ["white", "W"],
    ["blue", "U"],
    ["black", "B"],
    ["red", "R"],
    ["green", "G"],
]);

const CARD_TYPE_WORDS: ReadonlyMap<string, CardType> = new Map<
    string,
    CardType
>([
    ["artifact", "Artifact"],
    ["creature", "Creature"],
    ["enchantment", "Enchantment"],
    ["land", "Land"],
]);

/** "is a …" read whole, before any other phrase of the sentence is known. */
export interface TypePhraseIR {
    readonly types: readonly CardType[];
    readonly subtypes: readonly string[];
    readonly family?: SubtypeFamily;
    /** Absent when no colour is printed; `[]` is "colorless". */
    readonly colors?: readonly Color[];
    readonly pt?: { readonly power: number; readonly toughness: number };
    /** CR 205.1b — "in addition to its other types", "It's still a land". */
    readonly retains: boolean;
    /** CR 105.3 — "in addition to its other colors and types". */
    readonly retainsColors?: true;
    /** What follows "with": a keyword list, or one quoted ability. */
    readonly grant?: string;
}

const RETAINS =
    / in addition to (?:its|their) other (types|creature types|colors and types)$/;
const BASE_PT = / with base power and toughness (\d+)\/(\d+)$/;
const EVERY_BASIC = "every basic land type";

/**
 * CR 205.1a / 205.1b — the words behind "is" / "are":
 * `[N/N] [<colours>] [<subtypes>] [<card types>] [with …] [in addition …]`.
 */
export function readTypePhrase(
    predicate: string,
    stillLand: boolean
): RuleResult<TypePhraseIR> {
    const verb = predicate.match(/^(is an?|is|are) (.+)$/);
    if (verb === null) return fail("not an is-phrase", predicate);
    const plural = verb[1] === "are";
    let rest = verb[2]!;

    const addition = rest.match(RETAINS);
    if (addition !== null) rest = rest.slice(0, -addition[0].length);
    // The plural sentence has its own frame (`basicLandTypesAddRule`).
    if (rest === EVERY_BASIC && addition !== null && !plural)
        return ok({
            types: [],
            subtypes: BASIC_LAND_SUBTYPE_ORDER,
            family: "land" as const,
            retains: true,
        });
    if (verb[1] === "is")
        return fail(`"${predicate}" names no type with an article`, predicate);

    let pt: TypePhraseIR["pt"];
    const base = rest.match(BASE_PT);
    if (base !== null) {
        pt = { power: Number(base[1]), toughness: Number(base[2]) };
        rest = rest.slice(0, -base[0].length);
    }
    let grant: string | undefined;
    const tail = rest.match(/^(.+?) with (.+)$/);
    if (tail !== null) {
        rest = tail[1]!;
        grant = tail[2]!;
    }
    const printed = rest.match(/^(\d+)\/(\d+) (.+)$/);
    if (printed !== null) {
        if (pt !== undefined) return fail("two base P/Ts", predicate);
        pt = { power: Number(printed[1]), toughness: Number(printed[2]) };
        rest = printed[3]!;
    }

    const colored = readColors(rest);
    rest = colored.rest;
    // CR 205.1b speaks of types: a colour is kept only where it is named.
    if (
        addition !== null &&
        (addition[1] === "colors and types") !== (colored.colors !== undefined)
    )
        return fail(
            "a colour beside a clause that does not name colours",
            predicate
        );

    const words = rest.split(" ");
    const types: CardType[] = [];
    while (words.length > 0) {
        const last = words[words.length - 1]!;
        const type = CARD_TYPE_WORDS.get(
            plural && types.length === 0 ? last.replace(/s$/, "") : last
        );
        if (type === undefined) break;
        if (plural && types.length === 0 && !last.endsWith("s")) break;
        types.unshift(type);
        words.pop();
    }
    const subtypes: string[] = [];
    for (let i = 0; i < words.length; i++) {
        const word = words[i]!;
        const last = i === words.length - 1;
        const subtype =
            plural && types.length === 0 && last
                ? singularOfPermanentSubtype(word)
                : word;
        if (subtype === null)
            return fail(`"${word}" is not a plural subtype`, predicate);
        subtypes.push(subtype);
    }
    if (types.length === 0 && subtypes.length === 0)
        return fail(`"${predicate}" names no type`, predicate);
    if (new Set(types).size !== types.length)
        return fail("a card type printed twice", predicate);

    const family = subtypes.length > 0 ? familyOf(subtypes) : undefined;
    if (subtypes.length > 0 && family === undefined)
        return fail(
            `"${words.join(" ")}" is not a list of one family's subtypes (CR 205.3)`,
            predicate
        );
    // CR 205.3d — a subtype needs its card type: the one printed beside it.
    if (
        types.length > 0 &&
        family !== undefined &&
        !types.includes(CARD_TYPE_OF_FAMILY[family])
    )
        return fail(`a ${family} type without its card type`, predicate);
    if (stillLand && !types.includes("Creature"))
        return fail('"It\'s still a land" on no creature', predicate);
    return ok({
        types,
        subtypes,
        ...(family !== undefined ? { family } : {}),
        ...(colored.colors !== undefined ? { colors: colored.colors } : {}),
        ...(pt !== undefined ? { pt } : {}),
        retains: addition !== null || stillLand,
        ...(addition?.[1] === "colors and types"
            ? { retainsColors: true as const }
            : {}),
        ...(grant !== undefined ? { grant } : {}),
    });
}

const CARD_TYPE_OF_FAMILY: Record<SubtypeFamily, CardType> = {
    creature: "Creature",
    artifact: "Artifact",
    land: "Land",
};

function familyOf(subtypes: readonly string[]): SubtypeFamily | undefined {
    if (subtypes.every((s) => CREATURE_SUBTYPES.has(s))) return "creature";
    if (subtypes.every((s) => ARTIFACT_SUBTYPES.has(s))) return "artifact";
    if (subtypes.every((s) => LAND_SUBTYPES.has(s))) return "land";
    return undefined;
}

/** "colorless", "blue", "green and white" at the head of a type phrase. */
function readColors(text: string): {
    readonly colors?: readonly Color[];
    readonly rest: string;
} {
    if (text.startsWith("colorless "))
        return { colors: [], rest: text.slice("colorless ".length) };
    const match = text.match(/^([a-z]+)(?: and ([a-z]+))? (.+)$/);
    if (match === null) return { rest: text };
    const first = COLOR_WORDS.get(match[1]!);
    if (first === undefined) return { rest: text };
    if (match[2] === undefined) return { colors: [first], rest: match[3]! };
    const second = COLOR_WORDS.get(match[2]);
    if (second === undefined) return { rest: text };
    return { colors: [first, second], rest: match[3]! };
}

/** What a "loses all …" phrase takes. */
export interface LossIR {
    readonly abilities: boolean;
    readonly cardTypes: boolean;
    /** "all OTHER …" — the sentence itself gives something of the kind. */
    readonly other: boolean;
}

const LOSSES: ReadonlyMap<string, LossIR> = new Map<string, LossIR>([
    ["all abilities", { abilities: true, cardTypes: false, other: false }],
    ["all other abilities", { abilities: true, cardTypes: false, other: true }],
    [
        "all other card types",
        { abilities: false, cardTypes: true, other: true },
    ],
    [
        "all other card types and abilities",
        { abilities: true, cardTypes: true, other: true },
    ],
    [
        "all other abilities, card types, and creature types",
        { abilities: true, cardTypes: true, other: true },
    ],
]);

/** "loses all …", or `undefined` for a phrase that is not one. */
export function readLoss(predicate: string): LossIR | undefined {
    const match = predicate.match(/^loses? (.+)$/);
    return match === null ? undefined : LOSSES.get(match[1]!);
}

/**
 * CR 205.1a / 205.1b — the layer-4 and layer-5 effects of one type phrase.
 *
 *  - "in addition to …" and "It's still a land" ADD (205.1b);
 *  - a phrase naming no card type sets the creature types and leaves the card
 *    types alone (205.1a), so its subject must be a creature;
 *  - "artifact creature" keeps every prior card type and replaces the creature
 *    types only (205.1b), unless the sentence takes the other card types;
 *  - every other card type REPLACES the card types (205.1a).
 */
export function typeEffects(
    phrase: TypePhraseIR,
    subjectType: CardType | undefined,
    losesCardTypes: boolean
): RuleResult<readonly CharacteristicEffectIR[]> {
    const { types, subtypes, family, colors, pt, retains } = phrase;
    const span = [...subtypes, ...types].join(" ");
    const subjectIsCreature = subjectType === "Creature";
    const out: CharacteristicEffectIR[] = [];
    if (types.length === 0) {
        if (losesCardTypes)
            return fail("card types lost and none printed", span);
        if (!retains && !(family === "creature" && subjectIsCreature))
            return fail(
                "a subtype set that is not a creature's creature types",
                span
            );
    } else {
        if (retains && losesCardTypes)
            return fail("card types both kept and lost (CR 205.1)", span);
        // CR 208.1 — a permanent that becomes a creature needs a P/T.
        if (types.includes("Creature") && !subjectIsCreature && !pt)
            return fail("a new creature with no base P/T", span);
        const artifactCreature =
            types.length === 2 &&
            types.includes("Artifact") &&
            types.includes("Creature");
        if (types.length > 1 && !artifactCreature)
            return fail(`"${types.join(" ")}" is not a card-type set`, span);
        const add = types.filter((type) => type !== subjectType);
        const replaces = !retains && (losesCardTypes || !artifactCreature);
        if (replaces || add.length > 0)
            out.push({
                kind: "card-types",
                add,
                ...(replaces ? { keepOnly: types } : {}),
            });
    }
    if (family !== undefined)
        out.push({
            kind: "subtypes",
            mode: retains ? "add" : "set",
            subtypes,
            family,
        });
    if (colors !== undefined)
        out.push({
            kind: "colors",
            // "in addition to its other COLORS and types" (CR 105.3); beside
            // "It's still a land" the new colour replaces.
            mode: phrase.retainsColors === true ? "add" : "set",
            colors,
        });
    // CR 305.7 — a land type SET takes the abilities its rules text gives.
    if (family === "land" && !retains) out.push({ kind: "ability-loss" });
    if (pt !== undefined) out.push({ kind: "pt-set", ...pt });
    return ok(out);
}
