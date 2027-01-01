/**
 * Shared sub-grammar: OBJECT DESCRIPTOR and TARGET FILTER (CR 109.1, CR 115.1).
 *
 * This is the single highest-value sub-grammar to get RIGHT rather than early.
 * The competitor's audit (PRD #2693) lists "dropped trailing filter" as its
 * largest silent-misparse bucket, and that is exactly this rule read
 * permissively: "target creature" matches a prefix of "target creature you
 * don't control", and the difference is the whole card.
 *
 * ── Descriptor first, target second ────────────────────────────────────────
 *
 * The phrase this file parses is NOT "the thing after the word target". It is
 * the DESCRIPTOR — the noun phrase that names a set of objects — and Oracle
 * text puts the same descriptor in at least four places:
 *
 *     "Destroy target nonbasic land."          → a target requirement
 *     "Sacrifice a creature: ..."              → an activation cost's filter
 *     "for each Goblin you control"            → a counted set (#2698)
 *     "Creatures you control get +1/+1."       → a static effect's scope (#2700)
 *
 * Building the descriptor against the target site alone is how the four later
 * slots each end up re-cutting it. So `descriptorRule` is the primitive and
 * `targetFilterRule` is a thin wrapper that adds the word "target" and a count;
 * `permanentFilterFromDescriptor` is the second consumer today (cost.ts), and
 * #2698–#2700 get the same rule unchanged.
 *
 * ── All-consuming, with a unique split ─────────────────────────────────────
 *
 * A descriptor is `[adjective]* noun[-or-list] [qualifier]*`, which no
 * separator-splitting combinator in `rule.ts` expresses. It is parsed here by
 * peeling known qualifier SUFFIXES off the end and then choosing the split
 * between adjectives and noun — and the split is required to be UNIQUE, for the
 * same reason `oneOf` requires a unique alternative: two viable readings of a
 * noun phrase is an ambiguity in the grammar, not a coin flip to resolve by
 * position. Every token must be consumed by an adjective, the noun or a
 * qualifier; a token nothing claims fails the descriptor, which is what keeps
 * "target creature you don't control" from being read as "target creature".
 *
 * The uniqueness branch is watched, not merely asserted: no phrase in the
 * shipped vocabulary can reach it, so `descriptorRuleWith` takes the two token
 * readers as a PARAMETER and the test injects a pair that makes two readings
 * possible — the same seam, for the same reason, as `routeLineWith` in
 * `grammar/router.ts`.
 */

import {
    MATERIALISED_FILTER_FIELDS,
    STATIC_FILTER_FIELDS,
} from "../../../cards/compiledStatics";
import { PERMANENT_TYPES } from "../../../cards/types";
import type {
    CardSupertype,
    CardType,
    Color,
    EffectCardFilter,
    EffectChoiceSuperlative,
    PermanentFilter,
    TypeOrSubtypeFilter,
    TargetRequirement,
} from "../../../cards/types";
import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { SELF_MARKER } from "../../normalize";
import { keywordVocabulary } from "./keywordVocabulary";
import {
    ARTIFACT_SUBTYPES,
    CREATURE_SUBTYPES,
    ENCHANTMENT_SUBTYPES,
    OUTLAW_SUBTYPES,
    isPermanentSubtype,
    singularOfPermanentSubtype,
    LAND_SUBTYPES,
    PLANESWALKER_TYPES,
} from "./subtypes";
import { readSubtypeList } from "./subtypeList";

export const TARGET_FILTER = "target filter";
export const DESCRIPTOR = "object descriptor";

/**
 * What a descriptor phrase means, in terms close to the sentence.
 *
 * Deliberately NOT a `TargetRequirement`: the same phrase becomes a target
 * requirement at one site and a `PermanentFilter` at another, and the two have
 * different field names for the same idea (`subtypeFilter` vs `subtypes`). The
 * IR is the shared middle both are derived from.
 */
export interface DescriptorIR {
    /** A player descriptor ("player", "opponent") rather than an object one. */
    readonly player?: "any" | "opponent";
    /** CR 115.4 — "any target": any creature, player, planeswalker or battle. */
    readonly anyTarget?: true;
    readonly types?: readonly CardType[];
    readonly subtypes?: readonly string[];
    /** A noun or-list mixing card types and subtypes ("creature or Vehicle"):
     *  a union, in place of `types` and `subtypes`, which the consumers AND.
     *  Only `targetDescriptorRule` reads one, and it lowers only to a
     *  `TargetRequirement`; every other reader refuses the list. */
    readonly typeOrSubtype?: TypeOrSubtypeFilter;
    /** `subtypes` came from ONE printed "and" / "and/or" list ("Squirrels, Bats,
     *  Lizards, and Rats"): an object with ANY of them, never a stack of
     *  adjectives an object must have ALL of ("Elf Warriors"). Only
     *  `countedDescriptorRule` reads one; every other reader refuses the list,
     *  and a consumer that names its fields refuses the mark. */
    readonly subtypeUnion?: true;
    /** CR 205.3m (issue #3721) — "of that type" / "of the chosen type": the
     *  subtype is not printed, it is whatever a `Choose a creature type.`
     *  sentence EARLIER IN THE SAME line picked. Kept as a marker rather than
     *  a subtype string because the grammar has no value to put there; the
     *  lowering turns it into the `{ ref }` form of `EffectCardFilter.subtype`
     *  (Luminescent Rain, Tsabo's Decree). Mutually exclusive with `subtypes`
     *  — a descriptor cannot be both "of that type" and "Goblin". */
    readonly chosenType?: true;
    readonly supertypes?: readonly CardSupertype[];
    readonly excludeTypes?: readonly CardType[];
    readonly excludeSubtypes?: readonly string[];
    readonly excludeSupertypes?: readonly CardSupertype[];
    readonly colors?: readonly Color[];
    readonly excludeColors?: readonly Color[];
    /** CR 105.2b — "multicolored": two or more colours. A colour COUNT, not a
     *  colour (CR 105.4), so it sits beside `colors` rather than inside it; the lowering
     *  turns it into `colorCountAtLeast: 2`. Read live (layer 5), so only the
     *  sites that read live colours admit it. */
    readonly multicolored?: true;
    /** CR 105.2a — "monocolored": exactly one colour. The same COUNT at
     *  another bound; only a `TargetRequirement` carries an upper one, so
     *  every filter site refuses it. Never beside `multicolored`. */
    readonly monocolored?: true;
    /** CR 111.1 — "nontoken": a permanent represented by a card, not a token.
     *  Not a characteristic (CR 109.3 lists none of it), so it sits beside
     *  the type and colour clauses rather than inside them; the permanent
     *  filter turns it into `isToken: false`. */
    readonly nontoken?: true;
    /** CR 111.1 — the noun "token": a permanent that is a token, not a card
     *  (`isToken: true`). Positive twin of `nontoken`; the two never meet. */
    readonly token?: true;
    readonly controller?: "you" | "opponent";
    /** CR 201.5 — "other creatures" / "creature other than this creature": the
     *  set without the SOURCE object itself. A reference, not a type filter, so
     *  it sits beside the clauses and each converter either encodes it
     *  (`excludeSource`, the flag the hand-written catalogue uses) or refuses. */
    readonly excludeSource?: true;
    /** CR 601.2c — "other than that creature": the permanent the trigger head
     *  saw become a target (`TargetRequirement.excludeEventObject`). */
    readonly excludeHeadTarget?: true;
    readonly tapped?: "tapped" | "untapped";
    /** Several are an OR. "tapped" is a member only inside a printed
     *  disjunction ("attacking or tapped"); alone it is `tapped`. */
    readonly combatRole?: readonly ("attacking" | "blocking" | "tapped")[];
    readonly requireAbility?: string;
    readonly excludeAbility?: string;
    readonly powerFilter?: { readonly min?: number; readonly max?: number };
    readonly toughnessFilter?: { readonly min?: number; readonly max?: number };
    /** CR 208.1 — "with power or toughness N or greater / less": ONE of the
     *  two values inside the bound, a disjunction `powerFilter` and
     *  `toughnessFilter` (each a conjunct) cannot say. Only the target reader
     *  lowers it (`TargetRequirement.powerOrToughnessFilter`). */
    readonly powerOrToughnessFilter?: {
        readonly min?: number;
        readonly max?: number;
    };
    readonly mvFilter?: {
        readonly min?: number;
        /** CR 107.3 — a number, or "X" for "with mana value X or less": the
         *  X the ability's own cost announced, resolved when the target is
         *  chosen. */
        readonly max?: number | "X";
        /** CR 107.3 — "with mana value X": the X the ability's own cost
         *  announced, resolved when the target is chosen. Or CR 122.1 — the
         *  source's counter tally ("equal to the number of coin counters on
         *  this artifact"). */
        readonly equals?: "X" | { sourceCounters: string };
    };
    /** CR 202.3 — "with lesser mana value": less than that of the permanent the
     *  trigger head saw enter or die (`TargetRequirement.mvBelowEventObject`).
     *  Only `targetDescriptorRule` reads it: a target is the only thing that
     *  can carry the comparison. Never beside `mvFilter`. */
    readonly mvBelowHeadObject?: true;
    /** CR 120.3 — "that was dealt damage this turn": a look-back at the
     *  permanent's own damage history (`TargetRequirement.dealtDamageThisTurn`).
     *  Only the target reader lowers it; every other reader refuses it. */
    readonly dealtDamageThisTurn?: true;
    /** CR 400.1 — the zone the described objects live in. Absent = battlefield. */
    readonly zone?: "graveyard";
    /** Whose graveyard, when `zone` is set (CR 115.2 "from your graveyard"). */
    readonly zoneOwner?: "you" | "any";
    /** CR 404.1 — "from a single graveyard": every described card comes from
     *  ONE graveyard (one owner), whichever it is. Needs a plural count. */
    readonly singleZone?: true;
    /** True when the noun was "card" — an object in a non-battlefield zone. */
    readonly card?: true;
    /** Plural noun ("creatures"); the caller decides whether that is legal. */
    readonly plural?: true;
}

// ── Vocabulary ─────────────────────────────────────────────────────────────

/** CR 105.1 — the five colour words, as the Oracle prints them. */
export const COLOR_WORDS: ReadonlyMap<string, Color> = new Map([
    ["white", "W"],
    ["blue", "U"],
    ["black", "B"],
    ["red", "R"],
    ["green", "G"],
]);

/** CR 205.2a — the noun spelling of each card type, singular/plural. */
export const TYPE_NOUNS: ReadonlyMap<string, readonly CardType[]> = new Map<
    string,
    readonly CardType[]
>([
    ["creature", ["Creature"]],
    ["artifact", ["Artifact"]],
    ["enchantment", ["Enchantment"]],
    ["land", ["Land"]],
    ["planeswalker", ["Planeswalker"]],
    // CR 205.2a lists instant and sorcery beside the permanent types, and a
    // descriptor over CARDS reaches them: "sorcery spells" is read here as
    // "sorcery cards" (CR 109.2 — a spell is a card on the stack), which is
    // the only way the cast-permission and cost-modifier frames can name the
    // class Hypersonic Dragon ("You may cast sorcery spells as though they had
    // flash.") and Squeeze ("Sorcery spells cost {3} more to cast.") print. A
    // UNION of the two ("Instant and sorcery spells … cost {1} less") is still
    // refused — by name now, for having no encoding, rather than for a noun
    // the grammar did not know. On the
    // BATTLEFIELD the two nouns describe nothing, which is harmless: a filter
    // for a type no permanent can have matches nothing rather than too much.
    ["instant", ["Instant"]],
    ["sorcery", ["Sorcery"]],
    // CR 300.1 / 110.1 — "permanent" names every permanent card type, not a
    // type of its own. Read narrowly it silently shrinks a removal spell.
    ["permanent", PERMANENT_TYPES],
]);

const SUPERTYPE_WORDS: ReadonlyMap<string, CardSupertype> = new Map([
    ["basic", "Basic"],
    ["legendary", "Legendary"],
    ["snow", "Snow"],
    ["world", "World"],
]);

function plural(word: string): string | null {
    return word.endsWith("s") ? word.slice(0, -1) : null;
}

/**
 * Nouns Oracle text uses for "the object this ability is printed on".
 *
 * Modern templating writes "this creature" / "this artifact"; older wordings
 * (and the gold fixtures reconstructed from them) name the card, which
 * `normalize.ts` has already replaced with `{self}`. Both are the same referent
 * and both are accepted; a noun outside the table is refused rather than
 * assumed to be self, because "this creature" and "that creature" differ by one
 * word and by the whole meaning.
 */
const SELF_NOUNS: ReadonlySet<string> = new Set([
    "creature",
    "artifact",
    "enchantment",
    "land",
    "planeswalker",
    "permanent",
    "card",
    "token",
    "Aura",
    "Equipment",
    "Vehicle",
    // CR 205.3g — Spacecraft is an artifact type; its lines name the source
    // "this Spacecraft" whether or not it is a creature yet (CR 702.184).
    "Spacecraft",
    "Class",
    "Case",
    // CR 205.3h — a chapter line names its source by the subtype.
    "Saga",
]);

/** True when the span names the source object (CR 700.7). */
export function isSelfPhrase(span: string): boolean {
    if (span === SELF_MARKER) return true;
    if (!span.startsWith("this ")) return false;
    return SELF_NOUNS.has(span.slice("this ".length));
}

const SELF_NOUN_LIST: readonly string[] = [...SELF_NOUNS];

// ── Adjectives ─────────────────────────────────────────────────────────────

/**
 * The descriptor being assembled, one token at a time.
 *
 * Exported for ONE reason — `descriptorRuleWith`'s injected readers need to
 * name it. It is not part of the sub-grammar's interface: every consumer takes
 * the finished `DescriptorIR`.
 */
export interface DescriptorState {
    player?: "any" | "opponent";
    anyTarget?: true;
    types?: CardType[];
    /** Card-type words used ADJECTIVALLY ("creature card") — see `readNoun`. */
    typeAdjectives: CardType[];
    /** `typeAdjectives` came from ONE "<type> or <type>" adjective before
     *  "card" (CR 205.2a) — an OR the requirement's `type` array already
     *  means, so no further type adjective may join it (that would be an AND
     *  read as a wider OR). */
    typeAdjectivesDisjunctive?: true;
    subtypes: string[];
    typeOrSubtype?: TypeOrSubtypeFilter;
    /** See `DescriptorIR.subtypeUnion`. */
    subtypeUnion?: true;
    /** issue #3721 — see `DescriptorIR.chosenType`. */
    chosenType?: true;
    supertypes: CardSupertype[];
    excludeTypes: CardType[];
    excludeSubtypes: string[];
    excludeSupertypes: CardSupertype[];
    colors: Color[];
    /** `colors` came from ONE "<colour> or <colour>" adjective (CR 105.1) —
     *  an OR the filter's `colors` field already means, so no further colour
     *  adjective may join it (that would be an AND read as a wider OR). */
    colorsDisjunctive?: true;
    excludeColors: Color[];
    /** See `DescriptorIR.multicolored`. */
    multicolored?: true;
    /** See `DescriptorIR.monocolored`. */
    monocolored?: true;
    /** See `DescriptorIR.nontoken`. */
    nontoken?: true;
    /** See `DescriptorIR.token`. */
    token?: true;
    controller?: "you" | "opponent";
    /** See `DescriptorIR.excludeSource`. */
    excludeSource?: true;
    /** CR 508.5 — `controller` came from "defending player controls". */
    defendingPlayer?: true;
    /** CR 102.2 — `controller` came from "that player controls" / "that
     *  opponent controls". */
    headOpponent?: true;
    /** `headOpponent` said "that player": a head naming a player without
     *  calling them an opponent is antecedent enough. */
    headPlayer?: true;
    /** See `DescriptorIR.excludeHeadTarget`. */
    excludeHeadTarget?: true;
    tapped?: "tapped" | "untapped";
    combatRole?: ("attacking" | "blocking" | "tapped")[];
    requireAbility?: string;
    excludeAbility?: string;
    powerFilter?: { min?: number; max?: number };
    toughnessFilter?: { min?: number; max?: number };
    /** See `DescriptorIR.powerOrToughnessFilter`. */
    powerOrToughnessFilter?: { min?: number; max?: number };
    mvFilter?: {
        min?: number;
        max?: number | "X";
        equals?: "X" | { sourceCounters: string };
    };
    /** See `DescriptorIR.mvBelowHeadObject`. */
    mvBelowHeadObject?: true;
    /** See `DescriptorIR.dealtDamageThisTurn`. */
    dealtDamageThisTurn?: true;
    zone?: "graveyard";
    zoneOwner?: "you" | "any";
    singleZone?: true;
    card?: true;
    plural?: true;
}

