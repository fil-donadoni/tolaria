/**
 * Shared sub-grammar: EFFECT SENTENCES (CR 113.3b, CR 608.2).
 *
 * One Oracle sentence → one `EffectSentenceIR`. The IR stays in the sentence's
 * own vocabulary ("pump", "bounce") rather than in the interpreter's, for the
 * reason `ir.ts` gives: "did we understand the sentence?" and "how does the
 * engine encode it?" are separate questions with separate failure modes, and
 * collapsing them means a lowering bug reads as a parse bug.
 *
 * ── What a sentence may NOT do here ────────────────────────────────────────
 *
 * Every rule below consumes a WHOLE sentence. There is no "leading verb wins"
 * dispatch and no optional trailing group: "Destroy target creature" and
 * "Destroy target creature at the beginning of the next end step" differ by a
 * clause that changes when the effect happens, and a grammar that matched the
 * first inside the second would be the competitor's largest documented misparse
 * bucket reproduced exactly.
 *
 * ── Anaphora ───────────────────────────────────────────────────────────────
 *
 * "It", "that creature", "that player" are refused, with ONE exception that is
 * not really anaphora at all: "It can't be regenerated." is a MODIFIER of the
 * destroy sentence it follows (CR 701.19c on regenerate), carrying no referent
 * of its own, and it is parsed as such — a modifier that finds no destroy in front of it fails
 * the line rather than being dropped.
 */

import { equalToAsX, mapMagnitude, splitForEach } from "./countedAmount";
import { readManaCost } from "../../manaCost";
import type {
    Color,
    EffectCardFilter,
    EffectManaPool,
    ManaValueBound,
    MayPayCost,
    TargetRequirement,
} from "../../../cards/types";
import type { KeywordIR } from "../ir";
import type {
    CardType,
    ManaPersistence,
    NameRestriction,
} from "../../../cards/types";
import { PERMANENT_TYPES } from "../../../cards/types";
import type { Phase } from "../../../gre/types";
import type { PermanentFilter } from "../../../cards/filters";
import {
    compareTraces,
    fail,
    ok,
    rule,
    type FailureTrace,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
} from "../../rule";
import {
    frameOf,
    readFrameChain,
    readOwnPermanentChoice,
    REVEAL_UNTIL_FILTERS,
    replacementBody,
    withoutInstead,
    type ExiledCardGateIR,
    type FrameChainIR,
    type FrameIR,
    type GateConditionIR,
    type MoveObjectIR,
    type PairFateIR,
} from "./verbFrames";
import {
    foldActedOnControllers,
    readActedOnControllersSentence,
    type ActedOnControllersSearchIR,
    type ThosePlayersChainIR,
} from "./actedOnControllers";
import { readSearcherChain } from "./searcherChain";
import {
    foldLibrarySearchPair,
    readLibrarySearchPairSentence,
    type FindChainIR,
    type LoneLibrarySearchIR,
} from "./librarySearchPair";
import { splitEntryCounter } from "./entryCounter";
import { keywordVocabulary } from "./keywordVocabulary";
import { readQuotedAbilityOf } from "./quotedAbilityReader";
import type { QuotedAbilityIR } from "./staticClause";
import { durationRule, type DurationIR } from "./duration";
import { playerRefRule, type PlayerRefIR } from "./playerRef";
import {
    countedSetRule,
    numberOfSetRule,
    readNumberWord,
    YOUR_SPEED,
    CREATURE_DIED_UNDER_YOUR_CONTROL_THIS_TURN,
    type CountedSetIR,
} from "./quantity";
import { isSelfPhrase } from "./cost";
import { isOwnName } from "./ownName";
import { readSubtypeList } from "./subtypeList";
import { SELF_MARKER } from "../../normalize";
import type { ParseContext } from "../../types";
import {
    comparativeControlsRule,
    controlsRule,
    countedControlsRule,
    kickedConditionRule,
    kickedPermanentConditionRule,
    type ComparativeControlsIR,
    type KickedRefIR,
    graveyardCardTypesRule,
    readSelfCounterThreshold,
    type SelfCounterThresholdIR,
} from "./condition";
import {
    controlledPluralRule,
    creatureSweepRecipientRule,
    massSubjectRule,
    type MassSubjectIR,
    type PermanentSweepSelector,
} from "./massSubject";
import {
    COLOR_OR_LIST,
    COLOR_WORDS,
    TYPE_NOUNS,
    type DescriptorIR,
    descriptorRule,
    ownPermanentChoiceFilterFromDescriptor,
    dividedTargetsRule,
    narrowedStackRequirement,
    permanentFilterFromDescriptor,
    foldDistributedBound,
    isUpToOneTarget,
    opensTargetPhrase,
    opensOtherTargetPhrase,
    sacrificeFilterFromDescriptor,
    unqualifiedPermanentChoiceFilter,
    targetDescriptorRule,
    targetFilterRule,
    targetRequirementFromDescriptor,
} from "./targetFilter";
import { BASIC_LAND_SUBTYPE_ORDER, CREATURE_SUBTYPES } from "./subtypes";
import { readPumpThenColor } from "./pumpColorChain";
import { readThenChain } from "./thenChain";
import { readOptionalPayment, type PaymentLegIR } from "./optionalPayment";
import { readUnlessPayment } from "./unlessPayment";
import { readSpellFilter } from "./spellClass";
import { readAndChain } from "./andChain";
import { readThisTurnTrigger } from "./thisTurnTrigger";
import {
    foldCoinFlipSeries,
    readCoinFlipSentence,
    type CoinFlipMarker,
} from "./coinFlipSeries";
import {
    createTokenRule,
    readTokenFollowUp,
    withQuotesOnToken,
    withTokenQuotes,
    type TokenQuotesIR,
    investigateRule,
    roleTokenRule,
    linkedExileTokenRule,
    type CreateTokenIR,
    type LinkedExileTokenIR,
} from "./tokenSpec";
import type { RoleTokenName } from "../../../cards/sharedTokens";
import {
    printsAmongPick,
    printsRevealedPickOffer,
    printsCategoryPick,
    readAmongBattlefieldRoute,
    readAmongHandRoute,
    readAmongBattlefieldSentence,
    readAmongPickSentence,
    readAmongRevealSentence,
    readCategoryPick,
    type AmongPickIR,
    type AmongPickSentenceIR,
    type CategoryAxis,
} from "./fromAmong";
import { readRemainExiledSentence, type RemainExiledIR } from "./remainExiled";
import {
    CHOOSE_ONE_OF_THEM,
    readImpulsePlaySentence,
    type ImpulsePlayIR,
    type ImpulseWindowIR,
} from "./impulsePlay";
import {
    foldTopCardRuns,
    printsTopCardOffer,
    readTopCardIfYouDo,
    readTopCardSentence,
    type TopCardStepIR,
    type TopCardWindowIR,
} from "./topCardSentence";
import {
    foldLifeBidding,
    readLifeBiddingSentence,
    type LifeBiddingStep,
} from "./lifeBidding";
import {
    EXILED_CARD_TO_HAND,
    readExiledCardOffer,
    type ExiledCardOfferIR,
} from "./exiledCardOffer";

export const EFFECT_CLAUSE = "effect clause";

/** CR 115.3 — the head that marks an announcement as excluding an earlier one. */
const ANOTHER_HEAD = "another target ";

/** CR 120.3 — the exact damage-recipient union `subjectRule` reads whole. */
const EACH_CREATURE_AND_EACH_PLAYER = "each creature and each player";
/** CR 608.2c — an announced own-creature target, named again by its
 *  descriptor (`announced-by-descriptor`). */
const ANNOUNCED_OWN_CREATURE = "the creature you control";
/** CR 120.3 + CR 109.5 — the opponent-scoped recipient union, in the two
 *  spellings the corpus prints it (Tectonic Hazard; Sarkhan, Dragonsoul). */
const EACH_OPPONENT_AND_THEIR_CREATURES = new Set([
    "each opponent and each creature they control",
    "each opponent and each creature your opponents control",
]);
/** CR 601.2c — the damage recipient "each of X targets", read as one exact
 *  phrase: a descriptor after it ("each of X target creatures") is a different
 *  announcement and is not read. */
const EACH_OF_X_TARGETS = "each of X targets";
/** CR 120.3 — the player half of a creature sweep that is not the exact phrase. */
const AND_EACH_PLAYER = " and each player";

/**
 * CR 107.3 — an effect's MAGNITUDE: a printed number, or the announced {X}.
 *
 * `X` is read by the GRAMMAR wherever a count word is read, and refused by the
 * LOWERING at every site whose source has no `{X}` pip to announce
 * (`lowerEffects.ts` — `lowerAmount`). The split is deliberate: whether the
 * word "X" appears is a fact about the sentence, whereas whether an X was
 * announced is a fact about the COST, which lives on the card and on the
 * ability, not in this span. Reading it here and judging it there keeps a
 * "deals X damage" line on a card with no {X} an honest `unparsed` rather than
 * a card that deals zero.
 */
export type AmountIR =
    | { readonly kind: "fixed"; readonly value: number }
    | { readonly kind: "x" }
    /** CR 107.3 — "twice X": the announced X times a printed multiplier.
     *  Read only by the look window; `lowerAmount` accepts it only where the
     *  site's X is the spell's own announced X. */
    | { readonly kind: "scaled-x"; readonly times: number }
    /**
     * CR 120.1 + CR 208.1 + CR 608.2h — "(twice) its power" where "its" is the
     * sentence's own DEALER, a creature other than the source (Rabid Bite,
     * Polliwallop): read live as the damage is dealt, scaled by `times`. Only
     * a `deal-damage` sentence naming that `dealer` binds it; every other
     * site refuses the amount.
     */
    | { readonly kind: "dealer-power"; readonly times: 1 | 2 }
    /**
     * "that much": the magnitude the trigger's own event carried (CR 120.3 —
     * the damage dealt). Read here as words, bound by the lowering SITE: a head
     * that carries no magnitude refuses the line rather than reading 0.
     */
    | { readonly kind: "event-amount" }
    /**
     * CR 603.10a + CR 608.2h — "that creature's toughness" / "that creature's
     * power" behind a head whose subject is a creature that died ("when
     * enchanted creature dies"): the power or toughness the dead creature had
     * as it left the battlefield, carried by the death event itself. Read here
     * as words; bound by the head's antecedents, so a site whose head names no
     * dead creature refuses the line.
     */
    | {
          readonly kind: "head-creature-characteristic";
          readonly characteristic: "power" | "toughness";
      }
    /**
     * CR 208.1 + CR 107.3 — "this creature's power", read live off the source
     * as the effect resolves; defined by a "where X is …" tail and bound by a
     * site that supports it (the draw's unless-payment).
     */
    | { readonly kind: "source-power" }
    /**
     * CR 400.7d — "the amount of mana spent to cast her": the total mana spent
     * on the spell the ability's source was, defined by a "where X is …" tail
     * and bound by the source's own enters trigger.
     */
    | { readonly kind: "mana-spent-on-source" }
    /**
     * CR 107.1 — "2 life for each Swamp you control": a printed multiplier
     * over the cardinality of a SET. Read only where a site's lowering can
     * resolve the set (`lowerAmount`); every other site refuses it.
     */
    | {
          readonly kind: "counted";
          readonly times: number;
          readonly set: CountedSetIR;
      }
    /**
     * CR 107.1b — "the number of cards in your hand minus 4": a counted set
     * less a printed constant, bound by "where X is …" (Ivory Tower). The
     * difference is SIGNED (a calculated value may be negative); the consuming
     * Op clamps it, so a hand of three gains no life rather than losing any.
     */
    | {
          readonly kind: "counted-difference";
          readonly set: CountedSetIR;
          readonly minus: number;
      }
    /**
     * CR 107.1b — "3 minus the number of cards in their hand": a printed
     * constant less a counted set, bound by "where X is …" (The Rack). The
     * mirror of `counted-difference`, equally SIGNED; the consuming Op clamps
     * it, so a hand of four deals no damage rather than a negative amount.
     */
    | {
          readonly kind: "printed-less-counted";
          readonly from: number;
          readonly set: CountedSetIR;
      }
    /**
     * CR 202.3 + CR 208.1 + CR 608.2h — "its mana value" / "its power" /
     * "its toughness" / "that card's mana value" / "that permanent's mana
     * value": one characteristic of the object the sentence BEFORE acted on.
     * Read here as words; bound by the lowering to the announced object that
     * sentence recorded, and refused by a site whose earlier sentences acted
     * on none.
     *
     * The head NOUN is kept rather than folded away because it constrains
     * which antecedent the phrase may name: "that permanent" is printed only
     * where the earlier sentence acted on a permanent (CR 110.4a), and reading
     * it off a card in a graveyard or a hand would be an object the sentence
     * never pointed at. The CHARACTERISTIC is kept because the lowering reads
     * a different snapshot slot for each, and because the snapshot records
     * power and toughness only for a creature on the battlefield — a check
     * only the lowering can make, since only it sees the recorded
     * requirement.
     */
    | {
          readonly kind: "acted-on-characteristic";
          readonly noun: ActedOnNounIR;
          readonly characteristic: ActedOnCharacteristicIR;
      }
    /**
     * CR 608.2h + CR 208.1 — "its power" where "its" is the SOURCE its own
     * activation cost sacrificed ("{R}, Sacrifice this creature: It deals
     * damage equal to its power to target creature"): the source's last known
     * information, since it has left the battlefield before the ability
     * resolves.
     *
     * Read here as words; only a site whose cost sacrificed the source can
     * bind it (`SiteOptions.sourceSacrificed`), because on any other site
     * "its power" is the LIVE value of an object still in play, which the
     * value grammar has no member for. Such a site refuses the line.
     */
    | {
          readonly kind: "sacrificed-source-characteristic";
          readonly characteristic: "power";
      }
    /**
     * CR 608.2h — "the sacrificed <noun>'s power, toughness or mana value":
     * the one permanent this object's own cost sacrificed, its last known
     * characteristics riding on the stack item. `noun` is the printed word
     * ("creature", "artifact", "permanent", …); only a site whose cost
     * sacrificed exactly one permanent that word names binds it.
     */
    | {
          readonly kind: "cost-victim-characteristic";
          readonly noun: SacrificedNoun;
          readonly characteristic: SacrificedCharacteristic;
      }
    /**
     * CR 202.3 + CR 608.2h — "the exiled card's mana value" where the card is
     * the one the ability's own "Exile the top card of your library" cost
     * exiled: its last known characteristics ride on the stack item. Read as
     * words; only a site whose cost exiles the top card can bind it
     * (`SiteOptions.costExiledTopCard`), every other site refuses the line.
     */
    | {
          readonly kind: "cost-exiled-card-characteristic";
          readonly characteristic: "manaValue";
      }
    /**
     * CR 702.179f — "your speed": the controller's speed as the effect
     * resolves, 0 for a player with no speed.
     */
    | { readonly kind: "speed" }
    /**
     * CR 700.4 — "for each creature that died under your control this
     * turn": how many creatures the controller controlled as they were put
     * into a graveyard from the battlefield this turn, tokens included. A
     * player's tally rather than a set of objects, so no `CountedSetIR`.
     */
    | { readonly kind: "creatures-died-under-your-control-this-turn" }
    /**
     * CR 701.21a — "the number of permanents you've sacrificed this turn" /
     * "… Foods you've sacrificed this turn", defined by a "where X is …" tail:
     * the controller's per-turn sacrifices, optionally of one subtype.
     */
    | { readonly kind: "sacrificed-this-turn"; readonly subtype?: "Food" }
    /**
     * CR 207.2c + CR 305.6 — Domain, "the number of basic land types among
     * lands you control": how many of the five basic land types the
     * controller's lands carry between them, read as the effect resolves.
     * A player's number rather than a set of objects, so no `CountedSetIR`.
     */
    | { readonly kind: "domain" }
    /**
     * CR 208.1 — "the greatest power among creatures you control": the
     * largest live power among the creatures of the controller's own set the
     * descriptor names, read as the effect resolves. `set` is
     * `numberOfSetRule`'s read of the same plural noun phrase; the lowering
     * decides which of its clauses the value can carry.
     */
    | { readonly kind: "greatest-power"; readonly set: CountedSetIR }
    /**
     * CR 202.3 + CR 404.1 — "the greatest mana value among cards in your
     * graveyard": the largest mana value among the cards in the controller's
     * own graveyard, read as the effect resolves (CR 608.2h). Defined by a
     * "where X is …" tail; only a pump's X binds it.
     */
    | { readonly kind: "greatest-graveyard-mana-value" }
    /**
     * CR 119.3 — "the amount of life you gained this turn": the total life the
     * controller has gained so far this turn, 0 when none, read where it is
     * used. Defined by a "where X is …" tail.
     */
    | { readonly kind: "life-gained-this-turn" };

/** CR 701.9a — the cards a hand cost takes: how many, of what class. */
export interface HandCostCardsIR {
    readonly count: number;
    readonly filter: EffectCardFilter;
}

/**
 * CR 603.12 — what "When you discard a <class> card this way" asks of the
 * discard it follows, and whether its target's mana value is capped by that
 * card's (CR 202.3: "with mana value less than or equal to the mana value of
 * the discarded card").
 */
export interface ReflexiveThisWayIR {
    readonly filter: EffectCardFilter;
    readonly targetAtMostItsManaValue?: true;
}

/**
 * CR 202.3 — the head noun of "<phrase> mana value": the pronoun, a card, or a
 * permanent. Three printed words, three different antecedents, so the noun
 * travels to the lowering instead of being swallowed by the pattern.
 */
export type ActedOnNounIR = "it" | "card" | "permanent";

/**
 * CR 202.3 / CR 208.1 — the characteristic a phrase reads off the acted-on
 * object. Each names a slot the acting Op's `bind` snapshot carries.
 */
export type ActedOnCharacteristicIR = "manaValue" | "power" | "toughness";

/** The three possessive phrases, printed exactly (CR 202.3 + CR 608.2h). */
const ACTED_ON_NOUNS: ReadonlyMap<string, ActedOnNounIR> = new Map([
    ["its", "it"],
    ["that card's", "card"],
    ["that permanent's", "permanent"],
]);

/** The characteristic words, printed exactly (CR 202.3, CR 208.1). */
const ACTED_ON_CHARACTERISTICS: ReadonlyMap<string, ActedOnCharacteristicIR> =
    new Map([
        ["mana value", "manaValue"],
        ["power", "power"],
        ["toughness", "toughness"],
    ]);

/**
 * A capture group over the phrases of `nouns`, DERIVED from the vocabulary so
 * a pattern and the table it reads can never drift apart.
 *
 * Each SITE names the nouns it accepts, rather than inheriting all three
 * (ADR 0137's fail-closed guard). The alternation is not a shared constant
 * because the corpus prints the same three words at a damage site meaning
 * something this rule does NOT read: "deals damage equal to that card's mana
 * value" is the card REVEALED off a library (Erratic Explosion, Riddle of
 * Lightning — 15 cards), and "deals damage equal to its mana value" is the
 * DEALER's own mana value (Goblin Tinkerer, Enchanter's Bane). Each of those
 * is refused today for a reason of its own — the dealer is not this spell, or
 * no earlier sentence bound anything — and a noun set that accepted them here
 * would be leaning on that, which is coverage held by accident.
 */
function actedOnNounGroup(nouns: readonly ActedOnNounIR[]): string {
    const phrases = [...ACTED_ON_NOUNS.entries()]
        .filter(([, noun]) => nouns.includes(noun))
        .map(([phrase]) => phrase);
    return `(${phrases.join("|")})`;
}

/** A capture group over the characteristic words, derived like the nouns. */
function actedOnCharacteristicGroup(
    characteristics: readonly ActedOnCharacteristicIR[]
): string {
    const words = [...ACTED_ON_CHARACTERISTICS.entries()]
        .filter(([, one]) => characteristics.includes(one))
        .map(([word]) => word);
    return `(${words.join("|")})`;
}

/**
 * `"its"` / `"that card's"` / `"that permanent's"` + a characteristic word →
 * the amount it names.
 *
 * Power and toughness are read through the pronoun ONLY. The corpus prints
 * "that creature's toughness" as well (Vendetta, Devour in Shadow), but that
 * noun is a fourth antecedent with its own check and no fixture here, and
 * "that card's power" names a card off the battlefield, whose snapshot
 * records no power — both stay refused rather than read by accident.
 */
function readActedOnCharacteristic(
    possessive: string,
    word: string
): AmountIR | null {
    const noun = ACTED_ON_NOUNS.get(possessive);
    const characteristic = ACTED_ON_CHARACTERISTICS.get(word);
    if (noun === undefined || characteristic === undefined) return null;
    if (characteristic !== "manaValue" && noun !== "it") return null;
    return { kind: "acted-on-characteristic", noun, characteristic };
}

/** A count word at an effect site: a cardinal, `X` (CR 107.3), or "that much". */
export function readAmount(word: string): AmountIR | null {
    if (word === "X") return { kind: "x" };
    if (word === "that much") return { kind: "event-amount" };
    const fixed = readNumberWord(word);
    return fixed === null ? null : { kind: "fixed", value: fixed };
}

/**
 * CR 205.1b + CR 613.1d/e/f — the type line an animation prints between its
 * P/T and the end of the sentence: "a 4/4 blue and black Shark creature with
 * deathtouch", "a 3/3 creature with vigilance and all creature types". Read
 * by `readAnimationLine`, whatever the subject.
 */
export interface AnimationLineIR {
    /** CR 105.1 — one colour, or the pair "<colour> and <colour>". */
    readonly colors: readonly Color[];
    /** CR 205.3m — the creature types it prints, in printed order. */
    readonly subtypes: readonly string[];
    /** CR 205.1b — "artifact creature": Artifact beside Creature. */
    readonly additionalTypes: readonly CardType[];
    /** CR 702 — the keywords of the `with` tail, in printed order. */
    readonly keywords: readonly KeywordIR[];
    /** CR 205.3m — "with all creature types". */
    readonly allCreatureTypes?: true;
    /** CR 113.1a — an ability granted in quotation marks for the
     *  animation's duration; exclusive with `keywords`. */
    readonly quoted?: {
        readonly text: string;
        readonly ability: QuotedAbilityIR;
    };
}

/** Who or what a sentence acts on (CR 109.2, CR 115.1). */
export type SubjectIR =
    /** The object the ability is printed on (CR 109.2). */
    | { readonly kind: "self" }
    /** An announced target (CR 115.1) — object OR player. */
    | {
          readonly kind: "target";
          readonly requirement: TargetRequirement;
          /**
           * CR 115.3 — the sentence printed "ANOTHER target …": this
           * announcement may not name an object an EARLIER instance of the
           * word "target" on the same spell already named.
           *
           * A marker rather than a `TargetRequirement` field, because the
           * word has two readings and only the LOWERING can tell them apart:
           * against an earlier announcement it is `excludePriorTargets` on a
           * later group, and on a permanent's own ability ("{T}: Another
           * target creature you control gains …") it is `excludeSource`
           * instead — the same word, a different exclusion, a different
           * field. The lowering reads the walk, finds which one the site can
           * mean, and refuses the site that can mean neither.
           */
          readonly another?: true;
          /**
           * CR 115.3 — the sentence printed "up to N OTHER target …". The
           * requirement already carries `excludeSource` (the first-group
           * reading on a permanent's ability); in a LATER group the lowering
           * swaps it for `excludePriorTargets`, the same exclusion "another"
           * gets there.
           */
          readonly other?: true;
      }
    /** A player named without targeting (CR 109.5 — "you"). */
    | { readonly kind: "player"; readonly player: PlayerRefIR }
    /**
     * CR 400.7e — "that card": anaphora for the card a zone change
     * put somewhere. Read here, bound by the lowering SITE (a dies trigger,
     * issue #4127); a site that names no card refuses the line.
     */
    | { readonly kind: "that-card" }
    /**
     * CR 603.2 + CR 608.2h — "that spell": anaphora for the spell a
     * cast-trigger head named. Read only by the counter verb, which has no
     * announced target to point at; bound by the lowering SITE
     * (`SiteAntecedents.spell`), a site whose head names no spell refuses the
     * line.
     */
    | { readonly kind: "that-spell" }
    /**
     * CR 303.4b — "enchanted creature": the permanent the Aura's ability is
     * attached to (the activated slot's `auraHost`). Never announced (CR 115.10
     * — the ability's own text names it, so hexproof and protection do not
     * apply); lowered to `$host`. Read by the pump and keyword-grant verbs
     * only — the two forms a golden fixture pins. CR 301.5a — "equipped
     * creature" on an Equipment's triggered ability (`equipmentHost`) is the
     * same host, read by the counters verb only.
     */
    | { readonly kind: "host" }
    /**
     * CR 608.2h — "that creature": the creature the site's own head named
     * (`SiteAntecedents.creature`), as "it" is the object a head named. Read
     * only as a subject; a site whose head names no creature refuses the
     * line, and so does one that has announced a target first (the nearer
     * antecedent).
     */
    | {
          readonly kind: "that-creature";
          /**
           * CR 608.2h — printed "It", sentence-leading, after a sentence that
           * put one object onto the battlefield: the same referent as
           * "that creature", but of any card type (a returned Vehicle).
           */
          readonly pronoun?: true;
      }
    /**
     * CR 608.2h — "it": the OBJECT the text before this sentence named.
     * Which object is not a fact about the sentence, so the word is read here
     * and the referent comes from the lowering SITE
     * (`SiteAntecedents.object`); a site that names none refuses the line
     * rather than guessing. Written as a marker by
     * {@link objectPronounListRule}, never by a card.
     */
    | { readonly kind: "pronoun" }
    /**
     * CR 608.2c + CR 608.2h — "It" opening a LATER sentence of a spell's text:
     * the one target an earlier sentence announced ("Untap target creature.
     * It gets +3/+3 until end of turn."). A kind of its own rather than a
     * flag on `pronoun`, so no verb that reads the site's pronoun reads this
     * one: only the announced-slot selector resolves it, and every other
     * verb refuses it. Written as {@link ANNOUNCED_PRONOUN_MARKER} by
     * {@link announcedTargetPronounRule}, never by a card.
     */
    | { readonly kind: "announced-pronoun" }
    /**
     * CR 608.2c — "that artifact" / "that permanent" after an earlier sentence
     * announced it: the one permanent target, named by its card type
     * (`noun: null` for "that permanent"). Whether the target was announced
     * as that type is the lowering's to decide.
     */
    | {
          readonly kind: "announced-by-type";
          readonly noun: CardType | null;
      }
    /**
     * CR 608.2c + CR 611.2c — "those creatures", "them", "they [each]", "each
     * of those creatures": the SET an earlier instruction acted on — a swept
     * set, fixed as that sweep was applied, or the one announced group
     * (CR 601.2c). `noun` is the printed type, `null` for "those permanents"
     * and for the pronoun; `pronoun`: "them"/"they", which names the set of
     * the sentence right before and no older one. Every verb that acts on one
     * object reads it: the lowering runs the sentence once per member
     * (`lowerOverGroup`) and refuses a sentence with no such set before it.
     */
    | {
          readonly kind: "that-group";
          readonly noun: CardType | null;
          readonly pronoun?: true;
      }
    /**
     * CR 115.1 + CR 608.2c — "the creature you control": an object a target
     * phrase of the same spell already announced, named again by that
     * phrase's descriptor ("Choose target creature you control and target
     * creature you don't control. Put a +1/+1 counter on the creature you
     * control …"). Announces nothing: the lowering binds it to the ONE
     * announced group whose requirement is `requirement`, and refuses a walk
     * with none or several.
     */
    | {
          readonly kind: "announced-by-descriptor";
          readonly requirement: TargetRequirement;
      }
    /**
     * CR 110.1 — every permanent a descriptor matches, without announcing a
     * target ("all enchantments"). Read only by the verbs whose lowering fans
     * out over a sweep (destroy, tap, untap); every other verb keeps reading
     * `subjectRule` and so never sees one.
     */
    | ({ readonly kind: "mass" } & MassSubjectIR)
    /**
     * CR 608.2d — "a creature you control": ONE untargeted permanent of the
     * controller's, picked as the effect applies (the filter is
     * `readOwnPermanentChoice`'s). Read only by the counters verb, whose
     * lowering raises the pick and puts the counters on it; every other verb
     * keeps reading `subjectRule` and so never sees one. `prompt` is the
     * sentence the pick is asked for.
     */
    | {
          readonly kind: "own-permanent-choice";
          readonly filter: EffectCardFilter;
          readonly prompt: string;
          /** The tap verb's "two untapped creatures you control": exactly
           *  this many. Absent, one. */
          readonly count?: number;
      }
    /**
     * CR 601.2c + CR 107.3a — "X target nonland permanents": ONE announced
     * group whose width is the cast's X ("the number of targets will be
     * defined by the spell's text"), every member a battlefield permanent the
     * plural descriptor matches — or a card in your graveyard, for the return
     * to the battlefield alone. The width is a fact about the cast, so no
     * positional slot can name a member: like `mass`, it is read only by the
     * verbs whose lowering fans out (destroy, tap, the hand return), which
     * iterate the announced set (`forEach { set: "targets" }`).
     *
     * CR 601.2c — "each of up to N target creatures": the same
     * swept group with a PRINTED width (`count: { min: 0, max: N }`), the
     * verb applied once to each member announced (`eachOfTargetsSubject`).
     */
    | {
          readonly kind: "target-group";
          readonly requirement: TargetRequirement;
      }
    /**
     * CR 120.3 — the fixed two-set damage recipient union: every creature on
     * the battlefield AND every player, read as ONE exact phrase rather than
     * two `SubjectIR`s joined by a general "and" grammar (no such grammar
     * exists — a coordinated subject is refused everywhere else this rule
     * reads one). Read only by the two verbs the corpus prints it under
     * (`deal-damage`, `prevent-next-damage`); their lowering fans out into a
     * pair of `forEach` sweeps, one per set, because neither Op's `to` field
     * names more than one recipient.
     */
    /**
     * CR 120.3 + CR 109.5 — the opponent-scoped two-set damage recipient:
     * "each opponent and each creature they control" (or "…your opponents
     * control"). Read as ONE exact phrase for the same reason as
     * `each-creature-and-player`; read only by `deal-damage`, whose lowering
     * is the single no-target `dealDamageToEach` Op (the damage is dealt to
     * both sets at once).
     */
    | { readonly kind: "each-opponent-and-their-creatures" }
    | {
          readonly kind: "each-creature-and-player";
          /**
           * CR 120.3 + CR 702.9a — the creature half, when it is NARROWED
           * ("each creature without flying and each player", Earthquake).
           * Absent for the exact phrase "each creature and each player",
           * whose creature half is every creature.
           */
          readonly creatures?: PermanentSweepSelector;
      };

/**
 * CR 608.2c — "there are N or more cards in your graveyard": a count of the
 * controller's own cards in one zone, read when the sentence resolves. The zone
 * is the only one the corpus prints this threshold over today; it is a field so
 * a second zone widens the rule, not the type.
 */
export interface CardCountConditionIR {
    readonly zone: "graveyard";
    readonly atLeast: number;
    /** CR 205.2a — only cards of any one of these types are counted; absent,
     *  every card is. */
    readonly types?: readonly CardType[];
}

/**
 * CR 118.12a — the price a counter's controller may be made to pay to keep
 * their spell on the stack ("… unless its controller pays <tax>").
 *
 * THREE forms: the per-tally generic tax "{N} for each <tally>", whose only
 * tally this grammar reads is CR 207.2c's Domain ("each basic land type among
 * lands you control"), the FLAT generic tax "{N}" (Mana Leak), and the
 * announced-X tax "{X}" (Logic Knot), whose amount is the X the counterspell
 * itself announced (CR 107.3a). All are generic mana in a `mayPay` cost leg;
 * they differ in whether the amount is a literal or a runtime value. A tax
 * naming colored or half mana (the engine cannot pay a half-mana symbol) or any further rider ("plus an additional …", "for each …", "where
 * X is …") is neither read here nor evidenced by a fixture, and stays refused
 * under its own gap key.
 */
export type CounterTaxIR =
    | {
          readonly kind: "per-domain";
      }
    | {
          readonly kind: "flat";
          /** The printed generic amount, at least 1. */
          readonly amount: number;
      }
    | {
          /** "{X}": the X the countering spell announced. */
          readonly kind: "announced-x";
      };

/**
 * Every `kind` of the whole-sentence table, in union order: the ONE authority
 * the shrink-only kind census reads (`scripts/lib/sentence-kinds.ts`, issue
 * #6557, issue #6621). The assertion below ties it to `EffectSentenceIR` both
 * ways, so `tsc` reds on a kind added to the union and not here, or here and
 * not to the union. The frame layer (`FrameChainIR`) carries no kind and has
 * no row.
 */
export const EFFECT_SENTENCE_KINDS = [
    "choose-creature-type",
    "set-chosen-creature-type",
    "choose-land-types",
    "set-chosen-land-type",
    "replace-mana-production-color",
    "grant-mana-substitution",
    "grant-spell-mana-substitution",
    "add-mana",
    "add-mana-instead-if",
    "reveal-random-hand-card",
    "named-card-reveal-gate",
    "pay-variable-then",
    "pay-mana-then",
    "pump",
    "animate",
    "become-creature",
    "grant-ability",
    "grant-flashback",
    "choose-color-grant-protection",
    "set-color-choice",
    "set-land-type",
    "deal-damage-each-player-count",
    "deal-damage",
    "deal-damage-divided",
    "distribute-counters",
    "delayed-remove-distributed-counters",
    "deal-damage-each-of-x-targets",
    "return-up-to-x-bounded-targets",
    "suppress-damage-prevention",
    "lock-damage",
    "prevent-next-damage",
    "prevent-next-damage-from-chosen-source",
    "prevent-combat-damage-to-and-by",
    "fight",
    "prevent-combat-damage-by",
    "redirect-next-damage",
    "draw",
    "coin-flip-series",
    "destroy",
    "exile",
    "counter",
    "sacrifice-source-at-counters",
    "counter-limit-instead",
    "retarget",
    "tap-untap",
    "skip-next-untap",
    "regenerate",
    "untap-chosen-permanents",
    "combat-restriction",
    "assigns-no-combat-damage",
    "player-attack-protection",
    "effect-and-assigns-no-combat-damage",
    "forced-block",
    "prevent-regeneration",
    "prevent-regeneration-damaged",
    "land-play-lock",
    "player-lock",
    "gain-control",
    "exchange-control",
    "attach",
    "life",
    "counters",
    "graveyard-sweep",
    "return-self-from-graveyard",
    "each-player-puts",
    "create-token",
    "mill",
    "optional-shuffle-that-player-library",
    "shuffle-graveyard-into-library",
    "exile-graveyard",
    "exile-graveyard-and-library-copies",
    "exile-same-name-library-copies",
    "put-back",
    "draw-put-back",
    "shuffle-self-into-library",
    "exile-until-leaves",
    "return-exiled",
    "return-all-exiled-with",
    "graveyard-play",
    "graveyard-redirect",
    "exile-if-dies",
    "exile-when-dies",
    "exile-self",
    "explore",
    "discard-at-random",
    "delayed-draw-next-upkeep",
    "delayed-removal",
    "delayed-return",
    "name-card",
    "discard-named-from-hand",
    "dig-named-to-hand",
    "look-hand",
    "look-random-hand",
    "reveal-hand-pick",
    "optional-hand-cost-then",
    "draw-then-ranged-topdeck",
    "discard",
    "tap-chosen-per-counter",
    "conjunction",
    "optional",
    "kicked",
    "controls-more",
    "replace-if-kicked",
    "look-distribute",
    "reveal-top-to-hand",
    "reveal-until",
    "first-player-may-reveal-until",
    "divide-library-piles",
    "search-reveal-pile-pick",
    "look-reorder",
    "phase-out",
    "keep-one-of-each-permanent-type",
    "choose-one-per-category",
    "scry",
    "loot",
    "shuffle-hand-redraw",
    "shuffle-own-graveyard-into-library",
    "search-target-library",
] as const;

/** CR 705.1 — one outcome of a coin flip: the clause AS PRINTED (the reveal
 *  overlay's one-liner) and the effect it reads. */
export interface CoinFlipBranchIR {
    readonly clause: string;
    readonly effect: EffectSentenceIR;
}

export type EffectSentenceIR =
    /**
     * The Verb Frame layer (`verbFrames.ts`, issue #6557): a sentence read as
     * a chain of Op-shaped frames, beside the table of whole-sentence kinds
     * below. Not a kind — it carries no `kind` — so the shrink-only kind
     * census counts the table alone.
     */
    | FrameChainIR
    /** CR 205.3m (issue #3721) — "Choose a creature type." made as the spell
     *  or ability RESOLVES, the head of a line whose later sentences read the
     *  answer back through a `chosenType` descriptor ("of that type" / "of the
     *  chosen type"). Carries no data: the chooser is always the resolving
     *  controller (no printed card lets another player choose) and the legal
     *  space is always CR 205.3m's whole table. */
    | {
          readonly kind: "choose-creature-type";
          /** CR 205.3m — "… other than <type>": creature types the chooser
           *  may NOT name. Absent on the bare instruction. */
          readonly exclude?: readonly string[];
      }
    /** CR 205.1a / 611.2 (issue #4316) — "<subject> becomes that type <duration>",
     *  the read-back of an earlier `Choose a creature type` sentence: the
     *  subject's CREATURE types are replaced by the chosen one. */
    | {
          readonly kind: "set-chosen-creature-type";
          readonly subject: SubjectIR;
          readonly duration: DurationIR;
      }
    /** CR 205.3i / 305.6 — "Choose a land type and a basic land type." made
     *  as the spell RESOLVES: two picks, the second narrowed to the five
     *  basic land types. Carries no data, for the reason
     *  `choose-creature-type` gives; the two answers are read back only by
     *  `set-chosen-land-type`. */
    | { readonly kind: "choose-land-types" }
    /** CR 305.7 / 611.2 — "Each land of the first chosen type becomes the
     *  second chosen type <duration>": every land carrying the first pick has
     *  its land types replaced by the second. */
    | {
          readonly kind: "set-chosen-land-type";
          readonly duration: DurationIR;
      }
    /** CR 614.1a / 106.3 (issue #3811) — "Until end of turn, spells and
     *  abilities you control that would add colored mana instead add that
     *  much <colour> mana." The replacement is always the resolving
     *  controller's and always until end of turn: those words are part of the
     *  anchored form, not parameters. */
    | { readonly kind: "replace-mana-production-color"; readonly color: Color }
    /** CR 609.4b (issue #3811) — "Until end of turn, you may spend <colour>
     *  mana as though it were mana of any color|type." The grantee is always
     *  the resolving controller ("you"). */
    | {
          readonly kind: "grant-mana-substitution";
          readonly from: Color;
          readonly breadth: "any-color" | "any-type";
      }
    /** CR 609.4b / 118.14 (issue #4529) — "For one spell this turn, you may
     *  spend mana as though it were mana of any color|type to pay that spell's
     *  mana cost." The one-shot, spell-scoped grant (North Star); the grantee
     *  is always the resolving controller ("you"). */
    | {
          readonly kind: "grant-spell-mana-substitution";
          readonly breadth: "any-color" | "any-type";
      }
    /** CR 106.1 / 106.4 (issue #4529) — "Add {B}{B}{B}.": fixed pips only,
     *  into the resolving controller's pool. A coloured-or-colourless symbol
     *  string, never a generic, `{X}` or "mana of any color" (a runtime
     *  choice: the mana slot's descriptor, not this sentence's). */
    | {
          readonly kind: "add-mana";
          readonly mana: EffectManaPool;
          /**
           * CR 106.4 — "That player adds {G}{G}": the mana goes to the player
           * the head named (`SiteAntecedents.player`), not the controller.
           */
          readonly thatPlayer?: true;
          /**
           * CR 605.1b — "adds an additional …": mana beside what the tap
           * produced, read only behind a tapped-for-mana head
           * (`SiteAntecedents.tappedForMana`).
           */
          readonly additional?: true;
          /**
           * CR 303.4b — "Its controller adds an additional {G}": the mana goes
           * to the controller of the permanent the head named
           * (`SiteAntecedents.landController`). Only with `additional`.
           */
          readonly itsController?: true;
          /**
           * CR 106.1a — "one mana of any color" is 1, "two mana in any
           * combination of colors" 2: this many mana, the colour of each its
           * own pick as the ability resolves. `mana` is then empty. Only with
           * `additional`.
           */
          readonly anyColorPicks?: 1 | 2;
          /**
           * CR 106.1 + CR 107.1 — "Add {R} for each creature you control": each
           * pip of `mana` is produced once per member of the counted set, read
           * at resolution (a pip written n times counts n times per member).
           */
          readonly perSet?: CountedSetIR;
          /**
           * CR 608.2d — "Add {R} or {G} for each Raccoon you control" (Muerra,
           * Trash Tactician): one mana per member of `perSet`, each picked
           * apart from these colours as the effect resolves. `mana` is then
           * empty: which pip a member adds is not printed.
           */
          readonly pickPerMember?: readonly Color[];
          /**
           * CR 106.1a + CR 107.3 — "Add X mana of any one color, where X is
           * …" (Carpet of Flowers): this many mana, all of ONE colour the
           * controller picks as the effect resolves. `mana` is then empty: the
           * colour is not printed, so there is no pip to tally. "Add one mana
           * of any color" (Quirion Sentinel) is the `fixed` 1 of the same read.
           */
          readonly anyOneColor?: AmountIR;
          /**
           * CR 106.1b + CR 605.4a — "one mana of any type that land |
           * permanent produced": `mana` is empty, the type is one the
           * permanent the head tapped for mana produced, picked as the
           * ability resolves. The noun must be the one the head named.
           */
          readonly producedBy?: "land" | "permanent";
          /**
           * CR 500.5 + CR 514.2 — "Until end of turn, you don't lose this mana
           * as steps and phases end" (Brazen Collector): the produced mana's
           * lifetime, folded from the `mana-lifetime` sentence behind it by
           * `assembleSentences`. Absent = the CR 106.4 default.
           */
          readonly persistsUntil?: ManaPersistence;
      }
    /** CR 106.1 + CR 608.2c (Cabal Ritual) — "Add {B}{B}{B}. <Ability word> —
     *  Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your
     *  graveyard.": the second sentence REPLACES the first when the count is
     *  met, and the first happens otherwise. Folded from an `add-mana` and the
     *  `instead-if-count` sentence behind it by `assembleSentences`. */
    | {
          readonly kind: "add-mana-instead-if";
          readonly base: EffectManaPool;
          readonly replacement: EffectManaPool;
          readonly condition: CardCountConditionIR;
      }
    /**
     * CR 701.20a — "reveal a card at random from your hand" / "Target
     * opponent reveals a card at random from their hand": one card of
     * `player`'s hand, picked by the seeded PRNG, kept as the card a later
     * "if that card has the chosen name" or "that card's mana value" reads.
     * The card stays in the hand it was revealed from.
     */
    | {
          readonly kind: "reveal-random-hand-card";
          readonly player: PlayerRefIR;
      }
    /**
     * CR 201.2a / 701.20a — "If that card has the chosen name, <effect>": the
     * gate reads the card the preceding `reveal-random-hand-card` showed
     * against the pick of the preceding `name-card`. Refused by
     * `assembleSentences` unless both precede it in the same ability.
     */
    | {
          readonly kind: "named-card-reveal-gate";
          readonly effect: EffectSentenceIR;
      }
    /** CR 107.3f (issue #4529) — "You may pay {X}. If you do, <effect>": the
     *  controller nominates X as the payment is made, and `effect` reads the
     *  amount paid wherever it says X. A WRAPPER over an already-read
     *  sentence, like `optional`: the inner effect is read by the rule that
     *  reads it alone and lowered by the same walk. `clause` is the two
     *  sentences AS PRINTED (the prompt the player is asked). */
    | {
          readonly kind: "pay-variable-then";
          readonly clause: string;
          readonly effect: EffectSentenceIR;
      }
    /** CR 118.12 + CR 608.2c — "You may pay {R}. If you do, <effect>": a FIXED
     *  payment offered to the controller, gating `effect` on having paid —
     *  mana pips, or energy symbols (CR 107.14: "you may pay {E}{E}{E}").
     *  The fixed-cost twin of `pay-variable-then` (no nomination, no X). A
     *  WRAPPER over an already-read sentence; `clause` is the two sentences
     *  AS PRINTED (the prompt the player is asked). `reflexive` is set when
     *  the payoff is "When you do, <effect>" (CR 603.12): the text of the
     *  reflexive ability the payment triggers. The kind keeps its name from
     *  before the energy leg: the kind census only shrinks (issue #6557). */
    | {
          readonly kind: "pay-mana-then";
          readonly clause: string;
          readonly cost: MayPayCost;
          /** The non-mana legs, one or either of two, with the gated
           *  sentence as printed (`optionalPayment.ts`). */
          readonly legs?: readonly [PaymentLegIR, PaymentLegIR?];
          readonly gated?: string;
          readonly effect: EffectSentenceIR;
          readonly reflexive?: string;
          /** CR 603.12 — the sentences after the reflexive one, which belong
           *  to the reflexive ability (`reflexiveFollowers` on `optional`). */
          readonly reflexiveFollowers?: readonly EffectSentenceIR[];
      }
    | {
          readonly kind: "pump";
          readonly subject: SubjectIR;
          readonly power: number;
          readonly toughness: number;
          readonly duration: DurationIR;
          /**
           * CR 107.3 + CR 608.2h — "+X/+0 …, where X is <amount>": the
           * printed step (+1 on power, 0 on toughness) times the amount the
           * tail defines, or "+N/+M … for each <set>", the step per member
           * (CR 608.2h). Read as the pump is applied; `lowerPumpX` decides
           * which amounts lower.
           */
          readonly perX?: AmountIR;
          /**
           * CR 613.1f + CR 611.2a — "<subject> gets +N/+N and gains <keyword>
           * [and <keyword>] until end of turn": one subject, one duration, a
           * layer-7c effect and one layer-6 grant per printed keyword, in
           * printed order. Carried on the pump rather than as a second
           * sentence because the subject is announced ONCE — two sentences
           * would each allocate a target slot. The whole registry rows, as on
           * `grant-ability`, so the Guard A census sees each one.
           */
          readonly grants?: readonly KeywordIR[];
      }
    | {
          /**
           * CR 205.1b + CR 613.1d/f — "All lands you control become 1/1
           * creatures until end of turn. They're still lands.": every member
           * of a sweep gains the Creature type and a base P/T for a duration,
           * KEEPING the types it has. The keeping is the rider's, not the first
           * sentence's — without "They're still lands" the sentence would
           * replace the types, which is a different effect the `animate` Op
           * does not express — so `retainsTypes` is set only by folding the
           * rider in (`assembleSentences`), and lowering refuses an animate
           * that never got it.
           */
          readonly kind: "animate";
          readonly subject: SubjectIR;
          readonly power: number;
          readonly toughness: number;
          /**
           * CR 611.2a — absent when the sentence states no duration: the
           * animation lasts until the end of the game, i.e. for as long as
           * the permanent stays the same object (CR 400.7).
           */
          readonly duration?: DurationIR;
          readonly retainsTypes?: true;
          /**
           * CR 205.1b + CR 613.1d — one animated object's printed type line
           * ("This land becomes a 2/2 Assembly-Worker artifact creature",
           * "target land becomes a 3/3 Elemental creature with haste"): the
           * characteristics the clause prints beyond the P/T, read once by
           * `readAnimationLine` for every subject. A sweep prints a bare P/T.
           */
          readonly line?: AnimationLineIR;
          /**
           * CR 205.1b — the card type the subject itself named ("This land",
           * "target land"): the one type a following "It's still a land."
           * may restate.
           */
          readonly restates?: "land";
      }
    | {
          /**
           * CR 205.1a + CR 613.1d — "<source> becomes a N/N [color] <Subtype>
           * creature.": the source's card types and subtype line are REPLACED
           * (no "still a …" rider keeps them), its base P/T is set, with no
           * duration (indefinite). Self only: the lowering emits the three
           * source-targeted Ops the hand-written Oko encodes.
           */
          readonly kind: "become-creature";
          readonly subject: SubjectIR;
          readonly power: number;
          readonly toughness: number;
          readonly subtype: string;
          readonly colors: readonly Color[];
          /**
           * CR 613.1f — "<subject> loses all abilities and becomes a N/N
           * [color] <Subtype> creature …": the layer-6 strip rides the same
           * type-line replacement, and the subject may be an announced
           * target (Oko's `+1`), not only the source.
           */
          readonly losesAllAbilities?: true;
      }
    | {
          /**
           * CR 613.1f — a keyword granted until end of turn.
           *
           * Carries the whole Mechanics Registry row rather than just the
           * name, because the name alone cannot answer the Guard A question
           * (#962): a grant of a keyword the engine has not implemented ships
           * a card whose effect is inert, exactly like a printed one. The
           * static slot's `keyword-grant` clause already keeps the row for
           * this reason (`lowerStatic.ts`), and censusing one grant site and
           * not the other is how "Target creature gains undying until end of
           * turn." reached `ready` promising a `planned` keyword.
           */
          readonly kind: "grant-ability";
          readonly subject: SubjectIR;
          readonly keyword: KeywordIR;
          /**
           * CR 608.2d — "your choice of double strike or trample": the OTHER
           * printed keywords, the controller picking one of the whole list as
           * the sentence resolves. Absent for a plain grant.
           */
          readonly orKeywords?: readonly KeywordIR[];
          /**
           * CR 613.1f — "gains flying and indestructible", "gains reach,
           * trample, and hexproof": the keywords printed after the first,
           * EACH granted by the sentence. Absent for a one-keyword grant.
           */
          readonly andKeywords?: readonly KeywordIR[];
          /** CR 611.2a — absent: no duration printed, the grant is indefinite. */
          readonly duration?: DurationIR;
      }
    | {
          /**
           * CR 702.34a / 514.2 (issue #4756) — "<target graveyard card> gains
           * flashback until end of turn. The flashback cost is equal to its
           * mana cost." Folded by `assembleSentences` from the two sentences'
           * markers (`flashback-grant` + `flashback-cost`): the first alone
           * grants a keyword with no cost, which is not a Flashback anyone
           * could pay, so neither sentence is an effect by itself. Kept apart
           * from `grant-ability` because the subject is a CARD in a graveyard,
           * not a permanent (CR 110.1) — the layer-6 grant cannot reach it.
           */
          readonly kind: "grant-flashback";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 613.1f/702.16a — "Choose a color. <mass subject> gain(s)
           * protection from the chosen color until <duration>.": one
           * `optionChoice` mode per CR 105.1 colour (`colorChoiceModes`, ADR
           * 0045 "generalize, don't add" — the SAME five-mode builder
           * `set-color-choice` uses), each granting `protection from
           * <colour>` (Guard A via the "protection" registry row) to every
           * member of the sweep.
           *
           * Folded onto the preceding `{ role: "choose-color" }` marker by
           * `assembleSentences` — a card printing the grant with no "Choose a
           * color." sentence before it has no antecedent for "the chosen
           * color" and is refused there, not here.
           *
           * `ofYourChoice`: "<one object> gains protection from the color of
           * your choice until <duration>" (Mother of Runes) — the same five
           * grants on one object, the pick the sentence's own, so no marker.
           */
          readonly kind: "choose-color-grant-protection";
          readonly subject: SubjectIR;
          readonly duration: DurationIR;
          readonly ofYourChoice?: true;
      }
    | {
          /**
           * CR 613.1e — layer 5: the subject's colour is SET to one the
           * controller picks as the effect resolves (CR 105.1's five — the
           * template never offers colourless), replacing every colour it had
           * (CR 105.3).
           *
           * The duration is OPTIONAL here, alone among this file's continuous
           * effects, and that is the printed distinction rather than a
           * default: "Target permanent you control becomes the color of your
           * choice." (Alchor's Tomb) sets the colour for good (CR 611.2a — no
           * duration, no reversion), where "… until end of turn" (Tidal
           * Visionary) reverts at CR 514.2's cleanup. A spell target prints no
           * duration for a third reason — it leaves the stack as it resolves
           * (CR 608.2n), so there is nothing left to revert (Vodalian Mystic).
           * Reading the absence as "until end of turn" would quietly un-set
           * Alchor's Tomb, and reading it as an error would refuse two of the
           * four printed forms, so it is carried as what it is.
           *
           * `colorless`: "<subject> becomes colorless[ <duration>]" (Ancient
           * Kavu, Moonlace) — the same layer 5 write with the empty set and no
           * pick (CR 105.2c).
           */
          readonly kind: "set-color-choice";
          readonly subject: SubjectIR;
          readonly duration?: DurationIR;
          readonly colorless?: true;
      }
    | {
          /**
           * CR 305.7 — layer 4 (CR 613.1d): the subject's land types are SET
           * to a basic land type, REPLACING the ones it had, for a printed
           * duration.
           *
           * `offered` is what the line puts on the table, in printed order,
           * and the three printed arities are one production, not three
           * rules: all five (CR 305.6 — "the basic land type of your
           * choice", Dream Thrush), a named pair ("a Plains or an Island",
           * Tundra Kavu) and a single named type ("a Forest", Kavu Recluse).
           * The pick itself is CR 608.2d — announced as the effect applies,
           * not as the ability goes on the stack — which is why a two-mode
           * offer and a five-mode one differ only in `offered.length`.
           *
           * The duration is REQUIRED, unlike the colour change above, and
           * that too is the printed distinction rather than a default: every
           * land-type change in the corpus prints one. Reading an absent
           * duration as "until end of turn" would invent it, and reading it
           * as indefinite would ship a permanent land-type change nobody
           * printed (CR 611.2a), so the form without one stays refused.
           */
          readonly kind: "set-land-type";
          readonly subject: SubjectIR;
          readonly offered: readonly string[];
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 120.1 + CR 107.1 — "{self} deals damage to each player equal to
           * twice the number of nonbasic lands that player controls": every
           * player is dealt a count of THEIR OWN set, so the set is read per
           * recipient ("that player controls" rebinds the "you control" the
           * descriptor was parsed with). The dealer is always the source.
           */
          readonly kind: "deal-damage-each-player-count";
          readonly times: number;
          readonly set: CountedSetIR;
          /**
           * CR 608.2h — the sentence named its dealer "it"; the lowering
           * refuses it unless the site's pronoun names the ability's source.
           */
          readonly sourceIsPronoun?: true;
      }
    | {
          readonly kind: "deal-damage";
          readonly amount: AmountIR;
          readonly to: SubjectIR;
          /**
           * CR 608.2h — the sentence named its damage SOURCE with "it"
           * ({@link PRONOUN_MARKER}) rather than the source's own marker.
           * Whether that is legal depends on whom the site's pronoun names,
           * which the sentence cannot know: `dealDamage` always deals from the
           * ability's own source, so the LOWERING refuses the sentence when
           * "it" names anyone else (see `lowerSentenceBody`).
           */
          readonly sourceIsPronoun?: true;
          /**
           * CR 120.1 + CR 608.2h — the sentence named its damage SOURCE as
           * "that <noun>": the object an EARLIER sentence acted on (Goblin
           * Tinkerer's "Destroy target artifact. That artifact deals damage
           * …"). The noun is kept as printed so the lowering can check it
           * against what was acted on; the dealer is that object's last known
           * information, read off the acting Op's `bind` snapshot.
           */
          readonly sourceIsActedOn?: string;
          /**
           * CR 120.1 + CR 608.2h — the sentence named its damage SOURCE as a
           * creature other than the ability's own source: an announced
           * creature target ("Target creature you control deals damage equal
           * to its power …" — Rabid Bite) or the "It" naming one an earlier
           * sentence announced ("Then it deals …" — Rabid Gnaw). One-sided:
           * only the dealer deals damage, unlike a fight (CR 701.14a). Its
           * amount is the `dealer-power` read.
           */
          readonly dealer?: SubjectIR;
          /**
           * CR 120.1 — "<dealer> deals damage to itself equal to its power"
           * (Justice Strike): the recipient is the `dealer` itself, one
           * object on both sides, so `to` repeats the dealer and the
           * lowering announces it once.
           */
          readonly toDealer?: true;
          /**
           * CR 615.12 + CR 614.9 — the spell's own rider "If {self} would deal
           * damage to a creature, that damage can't be prevented or dealt
           * instead to another permanent or player." Folded onto the preceding
           * "deals X damage to any target" by `assembleSentences` from the
           * `creature-damage-lock` marker. Conditional on the target being a
           * creature: aimed at a player it is ordinary damage.
           */
          readonly creatureDamageLock?: true;
          /**
           * CR 120.4a — the rider "Excess damage is dealt to that creature's
           * controller instead.", folded onto the preceding damage to one
           * target creature by `assembleSentences` from the
           * `excess-to-controller` marker. `"dealer-tramples"` is the same
           * rider behind "If the creature you control has trample,": the
           * division happens only while the dealer has the keyword.
           */
          readonly excessToController?: "always" | "dealer-tramples";
      }
    | {
          /**
           * CR 601.2d — "{self} deals N damage divided as you choose
           * among <count phrase> <targets>".
           *
           * ONE announced group whose count is a RANGE (`among`), and a
           * magnitude the caster splits across whoever they chose. The
           * budget is a printed number or the announced {X}: any other
           * magnitude ("equal to its power", "X plus 1") is a separate
           * reference and is not read here. `among` carries no
           * `divideAsChosen` — the budget is `amount`, which only the
           * lowering can resolve against the site (`allowX`).
           *
           * `sourceIsPronoun` is the same CR 608.2h marker `deal-damage`
           * carries, refused by the lowering on the same condition.
           */
          readonly kind: "deal-damage-divided";
          readonly amount: AmountIR;
          readonly among: TargetRequirement;
          readonly sourceIsPronoun?: true;
      }
    | {
          /**
           * CR 601.2d / 122.1 — "Distribute N <kind> counters among <count
           * phrase> <targets>": the counters twin of `deal-damage-divided`.
           * ONE announced group whose count is a range (`among`), and a budget
           * of counters the caster splits across whoever they chose, each at
           * least one. The budget is a printed number or the announced {X};
           * "X …, where X is …" and every other magnitude are other sentences.
           */
          readonly kind: "distribute-counters";
          readonly amount: AmountIR;
          readonly counter: string;
          readonly among: TargetRequirement;
      }
    | {
          /**
           * CR 603.7a / 603.7c — "For each <kind> counter you put on a
           * creature this way, remove a <kind> counter from that creature at
           * the beginning of the next cleanup step" (or end step): a delayed
           * triggered ability created now, whose body takes back, creature by
           * creature, the counters an EARLIER `distribute-counters` sentence
           * of the same ability put on. "This way" is anaphora (CR 608.2c),
           * so the sentence carries no subject: the lowering binds it to that
           * sentence and refuses every other site. Both counter words must
           * name the same kind.
           */
          readonly kind: "delayed-remove-distributed-counters";
          readonly counter: string;
          readonly timing: "next-cleanup-step" | "next-end-step";
      }
    | {
          /**
           * CR 601.2c + CR 120.3 — "{self} deals N damage to each of X
           * targets": ONE announced group of exactly X targets of any kind
           * ("any target"), each dealt the full amount (unlike the divided
           * form, nothing is split). The group's width is the cast's X, so
           * the lowering reads it as a sweep over the announced set rather
           * than a positional slot. `sourceIsPronoun` is the CR 608.2h marker
           * `deal-damage` carries, refused on the same condition.
           */
          readonly kind: "deal-damage-each-of-x-targets";
          readonly amount: AmountIR;
          readonly sourceIsPronoun?: true;
      }
    | {
          /**
           * CR 601.2c + CR 107.3 — "Return up to X target cards from your
           * graveyard to your hand, where X is the number of <permanents>
           * target opponent controls as you cast this spell": the spell's TEXT
           * defines how many cards it targets ("in some cases, the number of
           * targets will be defined by the spell's text"). Two announced
           * groups — the opponent first, so the count can read their board,
           * then the graveyard cards, `cards` bounded by the number of
           * `counted` permanents that opponent controls when the spell is cast.
           */
          readonly kind: "return-up-to-x-bounded-targets";
          readonly cards: DescriptorIR;
          readonly counted: DescriptorIR;
      }
    | {
          /**
           * CR 615.12 — "Damage can't be prevented this turn."
           *
           * A one-shot instruction with no subject at all: it names no source,
           * no recipient and no duration but the turn, which is precisely why
           * it lowers to the game-scoped `suppressDamagePrevention` Op rather
           * than to either narrower anti-prevention shape (`lockDamage` binds
           * ONE recipient, the `combat-damage-unpreventable` static binds ONE
           * source and combat only). It carries no fields because the printed
           * sentence carries none — matched as an EXACT span, so a wording
           * that scopes the clause ("Damage from creature sources can't be
           * prevented this turn") fails the card instead of compiling to the
           * unscoped reading.
           */
          readonly kind: "suppress-damage-prevention";
      }
    | {
          /**
           * CR 615.12 + CR 614.9 — "Damage that would be dealt to that
           * creature this turn can't be prevented or dealt instead to another
           * permanent or player.": the RECIPIENT-bound twin of the line above,
           * both clauses on one creature for the rest of the turn. The subject
           * is anaphora (CR 608.2c), resolved by the lowering like every other
           * "that creature"; an announced subject ("… dealt to target
           * creature …") and either clause alone are neighbours, refused.
           */
          readonly kind: "lock-damage";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 615.7 — "Prevent the next N damage that would be dealt to
           * <recipient> this turn."
           *
           * A prevention SHIELD of a printed size: each 1 damage dealt to the
           * shielded permanent or player is prevented and shrinks the shield
           * by 1. `amount` is the printed number and nothing else — an X or a
           * "that much" shield is a different clause the corpus prints under
           * its own gap. `to` is the recipient phrase, read by the one
           * subject rule so a slot it announces goes through the same
           * allocation every damage verb uses; `duration` is the printed
           * "this turn".
           */
          readonly kind: "prevent-next-damage";
          readonly amount: number;
          readonly to: SubjectIR;
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 609.7a / 615.1a — "The next time a[n] <qualifier> source of
           * your choice would deal damage to you this turn, prevent that
           * damage."
           *
           * The source is CHOSEN as the effect is created, never targeted:
           * any permanent or any spell on the stack, narrowed by the printed
           * qualifier — one colour word, two joined by "or" (either colour
           * qualifies), or the card type "artifact" / "land"; nothing for "a
           * source of your choice". ONE damage event from it to you is
           * prevented. `phrase` is the printed "<qualifier> source", read
           * back into the choice prompt; `duration` is the printed "this
           * turn".
           */
          readonly kind: "prevent-next-damage-from-chosen-source";
          readonly colors?: readonly Color[];
          readonly cardType?: CardType;
          readonly phrase: string;
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 615.1a — "Prevent all combat damage that would be dealt to and
           * dealt by <this creature> this turn."
           *
           * A per-instance two-way shield (Maze of Ith / Ebony Horse's
           * `preventDamage` mode "combat-to-and-by"). `subject` is read by the
           * one subject rule and the lowering refuses everything but the
           * ability's own source: a printed "target creature" is the
           * announced-slot form no corpus card prints under this clause.
           */
          readonly kind: "prevent-combat-damage-to-and-by";
          readonly subject: SubjectIR;
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 701.14a — "<creature> fights <other>": each deals damage equal
           * to its power to the other. Both sides are read by the one subject
           * rule, in printed order, so two announced targets take slots 0 and
           * 1 as printed (Triangle of War); the lowering admits a creature
           * target or the ability's own source on either side.
           */
          readonly kind: "fight";
          readonly creature: SubjectIR;
          readonly other: SubjectIR;
      }
    | {
          /**
           * CR 615.1a + CR 510.2 — "Prevent all combat damage that would be
           * dealt by <object> this turn."
           *
           * A SOURCE-side shield: whatever combat damage the named object
           * would deal this turn, to any recipient, is prevented (`preventDamage`
           * mode "all-from-source" with `combatOnly`). `subject` is read by the
           * one subject rule; the lowering accepts an announced target only.
           */
          readonly kind: "prevent-combat-damage-by";
          readonly subject: SubjectIR;
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 614.9 — "The next N damage that would be dealt to <recipient>
           * this turn is dealt to <other recipient> instead."
           *
           * A REDIRECTION, not a prevention: nothing is erased, the recipient
           * is rewritten. `amount` is the printed budget — a number or the
           * announced {X}, which is the only reason it is an `AmountIR` here
           * where the prevention shield beside it takes a bare number.
           * `from` and `to` are read by the one subject rule, and the
           * lowering refuses every pair the engine cannot announce as one
           * distinct-targets group.
           */
          readonly kind: "redirect-next-damage";
          readonly amount: AmountIR;
          readonly from: SubjectIR;
          readonly to: SubjectIR;
          readonly duration: DurationIR;
      }
    | {
          readonly kind: "draw";
          readonly player: PlayerRefIR;
          readonly count: AmountIR;
          /**
           * CR 504.1 + CR 121.1 — "Draw N additional cards": cards drawn
           * beyond the draw step's turn-based draw. The word names WHEN the
           * draw happens, so only a site that knows its trigger fires at the
           * beginning of the controller's draw step may lower it
           * (`SiteOptions.ownDrawStep`); every other site refuses.
           */
          readonly additional?: true;
          /**
           * CR 118.12 — "draw a card unless that player pays {X}": the payer
           * may pay `amount` generic mana; only if they do not does the draw
           * happen. `amount` is the printed `{X}` until a "where X is …" tail
           * binds it.
           */
          readonly unlessPays?: {
              readonly payer: PlayerRefIR;
              readonly amount: AmountIR;
          };
      }
    /**
     * CR 705.2 (issue #3813, ADR 0144) — "Choose a number. Flip a coin that
     * many times or until you lose a flip, whichever comes first. If you win
     * all the flips, draw <perFlip> cards for each flip." Folded from three
     * marker sentences by `assembleSentences` (`coinFlipSeries.ts`); never
     * read from one sentence.
     */
    | {
          readonly kind: "coin-flip-series";
          /** Who draws the payoff (the only payoff form read is a draw). */
          readonly player: PlayerRefIR;
          /** Cards drawn for each flip made. */
          readonly perFlip: number;
      }
    | {
          readonly kind: "destroy";
          readonly subject: SubjectIR;
          readonly cantBeRegenerated: boolean;
          /**
           * CR 202.3 — "Destroy target artifact if its mana value
           * is 2 or less": the target is announced regardless and the
           * destruction happens only if the mana value read when the spell
           * resolves is within the bound. Only ever on an announced target.
           */
          readonly manaValueAtMost?: number;
          /**
           * CR 105.2 — "Destroy two target … unless either one is a color the
           * other isn't": the exact pair is announced regardless and destroyed
           * only if the two are exactly the same colours at resolution. Only
           * ever on an announced group of exactly two.
           */
          readonly sameColorsGate?: true;
      }
    | {
          /**
           * CR 701.13a — exile a permanent: put it into the exile zone from the
           * battlefield. The subject is an announced target or the Aura's
           * host ("Exile enchanted creature", CR 303.4b); a sweep
           * ("exile all creatures") and a card in a graveyard (`move-zone`) are
           * other shapes.
           */
          readonly kind: "exile";
          readonly subject: SubjectIR;
          /**
           * CR 400.7 + CR 608.2h — the flicker: "…, then return it / that
           * card to the battlefield under its owner's control", read with the
           * exile as ONE sentence. The card in exile is a new object, so "it"
           * is the object the exile moved — a binding, never a second read
           * of the target slot. "Under your control" and the delayed return
           * (`delayed-return`) are neighbours, refused.
           */
          readonly returnsToBattlefield?: true;
          /**
           * CR 122.6 — the flicker's "… with a +1/+1 counter on it": the
           * counter the returned permanent enters with (the shared
           * entry-counter rider).
           */
          readonly entryCounter?: string;
      }
    | {
          /**
           * CR 701.6a — counter a spell on the stack.
           *
           * The subject is an announced spell target or, behind a spell-cast
           * head only, the bare pronoun "it" naming the spell that fired the
           * trigger (CR 603.2 + CR 608.2h; the lowering refuses it at any
           * other site). A sweep ("counter all spells") announces nothing
           * and is refused where every other sweep is.
           *
           * `unlessPays` is CR 118.12a's PUNISHER half — "…, unless its
           * controller pays <tax>" — kept on the counter rather than modelled
           * as a separate sentence because the tax and the counter are one
           * instruction: the payment is offered only so that the counter may
           * be skipped, and a tax lowered beside a counter it did not gate
           * would price nothing.
           */
          readonly kind: "counter";
          readonly subject: SubjectIR;
          readonly unlessPays?: CounterTaxIR;
          /**
           * CR 701.6a + CR 113.7a — the rider "If a permanent's ability is
           * countered this way, destroy that permanent." Set by the fold of a
           * `destroy-countered-source` modifier; never by the counter rule.
           */
          readonly destroysCounteredSource?: true;
          /**
           * CR 613.1f + CR 611.2b — the countered ability's source permanent
           * loses all abilities while the resolving source remains. Set by
           * the fold of a `lose-abilities-countered-source` modifier.
           */
          readonly losesAbilitiesOfCounteredSource?: true;
      }
    | {
          /**
           * CR 122.1 + CR 701.21a — "If there are three or more depletion
           * counters on this enchantment, sacrifice it": the source's own
           * tally, read when the sentence resolves, gates its sacrifice.
           */
          readonly kind: "sacrifice-source-at-counters";
          readonly counter: string;
          readonly atLeast: number;
      }
    | {
          /**
           * CR 702.33g (Kicker) + CR 115.2 — "counter that spell if its mana
           * value is N or less instead": the kicked half of a counter whose base target
           * already carries a mana-value limit. It announces no target of its
           * own — "that spell" is the one the base counter names — so it is a
           * SWAP of the spell's announced requirement, legal only inside a
           * kicker gate (lowering refuses it anywhere else).
           */
          readonly kind: "counter-limit-instead";
          readonly mvMax: number;
      }
    | {
          /**
           * CR 115.7a — "change the target of target spell with a single
           * target": the controller redirects an announced spell to another
           * legal target. The subject is always the announced stack slot
           * carrying `spellSingleTarget` (CR 115.7) — the one phrase this
           * grammar reads; "change a target" / "choose new targets" (CR
           * 115.7b–d) are different instructions and stay refused.
           */
          readonly kind: "retarget";
          readonly subject: SubjectIR;
      }
    | {
          readonly kind: "tap-untap";
          readonly action: "tap" | "untap";
          readonly subject: SubjectIR;
          /**
           * CR 106.4 — "… and that player loses all unspent mana": the sweep's
           * announced player (`targetPlayerControls`) also loses their pool.
           * Present only on a tap sweep over a target player's permanents.
           */
          readonly thenDrainsManaPool?: true;
      }
    | {
          /**
           * CR 502.3 — "<it> doesn't untap during your next untap
           * step": the one-shot untap lock on the source (`skipNextUntap`).
           * The subject is the source or the site's pronoun for it; one
           * announced permanent takes the "its controller's next untap step"
           * printing instead (the step its controller untaps in).
           */
          readonly kind: "skip-next-untap";
          readonly subject: SubjectIR;
      }
    | { readonly kind: "regenerate"; readonly subject: SubjectIR }
    | {
          /**
           * CR 701.26b + CR 109.2 — "untap up to seven lands": the controller
           * CHOOSES, as the sentence resolves, up to `max` permanents of one
           * type from EVERY player's battlefield (the phrase prints no "you
           * control", so an opponent's land is as legal a pick) and untaps
           * them. Nothing is announced, so it is not a `tap-untap` target.
           */
          readonly kind: "untap-chosen-permanents";
          readonly filter: EffectCardFilter;
          readonly max: number;
          readonly phrase: string;
      }
    /**
     * CR 509.1b — "<target creature> can't block / be blocked
     * this turn": a turn-scoped combat restriction on ONE announced
     * creature. A sweep ("Creatures can't block this turn") is a different
     * rule — it also binds creatures that arrive later — and is refused.
     */
    | {
          readonly kind: "combat-restriction";
          readonly restriction: CombatRestrictionIR;
          readonly subject: SubjectIR;
      }
    /**
     * CR 510.1c — "<this creature> assigns no combat damage this turn": a
     * turn-scoped suppression of the damage the SOURCE assigns, not a
     * prevention of damage dealt to it (CR 615.1a — the word "prevent" is a
     * different shield). The self spelling, or (`subjectIsPronoun`) the "it"
     * naming the creature the trigger head named (CR 608.2h — Gaze of Pain's
     * "If you do, it assigns no combat damage this turn"); the lowering owns
     * the antecedent check. Any other subject stays unread.
     */
    | {
          readonly kind: "assigns-no-combat-damage";
          readonly subjectIsPronoun?: true;
      }
    /**
     * CR 508.1c — "Until your next turn, you can't be attacked
     * except by creatures with flying and/or islandwalk": a player-scoped
     * attack restriction (it binds the attackers declared against the
     * controller, not a permanent) that lasts until the controller's next
     * turn begins. Only that printed duration and that carve-out are read.
     */
    | { readonly kind: "player-attack-protection" }
    /**
     * CR 510.1c + CR 608.2c — "<effect> and <this creature> assigns no combat
     * damage this turn": the head effect, then the suppression, in printed
     * order. A wrapper over an already-read sentence, like `optional`: the
     * head is read by the rule that reads it alone.
     */
    | {
          readonly kind: "effect-and-assigns-no-combat-damage";
          readonly effect: EffectSentenceIR;
      }
    /**
     * CR 509.1c — "<target creature> blocks this creature this turn if able":
     * a turn-scoped block requirement on ONE announced creature, naming the
     * ability's own source as the attacker (issue #3713). Only the self
     * spelling is read — a requirement naming another attacker is a different
     * clause and stays a Grammar Gap.
     */
    | { readonly kind: "forced-block"; readonly subject: SubjectIR }
    /**
     * CR 701.19c — "<target creature> can't be regenerated this turn": the
     * turn-scoped suppression of a regeneration shield, on an announced
     * creature. The modifier form ("It can't be regenerated.") is
     * `ModifierIR`, folded into the destroy before it.
     */
    | { readonly kind: "prevent-regeneration"; readonly subject: SubjectIR }
    | {
          /**
           * CR 701.19c + CR 608.2c — "A creature dealt damage this way can't
           * be regenerated this turn": the same lock as above, on the ONE
           * target an earlier sentence of the ability damaged. The sentence
           * carries no subject (anaphora); the lowering binds it to the single
           * announced target and refuses every other site. Only the "this
           * way" referent of a damaging sentence is read, nothing wider.
           */
          readonly kind: "prevent-regeneration-damaged";
      }
    /**
     * CR 305.1 + CR 101.2 + CR 514.2 — "Target player can't play lands this
     * turn": a turn-scoped per-player land-play lock, on the announced player.
     */
    | { readonly kind: "land-play-lock"; readonly player: "target" }
    /**
     * CR 101.2 + CR 601.2 / 602.2 — a turn-scoped lock on what a player may
     * cast or activate. `casting` is `"all"` (every spell) or the printed
     * card types the lock names; `activation` is the non-mana-ability half.
     */
    | {
          readonly kind: "player-lock";
          readonly player: "opponents" | "target" | "defending";
          readonly casting: "all" | readonly CardType[];
          readonly activation: boolean;
      }
    | {
          /**
           * CR 613.1b — "Gain control of target <permanent>": the effect's
           * controller becomes the announced permanent's controller (layer
           * 2). `duration`: "while-you-control-source" is CR 611.2b's one
           * "for as long as" this grammar reads — "… for as long as you
           * control <this object>"; "until-end-of-turn" is CR 611.2a's;
           * absent, the change is indefinite. Every other duration ("for as
           * long as <this> remains tapped / on the battlefield", "until the
           * end of your next turn") is refused: each is a different engine
           * condition, and a dropped one would be a permanent steal.
           */
          readonly kind: "gain-control";
          readonly subject: SubjectIR;
          readonly duration?: "while-you-control-source" | "until-end-of-turn";
      }
    | {
          /**
           * CR 701.12a — "Exchange control of <this object> and up to one
           * target <permanent>": the source and the announced permanent swap
           * controllers, or neither does. `subject` is the announced
           * permanent; only the OPTIONAL announcement ("up to one") is read,
           * because the rider below makes the empty announcement meaningful.
           * Both flags are set by `assembleSentences` from the two sentences
           * that follow it, never by the exchange rule:
           * `sacrificeUnlessExchanged` is "If you don't or can't make an
           * exchange, sacrifice <this object>" (CR 701.21a) and
           * `resolvesIfTargetIllegal` is "This ability still resolves if its
           * target becomes illegal" (CR 608.2b), an ability-level fact the
           * triggered slot lifts onto the ability.
           */
          readonly kind: "exchange-control";
          readonly subject: SubjectIR;
          readonly sacrificeUnlessExchanged?: true;
          readonly resolvesIfTargetIllegal?: true;
      }
    | {
          /**
           * CR 701.3a — "Attach <this object> to target <permanent>": the
           * source moves onto the announced permanent without leaving the
           * battlefield. Only the SOURCE is ever the attached object — the
           * `attach` Op names no other mover.
           */
          readonly kind: "attach";
          readonly subject: SubjectIR;
          /**
           * CR 608.2h — the mover was printed as "it" ("When this Equipment
           * enters, attach it to …"). The Op still moves only the source,
           * so the lowering SITE must confirm its "it" IS the source.
           */
          readonly moverIsPronoun?: true;
      }
    | {
          readonly kind: "life";
          readonly action: "gain" | "lose";
          readonly player: PlayerRefIR;
          readonly amount: AmountIR;
      }
    | {
          readonly kind: "counters";
          readonly subject: SubjectIR;
          readonly counter: string;
          readonly count: AmountIR;
          /**
           * CR 603.12 — "Put a counter on this permanent. When you do,
           * <effect>.": the reflexive ability the controller's own put on the
           * source triggers, folded on by `assembleSentences`, with the same
           * three fields a mill carries.
           */
          readonly then?: EffectSentenceIR;
          readonly reflexive?: string;
          readonly reflexiveFollowers?: readonly EffectSentenceIR[];
          /** CR 603.4 — the reflexive ability's intervening "if": "When you
           *  do, if it has four or more quest counters on it, …", "it" the
           *  source the counter went on. Only beside `reflexive`. */
          readonly reflexiveIf?: SelfCounterThresholdIR;
      }
    | {
          /**
           * CR 400.7 + CR 110.2a — "Return all enchantment cards from your
           * graveyard to the battlefield": every matching card, together,
           * without announcing a target.
           */
          readonly kind: "graveyard-sweep";
          readonly cardType: CardType;
          /** CR 110.5b — "… to the battlefield tapped": every returned
           *  permanent enters tapped (World Shaper). */
          readonly tapped?: true;
      }
    | {
          /**
           * CR 113.6b + CR 400.7 — "return this card from your graveyard to
           * your hand / the battlefield": the source itself, named by the
           * sentence as sitting in the graveyard, so the ability it prints
           * functions from there. The battlefield form is the Aura's, CR
           * 303.4f: "attached to that creature" names the creature the head
           * fired for as the host the effect specifies.
           */
          readonly kind: "return-self-from-graveyard";
          readonly to: "hand" | "battlefield";
          readonly attachedTo?: "entering-creature";
          /** CR 110.5b — "… to the battlefield tapped": the permanent enters
           *  tapped. Only the plain battlefield form carries it. */
          readonly tapped?: true;
          /** CR 508.4 — "… tapped and attacking": its controller chooses what
           *  it attacks as it enters. Never printed without `tapped`. */
          readonly attacking?: true;
          /** CR 603.7a — "… at the beginning of the next end step": the
           *  return is a delayed triggered ability this one creates, acting
           *  on the card still in the graveyard then (CR 603.7c). Only the
           *  tapped battlefield form carries it. */
          readonly delayed?: "next-end-step";
      }
    | {
          /**
           * CR 101.4 + CR 400.7 — "Each player [may] put[s] a <type> card from
           * their graveyard/hand onto the battlefield": every player, in
           * APNAP order, picks one of their own cards of the listed types.
           */
          readonly kind: "each-player-puts";
          readonly from: "graveyard" | "hand";
          readonly types: readonly CardType[];
          readonly optional: boolean;
      }
    | ({
          /**
           * CR 111.1 — create one or more creature tokens whose
           * characteristics the sentence defines (CR 111.3). Read by the
           * `tokenSpec.ts` sub-grammar; the controller creates them
           * (CR 111.2) unless `creator` names the player who does: "Target
           * opponent creates a …", read only over a fixed number of defined
           * tokens.
           */
          readonly kind: "create-token";
          readonly creator?: PlayerRefIR;
      } & CreateTokenIR)
    | {
          /**
           * CR 607.2a + CR 608.2h + CR 111.2 — "The exiled card's owner
           * creates an X/X <colour> <Subtype…> creature token, where X is the
           * mana value of the exiled card": the card this object's LINKED
           * exile instruction exiled, as it last existed, names both the
           * token's creator and its size. Read by `tokenSpec.ts`; the card
           * pass (`linkExile.ts`) hands the exile's snapshot to the source.
           */
          readonly kind: "create-token";
          readonly linkedExileToken: LinkedExileTokenIR;
      }
    | {
          /**
           * CR 111.10k + CR 303.4i — "Create a <Name> Role token attached to
           * <object>": an Aura token, named by its Role, that enters attached
           * to the object. Read by `tokenSpec.ts` (the Role) and
           * `subjectRule` (the object).
           */
          readonly kind: "create-token";
          readonly role: RoleTokenName;
          readonly attachedTo: SubjectIR;
      }
    | {
          /**
           * CR 701.17a — "<player> mills N cards" / "Mill N cards": the top N
           * cards of that player's library go to their graveyard. The bare
           * imperative is the controller's own library ("you").
           */
          readonly kind: "mill";
          readonly player: PlayerRefIR;
          readonly count: AmountIR;
          /**
           * CR 608.2c + CR 400.2 — "You may put a land card from among them
           * into your hand.": the sentence after the mill picks from EXACTLY
           * the cards it milled (`fromAmong.ts`), folded on by
           * `assembleSentences` because "them" means nothing alone.
           */
          readonly pick?: AmongPickSentenceIR;
          /**
           * CR 608.2c — "Put a creature card from among them onto the
           * battlefield.": the MANDATORY counterpart of `pick`, folded on the
           * same way. Never set together with `pick`.
           */
          readonly battlefieldPick?: AmongPickIR;
          /**
           * CR 603.12 — "Mill four cards. When you do, <effect>.": the
           * reflexive ability the controller's own mill triggers, folded on by
           * `assembleSentences`. `reflexive` is its text, `reflexiveFollowers`
           * the sentences printed after it. Never beside `pick`.
           */
          readonly then?: EffectSentenceIR;
          readonly reflexive?: string;
          readonly reflexiveFollowers?: readonly EffectSentenceIR[];
      }
    | {
          /**
           * CR 701.24a + CR 401.4 — "You may have that player shuffle": the
           * controller decides, and the player whose library the sentence
           * before looked at shuffles it (Portent, Natural Selection). The
           * decision is part of the sentence (the spell site has no "you may"
           * wrapper), so the shuffle alone is never read. "That player" is
           * anaphora (CR 608.2c) the lowering resolves against the walk's
           * last-looked-at library, and refuses with none.
           */
          readonly kind: "optional-shuffle-that-player-library";
      }
    | {
          /**
           * CR 601.2c + CR 701.24a + CR 404.1 — "Target player shuffles up
           * to N target cards from their graveyard into their library": the
           * player and up to N cards from THAT player's graveyard are all
           * announced targets; the cards move into their library, and the
           * library is shuffled.
           */
          readonly kind: "shuffle-graveyard-into-library";
          readonly player: PlayerRefIR;
          readonly max: number;
      }
    | {
          /**
           * CR 404.1 + CR 701.13a — "Exile target player's graveyard": every
           * card in that player's graveyard moves to exile. The player is an
           * announced target; the zone is the whole pile, not a card in it
           * (`move-zone` is the single-card shape).
           */
          readonly kind: "exile-graveyard";
          readonly player: PlayerRefIR;
          /**
           * CR 205.4a — "all cards from <player>'s graveyard other than basic
           * land cards": every card EXCEPT one that is both a land and basic
           * (a nonbasic land and a basic-typed nonland both go).
           */
          readonly exceptBasicLands?: true;
      }
    | {
          /**
           * CR 608.2c + CR 400.7 + CR 701.23a — "Exile all cards from target
           * player's graveyard other than basic land cards. For each card
           * exiled this way, search that player's library for all cards with
           * the same name as that card and exile them.": the graveyard
           * sentence, folded with the per-card library sweep that reads its
           * result. Alone, the second sentence has no antecedent and fails.
           * `shuffle` is the printed "Then that player shuffles" sentence,
           * folded in the same way a search-target-library one is.
           */
          readonly kind: "exile-graveyard-and-library-copies";
          readonly player: PlayerRefIR;
          readonly shuffle: boolean;
      }
    | {
          /**
           * CR 608.2c — "For each card exiled this way, search that player's
           * library for all cards with the same name as that card and exile
           * them.": the sentence after an `exile-graveyard`, folded into
           * `exile-graveyard-and-library-copies` by the sentence-list
           * assembler. Alone it names no exiled cards and fails.
           */
          readonly kind: "exile-same-name-library-copies";
      }
    | {
          /**
           * CR 401.4 — "<player> puts N cards from their hand on top of their
           * library [in any order]": the player CHOOSES the cards (and, for
           * more than one, their order).
           */
          readonly kind: "put-back";
          readonly player: PlayerRefIR;
          readonly count: number;
      }
    | {
          /**
           * CR 121.1 + CR 401.4 — "Draw N cards, then put M cards from your
           * hand on top of your library [in any order]": one sentence, two
           * actions in printed order (the loot's counterpart that keeps the
           * cards instead of discarding them).
           */
          readonly kind: "draw-put-back";
          readonly draw: AmountIR;
          readonly count: number;
      }
    | {
          /**
           * CR 608.2n + CR 701.24a — "Shuffle {self} into its owner's
           * library": the resolving spell goes into its owner's library
           * instead of its graveyard. Spell sites only; the lowering refuses
           * every other site (an ability has no card to shuffle).
           */
          readonly kind: "shuffle-self-into-library";
      }
    | {
          /**
           * CR 610.3 — "Exile <target> until {self} leaves the battlefield":
           * a one-shot exile whose return is a SECOND one-shot effect created
           * when the source leaves (CR 610.3c: under its owner's control). The
           * subject is one announced battlefield target, as the plain exile's
           * is; "that card" (from a hand), a sweep and "phases out until" are
           * neighbours, refused.
           */
          readonly kind: "exile-until-leaves";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 607.2a — "Return the exiled card to the
           * battlefield under its owner's control." / "… to its owner's
           * hand.": the card this object's LINKED exile instruction exiled
           * comes back. Read as a whole phrase, since "the exiled card" is
           * anaphora across abilities, not a target. The battlefield return
           * is parsed so its refusal is precise (`linkExile.ts` — the bundle
           * Op is a CR 610.3 duration, this is not); the hand return lowers
           * to the `exiledWithSource` selector the card pass links. The
           * plural is a neighbour, refused here.
           */
          readonly kind: "return-exiled";
          readonly to: "battlefield" | "hand";
      }
    | {
          /**
           * CR 607.2a + CR 110.2a — "Each player returns to the battlefield
           * all cards they own exiled with it.": every card this object's
           * LINKED exile instruction exiled comes back, each put there by its
           * owner (so under its owner's control). No duration (CR 610.3 does
           * not apply): a card exiled after the source left stays exiled.
           * The hand twin ("… returns to their hand …") is a neighbour,
           * refused here.
           */
          readonly kind: "return-all-exiled-with";
      }
    | {
          /**
           * CR 601.3 + CR 305.1 — "Until end of turn, you may play lands and
           * cast spells from your graveyard.": a turn-scoped permission for
           * the ability's controller to play cards from their OWN graveyard
           * (Yawgmoth's Will). Exactly the printed pair of actions; one action
           * alone, a mana-value cap, or another player's graveyard is a
           * neighbour, refused.
           */
          readonly kind: "graveyard-play";
          /**
           * CR 601.2b / 701.61a — the narrower Osteomancer Adept form:
           * "you may cast creature spells from your graveyard by foraging in
           * addition to paying their other costs". `finality` is the rider
           * the next sentence adds (CR 122.1h). Absent = Yawgmoth's Will.
           */
          readonly forage?: { readonly finality: boolean };
      }
    | {
          /**
           * CR 614.1a — "If a card would be put into your graveyard from
           * anywhere this turn, exile that card instead.": a turn-scoped
           * replacement on the controller's graveyard (Yawgmoth's Will's
           * second sentence). "An opponent's graveyard" and a permanent-bound
           * "as long as" redirect (Dauthi Voidwalker) are neighbours, refused.
           */
          readonly kind: "graveyard-redirect";
      }
    | {
          /**
           * CR 614.1a — "If that creature would die this turn, exile it
           * instead.": a turn-scoped replacement armed on the creature an
           * earlier sentence of the same ability named. "That creature" is
           * anaphora (CR 608.2h), so the sentence carries no subject: the
           * lowering binds it to the ONE creature target announced before it
           * and refuses every other site. The "creature or planeswalker" and
           * "a creature dealt damage this way" forms are neighbours, refused
           * here: the Op arms creatures only, and it names one object.
           */
          readonly kind: "exile-if-dies";
      }
    | {
          /**
           * CR 603.7a + CR 700.4 — "When the creature dies this turn, exile
           * the creature.": a delayed triggered ability created now, watching
           * the creature an earlier sentence named, whose body exiles the card
           * that creature became in the graveyard. Not the replacement above:
           * the creature DIES (CR 700.4 — its dies triggers fire) and only then
           * is exiled. The subject is anaphora (CR 608.2c), resolved by the
           * lowering like every other "that creature". Other bodies behind the
           * same head ("When that creature dies this turn, you gain 3 life")
           * are neighbours, refused here.
           */
          readonly kind: "exile-when-dies";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 608.2n — "Exile {self}": the resolving spell goes to exile
           * instead of its owner's graveyard (Restock). Spell sites only, like
           * its library twin above; on a permanent's ability the same words
           * exile a PERMANENT (or, from a graveyard, a card), which is not this
           * Op, so the lowering refuses every other site.
           */
          readonly kind: "exile-self";
      }
    | {
          /**
           * CR 701.44a — "<subject> explores": one permanent explores once.
           * "explores X times" / "explores again" are other sentences.
           */
          readonly kind: "explore";
          readonly subject: SubjectIR;
      }
    | {
          readonly kind: "discard-at-random";
          readonly player: PlayerRefIR;
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 603.7a — "You draw N cards at the beginning of the next turn's
           * upkeep": a delayed triggered ability created by the resolving
           * effect (CR 603.7), fired once at the next upkeep step of ANY
           * player. The body is the draw alone; other delayed bodies and
           * timings are other forms.
           */
          readonly kind: "delayed-draw-next-upkeep";
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 603.7a — "Exile it at the beginning of the next end step" /
           * "Sacrifice it …": a delayed triggered ability created by the
           * resolving effect, whose body removes the object an EARLIER
           * sentence of the same ability put onto the battlefield (a token
           * just created, CR 111.1, or a card just returned, CR 400.7j). "It"
           * is anaphora (CR 608.2h), so the sentence carries no subject: the
           * lowering binds it to that object and refuses every other site.
           * "Exile them …" (several tokens) and the cleanup-step timing are
           * neighbours, refused here.
           */
          readonly kind: "delayed-removal";
          readonly verb: "exile" | "sacrifice";
          /**
           * CR 608.2h — the sentence printed "that creature" or "that token",
           * not "it": the object an earlier sentence put onto the battlefield
           * must be a creature, or a token one created (CR 111.1), and the
           * trigger's shown text keeps the printed words.
           */
          readonly printed?: "that creature" | "that token";
          /**
           * CR 701.21a — printed "Its controller sacrifices it": the object's
           * controller as the trigger resolves sacrifices it. The referent is
           * the same anaphora, or the ONE announced target an earlier
           * sentence read (CR 608.2h).
           */
          readonly subject?: "its controller";
      }
    | {
          /**
           * CR 603.7a — "Return it / that card / this land to its owner's
           * hand at the beginning of the next end step" (or cleanup step), and
           * "Return it / that card to the battlefield under its owner's control
           * at the beginning of the next end step": a delayed triggered ability
           * whose body is one zone move of the object an earlier sentence (or
           * the source itself) names. The referent is anaphora (CR 608.2h), so
           * the sentence carries no subject: the lowering binds it or refuses.
           * One rider is read: "… with a +1/+1 counter on it" on the
           * battlefield form, a counter the card enters with (CR 122.6, the
           * shared entry-counter rider). Every other ("and you skip your next
           * draw step") is a neighbour, refused.
           */
          readonly kind: "delayed-return";
          readonly referent: "it" | `this ${string}`;
          /**
           * CR 608.2h — the sentence printed "that card", not "it". A
           * permanent the head named is not a card, so behind such a head the
           * words still name one object where "it" names two.
           */
          readonly printedThatCard?: true;
          /**
           * CR 400.3 — printed "your hand", not "its owner's hand": a card
           * goes to its owner's hand whatever the sentence names, so the move
           * is the same; the trigger's shown text keeps the printed words.
           */
          readonly printedYourHand?: true;
          readonly destination: "hand" | "battlefield";
          /** CR 122.6 — the counter kind the returned card enters with. */
          readonly entryCounter?: string;
          readonly timing: "next-end-step" | "next-cleanup-step";
          /**
           * CR 603.7 — printed "your next end step": the next end step only
           * when the site fires on the controller's own turn before it.
           */
          readonly yours?: true;
      }
    | {
          /**
           * CR 201.4 — "Choose a [nonland] card name": the pick the SAME
           * ability's later sentence reads as "that name" (a `discard-named-
           * from-hand` or `dig-named-to-hand`). `prompt` is the printed
           * sentence, shown to the chooser; `restriction` is CR 201.4a's
           * narrowing of the legal names.
           */
          readonly kind: "name-card";
          readonly prompt: string;
          readonly restriction?: NameRestriction;
      }
    | {
          /**
           * CR 701.20a + CR 701.9a — "<player> reveals their hand and
           * discards all cards with that name": reads the pick of a
           * preceding `name-card`.
           */
          readonly kind: "discard-named-from-hand";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 701.20a — "Reveal the top N cards of your library
           * and put all of them with that name into your hand. Exile the
           * rest.": reads the pick of a preceding `name-card`.
           */
          readonly kind: "dig-named-to-hand";
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 400.2 — "Look at <player>'s hand": a PRIVATE look at the whole
           * hand (a hand is a hidden zone), shown to the controller alone. The
           * public "reveals their hand" is a different game action (CR 701.20a)
           * with a different audience and is not read here.
           */
          readonly kind: "look-hand";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 400.2 — "Look at a card at random in <player>'s hand": the
           * one-card private look, the card picked by the game's seeded PRNG.
           */
          readonly kind: "look-random-hand";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 701.20a + CR 701.9b — "<player> reveals their hand. You choose
           * <a card> from it. That player discards that card." (or "… and
           * exile that card" / "Exile that card."): the hand is shown to every
           * player, the CONTROLLER picks one card the description matches
           * (CR 701.9b's "another player chooses"), and that card is
           * discarded or exiled (CR 701.13a). Folded by `assembleSentences`
           * from the `hand-reveal` / `hand-pick` / `hand-pick-route` sentence
           * roles; none is an effect alone. `filter` is a closed vocabulary
           * (`HAND_PICK_FILTERS`), `phrase` the printed noun phrase for the
           * prompt.
           */
          readonly kind: "reveal-hand-pick";
          readonly player: PlayerRefIR;
          readonly filter: EffectCardFilter;
          readonly phrase: string;
          readonly route: HandPickRoute;
          /** CR 400.2 — "Look at <player>'s hand" heads the pick: the hand
           *  is shown to the controller alone, not revealed to every player.
           *  Omitted = the CR 701.20a reveal. */
          readonly look?: true;
          /** CR 608.2c — "You may exile <a card> from it": the pick may take
           *  nothing, and the route needs no "If you do". */
          readonly optional?: true;
          /** CR 601.2f + CR 305.1 — "For as long as that card remains
           *  exiled, its owner may play it. A spell cast this way costs {N}
           *  more to cast.": the exiled card stays playable by its owner,
           *  taxed {N} generic. Read only behind an optional exile route. */
          readonly ownerMayPlay?: { readonly costIncrease: number };
      }
    | {
          /**
           * CR 608.2c + CR 701.13a / CR 701.9a — "You may exile / discard a
           * card from your hand. If you do, <effect>.": an optional move of
           * one of the controller's own hand cards that gates the effect
           * after it.
           * Folded by `assembleSentences` from the `optional-hand-cost` and
           * `if-you-do` roles; either alone is refused.
           */
          readonly kind: "optional-hand-cost-then";
          readonly action: "exile" | "discard";
          /** CR 205.2a — the class of card and how many of them, when the
           *  clause prints more than "a card". */
          readonly cards?: HandCostCardsIR;
          readonly clause: string;
          readonly effect: EffectSentenceIR;
          /** CR 603.12 — "When you do": see `pay-mana-then`. */
          readonly reflexive?: string;
          readonly reflexiveFollowers?: readonly EffectSentenceIR[];
          readonly reflexiveThisWay?: ReflexiveThisWayIR;
      }
    | {
          /**
           * CR 121.1 + CR 119.4 — "Draw N additional cards. Choose M cards in
           * your hand drawn this turn. For each of those cards, pay L life or
           * put the card on top of your library.": the draw, then the ranged
           * 0..M pick among the cards drawn this turn, each one NOT kept
           * costing L life. Folded by `assembleSentences` from the
           * `optional-draw-additional`, `choose-drawn-this-turn` and
           * `pay-life-or-topdeck` roles; any one alone is refused. The fold
           * is wrapped in an `optional` (the draw is a "may", CR 603.5).
           */
          readonly kind: "draw-then-ranged-topdeck";
          readonly count: number;
          readonly max: number;
          readonly costPerKept: number;
      }
    | {
          /**
           * CR 701.9a — "<player> discards N cards": by default the affected
           * player CHOOSES which cards (CR 701.9b), the counterpart of
           * `discard-at-random`, which lets the game pick.
           */
          readonly kind: "discard";
          readonly player: PlayerRefIR;
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 701.26a + CR 109.2 — "<player> taps an untapped <permanent
           * types> they control for each <type> counter on this <noun>": the
           * named player CHOOSES, among their own untapped permanents, as
           * many as the source has counters of `counterType` (a count read
           * live as the sentence resolves, CR 122.1), and taps them. Fewer
           * candidates than counters taps what exists (CR 101.3).
           */
          readonly kind: "tap-chosen-per-counter";
          readonly player: PlayerRefIR;
          readonly filter: EffectCardFilter;
          readonly counterType: string;
          readonly phrase: string;
      }
    | {
          /**
           * CR 608.2c — "You <verb phrase> and you <verb phrase>": two
           * instructions in ONE printed sentence, carried out in the order
           * printed. The repeated explicit "you" is what makes the second
           * half an independent clause (a shared subject with an elided
           * second one — "draws two cards and loses 2 life" — is a different
           * printed form and is not read here).
           *
           * A WRAPPER over already-read sentences, like `optional` and
           * `kicked`: each half is read by the SAME rule that reads it as a
           * sentence of its own, so a half this grammar does not know fails
           * the line instead of being skipped, and lowering walks the halves
           * in order through the shared walk.
           */
          readonly kind: "conjunction";
          readonly effects: readonly EffectSentenceIR[];
          /**
           * CR 608.2c — the later halves' "it" names the ONE target the
           * first half announced ("Tap target creature and put a stun
           * counter on it"). Set only by the rule that read that pair, so
           * every other pronoun after an announced target stays refused.
           */
          readonly pronounNamesAnnouncedTarget?: true;
      }
    | {
          /**
           * CR 603.2 — "…, you may <effect>." The controller decides on
           * resolution and declining does NOTHING.
           *
           * A WRAPPER around one sentence rather than a flag on each member:
           * every effect the grammar already reads becomes optional at once,
           * the lowering has ONE place to emit the decision, and the inner
           * sentence is lowered by the SAME walk — so "you may tap target
           * creature" announces its target through the shared slot allocator
           * exactly as the non-optional sentence does.
           */
          readonly kind: "optional";
          /**
           * CR 118.12 — who chooses, when it is not the controller: "Then that
           * permanent's controller may sacrifice a land of their choice."
           * Absent for "you may". Read off the snapshot of the object the
           * sentence before acted on (CR 608.2h).
           */
          readonly player?: PlayerRefIR;
          /**
           * The inner clause AS PRINTED, which is what the player is asked.
           * The compiler has no better phrasing to offer a prompt than the
           * words the card itself uses, and inventing one would be a claim
           * about the card the Oracle text does not make (the argument
           * `lowerSpell.ts` makes for a mode's picker label).
           */
          readonly clause: string;
          readonly effect: EffectSentenceIR;
          /**
           * CR 118.12 — the "If you do, <effect>." sentence behind the
           * optional one, folded in by `assembleSentences` (the `If you do`
           * Composition Rule, issue #6557): the optional action is a cost
           * paid as the ability resolves, and `then` runs only if it was
           * paid (the lowering gates on the evidence the action left).
           */
          readonly then?: EffectSentenceIR;
          /**
           * CR 603.12 — the sentence text when `then` is a REFLEXIVE ability
           * ("When you do, <effect>.") rather than an "If you do" follow-up:
           * the lowering wraps `then` in a `reflexiveTrigger` that announces
           * its own targets. Set only beside `then`; the text covers the
           * followers too.
           */
          readonly reflexive?: string;
          /**
           * CR 603.12 — the sentences printed after "When you do, <effect>."
           * ("… on target attacking creature. It gains trample until end of
           * turn."): every one is part of the reflexive ability's text, so
           * they run inside its body, after `then`, reading ITS targets. Set
           * only beside `reflexive`.
           */
          readonly reflexiveFollowers?: readonly EffectSentenceIR[];
      }
    | {
          /**
           * CR 702.33e — "If this spell was kicked[ with its {A} kicker],
           * <effect>." A linked ability that does its work only if the kicker
           * cost it reads was paid as the spell was cast.
           *
           * A WRAPPER for the reason `optional` is one: every effect sentence
           * the grammar already reads becomes kicker-gated at once, and the
           * inner sentence is lowered by the SAME walk, which is how lowering
           * sees — and refuses — a target announced inside the gate
           * (CR 702.33g: such a target is chosen "only if that spell was
           * kicked", which a single card-level `targetRequirement` cannot say).
           */
          readonly kind: "kicked";
          readonly kicked: KickedRefIR;
          readonly effect: EffectSentenceIR;
          /**
           * CR 702.174k — "If the gift wasn't promised, <effect>": the gate
           * opens when the cost went UNPAID.
           */
          readonly unpaid?: true;
      }
    | {
          /**
           * CR 608.2c + CR 109.5 — "If an opponent controls more lands than
           * you, <effect>." A leading comparison the effect is gated on when the
           * spell resolves. A WRAPPER like `kicked`, so every effect sentence
           * the grammar reads can sit behind it and lowering sees the inner
           * sentence through the same walk.
           */
          readonly kind: "controls-more";
          readonly condition: ComparativeControlsIR;
          readonly effect: EffectSentenceIR;
      }
    | {
          /**
           * CR 702.33e + CR 608.2c — "<base>. If it was kicked, <replacement>
           * instead." Two printed sentences, one effect: the second REPLACES the
           * first when the permanent's spell was kicked, and the first happens
           * otherwise. Both halves are sweeps of the same verb (the only form
           * the corpus prints), so neither announces a target and there is no
           * shared object to keep identical.
           *
           * CR 702.174k + CR 702.174m — "<base>. If the gift was promised,
           * instead <replacement>." is the same pair under the gift reference,
           * with its own announcement: the replacement's targets are chosen
           * only if the gift was promised, and then in place of the base's.
           */
          readonly kind: "replace-if-kicked";
          readonly kicked: KickedRefIR;
          readonly base: EffectSentenceIR;
          readonly replacement: EffectSentenceIR;
      }
    | {
          /**
           * CR 701.20a / CR 401.4 — "Look at [or Reveal] the top N cards of
           * your library. Put <which> into your hand and the rest <where>."
           *
           * TWO printed sentences, one effect: the first names the window,
           * the second says where its cards go, and neither means anything
           * alone (CR 608.2c — later text modifies the meaning of earlier
           * text). Each is parsed as its own sentence ROLE and
           * `assembleSentences` folds them here, the way it folds "It can't be
           * regenerated." onto its destroy — so a window with no routing, or a
           * routing with no window in front of it, fails the line.
           */
          readonly kind: "look-distribute";
          /** CR 701.20a — "reveal" shows the window to every player. */
          readonly reveal: boolean;
          readonly count: AmountIR;
          readonly route: LibraryRouteIR;
      }
    | {
          /**
           * CR 701.20a — "Reveal the top card of your library and put that
           * card into your hand." One sentence, one card: nothing is left over
           * to route, so it is no `look-distribute`. `lifeLoss` is the
           * "You lose life equal to its mana value." sentence behind it, folded
           * on by `assembleSentences` because "its" reads the revealed card
           * (CR 608.2c) and means nothing alone.
           *
           * `route` widens the kind (the sentence-kind table only shrinks,
           * issue #6557) to "Reveal the top card of your library. If it's a
           * <type> card, put it <where>. Otherwise, put it <elsewhere>." —
           * CR 400.7: three printed sentences, one effect, folded by
           * `assembleSentences`. A window with no "Otherwise" (the card stays
           * on top) or a route with no window is refused.
           */
          readonly kind: "reveal-top-to-hand";
          readonly life?: "lose" | "gain";
      }
    | {
          /**
           * CR 701.20a / CR 400.7 — "Reveal cards from the top of your library
           * until you reveal a <card>. Put that card <where> and the rest
           * <elsewhere>." Two printed sentences, one effect: the first names
           * what ends the reveal, the second where the first match and all the
           * others go. Folded by `assembleSentences`; either half alone is
           * refused.
           */
          readonly kind: "reveal-until";
          readonly filter: EffectCardFilter;
          readonly match: UntilRouteDestination;
          readonly rest: UntilRouteDestination;
          /**
           * CR 406.3 + CR 608.2g + CR 118.9 — "Exile cards from the top of
           * your library until you exile a nonland card. You may cast that
           * card without paying its mana cost.": the same walk with both
           * routes exile, whose match is then offered during this resolution
           * with its cost waived. Either printed half alone is refused.
           */
          readonly offerMatchFree?: true;
          /** CR 118.9 / 701.9 — the same offer "by discarding a card rather
           *  than paying its mana cost": how many cards. */
          readonly offerMatchForDiscard?: number;
      }
    | {
          /**
           * CR 603.3d + CR 701.20a — "<Head player> chooses target player who
           * controls more creatures than they do and is their opponent. The
           * first player may reveal cards from the top of their library until
           * they reveal a creature card. If the first player does, that player
           * puts that card onto the battlefield and all other cards revealed
           * this way into their graveyard." Three printed sentences, one
           * effect, folded by `assembleSentences`: the head's player (an "each
           * player's upkeep" head) digs and routes, the announced player only
           * qualifies the trigger's target.
           */
          readonly kind: "first-player-may-reveal-until";
          readonly filter: EffectCardFilter;
          readonly match: UntilRouteDestination;
          readonly rest: UntilRouteDestination;
      }
    | {
          /**
           * CR 701.20a / CR 700.3 — a pile division of a revealed library
           * window: "Reveal the top N cards of your library. An opponent
           * separates those cards into two piles. Put one pile into your hand
           * and the other into your graveyard." The three printed sentences
           * (or the "separate them … An opponent chooses one of those piles"
           * variant) are one effect, folded by `assembleSentences`.
           */
          readonly kind: "divide-library-piles";
          readonly count: AmountIR;
          /** Who splits and who picks: an opponent splits and you pick
           *  ("separates"), or you split and an opponent picks ("chooses"). */
          readonly form: "separates" | "chooses";
      }
    | {
          /**
           * CR 701.23d (search) + CR 701.20a (reveal) — a searched pile another
           * player picks from: "Search your library for three cards and reveal
           * them. Target opponent chooses one. Put that card into your hand
           * and the rest into your graveyard. Then shuffle." The search is for
           * a bare QUANTITY, so the searcher must find that many (CR 701.23d); the
           * reveal is what lets the chooser see the pile at all. The four
           * printed sentences are one effect, folded by `assembleSentences`;
           * none is an effect alone.
           */
          readonly kind: "search-reveal-pile-pick";
          readonly count: number;
          /** "up to N" — the search may find fewer (CR 701.23b), so the count
           *  is a ceiling. Absent = a quantity search that must find N. */
          readonly upTo?: true;
          /** "with different names" — the found set is pairwise distinct
           *  (CR 701.23a, `choice.distinctBy`, issue #6475). */
          readonly distinctBy?: "name";
          /** Who picks from the revealed pile. */
          readonly chooser: PlayerRefIR;
          /** How many cards the chooser picks ("chooses one" / "two"). */
          readonly picks: number;
          /** Where the pick goes; the rest of the pile takes the other
           *  destination. */
          readonly pickTo: "hand" | "graveyard";
      }
    | {
          /**
           * CR 401.4 — "Look at the top N cards of <player>'s library, then
           * put them back in any order." One sentence: no card leaves the
           * top of the library, the looker only re-arranges it.
           *
           * `looker` is who looks and orders. "you" at the head of the
           * sentence; "that-player" for the reply sentence Tahngarth's Glare
           * prints ("That player looks at the top three cards of your
           * library, then puts them back in any order"), whose referent is
           * the player whose library the sentence before it looked at. That
           * is the one piece of anaphora this sentence reads, and lowering
           * resolves it against the walk rather than here, where the previous
           * sentence is out of sight.
           */
          readonly kind: "look-reorder";
          readonly count: AmountIR;
          readonly library: PlayerRefIR;
          readonly looker: "you" | "that-player";
      }
    | {
          /**
           * CR 702.26b — "Target artifact, creature, or land phases out": one
           * announced permanent phases out until its controller's next untap
           * step. A sweep or a pronoun is not read (nothing prints it yet).
           */
          readonly kind: "phase-out";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 101.4 + CR 701.21a — "Each player chooses from among the
           * permanents they control an artifact, a creature, an enchantment,
           * and a land, then sacrifices the rest": every player (APNAP order)
           * keeps one permanent per listed type — one permanent may answer
           * several of them — and every player then sacrifices the rest, only
           * after all the choices are made.
           */
          readonly kind: "keep-one-of-each-permanent-type";
          readonly types: readonly CardType[];
      }
    | {
          /**
           * CR 101.4 + CR 701.21a / CR 701.9a — "Each player chooses … one
           * <permanent|card> of each <category>" over a closed category axis
           * (the five basic land types, the five colours): every player (APNAP
           * order) keeps one member per category — one member may answer
           * several — and `rest` says what happens to the others, only after
           * all the choices are made. `return-chosen` is the other leg: the
           * picked lands go to their owners' hands and nothing else is swept.
           */
          readonly kind: "choose-one-per-category";
          readonly axis: "basic-land-type" | "color";
          readonly rest: "sacrifice" | "discard-nonland" | "return-chosen";
      }
    | {
          /**
           * CR 701.22a — "Scry N": the controller looks at the top N cards of
           * their library, puts any number on the bottom and the rest back on
           * top in any order. One sentence, one action.
           */
          readonly kind: "scry";
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 121.1 + CR 701.9a — "Draw N cards, then discard M cards": the
           * controller draws, then discards cards of their choice. One
           * sentence, two actions in printed order; the discard is a CHOICE
           * (never "at random", which is `discard-at-random`).
           */
          readonly kind: "loot";
          readonly draw: AmountIR;
          readonly discard: AmountIR;
      }
    | {
          /**
           * CR 701.24a + CR 121.1 — "Shuffle the cards from your hand into your
           * library, then draw that many cards.": the controller puts their
           * whole hand into their library, shuffles it, and draws as many cards
           * as the hand held. One sentence, two actions in printed order; "that
           * many" is the size of the hand BEFORE it moved, so lowering binds
           * that count when the hand moves rather than recounting afterwards.
           * Only the controller's own hand: the "each player" reading is a
           * different sentence with a different subject.
           */
          readonly kind: "shuffle-hand-redraw";
      }
    | {
          /**
           * CR 701.24a + CR 404.1 — "Shuffle your graveyard into your
           * library.": the controller puts their whole graveyard into their
           * library, then the library is shuffled. Only the controller's own
           * graveyard; a targeted or "each player" reading is a different
           * sentence.
           */
          readonly kind: "shuffle-own-graveyard-into-library";
      }
    | {
          /**
           * CR 701.23a (search) + CR 701.23b (stated quality) + CR 406.1 /
           * CR 404.1 (the denial routes) — "Search target player's library for
           * three cards and exile them [, then that player shuffles]": the
           * CONTROLLER looks through the library of a TARGET player and takes
           * cards out of it, so the opponent is denied them (exiled or milled).
           * The library owner is the announced target (`player`); the chooser
           * stays the controller.
           *
           * `count` is the printed number and `upTo` its "up to" form. A plain
           * count is mandatory: a search for plain "cards" states no quality
           * (CR 701.23b), so the controller must find as many as the library
           * holds. "up to N" is the optional range. The one quality read is
           * `flashback` ("with flashback", CR 702.34a), only behind "up to N";
           * any other quality fails rather than searching wider than the card
           * said.
           *
           * `shuffle` is the printed "then that player shuffles" — in the
           * sentence itself, or folded in from the sentence after it (the
           * `shuffle` Verb Frame's "Then that player shuffles.",
           * `verbFrames.ts`).
           */
          readonly kind: "search-target-library";
          readonly player: PlayerRefIR;
          readonly count: number;
          readonly upTo: boolean;
          readonly flashback: boolean;
          readonly route: "exile" | "graveyard";
          readonly shuffle: boolean;
      };

/** `true` iff the two kind unions are the same set — either direction missing is `never`. */
type KindsAgree<Union, Listed> = [Union] extends [Listed]
    ? [Listed] extends [Union]
        ? true
        : never
    : never;
export const EFFECT_SENTENCE_KINDS_MATCH_UNION: KindsAgree<
    Exclude<EffectSentenceIR["kind"], undefined>,
    (typeof EFFECT_SENTENCE_KINDS)[number]
> = true;
/**
 * Where a looked-at window goes (CR 401.4), as the routing sentence prints it.
 *
 * `all-of-subtype` — "Put all <Subtype> cards revealed this way into your hand
 * and the rest on the bottom of your library in any order": every matching
 * card, no choice. `take` — "Put <N> of them into your hand and the rest
 * <rest>": the controller picks N.
 */
export type LibraryRouteIR =
    | { readonly kind: "all-of-subtype"; readonly subtype: string }
    | {
          /**
           * CR 701.20a + CR 205.2a — "Put all land cards revealed this way
           * into your hand and the rest into your graveyard": every card of
           * one card type goes to the hand, with no choice; the rest go to
           * the graveyard.
           */
          readonly kind: "all-of-type";
          readonly type: CardType;
      }
    | {
          /**
           * CR 608.2d + CR 205.2a — "Choose creature or land. Reveal the top
           * four cards … Put all cards of the chosen type revealed this way
           * into your hand and the rest into your graveyard": the same route
           * over the type a "Choose …" sentence before the window named.
           * `types` and `prompt` are that sentence's, filled by
           * `assembleSentences`; empty = no choice in front of the window.
           */
          readonly kind: "all-of-chosen-type";
          readonly types: readonly CardType[];
          readonly prompt: string;
      }
    | {
          readonly kind: "take";
          readonly count: AmountIR;
          readonly rest: LibraryRestIR;
          /**
           * "… and the OTHER on the bottom | into your graveyard": the rest
           * is exactly one card, so the window must be one card wider than the
           * pick.
           */
          readonly other?: true;
      }
    | {
          /**
           * "You may reveal a creature card from among them and put it into
           * your hand. Put the rest on the bottom of your library in a random
           * order." — a pick the filter admits (`fromAmong.ts`),
           * then the rest, each its own sentence.
           */
          readonly kind: "pick-from-among";
          readonly pick: AmongPickSentenceIR;
          readonly rest: LibraryRestIR;
          /**
           * "Put a land card from among them onto the battlefield tapped and
           * the rest into your graveyard" — the pick has no "You may": a card
           * the filter admits MUST be taken (CR 609.3), and the sentence
           * routes the rest itself.
           */
          readonly mandatory?: true;
      }
    | {
          /**
           * CR 608.2c + CR 701.20a — "You may reveal a creature card … from
           * among them. You may put it onto the battlefield if it's your
           * turn. If you don't put it onto the battlefield, put it into your
           * hand. Put the rest …": the pick only reveals; where the card goes
           * is a second choice, open while its controller is the active
           * player (CR 102.1), the hand otherwise. Four printed sentences,
           * folded by `assembleSentences`.
           */
          readonly kind: "revealed-pick-offer";
          readonly pick: AmongPickIR;
          readonly rest: LibraryRestIR;
      }
    | {
          /**
           * CR 701.20e + CR 608.2c — "Put one of them into your hand, put one of
           * them on the bottom of your library, and exile one of them.": a
           * looked-at window of three split one card to each destination, in
           * the printed order. `play` is the "You may play the exiled card
           * this turn." sentence behind it, folded on by `assembleSentences`
           * (CR 305.1 — "play": a land is playable too); "the exiled card"
           * means nothing alone.
           */
          readonly kind: "split-hand-bottom-exile";
          readonly play?: ImpulseWindowIR;
      }
    | {
          /**
           * A categorized pick of the revealed window (`revealAndCategorize`),
           * then the rest — one keep per category of `axis` (see
           * `CategoryAxis`): CR 205.2a "For each card type, you may put a card
           * of that type from among the revealed cards into your hand. Put the
           * rest …", CR 105.5 "For each color pair, choose a card that's
           * exactly those colors from among them. Put the chosen cards into
           * your hand and the rest …".
           */
          readonly kind: "pick-per-category";
          readonly axis: CategoryAxis;
          readonly rest: LibraryRestIR;
      };

/** Where the cards a look-and-route does not keep go (CR 401.4). */
export type LibraryRestIR =
    | "bottom-any-order"
    | "bottom-random-order"
    | "graveyard";

/** Where a `reveal-until` sentence sends a card (the Op's own vocabulary). */
export type UntilRouteDestination =
    | "hand"
    | "battlefield"
    | "graveyard"
    | "exile";

/** CR 602.5 — a clause restricting WHEN the ability may be activated. */
export type RestrictionIR =
    /** CR 602.5d — "Activate only as a sorcery." */
    | { readonly kind: "sorcery-only" }
    /** CR 602.5b — "Activate only once each turn." */
    | { readonly kind: "once-per-turn" }
    /** CR 602.5b — "Activate no more than twice each turn." (a per-turn cap
     *  of `count` activations, `ActivatedAbility.maxActivationsPerTurn`). */
    | { readonly kind: "max-per-turn"; readonly count: number }
    /** CR 602.5 — "Activate only during your turn." */
    | { readonly kind: "your-turn-only" }
    /** CR 602.5 — "Activate only during your upkeep." */
    | { readonly kind: "phase"; readonly phase: Phase }
    /** CR 602.1 — "Any player may activate this ability." */
    | { readonly kind: "any-player" }
    /** CR 113.6/602.5b — "Activate only if this card is in your graveyard."
     *  (`ActivatedAbility.activateFromGraveyard`, Ashen Ghoul's shape.) */
    | { readonly kind: "activate-from-graveyard" }
    /** CR 602.1b (issue #3685) — "Activate only if there are N or more cards
     *  in your graveyard." (Threshold's spelled-out condition), lowered to a
     *  declarative `ActivatedAbility.activationCondition`. */
    | { readonly kind: "own-graveyard-at-least"; readonly count: number }
    /** CR 205.2a + CR 602.5 — "Activate only if there are N or more card types
     *  among cards in your graveyard." (Delirium's spelled-out condition),
     *  lowered to a tallying `ActivatedAbility.activationCondition`. */
    | {
          readonly kind: "own-graveyard-card-types-at-least";
          readonly count: number;
      }
    /** CR 602.5 + CR 109.5 (issue #5258) — "Activate only if you control five
     *  or more lands" / "… if an opponent controls four or more lands", lowered
     *  to a declarative `activationCondition` over the battlefield. */
    | {
          readonly kind: "controls-at-least";
          readonly player: "you" | "opponent";
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /** CR 602.5 + CR 109.5 (issue #5258) — "Activate only if an opponent
     *  controls more lands than you": the strict comparison of
     *  {@link ComparativeControlsIR}, at activation time. */
    | {
          readonly kind: "opponent-controls-more";
          readonly filter: PermanentFilter;
      }
    /** CR 602.5 + CR 119.3 — "Activate only if an opponent lost life this
     *  turn." */
    | { readonly kind: "opponent-lost-life" }
    /** CR 602.5 + CR 208.1 — "Activate only if this creature's power is N or
     *  greater.": the source's effective power (CR 613.4). */
    | { readonly kind: "source-power-at-least"; readonly count: number }
    /** CR 602.5 + CR 603.6a — "Activate only if a Bird, Frog, Otter, or Rat
     *  entered the battlefield under your control this turn.": how many
     *  permanents of that type line entered, whether or not they stayed. */
    | {
          readonly kind: "entered-under-your-control-at-least";
          readonly filter: PermanentFilter;
          readonly count: number;
      };

/** The two turn-scoped combat restrictions one announced creature can carry. */
export type CombatRestrictionIR = "cant-block" | "cant-be-blocked";

/** A sentence that modifies the sentence before it rather than acting itself. */
export type ModifierIR =
    | {
          readonly kind: "cant-be-regenerated";
          /** "They can't be regenerated." — the plural pronoun of a SWEEP. */
          readonly plural?: true;
          /** "A creature destroyed this way can't be regenerated." — the noun
           *  names the destroyed object, so the fold requires the destroy it
           *  modifies to be a targeted creature. */
          readonly noun?: "Creature";
      }
    /**
     * CR 701.6a + CR 113.7a — "If a permanent's ability is countered this way,
     * destroy that permanent.": the rider of a counter that can name an
     * ability, folded onto the `counter` in front of it by `assembleSentences`.
     */
    | { readonly kind: "destroy-countered-source" }
    /**
     * CR 701.6a + CR 113.7a + CR 613.1f + CR 611.2b — "If an ability of an
     * artifact, creature, or planeswalker is countered this way, that
     * permanent loses all abilities for as long as this creature remains on
     * the battlefield.": folded onto the `counter` in front of it.
     */
    | { readonly kind: "lose-abilities-countered-source" }
    /** CR 701.12a — "If you don't or can't make an exchange, sacrifice
     *  <this object>." (the sacrifice is CR 701.21a), folded onto the
     *  exchange in front of it. */
    | { readonly kind: "exchange-fallback-sacrifice" }
    /** CR 608.2b — "This ability still resolves if its target becomes
     *  illegal.", folded onto the exchange in front of it. */
    | { readonly kind: "resolves-if-target-illegal" }
    /** CR 205.1b — "They're still lands.": the animated set keeps its types. */
    | {
          readonly kind: "still-types";
          readonly types: readonly CardType[];
          /** "It's still a land." — the SOURCE's own animation, not a sweep. */
          readonly singular?: true;
      }
    /**
     * CR 701.24a + CR 121.1 — "That player shuffles, then draws a card for
     * each card exiled from their hand this way.": the tail of a three-zone
     * search for cards with a name, folded by `assembleSentences` onto that
     * search (only the HAND finds are counted).
     */
    | { readonly kind: "shuffle-draw-per-hand-exile" };

export type SentenceIR =
    | {
          readonly role: "effect";
          readonly effect: EffectSentenceIR;
          /**
           * The sentence AS PRINTED, set by `sentenceRule`: a sentence after
           * "When you do, …" joins the reflexive ability's text with it
           * (CR 603.12). Absent on a sentence another reader built.
           */
          readonly text?: string;
      }
    /**
     * CR 601.2c — "Choose two target creatures controlled by the same
     * player.": the head of a `chooseOneOfPair` frame, folded with the fate
     * after it by `assembleSentences`; either alone is refused.
     */
    | { readonly role: "same-controller-pair" }
    /**
     * The fate of the pair the head announced. `awaitsReturnOther`: the
     * sacrifice reads "one of them" and the NEXT sentence ("Return the other
     * to its owner's hand.") names the other one's fate.
     */
    | {
          readonly role: "pair-fate";
          readonly fate: PairFateIR;
          readonly awaitsReturnOther?: true;
      }
    /**
     * CR 608.2c — "If a creature card was exiled this way, <effect>" / "If it
     * was a creature card, <effect>" / "For each creature card exiled this way,
     * <effect>": reads the exile of the sentence before it, and is folded with
     * it (the `exiledCreatureCards` frame).
     */
    | {
          readonly role: "exiled-creature-card-gate";
          readonly each: boolean;
          readonly gate: ExiledCardGateIR;
      }
    /** CR 400.3 — "Return the other to its owner's hand.", the unpicked one. */
    | { readonly role: "pair-return-other" }
    /**
     * CR 608.2c — "If you control a Raccoon, you may discard a card." whose
     * body is the first half of a fold the NEXT sentence closes ("If you do,
     * draw a card."): the gate covers the fold, so `assembleSentences` folds
     * the body with its "If you do" first and gates the one effect they make
     * (`gatedBody`, `verbFrames.ts`).
     */
    | {
          readonly role: "leading-gate";
          readonly condition: GateConditionIR;
          readonly body: SentenceIR;
      }
    /** CR 608.2c — the per-controller tail of a removal (`actedOnControllers.ts`). */
    | ActedOnControllersSearchIR
    | ThosePlayersChainIR
    /** CR 701.23a — a library search printed over two sentences
     *  (`librarySearchPair.ts`). */
    | LoneLibrarySearchIR
    | FindChainIR
    | {
          readonly role: "restriction";
          readonly restrictions: readonly RestrictionIR[];
      }
    | { readonly role: "modifier"; readonly modifier: ModifierIR }
    /**
     * CR 105.1 — "Choose a color.": a marker establishing the pick a LATER
     * sentence of the same ability reads as "the chosen color"
     * (`choose-color-grant-protection`). Diverted from `effects` by
     * `assembleSentences`, mirroring the `library-look` window — it carries
     * no effect of its own and is never lowered.
     */
    | { readonly role: "choose-color" }
    /** CR 122.1h — "If you cast a spell this way, that creature enters with a
     *  finality counter on it": folded into the permission before it. */
    | { readonly role: "cast-this-way-finality" }
    /** CR 111.3 — 'They have "…"' right after a token creation: the quoted
     *  abilities belong to the tokens it created. */
    | {
          readonly role: "token-abilities";
          readonly plural: boolean;
          readonly quotes: TokenQuotesIR;
          /** The printed sentence, kept for a delayed trigger's text. */
          readonly text: string;
      }
    /**
     * CR 101.4 — "Each player chooses a land they control of each basic land
     * type.": the pick whose fate the NEXT sentence ("Return those lands to
     * their owners' hands.") names. Folded with it into one
     * `choose-one-per-category` by `assembleSentences`; either alone is refused.
     */
    | { readonly role: "choose-per-basic-land-type" }
    | { readonly role: "return-chosen-lands" }
    /**
     * CR 107.3f (issue #4529) — the two sentences of a variable payment:
     * "You may pay {X}." then "If you do, <effect>." Folded into one
     * `pay-variable-then` effect by `assembleSentences`; the first alone
     * pays for nothing and the second alone names no payment, so either one
     * without the other is refused.
     */
    | { readonly role: "pay-variable-mana"; readonly text: string }
    /** CR 118.12 — the first sentence of a fixed payment ("You may pay
     *  {R}", "You may pay {E}{E}"); the `if-you-do` or `when-you-do` after it
     *  is the second. Folded into a `pay-mana-then` by `assembleSentences`. */
    | {
          readonly role: "pay-fixed";
          readonly text: string;
          readonly cost: MayPayCost;
          /** The legs `optionalPayment.ts` read, when the action is not a
           *  bare mana or energy payment; `cost` is the first one's. */
          readonly legs?: readonly [PaymentLegIR, PaymentLegIR?];
      }
    /**
     * CR 118.12 — "You may <action>." at a site that reads no optional
     * sentence of its own (a spell, an activated ability): `effect` is the
     * same `optional` wrapper a trigger's reads. Only an "If you do" or a
     * "When you do" right after it makes it an effect
     * (`assembleSentences`); alone it is refused.
     */
    | {
          readonly role: "optional-action";
          readonly effect: Extract<EffectSentenceIR, { kind: "optional" }>;
      }
    | {
          readonly role: "if-you-do";
          readonly text: string;
          readonly effect: EffectSentenceIR;
      }
    /**
     * CR 118.12 — "Otherwise, <effect>.": the branch behind an "If you do"
     * on the controller's own action, taken when that action was not done.
     * Folded into the chain's `thenOtherwise` by `assembleSentences`.
     */
    | {
          readonly role: "otherwise";
          readonly text: string;
          readonly effect: EffectSentenceIR;
      }
    /**
     * CR 118.12 — "If you don't, you lose the game.": the consequence of a
     * declined `pay` frame, folded into that chain's `otherwise` by
     * `assembleSentences`. Only the `loseGame` frame is read behind it.
     */
    | {
          readonly role: "if-you-dont";
          readonly text: string;
          readonly effect: FrameChainIR;
      }
    /**
     * CR 101.3 + CR 609.3 — "For each opponent who can't, you draw a card.",
     * "Each opponent who can't discards a card.": the consequence for the
     * opponent who could not carry out the instruction before it
     * (`conditionalSentence.ts`). Folded onto that instruction by
     * `assembleSentences`; alone it names nothing they failed to do.
     */
    | {
          readonly role: "who-cant";
          readonly text: string;
          readonly effect: EffectSentenceIR;
      }
    /**
     * CR 701.21a — "Then that permanent's controller may sacrifice a land of
     * their choice.", the first half of an `optional` sacrifice by that player; the
     * `if-the-player-does` after it is the second.
     */
    | {
          readonly role: "optional-sacrifice-cost";
          readonly text: string;
          readonly player: PlayerRefIR;
          readonly effect: FrameChainIR;
      }
    /** CR 118.12 — "If the player does, <effect>.": the payoff behind an
     *  `optional-sacrifice-cost`. */
    | {
          readonly role: "if-the-player-does";
          readonly text: string;
          readonly effect: FrameChainIR;
      }
    /** CR 603.12 — "When you do, <effect>.": the reflexive ability the
     *  member before it (an optional action or the controller's own
     *  sacrifice) triggers. Folded by `assembleSentences` like `if-you-do`. */
    | {
          readonly role: "when-you-do";
          readonly text: string;
          readonly effect: EffectSentenceIR;
          /** CR 603.4 — the reflexive ability's intervening "if" on the
           *  source's counter tally. */
          readonly intervening?: SelfCounterThresholdIR;
          /** CR 603.12 — set by "When you discard a card this way": only a
           *  discard triggers it, and only of that class of card. */
          readonly thisWay?: ReflexiveThisWayIR;
      }
    /**
     * CR 702.34a (issue #4756) — the two sentences of a granted Flashback:
     * "<subject> gains flashback until end of turn." then "The flashback cost
     * is equal to its mana cost." Folded into one `grant-flashback` effect by
     * `assembleSentences`, mirroring the `library-look` window: the grant
     * waits for the sentence that prices it, and either one alone is refused.
     */
    | { readonly role: "flashback-grant"; readonly subject: SubjectIR }
    /**
     * CR 601.2 + CR 400.7 — "Choose target <card> in your graveyard.": the
     * announced card the next sentence ("You may cast that card this turn.",
     * `cast-chosen-card`) grants a cast of. The pair folds into one
     * `grantCastFromGraveyard` frame.
     */
    | { readonly role: "choose-graveyard-card"; readonly subject: SubjectIR }
    | { readonly role: "cast-chosen-card" }
    /**
     * CR 608.2d — "Choose <a permanent> you control.": ONE untargeted
     * permanent of the controller's, picked as the effect applies, that the
     * next sentence ("Create a token that's a copy of it.",
     * `copy-chosen-permanent`, CR 707.2) copies. The pair folds into one
     * `copyTokenOfChosen` frame; either alone is refused.
     */
    | {
          readonly role: "choose-own-permanent";
          readonly filter: EffectCardFilter;
          readonly prompt: string;
      }
    | { readonly role: "copy-chosen-permanent" }
    /**
     * CR 608.2d + CR 205.2a — "Choose artifact or enchantment.": a pick among
     * the printed card types, made as the effect applies, that the next
     * sentence ("Destroy all permanents of the chosen type.",
     * `destroy-chosen-card-type`) sweeps. The pair folds into one
     * `destroyAllOfChosenCardType` frame; either alone is refused. `prompt` is
     * the printed choose sentence.
     */
    | {
          readonly role: "choose-card-type";
          readonly types: readonly CardType[];
          readonly prompt: string;
      }
    | { readonly role: "destroy-chosen-card-type" }
    /**
     * CR 701.21a + CR 608.2b (issue #7206) — "Choose target <type> a player
     * controls and target <type> card in that player's graveyard.": the two
     * announced targets the next sentence ("If both targets are still legal
     * as this ability resolves, that player simultaneously sacrifices the
     * <type> and returns the <type> card to the battlefield.",
     * `swap-if-both-legal`) acts on. The pair folds into one
     * `sacrificeAndReturn` frame; either alone is refused.
     */
    | {
          readonly role: "choose-swap-targets";
          readonly noun: string;
          readonly sacrificed: SubjectIR;
          readonly returned: SubjectIR;
      }
    | { readonly role: "swap-if-both-legal"; readonly noun: string }
    /**
     * CR 115.1 + CR 603.7a + CR 700.4 — "Choose up to one other target
     * creature.": one announced creature and nothing done to it yet; the next
     * sentence ("When it dies this turn, return that card to the battlefield
     * under its owner's control with a +1/+1 counter on it at the beginning
     * of the next end step.", `dies-return-next-end-step`) watches it. The
     * pair folds into an `announceTargets` + `returnWhenDiesAtNextEndStep`
     * chain; either alone is refused.
     */
    | {
          readonly role: "choose-watched-creature";
          readonly target: Extract<SubjectIR, { kind: "target" }>;
      }
    | { readonly role: "dies-return-next-end-step" }
    /**
     * CR 603.7a + CR 603.7b — "Whenever that creature deals combat damage this
     * turn, you may exile it.": a watch on the ONE creature the sentence
     * before it targeted. The next sentence ("If you do, return it to the
     * battlefield under its owner's control.") ends the delayed ability's
     * text; the two fold into a `blinkOnCombatDamageThisTurn` frame, and
     * either alone is refused.
     */
    | { readonly role: "combat-damage-watch-exile" }
    /**
     * CR 115.1 + CR 601.2c — "Choose target creature you control and target
     * creature you don't control.": two announced targets and nothing done
     * to them yet. The sentences after it name them by descriptor
     * (`announced-by-descriptor`), and the last of them is the fight they
     * were chosen for ("Then those creatures fight each other.",
     * `pair-fight`, CR 701.14a); either alone is refused.
     */
    | {
          readonly role: "choose-target-pair";
          readonly first: Extract<SubjectIR, { kind: "target" }>;
          readonly second: Extract<SubjectIR, { kind: "target" }>;
      }
    | { readonly role: "pair-fight" }
    /**
     * CR 115.1d + CR 608.2c — "Choose target opponent.": a trigger announcing
     * a player and doing nothing to it yet. The two sentences after it name
     * that player by pronoun and branch on a fact about them — "If they lost
     * life this turn, <A>." (`chosen-player-if`) then "Otherwise, <B>."
     * (`chosen-player-otherwise`) — folded by `assembleSentences` into ONE
     * `gate` frame with an `otherwise`; any of the three alone is refused.
     */
    | { readonly role: "choose-target-player"; readonly player: PlayerRefIR }
    | {
          readonly role: "chosen-player-if";
          /** CR 119.3 — the closed table of facts about the chosen player
           *  (`CHOSEN_PLAYER_CONDITIONS`). */
          readonly condition: "lost-life-this-turn";
          readonly effect: EffectSentenceIR;
      }
    | {
          readonly role: "chosen-player-otherwise";
          readonly effect: EffectSentenceIR;
      }
    | { readonly role: "flashback-cost" }
    /**
     * CR 615.12 + CR 614.9 — "If {self} would deal damage to a creature, that
     * damage can't be prevented or dealt instead to another permanent or
     * player.": the rider of the damage sentence before it, folded onto that
     * `deal-damage` as `creatureDamageLock` by `assembleSentences`. Alone it
     * names no damage, so it is refused.
     */
    | { readonly role: "creature-damage-lock" }
    /**
     * CR 120.4a — "Excess damage is dealt to that creature's controller
     * instead.", alone or behind "If the creature you control has trample,":
     * the rider of the damage sentence before it, folded onto that
     * `deal-damage` by `assembleSentences`. Alone it names no damage.
     */
    | {
          readonly role: "excess-to-controller";
          readonly when: "always" | "dealer-tramples";
      }
    /**
     * CR 107.1c / CR 705.2 — the three sentences of a coin-flip series
     * (`coinFlipSeries.ts`): each names an antecedent only the next one
     * reads, so none is an effect alone. Folded into one `coin-flip-series`
     * effect by `assembleSentences`.
     */
    | { readonly role: "choose-number" }
    /**
     * A sentence of a life bidding (`lifeBidding.ts`, the `bidLife` Op): the
     * run names "the bidding" and "the high bid" only for the next sentence,
     * so no step is an effect alone. Folded into one `bidLife` frame by
     * `foldLifeBidding` before assembly.
     */
    | {
          readonly role: "life-bidding";
          readonly step: LifeBiddingStep;
          readonly openingBid?: number;
      }
    | { readonly role: "coin-flip-series" }
    | { readonly role: "coin-flip" }
    | { readonly role: "coin-flip-until-loss" }
    | {
          readonly role: "coin-flip-outcome";
          readonly outcome: "win" | "loss";
          readonly text: string;
          readonly effect: EffectSentenceIR;
      }
    | {
          readonly role: "coin-flip-won-payoff";
          readonly counters: Extract<EffectSentenceIR, { kind: "counters" }>;
      }
    | {
          readonly role: "coin-flip-payoff";
          readonly draw: Extract<EffectSentenceIR, { kind: "draw" }>;
          readonly perFlip: number;
      }
    /**
     * CR 608.2c — "Create <token>, then <effect>": two effects in printed
     * order, flattened by `assembleSentences` into the same list the two
     * full-stop sentences would give (`thenChain.ts`).
     */
    | {
          readonly role: "then-chain";
          readonly effects: readonly EffectSentenceIR[];
          /** CR 608.2c — ", then [you may] reveal the top card of your
           *  library": the chain ends on a window the next sentence reads. */
          readonly topCard?: TopCardWindowIR;
      }
    /** The window half of a `dig-named-to-hand` (see there). */
    | { readonly role: "named-dig"; readonly count: AmountIR }
    /** The routing half of a `dig-named-to-hand`: "Exile the rest." */
    | { readonly role: "exile-rest" }
    /** The window half of a `look-distribute` (see there). */
    | {
          readonly role: "library-look";
          readonly reveal: boolean;
          readonly count: AmountIR;
      }
    /** CR 401.4 — the routing half of a `look-distribute` (see there). */
    | { readonly role: "library-route"; readonly route: LibraryRouteIR }
    /**
     * CR 608.2c — a pick "from among them" (`fromAmong.ts`): the middle of a
     * three-sentence look-and-route, or the tail of a mill. Folded onto its
     * antecedent by `assembleSentences`; alone it points at nothing.
     */
    | { readonly role: "among-pick"; readonly pick: AmongPickSentenceIR }
    /** CR 701.20a — "You may reveal a creature card … from among them", the
     *  pick of a `revealed-pick-offer` (see `LibraryRouteIR`). */
    | { readonly role: "among-reveal"; readonly pick: AmongPickIR }
    /** Its offer: "You may put it onto the battlefield if it's your turn". */
    | { readonly role: "revealed-pick-offer" }
    /** Its fallback: "If you don't put it onto the battlefield, put it into
     *  your hand". */
    | { readonly role: "revealed-pick-unless-put" }
    /** CR 608.2c — "Put a creature card from among them onto the
     *  battlefield" (`fromAmong.ts`): folded onto a mill, like `among-pick`. */
    | { readonly role: "among-battlefield"; readonly pick: AmongPickIR }
    /**
     * CR 601.2 + CR 305.1 — "You may play that card this turn.": the tail of a
     * one-card exile of a library's top (`impulsePlay.ts`). Folded onto its
     * antecedent by `assembleSentences`; alone it points at nothing.
     */
    | { readonly role: "impulse-play"; readonly play: ImpulsePlayIR }
    /**
     * CR 603.7a + CR 603.7c — "At the beginning of the next end step, if any
     * of those cards remain exiled, …" (`remainExiled.ts`): the delayed
     * trigger behind an impulse grant of several cards. Folded onto that
     * grant by `assembleSentences`; alone "those cards" names nothing.
     */
    | { readonly role: "remain-exiled"; readonly remain: RemainExiledIR }
    /** CR 608.2d — "Choose one of them." (`impulsePlay.ts`): folded onto the
     *  exile of several cards of a library's top before it. */
    | { readonly role: "choose-one-exiled" }
    /**
     * CR 608.2g — "You may cast the exiled card without paying its mana cost
     * …" (`exiledCardOffer.ts`), `gate` set by `kickedSentenceRule` when a
     * spell-site cost condition opens it. Folded onto the chain that exiled
     * the card by `assembleSentences`; alone it points at nothing.
     */
    | {
          readonly role: "exiled-card-offer";
          readonly offer: ExiledCardOfferIR;
          readonly gate?: KickedRefIR;
      }
    /** CR 400.7 — "Put the exiled card into your hand if it wasn't cast this
     *  way.": folded onto the offer before it. */
    | { readonly role: "exiled-card-to-hand" }
    /**
     * CR 614.1 + CR 400.7 — "If that spell would be put into your graveyard,
     * exile it instead.": the replacement behind a graveyard cast grant.
     * Folded onto the `grantCastFromGraveyard` or `castDuringResolution`
     * frame before it by `assembleSentences`; alone "that spell" names
     * nothing.
     */
    | { readonly role: "cast-exile-rider" }
    /**
     * CR 701.25a + CR 400.7j — "If you put a card with mana value less than or
     * equal to <amount> into your graveyard this way, put that card into your
     * hand.": folded onto the surveil 1 before it by `assembleSentences`;
     * after anything else "this way" names no surveil.
     */
    | { readonly role: "surveiled-card-to-hand"; readonly atMost: AmountIR }
    /** CR 401.4 — "Put the rest <where>.", the last of the three. */
    | { readonly role: "library-rest"; readonly rest: LibraryRestIR }
    /** The per-category pick of a revealed window (see `LibraryRouteIR`
     *  `pick-per-category`). */
    | { readonly role: "category-pick"; readonly axis: CategoryAxis }
    /** CR 401.4 — "Put the chosen cards into your hand and the rest <where>.":
     *  the route of a pick that only chose (the `color-pair` axis). */
    | { readonly role: "chosen-route"; readonly rest: LibraryRestIR }
    /** CR 701.20 — the opening of a `topCard` run (`topCardSentence.ts`). */
    | { readonly role: "top-card-window"; readonly window: TopCardWindowIR }
    /** One sentence behind it. */
    | { readonly role: "top-card-step"; readonly step: TopCardStepIR }
    /** CR 406.3 — the walk half of an offered `reveal-until` (see there). */
    | { readonly role: "exile-until"; readonly filter: EffectCardFilter }
    /** CR 608.2g — the offer half of an offered `reveal-until` (see there). */
    | { readonly role: "exile-until-offer"; readonly payment: OfferPayment }
    /** CR 701.20a — the window half of a `reveal-until` (see there). */
    | { readonly role: "reveal-until"; readonly filter: EffectCardFilter }
    /** The routing half of a `reveal-until` (see there). */
    | {
          readonly role: "reveal-until-route";
          readonly match: UntilRouteDestination;
          readonly rest: UntilRouteDestination;
      }
    /**
     * CR 603.3d — the three sentences of `first-player-may-reveal-until` (see
     * there): the head player's choice of an opposing player who controls
     * more creatures, the optional reveal-until window, and its routing.
     */
    | { readonly role: "chooses-player-with-more-creatures" }
    | {
          readonly role: "first-player-may-reveal-until";
          readonly filter: EffectCardFilter;
      }
    | {
          readonly role: "first-player-reveal-route";
          readonly match: UntilRouteDestination;
          readonly rest: UntilRouteDestination;
      }
    /**
     * CR 700.3 — the pile-division sentences of `divide-library-piles`.
     * `pile-split` follows a revealed window ("An opponent separates those
     * cards into two piles"); `pile-split-window` is the window and the split
     * in one sentence ("Reveal the top N cards of your library and separate
     * them into two piles"), which `pile-opponent-picks` ("An opponent
     * chooses one of those piles") must follow; `pile-route` ends the run.
     */
    | { readonly role: "pile-split" }
    | { readonly role: "pile-split-window"; readonly count: AmountIR }
    | { readonly role: "pile-opponent-picks" }
    | { readonly role: "pile-route"; readonly pronoun: "one" | "that" }
    /**
     * CR 701.23d + CR 701.20a — the sentences of a `search-reveal-pile-pick`
     * (see there): the searched and revealed pile (`search-reveal-pile`), the
     * other player's pick from it (`search-pile-pick`), where the pick and
     * the rest go (the `reveal-until-route` words "Put that card into your
     * hand and the rest into your graveyard", read here against the pile),
     * and the closing shuffle (`search-pile-shuffle`). Each names an
     * antecedent only the next reads.
     */
    | {
          readonly role: "search-reveal-pile";
          readonly count: number;
          readonly upTo?: true;
          readonly distinctBy?: "name";
      }
    | {
          readonly role: "search-pile-pick";
          readonly chooser: PlayerRefIR;
          readonly picks: number;
      }
    /** "Put the chosen cards into your graveyard and the rest into your hand"
     *  — the pick to the graveyard, the rest to hand (Gifts Ungiven). */
    | { readonly role: "search-pile-route-chosen" }
    | { readonly role: "search-pile-shuffle" }
    /**
     * CR 608.2c — "If <condition>, <instruction> instead": the replacement of
     * the effect in front of it, folded onto it by `assembleSentences`. At
     * least one reading of the instruction is there: `effect`, a whole effect
     * of its own, and `elided`, its words when they may restate only a
     * magnitude of that effect, whose referents they reuse ("that creature",
     * an elided damage recipient, "them").
     */
    | {
          readonly role: "instead";
          readonly condition: GateConditionIR;
          readonly effect?: EffectSentenceIR;
          readonly elided?: string;
      }
    /**
     * CR 702.33e — "If it was kicked, <effect> instead": the replacement half of
     * a `replace-if-kicked`, folded onto the effect in front of it by
     * `assembleSentences`. `replacement` is already a parsed sentence — the
     * clause is a full effect in its own right, not a magnitude change.
     */
    | {
          readonly role: "kicked-instead";
          readonly kicked: KickedRefIR;
          readonly replacement: EffectSentenceIR;
      }
    /**
     * CR 702.174k — "If the gift was promised, instead <effect>": the
     * replacement half of a `replace-if-kicked` under the gift reference,
     * folded onto the one effect in front of it.
     */
    | {
          readonly role: "promised-instead";
          readonly replacement: EffectSentenceIR;
      }
    /**
     * CR 702.33e + CR 202.3 — "If this spell was kicked, destroy that artifact
     * if its mana value is 5 or less instead": the replacement half of a
     * `replace-if-kicked` over a bounded destroy. It re-names the base's own
     * target ("that <type>") and changes only the bound, so it is folded onto
     * the destroy in front of it (`foldKickedBoundInstead`) rather than parsed
     * to a sentence of its own.
     */
    | {
          readonly role: "kicked-bound-instead";
          readonly kicked: KickedRefIR;
          readonly noun: string;
          readonly manaValueAtMost: number;
      }
    /**
     * CR 702.33e + CR 601.2d — "If this spell was kicked, prevent the next 6
     * damage this way instead": the replacement half of a `replace-if-kicked`
     * over a divided prevention shield. "This way" re-names the base's own
     * recipients and division, so only the budget changes; folded onto the
     * shield in front of it (`foldKickedBudgetInstead`).
     */
    | {
          readonly role: "kicked-budget-instead";
          readonly kicked: KickedRefIR;
          readonly amount: number;
      }
    /**
     * CR 608.2c — "Add {B}{B}{B}{B}{B} instead if there are seven or more cards
     * in your graveyard": the replacement half of an `add-mana-instead-if`,
     * folded onto the `add-mana` in front of it by `assembleSentences`.
     */
    | {
          readonly role: "add-mana-instead-if";
          readonly mana: EffectManaPool;
          readonly condition: CardCountConditionIR;
      }
    /**
     * CR 500.5 + CR 514.2 — "Until end of turn, you don't lose this mana as
     * steps and phases end": the lifetime of the mana the `add-mana` in front
     * of it produced, folded onto that sentence by `assembleSentences`.
     */
    | {
          readonly role: "mana-lifetime";
          readonly persistsUntil: ManaPersistence;
      }
    /**
     * CR 701.20a — the sentences of a `reveal-hand-pick` (see there):
     * "<player> reveals their hand" (`hand-reveal`), "You choose <a card> from
     * it[ and exile that card]" (`hand-pick`), the trigger's one-sentence
     * "<player> reveals their hand and you choose <a card> from it"
     * (`hand-reveal-pick`), and the routing "That player discards that card" /
     * "Exile that card" (`hand-pick-route`). Each names an antecedent only the
     * next one reads.
     */
    | { readonly role: "hand-reveal"; readonly player: PlayerRefIR }
    | {
          readonly role: "hand-reveal-pick";
          readonly player: PlayerRefIR;
          readonly pick: HandPickIR;
      }
    | {
          readonly role: "hand-pick";
          readonly pick: HandPickIR;
          /** "… and exile that card": the route is printed in the pick. */
          readonly exile: boolean;
          /** CR 608.2c — "You may choose": the pick may take nothing. */
          readonly optional: boolean;
      }
    | { readonly role: "hand-pick-route"; readonly route: HandPickRoute }
    /** "For as long as that card remains exiled, its owner may play it." —
     *  the first half of a `reveal-hand-pick`'s `ownerMayPlay`. */
    | { readonly role: "hand-pick-owner-play" }
    /** "A spell cast this way costs {N} more to cast." — the second half. */
    | { readonly role: "hand-pick-play-tax"; readonly costIncrease: number }
    /**
     * CR 608.2c — "You may exile a card from your hand.", the first half of
     * an `optional-hand-cost-then`; the `if-you-do` after it is the second.
     */
    | {
          readonly role: "optional-hand-cost";
          readonly text: string;
          readonly action: "exile" | "discard";
          readonly cards?: HandCostCardsIR;
          /** CR 608.2c — "<effect>, then you may discard a card.": what the
           *  same sentence does first. */
          readonly before?: EffectSentenceIR;
      }
    /**
     * CR 121.1 + CR 603.5 — "You may draw N additional cards.", the first
     * sentence of a `draw-then-ranged-topdeck`; the `choose-drawn-this-turn`
     * and `pay-life-or-topdeck` after it are the other two.
     */
    | {
          readonly role: "optional-draw-additional";
          readonly text: string;
          readonly count: number;
      }
    /** "If you do, choose N cards in your hand drawn this turn." */
    | { readonly role: "choose-drawn-this-turn"; readonly max: number }
    /** "For each of those cards, pay L life or put the card on top of your library." */
    | { readonly role: "pay-life-or-topdeck"; readonly costPerKept: number };

/** Where a `reveal-hand-pick`'s chosen card goes. */
export type HandPickRoute =
    | "discard"
    | "exile"
    | "discard-then-draw"
    | "exile-then-draw";

/** The card a `reveal-hand-pick` lets the controller choose. */
export interface HandPickIR {
    readonly filter: EffectCardFilter;
    readonly phrase: string;
}

/**
 * A parsed sentence LIST assembled into what an ability site actually carries.
 *
 * The third consumer is what made this shared: the activated slot, the
 * triggered slot and the spell slot all read the same `". "`-separated sentence
 * list, and all three have to fold the CR 701.19c "It can't be regenerated."
 * MODIFIER onto the destroy in front of it. Two copies had already drifted
 * apart only in their prose; a third would have made the fold a convention
 * rather than a rule.
 *
 * What still differs is the one thing that genuinely does: a CR 602.5
 * activation restriction is a sentence only an ACTIVATED ability can carry —
 * there is no activation to restrict on a trigger or on a spell. So the caller
 * either accepts restrictions (and inherits the ordering rule: a restriction
 * applies to the whole ability and is printed last, so an effect that follows
 * one is a sequence we have misread) or names the reason it refuses them.
 */
export type AssembledSentences =
    | {
          readonly ok: true;
          readonly effects: EffectSentenceIR[];
          readonly restrictions: RestrictionIR[];
      }
    | { readonly ok: false; readonly reason: string };

/**
 * The attribution sub-grammar of a line whose every sentence PARSED and whose
 * sentence list was then refused as a whole (issue #3822) — a restriction on a
 * spell, an effect after a restriction. The slot got further than any sentence
 * inside it could, so the trace outranks all of them: one step of progress per
 * sentence read, plus the list itself.
 */
export const SENTENCE_ASSEMBLY = "sentence assembly";

export function assemblyTrace(span: string, sentences: number): FailureTrace {
    return { path: [SENTENCE_ASSEMBLY], span, progress: sentences + 1 };
}

/**
 * CR 608.2c — close each `leading-gate` sentence over the fold its body opens:
 * the body and the "If you do" sentences right after it are assembled on
 * their own, and the ONE effect they make goes behind the gate's `gate`
 * frame. A body that assembles to anything but one effect is refused — the
 * gate would have to say which of them it covers.
 */
function foldLeadingGates(
    sentences: readonly SentenceIR[],
    opts: Parameters<typeof assembleSentences>[1]
): SentenceIR[] | string {
    const out: SentenceIR[] = [];
    for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i]!;
        if (sentence.role !== "leading-gate") {
            out.push(sentence);
            continue;
        }
        const covered: SentenceIR[] = [sentence.body];
        while (sentences[i + 1]?.role === "if-you-do")
            covered.push(sentences[++i]!);
        const inner = assembleSentences(covered, opts);
        if (!inner.ok) return inner.reason;
        if (inner.restrictions.length > 0 || inner.effects.length !== 1)
            return "a leading condition gates exactly one effect";
        out.push({
            role: "effect",
            effect: {
                frames: [
                    {
                        frame: "gate",
                        condition: sentence.condition,
                        effect: inner.effects[0]!,
                    },
                ],
            },
        });
    }
    return out;
}

/** CR 118.12 — the chain's last frame is the controller's own, unridered sacrifice. */
function endsInOwnSacrifice(chain: FrameChainIR): boolean {
    const last = chain.frames[chain.frames.length - 1];
    return (
        last?.frame === "sacrifice" &&
        last.player.kind === "you" &&
        last.unless === undefined
    );
}

/** CR 118.12 + CR 122.1 — the chain's last frame removes a counter, of a named
 *  kind or of any. */
function endsInCounterRemoval(chain: FrameChainIR): boolean {
    const last = chain.frames[chain.frames.length - 1]?.frame;
    return last === "removeCounters" || last === "removeAnyCounter";
}

/** The lone `gate` frame a chain is, or null. */
function gateOf(
    chain: EffectSentenceIR | undefined
): Extract<FrameChainIR["frames"][number], { frame: "gate" }> | null {
    if (chain === undefined || chain.kind !== undefined) return null;
    const [frame] = chain.frames;
    return chain.continuation === undefined &&
        chain.frames.length === 1 &&
        frame?.frame === "gate"
        ? frame
        : null;
}

/** CR 400.3 — the chain ends in the return of a permanent the controller
 *  picks among their own to its owner's hand. */
function endsInOwnReturn(chain: FrameChainIR): boolean {
    const last = chain.frames[chain.frames.length - 1];
    return (
        last?.frame === "moveZone" &&
        last.object.kind === "own-permanent" &&
        last.to.zone === "hand"
    );
}

/** The `Otherwise` Composition Rule's label (a fixture's `rule`). */
export const OTHERWISE_SENTENCE = "otherwise sentence";

const OTHERWISE = /^Otherwise, (.+)$/;

/**
 * CR 118.12 — "Otherwise, you may return this creature to its owner's
 * hand.": the sentence behind "If you do" taken when the action was not
 * done. The body is read by `inner` like any sentence of the site (an option
 * included); `assembleSentences` folds it onto the "If you do" before it and
 * refuses it anywhere else. A span `inner` already reads whole is left to it.
 */
export function otherwiseSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(OTHERWISE_SENTENCE, (span, ctx) => {
        const match = span.match(OTHERWISE);
        if (match === null) return inner.run(span, ctx);
        // The site's own "Otherwise" readers (a revealed card's fallback
        // route, a chosen player's branch) keep the sentence they read.
        const whole = inner.run(span, ctx);
        if (whole.ok) return whole;
        const parsed = inner.run(match[1]!, ctx);
        if (!parsed.ok) return parsed;
        if (parsed.value.role !== "effect")
            return fail(
                `"Otherwise" leads an effect, not a ${parsed.value.role}`,
                span
            );
        return ok({
            role: "otherwise" as const,
            text: span,
            effect: parsed.value.effect,
        });
    });
}

/**
 * CR 603.12 — a sentence printed after "When you do, <effect>." joins the
 * reflexive ability `last` carries: its body gains the sentence, its text the
 * words. Only a plain effect sentence that kept its words joins — a fold
 * (a window, a gate, a restriction) has no reading inside a reflexive body.
 */
function joinReflexiveFollower(
    last: EffectSentenceIR | undefined,
    sentence: SentenceIR
): EffectSentenceIR | string {
    // CR 614.1a — the graveyard-cast exile rider belongs to the cast the
    // reflexive ability's first sentence offers.
    if (
        sentence.role === "cast-exile-rider" &&
        last !== undefined &&
        "reflexive" in last &&
        last.reflexive !== undefined &&
        last.reflexiveFollowers === undefined &&
        "then" in last
    ) {
        const riding = withCastExileRider(last.then);
        if (riding === null) return CAST_EXILE_RIDER_UNBOUND;
        const reflexive = `${last.reflexive}. ${CAST_EXILE_RIDER_TEXT}`;
        return { ...last, then: riding, reflexive } as EffectSentenceIR;
    }
    if (sentence.role !== "effect" || sentence.text === undefined)
        return '"When you do, …" is followed by a sentence the reflexive ability cannot read';
    if (
        last === undefined ||
        !("reflexive" in last) ||
        last.reflexive === undefined
    )
        return '"When you do, …" reached assembly unfolded';
    const reflexive = `${last.reflexive}. ${sentence.text}`;
    const reflexiveFollowers = [
        ...(last.reflexiveFollowers ?? []),
        sentence.effect,
    ];
    if (last.kind === "pay-mana-then")
        return {
            ...last,
            clause: `${last.clause}. ${sentence.text}`,
            reflexive,
            reflexiveFollowers,
        };
    return { ...last, reflexive, reflexiveFollowers };
}

/** CR 603.12 — "When you do, …", with neither an intervening "if" nor the
 *  "When you discard a card this way" spelling. */
function isPlainWhenYouDo(
    sentence: SentenceIR
): sentence is Extract<SentenceIR, { role: "when-you-do" }> {
    return (
        sentence.role === "when-you-do" &&
        sentence.thisWay === undefined &&
        sentence.intervening === undefined
    );
}

/**
 * CR 118.12 — each `optional-action` as the `optional` effect the "If you do"
 * or "When you do" right after it gates, or the reason one has neither.
 */
function foldOptionalActions(
    sentences: readonly SentenceIR[]
): readonly SentenceIR[] | string {
    const out: SentenceIR[] = [];
    for (const [index, sentence] of sentences.entries()) {
        if (sentence.role !== "optional-action") {
            out.push(sentence);
            continue;
        }
        const next = sentences[index + 1];
        if (
            next === undefined ||
            (next.role !== "if-you-do" && !isPlainWhenYouDo(next))
        )
            return '"You may <action>" is not followed by "If you do, …" or "When you do, …" (CR 118.12)';
        out.push({ role: "effect", effect: sentence.effect });
    }
    return out;
}

/**
 * CR 603.12 — an instruction the controller carries out with nothing already
 * hanging off it: tokens they create, or a chain ending in a move they make
 * (an exile, a return). A chain ending in what another player does ("target
 * opponent sacrifices a creature") is nothing "you" did.
 */
function isOwnInstruction(effect: EffectSentenceIR): boolean {
    if (effect.kind === "create-token") return true;
    if (
        effect.kind !== undefined ||
        effect.then !== undefined ||
        effect.otherwise !== undefined ||
        effect.delayed !== undefined
    )
        return false;
    const last = effect.frames[effect.frames.length - 1];
    return (
        last?.frame === "moveZone" &&
        (last.object.kind === "subject" || last.object.kind === "own-permanent")
    );
}

const CAST_EXILE_RIDER_UNBOUND =
    '"If that spell would be put into your graveyard, exile it instead" follows no graveyard cast grant';

/** CR 614.1a — `previous` with its closing graveyard cast marked to exile the
 *  spell, or null when it does not end in one ("that spell" names nothing). */
function withCastExileRider(
    previous: EffectSentenceIR | undefined
): EffectSentenceIR | null {
    if (previous === undefined || previous.kind !== undefined) return null;
    const last = previous.frames[previous.frames.length - 1];
    if (
        (last?.frame !== "grantCastFromGraveyard" &&
            last?.frame !== "castDuringResolution") ||
        last.exilesOnResolve !== undefined
    )
        return null;
    return {
        ...previous,
        frames: [
            ...previous.frames.slice(0, -1),
            { ...last, exilesOnResolve: true },
        ],
    };
}

const SURVEILED_CARD_UNBOUND =
    '"If you put a card … into your graveyard this way" follows no surveil 1';

/** CR 701.25a — `previous` with its closing surveil 1 returning the card it
 *  put into the graveyard, or null when it does not end in one. "That card"
 *  is one card: a surveil of more leaves "a card" ambiguous. */
function withSurveiledCardToHand(
    previous: EffectSentenceIR | undefined,
    atMost: AmountIR
): EffectSentenceIR | null {
    return foldIntoChain(previous, (chain) => {
        const last = chain.frames[chain.frames.length - 1];
        if (
            last?.frame !== "surveil" ||
            last.count !== 1 ||
            last.toHandAtMost !== undefined
        )
            return null;
        return {
            ...chain,
            frames: [
                ...chain.frames.slice(0, -1),
                { ...last, toHandAtMost: atMost },
            ],
        };
    });
}

type LibraryTopExileFrame = Extract<FrameIR, { frame: "moveZone" }> & {
    readonly object: Extract<MoveObjectIR, { kind: "library-top" }>;
};

function isLibraryTopExile(frame: FrameIR): frame is LibraryTopExileFrame {
    return frame.frame === "moveZone" && frame.object.kind === "library-top";
}

/**
 * CR 608.2c — the exile of a library's top a later "that card" / "them" points
 * at: the LAST frame of the chain, and its only one of that kind (two leave it
 * ambiguous which cards are meant). `null` for any other sentence.
 */
function loneLibraryTopExile(
    sentence: EffectSentenceIR
): LibraryTopExileFrame | null {
    if (sentence.kind !== undefined) return null;
    const last = sentence.frames[sentence.frames.length - 1];
    if (last === undefined || !isLibraryTopExile(last)) return null;
    return sentence.frames.filter(isLibraryTopExile).length === 1 ? last : null;
}

function exilesOneCard(frame: LibraryTopExileFrame): boolean {
    const { count } = frame.object;
    return count.kind === "fixed" && count.value === 1;
}

/**
 * CR 608.2c — the frame chain an earlier sentence left as `previous`, read
 * through the one wrapper a gated sentence puts around it (an optional cost's
 * "If evidence was collected, …", `kicked`): `update` rewrites that chain, or
 * returns null to refuse. The wrapper is kept, so a later sentence folded into
 * the chain stays behind the same gate as the sentence it continues.
 */
function foldIntoChain(
    previous: EffectSentenceIR | undefined,
    update: (chain: FrameChainIR) => FrameChainIR | null
): EffectSentenceIR | null {
    if (previous === undefined) return null;
    if (previous.kind === undefined) return update(previous);
    if (previous.kind === "kicked" && previous.effect.kind === undefined) {
        const chain = update(previous.effect);
        return chain === null ? null : { ...previous, effect: chain };
    }
    return null;
}

/** {@link foldIntoChain} onto a chain whose LAST frame is a three-zone name
 *  search. */
function foldIntoSearchZones(
    previous: EffectSentenceIR | undefined,
    update: (
        search: Extract<FrameIR, { frame: "searchZonesForName" }>
    ) => Extract<FrameIR, { frame: "searchZonesForName" }> | null
): EffectSentenceIR | null {
    return foldIntoChain(previous, (chain) => {
        const last = chain.frames[chain.frames.length - 1];
        if (last?.frame !== "searchZonesForName") return null;
        const next = update(last);
        return next === null
            ? null
            : { ...chain, frames: [...chain.frames.slice(0, -1), next] };
    });
}

/** Whether a sentence creates a this-turn trigger, bare or behind a gate. */
const createsThisTurnTrigger = (sentence: SentenceIR): boolean =>
    JSON.stringify(sentence).includes('"frame":"createThisTurnTrigger"');

export function assembleSentences(
    sentences: readonly SentenceIR[],
    opts: {
        /** Set to REFUSE CR 602.5 restrictions, with this as the reason. */
        readonly rejectRestrictions?: string;
        /** What an empty effect list is called in the failure reason. */
        readonly site: string;
    }
): AssembledSentences {
    // CR 603.4 — the triggered forms of the meld ability ("At the beginning of
    // your end step, if you both own and control …") print an intervening-if,
    // checked as the ability triggers as well as on resolution. The sentence
    // reads the resolution half only, so it is the activated form's alone.
    if (
        opts.site !== "ability" &&
        sentences.some(
            (s) =>
                s.role === "effect" &&
                "frames" in s.effect &&
                s.effect.frames.some((f) => f.frame === "meld")
        )
    )
        return {
            ok: false,
            reason: "a meld ability's intervening-if is not read at this site (CR 603.4)",
        };
    // CR 608.2c — a sentence printed after a created trigger may belong to
    // either ability ("… create two tokens. Sacrifice them …"), so only
    // another created trigger may follow one.
    const firstCreated = sentences.findIndex(createsThisTurnTrigger);
    if (
        firstCreated !== -1 &&
        !sentences.slice(firstCreated).every(createsThisTurnTrigger)
    )
        return {
            ok: false,
            reason: "a sentence after a this-turn trigger may be the trigger's or the creating effect's (CR 608.2c)",
        };
    const effects: EffectSentenceIR[] = [];
    const restrictions: RestrictionIR[] = [];
    // CR 608.2c — a library window waits for the sentence that routes it.
    let window: Extract<SentenceIR, { role: "library-look" }> | null = null;
    // The pick "from among them" of a window, waiting for "Put the rest …".
    let windowPick:
        | AmongPickSentenceIR
        | { readonly axis: CategoryAxis }
        | {
              readonly revealed: AmongPickIR;
              /** The sentence that must come next. */
              readonly awaits:
                  | "revealed-pick-offer"
                  | "revealed-pick-unless-put"
                  | "library-rest";
          }
        | null = null;
    // CR 105.1 — a "Choose a color." marker waits for the ONE sentence that
    // reads its pick (`choose-color-grant-protection`); every other
    // follower, including a second marker or the end of the list, has no
    // antecedent to feed.
    let awaitingColorChoice = false;
    // CR 705.2 — the coin-flip series' three markers, gathered while they are
    // consecutive and folded into one effect when the run ends.
    let coinFlip: CoinFlipMarker[] = [];
    const flushCoinFlip = (): string | null => {
        if (coinFlip.length === 0) return null;
        const folded = foldCoinFlipSeries(coinFlip);
        coinFlip = [];
        if (typeof folded === "string") return folded;
        effects.push(folded);
        return null;
    };
    // CR 107.3f — a variable payment waits for the "If you do" it feeds.
    let payVariable: Extract<SentenceIR, { role: "pay-variable-mana" }> | null =
        null;
    // CR 118.12 — a fixed payment waits for the "If you do" / "When you do"
    // it feeds.
    let payFixed: Extract<SentenceIR, { role: "pay-fixed" }> | null = null;
    // CR 702.34a — a flashback grant waits for the sentence that prices it.
    let flashbackGrant: Extract<
        SentenceIR,
        { role: "flashback-grant" }
    > | null = null;
    // CR 601.2 — a chosen graveyard card waits for the sentence that lets its
    // controller cast it.
    let chosenGraveyardCard: Extract<
        SentenceIR,
        { role: "choose-graveyard-card" }
    > | null = null;
    // CR 608.2d — a chosen own permanent waits for the copy that reads it.
    let chosenOwnPermanent: Extract<
        SentenceIR,
        { role: "choose-own-permanent" }
    > | null = null;
    // CR 608.2d — a chosen card type waits for the sweep that reads it.
    let chosenCardType: Extract<
        SentenceIR,
        { role: "choose-card-type" }
    > | null = null;
    // CR 701.21a — two chosen targets wait for the swap that acts on them.
    let chosenSwap: Extract<
        SentenceIR,
        { role: "choose-swap-targets" }
    > | null = null;
    // CR 115.1 + CR 701.14a — a chosen target pair waits, across the
    // sentences that name its members, for the fight it was chosen for.
    let chosenPair: Extract<SentenceIR, { role: "choose-target-pair" }> | null =
        null;
    // CR 603.7a — a chosen creature waits for the dies watch it was chosen for.
    let chosenWatched: Extract<
        SentenceIR,
        { role: "choose-watched-creature" }
    > | null = null;
    // CR 603.7a — a combat-damage watch waits for the return ending its text.
    let combatDamageWatch = false;
    // CR 101.4 — a per-land-type pick waits for the sentence that returns it.
    let landTypePick = false;
    // CR 601.2c — a same-controller pair waits for the sentence naming its
    // fate; a sacrifice of "one of them" may wait for "the other"'s.
    let pairHead = false;
    let pairAwaitingOther = false;
    // CR 406.3 — an exile-until walk waits for the sentence offering its card.
    let exileUntil: Extract<SentenceIR, { role: "exile-until" }> | null = null;
    // CR 701.20a — a reveal-until window waits for the sentence that routes it.
    let revealUntil: Extract<SentenceIR, { role: "reveal-until" }> | null =
        null;
    // CR 603.3d — the head player's choice waits for the optional reveal and
    // its routing: "chosen" → "window" (holding the filter).
    let firstPlayerReveal:
        | { readonly stage: "chosen" }
        | { readonly stage: "window"; readonly filter: EffectCardFilter }
        | null = null;
    // CR 201.4 — a chosen card name must be read back by a later sentence of
    // the same ability ("that name"); `namedDig` waits for "Exile the rest."
    let namePending = false;
    let nameRead = false;
    let namedDig: Extract<SentenceIR, { role: "named-dig" }> | null = null;
    // CR 700.3 — a pile division in progress: "needs-picker" after the
    // one-sentence window+split, "ready" once an opponent has split/chosen.
    let piles: {
        readonly count: AmountIR;
        readonly stage: "needs-picker" | "ready";
        readonly form: "separates" | "chooses";
    } | null = null;
    // CR 701.23d — a searched, revealed pile waits for who picks from it,
    // then for where the pick and the rest go, then for the shuffle.
    let searchPile:
        | {
              readonly stage: "needs-chooser";
              readonly count: number;
              readonly upTo?: true;
              readonly distinctBy?: "name";
          }
        | {
              readonly stage: "needs-route";
              readonly count: number;
              readonly upTo?: true;
              readonly distinctBy?: "name";
              readonly chooser: PlayerRefIR;
              readonly picks: number;
          }
        | {
              readonly stage: "needs-shuffle";
              readonly count: number;
              readonly upTo?: true;
              readonly distinctBy?: "name";
              readonly chooser: PlayerRefIR;
              readonly picks: number;
              readonly pickTo: "hand" | "graveyard";
          }
        | null = null;
    // CR 701.20a — a revealed hand waits for the card chosen from it, and the
    // chosen card for where it goes.
    let handReveal: {
        readonly player: PlayerRefIR;
        readonly pick?: HandPickIR;
        readonly optional?: boolean;
        /** CR 400.2 — a private look, not a reveal, heads the pick. */
        readonly look?: true;
    } | null = null;
    // CR 305.1 — the owner's play permission waits for the tax on it.
    let ownerMayPlay = false;
    // CR 608.2c — an optional hand exile waits for the "If you do" it gates.
    let optionalHandCost: Extract<
        SentenceIR,
        { role: "optional-hand-cost" }
    > | null = null;
    // CR 701.21a — an optional sacrifice by the acted-on object's controller
    // waits for the "If the player does" it gates.
    let optionalSacrificeCost: Extract<
        SentenceIR,
        { role: "optional-sacrifice-cost" }
    > | null = null;
    // CR 121.1 — "You may draw N additional cards" waits for the pick among
    // the cards drawn this turn, then for the price of each card not kept.
    let drawTopdeck: {
        readonly clause: string;
        readonly count: number;
        readonly max: number | null;
    } | null = null;
    // CR 603.12 — every sentence after "When you do," is part of the reflexive
    // ability's text ("…put a +1/+1 counter on target attacking creature. It
    // gains trample…"): once the reflexive is folded, each later sentence
    // joins ITS body (`reflexiveFollowers`), never the resolving ability's.
    let afterReflexive = false;
    // CR 608.2c — "For each <noun> exiled this way, its controller searches
    // …" waits for the "Those players …" sentence that finishes its chain.
    let actedOnSearch: ActedOnControllersSearchIR | null = null;
    // CR 701.23a — a lone library search waits for the sentence that puts
    // its find somewhere.
    let loneSearch: LoneLibrarySearchIR | null = null;
    // CR 115.1d + CR 608.2c — a chosen player waits for the branch that
    // names them, then the branch waits for its "Otherwise".
    let chosenPlayer: PlayerRefIR | null = null;
    let chosenPlayerIf: Extract<
        SentenceIR,
        { role: "chosen-player-if" }
    > | null = null;
    const bidding = foldLifeBidding(sentences);
    if (typeof bidding === "string") return { ok: false, reason: bidding };
    const folded = foldTopCardRuns(bidding);
    if (typeof folded === "string") return { ok: false, reason: folded };
    const gated = foldLeadingGates(folded, opts);
    if (typeof gated === "string") return { ok: false, reason: gated };
    const actions = foldOptionalActions(gated);
    if (typeof actions === "string") return { ok: false, reason: actions };
    for (const sentence of actions) {
        // `foldLifeBidding` consumed every life-bidding marker above.
        if (sentence.role === "life-bidding")
            return {
                ok: false,
                reason: "a life-bidding sentence is not part of a bidding run",
            };
        if (combatDamageWatch) {
            if (
                sentence.role !== "if-you-do" ||
                sentence.text !== RETURN_EXILED_WATCHED
            )
                return {
                    ok: false,
                    reason: "a watched creature's exile is not followed by its return",
                };
            effects.push({
                frames: [{ frame: "blinkOnCombatDamageThisTurn" }],
            });
            combatDamageWatch = false;
            continue;
        }
        if (sentence.role === "leading-gate")
            return {
                ok: false,
                reason: "a leading gate reached assembly unfolded",
            };
        if (sentence.role === "choose-target-player") {
            // CR 603.3d — a trigger's announcement: the one site a fixture
            // shows, opening the ability's text.
            if (opts.site !== "trigger")
                return {
                    ok: false,
                    reason: "a chosen target player is read on a triggered ability only",
                };
            if (effects.length > 0 || chosenPlayer !== null)
                return {
                    ok: false,
                    reason: "a chosen target player opens the ability's text",
                };
            chosenPlayer = sentence.player;
            continue;
        }
        if (chosenPlayer !== null) {
            if (chosenPlayerIf === null) {
                if (sentence.role !== "chosen-player-if")
                    return {
                        ok: false,
                        reason: "a chosen target player is not followed by the branch that names them",
                    };
                chosenPlayerIf = sentence;
                continue;
            }
            if (sentence.role !== "chosen-player-otherwise")
                return {
                    ok: false,
                    reason: 'a chosen player\'s branch is not followed by its "Otherwise"',
                };
            effects.push({
                frames: [
                    {
                        frame: "gate",
                        condition: {
                            kind: "player-lost-life-this-turn",
                            player: chosenPlayer,
                        },
                        effect: chosenPlayerIf.effect,
                        otherwise: sentence.effect,
                    },
                ],
            });
            chosenPlayer = null;
            chosenPlayerIf = null;
            continue;
        }
        if (
            sentence.role === "chosen-player-if" ||
            sentence.role === "chosen-player-otherwise"
        )
            return {
                ok: false,
                reason: "a branch naming a chosen player follows no chosen target player",
            };
        if (exileUntil !== null) {
            if (sentence.role !== "exile-until-offer")
                return {
                    ok: false,
                    reason: "an exile-until walk is not followed by the offer to cast its card",
                };
            effects.push({
                kind: "reveal-until",
                filter: exileUntil.filter,
                match: "exile",
                rest: "exile",
                ...(sentence.payment === "free"
                    ? { offerMatchFree: true as const }
                    : { offerMatchForDiscard: 1 }),
            });
            exileUntil = null;
            continue;
        }
        // CR 602.5d — an activation restriction is the ability's, never the
        // reflexive one's.
        if (afterReflexive && sentence.role !== "restriction") {
            const joined = joinReflexiveFollower(
                effects[effects.length - 1],
                sentence
            );
            if (typeof joined === "string")
                return { ok: false, reason: joined };
            effects[effects.length - 1] = joined;
            continue;
        }
        if (actedOnSearch !== null) {
            if (sentence.role !== "those-players-chain")
                return {
                    ok: false,
                    reason: '"…, its controller searches their library for …" is followed by no "Those players …" sentence that puts the find anywhere',
                };
            const folded = foldActedOnControllers(
                effects[effects.length - 1],
                actedOnSearch,
                sentence
            );
            if (!folded.ok) return folded;
            effects.push(folded.effect);
            actedOnSearch = null;
            continue;
        }
        if (sentence.role === "acted-on-controllers-search") {
            actedOnSearch = sentence;
            continue;
        }
        if (loneSearch !== null) {
            if (sentence.role !== "find-chain")
                return {
                    ok: false,
                    reason: '"Search your library for …" is followed by no sentence that puts the find anywhere',
                };
            const folded = foldLibrarySearchPair(loneSearch, sentence);
            if (!folded.ok) return folded;
            effects.push(folded.effect);
            loneSearch = null;
            continue;
        }
        if (sentence.role === "lone-library-search") {
            loneSearch = sentence;
            continue;
        }
        if (sentence.role === "find-chain")
            return {
                ok: false,
                reason: '"Put those cards …" follows no library search',
            };
        if (sentence.role === "those-players-chain")
            return {
                ok: false,
                reason: '"Those players …" follows no per-controller search',
            };
        if (firstPlayerReveal !== null) {
            if (
                firstPlayerReveal.stage === "chosen" &&
                sentence.role === "first-player-may-reveal-until"
            ) {
                firstPlayerReveal = {
                    stage: "window",
                    filter: sentence.filter,
                };
                continue;
            }
            if (
                firstPlayerReveal.stage === "window" &&
                sentence.role === "first-player-reveal-route"
            ) {
                effects.push({
                    kind: "first-player-may-reveal-until",
                    filter: firstPlayerReveal.filter,
                    match: sentence.match,
                    rest: sentence.rest,
                });
                firstPlayerReveal = null;
                continue;
            }
            return {
                ok: false,
                reason: "a player's choice of an opposing player is not followed by their optional reveal and its routing",
            };
        }
        if (sentence.role === "chooses-player-with-more-creatures") {
            if (
                effects.length > 0 ||
                restrictions.length > 0 ||
                window !== null ||
                revealUntil !== null ||
                piles !== null
            )
                return {
                    ok: false,
                    reason: "a player's choice of an opposing player follows an earlier sentence",
                };
            firstPlayerReveal = { stage: "chosen" };
            continue;
        }
        if (
            sentence.role === "first-player-may-reveal-until" ||
            sentence.role === "first-player-reveal-route"
        )
            return {
                ok: false,
                reason: '"The first player" follows no choice of an opposing player',
            };
        if (drawTopdeck !== null) {
            if (drawTopdeck.max === null) {
                if (sentence.role !== "choose-drawn-this-turn")
                    return {
                        ok: false,
                        reason: '"You may draw additional cards" is not followed by "If you do, choose … cards in your hand drawn this turn"',
                    };
                // Only the printed form has a fixture: the pick is as wide as
                // the draw (a wider pool is a different card).
                if (sentence.max !== drawTopdeck.count)
                    return {
                        ok: false,
                        reason: "the pick among the cards drawn this turn is not as wide as the draw",
                    };
                drawTopdeck = {
                    clause: drawTopdeck.clause,
                    count: drawTopdeck.count,
                    max: sentence.max,
                };
                continue;
            }
            if (sentence.role !== "pay-life-or-topdeck")
                return {
                    ok: false,
                    reason: "a pick among the cards drawn this turn is not followed by what each card not kept costs",
                };
            effects.push({
                kind: "optional",
                clause: drawTopdeck.clause,
                effect: {
                    kind: "draw-then-ranged-topdeck",
                    count: drawTopdeck.count,
                    max: drawTopdeck.max,
                    costPerKept: sentence.costPerKept,
                },
            });
            drawTopdeck = null;
            continue;
        }
        if (
            sentence.role === "choose-drawn-this-turn" ||
            sentence.role === "pay-life-or-topdeck"
        )
            return {
                ok: false,
                reason: '"cards drawn this turn" follows no "You may draw additional cards"',
            };
        if (optionalSacrificeCost !== null) {
            if (sentence.role !== "if-the-player-does")
                return {
                    ok: false,
                    reason: '"may sacrifice a land of their choice" is not followed by "If the player does, …"',
                };
            effects.push({
                kind: "optional",
                player: optionalSacrificeCost.player,
                clause: optionalSacrificeCost.text,
                effect: optionalSacrificeCost.effect,
                then: sentence.effect,
            });
            optionalSacrificeCost = null;
            continue;
        }
        if (sentence.role === "if-the-player-does")
            return {
                ok: false,
                reason: '"If the player does" follows no optional sacrifice by a player',
            };
        if (optionalHandCost !== null) {
            const reflexive = sentence.role === "when-you-do";
            if (sentence.role !== "if-you-do" && !reflexive)
                return {
                    ok: false,
                    reason: '"You may exile / discard a card from your hand" is not followed by "If you do, …" or "When you do, …"',
                };
            if (optionalHandCost.before !== undefined)
                effects.push(optionalHandCost.before);
            effects.push({
                kind: "optional-hand-cost-then",
                action: optionalHandCost.action,
                ...(optionalHandCost.cards === undefined
                    ? {}
                    : { cards: optionalHandCost.cards }),
                clause: optionalHandCost.text,
                effect: sentence.effect,
                ...(reflexive
                    ? {
                          reflexive: sentence.text,
                          ...(sentence.thisWay === undefined
                              ? {}
                              : { reflexiveThisWay: sentence.thisWay }),
                      }
                    : {}),
            });
            afterReflexive = reflexive;
            optionalHandCost = null;
            continue;
        }
        if (searchPile !== null) {
            if (searchPile.stage === "needs-chooser") {
                if (sentence.role !== "search-pile-pick")
                    return {
                        ok: false,
                        reason: "a searched and revealed pile is not followed by who picks from it",
                    };
                searchPile = {
                    stage: "needs-route",
                    count: searchPile.count,
                    ...(searchPile.upTo ? { upTo: true as const } : {}),
                    ...(searchPile.distinctBy
                        ? { distinctBy: searchPile.distinctBy }
                        : {}),
                    chooser: sentence.chooser,
                    picks: sentence.picks,
                };
                continue;
            }
            if (searchPile.stage === "needs-route") {
                // "that card" is the single pick, "the rest" the pile's other
                // cards; "the chosen cards" are several picks.
                const toHand: boolean =
                    sentence.role === "reveal-until-route" &&
                    sentence.match === "hand" &&
                    sentence.rest === "graveyard" &&
                    searchPile.picks === 1;
                const toGraveyard: boolean =
                    sentence.role === "search-pile-route-chosen" &&
                    searchPile.picks > 1;
                if (!toHand && !toGraveyard)
                    return {
                        ok: false,
                        reason: "a pick from a searched pile is not followed by where its cards go",
                    };
                searchPile = {
                    ...searchPile,
                    stage: "needs-shuffle",
                    pickTo: toHand ? "hand" : "graveyard",
                };
                continue;
            }
            // CR 701.24a — the search ends in a shuffle; a pile routed with no
            // shuffle after it is a different card.
            if (sentence.role !== "search-pile-shuffle")
                return {
                    ok: false,
                    reason: "a searched pile is not followed by the shuffle that ends the search",
                };
            effects.push({
                kind: "search-reveal-pile-pick",
                count: searchPile.count,
                ...(searchPile.upTo ? { upTo: true as const } : {}),
                ...(searchPile.distinctBy
                    ? { distinctBy: searchPile.distinctBy }
                    : {}),
                chooser: searchPile.chooser,
                picks: searchPile.picks,
                pickTo: searchPile.pickTo,
            });
            searchPile = null;
            continue;
        }
        if (
            sentence.role === "search-pile-pick" ||
            sentence.role === "search-pile-route-chosen" ||
            sentence.role === "search-pile-shuffle"
        )
            return {
                ok: false,
                reason: '"chooses one" / "Then shuffle" follows no searched and revealed pile',
            };
        // CR 305.1 + CR 601.2f — "For as long as that card remains exiled,
        // its owner may play it. A spell cast this way costs {N} more to
        // cast.": both sentences, in that order, behind an optional exile
        // from a looked-at hand, and nowhere else.
        if (ownerMayPlay) {
            const picked = effects[effects.length - 1];
            if (
                sentence.role !== "hand-pick-play-tax" ||
                picked?.kind !== "reveal-hand-pick"
            )
                return {
                    ok: false,
                    reason: "an owner's play permission is not followed by the tax on it",
                };
            effects[effects.length - 1] = {
                ...picked,
                ownerMayPlay: { costIncrease: sentence.costIncrease },
            };
            ownerMayPlay = false;
            continue;
        }
        if (sentence.role === "hand-pick-owner-play") {
            const picked = effects[effects.length - 1];
            if (
                picked?.kind !== "reveal-hand-pick" ||
                picked.route !== "exile" ||
                picked.optional !== true ||
                picked.ownerMayPlay !== undefined
            )
                return {
                    ok: false,
                    reason: "an owner's play permission follows no optional exile from a looked-at hand",
                };
            ownerMayPlay = true;
            continue;
        }
        if (sentence.role === "hand-pick-play-tax")
            return {
                ok: false,
                reason: '"A spell cast this way" follows no owner\'s play permission',
            };
        // CR 400.2 — "Look at <player>'s hand." heads a pick exactly as a
        // reveal does when "from it" follows: the look folds into the pick.
        if (handReveal === null && sentence.role === "hand-pick") {
            const looked = effects[effects.length - 1];
            if (
                looked?.kind === "look-hand" &&
                looked.player.kind === "target"
            ) {
                effects.pop();
                handReveal = { player: looked.player, look: true };
            }
        }
        if (handReveal !== null) {
            const look: { readonly look?: true } =
                handReveal.look === true ? { look: true } : {};
            if (handReveal.pick === undefined) {
                if (sentence.role !== "hand-pick")
                    return {
                        ok: false,
                        reason: "a revealed hand is not followed by the card chosen from it",
                    };
                // The printed forms: a looked-at hand only under "You may",
                // and "You may exile … from it" only behind a look.
                if (
                    handReveal.look === true
                        ? !sentence.optional
                        : sentence.exile && sentence.optional
                )
                    return {
                        ok: false,
                        reason: 'a looked-at hand heads only "You may choose / exile", and "You may exile … from it" only a looked-at hand',
                    };
                if (sentence.exile) {
                    effects.push({
                        kind: "reveal-hand-pick",
                        player: handReveal.player,
                        ...sentence.pick,
                        route: "exile",
                        ...look,
                        ...(sentence.optional
                            ? { optional: true as const }
                            : {}),
                    });
                    handReveal = null;
                    continue;
                }
                handReveal = {
                    player: handReveal.player,
                    pick: sentence.pick,
                    optional: sentence.optional,
                    ...look,
                };
                continue;
            }
            const route =
                sentence.role === "hand-pick-route"
                    ? sentence.route
                    : isExileThatCard(sentence)
                      ? "exile"
                      : null;
            if (route === null)
                return {
                    ok: false,
                    reason: "a card chosen from a revealed hand is not followed by where it goes",
                };
            // CR 608.2c — "If you do" gates on a pick that may take nothing, and
            // a pick that may take nothing owes the gate.
            if (
                (route === "discard-then-draw" ||
                    route === "exile-then-draw") !==
                (handReveal.optional === true)
            )
                return {
                    ok: false,
                    reason: '"You may choose" and "If you do" come as a pair behind a revealed hand',
                };
            effects.push({
                kind: "reveal-hand-pick",
                player: handReveal.player,
                ...handReveal.pick,
                route,
                ...look,
            });
            handReveal = null;
            continue;
        }
        if (
            sentence.role === "hand-pick" ||
            sentence.role === "hand-pick-route"
        )
            return {
                ok: false,
                reason: '"from it" / "that card" follows no revealed hand',
            };
        if (payFixed !== null) {
            if (sentence.role !== "if-you-do" && !isPlainWhenYouDo(sentence))
                return {
                    ok: false,
                    reason: '"You may pay {cost}" is not followed by "If you do, …" or "When you do, …"',
                };
            effects.push({
                kind: "pay-mana-then",
                clause: `${payFixed.text}. ${sentence.text}`,
                cost: payFixed.cost,
                ...(payFixed.legs === undefined
                    ? {}
                    : { legs: payFixed.legs, gated: sentence.text }),
                effect: sentence.effect,
                // CR 603.12 — "When you do" is a reflexive ability the
                // payment triggers; a sentence after it belongs to that
                // ability, so it joins the reflexive body like any follower.
                ...(sentence.role === "when-you-do"
                    ? { reflexive: sentence.text }
                    : {}),
            });
            if (sentence.role === "when-you-do") afterReflexive = true;
            payFixed = null;
            continue;
        }
        if (payVariable !== null) {
            if (sentence.role !== "if-you-do")
                return {
                    ok: false,
                    reason: '"You may pay {X}" is not followed by "If you do, …"',
                };
            effects.push({
                kind: "pay-variable-then",
                clause: `${payVariable.text}. ${sentence.text}`,
                effect: sentence.effect,
            });
            payVariable = null;
            continue;
        }
        if (sentence.role === "if-you-dont") {
            // CR 118.12 — the `If you don't` Composition Rule: the sentence
            // is the consequence of declining the lone payment before it.
            const last = effects[effects.length - 1];
            if (
                last !== undefined &&
                last.kind === undefined &&
                isLoneFrame(last, "pay") &&
                last.delayed !== undefined &&
                last.otherwise === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    otherwise: sentence.effect,
                    delayed: {
                        ...last.delayed,
                        text: `${last.delayed.text}. ${sentence.text}.`,
                    },
                };
                continue;
            }
            return {
                ok: false,
                reason: '"If you don\'t, …" follows no delayed upkeep payment',
            };
        }
        if (sentence.role === "who-cant") {
            // CR 101.3 — the consequence reads what the instruction before it
            // picked; the lowering refuses one that leaves no such evidence.
            const last = effects[effects.length - 1];
            if (last === undefined)
                return {
                    ok: false,
                    reason: '"who can\'t" follows no instruction',
                };
            effects[effects.length - 1] = {
                frames: [
                    { frame: "inOrder", effects: [last] },
                    {
                        frame: "gate",
                        condition: { kind: "could-not" },
                        effect: sentence.effect,
                    },
                ],
            };
            continue;
        }
        if (sentence.role === "if-you-do") {
            // CR 118.12 — the `If you do` Composition Rule (issue #6557):
            // the sentence gates the member before it, whose action is a
            // COST paid as the ability resolves — "Sacrifice this
            // enchantment." or "you may <effect>" — and the effect happens
            // only if that cost was paid in full (the lowering reads the
            // evidence the action left). A member that is not such an action
            // has no "do" to read, and a member already gated has no second
            // gate.
            const last = effects[effects.length - 1];
            // A frame chain is such an action when its LAST frame is the
            // controller's own sacrifice with no payment rider
            // (`verbFrames.ts`, the `sacrifice` frame — issue #6630), or the
            // return of a permanent they control to its owner's hand: "If
            // you do" reads what YOU did, so an opponent's edict, or a
            // sacrifice already gated on a payment, is no cost of yours.
            if (
                last !== undefined &&
                (last.kind === "optional" ||
                    (last.kind === undefined &&
                        (endsInOwnSacrifice(last) ||
                            endsInOwnReturn(last) ||
                            endsInCounterRemoval(last)))) &&
                last.then === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    then: sentence.effect,
                };
                continue;
            }
            return {
                ok: false,
                reason: '"If you do, …" follows no optional effect or "You may pay {X}"',
            };
        }
        if (sentence.role === "otherwise") {
            // CR 118.12 — "Otherwise, <effect>": the other branch of the
            // "If you do" just folded onto the controller's own action.
            const last = effects[effects.length - 1];
            if (
                last !== undefined &&
                last.kind === undefined &&
                last.then !== undefined &&
                last.reflexive === undefined &&
                last.thenOtherwise === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    thenOtherwise: sentence.effect,
                };
                continue;
            }
            // CR 608.2c — "<effect> if you don't control a Snail. Otherwise,
            // <effect>": the other branch of a gate folded just before.
            const gate = gateOf(last);
            if (gate !== null && gate.otherwise === undefined) {
                effects[effects.length - 1] = {
                    frames: [{ ...gate, otherwise: sentence.effect }],
                };
                continue;
            }
            return {
                ok: false,
                reason: '"Otherwise, …" follows no "If you do" on your own action and no gate',
            };
        }
        if (sentence.role === "when-you-do") {
            // CR 603.12 — a reflexive ability triggers off an action the
            // controller just performed: an optional one (the player said
            // yes and paid it) or their own sacrifice. A member already
            // gated has no second gate.
            const last = effects[effects.length - 1];
            // CR 603.12 — "When you discard a card this way": the discard is
            // somewhere in what the ability did before (CR 608.2c — "Discard
            // a card, then draw two cards."), and the lowering finds it.
            if (sentence.thisWay !== undefined) {
                if (last === undefined)
                    return {
                        ok: false,
                        reason: '"When you discard a card this way" follows no discard',
                    };
                effects.splice(0, effects.length, {
                    frames: [{ frame: "inOrder", effects: [...effects] }],
                    then: sentence.effect,
                    reflexive: sentence.text,
                    reflexiveThisWay: sentence.thisWay,
                });
                afterReflexive = true;
                continue;
            }
            // CR 603.4 — "if it has … counters" names the object the counter
            // went on: no other action gives "it" an antecedent here.
            if (
                sentence.intervening !== undefined &&
                !(
                    last !== undefined &&
                    last.kind === "counters" &&
                    last.subject.kind === "self"
                )
            )
                return {
                    ok: false,
                    reason: '"When you do, if it has … counters" follows no counter put on the source',
                };
            if (
                last !== undefined &&
                (last.kind === "optional" ||
                    (last.kind === undefined && endsInOwnSacrifice(last))) &&
                last.then === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    then: sentence.effect,
                    reflexive: sentence.text,
                };
                afterReflexive = true;
                continue;
            }
            // CR 603.12 + CR 701.17a — the controller's own mill is an action
            // performed as the ability resolves; a plain one (no pick behind
            // it) triggers the reflexive ability.
            if (
                last !== undefined &&
                last.kind === "mill" &&
                last.player.kind === "you" &&
                last.pick === undefined &&
                last.battlefieldPick === undefined &&
                last.then === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    then: sentence.effect,
                    reflexive: sentence.text,
                };
                afterReflexive = true;
                continue;
            }
            // CR 603.12 + CR 122.1 — putting counters on the source is an
            // action performed as the ability resolves too.
            if (
                last !== undefined &&
                last.kind === "counters" &&
                last.subject.kind === "self" &&
                last.then === undefined
            ) {
                effects[effects.length - 1] = {
                    ...last,
                    then: sentence.effect,
                    reflexive: sentence.text,
                    ...(sentence.intervening === undefined
                        ? {}
                        : { reflexiveIf: sentence.intervening }),
                };
                afterReflexive = true;
                continue;
            }
            // CR 603.12 — any other instruction of the controller's: the
            // lowering accepts the ones that show they were carried out.
            if (last !== undefined && isOwnInstruction(last)) {
                effects[effects.length - 1] = {
                    frames: [{ frame: "inOrder", effects: [last] }],
                    then: sentence.effect,
                    reflexive: sentence.text,
                };
                afterReflexive = true;
                continue;
            }
            return {
                ok: false,
                reason: '"When you do, …" follows no optional effect or sacrifice',
            };
        }
        if (pairHead) {
            pairHead = false;
            if (sentence.role !== "pair-fate")
                return {
                    ok: false,
                    reason: "two target creatures controlled by the same player are not followed by what happens to them",
                };
            if (sentence.awaitsReturnOther === true) {
                pairAwaitingOther = true;
                continue;
            }
            effects.push({
                frames: [{ frame: "chooseOneOfPair", fate: sentence.fate }],
            });
            continue;
        }
        if (pairAwaitingOther) {
            pairAwaitingOther = false;
            if (sentence.role !== "pair-return-other")
                return {
                    ok: false,
                    reason: '"sacrifices one of them" is not followed by what happens to the other',
                };
            effects.push({
                frames: [
                    {
                        frame: "chooseOneOfPair",
                        fate: { kind: "sacrifice-one", returnOther: true },
                    },
                ],
            });
            continue;
        }
        if (
            sentence.role === "pair-fate" ||
            sentence.role === "pair-return-other"
        )
            return {
                ok: false,
                reason: "a fate of one of two creatures follows no pair controlled by the same player",
            };
        if (sentence.role === "same-controller-pair") {
            pairHead = true;
            continue;
        }
        if (landTypePick) {
            if (sentence.role !== "return-chosen-lands")
                return {
                    ok: false,
                    reason: "a pick of a land of each basic land type is not followed by what happens to those lands",
                };
            effects.push({
                kind: "choose-one-per-category",
                axis: "basic-land-type",
                rest: "return-chosen",
            });
            landTypePick = false;
            continue;
        }
        if (sentence.role === "return-chosen-lands")
            return {
                ok: false,
                reason: '"Return those lands" follows no pick of a land of each basic land type',
            };
        if (sentence.role === "choose-per-basic-land-type") {
            if (
                restrictions.length > 0 ||
                window !== null ||
                awaitingColorChoice ||
                revealUntil !== null ||
                piles !== null
            )
                return {
                    ok: false,
                    reason: "a pick per basic land type follows an unfinished sentence run",
                };
            landTypePick = true;
            continue;
        }
        if (flashbackGrant !== null) {
            if (sentence.role !== "flashback-cost")
                return {
                    ok: false,
                    reason: "a flashback grant is not followed by its flashback cost",
                };
            effects.push({
                kind: "grant-flashback",
                subject: flashbackGrant.subject,
            });
            flashbackGrant = null;
            continue;
        }
        if (sentence.role === "flashback-cost")
            return {
                ok: false,
                reason: "a flashback cost follows no flashback grant",
            };
        if (chosenGraveyardCard !== null) {
            if (sentence.role !== "cast-chosen-card")
                return {
                    ok: false,
                    reason: "a chosen graveyard card is not followed by the cast it feeds",
                };
            effects.push({
                frames: [
                    {
                        frame: "grantCastFromGraveyard",
                        card: chosenGraveyardCard.subject,
                    },
                ],
            });
            chosenGraveyardCard = null;
            continue;
        }
        if (sentence.role === "cast-chosen-card")
            return {
                ok: false,
                reason: '"You may cast that card this turn" follows no chosen graveyard card',
            };
        if (chosenOwnPermanent !== null) {
            if (sentence.role !== "copy-chosen-permanent")
                return {
                    ok: false,
                    reason: "a chosen permanent is not followed by the copy it feeds",
                };
            effects.push({
                frames: [
                    {
                        frame: "copyTokenOfChosen",
                        filter: chosenOwnPermanent.filter,
                        prompt: chosenOwnPermanent.prompt,
                    },
                ],
            });
            chosenOwnPermanent = null;
            continue;
        }
        if (sentence.role === "copy-chosen-permanent")
            return {
                ok: false,
                reason: '"Create a token that\'s a copy of it" follows no chosen permanent',
            };
        if (chosenCardType !== null) {
            // CR 608.2d — the chosen type may instead be read by the route of
            // the REVEAL that follows it: the window waits, the route reads
            // the choice, and the three sentences fold into one effect.
            if (sentence.role === "library-look" && window === null) {
                window = sentence;
                continue;
            }
            if (
                window !== null &&
                sentence.role === "library-route" &&
                sentence.route.kind === "all-of-chosen-type"
            ) {
                const folded = foldLibraryRoute(window, {
                    ...sentence.route,
                    types: chosenCardType.types,
                    prompt: chosenCardType.prompt,
                });
                if (typeof folded === "string")
                    return { ok: false, reason: folded };
                effects.push(folded);
                window = null;
                chosenCardType = null;
                continue;
            }
            if (sentence.role !== "destroy-chosen-card-type")
                return {
                    ok: false,
                    reason: "a chosen card type is not followed by the sweep it feeds",
                };
            effects.push({
                frames: [
                    {
                        frame: "destroyAllOfChosenCardType",
                        types: chosenCardType.types,
                        prompt: chosenCardType.prompt,
                    },
                ],
            });
            chosenCardType = null;
            continue;
        }
        if (sentence.role === "destroy-chosen-card-type")
            return {
                ok: false,
                reason: '"Destroy all permanents of the chosen type" follows no chosen card type',
            };
        if (sentence.role === "combat-damage-watch-exile") {
            const watched = effects[effects.length - 1];
            if (
                effects.length !== 1 ||
                watched?.kind !== "combat-restriction" ||
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: '"Whenever that creature deals combat damage this turn" follows no one targeted creature',
                };
            combatDamageWatch = true;
            continue;
        }
        if (chosenWatched !== null) {
            if (sentence.role !== "dies-return-next-end-step")
                return {
                    ok: false,
                    reason: "a chosen creature is not followed by the dies watch it feeds",
                };
            effects.push({
                frames: [
                    {
                        frame: "announceTargets",
                        targets: [chosenWatched.target],
                    },
                    { frame: "returnWhenDiesAtNextEndStep" },
                ],
            });
            chosenWatched = null;
            continue;
        }
        if (sentence.role === "dies-return-next-end-step")
            return {
                ok: false,
                reason: '"When it dies this turn, return that card …" follows no chosen creature',
            };
        if (sentence.role === "choose-watched-creature") {
            // CR 601.2c — the announcement opens the effect, at most once.
            if (
                effects.length > 0 ||
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "a chosen creature to watch opens the effect",
                };
            chosenWatched = sentence;
            continue;
        }
        if (chosenSwap !== null) {
            if (
                sentence.role !== "swap-if-both-legal" ||
                sentence.noun !== chosenSwap.noun
            )
                return {
                    ok: false,
                    reason: "two chosen swap targets are not followed by the swap they feed",
                };
            effects.push({
                frames: [
                    {
                        frame: "sacrificeAndReturn",
                        sacrificed: chosenSwap.sacrificed,
                        returned: chosenSwap.returned,
                    },
                ],
            });
            chosenSwap = null;
            continue;
        }
        if (sentence.role === "swap-if-both-legal")
            return {
                ok: false,
                reason: '"If both targets are still legal" follows no pair of chosen swap targets',
            };
        if (sentence.role === "choose-swap-targets") {
            if (
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "chosen swap targets follow an unfinished sentence run",
                };
            chosenSwap = sentence;
            continue;
        }
        if (sentence.role === "pair-fight") {
            if (chosenPair === null)
                return {
                    ok: false,
                    reason: '"those creatures fight each other" follows no chosen pair of creatures',
                };
            // CR 701.14a — the two creatures the head announced, each named
            // by its own descriptor.
            const pair = chosenPair;
            effects.push({
                kind: "fight",
                creature: {
                    kind: "announced-by-descriptor",
                    requirement: pair.first.requirement,
                },
                other: {
                    kind: "announced-by-descriptor",
                    requirement: pair.second.requirement,
                },
            });
            chosenPair = null;
            continue;
        }
        if (sentence.role === "choose-target-pair") {
            // CR 601.2c — a spell's announcement: the one site a fixture
            // shows, opening the text, at most once.
            if (opts.site !== "spell")
                return {
                    ok: false,
                    reason: "a chosen target pair is read on a spell only",
                };
            if (
                effects.length > 0 ||
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "a chosen target pair opens the spell's text",
                };
            effects.push({
                frames: [
                    {
                        frame: "announceTargets",
                        targets: [sentence.first, sentence.second],
                    },
                ],
            });
            chosenPair = sentence;
            continue;
        }
        if (sentence.role === "choose-graveyard-card") {
            if (
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "a chosen graveyard card follows an unfinished sentence run",
                };
            chosenGraveyardCard = sentence;
            continue;
        }
        if (sentence.role === "choose-own-permanent") {
            if (
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "a chosen permanent follows an unfinished sentence run",
                };
            chosenOwnPermanent = sentence;
            continue;
        }
        if (sentence.role === "choose-card-type") {
            if (
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "a chosen card type follows an unfinished sentence run",
                };
            chosenCardType = sentence;
            continue;
        }
        if (sentence.role === "creature-damage-lock") {
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== "deal-damage" ||
                previous.creatureDamageLock === true ||
                previous.sourceIsPronoun === true ||
                previous.sourceIsActedOn !== undefined ||
                previous.to.kind !== "target" ||
                previous.to.requirement.type !== "any" ||
                (previous.to.requirement.count ?? 1) !== 1 ||
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                revealUntil !== null ||
                piles !== null ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: 'a creature damage lock follows no "deals damage to any target" sentence',
                };
            effects[effects.length - 1] = {
                ...previous,
                creatureDamageLock: true as const,
            };
            continue;
        }
        if (sentence.role === "excess-to-controller") {
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== "deal-damage" ||
                !takesExcessRider(previous, sentence.when) ||
                window !== null ||
                awaitingColorChoice ||
                restrictions.length > 0 ||
                revealUntil !== null ||
                piles !== null ||
                coinFlip.length > 0
            )
                return {
                    ok: false,
                    reason: "an excess damage rider follows no damage to one target creature it could divide",
                };
            effects[effects.length - 1] = {
                ...previous,
                excessToController: sentence.when,
            };
            continue;
        }
        if (sentence.role === "flashback-grant") {
            const coinFlipPending = flushCoinFlip();
            if (coinFlipPending !== null)
                return { ok: false, reason: coinFlipPending };
            if (window !== null)
                return {
                    ok: false,
                    reason: "a library look is not followed by where its cards go",
                };
            if (awaitingColorChoice)
                return {
                    ok: false,
                    reason: '"Choose a color." is not followed by an effect that reads the choice',
                };
            if (restrictions.length > 0)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            flashbackGrant = sentence;
            continue;
        }
        if (
            sentence.role === "choose-number" ||
            sentence.role === "coin-flip-series" ||
            sentence.role === "coin-flip-payoff" ||
            sentence.role === "coin-flip" ||
            sentence.role === "coin-flip-outcome" ||
            sentence.role === "coin-flip-until-loss" ||
            sentence.role === "coin-flip-won-payoff"
        ) {
            if (restrictions.length > 0)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            // A pending library window or "Choose a color." waits for the
            // sentence that FOLLOWS it; folding the series first would
            // silently reorder the effects.
            if (window !== null)
                return {
                    ok: false,
                    reason: "a library look is not followed by where its cards go",
                };
            if (awaitingColorChoice)
                return {
                    ok: false,
                    reason: '"Choose a color." is not followed by an effect that reads the choice',
                };
            coinFlip.push(sentence);
            continue;
        }
        const coinFlipRefused = flushCoinFlip();
        if (coinFlipRefused !== null)
            return { ok: false, reason: coinFlipRefused };
        if (sentence.role === "pay-variable-mana") {
            if (
                restrictions.length > 0 ||
                window !== null ||
                awaitingColorChoice ||
                revealUntil !== null ||
                piles !== null
            )
                return {
                    ok: false,
                    reason: "a variable payment follows an unfinished sentence run",
                };
            payVariable = sentence;
            continue;
        }
        if (sentence.role === "pay-fixed") {
            if (
                restrictions.length > 0 ||
                window !== null ||
                awaitingColorChoice ||
                revealUntil !== null ||
                piles !== null
            )
                return {
                    ok: false,
                    reason: "a mana payment follows an unfinished sentence run",
                };
            payFixed = sentence;
            continue;
        }
        if (awaitingColorChoice) {
            awaitingColorChoice = false;
            if (
                sentence.role !== "effect" ||
                sentence.effect.kind !== "choose-color-grant-protection" ||
                sentence.effect.ofYourChoice === true
            )
                return {
                    ok: false,
                    reason: '"Choose a color." is not followed by an effect that reads the choice',
                };
            if (restrictions.length > 0)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            effects.push(sentence.effect);
            continue;
        }
        if (sentence.role === "choose-color") {
            if (restrictions.length > 0)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            awaitingColorChoice = true;
            continue;
        }
        if (namedDig !== null) {
            if (sentence.role !== "exile-rest")
                return {
                    ok: false,
                    reason: "a named library reveal is not followed by where the rest goes",
                };
            effects.push({ kind: "dig-named-to-hand", count: namedDig.count });
            namedDig = null;
            nameRead = true;
            continue;
        }
        if (sentence.role === "named-dig") {
            if (!namePending)
                return {
                    ok: false,
                    reason: '"with that name" follows no "Choose a card name."',
                };
            namedDig = sentence;
            continue;
        }
        if (sentence.role === "exile-rest")
            return {
                ok: false,
                reason: '"Exile the rest." follows no named library reveal',
            };
        // CR 111.3 — the abilities belong to the token just created.
        if (sentence.role === "token-abilities") {
            // CR 111.3 — "Those tokens" are the ones the delayed trigger
            // before it creates, one per card it put into the graveyard.
            const delayed =
                sentences[sentences.indexOf(sentence) - 1]?.role ===
                "remain-exiled"
                    ? effects[effects.length - 1]
                    : undefined;
            if (
                delayed?.kind === undefined &&
                delayed?.remainExiled !== undefined
            ) {
                const perCard = sentence.plural
                    ? withQuotesOnToken(
                          delayed.remainExiled.perCard,
                          sentence.quotes
                      )
                    : null;
                if (perCard === null)
                    return {
                        ok: false,
                        reason: '"Those tokens have …" follows no token creation it could describe',
                    };
                effects[effects.length - 1] = {
                    ...delayed,
                    remainExiled: {
                        ...delayed.remainExiled,
                        perCard,
                        followUp: sentence.text,
                    },
                };
                continue;
            }
            const created =
                sentences[sentences.indexOf(sentence) - 1]?.role === "effect"
                    ? effects[effects.length - 1]
                    : undefined;
            const merged =
                created?.kind === "create-token" && "token" in created
                    ? withTokenQuotes(created, sentence.plural, sentence.quotes)
                    : null;
            if (merged === null)
                return {
                    ok: false,
                    reason: '"They have …" follows no token creation it could describe',
                };
            effects[effects.length - 1] = { kind: "create-token", ...merged };
            continue;
        }
        // CR 122.1h — the rider belongs to the permission just before it.
        if (sentence.role === "cast-this-way-finality") {
            const permission = effects[effects.length - 1];
            if (
                permission?.kind !== "graveyard-play" ||
                permission.forage === undefined ||
                permission.forage.finality
            )
                return {
                    ok: false,
                    reason: '"If you cast a spell this way, …" follows no graveyard cast permission',
                };
            effects[effects.length - 1] = {
                ...permission,
                forage: { finality: true },
            };
            continue;
        }
        if (sentence.role === "effect") {
            if (sentence.effect.kind === "name-card") {
                if (namePending)
                    return {
                        ok: false,
                        reason: "a second card name is chosen before the first is read",
                    };
                namePending = true;
            } else if (sentence.effect.kind === "named-card-reveal-gate") {
                // CR 201.2a — the gate compares the revealed card with the
                // pick: both must come from earlier sentences of this ability.
                if (
                    !namePending ||
                    !effects.some((e) => e.kind === "reveal-random-hand-card")
                )
                    return {
                        ok: false,
                        reason: '"If that card has the chosen name" follows no "Choose a card name, then reveal a card at random from your hand."',
                    };
                nameRead = true;
            } else if (sentence.effect.kind === "discard-named-from-hand") {
                if (!namePending)
                    return {
                        ok: false,
                        reason: '"with that name" follows no "Choose a card name."',
                    };
                nameRead = true;
            }
        }
        if (
            sentence.role === "top-card-window" ||
            sentence.role === "top-card-step"
        )
            return {
                ok: false,
                reason: "a sentence about the top card reached assembly unfolded",
            };
        if (sentence.role === "exile-until") {
            if (restrictions.length > 0 || window !== null || piles !== null)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            exileUntil = sentence;
            continue;
        }
        if (sentence.role === "exile-until-offer")
            return {
                ok: false,
                reason: "an offer to cast that card follows no exile-until walk",
            };
        if (revealUntil !== null) {
            if (sentence.role !== "reveal-until-route")
                return {
                    ok: false,
                    reason: "a reveal-until window is not followed by where its cards go",
                };
            effects.push({
                kind: "reveal-until",
                filter: revealUntil.filter,
                match: sentence.match,
                rest: sentence.rest,
            });
            revealUntil = null;
            continue;
        }
        if (sentence.role === "reveal-until") {
            if (restrictions.length > 0 || window !== null || piles !== null)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            revealUntil = sentence;
            continue;
        }
        if (sentence.role === "reveal-until-route")
            return {
                ok: false,
                reason: "a reveal-until routing follows no reveal-until window",
            };
        if (piles !== null) {
            if (piles.stage === "needs-picker") {
                if (sentence.role !== "pile-opponent-picks")
                    return {
                        ok: false,
                        reason: "a pile split is not followed by an opponent's pick",
                    };
                piles = {
                    count: piles.count,
                    stage: "ready",
                    form: piles.form,
                };
                continue;
            }
            if (
                sentence.role !== "pile-route" ||
                sentence.pronoun !==
                    (piles.form === "separates" ? "one" : "that")
            )
                return {
                    ok: false,
                    reason: "a pile division is not followed by where its piles go",
                };
            effects.push({
                kind: "divide-library-piles",
                count: piles.count,
                form: piles.form,
            });
            piles = null;
            continue;
        }
        if (window !== null && sentence.role === "pile-split") {
            // CR 701.20a — the piles are made of the window's cards, which only
            // a REVEAL puts in front of the opponent who splits them.
            if (!window.reveal)
                return {
                    ok: false,
                    reason: "a pile division of a look, not a reveal, is not in this grammar",
                };
            piles = { count: window.count, stage: "ready", form: "separates" };
            window = null;
            continue;
        }
        if (sentence.role === "pile-split-window") {
            if (restrictions.length > 0 || window !== null)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            piles = {
                count: sentence.count,
                stage: "needs-picker",
                form: "chooses",
            };
            continue;
        }
        if (
            sentence.role === "pile-split" ||
            sentence.role === "pile-opponent-picks" ||
            sentence.role === "pile-route"
        )
            return {
                ok: false,
                reason: "a pile sentence follows no revealed window it divides",
            };
        if (
            sentence.role === "effect" &&
            isManaValueLifeChange(sentence.effect) &&
            effects[effects.length - 1]?.kind === "reveal-top-to-hand"
        ) {
            // CR 608.2c — "its mana value" reads the card the sentence before
            // revealed; the pair is one effect. Behind any other sentence the
            // same words name a different object, so this fold does not apply.
            const previous = effects[effects.length - 1]!;
            if (
                previous.kind === "reveal-top-to-hand" &&
                previous.life === undefined
            ) {
                effects[effects.length - 1] = {
                    ...previous,
                    life: sentence.effect.action,
                };
                continue;
            }
        }
        if (window !== null) {
            // CR 608.2c — the three-sentence form: "them" in the pick is the
            // window, and the window is not routed until "Put the rest …".
            // "the milled cards" names no window.
            if (
                sentence.role === "among-pick" &&
                windowPick === null &&
                sentence.pick.milled !== true
            ) {
                windowPick = sentence.pick;
                continue;
            }
            if (sentence.role === "category-pick" && windowPick === null) {
                windowPick = { axis: sentence.axis };
                continue;
            }
            if (sentence.role === "among-reveal" && windowPick === null) {
                windowPick = {
                    revealed: sentence.pick,
                    awaits: "revealed-pick-offer",
                };
                continue;
            }
            // CR 608.2c — "it" in the offer and in its fallback is the card
            // the pick revealed, so the two follow it in the printed order.
            if (
                windowPick !== null &&
                "revealed" in windowPick &&
                windowPick.awaits !== "library-rest"
            ) {
                if (sentence.role !== windowPick.awaits)
                    return {
                        ok: false,
                        reason: "a card revealed from among them is not followed by where it goes",
                    };
                windowPick = {
                    revealed: windowPick.revealed,
                    awaits:
                        windowPick.awaits === "revealed-pick-offer"
                            ? "revealed-pick-unless-put"
                            : "library-rest",
                };
                continue;
            }
            let route: LibraryRouteIR;
            if (windowPick !== null) {
                // CR 401.4 — a pick that put its cards into the hand is
                // followed by where the REST go; a pick that only chose
                // (`color-pair`) by where the chosen cards AND the rest go.
                const expects =
                    "axis" in windowPick && windowPick.axis === "color-pair"
                        ? "chosen-route"
                        : "library-rest";
                if (sentence.role !== expects)
                    return {
                        ok: false,
                        reason:
                            expects === "chosen-route"
                                ? "a choice from among them is not followed by where the chosen cards and the rest go"
                                : "a pick from among them is not followed by where the rest go",
                    };
                const rest = (
                    sentence as Extract<
                        SentenceIR,
                        { role: "library-rest" | "chosen-route" }
                    >
                ).rest;
                route =
                    "axis" in windowPick
                        ? {
                              kind: "pick-per-category",
                              axis: windowPick.axis,
                              rest,
                          }
                        : "revealed" in windowPick
                          ? {
                                kind: "revealed-pick-offer",
                                pick: windowPick.revealed,
                                rest,
                            }
                          : {
                                kind: "pick-from-among",
                                pick: windowPick,
                                rest,
                            };
                windowPick = null;
            } else if (sentence.role === "library-route")
                route = sentence.route;
            else
                return {
                    ok: false,
                    reason: "a library look is not followed by where its cards go",
                };
            const folded = foldLibraryRoute(window, route);
            if (typeof folded === "string")
                return { ok: false, reason: folded };
            effects.push(folded);
            window = null;
            continue;
        }
        if (sentence.role === "among-pick") {
            // CR 608.2c + CR 400.2 — "them" after a mill is the cards it
            // milled; after anything else it names no set this grammar reads.
            const previous = effects[effects.length - 1];
            if (sentence.pick.to === "battlefield")
                return {
                    ok: false,
                    reason: '"You may put … from among them onto the battlefield" follows no look',
                };
            // A mill's pick takes one card; "up to two" or "any number of"
            // the milled cards is a pick count no fixture pins.
            if (
                sentence.pick.upTo !== undefined ||
                sentence.pick.anyNumber === true
            )
                return {
                    ok: false,
                    reason: "a plural pick from among milled cards is not in this grammar",
                };
            if (
                previous === undefined ||
                previous.kind !== "mill" ||
                previous.pick !== undefined ||
                previous.battlefieldPick !== undefined
            )
                return {
                    ok: false,
                    reason: '"from among them" follows no look, reveal or mill that put cards in view',
                };
            // "them" is plural: a mill of one card prints no set to pick from.
            if (previous.count.kind === "fixed" && previous.count.value === 1)
                return {
                    ok: false,
                    reason: '"from among them" follows a mill of a single card',
                };
            effects[effects.length - 1] = { ...previous, pick: sentence.pick };
            continue;
        }
        if (
            sentence.role === "among-reveal" ||
            sentence.role === "revealed-pick-offer" ||
            sentence.role === "revealed-pick-unless-put"
        )
            return {
                ok: false,
                reason: "a card revealed from among them follows no look at a library window",
            };
        if (sentence.role === "among-battlefield") {
            // CR 608.2c — "them" after a mill is the cards it milled.
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== "mill" ||
                previous.pick !== undefined ||
                previous.battlefieldPick !== undefined ||
                (previous.count.kind === "fixed" && previous.count.value === 1)
            )
                return {
                    ok: false,
                    reason: '"from among them" onto the battlefield follows no mill of several cards',
                };
            effects[effects.length - 1] = {
                ...previous,
                battlefieldPick: sentence.pick,
            };
            continue;
        }
        if (sentence.role === "category-pick")
            return {
                ok: false,
                reason: "a per-category pick follows no reveal of a library window",
            };
        if (sentence.role === "chosen-route")
            return {
                ok: false,
                reason: '"the chosen cards" follows no choice from a library window',
            };

        if (sentence.role === "exiled-card-offer") {
            // CR 608.2c — "the exiled card" is the find the chain before it
            // exiled; after anything else it names no card.
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                previous.exiledOffer !== undefined ||
                previous.play !== undefined ||
                previous.then !== undefined ||
                previous.frames.filter(
                    (frame) =>
                        frame.frame === "moveZone" &&
                        frame.object.kind === "pronoun" &&
                        frame.to.zone === "exile"
                ).length !== 1
            )
                return {
                    ok: false,
                    reason: '"the exiled card" follows no exile of a searched card',
                };
            effects[effects.length - 1] = {
                ...previous,
                exiledOffer: {
                    ...sentence.offer,
                    ...(sentence.gate !== undefined
                        ? { gate: sentence.gate }
                        : {}),
                },
            };
            continue;
        }
        if (sentence.role === "exiled-card-to-hand") {
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                previous.exiledOffer === undefined ||
                previous.exiledOffer.toHand !== undefined
            )
                return {
                    ok: false,
                    reason: '"if it wasn\'t cast this way" follows no offer to cast the exiled card',
                };
            effects[effects.length - 1] = {
                ...previous,
                exiledOffer: { ...previous.exiledOffer, toHand: true },
            };
            continue;
        }
        if (sentence.role === "choose-one-exiled") {
            // CR 608.2d — "them" is the cards the exile before it moved: one
            // exile of several cards, not yet chosen among.
            const previous = effects[effects.length - 1];
            const exiled =
                previous === undefined ? null : loneLibraryTopExile(previous);
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                exiled === null ||
                previous.play !== undefined ||
                previous.chooseOneExiled !== undefined ||
                exilesOneCard(exiled)
            )
                return {
                    ok: false,
                    reason: '"Choose one of them" follows no exile of several cards of a library',
                };
            effects[effects.length - 1] = {
                ...previous,
                chooseOneExiled: true as const,
            };
            continue;
        }
        if (sentence.role === "remain-exiled") {
            // CR 608.2c — "those cards" are the cards the impulse grant before
            // it let the controller play this turn; after anything else they
            // name no cards this grammar can bind. A permission outliving the
            // trigger would leave "remain exiled" cards still playable.
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                previous.play?.referent !== "several" ||
                previous.play.window !== "this-turn" ||
                previous.chooseOneExiled !== undefined ||
                previous.remainExiled !== undefined
            )
                return {
                    ok: false,
                    reason: '"if any of those cards remain exiled" follows no grant to play the exiled cards this turn',
                };
            effects[effects.length - 1] = {
                ...previous,
                remainExiled: sentence.remain,
            };
            continue;
        }
        if (sentence.role === "impulse-play") {
            // CR 608.2c — "that card" is the card the exile before it moved;
            // after anything else it names no card this grammar can bind.
            // CR 608.2d — behind "you may exile …" the grant belongs to the
            // option: declined, no card was exiled and "that card" names none.
            const wrapper = effects[effects.length - 1];
            const optional =
                wrapper?.kind === "optional" &&
                wrapper.player === undefined &&
                wrapper.then === undefined
                    ? wrapper
                    : null;
            const previous = optional === null ? wrapper : optional.effect;
            // "the exiled card" is the one a window split exiled, and only it.
            if (sentence.play.referent === "exiled-card") {
                if (
                    previous?.kind !== "look-distribute" ||
                    previous.route.kind !== "split-hand-bottom-exile" ||
                    previous.route.play !== undefined
                )
                    return {
                        ok: false,
                        reason: '"you may play the exiled card" follows no split of a library window',
                    };
                effects[effects.length - 1] = {
                    ...previous,
                    route: { ...previous.route, play: sentence.play.window },
                };
                continue;
            }
            const exiled =
                previous === undefined ? null : loneLibraryTopExile(previous);
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                previous.play !== undefined ||
                exiled === null
            )
                return {
                    ok: false,
                    reason: '"you may play that card" follows no exile of the top of a library',
                };
            // "that card" is singular: an exile of several cards, or of an
            // unprinted number, names no ONE card to grant. "those cards" is
            // plural: an exile of exactly one card names no set. A "Choose one
            // of them." in between makes the several exiled cards one chosen.
            const namesOne =
                previous.chooseOneExiled === true || exilesOneCard(exiled);
            if (sentence.play.referent === "one" && !namesOne)
                return {
                    ok: false,
                    reason: '"that card" follows an exile of other than one card',
                };
            if (sentence.play.referent === "several" && namesOne)
                return {
                    ok: false,
                    reason: '"those cards" follows an exile of one card',
                };
            const played = { ...previous, play: sentence.play };
            effects[effects.length - 1] =
                optional === null ? played : { ...optional, effect: played };
            continue;
        }
        if (sentence.role === "surveiled-card-to-hand") {
            const folded = withSurveiledCardToHand(
                effects[effects.length - 1],
                sentence.atMost
            );
            if (folded === null)
                return { ok: false, reason: SURVEILED_CARD_UNBOUND };
            effects[effects.length - 1] = folded;
            continue;
        }
        if (sentence.role === "cast-exile-rider") {
            // CR 614.1 — "that spell" is the one the grant before it lets the
            // controller cast; after anything else it names no spell.
            const riding = withCastExileRider(effects[effects.length - 1]);
            if (riding === null)
                return { ok: false, reason: CAST_EXILE_RIDER_UNBOUND };
            effects[effects.length - 1] = riding;
            continue;
        }
        if (sentence.role === "library-rest")
            return {
                ok: false,
                reason: '"Put the rest" follows no pick from a library window',
            };
        if (sentence.role === "library-look") {
            if (restrictions.length > 0)
                return {
                    ok: false,
                    reason: "an effect sentence follows an activation restriction",
                };
            window = sentence;
            continue;
        }
        if (sentence.role === "library-route")
            return {
                ok: false,
                reason: "a library routing follows no look at the top of a library",
            };
        if (sentence.role === "restriction") {
            if (opts.rejectRestrictions !== undefined)
                return { ok: false, reason: opts.rejectRestrictions };
            restrictions.push(...sentence.restrictions);
            continue;
        }
        if (restrictions.length > 0)
            return {
                ok: false,
                reason: "an effect sentence follows an activation restriction",
            };
        if (sentence.role === "hand-reveal") {
            handReveal = { player: sentence.player };
            continue;
        }
        if (sentence.role === "search-reveal-pile") {
            searchPile = {
                stage: "needs-chooser",
                count: sentence.count,
                ...(sentence.upTo ? { upTo: true as const } : {}),
                ...(sentence.distinctBy
                    ? { distinctBy: sentence.distinctBy }
                    : {}),
            };
            continue;
        }
        if (sentence.role === "hand-reveal-pick") {
            handReveal = { player: sentence.player, pick: sentence.pick };
            continue;
        }
        if (sentence.role === "optional-hand-cost") {
            optionalHandCost = sentence;
            continue;
        }
        if (sentence.role === "optional-sacrifice-cost") {
            optionalSacrificeCost = sentence;
            continue;
        }
        if (sentence.role === "optional-draw-additional") {
            drawTopdeck = {
                clause: sentence.text,
                count: sentence.count,
                max: null,
            };
            continue;
        }
        if (sentence.role === "instead") {
            const replaced = foldReplacement(effects, sentence);
            if (typeof replaced === "string")
                return { ok: false, reason: replaced };
            effects[effects.length - 1] = replaced;
            continue;
        }
        if (sentence.role === "mana-lifetime") {
            // CR 106.4 — "this mana" is the mana the sentence in front of it
            // added to "you": a plain fixed-pip deposit or "one mana of any
            // color", and nothing else this fold has a fixture for.
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== "add-mana" ||
                previous.thatPlayer === true ||
                previous.itsController === true ||
                previous.perSet !== undefined ||
                previous.persistsUntil !== undefined ||
                (previous.anyOneColor !== undefined &&
                    !(
                        previous.anyOneColor.kind === "fixed" &&
                        previous.anyOneColor.value === 1
                    ))
            )
                return {
                    ok: false,
                    reason: '"you don\'t lose this mana" follows no "Add …" it could extend',
                };
            effects[effects.length - 1] = {
                ...previous,
                persistsUntil: sentence.persistsUntil,
            };
            continue;
        }
        if (sentence.role === "add-mana-instead-if") {
            const previous = effects[effects.length - 1];
            if (
                previous === undefined ||
                previous.kind !== "add-mana" ||
                previous.thatPlayer === true ||
                previous.perSet !== undefined ||
                previous.anyOneColor !== undefined
            )
                return {
                    ok: false,
                    reason: '"Add … instead" follows no "Add …" it could replace',
                };
            effects[effects.length - 1] = {
                kind: "add-mana-instead-if",
                base: previous.mana,
                replacement: sentence.mana,
                condition: sentence.condition,
            };
            continue;
        }
        if (sentence.role === "kicked-bound-instead") {
            const previous = effects[effects.length - 1];
            if (previous === undefined)
                return {
                    ok: false,
                    reason: '"… instead" follows no effect it could replace',
                };
            const replaced = foldKickedBoundInstead(previous, sentence);
            if (typeof replaced === "string")
                return { ok: false, reason: replaced };
            effects[effects.length - 1] = replaced;
            continue;
        }
        if (sentence.role === "kicked-budget-instead") {
            const previous = effects[effects.length - 1];
            const shield =
                previous !== undefined &&
                "frames" in previous &&
                previous.frames.length === 1 &&
                previous.then === undefined &&
                previous.otherwise === undefined
                    ? previous.frames[0]
                    : undefined;
            if (shield?.frame !== "preventNextDamageDivided")
                return {
                    ok: false,
                    reason: '"prevent the next N damage this way instead" follows no divided prevention shield',
                };
            effects[effects.length - 1] = {
                kind: "replace-if-kicked",
                kicked: sentence.kicked,
                base: previous!,
                replacement: {
                    frames: [{ ...shield, amount: sentence.amount }],
                },
            };
            continue;
        }
        if (sentence.role === "promised-instead") {
            const previous = effects[effects.length - 1];
            // "Instead" replaces the instruction before it; with two in front
            // the clause does not say how many of them it stands in for.
            if (previous === undefined || effects.length !== 1)
                return {
                    ok: false,
                    reason: '"If the gift was promised, instead …" replaces the one effect before it',
                };
            effects[0] = {
                kind: "replace-if-kicked",
                kicked: { kind: "gift" },
                base: previous,
                replacement: sentence.replacement,
            };
            continue;
        }
        if (sentence.role === "kicked-instead") {
            const previous = effects[effects.length - 1];
            if (previous === undefined)
                return {
                    ok: false,
                    reason: '"… instead" follows no effect it could replace',
                };
            const replaced = foldKickedInstead(previous, sentence);
            if (typeof replaced === "string")
                return { ok: false, reason: replaced };
            effects[effects.length - 1] = replaced;
            continue;
        }
        if (
            sentence.role === "modifier" &&
            sentence.modifier.kind === "still-types"
        ) {
            const previous = effects[effects.length - 1];
            if (sentence.modifier.singular === true) {
                // CR 205.1b — "It's still a land." restates the type the
                // animated object's subject named ("This land", "target
                // land"): `restates`, set by `readOneAnimation`.
                if (
                    previous === undefined ||
                    previous.kind !== "animate" ||
                    previous.restates !== "land" ||
                    previous.retainsTypes === true
                )
                    return {
                        ok: false,
                        reason: '"It\'s still a <type>." follows no animation of that type',
                    };
                effects[effects.length - 1] = {
                    ...previous,
                    retainsTypes: true as const,
                };
                continue;
            }
            const swept =
                previous !== undefined &&
                previous.kind === "animate" &&
                previous.subject.kind === "mass"
                    ? previous.subject.select.filter?.type
                    : undefined;
            const named = [...sentence.modifier.types].sort();
            const sweptTypes = (
                swept === undefined
                    ? []
                    : Array.isArray(swept)
                      ? [...swept]
                      : [swept]
            ).sort();
            // CR 205.1b — "They're still lands" restates the swept set's own
            // types; a rider naming any other type keeps nothing that was asked.
            if (
                previous === undefined ||
                previous.kind !== "animate" ||
                previous.retainsTypes === true ||
                JSON.stringify(named) !== JSON.stringify(sweptTypes)
            )
                return {
                    ok: false,
                    reason: '"They\'re still <types>." follows no animation of those types',
                };
            effects[effects.length - 1] = {
                ...previous,
                retainsTypes: true as const,
            };
            continue;
        }
        if (
            sentence.role === "modifier" &&
            (sentence.modifier.kind === "exchange-fallback-sacrifice" ||
                sentence.modifier.kind === "resolves-if-target-illegal")
        ) {
            const previous = effects[effects.length - 1];
            const isFallback =
                sentence.modifier.kind === "exchange-fallback-sacrifice";
            if (
                previous === undefined ||
                previous.kind !== "exchange-control" ||
                (isFallback
                    ? previous.sacrificeUnlessExchanged === true
                    : previous.resolvesIfTargetIllegal === true)
            )
                return {
                    ok: false,
                    reason: isFallback
                        ? "\"If you don't or can't make an exchange\" follows no exchange of control"
                        : '"This ability still resolves" follows no exchange of control',
                };
            effects[effects.length - 1] = isFallback
                ? { ...previous, sacrificeUnlessExchanged: true as const }
                : { ...previous, resolvesIfTargetIllegal: true as const };
            continue;
        }
        if (
            sentence.role === "modifier" &&
            sentence.modifier.kind === "lose-abilities-countered-source"
        ) {
            const previous = effects[effects.length - 1];
            // Same guard as the destroy rider: only an untaxed counter of an
            // announced ability binds a source permanent.
            if (
                previous === undefined ||
                previous.kind !== "counter" ||
                previous.unlessPays !== undefined ||
                previous.subject.kind !== "target" ||
                !["ability", "any", "activated-ability"].includes(
                    previous.subject.requirement.spellStackKind ?? "spell"
                )
            )
                return {
                    ok: false,
                    reason: '"If an ability of … is countered this way" follows no counter of an ability',
                };
            effects[effects.length - 1] = {
                ...previous,
                losesAbilitiesOfCounteredSource: true as const,
            };
            continue;
        }
        if (
            sentence.role === "modifier" &&
            sentence.modifier.kind === "destroy-countered-source"
        ) {
            const previous = effects[effects.length - 1];
            // A rider that can never fire is a sentence we have misread: only
            // a counter whose target admits an ability binds a source, and a
            // taxed counter's rider would read a different condition.
            if (
                previous === undefined ||
                previous.kind !== "counter" ||
                previous.unlessPays !== undefined ||
                previous.subject.kind !== "target" ||
                !["ability", "any", "activated-ability"].includes(
                    previous.subject.requirement.spellStackKind ?? "spell"
                )
            )
                return {
                    ok: false,
                    reason: '"If a permanent\'s ability is countered this way" follows no counter of an ability',
                };
            effects[effects.length - 1] = {
                ...previous,
                destroysCounteredSource: true as const,
            };
            continue;
        }
        if (
            sentence.role === "modifier" &&
            sentence.modifier.kind === "shuffle-draw-per-hand-exile"
        ) {
            const folded = foldIntoSearchZones(
                effects[effects.length - 1],
                (search) =>
                    search.shuffle === true
                        ? null
                        : { ...search, shuffle: true, drawPerHandExile: true }
            );
            if (folded === null)
                return {
                    ok: false,
                    reason: '"That player shuffles, then draws a card for each card exiled from their hand this way." follows no search of a graveyard, hand, and library',
                };
            effects[effects.length - 1] = folded;
            continue;
        }
        if (sentence.role === "modifier") {
            const previous = effects[effects.length - 1];
            if (previous === undefined || previous.kind !== "destroy")
                return {
                    ok: false,
                    reason: '"It can\'t be regenerated." follows no destroy',
                };
            // CR 701.19c — "It" names ONE destroyed object. Behind a sweep or
            // an exact group of announced targets ("two target creatures") the
            // pronoun has no single referent, so folding it there would forbid
            // regeneration for a set the sentence never named; "They" is the
            // plural's own pronoun and, in turn, has no referent behind one
            // object. The number of the pronoun must match.
            const isPlural =
                previous.subject.kind === "mass" ||
                (previous.subject.kind === "target" &&
                    typeof previous.subject.requirement.count === "number" &&
                    previous.subject.requirement.count > 1);
            if (
                sentence.modifier.kind === "cant-be-regenerated" &&
                sentence.modifier.noun !== undefined &&
                (previous.subject.kind !== "target" ||
                    previous.subject.requirement.type !==
                        sentence.modifier.noun)
            )
                return {
                    ok: false,
                    reason: `"A ${sentence.modifier.noun.toLowerCase()} destroyed this way can't be regenerated." follows no destroy of one targeted ${sentence.modifier.noun.toLowerCase()}`,
                };
            if (
                isPlural !==
                (sentence.modifier.kind === "cant-be-regenerated" &&
                    sentence.modifier.plural === true)
            )
                return {
                    ok: false,
                    reason: isPlural
                        ? '"It can\'t be regenerated." follows several objects, not one'
                        : '"They can\'t be regenerated." follows one object, not several',
                };
            effects[effects.length - 1] = {
                ...previous,
                cantBeRegenerated: true,
            };
            continue;
        }
        if (sentence.role === "then-chain") {
            // CR 201.4 — a chain may open a card-name pick ("Choose a card
            // name, then reveal …"); it is read back like a bare one.
            if (sentence.effects.some((e) => e.kind === "name-card")) {
                if (namePending)
                    return {
                        ok: false,
                        reason: "a second card name is chosen before the first is read",
                    };
                namePending = true;
            }
            effects.push(...sentence.effects);
            continue;
        }
        // CR 608.2c — "exiled this way" is the exile of the sentence right
        // before it; whether that was announced graveyard cards is the
        // lowering's to check, on the moves it wrote.
        if (sentence.role === "exiled-creature-card-gate") {
            const previous = effects.pop();
            if (previous === undefined)
                return {
                    ok: false,
                    reason: '"exiled this way" follows no exile',
                };
            // A second "if" reads the same exiled card as the first.
            const read =
                previous.kind === undefined && previous.frames.length === 1
                    ? previous.frames[0]!
                    : undefined;
            const joins =
                read?.frame === "exiledCreatureCards" &&
                !read.each &&
                !sentence.each;
            effects.push({
                frames: [
                    joins
                        ? { ...read, gates: [...read.gates, sentence.gate] }
                        : {
                              frame: "exiledCreatureCards",
                              exile: previous,
                              each: sentence.each,
                              gates: [sentence.gate],
                          },
                ],
            });
            continue;
        }
        // CR 201.4 + CR 608.2c — a three-zone search's "that name" is the
        // pick of a "Choose a card name." before it, or the card the chain
        // of the sentence before exiled ("exile a card from an opponent's
        // graveyard. Then search its owner's …"): that chain and this search
        // are one chain, so the lowering reads the exiled pick's binding.
        if (
            sentence.effect.kind === undefined &&
            sentence.effect.frames.some((f) => f.frame === "searchZonesForName")
        ) {
            const search = sentence.effect.frames[0];
            if (
                sentence.effect.frames.length !== 1 ||
                search?.frame !== "searchZonesForName"
            )
                return {
                    ok: false,
                    reason: "a search of a graveyard, hand, and library shares its sentence with another instruction",
                };
            if (search.name === "chosen-name") {
                if (!namePending || nameRead)
                    return {
                        ok: false,
                        reason: '"with that name" follows no "Choose a card name."',
                    };
                nameRead = true;
                effects.push(sentence.effect);
                continue;
            }
            const folded = foldIntoChain(
                effects[effects.length - 1],
                (chain) => {
                    const last = chain.frames[chain.frames.length - 1];
                    return last?.frame === "moveZone" &&
                        last.object.kind === "opponent-graveyard-card"
                        ? { ...chain, frames: [...chain.frames, search] }
                        : null;
                }
            );
            if (folded === null)
                return {
                    ok: false,
                    reason: '"its owner\'s graveyard, hand, and library … with that name" follows no exile of a card from a graveyard',
                };
            effects[effects.length - 1] = folded;
            continue;
        }
        // CR 608.2c — "For each card exiled this way, search …" reads the
        // graveyard exile of the sentence before it, and nothing else.
        if (sentence.effect.kind === "exile-same-name-library-copies") {
            const previous = effects[effects.length - 1];
            if (
                previous?.kind !== "exile-graveyard" ||
                previous.exceptBasicLands !== true
            )
                return {
                    ok: false,
                    reason: '"For each card exiled this way, search … same name" follows no graveyard exile of the same player',
                };
            effects[effects.length - 1] = {
                kind: "exile-graveyard-and-library-copies",
                player: previous.player,
                shuffle: false,
            };
            continue;
        }
        // CR 701.38 — "Exile each permanent with the most votes or tied for
        // most votes." acts on the vote of the sentence before it and on
        // nothing else: the two chains are one chain, the vote's outcome
        // binding read by the frame after it.
        if (
            sentence.effect.kind === undefined &&
            sentence.effect.frames.some(
                (f) =>
                    f.frame === "moveZone" && f.object.kind === "vote-winners"
            )
        ) {
            const previous = effects[effects.length - 1];
            if (
                sentence.effect.frames.length !== 1 ||
                sentence.effect.continuation === true ||
                previous === undefined ||
                previous.kind !== undefined ||
                previous.frames[previous.frames.length - 1]?.frame !== "vote"
            )
                return {
                    ok: false,
                    reason: '"each permanent with the most votes" follows no vote',
                };
            effects[effects.length - 1] = {
                ...previous,
                frames: [...previous.frames, ...sentence.effect.frames],
            };
            continue;
        }
        // CR 701.24a — "Then that player shuffles." (the `shuffle` frame on
        // the target player, opened by the ". Then" connector) belongs to the
        // target library the sentence before searched; nothing else names it.
        if (
            sentence.effect.kind === undefined &&
            sentence.effect.frames.some(
                (f) => f.frame === "shuffle" && f.player === "that-player"
            )
        ) {
            const previous = effects[effects.length - 1];
            const bareShuffle =
                sentence.effect.frames.length === 1 &&
                sentence.effect.continuation === true;
            // CR 608.2c — or to the same-name library sweep before it.
            if (
                bareShuffle &&
                previous?.kind === "exile-graveyard-and-library-copies" &&
                !previous.shuffle
            ) {
                effects[effects.length - 1] = { ...previous, shuffle: true };
                continue;
            }
            // CR 701.24a — or to the three-zone name search before it.
            const searched = bareShuffle
                ? foldIntoSearchZones(previous, (search) =>
                      search.shuffle === true
                          ? null
                          : { ...search, shuffle: true }
                  )
                : null;
            if (searched !== null) {
                effects[effects.length - 1] = searched;
                continue;
            }
            if (
                !bareShuffle ||
                previous?.kind !== "search-target-library" ||
                previous.shuffle
            )
                return {
                    ok: false,
                    reason: '"Then that player shuffles." follows no search of a target library',
                };
            effects[effects.length - 1] = { ...previous, shuffle: true };
            continue;
        }
        // "The chosen color" names no pick without a "Choose a color."
        // sentence right before it; reaching this fold (rather than the
        // `awaitingColorChoice` one above) means it never got one.
        if (
            sentence.effect.kind === "choose-color-grant-protection" &&
            sentence.effect.ofYourChoice !== true
        )
            return {
                ok: false,
                reason: '"… protection from the chosen color" follows no "Choose a color."',
            };
        // CR 707.10c — "You may choose new targets for the copy." is the
        // offer of the copy the sentence right before it made, and of nothing
        // else: it folds into that lone `copyTargetSpell` frame.
        if (
            sentence.effect.kind === undefined &&
            isLoneFrame(sentence.effect, "chooseNewTargetsForCopy")
        ) {
            const previous = effects[effects.length - 1];
            if (
                previous !== undefined &&
                previous.kind === undefined &&
                isLoneFrame(previous, "copyNextCast")
            ) {
                const frame = previous.frames[0]!;
                if (
                    frame.frame === "copyNextCast" &&
                    frame.newTargets === undefined
                ) {
                    effects[effects.length - 1] = {
                        ...previous,
                        frames: [{ ...frame, newTargets: true }],
                    };
                    continue;
                }
            }
            const copy =
                previous !== undefined &&
                previous.kind === undefined &&
                isLoneFrame(previous, "copyTargetSpell")
                    ? previous.frames[0]!
                    : null;
            if (
                previous === undefined ||
                previous.kind !== undefined ||
                copy === null ||
                copy.frame !== "copyTargetSpell" ||
                copy.newTargets !== undefined
            )
                return {
                    ok: false,
                    reason: '"You may choose new targets for the copy." follows no copy of a target spell',
                };
            effects[effects.length - 1] = {
                ...previous,
                frames: [{ ...copy, newTargets: true }],
            };
            continue;
        }
        effects.push(sentence.effect);
    }
    const coinFlipRefused = flushCoinFlip();
    if (coinFlipRefused !== null) return { ok: false, reason: coinFlipRefused };
    if (flashbackGrant !== null)
        return {
            ok: false,
            reason: "a flashback grant is not followed by its flashback cost",
        };
    if (chosenGraveyardCard !== null)
        return {
            ok: false,
            reason: "a chosen graveyard card is not followed by the cast it feeds",
        };
    if (chosenOwnPermanent !== null)
        return {
            ok: false,
            reason: "a chosen permanent is not followed by the copy it feeds",
        };
    if (chosenCardType !== null)
        return {
            ok: false,
            reason: "a chosen card type is not followed by the sweep it feeds",
        };
    if (chosenSwap !== null)
        return {
            ok: false,
            reason: "two chosen swap targets are not followed by the swap they feed",
        };
    if (chosenPair !== null)
        return {
            ok: false,
            reason: "a chosen target pair is not followed by the fight it feeds",
        };
    if (combatDamageWatch)
        return {
            ok: false,
            reason: "a watched creature's exile is not followed by its return",
        };
    if (chosenWatched !== null)
        return {
            ok: false,
            reason: "a chosen creature is not followed by the dies watch it feeds",
        };
    if (chosenPlayer !== null)
        return {
            ok: false,
            reason: 'a chosen target player is not followed by its branch and "Otherwise"',
        };
    if (payVariable !== null)
        return {
            ok: false,
            reason: '"You may pay {X}" is the last sentence and feeds no effect',
        };
    if (payFixed !== null)
        return {
            ok: false,
            reason: '"You may pay {cost}" is the last sentence and feeds no effect',
        };
    if (window !== null)
        return {
            ok: false,
            reason: "a library look is not followed by where its cards go",
        };
    if (firstPlayerReveal !== null)
        return {
            ok: false,
            reason: "a player's choice of an opposing player is not followed by their optional reveal and its routing",
        };
    if (exileUntil !== null)
        return {
            ok: false,
            reason: "an exile-until walk is not followed by the offer to cast its card",
        };
    if (revealUntil !== null || piles !== null)
        return {
            ok: false,
            reason: "a library reveal is not followed by where its cards go",
        };
    if (namedDig !== null)
        return {
            ok: false,
            reason: "a named library reveal is not followed by where the rest goes",
        };
    if (handReveal !== null)
        return {
            ok: false,
            reason: "a revealed hand is not followed by the card chosen from it and where it goes",
        };
    if (ownerMayPlay)
        return {
            ok: false,
            reason: "an owner's play permission is the last sentence, with no tax on it",
        };
    if (searchPile !== null)
        return {
            ok: false,
            reason: "a searched and revealed pile is not followed by who picks from it, where its cards go and the shuffle",
        };
    if (optionalHandCost !== null)
        return {
            ok: false,
            reason: '"You may exile a card from your hand" is the last sentence and gates no effect',
        };
    if (optionalSacrificeCost !== null)
        return {
            ok: false,
            reason: '"may sacrifice a land of their choice" is the last sentence and gates no effect',
        };
    if (drawTopdeck !== null)
        return {
            ok: false,
            reason: '"You may draw additional cards" is not followed by the pick among the cards drawn this turn and its price',
        };
    if (namePending && !nameRead)
        return {
            ok: false,
            reason: "a chosen card name is never read back",
        };
    const chosenNumber = chosenNumberRefusal(effects);
    if (chosenNumber !== null) return { ok: false, reason: chosenNumber };
    if (landTypePick)
        return {
            ok: false,
            reason: "a pick of a land of each basic land type is the last sentence and returns nothing",
        };
    if (pairHead || pairAwaitingOther)
        return {
            ok: false,
            reason: "a pair controlled by the same player is the last sentence and its fate is never named",
        };
    if (awaitingColorChoice)
        return {
            ok: false,
            reason: '"Choose a color." is the last sentence and reads no effect',
        };
    if (actedOnSearch !== null)
        return {
            ok: false,
            reason: '"…, its controller searches their library for …" is the last sentence and puts the find nowhere',
        };
    if (loneSearch !== null)
        return {
            ok: false,
            reason: '"Search your library for …" is the last sentence and puts the find nowhere',
        };
    // CR 118.12 — a payment is a cost whose consequence the next sentence
    // states; one left without it pays for nothing.
    if (
        effects.some(
            (e) =>
                e.kind === undefined &&
                e.frames.some((f) => f.frame === "pay") &&
                (e.otherwise === undefined || e.delayed === undefined)
        )
    )
        return {
            ok: false,
            reason: '"Pay {cost}" is read only as a delayed upkeep payment followed by "If you don\'t, …"',
        };
    // CR 603.7a — a sentence after the cast watch would be part of the delayed
    // ability's text, which its one-sentence body does not carry.
    if (
        effects
            .slice(0, -1)
            .some(
                (e) =>
                    e.kind === undefined &&
                    isLoneFrame(e, "untilNextTurnEndCastTrigger")
            )
    )
        return {
            ok: false,
            reason: '"Until the end of your next turn, whenever you cast a spell, …" is not the last sentence',
        };
    if (effects.length === 0)
        return { ok: false, reason: `the ${opts.site} has no effect sentence` };
    return { ok: true, effects, restrictions };
}

/**
 * "Exile that card." — read by the moveZone Verb Frame as a zone change of the
 * CR 400.7e zone-change anaphora (Planar Void's "exile that card"); behind a
 * pick from a revealed hand the same words name the picked card, so
 * `assembleSentences` folds them into the pick's exile route there and
 * nowhere else.
 */
function isExileThatCard(sentence: SentenceIR): boolean {
    if (sentence.role !== "effect" || sentence.effect.kind !== undefined)
        return false;
    const frames = sentence.effect.frames;
    if (frames.length !== 1) return false;
    const frame = frames[0]!;
    return (
        frame.frame === "moveZone" &&
        frame.object.kind === "subject" &&
        frame.object.subject.kind === "that-card" &&
        frame.to.zone === "exile"
    );
}

/** CR 119.3 — "You lose life equal to its mana value" / "You gain life equal to
 *  that card's mana value": the tail of a reveal-top-to-hand. */
function isManaValueLifeChange(
    effect: EffectSentenceIR
): effect is Extract<EffectSentenceIR, { kind: "life" }> {
    return (
        effect.kind === "life" &&
        effect.player.kind === "you" &&
        effect.amount.kind === "acted-on-characteristic" &&
        (effect.amount.noun === "it" || effect.amount.noun === "card") &&
        effect.amount.characteristic === "manaValue"
    );
}

/**
 * Pair a window with its routing, or name why the pair is not one form.
 *
 * Only the two pairings the corpus prints are one effect: "revealed this way"
 * reads back a REVEAL (CR 701.20a), and "<N> of them" picks from a private
 * LOOK. The crossed pairs are refused rather than lowered to whichever half
 * came first, because a reveal the routing does not mention and a routing that
 * names a reveal that never happened are both a sentence we have misread.
 */
function foldLibraryRoute(
    window: Extract<SentenceIR, { role: "library-look" }>,
    route: LibraryRouteIR
): EffectSentenceIR | string {
    if (
        (route.kind === "all-of-subtype" ||
            route.kind === "all-of-type" ||
            route.kind === "all-of-chosen-type") &&
        !window.reveal
    )
        return '"revealed this way" follows a look, not a reveal (CR 701.20a)';
    if (route.kind === "all-of-chosen-type" && route.types.length === 0)
        return '"the chosen type" follows no chosen card type (CR 608.2d)';
    if (route.kind === "take" && window.reveal)
        return "a pick from a revealed window is not in this grammar";
    // CR 701.20e — "one of them" three times splits a private look of exactly
    // three cards; a reveal or another width is a form no fixture pins.
    if (route.kind === "split-hand-bottom-exile") {
        if (window.reveal)
            return "a split of a revealed window is not in this grammar";
        if (window.count.kind !== "fixed" || window.count.value !== 3)
            return '"one of them" to each of three places splits a window of three cards';
    }
    // CR 701.20a — a revealed window's cards are already shown, so none is
    // left to reveal from it.
    if (route.kind === "revealed-pick-offer" && window.reveal)
        return '"you may reveal" picks from a window that was looked at, not revealed';
    // CR 701.20a — a revealed window's cards are all shown, so its pick is a
    // plain "put"; a look's pick shows the one card taken ("reveal it"). The
    // crossed pairs — a second reveal, and a private pick no fixture pins —
    // are refused.
    // CR 110.1 — a pick onto the battlefield shows its card by putting it
    // there; only a looked-at window has a fixture.
    // CR 608.2c — the mandatory pick ("Put a land card from among them onto
    // the battlefield … and the rest …") reads a REVEALED window only; a "You
    // may" or "up to two" pick onto the battlefield a looked-at one only.
    if (route.kind === "pick-from-among" && route.mandatory === true) {
        if (!window.reveal)
            return "a mandatory pick onto the battlefield follows a look, not a reveal";
    } else if (
        route.kind === "pick-from-among" &&
        route.pick.to === "battlefield"
    ) {
        if (window.reveal)
            return "a pick onto the battlefield from a revealed window is not in this grammar";
    } else if (
        route.kind === "pick-from-among" &&
        window.reveal === route.pick.reveal
    )
        return window.reveal
            ? '"reveal it" picks from a window that was looked at, not revealed'
            : "a pick from a looked-at window reveals the card it takes";
    // CR 701.20a — every per-category pick reads a REVEALED window ("the
    // revealed cards", or "them" after a reveal); a look is a form no fixture
    // pins.
    if (
        route.kind === "pick-per-category" &&
        route.rest !== "bottom-random-order"
    )
        return "a per-category pick of a revealed window is read only with the rest on the bottom in a random order";
    if (route.kind === "pick-per-category" && !window.reveal)
        return "a per-category pick follows a look, not a reveal (CR 701.20a)";
    if (
        route.kind === "take" &&
        route.other === true &&
        !(
            window.count.kind === "fixed" &&
            route.count.kind === "fixed" &&
            window.count.value === route.count.value + 1
        )
    )
        return '"the other" names the single card left of a two-card window, or of a three-card one that keeps two';
    return {
        kind: "look-distribute",
        reveal: window.reveal,
        count: window.count,
        route,
    };
}

// ── Subjects ───────────────────────────────────────────────────────────────

/**
 * A subject phrase: the source, an announced target, or a named player.
 *
 * The three are disjoint by their opening words, so this is a cascade rather
 * than an `oneOf` — but each branch is still all-consuming (`isSelfPhrase` is
 * an exact table lookup; `targetFilterRule` and `playerRefRule` consume their
 * whole span).
 */
/** CR 608.2c — the nouns naming back an announced permanent by its type
 *  (`announced-by-type`); "that creature" is `that-creature`, which a head
 *  may answer too. */
const THAT_PERMANENT_NOUNS: ReadonlyMap<string, CardType | null> = new Map<
    string,
    CardType | null
>([
    ["that permanent", null],
    ["that artifact", "Artifact"],
    ["that enchantment", "Enchantment"],
    ["that land", "Land"],
    ["that planeswalker", "Planeswalker"],
]);
/** CR 608.2c — the plural nouns naming back a whole set (`that-group`). */
const THOSE_PERMANENT_NOUNS: ReadonlyMap<string, CardType | null> = new Map<
    string,
    CardType | null
>([
    ["those permanents", null],
    ["those creatures", "Creature"],
    ["those artifacts", "Artifact"],
    ["those lands", "Land"],
]);

/** CR 608.2c — "each of those creatures", "they each": the same set, each
 *  member named on its own. */
const EACH_OF_GROUP = /^(?:each of (.+)|(.+) each)$/;

/** CR 608.2c — a phrase naming back the set an earlier sentence acted on, or
 *  `null`. The ONE reader of it: `subjectRule` and `groupSubject` both ask. */
function thatGroupSubject(probe: string): SubjectIR | null {
    const each = probe.match(EACH_OF_GROUP);
    const phrase = each === null ? probe : (each[1] ?? each[2])!;
    if (phrase === "them" || phrase === "they")
        return { kind: "that-group", noun: null, pronoun: true };
    const noun = THOSE_PERMANENT_NOUNS.get(phrase);
    return noun === undefined ? null : { kind: "that-group", noun };
}

/** The object pronoun, lowercase (see `subjectRule`): "it" and its gendered spellings. */
const OBJECT_PRONOUNS: ReadonlySet<string> = new Set(["it", "him", "her"]);

export const subjectRule: Rule<SubjectIR> = rule<SubjectIR>(
    "subject",
    (span, ctx) => {
        // A subject that OPENS its sentence is capitalised ("Target creature gets
        // …"), the same subject mid-sentence is not ("… deals 1 damage to target
        // creature"). Only the first letter differs, and only for the FUNCTION
        // words this grammar dispatches on — every capital that carries meaning (a
        // CR 205.3 subtype) sits later in the phrase and is left alone.
        const probe = uncapitalise(span);
        if (isSelfPhrase(probe)) return ok({ kind: "self" as const });
        if (probe === "that card") return ok({ kind: "that-card" as const });
        if (probe === "that creature")
            return ok({ kind: "that-creature" as const });
        const typed = THAT_PERMANENT_NOUNS.get(probe);
        if (typed !== undefined)
            return ok({ kind: "announced-by-type" as const, noun: typed });
        const group = thatGroupSubject(probe);
        if (group !== null) return ok(group);
        // CR 120.3 — read as ONE exact phrase, not a general coordination of
        // two subjects: the grammar has no "X and Y" combinator, and widening
        // to one would read neighbours no fixture covers (e.g. "each
        // opponent and each creature they control").
        if (probe === EACH_CREATURE_AND_EACH_PLAYER)
            return ok({ kind: "each-creature-and-player" as const });
        if (EACH_OPPONENT_AND_THEIR_CREATURES.has(probe))
            return ok({ kind: "each-opponent-and-their-creatures" as const });
        // CR 608.2h — the pronoun, in its two reachable spellings.
        //
        // `{it}` is the marker `objectPronounListRule` writes over the
        // SENTENCE-LEADING "It" of a site's FIRST sentence, where the slot has
        // already checked the head names a referent at all.
        //
        // The bare, LOWERCASE word is the same pronoun sitting in an object
        // position INSIDE a sentence ("this enchantment deals 2 damage to
        // it"), which no rewrite reaches. The case is load-bearing, not
        // incidental: a capitalised "It" here would be a LATER sentence's
        // subject, whose antecedent is the object the sentence before it named
        // and not the site's ("… put a +1/+1 counter on target creature you
        // control. It gains lifelink") — so that one stays unread, exactly as
        // it was before this branch existed.
        //
        // "him" / "her" are the gendered spellings of that object "it"
        // (issue #7627): same position, same referent. Read only as the WHOLE
        // phrase, so "her" here is the object case; the possessive ("her
        // controller") is a different word in a different position and is
        // not read.
        if (probe === PRONOUN_MARKER || OBJECT_PRONOUNS.has(span))
            return ok({ kind: "pronoun" as const });
        if (probe === ANNOUNCED_PRONOUN_MARKER)
            return ok({ kind: "announced-pronoun" as const });
        // CR 115.1 + CR 608.2c — "the creature you control", the target the
        // same spell announced as "target creature you control", named again
        // by its descriptor. The one printed phrase only; which group it
        // names is the lowering's to find (`announced-by-descriptor`).
        if (probe === ANNOUNCED_OWN_CREATURE) {
            const requirement = targetFilterRule.run(
                `target ${ANNOUNCED_OWN_CREATURE.slice("the ".length)}`,
                ctx
            );
            if (!requirement.ok) return requirement;
            return ok({
                kind: "announced-by-descriptor" as const,
                requirement: requirement.value,
            });
        }
        // CR 115.3 — "Another target creature …" is an ordinary target phrase
        // under an EXCLUSION the sentence alone cannot resolve (see
        // `SubjectIR`), so the head is peeled off here and the rest is read by
        // the one target rule. The word is kept as a marker, never dropped: a
        // dropped "another" is a spell that may name one creature twice.
        const another = probe.startsWith(ANOTHER_HEAD);
        const phrase = another ? probe.slice("another ".length) : probe;
        // CR 601.2c — the "up to N target …" heads are `targetFilterRule`'s
        // own; `opensTargetPhrase` is the single list both dispatch on.
        if (opensTargetPhrase(phrase)) {
            const requirement = targetFilterRule.run(phrase, ctx);
            if (!requirement.ok) return requirement;
            return ok({
                kind: "target" as const,
                requirement: requirement.value,
                ...(another ? { another: true as const } : {}),
                ...(!another && opensOtherTargetPhrase(phrase)
                    ? { other: true as const }
                    : {}),
            });
        }
        const player = playerRefRule.run(span, ctx);
        if (player.ok)
            return ok({ kind: "player" as const, player: player.value });
        return fail(`"${span}" is not a subject this grammar knows`, span);
    }
);

/**
 * CR 303.4b — "Enchanted creature" as the subject of an Aura's own ability.
 *
 * Deliberately NOT a branch of {@link subjectRule}: that rule is every verb's
 * and every site's, and a verb nobody has shown it to (fights, deals damage,
 * phases out) would start reading a phrase it has no fixture for. The two
 * verbs the corpus prints it under — the pump and the keyword grant — ask for
 * it here, and only where the activated slot said the site is an Aura's
 * (`ParseContext.auraHost`); anything else returns `null` and falls through to
 * `subjectRule`'s refusal, under the gap key it already had.
 */
export function hostSubject(
    span: string,
    ctx: unknown,
    sites: readonly HostSite[] = ACTIVATED_ONLY
): RuleResult<SubjectIR> | null {
    if (uncapitalise(span) !== "enchanted creature") return null;
    const context = ctx as ParseContext;
    const at: HostSite | null =
        context.auraHost === true
            ? "activated"
            : context.auraTriggerHost === true
              ? "triggered"
              : null;
    if (at === null || !sites.includes(at)) return null;
    return ok({ kind: "host" as const });
}

/**
 * CR 303.4b / CR 301.5a — whether a sentence names the source's attachment
 * host ANYWHERE in its IR: a verb's subject, a damage recipient, a zone
 * change's object, an optional's or a conjunction's inner sentence. Walked
 * structurally, so a new place the host is read can never be missed by the
 * guards that refuse it where `$host` (seeded from the live attachment) would
 * be gone — a cost that removes the Aura, a trigger on the source's own
 * departure.
 */
export function namesHost(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(namesHost);
    if (value === null || typeof value !== "object") return false;
    if ((value as { kind?: unknown }).kind === "host") return true;
    return Object.values(value).some(namesHost);
}

/** The two Aura ability sites "enchanted creature" may be read at: the
 *  activated slot's (`auraHost`) and the triggered slot's (`auraTriggerHost`). */
export type HostSite = "activated" | "triggered";
const ACTIVATED_ONLY: readonly HostSite[] = ["activated"];
const TRIGGERED_ONLY: readonly HostSite[] = ["triggered"];
const EITHER_SITE: readonly HostSite[] = ["activated", "triggered"];

/**
 * CR 301.5a — "equipped creature" as the object of an Equipment's own
 * triggered ability: the creature the source is attached to. Like
 * {@link hostSubject}, deliberately NOT a branch of {@link subjectRule}; only
 * the counters verb asks for it, and only where the triggered slot said the
 * site is a non-creature Equipment's (`ParseContext.equipmentHost`).
 */
function equippedHostSubject(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    if (uncapitalise(span) !== "equipped creature") return null;
    if ((ctx as ParseContext).equipmentHost !== true) return null;
    return ok({ kind: "host" as const });
}

/**
 * CR 608.2d — "a creature you control" as the object of the counters verb: ONE
 * untargeted permanent of the controller's, picked as the effect applies.
 * Like {@link equippedHostSubject}, deliberately NOT a branch of
 * {@link subjectRule}; only the counters verb asks for it. A phrase that is
 * not one own permanent ("two creatures you control") is not this reader's.
 */
function ownPermanentChoiceSubject(
    span: string,
    sentence: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    // A phrase the reader refuses falls through to `subjectRule`, which
    // keeps the refusal it always gave.
    const filter = readOwnPermanentChoice(span, ctx);
    if (filter === null || !filter.ok) return null;
    return ok({
        kind: "own-permanent-choice" as const,
        filter: filter.value,
        prompt: `${sentence}.`,
    });
}

/** CR 701.26a — "Tap an untapped creature you control" / "two untapped
 *  creatures you control" / "another untapped Citizen you control". */
const TAP_OWN_UNTAPPED = /^Tap (\S+) (untapped .+ you control)$/;

/**
 * CR 608.2d + CR 701.26a — the controller's untapped permanents an instruction
 * taps, picked as the effect applies. Only an untapped permanent can be tapped,
 * and the printed "untapped" is the pick's own filter. Null for any other span.
 */
function ownUntappedChoiceSubject(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    const match = span.match(TAP_OWN_UNTAPPED);
    if (match === null) return null;
    const quantity = match[1]!;
    const count = /^(?:an?|another)$/.test(quantity)
        ? 1
        : readNumberWord(quantity);
    if (count === null || count < 1)
        return fail(`"${quantity}" is not a count`, span);
    const descriptor = descriptorRule.run(match[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    const { tapped, plural, excludeSubtypes, ...own } = descriptor.value;
    if (
        tapped !== "untapped" ||
        (plural === true) !== count > 1 ||
        (excludeSubtypes?.length ?? 0) > 1
    )
        return fail(`"${match[2]}" disagrees with "${quantity}"`, span);
    const filter = ownPermanentChoiceFilterFromDescriptor(own);
    if (!filter.ok) return filter;
    return ok({
        kind: "own-permanent-choice" as const,
        filter: {
            ...filter.value,
            // CR 205.3m — "non-Human creature".
            ...(excludeSubtypes === undefined
                ? {}
                : { excludeSubtype: excludeSubtypes[0]! }),
            tapped: false,
            ...(quantity === "another" ? { excludeSource: true } : {}),
        },
        prompt: `${span}.`,
        count,
    });
}

/** A target requirement's card types, the one-type spelling widened. */
function requirementTypes(requirement: TargetRequirement): readonly string[] {
    return Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
}

/**
 * CR 701.3a — the card types the SOURCE may be attached to: an Aura enchants
 * what its Enchant line names, read only when that line is a bare type
 * ("Enchant creature") so that every permanent of the type is one the Aura
 * could enchant. A qualified Enchant line ("Enchant creature you control") is
 * refused: CR 701.3b leaves an Aura attached to an illegal object where it is,
 * and the `attach` Op checks no enchant restriction to make it so.
 *
 * CR 301.5 — an Equipment is attached to a creature and to nothing else
 * (issue #7215, once its "Equip {N}" line parsed). An Equipment that is also
 * a creature can equip only through reconfigure (CR 301.5c), whose own two
 * abilities the keyword line lowers; no fixture pins this clause's attach on
 * one, so it is refused.
 */
function attachableTypes(
    ctx: ParseContext
): { ok: true; value: readonly string[] } | { ok: false; reason: string } {
    if (ctx.typeLine.subtypes.includes("Equipment")) {
        if (ctx.typeLine.types.includes("Creature"))
            return {
                ok: false,
                reason: "an Equipment creature attaches only through reconfigure (CR 301.5c)",
            };
        return { ok: true, value: ["Creature"] };
    }
    if (!ctx.typeLine.subtypes.includes("Aura"))
        return {
            ok: false,
            reason: "only an Aura's or an Equipment's attach is read",
        };
    const enchant = (ctx.card.oracleText ?? "")
        .split("\n")
        .filter((line) => line.startsWith(ENCHANT_HEAD));
    if (enchant.length !== 1)
        return { ok: false, reason: "the Aura has no single Enchant line" };
    const descriptor = descriptorRule.run(
        enchant[0]!.slice(ENCHANT_HEAD.length),
        ctx
    );
    if (!descriptor.ok)
        return { ok: false, reason: "the Aura's Enchant line is not read" };
    const requirement = targetRequirementFromDescriptor(descriptor.value);
    if (
        !requirement.ok ||
        Object.keys(requirement.value).some(
            (key) => key !== "type" && key !== "count"
        )
    )
        return {
            ok: false,
            reason: "the Aura's Enchant line is qualified beyond a card type",
        };
    return { ok: true, value: requirementTypes(requirement.value) };
}

/**
 * ONE announced permanent on the battlefield — the object of a verb whose Op
 * acts on a permanent and nothing else (gain control, attach). A spell, a
 * player, a card in another zone or a multi-target group is refused here,
 * not left for the Op to ignore at resolution.
 */
function permanentTarget(
    span: string,
    ctx: unknown,
    /** CR 115.1 — "Choose two target creatures.": a group is announced too.
     *  CR 601.2c — `"up-to-one"`: one optional target, nothing chosen being a
     *  verb with no object. */
    group: boolean | "up-to-one" = false
): RuleResult<SubjectIR> {
    const subject = subjectRule.run(span, ctx);
    if (!subject.ok) return subject;
    const value = subject.value;
    if (value.kind !== "target")
        return fail(`"${span}" is not an announced target`, span);
    const { requirement } = value;
    const types = requirementTypes(requirement);
    if (
        requirement.zone !== undefined ||
        (requirement.count !== 1 &&
            group !== true &&
            !(group === "up-to-one" && isUpToOneTarget(requirement.count))) ||
        !types.every((t) => (PERMANENT_TYPES as readonly string[]).includes(t))
    )
        return fail(`"${span}" is not one target permanent`, span);
    return subject;
}

/**
 * The subject of a verb that can act on a SWEEP: a mass subject when the span
 * opens on "all"/"each" (CR 110.1), else the ordinary subject.
 *
 * The two openings are disjoint with every ordinary subject — `subjectRule`
 * knows "target …", the source phrases and the player table, none of which
 * starts with either word — so this is a cascade, not a choice.
 */
export function sweepableSubject(span: string, ctx: unknown) {
    const xTargets = xTargetsSubject(span, ctx);
    if (xTargets !== null) return xTargets;
    const probe = uncapitalise(span);
    if (probe.startsWith("all ") || probe.startsWith("each ")) {
        const mass = massSubjectRule.run(probe, ctx);
        return mass.ok
            ? ok({ kind: "mass" as const, ...mass.value } as SubjectIR)
            : mass;
    }
    return subjectRule.run(span, ctx);
}

/** CR 601.2c — the head of an X-wide target group. */
const X_TARGETS_HEAD = "X target ";
/** CR 601.2c — "each of up to N target <plural>", a printed-width group. */
const EACH_OF_UP_TO_TARGETS = /^each of up to (\S+) target (.+)$/;

/**
 * CR 601.2c — "each of up to N target <plural permanent
 * descriptor>": a group of zero to N announced permanents, the verb applied
 * to each one (`target-group`, the printed width). `null` = another subject.
 * Battlefield permanents only, like the X-wide group.
 */
export function eachOfTargetsSubject(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    const head = span.match(EACH_OF_UP_TO_TARGETS);
    if (head === null) return null;
    const width = readNumberWord(head[1]!);
    if (width === null || width < 2)
        return fail(`"up to ${head[1]}" is not a group width`, span);
    const descriptor = targetDescriptorRule.run(head[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.card === true || descriptor.value.zone !== undefined)
        return fail(
            "a target group is read over battlefield permanents only",
            span
        );
    const requirement = targetRequirementFromDescriptor(descriptor.value, {
        min: 0,
        max: width,
    });
    if (!requirement.ok) return requirement;
    return ok({
        kind: "target-group" as const,
        requirement: requirement.value,
    } satisfies SubjectIR);
}

/**
 * CR 601.2c + CR 107.3a — "X target <plural permanent descriptor>": the group
 * whose width the cast's X defines (`target-group`). `null` = another subject.
 * Battlefield permanents, or cards in YOUR graveyard ("X target creature cards
 * from your graveyard"), which only the return to the battlefield reads
 * (`lowerGroupReturn`); every other verb refuses the graveyard group.
 */
export function xTargetsSubject(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    if (!span.startsWith(X_TARGETS_HEAD)) return null;
    const descriptor = targetDescriptorRule.run(
        foldDistributedBound(span.slice(X_TARGETS_HEAD.length)),
        ctx
    );
    if (!descriptor.ok) return descriptor;
    const requirement = targetRequirementFromDescriptor(descriptor.value, "X");
    if (!requirement.ok) return requirement;
    const inYourGraveyard =
        requirement.value.zone === "graveyard" &&
        requirement.value.controller === "you";
    if (
        !inYourGraveyard &&
        (descriptor.value.card === true || descriptor.value.zone !== undefined)
    )
        return fail(
            "an X-wide target group is read over battlefield permanents or cards in your graveyard",
            span
        );
    return ok({
        kind: "target-group" as const,
        requirement: requirement.value,
    } satisfies SubjectIR);
}

const EACH_CREATURE_TARGET_PLAYER_CONTROLS =
    "each creature target player controls";

/**
 * CR 122.1 — the sweeps a counter put reads: "each <permanent> that entered
 * this turn" (CR 400.7), "each [other] <permanent> you control" and "each
 * creature target player controls". `null` = another subject.
 */
export function counterSweep(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> | null {
    // CR 115.1 — an announced player's creatures (Twisted Fates):
    // read as one exact phrase, the only noun a fixture answers. The player
    // slot is the lowering's to allocate, so the selector names no controller.
    if (span === EACH_CREATURE_TARGET_PLAYER_CONTROLS)
        return ok({
            kind: "mass" as const,
            select: {
                set: "permanents" as const,
                zone: "battlefield" as const,
                filter: { type: "Creature" as const },
            },
            manaValueAtMostX: false,
            targetPlayerControls: true as const,
        } satisfies SubjectIR);
    const mass = massSubjectRule.run(span, ctx);
    if (!mass.ok) return null;
    const { select, targetPlayerControls } = mass.value;
    // CR 109.5 — "each [other] <permanent> you control" (Camellia, Kastral):
    // the controller's sweep, minus the source when "other" is printed.
    const eachYouControl =
        select.controller === "controller" && targetPlayerControls !== true;
    if (select.filter?.enteredThisTurn !== true && !eachYouControl) return null;
    return ok({ kind: "mass" as const, ...mass.value } as SubjectIR);
}

/**
 * The subject of a GROUP verb ("get", "become"): a sweep — "all <plural>",
 * "each <singular>" or a plural qualified by whose permanents it names
 * ("Creatures you control", "Creatures target player controls") — or the set
 * an earlier sentence acted on ("They", "Those creatures": `that-group`).
 * A single object is not a group, and the verb's number says so.
 */
export function groupSubject(
    span: string,
    ctx: unknown
): RuleResult<SubjectIR> {
    const probe = uncapitalise(span);
    // "Each creature get …" is not English: "each" takes a singular verb, and
    // the singular verbs read one object, never a sweep.
    if (probe.startsWith("each "))
        return fail('"each" takes a singular verb, not a group one', span);
    const group = thatGroupSubject(probe);
    if (group !== null) return ok(group);
    const mass = probe.startsWith("all ")
        ? massSubjectRule.run(probe, ctx)
        : controlledPluralRule.run(span, ctx);
    return mass.ok
        ? ok({ kind: "mass" as const, ...mass.value } as SubjectIR)
        : mass;
}

/**
 * CR 120.3 — a damage recipient read by `creatureSweepRecipientRule`: the sweep
 * alone, or (`withPlayers`) the sweep PLUS every player, the two-set union
 * Earthquake prints. The union carries the narrowed creature half; an
 * announced opponent or a mana-value bound has no place in it.
 */
function sweepRecipient(
    mass: MassSubjectIR,
    withPlayers: boolean
): RuleResult<SubjectIR> {
    if (!withPlayers)
        return ok({ kind: "mass" as const, ...mass } as SubjectIR);
    // CR 109.5 — "each creature your opponents control and each player" would
    // pair the opponents' creatures with every player, a scope nobody prints.
    if (
        mass.targetOpponentControls === true ||
        mass.manaValueAtMostX ||
        mass.select.controller !== undefined
    )
        return fail(
            "a creature sweep joined to every player names no announced opponent, controller or bound",
            "each player"
        );
    // CR 120.3 — the creature half is a CREATURE sweep: "each creature and
    // each planeswalker and each player" would be a three-set union nobody
    // prints, and stays refused rather than read through this pair.
    if (mass.select.filter?.type !== "Creature")
        return fail(
            "a sweep joined to every player is a creature sweep",
            "each player"
        );
    return ok({
        kind: "each-creature-and-player" as const,
        creatures: mass.select,
    });
}

/** Lowercase a sentence-initial capital, leaving the rest of the span alone. */
export function uncapitalise(span: string): string {
    return span.length === 0 ? span : span[0]!.toLowerCase() + span.slice(1);
}

/**
 * The mirror: raise a sentence-initial letter (CR 113.3c).
 *
 * A trigger prints its effect clause lowercase ("…, draw a card") where a
 * spell or activated site prints the same sentence capitalised ("Draw a
 * card"). Only the sentence-initial letter differs, and only for the FUNCTION
 * words this grammar dispatches on, so the two casings are one sentence read
 * through one rule rather than two near-identical pattern tables.
 */
export function capitalise(span: string): string {
    return span.length === 0 ? span : span[0]!.toUpperCase() + span.slice(1);
}

/** CR 603.2's optional marker, as printed at a trigger's effect clause. */
const MAY_PREFIX = "you may ";
/** The marker behind a CR 608.2c ", then" connector. */
const THEN_YOU_MAY = `, then ${MAY_PREFIX}`;
/**
 * CR 305.1 — a land is played, never cast: a graveyard cast grant whose
 * announced card can only be a land grants nothing.
 */
export function isLandOnlyTarget(subject: SubjectIR): boolean {
    if (subject.kind !== "target") return false;
    const types = subject.requirement.type;
    return (Array.isArray(types) ? types : [types]).every((t) => t === "Land");
}

function printsGraveyardCastGrant(probe: string): boolean {
    return (
        probe.startsWith("you may cast target ") ||
        probe === "you may cast that card this turn"
    );
}
/** The optional spelling of "it deals", up to the damage amount: a printed
 *  amount ("have it deal 3 damage to …") or the dealer's own power ("have it
 *  deal damage equal to its power to …", CR 208.1). "choose to have it deal"
 *  is Gaze of Pain's spelling of the same option (CR 603.5). */
const HAVE_IT_DEAL =
    /^(?:choose to )?have it deal (.+ damage to .+|damage equal to its power to .+)$/;
/** CR 119.3 — "you may have target player lose 3 life": the optional spelling
 *  of "target player loses 3 life". */
const HAVE_TARGET_LOSE_LIFE =
    /^have (target (?:player|opponent)) lose (\d+) life$/;
/** CR 115.1 — "a target creature" is the older spelling of "target creature"
 *  (one announced creature), printed at this site by Gaze of Pain alone; it is
 *  read here, pinned to the whole recipient, not by every subject. */
const A_TARGET_CREATURE = / to a target creature$/;
/** CR 701.13a — the optional move of one of the controller's hand cards. */
const OPTIONAL_HAND_COSTS = {
    "exile a card from your hand": "exile",
    // CR 701.9a — "discard a card" (Gigapede): the hand discard of the cost leg.
    "discard a card": "discard",
} as const;

/**
 * CR 608.2c — "you may exile / discard a card …", the first instruction of an
 * `optional-hand-cost-then`, read from either casing's `uncapitalise`d probe:
 * the trigger site prints it lowercase (`optionalSentenceRule`), a full stop
 * capitalises it (`sentenceRule`). Null for any other sentence.
 */
function readOptionalHandCost(
    probe: string,
    ctx: RuleContext
): RuleResult<SentenceIR> | null {
    // CR 608.2c — "Draw a card, then you may discard a card.": the first half
    // is an instruction of its own, carried out before the offer.
    const thenAt = probe.indexOf(THEN_YOU_MAY);
    if (thenAt !== -1) {
        const offer = readOptionalHandCost(
            probe.slice(thenAt + ", then ".length),
            ctx
        );
        if (offer === null || !offer.ok) return offer;
        const before = effectSentence(capitalise(probe.slice(0, thenAt)), ctx);
        return before.ok
            ? ok({ ...offer.value, before: before.value } as SentenceIR)
            : before;
    }
    // "Then you may discard …": the word adds nothing a full stop does not.
    const offered = probe.startsWith("then ")
        ? probe.slice("then ".length)
        : probe;
    if (!offered.startsWith(MAY_PREFIX)) return null;
    const clause = offered.slice(MAY_PREFIX.length);
    if (Object.prototype.hasOwnProperty.call(OPTIONAL_HAND_COSTS, clause))
        return ok({
            role: "optional-hand-cost" as const,
            text: capitalise(clause),
            action: OPTIONAL_HAND_COSTS[
                clause as keyof typeof OPTIONAL_HAND_COSTS
            ],
        });
    const cards = readHandCostCards(clause, ctx);
    return cards === null
        ? null
        : ok({
              role: "optional-hand-cost" as const,
              text: capitalise(clause),
              action: "discard" as const,
              cards,
          });
}

/** CR 701.9a — "discard two cards". */
const DISCARD_SEVERAL = /^discard (\S+) cards$/;

/** CR 701.9a + CR 205.2a — "discard two cards" / "discard a nonland card". */
function readHandCostCards(
    clause: string,
    ctx: RuleContext
): HandCostCardsIR | null {
    const several = clause.match(DISCARD_SEVERAL);
    if (several !== null) {
        const count = readNumberWord(several[1]!);
        return count === null || count < 2 ? null : { count, filter: {} };
    }
    if (!clause.startsWith("discard ")) return null;
    const typed = readUnlessPayment(clause, ctx);
    return typed.ok && typed.value.kind === "discard-card"
        ? { count: 1, filter: typed.value.filter }
        : null;
}

/**
 * Wrap a sentence rule so it also reads CR 603.2's "you may <effect>".
 *
 * A COMBINATOR over the caller's sentence rule rather than a branch inside
 * `sentenceRule`, because the marker is printed at trigger casing ("…, you may
 * draw a card") and each slot capitalises for itself: composing here keeps one
 * sentence table and lets a slot that has no optional shape stay unable to
 * read one.
 *
 * Fail-closed twice over (ADR 0105). An inner sentence the effect grammar
 * cannot parse fails the WHOLE span — the marker never licences a half-read
 * line — and a CR 602.5 restriction or a CR 701.19c modifier under "you may"
 * is a line we have misread rather than an optional effect, so it fails too.
 * There is no nesting: the inner rule is the caller's plain sentence, so
 * "you may you may draw a card" is not a sentence this grammar knows.
 */
export function optionalSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    const optional: Rule<SentenceIR> = rule(
        `optional ${inner.label}`,
        (span, ctx) => {
            // CR 608.2g — the walk's offer is not a generic option: its "You
            // may" is the cast permission itself, not a `mayPay` over a verb.
            const offer = readExileUntilOffer(span);
            if (offer !== undefined) return ok(offer);
            const read = optionalSentence(span, ctx);
            if (read.ok || !uncapitalise(span).includes(THEN_YOU_MAY))
                return read;
            // CR 608.2c + CR 603.5 — "mill four cards, then you may return
            // …": the chain's tail is read by THIS site's sentence rule, the
            // one a full stop would hand it to, so "then you may <effect>" is
            // optional exactly where "You may <effect>." is — and nowhere the
            // site has no optional marker (`sentenceRule`'s own chain reads
            // its tail without one).
            const chained = readThenChain(span, ctx, (half) =>
                optional.run(half, ctx)
            );
            return chained === null || !chained.ok
                ? deeperFailure(read, chained ?? read)
                : chained;
        }
    );
    return optional;

    function optionalSentence(
        span: string,
        ctx: RuleContext
    ): RuleResult<SentenceIR> {
        // The marker is a FUNCTION word at the head of its sentence, so it is
        // read at either casing — lowercase where a trigger's first clause
        // prints it ("…, you may draw a card"), capitalised where a following
        // sentence does ("… . You may gain 1 life"). Same probe the subject
        // rule uses, for the same reason: only the sentence-initial letter
        // differs, and only for the words this grammar dispatches on.
        const probe = uncapitalise(span);
        // CR 107.3f (issue #4529) — "you may pay {X}" is the first half of a
        // variable payment, not an optional effect: the marker would strip it
        // to "Pay {X}", a sentence nothing reads. `sentenceRule` reads the
        // capitalised spelling; the trigger site prints it lowercase.
        if (probe === PAY_VARIABLE_MANA)
            return ok({
                role: "pay-variable-mana" as const,
                text: capitalise(probe),
            });
        const fixedPay = readFixedPayment(probe, capitalise(probe));
        if (fixedPay !== null) return fixedPay;
        if (!probe.startsWith(MAY_PREFIX)) return inner.run(span, ctx);
        // CR 608.2c — a pick "from among them" carries its own "You may":
        // it is folded onto the window or mill before it, and the marker
        // says the pick may take nothing, not that a whole effect is optional.
        // A pick with no such antecedent is refused by `assembleSentences`.
        if (
            printsAmongPick(capitalise(probe)) ||
            printsRevealedPickOffer(capitalise(probe)) ||
            printsTopCardOffer(capitalise(probe)) ||
            printsCategoryPick(probe)
        )
            return inner.run(capitalise(probe), ctx);
        // CR 601.2 — a graveyard cast grant carries its own "You may": the
        // permission IS the option, so the marker is read by the grant itself
        // (`grantCastFromGraveyard` frame, `cast-chosen-card` role), never
        // stripped into an optional wrapper.
        if (printsGraveyardCastGrant(probe))
            return inner.run(capitalise(probe), ctx);
        // CR 608.2c — a revealed hand's pick carries its own "You may": the
        // marker says the pick may take nothing (`assembleSentences` folds it).
        if (OPTIONAL_HAND_PICK.test(probe)) return inner.run(probe, ctx);
        if (OPTIONAL_HAND_EXILE.test(capitalise(probe)))
            return inner.run(capitalise(probe), ctx);
        // CR 608.2d — the two-way tap's "may" is the verb's own (the
        // `tapOrUntap` frame says why), never an `optional` wrapper around it.
        if (frameOf(probe) === "tapOrUntap") return inner.run(probe, ctx);
        // CR 305.2 — "you may play an additional land this turn" raises the
        // number of lands the player can play: the "may" is the permission
        // itself (the `grantExtraLandDrops` frame reads the whole spelling),
        // never an `optional` wrapper around a "play" effect.
        if (frameOf(probe) === "grantExtraLandDrops")
            return inner.run(probe, ctx);
        const clause = probe.slice(MAY_PREFIX.length);
        // CR 608.2c — "you may exile a card from your hand" is the first half
        // of an `optional-hand-cost-then`: what it gates is the "If you do"
        // after it, not an effect of its own.
        const handCost = readOptionalHandCost(probe, ctx);
        if (handCost !== null) return handCost;
        // CR 121.1 + CR 603.5 — "you may draw N additional cards" is the
        // first of the three sentences of a `draw-then-ranged-topdeck`.
        const additional = clause.match(DRAW_ADDITIONAL_CARDS);
        if (additional !== null) {
            const count = readNumberWord(additional[1]!);
            if (count === null || count < 1)
                return fail(`"${additional[1]}" is not a count`, span);
            return ok({
                role: "optional-draw-additional" as const,
                text: clause,
                count,
            });
        }
        // CR 608.2h — "you may have it deal X damage to …": "have it deal" is
        // the optional spelling of "it deals", the pronoun naming the object
        // the trigger head names. Rewritten to the marker the leading-"It"
        // sentence uses, so ONE damage rule reads both and the lowering's
        // referent check (`pronounIsSource`) refuses a head naming no source.
        // Only the damage verb: "have it <other verb>" is a form nobody here
        // has shown a fixture for.
        const haveItDeal = clause.match(HAVE_IT_DEAL);
        const haveLose = clause.match(HAVE_TARGET_LOSE_LIFE);
        const parsed = inner.run(
            haveItDeal === null
                ? haveLose === null
                    ? clause
                    : `${haveLose[1]} loses ${haveLose[2]} life`
                : `${PRONOUN_MARKER} deals ${haveItDeal[1]!.replace(A_TARGET_CREATURE, " to target creature")}`,
            ctx
        );
        if (!parsed.ok) {
            const legs = readOptionalPayment(clause, ctx);
            return legs === null
                ? parsed
                : ok({
                      role: "pay-fixed" as const,
                      text: capitalise(probe),
                      cost: legs[0].cost,
                      legs,
                  });
        }
        if (parsed.value.role !== "effect")
            return fail(
                `"you may" offers an effect, not a ${parsed.value.role}`,
                span
            );
        return ok({
            role: "effect" as const,
            effect: {
                kind: "optional" as const,
                clause,
                effect: parsed.value.effect,
            },
        });
    }
}

/** The printed optional drop, at an ability's sentence-initial casing. */
const OPTIONAL_HAND_DROP =
    /^You may put .+ from your hand(?: or graveyard)? onto the battlefield(?: tapped)?(?: with an? [^ ]+(?: [^ ]+)? counter on it)?$/;

/**
 * Wrap a sentence rule so it also reads "You may put a <descriptor> card from
 * your hand onto the battlefield" — and no other "You may" sentence.
 *
 * CR 608.2d — a choice an effect offers is made while the effect is applied,
 * so at an activated ability the "may" is the resolving controller's, exactly
 * as at a trigger; the lowering folds it into the pick's 0..1 range
 * (`optionalChosenMove`), and CR 400.7 puts the pick onto the battlefield, a
 * zone change and not a cast. The marker is admitted for this ONE printed
 * form: every other optional sentence at the site is a reading without a
 * fixture and stays the inner rule's to refuse (ADR 0105 § 2). A reading of
 * the form that is not ONE chosen card ("up to two creature cards") reaches
 * the lowering's own refusal of an unconditional hand → battlefield put.
 */
export function optionalHandDropSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    const optional = optionalSentenceRule(inner);
    return rule(`optional hand drop ${inner.label}`, (span, ctx) =>
        OPTIONAL_HAND_DROP.test(span)
            ? optional.run(span, ctx)
            : inner.run(span, ctx)
    );
}

/**
 * Wrap a sentence rule so it also reads CR 702.33e's "If this spell was
 * kicked, <effect>".
 *
 * A combinator for the reason `optionalSentenceRule` is one: only the spell
 * site prints this shape (the permanent's "If this creature was kicked, it
 * enters with …" is an ENTRY rider, read by the static slot), so composing it
 * there keeps every other site unable to read a gate it has no kicker for.
 *
 * Fail-closed like its sibling: a head that reads as a kicked condition with a
 * tail the effect grammar cannot parse fails the whole span, and a restriction
 * or modifier behind the gate is a line we have misread. A span that does not
 * open on the condition is the inner rule's to read or refuse.
 */
export function kickedSentenceRule(inner: Rule<SentenceIR>): Rule<SentenceIR> {
    return rule(
        `kicked ${inner.label}`,
        (span, ctx): RuleResult<SentenceIR> => {
            const comma = span.indexOf(", ");
            const head =
                comma === -1 ? null : uncapitalise(span.slice(0, comma));
            const condition =
                head === null ? null : kickedConditionRule.run(head, ctx);
            if (condition === null || !condition.ok)
                return inner.run(span, ctx);
            // CR 608.2h — "If this spell was kicked, it deals …": the clause's
            // own subject is the spell, the nearest antecedent the pronoun has
            // (`bindSourcePronoun`), and a spell's source is the spell itself.
            // Only a SPELL can be what "it" deals damage from; "…, it gains
            // flying" names the creature an earlier sentence targeted, so any
            // other verb behind a bound pronoun fails rather than granting the
            // ability to the spell.
            const budget = span.slice(comma + 2).match(KICKED_BUDGET_INSTEAD);
            if (budget !== null)
                return ok({
                    role: "kicked-budget-instead" as const,
                    kicked: condition.value,
                    amount: Number(budget[1]),
                });
            const bound = span.slice(comma + 2).match(KICKED_BOUND_INSTEAD);
            if (bound !== null)
                return ok({
                    role: "kicked-bound-instead" as const,
                    kicked: condition.value,
                    noun: bound[1]!,
                    manaValueAtMost: Number(bound[2]),
                });
            const tail = bindSourcePronoun(span.slice(comma + 2));
            const parsed = inner.run(capitalise(tail.span), ctx);
            if (!parsed.ok) {
                // CR 702.33e + CR 608.2c — "If this spell was kicked, it deals 4
                // damage to each creature with flying and each player instead":
                // the replacement of the effect in front, read only when the
                // whole tail is no sentence of its own (a "… instead" the inner
                // grammar reads, Prohibit's re-bounded counter, keeps that
                // reading).
                const replacement = withoutInstead(span.slice(comma + 2));
                return replacement === null
                    ? parsed
                    : spellKickedInstead(
                          inner,
                          replacement,
                          condition.value,
                          ctx
                      );
            }
            // CR 608.2g — the offer of the exiled card, opened by the
            // condition (CR 702.166b "If this spell was bargained, you may cast
            // the exiled card …"); folded onto its chain at assembly.
            if (
                parsed.value.role === "exiled-card-offer" &&
                parsed.value.gate === undefined &&
                !tail.bound
            )
                return ok({ ...parsed.value, gate: condition.value });
            if (
                tail.bound &&
                (parsed.value.role !== "effect" ||
                    parsed.value.effect.kind !== "deal-damage")
            )
                return fail(
                    '"it" after a kicked condition is the spell only as a damage source',
                    span
                );
            if (parsed.value.role !== "effect")
                return fail(
                    `a kicked condition gates an effect, not a ${parsed.value.role}`,
                    span
                );
            return ok({
                role: "effect" as const,
                effect: {
                    kind: "kicked" as const,
                    kicked: condition.value,
                    effect: parsed.value.effect,
                },
            });
        }
    );
}

/**
 * CR 702.33e — the spell-site "If this spell was kicked, <replacement>
 * instead": the shared follow-up on a paid cost (`followUpBody`). "It" is the
 * spell, and only as a damage source (`bindSourcePronoun`, CR 608.2h).
 */
function spellKickedInstead(
    inner: Rule<SentenceIR>,
    clause: string,
    cost: KickedRefIR,
    ctx: RuleContext
): RuleResult<SentenceIR> {
    const tail = bindSourcePronoun(clause);
    const read = replacementBody(
        { kind: "cost-paid", cost },
        tail.span,
        inner,
        clause,
        ctx
    );
    return read.ok &&
        tail.bound &&
        read.value.role === "instead" &&
        read.value.effect !== undefined &&
        read.value.effect.kind !== "deal-damage"
        ? fail(
              '"it" after a kicked condition is the spell only as a damage source',
              clause
          )
        : read;
}

const GIFT_PROMISED_INSTEAD = "If the gift was promised, instead ";
const GIFT_NOT_PROMISED = /^If the gift wasn(?:'|’)t promised, (.+)$/;
const GIFT_PROMISED_ADDS = "If the gift was promised, ";
/** CR 702.174k + CR 608.2c — the additive clause whose promise is joined to
 *  a second condition by "and": "Then if the gift was promised and that
 *  creature isn't legendary, <effect>". The second condition is read as the
 *  leading gate of the same effect. */
const GIFT_PROMISED_AND =
    /^(?:Then i|I)f the gift was promised and ([^,]+), (.+)$/;
/** CR 702.174b — the additive clause with its condition printed last:
 *  "Put a +1/+1 counter on the creature you control if the gift was
 *  promised." */
const GIFT_PROMISED_TRAILING = /^(.+) if the gift was promised$/;
/**
 * "<subject> also <verb> …": the adverb an additive clause prints when it
 * repeats an object the sentence before it acted on — the spell ("{self} also
 * deals 3 damage …"), the creature it targeted ("that creature also gains …"),
 * the group it swept ("permanents you control also gain …"). It adds nothing
 * the gate does not already say, so it is dropped — for exactly those subjects
 * and the verbs the corpus prints behind a gift, and nowhere else: "target
 * creature also gains …" repeats nothing, and the kicker twin ("If this spell
 * was kicked, that creature also gains …") has no fixture here.
 */
const GIFT_ALSO_SUBJECTS: ReadonlySet<string> = new Set([
    SELF_MARKER,
    "that creature",
    "permanents you control",
]);
const GIFT_ALSO = /^(.+?) also (deals|gains?) (.+)$/;

/** The additive clause's tail with its "also" dropped (`GIFT_ALSO`). */
function withoutAlso(clause: string): string {
    const also = clause.match(GIFT_ALSO);
    return also === null || !GIFT_ALSO_SUBJECTS.has(also[1]!)
        ? clause
        : `${also[1]} ${also[2]} ${also[3]}`;
}

/**
 * CR 702.174k — a spell sentence that reads its gift's promise: "If the gift
 * was promised, instead <effect>" replaces the effect before it, "If the gift
 * wasn't promised, <effect>" does its work only when the promise was not made,
 * and the ADDITIVE "If the gift was promised, <effect>" (CR 702.174b's "if
 * this spell's gift cost was paid, [effect]") adds its effect to the base's,
 * its condition printed first or last ("<effect> if the gift was promised").
 * CR 702.174m — a target inside a promised part is chosen only if the gift
 * was promised: the lowering's `announcedOnlyIfKicked`, as for a kicker.
 *
 * A combinator like `kickedSentenceRule`, and as fail-closed.
 */
export function giftSentenceRule(inner: Rule<SentenceIR>): Rule<SentenceIR> {
    return rule(`gift ${inner.label}`, (span, ctx): RuleResult<SentenceIR> => {
        const conjoined = span.match(GIFT_PROMISED_AND);
        if (conjoined !== null) {
            const gated = inner.run(
                `If ${conjoined[1]!}, ${conjoined[2]!}`,
                ctx
            );
            if (!gated.ok) return gated;
            if (gated.value.role !== "effect")
                return fail(
                    `a gift condition gates an effect, not a ${gated.value.role}`,
                    span
                );
            return ok({
                role: "effect" as const,
                effect: {
                    kind: "kicked" as const,
                    kicked: { kind: "gift" as const },
                    effect: gated.value.effect,
                },
            });
        }
        const replaces = span.startsWith(GIFT_PROMISED_INSTEAD);
        const unpromised = span.match(GIFT_NOT_PROMISED);
        const trailing = span.match(GIFT_PROMISED_TRAILING);
        const adds =
            !replaces &&
            (span.startsWith(GIFT_PROMISED_ADDS) || trailing !== null);
        if (!replaces && unpromised === null && !adds)
            return inner.run(span, ctx);
        const clause = replaces
            ? span.slice(GIFT_PROMISED_INSTEAD.length)
            : trailing !== null
              ? trailing[1]!
              : adds
                ? withoutAlso(span.slice(GIFT_PROMISED_ADDS.length))
                : unpromised![1]!;
        const parsed = inner.run(capitalise(clause), ctx);
        if (!parsed.ok) return parsed;
        if (parsed.value.role !== "effect")
            return fail(
                `a gift condition gates an effect, not a ${parsed.value.role}`,
                span
            );
        return ok(
            replaces
                ? {
                      role: "promised-instead" as const,
                      replacement: parsed.value.effect,
                  }
                : {
                      role: "effect" as const,
                      effect: {
                          kind: "kicked" as const,
                          kicked: { kind: "gift" as const },
                          effect: parsed.value.effect,
                          ...(adds ? {} : { unpaid: true as const }),
                      },
                  }
        );
    });
}

const EVIDENCE_GATE_HEAD = "If evidence was collected, ";

/**
 * CR 701.59c — a linked sentence behind an optional collect evidence cost:
 * "When this creature enters, tap target creature. If evidence was collected,
 * put a stun counter on it." A combinator like `kickedSentenceRule`, and as
 * fail-closed; the trigger slot owns the check that the head really fires on
 * this permanent entering, the one moment the record is still there to read.
 */
export function evidenceGatedSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(
        `evidence gated ${inner.label}`,
        (span, ctx): RuleResult<SentenceIR> => {
            if (!span.startsWith(EVIDENCE_GATE_HEAD))
                return inner.run(span, ctx);
            const parsed = inner.run(
                capitalise(span.slice(EVIDENCE_GATE_HEAD.length)),
                ctx
            );
            if (!parsed.ok) return parsed;
            if (parsed.value.role !== "effect")
                return fail(
                    `an evidence condition gates an effect, not a ${parsed.value.role}`,
                    span
                );
            return ok({
                role: "effect" as const,
                effect: {
                    kind: "kicked" as const,
                    kicked: { kind: "evidence" as const },
                    effect: parsed.value.effect,
                },
            });
        }
    );
}

/**
 * CR 608.2c — a spell sentence gated on a leading comparison: "If an opponent
 * controls more lands than you, search …".
 *
 * Only the "an opponent … than you" form reads here: "that player" names a
 * player only a trigger head introduces, and the other subjects have no spell
 * that prints them. Fail-closed like `kickedSentenceRule`: a head that reads as
 * the comparison with a tail the effect grammar cannot parse fails the span.
 */
export function comparativeSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(
        `comparative ${inner.label}`,
        (span, ctx): RuleResult<SentenceIR> => {
            const comma = span.indexOf(", ");
            if (comma === -1 || !span.startsWith("If "))
                return inner.run(span, ctx);
            const head = span.slice("If ".length, comma);
            if (!head.startsWith("an opponent controls more "))
                return inner.run(span, ctx);
            const condition = comparativeControlsRule.run(head, ctx);
            if (!condition.ok) return condition;
            const parsed = inner.run(capitalise(span.slice(comma + 2)), ctx);
            if (!parsed.ok) return parsed;
            if (parsed.value.role !== "effect")
                return fail(
                    `a comparison gates an effect, not a ${parsed.value.role}`,
                    span
                );
            return ok({
                role: "effect" as const,
                effect: {
                    kind: "controls-more" as const,
                    condition: condition.value,
                    effect: parsed.value.effect,
                },
            });
        }
    );
}

/**
 * A sentence opening on the pronoun "It", with the pronoun already bound.
 *
 * CR 608.2h — "If an ability states that an object does something, it's the
 * object as it exists—or as it most recently existed—that does it". The
 * pronoun names an object; WHICH object is not a fact about the sentence but
 * about the text before it, so this sub-grammar never guesses: it binds only
 * what its CALLER — the site that printed the antecedent — says the pronoun
 * names, and a caller that binds nothing leaves "It" unread (the sentence
 * table has no entry for the word, so the line stays `unparsed`).
 *
 * The one referent any site binds today is the SOURCE, and the binding is
 * written as the source's own marker (`{self}`, CR 201.5), so "It deals 2
 * damage" and "{self} deals 2 damage" are ONE sentence read by one table —
 * `normalize.ts` makes the same substitution for the card's printed name.
 * Only the LEADING word is rebound: "Put a +1/+1 counter on target creature.
 * It gains flying" names the target, and a later sentence's "It" never
 * reaches this function.
 */
export function bindSourcePronoun(span: string): {
    readonly span: string;
    readonly bound: boolean;
} {
    const probe = uncapitalise(span);
    const pronoun = leadingSubjectPronoun(probe);
    return pronoun !== null
        ? {
              span: `${SELF_MARKER} ${probe.slice(pronoun.length)}`,
              bound: true,
          }
        : { span, bound: false };
}

/**
 * The subject pronoun a sentence may open on: "it", and the gendered
 * spellings Oracle prints for it on a named character ("When Momo enters, he
 * deals 4 damage …", issue #7627). A gendered pronoun is the SAME pronoun —
 * same verb agreement, same antecedent — so it binds exactly what "it" binds
 * at the site, never the source by itself; a site that binds nothing for "it"
 * binds nothing for "he". The trailing space keeps "her …" (a possessive) and
 * "he's" / "it's" (a contraction no caller reads) out.
 */
const SUBJECT_PRONOUNS: readonly string[] = ["it ", "he ", "she "];

function leadingSubjectPronoun(probe: string): string | null {
    return SUBJECT_PRONOUNS.find((p) => probe.startsWith(p)) ?? null;
}

/**
 * The marker a bound "It" is rewritten to when its referent is whatever the
 * SITE says, rather than the source (see `SubjectIR`'s `pronoun`).
 *
 * A marker in the span, exactly like `{self}`, rather than a flag riding
 * beside it: the sentence table dispatches on WORDS, and a subject that is a
 * word goes through the same `subjectRule` as every other. It is deliberately
 * not a phrase a card could print — "that creature" is one, and reading it
 * here would silently claim every printed "that creature" for this referent.
 */
export const PRONOUN_MARKER = "{it}";

/**
 * The marker a later spell sentence's leading "It" is rewritten to when its
 * referent is the target announced before it (`announced-pronoun`). Distinct
 * from {@link PRONOUN_MARKER} for the reason that marker is distinct from a
 * printed phrase: each names a different referent, and one word for both
 * would let a reader of either claim the other.
 */
export const ANNOUNCED_PRONOUN_MARKER = "{it:announced}";

/**
 * A leading "It" rewritten to {@link PRONOUN_MARKER}, and whether it was.
 *
 * The site-referent twin of {@link bindSourcePronoun}: same rewrite, same
 * leading-word-only rule (CR 608.2h), different referent. The two are separate
 * functions rather than one parameterised by marker because the CALLERS differ
 * in what they may bind — an activated ability has only its source to name,
 * a trigger head may have named someone else.
 */
export function bindObjectPronoun(span: string): {
    readonly span: string;
    readonly bound: boolean;
} {
    const probe = uncapitalise(span);
    const pronoun = leadingSubjectPronoun(probe);
    return pronoun !== null
        ? {
              span: `${PRONOUN_MARKER} ${probe.slice(pronoun.length)}`,
              bound: true,
          }
        : { span, bound: false };
}

/**
 * Wrap a sentence-LIST rule so a leading "It" is read as the SITE's object
 * referent, and say whether it was — the caller owns the antecedent check.
 * {@link sourcePronounListRule}'s twin (see {@link bindObjectPronoun}).
 */
export function objectPronounListRule<T>(
    inner: Rule<T>
): Rule<{ readonly value: T; readonly boundPronoun: boolean }> {
    return rule(`object-pronoun ${inner.label}`, (span, ctx) => {
        const bound = bindObjectPronoun(span);
        const parsed = inner.run(bound.span, ctx);
        return parsed.ok
            ? ok({ value: parsed.value, boundPronoun: bound.bound })
            : parsed;
    });
}

/**
 * Wrap a SENTENCE rule of a spell's text so a sentence opening on "It" is
 * read as acting on the target an earlier sentence announced (CR 608.2c,
 * CR 608.2h: "Untap target creature. It gets +3/+3 until end of turn.").
 *
 * A sentence the inner rule already reads with its own "It" (the
 * regeneration modifier) keeps that reading. Otherwise the leading pronoun is
 * rewritten to {@link ANNOUNCED_PRONOUN_MARKER}, and the lowering owns the
 * antecedent check — so an "It" with no announced target before it, after
 * two, or after the target was moved, stays refused there rather than here.
 * Only an effect sentence is read: a gate or a fold opening on "It" names no
 * fixture.
 */
/**
 * The leading "It" of a spell sentence rewritten to
 * {@link ANNOUNCED_PRONOUN_MARKER}, or `null` when the sentence opens on no
 * such pronoun. CR 608.2c — "Then it …" (Rabid Gnaw: "Target creature you
 * control gets +1/+0 until end of turn. Then it deals damage …") is the same
 * pronoun behind the sequencing word the sentence grammar already reads
 * (`readThenSentence`), so the "Then" is kept and only the pronoun rewritten.
 */
function bindAnnouncedPronoun(span: string): string | null {
    const also = span.match(IT_ALSO);
    if (also !== null) return `${ANNOUNCED_PRONOUN_MARKER} ${also[1]}`;
    if (span.startsWith("It "))
        return `${ANNOUNCED_PRONOUN_MARKER} ${span.slice("It ".length)}`;
    if (span.startsWith(THEN_IT))
        return `${THEN_SENTENCE}${ANNOUNCED_PRONOUN_MARKER} ${span.slice(THEN_IT.length)}`;
    return null;
}

/** The sequenced spelling of a sentence-leading "It" (see
 *  {@link bindAnnouncedPronoun}). */
const THEN_IT = "Then it ";

/** CR 608.2c — "It also gets …": "also" says the effect joins the one the
 *  sentence before gave, which two effects on one object do anyway. */
const IT_ALSO = /^It also ((?:gets|gains) .+)$/;

export function announcedTargetPronounRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(`announced-target pronoun ${inner.label}`, (span, ctx) => {
        const plain = inner.run(span, ctx);
        if (plain.ok) return plain;
        const bound = bindAnnouncedPronoun(span);
        if (bound === null) return plain;
        const parsed = inner.run(bound, ctx);
        // An unread bound sentence keeps the printed one's failure, so the
        // backlog still names it by its "It".
        if (!parsed.ok) return plain;
        if (parsed.value.role !== "effect")
            return fail(
                '"It" names an announced target only in an effect sentence',
                span
            );
        // The words are the printed ones, never the marker's.
        return parsed.value.text === undefined
            ? parsed
            : ok({ ...parsed.value, text: span });
    });
}

/**
 * CR 608.2c + CR 608.2h — the `listOf` element reader of an ability's
 * sentences AFTER the first (`partAfter`), which says what a leading "It"
 * names:
 *
 * - the object the sentence right before acted on, when that is the ability's
 *   own subject and nothing else was announced ("Put three +1/+1 counters on
 *   this creature. It gains trample until end of turn.");
 * - else the target an earlier sentence announced ("target creature you
 *   control gets +1/+0 until end of turn. It gains …"), or, after "When you
 *   do, …" (CR 603.12), the reflexive ability's own. Which slot that is, and
 *   whether there is exactly one, is the lowering's to decide;
 * - else nothing: the sentence keeps `part`'s reading alone.
 *
 * A sentence acting on the ability's subject AFTER a target was announced
 * leaves two candidates, so it binds neither. After "untap {self}" the pronoun
 * is read behind a leading duration only (`untappedSourceLedFollower`).
 */
export function pronounFollowerPart(
    part: Rule<SentenceIR>
): (read: readonly SentenceIR[]) => Rule<SentenceIR> {
    const announcedFollower = announcedTargetPronounRule(part);
    const ownFollower = ownSubjectFollower(part);
    const untappedSourceFollower = untappedSourceLedFollower(part);
    return (read) => {
        const announced = read.some(
            (s) => s.role === "when-you-do" || announcesTarget(s)
        );
        if (!announced && untapsSource(read[read.length - 1]))
            return untappedSourceFollower;
        if (!actsOnOwnSubject(read[read.length - 1]))
            return announced ? announcedFollower : part;
        return announced ? part : ownFollower;
    };
}

/** True when a sentence announces a target object (CR 601.2c). */
function announcesTarget(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    if ((node as { kind?: unknown }).kind === "target") return true;
    return Object.values(node).some(announcesTarget);
}

/** True when `sentence` taps or untaps the ability's own subject. */
function untapsOwnSubject(sentence: SentenceIR): boolean {
    return (
        sentence.role === "effect" &&
        sentence.effect.kind === "tap-untap" &&
        (sentence.effect.subject.kind === "self" ||
            sentence.effect.subject.kind === "pronoun")
    );
}

/** The instruction a sentence ends on: the last member of an ordered join. */
function lastInstruction(effect: EffectSentenceIR): EffectSentenceIR {
    if (effect.kind !== undefined) return effect;
    const frame = effect.frames[effect.frames.length - 1];
    const last =
        frame?.frame === "inOrder"
            ? frame.effects[frame.effects.length - 1]
            : undefined;
    return last === undefined ? effect : lastInstruction(last);
}

/** True when the last thing `sentence` did, it did to the source by name. */
function actsOnSource(sentence: SentenceIR): boolean {
    if (sentence.role !== "effect") return false;
    const effect = lastInstruction(sentence.effect);
    return (
        (effect.kind === "counters" ||
            effect.kind === "pump" ||
            effect.kind === "grant-ability" ||
            effect.kind === "tap-untap") &&
        effect.subject.kind === "self"
    );
}

/** True when `sentence` untaps the source and nothing else. */
function untapsSource(sentence: SentenceIR | undefined): boolean {
    return (
        sentence?.role === "effect" &&
        sentence.effect.kind === "tap-untap" &&
        sentence.effect.action === "untap" &&
        sentence.effect.subject.kind === "self"
    );
}

/** CR 608.2c — "untap {self}. Until your next turn, he becomes …": the pronoun
 *  behind the leading duration names the source the sentence before untapped. */
function untappedSourceLedFollower(part: Rule<SentenceIR>): Rule<SentenceIR> {
    return rule(`untapped-source pronoun ${part.label}`, (span, ctx) => {
        const led = span.match(LED_PRONOUN_BECOMES);
        if (led === null) return part.run(span, ctx);
        const bound = part.run(`${led[1]}${SELF_MARKER} ${led[2]}`, ctx);
        return bound.ok &&
            bound.value.role === "effect" &&
            bound.value.text !== undefined
            ? ok({ ...bound.value, text: span })
            : bound;
    });
}

/** True when `sentence` puts counters on, pumps or grants a keyword to the
 *  ability's own subject — the source, or what the site's "it" names. */
function actsOnOwnSubject(sentence: SentenceIR | undefined): boolean {
    if (sentence?.role !== "effect") return false;
    const effect = lastInstruction(sentence.effect);
    return (
        (effect.kind === "counters" ||
            effect.kind === "pump" ||
            effect.kind === "grant-ability") &&
        (effect.subject.kind === "self" || effect.subject.kind === "pronoun")
    );
}

/** "It [also] gets … / gains …", with the gendered spellings of the pronoun. */
const OWN_SUBJECT_RIDER = /^(?:It|He|She) (?:also )?((?:gets|gains) .+)$/;

/** `part`, with a rider it does not read as printed read again with its
 *  leading pronoun as the site's own ({@link PRONOUN_MARKER}); the lowering
 *  binds it to the object the sentence before acted on. */
function ownSubjectFollower(part: Rule<SentenceIR>): Rule<SentenceIR> {
    return rule(`own-subject pronoun ${part.label}`, (span, ctx) => {
        const plain = part.run(span, ctx);
        const rider = span.match(OWN_SUBJECT_RIDER);
        if (plain.ok || rider === null) return plain;
        const bound = part.run(`${PRONOUN_MARKER} ${rider[1]}`, ctx);
        if (!bound.ok || bound.value.role !== "effect") return plain;
        return bound.value.text === undefined
            ? bound
            : ok({ ...bound.value, text: span });
    });
}

/**
 * Wrap a sentence-LIST rule so a leading "It" is read as the source, and say
 * whether it was — the caller owns the antecedent check (`bindSourcePronoun`).
 */
export function sourcePronounListRule<T>(
    inner: Rule<T>
): Rule<{ readonly value: T; readonly boundPronoun: boolean }> {
    return rule(`source-pronoun ${inner.label}`, (span, ctx) => {
        const bound = bindSourcePronoun(span);
        const parsed = inner.run(bound.span, ctx);
        return parsed.ok
            ? ok({ value: parsed.value, boundPronoun: bound.bound })
            : parsed;
    });
}

/** A subject that must be a player (CR 102.1) — "you", "target player". */
function playerSubject(span: string, ctx: unknown): PlayerRefIR | null {
    const player = playerRefRule.run(span, ctx);
    return player.ok ? player.value : null;
}

// ── Sentence patterns ──────────────────────────────────────────────────────

/**
 * CR 613.4c — "<subject> gets +N/+N <tail>" (one object) and "<subject> get
 * +N/+N <tail>" (a group). The verb's number is the subject's: `get` is read
 * only over a sweep and `gets` only over one object, so a sentence that
 * disagrees is a line we have misread. "an additional" (CR 613.4c stacks the
 * bonus with the one an earlier sentence gave) is read only behind the group
 * verb, the one form the corpus prints.
 */
const PUMP = /^(.+) (gets|get) (an additional )?([+-]\d+)\/([+-]\d+) (.+)$/;
/** CR 107.3 — a pump whose power, or power and toughness, is the X a "where X
 *  is …" tail defines (`readWhereXPump`). */
const PUMP_BY_X = /^(.+ gets? [+-])X(\/[+-])([X0])((?: .+)?)$/;
/** CR 613.1f — the grant printed BEFORE the pump: "<subject> gains <keywords>
 *  and gets +N/+N <duration>". */
const GAINS_AND_GETS =
    /^(.+) (gains|gain) (.+) and (gets|get) ([+-]\d+\/[+-]\d+) (until .+)$/;
/** CR 611.2a — the duration printed at the head of its instruction. */
const LED_DURATION = /^(Until end of turn), (.+)$/;
/** The effects a leading duration is read on: a pump and a keyword grant. */
const LED_DURATION_KINDS: ReadonlySet<string | undefined> = new Set([
    "pump",
    "grant-ability",
]);
/**
 * CR 613.1f — a pump's keyword-grant tail: the keyword, then the duration.
 * The grant verb's number is the pump verb's ("gets … and gains" over one
 * object, "get … and gain" over a group), so a tail that disagrees is refused.
 */
const PUMP_AND_GAINS = /^and (gains|gain) (.+) (until .+)$/;
/**
 * CR 613.1f — ONE registry keyword, or a PAIR "<keyword> and <keyword>" whose
 * halves are each one. The pair is read only when exactly one " and " splits
 * it into two keywords, so a keyword whose own name held "and" could never be
 * read two ways; a serial list is `grantedKeywordList`'s.
 */
function keywordOrPair(span: string): readonly KeywordIR[] | undefined {
    const single = KEYWORDS.get(span.toLowerCase());
    if (single !== undefined) return [single];
    const pairs: KeywordIR[][] = [];
    for (
        let at = span.indexOf(" and ");
        at !== -1;
        at = span.indexOf(" and ", at + 1)
    ) {
        const first = KEYWORDS.get(span.slice(0, at).toLowerCase());
        const second = KEYWORDS.get(
            span.slice(at + " and ".length).toLowerCase()
        );
        if (first !== undefined && second !== undefined)
            pairs.push([first, second]);
    }
    return pairs.length === 1 ? pairs[0] : undefined;
}
/**
 * CR 613.1f — the keywords a grant ("… gains … until end of turn", alone or
 * beside a pump) names: one registry keyword, a pair (`keywordOrPair`), or a
 * serial list "<keyword>, <keyword>, and <keyword>" whose every comma-split
 * member is one. Each keyword is granted once: a repeated member is a line we
 * have misread, and an "or" list is the controller's pick, read by its own
 * branch ("your choice of …").
 */
export function grantedKeywordList(
    span: string
): readonly KeywordIR[] | undefined {
    const serial = span.match(/^(.+), and ([^,]+)$/);
    const keywords =
        serial === null
            ? keywordOrPair(span)
            : [...serial[1]!.split(", "), serial[2]!].map((member) =>
                  KEYWORDS.get(member.toLowerCase())
              );
    if (keywords === undefined || keywords.some((k) => k === undefined))
        return undefined;
    const read = keywords as readonly KeywordIR[];
    return new Set(read.map((k) => k.ability)).size === read.length
        ? read
        : undefined;
}
/** CR 205.1b — "All lands you control become 1/1 creatures until end of turn". */
const ANIMATE = /^(.+) become (\d+)\/(\d+) creatures (.+)$/;
/** CR 205.1b — the rider that keeps the animated set's types. */
const STILL_TYPES = /^They(?:'|’)re still (.+)$/;
/** CR 205.1b — the same rider after the SOURCE's own animation. */
const STILL_TYPE_SELF = /^It(?:'|’)s still a (land)$/;
/**
 * CR 205.1b + CR 613.1d/f + CR 611.2a — "<subject> becomes a N/N <type line>
 * creature[ with <tail>][ that's still a land][ <duration>]", or the same with
 * "Until end of turn, " printed first: ONE object's animation. The subject is
 * the source ("This land", "This artifact") or an announced target; the type
 * line and the tail are read word by word by `readAnimationLine`, never by a
 * lenient capture. No duration at all: it lasts until the end of the game.
 */
const ANIMATE_ONE =
    /^()(.+?) becomes (an?) (\d+)\/(\d+) (?:(.+?) )?creature(?: with (.+?))?( that(?:'|’)s still a land)?(?: (until .+))?$/;
/** CR 611.2a — `ANIMATE_ONE` with "Until end of turn, " printed first, and so
 *  no duration after it (a quoted "until end of turn." is the ability's). */
const ANIMATE_ONE_LED =
    /^(Until end of turn), (.+?) becomes (an?) (\d+)\/(\d+) (?:(.+?) )?creature(?: with (.+?))?( that(?:'|’)s still a land)?()$/;
/** CR 205.1b — the source subjects `ANIMATE_ONE` reads, and the noun each names. */
const ANIMATED_SOURCE = /^[Tt]his (land|artifact)$/;
/** CR 205.3m — "with all creature types", alone or after one keyword. */
const ALL_CREATURE_TYPES_TAIL = /^(?:(.+) and )?all creature types$/;
/**
 * CR 301.7b — "This Vehicle becomes an artifact creature <duration>": the
 * Vehicle's own animation outside crew, with its PRINTED power and toughness.
 * It is already an artifact, so the type line keeps every type and adds
 * Creature. Read only on a card printed as a noncreature artifact Vehicle with
 * numeric P/T; a P/T, colour or subtype in the sentence is another form.
 */
const ANIMATE_VEHICLE_SELF =
    /^This Vehicle becomes an artifact creature (until .+)$/;
/**
 * CR 205.1a + CR 613.1d — "<source> becomes a N/N [color] <Subtype> creature":
 * a permanent type-line replacement with no duration. The middle is read word
 * by word by `readBecomeCreature` (one colour at most, ONE creature subtype).
 */
const BECOME_CREATURE = /^(\S+) becomes a (\d+)\/(\d+) (.+) creature$/;
/**
 * CR 613.1f + CR 205.1a + CR 613.4b — "<subject> loses all abilities and
 * becomes a [color] <Subtype> creature with base power and toughness N/N",
 * indefinite (CR 611.2c): the strip and the type-line replacement of Oko's
 * `+1`. The printing with a duration is the `loseAllAbilities` frame's.
 */
const LOSE_ABILITIES_BECOME_CREATURE =
    /^(.+) loses all abilities and becomes a (.+) creature with base power and toughness (\d+)\/(\d+)$/;
/** CR 608.2c — the `becomeCardType` frame's timed form with the pronoun a
 *  sentence on the source leaves. */
const LED_PRONOUN_BECOMES =
    /^(Until your next turn, )(?:it|he|she) (becomes .+)$/;
/** CR 113.1a — the `with` tail of an animation that is ONE quoted ability. */
const QUOTED_GRANT_TAIL = /^"([^"]+)"$/;
const DAMAGE = /^(.+) deals (\S+|that much) damage to (.+)$/;
const THAT_CREATURE_CONTROLLER = "that creature's controller";
/**
 * CR 603.10a + CR 120.1 — "this Aura deals damage equal to that creature's
 * toughness to the creature's controller" (Creature Bond): the amount is the
 * dead creature's last-known power or toughness, the recipient its last
 * controller. The recipient is the one phrase the corpus prints behind it;
 * any other recipient is a different clause and stays unread.
 */
const DAMAGE_EQUAL_HEAD_CREATURE =
    /^(.+) deals damage equal to that creature's (power|toughness) to (that creature's controller|the creature's controller)$/;
/** CR 110.2 — the controller of the land the trigger head named. */
const THAT_LAND_CONTROLLER = "that land's controller";
/** CR 601.2d — "deals N damage divided as you choose among <targets>". */
const DAMAGE_DIVIDED =
    /^(.+) deals (\S+) damage divided as you choose among (.+)$/;
/** CR 601.2d / 122.1a — "Distribute N +X/+Y counters among <targets>". The
 *  kind is a P/T counter only: a stun, shield or oil counter is a different
 *  mechanic the corpus distributes under other wording, and stays unread. */
const DISTRIBUTE_COUNTERS =
    /^Distribute (\S+) ([+-]\d+\/[+-]\d+) counters among (.+)$/;
/** CR 603.7a — the delayed take-back of the counters distributed this way. */
const REMOVE_DISTRIBUTED_COUNTERS =
    /^For each ([+-]\d+\/[+-]\d+) counter you put on a creature this way, remove a ([+-]\d+\/[+-]\d+) counter from that creature at the beginning of the next (cleanup|end) step$/;
/**
 * CR 613.1e — "<subject> becomes the color of your choice[ <duration>]".
 *
 * The colour clause is matched as a WHOLE phrase and the subject is whatever
 * precedes it, which is what keeps the neighbouring colour templates out: "…
 * becomes the color of that card" names a colour the sentence read elsewhere,
 * "… becomes white" names one the card printed, and "becomes the color of your
 * choice and gains hexproof from that color" (Mondo Gecko) ties a keyword
 * grant to the pick. None of the three ends here, so none is read — the tail
 * group is a DURATION or nothing.
 */
const SET_COLOR_CHOICE = /^(.+) becomes the color of your choice(?: (.+))?$/;
/**
 * CR 105.2c — "<subject> becomes colorless[ <duration>]". The tail is a duration
 * or nothing: "that mana becomes colorless instead" names no object anyway.
 */
const SET_COLORLESS = /^(.+) becomes colorless(?: (.+))?$/;
/**
 * CR 702.16a / 105.1 — "<one object> gains protection from the color of your
 * choice until <duration>". The singular verb: "You gain …" and any plural
 * subject are other forms.
 */
const GAINS_PROTECTION_COLOR_OF_CHOICE =
    /^(.+) gains protection from the color of your choice (until .+)$/;
/**
 * CR 608.2d + CR 613.1f — "<one object> gains your choice of <keyword> or
 * <keyword> until <duration>", two keywords or a serial list. A parameterised
 * keyword ("protection from red") is in no vocabulary row and refuses the list.
 */
const GAINS_KEYWORD_OF_CHOICE =
    /^(.+) gains your choice of (.+) (until end of turn)$/;
// CR 305.7 — "<subject> becomes <land types> <duration>". The duration half is
// spelled into the pattern rather than left to a trailing `(.+)`: every
// land-type change in the corpus prints one, and a pattern that made it
// optional would read "Target land becomes a Forest" — a form nobody prints —
// as an indefinite change (CR 611.2a).
const SET_LAND_TYPE = /^(.+) becomes (.+?) (until .+)$/;
/** CR 305.6 / CR 608.2d — the free choice among all five basic land types. */
const ANY_BASIC_LAND_TYPE = "the basic land type of your choice";
/**
 * CR 305.6 — each basic land type as a named leg spells it, ARTICLE included.
 *
 * A table rather than `/^an? (\w+)$/`, so the article has to be the one the
 * card prints: "an Island" and "a Swamp", never "an Swamp". The lenient
 * pattern would read a line no printer has ever set, which is the shape
 * ADR 0105 § 2 refuses — the grammar reads printed English, not a
 * near-English superset.
 */
const BASIC_LAND_TYPE_LEGS: ReadonlyMap<string, string> = new Map(
    BASIC_LAND_SUBTYPE_ORDER.map((type) => [
        `${/^[AEIOU]/.test(type) ? "an" : "a"} ${type}`,
        type,
    ])
);
/**
 * CR 121.1 — "Draw N cards", whole. CR 120.3 — "that many" is the count-noun
 * twin of "that much": the magnitude the trigger's own event carried, bound
 * by the lowering site (a head with no amount refuses the line). CR 109.5 —
 * the explicit "You draw N cards" names the ability's controller, the same
 * drawer the imperative leaves implicit.
 */
const DRAW_SELF = /^(?:You draw|Draw) (\S+|that many) (cards?)$/;
/** CR 504.1 + CR 121.1 — "Draw an additional card" / "Draw N additional
 *  cards", whole. */
const DRAW_ADDITIONAL_SELF =
    /^Draw (?:(an) additional card|(\S+) additional cards)$/;
/** CR 118.12 — the punisher draw: the payer is the head's "that player". */
const DRAW_UNLESS_PAYS = /^Draw a card unless (that player) pays \{X\}$/;
const DRAW_PLAYER = /^(.+) draws (\S+) cards?$/;
/** CR 608.2d — "Target opponent may draw a card": the announced player's option. */
const TARGET_PLAYER_MAY_DRAW = /^(.+) may draw (\S+) (cards?)$/;
/** CR 121.1 + CR 208.1 — "Draw cards equal to the greatest power among <set>". */
const DRAW_EQUAL_GREATEST_POWER =
    /^Draw cards equal to the greatest power among (.+)$/;
const LIFE = /^(.+) (gain|gains|lose|loses) (\S+|that much) life$/;
/**
 * CR 601.2c + CR 107.3 — "Return up to X target <cards> from your graveyard to
 * your hand, where X is the number of <permanents> target opponent controls as
 * you cast this spell". Whole sentence: the bound's tail names the opponent
 * the count reads and the moment it is read, and a tail that differs is a
 * different count.
 */
const RETURN_UP_TO_X_BOUNDED =
    /^Return up to X target (cards) from your graveyard to your hand, where X is the number of (.+) target opponent controls as you cast this spell$/;
/**
 * CR 107.3 — "<effect>, where X is <count>": the head sentence prints X and the
 * tail defines it: "the number of <plural descriptor>", "the number of cards
 * in your/their hand minus N", its mirror "N minus the number of cards in
 * their hand", "the exiled card's mana value", or "your speed" — a
 * player's speed under start your engines! (CR 702.179f).
 */
const WHERE_X_IS =
    /^(.+), where X is ((?:twice )?the number of .+|\S+ minus the number of .+|the exiled card(?:'|’)s mana value|the sacrificed [a-z]+(?:'|’)s (?:power|toughness|mana value)|your speed|this creature(?:'|’)s power|the greatest mana value among cards in your graveyard|the amount of life you gained this turn)$/;
/** The nouns "the sacrificed <noun>" names a cost's victim by. */
export type SacrificedNoun =
    | "creature"
    | "artifact"
    | "enchantment"
    | "land"
    | "permanent";
/** The characteristics read off a cost victim's snapshot (CR 208.1, 202.3). */
export type SacrificedCharacteristic = "power" | "toughness" | "manaValue";
/**
 * CR 608.2h — "the sacrificed <noun>'s power, toughness or mana value". Power
 * and toughness are a creature's only (CR 208.3): any other noun prints the
 * mana value.
 */
const SACRIFICED_CHARACTERISTIC =
    /^the sacrificed (creature|artifact|enchantment|land|permanent)(?:'|’)s (power|toughness|mana value)$/;

/** The cost-victim amount a phrase names, or `null` when it names none. */
export function readSacrificedCharacteristic(phrase: string): AmountIR | null {
    const m = phrase.match(SACRIFICED_CHARACTERISTIC);
    if (m === null) return null;
    const noun = m[1] as SacrificedNoun;
    const characteristic: SacrificedCharacteristic =
        m[2] === "mana value" ? "manaValue" : (m[2] as "power" | "toughness");
    if (characteristic !== "manaValue" && noun !== "creature") return null;
    return { kind: "cost-victim-characteristic", noun, characteristic };
}

/** CR 202.3 + CR 404.1 — the largest mana value in the controller's graveyard. */
const GREATEST_GRAVEYARD_MANA_VALUE =
    "the greatest mana value among cards in your graveyard";
const SOURCE_POWER = /^this creature(?:'|’)s power$/;
/** CR 119.3 — the controller's life-gain tally this turn. */
export const LIFE_GAINED_THIS_TURN = "the amount of life you gained this turn";
/** CR 400.7d — the pronoun is the card itself, the object that entered. */
const MANA_SPENT_ON_SOURCE = "the amount of mana spent to cast her";
const EXILED_CARD_MANA_VALUE = /^the exiled card(?:'|’)s mana value$/;
/** CR 207.2c + CR 305.6 — the controller's Domain, the one owner printed. */
const YOUR_DOMAIN = "the number of basic land types among lands you control";
/** The same tally printed per member ("for each …"). */
const YOUR_DOMAIN_MEMBER = "basic land type among lands you control";
/** CR 608.2h — "twice the number of <set>": the count, doubled. */
const TWICE = "twice ";
const CARDS_IN_HAND_MINUS =
    /^the number of cards in (your|their) hand minus (\S+)$/;
/** CR 107.1b — only "their" is printed (The Rack, Storm World). */
const PRINTED_MINUS_CARDS_IN_HAND =
    /^(\S+) minus the number of cards in their hand$/;
/**
 * CR 107.1 — "<player> gains/loses N life for each <set>". The multiplier is a
 * printed number: "X life for each …" is a product of two variables this
 * grammar does not read.
 */
/** CR 205.3m — "Choose a creature type." The whole sentence; see the branch
 *  in `effectSentence` for why it is anchored at both ends. */
const CHOOSE_CREATURE_TYPE = /^Choose a creature type$/;
/** CR 205.3m (issue #4316) — the same instruction with ONE excluded type. The
 *  type is validated against CR 205.3m's table by the branch, so "other than
 *  Forest" (a land type) stays refused. */
const CHOOSE_CREATURE_TYPE_EXCEPT = /^Choose a creature type other than (.+)$/;
/** CR 205.1a (issue #4316) — the chosen type written onto a subject. "that
 *  type" is the ONLY spelling read: it names the binding the choose sentence
 *  wrote; a literal type ("becomes a Wall") is a different clause. */
const SET_CHOSEN_CREATURE_TYPE = /^(.+) becomes that type (until .+)$/;
/** CR 205.3i / 305.6 — the two-pick land-type instruction, whole. */
const CHOOSE_LAND_TYPES = /^Choose a land type and a basic land type$/;
/** CR 305.7 — the two picks written back, whole but for the duration. "Each
 *  land" is the only subject read: a narrower one ("each land you control")
 *  is a different set this rule has no fixture for. */
const SET_CHOSEN_LAND_TYPE =
    /^Each land of the first chosen type becomes the second chosen type (until .+)$/;
/** CR 614.1a (issue #3811) — the production-colour replacement, whole. */
const REPLACE_MANA_PRODUCTION_COLOR =
    /^Until end of turn, spells and abilities you control that would add colored mana instead add that much (white|blue|black|red|green) mana$/;
/** CR 609.4b (issue #3811) — the until-end-of-turn spend permission, whole.
 *  "colorless" is a mana type (CR 106.1b), so it may be the spent side. */
const GRANT_MANA_SUBSTITUTION =
    /^Until end of turn, you may spend (white|blue|black|red|green|colorless) mana as though it were mana of any (color|type)$/;
/** CR 609.4b / 118.14 (issue #4529) — the one-shot spell-scoped spend
 *  permission, whole. Anchored at both ends: a scope clause appended to it
 *  ("… to cast creature spells") narrows the grant and must not be dropped. */
const GRANT_SPELL_MANA_SUBSTITUTION =
    /^For one spell this turn, you may spend mana as though it were mana of any (color|type) to pay that spell's mana cost$/;
/** CR 107.3f (issue #4529) — the first sentence of a variable payment. */
const PAY_VARIABLE_MANA = "you may pay {X}";
/** CR 118.12 + CR 107.4e — a FIXED mana payment: "you may pay" then pips only,
 *  whole; a guild-hybrid pip ("{W/B}") is one of them, kept as a hybrid pair by
 *  `readManaCost`. A variable {X} is `PAY_VARIABLE_MANA`'s; a non-mana leg
 *  ("pay 2 life") is another payment this rule does not read. */
const PAY_FIXED_MANA =
    /^you may pay ((?:\{(?:[WUBRGC0-9]+|[WUBRG]\/[WUBRG])\})+)$/;
/** CR 107.14 + CR 118.12 — a FIXED energy payment: "you may pay" then energy
 *  symbols only, whole ("you may pay {E}{E}{E}"); paying each {E} removes one
 *  energy counter from the payer (CR 107.14). A leg mixing mana and energy is a
 *  payment no printed trigger clause makes, and is refused. */
const PAY_FIXED_ENERGY = /^you may pay ((?:\{E\})+)$/;
/** CR 118.12 + CR 119.4 — a FIXED mana payment with a life leg, whole: the
 *  pips `PAY_FIXED_MANA` reads, then "and N life" (Miara's "you may pay {1}
 *  and 1 life"). Paying it pays both legs or neither; the life leg is
 *  payable only while the payer's life total is at least N (CR 119.4). The
 *  legs in the printed order only, the count a positive numeral only. */
const PAY_FIXED_MANA_AND_LIFE =
    /^you may pay ((?:\{(?:[WUBRGC0-9]+|[WUBRG]\/[WUBRG])\})+) and ([1-9]\d*) life$/;

/**
 * CR 118.12 — the first sentence of a fixed payment, mana (alone or with a
 * life leg) or energy, read from its lowercase `probe`; `text` is the
 * spelling the prompt carries. Null when the sentence is no fixed payment.
 */
function readFixedPayment(
    probe: string,
    text: string
): RuleResult<SentenceIR> | null {
    const energy = probe.match(PAY_FIXED_ENERGY);
    if (energy !== null)
        return ok({
            role: "pay-fixed" as const,
            text,
            cost: { energy: energy[1]!.length / "{E}".length },
        });
    const withLife = probe.match(PAY_FIXED_MANA_AND_LIFE);
    if (withLife !== null) {
        const read = readManaCost(withLife[1]!);
        if (!read.ok) return fail(read.reason, read.fragment);
        return ok({
            role: "pay-fixed" as const,
            text,
            cost: { mana: read.cost, life: Number(withLife[2]) },
        });
    }
    const mana = probe.match(PAY_FIXED_MANA);
    if (mana === null) return null;
    const read = readManaCost(mana[1]!);
    if (!read.ok) return fail(read.reason, read.fragment);
    return ok({ role: "pay-fixed" as const, text, cost: read.cost });
}
/** CR 508.1c — the player-scoped attack restriction with its evasion
 *  carve-out, whole. */
const PLAYER_ATTACK_PROTECTION =
    /^Until your next turn, you can't be attacked except by creatures with flying and\/or islandwalk$/;
/** CR 510.1c — the source's own assignment suppression, whole. */
const ASSIGNS_NO_COMBAT_DAMAGE = /^(.+) assigns no combat damage this turn$/;
const AND_ASSIGNS_NO_COMBAT_DAMAGE =
    /^(.+) and (.+) assigns no combat damage this turn$/;
/** CR 107.3f (issue #4529) — the payoff sentence of a variable payment. */
const IF_YOU_DO = /^If you do, (.+)$/;
/** CR 118.12 — the consequence sentence of a declined payment. */
const IF_YOU_DONT = /^If you don't, (.+)$/;
/**
 * CR 603.7a — a delayed triggered ability created by the resolving effect,
 * firing at the beginning of the controller's own next upkeep (CR 502).
 */
const AT_YOUR_NEXT_UPKEEP = /^At the beginning of your next upkeep, (.+)$/;
/** CR 603.7b — the head of a repeating cast watch with a stated duration. */
const UNTIL_NEXT_TURN_END_WHENEVER_YOU_CAST =
    /^Until the end of your next turn, whenever you cast a spell, (.+)$/;
/** CR 701.21a — "Then that permanent's controller may sacrifice a land of
 *  their choice": the optional sacrifice of one permanent of a type, by the
 *  controller of the object the sentence before acted on. */
const ACTED_ON_MAY_SACRIFICE =
    /^Then (that (\w+)(?:'|’)s controller) may sacrifice an? (land) of their choice$/;
/** CR 118.12 — the payoff sentence behind a sacrificing player. */
const IF_THE_PLAYER_DOES = /^If the player does, (.+)$/;
/** CR 707.10 + CR 707.10c — the copy the gated player may make. */
const THEY_MAY_COPY_THIS_SPELL =
    "They may copy this spell and may choose a new target for that copy";
/** CR 603.12 — the reflexive sentence behind an action it triggers off. */
const WHEN_YOU_DO = /^When you do, (.+)$/;
/** CR 603.12 + CR 701.9a — "When you discard a nonland card this way, …":
 *  the same reflexive ability, naming the action and the card it was done to. */
const WHEN_YOU_DISCARD_THIS_WAY =
    /^When you (discard an? .*card) this way, (.+)$/;
/** CR 202.3 — the cap the discarded card puts on the reflexive's target. */
const AT_MOST_DISCARDED_MANA_VALUE =
    /^(.+ target .+) with mana value less than or equal to the mana value of the discarded card$/;
/**
 * CR 120.1 + CR 608.2h — in a reflexive body, damage equal to a value of the
 * object the triggering action was performed on: the card discarded, or the
 * creature sacrificed.
 */
const DAMAGE_EQUAL_REFLEXIVE_OBJECT =
    /^(.+) deals damage equal to (?:(that card|the discarded card)(?:'|’)s mana value|(?:that creature|the sacrificed creature)(?:'|’)s power) to (.+)$/;
/** CR 701.17a + CR 202.3 — "Target player mills cards equal to its mana
 *  value", "its" being the discarded card. */
const MILL_EQUAL_DISCARDED =
    /^(.+) mills cards equal to (?:its|that card(?:'|’)s) mana value$/;
/** CR 603.4 + CR 122.1 — the reflexive ability's intervening "if" on the
 *  tally of the object the counter just went on ("it"). */
const WHEN_YOU_DO_AT_COUNTERS =
    /^When you do, if it has (\S+) or more (\S+) counters on it, (.+)$/;
/** CR 121.1 — the first half of a `draw-then-ranged-topdeck`, whole. */
const DRAW_ADDITIONAL_CARDS = /^draw (\S+) additional cards$/;
/** The pick among the cards drawn this turn, whole. */
const CHOOSE_DRAWN_THIS_TURN =
    /^If you do, choose (\S+) cards in your hand drawn this turn$/;
/** What each card not kept costs, whole (CR 119.4 + CR 401.4). */
const PAY_LIFE_OR_TOPDECK =
    /^For each of those cards, pay (\S+) life or put the card on top of your library$/;
/** CR 106.1 — "Add " then one or more coloured / colorless pip symbols, whole. */
const ADD_MANA = /^(That player adds|Add) ((?:\{[WUBRGC]\})+)$/;
/** CR 605.1b — "Its controller adds an additional <mana>" / "Add an additional
 *  <mana>": the recipient, then the mana `readAdditionalMana` reads. */
const ADD_ADDITIONAL_MANA = /^(Its controller adds|Add) an additional (.+)$/;
/** "{G}{G}" or "{G} for each Elf on the battlefield". */
const ADDITIONAL_PIPS = /^((?:\{[WUBRGC]\})+)(?: (for each .+))?$/;
/** CR 608.2c — "That player adds one mana of any type that land produced, and
 *  this enchantment deals 1 damage to the player": two halves in printed
 *  order, "the player" being "that player". */
const ADD_PRODUCED_AND_DAMAGE =
    /^(That player adds one mana of any type that land produced), and (.+ deals \d+ damage) to the player$/;
/** CR 106.1 + CR 107.1 — "Add {R} for each creature you control": the pips,
 *  then the counted-set clause `countedSetRule` reads. */
const ADD_MANA_FOR_EACH = /^Add ((?:\{[WUBRGC]\})+) (for each .+)$/;
/** CR 608.2d + CR 608.2h — "Add {R} or {G} for each Raccoon you control": two
 *  coloured pips, one of them picked per member of the counted set. */
const ADD_EITHER_MANA_FOR_EACH =
    /^Add \{([WUBRG])\} or \{([WUBRG])\} (for each .+)$/;
/** CR 106.1a + CR 107.3 — "Add X mana of any one color": X is the "where X
 *  is …" tail's, bound by `bindWhereX`; a bare X stays unbound and refused. */
const ADD_X_MANA_OF_ANY_ONE_COLOR = /^Add X mana of any one color$/;
/** CR 106.1a — "Add one mana of any color" (Quirion Sentinel): ONE mana of a
 *  colour the controller picks as the effect resolves, i.e. the single-mana
 *  case of "any one color". Exact span: "two mana of any color", "one mana of
 *  any color that …" and "…in any combination of colors" are other reads. */
const ADD_ONE_MANA_OF_ANY_COLOR = /^Add one mana of any color$/;
/** CR 106.1b + CR 605.4a — "Add one mana of any type that permanent
 *  produced", "That player adds one mana of any type that land produced": one
 *  mana of a type the permanent a tapped-for-mana head named produced. */
const ADD_ONE_MANA_OF_PRODUCED_TYPE =
    /^(That player adds|Add) one mana of any type that (land|permanent) produced$/;
/** CR 608.2c — the replacement sentence of a conditional ritual, whole. */
/**
 * CR 500.5 + CR 514.2 — the mana-lifetime sentence after an "Add …": the mana
 * outlives every step and phase boundary until the cleanup step, where the
 * "until end of turn" effect ends and the pool empties as that step ends. The
 * firebending wording ("Until end of combat, …", CR 702.189a) is its keyword's
 * expansion, not a printed sentence this rule reads.
 */
const MANA_LIFETIME_END_OF_TURN =
    "Until end of turn, you don't lose this mana as steps and phases end";

const ADD_MANA_INSTEAD_IF_COUNT =
    /^Add ((?:\{[WUBRGC]\})+) instead if there are (\S+) or more cards in your graveyard$/;

/** CR 106.1 — a run of `{W}{U}{B}{R}{G}{C}` pips as a per-symbol tally. */
function readManaPips(pips: string): EffectManaPool {
    const tally: Record<string, number> = {};
    for (const pip of pips.matchAll(/\{([WUBRGC])\}/g)) {
        const symbol = pip[1]!;
        tally[symbol] = (tally[symbol] ?? 0) + 1;
    }
    return tally as EffectManaPool;
}

/** The mana an "adds an additional …" sentence adds. */
type AdditionalManaIR = Pick<
    Extract<EffectSentenceIR, { readonly kind: "add-mana" }>,
    "mana" | "perSet" | "anyColorPicks"
>;

/**
 * The argument of "adds an additional …", read whole: fixed pips, pips per
 * counted set, one mana of any color, one of the chosen color (CR 607.2d), or
 * two in any combination. Any other amount is refused.
 */
function readAdditionalMana(
    span: string,
    ctx: RuleContext
): RuleResult<AdditionalManaIR> {
    if (span === "one mana of any color")
        return ok({ mana: {}, anyColorPicks: 1 as const });
    if (span === "two mana in any combination of colors")
        return ok({ mana: {}, anyColorPicks: 2 as const });
    if (span === "one mana of the chosen color")
        return ok({ mana: { chosen: 1 } });
    const pips = span.match(ADDITIONAL_PIPS);
    if (pips === null)
        return fail(
            "not an amount of additional mana this grammar knows",
            span
        );
    const mana = readManaPips(pips[1]!);
    if (pips[2] === undefined) return ok({ mana });
    const set = countedSetRule.run(pips[2], ctx);
    return set.ok ? ok({ mana, perSet: set.value }) : set;
}
/** CR 119.3 + CR 702.179f — "You gain life equal to your speed" (Momentum
 *  Breaker). */
const LIFE_EQUAL_SPEED = new RegExp(
    `^(.+) (gain|gains|lose|loses) life equal to ${YOUR_SPEED}$`
);
/** CR 119.3 + CR 202.3 + CR 208.1 — "You lose life equal to its mana value"
 *  (or "that card's", or "that permanent's" — Feed the Swarm), and "You gain
 *  life equal to its power" (Chastise). The characteristic is a capture group
 *  because the same clause shape prints all three; which noun may take which
 *  characteristic is `readActedOnCharacteristic`'s. */
/** CR 109.4 — "Its controller" / "That artifact's controller", a life recipient. */
const ACTED_ON_CONTROLLER = /^(?:Its|That (artifact)'s) controller$/;
/** CR 109.4 — the pronoun spelling of {@link ACTED_ON_CONTROLLER}. */
const ITS_CONTROLLER = "Its controller";
/** "They lose 2 life" — the trigger head's player, as a pronoun. */
const HEAD_PLAYER_PRONOUN = "They";
const LIFE_EQUAL_ACTED_ON = new RegExp(
    `^(.+) (gain|gains|lose|loses) life equal to ${actedOnNounGroup(["it", "card", "permanent"])} ${actedOnCharacteristicGroup(["manaValue", "power", "toughness"])}$`
);
/**
 * CR 119.3 + CR 202.3 — "{self} deals damage equal to that permanent's mana
 * value to target creature" (Orim's Thunder, issue #4221).
 *
 * The neighbouring `DAMAGE` template reads its magnitude as ONE token, so a
 * multi-word amount needs its own pattern rather than a widened `(\S+)`: the
 * amount phrase and the recipient are both open spans, and a single pattern
 * loose enough to hold either would read "deals 3 damage to target creature"
 * as an amount phrase.
 */
const DAMAGE_EQUAL_MANA_VALUE = new RegExp(
    `^(.+) deals damage equal to ${actedOnNounGroup(["permanent"])} mana value to (.+)$`
);
/**
 * CR 120.1 + CR 202.3 + CR 608.2h — "That artifact deals damage equal to its
 * mana value to this creature" (Goblin Tinkerer): the DEALER is the object an
 * earlier sentence acted on, and "its" is that same dealer. One printed noun,
 * checked by the lowering against what was acted on; the magnitude is pinned
 * to "its mana value", the only characteristic the corpus prints here.
 */
const ACTED_ON_DEALS_DAMAGE_EQUAL_MANA_VALUE =
    /^That (\S+) deals damage equal to its mana value to (.+)$/;
/** CR 608.2h + CR 120.1 — each player dealt THEIR own count: one amount per
 *  recipient, so no single counted amount (`countedAmount.ts`) says it. */
const DAMAGE_EACH_PLAYER_COUNT =
    /^(.+) deals damage to each player equal to (twice )?(the number of .+?) that player controls$/;
/**
 * CR 608.2h + CR 208.1 — "{self} deals damage equal to its power to target
 * creature" (Cinder Shade): the dealer's OWN power, last known because the
 * cost sacrificed it.
 *
 * Pinned to the literal "its power": "its toughness" and "its mana value" name
 * the same object but no corpus card prints them at a damage site, so neither
 * has a fixture (ADR 0137 anti-leniency). The neighbouring
 * {@link DAMAGE_EQUAL_MANA_VALUE} reads "that permanent's" — an object an
 * EARLIER SENTENCE acted on — so the two patterns cannot claim one line.
 */
const DAMAGE_EQUAL_OWN_POWER =
    /^(.+) deals damage equal to (twice )?its power to (.+)$/;
/**
 * CR 120.1 + CR 208.1 + CR 608.2h — "<creature> deals damage to itself equal
 * to its power" (Justice Strike, Kiku's Shadow): the dealer is also the
 * recipient. Pinned to "itself" and the plain power: no corpus card prints
 * "twice its power" or another characteristic in this order.
 */
const DAMAGE_TO_ITSELF_EQUAL_POWER =
    /^(.+) deals damage to itself equal to its power$/;
/**
 * CR 120.1 + CR 208.1 + CR 608.2h — "<creature> deals damage equal to (twice)
 * its power to <recipient>" where the dealer is NOT the source: an announced
 * creature target ("Target creature you control …" — Rabid Bite) or the "It"
 * naming the target an earlier sentence announced ("Then it deals …" — Rabid
 * Gnaw). Every other dealer phrase stays refused with the message the
 * own-power branch always gave. Which recipients and which announced
 * antecedents are legal is the lowering's (`lowerDamageByPower`).
 * A `null` recipient is "itself": the dealer is dealt the damage.
 */
function readDamageByPower(
    dealerPhrase: string,
    twice: boolean,
    recipient: string | null,
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    const dealer = subjectRule.run(dealerPhrase, ctx);
    if (
        !dealer.ok ||
        (dealer.value.kind !== "target" &&
            dealer.value.kind !== "announced-pronoun")
    )
        return fail(
            `"${dealerPhrase}" is not a damage source this grammar knows`,
            span
        );
    const amount: AmountIR = { kind: "dealer-power", times: twice ? 2 : 1 };
    if (recipient === null)
        return ok({
            kind: "deal-damage" as const,
            amount,
            to: dealer.value,
            dealer: dealer.value,
            toDealer: true as const,
        } satisfies EffectSentenceIR);
    const to = subjectRule.run(recipient, ctx);
    if (!to.ok) return to;
    return ok({
        kind: "deal-damage" as const,
        amount,
        to: to.value,
        dealer: dealer.value,
    } satisfies EffectSentenceIR);
}
/**
 * CR 608.2c — a drain: "Target player loses 2 life and you gain 2 life". The
 * loss reads through `LIFE` like any other, and the gain is pinned to exactly
 * "you gain N life" (anti-leniency, as `YOU_DRAW_AND_LOSE_LIFE`): every other
 * second half stays refused until a corpus card prints it.
 */
const DRAIN = /^(.+) loses (\S+) life and (you gain \S+ life)$/;
/**
 * CR 115.1 + CR 701.8a — "Destroy target artifact and target enchantment": two
 * announced targets under ONE verb. Each half must open its own "target", so a
 * bare "and" inside one descriptor ("artifact and/or enchantment") is not
 * split here; each half is then read as a destroy of its own, in printed
 * order.
 */
const DESTROY_TWO_TARGETS = /^Destroy (target .+?) and (target .+)$/;
/**
 * CR 608.2c — damage, then the controller's own gain or draw: "{self} deals 2
 * damage to target creature and you gain 2 life", "… to any target and you draw
 * a card". The damage reads through `DAMAGE` like any other and the second half
 * is pinned to exactly "you gain N life" or "you draw N cards" (anti-leniency,
 * as `DRAIN`): its number is printed, not the damage dealt, so the two Ops are
 * independent and resolve in printed order.
 */
const DAMAGE_THEN_GAIN_OR_DRAW =
    /^(.+ deals \S+ damage to .+) and (you gain \S+ life|you draw (?:a card|\S+ cards))$/;
/**
 * CR 120.3 — one dealer, two amounts: "{self} deals 1 damage to any target and
 * 2 damage to each creature". Each half reads through `DAMAGE` like any other;
 * the recipients are pinned to the one printed pair (anti-leniency, as `DRAIN`).
 */
const DAMAGE_TARGET_AND_EACH =
    /^(.+ deals )(\d+ damage to any target) and (\d+ damage to each creature)$/;
/** CR 701.68a — "Blight N", a printed N. */
const BLIGHT = /^Blight ([1-9]\d*)$/;
/** CR 122.1 — "Put N <kind> counters on <object>". CR 122.1b — the one
 *  two-word keyword counter a fixture shows ("a first strike counter",
 *  Sanctuary Smasher); every other kind is one word. */
const COUNTERS = /^Put (\S+) (first strike|\S+) counters? on (.+)$/;
const DISCARD_RANDOM = /^(.+) discards (\S+) cards? at random$/;
/** CR 603.7a — "You draw a card at the beginning of the next turn's upkeep". */
const DELAYED_DRAW_NEXT_UPKEEP =
    /^(?:You draw (\S+) cards?|Draw (a) card) at the beginning of the next turn(?:'|’)s upkeep$/;
/**
 * CR 603.7a — "Return it to its owner's hand at the beginning of the next end
 * step" / "… cleanup step" and "Return that card to the battlefield under its
 * owner's control at the beginning of the next end step". CR 400.3 — "Return
 * it to your hand …" (Cauldron Dance) names the same hand.
 */
const DELAYED_RETURN =
    /^Return (it|that card|this (?:land|artifact|creature|permanent|enchantment)) to (?:(its owner(?:'|’)s|your) hand at the beginning of (?:the|(your)) next (end|cleanup) step|the battlefield under its owner(?:'|’)s control( with an? .+? counter on it)? at the beginning of the next (end) step)$/;
/**
 * CR 400.7 + CR 608.2h — the flicker, whole: "Exile <target>, then return it /
 * that card to the battlefield under its owner's control".
 */
const EXILE_THEN_RETURN =
    /^Exile (.+), then return (?:it|that card) to the battlefield under its owner(?:'|’)s control$/;
/**
 * CR 603.7a — "Exile it at the beginning of the next end step" / "Sacrifice it
 * …" / "Sacrifice that creature …" (Through the Breach) / "Exile that token …"
 * (Stormsplitter) / "Its controller sacrifices it …" (Cauldron Dance,
 * Celestial Sword). "Exile that creature …", "Sacrifice that token …" and
 * "Its controller exiles it …" have no fixture and stay refused.
 */
const DELAYED_REMOVAL_NEXT_END_STEP =
    /^(Exile it|Sacrifice it|Sacrifice (that creature)|Exile (that token)|(Its controller) sacrifices it) at the beginning of the next end step$/;
/** CR 201.4a — "Choose a card name" and its two printed restrictions. */
/** CR 201.4 + CR 701.20a — the Cursed Scroll sentence, whole. */
const NAME_THEN_REVEAL_RANDOM =
    /^Choose a card name, then reveal a card at random from your hand$/;
/**
 * CR 608.2c — the sentences reading the cards just exiled. The "if" wordings
 * are the ones a corpus card with a golden prints; another card type, or "it
 * was" under a noncreature reading, has none and stays refused.
 */
const IF_CREATURE_CARD_EXILED =
    /^If (?:it was a creature card|a creature card (?:was|is) exiled this way), (.+)$/;
const IF_NONCREATURE_CARD_EXILED =
    /^If a noncreature card is exiled this way, (.+)$/;
const FOR_EACH_CREATURE_CARD_EXILED =
    /^For each creature card exiled this way, (.+)$/;
/** CR 201.2a — the gate sentence that reads it back. */
const IF_REVEALED_HAS_CHOSEN_NAME = /^If that card has the chosen name, (.+)$/;
const NAME_CARD =
    /^Choose a (nonland )?card name( other than a basic land card name)?$/;
/** CR 201.4 — a sentence that reads the pick as "that name". */
const DISCARD_NAMED =
    /^(.+) reveals their hand and discards all cards with that name$/;
const DIG_NAMED =
    /^Reveal the top (\S+) cards of your library and put all of them with that name into your hand$/;
const EXILE_REST = /^Exile the rest$/;
/** CR 400.2 — "Look at target player's hand": the owner is a possessive. */
const LOOK_HAND = /^Look at (.+?)(?:'|’)s hand$/;
/** CR 400.2 — "Look at a card at random in target player's hand". */
const LOOK_RANDOM_HAND = /^Look at a card at random in (.+?)(?:'|’)s hand$/;
/** CR 701.20a — "<player> reveals a card at random from their hand". */
const REVEAL_RANDOM_HAND = /^(.+) reveals a card at random from their hand$/;
/** CR 701.9b — "Target player discards two cards": the player's own choice. */
const DISCARD_CHOICE = /^(.+) discards (\S+) cards?$/;
/** CR 701.9b — "Discard a card": the controller discards one of their choice. */
const DISCARD_SELF = "Discard a card";
/** CR 701.9a — "Discard a card at random": the controller's, picked by the PRNG. */
const DISCARD_SELF_AT_RANDOM = "Discard a card at random";
/** CR 701.26a — "<player> taps an untapped <types> they control for each <type> counter on this <noun>". */
const TAP_CHOSEN_PER_COUNTER =
    /^(.+?) taps an untapped (.+?) (?:they|that player) control for each (\S+) counter on this (\S+)$/;
/**
 * CR 608.2c — "You draw a card and you lose 1 life" / "You draw a card and
 * lose 1 life": a draw, then a life loss, the second "you" printed or elided. Anchored at both
 * ends and pinned to exactly these two verbs: every other conjunction stays
 * refused until a corpus card prints it (ADR 0137 anti-leniency).
 */
const YOU_DRAW_AND_LOSE_LIFE =
    /^You (draw \S+ cards?) and (?:you )?(lose \S+ life)$/;
/**
 * CR 608.2c — "You draw a card, gain 1 life, and put a +1/+1 counter on
 * <self>" (Helga, Skittish Seer), "…, lose 1 life, and put a plan counter on
 * <self>" (Robot Domination), "You draw three cards, gain 6 life, and create
 * three … tokens" (Greed's Gambit): three instructions under one printed
 * "you", in order. The verbs are the ones the corpus prints; every other list
 * stays refused.
 */
const YOU_DRAW_LIFE_AND =
    /^You (draw \S+ cards?), ((?:gain|lose) \S+ life), and ((?:put|create) .+)$/;
/**
 * CR 608.2c — "you lose 1 life and create a Treasure token" (Bitterblossom,
 * Obsessive Pursuit): a life loss, then a creation under the same printed
 * "you". Pinned to these two verbs, as the conjunctions above.
 */
const YOU_LOSE_LIFE_AND_CREATE = /^You (lose \S+ life) and (create .+)$/;
/**
 * CR 608.2c — "You draw a card and that opponent discards a card": a draw by
 * the controller, then a discard by the player the head named. Pinned to
 * exactly this pair, like the conjunction above: a different second subject or
 * verb stays refused until a corpus card prints it.
 */
const YOU_DRAW_AND_THAT_OPPONENT_DISCARDS =
    /^You (draw \S+ cards?) and (that opponent discards \S+ cards?)$/;
/**
 * CR 701.26a + CR 122.1d — "Tap [up to one] target <permanent> and put <N>
 * stun counter(s) on it": a tap, then stun counters on the SAME object, the
 * "it" naming the one target the tap announced (CR 608.2c). Pinned to the
 * stun counter and to one announced target: a different counter or a wider
 * announcement stays refused until a corpus card prints it (ADR 0137).
 */
const TAP_AND_STUN_IT =
    /^(Tap (?:up to one )?target .+?) and (put \S+ stun counters? on it)$/;
/** CR 701.17a — "Mill three cards" (the controller's own library). */
/** CR 400.7 — "Return all enchantment cards from your graveyard to the battlefield". */
const RETURN_ALL_FROM_GRAVEYARD =
    /^Return all (\w+) cards from your graveyard to the battlefield( tapped)?$/;
/** CR 113.6b — "return this card from your graveyard to your hand". */
const RETURN_SELF_FROM_GRAVEYARD =
    /^Return this card (?:from your graveyard )?to your hand$/;
/** CR 113.6m + CR 110.5b + CR 508.4 — "Return this card from your graveyard to
 *  the battlefield [tapped [and attacking]]": the source reanimates itself,
 *  entering as the rider says. */
const RETURN_SELF_FROM_GRAVEYARD_TO_BATTLEFIELD =
    /^Return this card (?:from your graveyard )?to the battlefield( tapped( and attacking)?)?$/;
/** CR 603.7a + CR 113.6m — "Return this card from your graveyard to the
 *  battlefield tapped at the beginning of the next end step": the source's own
 *  return, delayed. "From your graveyard" is required, it names the zone the
 *  delayed ability looks in; an entry-counter rider is a different form. */
const RETURN_SELF_FROM_GRAVEYARD_NEXT_END_STEP =
    /^Return this card from your graveyard to the battlefield tapped at the beginning of the next end step$/;
/** CR 303.4f — "return this card from your graveyard to the battlefield attached to that creature". */
const RETURN_SELF_FROM_GRAVEYARD_ATTACHED =
    /^Return this card from your graveyard to the battlefield attached to that creature$/;
/** CR 101.4 — "Each player puts a creature card from their graveyard onto the battlefield". */
const EACH_PLAYER_PUTS =
    /^Each player (puts|may put) an? (.+) card from their (graveyard|hand) onto the battlefield$/;

/** A permanent card type word ("creature", "enchantment") as a `CardType`. */
function permanentCardType(word: string): CardType | null {
    const type = word.charAt(0).toUpperCase() + word.slice(1);
    return (PERMANENT_TYPES as readonly string[]).includes(type)
        ? (type as CardType)
        : null;
}

/** "an artifact, creature, enchantment, or land" → its permanent types. */
function permanentCardTypeList(phrase: string): readonly CardType[] | null {
    const words = phrase.split(/, or |, | or /);
    const types: CardType[] = [];
    for (const word of words) {
        const type = permanentCardType(word);
        if (type === null || types.includes(type)) return null;
        types.push(type);
    }
    return types;
}

/** CR 701.26b — "Untap up to seven lands": a choice, not a target. */
/** "up to one target creature" is a TARGET (CR 115.1) and stays with the
 *  announced-subject path; only an unannounced noun phrase is a choice. */
const UNTAP_UP_TO = /^Untap up to (\S+) (?!target )(.+)$/;
/**
 * CR 701.26a + CR 110.2 — "Tap all lands its controller controls": a tap
 * sweep over the battlefield of the land the trigger head named.
 */
const TAP_LAND_CONTROLLER_SWEEP = /^Tap (all .+) its controller controls$/;
/** CR 106.4 — the tail of a tap sweep over an announced player's permanents. */
const TAP_TARGET_PLAYER_SWEEP =
    /^Tap (all .+) target (?:(opponent) controls|player controls( and that player loses all unspent mana)?)$/;
/** CR 404.1 — "Exile target player's graveyard": the owner is a possessive. */
const EXILE_GRAVEYARD = /^Exile (.+?)(?:'|’)s graveyard$/;
/** CR 205.4a — "Exile all cards from <player>'s graveyard other than basic land cards". */
const EXILE_GRAVEYARD_EXCEPT_BASIC_LANDS =
    /^Exile all cards from (.+?)(?:'|’)s graveyard other than basic land cards$/;
/** CR 701.24a + CR 121.1 — the tail of a three-zone search for a name. */
const SHUFFLE_DRAW_PER_HAND_EXILE =
    "That player shuffles, then draws a card for each card exiled from their hand this way";
/** CR 608.2c — the per-card library sweep behind the graveyard exile. */
const EXILE_SAME_NAME_LIBRARY_COPIES =
    /^For each card exiled this way, search (.+?)(?:'|’)s library for all cards with the same name as that card and exile them$/;
const MILL_IMPERATIVE = /^Mill (\S+) cards?$/;
/** CR 701.17a — "Target player mills three cards". */
const MILL_PLAYER = /^(.+) mills (\S+) cards?$/;
/** CR 111.2 — "Target opponent creates a 1/1 colorless Spirit creature token". */
const OPPONENT_CREATES = /^(Target opponent) creates (.+)$/;
/** CR 401.4 — "Target opponent puts a card from their hand on top of their library". */
const PUT_BACK_PLAYER =
    /^(.+) puts (\S+) cards? from their hand on top of their library( in any order)?$/;
/** CR 121.1 + CR 401.4 — "Draw three cards, then put two cards from your hand on top of your library in any order". */
const DRAW_PUT_BACK =
    /^Draw (\S+) cards?, then put (\S+) cards? from your hand on top of your library( in any order)?$/;
/** CR 701.24a — "Shuffle {self} into its owner's library". */
const SHUFFLE_SELF = `Shuffle ${SELF_MARKER} into its owner's library`;
/** CR 610.3 — "Exile <target> until <this permanent> leaves the battlefield". */
const EXILE_UNTIL_LEAVES = /^Exile (.+) until (.+) leaves the battlefield$/;
/** CR 607.2a — the O-Ring family's linked return. */
const RETURN_EXILED =
    "Return the exiled card to the battlefield under its owner's control";
/** CR 607.2a + CR 400.7 — the hand-disruption family's linked return. */
const RETURN_EXILED_TO_HAND = "Return the exiled card to its owner's hand";
/** CR 607.2a — the same linked move spelled with "put" (Watcher for Tomorrow). */
const PUT_EXILED_INTO_HAND = "Put the exiled card into its owner's hand";
/** CR 607.2a + CR 110.2a — the Parallax family's linked return of the pile. */
const RETURN_ALL_EXILED_WITH =
    "Each player returns to the battlefield all cards they own exiled with it";
/** CR 601.3 + CR 305.1 — Yawgmoth's Will's graveyard permission. */
const GRAVEYARD_PLAY =
    "Until end of turn, you may play lands and cast spells from your graveyard";
/** CR 601.2b / 701.61a — Osteomancer Adept's graveyard permission. */
const GRAVEYARD_FORAGE_CAST =
    "Until end of turn, you may cast creature spells from your graveyard by foraging in addition to paying their other costs";
/** CR 122.1h — the finality rider that permission prints after it. */
const CAST_THIS_WAY_FINALITY =
    "If you cast a spell this way, that creature enters with a finality counter on it";
/** CR 614.1a — Yawgmoth's Will's graveyard redirect. */
const GRAVEYARD_REDIRECT =
    "If a card would be put into your graveyard from anywhere this turn, exile that card instead";
/** CR 614.1a — "If that creature would die this turn, exile it instead". */
const EXILE_IF_DIES = "If that creature would die this turn, exile it instead";
/** CR 603.7a + CR 700.4 — "When the creature dies this turn, exile the creature". */
const EXILE_WHEN_DIES = "When the creature dies this turn, exile the creature";
/** CR 608.2n — "Exile {self}" (the resolving spell exiles itself). */
const EXILE_SELF = `Exile ${SELF_MARKER}`;
const GAIN_CONTROL_VERB = "Gain control of ";
/** CR 701.12a — "Exchange control of <this object> and <target>". */
const EXCHANGE_CONTROL =
    /^Exchange control of (.+?) and (up to one target .+)$/;
/** CR 701.12a — the fallback sentence. */
const EXCHANGE_FALLBACK_SACRIFICE =
    /^If you don't or can't make an exchange, sacrifice (.+)$/;
/** CR 608.2b — the ability-level opt-out of the all-targets-illegal fizzle. */
const RESOLVES_IF_TARGET_ILLEGAL =
    "This ability still resolves if its target becomes illegal";
const WHILE_YOU_CONTROL = " for as long as you control ";
const UNTIL_END_OF_TURN_TAIL = " until end of turn";
/** CR 608.2c — "gain control of …, untap it, and it gains haste until end of
 *  turn": three instructions on one creature in one sentence. */
const GAIN_CONTROL_UNTAP_AND_GRANT =
    /^(Gain control of .+ until end of turn), (untap (?:it|that creature)), and it (gains .+ until end of turn)$/;
/** CR 608.2c — "put a +1/+1 counter on <object> and it gains haste until end of
 *  turn": two instructions on one creature in one sentence. */
const COUNTERS_AND_GRANT =
    /^(Put .+? counters? on (it|that creature|target [^,]+?)) and it (gains .+ until end of turn)$/;
/** CR 115.1 — "Choose target creature." announces and does nothing else; the
 *  sentences after it act on that target. */
const CHOOSE_TARGET_PERMANENT =
    /^Choose ((?:(?:up to )?(?:two|three) )?target .+)$/;
const ATTACH_SELF = /^Attach (.+?) to (.+)$/;
const ENCHANT_HEAD = "Enchant ";
/** CR 701.44a — "<subject> explores". */
const EXPLORE = /^(.+) explores$/;
/** CR 121.1 + CR 701.9a — "Draw a card, then discard a card". */
const LOOT = /^Draw (\S+) cards?, then discard (\S+) cards?$/;
const SHUFFLE_HAND_REDRAW =
    /^Shuffle the cards from your hand into your library, then draw that many cards$/;
/** CR 701.24a + CR 404.1 — "Shuffle your graveyard into your library". */
const SHUFFLE_OWN_GRAVEYARD = "Shuffle your graveyard into your library";
/**
 * CR 701.23a — "Search target player's library for <count> and exile them":
 * the library owner is a target. The count group is read by
 * `readTargetLibrarySearch`; the one quality admitted between the count and
 * the denial verb is "with flashback" (CR 702.34a), and only behind "up to N"
 * (see `search-target-library`); any other quality fails the match.
 */
const SEARCH_TARGET_LIBRARY =
    /^Search (target player|target opponent)'s library for (a card|up to (\S+) cards|(\S+) cards)( with flashback)?(?:,| and) (exile|put) (it|them)(?: into that player's graveyard)?(, then that player shuffles)?$/;
/** CR 608.2c — "If you control <A> and <B>, <body> instead" (either order). */
/** CR 601.2 — the announcing half of a chosen graveyard card's cast grant. */
const CHOOSE_GRAVEYARD_CARD = /^Choose (target .+ card in your graveyard)$/;
/** CR 608.2d — "Choose <a|an> <permanent> you control" (untargeted). */
const CHOOSE_OWN_PERMANENT = /^Choose (an? .+ you control)$/;
/** CR 707.2 — the copy of the permanent the choose sentence picked. */
const COPY_CHOSEN_PERMANENT = "Create a token that's a copy of it";
/** CR 205.2a — "Choose artifact or enchantment": bare card-type words, no article. */
const CHOOSE_CARD_TYPE = /^Choose ([a-z]+(?:, [a-z]+)*,? or [a-z]+)$/;
/** CR 701.8a — the sweep reading the card type the sentence before chose. */
const DESTROY_ALL_OF_CHOSEN_TYPE = "Destroy all permanents of the chosen type";
/**
 * CR 701.21a + CR 608.2b (issue #7206) — the announcing half of a swap:
 * "Choose target <type> a player controls and target <type> card in that
 * player's graveyard" (Goblin Welder). Both halves name ONE permanent type.
 */
const CHOOSE_SWAP_TARGETS =
    /^Choose target (\w+) a player controls and target (\w+) card in that player(?:'|’)s graveyard$/;
/** The swap the two chosen targets feed. */
const SWAP_IF_BOTH_LEGAL =
    /^If both targets are still legal as this ability resolves, that player simultaneously sacrifices the (\w+) and returns the (\w+) card to the battlefield$/;
/** CR 115.1 + CR 601.2c — the announcing head of a fought pair
 *  (`choose-target-pair`): the one printed pair of creature targets. */
const CHOOSE_TARGET_PAIR =
    /^Choose (target creature you control) and (target creature you don(?:'|’)t control)$/;
/** CR 115.1 + CR 603.7a — the announcing head of a watched creature
 *  (`choose-watched-creature`): the one printed creature target. */
const CHOOSE_WATCHED_CREATURE = /^Choose (up to one other target creature)$/;
/** CR 603.7a + CR 700.4 + CR 122.6 — the dies watch the chosen creature feeds
 *  (`dies-return-next-end-step`), whole. */
const DIES_RETURN_NEXT_END_STEP =
    "When it dies this turn, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step";
/** CR 603.7a + CR 603.7b — the combat-damage watch on the creature targeted
 *  before it (`combat-damage-watch-exile`), and the sentence ending its text,
 *  both whole: another recipient ("to a player"), another action ("draw a
 *  card") and another return are neighbours, refused. */
const COMBAT_DAMAGE_WATCH_EXILE =
    "Whenever that creature deals combat damage this turn, you may exile it";
const RETURN_EXILED_WATCHED =
    "If you do, return it to the battlefield under its owner's control";
/** CR 115.1d — the announcing head of a chosen player
 *  (`choose-target-player`): the one printed player target. */
const CHOOSE_TARGET_PLAYER = /^Choose (target opponent)$/;
/** CR 608.2c — the chosen player's branch (`chosen-player-if`). */
const CHOSEN_PLAYER_IF = /^If they (.+?), (they .+)$/;
/** CR 608.2c — the branch's "Otherwise" (`chosen-player-otherwise`). */
const CHOSEN_PLAYER_OTHERWISE = /^Otherwise, (they .+)$/;
/** CR 119.3 — the facts about the chosen player a branch reads. An exact
 *  table: "gained life this turn" and the rest are refused until a card
 *  earns their row. */
const CHOSEN_PLAYER_CONDITIONS: ReadonlyMap<string, "lost-life-this-turn"> =
    new Map([["lost life this turn", "lost-life-this-turn"]]);
/** CR 701.20a + CR 701.9b — the chosen player's revealed hand, the
 *  controller's pick from it, and that card discarded, in one sentence. */
const CHOSEN_PLAYER_HAND_PICK =
    /^they reveal their hand, you choose (.+) from it, and they discard that card$/;
/** CR 701.9a + CR 701.9b — the chosen player discards one card of their
 *  choice. */
const CHOSEN_PLAYER_DISCARD = "they discard a card";

/**
 * CR 115.1d + CR 608.2c — the three sentences of a chosen player's branch
 * (`choose-target-player`, `chosen-player-if`, `chosen-player-otherwise`),
 * as the roles `assembleSentences` folds; `null` = none of them. Each branch
 * body is one of two closed forms naming the chosen player as "they" — the
 * Duress hand reveal (CR 701.20a), then the controller's pick to discard
 * (CR 701.9b), or a plain one-card discard (CR 701.9a). An "If they
 * <fact>, …" with no row and an "Otherwise, they …" with no closed body are
 * not this reader's spans (`null`), so a later reader still sees them; a
 * tabled fact over an unread body fails the span.
 */
function chosenPlayerSentence(span: string): RuleResult<SentenceIR> | null {
    const head = span.match(CHOOSE_TARGET_PLAYER);
    if (head !== null)
        return ok({
            role: "choose-target-player" as const,
            player: { kind: "target", opponent: true },
        });
    const branch = span.match(CHOSEN_PLAYER_IF);
    if (branch !== null) {
        const condition = CHOSEN_PLAYER_CONDITIONS.get(branch[1]!);
        if (condition === undefined) return null;
        const effect = chosenPlayerBranchBody(branch[2]!);
        if (typeof effect === "string") return fail(effect, span);
        return ok({ role: "chosen-player-if" as const, condition, effect });
    }
    const otherwise = span.match(CHOSEN_PLAYER_OTHERWISE);
    if (otherwise !== null) {
        const effect = chosenPlayerBranchBody(otherwise[1]!);
        if (typeof effect === "string") return null;
        return ok({ role: "chosen-player-otherwise" as const, effect });
    }
    return null;
}

/** A chosen player's branch body, or why it is refused. */
function chosenPlayerBranchBody(body: string): EffectSentenceIR | string {
    const player: PlayerRefIR = { kind: "chosen-player" };
    if (body === CHOSEN_PLAYER_DISCARD)
        return { kind: "discard", player, count: { kind: "fixed", value: 1 } };
    const pick = body.match(CHOSEN_PLAYER_HAND_PICK);
    if (pick !== null) {
        const read = readHandPick(pick[1]!);
        return read === null
            ? `"${pick[1]}" is not a card this pick reads`
            : {
                  kind: "reveal-hand-pick",
                  player,
                  filter: read.filter,
                  phrase: read.phrase,
                  route: "discard",
              };
    }
    return `"${body}" is not a branch this chosen player reads`;
}

/** CR 701.14a — the fight the chosen pair feeds (`pair-fight`). */
const PAIR_FIGHT = "Then those creatures fight each other";
/** CR 614.1 — the exile rider of a graveyard cast grant (`cast-exile-rider`). */
const CAST_EXILE_RIDER_TEXT =
    "If that spell would be put into your graveyard, exile it instead";
const CAST_EXILE_RIDER = new RegExp(`^${CAST_EXILE_RIDER_TEXT}$`);
/** CR 701.25a + CR 400.7j — the card a surveil put into the graveyard, back to
 *  hand under a mana-value ceiling (`surveiled-card-to-hand`). */
const SURVEILED_CARD_TO_HAND =
    /^If you put a card with mana value less than or equal to (.+) into your graveyard this way, put that card into your hand$/;
/** The window: "Look at [or Reveal] the top four cards of your library". */
const LIBRARY_LOOK = /^(Look at|Reveal) the top (\S+) cards of your library$/;
/** CR 107.3 + CR 401.4 — the window an X wide whose tail defines X: "Look at
 *  the top X cards of your library, where X is the number of lands you
 *  control". A look only: a reveal with a counted width has no fixture. */
const LIBRARY_LOOK_WHERE_X =
    /^Look at the top X cards of your library, where X is (.+)$/;
/** CR 107.3 — the window twice the announced X wide: "Look at twice X cards
 *  from the top of your library". */
const LIBRARY_LOOK_TWICE_X =
    /^Look at twice X cards from the top of your library$/;
/** CR 701.20a — "Reveal the top card of your library and put that card into your hand". */
const REVEAL_TOP_TO_HAND =
    /^Reveal the top card of your library and put that card into your hand$/;
/** The fallback of a card revealed from among a window ("it"). */
const REVEALED_PICK_UNLESS_PUT =
    "If you don't put it onto the battlefield, put it into your hand";
/** CR 406.3 — the exile-until walk: what ends it. */
const EXILE_UNTIL =
    /^Exile cards from the top of your library until you exile (a nonland card)$/;
/** What the offer behind the walk asks instead of the mana cost (CR 118.9). */
type OfferPayment = "free" | "discard";
/** CR 608.2g + CR 118.9 — the offer behind the walk: its cost waived, or a
 *  card discarded in its place. */
const EXILE_UNTIL_OFFERS: ReadonlyMap<string, OfferPayment> = new Map([
    ["You may cast that card without paying its mana cost", "free"],
    [
        "You may cast that card by discarding a card rather than paying its mana cost",
        "discard",
    ],
]);
function readExileUntilOffer(
    span: string
): Extract<SentenceIR, { role: "exile-until-offer" }> | undefined {
    const payment = EXILE_UNTIL_OFFERS.get(span);
    return payment && { role: "exile-until-offer", payment };
}
/** CR 701.20a — the reveal-until window: what ends the reveal. */
const REVEAL_UNTIL =
    /^Reveal cards from the top of your library until you reveal (a basic land card|a land card|a creature card|a white card)$/;
/** CR 400.7 — the reveal-until routing: the first match, then every other card. */
const REVEAL_UNTIL_ROUTE =
    /^Put that card (into your hand|onto the battlefield) and (?:(?:put )?(?:all other cards revealed this way|the rest) into your (graveyard)|(exile) all other cards revealed this way)$/;
/** CR 603.3d — the head player's choice of an opposing player with more creatures. */
const CHOOSES_PLAYER_MORE_CREATURES =
    /^That player chooses target player who controls more creatures than they do and is their opponent$/;
/** CR 701.20a — the head player's optional reveal-until window. */
const FIRST_PLAYER_REVEAL_UNTIL =
    /^The first player may reveal cards from the top of their library until they reveal (a creature card)$/;
/** CR 400.7 — its routing, gated on the player having taken the option. */
const FIRST_PLAYER_REVEAL_ROUTE =
    /^If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard$/;
/** CR 700.3 — a pile division of a revealed window. */
const PILE_SPLIT = /^An opponent separates those cards into two piles$/;
const PILE_SPLIT_WINDOW =
    /^Reveal the top (\S+) cards of your library and separate them into two piles$/;
const PILE_OPPONENT_PICKS = /^An opponent chooses one of those piles$/;
const PILE_ROUTE =
    /^Put (one|that) pile into your hand and the other into your graveyard$/;
/** CR 701.23d (search) + CR 701.20a (reveal) — a searched pile: "Search your
 *  library for three cards and reveal them", or (CR 701.23a, issue #6475) "up
 *  to four cards with different names". A bare QUANTITY, optionally "up to"
 *  and optionally pairwise distinct by name; a typed search ("three creature
 *  cards", "different powers") is not this window. */
const SEARCH_REVEAL_PILE =
    /^Search your library for (up to )?(\S+) cards( with different names)? and reveal them$/;
/** The other player's pick from the pile: "Target opponent chooses one" /
 *  "Target opponent chooses two of those cards". */
const SEARCH_PILE_PICK =
    /^Target opponent chooses (one|two)(?: of those cards)?$/;
/** The pick to the graveyard, the rest to hand (Gifts Ungiven). */
const SEARCH_PILE_ROUTE_CHOSEN =
    /^Put the chosen cards into your graveyard and the rest into your hand$/;
/** CR 701.24a — the shuffle that ends the search. */
const SEARCH_PILE_SHUFFLE = /^Then shuffle$/;

/** CR 701.24a — the shuffle a "You may" offers after a looked-at library. */
const SHUFFLE_THAT_PLAYER = "You may have that player shuffle";
/** CR 701.24a — "Target player shuffles up to two target cards from their graveyard into their library". */
const SHUFFLE_GRAVEYARD_BACK =
    /^Target player shuffles up to (\S+) target cards from their graveyard into their library$/;
/** CR 401.4 — the one-sentence reorder, looked at by "you". */
const LIBRARY_REORDER =
    /^Look at the top (\S+) cards of (your|target player's|target opponent's) library, then put them back in any order$/;
/** CR 101.4 — the first sentence of the per-land-type bounce. */
const CHOOSE_LAND_PER_BASIC_TYPE =
    /^Each player chooses a land they control of each basic land type$/;
/** CR 101.4 — its second sentence: the picked lands go back to hand. */
const RETURN_CHOSEN_LANDS = /^Return those lands to their owners' hands$/;
/** CR 601.2c — the head of a same-controller pair (`chooseOneOfPair`). */
const SAME_CONTROLLER_PAIR_HEAD =
    "Choose two target creatures controlled by the same player";
/** CR 701.21a — the pair's controller sacrifices the one they pick. */
const PAIR_CONTROLLER_SACRIFICES_ONE =
    "That player sacrifices one of them of their choice";
/** CR 701.21a — the same pick, its other one named by the next sentence. */
const PAIR_CONTROLLER_CHOOSES_AND_SACRIFICES =
    "Their controller chooses and sacrifices one of them";
/** CR 400.3 — the unpicked one of the pair, bounced. */
const PAIR_RETURN_OTHER = "Return the other to its owner's hand";
/** CR 701.13a + CR 122.1 — exile one, P/T counters on the other. */
const PAIR_EXILE_ONE_COUNTERS_OTHER =
    /^Exile one of those creatures and put (\S+) ([+-]\d+\/[+-]\d+) counters on the other$/;
/** CR 101.4 + CR 701.21a — one land per basic land type, sacrifice the rest. */
const KEEP_LAND_PER_BASIC_TYPE =
    /^Each player chooses from the lands they control a land of each basic land type, then sacrifices the rest$/;
/** CR 701.20a + CR 701.9a — reveal the hand, keep one card per colour. */
const KEEP_CARD_PER_COLOR =
    /^Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards$/;
/** CR 702.26b — "<target> phases out". */
const PHASES_OUT = /^(Target .+) phases out$/;
/** CR 101.4 — the keep-one-of-each edict, over a list of permanent types. */
const KEEP_ONE_OF_EACH_TYPE =
    /^Each player chooses from among the permanents they control (.+), then sacrifices the rest$/;
/** CR 205.2a — the permanent types the edict's list names, singular. */
const KEEP_TYPE_NOUNS: ReadonlyMap<string, CardType> = new Map([
    ["an artifact", "Artifact"],
    ["a creature", "Creature"],
    ["an enchantment", "Enchantment"],
    ["a land", "Land"],
]);
/** CR 701.22a — "Scry N": the controller looks at their own library's top N. */
const SCRY_IMPERATIVE = /^Scry (\S+)$/;
/** CR 401.4 — the same reorder, looked at by the previous sentence's player. */
const LIBRARY_REORDER_THAT_PLAYER =
    /^That player looks at the top (\S+) cards of your library, then puts them back in any order$/;
/** The routing half, every matching card: "Put all Goblin cards revealed …". */
const ROUTE_ALL_OF_SUBTYPE =
    /^Put all (\S+) cards revealed this way into your hand and the rest on the bottom of your library in any order$/;
/** The routing half, every card of one card type: "Put all land cards
 *  revealed this way into your hand and the rest into your graveyard". */
const ROUTE_ALL_OF_TYPE =
    /^Put all ([a-z]+) cards revealed this way into your hand and the rest into your graveyard$/;
/** The same route over the type a "Choose …" sentence named. */
const ROUTE_ALL_OF_CHOSEN_TYPE =
    "Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard";
/** The routing half, a pick: "Put one of them into your hand and the rest …",
 *  or the count spelled "Put X cards from among them …". */
const ROUTE_TAKE =
    /^Put (\S+) (?:of (?:them|those cards)|cards from among them) into your hand and the rest (on the bottom of your library in any order|on the bottom of your library in a random order|into your graveyard)$/;

/** The route of a pick that only chose: "Put the chosen cards into your hand and the rest …". */
const ROUTE_CHOSEN =
    /^Put the chosen cards into your hand and the rest (on the bottom of your library in any order|on the bottom of your library in a random order|into your graveyard)$/;

/** The last of the three-sentence routing: "Put the rest on the bottom …". */
const ROUTE_REST_ALONE =
    /^Put the rest (on the bottom of your library in any order|on the bottom of your library in a random order|into your graveyard)$/;

/** CR 701.20e — the three-card window split one card per destination. */
const ROUTE_SPLIT_HAND_BOTTOM_EXILE =
    /^Put one of them into your hand, put one of them on the bottom of your library, and exile one of them$/;

/** The two-card window's routing: "Put one of them into your hand and the other on the bottom of your library". */
const ROUTE_TAKE_OTHER =
    /^Put one of them into your hand and the other on the bottom of your library$/;

/**
 * The same routing, the left-over card going to the graveyard: "Put one [of
 * them | of those cards] into your hand and the other into your graveyard", and
 * the three-card window's "Put two of them …".
 */
const ROUTE_TAKE_OTHER_TO_GRAVEYARD =
    /^Put (one|two of them|one of them|one of those cards) into your hand and the other into your graveyard$/;

const ROUTE_REST: ReadonlyMap<
    string,
    Extract<LibraryRouteIR, { kind: "take" }>["rest"]
> = new Map([
    ["on the bottom of your library in any order", "bottom-any-order"],
    ["on the bottom of your library in a random order", "bottom-random-order"],
    ["into your graveyard", "graveyard"],
]);

/**
 * CR 701.6a — the keyword action, at PROBE casing.
 *
 * Lowercase, unlike the `"Destroy "` / `"Tap "` literals beside it, because
 * this branch is entered through `uncapitalise`: `optionalSentenceRule` hands
 * its inner rule the clause UNCAPITALISED ("you may counter target spell"),
 * and Frilled Mystic prints exactly that. The casing convention lives one
 * level up and is inconsistent there — `kickedSentenceRule` re-capitalises
 * its tail, `optionalSentenceRule` does not — so the probe is what this
 * branch can rely on.
 */
const COUNTER_VERB = "counter ";

/** CR 115.7a — the instruction's opening, sentence-initial casing. */
const RETARGET_VERB = "Change the target of ";
/** CR 115.7 — the one subject phrase the retarget rule reads. */
const RETARGET_SPELL_PHRASE = "target spell with a single target";

/** CR 122.1 — "If there are N or more <kind> counters on <self>, sacrifice it". */
const SACRIFICE_AT_COUNTERS =
    /^If there are (\S+) or more (\S+) counters on (.+), sacrifice it$/;
/**
 * CR 701.6a + CR 113.7a — the counter rider, whole, without its full stop. The
 * "permanent" is the SOURCE of the countered ability (CR 113.7a), which only a
 * counter that can target an ability binds.
 */
const DESTROY_COUNTERED_SOURCE =
    "If a permanent's ability is countered this way, destroy that permanent";
/**
 * CR 613.1f + CR 611.2b — the ability-loss counter rider, whole. The strip
 * lasts while the resolving permanent ("this creature") stays on the battlefield.
 */
const LOSE_ABILITIES_COUNTERED_SOURCE =
    "If an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as this creature remains on the battlefield";
/**
 * CR 702.33g + CR 202.3 — the kicked counter's replacement limit, whole:
 * "counter that spell if its mana value is N or less instead". Printed digits
 * only; "that spell" is the base counter's target, never a second announcement.
 */
const COUNTER_LIMIT_INSTEAD =
    /^counter that spell if its mana value is (\d+) or less instead$/;
/** CR 115.2 — the Blast cycle's conditional destroy target. */
const DESTROY_PERMANENT_IF_COLOR = /^target permanent if it's (blue|red)$/;
/** CR 118.12a — where a counter's punisher clause begins. */
const UNLESS_PAYS = " unless its controller pays ";
/**
 * CR 118.12a + CR 207.2c — the Domain tax, whole: "{1} for each basic land
 * type among lands you control". Anchored over the REST of the sentence, so a
 * tax this grammar does not price fails the counter rather than being dropped
 * — a counter that silently forgot its "unless" is a free counterspell.
 *
 * The price is the LITERAL {1}, not `\{(\d+)\}`: Evasive Action is the only
 * card in the corpus that prints a per-basic-land-type tax, so a captured
 * amount would be an accepted form with no fixture behind it (ADR 0105 § 2)
 * — and a captured {0} lowers to a tax anyone pays, i.e. a counterspell that
 * never counters. The day a second amount prints, capture it and give the
 * capture its own fixture.
 */
const COUNTER_DOMAIN_TAX =
    /^ unless its controller pays \{1\} for each basic land type among lands you control$/;
/**
 * CR 118.12a — the FLAT tax, whole: "{N}" with printed digits and nothing
 * after. A captured {0} would be a tax anyone pays — a counterspell that never
 * counters — so the amount starts at 1; {X}, a colored symbol and a trailing
 * rider fail the anchor and refuse the counter.
 */
const COUNTER_FLAT_TAX = /^ unless its controller pays \{([1-9]\d*)\}$/;
/**
 * CR 107.3a — the announced-X tax, whole: "{X}" and nothing after. X is the
 * value the counterspell's own controller announced; a "where X is …" clause
 * defines X by text (CR 107.3a excludes it) and fails the anchor.
 */
const COUNTER_X_TAX = /^ unless its controller pays \{X\}$/;

/** CR 615.12 — the printed sentence, whole, without its full stop. */
const SUPPRESS_DAMAGE_PREVENTION = "Damage can't be prevented this turn";
/** CR 615.12 + CR 614.9 — both locks on one recipient, this turn. */
const LOCK_DAMAGE_THIS_TURN =
    /^Damage that would be dealt to (.+) this turn can't be prevented or dealt instead to another permanent or player$/;

/**
 * CR 615.7 — the prevention shield's printed form. The size is the printed
 * DIGITS and nothing else (no spelled number, no X, no "that much"): a size
 * this rule has no fixture for is refused, not read. The recipient runs up to
 * the trailing duration, which is read by the duration rule itself.
 */
const PREVENT_NEXT_DAMAGE =
    /^Prevent the next (\d+) damage that would be dealt to (.+?) (this turn)$/;

/**
 * CR 609.7a / 615.1a — a chosen-source shield on "you", whole. The qualifier
 * runs up to "source of your choice" and is read by `chosenSourceQualifier`;
 * the recipient is "you" and nothing else — "to any target", "to target
 * creature" and the recipient-less "would deal damage this turn" are other
 * shields under their own gaps; the trailing duration is read by the duration
 * rule itself.
 */
const PREVENT_NEXT_DAMAGE_FROM_CHOSEN_SOURCE =
    /^The next time an? (?:(.+?) )?source of your choice would deal damage to you (this turn), prevent that damage$/;

/**
 * CR 609.7a — the card types a chosen-source qualifier is read for: the two
 * the corpus prints ("an artifact source", "a land source"). Any other noun is
 * refused, not guessed.
 */
const CHOSEN_SOURCE_TYPE_WORDS: ReadonlySet<string> = new Set([
    "artifact",
    "land",
]);

/**
 * CR 609.7a / 105.1 / 205.2a — the qualifier on "a <qualifier> source of your
 * choice", for exactly the forms the corpus prints: one colour word, two joined
 * by "or" (either colour qualifies), or a card type in
 * `CHOSEN_SOURCE_TYPE_WORDS`. Anything else — three colours, "nonblack", a
 * type and a colour together — is null, and the sentence is refused.
 */
function chosenSourceQualifier(
    text: string
): { colors: Color[] } | { cardType: CardType } | null {
    const colors = text.split(" or ").map((word) => COLOR_WORDS.get(word));
    if (colors.length <= 2 && colors.every((c) => c !== undefined)) {
        return { colors: colors as Color[] };
    }
    const cardType = CHOSEN_SOURCE_TYPE_WORDS.has(text)
        ? TYPE_NOUNS.get(text)?.[0]
        : undefined;
    return cardType === undefined ? null : { cardType };
}

/**
 * CR 615.7 — the announced recipients a prevention shield is read for: "any
 * target", or a single bare "target creature". The creature requirement must
 * carry NOTHING beyond `type` and `count` — a qualifier the subject rule reads
 * ("legendary", "you control", "attacking") is a recipient this rule has no
 * fixture for, and is refused rather than silently dropped.
 */
function isPreventionShieldRecipient(requirement: TargetRequirement): boolean {
    if (requirement.type === "any") return true;
    return (
        requirement.type === "Creature" &&
        requirement.count === 1 &&
        Object.keys(requirement).every((k) => k === "type" || k === "count")
    );
}

/**
 * CR 615.1a — the two-way combat prevention shield's printed form. The
 * shielded object runs up to the trailing duration, which is read by the
 * duration rule itself.
 */
const PREVENT_COMBAT_DAMAGE_TO_AND_BY =
    /^Prevent all combat damage that would be dealt to and dealt by (.+?) (this turn)$/;

/**
 * CR 615.1a — the one-way, source-side combat prevention shield's printed
 * form. The source runs up to the trailing duration, which is read by the
 * duration rule itself. Disjoint from the two-way form above: "to and dealt
 * by" never begins with "by".
 */
const PREVENT_COMBAT_DAMAGE_BY =
    /^Prevent all combat damage that would be dealt by (.+?) (this turn)$/;

/**
 * CR 701.14a — the keyword action "fights", between two printed creatures.
 * The first combatant runs up to the verb; the second is the rest of the span.
 */
const FIGHTS = /^(.+?) fights (.+)$/;

/**
 * CR 614.9 — the redirection shield's printed form. The budget is the printed
 * DIGITS or the announced {X} (Captain's Maneuver is the corpus's only {X}
 * spelling); "that much" and a spelled number are refused, not read. Both
 * recipients run up to their own delimiter, and the trailing duration is read
 * by the duration rule itself.
 */
const REDIRECT_NEXT_DAMAGE =
    /^The next (\d+|X) damage that would be dealt to (.+?) (this turn) is dealt to (.+?) instead$/;

/**
 * CR 509.1b — "<subject> can't block|be blocked this
 * turn". The subject is read by `subjectRule`; the verb is a closed set, so
 * "can't attack or block" (two restrictions in one sentence, Off Balance) is
 * refused rather than read as one, and "can't attack" is refused until a
 * standalone corpus card gives it a fixture (Change of Heart carries Buyback).
 */
const SKIP_NEXT_UNTAP = /^(.+) doesn't untap during your next untap step$/;
/**
 * CR 502.3 — "<target permanent> doesn't untap during its controller's next
 * untap step": the same one-shot lock on ONE announced permanent. Only the
 * permanent's own controller's untap step can untap it (CR 502.3: the active
 * player untaps the permanents THEY control), which is the step the
 * `skipNextUntap` flag is consumed by. The source or a pronoun with this step
 * owner is a different printing and stays refused.
 */
const SKIP_CONTROLLERS_NEXT_UNTAP =
    /^(.+) doesn't untap during its controller's next untap step$/;
/** CR 502.3 — the same lock on every member of a set an earlier sentence acted
 *  on. "That player's next untap step" is refused: the flag is consumed by the
 *  step of whoever controls the permanent then, not by one player's. */
const GROUP_SKIPS_NEXT_UNTAP =
    /^(.+) don't untap during their controllers?'s? next untap steps?$/;
const COMBAT_RESTRICTION = /^(.+) can't (block|be blocked) this turn$/;
const COMBAT_RESTRICTION_WORDS: ReadonlyMap<string, CombatRestrictionIR> =
    new Map([
        ["block", "cant-block"],
        ["be blocked", "cant-be-blocked"],
    ]);
/**
 * CR 509.1c — "<subject> blocks this creature this turn if able". The attacker
 * is the ability's own source, so the subject (the blocker) is the only
 * variable; "blocks target creature …" and "blocks ~" are not read.
 */
const FORCED_BLOCK = /^(.+) blocks this creature this turn if able$/;
/** CR 701.19c — the regeneration lock's printed form. */
const CANT_BE_REGENERATED_THIS_TURN = /^(.+) can't be regenerated this turn$/;
/** CR 701.19c + CR 608.2c — the lock on "a creature dealt damage this way". */
const CANT_BE_REGENERATED_DAMAGED_THIS_WAY =
    "A creature dealt damage this way can't be regenerated this turn";
/** CR 101.2 + CR 601.2 — the opponents' whole-turn cast lock, whole. */
const OPPONENTS_CANT_CAST = "Your opponents can't cast spells this turn";
/**
 * CR 101.2 + CR 601.2 + CR 506.2 — the defending player's whole-turn cast
 * lock, whole. WHO the defending player is the trigger head says (CR 508.5).
 */
const DEFENDING_PLAYER_CANT_CAST =
    "Defending player can't cast spells this turn";
/** CR 305.1 + CR 101.2 — a targeted player's turn-scoped land-play lock, whole. */
const TARGET_PLAYER_CANT_PLAY_LANDS =
    "Target player can't play lands this turn";
/**
 * CR 101.2 + CR 601.2 + CR 602.2 — a targeted player's cast lock (instants and
 * sorceries) AND activation lock (non-mana abilities), whole. Both clauses
 * name the same player, so they are one sentence with one announcement.
 */
const TARGET_PLAYER_CANT_CAST_OR_ACTIVATE =
    "Until end of turn, target player can't cast instant or sorcery spells, and that player can't activate abilities that aren't mana abilities";

/**
 * The subject a one-creature restriction reads: an announced creature, with
 * no "another" exclusion (a restriction has no earlier target to exclude).
 */
function isAnnouncedCreature(subject: SubjectIR): boolean {
    return (
        subject.kind === "target" &&
        subject.requirement.type === "Creature" &&
        subject.another === undefined
    );
}

/**
 * The subject a one-creature turn lock reads: an announced creature, or the
 * pronoun naming the one target an earlier sentence announced ("… deals 1
 * damage to target creature. It can't block this turn."). Whether that target
 * IS a creature the lowering checks, which sees the announcement.
 */
function isAnnouncedCreatureOrPronoun(subject: SubjectIR): boolean {
    return isAnnouncedCreature(subject) || subject.kind === "announced-pronoun";
}

/**
 * CR 115.1 — exactly one announced permanent on the battlefield: a single
 * target whose every type is a permanent type (CR 110.4), no zone override.
 */
function isAnnouncedPermanent(subject: SubjectIR): boolean {
    if (subject.kind !== "target" || subject.another !== undefined)
        return false;
    const { requirement } = subject;
    if (requirement.zone !== undefined) return false;
    if (requirement.count !== undefined && requirement.count !== 1)
        return false;
    const types = Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
    return types.every((type) =>
        (PERMANENT_TYPES as readonly string[]).includes(type)
    );
}

const KEYWORDS = keywordVocabulary();

/**
 * CR 702.34a / 514.2 (issue #4756) — "<subject> gains flashback until end of
 * turn". Only the end-of-turn duration: it is the one the corpus prints, and
 * the one `grantedFlashback`'s cleanup reset honours. An explicit cost
 * ("gains flashback {2}{R}{G} until end of turn") does not match and stays
 * its own Grammar Gap.
 */
const GRANT_FLASHBACK = /^(.+) gains flashback until end of turn$/;
/**
 * CR 615.12 + CR 614.9 — the damage-lock rider, whole. The subject must be the
 * spell itself; both halves ("can't be prevented" AND "or dealt instead to
 * another permanent or player") and the creature condition are required.
 */
const CREATURE_DAMAGE_LOCK =
    /^If (.+) would deal damage to a creature, that damage can't be prevented or dealt instead to another permanent or player$/;
/**
 * CR 120.4a — the excess damage rider, whole, with or without its condition.
 * "That creature" is the one dealt the damage; "the creature you control" is
 * the dealer of a bite, so the condition needs one (`takesExcessRider`).
 */
const EXCESS_TO_CONTROLLER =
    /^(?:Excess|(If the creature you control has trample), excess) damage is dealt to that creature(?:'|’)s controller instead$/;
/** Whether an excess rider can divide this damage: dealt to a creature target
 *  alone, where "that creature" has one reading. A bite names two creatures,
 *  so its rider must be the one that tells them apart. */
function takesExcessRider(
    damage: Extract<EffectSentenceIR, { kind: "deal-damage" }>,
    when: "always" | "dealer-tramples"
): boolean {
    if (
        damage.excessToController !== undefined ||
        damage.creatureDamageLock === true ||
        damage.toDealer === true ||
        damage.to.kind !== "target" ||
        damage.to.requirement.type !== "Creature"
    )
        return false;
    const { dealer } = damage;
    return when === "always"
        ? dealer === undefined && damage.sourceIsActedOn === undefined
        : dealer?.kind === "target" &&
              dealer.requirement.controller === "you" &&
              damage.to.requirement.controller === "opponent";
}
/** CR 702.34a — the pricing sentence, in both of its printed spellings. */
const FLASHBACK_COST_IS_MANA_COST =
    /^The flashback cost is equal to (?:its|that card's) mana cost$/;

/** Exact restriction sentences (CR 602.5). Both templatings are printed. */
const RESTRICTIONS: ReadonlyMap<string, RestrictionIR> = new Map<
    string,
    RestrictionIR
>([
    ["activate only as a sorcery", { kind: "sorcery-only" }],
    ["activate this ability only as a sorcery", { kind: "sorcery-only" }],
    ["activate only once each turn", { kind: "once-per-turn" }],
    ["activate this ability only once each turn", { kind: "once-per-turn" }],
    [
        "activate no more than twice each turn",
        { kind: "max-per-turn", count: 2 },
    ],
    ["activate only during your turn", { kind: "your-turn-only" }],
    ["activate this ability only during your turn", { kind: "your-turn-only" }],
    ["activate only during your upkeep", { kind: "phase", phase: "UPKEEP" }],
    [
        "activate this ability only during your upkeep",
        { kind: "phase", phase: "UPKEEP" },
    ],
    ["any player may activate this ability", { kind: "any-player" }],
    [
        "activate only if this card is in your graveyard",
        { kind: "activate-from-graveyard" },
    ],
]);

/**
 * CR 602.1b (issue #3685) — "Activate only if there are N or more cards in
 * your graveyard", in both printed word orders. Only the UNFILTERED count of
 * the activator's own graveyard: "N or more creature cards" needs a card
 * filter an activation-time condition does not read, so it stays refused under
 * its own key.
 */
const OWN_GRAVEYARD_AT_LEAST = [
    /^activate only if there are (\S+) or more cards in your graveyard$/,
    /^activate only if (\S+) or more cards are in your graveyard$/,
];

/**
 * CR 205.2a — "Activate only if there are N or more card types among cards in
 * your graveyard", the tally `activationCondition` reads through `countTypes`.
 * "N or more permanent types" tallies a narrower set and stays refused.
 */
const ACTIVATE_ONLY_IF_THERE_ARE = /^activate only if (there are .+)$/;

/** "a"/"an" read as one, but no card prints "a or more" — only a cardinal of
 *  two or more is a threshold. */
function readGraveyardThreshold(word: string): number | undefined {
    const count = readNumberWord(word);
    return count === null || count < 2 ? undefined : count;
}

function readOwnGraveyardAtLeast(
    span: string,
    ctx: RuleContext
): RestrictionIR | undefined {
    for (const form of OWN_GRAVEYARD_AT_LEAST) {
        const match = form.exec(span);
        if (match === null) continue;
        const count = readGraveyardThreshold(match[1]!);
        return count === undefined
            ? undefined
            : { kind: "own-graveyard-at-least", count };
    }
    const clause = ACTIVATE_ONLY_IF_THERE_ARE.exec(span);
    if (clause === null) return undefined;
    const tally = graveyardCardTypesRule.run(clause[1]!, ctx);
    return tally.ok
        ? { kind: "own-graveyard-card-types-at-least", count: tally.value }
        : undefined;
}

/** CR 602.5 — the opener of a restriction that carries a condition. */
const ACTIVATE_ONLY_IF = /^activate only if (.+)$/i;

/**
 * CR 602.5 + CR 109.5 (issue #5258) — "Activate only if <player> control(s)
 * N or more <descriptor>" and "… if an opponent controls more <descriptor>
 * than you": the board count read through the condition sub-grammar, so a
 * descriptor this restriction accepts is the one every other "controls" site
 * accepts. Read on the PRINTED span (a subtype keeps its capital); anything
 * the sub-grammar refuses ("lands with the same name", a snow count) is
 * `undefined`, so the sentence fails under its own gap key.
 */
function readControlsRestriction(
    span: string,
    ctx: RuleContext
): RestrictionIR | undefined {
    const match = ACTIVATE_ONLY_IF.exec(span);
    if (match === null) return undefined;
    const clause = match[1]!;
    const counted = countedControlsRule.run(clause, ctx);
    if (counted.ok) return counted.value;
    const more = comparativeControlsRule.run(clause, ctx);
    // The rule refuses "an opponent … than each other player" itself; "that
    // player" has no head to bind at an activation, and "a player" pairs only
    // with "each other player".
    if (!more.ok || more.value.subject !== "opponent") return undefined;
    return { kind: "opponent-controls-more", filter: more.value.filter };
}

/** CR 208.1 — "<self>'s power is N or greater", the activation-time twin of
 *  the state trigger head's `POWER_REACHED`. */
const SOURCE_POWER_AT_LEAST = /^(.+)'s power is (\d+) or greater$/;

/** CR 603.6a — the two printed word orders of one event: "<objects> entered
 *  the battlefield under your control this turn" and "you had <an object>
 *  enter the battlefield under your control this turn". */
const ENTERED_UNDER_YOUR_CONTROL = [
    /^(.+) entered the battlefield under your control this turn$/,
    /^you had (.+) enter the battlefield under your control this turn$/,
];

/** The article or count that opens an entry clause's objects. */
const ENTRY_COUNT_WORDS = /^(?:an?|\S+ or more) /;

/** The filter clauses a per-turn entry record answers (CR 205.2a / 205.3a): it
 *  keeps types and subtypes, no colour, token status, power or name. */
const ENTRY_RECORD_FILTER_KEYS: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
]);

/**
 * CR 603.6a — "a Bird, Frog, Otter, or Rat" / "two or more creatures", the
 * objects of an entry clause. They are read as the objects of the "you
 * control …" clause that prints the same noun phrase, so this restriction
 * accepts no noun the shared controls readers refuse; a clause the entry
 * record cannot answer ("a red creature", "a nontoken artifact") fails.
 */
function readEnteredObjects(
    objects: string,
    ctx: RuleContext
): { filter: PermanentFilter; count: number } | undefined {
    const clause = `you control ${objects}`;
    const counted = countedControlsRule.run(clause, ctx);
    const one = counted.ok ? undefined : controlsRule.run(clause, ctx);
    const read = counted.ok
        ? { filter: counted.value.filter, count: counted.value.atLeast }
        : one?.ok === true && one.value.kind === "controls"
          ? { filter: one.value.filter, count: one.value.atLeast ?? 1 }
          : undefined;
    if (read === undefined) return undefined;
    // The filter's subtypes are any-of, so two of them must be PRINTED as an
    // or-list: "an Elf Warrior" is one permanent with both.
    if ([read.filter.subtypes ?? []].flat().length > 1) {
        const list = readSubtypeList(objects.replace(ENTRY_COUNT_WORDS, ""));
        if (list?.conjunction !== "or") return undefined;
    }
    const keys = Object.keys(read.filter);
    return keys.length > 0 && keys.every((k) => ENTRY_RECORD_FILTER_KEYS.has(k))
        ? read
        : undefined;
}

/**
 * CR 602.5 — "Activate only if …" over what happened this turn or over the
 * source's own power. Read on the PRINTED span: a subtype keeps its capital.
 * Every form is whole: "an opponent lost 3 or more life", "its power is 3 or
 * less" and "this artifact or another artifact entered …" match nothing here
 * and keep their own gap keys.
 */
function readTurnEventRestriction(
    span: string,
    ctx: RuleContext
): RestrictionIR | undefined {
    const match = ACTIVATE_ONLY_IF.exec(span);
    if (match === null) return undefined;
    const clause = match[1]!;
    if (clause === "an opponent lost life this turn")
        return { kind: "opponent-lost-life" };
    const power = SOURCE_POWER_AT_LEAST.exec(clause);
    if (power !== null && isOwnName(power[1]!, ctx))
        return { kind: "source-power-at-least", count: Number(power[2]) };
    for (const form of ENTERED_UNDER_YOUR_CONTROL) {
        const entry = form.exec(clause);
        if (entry === null) continue;
        const read = readEnteredObjects(entry[1]!, ctx);
        return read === undefined
            ? undefined
            : { kind: "entered-under-your-control-at-least", ...read };
    }
    return undefined;
}

function readRestriction(
    span: string,
    ctx: RuleContext
): RestrictionIR | undefined {
    const lower = span.toLowerCase();
    return (
        RESTRICTIONS.get(lower) ??
        readOwnGraveyardAtLeast(lower, ctx) ??
        readControlsRestriction(span, ctx) ??
        readTurnEventRestriction(span, ctx)
    );
}

/**
 * CR 602.5 — one restriction sentence, or two of them joined by "and only"
 * ("Activate only once each turn and only if there are seven or more cards in
 * your graveyard."): both halves must read on their own (the second regains
 * its "activate" head) and be different kinds, since a repeated kind is a
 * line we have misread, not a restriction to merge.
 */
function readRestrictions(
    span: string,
    ctx: RuleContext
): RestrictionIR[] | undefined {
    const single = readRestriction(span, ctx);
    if (single !== undefined) return [single];
    const parts = span.split(" and only ");
    if (parts.length !== 2) return undefined;
    // Both halves keep the printed "activate only" head ("Any player may
    // activate this ability and only …" is not printed English).
    if (!parts[0]!.toLowerCase().startsWith("activate only ")) return undefined;
    const first = readRestriction(parts[0]!, ctx);
    const second = readRestriction(`activate only ${parts[1]}`, ctx);
    if (first === undefined || second === undefined) return undefined;
    if (first.kind === second.kind) return undefined;
    return [first, second];
}

/**
 * CR 613.1f — "<mass subject> gain protection from the chosen color until
 * <duration>", the plural-verb reader for `choose-color-grant-protection`
 * (Glory). The GRANT half a "Choose a color." marker's antecedent feeds; the
 * marker itself is read where restrictions are, in `sentenceRule`.
 */
/**
 * CR 701.42a / 713.1a — the activated form of the meld ability, whose subject is
 * the source. The name is matched greedily up to the one ", exile them": a name
 * may hold a comma. The triggered and "you may pay" forms print other shapes and
 * stay refused under `MELD_CLAUSE_REASON`.
 */
const MELD_ABILITY =
    /^If you both own and control (.+?) and an? (artifact|creature|land) named (.+), exile them, then meld them into .+$/;

/** CR 601.2f + CR 611.2a — the floating reduction of a class of spells. */
const SPELLS_COST_LESS_THIS_TURN =
    /^(.+ spells) you cast this turn cost \{(\d+)\} less to cast$/;

/** CR 613.1f + CR 611.2a — "<group> gain <keywords> until end of turn" /
 *  "… until your next turn", the two durations the single grant reads. */
const MASS_GAIN_KEYWORD =
    /^(.+) gain ([a-z ,]+) (until end of turn|until your next turn)$/;

const MASS_GAIN_PROTECTION_CHOSEN_COLOR =
    /^(.+) gain protection from the chosen color (until .+)$/;

/**
 * CR 207.2c — the ability words, as that rule enumerates them.
 *
 * Lowercased and apostrophe-normalised on the way in, because the Oracle
 * prints them capitalised at the head of a line ("Domain —") and the CR
 * prints "council\u2019s dilemma" with a typographic apostrophe.
 */
const ABILITY_WORDS: ReadonlySet<string> = new Set(
    (
        "adamant, addendum, alliance, battalion, bloodrush, celebration, " +
        "channel, chroma, cohort, constellation, converge, council's dilemma, " +
        "coven, delirium, descend 4, descend 8, disappear, domain, eerie, " +
        "eminence, enrage, fateful hour, fathomless descent, ferocious, " +
        "flurry, formidable, grandeur, hellbent, heroic, imprint, infusion, " +
        "inspired, join forces, kinship, landfall, lieutenant, magecraft, " +
        "metalcraft, morbid, opus, pack tactics, paradox, parley, radiance, " +
        "raid, rally, renew, repartee, revolt, secret council, spell mastery, " +
        "strive, survival, sweep, tempting offer, threshold, undergrowth, " +
        "valiant, vivid, void, will of the council"
    ).split(", ")
);

/** CR 207.2c — whether `head` is one of the ability words the CR lists. */
export function isAbilityWord(head: string): boolean {
    return ABILITY_WORDS.has(head.toLowerCase().replace(/\u2019/g, "'"));
}

/** How the Oracle separates an ability word from the ability it heads. */
const ABILITY_WORD_SEPARATOR = " \u2014 ";

/**
 * CR 207.2c — the sentence with its leading ability word removed, or the
 * sentence unchanged when it has none.
 *
 * Exact by construction: the head must be the WHOLE span before the first
 * em dash separator AND a member of the CR census, so a sentence that merely
 * contains an em dash keeps every word it printed.
 */
export function withoutAbilityWord(span: string): string {
    const at = span.indexOf(ABILITY_WORD_SEPARATOR);
    if (at === -1) return span;
    return isAbilityWord(span.slice(0, at))
        ? span.slice(at + ABILITY_WORD_SEPARATOR.length)
        : span;
}

/**
 * CR 305.6 — the basic land types a "becomes …" clause puts on the table, in
 * printed order, or `null` when the span is not a land-type phrase at all.
 *
 * `null` rather than a failure, because this reader is a DISPATCH test: the
 * same "<subject> becomes <something> <duration>" shape spells the P/T
 * animation ("becomes a 3/3 creature"), the colour change and several static
 * clauses, and a failure here would refuse those before their own branch ran.
 * Everything the reader DOES accept is anchored on the vendored CR 305.6
 * table and on the two printed arities, so a land type Wizards has not
 * printed, a creature type, a three-legged list and an Oxford comma are
 * all outside it and fall through to be refused under their own Grammar
 * Gap key.
 */
function readBasicLandTypes(span: string): readonly string[] | null {
    if (span === ANY_BASIC_LAND_TYPE) return BASIC_LAND_SUBTYPE_ORDER;
    const legs = span.split(" or ");
    // The printed arities are ONE and TWO ("a Forest", "a Plains or an
    // Island"). A longer list is a form no card sets, and a line that offered
    // three of the five would be spelled with commas anyway — so it is
    // refused here rather than read on the strength of the splitter
    // accepting it.
    if (legs.length > 2) return null;
    const types: string[] = [];
    for (const leg of legs) {
        // CR 305.6 names five; every other CR 205.3i land type ("a Desert",
        // "a Gate") is a type a land can HAVE but not one this template ever
        // sets, and a repeated leg would offer the same mode twice.
        const type = BASIC_LAND_TYPE_LEGS.get(leg);
        if (type === undefined) return null;
        if (types.includes(type)) return null;
        types.push(type);
    }
    return types;
}

/**
 * One sentence, without its full stop.
 *
 * Every branch below is entered on an exact keyword and then required to match
 * an ANCHORED pattern over the whole span, so an unrecognised trailing clause
 * fails the sentence instead of being ignored.
 */
/** A chain of exactly one frame of the given name, opened without "Then". */
function isLoneFrame(
    chain: FrameChainIR,
    frame: FrameChainIR["frames"][number]["frame"]
): boolean {
    return (
        chain.continuation === undefined &&
        chain.frames.length === 1 &&
        chain.frames[0]!.frame === frame
    );
}

/**
 * CR 603.7a + CR 118.12 — "At the beginning of your next upkeep, pay {2}{B}":
 * the head of a delayed triggered ability whose body is a lone `pay` frame
 * (its "If you don't, …" is the NEXT sentence, folded by `assembleSentences`).
 * `null` when the sentence is not this form, so every other "At the beginning
 * of your next upkeep" body keeps the reading and gap key it had.
 */
function readDelayedUpkeepPayment(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const head = span.match(AT_YOUR_NEXT_UPKEEP);
    if (head === null) return null;
    const chain = readFrameChain(capitalise(head[1]!), ctx);
    if (chain === null || !chain.ok || !isLoneFrame(chain.value, "pay"))
        return null;
    return ok({
        role: "effect" as const,
        effect: {
            ...chain.value,
            delayed: { timing: "your-next-upkeep" as const, text: span },
        },
    });
}

/**
 * CR 603.7a + CR 603.7b — "Until the end of your next turn, whenever you cast a
 * spell, {self} deals N damage to <target>" (the frame's own doc comment).
 * `null` when the sentence has another head.
 */
function readUntilNextTurnEndCastTrigger(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const head = span.match(UNTIL_NEXT_TURN_END_WHENEVER_YOU_CAST);
    if (head === null) return null;
    const body = sentenceRule.run(capitalise(head[1]!), ctx);
    if (!body.ok) return body;
    const effect = body.value.role === "effect" ? body.value.effect : undefined;
    if (
        effect?.kind !== "deal-damage" ||
        effect.amount.kind !== "fixed" ||
        effect.to.kind !== "target" ||
        effect.sourceIsPronoun !== undefined ||
        effect.sourceIsActedOn !== undefined ||
        effect.dealer !== undefined
    )
        return fail(
            "a cast watch's body is its source's fixed damage to a target",
            span
        );
    return ok({
        role: "effect" as const,
        effect: {
            frames: [
                { frame: "untilNextTurnEndCastTrigger", text: span, effect },
            ],
        },
    });
}

/**
 * CR 118.12 + CR 104.3e — "If you don't, you lose the game": `null` for any
 * other consequence, which keeps the reading it had.
 */
function readIfYouDont(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const m = span.match(IF_YOU_DONT);
    if (m === null) return null;
    const chain = readFrameChain(capitalise(m[1]!), ctx);
    if (chain === null || !chain.ok || !isLoneFrame(chain.value, "loseGame"))
        return null;
    return ok({
        role: "if-you-dont" as const,
        text: span,
        effect: chain.value,
    });
}

const readSentence: Rule<SentenceIR> = subGrammar(
    EFFECT_CLAUSE,
    rule<SentenceIR>(EFFECT_CLAUSE, (printed, ctx) => {
        // CR 207.2c — an ability word is italic decoration at the head of an
        // ability: it "ties together cards that have similar functionality"
        // and has NO rules meaning. Every card that prints one spells the
        // condition or tally out in the text that follows (Evasive Action's
        // Domain names "each basic land type among lands you control" in
        // full), so dropping the word loses nothing and reading it as a noun
        // would lose the sentence. Dropped from the WHOLE vocabulary CR 207.2c
        // enumerates, not from the one word this rule's first card printed —
        // the list is a closed CR census, so a per-card subset would be a
        // catalogue of card names wearing a grammar's clothes.
        const span = withoutAbilityWord(printed);
        const delayedPayment = readDelayedUpkeepPayment(span, ctx);
        if (delayedPayment !== null) return delayedPayment;
        const ifYouDont = readIfYouDont(span, ctx);
        if (ifYouDont !== null) return ifYouDont;
        const castTrigger = readUntilNextTurnEndCastTrigger(span, ctx);
        if (castTrigger !== null) return castTrigger;
        // CR 608.2g — the second half of a fold, not an optional effect (a
        // site with no optional marker reaches it here).
        const offer = readExileUntilOffer(span);
        if (offer !== undefined) return ok(offer);
        const restrictions = readRestrictions(span, ctx);
        if (restrictions !== undefined)
            return ok({ role: "restriction" as const, restrictions });
        if (ADD_MANA_INSTEAD_IF_COUNT.test(span))
            return addManaInsteadIfRule.run(span, ctx);
        if (span === MANA_LIFETIME_END_OF_TURN)
            return ok({
                role: "mana-lifetime" as const,
                persistsUntil: "end-of-turn" as const,
            });
        if (span === "It can't be regenerated")
            return ok({
                role: "modifier" as const,
                modifier: { kind: "cant-be-regenerated" as const },
            });
        // CR 701.12a — the fallback; the sacrificed object (CR 701.21a)
        // must be the source the exchange moves.
        const exchangeFallback = span.match(EXCHANGE_FALLBACK_SACRIFICE);
        if (exchangeFallback !== null) {
            if (!isSelfPhrase(exchangeFallback[1]!))
                return fail(
                    `"${exchangeFallback[1]}" is not the object the exchange moves`,
                    span
                );
            return ok({
                role: "modifier" as const,
                modifier: { kind: "exchange-fallback-sacrifice" as const },
            });
        }
        if (span === RESOLVES_IF_TARGET_ILLEGAL)
            return ok({
                role: "modifier" as const,
                modifier: { kind: "resolves-if-target-illegal" as const },
            });
        if (span === LOSE_ABILITIES_COUNTERED_SOURCE)
            return ok({
                role: "modifier" as const,
                modifier: { kind: "lose-abilities-countered-source" as const },
            });
        if (span === DESTROY_COUNTERED_SOURCE)
            return ok({
                role: "modifier" as const,
                modifier: { kind: "destroy-countered-source" as const },
            });
        const exiledCreature =
            span.match(IF_CREATURE_CARD_EXILED) ??
            span.match(IF_NONCREATURE_CARD_EXILED) ??
            span.match(FOR_EACH_CREATURE_CARD_EXILED);
        if (exiledCreature !== null) {
            const inner = sentenceRule.run(capitalise(exiledCreature[1]!), ctx);
            if (!inner.ok) return inner;
            if (inner.value.role !== "effect")
                return fail(
                    '"exiled this way" feeds a plain effect sentence',
                    span
                );
            return ok({
                role: "exiled-creature-card-gate" as const,
                each: FOR_EACH_CREATURE_CARD_EXILED.test(span),
                gate: {
                    creature: !IF_NONCREATURE_CARD_EXILED.test(span),
                    effect: inner.value.effect,
                },
            });
        }
        // CR 701.19c — "A creature destroyed this way" is the anaphoric noun
        // phrase for the one object the previous destroy destroyed (Damn); the
        // fold checks the noun against that destroy.
        if (span === "A creature destroyed this way can't be regenerated")
            return ok({
                role: "modifier" as const,
                modifier: {
                    kind: "cant-be-regenerated" as const,
                    noun: "Creature" as const,
                },
            });
        // CR 701.19c — the plural pronoun of a sweep ("Destroy all green
        // creatures. They can't be regenerated."); the fold checks the number
        // against the destroy it modifies.
        // CR 701.24a + CR 121.1 — the tail of a three-zone name search; the
        // fold checks that a search sits before it.
        if (span === SHUFFLE_DRAW_PER_HAND_EXILE)
            return ok({
                role: "modifier" as const,
                modifier: { kind: "shuffle-draw-per-hand-exile" as const },
            });
        if (span === "They can't be regenerated")
            return ok({
                role: "modifier" as const,
                modifier: {
                    kind: "cant-be-regenerated" as const,
                    plural: true as const,
                },
            });
        // CR 105.1 — "Choose a color.", a marker (see the role's own doc
        // comment); never printed lowercase (a trigger's effect clause reads
        // it as an antecedent-carrying sentence too, but no corpus card
        // prints it there, so only the sentence-initial casing is read).
        if (span === "Choose a color")
            return ok({ role: "choose-color" as const });
        if (span === CAST_THIS_WAY_FINALITY)
            return ok({ role: "cast-this-way-finality" as const });
        // CR 601.2c + CR 608.2d — the same-controller pair's head and its
        // fates (`chooseOneOfPair`), each read as one exact sentence.
        if (span === SAME_CONTROLLER_PAIR_HEAD)
            return ok({ role: "same-controller-pair" as const });
        if (span === PAIR_CONTROLLER_SACRIFICES_ONE)
            return ok({
                role: "pair-fate" as const,
                fate: { kind: "sacrifice-one" as const },
            });
        if (span === PAIR_CONTROLLER_CHOOSES_AND_SACRIFICES)
            return ok({
                role: "pair-fate" as const,
                fate: { kind: "sacrifice-one" as const },
                awaitsReturnOther: true as const,
            });
        if (span === PAIR_RETURN_OTHER)
            return ok({ role: "pair-return-other" as const });
        const pairExile = span.match(PAIR_EXILE_ONE_COUNTERS_OTHER);
        if (pairExile !== null) {
            const count = readNumberWord(pairExile[1]!);
            if (count === null || count < 2)
                return fail(`"${pairExile[1]}" is not a plural count`, span);
            return ok({
                role: "pair-fate" as const,
                fate: {
                    kind: "exile-one-counters-other" as const,
                    counter: pairExile[2]!,
                    count,
                },
            });
        }
        // CR 101.4 — the two sentences of Planar Overlay's per-land-type
        // bounce (the role's own doc comment).
        if (CHOOSE_LAND_PER_BASIC_TYPE.test(span))
            return ok({ role: "choose-per-basic-land-type" as const });
        if (RETURN_CHOSEN_LANDS.test(span))
            return ok({ role: "return-chosen-lands" as const });
        if (STILL_TYPE_SELF.test(span))
            return ok({
                role: "modifier" as const,
                modifier: {
                    kind: "still-types" as const,
                    types: ["Land"] as readonly CardType[],
                    singular: true as const,
                },
            });
        const still = span.match(STILL_TYPES);
        if (still !== null) {
            const noun = descriptorRule.run(still[1]!, ctx);
            if (!noun.ok) return noun;
            if (
                noun.value.plural !== true ||
                noun.value.types === undefined ||
                Object.keys(noun.value).some(
                    (k) => !["types", "plural"].includes(k)
                )
            )
                return fail(
                    '"They\'re still" names bare plural card types',
                    span
                );
            return ok({
                role: "modifier" as const,
                modifier: {
                    kind: "still-types" as const,
                    types: noun.value.types as readonly CardType[],
                },
            });
        }

        // CR 702.34a / 514.2 (issue #4756) — a granted Flashback, in its two
        // sentences (the role's own doc comment). Read before the effect
        // cascade: its keyword-grant branch would otherwise take the first
        // sentence as a layer-6 grant to a permanent.
        const grantsFlashback = span.match(GRANT_FLASHBACK);
        if (grantsFlashback !== null) {
            const subject = subjectRule.run(grantsFlashback[1]!, ctx);
            if (!subject.ok) return subject;
            return ok({
                role: "flashback-grant" as const,
                subject: subject.value,
            });
        }
        if (FLASHBACK_COST_IS_MANA_COST.test(span))
            return ok({ role: "flashback-cost" as const });

        // CR 601.2 + CR 400.7 — "Choose target <card> in your graveyard." and
        // its "You may cast that card this turn." (the roles' doc comments).
        const chosenCard = span.match(CHOOSE_GRAVEYARD_CARD);
        if (chosenCard !== null) {
            const subject = subjectRule.run(chosenCard[1]!, ctx);
            if (!subject.ok) return subject;
            if (
                subject.value.kind !== "target" ||
                isLandOnlyTarget(subject.value)
            )
                return fail(
                    `"${chosenCard[1]}" is not an announced castable card`,
                    span
                );
            return ok({
                role: "choose-graveyard-card" as const,
                subject: subject.value,
            });
        }
        if (span === "You may cast that card this turn")
            return ok({ role: "cast-chosen-card" as const });

        // CR 608.2d + CR 707.2 — "Choose <a permanent> you control." and its
        // "Create a token that's a copy of it." (the roles' doc comments).
        // A phrase that is not one own permanent ("Choose a color of a
        // permanent you control") falls through to the readers after this.
        const chosenOwn = span.match(CHOOSE_OWN_PERMANENT);
        const filter =
            chosenOwn === null
                ? null
                : readOwnPermanentChoice(chosenOwn[1]!.toLowerCase(), ctx);
        if (filter !== null && filter.ok)
            return ok({
                role: "choose-own-permanent" as const,
                filter: filter.value,
                prompt: `${span}.`,
            });
        if (span === COPY_CHOSEN_PERMANENT)
            return ok({ role: "copy-chosen-permanent" as const });

        // CR 608.2d + CR 205.2a — "Choose artifact or enchantment." and its
        // "Destroy all permanents of the chosen type." (the roles' doc
        // comments). A word that is not a permanent card type is refused.
        const chosenType = span.match(CHOOSE_CARD_TYPE);
        if (chosenType !== null) {
            const types = permanentCardTypeList(chosenType[1]!);
            if (types === null)
                return fail(
                    `"${chosenType[1]}" is not a list of permanent card types`,
                    span
                );
            return ok({
                role: "choose-card-type" as const,
                types,
                prompt: span,
            });
        }
        if (span === DESTROY_ALL_OF_CHOSEN_TYPE)
            return ok({ role: "destroy-chosen-card-type" as const });

        // CR 701.21a + CR 608.2b + CR 400.7 (issue #7206) — "Choose target
        // <type> a player controls and target <type> card in that player's
        // graveyard." and its "If both targets are still legal …" swap.
        const swapTargets = span.match(CHOOSE_SWAP_TARGETS);
        if (swapTargets !== null) {
            const noun = swapTargets[1]!;
            const type = permanentCardType(noun);
            if (type === null || swapTargets[2] !== noun)
                return fail(
                    `"${noun}" is not one permanent type named on both halves`,
                    span
                );
            const sacrificed = subjectRule.run(`target ${noun}`, ctx);
            if (!sacrificed.ok) return sacrificed;
            const returned = subjectRule.run(
                `target ${noun} card from a graveyard`,
                ctx
            );
            if (!returned.ok) return returned;
            if (
                sacrificed.value.kind !== "target" ||
                returned.value.kind !== "target"
            )
                return fail("a swap's halves are announced targets", span);
            return ok({
                role: "choose-swap-targets" as const,
                noun,
                sacrificed: sacrificed.value,
                returned: {
                    ...returned.value,
                    requirement: {
                        ...returned.value.requirement,
                        zoneOwnerOfPriorPermanentController: true,
                    },
                },
            });
        }
        // CR 115.1d + CR 608.2c — "Choose target opponent." and the two
        // branches that name the chosen player (the roles' doc comment).
        const chosenPlayer = chosenPlayerSentence(span);
        if (chosenPlayer !== null) return chosenPlayer;
        // CR 115.1 + CR 601.2c + CR 701.14a — "Choose target creature you
        // control and target creature you don't control." and the fight
        // that ends its run (the roles' doc comment).
        const pair = span.match(CHOOSE_TARGET_PAIR);
        if (pair !== null) {
            const first = subjectRule.run(pair[1]!, ctx);
            if (!first.ok) return first;
            const second = subjectRule.run(pair[2]!, ctx);
            if (!second.ok) return second;
            if (first.value.kind !== "target" || second.value.kind !== "target")
                return fail(
                    "a chosen pair's halves are announced targets",
                    span
                );
            return ok({
                role: "choose-target-pair" as const,
                first: first.value,
                second: second.value,
            });
        }
        if (span === PAIR_FIGHT) return ok({ role: "pair-fight" as const });
        // CR 115.1 + CR 603.7a + CR 700.4 — "Choose up to one other target
        // creature." and the dies watch that ends its run (the roles' doc
        // comment).
        const watched = span.match(CHOOSE_WATCHED_CREATURE);
        if (watched !== null) {
            const target = subjectRule.run(watched[1]!, ctx);
            if (!target.ok) return target;
            if (target.value.kind !== "target")
                return fail("a watched creature is an announced target", span);
            return ok({
                role: "choose-watched-creature" as const,
                target: target.value,
            });
        }
        if (span === COMBAT_DAMAGE_WATCH_EXILE)
            return ok({ role: "combat-damage-watch-exile" as const });
        if (span === DIES_RETURN_NEXT_END_STEP)
            return ok({ role: "dies-return-next-end-step" as const });
        const swap = span.match(SWAP_IF_BOTH_LEGAL);
        if (swap !== null) {
            if (swap[1] !== swap[2])
                return fail(
                    "the sacrificed permanent and the returned card name different types",
                    span
                );
            return ok({
                role: "swap-if-both-legal" as const,
                noun: swap[1]!,
            });
        }

        // CR 615.12 + CR 614.9 — the creature-conditional damage lock rider.
        const damageLock = span.match(CREATURE_DAMAGE_LOCK);
        if (damageLock !== null) {
            if (!isSelfPhrase(damageLock[1]!))
                return fail(
                    `"${damageLock[1]}" is not the spell whose damage is locked`,
                    span
                );
            return ok({ role: "creature-damage-lock" as const });
        }

        // CR 120.4a — the excess damage rider.
        const excess = span.match(EXCESS_TO_CONTROLLER);
        if (excess !== null)
            return ok({
                role: "excess-to-controller" as const,
                when:
                    excess[1] === undefined
                        ? ("always" as const)
                        : ("dealer-tramples" as const),
            });

        // CR 107.3f (issue #4529) — a variable payment in its two sentences
        // (the roles' own doc comment). "You may pay {X}" is the whole first
        // sentence: a trailing "where X is …" or a fixed leg ("{X}{R}") is a
        // different payment this rule does not read.
        if (uncapitalise(span) === PAY_VARIABLE_MANA)
            return ok({ role: "pay-variable-mana" as const, text: span });
        // CR 118.12 — a fixed mana payment in its two sentences; the
        // capitalised spelling a full stop introduces (the trigger site
        // prints it lowercase, `optionalSentenceRule`).
        const fixedPay = readFixedPayment(uncapitalise(span), span);
        if (fixedPay !== null) return fixedPay;
        // CR 608.2c + CR 701.9a — an optional hand cost in its two sentences;
        // the capitalised spelling a full stop introduces, which a spell and
        // a loyalty ability print (they have no `optionalSentenceRule`).
        const handCost = readOptionalHandCost(uncapitalise(span), ctx);
        if (handCost !== null) return handCost;
        const chooseDrawn = span.match(CHOOSE_DRAWN_THIS_TURN);
        if (chooseDrawn !== null) {
            const max = readNumberWord(chooseDrawn[1]!);
            if (max === null || max < 1)
                return fail(`"${chooseDrawn[1]}" is not a count`, span);
            return ok({ role: "choose-drawn-this-turn" as const, max });
        }
        const payOrTopdeck = span.match(PAY_LIFE_OR_TOPDECK);
        if (payOrTopdeck !== null) {
            const costPerKept = readNumberWord(payOrTopdeck[1]!);
            if (costPerKept === null || costPerKept < 1)
                return fail(`"${payOrTopdeck[1]}" is not an amount`, span);
            return ok({ role: "pay-life-or-topdeck" as const, costPerKept });
        }
        const actedOnSacrifice = span.match(ACTED_ON_MAY_SACRIFICE);
        if (actedOnSacrifice !== null) {
            // The pick is the sacrifice frame's own read of "a land"; the
            // chooser is swapped for the acted-on object's controller.
            const chain = readFrameChain(
                `Sacrifice a ${actedOnSacrifice[3]}`,
                ctx
            );
            if (chain === null) return fail("not a sacrifice", span);
            if (!chain.ok) return chain;
            const frame = chain.value.frames[0];
            if (
                chain.value.frames.length !== 1 ||
                frame?.frame !== "sacrifice" ||
                frame.object.kind !== "chosen"
            )
                return fail("not a sacrifice of a chosen permanent", span);
            const player: PlayerRefIR = {
                kind: "acted-on-controller" as const,
                noun: actedOnSacrifice[2]!,
            };
            return ok({
                role: "optional-sacrifice-cost" as const,
                text: capitalise(
                    `${actedOnSacrifice[1]} may sacrifice a ${actedOnSacrifice[3]} of their choice`
                ),
                player,
                effect: { frames: [{ ...frame, player }] },
            });
        }
        const ifThePlayerDoes = span.match(IF_THE_PLAYER_DOES);
        if (ifThePlayerDoes !== null) {
            if (capitalise(ifThePlayerDoes[1]!) !== THEY_MAY_COPY_THIS_SPELL)
                return fail(
                    '"If the player does" feeds only "they may copy this spell"',
                    span
                );
            return ok({
                role: "if-the-player-does" as const,
                text: span,
                effect: { frames: [{ frame: "copySpell" as const }] },
            });
        }
        // CR 608.2c — a hand pick's own gate, folded with the pick it follows.
        const handRoute = HAND_PICK_ROUTES.get(span);
        if (handRoute !== undefined)
            return ok({
                role: "hand-pick-route" as const,
                route: handRoute,
            } satisfies SentenceIR);
        const topCardIfYouDo = readTopCardIfYouDo(span, (sentence) =>
            sentenceRule.run(sentence, ctx)
        );
        if (topCardIfYouDo !== null) return topCardIfYouDo;
        const ifYouDo = span.match(IF_YOU_DO);
        if (ifYouDo !== null) {
            const inner = sentenceRule.run(capitalise(ifYouDo[1]!), ctx);
            if (!inner.ok) return inner;
            if (inner.value.role !== "effect")
                return fail('"If you do" feeds a plain effect sentence', span);
            return ok({
                role: "if-you-do" as const,
                text: span,
                effect: inner.value.effect,
            });
        }

        const thisWay = span.match(WHEN_YOU_DISCARD_THIS_WAY);
        if (thisWay !== null) return readWhenYouDiscardThisWay(thisWay, ctx);

        const atCounters = span.match(WHEN_YOU_DO_AT_COUNTERS);
        const whenYouDo = span.match(WHEN_YOU_DO);
        if (whenYouDo !== null) {
            const intervening =
                atCounters === null
                    ? null
                    : readSelfCounterThreshold(atCounters[1]!, atCounters[2]!);
            if (atCounters !== null && intervening === null)
                return fail('"if it has …" names no counter tally', span);
            const body = atCounters === null ? whenYouDo[1]! : atCounters[3]!;
            const inner = sentenceRule.run(capitalise(body), {
                ...(ctx as ParseContext),
                reflexiveBody: true as const,
            });
            if (!inner.ok) return inner;
            if (inner.value.role !== "effect")
                return fail(
                    '"When you do" feeds a plain effect sentence',
                    span
                );
            return ok({
                role: "when-you-do" as const,
                text: span,
                effect: inner.value.effect,
                ...(intervening === null ? {} : { intervening }),
            });
        }

        const lifeBidding = readLifeBiddingSentence(span);
        if (lifeBidding !== null) return lifeBidding;

        const coinFlip = readCoinFlipSentence(span, (clause) =>
            effectSentence(clause, ctx)
        );
        if (coinFlip !== null) return coinFlip;

        if (CAST_EXILE_RIDER.test(span))
            return ok({
                role: "cast-exile-rider" as const,
            } satisfies SentenceIR);

        const surveiled = span.match(SURVEILED_CARD_TO_HAND);
        if (surveiled !== null) {
            const atMost = whereXAmount(surveiled[1]!, ctx);
            if (!atMost.ok) return atMost;
            return ok({
                role: "surveiled-card-to-hand" as const,
                atMost: atMost.value,
            } satisfies SentenceIR);
        }

        const named = chosenNameSentence(span, ctx);
        if (named !== null) return named;

        const handPick = handPickSentence(span, ctx);
        if (handPick !== null) return handPick;

        const library = libraryHalf(span, ctx);
        if (library !== null) return library;

        const perController = readActedOnControllersSentence(span, ctx);
        if (perController !== null) return perController;

        const searcher = readSearcherChain(span, ctx);
        if (searcher !== null) {
            if (!searcher.ok) return searcher;
            return ok({ role: "effect" as const, effect: searcher.value });
        }

        const exiledOffer = readExiledCardOffer(span);
        if (exiledOffer !== null) {
            if (!exiledOffer.ok) return exiledOffer;
            return ok({
                role: "exiled-card-offer" as const,
                offer: exiledOffer.value,
            } satisfies SentenceIR);
        }
        if (span === EXILED_CARD_TO_HAND)
            return ok({
                role: "exiled-card-to-hand" as const,
            } satisfies SentenceIR);

        const impulse = readImpulsePlaySentence(span);
        if (impulse !== null) {
            if (!impulse.ok) return impulse;
            return ok({
                role: "impulse-play" as const,
                play: impulse.value,
            } satisfies SentenceIR);
        }

        if (span === CHOOSE_ONE_OF_THEM)
            return ok({
                role: "choose-one-exiled" as const,
            } satisfies SentenceIR);

        const countedExile = readCountedLibraryExile(span, ctx);
        if (countedExile !== null) return countedExile;

        const targetBound = readWhereXTargetBound(span, ctx);
        if (targetBound !== null) return targetBound;

        const recoloured = readPumpThenColor(span, (half) =>
            sentenceRule.run(half, ctx)
        );
        if (recoloured !== null) return recoloured;

        // The whole sentence, by exactly one of its two readers (a frame
        // chain, the sentence table);
        // only when none reads it whole is it split at ", then" into two
        // sentences (CR 608.2c), so an exact shape with its own ", then"
        // (the loot, the library look) is never re-read as a chain.
        // CR 701.42a — read before the ", then" chain, whose halves are not
        // sentences here: the exile and the meld are one atomic instruction.
        const meld = span.match(MELD_ABILITY);
        if (meld !== null) {
            if (!isSelfPhrase(uncapitalise(meld[1]!)))
                return fail(`"${meld[1]}" is not the source`, span);
            return ok({
                role: "effect" as const,
                effect: {
                    frames: [
                        {
                            frame: "meld" as const,
                            partnerType: capitalise(meld[2]!) as CardType,
                            partnerName: meld[3]!,
                        },
                    ],
                },
            });
        }
        // CR 601.2f — the class of spells is the shared reader's to read.
        const costLess = span.match(SPELLS_COST_LESS_THIS_TURN);
        if (costLess !== null) {
            const spells = readSpellFilter(costLess[1]!);
            if (!spells.ok) return spells;
            return ok({
                role: "effect" as const,
                effect: {
                    frames: [
                        {
                            frame: "reduceSpellCostThisTurn" as const,
                            amount: Number(costLess[2]),
                            filter: spells.value,
                        },
                    ],
                },
            });
        }
        const { result: whole, frameOpened } = wholeSentence(span, ctx);
        if (whole.ok) return whole;
        // CR 701.23a — a search whose find the NEXT sentence moves: asked
        // only once no reader read the sentence whole.
        const searchPair = readLibrarySearchPairSentence(span, ctx);
        if (searchPair !== null && searchPair.ok) return searchPair;
        const continued = readThenSentence(span, ctx);
        if (continued !== null) return continued;
        // CR 608.2c — ", then" opens after ANY head, a frame chain included
        // ("Return a creature you control to its owner's hand, then destroy
        // all creatures", issue #6631): the head is re-read whole by the
        // same two readers. A sentence that opened a frame chain and is
        // not a ", then" chain either owns its connectors: its refusal is
        // final, never the table's.
        const chained = readThenChain(span, ctx, (tail) =>
            sentenceRule.run(capitalise(tail), ctx)
        );
        if (chained?.ok) return chained;
        // CR 608.2c — "and" is asked last: a sentence any reader owns whole,
        // or a ", then" chain, never splits at an "and" inside it.
        const joined = readAndChain(span, {
            head: (half) => sentenceRule.run(half, ctx),
            behind: (half, head) =>
                pronounFollowerPart(sentenceRule)([head]).run(half, ctx),
            actsOnSource,
            source: SELF_MARKER,
            namesReferent: (head) =>
                announcesTarget(head) ||
                actsOnOwnSubject(head) ||
                untapsOwnSubject(head),
            announcedPronoun: ANNOUNCED_PRONOUN_MARKER,
            attachToEntered: () => {
                const legal = attachableTypes(ctx as ParseContext);
                return !legal.ok
                    ? fail(legal.reason, span)
                    : legal.value.join() !== "Creature"
                      ? fail("only an Equipment's attach is read here", span)
                      : ok({
                            role: "effect" as const,
                            effect: {
                                frames: [{ frame: "attachToEntered" as const }],
                            },
                        });
            },
        });
        if (joined?.ok) return joined;
        if (chained === null) return whole;
        return frameOpened ? whole : deeperFailure(whole, chained);
    })
);

/** "Create … token … "<quoted ability>" …", read whole or not at all. */
function readQuotedTokenSentence(
    span: string,
    ctx: Parameters<typeof createTokenRule.run>[1]
): RuleResult<SentenceIR> | null {
    if (!span.startsWith("Create ") || !span.includes('"')) return null;
    const created = createTokenRule.run(span, ctx);
    if (!created.ok) return null;
    return ok({
        role: "effect" as const,
        effect: {
            kind: "create-token" as const,
            ...created.value,
        } satisfies EffectSentenceIR,
        text: span,
    });
}

/**
 * One effect sentence. A plain `effect` keeps the words it was read from
 * (`text`): a sentence after "When you do, …" is part of the reflexive
 * ability's text (CR 603.12), which `assembleSentences` writes out whole.
 */
const plainSentenceRule: Rule<SentenceIR> = rule<SentenceIR>(
    readSentence.label,
    (span, ctx) => {
        const eachOpponent = readEachOpponentOneTarget(span, ctx);
        if (eachOpponent !== null) return eachOpponent;
        // CR 111.3 — a token whose ability is quoted: the quote's own words
        // ("gets +1/+1", "where X is") would be read as this sentence's
        // verb, so the token rule reads the whole sentence first.
        const quotedToken = readQuotedTokenSentence(span, ctx);
        if (quotedToken !== null) return quotedToken;
        const remain = readRemainExiledSentence(span, ctx as ParseContext);
        if (remain !== null)
            return remain.ok
                ? ok({ role: "remain-exiled" as const, remain: remain.value })
                : remain;
        const followUp = readTokenFollowUp(span, ctx as ParseContext);
        if (followUp !== null)
            return followUp.ok
                ? ok({
                      role: "token-abilities" as const,
                      ...followUp.value,
                      text: span,
                  })
                : followUp;
        const read = readSentence.run(span, ctx);
        // CR 603.7a — asked only once the whole-sentence readers refused, so
        // an exact shape that spells its own watch keeps its reader.
        if (!read.ok) {
            const created = readThisTurnTrigger(span, ctx as ParseContext);
            if (created === null) return read;
            return created.ok
                ? ok({
                      role: "effect" as const,
                      effect: { frames: [created.value] },
                      text: span,
                  })
                : created;
        }
        if (read.value.role !== "effect") return read;
        return ok({ ...read.value, text: span });
    }
);

/** `plainSentenceRule` behind the "you may" a full stop capitalises: the
 *  clause after the marker opens a sentence of its own. */
const optionalActionRule = optionalSentenceRule(
    rule<SentenceIR>(plainSentenceRule.label, (clause, ctx) =>
        plainSentenceRule.run(capitalise(clause), ctx)
    )
);

/**
 * One sentence, or the "You may <action>." an "If you do" gates (CR 118.12).
 * Asked only once the plain reading refused, so an exact shape that spells its
 * own "You may" keeps its reader. The trigger site reads its optional
 * sentences before it gets here (`optionalSentenceRule`).
 */
export const sentenceRule: Rule<SentenceIR> = rule<SentenceIR>(
    plainSentenceRule.label,
    (span, ctx) => {
        const read = plainSentenceRule.run(span, ctx);
        if (read.ok || !span.startsWith(capitalise(MAY_PREFIX))) return read;
        const optional = optionalActionRule.run(span, ctx);
        if (!optional.ok) return deeperFailure(read, optional);
        if (optional.value.role === "pay-fixed") return optional;
        return optional.value.role === "effect" &&
            optional.value.effect.kind === "optional"
            ? ok({
                  role: "optional-action" as const,
                  effect: optional.value.effect,
              })
            : read;
    }
);

/**
 * CR 102.2 + CR 601.2c — "For each opponent, <verb> up to one target <object>
 * that player controls": the engine plays two-player games (ADR 0010), where
 * the player's opponent is the other player, so this is ONE optional target
 * that opponent controls, and the instruction happens once.
 *
 * The instruction is any the sentence grammar reads; "that player" is bound
 * the way a trigger head naming an opponent binds it. The target must be the
 * opponent's own permanent: a card in their graveyard is another choice, and
 * an instruction with no such target is a repetition, not a target.
 */
const FOR_EACH_OPPONENT_ONE_TARGET =
    /^For each opponent, (.*\bup to one target .*\bthat (?:player|opponent) controls\b.*)$/;

function readEachOpponentOneTarget(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const match = span.match(FOR_EACH_OPPONENT_ONE_TARGET);
    if (match === null) return null;
    const read = sentenceRule.run(capitalise(match[1]!), {
        ...(ctx as ParseContext),
        headNamesOpponent: true as const,
    });
    if (!read.ok) return read;
    return read.value.role === "effect"
        ? ok({ ...read.value, text: span })
        : fail(
              `"For each opponent" repeats an effect, not a ${read.value.role}`,
              span
          );
}

/**
 * CR 603.12 — "When you discard a <class> card this way, <effect>": read into
 * the `when-you-do` role with what it asks of the discard. The class is the one
 * a discard payment names, so both spell it through the same reader.
 */
function readWhenYouDiscardThisWay(
    match: RegExpMatchArray,
    ctx: RuleContext
): RuleResult<SentenceIR> {
    const [span, discard, body] = match as unknown as [string, string, string];
    const card = readUnlessPayment(discard, ctx);
    if (!card.ok) return card;
    if (card.value.kind !== "discard-card")
        return fail(`"${discard}" is not one discarded card`, span);
    const capped = body.match(AT_MOST_DISCARDED_MANA_VALUE);
    const inner = sentenceRule.run(
        capitalise(capped === null ? body : capped[1]!),
        { ...(ctx as ParseContext), reflexiveBody: true as const }
    );
    if (!inner.ok) return inner;
    if (inner.value.role !== "effect")
        return fail(
            '"When you discard a card this way" feeds a plain effect sentence',
            span
        );
    return ok({
        role: "when-you-do" as const,
        text: span,
        effect: inner.value.effect,
        thisWay: {
            filter: card.value.filter,
            ...(capped === null
                ? {}
                : { targetAtMostItsManaValue: true as const }),
        },
    });
}

/**
 * CR 608.2h — the sentences only a reflexive body reads, because only there do
 * "that card" and "that creature" name what the triggering action was done to.
 */
function readReflexiveBodySentence(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    if ((ctx as ParseContext).reflexiveBody !== true) return null;
    const discarded = {
        kind: "acted-on-characteristic",
        noun: "card",
        characteristic: "manaValue",
    } as const;
    const damage = span.match(DAMAGE_EQUAL_REFLEXIVE_OBJECT);
    if (damage !== null) {
        const dealer = uncapitalise(damage[1]!);
        if (!isSelfPhrase(dealer))
            return fail(`"${damage[1]}" is not this ability's source`, span);
        const to = subjectRule.run(damage[3]!, ctx);
        if (!to.ok) return to;
        return ok({
            kind: "deal-damage" as const,
            amount:
                damage[2] === undefined
                    ? {
                          kind: "cost-victim-characteristic" as const,
                          noun: "creature" as const,
                          characteristic: "power" as const,
                      }
                    : discarded,
            to: to.value,
        } satisfies EffectSentenceIR);
    }
    const mill = span.match(MILL_EQUAL_DISCARDED);
    if (mill !== null) {
        const player = playerSubject(mill[1]!, ctx);
        return player === null
            ? fail(`"${mill[1]}" is not a player`, span)
            : ok({
                  kind: "mill" as const,
                  player,
                  count: discarded,
              } satisfies EffectSentenceIR);
    }
    return null;
}

const THEN_SENTENCE = "Then ";

/**
 * CR 608.2c — a sentence-initial "Then" ("Destroy target noncreature
 * permanent. Then this Spacecraft deals 4 damage to each creature."): the
 * instructions are followed in the order written, so the word adds nothing a
 * full stop does not already say, and the sentence after it is read by the
 * same grammar as one printed without it. Asked only AFTER the whole sentence
 * failed, so an exact shape that spells its own "Then" ("Then that player
 * shuffles", "Then shuffle") keeps its reader; the frame chain strips the
 * word itself (`readFrameChain`).
 *
 * Fail-closed: only a plain EFFECT is accepted. Every other role (a
 * restriction, a modifier, a fold marker like "If you do" or "Choose a
 * color") is a sentence `assembleSentences` binds to its neighbour, and a
 * "Then" in front of one is a reading the grammar has not earned. `null`
 * when the word is absent or the rest does not read — the whole sentence's
 * own refusal then stands, so the gap key a card carried does not move.
 */
function readThenSentence(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    if (!span.startsWith(THEN_SENTENCE)) return null;
    const rest = sentenceRule.run(
        capitalise(span.slice(THEN_SENTENCE.length)),
        ctx
    );
    return rest.ok && rest.value.role === "effect" ? rest : null;
}

/**
 * CR 608.2c — a whole sentence, by exactly one of its two readers: the Verb
 * Frame chain (`verbFrames.ts`) or the table of whole-sentence kinds
 * (`effectSentence`). `oneOf` semantics, not first-match (`rule.ts`
 * guarantee 3): a sentence two readers accept is an ambiguity of the GRAMMAR
 * and fails the card — which is what makes a kind and a frame chain that read
 * the same sentence impossible to keep side by side (issue #6557).
 *
 * The frame reader answers `null` when the sentence never opened it (no
 * frame verb), and then the table's own refusal is the one reported — so a
 * sentence no frame touches keeps the gap key it had. A frame chain the
 * sentence DID open reports its own refusal: it is the nearer diagnosis, and
 * the member it names is what the Clause Family report groups by.
 *
 * A leading duration over a member list ("Until end of turn, <member>") is
 * not a reader: the Composition Rule that read it was retired with no corpus
 * consumer (issue #6624) — only `set-color-choice` had an open duration slot,
 * and moving the duration to the tail of every other kind's member reads three
 * corpus sentences, none on a card that graduates. The exact shapes that
 * spell their own leading duration out stay the table's.
 */
function wholeSentence(
    span: string,
    ctx: unknown
): { readonly result: RuleResult<SentenceIR>; readonly frameOpened: boolean } {
    const frames = readFrameChain(span, ctx);
    return {
        result: wholeSentenceBy(span, ctx, frames),
        frameOpened: frames !== null,
    };
}

function wholeSentenceBy(
    span: string,
    ctx: unknown,
    frames: ReturnType<typeof readFrameChain>
): RuleResult<SentenceIR> {
    const table = effectSentence(span, ctx);
    const readers: readonly {
        readonly label: string;
        readonly result: RuleResult<SentenceIR> | null;
    }[] = [
        {
            label: "a verb frame chain",
            result:
                frames === null
                    ? null
                    : frames.ok
                      ? ok({ role: "effect" as const, effect: frames.value })
                      : frames,
        },
        {
            label: "a sentence kind",
            result: table.ok
                ? ok({ role: "effect" as const, effect: table.value })
                : table,
        },
    ];
    const hits = readers.filter((r) => r.result !== null && r.result.ok);
    if (hits.length === 1) return hits[0]!.result!;
    if (hits.length > 1)
        return fail(
            `ambiguous sentence: ${hits
                .map((h) => h.label)
                .sort()
                .join(" and ")} both read it`,
            span
        );
    const opened = readers.filter(
        (r) => r.label !== "a sentence kind" && r.result !== null
    );
    if (opened.length === 0) return readers[1]!.result!;
    return opened.map((r) => r.result!).reduce((a, b) => deeperFailure(a, b));
}

/** Of two refusals, the one whose trace got further (`compareTraces`). */
function deeperFailure(
    a: RuleResult<SentenceIR>,
    b: RuleResult<SentenceIR>
): RuleResult<SentenceIR> {
    if (a.ok) return a;
    if (b.ok) return b;
    if (a.trace !== undefined && b.trace !== undefined)
        return compareTraces(a.trace, b.trace) >= 0 ? a : b;
    if (a.trace !== undefined) return a;
    return b;
}

/**
 * CR 106.1 + CR 608.2c — the replacement sentence of a conditional ritual:
 * "Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your
 * graveyard" (Cabal Ritual, behind its CR 207.2c ability word). Exactly one
 * threshold over the controller's graveyard, whole-sentence anchored; the
 * `Add …` it replaces is checked where the pair is folded.
 */
export const addManaInsteadIfRule: Rule<SentenceIR> = rule<SentenceIR>(
    "add mana instead if count",
    (span) => {
        const match = span.match(ADD_MANA_INSTEAD_IF_COUNT);
        if (match === null)
            return fail('not an "Add … instead if there are N" sentence', span);
        const atLeast = readNumberWord(match[2]!);
        if (atLeast === null || atLeast < 1)
            return fail(`"${match[2]}" is not a card count`, span);
        return ok({
            role: "add-mana-instead-if" as const,
            mana: readManaPips(match[1]!),
            condition: { zone: "graveyard" as const, atLeast },
        });
    }
);

/**
 * CR 702.33e — pair a sweep with the kicked sweep that replaces it.
 *
 * Two printed forms, a sweep on BOTH sides: a destroy over a mass subject (a
 * wider reach when kicked), and a damage sweep over the identical recipient
 * sets (a larger amount when kicked). A replacement of another verb, or of a
 * single target, would have to say which object it keeps, so the pair is
 * refused rather than lowered to a guess.
 */
function foldKickedInstead(
    previous: EffectSentenceIR,
    sentence: Extract<SentenceIR, { role: "kicked-instead" }>
): EffectSentenceIR | string {
    const replacement = sentence.replacement;
    // CR 120.3 — a damage sweep replaced by a damage sweep over the SAME
    // recipient sets, only the amount changed (Canopy Surge): nothing is
    // announced on either side, so the two branches share no object to keep.
    const damageSweeps =
        previous.kind === "deal-damage" &&
        replacement.kind === "deal-damage" &&
        (previous.to.kind === "mass" ||
            previous.to.kind === "each-creature-and-player") &&
        JSON.stringify(previous.to) === JSON.stringify(replacement.to);
    const destroySweeps =
        previous.kind === "destroy" &&
        replacement.kind === "destroy" &&
        previous.subject.kind === "mass" &&
        replacement.subject.kind === "mass";
    // CR 702.33e — Kicker: a search of the controller's own library replaced
    // by a larger one put into the SAME zone the same way (Grow from the
    // Ashes). CR 701.23a — a Search announces nothing, so neither branch has
    // an object the other must keep.
    const librarySearches =
        isOwnLibrarySearchChain(previous) &&
        isOwnLibrarySearchChain(replacement) &&
        JSON.stringify(searchDestination(previous)) ===
            JSON.stringify(searchDestination(replacement));
    if (!damageSweeps && !destroySweeps && !librarySearches)
        return '"If it was kicked, … instead" replaces a sweep with a sweep of the same verb, or a library search with a library search';
    return {
        kind: "replace-if-kicked",
        kicked: sentence.kicked,
        base: previous,
        replacement,
    };
}

/**
 * CR 702.33e + CR 202.3 — pair a bounded destroy with the kicked destroy that
 * re-bounds it. The replacement names the base's target by its type
 * ("that artifact") and nothing else may differ, so the new effect is the base
 * with only its bound changed, sharing the base's subject object (the target
 * was announced once, CR 601.2c).
 */
function foldKickedBoundInstead(
    previous: EffectSentenceIR,
    sentence: Extract<SentenceIR, { role: "kicked-bound-instead" }>
): EffectSentenceIR | string {
    if (
        previous.kind !== "destroy" ||
        previous.manaValueAtMost === undefined ||
        previous.subject.kind !== "target" ||
        typeof previous.subject.requirement.type !== "string" ||
        previous.subject.requirement.type.toLowerCase() !== sentence.noun
    )
        return `"that ${sentence.noun}" is not the target of a bounded destroy`;
    return {
        kind: "replace-if-kicked",
        kicked: sentence.kicked,
        base: previous,
        replacement: {
            ...previous,
            manaValueAtMost: sentence.manaValueAtMost,
        },
    };
}

const KICKED_INSTEAD = /^If it was kicked, (.+) instead$/;

/**
 * CR 701.23a — "Search your library for <cards>, put <them> <somewhere>, then
 * shuffle": a bare three-frame chain over the controller's own library, the
 * find moved by its pronoun and nothing announced. Any rider the chain
 * carries (a reveal, a reflexive "if you do", a following play grant) is
 * another form.
 */
function isOwnLibrarySearchChain(effect: EffectSentenceIR): boolean {
    if (effect.kind !== undefined) return false;
    if (
        Object.entries(effect).some(
            ([key, value]) => key !== "frames" && value !== undefined
        )
    )
        return false;
    const [search, move, shuffle, ...rest] = effect.frames;
    return (
        rest.length === 0 &&
        search?.frame === "search" &&
        search.reveal === undefined &&
        move?.frame === "moveZone" &&
        move.object.kind === "pronoun" &&
        shuffle?.frame === "shuffle" &&
        shuffle.player === "you"
    );
}

/** Where a library search chain puts its find, and how (CR 110.5b). */
function searchDestination(effect: EffectSentenceIR): unknown {
    if (effect.kind !== undefined) return null;
    const move = effect.frames[1];
    return move?.frame === "moveZone"
        ? { to: move.to, tapped: move.tapped, under: move.under ?? null }
        : null;
}
/** CR 702.33e + CR 202.3 — the spell-site re-bound, whole. */
const KICKED_BOUND_INSTEAD =
    /^destroy that (\w+) if its mana value is (\d+) or less instead$/;
/** CR 702.33e + CR 601.2d — the divided shield's kicked budget, whole. */
const KICKED_BUDGET_INSTEAD =
    /^prevent the next (\d+) damage this way instead$/;
/** CR 202.3 — the trailing bound of a conditional destroy. */
const MANA_VALUE_BOUND = / if its mana value is (\d+) or less$/;
/** CR 105.2 — the trailing colour-identity gate of a two-target destroy. */
const UNLESS_COLORS_DIFFER = " unless either one is a color the other isn't";

/**
 * Wrap a sentence rule so it also reads CR 702.33e's "If it was kicked,
 * <effect> instead" — the trigger site's replacement sentence.
 *
 * A combinator for the reason `kickedSentenceRule` is one, and the SAME shape:
 * the head is the condition, the tail is the caller's own sentence, so every
 * effect the grammar reads is a candidate replacement and `foldKickedInstead`
 * decides which pairs are one form. Fail-closed like its sibling: a head that
 * reads as the condition with a tail the sentence grammar cannot parse fails
 * the whole span, and a restriction or modifier behind it is a line we have
 * misread.
 */
export function kickedInsteadSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(`kicked instead ${inner.label}`, (span, ctx) => {
        const match = span.match(KICKED_INSTEAD);
        if (match === null) return inner.run(span, ctx);
        const condition = kickedPermanentConditionRule.run(
            "if it was kicked",
            ctx
        );
        if (!condition.ok) return condition;
        const parsed = inner.run(capitalise(match[1]!), ctx);
        if (!parsed.ok) return parsed;
        if (parsed.value.role !== "effect")
            return fail(
                `a kicked replacement is an effect, not a ${parsed.value.role}`,
                span
            );
        return ok({
            role: "kicked-instead" as const,
            kicked: condition.value,
            replacement: parsed.value.effect,
        });
    });
}

const UPGRADE_PUMP = /^that (\w+) gets ([+-]\d+)\/([+-]\d+) (.+)$/;
const UPGRADE_DAMAGE = /^(.+) deals (\S+) damage$/;
/**
 * CR 120.1 + CR 608.2c — "it deals twice that much damage to itself": the
 * same dealer, recipient and read amount as a "deals damage to itself equal
 * to its power" base, scaled. "that much" names the base's own amount, so
 * only that base is upgraded.
 */
const UPGRADE_DAMAGE_TO_ITSELF_TWICE =
    /^it deals twice that much damage to itself$/;
const UPGRADE_LIFE = /^(you|that player) (gain|gains|lose|loses) (\S+) life$/;
const UPGRADE_LOOT = /^draw (\S+) cards?, then discard (\S+) cards?$/;
/** CR 118.12a — "counter that spell unless its controller pays {4}": the
 *  base's own announced spell, a larger flat tax. */
const UPGRADE_COUNTER_TAX =
    /^counter that spell unless its controller pays \{([1-9]\d*)\}$/;

/** CR 401.4 — "put two of them into your hand and the rest on the bottom of
 *  your library in any order": the looked-at cards split another way. */
const UPGRADE_LIBRARY_ROUTE =
    /^put (?:\S+) of them into your hand and the (?:rest|other) .+$/;

/** CR 608.2c — whether a replacement's words may restate only a magnitude of
 *  the effect they replace (`readUpgrade`). */
export function readsAgainstBase(body: string): boolean {
    const damage = body.match(UPGRADE_DAMAGE);
    return (
        (damage !== null && namesDealingSource(damage[1]!)) ||
        [
            UPGRADE_DAMAGE_TO_ITSELF_TWICE,
            UPGRADE_PUMP,
            UPGRADE_LIFE,
            UPGRADE_LOOT,
            UPGRADE_COUNTER_TAX,
            UPGRADE_LIBRARY_ROUTE,
        ].some((form) => form.test(body))
    );
}

/** CR 120.1 — the source of the damage a replacement restates: named again, or
 *  "it", which behind the source's own damage sentence is that source. */
function namesDealingSource(word: string): boolean {
    return word === "it" || isSelfPhrase(word);
}

/** Whether `effect` is one instruction, so that an "instead" behind it cannot
 *  mean only a part of it. */
function isOneInstruction(effect: EffectSentenceIR): boolean {
    return effect.kind === undefined
        ? effect.frames.length === 1 &&
              effect.frames[0]!.frame !== "inOrder" &&
              effect.frames[0]!.frame !== "gate"
        : effect.kind !== "kicked" &&
              effect.kind !== "replace-if-kicked" &&
              effect.kind !== "conjunction" &&
              effect.kind !== "optional";
}

/** Whether two effects give the same instructions, in magnitude or object
 *  alone different. */
function sameInstructions(a: EffectSentenceIR, b: EffectSentenceIR): boolean {
    if (a.kind !== undefined || b.kind !== undefined) return a.kind === b.kind;
    return (
        a.frames.length === b.frames.length &&
        a.frames.every(({ frame }, i) => frame === b.frames[i]!.frame)
    );
}

/**
 * CR 608.2c — fold "If <condition>, <instruction> instead" onto the effect in
 * front of it. A clause that restates only a magnitude is read against that
 * effect (`readUpgrade`); any other replaces it whole.
 *
 * WHICH effect a whole replacement stands for is printed nowhere: it is the
 * one in front when nothing else is, or when both give the same instructions.
 * Behind several effects, or one sentence of several, a different instruction
 * could mean all of them or the last, and is refused.
 */
function foldReplacement(
    effects: readonly EffectSentenceIR[],
    sentence: Extract<SentenceIR, { role: "instead" }>
): EffectSentenceIR | string {
    const previous = effects[effects.length - 1];
    if (previous === undefined)
        return '"… instead" follows no effect it could replace';
    if (previous.kind === undefined && previous.frames[0]!.frame === "gate")
        return '"… instead" behind a conditional effect may replace either branch (CR 608.2c)';
    const against =
        sentence.elided === undefined
            ? null
            : readUpgrade(previous, sentence.elided);
    const elided = against !== null && typeof against !== "string";
    const effect = elided ? against : sentence.effect;
    if (effect === undefined)
        return typeof against === "string"
            ? against
            : '"… instead" reads no replacement';
    if (
        !elided &&
        !sameInstructions(previous, effect) &&
        (effects.length > 1 ||
            (!isOneInstruction(previous) && isOneInstruction(effect)))
    )
        return '"… instead" does not say which of the instructions before it is replaced (CR 608.2c)';
    return {
        frames: [
            {
                frame: "gate",
                condition: sentence.condition,
                effect,
                otherwise: previous,
                replaces: { elided },
            },
        ],
    };
}

/**
 * The replacement clause read AGAINST the effect it replaces (CR 608.2c).
 *
 * Each form changes only a magnitude and names the base effect's referent by
 * anaphora or ellipsis — "that creature gets +5/+5 …", "this enchantment
 * deals 3 damage" (to the same recipient), "that player loses 3 life", "you
 * gain 4 life", "draw two cards, then discard a card", "put two of them into
 * your hand and the rest …" — so the upgraded IR is
 * the base IR with the new magnitude, keeping the base's subject OBJECTS
 * (lowering reads that identity as "the same announced target"). A referent
 * the base does not have, a different action or a different duration is a
 * sentence we have misread, and fails the line.
 */
function readUpgrade(
    base: EffectSentenceIR,
    body: string
): EffectSentenceIR | string {
    switch (base.kind) {
        case "pump": {
            const m = body.match(UPGRADE_PUMP);
            if (m === null) return `"${body}" does not upgrade a pump`;
            // A scaled base ("for each …") is a STEP, and the flat
            // "+5/+5 instead" is a magnitude: copying the base's tally onto it
            // would read the printed 5 as a step of one.
            if (base.perX !== undefined)
                return "a scaled pump has no flat upgrade";
            if (
                base.subject.kind !== "target" ||
                typeof base.subject.requirement.type !== "string" ||
                base.subject.requirement.type.toLowerCase() !== m[1]
            )
                return `"that ${m[1]}" is not the pumped target`;
            const duration = durationRule.run(m[4]!, undefined);
            if (
                !duration.ok ||
                JSON.stringify(duration.value) !== JSON.stringify(base.duration)
            )
                return "the upgraded pump lasts a different duration";
            return {
                ...base,
                power: signedModifier(m[2]!),
                toughness: signedModifier(m[3]!),
            };
        }
        case "deal-damage": {
            if (UPGRADE_DAMAGE_TO_ITSELF_TWICE.test(body)) {
                if (
                    base.toDealer !== true ||
                    base.amount.kind !== "dealer-power" ||
                    base.amount.times !== 1
                )
                    return '"twice that much damage to itself" upgrades only damage a creature deals to itself equal to its power';
                return {
                    ...base,
                    amount: { kind: "dealer-power", times: 2 },
                };
            }
            const m = body.match(UPGRADE_DAMAGE);
            if (
                m === null ||
                !namesDealingSource(m[1]!) ||
                (m[1] === "it" &&
                    (base.dealer !== undefined ||
                        base.sourceIsActedOn !== undefined))
            )
                return `"${body}" does not upgrade the source's damage`;
            const amount = readAmount(m[2]!);
            if (amount === null) return `"${m[2]}" is not a damage amount`;
            return { ...base, amount };
        }
        case "life": {
            const m = body.match(UPGRADE_LIFE);
            if (m === null) return `"${body}" does not upgrade a life change`;
            const who = m[1] === "you" ? "you" : "target";
            if (base.player.kind !== who)
                return `"${m[1]}" is not the player the base effect named`;
            if (!m[2]!.startsWith(base.action))
                return "the upgrade changes gain to lose, or back";
            const amount = readAmount(m[3]!);
            if (amount === null) return `"${m[3]}" is not an amount`;
            return { ...base, amount };
        }
        case "loot": {
            const m = body.match(UPGRADE_LOOT);
            if (m === null) return `"${body}" does not upgrade a loot`;
            const draw = readAmount(m[1]!);
            const discard = readAmount(m[2]!);
            if (draw === null || discard === null)
                return "a loot needs two counts";
            return { ...base, draw, discard };
        }
        case "counter": {
            // CR 118.12a — the punisher's tax raised: the same announced
            // spell ("that spell", CR 601.2c — chosen once), a flat tax on
            // both sides, so only the amount changes.
            const m = body.match(UPGRADE_COUNTER_TAX);
            if (m === null) return `"${body}" does not upgrade a counter tax`;
            if (
                base.subject.kind !== "target" ||
                base.subject.requirement.type !== "spell" ||
                base.unlessPays?.kind !== "flat" ||
                base.destroysCounteredSource === true ||
                base.losesAbilitiesOfCounteredSource === true
            )
                return "only a flat-taxed counter of an announced spell is upgraded";
            return {
                ...base,
                unlessPays: { kind: "flat", amount: Number(m[1]) },
            };
        }
        case "look-distribute": {
            // CR 701.20e — the same cards looked at, split another way.
            const read = UPGRADE_LIBRARY_ROUTE.test(body)
                ? libraryHalf(capitalise(body), undefined)
                : null;
            if (
                read === null ||
                !read.ok ||
                read.value.role !== "library-route" ||
                read.value.route.kind !== "take" ||
                base.route.kind !== "take"
            )
                return `"${body}" does not split a looked-at window another way`;
            return foldLibraryRoute(
                {
                    role: "library-look",
                    reveal: base.reveal,
                    count: base.count,
                },
                read.value.route
            );
        }
        default:
            return `"… instead" does not restate a ${base.kind ?? "verb frame"}`;
    }
}

/**
 * CR 205.1b + CR 613.1d/e/f — the middle and tail of "becomes a N/N … creature
 * with …", the one reading every animated subject shares. Words are read in
 * the order printers set them — ONE colour or the pair "<colour> and
 * <colour>" (CR 105.1), then the creature types (CR 205.3m), then "artifact"
 * — each against its own table; an unknown word refuses the line, so the rule
 * reads exactly the forms with a fixture rather than a near-English superset
 * (ADR 0105 § 2). A `with` tail is a Mechanics Registry keyword or a list of
 * them, "all creature types" alone or after ONE keyword, or ONE quoted
 * ability ("with \"{B}: Regenerate this creature\"", CR 113.1a) read by the
 * slots through `quotedAbilityReader`.
 */
function readAnimationLine(
    middle: string | undefined,
    tail: string | undefined,
    span: string,
    ctx: unknown
): RuleResult<AnimationLineIR> {
    const words = middle === undefined ? [] : middle.split(" ");
    const colors: Color[] = [];
    let at = 0;
    const first = COLOR_WORDS.get(words[0] ?? "");
    if (first !== undefined) {
        colors.push(first);
        at = 1;
        const second =
            words[1] === "and" ? COLOR_WORDS.get(words[2] ?? "") : undefined;
        if (second !== undefined && second !== first) {
            colors.push(second);
            at = 3;
        }
    }
    const subtypes: string[] = [];
    while (at < words.length && CREATURE_SUBTYPES.has(words[at]!))
        subtypes.push(words[at++]!);
    const additionalTypes: CardType[] = [];
    if (words[at] === "artifact") {
        additionalTypes.push("Artifact");
        at += 1;
    }
    if (at < words.length)
        return fail(
            `"${words[at]}" is not read inside an animation's type line`,
            span
        );
    let keywords: readonly KeywordIR[] = [];
    let allCreatureTypes = false;
    let quoted: { text: string; ability: QuotedAbilityIR } | undefined;
    if (tail !== undefined) {
        const quote = tail.match(QUOTED_GRANT_TAIL);
        const all = tail.match(ALL_CREATURE_TYPES_TAIL);
        if (quote !== null) {
            // The granted ability's Oracle text ends with a full stop: inside
            // the marks when the quote closes the printed sentence ("… token
            // that's tapped and attacking."), else left outside them.
            const text = quote[1]!.endsWith(".") ? quote[1]! : `${quote[1]!}.`;
            const ability = readQuotedAbilityOf(text, ctx as ParseContext);
            if (!ability.ok) return ability;
            quoted = { text, ability: ability.value };
        } else if (all !== null) {
            allCreatureTypes = true;
            if (all[1] !== undefined) {
                const keyword = KEYWORDS.get(all[1].toLowerCase());
                if (keyword === undefined)
                    return fail(
                        `"${all[1]}" is not a Mechanics Registry keyword`,
                        span
                    );
                keywords = [keyword];
            }
        } else {
            const list = grantedKeywordList(tail);
            if (list === undefined)
                return fail(
                    `"${tail}" is not a Mechanics Registry keyword or a list of them`,
                    span
                );
            keywords = list;
        }
    }
    return ok({
        colors,
        subtypes,
        additionalTypes,
        keywords,
        ...(allCreatureTypes ? { allCreatureTypes: true as const } : {}),
        ...(quoted !== undefined ? { quoted } : {}),
    });
}

/**
 * CR 205.1b + CR 611.2a — one object's animation (`ANIMATE_ONE`). The subject
 * is the source (`ANIMATED_SOURCE`) or ONE announced target naming a land or
 * a noncreature artifact (`animatedTargetNoun`); a subject that is neither
 * source nor target is not this rule's and falls through (`null`). The duration is printed first
 * ("Until end of turn, "), last, or not at all — never twice. "that's still a
 * land" keeps the types only on a subject that names a land.
 */
function readOneAnimation(
    m: RegExpMatchArray,
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    const [
        ,
        ledText,
        subjectText,
        article,
        p,
        t,
        middle,
        tail,
        still,
        untilText,
    ] = m;
    const led = ledText === "" ? undefined : ledText;
    const until = untilText === "" ? undefined : untilText;
    const source = subjectText!.match(ANIMATED_SOURCE);
    // A led duration lower-cases the subject; an unled one capitalises it.
    if (source !== null && (led !== undefined) !== subjectText!.startsWith("t"))
        return null;
    let subject: SubjectIR;
    let noun: "land" | "artifact" | null;
    if (source !== null) {
        subject = { kind: "self" };
        noun = source[1] as "land" | "artifact";
    } else {
        const target = subjectRule.run(subjectText!, ctx);
        if (!target.ok || target.value.kind !== "target") return null;
        subject = target.value;
        noun = animatedTargetNoun(target.value.requirement);
        if (noun === null)
            return fail(
                "an animated target is a land or a noncreature artifact",
                span
            );
    }
    // CR 205.1b — the article agrees with the spoken P/T ("an 8/8").
    if ((article === "an") !== /^(?:8\d*|11|18)$/.test(p!))
        return fail(`"${article} ${p}/${t}" is not a printed article`, span);
    if (still !== undefined && noun !== "land")
        return fail(
            '"that\'s still a land" restates a land the subject named',
            span
        );
    const line = readAnimationLine(middle, tail, span, ctx);
    if (!line.ok) return line;
    let duration: DurationIR | undefined;
    if (led !== undefined) duration = { kind: "end-of-turn" };
    else if (until !== undefined) {
        const read = durationRule.run(until, ctx);
        if (!read.ok) return read;
        duration = read.value;
    }
    return ok({
        kind: "animate" as const,
        subject,
        power: signedModifier(p!),
        toughness: signedModifier(t!),
        ...(duration !== undefined ? { duration } : {}),
        ...(still !== undefined ? { retainsTypes: true as const } : {}),
        line: line.value,
        ...(noun === "land" ? { restates: "land" as const } : {}),
    } satisfies EffectSentenceIR);
}

/**
 * CR 205.1b — the card type an announced animation target names: "target
 * land [you control]" is a land, "target noncreature artifact [you control]"
 * an artifact; any other requirement names neither. The artifact must be a
 * NONCREATURE one: "becomes a [creature types] artifact creature" replaces
 * the creature types it had, and the `animate` Op only adds.
 */
function animatedTargetNoun(
    requirement: TargetRequirement
): "land" | "artifact" | null {
    if (requirement.count !== 1) return null;
    if (requirement.type === "Land") return "land";
    if (
        requirement.type === "Artifact" &&
        [requirement.excludeTypes ?? []].flat().includes("Creature")
    )
        return "artifact";
    return null;
}

/**
 * CR 301.7b — "This Vehicle becomes an artifact creature until end of turn":
 * the source's own animation at its printed power and toughness, keeping its
 * types (`retainsTypes`, no `self` type line to add).
 */
function readVehicleSelfAnimation(
    m: RegExpMatchArray,
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    const context = ctx as Partial<ParseContext>;
    const typeLine = context.typeLine;
    if (
        typeLine === undefined ||
        typeLine.hostTypeOnly === true ||
        !typeLine.subtypes.includes("Vehicle") ||
        !typeLine.types.includes("Artifact") ||
        typeLine.types.includes("Creature")
    )
        return fail(
            "only a noncreature artifact Vehicle animates as one (CR 301.7b)",
            span
        );
    const power = context.card?.power;
    const toughness = context.card?.toughness;
    if (
        power === undefined ||
        toughness === undefined ||
        !/^\d+$/.test(power) ||
        !/^\d+$/.test(toughness)
    )
        return fail("a Vehicle animates at a numeric printed P/T", span);
    const duration = durationRule.run(m[1]!, ctx);
    if (!duration.ok) return duration;
    return ok({
        kind: "animate" as const,
        subject: { kind: "self" as const },
        power: Number(power),
        toughness: Number(toughness),
        duration: duration.value,
        retainsTypes: true as const,
    } satisfies EffectSentenceIR);
}

/**
 * CR 205.1a + CR 613.1d — "{self} becomes a N/N [color] <Subtype> creature".
 * Subject is the source only; words are read in printed order (colour, then ONE
 * creature subtype) so a colour list, a second subtype or an unknown word
 * refuses the line (ADR 0105 § 2).
 */
function readBecomeCreature(
    m: RegExpMatchArray,
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    const subject = subjectRule.run(m[1]!, ctx);
    if (!subject.ok) return subject;
    if (subject.value.kind !== "self")
        return fail("a type-line replacement is read on the source only", span);
    return readReplacedTypeLine(subject.value, m[4]!, m[2]!, m[3]!, span);
}

/**
 * CR 613.1f + CR 205.1a — "<subject> loses all abilities and becomes a
 * [color] <Subtype> creature with base power and toughness N/N". The subject
 * is ONE announced target (no printed card has the source form); a sweep ("each creature target
 * player controls") has no selector the Ops could name and is refused.
 */
function readLoseAbilitiesBecomeCreature(
    m: RegExpMatchArray,
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    const subject = subjectRule.run(m[1]!, ctx);
    if (!subject.ok) return subject;
    if (subject.value.kind !== "target")
        return fail("an ability strip is read on an announced target", span);
    return readReplacedTypeLine(subject.value, m[2]!, m[3]!, m[4]!, span, true);
}

/** CR 205.1a — "[color] <Subtype>": at most one colour, then ONE creature
 *  subtype, word by word. */
export function readColoredSubtype(
    middle: string,
    span: string
): RuleResult<{ readonly subtype: string; readonly colors: readonly Color[] }> {
    const colors: Color[] = [];
    let subtype: string | undefined;
    for (const word of middle.split(" ")) {
        const color = COLOR_WORDS.get(word);
        if (color !== undefined && subtype === undefined && colors.length === 0)
            colors.push(color);
        else if (subtype === undefined && CREATURE_SUBTYPES.has(word))
            subtype = word;
        else return fail(`"${word}" is not read in a replaced type line`, span);
    }
    return subtype === undefined
        ? fail("a replaced type line names its creature subtype", span)
        : ok({ subtype, colors });
}

function readReplacedTypeLine(
    subject: SubjectIR,
    middle: string,
    power: string,
    toughness: string,
    span: string,
    losesAllAbilities?: true
): RuleResult<EffectSentenceIR> {
    const line = readColoredSubtype(middle, span);
    if (!line.ok) return line;
    const { subtype, colors } = line.value;
    return ok({
        kind: "become-creature" as const,
        subject,
        power: signedModifier(power),
        toughness: signedModifier(toughness),
        subtype,
        colors,
        ...(losesAllAbilities ? { losesAllAbilities } : {}),
    } satisfies EffectSentenceIR);
}

/** A printed signed modifier as a number. "-0" ("gets -3/-0") is zero: the
 *  `+ 0` folds IEEE negative zero, which JSON would print as `0` anyway and
 *  which a structural comparison would otherwise tell apart from it. */
export function signedModifier(printed: string): number {
    return Number(printed) + 0;
}

/**
 * The two halves of a CR 401.4 look-and-route (`look-distribute`), each a
 * sentence role `assembleSentences` pairs up. `null` = neither half's head.
 */
/**
 * CR 201.4 — the sentences of a chosen card name: the pick itself, and the
 * two sentences that read it back as "that name". `null` = not one of them.
 */
function chosenNameSentence(span: string, ctx: unknown) {
    if (NAME_THEN_REVEAL_RANDOM.test(span))
        return ok({
            role: "then-chain" as const,
            effects: [
                {
                    kind: "name-card" as const,
                    prompt: "Choose a card name.",
                },
                {
                    kind: "reveal-random-hand-card" as const,
                    player: { kind: "you" as const },
                },
            ],
        } satisfies SentenceIR);
    const gate = span.match(IF_REVEALED_HAS_CHOSEN_NAME);
    if (gate !== null) {
        const inner = sentenceRule.run(capitalise(gate[1]!), ctx);
        if (!inner.ok) return inner;
        if (inner.value.role !== "effect")
            return fail(
                '"If that card has the chosen name" feeds a plain effect sentence',
                span
            );
        return ok({
            role: "effect" as const,
            effect: {
                kind: "named-card-reveal-gate" as const,
                effect: inner.value.effect,
            },
        } satisfies SentenceIR);
    }
    const name = span.match(NAME_CARD);
    if (name !== null) {
        // "a nonland card name" and "other than a basic land card name" are
        // two printed strengths, never printed together.
        if (name[1] !== undefined && name[2] !== undefined)
            return fail("two name restrictions on one pick", span);
        const restriction: NameRestriction | undefined =
            name[1] !== undefined
                ? "no-land"
                : name[2] !== undefined
                  ? "no-basic-land"
                  : undefined;
        return ok({
            role: "effect" as const,
            effect: {
                kind: "name-card" as const,
                prompt: `${span}.`,
                ...(restriction === undefined ? {} : { restriction }),
            },
        } satisfies SentenceIR);
    }
    const discard = span.match(DISCARD_NAMED);
    if (discard !== null) {
        const player = playerSubject(discard[1]!, ctx);
        if (player === null)
            return fail(`"${discard[1]}" is not a player`, span);
        return ok({
            role: "effect" as const,
            effect: { kind: "discard-named-from-hand" as const, player },
        } satisfies SentenceIR);
    }
    const dig = span.match(DIG_NAMED);
    if (dig !== null) {
        const count = readAmount(dig[1]!);
        if (count === null) return fail(`"${dig[1]}" is not a count`, span);
        return ok({ role: "named-dig" as const, count } satisfies SentenceIR);
    }
    if (EXILE_REST.test(span))
        return ok({ role: "exile-rest" as const } satisfies SentenceIR);
    return null;
}

/** CR 701.20a — "<player> reveals their hand", the head of a hand pick. */
const HAND_REVEAL = /^(.+) reveals their hand$/;
/** The trigger's one-sentence reveal and pick. */
const HAND_REVEAL_PICK =
    /^(.+) reveals their hand and you choose (.+) from it$/;
/** CR 701.9b — the controller's pick from the revealed hand. */
const HAND_PICK = /^You choose (.+) from it( and exile that card)?$/;
/** CR 608.2c — the same pick behind "You may": it may take nothing. */
const OPTIONAL_HAND_PICK = /^you may choose (.+) from it$/i;
/** CR 608.2c + CR 701.13a — the optional pick with its exile printed in it. */
const OPTIONAL_HAND_EXILE = /^You may exile (.+) from it$/;
/** CR 305.1 — the exiled card stays playable by its owner, not the controller. */
const OWNER_MAY_PLAY =
    "For as long as that card remains exiled, its owner may play it";
/** CR 601.2f — the tax on a spell cast through that permission. */
const CAST_THIS_WAY_TAX =
    /^A spell cast this way costs \{(\d+)\} more to cast$/;
/** Where the picked card goes: the routing sentence, whole. */
const HAND_PICK_ROUTES: ReadonlyMap<string, HandPickRoute> = new Map([
    ["That player discards that card", "discard"],
    // CR 608.2c — the replacement draw happens only if a card was chosen.
    [
        "If you do, that player discards that card, then draws a card",
        "discard-then-draw",
    ],
    [
        "If you do, that player exiles that card, then draws a card",
        "exile-then-draw",
    ],
]);
/**
 * What the controller may choose from a revealed hand, as an
 * `EffectCardFilter`. A closed table (unlike the `search` Verb Frame's
 * descriptor, `verbFrames.ts`): a
 * description with no row ("a card from it with mana value 4 or greater", "a
 * nonlegendary, nonland card") fails the sentence rather than letting the pick
 * range wider than the card said. A row is earned by a printed form.
 */
const HAND_PICK_FILTERS: ReadonlyMap<string, EffectCardFilter> = new Map<
    string,
    EffectCardFilter
>([
    ["a card", {}],
    ["a nonland card", { excludeType: "Land" }],
    ["a noncreature, nonland card", { excludeType: ["Land", "Creature"] }],
    ["a creature card", { type: "Creature" }],
    ["an artifact card", { type: "Artifact" }],
    ["an artifact or creature card", { type: ["Artifact", "Creature"] }],
    ["a creature or planeswalker card", { type: ["Creature", "Planeswalker"] }],
]);

function readHandPick(phrase: string): HandPickIR | null {
    const filter = HAND_PICK_FILTERS.get(phrase);
    return filter === undefined ? null : { filter, phrase };
}

/**
 * CR 701.20a — a target player's revealed hand, read only in front of the
 * pick that needs it: "Each opponent reveals their hand" is a sweep of
 * reveals no pick follows, and "that player" would name a referent this
 * sentence does not bind.
 */
function handRevealPlayer(span: string, ctx: unknown): PlayerRefIR | null {
    const player = playerSubject(span, ctx);
    return player !== null && player.kind === "target" ? player : null;
}

/**
 * CR 701.20a + CR 701.9b — the sentences of a `reveal-hand-pick`, as the
 * sentence roles `assembleSentences` folds. `null` = none of them.
 */
function handPickSentence(span: string, ctx: unknown) {
    if (span === OWNER_MAY_PLAY)
        return ok({
            role: "hand-pick-owner-play" as const,
        } satisfies SentenceIR);
    const tax = span.match(CAST_THIS_WAY_TAX);
    if (tax !== null)
        return ok({
            role: "hand-pick-play-tax" as const,
            costIncrease: Number(tax[1]),
        } satisfies SentenceIR);
    const route = HAND_PICK_ROUTES.get(span);
    if (route !== undefined)
        return ok({
            role: "hand-pick-route" as const,
            route,
        } satisfies SentenceIR);
    const revealPick = span.match(HAND_REVEAL_PICK);
    if (revealPick !== null) {
        const player = handRevealPlayer(revealPick[1]!, ctx);
        if (player === null)
            return fail(`"${revealPick[1]}" is not a target player`, span);
        const pick = readHandPick(revealPick[2]!);
        if (pick === null)
            return fail(
                `"${revealPick[2]}" is not a card this pick reads`,
                span
            );
        return ok({
            role: "hand-reveal-pick" as const,
            player,
            pick,
        } satisfies SentenceIR);
    }
    const reveal = span.match(HAND_REVEAL);
    if (reveal !== null) {
        const player = handRevealPlayer(reveal[1]!, ctx);
        if (player === null)
            return fail(`"${reveal[1]}" is not a target player`, span);
        return ok({
            role: "hand-reveal" as const,
            player,
        } satisfies SentenceIR);
    }
    const chosen = span.match(HAND_PICK);
    if (chosen !== null) {
        const pick = readHandPick(chosen[1]!);
        if (pick === null)
            return fail(`"${chosen[1]}" is not a card this pick reads`, span);
        return ok({
            role: "hand-pick" as const,
            pick,
            exile: chosen[2] !== undefined,
            optional: false,
        } satisfies SentenceIR);
    }
    const optional = span.match(OPTIONAL_HAND_PICK);
    if (optional !== null) {
        const pick = readHandPick(optional[1]!);
        if (pick === null)
            return fail(`"${optional[1]}" is not a card this pick reads`, span);
        return ok({
            role: "hand-pick" as const,
            pick,
            exile: false,
            optional: true,
        } satisfies SentenceIR);
    }
    const optionalExile = span.match(OPTIONAL_HAND_EXILE);
    if (optionalExile !== null) {
        const pick = readHandPick(optionalExile[1]!);
        if (pick === null)
            return fail(
                `"${optionalExile[1]}" is not a card this pick reads`,
                span
            );
        return ok({
            role: "hand-pick" as const,
            pick,
            exile: true,
            optional: true,
        } satisfies SentenceIR);
    }
    return null;
}

function libraryHalf(span: string, ctx: unknown) {
    const axis = readCategoryPick(span);
    if (axis !== null)
        return ok({
            role: "category-pick" as const,
            axis,
        } satisfies SentenceIR);
    const chosen = span.match(ROUTE_CHOSEN);
    if (chosen !== null)
        return ok({
            role: "chosen-route" as const,
            rest: ROUTE_REST.get(chosen[1]!)!,
        } satisfies SentenceIR);
    const onto = readAmongBattlefieldSentence(span, ctx);
    if (onto !== null) {
        if (!onto.ok) return onto;
        return ok({
            role: "among-battlefield" as const,
            pick: onto.value,
        } satisfies SentenceIR);
    }
    const revealed = readAmongRevealSentence(span, ctx);
    if (revealed !== null) {
        if (!revealed.ok) return revealed;
        return ok({
            role: "among-reveal" as const,
            pick: revealed.value,
        } satisfies SentenceIR);
    }
    if (printsRevealedPickOffer(span))
        return ok({
            role: "revealed-pick-offer" as const,
        } satisfies SentenceIR);
    if (span === REVEALED_PICK_UNLESS_PUT)
        return ok({
            role: "revealed-pick-unless-put" as const,
        } satisfies SentenceIR);
    const pick = readAmongPickSentence(span, ctx);
    if (pick !== null) {
        if (!pick.ok) return pick;
        return ok({
            role: "among-pick" as const,
            pick: pick.value,
        } satisfies SentenceIR);
    }
    const rest = span.match(ROUTE_REST_ALONE);
    if (rest !== null)
        return ok({
            role: "library-rest" as const,
            rest: ROUTE_REST.get(rest[1]!)!,
        } satisfies SentenceIR);
    const look = span.match(LIBRARY_LOOK);
    if (look !== null) {
        const count = readAmount(look[2]!);
        if (count === null) return fail(`"${look[2]}" is not a count`, span);
        return ok({
            role: "library-look" as const,
            reveal: look[1] === "Reveal",
            count,
        } satisfies SentenceIR);
    }
    const whereXLook = span.match(LIBRARY_LOOK_WHERE_X);
    if (whereXLook !== null) {
        const count = whereXAmount(whereXLook[1]!, ctx);
        if (!count.ok) return count;
        return ok({
            role: "library-look" as const,
            reveal: false,
            count: count.value,
        } satisfies SentenceIR);
    }
    if (LIBRARY_LOOK_TWICE_X.test(span))
        return ok({
            role: "library-look" as const,
            reveal: false,
            count: { kind: "scaled-x" as const, times: 2 },
        } satisfies SentenceIR);
    const topCard = readTopCardSentence(span, ctx, (sentence) =>
        sentenceRule.run(sentence, ctx)
    );
    if (topCard !== null) return topCard;
    const exileWalk = span.match(EXILE_UNTIL);
    if (exileWalk !== null)
        return ok({
            role: "exile-until" as const,
            filter: REVEAL_UNTIL_FILTERS.get(exileWalk[1]!)!,
        } satisfies SentenceIR);
    const until = span.match(REVEAL_UNTIL);
    if (until !== null) {
        return ok({
            role: "reveal-until" as const,
            filter: REVEAL_UNTIL_FILTERS.get(until[1]!)!,
        } satisfies SentenceIR);
    }
    if (CHOOSES_PLAYER_MORE_CREATURES.test(span))
        return ok({
            role: "chooses-player-with-more-creatures" as const,
        } satisfies SentenceIR);
    const firstUntil = span.match(FIRST_PLAYER_REVEAL_UNTIL);
    if (firstUntil !== null)
        return ok({
            role: "first-player-may-reveal-until" as const,
            filter: REVEAL_UNTIL_FILTERS.get(firstUntil[1]!)!,
        } satisfies SentenceIR);
    if (FIRST_PLAYER_REVEAL_ROUTE.test(span))
        return ok({
            role: "first-player-reveal-route" as const,
            match: "battlefield",
            rest: "graveyard",
        } satisfies SentenceIR);
    const untilRoute = span.match(REVEAL_UNTIL_ROUTE);
    if (untilRoute !== null) {
        return ok({
            role: "reveal-until-route" as const,
            match: untilRoute[1] === "into your hand" ? "hand" : "battlefield",
            rest: untilRoute[3] !== undefined ? "exile" : "graveyard",
        } satisfies SentenceIR);
    }
    if (PILE_SPLIT.test(span)) return ok({ role: "pile-split" as const });
    const splitWindow = span.match(PILE_SPLIT_WINDOW);
    if (splitWindow !== null) {
        const count = readAmount(splitWindow[1]!);
        if (count === null)
            return fail(`"${splitWindow[1]}" is not a count`, span);
        return ok({
            role: "pile-split-window" as const,
            count,
        } satisfies SentenceIR);
    }
    if (PILE_OPPONENT_PICKS.test(span))
        return ok({ role: "pile-opponent-picks" as const });
    const searchPile = span.match(SEARCH_REVEAL_PILE);
    if (searchPile !== null) {
        const count = readNumberWord(searchPile[2]!);
        if (count === null || count < 2)
            return fail(`"${searchPile[2]}" is not a pile's count`, span);
        return ok({
            role: "search-reveal-pile" as const,
            count,
            ...(searchPile[1] !== undefined ? { upTo: true as const } : {}),
            ...(searchPile[3] !== undefined
                ? { distinctBy: "name" as const }
                : {}),
        } satisfies SentenceIR);
    }
    const searchPick = span.match(SEARCH_PILE_PICK);
    if (searchPick !== null)
        return ok({
            role: "search-pile-pick" as const,
            chooser: { kind: "target", opponent: true },
            picks: searchPick[1] === "two" ? 2 : 1,
        } satisfies SentenceIR);
    if (SEARCH_PILE_ROUTE_CHOSEN.test(span))
        return ok({ role: "search-pile-route-chosen" as const });
    if (SEARCH_PILE_SHUFFLE.test(span))
        return ok({ role: "search-pile-shuffle" as const });
    const pileRoute = span.match(PILE_ROUTE);
    if (pileRoute !== null)
        return ok({
            role: "pile-route" as const,
            pronoun: pileRoute[1] as "one" | "that",
        } satisfies SentenceIR);
    if (span === ROUTE_ALL_OF_CHOSEN_TYPE)
        return ok({
            role: "library-route" as const,
            route: {
                kind: "all-of-chosen-type" as const,
                types: [],
                prompt: "",
            },
        } satisfies SentenceIR);
    const allOfType = span.match(ROUTE_ALL_OF_TYPE);
    if (allOfType !== null) {
        // CR 205.2a — a card type; a subtype or another word is a different
        // filter.
        const types = permanentCardTypeList(allOfType[1]!);
        if (types === null || types.length !== 1)
            return fail(`"${allOfType[1]}" is not a card type`, span);
        return ok({
            role: "library-route" as const,
            route: { kind: "all-of-type" as const, type: types[0]! },
        } satisfies SentenceIR);
    }
    const all = span.match(ROUTE_ALL_OF_SUBTYPE);
    if (all !== null) {
        // CR 205.3m — a creature type; anything else ("land", "creature")
        // is a card TYPE the filter would have to read differently.
        if (!CREATURE_SUBTYPES.has(all[1]!))
            return fail(`"${all[1]}" is not a creature type`, span);
        return ok({
            role: "library-route" as const,
            route: { kind: "all-of-subtype" as const, subtype: all[1]! },
        } satisfies SentenceIR);
    }
    if (ROUTE_SPLIT_HAND_BOTTOM_EXILE.test(span))
        return ok({
            role: "library-route" as const,
            route: { kind: "split-hand-bottom-exile" as const },
        } satisfies SentenceIR);
    if (ROUTE_TAKE_OTHER.test(span))
        return ok({
            role: "library-route" as const,
            route: {
                kind: "take" as const,
                count: { kind: "fixed" as const, value: 1 },
                rest: "bottom-any-order" as const,
                other: true as const,
            },
        } satisfies SentenceIR);
    const otherToGraveyard = span.match(ROUTE_TAKE_OTHER_TO_GRAVEYARD);
    if (otherToGraveyard !== null)
        return ok({
            role: "library-route" as const,
            route: {
                kind: "take" as const,
                count: {
                    kind: "fixed" as const,
                    value: otherToGraveyard[1] === "two of them" ? 2 : 1,
                },
                rest: "graveyard" as const,
                other: true as const,
            },
        } satisfies SentenceIR);
    const handRoute = readAmongHandRoute(span, ctx);
    if (handRoute !== null) {
        if (!handRoute.ok) return handRoute;
        const { rest, ...pick } = handRoute.value;
        return ok({
            role: "library-route" as const,
            route: {
                kind: "pick-from-among" as const,
                pick,
                rest: ROUTE_REST.get(rest!)!,
            },
        } satisfies SentenceIR);
    }
    const ontoBattlefield = readAmongBattlefieldRoute(span, ctx);
    if (ontoBattlefield !== null) {
        if (!ontoBattlefield.ok) return ontoBattlefield;
        return ok({
            role: "library-route" as const,
            route: {
                kind: "pick-from-among" as const,
                pick: ontoBattlefield.value,
                rest: "graveyard" as const,
                mandatory: true as const,
            },
        } satisfies SentenceIR);
    }
    const take = span.match(ROUTE_TAKE);
    if (take !== null) {
        const count = readAmount(take[1]!);
        if (count === null) return fail(`"${take[1]}" is not a count`, span);
        return ok({
            role: "library-route" as const,
            route: {
                kind: "take" as const,
                count,
                rest: ROUTE_REST.get(take[2]!)!,
            },
        } satisfies SentenceIR);
    }
    return null;
}

/** CR 701.21a — the two nouns the corpus prints a sacrifice tally over. */
const SACRIFICED_THIS_TURN =
    /^the number of (permanents|Foods) you(?:'|’)ve sacrificed this turn$/;

/**
 * CR 107.3 — the count a "where X is …" tail defines, as an amount.
 *
 * Only the forms a fixture pins: a plural descriptor ("the number of Zombies
 * you control"), a hand less a printed constant or its mirror, the exiled
 * card's mana value, the controller's speed, the controller's Domain, and the
 * mana spent to cast the source. A clause the count cannot express is the
 * LOWERING's.
 */
export function whereXAmount(tail: string, ctx: unknown): RuleResult<AmountIR> {
    // CR 702.179f — the controller's speed, read as the effect resolves.
    if (tail === YOUR_SPEED) return ok({ kind: "speed" as const });
    // CR 701.21a — the controller's sacrifices this turn.
    const sacrificed = tail.match(SACRIFICED_THIS_TURN);
    if (sacrificed !== null)
        return ok({
            kind: "sacrificed-this-turn" as const,
            ...(sacrificed[1] === "Foods" ? { subtype: "Food" as const } : {}),
        });
    // CR 208.1 — the source's power, read as the effect resolves.
    if (SOURCE_POWER.test(tail)) return ok({ kind: "source-power" as const });
    // CR 119.3 — the controller's life gained this turn.
    if (tail === LIFE_GAINED_THIS_TURN)
        return ok({ kind: "life-gained-this-turn" as const });
    // CR 400.7d — the mana spent on the source's own spell.
    if (tail === MANA_SPENT_ON_SOURCE)
        return ok({ kind: "mana-spent-on-source" as const });
    // CR 207.2c + CR 305.6 — the controller's Domain, read as it resolves.
    if (tail === YOUR_DOMAIN) return ok({ kind: "domain" as const });
    // CR 202.3 + CR 404.1 — the greatest mana value in the controller's own
    // graveyard, read as it resolves.
    if (tail === GREATEST_GRAVEYARD_MANA_VALUE)
        return ok({ kind: "greatest-graveyard-mana-value" as const });
    // CR 608.2h — the permanent a cost sacrificed; the site binds it.
    const victim = readSacrificedCharacteristic(tail);
    if (victim !== null) return ok(victim);
    // CR 202.3 — the card the activation cost exiled; the site binds it.
    if (EXILED_CARD_MANA_VALUE.test(tail))
        return ok({
            kind: "cost-exiled-card-characteristic" as const,
            characteristic: "manaValue" as const,
        });
    const hand = tail.match(CARDS_IN_HAND_MINUS);
    if (hand !== null) {
        const minus = readNumberWord(hand[2]!);
        if (minus === null) return fail(`"${hand[2]}" is not a number`, tail);
        return ok({
            kind: "counted-difference" as const,
            set: {
                kind: "cards-in-hand" as const,
                // CR 402.3 — "their hand" is the hand of the player the
                // head named; a site that names none refuses the line.
                player:
                    hand[1] === "your"
                        ? ({ kind: "you" } as const)
                        : ({ kind: "that-player" } as const),
            },
            minus,
        });
    }
    // CR 107.1b — the mirror: a printed constant less "their" hand, where
    // "their" is the player the head named (CR 402.3).
    const printedLess = tail.match(PRINTED_MINUS_CARDS_IN_HAND);
    if (printedLess !== null) {
        const from = readNumberWord(printedLess[1]!);
        if (from === null)
            return fail(`"${printedLess[1]}" is not a number`, tail);
        return ok({
            kind: "printed-less-counted" as const,
            from,
            set: {
                kind: "cards-in-hand" as const,
                player: { kind: "that-player" } as const,
            },
        });
    }
    const twice = tail.startsWith(TWICE);
    const set = numberOfSetRule.run(
        twice ? tail.slice(TWICE.length) : tail,
        ctx
    );
    if (!set.ok) return set;
    return ok({
        kind: "counted" as const,
        times: twice ? 2 : 1,
        set: set.value,
    });
}

/** "a or b", "a, b, or c" — the members of a printed or-list, else `null`. */
function readOrList(span: string): string[] | null {
    const serial = span.match(/^([^,]+(?:, [^,]+)+), or ([^,]+)$/);
    const members =
        serial !== null
            ? [...serial[1]!.split(", "), serial[2]!]
            : span.split(" or ");
    if (members.length < 2 || members.some((m) => /,| or /.test(m)))
        return null;
    return new Set(members).size === members.length ? members : null;
}

/**
 * CR 107.3 — replace every printed X of a draw / life-change sentence (or a
 * conjunction of them) with the amount its "where X is …" tail defines.
 * `null` when the sentence is another kind, or prints no X: an X the tail does
 * not define, or a tail defining an X nobody prints, is a line we have misread.
 */
function bindWhereX(
    sentence: EffectSentenceIR,
    amount: AmountIR
): EffectSentenceIR | null {
    // CR 118.12a — the "unless" payment's X is the one a power tail binds; a draw count
    // reading it is refused at lowering.
    if (sentence.kind === "draw" && sentence.unlessPays?.amount.kind === "x")
        return {
            ...sentence,
            unlessPays: { ...sentence.unlessPays, amount },
        };
    if (sentence.kind === "conjunction") {
        const effects = sentence.effects.map((e) => bindWhereX(e, amount));
        return effects.every((e) => e !== null)
            ? { ...sentence, effects: effects as EffectSentenceIR[] }
            : null;
    }
    return mapMagnitude(sentence, (printed) =>
        printed.kind === "x" ? amount : null
    );
}

/** "Exile the top X cards of <library>, where X is <count>". */
const COUNTED_LIBRARY_EXILE =
    /^(Exile the top X cards of .+), where X is (.+)$/;

/**
 * CR 107.3 + CR 701.13a — the exile of a library's top whose X a "where X is …"
 * tail defines: the head is the frame chain that exile already is, its count
 * replaced by the amount, read once as the exile is applied (CR 608.2h).
 * `null` when the sentence is not that shape or a half does not read, so the
 * whole sentence's own refusal stands.
 */
function readCountedLibraryExile(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const m = span.match(COUNTED_LIBRARY_EXILE);
    if (m === null) return null;
    const head = readFrameChain(m[1]!, ctx);
    if (head === null || !head.ok || head.value.frames.length !== 1)
        return null;
    const frame = loneLibraryTopExile(head.value);
    if (frame === null || frame.object.count.kind !== "x") return null;
    const amount = whereXAmount(m[2]!, ctx);
    if (!amount.ok) return null;
    return ok({
        role: "effect" as const,
        effect: {
            ...head.value,
            frames: [
                {
                    ...frame,
                    object: { ...frame.object, count: amount.value },
                },
            ],
        },
    });
}

/** "<zone change of a target with mana value X or less>, where X is <amount>". */
const WHERE_X_IS_ANY = /^(.+), where X is (.+)$/;
/** CR 701.6a — "counter target spell with mana value X or less": the counter
 *  head whose bound a "where X is …" tail defines. */
const COUNTER_SPELL_X_OR_LESS = /^counter (.+) with mana value X or less$/;

/**
 * CR 107.3 — the amount a "where X is …" tail defines, as the target bound
 * `TargetRequirement.mvFilter` reads: the life the controller gained this turn
 * (CR 119.3), or the number of permanents they control that a descriptor
 * matches (CR 109.5). `null` for every other amount, so the line's own
 * refusal stands: a doubled count, another player's permanents, a count over
 * a zone or the whole battlefield, a clause the filter cannot carry.
 */
function whereXTargetBound(tail: string, ctx: unknown): ManaValueBound | null {
    const amount = whereXAmount(tail, ctx);
    if (!amount.ok) return null;
    if (amount.value.kind === "life-gained-this-turn")
        return { lifeGainedThisTurn: "controller" };
    if (amount.value.kind !== "counted" || amount.value.times !== 1)
        return null;
    const { set } = amount.value;
    if (
        set.kind !== "permanents" ||
        set.wholeBoard === true ||
        set.descriptor.controller !== "you"
    )
        return null;
    const { controller: _you, ...descriptor } = set.descriptor;
    const filter = permanentFilterFromDescriptor(descriptor, {
        colors: true,
        excludeSource: true,
    });
    return filter.ok ? { controlledCount: filter.value } : null;
}

/**
 * CR 107.3 — an announced target whose mana-value bound prints X, the X a
 * "where X is <amount>" tail defines (`whereXTargetBound`): a zone change of
 * ONE card ("return up to one target creature card with mana value X or less
 * from your graveyard to the battlefield, where X is the amount of life you
 * gained this turn"), or a counter ("counter target spell with mana value X or
 * less, where X is the number of Faeries you control"). The bound is read as
 * the target is chosen and again on resolution (CR 608.2b). A head with no X
 * bound, or an X anywhere else, is `null` so the line's own refusal stands.
 */
function readWhereXTargetBound(
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> | null {
    const m = span.match(WHERE_X_IS_ANY);
    if (m === null) return null;
    const bound = whereXTargetBound(m[2]!, ctx);
    if (bound === null) return null;
    const counter = readWhereXCounter(uncapitalise(m[1]!), bound);
    if (counter !== null) return counter;
    const head = readFrameChain(m[1]!, ctx);
    if (head === null || !head.ok || head.value.frames.length !== 1)
        return null;
    const frame = head.value.frames[0]!;
    if (
        frame.frame !== "moveZone" ||
        frame.object.kind !== "subject" ||
        frame.object.subject.kind !== "target"
    )
        return null;
    const { subject } = frame.object;
    const mv = subject.requirement.mvFilter;
    // CR 107.3 — only the bound prints X here: an X anywhere else (the count,
    // a min) is another X this tail does not define.
    if (
        mv === undefined ||
        mv.max !== "X" ||
        mv.min !== undefined ||
        mv.equals !== undefined ||
        subject.requirement.count === "X"
    )
        return null;
    return ok({
        role: "effect" as const,
        effect: {
            ...head.value,
            frames: [
                {
                    ...frame,
                    object: {
                        ...frame.object,
                        subject: {
                            ...subject,
                            requirement: {
                                ...subject.requirement,
                                mvFilter: { max: bound },
                            },
                        },
                    },
                },
            ],
        },
    });
}

/**
 * CR 701.6a + CR 115.2 — "counter <stack target> with mana value X or less":
 * the stack phrase is the counter verb's own (`narrowedStackRequirement`, the
 * bare "target spell" included), carrying no mana-value facet of its own; the
 * bound is the tail's.
 */
function readWhereXCounter(
    head: string,
    bound: ManaValueBound
): RuleResult<SentenceIR> | null {
    const m = head.match(COUNTER_SPELL_X_OR_LESS);
    if (m === null) return null;
    const phrase = m[1]!;
    const narrowed =
        phrase === "target spell"
            ? ({ type: "spell", count: 1 } as TargetRequirement)
            : narrowedStackRequirement(phrase);
    if (
        narrowed === null ||
        narrowed.type !== "spell" ||
        narrowed.mvFilter !== undefined
    )
        return null;
    return ok({
        role: "effect" as const,
        effect: {
            kind: "counter" as const,
            subject: {
                kind: "target" as const,
                requirement: { ...narrowed, mvFilter: { max: bound } },
            },
        },
    });
}

/**
 * CR 107.3 + CR 613.4c — "<subject> gets +X/+0 <duration>, where X is
 * <amount>", or "+X/+X" (and their negative twins): the head prints X as the
 * step and the tail defines it. The head is read as the pump it would be with
 * a printed 1 for each X, then the step is scaled by the amount (`perX`), read
 * as the pump is applied (CR 608.2h). A keyword grant beside the pump keeps
 * its own reading. X on toughness alone, or X beside a printed number, stays
 * refused, as does a pump already scaled. `null` when the head prints no such
 * pump, so the generic tail reads the line.
 */
function readWhereXPump(
    head: string,
    tail: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    const m = head.match(PUMP_BY_X);
    if (m === null) return null;
    const toughness = m[3] === "X" ? "1" : "0";
    const pump = effectSentence(`${m[1]}1${m[2]}${toughness}${m[4]}`, ctx);
    if (!pump.ok) return pump;
    if (pump.value.kind !== "pump" || pump.value.perX !== undefined)
        return fail('"+X/+X, where X is …" scales a plain pump', head);
    const amount = whereXAmount(tail, ctx);
    if (!amount.ok) return amount;
    return ok({ ...pump.value, perX: amount.value });
}

/**
 * CR 107.3a — "<subject> gets -X/-X <duration>" with no tail defining X: the X
 * is the one the source announced (Sickening Shoal), read as a pump whose steps
 * are the printed signs and whose amount is that X. `null` when the span is no
 * such pump; a tail ("where X is …", "for each …") is the readers' above.
 */
function readAnnouncedXPump(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    if (WHERE_X_IS.test(span) || equalToAsX(span) !== null) return null;
    const m = span.match(PUMP_BY_X);
    if (m === null) return null;
    const toughness = m[3] === "X" ? "1" : "0";
    const pump = effectSentence(`${m[1]}1${m[2]}${toughness}${m[4]}`, ctx);
    if (!pump.ok) return null;
    if (pump.value.kind !== "pump" || pump.value.perX !== undefined)
        return null;
    return ok({ ...pump.value, perX: { kind: "x" as const } });
}

/**
 * The amount a multiplied sentence's "for each …" names (CR 608.2h): the two
 * tallies that are a player's number rather than a set of objects, then the
 * counted set.
 */
function perMemberAmount(phrase: string, ctx: unknown): RuleResult<AmountIR> {
    const noun = phrase.slice("for each ".length);
    // CR 207.2c + CR 305.6 — Domain, one step per basic land type.
    if (noun === YOUR_DOMAIN_MEMBER) return ok({ kind: "domain" as const });
    // CR 700.4 — the controller's own death tally.
    if (noun === CREATURE_DIED_UNDER_YOUR_CONTROL_THIS_TURN)
        return ok({
            kind: "creatures-died-under-your-control-this-turn" as const,
        });
    const set = countedSetRule.run(phrase, ctx);
    if (!set.ok) return set;
    return ok({ kind: "counted" as const, times: 1, set: set.value });
}

/** N of the printed unit per member (CR 608.2h); a tally that is no set has no
 *  multiplier of its own, so it is read at one only. */
function perMember(printed: AmountIR, per: AmountIR): AmountIR | null {
    if (printed.kind !== "fixed" || printed.value < 1) return null;
    if (per.kind === "counted") return { ...per, times: printed.value };
    return printed.value === 1 ? per : null;
}

/** "<head> for each <set>" (CR 608.2h), or `null` when the head is no sentence
 *  a count multiplies. */
function readForEachSentence(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    const split = splitForEach(span);
    if (split === null) return null;
    const head = effectSentence(split.head, ctx);
    if (!head.ok) return null;
    const sentence = head.value;
    // CR 613.4c — a pump's printed modifiers are its steps.
    const pump =
        sentence.kind === "pump" && sentence.perX === undefined
            ? sentence
            : null;
    // "One mana of any color for each …" picks each mana's colour
    // apart, which one chosen colour times a count is not.
    if (sentence.kind === "add-mana") return null;
    if (pump === null && mapMagnitude(sentence, (n) => n) === null) return null;
    const per = perMemberAmount(split.set, ctx);
    if (!per.ok) return per;
    if (pump !== null) return ok({ ...pump, perX: per.value });
    const scaled = mapMagnitude(sentence, (n) => perMember(n, per.value));
    return scaled === null
        ? fail("the multiplied effect prints no fixed amount", span)
        : ok(scaled);
}

/**
 * "<head printing X>, where X is <amount>" (CR 107.3) and its "equal to the
 * number of …" spelling, or `null` when the sentence is neither, or its head
 * prints no X a tail may define.
 */
function readDefinedXSentence(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> | null {
    const whereX = span.match(WHERE_X_IS);
    const equal = whereX === null ? equalToAsX(span) : null;
    if (whereX === null && equal === null) return null;
    const printed = whereX?.[1] ?? equal!.head;
    const tail = whereX?.[2] ?? equal!.count;
    const pump = readWhereXPump(printed, tail, ctx);
    if (pump !== null) return pump;
    const head = effectSentence(printed, ctx);
    if (!head.ok) return whereX === null ? null : head;
    const amount = whereXAmount(tail, ctx);
    if (!amount.ok) return amount;
    const bound = bindWhereX(head.value, amount.value);
    if (bound !== null) return ok(bound);
    return whereX === null
        ? null
        : fail('"where X is" defines an X the head does not print', span);
}

/**
 * One effect sentence. A counted amount (`countedAmount.ts`) is read first, off
 * the sentence it scales; every other sentence, and a counted one some verb
 * reads in a shape of its own, is the verb's (`verbSentence`).
 */
function effectSentence(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    const counted =
        readForEachSentence(span, ctx) ??
        readDefinedXSentence(span, ctx) ??
        readAnnouncedXPump(span, ctx);
    if (counted === null) return verbSentence(span, ctx);
    if (counted.ok) return counted;
    const verb = verbSentence(span, ctx);
    return verb.ok ? verb : counted;
}

function verbSentence(
    span: string,
    ctx: unknown
): RuleResult<EffectSentenceIR> {
    // ── player-scoped attack protection (CR 508.1c) ─────────────────────
    if (PLAYER_ATTACK_PROTECTION.test(span))
        return ok({
            kind: "player-attack-protection" as const,
        } satisfies EffectSentenceIR);
    // ── source's assignment suppression (CR 510.1c) ─────────────────────
    const assignsNone = span.match(ASSIGNS_NO_COMBAT_DAMAGE);
    if (assignsNone !== null) {
        // The subject opens its sentence ("If you do, this creature …"), so
        // it is read at either casing, as the optional marker is.
        const subject = uncapitalise(assignsNone[1]!);
        if (isSelfPhrase(subject))
            return ok({
                kind: "assigns-no-combat-damage" as const,
            } satisfies EffectSentenceIR);
        // CR 608.2h — "it": the creature the site's head named.
        if (subject === "it" || subject === PRONOUN_MARKER)
            return ok({
                kind: "assigns-no-combat-damage" as const,
                subjectIsPronoun: true as const,
            } satisfies EffectSentenceIR);
    }
    const andAssignsNone = span.match(AND_ASSIGNS_NO_COMBAT_DAMAGE);
    if (andAssignsNone !== null && isSelfPhrase(andAssignsNone[2]!)) {
        const head = effectSentence(andAssignsNone[1]!, ctx);
        if (!head.ok) return head;
        return ok({
            kind: "effect-and-assigns-no-combat-damage" as const,
            effect: head.value,
        } satisfies EffectSentenceIR);
    }

    // ── "up to X target …, where X is the number of …" (CR 601.2c) ─────────
    // Before the generic "where X is" tail below: that one binds an X the head
    // PRINTS as an amount, whereas this X is a target count.
    const boundedReturn = span.match(RETURN_UP_TO_X_BOUNDED);
    if (boundedReturn !== null) {
        const cards = descriptorRule.run(
            `${boundedReturn[1]} from your graveyard`,
            ctx
        );
        if (!cards.ok) return cards;
        const counted = descriptorRule.run(boundedReturn[2]!, ctx);
        if (!counted.ok) return counted;
        if (counted.value.plural !== true)
            return fail('"the number of" counts a plural descriptor', span);
        return ok({
            kind: "return-up-to-x-bounded-targets" as const,
            cards: cards.value,
            counted: counted.value,
        } satisfies EffectSentenceIR);
    }

    // ── delayed removal at the next end step (CR 603.7a) ───────────────────
    // Before every verb branch: "Exile it …" would otherwise reach the exile
    // verb, whose subject grammar refuses "it at the beginning of …".
    const delayedRemoval = span.match(DELAYED_REMOVAL_NEXT_END_STEP);
    if (delayedRemoval !== null) {
        return ok({
            kind: "delayed-removal" as const,
            verb: delayedRemoval[1]!.startsWith("Exile")
                ? ("exile" as const)
                : ("sacrifice" as const),
            ...(delayedRemoval[2] !== undefined
                ? { printed: "that creature" as const }
                : delayedRemoval[3] !== undefined
                  ? { printed: "that token" as const }
                  : {}),
            ...(delayedRemoval[4] !== undefined
                ? { subject: "its controller" as const }
                : {}),
        } satisfies EffectSentenceIR);
    }

    // ── delayed return at the next end / cleanup step (CR 603.7a) ──────────
    // Before every verb branch for the same reason as the removal above.
    const delayedReturn = span.match(DELAYED_RETURN);
    if (delayedReturn !== null) {
        const toHand = delayedReturn[4] !== undefined;
        if (delayedReturn[3] !== undefined && delayedReturn[4] !== "end")
            return fail('"your next" is read on the end step only', span);
        // CR 400.3 — "your hand" is read on the one form a fixture prints:
        // "Return it to your hand at the beginning of the next end step".
        const yourHand = delayedReturn[2] === "your";
        if (
            yourHand &&
            (delayedReturn[1] !== "it" ||
                delayedReturn[3] !== undefined ||
                delayedReturn[4] !== "end")
        )
            return fail(
                '"your hand" is read as "Return it to your hand at the beginning of the next end step" only',
                span
            );
        // CR 122.6 — the counter the returned card enters with, one kind of
        // the shared entry-counter rider's closed set.
        const rider =
            delayedReturn[5] === undefined
                ? undefined
                : splitEntryCounter(delayedReturn[5]);
        if (rider === null)
            return fail(
                `"${delayedReturn[5]}" is not an entry counter this grammar reads`,
                span
            );
        return ok({
            kind: "delayed-return" as const,
            referent: delayedReturn[1]!.startsWith("this ")
                ? (delayedReturn[1]! as `this ${string}`)
                : ("it" as const),
            ...(delayedReturn[1] === "that card"
                ? { printedThatCard: true as const }
                : {}),
            ...(yourHand ? { printedYourHand: true as const } : {}),
            destination: toHand ? ("hand" as const) : ("battlefield" as const),
            ...(rider !== undefined ? { entryCounter: rider.counter } : {}),
            ...(delayedReturn[3] !== undefined ? { yours: true as const } : {}),
            timing:
                (delayedReturn[4] ?? delayedReturn[6]) === "cleanup"
                    ? ("next-cleanup-step" as const)
                    : ("next-end-step" as const),
        } satisfies EffectSentenceIR);
    }

    // ── reveal the top card into hand (CR 701.20a) ─────────────────────────
    if (REVEAL_TOP_TO_HAND.test(span))
        return ok({ kind: "reveal-top-to-hand" as const });

    // ── choose a creature type (CR 205.3m) ─────────────────────────────────
    // An EXACT match, not a prefix: the whole sentence is the instruction, and
    // anything appended to it ("Choose a creature type other than Wall") is a
    // restriction this rule does not read and must not silently drop.
    if (CHOOSE_CREATURE_TYPE.test(span)) {
        return ok({ kind: "choose-creature-type" as const });
    }
    const chooseExcept = span.match(CHOOSE_CREATURE_TYPE_EXCEPT);
    if (chooseExcept !== null) {
        const excluded = chooseExcept[1]!;
        if (!CREATURE_SUBTYPES.has(excluded))
            return fail(`"${excluded}" is not a creature type`, span);
        return ok({
            kind: "choose-creature-type" as const,
            exclude: [excluded],
        });
    }

    // ── choose a land type and a basic land type (CR 205.3i / 305.6) ──────
    // Exact, for the reason the creature-type branch gives; and the written
    // back sentence before the land-type branch below, which would otherwise
    // read "becomes the second chosen type" as a CR 305.6 list and refuse it.
    if (CHOOSE_LAND_TYPES.test(span)) {
        return ok({ kind: "choose-land-types" as const });
    }
    const setChosenLand = span.match(SET_CHOSEN_LAND_TYPE);
    if (setChosenLand !== null) {
        const duration = durationRule.run(setChosenLand[1]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "set-chosen-land-type" as const,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── chosen creature type written back (CR 205.1a, issue #4316) ─────────
    // Before the land-type branch below: "that type" is not a CR 305.6 list,
    // and the duration is REQUIRED for the reason that branch gives.
    const setChosen = span.match(SET_CHOSEN_CREATURE_TYPE);
    if (setChosen !== null) {
        const subject = subjectRule.run(setChosen[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(setChosen[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "set-chosen-creature-type" as const,
            subject: subject.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── mana colour rules (CR 614.1a / 609.4b, issue #3811) ────────────────
    // Both anchored at both ends, for the reason the rule above gives: a
    // scope clause appended to either ("… to cast creature spells") narrows
    // the effect, and reading the head alone would silently widen it.
    const production = span.match(REPLACE_MANA_PRODUCTION_COLOR);
    if (production !== null) {
        const color = COLOR_WORDS.get(production[1]!);
        if (color !== undefined) {
            return ok({
                kind: "replace-mana-production-color" as const,
                color,
            });
        }
    }
    const substitution = span.match(GRANT_MANA_SUBSTITUTION);
    if (substitution !== null) {
        const from =
            substitution[1] === "colorless"
                ? ("C" as const)
                : COLOR_WORDS.get(substitution[1]!);
        if (from !== undefined) {
            return ok({
                kind: "grant-mana-substitution" as const,
                from,
                breadth:
                    substitution[2] === "type"
                        ? ("any-type" as const)
                        : ("any-color" as const),
            });
        }
    }

    const spellSubstitution = span.match(GRANT_SPELL_MANA_SUBSTITUTION);
    if (spellSubstitution !== null) {
        return ok({
            kind: "grant-spell-mana-substitution" as const,
            breadth:
                spellSubstitution[1] === "type"
                    ? ("any-type" as const)
                    : ("any-color" as const),
        });
    }

    // ── add mana (CR 106.1) ────────────────────────────────────────────────
    const addMana = span.match(ADD_MANA);
    if (addMana !== null) {
        return ok({
            kind: "add-mana" as const,
            mana: readManaPips(addMana[2]!),
            ...(addMana[1] === "That player adds"
                ? { thatPlayer: true as const }
                : {}),
        });
    }

    // ── additional mana behind a tapped-for-mana head (CR 605.1b) ──────────
    const additional = span.match(ADD_ADDITIONAL_MANA);
    if (additional !== null) {
        const added = readAdditionalMana(additional[2]!, ctx);
        if (!added.ok) return added;
        return ok({
            kind: "add-mana" as const,
            additional: true as const,
            ...(additional[1] === "Its controller adds"
                ? { itsController: true as const }
                : {}),
            ...added.value,
        });
    }
    const producedAndDamage = span.match(ADD_PRODUCED_AND_DAMAGE);
    if (producedAndDamage !== null) {
        const effects: EffectSentenceIR[] = [];
        for (const clause of [
            producedAndDamage[1]!,
            capitalise(`${producedAndDamage[2]!} to that player`),
        ]) {
            const read = effectSentence(clause, ctx);
            if (!read.ok) return read;
            effects.push(read.value);
        }
        return ok({
            kind: "conjunction" as const,
            effects,
        } satisfies EffectSentenceIR);
    }

    // ── add mana per counted set (CR 106.1, CR 107.1) ──────────────────────
    const addManaEach = span.match(ADD_MANA_FOR_EACH);
    if (addManaEach !== null) {
        const set = countedSetRule.run(addManaEach[2]!, ctx);
        if (!set.ok) return set;
        return ok({
            kind: "add-mana" as const,
            mana: readManaPips(addManaEach[1]!),
            perSet: set.value,
        });
    }

    const addEitherEach = span.match(ADD_EITHER_MANA_FOR_EACH);
    if (addEitherEach !== null) {
        const set = countedSetRule.run(addEitherEach[3]!, ctx);
        if (!set.ok) return set;
        return ok({
            kind: "add-mana" as const,
            mana: {},
            perSet: set.value,
            pickPerMember: [
                addEitherEach[1] as Color,
                addEitherEach[2] as Color,
            ],
        });
    }

    // ── add X mana of one chosen colour (CR 106.1a, CR 107.3) ──────────────
    if (ADD_X_MANA_OF_ANY_ONE_COLOR.test(span))
        return ok({
            kind: "add-mana" as const,
            mana: {},
            anyOneColor: { kind: "x" as const },
        });
    if (ADD_ONE_MANA_OF_ANY_COLOR.test(span))
        return ok({
            kind: "add-mana" as const,
            mana: {},
            anyOneColor: { kind: "fixed" as const, value: 1 },
        });
    const producedType = span.match(ADD_ONE_MANA_OF_PRODUCED_TYPE);
    if (producedType !== null)
        return ok({
            kind: "add-mana" as const,
            mana: {},
            producedBy: producedType[2] as "land" | "permanent",
            ...(producedType[1] === "That player adds"
                ? { thatPlayer: true as const }
                : {}),
        });

    // ── gain control, untap, grant (CR 608.2c) ─────────────────────────────
    const stealChain = span.match(GAIN_CONTROL_UNTAP_AND_GRANT);
    if (stealChain !== null) {
        const effects: EffectSentenceIR[] = [];
        for (const clause of [
            stealChain[1]!,
            capitalise(stealChain[2]!),
            `${ANNOUNCED_PRONOUN_MARKER} ${stealChain[3]!}`,
        ]) {
            const read = effectSentence(clause, ctx);
            if (!read.ok) return read;
            effects.push(read.value);
        }
        return ok({
            kind: "conjunction" as const,
            effects,
        } satisfies EffectSentenceIR);
    }

    // ── put counters, and grant the same creature (CR 608.2c) ──────────────
    // "It" is the object the counters went on: the site's own when they went
    // on "it", else the creature the first half names or announces.
    const countersGrant = span.match(COUNTERS_AND_GRANT);
    if (countersGrant !== null) {
        const object = countersGrant[2]!;
        const announced = object.startsWith("target ");
        const counters = effectSentence(countersGrant[1]!, ctx);
        if (!counters.ok) return counters;
        const again =
            object === "it"
                ? PRONOUN_MARKER
                : announced
                  ? ANNOUNCED_PRONOUN_MARKER
                  : capitalise(object);
        const grant = effectSentence(`${again} ${countersGrant[3]!}`, ctx);
        if (!grant.ok) return grant;
        return ok({
            kind: "conjunction" as const,
            effects: [counters.value, grant.value],
            ...(announced
                ? { pronounNamesAnnouncedTarget: true as const }
                : {}),
        } satisfies EffectSentenceIR);
    }

    // ── the duration printed first (CR 611.2a) ─────────────────────────────
    // "Until end of turn, <subject> gains … and gets …" is the same sentence
    // with its duration at the tail. Only on a pump or a keyword grant.
    const led = span.match(LED_DURATION);
    if (led !== null) {
        const read = effectSentence(
            `${capitalise(led[2]!)} ${uncapitalise(led[1]!)}`,
            ctx
        );
        if (read.ok && LED_DURATION_KINDS.has(read.value.kind)) return read;
    }

    // ── a grant beside a pump, printed first (CR 613.1f, CR 613.4c) ────────
    // One subject and one duration, so the order the two halves are printed in
    // changes nothing: read as "gets … and gains …".
    const grantFirst = span.match(GAINS_AND_GETS);
    if (grantFirst !== null) {
        const [, subject, gain, keywords, get, stats, duration] = grantFirst;
        if ((gain === "gain") !== (get === "get"))
            return fail("the grant verb's number is the pump verb's", span);
        return effectSentence(
            `${subject} ${get} ${stats} and ${gain} ${keywords} ${duration}`,
            ctx
        );
    }

    // ── pump (CR 613.4c, layer 7c) ─────────────────────────────────────────
    const pump = span.match(PUMP);
    if (pump !== null) {
        const group = pump[2] === "get";
        if (pump[3] !== undefined && !group)
            return fail(
                '"an additional" is read behind the group verb only',
                span
            );
        const subject = group
            ? groupSubject(pump[1]!, ctx)
            : (hostSubject(pump[1]!, ctx) ?? subjectRule.run(pump[1]!, ctx));
        if (!subject.ok) return subject;
        const power = signedModifier(pump[4]!);
        const toughness = signedModifier(pump[5]!);
        let tail = pump[6]!;
        // CR 613.1f + CR 611.2a — "… and gains <keywords> until end of turn":
        // the same subject, the same duration, a layer-6 grant per keyword
        // beside the layer-7c pump. One keyword, a pair or a serial list, each
        // from the registry's closed vocabulary (`grantedKeywordList`).
        // A group ("creatures you control get +1/+1 and gain vigilance")
        // grants each member it pumps; a grant verb whose number disagrees
        // with the pump's is a line we have misread. A sweep behind the
        // singular verb ("each creature you control gets … and gains …") is a
        // form no fixture evidences, so it stays refused.
        const grantTail = tail.match(PUMP_AND_GAINS);
        let grants: readonly KeywordIR[] | undefined;
        if (grantTail !== null) {
            if ((grantTail[1] === "gain") !== group)
                return fail("the grant verb's number is the pump verb's", span);
            if (!group && subject.value.kind === "mass")
                return fail(
                    "a sweep's pump-and-grant is read behind the group verb only",
                    span
                );
            grants = grantedKeywordList(grantTail[2]!);
            if (grants === undefined)
                return fail(
                    `"${grantTail[2]}" is not a Mechanics Registry keyword or a list of them`,
                    span
                );
            tail = grantTail[3]!;
        }
        const duration = durationRule.run(tail, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "pump" as const,
            subject: subject.value,
            power,
            toughness,
            duration: duration.value,
            ...(grants !== undefined ? { grants } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── animate a sweep (CR 205.1b, layers 4 and 7b) ───────────────────────
    const animate = span.match(ANIMATE);
    if (animate !== null) {
        const subject = groupSubject(animate[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(animate[4]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "animate" as const,
            subject: subject.value,
            power: signedModifier(animate[2]!),
            toughness: signedModifier(animate[3]!),
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── animate ONE object: the source or a target (CR 205.1b, 611.2a) ────
    const animateOne = span.match(ANIMATE_ONE_LED) ?? span.match(ANIMATE_ONE);
    if (animateOne !== null) {
        const read = readOneAnimation(animateOne, span, ctx);
        if (read !== null) return read;
    }

    // ── a Vehicle's own animation (CR 301.7b) ──────────────────────────────
    const animateVehicle = span.match(ANIMATE_VEHICLE_SELF);
    if (animateVehicle !== null)
        return readVehicleSelfAnimation(animateVehicle, span, ctx);

    // ── the source's permanent type-line replacement (CR 205.1a) ──────────
    const becomeCreature = span.match(BECOME_CREATURE);
    if (becomeCreature !== null)
        return readBecomeCreature(becomeCreature, span, ctx);

    // ── the ability strip with the same replacement (CR 613.1f) ───────────
    const loseBecome = span.match(LOSE_ABILITIES_BECOME_CREATURE);
    if (loseBecome !== null)
        return readLoseAbilitiesBecomeCreature(loseBecome, span, ctx);

    // ── protection of your choice (CR 702.16a, CR 105.1) ───────────────────
    //
    // Ahead of the keyword grant below, which reads its keyword from a closed
    // vocabulary and would refuse this one.
    const protectionOfChoice = span.match(GAINS_PROTECTION_COLOR_OF_CHOICE);
    if (protectionOfChoice !== null) {
        const subject = subjectRule.run(protectionOfChoice[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(protectionOfChoice[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "choose-color-grant-protection" as const,
            subject: subject.value,
            duration: duration.value,
            ofYourChoice: true as const,
        } satisfies EffectSentenceIR);
    }

    // ── grant a keyword of your choice (CR 608.2d, CR 613.1f) ──────────────
    //
    // Ahead of the plain grant, whose closed vocabulary would refuse the list.
    const keywordOfChoice = span.match(GAINS_KEYWORD_OF_CHOICE);
    if (keywordOfChoice !== null) {
        const subject = subjectRule.run(keywordOfChoice[1]!, ctx);
        if (!subject.ok) return subject;
        const names = readOrList(keywordOfChoice[2]!);
        if (names === null)
            return fail(`"${keywordOfChoice[2]}" is not an or-list`, span);
        const keywords = names.map((name) => KEYWORDS.get(name));
        if (keywords.some((k) => k === undefined))
            return fail(
                `"${keywordOfChoice[2]}" is not a list of Mechanics Registry keywords`,
                span
            );
        // The grant is one permanent's: a sweep or several announced objects
        // would make one pick for all of them, another printed form.
        const { value } = subject;
        if (
            value.kind !== "self" &&
            !(
                value.kind === "target" &&
                value.requirement.count === 1 &&
                value.requirement.zone === undefined
            )
        )
            return fail(
                "a keyword of your choice is read on one permanent",
                span
            );
        const duration = durationRule.run(keywordOfChoice[3]!, ctx);
        if (!duration.ok) return duration;
        const [keyword, ...orKeywords] = keywords as KeywordIR[];
        return ok({
            kind: "grant-ability" as const,
            subject: value,
            keyword: keyword!,
            orKeywords,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── grant a keyword (CR 613.1f, layer 6) ───────────────────────────────
    const gainsAt = span.indexOf(" gains ");
    if (
        gainsAt !== -1 &&
        !LIFE.test(span) &&
        !LIFE_EQUAL_ACTED_ON.test(span) &&
        !DRAIN.test(span)
    ) {
        const subjectSpan = span.slice(0, gainsAt);
        const rest = span.slice(gainsAt + " gains ".length);
        const untilAt = rest.lastIndexOf(" until ");
        // CR 608.2h — a later sentence's printed "It" with no duration names
        // the object the sentence before it put onto the battlefield; the
        // lowering finds it or refuses (`itObjectSite`).
        const subject: RuleResult<SubjectIR> =
            subjectSpan === "It" && untilAt === -1
                ? ok({ kind: "that-creature" as const, pronoun: true as const })
                : (hostSubject(subjectSpan, ctx) ??
                  subjectRule.run(subjectSpan, ctx));
        if (!subject.ok) return subject;
        if (untilAt === -1) {
            // CR 611.2a — no duration stated: the grant lasts until the end of
            // the game (the permanent's, CR 400.7). Read only on "that
            // creature", the creature an earlier sentence of the same text put
            // onto the battlefield (Goryo's Vengeance, Through the Breach) —
            // every other subject printing no duration stays refused.
            if (subject.value.kind !== "that-creature")
                return fail("a granted ability needs a duration", span);
            const indefinite = KEYWORDS.get(rest.toLowerCase());
            if (indefinite === undefined)
                return fail(
                    `"${rest}" is not a Mechanics Registry keyword`,
                    span
                );
            return ok({
                kind: "grant-ability" as const,
                subject: subject.value,
                keyword: indefinite,
            } satisfies EffectSentenceIR);
        }
        const keywords = grantedKeywordList(rest.slice(0, untilAt));
        if (keywords === undefined)
            return fail(
                `"${rest.slice(0, untilAt)}" is not a Mechanics Registry keyword or a list of them`,
                span
            );
        const duration = durationRule.run(rest.slice(untilAt + 1), ctx);
        if (!duration.ok) return duration;
        const [keyword, ...andKeywords] = keywords;
        return ok({
            kind: "grant-ability" as const,
            subject: subject.value,
            keyword: keyword!,
            ...(andKeywords.length > 0 ? { andKeywords } : {}),
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── grant a keyword to a group (CR 613.1f) — the plural verb's twin of the
    // branch above; anything else that opens "<x> gain" is not a keyword grant
    // ("You gain 2 life") and falls through.
    const massGain = span.match(MASS_GAIN_KEYWORD);
    if (massGain !== null) {
        const [keyword, ...andKeywords] =
            grantedKeywordList(massGain[2]!) ?? [];
        const subject =
            keyword === undefined ? undefined : groupSubject(massGain[1]!, ctx);
        if (keyword !== undefined && subject?.ok === true) {
            const duration = durationRule.run(massGain[3]!, ctx);
            if (!duration.ok) return duration;
            return ok({
                kind: "grant-ability" as const,
                subject: subject.value,
                keyword,
                ...(andKeywords.length > 0 ? { andKeywords } : {}),
                duration: duration.value,
            } satisfies EffectSentenceIR);
        }
    }

    // ── protection from a color chosen earlier in the SAME ability ─────────
    //
    // "Creatures you control gain protection from the chosen color until end
    // of turn." (Glory) — the plural-verb ("gain", not "gains") twin of the
    // grant-a-keyword branch above, narrowed to the one parameterised
    // keyword and the one antecedent this fixture evidences ("the chosen
    // color", never "that color" — a neighbour with no fixture, refused).
    const chosenProtection = span.match(MASS_GAIN_PROTECTION_CHOSEN_COLOR);
    if (chosenProtection !== null) {
        const subject = groupSubject(chosenProtection[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(chosenProtection[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "choose-color-grant-protection" as const,
            subject: subject.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── colour change, chosen on resolution (CR 613.1e, layer 5) ───────────
    const setColor = span.match(SET_COLOR_CHOICE);
    if (setColor !== null) {
        const subject = subjectRule.run(setColor[1]!, ctx);
        if (!subject.ok) return subject;
        const tail = setColor[2];
        if (tail === undefined)
            return ok({
                kind: "set-color-choice" as const,
                subject: subject.value,
            } satisfies EffectSentenceIR);
        const duration = durationRule.run(tail, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "set-color-choice" as const,
            subject: subject.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── colorless (CR 105.2c, layer 5) ─────────────────────────────────────
    const setColorless = span.match(SET_COLORLESS);
    if (setColorless !== null) {
        const subject = subjectRule.run(setColorless[1]!, ctx);
        if (!subject.ok) return subject;
        const tail = setColorless[2];
        if (tail === undefined)
            return ok({
                kind: "set-color-choice" as const,
                subject: subject.value,
                colorless: true as const,
            } satisfies EffectSentenceIR);
        const duration = durationRule.run(tail, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "set-color-choice" as const,
            subject: subject.value,
            duration: duration.value,
            colorless: true as const,
        } satisfies EffectSentenceIR);
    }

    // ── land-type change, chosen on resolution (CR 305.7, layer 4) ─────────
    //
    // Entered only when the middle of the sentence reads as a CR 305.6 land
    // type list, so "becomes a 3/3 creature until end of turn" and every other
    // "becomes …" template falls through to its own branch (`readBasicLandTypes`).
    const setLandType = span.match(SET_LAND_TYPE);
    if (setLandType !== null) {
        const offered = readBasicLandTypes(setLandType[2]!);
        if (offered !== null) {
            const subject = subjectRule.run(setLandType[1]!, ctx);
            if (!subject.ok) return subject;
            const duration = durationRule.run(setLandType[3]!, ctx);
            if (!duration.ok) return duration;
            return ok({
                kind: "set-land-type" as const,
                subject: subject.value,
                offered,
                duration: duration.value,
            } satisfies EffectSentenceIR);
        }
    }

    // ── anti-prevention lock (CR 615.12) ───────────────────────────────────
    if (span === SUPPRESS_DAMAGE_PREVENTION)
        return ok({
            kind: "suppress-damage-prevention" as const,
        } satisfies EffectSentenceIR);

    // ── recipient-bound damage lock (CR 615.12 + CR 614.9) ────────────────
    const lockDamage = span.match(LOCK_DAMAGE_THIS_TURN);
    if (lockDamage !== null) {
        const subject = subjectRule.run(lockDamage[1]!, ctx);
        if (!subject.ok) return subject;
        if (subject.value.kind !== "that-creature")
            return fail('a damage lock names "that creature"', span);
        return ok({
            kind: "lock-damage" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── prevent the next N damage (CR 615.7) ───────────────────────────────
    const preventNext = span.match(PREVENT_NEXT_DAMAGE);
    if (preventNext !== null) {
        const to = subjectRule.run(preventNext[2]!, ctx);
        if (!to.ok) return to;
        // CR 115.4 / CR 115.1c — read for the two announced recipients the
        // corpus prints this shield under: "any target" and a bare "target
        // creature" (Oasis, Martyrs' Tomb). A qualified creature ("target
        // legendary creature") and every other recipient phrase are refused
        // under their own reason so each stays its own Grammar Gap. CR
        // 120.3's fixed two-set union is the one exception, read by its own
        // kind rather than an announced target.
        if (
            to.value.kind !== "each-creature-and-player" &&
            (to.value.kind !== "target" ||
                !isPreventionShieldRecipient(to.value.requirement))
        )
            return fail(
                `a prevention shield is read for "any target" or "target creature" only, not "${preventNext[2]}" (CR 615.7)`,
                span
            );
        const duration = durationRule.run(preventNext[3]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "prevent-next-damage" as const,
            amount: Number(preventNext[1]),
            to: to.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── the next damage from a source of your choice (CR 609.7a) ───────────
    const chosenSource = span.match(PREVENT_NEXT_DAMAGE_FROM_CHOSEN_SOURCE);
    if (chosenSource !== null) {
        const printed = chosenSource[1];
        const qualifier =
            printed === undefined ? {} : chosenSourceQualifier(printed);
        if (qualifier === null)
            return fail(
                `a source of your choice is read for one colour, two colours joined by "or", "artifact" or "land" only, not "${printed}" (CR 609.7a)`,
                span
            );
        const duration = durationRule.run(chosenSource[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "prevent-next-damage-from-chosen-source" as const,
            ...qualifier,
            phrase: printed === undefined ? "source" : `${printed} source`,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── prevent all combat damage to and by <object> (CR 615.1a) ───────────
    const preventCombatBoth = span.match(PREVENT_COMBAT_DAMAGE_TO_AND_BY);
    if (preventCombatBoth !== null) {
        const subject = subjectRule.run(preventCombatBoth[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(preventCombatBoth[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "prevent-combat-damage-to-and-by" as const,
            subject: subject.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── <creature> fights <other> (CR 701.14a) ─────────────────────────────
    const fights = span.match(FIGHTS);
    if (fights !== null) {
        const creature = subjectRule.run(fights[1]!, ctx);
        if (!creature.ok) return creature;
        const other = subjectRule.run(fights[2]!, ctx);
        if (!other.ok) return other;
        return ok({
            kind: "fight" as const,
            creature: creature.value,
            other: other.value,
        } satisfies EffectSentenceIR);
    }

    // ── prevent all combat damage by <object> (CR 615.1a) ──────────────────
    const preventCombatBy = span.match(PREVENT_COMBAT_DAMAGE_BY);
    if (preventCombatBy !== null) {
        const subject = subjectRule.run(preventCombatBy[1]!, ctx);
        if (!subject.ok) return subject;
        const duration = durationRule.run(preventCombatBy[2]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "prevent-combat-damage-by" as const,
            subject: subject.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── redirect the next N damage (CR 614.9) ──────────────────────────────
    const redirectNext = span.match(REDIRECT_NEXT_DAMAGE);
    if (redirectNext !== null) {
        const amount = readAmount(redirectNext[1]!);
        if (amount === null)
            return fail(`"${redirectNext[1]}" is not a damage amount`, span);
        const from = subjectRule.run(redirectNext[2]!, ctx);
        if (!from.ok) return from;
        const to = subjectRule.run(redirectNext[4]!, ctx);
        if (!to.ok) return to;
        const duration = durationRule.run(redirectNext[3]!, ctx);
        if (!duration.ok) return duration;
        return ok({
            kind: "redirect-next-damage" as const,
            amount,
            from: from.value,
            to: to.value,
            duration: duration.value,
        } satisfies EffectSentenceIR);
    }

    // ── the acted-on object deals damage equal to its mana value ───────────
    const actedOnDealer = span.match(ACTED_ON_DEALS_DAMAGE_EQUAL_MANA_VALUE);
    if (actedOnDealer !== null) {
        const to = subjectRule.run(actedOnDealer[2]!, ctx);
        if (!to.ok) return to;
        return ok({
            kind: "deal-damage" as const,
            amount: {
                kind: "acted-on-characteristic" as const,
                noun: "it" as const,
                characteristic: "manaValue" as const,
            },
            to: to.value,
            sourceIsActedOn: actedOnDealer[1]!,
        } satisfies EffectSentenceIR);
    }

    // ── damage equal to the head creature's power / toughness (CR 603.10a) ──
    const damageHeadCreature = span.match(DAMAGE_EQUAL_HEAD_CREATURE);
    if (damageHeadCreature !== null) {
        const dealer = uncapitalise(damageHeadCreature[1]!);
        if (!isSelfPhrase(dealer))
            return fail(
                `"${damageHeadCreature[1]}" is not a damage source this grammar knows`,
                span
            );
        return ok({
            kind: "deal-damage" as const,
            amount: {
                kind: "head-creature-characteristic" as const,
                characteristic: damageHeadCreature[2] as "power" | "toughness",
            },
            to: {
                kind: "player" as const,
                player: { kind: "that-creature-controller" as const },
            },
        } satisfies EffectSentenceIR);
    }

    // ── damage equal to the acted-on object's mana value (CR 202.3) ────────
    const damageMv = span.match(DAMAGE_EQUAL_MANA_VALUE);
    if (damageMv !== null) {
        const dealer = uncapitalise(damageMv[1]!);
        const dealerIsPronoun = dealer === PRONOUN_MARKER;
        if (!dealerIsPronoun && !isSelfPhrase(dealer))
            return fail(
                `"${damageMv[1]}" is not a damage source this grammar knows`,
                span
            );
        const amount = readActedOnCharacteristic(damageMv[2]!, "mana value");
        if (amount === null)
            return fail(`"${damageMv[2]}" names no acted-on object`, span);
        const to = subjectRule.run(damageMv[3]!, ctx);
        if (!to.ok) return to;
        return ok({
            kind: "deal-damage" as const,
            amount,
            to: to.value,
            ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── damage to each player equal to THEIR count (CR 120.1, CR 107.1) ────
    const damageEachPlayer = span.match(DAMAGE_EACH_PLAYER_COUNT);
    if (damageEachPlayer !== null) {
        const dealer = uncapitalise(damageEachPlayer[1]!);
        // CR 608.2h — "it" may name the source; the lowering checks whom.
        const dealerIsPronoun = dealer === PRONOUN_MARKER;
        if (!dealerIsPronoun && !isSelfPhrase(dealer))
            return fail(
                `"${damageEachPlayer[1]}" is not a damage source this grammar knows`,
                span
            );
        // "that player controls" is "you control" said once per recipient.
        const set = numberOfSetRule.run(
            `${damageEachPlayer[3]} you control`,
            ctx
        );
        if (!set.ok) return set;
        return ok({
            kind: "deal-damage-each-player-count" as const,
            times: damageEachPlayer[2] === undefined ? 1 : 2,
            set: set.value,
            ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── damage equal to the dealer's own power (CR 608.2h) ────────────────
    const reflexiveBody = readReflexiveBodySentence(span, ctx);
    if (reflexiveBody !== null) return reflexiveBody;
    const damageToItself = span.match(DAMAGE_TO_ITSELF_EQUAL_POWER);
    if (damageToItself !== null)
        return readDamageByPower(damageToItself[1]!, false, null, span, ctx);
    const damageOwnPower = span.match(DAMAGE_EQUAL_OWN_POWER);
    if (damageOwnPower !== null) {
        const dealer = uncapitalise(damageOwnPower[1]!);
        const dealerIsPronoun = dealer === PRONOUN_MARKER;
        const twice = damageOwnPower[2] !== undefined;
        if (!dealerIsPronoun && !isSelfPhrase(dealer))
            return readDamageByPower(
                damageOwnPower[1]!,
                twice,
                damageOwnPower[3]!,
                span,
                ctx
            );
        // "twice its power" is printed only with a creature-target dealer
        // (Polliwallop): no fixture reads it off the source.
        if (twice)
            return fail(
                '"twice its power" is read only for a creature target dealer',
                span
            );
        const to = subjectRule.run(damageOwnPower[3]!, ctx);
        if (!to.ok) return to;
        return ok({
            kind: "deal-damage" as const,
            amount: {
                kind: "sacrificed-source-characteristic" as const,
                characteristic: "power" as const,
            },
            to: to.value,
            ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── damage divided as you choose (CR 601.2d) ────────────────
    const divided = span.match(DAMAGE_DIVIDED);
    if (divided !== null) {
        const dealer = uncapitalise(divided[1]!);
        const dealerIsPronoun = dealer === PRONOUN_MARKER;
        if (!dealerIsPronoun && !isSelfPhrase(dealer))
            return fail(
                `"${divided[1]}" is not a damage source this grammar knows`,
                span
            );
        const amount = readAmount(divided[2]!);
        if (amount === null)
            return fail(`"${divided[2]}" is not a damage amount`, span);
        const among = dividedTargetsRule.run(divided[3]!, ctx);
        if (!among.ok) return among;
        return ok({
            kind: "deal-damage-divided" as const,
            amount,
            among: among.value,
            ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── counters distributed as you choose (CR 601.2d) ─────────────────────
    const distributed = span.match(DISTRIBUTE_COUNTERS);
    if (distributed !== null) {
        const amount = readAmount(distributed[1]!);
        if (amount === null)
            return fail(`"${distributed[1]}" is not a counter count`, span);
        const among = dividedTargetsRule.run(distributed[3]!, ctx);
        if (!among.ok) return among;
        return ok({
            kind: "distribute-counters" as const,
            amount,
            counter: distributed[2]!,
            among: among.value,
        } satisfies EffectSentenceIR);
    }
    const takeBack = span.match(REMOVE_DISTRIBUTED_COUNTERS);
    if (takeBack !== null) {
        if (takeBack[1] !== takeBack[2])
            return fail(
                `"${takeBack[2]}" counters are not the "${takeBack[1]}" counters put on this way`,
                span
            );
        return ok({
            kind: "delayed-remove-distributed-counters" as const,
            counter: takeBack[1]!,
            timing:
                takeBack[3] === "cleanup"
                    ? ("next-cleanup-step" as const)
                    : ("next-end-step" as const),
        } satisfies EffectSentenceIR);
    }

    // ── damage, then the controller's gain or draw (CR 608.2c) ─────────────
    const damageThenOwn = span.match(DAMAGE_THEN_GAIN_OR_DRAW);
    if (damageThenOwn !== null) {
        const dealt = effectSentence(damageThenOwn[1]!, ctx);
        if (!dealt.ok) return dealt;
        // The controller's draw is read in its subjectless form, as `drawAnd`'s.
        const ownClause = damageThenOwn[2]!.replace(/^you draw /, "draw ");
        const own = effectSentence(capitalise(ownClause), ctx);
        if (!own.ok) return own;
        return ok({
            kind: "conjunction" as const,
            effects: [dealt.value, own.value],
        } satisfies EffectSentenceIR);
    }

    // ── damage to any target and to each creature (CR 120.3) ───────────────
    // Sequential Ops, as the "each creature and each player" fan-out is: no
    // state-based action is checked between them (CR 704.3).
    const damageTwice = span.match(DAMAGE_TARGET_AND_EACH);
    if (damageTwice !== null) {
        const aimed = effectSentence(damageTwice[1]! + damageTwice[2]!, ctx);
        if (!aimed.ok) return aimed;
        const swept = effectSentence(damageTwice[1]! + damageTwice[3]!, ctx);
        if (!swept.ok) return swept;
        return ok({
            kind: "conjunction" as const,
            effects: [aimed.value, swept.value],
        } satisfies EffectSentenceIR);
    }

    // ── damage (CR 119.3) ──────────────────────────────────────────────────
    const damage = span.match(DAMAGE);
    if (damage !== null) {
        // CR 120.1 — "An object that deals damage is the source of that
        // damage", and the Op names no other: grammar v0 reads the source's
        // own name and the bound pronoun; "that creature deals" is anaphora
        // whose referent lives in another sentence.
        const dealer = uncapitalise(damage[1]!);
        const dealerIsPronoun = dealer === PRONOUN_MARKER;
        if (!dealerIsPronoun && !isSelfPhrase(dealer))
            return fail(
                `"${damage[1]}" is not a damage source this grammar knows`,
                span
            );
        const amount = readAmount(damage[2]!);
        if (amount === null)
            return fail(`"${damage[2]}" is not a damage amount`, span);
        // CR 601.2c — "to each of X targets": the announced group is X wide
        // and every member takes the whole amount.
        if (damage[3] === EACH_OF_X_TARGETS)
            return ok({
                kind: "deal-damage-each-of-x-targets" as const,
                amount,
                ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
            } satisfies EffectSentenceIR);
        // CR 120.3 + CR 702.9a — "to each creature", "to each creature without
        // flying", "to each creature target opponent controls": a creature
        // sweep as the damage recipient. Tried by its own rule so the general
        // sweep grammar keeps refusing a bare "each creature" and "without
        // <keyword>" for every other verb. The creature half may be followed
        // by " and each player" (Earthquake) — the exact phrase "each creature
        // and each player" is `subjectRule`'s, not read here.
        const recipient = damage[3]!;
        const withPlayers =
            recipient !== EACH_CREATURE_AND_EACH_PLAYER &&
            recipient.endsWith(AND_EACH_PLAYER);
        const sweep = recipient.startsWith("each ")
            ? creatureSweepRecipientRule.run(
                  withPlayers
                      ? recipient.slice(0, -AND_EACH_PLAYER.length)
                      : recipient,
                  ctx
              )
            : null;
        // CR 110.2 + CR 608.2h — "that creature's controller": the player who
        // controls the creature an earlier sentence targeted. Read as one exact
        // phrase; the referent is the lowering's to check.
        // CR 110.2 — "that land's controller": the land the head named.
        const to: RuleResult<SubjectIR> =
            damage[3] === THAT_CREATURE_CONTROLLER
                ? ok({
                      kind: "player" as const,
                      player: { kind: "that-creature-controller" as const },
                  })
                : damage[3] === THAT_LAND_CONTROLLER
                  ? ok({
                        kind: "player" as const,
                        player: { kind: "that-land-controller" as const },
                    })
                  : sweep !== null && sweep.ok
                    ? sweepRecipient(sweep.value, withPlayers)
                    : // CR 303.4b — "… deals N damage to enchanted
                      // creature" on an Aura's own trigger: the host.
                      (eachOfTargetsSubject(damage[3]!, ctx) ??
                      hostSubject(damage[3]!, ctx, TRIGGERED_ONLY) ??
                      subjectRule.run(damage[3]!, ctx));
        if (!to.ok) return to;
        // "… deals 2 damage to them" names a player as often as a set.
        if (to.value.kind === "that-group")
            return fail(
                "a set named back is not read as a damage recipient",
                damage[3]!
            );
        return ok({
            kind: "deal-damage" as const,
            amount,
            to: to.value,
            ...(dealerIsPronoun ? { sourceIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── loot: draw, then discard (CR 121.1 + CR 701.9a) ──────────────────────
    const loot = span.match(LOOT);
    if (loot !== null) {
        const draw = readAmount(loot[1]!);
        const discard = readAmount(loot[2]!);
        if (draw === null || discard === null)
            return fail("a loot needs two counts", span);
        return ok({
            kind: "loot" as const,
            draw,
            discard,
        } satisfies EffectSentenceIR);
    }

    // ── shuffle the hand into the library, then draw that many ──────────────
    // CR 701.24a + CR 121.1
    if (SHUFFLE_HAND_REDRAW.test(span)) {
        return ok({
            kind: "shuffle-hand-redraw" as const,
        } satisfies EffectSentenceIR);
    }

    // ── shuffle the graveyard into the library ─────────────────────────────
    // CR 701.24a + CR 404.1
    if (span === SHUFFLE_OWN_GRAVEYARD) {
        return ok({
            kind: "shuffle-own-graveyard-into-library" as const,
        } satisfies EffectSentenceIR);
    }

    // ── search a TARGET player's library, exile or mill the find ───────────
    // CR 701.23a (search) + CR 701.23b (stated quality) + CR 701.24a (shuffle)
    const searchTarget = span.match(SEARCH_TARGET_LIBRARY);
    if (searchTarget !== null) {
        const [, who, , upToWord, plainWord, quality, verb, pronoun, shuffles] =
            searchTarget;
        const word = upToWord ?? plainWord;
        const count = word === undefined ? 1 : readNumberWord(word);
        // "a card" takes "it"; a spelled count takes "them" and is plural, so a
        // count of one or zero behind "cards" is a misreading, not a form.
        if (count === null || (word !== undefined && count < 2))
            return fail(`"${span}" has no printed search count`, span);
        if ((word === undefined) !== (pronoun === "it"))
            return fail(
                `"${span}" pairs the count with the wrong pronoun`,
                span
            );
        // CR 701.23b — a stated quality makes the find optional, which only
        // the "up to N" range says; a plain count with a quality is a form
        // no card prints, so it fails rather than compelling the find.
        if (quality !== undefined && upToWord === undefined)
            return fail(
                `"${span}" states a quality behind a plain count`,
                span
            );
        // CR 404.1 — "put them into that player's graveyard" is the other
        // denial route; the regex admits that suffix only behind "put", and
        // "put" only with it.
        const intoGraveyard = span.includes("graveyard");
        if ((verb === "put") !== intoGraveyard)
            return fail(`"${span}" is not a library search denial route`, span);
        const player = playerSubject(capitalise(who!), ctx);
        if (player === null || player.kind !== "target")
            return fail(`"${who}" is not a targeted player`, span);
        return ok({
            kind: "search-target-library" as const,
            player,
            count,
            upTo: upToWord !== undefined,
            flashback: quality !== undefined,
            route: intoGraveyard ? ("graveyard" as const) : ("exile" as const),
            shuffle: shuffles !== undefined,
        } satisfies EffectSentenceIR);
    }
    // ── the per-card library sweep after a graveyard exile (CR 608.2c) ─────
    const sameName = span.match(EXILE_SAME_NAME_LIBRARY_COPIES);
    if (sameName !== null) {
        // "that player" is anaphora (CR 109.5) for the player whose graveyard
        // the sentence before exiled; the fold below binds it.
        const player = playerSubject(sameName[1]!, ctx);
        if (player === null || player.kind !== "that-player")
            return fail(`"${sameName[1]}" is not the player just named`, span);
        return ok({
            kind: "exile-same-name-library-copies" as const,
        } satisfies EffectSentenceIR);
    }

    // ── draw, a life change, and a third instruction (CR 608.2c) ───────────
    const drawLifeAnd = span.match(YOU_DRAW_LIFE_AND);
    if (drawLifeAnd !== null) {
        const effects: EffectSentenceIR[] = [];
        for (const clause of [
            capitalise(drawLifeAnd[1]!),
            `You ${drawLifeAnd[2]!}`,
            capitalise(drawLifeAnd[3]!),
        ]) {
            const read = wholeSentence(clause, ctx).result;
            if (!read.ok) return read;
            if (read.value.role !== "effect")
                return fail(`"${clause}" is not an effect`, span);
            effects.push(read.value.effect);
        }
        return ok({
            kind: "conjunction" as const,
            effects,
        } satisfies EffectSentenceIR);
    }

    // ── draw, and lose life / and the opponent discards (CR 608.2c) ────────
    const drawAnd =
        span.match(YOU_DRAW_AND_LOSE_LIFE) ??
        span.match(YOU_DRAW_AND_THAT_OPPONENT_DISCARDS);
    if (drawAnd !== null) {
        const draw = effectSentence(capitalise(drawAnd[1]!), ctx);
        if (!draw.ok) return draw;
        // The second subject is the same "you" whether printed ("and you lose")
        // or elided ("and lose"): normalise to the printed-subject form.
        const secondClause = /^lose /.test(drawAnd[2]!)
            ? `you ${drawAnd[2]!}`
            : drawAnd[2]!;
        const second = effectSentence(capitalise(secondClause), ctx);
        if (!second.ok) return second;
        return ok({
            kind: "conjunction" as const,
            effects: [draw.value, second.value],
        } satisfies EffectSentenceIR);
    }

    // ── lose life and create (CR 608.2c) ───────────────────────────────────
    const loseAnd = span.match(YOU_LOSE_LIFE_AND_CREATE);
    if (loseAnd !== null) {
        const loss = effectSentence(`You ${loseAnd[1]!}`, ctx);
        if (!loss.ok) return loss;
        const creation = effectSentence(capitalise(loseAnd[2]!), ctx);
        if (!creation.ok) return creation;
        return ok({
            kind: "conjunction" as const,
            effects: [loss.value, creation.value],
        } satisfies EffectSentenceIR);
    }

    // ── draw (CR 121.1) ────────────────────────────────────────────────────
    // CR 118.12 — "draw a card unless that player pays {X}": X stays printed
    // until its "where X is …" tail binds it (`bindWhereX`).
    const drawUnless = span.match(DRAW_UNLESS_PAYS);
    if (drawUnless !== null) {
        const payer = playerSubject(drawUnless[1]!, ctx);
        if (payer === null || payer.kind !== "that-player")
            return fail(`"${drawUnless[1]}" is not the head's player`, span);
        return ok({
            kind: "draw" as const,
            player: { kind: "you" as const },
            count: { kind: "fixed" as const, value: 1 },
            unlessPays: { payer, amount: { kind: "x" as const } },
        } satisfies EffectSentenceIR);
    }
    const drawSelf = span.match(DRAW_SELF);
    if (drawSelf !== null) {
        const count =
            drawSelf[1] === "that many"
                ? ({ kind: "event-amount" } as const)
                : readAmount(drawSelf[1]!);
        if (count === null)
            return fail(`"${drawSelf[1]}" is not a count`, span);
        if (
            (count.kind === "fixed" && count.value === 1) !==
            (drawSelf[2] === "card")
        )
            return fail(
                `"${drawSelf[1]}" does not agree with "${drawSelf[2]}"`,
                span
            );
        return ok({
            kind: "draw" as const,
            player: { kind: "you" as const },
            count,
        } satisfies EffectSentenceIR);
    }
    // CR 504.1 + CR 121.1 — "Draw two additional cards": a fixed count
    // drawn on top of the draw step's own draw. The lowering refuses it at
    // any site that is not a trigger at the beginning of your draw step.
    const drawAdditional = span.match(DRAW_ADDITIONAL_SELF);
    if (drawAdditional !== null) {
        const count =
            drawAdditional[1] === "an" ? 1 : readNumberWord(drawAdditional[2]!);
        if (count === null || (count < 2 && drawAdditional[1] !== "an"))
            return fail(`"${drawAdditional[2]}" is not a count`, span);
        return ok({
            kind: "draw" as const,
            player: { kind: "you" as const },
            count: { kind: "fixed" as const, value: count },
            additional: true as const,
        } satisfies EffectSentenceIR);
    }
    // CR 208.1 — the greatest power among the controller's own creatures. The
    // noun phrase is the counted set's ("creatures you control"), and only a
    // creature set has power to read.
    const drawGreatest = span.match(DRAW_EQUAL_GREATEST_POWER);
    if (drawGreatest !== null) {
        const set = numberOfSetRule.run(
            `the number of ${drawGreatest[1]!}`,
            ctx
        );
        if (!set.ok) return set;
        if (
            set.value.kind !== "permanents" ||
            set.value.wholeBoard === true ||
            set.value.descriptor.types?.join() !== "Creature"
        )
            return fail(
                "a greatest power is read over the controller's own creatures only",
                span
            );
        return ok({
            kind: "draw" as const,
            player: { kind: "you" as const },
            count: { kind: "greatest-power" as const, set: set.value },
        } satisfies EffectSentenceIR);
    }
    // CR 608.2d — "Target opponent may draw a card": the option is the
    // announced player's, made as the effect is applied; declining draws
    // nothing. Only an announced target player chooses here — "you may" is
    // the `optional` marker's, and a non-target chooser is no printed form.
    const mayDraw = span.match(TARGET_PLAYER_MAY_DRAW);
    if (mayDraw !== null) {
        const player = playerSubject(mayDraw[1]!, ctx);
        if (player === null || player.kind !== "target")
            return fail(`"${mayDraw[1]}" is not a target player`, span);
        const count = readAmount(mayDraw[2]!);
        if (count === null) return fail(`"${mayDraw[2]}" is not a count`, span);
        return ok({
            kind: "optional" as const,
            player,
            clause: `draw ${mayDraw[2]!} ${mayDraw[3]!}`,
            effect: { kind: "draw" as const, player, count },
        } satisfies EffectSentenceIR);
    }
    const drawPlayer = span.match(DRAW_PLAYER);
    if (drawPlayer !== null) {
        // CR 109.4 + CR 608.2h — "Its controller draws a card": the controller
        // of the one target the sentence before acted on, read off the
        // snapshot its removal took, as the life loss above reads it (the
        // lowering checks that antecedent).
        const player: PlayerRefIR | null =
            drawPlayer[1] === ITS_CONTROLLER
                ? { kind: "acted-on-controller" as const, noun: "it" }
                : playerSubject(drawPlayer[1]!, ctx);
        if (player === null)
            return fail(`"${drawPlayer[1]}" is not a player`, span);
        const count = readAmount(drawPlayer[2]!);
        if (count === null)
            return fail(`"${drawPlayer[2]}" is not a count`, span);
        return ok({
            kind: "draw" as const,
            player,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── destroy (CR 701.8a) ────────────────────────────────────────────────
    const destroyTwo = span.includes(" if its ")
        ? null
        : span.match(DESTROY_TWO_TARGETS);
    if (destroyTwo !== null) {
        const first = effectSentence(`Destroy ${destroyTwo[1]}`, ctx);
        if (!first.ok) return first;
        const second = effectSentence(`Destroy ${destroyTwo[2]}`, ctx);
        if (!second.ok) return second;
        return ok({
            kind: "conjunction" as const,
            effects: [first.value, second.value],
        } satisfies EffectSentenceIR);
    }
    if (span.startsWith("Destroy ")) {
        // CR 115.2 + CR 105.1 — the Blast cycle's "target permanent if it's
        // <colour>" is read AS "target <colour> permanent" by the destroy verb
        // alone (same requirement as the hand-written cycle; the announcement
        // offers coloured permanents only). No other verb reads the spelling.
        const conditional = span
            .slice("Destroy ".length)
            .match(DESTROY_PERMANENT_IF_COLOR);
        // CR 202.3 — "… if its mana value is N or less": a bound on an
        // announced target, checked at resolution.
        const bound =
            conditional === null ? span.match(MANA_VALUE_BOUND) : null;
        // CR 105.2 — "… unless either one is a color the other isn't": the
        // pair is announced regardless and destroyed only if the two are
        // exactly the same colours as the spell resolves.
        const sameColorsGate =
            conditional === null &&
            bound === null &&
            span.endsWith(UNLESS_COLORS_DIFFER);
        const subject = sweepableSubject(
            conditional !== null
                ? `target ${conditional[1]} permanent`
                : span.slice(
                      "Destroy ".length,
                      bound !== null
                          ? span.length - bound[0].length
                          : sameColorsGate
                            ? span.length - UNLESS_COLORS_DIFFER.length
                            : undefined
                  ),
            ctx
        );
        if (!subject.ok) return subject;
        if (bound !== null && subject.value.kind !== "target")
            return fail("a mana-value bound needs an announced target", span);
        // "either one … the other" names exactly two objects: an exact pair
        // of announced targets, never one, three, an up-to group or a sweep.
        if (
            sameColorsGate &&
            (subject.value.kind !== "target" ||
                subject.value.requirement.count !== 2)
        )
            return fail(
                "a colour-identity gate compares exactly two announced targets",
                span
            );
        return ok({
            kind: "destroy" as const,
            subject: subject.value,
            cantBeRegenerated: false,
            ...(bound === null ? {} : { manaValueAtMost: Number(bound[1]) }),
            ...(sameColorsGate ? { sameColorsGate: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── source tally gates its own sacrifice (CR 122.1, CR 701.21a) ────────
    const tally = span.match(SACRIFICE_AT_COUNTERS);
    if (tally !== null) {
        const atLeast = readNumberWord(tally[1]!);
        if (atLeast === null || atLeast < 1 || !isSelfPhrase(tally[3]!))
            return fail(
                `"${span}" is not a source counter-threshold sacrifice`,
                span
            );
        return ok({
            kind: "sacrifice-source-at-counters" as const,
            counter: tally[2]!,
            atLeast,
        } satisfies EffectSentenceIR);
    }

    // ── change the target of a spell (CR 115.7a) ───────────────────────────
    //
    // Exact spelling, for the reason the narrowed stack phrases are: the
    // "with a single target" restriction is a filter beside `type: "spell"`,
    // not a descriptor an adjective could be dropped from.
    if (span.startsWith(RETARGET_VERB)) {
        const phrase = span.slice(RETARGET_VERB.length);
        if (phrase !== RETARGET_SPELL_PHRASE)
            return fail(
                `"${phrase}" is not a retargetable phrase this grammar reads`,
                span
            );
        return ok({
            kind: "retarget" as const,
            subject: {
                kind: "target" as const,
                requirement: {
                    type: "spell",
                    count: 1,
                    spellSingleTarget: true,
                } as TargetRequirement,
            },
        } satisfies EffectSentenceIR);
    }

    // ── counter a spell (CR 701.6a) ────────────────────────────────────────
    //
    // Read at either casing, for the reason `subjectRule` gives: "Counter
    // target spell." opens its own sentence, "you may counter target spell"
    // hands `optionalSentenceRule`'s inner rule the same words uncapitalised,
    // and only the sentence-initial letter differs on a word this grammar
    // dispatches on.
    const counter = uncapitalise(span);
    const limit = counter.match(COUNTER_LIMIT_INSTEAD);
    if (limit !== null)
        return ok({
            kind: "counter-limit-instead" as const,
            mvMax: Number(limit[1]),
        } satisfies EffectSentenceIR);
    if (counter.startsWith(COUNTER_VERB)) {
        const rest = counter.slice(COUNTER_VERB.length);
        // CR 118.12a — the punisher clause, when there is one. Split before
        // the subject is read so the subject rule sees a target phrase and
        // not a target phrase with a cost glued to it.
        const taxAt = rest.indexOf(UNLESS_PAYS);
        const phrase = taxAt === -1 ? rest : rest.slice(0, taxAt);
        // CR 603.2 + CR 701.6a — "counter that spell": the spell the head's
        // cast event named, countered without an announcement. A tax on it is
        // a neighbour no fixture pins and stays refused.
        if (phrase === "that spell") {
            if (taxAt !== -1)
                return fail(
                    '"counter that spell" takes no counter tax in this grammar',
                    span
                );
            return ok({
                kind: "counter" as const,
                subject: { kind: "that-spell" as const },
            } satisfies EffectSentenceIR);
        }
        // CR 115.2 — the narrowed stack phrases are the COUNTER verb's own
        // (see `narrowedStackRequirement`); every other target phrase goes
        // through the shared subject rule.
        const narrowed = narrowedStackRequirement(phrase);
        const subject: RuleResult<SubjectIR> =
            narrowed === null
                ? subjectRule.run(phrase, ctx)
                : ok({ kind: "target" as const, requirement: narrowed });
        if (!subject.ok) return subject;
        // CR 603.2 + CR 608.2h — "counter it" behind a spell-cast head: the
        // spell that fired the trigger announces no target. Untaxed only: a
        // taxed pronoun counter has no fixture behind it (ADR 0105 § 2).
        if (subject.value.kind === "pronoun" && taxAt === -1)
            return ok({
                kind: "counter" as const,
                subject: subject.value,
            } satisfies EffectSentenceIR);
        // CR 701.6a — only an announced STACK OBJECT is countered by this
        // rule: a spell, or (CR 701.6a names "spell or ability") an ability
        // the requirement's `spellStackKind` admits. A sweep announces nothing
        // to point at.
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.type !== "spell"
        )
            return fail(
                "a counter names an announced spell target (CR 701.6a)",
                span
            );
        if (taxAt === -1)
            return ok({
                kind: "counter" as const,
                subject: subject.value,
            } satisfies EffectSentenceIR);
        const flat = rest.slice(taxAt).match(COUNTER_FLAT_TAX);
        if (flat !== null)
            return ok({
                kind: "counter" as const,
                subject: subject.value,
                unlessPays: { kind: "flat", amount: Number(flat[1]) },
            } satisfies EffectSentenceIR);
        if (COUNTER_X_TAX.test(rest.slice(taxAt)))
            return ok({
                kind: "counter" as const,
                subject: subject.value,
                unlessPays: { kind: "announced-x" },
            } satisfies EffectSentenceIR);
        const tax = rest.slice(taxAt).match(COUNTER_DOMAIN_TAX);
        if (tax === null)
            return fail(
                `"${rest.slice(taxAt + 1)}" is not a counter tax this grammar reads`,
                span
            );
        return ok({
            kind: "counter" as const,
            subject: subject.value,
            unlessPays: { kind: "per-domain" },
        } satisfies EffectSentenceIR);
    }

    // ── tap, then stun the tapped object (CR 701.26a, CR 122.1d) ───────────
    const tapAndStun = span.match(TAP_AND_STUN_IT);
    if (tapAndStun !== null) {
        const tapped = effectSentence(tapAndStun[1]!, ctx);
        if (!tapped.ok) return tapped;
        if (tapped.value.kind !== "tap-untap")
            return fail(`"${tapAndStun[1]}" is not a tap`, span);
        const stunned = effectSentence(capitalise(tapAndStun[2]!), ctx);
        if (!stunned.ok) return stunned;
        return ok({
            kind: "conjunction" as const,
            effects: [tapped.value, stunned.value],
            pronounNamesAnnouncedTarget: true as const,
        } satisfies EffectSentenceIR);
    }

    // ── tap and untap (CR 701.26a) ─────────────────────────────────────────
    for (const [verb, action] of [
        ["Tap ", "tap"],
        ["Untap ", "untap"],
    ] as const) {
        if (!span.startsWith(verb)) continue;
        const upTo = action === "untap" ? span.match(UNTAP_UP_TO) : null;
        if (upTo !== null) {
            const max = readNumberWord(upTo[1]!);
            if (max === null || max < 1)
                return fail(`"${upTo[1]}" is not a count`, span);
            const descriptor = descriptorRule.run(upTo[2]!, ctx);
            if (!descriptor.ok) return descriptor;
            const filter = unqualifiedPermanentChoiceFilter(descriptor.value);
            if (!filter.ok) return filter;
            return ok({
                kind: "untap-chosen-permanents" as const,
                filter: filter.value,
                max,
                phrase: uncapitalise(span),
            } satisfies EffectSentenceIR);
        }
        // CR 701.26a + CR 109.5 — "Tap all creatures target player controls":
        // the swept permanents are the announced player's.
        // CR 106.4 — "… and that player loses all unspent mana": the same
        // player's pool is then emptied.
        const playerSwept =
            action === "tap" ? span.match(TAP_TARGET_PLAYER_SWEEP) : null;
        if (playerSwept !== null) {
            const mass = massSubjectRule.run(playerSwept[1]!, ctx);
            if (!mass.ok) return mass;
            if (mass.value.select.controller !== undefined)
                return fail("two controller clauses", span);
            return ok({
                kind: "tap-untap" as const,
                action,
                subject: {
                    kind: "mass" as const,
                    ...mass.value,
                    ...(playerSwept[2] !== undefined
                        ? { targetOpponentControls: true as const }
                        : { targetPlayerControls: true as const }),
                } as SubjectIR,
                ...(playerSwept[3] !== undefined
                    ? { thenDrainsManaPool: true as const }
                    : {}),
            } satisfies EffectSentenceIR);
        }
        // CR 701.26a + CR 110.2 — "Tap all lands its controller controls":
        // the swept permanents are those of the land's controller the head
        // named; the lowering supplies that player, or refuses the line.
        const landSwept =
            action === "tap" ? span.match(TAP_LAND_CONTROLLER_SWEEP) : null;
        if (landSwept !== null) {
            const mass = massSubjectRule.run(landSwept[1]!, ctx);
            if (!mass.ok) return mass;
            if (mass.value.select.controller !== undefined)
                return fail("two controller clauses", span);
            return ok({
                kind: "tap-untap" as const,
                action,
                subject: {
                    kind: "mass" as const,
                    ...mass.value,
                    landControllerControls: true as const,
                } as SubjectIR,
            } satisfies EffectSentenceIR);
        }
        // CR 608.2d — "Tap an untapped creature you control": the
        // controller's own pick, never announced.
        const picked =
            action === "tap" ? ownUntappedChoiceSubject(span, ctx) : null;
        if (picked !== null)
            return picked.ok
                ? ok({
                      kind: "tap-untap" as const,
                      action,
                      subject: picked.value,
                  } satisfies EffectSentenceIR)
                : picked;
        // CR 303.4b — "Tap / Untap enchanted creature" on an Aura's own
        // ability, activated or triggered: the host, never announced.
        const subject =
            hostSubject(span.slice(verb.length), ctx, EITHER_SITE) ??
            sweepableSubject(span.slice(verb.length), ctx);
        if (!subject.ok) return subject;
        // CR 601.2c — "Tap X target creatures" is printed; no card untaps an
        // X-wide target group, so that neighbour stays unread.
        if (subject.value.kind === "target-group" && action === "untap")
            return fail(
                "an X-wide target group is tapped, never untapped",
                span
            );
        return ok({
            kind: "tap-untap" as const,
            action,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── next-untap lock (CR 502.3) ─────────────────────────────────────
    const untapLock = span.match(SKIP_NEXT_UNTAP);
    if (untapLock !== null) {
        const subject = subjectRule.run(untapLock[1]!, ctx);
        if (!subject.ok) return subject;
        if (subject.value.kind !== "self" && subject.value.kind !== "pronoun")
            return fail(
                "only the source (or its pronoun) takes a next-untap lock",
                span
            );
        return ok({
            kind: "skip-next-untap" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }
    const targetLock = span.match(SKIP_CONTROLLERS_NEXT_UNTAP);
    if (targetLock !== null) {
        // A subject this grammar cannot read refuses the WHOLE clause, so the
        // Grammar Gap keeps naming the lock rather than its subject alone.
        // CR 608.2c — "It" names the one permanent target the ability
        // announced ("Tap target creature. It doesn't untap …"); that there
        // is exactly one such target, the lowering checks.
        const subject = subjectRule.run(targetLock[1]!, ctx);
        if (
            !subject.ok ||
            !(
                isAnnouncedPermanent(subject.value) ||
                subject.value.kind === "announced-pronoun"
            )
        )
            return fail(
                "only one announced permanent takes its controller's next-untap lock",
                span
            );
        return ok({
            kind: "skip-next-untap" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    const groupLock = span.match(GROUP_SKIPS_NEXT_UNTAP);
    if (groupLock !== null) {
        const subject = groupSubject(groupLock[1]!, ctx);
        if (!subject.ok || subject.value.kind !== "that-group")
            return fail(
                "a set's next-untap lock names the set an earlier sentence acted on",
                span
            );
        return ok({
            kind: "skip-next-untap" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── combat restriction (CR 509.1b) ──────────────────────────
    const combat = span.match(COMBAT_RESTRICTION);
    if (combat !== null) {
        const subject = subjectRule.run(combat[1]!, ctx);
        if (!subject.ok) return subject;
        if (
            !isAnnouncedCreatureOrPronoun(subject.value) &&
            subject.value.kind !== "that-group" &&
            // CR 509.1b — the evasion of the ability's own source, or of the
            // object the head's "it" names: one object, so nothing arrives
            // later.
            !(
                combat[2] === "be blocked" &&
                (subject.value.kind === "self" ||
                    subject.value.kind === "pronoun")
            )
        )
            return fail(
                "a combat restriction names one announced creature (a sweep also binds later arrivals)",
                span
            );
        return ok({
            kind: "combat-restriction" as const,
            restriction: COMBAT_RESTRICTION_WORDS.get(combat[2]!)!,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── forced block (CR 509.1c) ───────────────────────────────────────────
    const forced = span.match(FORCED_BLOCK);
    if (forced !== null) {
        const subject = subjectRule.run(forced[1]!, ctx);
        if (!subject.ok) return subject;
        if (!isAnnouncedCreature(subject.value))
            return fail(
                "a block requirement names one announced creature (a sweep also binds later arrivals)",
                span
            );
        return ok({
            kind: "forced-block" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── regeneration lock on what the ability just damaged (CR 701.19c) ───
    if (span === CANT_BE_REGENERATED_DAMAGED_THIS_WAY)
        return ok({
            kind: "prevent-regeneration-damaged" as const,
        } satisfies EffectSentenceIR);

    // ── regeneration lock (CR 701.19c) ─────────────────────────────────────
    const noRegen = span.match(CANT_BE_REGENERATED_THIS_TURN);
    if (noRegen !== null) {
        const subject = subjectRule.run(noRegen[1]!, ctx);
        if (!subject.ok) return subject;
        if (!isAnnouncedCreatureOrPronoun(subject.value))
            return fail(
                "a regeneration lock names one announced creature",
                span
            );
        return ok({
            kind: "prevent-regeneration" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── cast / activation lock on a player (CR 101.2, CR 601.2, CR 602.2) ──
    if (span === OPPONENTS_CANT_CAST)
        return ok({
            kind: "player-lock" as const,
            player: "opponents" as const,
            casting: "all" as const,
            activation: false,
        } satisfies EffectSentenceIR);
    if (span === DEFENDING_PLAYER_CANT_CAST)
        return ok({
            kind: "player-lock" as const,
            player: "defending" as const,
            casting: "all" as const,
            activation: false,
        } satisfies EffectSentenceIR);
    if (span === TARGET_PLAYER_CANT_CAST_OR_ACTIVATE)
        return ok({
            kind: "player-lock" as const,
            player: "target" as const,
            casting: ["Instant", "Sorcery"] as const,
            activation: true,
        } satisfies EffectSentenceIR);

    // ── land-play lock on a player (CR 305.1, CR 101.2) ────────────────────
    if (span === TARGET_PLAYER_CANT_PLAY_LANDS)
        return ok({
            kind: "land-play-lock" as const,
            player: "target" as const,
        } satisfies EffectSentenceIR);

    // ── regenerate (CR 701.19a) ────────────────────────────────────────────
    if (span.startsWith("Regenerate ")) {
        // CR 303.4b — "Regenerate enchanted creature" on an Aura's
        // activated ability: the host, never announced (CR 115.10).
        const regenerated = span.slice("Regenerate ".length);
        const subject =
            hostSubject(regenerated, ctx) ?? subjectRule.run(regenerated, ctx);
        if (!subject.ok) return subject;
        return ok({
            kind: "regenerate" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── exchange control (CR 701.12a) ──────────────────────────────────────
    const exchange = span.match(EXCHANGE_CONTROL);
    if (exchange !== null) {
        // The source is the object that moves; the exchange of two announced
        // permanents is a different instruction (no fixture).
        if (!isSelfPhrase(exchange[1]!))
            return fail(`"${exchange[1]}" is not the source object`, span);
        const subject = subjectRule.run(exchange[2]!, ctx);
        if (!subject.ok) return subject;
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.zone !== undefined ||
            typeof subject.value.requirement.count !== "object" ||
            subject.value.requirement.controller !== "opponent" ||
            !requirementTypes(subject.value.requirement).every((t) =>
                (PERMANENT_TYPES as readonly string[]).includes(t)
            )
        )
            return fail(
                `"${exchange[2]}" is not an optional target permanent`,
                span
            );
        return ok({
            kind: "exchange-control" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── choose a target, for the sentences after it (CR 115.1) ─────────────
    const chosenTarget = span.match(CHOOSE_TARGET_PERMANENT);
    if (chosenTarget !== null) {
        const subject = permanentTarget(chosenTarget[1]!, ctx, true);
        if (!subject.ok) return subject;
        if (subject.value.kind !== "target")
            return fail(
                `"${chosenTarget[1]}" is not an announced target`,
                span
            );
        return ok({
            frames: [
                {
                    frame: "announceTargets" as const,
                    targets: [subject.value],
                },
            ],
        } satisfies EffectSentenceIR);
    }

    // ── gain control (CR 613.1b, CR 611.2b) ────────────────────────────────
    if (span.startsWith(GAIN_CONTROL_VERB)) {
        const rest = span.slice(GAIN_CONTROL_VERB.length);
        const tailAt = rest.indexOf(WHILE_YOU_CONTROL);
        const untilEndOfTurn = rest.endsWith(UNTIL_END_OF_TURN_TAIL);
        const object = untilEndOfTurn
            ? rest.slice(0, -UNTIL_END_OF_TURN_TAIL.length)
            : tailAt === -1
              ? rest
              : rest.slice(0, tailAt);
        // CR 611.2b — the tail names the SOURCE ("this creature", the card's
        // own name); a duration tied to any other object is another engine
        // condition, and is refused rather than read as this one.
        if (
            !untilEndOfTurn &&
            tailAt !== -1 &&
            !isSelfPhrase(rest.slice(tailAt + WHILE_YOU_CONTROL.length))
        )
            return fail(
                `"${rest.slice(tailAt + 1)}" is not "for as long as you control" this object`,
                span
            );
        // CR 608.2c — "that creature", announced or named before.
        const subject =
            object === "that creature"
                ? subjectRule.run(object, ctx)
                : permanentTarget(object, ctx, "up-to-one");
        if (!subject.ok) return subject;
        return ok({
            kind: "gain-control" as const,
            subject: subject.value,
            ...(untilEndOfTurn
                ? { duration: "until-end-of-turn" as const }
                : tailAt !== -1
                  ? { duration: "while-you-control-source" as const }
                  : {}),
        } satisfies EffectSentenceIR);
    }

    // ── attach (CR 701.3a) ─────────────────────────────────────────────────
    const attach = span.match(ATTACH_SELF);
    if (attach !== null) {
        // The `attach` Op moves the SOURCE and nothing else: "Attach target
        // Equipment you control to this creature" names another mover. The
        // lowercase "it" (CR 608.2h) is read as a mover the SITE must confirm
        // is the source — never as the source by itself.
        const moverIsPronoun = attach[1] === "it";
        if (!moverIsPronoun && !isSelfPhrase(uncapitalise(attach[1]!)))
            return fail(`"${attach[1]}" is not the source object`, span);
        const subject = permanentTarget(attach[2]!, ctx);
        if (!subject.ok) return subject;
        const legal = attachableTypes(ctx as ParseContext);
        if (!legal.ok) return fail(legal.reason, span);
        if (
            subject.value.kind !== "target" ||
            !requirementTypes(subject.value.requirement).every((t) =>
                legal.value.includes(t)
            )
        )
            return fail(
                `"${attach[2]}" names a permanent the source can't be attached to (CR 701.3a)`,
                span
            );
        return ok({
            kind: "attach" as const,
            subject: subject.value,
            ...(moverIsPronoun ? { moverIsPronoun: true as const } : {}),
        } satisfies EffectSentenceIR);
    }

    // ── drain: a loss, then the controller's gain (CR 608.2c) ──────────────
    const drain = span.match(DRAIN);
    if (drain !== null) {
        const loss = effectSentence(`${drain[1]} loses ${drain[2]} life`, ctx);
        if (!loss.ok) return loss;
        const gain = effectSentence(capitalise(drain[3]!), ctx);
        if (!gain.ok) return gain;
        return ok({
            kind: "conjunction" as const,
            effects: [loss.value, gain.value],
        } satisfies EffectSentenceIR);
    }

    // ── life equal to the controller's speed (CR 119.3, CR 702.179f) ───────
    const lifeSpeed = span.match(LIFE_EQUAL_SPEED);
    if (lifeSpeed !== null) {
        const player = playerSubject(lifeSpeed[1]!, ctx);
        if (player === null)
            return fail(`"${lifeSpeed[1]}" is not a player`, span);
        return ok({
            kind: "life" as const,
            action: lifeSpeed[2]!.startsWith("gain") ? "gain" : "lose",
            player,
            amount: { kind: "speed" as const },
        } satisfies EffectSentenceIR);
    }

    // ── life equal to a characteristic of the acted-on object ──────────────
    // CR 119.3 + CR 202.3 + CR 208.1: the amount is read off the snapshot the
    // acting Op took (CR 608.2h), for a gain as well as a loss.
    const lifeActedOn = span.match(LIFE_EQUAL_ACTED_ON);
    if (lifeActedOn !== null) {
        const controller = lifeActedOn[1]!.match(ACTED_ON_CONTROLLER);
        // Only the gain is fixtured (Swords to Plowshares, Crumble).
        if (
            (controller !== null || lifeActedOn[1] === "Its controller") &&
            !lifeActedOn[2]!.startsWith("gain")
        )
            return fail("an acted-on controller only gains life", span);
        const player: PlayerRefIR | null =
            controller === null
                ? playerSubject(lifeActedOn[1]!, ctx)
                : {
                      kind: "acted-on-controller" as const,
                      noun: controller[1] ?? "it",
                  };
        if (player === null)
            return fail(`"${lifeActedOn[1]}" is not a player`, span);
        const amount = readActedOnCharacteristic(
            lifeActedOn[3]!,
            lifeActedOn[4]!
        );
        if (amount === null)
            return fail(
                `"${lifeActedOn[3]} ${lifeActedOn[4]}" names no acted-on object`,
                span
            );
        return ok({
            kind: "life" as const,
            action: lifeActedOn[2]!.startsWith("gain") ? "gain" : "lose",
            player,
            amount,
        } satisfies EffectSentenceIR);
    }

    // ── life (CR 119.3) ────────────────────────────────────────────────────
    const life = span.match(LIFE);
    if (life !== null) {
        // CR 109.4 + CR 608.2h — "Its controller loses 2 life": the controller
        // of the one target the sentence before acted on, read off the snapshot
        // its removal took (the lowering checks that antecedent). Only the
        // printed loss is fixtured (Death Bomb, Vapor Snag).
        const actedOnController = life[1] === ITS_CONTROLLER;
        if (actedOnController && !life[2]!.startsWith("lose"))
            return fail('"its controller" is read only as losing life', span);
        // CR 119.3 — "they lose 2 life": the plural pronoun names the player
        // the trigger head named, the referent "that player" takes, so it
        // lowers to the same anaphora and a head naming no player refuses it.
        // Only the plural verb, and only the loss, is printed.
        const headPronoun = life[1] === HEAD_PLAYER_PRONOUN;
        if (headPronoun && life[2] !== "lose")
            return fail('"they" is read only as "they lose N life"', span);
        const player: PlayerRefIR | null = actedOnController
            ? { kind: "acted-on-controller" as const, noun: "it" }
            : headPronoun
              ? { kind: "that-player" as const }
              : playerSubject(life[1]!, ctx);
        if (player === null) return fail(`"${life[1]}" is not a player`, span);
        const amount = readAmount(life[3]!);
        if (amount === null) return fail(`"${life[3]}" is not an amount`, span);
        return ok({
            kind: "life" as const,
            action: life[2]!.startsWith("gain") ? "gain" : "lose",
            player,
            amount,
        } satisfies EffectSentenceIR);
    }

    // CR 701.68a — "To 'blight N' means to put N -1/-1 counters on a creature
    // you control": the keyword action is that sentence, read by its rule.
    const blight = span.match(BLIGHT);
    if (blight !== null)
        return effectSentence(
            blight[1] === "1"
                ? "Put a -1/-1 counter on a creature you control"
                : `Put ${blight[1]} -1/-1 counters on a creature you control`,
            ctx
        );

    // ── counters (CR 122.1) ────────────────────────────────────────────────
    const counters = span.match(COUNTERS);
    if (counters !== null) {
        const count = readAmount(counters[1]!);
        if (count === null)
            return fail(`"${counters[1]}" is not a count`, span);
        const subject =
            counterSweep(counters[3]!, ctx) ??
            eachOfTargetsSubject(counters[3]!, ctx) ??
            equippedHostSubject(counters[3]!, ctx) ??
            hostSubject(counters[3]!, ctx, EITHER_SITE) ??
            ownPermanentChoiceSubject(counters[3]!, span, ctx) ??
            subjectRule.run(counters[3]!, ctx);
        if (!subject.ok) return subject;
        return ok({
            kind: "counters" as const,
            subject: subject.value,
            counter: counters[2]!,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── the linked exile's card comes back (CR 607.2a) ─────────────────────
    if (
        span === RETURN_EXILED ||
        span === RETURN_EXILED_TO_HAND ||
        span === PUT_EXILED_INTO_HAND
    )
        return ok({
            kind: "return-exiled" as const,
            to: span === RETURN_EXILED ? "battlefield" : "hand",
        } satisfies EffectSentenceIR);
    if (span === RETURN_ALL_EXILED_WITH)
        return ok({
            kind: "return-all-exiled-with" as const,
        } satisfies EffectSentenceIR);

    // ── the ordered graveyard, swept or taken from the end (CR 404.2) ──────
    const sweep = span.match(RETURN_ALL_FROM_GRAVEYARD);
    if (sweep !== null) {
        const cardType = permanentCardType(sweep[1]!);
        if (cardType === null)
            return fail(`"${sweep[1]}" is not a permanent card type`, span);
        return ok({
            kind: "graveyard-sweep" as const,
            cardType,
            ...(sweep[2] !== undefined ? { tapped: true as const } : {}),
        } satisfies EffectSentenceIR);
    }
    if (RETURN_SELF_FROM_GRAVEYARD.test(span))
        return ok({
            kind: "return-self-from-graveyard" as const,
            to: "hand" as const,
        } satisfies EffectSentenceIR);
    const selfToBattlefield = span.match(
        RETURN_SELF_FROM_GRAVEYARD_TO_BATTLEFIELD
    );
    if (selfToBattlefield !== null)
        return ok({
            kind: "return-self-from-graveyard" as const,
            to: "battlefield" as const,
            ...(selfToBattlefield[1] !== undefined
                ? { tapped: true as const }
                : {}),
            ...(selfToBattlefield[2] !== undefined
                ? { attacking: true as const }
                : {}),
        } satisfies EffectSentenceIR);
    if (RETURN_SELF_FROM_GRAVEYARD_NEXT_END_STEP.test(span))
        return ok({
            kind: "return-self-from-graveyard" as const,
            to: "battlefield" as const,
            tapped: true as const,
            delayed: "next-end-step" as const,
        } satisfies EffectSentenceIR);
    if (RETURN_SELF_FROM_GRAVEYARD_ATTACHED.test(span))
        return ok({
            kind: "return-self-from-graveyard" as const,
            to: "battlefield" as const,
            attachedTo: "entering-creature" as const,
        } satisfies EffectSentenceIR);
    const eachPuts = span.match(EACH_PLAYER_PUTS);
    if (eachPuts !== null) {
        const types = permanentCardTypeList(eachPuts[2]!);
        if (types === null)
            return fail(
                `"${eachPuts[2]}" is not a list of permanent types`,
                span
            );
        return ok({
            kind: "each-player-puts" as const,
            from: eachPuts[3] === "graveyard" ? "graveyard" : "hand",
            types,
            optional: eachPuts[1] === "may put",
        } satisfies EffectSentenceIR);
    }

    // ── play from your graveyard, exile what would go there (CR 601.3) ────
    if (span === GRAVEYARD_PLAY)
        return ok({
            kind: "graveyard-play" as const,
        } satisfies EffectSentenceIR);
    if (span === GRAVEYARD_FORAGE_CAST)
        return ok({
            kind: "graveyard-play" as const,
            forage: { finality: false },
        } satisfies EffectSentenceIR);
    if (span === GRAVEYARD_REDIRECT)
        return ok({
            kind: "graveyard-redirect" as const,
        } satisfies EffectSentenceIR);

    // ── that creature is exiled if it would die this turn (CR 614.1a) ─────
    if (span === EXILE_IF_DIES)
        return ok({
            kind: "exile-if-dies" as const,
        } satisfies EffectSentenceIR);

    // ── that creature is exiled after it dies this turn (CR 603.7a) ───────
    if (span === EXILE_WHEN_DIES)
        return ok({
            kind: "exile-when-dies" as const,
            subject: { kind: "that-creature" as const },
        } satisfies EffectSentenceIR);

    // ── the resolving spell exiles itself (CR 608.2n) ─────────────────────
    if (span === EXILE_SELF)
        return ok({ kind: "exile-self" as const } satisfies EffectSentenceIR);

    // ── exile until this permanent leaves (CR 610.3) ──────────────────────
    const untilLeaves = span.match(EXILE_UNTIL_LEAVES);
    if (untilLeaves !== null) {
        if (!isSelfPhrase(untilLeaves[2]!))
            return fail(
                '"until … leaves the battlefield" names a permanent other than this one',
                span
            );
        const subject = subjectRule.run(untilLeaves[1]!, ctx);
        if (!subject.ok) return subject;
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.zone !== undefined
        )
            return fail(
                "exiling until this leaves reads one announced permanent",
                span
            );
        return ok({
            kind: "exile-until-leaves" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── exile (CR 701.13a) ─────────────────────────────────────────────────
    // An announced permanent (`exile`) or a card in a graveyard (`move-zone`).
    if (span.startsWith("Exile ")) {
        // CR 404.1 — "Exile target player's graveyard": the whole pile of an
        // announced player (Tormod's Crypt). Only a target player is printed.
        const exceptBasic = span.match(EXILE_GRAVEYARD_EXCEPT_BASIC_LANDS);
        if (exceptBasic !== null) {
            const player = playerSubject(exceptBasic[1]!, ctx);
            if (player === null || player.kind !== "target")
                return fail(
                    `"${exceptBasic[1]}" is not a target player whose graveyard is exiled`,
                    span
                );
            return ok({
                kind: "exile-graveyard" as const,
                player,
                exceptBasicLands: true as const,
            } satisfies EffectSentenceIR);
        }
        const graveyard = span.match(EXILE_GRAVEYARD);
        if (graveyard !== null) {
            const player = playerSubject(graveyard[1]!, ctx);
            if (player === null || player.kind !== "target")
                return fail(
                    `"${graveyard[1]}" is not a target player whose graveyard is exiled`,
                    span
                );
            return ok({
                kind: "exile-graveyard" as const,
                player,
            } satisfies EffectSentenceIR);
        }
        // CR 303.4b + CR 701.13a — "Exile enchanted creature" on an Aura's
        // activated ability: the host is on the battlefield, so it is the
        // `exile` Op's, as an announced permanent is.
        const exiledHost = hostSubject(span.slice("Exile ".length), ctx);
        if (exiledHost !== null) {
            if (!exiledHost.ok) return exiledHost;
            return ok({
                kind: "exile" as const,
                subject: exiledHost.value,
            } satisfies EffectSentenceIR);
        }
        // CR 122.6 — the flicker's entry-counter rider, split off first.
        const flickerRider = splitEntryCounter(span);
        const flicker = (flickerRider?.rest ?? span).match(EXILE_THEN_RETURN);
        const subject = subjectRule.run(
            flicker !== null ? flicker[1]! : span.slice("Exile ".length),
            ctx
        );
        if (!subject.ok) return subject;
        // CR 701.13a — only an announced BATTLEFIELD permanent is the `exile`
        // Op's: a card in a graveyard, the card a head put there ("that
        // card") and every other object are the moveZone Verb Frame's
        // (`verbFrames.ts`), which lowers to `moveZone`/`to: "exile"`.
        // CR 608.2h — the flicker also reads "it", the permanent the head
        // named ("Whenever a creature you control deals combat damage to a
        // player, you may exile it, then return it …"); the lowering refuses
        // it behind a head whose object already left the battlefield. A bare
        // "exile it" stays the moveZone frame's.
        if (
            (subject.value.kind === "target" &&
                subject.value.requirement.zone === undefined) ||
            (flicker !== null && subject.value.kind === "pronoun")
        )
            return ok({
                kind: "exile" as const,
                subject: subject.value,
                ...(flicker !== null
                    ? { returnsToBattlefield: true as const }
                    : {}),
                ...(flicker !== null && flickerRider !== null
                    ? { entryCounter: flickerRider.counter }
                    : {}),
            } satisfies EffectSentenceIR);
        return fail(
            "exiling anything but an announced battlefield permanent is the moveZone frame's",
            span
        );
    }

    // ── look at the top of a library, put it back (CR 401.4) ──────────────
    const reorder = span.match(LIBRARY_REORDER);
    if (reorder !== null) {
        const count = readAmount(reorder[1]!);
        if (count === null) return fail(`"${reorder[1]}" is not a count`, span);
        // The possessive of a player phrase: "your" is "you"'s, the rest
        // drop their "'s" ("target opponent's" → "target opponent").
        const owner =
            reorder[2] === "your" ? "you" : reorder[2]!.replace(/'s$/, "");
        const library = playerSubject(owner, ctx);
        if (library === null)
            return fail(`"${reorder[2]}" is not a library owner`, span);
        return ok({
            kind: "look-reorder" as const,
            count,
            library,
            looker: "you" as const,
        } satisfies EffectSentenceIR);
    }
    const reorderThat = span.match(LIBRARY_REORDER_THAT_PLAYER);
    if (reorderThat !== null) {
        const count = readAmount(reorderThat[1]!);
        if (count === null)
            return fail(`"${reorderThat[1]}" is not a count`, span);
        return ok({
            kind: "look-reorder" as const,
            count,
            library: { kind: "you" as const },
            looker: "that-player" as const,
        } satisfies EffectSentenceIR);
    }

    // ── keep one of each permanent type, sacrifice the rest (CR 101.4) ─────
    const keepEach = span.match(KEEP_ONE_OF_EACH_TYPE);
    if (keepEach !== null) {
        const nouns = keepEach[1]!.replace(/, and /, ", ").split(", ");
        const types = nouns.map((noun) => KEEP_TYPE_NOUNS.get(noun));
        // Exactly the four printed, in print order: a shorter list would
        // sacrifice a type the card never named a keeper for.
        if (
            types.some((type) => type === undefined) ||
            types.join() !== "Artifact,Creature,Enchantment,Land"
        )
            return fail(
                `"${keepEach[1]}" is not the artifact, creature, enchantment and land list`,
                span
            );
        return ok({
            kind: "keep-one-of-each-permanent-type" as const,
            types: types as CardType[],
        } satisfies EffectSentenceIR);
    }

    // ── keep one per category, sweep the rest (CR 101.4) ───────────────────
    if (KEEP_LAND_PER_BASIC_TYPE.test(span))
        return ok({
            kind: "choose-one-per-category" as const,
            axis: "basic-land-type" as const,
            rest: "sacrifice" as const,
        } satisfies EffectSentenceIR);
    if (KEEP_CARD_PER_COLOR.test(span))
        return ok({
            kind: "choose-one-per-category" as const,
            axis: "color" as const,
            rest: "discard-nonland" as const,
        } satisfies EffectSentenceIR);

    // ── phase out (CR 702.26b) ──────────────────────────────────────────────
    const phasesOut = span.match(PHASES_OUT);
    if (phasesOut !== null) {
        const subject = subjectRule.run(phasesOut[1]!, ctx);
        if (!subject.ok) return subject;
        if (subject.value.kind !== "target")
            return fail("only an announced target phases out", span);
        return ok({
            kind: "phase-out" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── scry (CR 701.22a) ───────────────────────────────────────────────────
    const scry = span.match(SCRY_IMPERATIVE);
    if (scry !== null) {
        const count = readAmount(scry[1]!);
        if (count === null) return fail(`"${scry[1]}" is not a count`, span);
        return ok({ kind: "scry" as const, count } satisfies EffectSentenceIR);
    }

    // ── the linked exile's owner creates its token (CR 607.2a) ─────────────
    if (span.startsWith("The exiled card")) {
        const created = linkedExileTokenRule.run(span, ctx);
        if (!created.ok) return created;
        return ok({
            kind: "create-token" as const,
            linkedExileToken: created.value,
        } satisfies EffectSentenceIR);
    }

    // ── create a Role attached to an object (CR 111.10k, CR 303.4i) ─────────
    const role = roleTokenRule(span);
    if (role !== null) {
        if (!role.ok) return role;
        // "it" only: no compiling corpus card pins another object
        // ("target creature you control", "that creature").
        if (role.value.object !== "it")
            return fail(
                `"${role.value.object}" is not an object a Role is read attached to`,
                span
            );
        const attachedTo = subjectRule.run(role.value.object, ctx);
        if (!attachedTo.ok) return attachedTo;
        return ok({
            kind: "create-token" as const,
            role: role.value.role,
            attachedTo: attachedTo.value,
        } satisfies EffectSentenceIR);
    }

    // ── create tokens (CR 111.1) ───────────────────────────────────────────
    if (span.startsWith("Create ")) {
        const created = createTokenRule.run(span, ctx);
        if (!created.ok) return created;
        return ok({
            kind: "create-token" as const,
            ...created.value,
        } satisfies EffectSentenceIR);
    }

    // ── a target opponent creates the tokens (CR 111.2) ─────────────────────
    const opponentCreates = span.match(OPPONENT_CREATES);
    if (opponentCreates !== null) {
        const creator = playerSubject(opponentCreates[1]!, ctx);
        const created = createTokenRule.run(
            `Create ${opponentCreates[2]!}`,
            ctx
        );
        if (!created.ok) return created;
        const tokens = created.value;
        if (
            creator === null ||
            !("token" in tokens) ||
            tokens.count.kind !== "fixed" ||
            tokens.tappedAndAttacking === true
        )
            return fail(
                "a target opponent creates a fixed number of defined tokens",
                span
            );
        return ok({
            kind: "create-token" as const,
            creator,
            ...tokens,
        } satisfies EffectSentenceIR);
    }

    // ── investigate (CR 701.16a) — "Create a Clue token" ───────────────────
    if (span === "Investigate" || span.startsWith("Investigate ")) {
        const investigated = investigateRule.run(span, ctx);
        if (!investigated.ok) return investigated;
        return ok({
            kind: "create-token" as const,
            ...investigated.value,
        } satisfies EffectSentenceIR);
    }

    // ── mill (CR 701.17a) ───────────────────────────────────────────────────
    const millBare = span.match(MILL_IMPERATIVE);
    const millNamed = millBare === null ? span.match(MILL_PLAYER) : null;
    if (millBare !== null || millNamed !== null) {
        const subject = millNamed === null ? "you" : millNamed[1]!;
        const word = millNamed === null ? millBare![1]! : millNamed[2]!;
        const player = playerSubject(subject, ctx);
        if (player === null) return fail(`"${subject}" is not a player`, span);
        const count = readAmount(word);
        if (count === null) return fail(`"${word}" is not a count`, span);
        return ok({
            kind: "mill" as const,
            player,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── "You may have that player shuffle" (CR 701.24a) ─────────────────────
    if (span === SHUFFLE_THAT_PLAYER)
        return ok({
            kind: "optional-shuffle-that-player-library" as const,
        } satisfies EffectSentenceIR);

    // ── shuffle cards from a graveyard into the library (CR 701.24a) ───────
    const shuffleBack = span.match(SHUFFLE_GRAVEYARD_BACK);
    if (shuffleBack !== null) {
        const word = shuffleBack[1]!;
        const count = readAmount(word);
        if (count === null || count.kind !== "fixed")
            return fail(`"${word}" is not a printed count`, span);
        const player = playerSubject("Target player", ctx);
        if (player === null)
            return fail('"Target player" is not a player', span);
        return ok({
            kind: "shuffle-graveyard-into-library" as const,
            player,
            max: count.value,
        } satisfies EffectSentenceIR);
    }

    // ── put cards from the hand on top of the library (CR 401.4) ───────────
    const putBackPlayer = span.match(PUT_BACK_PLAYER);
    const drawPutBack =
        putBackPlayer === null ? span.match(DRAW_PUT_BACK) : null;
    if (putBackPlayer !== null || drawPutBack !== null) {
        const word =
            putBackPlayer !== null ? putBackPlayer[2]! : drawPutBack![2]!;
        const order =
            putBackPlayer !== null ? putBackPlayer[3] : drawPutBack![3];
        const count = readAmount(word);
        if (count === null || count.kind !== "fixed")
            return fail(`"${word}" is not a printed count`, span);
        // "in any order" is printed exactly when there is an order to choose.
        if ((order !== undefined) !== count.value > 1)
            return fail("the order clause disagrees with the count", span);
        if (drawPutBack !== null) {
            const draw = readAmount(drawPutBack[1]!);
            if (draw === null) return fail("a draw needs a count", span);
            return ok({
                kind: "draw-put-back" as const,
                draw,
                count: count.value,
            } satisfies EffectSentenceIR);
        }
        const player = playerSubject(putBackPlayer![1]!, ctx);
        if (player === null)
            return fail(`"${putBackPlayer![1]}" is not a player`, span);
        return ok({
            kind: "put-back" as const,
            player,
            count: count.value,
        } satisfies EffectSentenceIR);
    }

    // ── shuffle the resolving spell into its owner's library (CR 701.24a) ──
    if (span === SHUFFLE_SELF) {
        return ok({
            kind: "shuffle-self-into-library" as const,
        } satisfies EffectSentenceIR);
    }

    // ── explore (CR 701.44a) ───────────────────────────────────────────────
    const explore = span.match(EXPLORE);
    if (explore !== null) {
        const subject = subjectRule.run(explore[1]!, ctx);
        if (!subject.ok) return subject;
        return ok({
            kind: "explore" as const,
            subject: subject.value,
        } satisfies EffectSentenceIR);
    }

    // ── delayed draw at the next upkeep (CR 603.7a) ────────────────────────
    const delayedDraw = span.match(DELAYED_DRAW_NEXT_UPKEEP);
    if (delayedDraw !== null) {
        // The imperative "Draw a card at …" (Portent) is the same delayed
        // trigger as "You draw a card at …" — the controller draws either way.
        const printed = delayedDraw[1] ?? delayedDraw[2]!;
        const count = readAmount(printed);
        if (count === null) return fail(`"${printed}" is not a count`, span);
        return ok({
            kind: "delayed-draw-next-upkeep" as const,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── a random card of another player's hand, revealed (CR 701.20a) ──────
    // "their hand" agrees with a third-person subject; the controller's own
    // form is printed "reveal a card at random from your hand" and is read
    // only inside the Cursed Scroll sentence (`chosenNameSentence`).
    const revealRandom = span.match(REVEAL_RANDOM_HAND);
    if (revealRandom !== null) {
        const player = playerSubject(revealRandom[1]!, ctx);
        if (player === null || player.kind === "you")
            return fail(`"${revealRandom[1]}" is not a player`, span);
        return ok({
            kind: "reveal-random-hand-card" as const,
            player,
        } satisfies EffectSentenceIR);
    }

    // ── private look at a hand (CR 400.2) ──────────────────────────────────
    const lookRandom = span.match(LOOK_RANDOM_HAND);
    if (lookRandom !== null) {
        const player = playerSubject(lookRandom[1]!, ctx);
        if (player === null)
            return fail(`"${lookRandom[1]}" is not a player`, span);
        return ok({
            kind: "look-random-hand" as const,
            player,
        } satisfies EffectSentenceIR);
    }
    const look = span.match(LOOK_HAND);
    if (look !== null) {
        const player = playerSubject(look[1]!, ctx);
        if (player === null) return fail(`"${look[1]}" is not a player`, span);
        return ok({
            kind: "look-hand" as const,
            player,
        } satisfies EffectSentenceIR);
    }

    // ── discard at random (CR 701.9a) ──────────────────────────────────────
    // The imperative is the controller's own random discard; only the
    // one-card form is printed as a sentence of its own.
    if (span === DISCARD_SELF_AT_RANDOM)
        return ok({
            kind: "discard-at-random" as const,
            player: { kind: "you" as const },
            count: { kind: "fixed" as const, value: 1 },
        } satisfies EffectSentenceIR);
    const discard = span.match(DISCARD_RANDOM);
    if (discard !== null) {
        const player = playerSubject(discard[1]!, ctx);
        if (player === null)
            return fail(`"${discard[1]}" is not a player`, span);
        const count = readAmount(discard[2]!);
        if (count === null) return fail(`"${discard[2]}" is not a count`, span);
        return ok({
            kind: "discard-at-random" as const,
            player,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── discard, the player's choice (CR 701.9b) ───────────────────────────
    // The imperative is the controller's own discard; only the one-card form
    // is printed as a sentence of its own.
    if (span === DISCARD_SELF)
        return ok({
            kind: "discard" as const,
            player: { kind: "you" as const },
            count: { kind: "fixed" as const, value: 1 },
        } satisfies EffectSentenceIR);
    const chosen = span.match(DISCARD_CHOICE);
    if (chosen !== null) {
        const player = playerSubject(chosen[1]!, ctx);
        if (player === null)
            return fail(`"${chosen[1]}" is not a player`, span);
        const count = readAmount(chosen[2]!);
        if (count === null) return fail(`"${chosen[2]}" is not a count`, span);
        return ok({
            kind: "discard" as const,
            player,
            count,
        } satisfies EffectSentenceIR);
    }

    // ── tap the player's own untapped permanents, one per counter (CR 701.26a)
    const tapPer = span.match(TAP_CHOSEN_PER_COUNTER);
    if (tapPer !== null) {
        const player = playerSubject(tapPer[1]!, ctx);
        if (player === null)
            return fail(`"${tapPer[1]}" is not a player`, span);
        const source = subjectRule.run(`this ${tapPer[4]}`, ctx);
        if (!source.ok || source.value.kind !== "self")
            return fail(`"this ${tapPer[4]}" is not the source`, span);
        const descriptor = descriptorRule.run(tapPer[2]!, ctx);
        if (!descriptor.ok) return descriptor;
        // "an untapped creatures" disagrees in number: one permanent per counter.
        if (descriptor.value.plural === true)
            return fail(`"${tapPer[2]}" disagrees in number`, tapPer[2]!);
        const filter = sacrificeFilterFromDescriptor(
            descriptor.value,
            COLOR_OR_LIST.test(tapPer[2]!)
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "tap-chosen-per-counter" as const,
            player,
            filter: { ...filter.value, tapped: false },
            counterType: tapPer[3]!,
            phrase: `an untapped ${tapPer[2]}`,
        } satisfies EffectSentenceIR);
    }

    return fail("not an effect sentence this grammar knows", span);
}

/**
 * CR 107.1c — a lone "Choose a number" (the `chooseNumber` frame) binds a
 * number only a LATER sentence of the same ability reads back ("that number",
 * "the number"). Walks the assembled effects in order: a reader with no
 * nomination before it has no antecedent, and a nomination nobody reads is a
 * sentence the lowering would drop. `null` when the run is well formed.
 */
function chosenNumberRefusal(
    effects: readonly EffectSentenceIR[]
): string | null {
    let nominated = false;
    let read = false;
    for (const effect of effects) {
        if (containsKey(effect, "frame", "chooseNumber")) {
            if (nominated) return "a second number is chosen";
            nominated = true;
            continue;
        }
        if (
            containsKey(effect, "manaValueEqualsChosenNumber", true) ||
            containsKey(effect, "frame", "revealHandDiscardChosenManaValue")
        ) {
            if (!nominated)
                return '"that number" follows no "Choose a number."';
            read = true;
        }
    }
    if (nominated && !read) return "a chosen number is never read back";
    return null;
}

/** Whether `key: value` appears anywhere in a plain IR value. */
function containsKey(node: unknown, key: string, value: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    if (Array.isArray(node))
        return node.some((item) => containsKey(item, key, value));
    const record = node as Record<string, unknown>;
    if (record[key] === value) return true;
    return Object.values(record).some((item) => containsKey(item, key, value));
}
