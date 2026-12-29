/**
 * Characteristic-setting static frames (CR 613, issue #4565).
 *
 * The static-clause sub-grammar's anthem and keyword frames only ADD to what a
 * permanent already is (CR 613.4c, 613.1f). The four frames here SET a
 * characteristic instead, and each lowers to the layer its rule names:
 *
 *   "<set> lose all abilities and have base power and toughness N/N"
 *                                            → layer 6 `ability-loss` + 7b `pt-set`
 *   "All creatures of the chosen type get +N/+N", and "Creatures you control
 *    of the chosen type get +N/+N"           → layer 7c `pt-buff`, chosen-type scope
 *   "Each other non-Aura enchantment is a creature in addition to its other
 *    types and has base power and base toughness each equal to its mana value"
 *                                            → layer 4 `type-add` + 7b `pt-set` (mana value)
 *   "<self>'s power and toughness are each equal to the number of land cards
 *    in all graveyards"                      → CR 604.3 `pt-cda`, self scope
 *   "Lands you control are every basic land type in addition to their other
 *    types"                                  → layer 4 `subtype-add`, five basics
 *   "<self>'s power and toughness are each equal to the number of <permanents>
 *    you control"                            → CR 604.3 `pt-cda`, controlled count
 *   "<self>'s power and toughness are each equal to the number of <cards> in
 *    your graveyard[ plus the number of cards with flashback you own in
 *    exile]"                                → CR 604.3 `pt-cda`, card counts
 *   "<self>'s power is equal to <a graveyard count> and its toughness is equal
 *    to that number plus 1"                  → CR 604.3 `pt-cda`, toughness + 1
 *   "<self>'s power is equal to the total power of the exiled cards and its
 *    toughness is equal to their total toughness"
 *                                            → CR 604.3 `pt-cda`, exiled pile
 *
 * Every filter is read MATERIALISED: `type-add` and `ability-loss` are applied
 * imperatively when a permanent enters (`compiledStatics.ts`), so a clause
 * over mutable combat or tap state would be inert on a card that reads
 * `ready`. Each frame is anchored on its whole sentence; a neighbour with a
 * different verb, quantity or characteristic is refused, never partly read.
 */

import { isSelfPhrase } from "./cost";
import { signedModifier } from "./effectClause";
import { isOwnName } from "./ownName";
import { descriptorRule, staticFilterFromDescriptor } from "./targetFilter";
import {
    fail,
    ok,
    pattern,
    rule,
    type Rule,
    type RuleResult,
} from "../../rule";
import type { ParseContext } from "../../types";
import type { CardType, PermanentFilter } from "../../../cards/types";

/** What one characteristic-setting static line means. */
export type CharacteristicStaticIR =
    /** CR 613.1f / 613.4b — "<set> lose all abilities and have base P/T N/N". */
    | {
          readonly kind: "ability-loss-pt-set";
          readonly filter: PermanentFilter;
          readonly power: number;
          readonly toughness: number;
      }
    /** CR 607.2d / 613.4c — "All creatures of the chosen type get +N/+N". */
    | {
          readonly kind: "chosen-type-pt-buff";
          readonly power: number;
          readonly toughness: number;
          /** "Creatures you control of the chosen type" (CR 109.5). */
          readonly youControl?: true;
      }
    /** CR 613.1d / 613.4 — "<each> is a <type> in addition to its other types
     *  and has base power and toughness each equal to its mana value". */
    | {
          readonly kind: "animate-mana-value-pt";
          readonly filter: PermanentFilter;
          readonly addTypes: readonly CardType[];
      }
    /** CR 604.3 — "<self>'s power and toughness are each equal to the number
     *  of <type> cards in all graveyards". */
    | {
          readonly kind: "self-pt-cda-graveyards";
          readonly cardTypes: readonly CardType[];
      }
    /** CR 604.3 — "<self>'s power and toughness are each equal to the number
     *  of <permanents> you control". */
    | {
          readonly kind: "self-pt-cda-controlled";
          readonly filter: PermanentFilter;
      }
    /** CR 604.3 — "<self>'s power and toughness are each equal to <count>[
     *  plus <count>]", each a count of cards in one of your zones. */
    | {
          readonly kind: "self-pt-cda-cards";
          readonly counts: readonly CardCountIR[];
      }
    /** CR 604.3 — "<self>'s power is equal to <count> and its toughness is
     *  equal to that number plus 1". */
    | {
          readonly kind: "self-pt-cda-toughness-plus-one";
          readonly count: GraveyardCountIR;
      }
    /** CR 604.3 / 607.2a — "<self>'s power is equal to the total power of the
     *  exiled cards and its toughness is equal to their total toughness". */
    | { readonly kind: "self-pt-cda-exiled-totals" }
    /** CR 305.7 / 613.1d — "<lands> are every basic land type in addition to
     *  their other types". */
    | {
          readonly kind: "basic-land-types-add";
          readonly filter: PermanentFilter;
      };

