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
 *   "Lands you control are every basic land type in addition to their other
 *    types"                                  → layer 4 `subtype-add`, five basics
 *   "<self>'s power and toughness are each equal to <count>", and its one-sided,
 *    "N plus", "twice" and "plus <count>" forms
 *                                            → CR 604.3 `pt-cda`, self scope
 *   "<self>'s power is equal to the total power of the exiled cards and its
 *    toughness is equal to their total toughness"
 *                                            → CR 604.3 `pt-cda`, exiled pile
 *
 * A size's count is re-read at every stat read; every other filter is read
 * MATERIALISED: `type-add` and `ability-loss` are applied
 * imperatively when a permanent enters (`compiledStatics.ts`), so a clause
 * over mutable combat or tap state would be inert on a card that reads
 * `ready`. Each frame is anchored on its whole sentence; a neighbour with a
 * different verb, quantity or characteristic is refused, never partly read.
 */

import { isSelfPhrase } from "./cost";
import { signedModifier } from "./effectClause";
import { isOwnName } from "./ownName";
import { countedSetRule, numberOfSetRule, type CountedSetIR } from "./quantity";
import {
    descriptorRule,
    staticFilterFromDescriptor,
    type DescriptorIR,
} from "./targetFilter";
import {
    fail,
    ok,
    pattern,
    rule,
    type Rule,
    type RuleResult,
} from "../../rule";
import type { ParseContext } from "../../types";
import type {
    CompiledCdaSize,
    CompiledCdaTerm,
} from "../../../cards/compiledStatics";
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
    /** CR 604.3 — "<self>'s power and toughness are each / power is / toughness
     *  is equal to [N plus] [twice] <count>": the size, as the engine reads it. */
    | ({ readonly kind: "self-pt-cda-count" } & CompiledCdaSize)
    /** CR 604.3 / 607.2a — "<self>'s power is equal to the total power of the
     *  exiled cards and its toughness is equal to their total toughness". */
    | { readonly kind: "self-pt-cda-exiled-totals" }
    /** CR 305.7 / 613.1d — "<lands> are every basic land type in addition to
     *  their other types". */
    | {
          readonly kind: "basic-land-types-add";
          readonly filter: PermanentFilter;
      };

/** CR 205.2a — the card-type words an animation may add. */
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

const SELF_CDA_SIZE =
    /^(.+)'s (power and toughness are each|power is|toughness is) equal to (.+)$/;

/** CR 604.3 — the Lhurgoyf tail: one line, the toughness one more. */
const TOUGHNESS_ONE_MORE = " and its toughness is equal to that number plus 1";

