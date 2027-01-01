/**
 * Shared sub-grammar: "FROM AMONG THEM" — a pick scoped to the cards the
 * sentence before put in view (issue #5499).
 *
 * "them" is a back-reference, never a zone: CR 608.2c reads it against the
 * earlier text of the same ability, so the set is whatever the ANTECEDENT
 * sentence named — the top N cards it looked
 * at or revealed, or the N cards it milled. This module reads the words and
 * the card the pick may take; it does NOT decide the set. The rule that folds
 * the pick onto its antecedent does, and lowers it to the engine scoping that
 * antecedent owns (`lookDistribute`'s window, or `mill.bindAll` feeding a
 * public-zone `choice.candidates`, issue #2600) — a pick with no antecedent in
 * front of it is a sentence with nothing to point at, and fails.
 *
 * Fail-closed (ADR 0105 § 2): the card phrase is read by the shared
 * descriptor grammar, then narrowed to the clauses a golden fixture pins. Any
 * other clause ("with mana value X or less", "historic") is refused rather than
 * dropped — a dropped clause widens the set of cards the player may take. So
 * is every neighbour the corpus prints without a readable card behind it: the
 * mandatory pick ("Reveal a … card from among them"), "put THAT CARD", and the
 * other back-references ("the revealed cards", "those cards").
 */

import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { PERMANENT_TYPES, type EffectCardFilter } from "../../../cards/types";
import { readNumberWord } from "./quantity";
import {
    descriptorRule,
    serialUnionDescriptorRule,
    type DescriptorIR,
} from "./targetFilter";

export const FROM_AMONG = "from among";

/** The card a pick takes out of the antecedent's set, as the phrase prints it. */
export interface AmongPickIR {
    /** The card the pick may take — what the phrase's descriptor names. */
    readonly filter: EffectCardFilter;
    /** The phrase as printed ("a land card"), for the choice prompt. */
    readonly card: string;
}

/**
 * The pick SENTENCE. A "You may" or an "up to two" lets the controller take
 * nothing (`mandatory` is the exception), which is also what a filter matching
 * no card in the set leaves them. It puts the cards into the hand, or onto the
 * battlefield.
 */
export interface AmongPickSentenceIR {
    readonly pick: AmongPickIR;
    /** CR 701.20a — "reveal it and put it …": the TAKEN card is shown. */
    readonly reveal: boolean;
    /** CR 110.1 — "onto the battlefield": the taken card is PUT onto the
     *  battlefield, never cast; absent = into the hand. A permanent is public,
     *  so this pick prints no "reveal it". */
    readonly to?: "battlefield";
    /** CR 701.17a — the set is NAMED as the milled cards ("from among the
     *  milled cards"), so only a mill can be the antecedent. */
    readonly milled?: true;
    /** CR 608.2c — "Then put …", no "You may": one card must be taken when
     *  the set holds a match. */
    readonly mandatory?: true;
    /** CR 110.5b — "onto the battlefield tapped". Only with `to`. */
    readonly tapped?: true;
    /** "up to two … cards": how many cards the pick may take; absent = one. */
    readonly upTo?: number;
    /** CR 608.2c — "any number of … cards": the pick may take every card of
     *  the set the filter admits, or none. Never with `upTo`. */
    readonly anyNumber?: true;
    /** "… and the rest [of the revealed cards] <rest>": the pick sentence
     *  routes the cards it did not take itself, as printed (a `ROUTE_REST`
     *  phrase). Absent = a later "Put the rest …" sentence routes them. */
    readonly rest?: string;
}

/** The printed back-reference: the antecedent's set. */
const BACK_REFERENCE = "from among them";
/** CR 701.17a — the same set, named by the action that put it there. */
const MILLED_REFERENCE =
    "from among (?:the milled cards|the cards milled this way)";
/** The card phrase: "a <descriptor> card", optionally followed by a power
 *  (CR 208.1) or mana-value (CR 202.3) comparison — the trailing qualifiers a
 *  fixture pins. Which comparison is readable is `pickFilter`'s call. */