function emptyState(): DescriptorState {
    return {
        typeAdjectives: [],
        subtypes: [],
        supertypes: [],
        excludeTypes: [],
        excludeSubtypes: [],
        excludeSupertypes: [],
        colors: [],
        excludeColors: [],
    };
}

/**
 * Read ONE adjective token.
 *
 * Returns an error string when the token is a known adjective used illegally
 * (the same colour twice), `null` on success, and `"unknown"` when the token is
 * not an adjective at all — which is how the caller learns the noun starts
 * here. The three outcomes are distinct on purpose: a token that is silently
 * skipped is the residue bug this module exists to prevent.
 */
function readAdjective(
    token: string,
    into: DescriptorState
): "unknown" | string | null {
    const lower = token.toLowerCase();

    // CR 508.1 + CR 509.1 — "attacking or blocking": ONE adjective, joined by
    // `joinCombatRoleDisjunctions`; `TargetRequirement.combatRoleFilter` reads
    // an array of several roles as OR.
    const roles = COMBAT_ROLE_DISJUNCTIONS.get(lower);
    if (roles !== undefined) {
        if (into.combatRole !== undefined)
            return `"${token}" joins another combat-role adjective`;
        into.combatRole = [...roles];
        return null;
    }

    // "blue or black" — one adjective token, joined by `joinColourDisjunctions`.
    // "instant or sorcery" — one adjective token before "card", joined by
    // `joinTypeDisjunctions` (CR 205.2a).
    const either = lower.split(" or ");
    if (either.length === 2) {
        const firstType = singleType(either[0]!);
        const secondType = singleType(either[1]!);
        if (firstType !== undefined || secondType !== undefined) {
            if (
                firstType === undefined ||
                secondType === undefined ||
                firstType === secondType
            )
                return `"${token}" is not two card types`;
            if (into.typeAdjectives.length > 0)
                return `"${token}" joins another card-type adjective`;
            into.typeAdjectives.push(firstType, secondType);
            into.typeAdjectivesDisjunctive = true;
            return null;
        }
        const first = COLOR_WORDS.get(either[0]!);
        const second = COLOR_WORDS.get(either[1]!);
        if (first === undefined || second === undefined || first === second)
            return `"${token}" is not two colours`;
        if (into.colors.length > 0)
            return `"${token}" joins another colour adjective`;
        into.colors.push(first, second);
        into.colorsDisjunctive = true;
        return null;
    }
    // CR 105.2a-b — a colour COUNT, one per descriptor; see `DescriptorIR`.
    if (lower === "multicolored" || lower === "monocolored") {
        if (into.multicolored === true || into.monocolored === true)
            return `"${token}" joins another colour count`;
        into[lower] = true;
        return null;
    }
    const color = COLOR_WORDS.get(lower);
    if (color !== undefined) {
        if (into.colorsDisjunctive === true)
            return `colour "${token}" beside a colour disjunction`;
        if (into.colors.includes(color)) return `colour "${token}" twice`;
        into.colors.push(color);
        return null;
    }
    // CR 201.5 — "other": every object of the set except the source itself.
    if (lower === "other") {
        if (into.excludeSource === true) return `"${token}" twice`;
        into.excludeSource = true;
        return null;
    }
    // CR 111.1 — "nontoken" before the "non<word>" readers below, none of
    // which knows "token" (it is no colour, type nor supertype).
    if (lower === "nontoken") {
        if (into.nontoken === true) return `"${token}" twice`;
        into.nontoken = true;
        return null;
    }
    if (lower.startsWith("non")) {
        const rest = lower.slice(3);
        const excluded = COLOR_WORDS.get(rest);
        if (excluded !== undefined) {
            into.excludeColors.push(excluded);
            return null;
        }
        const excludedTypes = TYPE_NOUNS.get(rest);
        // "nonpermanent" is not a word Magic prints, and expanding it to six
        // excluded types would be an invention rather than a reading.
        if (excludedTypes !== undefined && excludedTypes.length === 1) {
            into.excludeTypes.push(excludedTypes[0]!);
            return null;
        }
        const excludedSupertype = SUPERTYPE_WORDS.get(rest);
        if (excludedSupertype !== undefined) {
            into.excludeSupertypes.push(excludedSupertype);
            return null;
        }
        // "non-Wall", "non-Swamp" — the hyphenated form Magic uses before a
        // subtype (CR 205.3).
        if (token.startsWith("non-")) {
            const subtype = token.slice(4);
            // CR 700.12 — "non-outlaw": none of the five creature types the
            // word groups, so each of them is excluded.
            if (subtype === "outlaw") {
                into.excludeSubtypes.push(...OUTLAW_SUBTYPES);
                return null;
            }
            // CR 205.3h — an enchantment type may be negated too ("non-Aura
            // enchantments"). Only the NEGATIVE reads the enchantment table:
            // a bare positive "Aura" noun stays unread (it implies no card
            // type this reader has a fixture for).
            if (
                isPermanentSubtype(subtype) ||
                ENCHANTMENT_SUBTYPES.has(subtype)
            ) {
                into.excludeSubtypes.push(subtype);
                return null;
            }
            return `"${subtype}" is not a subtype in CR 205.3`;
        }
        return "unknown";
    }
    const supertype = SUPERTYPE_WORDS.get(lower);
    if (supertype !== undefined) {
        into.supertypes.push(supertype);
        return null;
    }
    if (lower === "tapped" || lower === "untapped") {
        if (into.tapped !== undefined) return "two tap-state adjectives";
        into.tapped = lower;
        return null;
    }
    if (lower === "attacking" || lower === "blocking") {
        into.combatRole ??= [];
        if (into.combatRole.includes(lower)) return `"${lower}" twice`;
        into.combatRole.push(lower);
        return null;
    }
    if (isPermanentSubtype(token)) {
        into.subtypes.push(token);
        return null;
    }
    // CR 205.2a — a card-type word can modify the noun "card" ("creature card
    // from your graveyard"). Legal ONLY there: "artifact creature" is a
    // conjunction of two types, which `TargetRequirement.type` cannot express
    // (its array is OR semantics), so `readNoun` refuses it.
    const asAdjective = singleType(lower);
    if (asAdjective !== undefined) {
        if (into.typeAdjectivesDisjunctive === true)
            return `card type "${token}" beside a card-type disjunction`;
        into.typeAdjectives.push(asAdjective);
        return null;
    }
    return "unknown";
}

/** The ONE card type a type word names, or `undefined` ("permanent" names
 *  every permanent type, CR 110.4, and is never an adjective). */
function singleType(word: string): CardType | undefined {
    const types = TYPE_NOUNS.get(word);
    return types !== undefined && types.length === 1 ? types[0] : undefined;
}

/** CR 205.3h — the enchantment types read as a bare NOUN ("target Room you
 *  control"), implying the Enchantment card type. Only Room: CR 709.5j names
 *  a door "a half of that permanent", and the door frames are the readers it
 *  has fixtures for; every other enchantment type stays unread as a noun. */
const NOUN_ENCHANTMENT_SUBTYPES: ReadonlySet<string> = new Set(["Room"]);

/** The card types a set of bare subtype nouns implies (CR 205.3g / 205.3i / 205.3m). */
function impliedTypes(
    subtypes: readonly string[] | undefined
): CardType[] | undefined {
    if (subtypes === undefined || subtypes.length === 0) return undefined;
    const types = new Set<CardType>();
    for (const subtype of subtypes) {
        const type = typeOfSubtype(subtype);
        if (type === null) return undefined;
        types.add(type);
    }
    return [...types];
}

/** The card type a bare subtype noun implies (CR 205.3g / 205.3i / 205.3m /
 *  205.3j). */
function typeOfSubtype(token: string): CardType | null {
    if (NOUN_ENCHANTMENT_SUBTYPES.has(token)) return "Enchantment";
    if (LAND_SUBTYPES.has(token)) return "Land";
    if (ARTIFACT_SUBTYPES.has(token)) return "Artifact";
    if (CREATURE_SUBTYPES.has(token)) return "Creature";
    if (PLANESWALKER_TYPES.has(token)) return "Planeswalker";
    return null;
}

// ── Qualifiers (trailing phrases) ──────────────────────────────────────────

type Qualifier = (into: DescriptorState) => string | null;

const KEYWORDS = keywordVocabulary();

/**
 * Trailing phrases, longest first.
 *
 * Order matters only for the SEARCH (a longer phrase must be tried before a
 * shorter one it contains), never for the meaning: each entry consumes its own
 * suffix and the loop repeats until nothing matches, so the set of qualifiers a
 * descriptor carries does not depend on the order they were written in.
 */
const QUALIFIERS: readonly (readonly [string, Qualifier])[] = [
    [
        " you control",
        (into) => {
            if (into.controller !== undefined) return "two controller clauses";
            into.controller = "you";
            return null;
        },
    ],
    [
        " an opponent controls",
        (into) => {
            if (into.controller !== undefined) return "two controller clauses";
            into.controller = "opponent";
            return null;
        },
    ],
    // CR 102.2 — "you don't control": every permanent has a controller, and
    // in a two-player game (ADR 0010) the one who isn't you is your opponent,
    // so the set is exactly "an opponent controls".
    [
        " you don't control",
        (into) => {
            if (into.controller !== undefined) return "two controller clauses";
            into.controller = "opponent";
            return null;
        },
    ],
    // CR 506.2 + CR 508.5 — "defending player controls": the player the
    // source's own attack is against. This engine is two-player (ADR 0010), so
    // that is the source controller's one opponent — the same collapse the
    // `defending-player` player ref lowers through (`lowerTriggered.ts`).
    [
        " defending player controls",
        (into) => {
            if (into.controller !== undefined) return "two controller clauses";
            into.controller = "opponent";
            into.defendingPlayer = true;
            return null;
        },
    ],
    // CR 102.2 — "that player controls" behind a head naming an opponent, or
    // the player combat damage was dealt to (CR 506.2): in a two-player game
    // (ADR 0010) that player is the controller's one opponent.
    [
        " that player controls",
        (into) => {
            const refused = setHeadOpponent(into);
            if (refused !== null) return refused;
            into.headPlayer = true;
            return null;
        },
    ],
    // CR 102.2 — the same player, by the word the head introduced them with
    // ("a spell or ability an opponent controls … that opponent controls").
    [" that opponent controls", setHeadOpponent],
    // CR 205.3m (issue #3721) — "of that type" / "of the chosen type": the
    // subtype a `Choose a creature type.` sentence earlier in the same line
    // picked. Both spellings print; the corpus uses the first after "permanent
    // you control" (Luminescent Rain, Distant Melody) and the second after a
    // bare noun (And They Shall Know No Fear, Kindred Dominance).
    ...SELF_NOUN_LIST.map(
        (noun) => [` other than this ${noun}`, setExcludeSource] as const
    ),
    [` other than ${SELF_MARKER}`, setExcludeSource],
    [" other than that creature", setExcludeHeadTarget],
    // CR 120.3 — "that was dealt damage this turn": singular only, the one
    // form the corpus prints on a target ("target creature an opponent
    // controls that was dealt damage this turn").
    [
        " that was dealt damage this turn",
        (into) => {
            if (into.dealtDamageThisTurn === true)
                return "two damage-history clauses";
            into.dealtDamageThisTurn = true;
            return null;
        },
    ],
    [
        " with lesser mana value",
        (into) => {
            if (into.mvBelowHeadObject === true)
                return "two mana-value comparisons";
            into.mvBelowHeadObject = true;
            return null;
        },
    ],
    [" of that type", setChosenType],
    [" of the chosen type", setChosenType],
    [" from your graveyard", (into) => setGraveyard(into, "you")],
    [" from a graveyard", (into) => setGraveyard(into, "any")],
    // CR 404.1 — the plural names no single graveyard: "up to two target cards
    // from graveyards" may take one from each.
    [" from graveyards", (into) => setGraveyard(into, "any")],
    [" in your graveyard", (into) => setGraveyard(into, "you")],
    [" in a graveyard", (into) => setGraveyard(into, "any")],
    [
        " from a single graveyard",
        (into) => {
            const refused = setGraveyard(into, "any");
            if (refused !== null) return refused;
            into.singleZone = true;
            return null;
        },
    ],
];

/** CR 102.2 — the opponent the trigger head named. */
function setHeadOpponent(into: DescriptorState): string | null {
    if (into.controller !== undefined) return "two controller clauses";
    into.controller = "opponent";
    into.headOpponent = true;
    return null;
}

/** CR 201.5 — "other than this creature" / "other than {self}": the source. */
function setExcludeSource(into: DescriptorState): string | null {
    if (into.excludeSource === true) return "two source exclusions";
    into.excludeSource = true;
    return null;
}

/** CR 601.2c — "other than that creature": the permanent the trigger head saw
 *  become a target. */
function setExcludeHeadTarget(into: DescriptorState): string | null {
    if (into.excludeHeadTarget === true) return "two head-object exclusions";
    into.excludeHeadTarget = true;
    return null;
}

function setChosenType(into: DescriptorState): string | null {
    if (into.chosenType === true) return "two chosen-type clauses";
    // A descriptor is either "of THAT type" or "Goblin", never both: the two
    // say different things about the same axis, and silently keeping one would
    // be a misparse of exactly the kind this module refuses.
    if (into.subtypes.length > 0) return "a chosen type beside a printed one";
    into.chosenType = true;
    return null;
}

function setGraveyard(
    into: DescriptorState,
    owner: "you" | "any"
): string | null {
    if (into.zone !== undefined) return "two zone clauses";
    into.zone = "graveyard";
    into.zoneOwner = owner;
    return null;
}

/** `"with power 2 or less"`, `"with mana value 3 or greater"` (CR 202.3). */
const COMPARISON =
    /^ with (power|toughness|mana value) (\d+) or (less|greater)$/;
/** CR 208.1 — `"with power or toughness 4 or greater"`: either value. */
const POWER_OR_TOUGHNESS_COMPARISON =
    /^ with power or toughness (\d+) or (less|greater)$/;
/** CR 107.3 — `"with mana value X"`: the announced X, not a printed number. */
const MANA_VALUE_X = /^ with mana value X$/;
/** CR 107.3 — `"with mana value X or less"`: an upper bound at the announced X. */
const MANA_VALUE_X_OR_LESS = /^ with mana value X or less$/;
/** CR 122.1 + CR 202.3 — "with mana value equal to the number of coin counters
 *  on this artifact": the source's live tally. */
const MANA_VALUE_EQUALS_SOURCE_COUNTERS =
    /^ with mana value equal to the number of (\S+) counters on (this \S+)$/;

/** `"with flying"` / `"without flying"` (CR 702). */
function readKeywordQualifier(
    suffix: string,
    into: DescriptorState
): "unknown" | string | null {
    for (const [prefix, field] of [
        [" with ", "requireAbility"],
        [" without ", "excludeAbility"],
    ] as const) {
        if (!suffix.startsWith(prefix)) continue;
        const name = suffix.slice(prefix.length);
        const keyword = KEYWORDS.get(name.toLowerCase());
        if (keyword === undefined) return "unknown";
        if (into[field] !== undefined) return `two "${prefix.trim()}" clauses`;
        into[field] = keyword.ability;
        return null;
    }
    return "unknown";
}

