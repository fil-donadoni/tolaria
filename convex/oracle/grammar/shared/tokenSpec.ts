/**
 * Shared sub-grammar: TOKEN CREATION — "Create two 1/1 red and white Goblin
 * Soldier creature tokens" (CR 111.1, CR 111.3).
 *
 * One sentence, read whole. The token's characteristics are exactly what the
 * sentence defines (CR 111.3 — "A token doesn't have any characteristics not
 * defined by the spell or ability that created it"), so the rule reads each
 * one it will write and refuses every word it cannot place: a colour it does
 * not know, a subtype outside the creature-type list, a word outside the keyword list. None
 * of those is skipped — each is a
 * characteristic the token would silently lack.
 *
 * ── Accepted forms ─────────────────────────────────────────────────────────
 *
 *  - `Create <count> P/T <colour> <Subtype…> creature token[s][ with <keywords>]`
 *    — a printed cardinal ("a", "two"), one colour or two joined by "and"
 *    (CR 105.1), one or more creature subtypes (CR 205.3m), an optional
 *    keyword list (CR 702.1).
 *  - `Create <count> P/T colorless <Subtype…> [artifact ]creature token[s][
 *    with <keywords>]` — CR 105.2c: "colorless" is the ABSENCE of colour, an
 *    empty colour list (`colors: []`), not a missing one and not a sixth
 *    colour. "artifact creature" is the token's type list (CR 205.2a,
 *    CR 111.3 — a token has the card types its creator prints and no others).
 *  - `Create <count> P/T <colour>[ and <colour>] <Subtype…> artifact creature
 *    token[s]` — the coloured artifact token (CR 205.2a): the colours of the
 *    first form, the type list of the second.
 *  - `Create a P/T <colour> <Subtype…> creature token[ with <keyword>]
 *    that's tapped and attacking` — CR 508.4: the one token enters the
 *    battlefield tapped and attacking. Singular only, and naming no player.
 *  - `Create X P/T … creature tokens, where X is that <type>'s mana value`
 *    — X is CR 202.3's mana value of the object the sentence before it acted
 *    on. The referent lives in that sentence, so the rule records only the
 *    noun; lowering binds it (`lowerEffects.ts`) and refuses a noun that
 *    names no object acted on before it.
 *
 *  - `The exiled card's owner creates an X/X <colour> <Subtype…> creature
 *    token, where X is the mana value of the exiled card` — CR 607.2a +
 *    CR 608.2h: both the creator and X are read off the card this object's
 *    LINKED exile instruction exiled, as it last existed. A whole-sentence
 *    form of its own ({@link linkedExileTokenRule}): the creator is not the
 *    controller (CR 111.2), and the size is not a printed number.
 *
 *  - `Create <count> [tapped] <Name> token[s]` — a PREDEFINED token
 *    (CR 111.10): the name is the whole definition, so the rule reads only
 *    the name, the count and "tapped", and looks the token up in
 *    the engine's one name→spec table (`PREDEFINED_TOKEN_SPECS`). "Tapped"
 *    is the creating effect modifying the token as it is created (CR 111.10:
 *    "The effect that creates a predefined token may also modify or add to
 *    the predefined characteristics"). A name the table does not define
 *    (Vibranium, Incubator) is refused, never read as a creature subtype. The
 *    count is a printed cardinal or the announced X (CR 107.3); "that many",
 *    "half X" and every other count are refused.
 *
 *  - `Create a <Name> Role token attached to <object>` — a ROLE token
 *    (CR 111.10j…r), an Aura that enters attached (CR 303.4i). The Role is
 *    looked up in the engine's Role table (`ROLE_TOKEN_SPECS`); the object is
 *    returned as printed for `effectClause.ts` to read.
 *
 *  - `Create <Name>, a legendary colorless Equipment artifact token with
 *    "<static>" and equip {N}` and `Create a colorless Equipment artifact
 *    token named <Name> with "<static>" and equip {N}` — a named Equipment
 *    token (CR 111.3, CR 301.5). The quoted static is `Equipped creature gets
 *    +P/+T[ and has <keywords>]`; the equip cost is CR 702.6a's.
 *  - `Create X … creature tokens with "This token gets +P/+T for each other
 *    <Subtype> you control," where X is the number of creatures that were
 *    exiled under your opponents' control this turn` — a quoted static on the
 *    created tokens (CR 613.4c).
 *
 *  - `… creature token[s] with [<keywords> and ]"<ability>"[ and
 *    "<ability>"]`, or the same quotes in the next sentence (`It has "…"`,
 *    `They have "…"`) — the abilities the creator gives the token (CR 111.3,
 *    CR 113.1a). Each quote is read by the one reader of quoted abilities
 *    with the token as its host (`quotedAbilityReader.ts`); which of them a
 *    token spec can carry is the lowering's to refuse
 *    (`lowerTokenAbilities.ts`). One quote is a rider with a field of its own:
 *    "This token saddles Mounts and crews Vehicles as though its power were N
 *    greater." (CR 702.122b, CR 702.171c); the crew-only sentence is another
 *    form and stays refused.
 *
 * Singular and plural must agree with the count ("a … token", "two …
 * tokens"): a disagreement is a line we have misread, not a typo to forgive.
 */