const CARD_PHRASE = String.raw`an? .+ card(?: with (?:power|mana value) \d+ or (?:less|greater))?`;
const AMONG_PICK = new RegExp(`^(${CARD_PHRASE}) ${BACK_REFERENCE}$`);
/** "Put <pick> onto the battlefield" — the mandatory pick, no "You may". */
const PICK_BATTLEFIELD = new RegExp(
    `^(?:Then p|P)ut (${CARD_PHRASE} ${BACK_REFERENCE}) onto the battlefield$`
);
/** "You may reveal <pick> and put it into your hand". */
const PICK_REVEAL = new RegExp(
    `^You may reveal (${CARD_PHRASE} ${BACK_REFERENCE}) and put it into your hand$`
);
/** "You may put <pick> into your hand". */
const PICK_PUT = new RegExp(
    `^You may put (${CARD_PHRASE}) (${BACK_REFERENCE}|${MILLED_REFERENCE}) into your hand$`
);
/** "Then put <pick> into your hand" — mandatory, over the NAMED milled set
 *  only (the one form a fixture pins). */
const PICK_THEN_PUT = new RegExp(
    `^Then put (${CARD_PHRASE}) from among the milled cards into your hand$`
);
/** "You may put <pick> onto the battlefield [tapped]". */
const PICK_ONTO_BATTLEFIELD = new RegExp(
    `^You may put (${CARD_PHRASE} ${BACK_REFERENCE}) onto the battlefield( tapped)?$`
);
/**
 * "[You may] put up to two <kind> cards [with mana value N or less] from among
 * them onto the battlefield [tapped]". "Up to" already lets the player take
 * none, so the two openings are one instruction. "Two" is the only
 * number a corpus card prints here ("up to X" is refused).
 */
const PICKS_ONTO_BATTLEFIELD = new RegExp(
    `^(?:You may p|P)ut up to two (.+) cards( with mana value \\d+ or less)? ${BACK_REFERENCE} onto the battlefield( tapped)?$`
);

/**
 * CR 608.2c — the PLURAL pick into the hand: "up to <N>" or "any number of",
 * then the kind of card, pluralised. The count and the kind are captured; the
 * kind is read as the singular card phrase by the same descriptor grammar.
 */
const PLURAL_COUNT = String.raw`(up to \S+|any number of) (.+) cards`;
/** "You may reveal up to two creature cards from among them and put them
 *  into your hand" — a look's pick, showing only the cards it takes. */
const PICKS_REVEAL_TO_HAND = new RegExp(
    `^You may reveal ${PLURAL_COUNT} ${BACK_REFERENCE} and put (?:them|the revealed cards) into your hand$`
);
/** "You may put any number of Dwarf cards from among them into your hand" —
 *  a revealed window's pick; the rest are routed by the sentence after. */
const PICKS_PUT_TO_HAND = new RegExp(
    `^You may put ${PLURAL_COUNT} ${BACK_REFERENCE} into your hand$`
);
/** "Put up to three enchantment cards from among them into your hand and the
 *  rest [of the revealed cards] into your graveyard" — a revealed window's
 *  pick and the rest, one sentence. */
const PICKS_TO_HAND_REST = new RegExp(
    `^Put ${PLURAL_COUNT} ${BACK_REFERENCE} into your hand and the rest(?: of the revealed cards)? (into your graveyard|on the bottom of your library in (?:any|a random) order)$`
);

/** "You may reveal <pick>", with no destination: the sentences behind it say
 *  where the revealed card goes. */
const PICK_REVEAL_ALONE = new RegExp(
    `^You may reveal (${CARD_PHRASE} ${BACK_REFERENCE})$`
);
/** CR 608.2c — "it" is the card the reveal before it showed. */
const REVEALED_PICK_OFFER =
    "You may put it onto the battlefield if it's your turn";

/** The descriptor clauses a pick reads, each pinned by a golden fixture. */
const PICK_FIELDS: ReadonlySet<string> = new Set([
    "card",
    "types",
    "excludeTypes",
    "subtypes",
    "excludeSubtypes",
    "colors",
    "powerFilter",
    "mvFilter",
    "typeOrSubtype",
]);

/**
 * "a <descriptor> card from among them" → the card the pick may take.
 *
 * Only the singular "a/an … card" is read: a plural ("any number of … cards",
 * "up to two … cards") is a different pick count, and its own form.
 */