/**
 * Peel every trailing qualifier off the span.
 *
 * Returns the residual head, or an error. A qualifier that matches is consumed
 * whole (`head + suffix === span` is an identity), so this loop cannot lose
 * text — it can only fail to recognise it, and then the token survives into the
 * head where the noun/adjective pass refuses it.
 */
function peelQualifiers(
    span: string,
    into: DescriptorState
): { head: string } | { error: string } {
    let head = span;
    for (;;) {
        let matched = false;
        for (const [suffix, apply] of QUALIFIERS) {
            if (!head.endsWith(suffix)) continue;
            const error = apply(into);
            if (error !== null) return { error };
            head = head.slice(0, head.length - suffix.length);
            matched = true;
            break;
        }
        if (matched) continue;
        const comparison = readComparison(head, into);
        if (comparison === "error") return { error: "two range clauses" };
        if (comparison !== null) {
            head = comparison;
            continue;
        }
        const keywordAt = lastKeywordQualifier(head, into);
        if (typeof keywordAt === "string") return { error: keywordAt };
        if (keywordAt !== null) {
            head = keywordAt.head;
            continue;
        }
        return { head };
    }
}

function readComparison(
    head: string,
    into: DescriptorState
): string | null | "error" {
    const at = head.lastIndexOf(" with ");
    if (at === -1) return null;
    if (MANA_VALUE_X.test(head.slice(at))) {
        if (into.mvFilter !== undefined) return "error";
        into.mvFilter = { equals: "X" };
        return head.slice(0, at);
    }
    if (MANA_VALUE_X_OR_LESS.test(head.slice(at))) {
        if (into.mvFilter !== undefined) return "error";
        into.mvFilter = { max: "X" };
        return head.slice(0, at);
    }
    // The tail holds its own " on ", never a second " with ".
    const tally = head.slice(at).match(MANA_VALUE_EQUALS_SOURCE_COUNTERS);
    if (tally !== null) {
        // CR 115.1 — only the announced graveyard card has a fixture, and the
        // zone clause is peeled before this one.
        if (into.zone !== "graveyard" || !isSelfPhrase(tally[2]!)) return null;
        if (into.mvFilter !== undefined) return "error";
        into.mvFilter = { equals: { sourceCounters: tally[1]! } };
        return head.slice(0, at);
    }
    const either = head.slice(at).match(POWER_OR_TOUGHNESS_COMPARISON);
    if (either !== null) {
        if (into.powerOrToughnessFilter !== undefined) return "error";
        into.powerOrToughnessFilter = {
            [either[2] === "less" ? "max" : "min"]: Number(either[1]),
        };
        return head.slice(0, at);
    }
    const match = head.slice(at).match(COMPARISON);
    if (match === null) return null;
    const bound = { [match[3] === "less" ? "max" : "min"]: Number(match[2]) };
    const field =
        match[1] === "power"
            ? "powerFilter"
            : match[1] === "toughness"
              ? "toughnessFilter"
              : "mvFilter";
    if (into[field] !== undefined) return "error";
    into[field] = bound;
    return head.slice(0, at);
}

function lastKeywordQualifier(
    head: string,
    into: DescriptorState
): { head: string } | string | null {
    for (const prefix of [" without ", " with "]) {
        const at = head.lastIndexOf(prefix);
        if (at === -1) continue;
        const outcome = readKeywordQualifier(head.slice(at), into);
        if (outcome === "unknown") continue;
        if (outcome !== null) return outcome;
        return { head: head.slice(0, at) };
    }
    return null;
}

// ── The noun head ──────────────────────────────────────────────────────────

/**
 * Read the noun (or noun or-list) that ends the descriptor.
 *
 * "artifact, creature, or land" and "artifact or enchantment" are OR-lists
 * (CR 115.1 — a target may be described by several types at once). The Oxford
 * form is detected by its own marker rather than by trying both readings, for
 * the reason `manaAbility.ts` gives: `", or "` contains `" or "`, so an `oneOf`
 * over the two would report every three-way list as ambiguous.
 */
function readNoun(
    tokens: readonly string[],
    into: DescriptorState,
    admits: {
        readonly typeOrSubtype?: true;
        readonly subtypeUnion?: true;
        readonly serialTypeOrSubtype?: true;
    } = {}
): string | null {
    let phrase = tokens.join(" ");
    // CR 205.3 — "Squirrels, Bats, Lizards, and Rats", "Squirrel and/or Food":
    // one set, every object with any of the subtypes. "and" joins plurals; the
    // singular "Scout, Pirate, and Rogue" is the sweep's ("each …").
    if (admits.subtypeUnion === true) {
        const list = readSubtypeList(phrase);
        if (list !== null && list.conjunction !== "or") {
            if (list.conjunction === "and" && list.number === "singular")
                return 'a singular "and" list is not a counted noun';
            if (into.subtypes.length > 0)
                return "a subtype adjective before a subtype list";
            if (into.typeAdjectives.length > 0)
                return "a card-type adjective before a subtype list";
            into.subtypes.push(...list.subtypes);
            into.subtypeUnion = true;
            if (list.number === "plural") into.plural = true;
            return null;
        }
    }
    // CR 205.3 — "Bat, Bird, Mouse, or Rabbit card": the serial form of the
    // shared-"card" list below, three subtypes or more.
    const serialCard = phrase.match(/^(\S+(?:, \S+)+, or \S+) (cards?)$/);
    if (serialCard !== null) {
        // CR 205.2a + CR 205.3 — "instant, sorcery, or Faerie card": card
        // types and subtypes in one serial list, a UNION the consumers of
        // `types` and `subtypes` (which AND them) cannot say.
        if (admits.serialTypeOrSubtype === true) {
            const mixed = readSerialTypeOrSubtype(serialCard[1]!);
            if (mixed !== null) {
                if (into.subtypes.length > 0 || into.typeAdjectives.length > 0)
                    return "an adjective before a mixed or-list";
                into.typeOrSubtype = mixed;
                into.card = true;
                if (serialCard[2] === "cards") into.plural = true;
                return null;
            }
        }
        const list = readSubtypeList(serialCard[1]!);
        if (list === null || list.number !== "singular")
            return `"${serialCard[1]}" is not a list of CR 205.3 subtypes`;
        if (into.subtypes.length > 0)
            return "a subtype adjective before a subtype list";
        // "artifact Bat, Bird, or Mouse card" — no card prints an adjective of
        // another card type over the list, so its reach is not guessed.
        if (into.typeAdjectives.length > 0)
            return "a card-type adjective before a subtype list";
        into.subtypes.push(...list.subtypes);
        into.card = true;
        if (serialCard[2] === "cards") into.plural = true;
        return null;
    }
    // CR 205.3 — "Forest or Plains card": a subtype or-list sharing ONE
    // "card" noun. The noun is peeled off before the split so each element is
    // the one word the loop below reads; "artifact or enchantment card" never
    // reaches here (its types were joined as one adjective) and a list whose
    // elements are not all single words still fails as such.
    const sharedCard = phrase.match(/^(\S+(?: or \S+)+) (cards?)$/);
    if (sharedCard !== null) {
        // A disjunction of TYPES before "card" is the one adjective
        // `joinTypeDisjunctions` already made of it; reading it here too would
        // give the descriptor two whole readings (the unique-split guarantee).
        const elements = sharedCard[1]!.split(" or ");
        if (elements.every((w) => TYPE_NOUNS.has(w.toLowerCase())))
            return 'a type disjunction before "card" is one adjective';
        // A list mixing a type and a subtype ("Elf or land card") has no OR
        // filter shape — the consumers AND types with subtypes — so only an
        // all-subtype list is read here.
        if (!elements.every((w) => isPermanentSubtype(w)))
            return `"${sharedCard[1]}" mixes card types and subtypes in one or-list`;
        // "Elf Warrior or Bird card" — the adjective's reach is not guessed.
        if (into.subtypes.length > 0)
            return "a subtype adjective before a subtype list";
        phrase = sharedCard[1]!;
        into.card = true;
        if (sharedCard[2] === "cards") into.plural = true;
    }
    // CR 110.4 — "permanent card": every permanent type, the noun the tutors
    // print ("an Elf permanent card", the Elf read as the adjective before
    // it). "permanent" is a noun, never an adjective, so it is read here.
    const permanentCard = phrase.match(/^permanent (cards?)$/);
    if (permanentCard !== null) {
        // "artifact permanent card" would be an intersection no card prints.
        if (into.typeAdjectives.length > 0)
            return '"permanent card" takes no card-type adjective';
        into.card = true;
        if (permanentCard[1] === "cards") into.plural = true;
        into.types = [...PERMANENT_TYPES];
        return null;
    }
    const parts = phrase.includes(", or ")
        ? phrase.replace(", or ", ", ").split(", ")
        : phrase.split(" or ");
    if (parts.length > 1 && parts.some((p) => p.includes(" "))) {
        return "an or-list element is more than one word";
    }
    const types: CardType[] = [];
    const subtypes: string[] = [];
    if (sharedCard !== null) types.push(...into.typeAdjectives);
    if (sharedCard !== null) into.typeAdjectives = [];
    for (const part of parts) {
        const lower = part.toLowerCase();
        const singular = plural(lower);
        const nounTypes =
            TYPE_NOUNS.get(lower) ??
            (singular !== null ? TYPE_NOUNS.get(singular) : undefined);
        if (nounTypes !== undefined) {
            if (singular !== null && TYPE_NOUNS.get(lower) === undefined)
                into.plural = true;
            types.push(...nounTypes);
            continue;
        }
        if (lower === "card" || lower === "cards") {
            if (parts.length > 1) return '"card" cannot appear in an or-list';
            into.card = true;
            if (lower === "cards") into.plural = true;
            types.push(...into.typeAdjectives);
            into.typeAdjectives = [];
            continue;
        }
        // CR 111.1 — "Incubator token": a token permanent. The adjectives
        // before it are the type clauses of the permanent, exactly as before
        // "card"; "nontoken token" contradicts itself.
        if (lower === "token" || lower === "tokens") {
            if (parts.length > 1) return '"token" cannot appear in an or-list';
            if (into.nontoken === true) return '"nontoken" beside "token"';
            into.token = true;
            if (lower === "tokens") into.plural = true;
            types.push(...into.typeAdjectives);
            into.typeAdjectives = [];
            continue;
        }
        if (lower === "player" || lower === "players") {
            if (parts.length > 1) return '"player" cannot appear in an or-list';
            into.player = "any";
            if (lower === "players") into.plural = true;
            continue;
        }
        if (lower === "opponent" || lower === "opponents") {
            if (parts.length > 1)
                return '"opponent" cannot appear in an or-list';
            into.player = "opponent";
            if (lower === "opponents") into.plural = true;
            continue;
        }
        // A BARE subtype noun ("target Wall", "Sacrifice a Forest") records
        // only the subtype. The card type it implies (CR 205.3 — subtypes are
        // type-specific) is supplied by the CONSUMER that needs one:
        // `TargetRequirement.type` is mandatory so it infers it, a
        // `PermanentFilter` is not so it does not. Pushing it here instead
        // would state in the cost filter what the subtype already implies, and
        // the hand-written catalogue does not.
        if (isPermanentSubtype(part) || NOUN_ENCHANTMENT_SUBTYPES.has(part)) {
            subtypes.push(part);
            continue;
        }
        const singularSubtype = singularOfPermanentSubtype(part);
        if (singularSubtype !== null) {
            into.plural = true;
            subtypes.push(singularSubtype);
            continue;
        }
        return `"${part}" is not a card type or a CR 205.3 subtype`;
    }
    if (into.typeAdjectives.length > 0) {
        return `"${into.typeAdjectives.join(" ")}" modifies a noun that is not "card"`;
    }
    if (
        into.player !== undefined ||
        into.card === true ||
        into.token === true
    ) {
        if (types.length > 0) into.types = dedupe(types);
        if (subtypes.length > 0) into.subtypes.push(...subtypes);
        return null;
    }
    if (types.length === 0 && subtypes.length === 0) return "no noun";
    if (types.length === 0) {
        into.subtypes.push(...subtypes);
        return null;
    }
    if (subtypes.length > 0) {
        if (admits.typeOrSubtype !== true)
            return `"${phrase}" mixes card types and subtypes in one or-list`;
        // "Goblin creature or Vehicle": no card prints it, and the adjective's
        // reach over the list is not something a union can say.
        if (into.subtypes.length > 0)
            return "a subtype adjective before a mixed or-list";
        into.typeOrSubtype = { types: dedupe(types), subtypes };
        return null;
    }
    into.types = dedupe(types);
    return null;
}

/** "instant, sorcery, or Faerie" → its card types and subtypes, or `null`
 *  unless the list holds BOTH and every element is one word of either. */
function readSerialTypeOrSubtype(list: string): TypeOrSubtypeFilter | null {
    const types: CardType[] = [];
    const subtypes: string[] = [];
    for (const part of list.replace(", or ", ", ").split(", ")) {
        const nounTypes = TYPE_NOUNS.get(part.toLowerCase());
        if (nounTypes !== undefined) types.push(...nounTypes);
        else if (isPermanentSubtype(part)) subtypes.push(part);
        else return null;
    }
    if (types.length === 0 || subtypes.length === 0) return null;
    return { types: dedupe(types), subtypes };
}

function dedupe(types: readonly CardType[]): CardType[] {
    return [...new Set(types)];
}

// ── The descriptor rule ────────────────────────────────────────────────────

/**
 * The two token readers the split loop runs, as an INJECTABLE pair.
 *
 * Same seam, same reason as `routeLineWith` in `grammar/router.ts`: the unique
 * -split guarantee is this file's headline claim, and with the real vocabulary
 * no phrase reaches the 2+ branch — a token is either an adjective or a noun
 * head, never both in a way that yields two whole readings. So deleting
 * `if (hits.length > 1) return fail(...)` turns the unique split into a
 * first-hit split and leaves every test in this directory green, which is
 * exactly the mutation ADR 0105 forbids and nothing was watching. Injecting
 * the readers makes the branch reachable today, so the regression is caught
 * now rather than when #2698–#2700 make it reachable for real.
 */
export interface DescriptorReaders {
    /** `null` = consumed, `"unknown"` = not an adjective, else an error. */
    readonly adjective: (
        token: string,
        into: DescriptorState
    ) => "unknown" | string | null;
    /** `null` = consumed, else an error. */
    readonly noun: (
        tokens: readonly string[],
        into: DescriptorState
    ) => string | null;
    /** The site lowers "with lesser mana value" (`mvBelowHeadObject`). */
    readonly headComparison?: true;
}

/** The vocabulary this grammar actually ships. */
export const DESCRIPTOR_READERS: DescriptorReaders = {
    adjective: readAdjective,
    noun: (tokens, into) => readNoun(tokens, into),
};

/**
 * `"creature"`, `"nonbasic land"`, `"black creature you control"`,
 * `"creature card from your graveyard"`, `"artifact, creature, or land"`.
 *
 * Over an INJECTED reader pair — see `DescriptorReaders`.
 */
/**
 * CR 115.4 — the pre-2018 spelling of "any target", printed whole as a list.
 *
 * It is read as the SAME descriptor rather than as a three-way type union for
 * two reasons: "player" cannot appear in an or-list at all (`readNoun` refuses
 * it, which is why this phrase reaches no reading), and the printed list is
 * exhaustive for every card that prints it — battles postdate the errata that
 * replaced the phrase, so the two spellings denote the same set on the whole
 * corpus. A card printing the legacy list therefore announces exactly the
 * `type: "any"` requirement a modern one does.
 */
const LEGACY_ANY_TARGET = "creature, planeswalker, or player";