/** "the number of card types among cards" (`cardType` absent, CR 205.2a) or
 *  "the number of <type> cards", in every graveyard or in yours (CR 109.5). */
export type GraveyardCountIR = {
    readonly whose: "all" | "your";
    readonly cardType?: CardType;
};

/** A count of cards in one of your zones (CR 109.5). */
export type CardCountIR =
    /** "the number of [<type>[ and <type>] ]cards in your graveyard". */
    | {
          readonly kind: "your-graveyard";
          readonly cardTypes?: readonly CardType[];
      }
    /** "the number of cards with flashback you own in exile". */
    | { readonly kind: "your-exile-with-flashback" };

/** CR 205.2a — the card-type words a graveyard count may name. */
const CARD_TYPE_WORDS: ReadonlyMap<string, CardType> = new Map<
    string,
    CardType
>([
    ["artifact", "Artifact"],
    ["creature", "Creature"],
    ["enchantment", "Enchantment"],
    ["instant", "Instant"],
    ["land", "Land"],
    ["planeswalker", "Planeswalker"],
    ["sorcery", "Sorcery"],
]);

const ABILITY_LOSS_PT_SET =
    /^(.+) lose all abilities and have base power and toughness (\d+)\/(\d+)$/;

/**
 * Humility. CR 613.1f strips the abilities (layer 6) and CR 613.4b sets the
 * base P/T (sublayer 7b): one clause, two effects, one filter. The subject is
 * a plural set — "All creatures" — read by the shared descriptor, with a
 * leading "All " carrying no filtering meaning.
 */
export const abilityLossPtSetRule: Rule<CharacteristicStaticIR> = pattern(
    "ability loss and base P/T",
    ABILITY_LOSS_PT_SET,
    (match): RuleResult<CharacteristicStaticIR> => {
        const subject = match[1]!;
        const head = subject.startsWith("All ")
            ? subject.slice("All ".length)
            : subject;
        const descriptor = descriptorRule.run(head, undefined);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural !== true)
            return fail("a set of permanents needs a plural subject", subject);
        const filter = staticFilterFromDescriptor(
            descriptor.value,
            "materialised"
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "ability-loss-pt-set" as const,
            filter: filter.value,
            power: Number(match[2]),
            toughness: Number(match[3]),
        });
    }
);

const CHOSEN_TYPE_PUMP =
    /^All creatures of the chosen type get ([+-]\d+)\/([+-]\d+)$/;

/**
 * Engineered Plague. "The chosen type" is the creature type the SOURCE chose as
 * it entered (CR 607.2d, 614.12a) — `lower.ts` checks the card prints the
 * as-enters choice, since this per-line rule cannot see the other lines.
 */
export const chosenTypePumpRule: Rule<CharacteristicStaticIR> = pattern(
    "chosen type pump",
    CHOSEN_TYPE_PUMP,
    (match): RuleResult<CharacteristicStaticIR> =>
        ok({
            kind: "chosen-type-pt-buff" as const,
            power: signedModifier(match[1]!),
            toughness: signedModifier(match[2]!),
        })
);