export const amongPickRule: Rule<AmongPickIR> = pickRuleWith(descriptorRule);

/** The pick over the NAMED milled cards, the one that reads a serial
 *  type-and-subtype union. */
const milledPickRule: Rule<AmongPickIR> = pickRuleWith(
    serialUnionDescriptorRule
);

function pickRuleWith(descriptors: Rule<DescriptorIR>): Rule<AmongPickIR> {
    return subGrammar(
        FROM_AMONG,
        rule<AmongPickIR>(FROM_AMONG, (span, ctx) => {
            const match = span.match(AMONG_PICK);
            if (match === null)
                return fail('not "a <card> from among them"', span);
            const card = match[1]!;
            // CR 110.4a — "permanent card" is a defined term, not a type: any of
            // the card types that could be put onto the battlefield.
            if (card === "a permanent card")
                return ok({ filter: { type: [...PERMANENT_TYPES] }, card });
            const descriptor = descriptors.run(card.replace(/^an? /, ""), ctx);
            if (!descriptor.ok) return descriptor;
            const filter = pickFilter(descriptor.value, / or /.test(card));
            if (typeof filter === "string") return fail(filter, card);
            return ok({ filter, card });
        })
    );
}

/**
 * The category axis of a per-category pick of a revealed window: one keep per
 * category, a card claimable by one category only (`revealAndCategorize`).
 *
 * - `card-type` — CR 205.2a + CR 608.2c: "For each card type, you may put a
 *   card of that type from among the revealed cards into your hand". The
 *   pick puts its cards into the hand itself and may take nothing; the rest
 *   are routed by a "Put the rest …" sentence.
 * - `color-pair` — CR 105.5 + CR 608.2c: "For each color pair, choose a card
 *   that's exactly those colors from among them". The pick only CHOOSES, and
 *   is mandatory ("choose", not "you may"); the next sentence routes both
 *   halves: "Put the chosen cards into your hand and the rest …".
 *
 * The words are fixed per axis; any other category list ("for each color",
 * "for each card type among …") is a different form, refused.
 */
export type CategoryAxis = "card-type" | "color-pair";

const CATEGORY_PICKS: ReadonlyArray<readonly [RegExp, CategoryAxis]> = [
    [
        /^For each card type, you may put a card of that type from among the revealed cards into your hand$/,
        "card-type",
    ],
    [
        /^For each color pair, choose a card that's exactly those colors from among them$/,
        "color-pair",
    ],
];

/** The axis of a per-category pick sentence, or `null` if it prints none. */
export function readCategoryPick(span: string): CategoryAxis | null {
    for (const [pattern, axis] of CATEGORY_PICKS)
        if (pattern.test(span)) return axis;
    return null;
}

/** True when the sentence is a per-category pick. */
export function printsCategoryPick(span: string): boolean {
    return readCategoryPick(span) !== null;
}

/** True when the sentence prints a "You may" pick "from among": into the
 *  hand, or onto the battlefield. */
export function printsAmongPick(span: string): boolean {
    return (
        PICK_REVEAL.test(span) ||
        PICK_PUT.test(span) ||
        PICK_ONTO_BATTLEFIELD.test(span) ||
        PICKS_ONTO_BATTLEFIELD.test(span) ||
        PICKS_REVEAL_TO_HAND.test(span) ||
        PICKS_PUT_TO_HAND.test(span) ||
        PICK_REVEAL_ALONE.test(span)
    );
}

/** True when the sentence is the offer of a revealed pick, which carries its
 *  own "You may". */
export function printsRevealedPickOffer(span: string): boolean {
    return span === REVEALED_PICK_OFFER;
}

/**
 * CR 701.20a — "You may reveal a creature card … from among them": one card of
 * the window is shown and nothing is moved yet. Only a permanent card is read
 * (CR 110.4a), because the one route behind it offers the battlefield. `null` =
 * the sentence prints no such reveal.
 */
export function readAmongRevealSentence(
    span: string,
    ctx: unknown
): RuleResult<AmongPickIR> | null {
    const match = span.match(PICK_REVEAL_ALONE);
    if (match === null) return null;
    return permanentPick(match[1]!, ctx);
}