/** True when the card prints a head "<this permanent / its own name> attacks"
 *  (CR 508.1) — a legendary's short name ("The Wasp") included — or "this
 *  permanent becomes blocked" (CR 509.3c), whose source is the attacker too.
 *  "attacks or blocks" is neither: a blocking source's controller IS the
 *  defending player. */
const SELF_ATTACK_HEAD =
    /\b(?:Whenever|When) this \w+ (?:attacks\b(?! or blocks)|becomes blocked\b)/;
function selfAttackHead(ctx: unknown): boolean {
    const card = (
        ctx as { card?: { oracleText?: string; name?: string } } | null
    )?.card;
    const text = card?.oracleText;
    if (text === undefined) return false;
    if (SELF_ATTACK_HEAD.test(text)) return true;
    const name = card?.name;
    if (name === undefined) return false;
    const names = new Set([name, name.split(",")[0]!]);
    return [...names].some((n) =>
        text
            .replaceAll(`Whenever ${n} attacks or blocks`, "")
            .includes(`Whenever ${n} attacks`)
    );
}

export function descriptorRuleWith(
    readers: DescriptorReaders
): Rule<DescriptorIR> {
    return rule(DESCRIPTOR, (span, ctx) => {
        if (span.length === 0) return fail("empty descriptor", span);
        if (span === "any target" || span === LEGACY_ANY_TARGET) {
            return ok({ anyTarget: true as const });
        }
        const withQualifiers = emptyState();
        const peeled = peelQualifiers(span, withQualifiers);
        if ("error" in peeled) return fail(peeled.error, span);
        // CR 508.5 — "defending player" is defined only for an ability of an
        // attacking creature, and the opponent collapse below is right only
        // when that creature is the ability's own source (its controller
        // attacks). Any other head leaves the phrase unread.
        if (withQualifiers.defendingPlayer === true && !selfAttackHead(ctx))
            return fail(
                '"defending player" is read only behind the source\'s own attack',
                span
            );
        // CR 608.2h — "that player" needs a head that named one, and the
        // opponent collapse needs that player to be an opponent by its words.
        if (
            withQualifiers.headOpponent === true &&
            (ctx as { headNamesOpponent?: true } | null)?.headNamesOpponent !==
                true &&
            !(
                withQualifiers.headPlayer === true &&
                (ctx as { headNamesCombatDamagedPlayer?: true } | null)
                    ?.headNamesCombatDamagedPlayer === true
            )
        )
            return fail(
                '"that player controls" / "that opponent controls" is read only behind a head naming an opponent',
                span
            );
        if (
            withQualifiers.excludeHeadTarget === true &&
            (ctx as { headNamesTargeted?: true } | null)?.headNamesTargeted !==
                true
        )
            return fail(
                '"other than that creature" is read only behind a head watching a creature become a target',
                span
            );
        // CR 202.3 — the comparison's unnamed second term is the one permanent
        // the head saw enter or die, and only a target can carry it.
        if (
            withQualifiers.mvBelowHeadObject === true &&
            (readers.headComparison !== true ||
                (ctx as { headNamesMovedPermanent?: true } | null)
                    ?.headNamesMovedPermanent !== true)
        )
            return fail(
                '"with lesser mana value" is read only on a target behind a head watching one permanent enter or die',
                span
            );
        const tokens = joinCombatRoleDisjunctions(
            joinTypeDisjunctions(
                joinColourDisjunctions(
                    splitNegationLists(
                        peeled.head.split(" ").filter((t) => t.length > 0)
                    )
                )
            )
        );
        if (tokens.length === 0) return fail("descriptor has no noun", span);

        // Every split of the head into [adjectives][noun phrase] is tried and
        // exactly one must work — see the header on why a unique split rather than
        // the first or the longest.
        const hits: DescriptorState[] = [];
        const misses: string[] = [];
        for (let at = 0; at < tokens.length; at += 1) {
            const state: DescriptorState = { ...withQualifiers };
            state.typeAdjectives = [...withQualifiers.typeAdjectives];
            state.subtypes = [...withQualifiers.subtypes];
            state.supertypes = [...withQualifiers.supertypes];
            state.excludeTypes = [...withQualifiers.excludeTypes];
            state.excludeSubtypes = [...withQualifiers.excludeSubtypes];
            state.colors = [...withQualifiers.colors];
            state.excludeColors = [...withQualifiers.excludeColors];
            state.excludeSupertypes = [...withQualifiers.excludeSupertypes];
            if (state.combatRole !== undefined)
                state.combatRole = [...state.combatRole];
            let failed: string | null = null;
            for (let i = 0; i < at; i += 1) {
                const outcome = readers.adjective(tokens[i]!, state);
                if (outcome === null) continue;
                failed =
                    outcome === "unknown"
                        ? `"${tokens[i]}" is not an adjective this grammar knows`
                        : outcome;
                break;
            }
            if (failed !== null) {
                misses.push(failed);
                continue;
            }
            const nounError = readers.noun(tokens.slice(at), state);
            if (nounError !== null) {
                misses.push(nounError);
                continue;
            }
            hits.push(state);
        }
        if (hits.length === 0)
            return fail(
                `no reading of "${span}" as a descriptor (${[...new Set(misses)].join("; ")})`,
                span
            );
        if (hits.length > 1)
            return fail(`ambiguous descriptor "${span}"`, span);
        return finish(hits[0]!, span);
    });
}

/**
 * CR 205.2a + CR 105.1 — "nonartifact, nonblack creature": two negated
 * adjectives printed as a comma pair. The comma is dropped ONLY from a "non…"
 * word followed by one more "non…" word with no comma of its own (a list of
 * three is a form nobody prints), so the list reads as the two exclusions
 * it is; a comma anywhere else ("artifact, creature, or land" is the noun
 * list `readNoun` reads, "nonartifact, creature" is no printed form) stays on
 * the token, where the adjective reader refuses it.
 */
function splitNegationLists(tokens: readonly string[]): string[] {
    return tokens.map((token, i) => {
        const next = tokens[i + 1];
        return /^non[^\s,]+,$/i.test(token) &&
            next !== undefined &&
            /^non[^\s,]+$/i.test(next)
            ? token.slice(0, -1)
            : token;
    });
}

/**
 * CR 105.1 — "a blue or black permanent": a colour disjunction is ONE
 * adjective, the permanent is either colour. Joined before the split loop
 * because the loop reads a token at a time, and a bare "or" between two colour
 * words is not a token any reader could place. Only a colour-or-colour triple
 * is joined: "artifact or enchantment" stays the noun list `readNoun` reads.
 */
function joinColourDisjunctions(tokens: readonly string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const [a, or, b] = [tokens[i]!, tokens[i + 1], tokens[i + 2]];
        if (
            or === "or" &&
            b !== undefined &&
            COLOR_WORDS.has(a.toLowerCase()) &&
            COLOR_WORDS.has(b.toLowerCase())
        ) {
            out.push(`${a} or ${b}`);
            i += 2;
            continue;
        }
        out.push(a);
    }
    return out;
}

/**
 * CR 508.1 + CR 509.1 + CR 110.5 — the printed disjunctions of combat roles and
 * the tapped state: the creature is in ANY of the named states.
 */
const COMBAT_ROLE_DISJUNCTIONS: ReadonlyMap<
    string,
    readonly ("attacking" | "blocking" | "tapped")[]
> = new Map([
    ["attacking or blocking", ["attacking", "blocking"]],
    ["attacking or tapped", ["attacking", "tapped"]],
    ["attacking, blocking, or tapped", ["attacking", "blocking", "tapped"]],
]);

/**
 * "attacking or blocking creature": ONE adjective. Joined only for the exact
 * phrases of {@link COMBAT_ROLE_DISJUNCTIONS}, so a stray "or" elsewhere stays a
 * refusal.
 */
function joinCombatRoleDisjunctions(tokens: readonly string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const width = [4, 3].find((n) =>
            COMBAT_ROLE_DISJUNCTIONS.has(
                tokens
                    .slice(i, i + n)
                    .join(" ")
                    .toLowerCase()
            )
        );
        if (width !== undefined) {
            out.push(tokens.slice(i, i + width).join(" "));
            i += width - 1;
            continue;
        }
        out.push(tokens[i]!);
    }
    return out;
}

/**
 * CR 205.2a — "instant or sorcery card": a card-type disjunction MODIFYING the
 * noun "card" is ONE adjective, the card is either type. Joined only when the
 * very next token is "card"/"cards": without that noun, "artifact or
 * enchantment" is the noun or-list `readNoun` reads ("target artifact or
 * enchantment"), and joining it there would lose that reading.
 */
function joinTypeDisjunctions(tokens: readonly string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const [a, or, b, noun] = [
            tokens[i]!,
            tokens[i + 1],
            tokens[i + 2],
            tokens[i + 3],
        ];
        if (
            or === "or" &&
            b !== undefined &&
            (noun === "card" || noun === "cards") &&
            singleType(a.toLowerCase()) !== undefined &&
            singleType(b.toLowerCase()) !== undefined
        ) {
            out.push(`${a} or ${b}`);
            i += 2;
            continue;
        }
        out.push(a);
    }
    return out;
}

/** The descriptor rule over the vocabulary this grammar ships. */
export const descriptorRule: Rule<DescriptorIR> = subGrammar(
    DESCRIPTOR,
    descriptorRuleWith(DESCRIPTOR_READERS)
);

/** The descriptor rule at the head of a TARGET, the one place a mixed or-list
 *  has a meaning: `targetRequirementFromDescriptor` lowers it to a union. Every
 *  other reader goes through `descriptorRule`, which refuses the list, because
 *  none of their shapes can say it (fail-closed, ADR 0105 § 2). */
export const targetDescriptorRule: Rule<DescriptorIR> = subGrammar(
    DESCRIPTOR,
    descriptorRuleWith({
        adjective: readAdjective,
        noun: (tokens, into) => readNoun(tokens, into, { typeOrSubtype: true }),
        headComparison: true,
    })
);

/** The descriptor rule of a pick out of the cards a mill named
 *  (`fromAmong.ts`), where a serial type-and-subtype list lowers to the
 *  `EffectCardFilter.any` union. */
export const serialUnionDescriptorRule: Rule<DescriptorIR> = subGrammar(
    DESCRIPTOR,
    descriptorRuleWith({
        adjective: readAdjective,
        noun: (tokens, into) =>
            readNoun(tokens, into, { serialTypeOrSubtype: true }),
    })
);

/** The descriptor rule of a COUNTED set ("for each …", "the number of …"), the
 *  place an "and" / "and/or" subtype list names a union (CR 205.3):
 *  `lowerCountedSet` counts it. Every other reader refuses the list. */
export const countedDescriptorRule: Rule<DescriptorIR> = subGrammar(
    DESCRIPTOR,
    descriptorRuleWith({
        adjective: readAdjective,
        noun: (tokens, into) => readNoun(tokens, into, { subtypeUnion: true }),
    })
);

/** The descriptor rule of a STATIC lord's subject ("Other Rabbits, Bats,
 *  Birds, and Mice you control", CR 613.4c): the set every object with any of
 *  the listed subtypes belongs to (CR 205.3), read by
 *  `staticFilterFromDescriptor` as its OR-matched `subtypes`. */
export const staticSetDescriptorRule: Rule<DescriptorIR> = subGrammar(
    DESCRIPTOR,
    descriptorRuleWith({
        adjective: readAdjective,
        noun: (tokens, into) => readNoun(tokens, into, { subtypeUnion: true }),
    })
);

function finish(
    state: DescriptorState,
    span: string
): RuleResult<DescriptorIR> {
    // A colour/subtype/supertype restriction on a PLAYER is a phrase we have
    // misread, not a filter the engine could honour.
    if (state.player !== undefined || state.anyTarget === true) {
        const decorated =
            state.colors.length > 0 ||
            state.multicolored === true ||
            state.monocolored === true ||
            state.nontoken === true ||
            state.token === true ||
            state.subtypes.length > 0 ||
            state.supertypes.length > 0 ||
            state.tapped !== undefined ||
            state.combatRole !== undefined ||
            state.types !== undefined;
        if (decorated)
            return fail("a player descriptor carries object filters", span);
    }
    const out: Record<string, unknown> = {};
    if (state.player !== undefined) out.player = state.player;
    if (state.anyTarget === true) out.anyTarget = true;
    if (state.types !== undefined) out.types = state.types;
    // issue #3721 — the exclusion `setChosenType` checks is ONE-directional by
    // construction: qualifiers are peeled from the tail BEFORE the nouns are
    // read, so `state.subtypes` is still empty when it runs and "Goblin
    // creature you control of that type" slipped through carrying both. The
    // two say different things about the same axis and the lowering would
    // silently keep one, so the exclusion is asserted HERE, where both halves
    // are finally known.
    if (state.subtypes.length > 0 && state.chosenType === true)
        return fail("a chosen type beside a printed one", span);
    if (state.subtypes.length > 0) out.subtypes = state.subtypes;
    if (state.typeOrSubtype !== undefined)
        out.typeOrSubtype = state.typeOrSubtype;
    if (state.subtypeUnion === true) out.subtypeUnion = true;
    if (state.chosenType === true) out.chosenType = true;
    if (state.supertypes.length > 0) out.supertypes = state.supertypes;
    if (state.excludeTypes.length > 0) out.excludeTypes = state.excludeTypes;
    if (state.excludeSubtypes.length > 0)
        out.excludeSubtypes = state.excludeSubtypes;
    if (state.excludeSupertypes.length > 0)
        out.excludeSupertypes = state.excludeSupertypes;
    if (state.colors.length > 0) out.colors = state.colors;
    if (state.excludeColors.length > 0) out.excludeColors = state.excludeColors;
    // "multicolored white" would be an AND of a count and a colour that no
    // consumer has a fixture for; refused here, where both halves are known.
    if (state.multicolored === true || state.monocolored === true) {
        if (state.colors.length > 0 || state.excludeColors.length > 0)
            return fail("a colour count beside a colour adjective", span);
        if (state.multicolored === true) out.multicolored = true;
        if (state.monocolored === true) out.monocolored = true;
    }
    if (state.nontoken === true) out.nontoken = true;
    if (state.token === true) out.token = true;
    if (state.controller !== undefined) out.controller = state.controller;
    if (state.excludeSource === true) out.excludeSource = true;
    if (state.excludeHeadTarget === true) out.excludeHeadTarget = true;
    if (state.tapped !== undefined) out.tapped = state.tapped;
    if (state.combatRole !== undefined) out.combatRole = state.combatRole;
    if (state.requireAbility !== undefined)
        out.requireAbility = state.requireAbility;
    if (state.excludeAbility !== undefined)
        out.excludeAbility = state.excludeAbility;
    if (state.powerFilter !== undefined) out.powerFilter = state.powerFilter;
    if (state.toughnessFilter !== undefined)
        out.toughnessFilter = state.toughnessFilter;
    if (state.powerOrToughnessFilter !== undefined)
        out.powerOrToughnessFilter = state.powerOrToughnessFilter;
    if (state.mvFilter !== undefined) out.mvFilter = state.mvFilter;
    if (state.mvBelowHeadObject === true) {
        if (state.mvFilter !== undefined)
            return fail("two mana-value clauses", span);
        if (state.player !== undefined || state.anyTarget === true)
            return fail("a player has no mana value", span);
        out.mvBelowHeadObject = true;
    }
    if (state.dealtDamageThisTurn === true) {
        // A permanent's history: a card in a zone or a player has none, so
        // each is refused where both halves are known.
        if (
            state.card === true ||
            state.zone !== undefined ||
            state.player !== undefined ||
            state.anyTarget === true
        )
            return fail("a damage history names a permanent", span);
        out.dealtDamageThisTurn = true;
    }
    if (state.zone !== undefined) out.zone = state.zone;
    if (state.zoneOwner !== undefined) out.zoneOwner = state.zoneOwner;
    if (state.singleZone === true) out.singleZone = true;
    if (state.card === true) out.card = true;
    if (state.plural === true) out.plural = true;
    return ok(out as DescriptorIR);
}