import {
    predefinedTokenName,
    roleTokenName,
    type PredefinedTokenName,
    type RoleTokenName,
} from "../../../cards/sharedTokens";
import type { Color, ManaCost } from "../../../cards/types";
import { readManaCost } from "../../manaCost";
import type { KeywordIR } from "../ir";
import type { AmountIR } from "./effectClause";
import { fail, ok, rule, type Rule, type RuleResult } from "../../rule";
import { keywordVocabulary } from "./keywordVocabulary";
import { readNumberWord } from "./quantity";
import { CREATURE_SUBTYPES } from "./subtypes";
import { COLOR_WORDS } from "./targetFilter";
import {
    readAbilityOnHost,
    type AbilityOnHostIR,
    type QuotedHost,
} from "./quotedAbilityReader";
import type { ParseContext } from "../../types";

/** The characteristics a created token is given (CR 111.3). */
export interface TokenIR {
    readonly power: number;
    readonly toughness: number;
    /**
     * CR 105.1 — as printed, in printed order. Empty exactly when the token
     * is printed "colorless" (CR 105.2c).
     */
    readonly colors: readonly Color[];
    /** CR 205.2a — "artifact creature token": the token is an Artifact too. */
    readonly artifact: boolean;
    /** CR 205.3m — creature subtypes, in printed order. Never empty. */
    readonly subtypes: readonly string[];
    readonly keyword: KeywordIR | null;
    /**
     * CR 702.1 — the keywords printed after the first, in printed order
     * ("with flying and vigilance"). Absent when the token has at most one.
     */
    readonly andKeywords?: readonly KeywordIR[];
    /** CR 613.4c — the quoted "This token gets +P/+T for each other <Subtype>
     *  you control". */
    readonly perOther?: PerOtherIR;
    /** CR 702.122b / 702.171c — the quoted rider: the token saddles Mounts
     *  and crews Vehicles as though its power were this much greater. */
    readonly saddleAndCrewBonus?: number;
    /** CR 113.1a — every other quoted ability, as the printed line it would be
     *  on the token. Never empty. */
    readonly abilities?: readonly AbilityOnHostIR[];
}

export interface PerOtherIR {
    readonly power: number;
    readonly toughness: number;
    readonly subtype: string;
}

/** How many tokens (CR 107.1). */
export type TokenCountIR =
    | { readonly kind: "fixed"; readonly value: number }
    /**
     * CR 202.3 / CR 608.2h — "where X is that <noun>'s mana value": the mana
     * value of the object the previous sentence acted on, read as it last
     * existed. `noun` is the printed type word ("creature", "artifact").
     */
    | { readonly kind: "mana-value-of-that"; readonly noun: string }
    /**
     * CR 107.3 — "Create X … tokens" with nothing after it: the X the spell
     * announced (Decree of Justice). The lowering gates it on the site
     * announcing an {X}, exactly as every other effect magnitude is.
     */
    | { readonly kind: "announced-x" }
    /**
     * CR 700.4 + CR 111.7 — "Create a … token for each nontoken creature put
     * into your graveyard from the battlefield this turn": one token per
     * nontoken creature that died into the controller's graveyard this turn.
     */
    | { readonly kind: "nontoken-creatures-to-your-graveyard-this-turn" }
    /** CR 406.2 — "where X is the number of creatures that were exiled under
     *  your opponents' control this turn". */
    | { readonly kind: "creatures-exiled-under-opponents-control-this-turn" }
    | CountedTokensIR;