const CHOSEN_TYPE_YOU_CONTROL_PUMP =
    /^Creatures you control of the chosen type get ([+-]\d+)\/([+-]\d+)$/;

/**
 * Patchwork Banner. The Engineered Plague frame narrowed to the creatures the
 * SOURCE's controller controls (CR 109.5); "the chosen type" is still the
 * creature type the source chose as it entered (CR 607.2d), which `lower.ts`
 * checks the card prints. A tail after the pump ("and have first strike", "for
 * each charge counter", a second sentence) is another form and refuses.
 */
export const chosenTypeYouControlPumpRule: Rule<CharacteristicStaticIR> =
    pattern(
        "chosen type you control pump",
        CHOSEN_TYPE_YOU_CONTROL_PUMP,
        (match): RuleResult<CharacteristicStaticIR> =>
            ok({
                kind: "chosen-type-pt-buff" as const,
                power: signedModifier(match[1]!),
                toughness: signedModifier(match[2]!),
                youControl: true as const,
            })
    );

const ANIMATE_MANA_VALUE =
    /^Each (.+) is an? (\S+) in addition to its other types and has base power and base toughness each equal to its mana value$/;

/**
 * Opalescence. CR 205.1b: "in addition to its other types" ADDS the card type
 * (layer 4, CR 613.1d) rather than replacing the type line; the base P/T is
 * "its" mana value — the AFFECTED permanent's (CR 202.3), not the source's.
 * "Each other …" excludes the source (CR 109.2).
 */
export const animateManaValueRule: Rule<CharacteristicStaticIR> = pattern(
    "animate with mana value P/T",
    ANIMATE_MANA_VALUE,
    (match): RuleResult<CharacteristicStaticIR> => {
        const subject = match[1]!;
        const other = subject.startsWith("other ");
        const descriptor = descriptorRule.run(
            other ? subject.slice("other ".length) : subject,
            undefined
        );
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail('"Each" introduces a singular descriptor', subject);
        const filter = staticFilterFromDescriptor(
            descriptor.value,
            "materialised"
        );
        if (!filter.ok) return filter;
        // The base P/T below only means something on a creature, so "creature"
        // is the one type this frame adds.
        const added = CARD_TYPE_WORDS.get(match[2]!);
        if (added !== "Creature")
            return fail(`"${match[2]}" is not the creature type`, match[2]!);
        return ok({
            kind: "animate-mana-value-pt" as const,
            filter: other
                ? { ...filter.value, excludeSource: true }
                : filter.value,
            addTypes: [added],
        });
    }
);

const SELF_CDA_GRAVEYARDS =
    /^(.+)'s power and toughness are each equal to the number of (\S+) cards in all graveyards$/;

/**
 * Terravore. A characteristic-defining ability (CR 604.3) over a count of cards
 * of one type in every graveyard (CR 404.1). Only a card-type word is a count
 * this frame reads: "creature cards in all graveyards" is the same form,
 * "cards in your graveyard" is another and refuses.
 */
export const selfPtCdaGraveyardsRule: Rule<CharacteristicStaticIR> = rule(
    "self P/T equal to graveyard cards",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_GRAVEYARDS);
        if (match === null)
            return fail(
                'not "<self>\'s power and toughness are each equal to …"',
                span
            );
        // The possessive keeps the card's own name out of `substituteSelf`
        // (a name followed by `'` is deliberately not substituted), so the
        // self reference is the printed name itself (CR 201.5).
        const subject = match[1]!;
        if (
            !isSelfPhrase(subject) &&
            subject !== (ctx as Partial<ParseContext> | undefined)?.card?.name
        )
            return fail(`"${subject}" is not the permanent itself`, subject);
        const cardType = CARD_TYPE_WORDS.get(match[2]!);
        if (cardType === undefined)
            return fail(`"${match[2]}" is not a card type`, match[2]!);
        return ok({
            kind: "self-pt-cda-graveyards" as const,
            cardTypes: [cardType],
        });
    }
);