/**
 * The pick sentence, whole: "You may reveal a creature card from among them
 * and put it into your hand" / "You may put a land card from among them into
 * your hand". `null` = the sentence prints no "from among" pick into the
 * hand, and is some other rule's to read.
 */
export function readAmongPickSentence(
    span: string,
    ctx: unknown
): RuleResult<AmongPickSentenceIR> | null {
    const picks = span.match(PICKS_ONTO_BATTLEFIELD);
    if (picks !== null) return readPluralPick(picks, ctx);
    const revealedPicks = span.match(PICKS_REVEAL_TO_HAND);
    if (revealedPicks !== null)
        return readPluralHandPick(revealedPicks, true, undefined, ctx);
    const putPicks = span.match(PICKS_PUT_TO_HAND);
    if (putPicks !== null)
        return readPluralHandPick(putPicks, false, undefined, ctx);
    const revealed = span.match(PICK_REVEAL);
    const put = revealed === null ? span.match(PICK_PUT) : null;
    const onto =
        revealed === null && put === null
            ? span.match(PICK_ONTO_BATTLEFIELD)
            : null;
    const then =
        revealed === null && put === null && onto === null
            ? span.match(PICK_THEN_PUT)
            : null;
    const match = revealed ?? put ?? onto ?? then;
    if (match === null) return null;
    const milled = then !== null || (put !== null && put[2] !== BACK_REFERENCE);
    // `PICK_REVEAL` / `PICK_ONTO_BATTLEFIELD` capture the back-reference with
    // the card phrase; the two "put" patterns capture the phrase alone.
    const phrase =
        put !== null || then !== null
            ? `${match[1]!} ${BACK_REFERENCE}`
            : match[1]!;
    const pick = (milled ? milledPickRule : amongPickRule).run(phrase, ctx);
    if (!pick.ok) return pick;
    return ok({
        pick: pick.value,
        reveal: revealed !== null,
        ...(milled ? { milled: true as const } : {}),
        ...(then !== null ? { mandatory: true as const } : {}),
        ...(onto !== null ? { to: "battlefield" as const } : {}),
        ...(onto?.[2] !== undefined ? { tapped: true as const } : {}),
    });
}

/**
 * CR 608.2c + CR 701.20a — "Put up to three enchantment cards from among them
 * into your hand and the rest of the revealed cards into your graveyard": the
 * plural pick of a REVEALED window and where the rest go, one sentence. `null`
 * = the sentence prints no such route. "Up to" lets the pick take none, so it
 * is as optional as a "You may".
 */
export function readAmongHandRoute(
    span: string,
    ctx: unknown
): RuleResult<AmongPickSentenceIR> | null {
    const match = span.match(PICKS_TO_HAND_REST);
    if (match === null) return null;
    return readPluralHandPick(match, false, match[3]!, ctx);
}

/**
 * CR 608.2c — the plural pick into the hand, from its match: how many cards
 * ("up to N", or "any number of"), and the kind of card. "X and/or Y cards"
 * admits each card that is an X or a Y (CR 205.2a), the union the singular
 * or-list reads; a count the printed word does not give ("up to X") is
 * refused.
 */
function readPluralHandPick(
    match: RegExpMatchArray,
    reveal: boolean,
    rest: string | undefined,
    ctx: unknown
): RuleResult<AmongPickSentenceIR> {
    const count = match[1]!;
    const kind = match[2]!;
    const upTo =
        count === "any number of"
            ? null
            : readNumberWord(count.replace(/^up to /, ""));
    if (upTo === 0 || (count !== "any number of" && upTo === null))
        return fail(`"${count}" is not a count this pick reads`, count);
    const singular = kind.replace(/ and\/or /, " or ");
    const article = /^[aeiouAEIOU]/.test(singular) ? "an" : "a";
    const pick = amongPickRule.run(
        `${article} ${singular} card ${BACK_REFERENCE}`,
        ctx
    );
    if (!pick.ok) return pick;
    return ok({
        pick: { filter: pick.value.filter, card: `${count} ${kind} cards` },
        reveal,
        ...(upTo === null ? { anyNumber: true as const } : { upTo }),
        ...(rest !== undefined ? { rest } : {}),
    });
}