/** CR 608.2h — one token per member of a set, or X tokens where X
 *  is a count: bound by `countedAmount.ts`, never read here. */
export interface CountedTokensIR {
    readonly kind: "counted";
    readonly amount: AmountIR;
}

/** A creature token the sentence defines characteristic by characteristic. */
export interface CreateDefinedTokenIR {
    readonly count: TokenCountIR;
    readonly token: TokenIR;
    /**
     * CR 508.4 — "… token that's tapped and attacking": the one token enters
     * the battlefield tapped and attacking, its controller choosing what it
     * attacks as it enters.
     */
    readonly tappedAndAttacking?: true;
}

/**
 * CR 111.10 — a predefined token, named: its characteristics are the
 * definition's, never the line's, so the IR carries only the name.
 */
export interface CreatePredefinedTokenIR {
    readonly predefined: PredefinedTokenName;
    /**
     * The printed cardinal ("a" = 1), or CR 107.3's X the
     * ability announced (Treasure Vault's "{X}{X}, {T}, Sacrifice this
     * land: Create X Treasure tokens"), gated by the lowering on a site
     * that announces one.
     */
    readonly count:
        | Extract<TokenCountIR, { kind: "fixed" } | { kind: "announced-x" }>
        | CountedTokensIR;
    /** CR 111.10 — "tapped": the creating effect's own modification. */
    readonly tapped: boolean;
}

/** CR 111.3 + CR 301.5 — a named Equipment token the sentence defines whole. */
export interface CreateEquipmentTokenIR {
    readonly equipment: {
        readonly name: string;
        readonly legendary: boolean;
        readonly power: number;
        readonly toughness: number;
        readonly keywords: readonly KeywordIR[];
        /** CR 702.6a — the token's equip cost. */
        readonly equip: ManaCost;
    };
}

export type CreateTokenIR =
    | CreateDefinedTokenIR
    | CreatePredefinedTokenIR
    | CreateEquipmentTokenIR;

/** What the descriptor words between P/T and "creature" define. */
interface DescribedToken {
    colors: Color[];
    artifact: boolean;
    subtypes: string[];
}

/** The fixed-count form. `with` is the optional tail of keywords and quoted
 *  abilities; the noun is the FIRST "creature token", because a quote may print
 *  another. */
const CREATE_FIXED =
    /^Create (\S+) (\d+)\/(\d+) (.+?) creature (tokens?)(?: with (.+))?$/;
/**
 * CR 508.4 — the rider of ONE fixed-count token put onto the battlefield
 * attacking: "that's" is singular, and the rider names no player, so the
 * token's controller chooses what it attacks. The plural "that are" and an
 * "attacking that player" tail are other forms and stay unread.
 */
const TAPPED_AND_ATTACKING =
    /^(.+ token(?: with .+)?) that's tapped and attacking$/;

/** The X form: X read back off the object the previous sentence acted on. */
const CREATE_X_THAT =
    /^Create X (\d+)\/(\d+) (.+) creature tokens, where X is that (\w+)'s mana value$/;

/** The announced-X form: plural by construction, X is the spell's own {X}. */
const CREATE_X_ANNOUNCED =
    /^Create X (\d+)\/(\d+) (.+?) creature tokens(?: with (.+))?$/;

/** The per-death form: singular by construction ("a … token for each …"). */
const CREATE_FOR_EACH_NONTOKEN_DEATH =
    /^Create a (\d+)\/(\d+) (.+) creature token for each nontoken creature put into your graveyard from the battlefield this turn$/;