const OPPONENTS_GRAVEYARDS = " in your opponents' graveyards";
const ALL_GRAVEYARDS = " in all graveyards";
const CARD_TYPES_AMONG =
    /^the number of card types among cards in (all graveyards|your graveyard|your opponents' graveyards)$/;

/** The `types` and `subtypes` of the cards a graveyard count names; any other
 *  clause of the descriptor is one the count cannot say. */
function graveyardCardKind(
    descriptor: DescriptorIR,
    term: string
): RuleResult<{
    readonly types?: readonly CardType[];
    readonly subtypes?: readonly string[];
}> {
    // The number the wrapper printed was checked by the set reader.
    const {
        types,
        subtypes,
        subtypeUnion,
        card,
        plural: _,
        ...rest
    } = descriptor;
    if (card !== true || Object.keys(rest).length > 0)
        return fail(`"${term}" is not a kind of card a count names`, term);
    // CR 205.3 — two subtypes that no printed "and" joins are one card's both.
    if ((subtypes?.length ?? 0) > 1 && subtypeUnion !== true)
        return fail("several subtypes at once", term);
    return ok({
        ...(types !== undefined ? { types } : {}),
        ...(subtypes !== undefined ? { subtypes } : {}),
    });
}

/**
 * One "the number of …" term as a count the engine evaluates. The noun phrase
 * is the shared counted set (`quantity.ts`); this reader adds the three scopes
 * only a characteristic-defining ability prints, and refuses every set that
 * needs a player the line has not got ("they", "target opponent").
 */
function readCdaTerm(term: string, ctx: unknown): RuleResult<CompiledCdaTerm> {
    if (term === "the number of cards with flashback you own in exile")
        return ok({ kind: "owned-exile-flashback-cards" as const });
    const among = term.match(CARD_TYPES_AMONG);
    if (among !== null)
        return ok({
            kind: "graveyard-card-types" as const,
            whose:
                among[1] === "all graveyards"
                    ? ("all" as const)
                    : among[1] === "your graveyard"
                      ? ("controller" as const)
                      : ("opponents" as const),
        });
    return readStaticSet(term, numberOfSetRule, ctx);
}

/**
 * CR 613.4c / 614.12 — "for each <set>" as a count the engine evaluates: the
 * same static counted set as a characteristic-defining size's "the number of
 * <sets>", printed singular. One reader for every position that reads a set
 * live (a P/T bonus) or once (the counters a permanent enters with).
 */
export function readForEachTerm(
    span: string,
    ctx: unknown
): RuleResult<CompiledCdaTerm> {
    return readStaticSet(span, countedSetRule, ctx);
}

/** The shared counted set (`quantity.ts`) read through `reader`, kept to the
 *  sets a static count can say. */
function readStaticSet(
    term: string,
    reader: Rule<CountedSetIR>,
    ctx: unknown
): RuleResult<CompiledCdaTerm> {
    // CR 404.1 — "your opponents' graveyards" is the same phrase over fewer
    // graveyards: the shared reader reads the cards, this one the owners.
    const opponents = term.endsWith(OPPONENTS_GRAVEYARDS);
    const set = reader.run(
        opponents
            ? term.slice(0, -OPPONENTS_GRAVEYARDS.length) + ALL_GRAVEYARDS
            : term,
        ctx
    );
    if (!set.ok) return set;
    const counted = set.value;
    if (counted.kind === "cards-in-hand" && counted.player.kind === "you")
        return ok({ kind: "controller-hand-cards" as const });
    if (counted.kind === "graveyard-cards" && counted.owner === "all") {
        const cards = graveyardCardKind(counted.descriptor, term);
        if (!cards.ok) return cards;
        return ok({
            kind: "graveyard-cards" as const,
            ...(opponents ? { whose: "opponents" as const } : {}),
            ...cards.value,
        });
    }
    if (counted.kind !== "permanents")
        return fail(`"${term}" is no count a size reads`, term);
    const { zone, zoneOwner, excludeSource, ...descriptor } =
        counted.descriptor;
    if (zone !== undefined) {
        if (zoneOwner !== "you" || excludeSource === true)
            return fail(`"${term}" is not a count of your graveyard`, term);
        const cards = graveyardCardKind(descriptor, term);
        if (!cards.ok) return cards;
        return ok({
            kind: "controller-graveyard-cards" as const,
            ...cards.value,
        });
    }
    // CR 109.2 — whose permanents: a controller, or the whole battlefield.
    if (descriptor.controller === undefined && counted.wholeBoard !== true)
        return fail(`"${term}" names no battlefield`, term);
    const read = staticFilterFromDescriptor(descriptor, "recomputed");
    if (!read.ok) return read;
    // CR 109.2 / 308.2 — "Elves on the battlefield" is any permanent with the
    // subtype, a Kindred enchantment included, so the creature type the filter
    // implies for an anthem's subject is not part of a count.
    const { types, ...anyType } = read.value;
    const filter =
        descriptor.types === undefined && [types].flat().join() === "Creature"
            ? anyType
            : read.value;
    return ok({
        kind:
            descriptor.controller === "you"
                ? ("controlled-permanents" as const)
                : ("battlefield-permanents" as const),
        filter:
            excludeSource === true
                ? { ...filter, excludeSource: true }
                : filter,
    });
}

/**
 * CR 604.3 — a characteristic-defining ability that sizes its own permanent by
 * a count: Terravore, Maro, Bronze Guardian (power alone), Allosaurus Rider
 * ("1 plus"), Masumaro ("twice"), Abomination of Llanowar (two counts added),
 * Tarmogoyf ("that number plus 1"). `lower.ts` checks the printed box against
 * what the line defines.
 *
 * The arithmetic stands alone: "1 plus twice", "twice <count> plus <count>"
 * and a modified "that number plus 1" refuse, and that last frame counts
 * graveyards only, yours or all of them.
 */
export const selfPtCdaCountRule: Rule<CharacteristicStaticIR> = rule(
    "self size equal to a count",
    (span, ctx): RuleResult<CharacteristicStaticIR> => {
        const match = span.match(SELF_CDA_SIZE);
        if (match === null)
            return fail(
                'not "<self>\'s power and/or toughness equal to <count>"',
                span
            );
        const subject = match[1]!;
        if (!isOwnName(subject, ctx))
            return fail(`"${subject}" is not the permanent itself`, subject);
        const kind = "self-pt-cda-count" as const;
        const amount = match[3]!;
        if (amount.endsWith(TOUGHNESS_ONE_MORE)) {
            if (match[2] !== "power is")
                return fail('"that number" is the power\'s', span);
            const count = readCdaTerm(
                amount.slice(0, -TOUGHNESS_ONE_MORE.length),
                ctx
            );
            if (!count.ok) return count;
            const { value } = count;
            const graveyard =
                value.kind === "controller-graveyard-cards" ||
                ((value.kind === "graveyard-cards" ||
                    value.kind === "graveyard-card-types") &&
                    value.whose !== "opponents");
            return graveyard
                ? ok({ kind, count: value, toughnessPlus: 1 as const })
                : fail("a toughness one more counts a graveyard", amount);
        }
        const defines =
            match[2] === "power is"
                ? { defines: "power" as const }
                : match[2] === "toughness is"
                  ? { defines: "toughness" as const }
                  : {};
        const modified = amount.match(/^(?:(\d+) plus|(twice)) (.+)$/);
        const terms = (modified?.[3] ?? amount).split(" plus ");
        if (modified !== null && terms.length > 1)
            return fail("a modifier and a sum are two readings", amount);
        const counts: CompiledCdaTerm[] = [];
        for (const term of terms) {
            const count = readCdaTerm(term, ctx);
            if (!count.ok) return count;
            counts.push(count.value);
        }
        return ok({
            kind,
            ...defines,
            ...(modified?.[1] !== undefined
                ? { plus: Number(modified[1]) }
                : {}),
            ...(modified?.[2] !== undefined ? { times: 2 as const } : {}),
            count:
                counts.length === 1
                    ? counts[0]!
                    : { kind: "sum" as const, of: counts },
        });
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