// ── Derived shapes ─────────────────────────────────────────────────────────

/**
 * CR 601.2c — how many announcement SLOTS one target requirement occupies.
 *
 * The flat positional list an Effect Script indexes (`{ target: 0 }`,
 * `{ target: 1 }`, … — `gre/moves.ts`'s "FLAT concatenation") is the
 * concatenation of every group's slots, so a group's WIDTH is what the next
 * group's first index is measured from and what a per-target fan-out iterates.
 * It is the count's MAXIMUM: "up to two" announces at most two, and an
 * unchosen slot resolves to nothing and skips its op (CR 608.2b).
 *
 * `"X"` at either position, or a text-defined `max` (`TargetCountQuantity`), is
 * refused by returning `null`: the width is then a fact about the cast, not
 * about the sentence, and neither the fan-out nor the
 * next group's index can be written down at compile time.
 */
export function announcedSlots(
    count: TargetRequirement["count"]
): number | null {
    if (count === "X") return null;
    if (typeof count === "number") return count;
    if (typeof count.max !== "number") return null;
    return count.max;
}

/** CR 601.2c — "up to one target …": zero or one, announced. */
export function isUpToOneTarget(count: TargetRequirement["count"]): boolean {
    return typeof count === "object" && count.min === 0 && count.max === 1;
}

/**
 * Descriptor → `TargetRequirement` (CR 115.1).
 *
 * A descriptor naming a zone other than the battlefield only makes sense with
 * the "card" noun (CR 109.2 — "creature" alone means a creature PERMANENT), so
 * the two are checked against each other rather than trusted separately.
 */
export function targetRequirementFromDescriptor(
    descriptor: DescriptorIR,
    count: TargetRequirement["count"] = 1,
    colorsAreAlternatives = false
): RuleResult<TargetRequirement> {
    // CR 601.2c — the descriptor's NUMBER and the head's count are one fact
    // printed twice ("up to TWO target creature CARDS"), so they are checked
    // against each other rather than trusted separately: a plural noun under a
    // one-slot head is a count the head did not print, and a singular noun
    // under a two-slot head is a head the noun did not agree with. Either way
    // the reading is wrong, and a wrong count is a spell that announces the
    // wrong number of targets — never a narrower one.
    const slots = announcedSlots(count);
    // An open-ended range ("any number of", `{ min }` with no `max`) is the
    // one variable count whose noun is still decidable: it can name more than
    // one object, so the noun must be plural. `max: "X"` stays refused.
    // CR 601.2c — a text-defined bound (`TargetCountQuantity`, "up to X …,
    // where X is the number of …") ranges from zero like an open end: the
    // noun is plural, the width a fact about the cast. CR 107.3a — so is the
    // exact `"X"` ("X target nonland permanents"): the noun is printed plural
    // whatever X is announced.
    const openEnded =
        count === "X" ||
        (typeof count === "object" &&
            (count.max === undefined || typeof count.max === "object"));
    if (
        (slots === null && !openEnded) ||
        (descriptor.plural === true) !== (openEnded || slots! > 1)
    )
        return fail(
            "a target descriptor's number must match its count",
            "plural"
        );
    // CR 205.3m (issue #3721) — a `chosenType` descriptor ("of the chosen
    // type") has no `TargetRequirement` spelling: that type carries only
    // LITERAL subtypes, so copying the known fields and returning would drop
    // the constraint and announce "target creature you control" where the card
    // prints "target creature you control OF THE CHOSEN TYPE" — a target the
    // spell may not legally pick. Refused, which is the fail-CLOSED answer the
    // sibling converters get from their residue guards and this one has none
    // of. Reachable today: Kindred Boon's "{1}{W}: Put a divinity counter on
    // target creature you control of the chosen type" and Dawn-Blessed
    // Pennant's graveyard return both reach here, and neither ships only
    // because another clause still gaps them.
    if (descriptor.chosenType === true)
        return fail(
            "a chosen creature type is not expressible as a target requirement (CR 205.3m)",
            "chosenType"
        );
    if (descriptor.anyTarget === true) return ok({ type: "any", count });
    if (descriptor.player !== undefined) {
        const requirement: Record<string, unknown> = {
            type: "player",
            count,
        };
        if (descriptor.player === "opponent")
            requirement.controller = "opponent";
        else if (descriptor.controller !== undefined)
            requirement.controller = descriptor.controller;
        return ok(requirement as unknown as TargetRequirement);
    }
    if (descriptor.card === true && descriptor.zone === undefined)
        return fail('a "card" target needs a zone', "card");
    if (descriptor.card !== true && descriptor.zone !== undefined)
        return fail("a permanent descriptor cannot name a graveyard", "zone");
    // CR 205.3 — a bare subtype noun names no card type, so the requirement's
    // mandatory `type` is inferred from the subtype's own list.
    const union = descriptor.typeOrSubtype;
    const unionSubtypeTypes = impliedTypes(union?.subtypes);
    if (union !== undefined && unionSubtypeTypes === undefined)
        return fail(
            "a mixed or-list names a subtype of no permanent type it can widen to",
            union.subtypes.join(" ")
        );
    // CR 111.1 — a token is a permanent, so a bare "target token" names every
    // permanent type, exactly as "target permanent" does.
    const bareToken =
        descriptor.token === true &&
        descriptor.types === undefined &&
        descriptor.subtypes === undefined &&
        union === undefined;
    const types =
        union !== undefined
            ? dedupe([...union.types, ...unionSubtypeTypes!])
            : bareToken
              ? [...PERMANENT_TYPES]
              : (descriptor.types ??
                (descriptor.card === true
                    ? undefined
                    : impliedTypes(descriptor.subtypes)));
    if ((types === undefined || types.length === 0) && descriptor.card !== true)
        return fail("descriptor names no card type", "type");
    // CR 115.2 — "target card in a graveyard" names no card type at all;
    // `TargetRequirement`'s own `"card"` value is that case.
    const requirement: Record<string, unknown> = {
        type:
            types === undefined || types.length === 0
                ? "card"
                : types.length === 1
                  ? types[0]
                  : [...types],
        count,
    };
    if (descriptor.subtypes)
        requirement.subtypeFilter = [...descriptor.subtypes];
    if (union !== undefined)
        requirement.typeOrSubtypeFilter = {
            types: [...union.types],
            subtypes: [...union.subtypes],
        };
    if (descriptor.supertypes)
        requirement.supertypeFilter = [...descriptor.supertypes];
    if (descriptor.excludeSupertypes)
        requirement.excludeSupertypes = [...descriptor.excludeSupertypes];
    if (descriptor.excludeTypes)
        requirement.excludeTypes = [...descriptor.excludeTypes];
    if (descriptor.excludeSubtypes)
        requirement.excludeSubtypes = [...descriptor.excludeSubtypes];
    // CR 105.1 + CR 105.2 — "target white or black creature": an object that
    // is AT LEAST ONE of the printed colours, `colorFilterAny`'s OR. The
    // descriptor does not record whether several colours were a printed "or"
    // or stacked adjectives (an AND), so the CALLER vouches for the
    // disjunction (`colorsAreAlternatives`); without it several colours refuse.
    if (descriptor.colors) {
        if (descriptor.colors.length > 1) {
            if (!colorsAreAlternatives)
                return fail(
                    'several colours on a target filter need a printed "or"',
                    "colors"
                );
            requirement.colorFilterAny = [...descriptor.colors];
        } else requirement.colorFilter = descriptor.colors[0];
    }
    if (descriptor.excludeColors)
        requirement.excludeColors = [...descriptor.excludeColors];
    // CR 105.2a-b — how many colours, not which.
    if (descriptor.monocolored === true)
        requirement.colorCountFilter = { min: 1, max: 1 };
    if (descriptor.multicolored === true)
        requirement.colorCountFilter = { min: 2 };
    if (descriptor.tapped) requirement.tappedFilter = descriptor.tapped;
    if (descriptor.combatRole)
        requirement.combatRoleFilter = [...descriptor.combatRole];
    if (descriptor.requireAbility)
        requirement.requireAbility = descriptor.requireAbility;
    if (descriptor.excludeAbility)
        requirement.excludeAbility = descriptor.excludeAbility;
    if (descriptor.powerFilter)
        requirement.powerFilter = descriptor.powerFilter;
    if (descriptor.toughnessFilter)
        requirement.toughnessFilter = descriptor.toughnessFilter;
    if (descriptor.powerOrToughnessFilter)
        requirement.powerOrToughnessFilter = descriptor.powerOrToughnessFilter;
    if (descriptor.mvFilter) requirement.mvFilter = descriptor.mvFilter;
    // CR 111.1 — "target nontoken creature": `TargetRequirement.isToken`.
    if (descriptor.nontoken === true) requirement.isToken = false;
    if (descriptor.token === true) requirement.isToken = true;
    // CR 201.5 — "other creature" / "creature other than this creature".
    if (descriptor.excludeSource === true) requirement.excludeSource = true;
    if (descriptor.excludeHeadTarget === true)
        requirement.excludeEventObject = true;
    if (descriptor.mvBelowHeadObject === true)
        requirement.mvBelowEventObject = true;
    // CR 120.3 — "that was dealt damage this turn": the permanent's history.
    if (descriptor.dealtDamageThisTurn === true)
        requirement.dealtDamageThisTurn = true;
    if (descriptor.zone !== undefined) {
        // CR 404.1 — the graveyard's owner is named by `zoneOwner` alone; a
        // trailing "you control" would be dropped here, so it is refused.
        if (descriptor.controller !== undefined)
            return fail(
                "a controller clause beside a graveyard is not expressible",
                "controller"
            );
        requirement.zone = descriptor.zone;
        requirement.controller = descriptor.zoneOwner === "you" ? "you" : "any";
        // CR 404.1 + CR 601.2c — every pick shares the first pick's graveyard
        // (`TargetRequirement.sameController`, read on the owner here).
        if (descriptor.singleZone === true) {
            if (descriptor.plural !== true)
                return fail(
                    'a single graveyard constrains a group, not one "target card"',
                    "zone"
                );
            requirement.sameController = true;
        }
    } else if (descriptor.controller !== undefined) {
        requirement.controller = descriptor.controller;
    }
    return ok(requirement as unknown as TargetRequirement);
}

/**
 * Descriptor → `PermanentFilter` (the shape an activation cost's
 * "Sacrifice a ..." clause takes, CR 602.1 / 118.5).
 *
 * Narrower than the target shape on purpose: a cost filter that quietly ignored
 * a clause it has no field for would make an ILLEGAL activation legal, so
 * anything the filter cannot express is refused here rather than dropped.
 */
export function permanentFilterFromDescriptor(
    descriptor: DescriptorIR,
    /**
     * `colors: true` admits a colour clause (CR 105.1). Opt-in, because the
     * cost sites this converter was written for (a sacrifice filter) have no
     * colour reader on their payment path; a CONDITION site does — the trigger
     * gate and the static gate both read live colours (issue #4126).
     * `excludeSource: true` admits "other" (CR 201.5): only a site whose
     * payment or match path honours `PermanentFilter.excludeSource` opts in.
     * `tapped: true` admits "tapped" / "untapped" (CR 110.5): only a site whose
     * match path reads the permanent's live `isTapped` opts in.
     * `power: true` admits "with power N or greater / less" (CR 208.1): only a
     * site whose count reads the EFFECTIVE power (CR 613.4) opts in — a raw
     * instance carries its base power, which a counter or an anthem does not
     * move.
     */
    allow: {
        readonly colors?: true;
        readonly excludeSource?: true;
        readonly tapped?: true;
        readonly power?: true;
    } = {}
): RuleResult<PermanentFilter> {
    if (descriptor.player !== undefined || descriptor.anyTarget === true)
        return fail("a player cannot be sacrificed", "player");
    if (descriptor.card === true || descriptor.zone !== undefined)
        return fail("only a permanent can be sacrificed (CR 701.21a)", "zone");
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (
            ![
                "types",
                "subtypes",
                "supertypes",
                "excludeTypes",
                "excludeSubtypes",
                "excludeSupertypes",
                "plural",
                "nontoken",
                "token",
                ...(allow.colors === true ? ["colors", "multicolored"] : []),
                ...(allow.excludeSource === true ? ["excludeSource"] : []),
                ...(allow.tapped === true ? ["tapped"] : []),
                ...(allow.power === true ? ["powerFilter"] : []),
            ].includes(field)
        ) {
            return fail(
                `"${field}" is not expressible as a cost filter`,
                field
            );
        }
    }
    const filter: Record<string, unknown> = {};
    if (descriptor.types) filter.types = [...descriptor.types];
    if (descriptor.subtypes) filter.subtypes = [...descriptor.subtypes];
    if (descriptor.supertypes) filter.supertypes = [...descriptor.supertypes];
    if (descriptor.excludeTypes)
        filter.excludeTypes = [...descriptor.excludeTypes];
    if (descriptor.excludeSubtypes)
        filter.excludeSubtypes = [...descriptor.excludeSubtypes];
    if (descriptor.excludeSupertypes)
        filter.excludeSupertypes = [...descriptor.excludeSupertypes];
    if (descriptor.colors) filter.colors = [...descriptor.colors];
    // CR 105.2b — two or more colours, read live like `colors` itself.
    if (descriptor.multicolored === true) filter.colorCountAtLeast = 2;
    // CR 111.1 — `matchesPermanentFilter` reads the instance's own `isToken`.
    if (descriptor.nontoken === true) filter.isToken = false;
    if (descriptor.token === true) filter.isToken = true;
    // CR 110.5 — the permanent's status, read live by `matchesPermanentFilter`.
    if (descriptor.tapped !== undefined)
        filter.tapped = descriptor.tapped === "tapped";
    // CR 208.1 — the power bound, one side or both.
    if (descriptor.powerFilter?.min !== undefined)
        filter.powerAtLeast = descriptor.powerFilter.min;
    if (descriptor.powerFilter?.max !== undefined)
        filter.powerAtMost = descriptor.powerFilter.max;
    if (Object.keys(filter).length === 0)
        return fail("cost filter matches everything", "filter");
    // CR 201.5 — "other": the filter's own self-exclusion flag.
    if (descriptor.excludeSource === true) filter.excludeSource = true;
    return ok(filter as PermanentFilter);
}

/** `DescriptorIR` members {@link boardManaFilterFromDescriptor} consumes. */
const READ_BY_BOARD_MANA_FILTER: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
    "supertypes",
    "excludeTypes",
    "excludeSubtypes",
    "excludeSupertypes",
    "controller",
    "chosenType",
    "requireAbility",
    "colors",
]);

/**
 * Descriptor → the `PermanentFilter` a board-derived mana descriptor reads
 * (`BoardManaAmountSource` / `BoardManaColorSource`, CR 106.7 / 608.2h):
 * "creature you control" in "Add {G} for each creature you control", "land
 * you control" in "…any type that a land you control could produce".
 *
 * The engine matches it against EVERY player's battlefield (CR 109.2), live,
 * at activation — so the filter names exactly the permanents the descriptor
 * does, and nothing is implied: a bare "Elf" is every permanent with the Elf
 * subtype, a kindred one included (CR 205.3m), not only Elf CREATURES.
 *
 * `wholeBoard` is the "on the battlefield" reading, which carries no
 * controller clause; `you` MUST say "you control" and `opponents` "an
 * opponent controls" (CR 109.5) — the two controllers the corpus prints at
 * these sites. Every other
 * clause (an excluded keyword, a power bound, a tapped state) is refused by
 * name rather than dropped, because a dropped clause counts — or reads the
 * mana of — permanents the card does not mean.
 */