/**
 * CR 608.2c + CR 110.4a — the plural pick onto the battlefield, from its match:
 * the kind of card, its mana-value ceiling, "tapped". The kind is read by the
 * same descriptor grammar as the singular pick; "permanent" beside other words
 * ("noncreature, nonland permanent cards") adds the permanent card types to
 * what those words exclude.
 */
function readPluralPick(
    match: RegExpMatchArray,
    ctx: unknown
): RuleResult<AmongPickSentenceIR> {
    const kind = match[1]!;
    const ceiling = match[2] ?? "";
    const others = kind.match(/^(?:(.+) )?permanent$/);
    const pick =
        others === null
            ? permanentPick(`a ${kind} card${ceiling} ${BACK_REFERENCE}`, ctx)
            : permanentCards(others[1], ceiling, ctx);
    if (!pick.ok) return pick;
    return ok({
        pick: {
            filter: pick.value.filter,
            card: `up to two ${kind} cards${ceiling}`,
        },
        reveal: false,
        to: "battlefield" as const,
        upTo: 2 as const,
        ...(match[3] !== undefined ? { tapped: true as const } : {}),
    });
}

/** CR 110.4a — "[<exclusions>] permanent card [with mana value N or less]". */
function permanentCards(
    exclusions: string | undefined,
    ceiling: string,
    ctx: unknown
): RuleResult<AmongPickIR> {
    const card = `${exclusions === undefined ? "" : `${exclusions} `}card${ceiling}`;
    const descriptor = descriptorRule.run(card, ctx);
    if (!descriptor.ok) return descriptor;
    const filter = pickFilter(descriptor.value, false);
    if (typeof filter === "string") return fail(filter, card);
    if (filter.type !== undefined || filter.any !== undefined)
        return fail('"permanent" beside a card type is not read', card);
    return ok({ filter: { type: [...PERMANENT_TYPES], ...filter }, card });
}

function pickFilter(
    descriptor: DescriptorIR,
    /** The phrase prints an or-list, so several subtypes are a union. */
    list: boolean
): EffectCardFilter | string {
    for (const [field, value] of Object.entries(descriptor))
        if (value !== undefined && !PICK_FIELDS.has(field))
            return `"${field}" is not a clause a pick from among them reads`;
    if (descriptor.card !== true) return 'the pick names a "card"';
    const filter: EffectCardFilter = {};
    // CR 205.2a + CR 205.3 — "instant, sorcery, or Faerie card": either
    // clause admits the card.
    const mixed = descriptor.typeOrSubtype;
    if (mixed !== undefined) {
        // Any further clause would bind the whole union, a reading no
        // printed card pins.
        const extra = Object.entries(descriptor).some(
            ([field, value]) =>
                value !== undefined &&
                field !== "card" &&
                field !== "typeOrSubtype"
        );
        if (extra) return "a type-and-subtype union takes no other clause";
        const { types: anyType, subtypes: anySubtype } = mixed;
        filter.any = [
            { type: anyType.length === 1 ? anyType[0]! : [...anyType] },
            {
                subtype:
                    anySubtype.length === 1 ? anySubtype[0]! : [...anySubtype],
            },
        ];
    }
    // CR 205.2a — "a creature or land card": an or-list of types is a union,
    // which is what `EffectCardFilter.type` reads a list as.
    // Stacked types ("an artifact creature card") are an intersection it cannot
    // say.
    const types = descriptor.types;
    if (types !== undefined && types.length > 1 && !list)
        return "a pick from among them names one card type or an or-list";
    if (types !== undefined)
        filter.type = types.length === 1 ? types[0]! : [...types];
    // CR 205.3 — "a non-Human creature card": a subtype the card must not
    // have.
    const excludedSubtypes = descriptor.excludeSubtypes;
    if (excludedSubtypes !== undefined)
        filter.excludeSubtype =
            excludedSubtypes.length === 1
                ? excludedSubtypes[0]!
                : [...excludedSubtypes];
    const excluded = descriptor.excludeTypes;
    if (excluded !== undefined)
        filter.excludeType =
            excluded.length === 1 ? excluded[0]! : [...excluded];
    const subtypes = descriptor.subtypes;
    if (subtypes !== undefined) {
        // CR 205.3 — "a Bat, Bird, Mouse, or Rabbit card": an or-list is a
        // union, which is what `EffectCardFilter.subtype` reads an array as.
        // Stacked subtypes ("Elf Warrior card") are an intersection it cannot
        // say, and neither is a list beside a card type.
        if (subtypes.length > 1 && (!list || types !== undefined))
            return "a pick from among them names one subtype or an or-list";
        filter.subtype = subtypes.length === 1 ? subtypes[0]! : [...subtypes];
    }
    // CR 105.2 — one colour word. Several would need the printed "or" the
    // descriptor does not record, so they are refused rather than guessed.
    const colors = descriptor.colors;
    if (colors !== undefined) {
        if (colors.length !== 1)
            return "a pick from among them names one colour";
        filter.color = colors[0]!;
    }
    // CR 208.1 — "with power 2 or less": the ceiling only. A floor ("power 4
    // or greater") reads battlefield power the window's cards do not have.
    const power = descriptor.powerFilter;
    if (power !== undefined) {
        if (power.min !== undefined || power.max === undefined)
            return "a pick from among them bounds power from above only";
        filter.powerAtMost = power.max;
    }
    // CR 202.3 — "with mana value 3 or less": a printed ceiling only. A floor
    // or "X" leaves no number here, and no fixture pins either.
    const manaValue = descriptor.mvFilter;
    if (manaValue !== undefined) {
        if (typeof manaValue.max !== "number")
            return "a pick from among them bounds mana value from above only";
        filter.manaValueAtMost = manaValue.max;
    }
    if (Object.keys(filter).length === 0)
        return "a pick from among them names what card it takes";
    return filter;
}