const SELF_CDA_CONTROLLED =
    /^(.+)'s power and toughness are each equal to the number of (.+ you control)$/;

/**
 * Burrowguard Mentor, Lumra, Eluge. A characteristic-defining ability (CR
 * 604.3) over a count of the permanents "you control" (CR 109.5): the counted
 * set is the shared descriptor — "creatures", "lands", "Islands" — read as a
 * static filter whose controller is the source's. Only a plural set the
 * source's controller controls is a count this frame reads; "cards in your
 * hand", "creatures your opponents control" and a count with a multiplier
 * ("twice the number of …") are other forms and refuse.
 */
export const selfPtCdaControlledRule: Rule<CharacteristicStaticIR> = rule(
    "self P/T equal to permanents you control",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_CONTROLLED);
        if (match === null)
            return fail(
                'not "<self>\'s power and toughness are each equal to the number of … you control"',
                span
            );
        const subject = match[1]!;
        if (!isOwnName(subject, ctx))
            return fail(`"${subject}" is not the permanent itself`, subject);
        const descriptor = descriptorRule.run(match[2]!, undefined);
        if (!descriptor.ok) return descriptor;
        if (
            descriptor.value.plural !== true ||
            descriptor.value.controller !== "you"
        )
            return fail(
                "the count is a plural set of permanents you control",
                match[2]!
            );
        const filter = staticFilterFromDescriptor(
            descriptor.value,
            "materialised"
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "self-pt-cda-controlled" as const,
            filter: filter.value,
        });
    }
);

const SELF_CDA_CARDS =
    /^(.+)'s power and toughness are each equal to (the number of .+)$/;

const GRAVEYARD_CARD_COUNT =
    /^the number of (?:(\w+)(?: and (\w+))? )?cards in your graveyard$/;

/** One "the number of … cards …" term, or why it is not one. */
function readCardCount(term: string): CardCountIR | string {
    if (term === "the number of cards with flashback you own in exile")
        return { kind: "your-exile-with-flashback" };
    const match = term.match(GRAVEYARD_CARD_COUNT);
    if (match === null) return `"${term}" is not a count of your cards`;
    const cardTypes: CardType[] = [];
    for (const word of [match[1], match[2]]) {
        if (word === undefined) continue;
        const cardType = CARD_TYPE_WORDS.get(word);
        if (cardType === undefined) return `"${word}" is not a card type`;
        cardTypes.push(cardType);
    }
    return {
        kind: "your-graveyard",
        ...(cardTypes.length > 0 ? { cardTypes } : {}),
    };
}

/**
 * Boneyard Wurm; Seize the Storm's token. A characteristic-defining ability
 * (CR 604.3) over the cards in your own zones, one count or several added
 * ("plus"). "Instant and sorcery cards" are the cards of either type. Another
 * player's zone, a multiplier and any other quantity are other forms.
 */
export const selfPtCdaCardsRule: Rule<CharacteristicStaticIR> = rule(
    "self P/T equal to cards in your zones",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_CARDS);
        if (match === null)
            return fail(
                'not "<self>\'s power and toughness are each equal to the number of …"',
                span
            );
        const subject = match[1]!;
        if (!isOwnName(subject, ctx))
            return fail(`"${subject}" is not the permanent itself`, subject);
        const counts: CardCountIR[] = [];
        for (const term of match[2]!.split(" plus ")) {
            const read = readCardCount(term);
            if (typeof read === "string") return fail(read, term);
            counts.push(read);
        }
        return ok({ kind: "self-pt-cda-cards" as const, counts });
    }
);

const SELF_CDA_TOUGHNESS_PLUS_ONE =
    /^(.+)'s power is equal to the number of (?:card types among|(\w+)) cards in (all graveyards|your graveyard) and its toughness is equal to that number plus 1$/;