export function boardManaFilterFromDescriptor(
    descriptor: DescriptorIR,
    scope: "you" | "opponents" | "wholeBoard"
): RuleResult<PermanentFilter> {
    if (descriptor.player !== undefined || descriptor.anyTarget === true)
        return fail("a player is not a permanent on the battlefield", "player");
    if (descriptor.card === true || descriptor.zone !== undefined)
        return fail(
            "a board-derived mana descriptor reads the battlefield (CR 109.2)",
            "zone"
        );
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined || READ_BY_BOARD_MANA_FILTER.has(field))
            continue;
        return fail(
            `"${field}" is not expressible as a board-derived mana filter`,
            field
        );
    }
    // CR 205.3 — the AND/OR ambiguity `staticFilterFromDescriptor` refuses for
    // the same reason: `PermanentFilter.subtypes` is OR.
    if ((descriptor.subtypes?.length ?? 0) > 1)
        return fail(
            "several subtypes at once: the filter cannot say whether they are AND or OR (CR 205.3)",
            (descriptor.subtypes ?? []).join(" ")
        );
    // CR 205.3 — a type noun beside a subtype noun is EITHER an or-list
    // ("artifact or Elf") OR a subtype-qualified type; the descriptor does not
    // record which, and `PermanentFilter` ANDs its `types` and `subtypes`, so
    // "for each artifact or Elf you control" would count artifact Elves only.
    if (
        (descriptor.types?.length ?? 0) > 0 &&
        (descriptor.subtypes?.length ?? 0) > 0
    )
        return fail(
            "a card type beside a subtype: the filter cannot say whether they are AND or OR (CR 205.3)",
            [...(descriptor.types ?? []), ...(descriptor.subtypes ?? [])].join(
                " "
            )
        );
    if (scope === "you" && descriptor.controller !== "you")
        return fail(
            'a board-derived mana descriptor reads "you control"',
            "controller"
        );
    // CR 109.5 — "a land an opponent controls" (Fellwar Stone): every
    // permanent controlled by a player other than the ability's controller.
    if (scope === "opponents" && descriptor.controller !== "opponent")
        return fail(
            'a board-derived mana descriptor reads "an opponent controls"',
            "controller"
        );
    if (scope === "wholeBoard" && descriptor.controller !== undefined)
        return fail(
            '"on the battlefield" beside a controller clause',
            "controller"
        );
    const filter: Record<string, unknown> = {};
    if (descriptor.types) filter.types = [...descriptor.types];
    if (descriptor.subtypes) filter.subtypes = [...descriptor.subtypes];
    if (descriptor.supertypes) filter.supertypes = [...descriptor.supertypes];
    if (descriptor.excludeTypes)
        filter.excludeTypes = [...descriptor.excludeTypes];
    if (descriptor.excludeSubtypes)
        filter.excludeSubtypes = [...descriptor.excludeSubtypes];
    if (descriptor.excludeSupertypes)
        filter.excludeSupertypes = [...descriptor.excludeSupertypes];
    // CR 613.1e / 613.1f — "with defender", "green creature": the live keyword
    // and the live colours, as `boardPermanentsMatching` reads both.
    if (descriptor.requireAbility !== undefined)
        filter.requireAbility = descriptor.requireAbility;
    if (descriptor.colors) filter.colors = [...descriptor.colors];
    // CR 607.2d — "of the chosen type": the source's own as-enters choice.
    if (descriptor.chosenType === true) filter.subtypeChosenBySource = true;
    if (Object.keys(filter).length === 0)
        return fail("board-derived mana filter matches everything", "filter");
    if (scope === "you") filter.controllerRelation = "you";
    if (scope === "opponents") filter.controllerRelation = "opponents";
    return ok(filter as PermanentFilter);
}

const SACRIFICABLE_TYPES: ReadonlySet<CardType> = new Set(PERMANENT_TYPES);

/** CR 105.1 — "green or white": two colour words joined by a printed "or". */
export const COLOR_OR_LIST =
    /^(?:white|blue|black|red|green) or (?:white|blue|black|red|green) /;
/**
 * CR 608.2h — the superlative tail of an edict's permanent phrase: "creature
 * with the greatest power among creatures they control". Head, extreme, stat
 * and set; each is validated by `superlativeFromClause`.
 */
export const SUPERLATIVE_TAIL = /^(.+?) with the (\S+) (.+?) among (.+)$/;

/**
 * Descriptor → the `choice` Op's battlefield filter for "<player> sacrifices a
 * <descriptor>" (CR 701.21a), the chooser being the sacrificing player.
 *
 * Accepts exactly the clauses the edict corpus prints — a card type, or an
 * or-list of them ("creature or planeswalker"), and "attacking" — and refuses
 * every other clause rather than dropping it: a dropped clause widens the set
 * of permanents the player may give up. The descriptor reader already refuses
 * stacked types ("artifact creature"), so a multi-type list here is always a
 * union, which is what `EffectCardFilter.type` reads it as.
 */
export function sacrificeFilterFromDescriptor(
    descriptor: DescriptorIR,
    colorsAreAlternatives = false
): RuleResult<EffectCardFilter> {
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (
            ![
                "types",
                "combatRole",
                "plural",
                "colors",
                "multicolored",
                "nontoken",
                "excludeTypes",
                "excludeSource",
            ].includes(field)
        )
            return fail(
                `"${field}" is not expressible as a sacrifice filter`,
                field
            );
    }
    const types = descriptor.types;
    if (types === undefined)
        return fail("a sacrifice filter names a card type", "types");
    // CR 701.21a — only a permanent can be sacrificed; "an instant" would
    // lower to a filter that can never match anything.
    if (!types.every((type) => SACRIFICABLE_TYPES.has(type)))
        return fail("only a permanent can be sacrificed (CR 701.21a)", "types");
    const filter: EffectCardFilter = {
        type: types.length === 1 ? types[0]! : [...types],
    };
    // CR 105.1 — "a green or white permanent": the filter's `color` is an OR
    // over its list (CR 105.2), which is what the printed "or" means. The
    // descriptor does not record whether several colours were an "or" or
    // stacked adjectives (an AND), so the CALLER vouches for the disjunction
    // (`colorsAreAlternatives`); without it only one colour is read.
    const colors = descriptor.colors;
    if (colors !== undefined) {
        if (colors.length > 1 && !colorsAreAlternatives)
            return fail(
                'several colours on a sacrifice filter need a printed "or"',
                "colors"
            );
        filter.color = colors.length === 1 ? colors[0]! : [...colors];
    }
    // CR 105.2b — "a multicolored permanent": the filter's colour COUNT bound
    // (`EffectCardFilter.colorCountAtLeast`, read live on the battlefield).
    if (descriptor.multicolored === true) filter.colorCountAtLeast = 2;
    // CR 111.1 — "a nontoken permanent": one represented by a card
    // (`EffectCardFilter.isToken`, the permanent filter's own encoding).
    if (descriptor.nontoken === true) filter.isToken = false;
    // "a nonland permanent": the type the pool goes without
    // (`EffectCardFilter.excludeType`, ANDed with `type`).
    const excluded = descriptor.excludeTypes;
    if (excluded !== undefined)
        filter.excludeType =
            excluded.length === 1 ? excluded[0]! : [...excluded];
    // "other <permanents>": the chooser's pool less the source
    // (`excludeSource`, resolved against the resolving ability's source).
    if (descriptor.excludeSource === true) filter.excludeSource = true;
    const role = descriptor.combatRole;
    if (role !== undefined) {
        if (role.length !== 1 || role[0] !== "attacking")
            return fail(
                'only "attacking" is expressible as a sacrifice filter',
                "combatRole"
            );
        filter.isAttacking = true;
    }
    return ok(filter);
}

/**
 * Descriptor → the `choice` Op's battlefield filter for "return a <descriptor>
 * you control to its owner's hand" (CR 400.3): the CONTROLLER picks one of
 * their own permanents on resolution, nothing is announced.
 *
 * Accepts exactly a permanent type or type list, an optional colour list and
 * "you control", and refuses every other clause rather than dropping it: a
 * dropped clause widens the set of permanents the player may return.
 */
export function ownPermanentChoiceFilterFromDescriptor(
    descriptor: DescriptorIR
): RuleResult<EffectCardFilter> {
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (!["types", "subtypes", "colors", "controller"].includes(field))
            return fail(
                `"${field}" is not expressible as an own-permanent choice filter`,
                field
            );
    }
    if (descriptor.controller !== "you")
        return fail(
            'an own-permanent choice reads "you control"',
            "controller"
        );
    const types = descriptor.types;
    const subtypes = descriptor.subtypes ?? [];
    // CR 205.3m — "a Snail you control": one creature type, naming the
    // permanent on its own.
    if (subtypes.length > 0) {
        if (
            types !== undefined ||
            subtypes.length > 1 ||
            !CREATURE_SUBTYPES.has(subtypes[0]!)
        )
            return fail(
                "an own-permanent choice reads one creature type alone",
                "subtypes"
            );
    } else if (
        types === undefined ||
        !types.every((t) => SACRIFICABLE_TYPES.has(t))
    )
        return fail("an own-permanent choice names a permanent type", "types");
    const filter: EffectCardFilter =
        types === undefined
            ? { subtype: subtypes[0]! }
            : { type: types.length === 1 ? types[0]! : [...types] };
    if (descriptor.colors !== undefined) filter.color = [...descriptor.colors];
    return ok(filter);
}

/**
 * Descriptor → the `choice` Op's filter for a card the controller picks out
 * of their own hand or graveyard ("a basic land card from your hand", "X
 * creature cards from your graveyard" — the moveZone Verb Frame's chosen-card
 * class, `verbFrames.ts`). The same argument classes as a library search, on
 * a CARD noun; "<Subtype> permanent card" (CR 110.4 — a permanent card is any
 * card that is not an instant or sorcery) is written as the subtype plus
 * `excludeType: ["Instant", "Sorcery"]`, the shape every hand-written
 * hand→battlefield drop carries (Goblin Lackey), rather than the search
 * frame's enumerated permanent types: one behaviour, the catalogue's spelling.
 */
export function zoneChoiceFilterFromDescriptor(
    descriptor: DescriptorIR
): RuleResult<EffectCardFilter> {
    // CR 205.3 — "a non-Avatar creature card": a subtype the picked card must
    // NOT have, `EffectCardFilter.excludeSubtype`, read against the card's
    // own `subtypes` in every zone (`matchesCardFilter`). Peeled here, at the
    // hand/graveyard pick, rather than admitted by the library-search frame,
    // whose argument classes stay the ones its fixtures show.
    const excluded = descriptor.excludeSubtypes;
    if (excluded !== undefined && excluded.length > 0) {
        const rest = Object.fromEntries(
            Object.entries(descriptor).filter(
                ([field]) => field !== "excludeSubtypes"
            )
        ) as DescriptorIR;
        const narrowed = zoneChoiceFilterFromDescriptor(rest);
        if (!narrowed.ok) return narrowed;
        return ok({
            ...narrowed.value,
            excludeSubtype:
                excluded.length === 1 ? excluded[0]! : [...excluded],
        });
    }
    // CR 105.2b — "a multicolored creature card": two or more of the five
    // colours, a COUNT (`EffectCardFilter.colorCountAtLeast`), read off the
    // picked card's own colours by `matchesCardFilter` in the hand or
    // graveyard. Peeled here like the subtype exclusion above, so the
    // library-search frame keeps the argument classes its fixtures show.
    if (descriptor.multicolored === true) {
        const rest = Object.fromEntries(
            Object.entries(descriptor).filter(
                ([field]) => field !== "multicolored"
            )
        ) as DescriptorIR;
        const narrowed = zoneChoiceFilterFromDescriptor(rest);
        if (!narrowed.ok) return narrowed;
        return ok({ ...narrowed.value, colorCountAtLeast: 2 });
    }
    const types = descriptor.types;
    if (
        descriptor.card === true &&
        types !== undefined &&
        types.length === PERMANENT_TYPES.length &&
        PERMANENT_TYPES.every((type) => types.includes(type))
    ) {
        const rest = Object.fromEntries(
            Object.entries(descriptor).filter(([field]) => field !== "types")
        ) as DescriptorIR;
        const narrowed = librarySearchFilterFromDescriptor(rest);
        if (!narrowed.ok) return narrowed;
        return ok({
            ...narrowed.value,
            excludeType: ["Instant", "Sorcery"],
        });
    }
    return librarySearchFilterFromDescriptor(descriptor);
}

/**
 * Descriptor → what a library search may find (CR 701.23a — "a card that
 * matches the given description"), as an `EffectCardFilter`.
 *
 * The argument classes the `search` Verb Frame accepts (`verbFrames.ts`):
 * card types, subtypes, one supertype, colours, excluded card types
 * ("nonland") and a numeric mana-value ceiling, always on a CARD noun — a library holds cards, so "a creature"
 * without "card" is a phrase we have misread. Every other descriptor clause
 * (a chosen type, an exclusion, a controller, a P/T bound, "X") fails the
 * frame by name rather than searching wider or narrower than the card said.
 * `plural` is the caller's to check against its quantity.
 *
 * Field order is the Compiled Definition's: `type`, `subtype`, `supertype`,
 * `color`, `manaValueAtMost` — the lockfile serialises keys as built.
 */
export function librarySearchFilterFromDescriptor(
    descriptor: DescriptorIR
): RuleResult<EffectCardFilter> {
    if (descriptor.card !== true)
        return fail("a library search finds cards", "card");
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (
            ![
                "types",
                "subtypes",
                "supertypes",
                "colors",
                "excludeTypes",
                "mvFilter",
                "card",
                "plural",
            ].includes(field)
        )
            return fail(
                `"${field}" is not an argument class the search frame reads`,
                field
            );
    }
    const filter: EffectCardFilter = {};
    const types = descriptor.types;
    if (types !== undefined)
        filter.type = types.length === 1 ? types[0]! : [...types];
    const subtypes = descriptor.subtypes;
    if (subtypes !== undefined)
        filter.subtype = subtypes.length === 1 ? subtypes[0]! : [...subtypes];
    const supertypes = descriptor.supertypes;
    if (supertypes !== undefined) {
        if (supertypes.length !== 1)
            return fail("a library search names one supertype", "supertypes");
        filter.supertype = supertypes[0]!;
    }
    const colors = descriptor.colors;
    if (colors !== undefined)
        filter.color = colors.length === 1 ? colors[0]! : [...colors];
    // CR 205.2a — "nonland card": a card type the match must NOT have.
    const excludeTypes = descriptor.excludeTypes;
    if (excludeTypes !== undefined && excludeTypes.length > 0)
        filter.excludeType =
            excludeTypes.length === 1 ? excludeTypes[0]! : [...excludeTypes];
    const mv = descriptor.mvFilter;
    if (mv !== undefined) {
        if (
            mv.min !== undefined ||
            mv.equals !== undefined ||
            mv.max === undefined
        )
            return fail(
                'a library search reads "with mana value N or less" and "with mana value X or less" only',
                "mvFilter"
            );
        // CR 107.3 — "X" is the X the source announced; whether the site
        // announces one is the lowering's gate (`lowerFrameChain`), the same
        // gate a target filter's X passes.
        filter.manaValueAtMost = mv.max === "X" ? { X: true } : mv.max;
    }
    return ok(filter);
}

/**
 * Descriptor → the `choice` Op's battlefield filter for "untap up to N lands"
 * (CR 701.26b): the chooser picks from EVERY player's battlefield, because the
 * phrase prints no "you control" (CR 109.2).
 *
 * Accepts exactly a plural permanent type or type list and refuses every other
 * clause, "you control" included: that is a different pool (the chooser's own),
 * and reading it here would widen or narrow the legal picks silently.
 */
export function unqualifiedPermanentChoiceFilter(
    descriptor: DescriptorIR
): RuleResult<EffectCardFilter> {
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (!["types", "plural"].includes(field))
            return fail(
                `"${field}" is not expressible as an all-battlefields choice filter`,
                field
            );
    }
    const types = descriptor.types;
    if (
        descriptor.plural !== true ||
        types === undefined ||
        !types.every((t) => SACRIFICABLE_TYPES.has(t))
    )
        return fail("the choice names plural permanent types", "types");
    return ok({ type: types.length === 1 ? types[0]! : [...types] });
}

