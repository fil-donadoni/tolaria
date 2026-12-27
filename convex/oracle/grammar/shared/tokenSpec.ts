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
 *  - `Create <count> P/T colorless <Subtype…> artifact creature token[s][ with
 *    <keyword>]` — CR 105.2c: "colorless" is the ABSENCE of colour, an empty
 *    colour list (`colors: []`), not a missing one and not a sixth colour.
 *    "artifact creature" is the token's type list (CR 205.2a, CR 111.3 — a
 *    token has the card types its creator prints and no others): the rule
 *    reads the two together, because a colorless non-artifact creature token
 *    is a form no fixture pins yet.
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
 *  - `Create <count> P/T colorless <Subtype…> creature token[s] with "This
 *    token saddles Mounts and crews Vehicles as though its power were N
 *    greater."` — the Pilot token's rider (CR 702.122b, CR 702.171c). The one
 *    form reading a colorless NON-artifact creature token: the rider is what
 *    pins it. The crew-only sentence is another form and stays refused.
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
import { fail, ok, rule, type Rule, type RuleResult } from "../../rule";
import { keywordVocabulary } from "./keywordVocabulary";
import { readNumberWord } from "./quantity";
import { CREATURE_SUBTYPES } from "./subtypes";
import { COLOR_WORDS } from "./targetFilter";