/**
 * The predefined form: a capitalised name directly before "token[s]", so a
 * creature token's "1/1" or a colour word never reaches it.
 */
const CREATE_PREDEFINED = /^Create (\S+) (tapped )?([A-Z][a-z]+) (tokens?)$/;

/** CR 111.3 — the legendary form: the name leads ("Create Cragflame, a …"). */
const CREATE_EQUIPMENT_LEGENDARY =
    /^Create ([A-Z][^,"]*), a legendary colorless Equipment artifact token with "([^"]+)" and equip ((?:\{[^}]+\})+)$/;

/** The plain form: the name follows "named". */
const CREATE_EQUIPMENT_NAMED =
    /^Create a colorless Equipment artifact token named ([A-Z][^,"]*?) with "([^"]+)" and equip ((?:\{[^}]+\})+)$/;

const EQUIPPED_STATIC =
    /^Equipped creature gets ([+-]\d+)\/([+-]\d+)(?: and has (.+))?$/;

/** The quoted creature-token static (CR 613.4c). A comma may close it, when the
 *  sentence goes on ("…you control," where X is…). */
const QUOTED_PER_OTHER =
    /^This token gets ([+-]\d+)\/([+-]\d+) for each other ([A-Z][a-z]+) you control[.,]?$/;

/** CR 406.2 — X counted off this turn's exiles. */
const CREATE_X_EXILED =
    /^Create X (\d+)\/(\d+) (.+) creature tokens with ("[^"]*"),? where X is the number of creatures that were exiled under your opponents(?:'|’)s? control this turn$/;

/** CR 702.122b / 702.171c — the Pilot token's rider. */
const QUOTED_POWER_BONUS =
    /^This token saddles Mounts and crews Vehicles as though its power were (\d+) greater\.$/;

const KEYWORDS = keywordVocabulary();

/** "vigilance, trample, and haste" → its keywords, or the reason one is not. */
function readKeywordList(phrase: string): KeywordIR[] | string {
    const out: KeywordIR[] = [];
    for (const word of phrase.split(/, and |, | and /)) {
        const found = KEYWORDS.get(word.toLowerCase());
        if (found === undefined)
            return `"${word}" is not a Mechanics Registry keyword`;
        out.push(found);
    }
    return out;
}

function readEquipment(
    span: string,
    name: string,
    legendary: boolean,
    quoted: string,
    equipText: string
): RuleResult<CreateTokenIR> {
    const buff = quoted.match(EQUIPPED_STATIC);
    if (buff === null) return fail(`"${quoted}" is not a read static`, span);
    let keywords: KeywordIR[] = [];
    if (buff[3] !== undefined) {
        const read = readKeywordList(buff[3]);
        if (typeof read === "string") return fail(read, span);
        keywords = read;
    }
    const equip = readManaCost(equipText);
    if (!equip.ok) return fail(equip.reason, span);
    return ok({
        equipment: {
            name,
            legendary,
            power: Number(buff[1]),
            toughness: Number(buff[2]),
            keywords,
            equip: equip.cost,
        },
    });
}

/** What stands behind "with": the keywords, then the quoted abilities. */
interface WithPhrase {
    readonly keywords?: string;
    readonly quotes: readonly string[];
}

const LAST_QUOTE = /^(?:(.+?),? and )?"([^"]+)"$/;

/** "flying, menace, and "…"" / ""…" and "…"" → its keywords and its quotes. */
function splitWithPhrase(phrase: string): WithPhrase {
    const quotes: string[] = [];
    let rest: string | undefined = phrase;
    while (rest !== undefined) {
        const last: RegExpMatchArray | null = rest.match(LAST_QUOTE);
        if (last === null) break;
        quotes.unshift(last[2]!);
        rest = last[1];
    }
    return { ...(rest !== undefined ? { keywords: rest } : {}), quotes };
}

/**
 * The quoted abilities of one token. Two sentences have a field of their own
 * on the token (the per-other pump and the Pilot's rider); every other quote is
 * read by the shared reader (`quotedAbilityReader.ts`) with the TOKEN as its
 * host, so "this token" and "this creature" name it (CR 113.1a).
 */
function readTokenQuotes(
    quotes: readonly string[],
    host: QuotedHost,
    ctx: ParseContext
): TokenQuotesIR | string {
    let perOther: PerOtherIR | undefined;
    let saddleAndCrewBonus: number | undefined;
    const abilities: AbilityOnHostIR[] = [];
    for (const quote of quotes) {
        const per = quote.match(QUOTED_PER_OTHER);
        const bonus = quote.match(QUOTED_POWER_BONUS);
        if (per !== null) {
            const subtype = per[3]!;
            if (!CREATURE_SUBTYPES.has(subtype))
                return `"${subtype}" is not a creature type`;
            if (perOther !== undefined) return "two per-other pumps on a token";
            perOther = {
                power: Number(per[1]),
                toughness: Number(per[2]),
                subtype,
            };
        } else if (bonus !== null) {
            if (saddleAndCrewBonus !== undefined)
                return "two crew riders on a token";
            saddleAndCrewBonus = Number(bonus[1]);
        } else {
            const read = readAbilityOnHost(quote, host, ctx);
            if (!read.ok) return read.reason;
            abilities.push(read.value);
        }
    }
    return {
        ...(perOther !== undefined ? { perOther } : {}),
        ...(saddleAndCrewBonus !== undefined ? { saddleAndCrewBonus } : {}),
        ...(abilities.length > 0 ? { abilities } : {}),
    };
}

/**
 * "<colour>[ and <colour>] <Subtype>…[ artifact]" or "colorless <Subtype>…
 * artifact" —
 * the words between P/T and "creature". Returns the reason as a string when a
 * word has no place.
 */
function readDescriptor(
    words: string,
    colorlessCreature = false
): DescribedToken | string {
    const parts = words.split(" ");
    if (parts[0] === "colorless")
        return readColorless(parts, colorlessCreature);
    const first = COLOR_WORDS.get(parts[0]!);
    if (first === undefined) return `"${parts[0]}" is not a colour`;
    const colors: Color[] = [first];
    let at = 1;
    if (parts[1] === "and") {
        const second = COLOR_WORDS.get(parts[2] ?? "");
        if (second === undefined) return `"${parts[2]}" is not a colour`;
        colors.push(second);
        at = 3;
    }
    // CR 205.2a + CR 111.3 — "<colour> <Subtype>… artifact creature token":
    // a coloured token that is an artifact too (General Ferrous Rokiric's
    // "4/4 red and white Golem artifact creature token"). The type word sits
    // after the subtypes, exactly where the colorless form prints it.
    const artifact = parts[parts.length - 1] === "artifact";
    const subtypes = readSubtypes(
        artifact ? parts.slice(at, -1) : parts.slice(at)
    );
    if (typeof subtypes === "string") return subtypes;
    return { colors, artifact, subtypes };
}

/**
 * CR 105.2c + CR 205.2a — "colorless <Subtype>… artifact", and where the caller
 * reads one (`creature`), the colorless token that is no artifact: "colorless"
 * is the absence of colour on either.
 */
function readColorless(
    parts: readonly string[],
    creature: boolean
): DescribedToken | string {
    const artifact = parts[parts.length - 1] === "artifact";
    if (!artifact && !creature)
        return '"colorless" is read only on an artifact creature token here';
    const subtypes = readSubtypes(
        artifact ? parts.slice(1, -1) : parts.slice(1)
    );
    if (typeof subtypes === "string") return subtypes;
    return { colors: [], artifact, subtypes };
}

/** CR 205.3m — every word a creature type, and at least one. */
function readSubtypes(subtypes: readonly string[]): string[] | string {
    if (subtypes.length === 0) return "a creature token needs a subtype";
    for (const subtype of subtypes)
        if (!CREATURE_SUBTYPES.has(subtype))
            return `"${subtype}" is not a creature type`;
    return [...subtypes];
}

/** The quoted abilities a token is given: the three fields they fill. */
export type TokenQuotesIR = Pick<
    TokenIR,
    "perOther" | "saddleAndCrewBonus" | "abilities"
>;

const TOKEN_FOLLOW_UP = /^(It has|They have) (".+")$/;

/** What a bare token may be called inside its own quote. */
const TOKEN_NOUNS = ["token", "permanent", "creature"] as const;

/**
 * CR 111.3 — "Create two 0/1 colorless Eldrazi Spawn creature tokens. They have
 * "…"": the older printing of 'tokens with "…"', a sentence of its own. Only
 * the abilities are read here; `assembleSentences` puts them on the token the
 * sentence before created. `null` = not that sentence.
 */
export function readTokenFollowUp(
    span: string,
    ctx: ParseContext
): RuleResult<{
    readonly plural: boolean;
    readonly quotes: TokenQuotesIR;
}> | null {
    const match = span.match(TOKEN_FOLLOW_UP);
    if (match === null) return null;
    const { keywords, quotes } = splitWithPhrase(match[2]!);
    if (keywords !== undefined)
        return fail(`"${keywords}" is not a quoted ability`, span);
    const read = readTokenQuotes(
        quotes,
        { types: ["Creature"], nouns: TOKEN_NOUNS },
        ctx
    );
    if (typeof read === "string") return fail(read, span);
    return ok({ plural: match[1] === "They have", quotes: read });
}

/** The creation `quotes` belong to with those abilities on it, or `null` when
 *  the sentence before created no such token, disagrees with the pronoun in
 *  number, or already gave it quoted abilities. */
export function withTokenQuotes(
    created: CreateTokenIR,
    plural: boolean,
    quotes: TokenQuotesIR
): CreateDefinedTokenIR | null {
    if (!("token" in created)) return null;
    const { count, token } = created;
    if ((count.kind === "fixed" && count.value === 1) === plural) return null;
    if (
        token.abilities !== undefined ||
        token.perOther !== undefined ||
        token.saddleAndCrewBonus !== undefined
    )
        return null;
    return { ...created, token: { ...token, ...quotes } };
}

function readToken(
    power: string,
    toughness: string,
    descriptor: string,
    withPhrase: string | undefined,
    ctx: ParseContext
): TokenIR | string {
    const { keywords: keywordPhrase, quotes } =
        withPhrase === undefined
            ? { keywords: undefined, quotes: [] }
            : splitWithPhrase(withPhrase);
    const described = readDescriptor(descriptor, true);
    if (typeof described === "string") return described;
    let keyword: KeywordIR | null = null;
    let andKeywords: KeywordIR[] = [];
    if (keywordPhrase !== undefined) {
        const read = readKeywordList(keywordPhrase);
        if (typeof read === "string") return read;
        keyword = read[0]!;
        andKeywords = read.slice(1);
    }
    const quoted = readTokenQuotes(
        quotes,
        {
            types: described.artifact ? ["Artifact", "Creature"] : ["Creature"],
            nouns: [
                ...TOKEN_NOUNS,
                ...(described.artifact ? ["artifact"] : []),
            ],
        },
        ctx
    );
    if (typeof quoted === "string") return quoted;
    return {
        power: Number(power),
        toughness: Number(toughness),
        colors: described.colors,
        artifact: described.artifact,
        subtypes: described.subtypes,
        keyword,
        ...(andKeywords.length > 0 ? { andKeywords } : {}),
        ...quoted,
    };
}

/** CR 111.1 — "Create <count> P/T <colours> <Subtypes> [artifact] creature token(s)…". */
export const createTokenRule: Rule<CreateTokenIR> = rule<CreateTokenIR>(
    "create token",
    (span, rawCtx) => {
        const ctx = rawCtx as ParseContext;
        const legendary = span.match(CREATE_EQUIPMENT_LEGENDARY);
        if (legendary !== null)
            return readEquipment(
                span,
                legendary[1]!,
                true,
                legendary[2]!,
                legendary[3]!
            );
        const named = span.match(CREATE_EQUIPMENT_NAMED);
        if (named !== null)
            return readEquipment(span, named[1]!, false, named[2]!, named[3]!);
        const exiled = span.match(CREATE_X_EXILED);
        if (exiled !== null) {
            const token = readToken(
                exiled[1]!,
                exiled[2]!,
                exiled[3]!,
                exiled[4]!,
                ctx
            );
            if (typeof token === "string") return fail(token, span);
            if (token.artifact)
                return fail('"artifact" is not read on this X token', span);
            return ok({
                count: {
                    kind: "creatures-exiled-under-opponents-control-this-turn" as const,
                },
                token,
            });
        }
        const predefined = span.match(CREATE_PREDEFINED);
        if (predefined !== null) return readPredefined(span, predefined);
        const x = span.match(CREATE_X_THAT);
        if (x !== null) {
            const token = readToken(x[1]!, x[2]!, x[3]!, undefined, ctx);
            if (typeof token === "string") return fail(token, span);
            // CR 205.2a — an artifact token reads here too (Deliver from
            // Chaos's "X 1/1 colorless Borg artifact creature tokens").
            return ok({
                count: { kind: "mana-value-of-that" as const, noun: x[4]! },
                token,
            });
        }
        const announced = span.match(CREATE_X_ANNOUNCED);
        if (announced !== null) {
            const token = readToken(
                announced[1]!,
                announced[2]!,
                announced[3]!,
                announced[4],
                ctx
            );
            if (typeof token === "string") return fail(token, span);
            return ok({ count: { kind: "announced-x" as const }, token });
        }
        const perDeath = span.match(CREATE_FOR_EACH_NONTOKEN_DEATH);
        if (perDeath !== null) {
            const token = readToken(
                perDeath[1]!,
                perDeath[2]!,
                perDeath[3]!,
                undefined,
                ctx
            );
            if (typeof token === "string") return fail(token, span);
            // No corpus card prints an artifact token in this shape, so none
            // is read.
            if (token.artifact)
                return fail(
                    '"artifact" is not read on a per-death token count',
                    span
                );
            return ok({
                count: {
                    kind: "nontoken-creatures-to-your-graveyard-this-turn" as const,
                },
                token,
            });
        }
        const attacking = span.match(TAPPED_AND_ATTACKING);
        const fixed = (attacking?.[1] ?? span).match(CREATE_FIXED);
        if (fixed === null) return fail("not a token creation", span);
        const count = readNumberWord(fixed[1]!);
        if (count === null || count < 1)
            return fail(`"${fixed[1]}" is not a count`, span);
        if ((count === 1) !== (fixed[5] === "token"))
            return fail(
                `"${fixed[1]}" does not agree with "${fixed[5]}"`,
                span
            );
        const token = readToken(fixed[2]!, fixed[3]!, fixed[4]!, fixed[6], ctx);
        if (typeof token === "string") return fail(token, span);
        return ok({
            count: { kind: "fixed" as const, value: count },
            token,
            ...(attacking !== null
                ? { tappedAndAttacking: true as const }
                : {}),
        });
    }
);

/**
 * CR 111.10 — "Create <count> [tapped] <Name> token[s]": the name must be one
 * the engine defines, the count a printed cardinal agreeing with "token[s]".
 */
function readPredefined(
    span: string,
    match: RegExpMatchArray
): RuleResult<CreateTokenIR> {
    const name = predefinedTokenName(match[3]!);
    if (name === null)
        return fail(
            `"${match[3]}" is not a predefined token the engine defines`,
            span
        );
    const tapped = match[2] !== undefined;
    // CR 107.3 — "Create X <Name> tokens": plural by construction.
    if (match[1] === "X") {
        if (match[4] !== "tokens")
            return fail('"X" does not agree with "token"', span);
        return ok({
            predefined: name,
            count: { kind: "announced-x" as const },
            tapped,
        });
    }
    const count = readNumberWord(match[1]!);
    if (count === null || count < 1)
        return fail(`"${match[1]}" is not a count`, span);
    if ((count === 1) !== (match[4] === "token"))
        return fail(`"${match[1]}" does not agree with "${match[4]}"`, span);
    return ok({
        predefined: name,
        count: { kind: "fixed" as const, value: count },
        tapped,
    });
}

const CREATE_ROLE = /^Create a (.+) Role token attached to (.+)$/;

/**
 * CR 111.10k + CR 303.4i — "Create a <Name> Role token attached to <object>":
 * the Role must be one the engine defines, the object is left for the caller's
 * subject rule. `null` = not a Role sentence.
 */
export function roleTokenRule(span: string): RuleResult<{
    readonly role: RoleTokenName;
    readonly object: string;
}> | null {
    const match = span.match(CREATE_ROLE);
    if (match === null) return null;
    const role = roleTokenName(match[1]!);
    if (role === null)
        return fail(`"${match[1]}" is not a Role the engine defines`, span);
    return ok({ role, object: match[2]! });
}

/**
 * CR 607.2a + CR 608.2h + CR 111.2 — "The exiled card's owner creates an X/X
 * <colour> <Subtype…> creature token, where X is the mana value of the exiled
 * card": a single token whose creator and size both come from the card the
 * linked exile instruction exiled. The token reads only colours and subtypes;
 * an artifact token, a keyword, a count, or any other source of X is a
 * neighbour no corpus card prints, refused.
 */
const LINKED_EXILE_TOKEN =
    /^The exiled card(?:'|’)s owner creates an X\/X (.+) creature token, where X is the mana value of the exiled card$/;

/** The characteristics of the linked exile's token, X/X aside. */
export interface LinkedExileTokenIR {
    readonly colors: readonly Color[];
    readonly subtypes: readonly string[];
}

export const linkedExileTokenRule: Rule<LinkedExileTokenIR> =
    rule<LinkedExileTokenIR>("linked exile token", (span) => {
        const match = span.match(LINKED_EXILE_TOKEN);
        if (match === null)
            return fail("not the linked exile's owner creating a token", span);
        const described = readDescriptor(match[1]!);
        if (typeof described === "string") return fail(described, span);
        if (described.artifact)
            return fail(
                '"artifact" is not read on the linked exile\'s token',
                span
            );
        return ok({
            colors: described.colors,
            subtypes: described.subtypes,
        });
    });

/**
 * CR 701.16a — "Investigate" means "Create a Clue token": the keyword action
 * is the predefined-token form with the name fixed to Clue (CR 111.10f), so
 * it reads into the very {@link CreatePredefinedTokenIR} "Create a Clue
 * token" does and lowers through the one name→spec table — never a second
 * copy of the Clue spec.
 *
 * Accepted: "Investigate" (one Clue), "Investigate twice", "Investigate
 * <cardinal> times" (three or more — two is printed "twice"), and
 * "Investigate X times" with nothing after it (CR 107.3's announced X, gated
 * by the lowering on a site that announces one). Every other count — "for
 * each …", "that many times", "X times, where X is …" — is refused.
 */
const INVESTIGATE = /^Investigate(?: (twice|(\S+) times))?$/;

export const investigateRule: Rule<CreatePredefinedTokenIR> =
    rule<CreatePredefinedTokenIR>("investigate", (span) => {
        const match = span.match(INVESTIGATE);
        if (match === null) return fail("not an investigate", span);
        const clue = predefinedTokenName("Clue");
        if (clue === null)
            return fail(
                '"Clue" is not a predefined token the engine defines',
                span
            );
        if (match[1] === undefined)
            return ok({
                predefined: clue,
                count: { kind: "fixed" as const, value: 1 },
                tapped: false,
            });
        if (match[1] === "twice")
            return ok({
                predefined: clue,
                count: { kind: "fixed" as const, value: 2 },
                tapped: false,
            });
        if (match[2] === "X")
            return ok({
                predefined: clue,
                count: { kind: "announced-x" as const },
                tapped: false,
            });
        const count = readNumberWord(match[2]!);
        if (count === null || count < 3)
            return fail(
                `"${match[2]} times" is not an investigate count`,
                span
            );
        return ok({
            predefined: clue,
            count: { kind: "fixed" as const, value: count },
            tapped: false,
        });
    });