/** "creatures they control", "creatures and planeswalkers that player controls". */
const SUPERLATIVE_SET = /^(.+) (?:they control|that player controls)$/;

/**
 * "with the greatest <stat> among <set>" (CR 608.2h) → the `choice` Op's
 * superlative, for the sacrifice filter it follows.
 *
 * The stat is a parameter (`power`, `mana value`); the SET is not: the engine
 * ranks the sacrificing player's own permanents that the filter matches, so the
 * printed set is accepted only when it IS that pool — the filter's own type
 * list, controlled by the sacrificing player ("they control", "that player
 * controls"). Any other set ("creatures you control", "creatures on the
 * battlefield", "attacking creatures") would rank a different pool than the
 * engine does and is refused, as is every extreme but "greatest".
 */
export function superlativeFromClause(
    extreme: string,
    stat: string,
    set: string,
    filter: EffectCardFilter,
    ctx: unknown
): RuleResult<EffectChoiceSuperlative> {
    if (extreme !== "greatest")
        return fail(
            `"${extreme}" is not a superlative this grammar reads`,
            extreme
        );
    const statKey =
        stat === "power"
            ? "power"
            : stat === "mana value"
              ? "mana-value"
              : null;
    if (statKey === null)
        return fail(`"${stat}" is not a stat a superlative ranks by`, stat);
    const printed = SUPERLATIVE_SET.exec(set);
    if (printed === null)
        return fail(
            `"${set}" is not a set a superlative ranks over — only the sacrificing player's own permanents`,
            set
        );
    const setTypes = new Set<CardType>();
    for (const part of printed[1]!.split(" and ")) {
        const noun = descriptorRule.run(part, ctx);
        if (!noun.ok) return noun;
        const fields = Object.entries(noun.value).filter(
            ([, value]) => value !== undefined
        );
        if (
            noun.value.types === undefined ||
            noun.value.types.length !== 1 ||
            noun.value.plural !== true ||
            fields.length !== 2
        )
            return fail(`"${part}" is not a plural permanent type`, part);
        setTypes.add(noun.value.types[0]!);
    }
    const candidateTypes = new Set(
        Array.isArray(filter.type) ? filter.type : [filter.type]
    );
    if (
        Object.keys(filter).length !== 1 ||
        candidateTypes.size !== setTypes.size ||
        ![...candidateTypes].every((type) => setTypes.has(type as CardType))
    )
        return fail(
            `the set "${set}" is not the candidates' own permanent types`,
            set
        );
    // CR 208.3 — only a creature has power, so a power ranking over any other
    // pool would rank permanents with no value.
    if (statKey === "power" && filter.type !== "Creature")
        return fail("only creatures can be ranked by power", "power");
    return ok({ stat: statKey, extreme: "greatest" });
}

/**
 * CR 601.2c — the optional-count heads grammar v0 reads, head → count.
 *
 * "Up to one target creature" announces between zero and one target, so the
 * whole of its lowering is `TargetRequirement.count` — the ops downstream still
 * reference ONE positional slot (`{ target: 0 }`) and the interpreter already
 * skips an op whose slot resolved to nothing (CR 608.2b). "Up to two" is the
 * same count with a WIDTH: it occupies two positional slots, its noun is
 * plural to say so, and the verb it heads has to fan its op out over both
 * (`lowerEffects.ts` — `objectSelectors`). A verb with no fan-out refuses it
 * rather than acting on the first slot only, which is the half-a-feature this
 * grammar used to forbid by refusing the head itself.
 *
 * "Up to X target …" stays out: its width is a fact about the CAST (the
 * announced X), not about the sentence, so neither the fan-out nor a later
 * group's first index can be written down at compile time (`announcedSlots`).
 */
const COUNT_HEADS: ReadonlyMap<string, TargetRequirement["count"]> = new Map<
    string,
    TargetRequirement["count"]
>([
    ["one or two target ", { min: 1, max: 2 }],
    ["two target ", 2],
    ["three target ", 3],
    ["up to one target ", { min: 0, max: 1 }],
    ["up to two target ", { min: 0, max: 2 }],
    ["up to three target ", { min: 0, max: 3 }],
]);

/**
 * `"target creature you control"`, `"any target"`, `"up to one target
 * creature or planeswalker"`, `"up to two target creature cards from your
 * graveyard"` — a descriptor introduced by the word "target" (CR 115.1),
 * optionally under a CR 601.2c count head: "up to N", a RANGE from zero,
 * "one or two", or a
 * fixed "two" / "three", which demands an appropriate object for EACH target.
 */
/**
 * Does this span OPEN a target phrase (CR 115.1)?
 *
 * Exported because `subjectRule` dispatches on the same openings and must not
 * keep its own copy of them: a head added to `COUNT_HEADS` that a
 * second prefix list did not learn is a phrase this file reads and the subject
 * cascade hands to the player-reference rule instead, which is a refusal
 * attributed to the wrong span.
 */
export function opensTargetPhrase(span: string): boolean {
    if (span === "any target" || span.startsWith("target ")) return true;
    if (span === ANY_NUMBER_OF_TARGET_SPELLS) return true;
    for (const head of COUNT_HEADS.keys())
        if (span.startsWith(head) || span.startsWith(otherHead(head)))
            return true;
    return false;
}

/**
 * CR 115.3 — does this span open with "up to N OTHER target …"? The word sits
 * between the count and "target", so the subject reader asks here rather than
 * spelling the heads again. The requirement this file builds for it carries
 * `excludeSource`, the reading of a FIRST group on a permanent's ability; a
 * later group means other than the earlier picks, which only the lowering's
 * walk can tell apart.
 */
export function opensOtherTargetPhrase(span: string): boolean {
    for (const head of COUNT_HEADS.keys())
        if (span.startsWith(otherHead(head))) return true;
    return false;
}

/** CR 601.2c — each of the group may be of either type. */
const EITHER_TYPE_NOUN = /^(\w+s) and\/or (\w+s)$/;
/** CR 601.2c — "creature cards EACH with mana value 2 or less": the bound is
 *  every member's own, which is what a requirement's filter already says of
 *  each target it admits. Read behind a plural noun only. */
const DISTRIBUTED_BOUND = /^(\S.*s) each (with .+)$/;
/** CR 108.3 — "… you own", said of the group as a whole: whoever controls each
 *  member, its owner is the chooser. */
const OWNED_TAIL = " you own";
/** CR 601.2c — "controlled by different players", said of the group as a whole. */
const DIFFERENT_CONTROLLERS_TAIL = " controlled by different players";

/** A group's noun phrase with the "each" of {@link DISTRIBUTED_BOUND} folded
 *  into the plain qualifier it distributes. */
export function foldDistributedBound(noun: string): string {
    return noun.replace(DISTRIBUTED_BOUND, "$1 $2");
}

/**
 * The group a count head announces (CR 601.2c): the plural noun phrase after
 * the word "target", each of whose members may be of either of two types, and
 * the relation the members' controllers are bound by.
 */
function countedTargetGroup(
    noun: string,
    count: TargetRequirement["count"],
    ctx: RuleContext
): RuleResult<TargetRequirement> {
    const apart = noun.endsWith(DIFFERENT_CONTROLLERS_TAIL);
    const owned = noun.endsWith(OWNED_TAIL);
    const members = apart
        ? noun.slice(0, -DIFFERENT_CONTROLLERS_TAIL.length)
        : owned
          ? noun.slice(0, -OWNED_TAIL.length)
          : noun;
    // "A or B" under a fixed plural count is a spelling no card prints.
    if (typeof count === "number" && / or /.test(members))
        return fail('a fixed group joins two types with "and/or"', noun);
    const descriptor = targetDescriptorRule.run(
        foldDistributedBound(members).replace(EITHER_TYPE_NOUN, "$1 or $2"),
        ctx
    );
    if (!descriptor.ok) return descriptor;
    const requirement = targetRequirementFromDescriptor(
        descriptor.value,
        count
    );
    if (requirement.ok && owned) {
        // Ownership of a battlefield permanent: a graveyard card's owner is
        // already what its requirement's `controller` says.
        if (requirement.value.zone !== undefined)
            return fail('"you own" bounds a group of permanents', noun);
        return ok({ ...requirement.value, owner: "you" });
    }
    if (!requirement.ok || !apart) return requirement;
    // The clause names a permanent's controller, and relates two or more.
    if (
        requirement.value.zone !== undefined ||
        requirement.value.controller !== undefined
    )
        return fail(
            '"controlled by different players" bounds a group of permanents nothing else assigns a controller to',
            noun
        );
    return ok({ ...requirement.value, differentControllers: true });
}

/**
 * "up to one other target creature": the "other" sits between the
 * count and the word "target", so it is a head of its own. It reads exactly as
 * the descriptor's "other" does ("target other creature"): every object but the
 * source (`excludeSource`).
 */
function otherHead(head: string): string {
    return head.replace(/ target $/, " other target ");
}

/**
 * CR 105.1 — the colour words a narrowed stack phrase is read for. A closed
 * subset of {@link COLOR_WORDS}: only the colours a printed counter or blast
 * names ("blue", "red", "black") have a fixture, and a colour this table lacks
 * is refused under its own gap key rather than read by analogy.
 */
const STACK_COLOR_WORDS: ReadonlyMap<string, Color> = new Map([
    ["blue", "U"],
    ["red", "R"],
    ["black", "B"],
]);

/**
 * CR 601.2c + CR 112.1 — "any number of target spells": a variable number of
 * spells announced into ONE requirement, from zero (the count of CR 601.2c
 * alone, with no divide budget to need one). Read by exact spelling, like
 * every stack phrase here; "any number of target <permanents>" stays refused:
 * each battlefield verb would need its own open-ended fan-out.
 */
const ANY_NUMBER_OF_TARGET_SPELLS = "any number of target spells";

/** CR 115.2 — "target <colour> spell": a spell of that colour on the stack. */
const STACK_COLOR_SPELL = /^target (blue|red|black) spell$/;
/**
 * CR 115.2 — "target spell if it's <colour>": the conditional spelling of the
 * same colour restriction (the Blast cycle). Pyroblast and Hydroblast print
 * it; the colours are the two the cycle names.
 */
const STACK_SPELL_IF_COLOR = /^target spell if it's (blue|red)$/;
/** CR 202.3 + CR 115.2 — "target spell if its mana value is N or less". */
const STACK_SPELL_MV_AT_MOST =
    /^target spell if its mana value is (\d+) or less$/;
/** CR 105.1 + CR 202.3 — "target red or green spell with mana value N or less". */
const STACK_RED_OR_GREEN_SPELL_MV_AT_MOST =
    /^target red or green spell with mana value (\d+) or less$/;

/** CR 205.2a — the card types a counter's "X or Y spell" union may name. */
const STACK_TYPE_WORDS: ReadonlyMap<string, CardType> = new Map([
    ["artifact", "Artifact"],
    ["creature", "Creature"],
    ["enchantment", "Enchantment"],
    ["instant", "Instant"],
    ["planeswalker", "Planeswalker"],
    ["sorcery", "Sorcery"],
]);

/**
 * CR 205.2a + CR 202.3 — the spell descriptor of a stack target, read as two
 * facets: "target [<types>] spell [with mana value <bound>]". Each facet lives
 * beside `type: "spell"` on the requirement, so it is read here and not by a
 * `DescriptorIR` whose permanent adjectives a spell would silently drop.
 *
 *  - The TYPE facet: one card type ("artifact spell", `spellTypeFilter`), its
 *    negation ("nonartifact spell", `spellExcludeTypeFilter`), or a list of
 *    two or three ("artifact or enchantment", "enchantment, instant, or
 *    sorcery"): a spell of ANY of them. A subtype ("Aura") or supertype
 *    ("legendary") is not a card type (CR 205.2a), so it stays refused.
 *  - The MANA VALUE facet (CR 202.3): exactly N, "N or less", "N or greater",
 *    or X — the X the source announced, which is the number chosen for it
 *    while the countered spell is on the stack too (CR 202.3e). A source with
 *    no {X} to announce is refused at lowering (CR 107.3).
 *
 * `null` = not this descriptor; the caller's other exact spellings get their
 * turn.
 */
const SPELL_DESCRIPTOR = /^target (?:(.+) )?spell(?: with mana value (.+))?$/;
const SPELL_TYPE_LIST = /^(?:(\w+), (\w+), or |(\w+) or )(\w+)$/;
const SPELL_MANA_VALUE = /^(\d+|X)(?: or (less|greater))?$/;

function spellTypeFacet(words: string): Partial<TargetRequirement> | null {
    const negated = words.match(/^non(\w+)$/);
    if (negated !== null) {
        const type = STACK_TYPE_WORDS.get(negated[1]!);
        return type === undefined ? null : { spellExcludeTypeFilter: type };
    }
    const single = STACK_TYPE_WORDS.get(words);
    if (single !== undefined) return { spellTypeFilter: single };
    const list = words.match(SPELL_TYPE_LIST);
    if (list === null) return null;
    const named = list.slice(1).filter((word) => word !== undefined);
    const types = named.map((word) => STACK_TYPE_WORDS.get(word));
    if (types.includes(undefined) || new Set(named).size !== named.length)
        return null;
    return { spellTypeFilter: types as CardType[] };
}

function spellManaValueFacet(
    bound: string
): Pick<TargetRequirement, "mvFilter"> | null {
    const match = bound.match(SPELL_MANA_VALUE);
    if (match === null) return null;
    // An X with a direction ("X or less") is the X a "where X is …" tail
    // defines, not the source's announced one: refused.
    if (match[1] === "X")
        return match[2] === undefined ? { mvFilter: { equals: "X" } } : null;
    const value = Number(match[1]);
    if (match[2] === "less") return { mvFilter: { max: value } };
    if (match[2] === "greater") return { mvFilter: { min: value } };
    return { mvFilter: { equals: value } };
}

function spellDescriptorRequirement(span: string): TargetRequirement | null {
    const match = span.match(SPELL_DESCRIPTOR);
    if (match === null) return null;
    const types = match[1] === undefined ? {} : spellTypeFacet(match[1]);
    const value = match[2] === undefined ? {} : spellManaValueFacet(match[2]);
    if (types === null || value === null) return null;
    // The bare "target spell" is the shared target filter's own reading.
    if (match[1] === undefined && match[2] === undefined) return null;
    return {
        type: "spell",
        count: 1,
        ...types,
        ...value,
    } as TargetRequirement;
}

/**
 * CR 115.2 + CR 113.3 — the narrowed stack-object phrases, read by
 * exact spelling for the reason the bare "target spell" is: every facet lives
 * beside `type: "spell"` on the requirement (`colorFilter`, `spellTypeFilter`,
 * `mvFilter`, `spellStackKind`, …), not in a descriptor whose adjectives would
 * be dropped silently. `null` = not a narrowed stack phrase.
 *
 * NOT part of {@link targetFilterRule}: the phrases are read by the counter
 * verb (`effectClause.ts`) and, for "target noncreature spell" alone, the
 * `gainControlOfSpell` frame (`verbFrames.ts`). A shared reading would hand every stack verb
 * ("target artifact or enchantment spell becomes the color of your choice",
 * "copy target activated or triggered ability") a narrowing it has no
 * fixture for, and the lace templates' refusals would silently turn into
 * accepted lines.
 */