/**
 * CR 608.2c + CR 701.17a — "Put a creature card from among them onto the
 * battlefield": the MANDATORY pick of one card out of the antecedent's set
 * (no "You may"), put onto the battlefield. `null` = the sentence prints no
 * such pick. Only a mill is read as its antecedent (`assembleSentences`).
 */
export function readAmongBattlefieldSentence(
    span: string,
    ctx: unknown
): RuleResult<AmongPickIR> | null {
    const match = span.match(PICK_BATTLEFIELD);
    if (match === null) return null;
    return amongPickRule.run(match[1]!, ctx);
}

/** A pick whose card types can all be put onto the battlefield (CR 110.4a). */
function permanentPick(phrase: string, ctx: unknown): RuleResult<AmongPickIR> {
    const pick = amongPickRule.run(phrase, ctx);
    if (!pick.ok) return pick;
    const types = [pick.value.filter.type].flat();
    if (
        pick.value.filter.type === undefined ||
        !types.every((type) =>
            (PERMANENT_TYPES as readonly string[]).includes(type as string)
        )
    )
        return fail(
            "only a permanent card is put onto the battlefield from among them",
            phrase
        );
    return pick;
}

/** "Put <pick> onto the battlefield [tapped] and the rest into your
 *  graveyard" — the mandatory pick and the rest, one sentence. */
const PICK_BATTLEFIELD_REST_GRAVEYARD = new RegExp(
    `^Put (${CARD_PHRASE} ${BACK_REFERENCE}) onto the battlefield( tapped)? and the rest into your graveyard$`
);

/**
 * CR 608.2c + CR 701.20a — "Put a land card from among them onto the
 * battlefield tapped and the rest into your graveyard": the MANDATORY pick of
 * one card out of the window the sentence before revealed, and where the rest
 * go, in one sentence. `null` = the sentence prints no such route. Only a
 * permanent card is read (CR 110.4a: nothing else can be put onto the
 * battlefield); the rest go to the graveyard only, the one rest a fixture pins.
 */
export function readAmongBattlefieldRoute(
    span: string,
    ctx: unknown
): RuleResult<AmongPickSentenceIR> | null {
    const match = span.match(PICK_BATTLEFIELD_REST_GRAVEYARD);
    if (match === null) return null;
    const pick = permanentPick(match[1]!, ctx);
    if (!pick.ok) return pick;
    return ok({
        pick: pick.value,
        // The pick itself prints no "reveal it"; the WINDOW's reveal is the
        // sentence before, which the fold requires and the lowering shows.
        reveal: false,
        to: "battlefield" as const,
        ...(match[2] !== undefined ? { tapped: true as const } : {}),
    });
}