/**
 * Tarmogoyf, Lhurgoyf. A characteristic-defining ability (CR 604.3) whose power
 * is a graveyard count and whose toughness is one more: the DISTINCT card types
 * among the cards (CR 205.2a), or the cards of one type. "Permanent cards", an
 * opponent's graveyard, another zone, a count with its own "plus" and any other
 * tail are other forms and refuse.
 */
export const selfPtCdaToughnessPlusOneRule: Rule<CharacteristicStaticIR> = rule(
    "self power equal to a graveyard count, toughness plus 1",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_TOUGHNESS_PLUS_ONE);
        if (match === null)
            return fail(
                'not "<self>\'s power is equal to <a graveyard count> and its toughness is equal to that number plus 1"',
                span
            );
        const subject = match[1]!;
        if (!isOwnName(subject, ctx))
            return fail(`"${subject}" is not the permanent itself`, subject);
        const whose = match[3] === "all graveyards" ? "all" : "your";
        const kind = "self-pt-cda-toughness-plus-one" as const;
        const word = match[2];
        if (word === undefined) return ok({ kind, count: { whose } });
        const cardType = CARD_TYPE_WORDS.get(word);
        if (cardType === undefined)
            return fail(`"${word}" is not a card type`, word);
        return ok({ kind, count: { whose, cardType } });
    }
);

const SELF_CDA_EXILED_TOTALS =
    /^(.+)'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness$/;

/**
 * Sutured Ghoul. A characteristic-defining ability (CR 604.3) whose power and
 * toughness are DIFFERENT sums, each over "the exiled cards": the pile a linked
 * ability exiled (CR 607.2a), which the lowering reads as the cards exiled with
 * the source. The line only means that when the card also prints the exiling
 * ability; this per-line rule cannot see it, so a card printing the clause
 * alone is left to read a pile that is always empty. The whole sentence is the
 * frame — "power and toughness each equal to …" is another form and refuses.
 */
export const selfPtCdaExiledTotalsRule: Rule<CharacteristicStaticIR> = rule(
    "self P/T equal to exiled cards totals",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_EXILED_TOTALS);
        if (match === null)
            return fail(
                'not "<self>\'s power is equal to the total power of the exiled cards …"',
                span
            );
        const subject = match[1]!;
        if (
            !isSelfPhrase(subject) &&
            subject !== (ctx as Partial<ParseContext> | undefined)?.card?.name
        )
            return fail(`"${subject}" is not the permanent itself`, subject);
        return ok({ kind: "self-pt-cda-exiled-totals" as const });
    }
);

const BASIC_LAND_TYPES_ADD =
    /^(.+) are every basic land type in addition to their other types$/;

/**
 * Prismatic Omen. CR 205.1b: "in addition to their other types" RETAINS every
 * prior type, so this is the additive layer-4 subtype change (CR 613.1d), never
 * a replacement; CR 305.7's closing sentence keeps the land's own types and
 * rules text and adds the mana ability of each new basic land type. "Every
 * basic land type" is the five basics (CR 205.3i). The subject is a plural set
 * of LANDS: land types belong to lands only (CR 205.3i), so a subject the
 * descriptor reads as anything but lands refuses rather than writing land
 * types onto a creature.
 */
export const basicLandTypesAddRule: Rule<CharacteristicStaticIR> = pattern(
    "every basic land type in addition",
    BASIC_LAND_TYPES_ADD,
    (match): RuleResult<CharacteristicStaticIR> => {
        const subject = match[1]!;
        const descriptor = descriptorRule.run(subject, undefined);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural !== true)
            return fail("a set of lands needs a plural subject", subject);
        const filter = staticFilterFromDescriptor(
            descriptor.value,
            "materialised"
        );
        if (!filter.ok) return filter;
        const types = filter.value.types;
        if (types?.length !== 1 || types[0] !== "Land")
            return fail(`"${subject}" is not a set of lands`, subject);
        return ok({
            kind: "basic-land-types-add" as const,
            filter: filter.value,
        });
    }
);