export function narrowedStackRequirement(
    span: string
): TargetRequirement | null {
    // CR 115.2 — a spell is a legal target of a counter, narrowed by its
    // card types and its mana value (`spellDescriptorRequirement`).
    const described = spellDescriptorRequirement(span);
    if (described !== null) return described;
    // CR 113.3b + CR 605.3b — an activated ability on the stack, triggered
    // abilities excluded; a mana ability never gets there (Bind, Squelch).
    if (span === "target activated ability")
        return {
            type: "spell",
            count: 1,
            spellStackKind: "activated-ability",
        } as TargetRequirement;
    // CR 113.3 — an activated or triggered ability on the stack (mana
    // abilities never use the stack, CR 605.3b, so none is targetable).
    if (span === "target activated or triggered ability")
        return {
            type: "spell",
            count: 1,
            spellStackKind: "ability",
        } as TargetRequirement;
    // CR 115.1 + CR 601.2c — "up to one" announces zero or one target.
    if (span === "up to one target activated or triggered ability")
        return {
            type: "spell",
            count: { min: 0, max: 1 },
            spellStackKind: "ability",
        } as TargetRequirement;
    // CR 115.1 + CR 113.3 — a spell of two card types, or an ability: the type
    // list narrows the SPELL half only, the kind says which abilities are in.
    if (
        span === "target instant spell, sorcery spell, or triggered ability" ||
        span ===
            "target instant spell, sorcery spell, activated ability, or triggered ability"
    )
        return {
            type: "spell",
            count: 1,
            spellStackKind: span.includes("activated ability")
                ? "any"
                : "spell-or-triggered-ability",
            spellTypeFilter: ["Instant", "Sorcery"],
        } as TargetRequirement;
    // CR 115.1 — a spell OR ability an opponent controls that targets a land
    // you control (Teferi's Response).
    if (
        span ===
        "target spell or ability an opponent controls that targets a land you control"
    )
        return {
            type: "spell",
            count: 1,
            controller: "opponent",
            spellStackKind: "any",
            spellTargetsPermanentFilter: { types: "Land", controller: "you" },
        } as TargetRequirement;
    const colour =
        span.match(STACK_COLOR_SPELL) ?? span.match(STACK_SPELL_IF_COLOR);
    if (colour !== null)
        return {
            type: "spell",
            count: 1,
            colorFilter: STACK_COLOR_WORDS.get(colour[1]!)!,
        } as TargetRequirement;
    const value = span.match(STACK_SPELL_MV_AT_MOST);
    if (value !== null)
        return {
            type: "spell",
            count: 1,
            mvFilter: { max: Number(value[1]) },
        } as TargetRequirement;
    // CR 105.1 + CR 202.3 + CR 115.2 — "target red or green spell with mana
    // value N or less": a spell of EITHER colour (OR semantics, as the
    // requirement's `colorFilterAny`) within the bound.
    const redOrGreen = span.match(STACK_RED_OR_GREEN_SPELL_MV_AT_MOST);
    if (redOrGreen !== null)
        return {
            type: "spell",
            count: 1,
            colorFilterAny: ["R", "G"],
            mvFilter: { max: Number(redOrGreen[1]) },
        } as TargetRequirement;
    return null;
}

export const targetFilterRule: Rule<TargetRequirement> = subGrammar(
    TARGET_FILTER,
    rule(TARGET_FILTER, (span, ctx) => {
        if (span === "any target")
            return ok({ type: "any", count: 1 } as TargetRequirement);
        // CR 109.2 / 115.1 — a SPELL on the stack is a target of its own kind,
        // not a permanent: `TargetRequirement.type: "spell"` is the whole of
        // it, and every permanent facet below (tap state, power, supertype)
        // is documented as ignored for a spell target. So the phrase is read
        // HERE, by exact spelling, rather than given a `DescriptorIR` noun
        // whose adjectives would all be silently dropped — "target creature
        // spell", "target spell with mana value 3 or less" and "target spell
        // or ability" each narrow the announced set in a way this shape
        // cannot express, and each stays refused under its own gap key.
        if (span === "target spell")
            return ok({ type: "spell", count: 1 } as TargetRequirement);
        // CR 112.2 — a spell's controller is the player who put it on the
        // stack; CR 102.2 — in a two-player game (ADR 0010) the one who
        // isn't you is your opponent.
        if (span === "target spell you don't control")
            return ok({
                type: "spell",
                count: 1,
                controller: "opponent",
            } as TargetRequirement);
        if (span === ANY_NUMBER_OF_TARGET_SPELLS)
            return ok({
                type: "spell",
                count: { min: 0 },
            } as TargetRequirement);
        // CR 115.2 — the two NARROWED stack phrases the lace templates print,
        // read by exact spelling for the same reason the bare one is: each
        // names a facet the engine keeps beside `type` rather than in a
        // descriptor (`spellTypeFilter`, and CR 115.2's "spell OR permanent"
        // union), and a descriptor noun would drop it silently. Every other
        // narrowing ("target creature spell", "target spell with mana value 3
        // or less") stays refused under its own gap key.
        if (span === "target instant or sorcery spell")
            return ok({
                type: "spell",
                count: 1,
                spellTypeFilter: ["Instant", "Sorcery"],
            } as TargetRequirement);
        if (span === "target spell or permanent")
            return ok({
                type: "spell-or-permanent",
                count: 1,
            } as TargetRequirement);
        for (const [head, count] of COUNT_HEADS) {
            if (!span.startsWith(head)) continue;
            return countedTargetGroup(span.slice(head.length), count, ctx);
        }
        for (const [head, count] of COUNT_HEADS) {
            const other = otherHead(head);
            if (!span.startsWith(other)) continue;
            const descriptor = targetDescriptorRule.run(
                span.slice(other.length),
                ctx
            );
            if (!descriptor.ok) return descriptor;
            if (descriptor.value.excludeSource === true)
                return fail('"other" twice', span);
            return targetRequirementFromDescriptor(
                { ...descriptor.value, excludeSource: true },
                count
            );
        }
        // CR 115.1 + CR 120.3 — "target player or planeswalker": the two
        // recipients damage can be dealt to by a burn effect, one announced
        // target of either kind. Read by exact spelling: the descriptor has no
        // player-OR-object noun, and the requirement's type list is the whole
        // of it (no object facet to carry).
        if (span === "target player or planeswalker")
            return ok({
                type: ["player", "Planeswalker"],
                count: 1,
            } as TargetRequirement);
        if (!span.startsWith("target "))
            return fail('a target filter starts with "target "', span);
        const noun = span.slice("target ".length);
        const descriptor = targetDescriptorRule.run(noun, ctx);
        if (!descriptor.ok) return descriptor;
        return targetRequirementFromDescriptor(
            descriptor.value,
            1,
            COLOR_OR_LIST.test(noun)
        );
    })
);

/**
 * CR 601.2d — the count phrase of a "divided as you choose among …"
 * group, phrase → announced count.
 *
 * Every phrase opens at ONE target: CR 601.2d speaks of dividing an effect
 * "among one or more targets", each receiving at least 1, so a division among
 * zero targets has nothing to divide, and the engine's own announcements
 * drive a divide group from `min: 1`. "Any number of" is therefore
 * `{ min: 1 }` with no `max` — the divide budget caps it — where the variable
 * count of CR 601.2c alone would allow zero (the nine shipped divide cards all
 * print `{ min: 1 }` for the same reason). Known narrowing: a spell that
 * ALSO has a value-bearing second sentence could be cast with zero targets as
 * printed and cannot here; the catalogue makes the same choice.
 * "X target …" is not read: its width is a fact about the cast.
 */
const DIVIDED_COUNT_PHRASES: ReadonlyMap<string, TargetRequirement["count"]> =
    new Map<string, TargetRequirement["count"]>([
        ["one or two", { min: 1, max: 2 }],
        ["one, two, or three", { min: 1, max: 3 }],
        ["any number of", { min: 1 }],
    ]);

/**
 * `"one or two targets"`, `"any number of target creatures"`, `"one, two, or
 * three target creatures with flying"` — the recipient group of a divided
 * effect (CR 601.2d), read as ONE `TargetRequirement` carrying the count
 * range. The divide budget (`divideAsChosen`) is the LOWERING's to add: it is
 * the effect's magnitude, which this phrase does not print.
 *
 * The count phrase is matched as a whole and the rest is the ordinary plural
 * target descriptor, so an adjective or subtype the descriptor cannot read
 * ("attacking or blocking", "and/or") refuses the group under the
 * descriptor's own reason rather than being skipped.
 */
export const dividedTargetsRule: Rule<TargetRequirement> = subGrammar(
    TARGET_FILTER,
    rule(TARGET_FILTER, (span, ctx) => {
        for (const [phrase, count] of DIVIDED_COUNT_PHRASES) {
            if (span === `${phrase} targets`)
                return ok({ type: "any", count } as TargetRequirement);
            const head = `${phrase} target `;
            if (!span.startsWith(head)) continue;
            const descriptor = targetDescriptorRule.run(
                span.slice(head.length),
                ctx
            );
            if (!descriptor.ok) return descriptor;
            return targetRequirementFromDescriptor(descriptor.value, count);
        }
        return fail(
            'a divided group opens with "one or two", "one, two, or three" or "any number of"',
            span
        );
    })
);

/**
 * Descriptor → `PermanentFilter` for a CONTINUOUS STATIC effect (CR 611.2).
 *
 * The third of this file's derived shapes, and the one with the narrowest
 * reader: a compiled static's predicate sees a `PermanentView`, which carries
 * no `staticAbilities` and no live supertype array. A field this filter could
 * not be evaluated against would fail closed INSIDE the matcher — an anthem
 * that buffs nobody, which looks exactly like an anthem nobody noticed. So the
 * accepted vocabulary is `STATIC_FILTER_FIELDS` (`cards/compiledStatics.ts`),
 * declared beside the predicate that has to feed it rather than copied here,
 * and anything outside it refuses the card.
 *
 * Wider than `permanentFilterFromDescriptor` in exactly two places, both of
 * which a cost filter refuses for reasons that do not apply here: `controller`
 * ("creatures YOU control" — CR 109.5, the effect's controller) and `colors`
 * ("WHITE creatures get +1/+1" — Crusade), which the predicate answers through
 * `StaticEffectContext.getColors`.
 *
 * A bare subtype noun gets its implied card type (CR 205.3m — "Goblins you
 * control" are creatures), matching what the hand-written catalogue writes:
 * every tribal lord's `applies` opens with `ctx.isCreature(target)` before it
 * looks at the subtype.
 */
export function staticFilterFromDescriptor(
    descriptor: DescriptorIR,
    evaluation: StaticFilterEvaluation
): RuleResult<PermanentFilter> {
    if (descriptor.player !== undefined || descriptor.anyTarget === true)
        return fail("a player has no power, toughness or keywords", "player");
    if (descriptor.card === true || descriptor.zone !== undefined)
        return fail(
            "a continuous static effect applies to permanents (CR 611.2)",
            "zone"
        );
    // CR 205.3 — `PermanentFilter.subtypes` is matched with `.some()`, i.e. OR.
    // `DescriptorIR` reaches this array from two grammatically opposite
    // sources and does not record which: an or-list noun ("Goblins or Elves",
    // genuinely OR) and STACKED ADJECTIVES ("Eldrazi Spawn creatures", which
    // is AND in English). Encoding the second as OR is a real misread —
    // Broodwarden's "Eldrazi Spawn creatures you control get +2/+1" would buff
    // every bare Eldrazi on the board. `readNoun` already refuses the same
    // conflation for TYPES ("artifact creature"); nothing refused it for
    // subtypes, so this does. Fixing it properly means teaching `DescriptorIR`
    // to carry the conjunction, which is a change to the target and cost sites
    // too — see docs/findings/2700-descriptor-subtype-conjunction.md.
    // A printed "and" list ("Rabbits, Bats, Birds, and Mice", CR 205.3) is
    // marked `subtypeUnion` by the reader that admits it: genuinely OR, the
    // `.some()` this filter already means.
    if (
        (descriptor.subtypes?.length ?? 0) > 1 &&
        descriptor.subtypeUnion !== true
    )
        return fail(
            "several subtypes at once: the filter cannot say whether they are AND or OR (CR 205.3)",
            (descriptor.subtypes ?? []).join(" ")
        );

    const filter: Record<string, unknown> = {};
    if (descriptor.types) filter.types = [...descriptor.types];
    else {
        const implied = impliedTypes(descriptor.subtypes);
        if (implied !== undefined) filter.types = implied;
    }
    if (descriptor.subtypes) filter.subtypes = [...descriptor.subtypes];
    if (descriptor.supertypes) filter.supertypes = [...descriptor.supertypes];
    if (descriptor.excludeTypes)
        filter.excludeTypes = [...descriptor.excludeTypes];
    if (descriptor.excludeSubtypes)
        filter.excludeSubtypes = [...descriptor.excludeSubtypes];
    if (descriptor.excludeSupertypes)
        filter.excludeSupertypes = [...descriptor.excludeSupertypes];
    if (descriptor.colors) filter.colors = [...descriptor.colors];
    if (descriptor.controller !== undefined)
        filter.controllerRelation =
            descriptor.controller === "you" ? "you" : "opponents";
    if (descriptor.tapped !== undefined)
        filter.tapped = descriptor.tapped === "tapped";
    // `isAttacking` + `isBlocking` on a PermanentFilter is an AND; the
    // "attacking or blocking" disjunction has no such shape (fail-closed).
    if ((descriptor.combatRole?.length ?? 0) > 1)
        return fail(
            '"attacking or blocking" is not expressible as a continuous static filter',
            "combatRole"
        );
    for (const role of descriptor.combatRole ?? []) {
        if (role === "attacking") filter.isAttacking = true;
        else filter.isBlocking = true;
    }
    // CR 111.1 — "creature tokens you control": the permanent is a token, a
    // status the view carries and no effect changes. Its twin "nontoken"
    // stays refused here: no golden pins a static over nontoken permanents.
    if (descriptor.token === true) filter.isToken = true;

    // Every field the descriptor carried and this filter did NOT read. Written
    // as a residue check rather than as an allow-list of descriptor keys for
    // the reason `rule.ts` has no `rest` field: a new `DescriptorIR` member
    // that nobody wires up here must fail the card, not be dropped.
    for (const [field, value] of Object.entries(descriptor)) {
        if (value === undefined) continue;
        if (READ_BY_STATIC_FILTER.has(field)) continue;
        return fail(
            `"${field}" is not expressible as a continuous static filter`,
            field
        );
    }
    const allowed =
        evaluation === "materialised"
            ? MATERIALISED_FILTER_FIELDS
            : STATIC_FILTER_FIELDS;
    for (const field of Object.keys(filter)) {
        // Tripwire: the mapping above must not invent a field the predicate
        // cannot feed (see `STATIC_FILTER_FIELDS`'s own doc comment), nor one
        // the effect's evaluation model cannot keep LIVE (see
        // `MATERIALISED_FILTER_FIELDS`).
        if (!allowed.has(field))
            return fail(
                evaluation === "materialised" && STATIC_FILTER_FIELDS.has(field)
                    ? `"${field}" is outside MATERIALISED_FILTER_FIELDS: a materialised effect is never re-read`
                    : `"${field}" is not a static filter field`,
                field
            );
    }
    if (Object.keys(filter).length === 0)
        return fail("static filter matches everything", "filter");
    return ok(filter as PermanentFilter);
}

/**
 * How the effect this filter belongs to is evaluated by the engine.
 *
 * `recomputed` — read afresh every time (`pt-buff`, `pt-cda`).
 * `materialised` — written onto the target once at apply time and never
 * re-read (`keyword-grant`). See {@link MATERIALISED_FILTER_FIELDS}.
 */
export type StaticFilterEvaluation = "recomputed" | "materialised";

/** `DescriptorIR` members {@link staticFilterFromDescriptor} consumes. */
const READ_BY_STATIC_FILTER: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
    "subtypeUnion",
    "supertypes",
    "excludeTypes",
    "excludeSubtypes",
    "excludeSupertypes",
    "colors",
    "controller",
    "tapped",
    "combatRole",
    "token",
    // Carries no filtering meaning — the CALLER decides whether a plural noun
    // is required (an anthem needs one, "this creature gets" does not).
    "plural",
]);