/** The characteristics a created token is given (CR 111.3). */
export interface TokenIR {
    readonly power: number;
    readonly toughness: number;
    /**
     * CR 105.1 — as printed, in printed order. Empty exactly when the token
     * is printed "colorless" (CR 105.2c), and then `artifact` is true.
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
    | { readonly kind: "creatures-exiled-under-opponents-control-this-turn" };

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
        /** CR 122.1 + CR 608.2h — "a … token for each <kind> counter on it",
         *  "it" the object whose departure fired the trigger. */
        | { readonly kind: "counters-on-it"; readonly counter: string };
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

/** The fixed-count form. `with` is the optional keyword tail. */
const CREATE_FIXED =
    /^Create (\S+) (\d+)\/(\d+) (.+) creature (tokens?)(?: with (.+))?$/;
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
    /^Create X (\d+)\/(\d+) (.+) creature tokens(?: with (.+))?$/;

/** The per-death form: singular by construction ("a … token for each …"). */
const CREATE_FOR_EACH_NONTOKEN_DEATH =
    /^Create a (\d+)\/(\d+) (.+) creature token for each nontoken creature put into your graveyard from the battlefield this turn$/;

/**
 * The predefined form: a capitalised name directly before "token[s]", so a
 * creature token's "1/1" or a colour word never reaches it.
 */
const CREATE_PREDEFINED = /^Create (\S+) (tapped )?([A-Z][a-z]+) (tokens?)$/;

/** The per-counter form: singular by construction. */
const CREATE_PREDEFINED_PER_COUNTER =
    /^Create a (tapped )?([A-Z][a-z]+) token for each (\S+) counter on it$/;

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
    /^"This token gets ([+-]\d+)\/([+-]\d+) for each other ([A-Z][a-z]+) you control[.,]?"$/;

/** CR 406.2 — X counted off this turn's exiles. */
const CREATE_X_EXILED =
    /^Create X (\d+)\/(\d+) (.+) creature tokens with ("[^"]*"),? where X is the number of creatures that were exiled under your opponents(?:'|’)s? control this turn$/;

/** The rider form: a colorless creature token with a quoted ability. */
const CREATE_COLORLESS_QUOTED =
    /^Create (\S+) (\d+)\/(\d+) colorless (.+) creature (tokens?) with ("[^"]*")$/;

/** CR 702.122b / 702.171c — the Pilot token's rider. */
const QUOTED_POWER_BONUS =
    /^"This token saddles Mounts and crews Vehicles as though its power were (\d+) greater\."$/;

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

/** The token with its quoted per-other static, or the reason it is not read. */
function readQuotedToken(
    power: string,
    toughness: string,
    descriptor: string,
    quoted: string
): TokenIR | string {
    const match = quoted.match(QUOTED_PER_OTHER);
    if (match === null) return `"${quoted}" is not a read token static`;
    const subtype = match[3]!;
    if (!CREATURE_SUBTYPES.has(subtype))
        return `"${subtype}" is not a creature type`;
    const token = readToken(power, toughness, descriptor, undefined);
    if (typeof token === "string") return token;
    return {
        ...token,
        perOther: {
            power: Number(match[1]),
            toughness: Number(match[2]),
            subtype,
        },
    };
}

/**
 * "<colour>[ and <colour>] <Subtype>…[ artifact]" or "colorless <Subtype>…
 * artifact" —
 * the words between P/T and "creature". Returns the reason as a string when a
 * word has no place.
 */
function readDescriptor(words: string): DescribedToken | string {
    const parts = words.split(" ");
    if (parts[0] === "colorless") return readColorlessArtifact(parts);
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

/** CR 105.2c + CR 205.2a — "colorless <Subtype>… artifact". */
function readColorlessArtifact(
    parts: readonly string[]
): DescribedToken | string {
    if (parts[parts.length - 1] !== "artifact")
        return '"colorless" is read only on an artifact creature token';
    const subtypes = readSubtypes(parts.slice(1, -1));
    if (typeof subtypes === "string") return subtypes;
    return { colors: [], artifact: true, subtypes };
}

/** CR 205.3m — every word a creature type, and at least one. */
function readSubtypes(subtypes: readonly string[]): string[] | string {
    if (subtypes.length === 0) return "a creature token needs a subtype";
    for (const subtype of subtypes)
        if (!CREATURE_SUBTYPES.has(subtype))
            return `"${subtype}" is not a creature type`;
    return [...subtypes];
}

function readToken(
    power: string,
    toughness: string,
    descriptor: string,
    keywordPhrase: string | undefined
): TokenIR | string {
    const described = readDescriptor(descriptor);
    if (typeof described === "string") return described;
    let keyword: KeywordIR | null = null;
    let andKeywords: KeywordIR[] = [];
    if (keywordPhrase !== undefined) {
        const read = readKeywordList(keywordPhrase);
        if (typeof read === "string") return read;
        keyword = read[0]!;
        andKeywords = read.slice(1);
    }
    return {
        power: Number(power),
        toughness: Number(toughness),
        colors: described.colors,
        artifact: described.artifact,
        subtypes: described.subtypes,
        keyword,
        ...(andKeywords.length > 0 ? { andKeywords } : {}),
    };
}

/** CR 111.3 — the colorless token whose only ability is the quoted rider. */
function readRiderToken(
    span: string,
    match: RegExpMatchArray
): RuleResult<CreateTokenIR> {
    const quoted = match[6]!;
    const rider = quoted.match(QUOTED_POWER_BONUS);
    if (rider === null)
        return fail(`${quoted} is not a read token ability`, span);
    const count = readNumberWord(match[1]!);
    if (count === null) return fail(`"${match[1]}" is not a count`, span);
    if ((count === 1) !== (match[5] === "token"))
        return fail("count and noun disagree in number", span);
    const subtypes = readSubtypes(match[4]!.split(" "));
    if (typeof subtypes === "string") return fail(subtypes, span);
    return ok({
        count: { kind: "fixed" as const, value: count },
        token: {
            power: Number(match[2]),
            toughness: Number(match[3]),
            colors: [],
            artifact: false,
            subtypes,
            keyword: null,
            saddleAndCrewBonus: Number(rider[1]),
        },
    });
}

/** CR 111.1 — "Create <count> P/T <colours> <Subtypes> [artifact] creature token(s)…". */
export const createTokenRule: Rule<CreateTokenIR> = rule<CreateTokenIR>(
    "create token",
    (span) => {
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
            const token = readQuotedToken(
                exiled[1]!,
                exiled[2]!,
                exiled[3]!,
                exiled[4]!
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
        const colorless = span.match(CREATE_COLORLESS_QUOTED);
        if (colorless !== null) return readRiderToken(span, colorless);
        const predefined = span.match(CREATE_PREDEFINED);
        if (predefined !== null) return readPredefined(span, predefined);
        const perCounter = span.match(CREATE_PREDEFINED_PER_COUNTER);
        if (perCounter !== null) {
            const name = predefinedTokenName(perCounter[2]!);
            if (name === null)
                return fail(
                    `"${perCounter[2]}" is not a predefined token the engine defines`,
                    span
                );
            return ok({
                predefined: name,
                count: {
                    kind: "counters-on-it" as const,
                    counter: perCounter[3]!,
                },
                tapped: perCounter[1] !== undefined,
            });
        }
        const x = span.match(CREATE_X_THAT);
        if (x !== null) {
            const token = readToken(x[1]!, x[2]!, x[3]!, undefined);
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
                announced[4]
            );
            if (typeof token === "string") return fail(token, span);
            // No corpus card prints an announced-X artifact token, so no
            // fixture pins it: refused, not read by leakage.
            if (token.artifact)
                return fail('"artifact" is not read on an X-count token', span);
            return ok({ count: { kind: "announced-x" as const }, token });
        }
        const perDeath = span.match(CREATE_FOR_EACH_NONTOKEN_DEATH);
        if (perDeath !== null) {
            const token = readToken(
                perDeath[1]!,
                perDeath[2]!,
                perDeath[3]!,
                undefined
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
        const token = readToken(fixed[2]!, fixed[3]!, fixed[4]!, fixed[6]);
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
