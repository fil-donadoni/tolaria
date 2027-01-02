/**
 * Shared sub-grammar: VERB FRAMES and the Composition Rules that join them —
 * "Search your library for a card, put that card into your hand, then
 * shuffle." (CR 701.23a, CR 608.2c; issue #6557, the compositional pilot).
 *
 * A Verb Frame is ONE Effect Script Op spelled as Oracle text, its arguments
 * filled by the leaf sub-grammars (object descriptor, quantity, zone
 * reference) rather than by a table of whole printed sentences. Five frames
 * ship here, one per Op:
 *
 *  - `search`   — the `choice` Op over the controller's library:
 *                 "Search your library for <quantity> <descriptor>", with the
 *                 optional reveal of the find ("…, reveal it") as its argument
 *                 (CR 701.20a — how the other players learn what was taken).
 *                 The quantity classes: "a"/"an" (one, compelled when no
 *                 quality is stated — CR 701.23b), a printed count of two or
 *                 more ("three cards"), "up to N", and "any number of" (an
 *                 open count, clamped to the library). The descriptor may end
 *                 in "named <Name>" (CR 201.2 — the English name, one name;
 *                 the card's own name arrives as the normaliser's marker and
 *                 is put back by the lowering) and may read "with mana value
 *                 X or less" (CR 107.3 — the X the source announced, gated by
 *                 the lowering site).
 *  - `moveZone` — "<put|exile|return> <object> <destination>": an object
 *                 changes zone (CR 400.7). The OBJECT is one of the argument
 *                 classes below; the DESTINATION is a zone reference (hand,
 *                 battlefield — tapped when printed, CR 110.5b, under your
 *                 control when printed, CR 110.2a — an end of a library, a
 *                 graveyard), or the exile zone the verb "exile" itself names
 *                 (CR 701.13a: "move it to the exile zone from wherever it
 *                 is"; CR 406.1 — exile is ONE shared holding area, so the
 *                 destination carries no owner slot and no "into exile"
 *                 spelling: the verb is the destination). "Shuffle <object>
 *                 into its owner's library" and "its owner shuffles
 *                 <object> into their library" are the same move into the
 *                 owner's library, then its shuffle (CR 701.24a).
 *  - `shuffle`  — the bare "shuffle" (CR 701.24a), the "that player shuffles"
 *                 that closes a search of another player's library, and the
 *                 instant tutors' "shuffle and put <pronoun> on top", whose
 *                 printed order (shuffle BEFORE the placement, or the shuffle
 *                 would bury the card) is kept as two frames.
 *  - `sacrifice` — the `sacrifice` Op (CR 701.21a):
 *                 "Sacrifice <quantity> <descriptor>" (the controller's own
 *                 edict), "<player> sacrifices <quantity> <descriptor>[ of
 *                 their choice]" (the named player's), "Sacrifice <this
 *                 <type>|it>" (the source, no choice) and the "… unless you
 *                 <payment>" rider on the source (CR 118.12a). Quantity,
 *                 descriptor, player and payment are each the shared leaf
 *                 sub-grammar's; the frame reads no word of them itself.
 *  - `playerExiles` — "<player> exiles <quantity> <descriptor> they control"
 *                 and "<player> exiles <count> cards from their hand /
 *                 graveyard" (CR 701.13a): the named player's own choice.
 *  - `discard`  — "Discard <count> cards unless you discard <a typed card>"
 *                 (CR 701.9a + CR 118.12a): the controller may discard one
 *                 card of the printed card type; if they don't, they discard
 *                 the count. Only the rider form: the bare imperative
 *                 "Discard a card" is the sentence table's.
 *  - `bringFromOutsideGame` — "You may reveal <description> you own from
 *                 outside the game and put it into your hand" (the Wish
 *                 cards, CR 400.11b + CR 701.20a): ONE Op owns the optional
 *                 pick, the reveal and the move, because outside the game is
 *                 not a zone (CR 400.11) and no `choice`/`moveZone` pair can
 *                 name it. It produces no referent for a later frame.
 *  - `grantOutsideGamePlays` — "You may play a card you own from outside the
 *                 game this turn" (Wish, CR 400.11b + CR 514.2), by exact
 *                 spelling: a turn-scoped play permission over the
 *                 controller's outside-the-game pool, naming no card. No
 *                 reveal, no move: the card stays outside until played.
 *  - `gainControlOfSpell` — "Gain control of target spell" and "… target
 *                 noncreature spell" (CR 112.2), by exact spelling: the narrowed
 *                 phrase is a facet beside `type: "spell"`, so only the phrases
 *                 a card prints with this verb are read.
 *  - `chooseNewTargets` — "You may choose new targets for it" (CR 115.7d), the
 *                 `retarget` Op's `chooseNew` form. "It" is the one spell the
 *                 line announced, which the lowering confirms.
 *  - `searchZonesForName` — "search <player>'s graveyard, hand, and library
 *                 for <any number of|all> cards with that name and exile
 *                 them": one `choice` per zone, then the moves. The member
 *                 reads its own "and exile them"; the name is the pick of
 *                 "Choose a card name." or the card the chain exiled before
 *                 it, which sentence assembly settles.
 *
 * The `moveZone` frame's OBJECT argument classes (issue #6631), each a
 * fixture in `verbFrames.test.ts`:
 *
 *  - the chain PRONOUN ("it", "that card", "them", …) bound to the find of an
 *    earlier `search` frame;
 *  - an ANNOUNCED or NAMED subject read by the shared `subjectRule` — a
 *    target (on the battlefield or in a graveyard), the source ("this
 *    creature"), "that card" / "it" at a site whose head put a card into a
 *    graveyard (CR 400.7e), "that creature" — lowered by the same path the
 *    retired `move-zone` sentence kind used;
 *  - a SWEEP ("all creatures") returned to their owners' hands;
 *  - a GRAVEYARD END CARD ("the top creature card of your graveyard", "the
 *    bottom card of target player's graveyard": CR 404.2 — the pile is
 *    ordered, so the pick is deterministic);
 *  - a CHOSEN CARD FROM A ZONE ("a basic land card from your hand", "two
 *    cards from your hand", "up to two creature cards from your graveyard"):
 *    the controller picks from
 *    their own hand or graveyard as the effect resolves;
 *  - an OWN PERMANENT ("a Forest you control"): the controller picks one of
 *    their permanents (CR 400.3 — it returns to its OWNER's hand).
 *  - a CARD FROM AN OPPONENT'S GRAVEYARD ("a card from an opponent's
 *    graveyard"): untargeted, picked as the effect resolves; exiled only.
 *  - the TOP OF A LIBRARY ("the top card of your library", "the top three
 *    cards of target player's library"), exiled only: the `exileTopOfLibrary`
 *    Op (CR 701.13a). A ONE-card exile may carry the sentence behind it, "You
 *    may play that card this turn" (`impulsePlay.ts`), folded in as the
 *    chain's `play`.
 *
 * A frame CHAIN is the members of one sentence in printed order, joined by
 * ", " or ", then " (CR 608.2c — instructions are followed in the order
 * written, so the comma and the "then" are the same join), or by a bare
 * " and " whose right side opens a frame or a reveal ("search your library
 * for a basic land card and reveal it", "… and put it onto the battlefield
 * tapped" — the same join printed without the comma; an " and " whose right
 * side opens nothing stays inside its member, where the descriptor refuses
 * it: "a Forest card and a Plains card" is two finds, not a chain), or opened
 * by a sentence-initial "Then" (the ". Then" connector, `continuation`). Two
 * Composition Rules act inside the chain:
 *
 *  - the OBJECT PRONOUN ("it", "that card", "the card", "them", "those
 *    cards") binds to the last frame that produced a referent — the search —
 *    and is refused with the wrong number (CR 608.2c: the rules of English
 *    applied to the text — the pronoun names the card the earlier
 *    instruction found); with NO referent in the chain, "it" and "that card"
 *    are the SITE's anaphora (the head's object, CR 608.2h) and every plural
 *    pronoun is refused; a find that no later frame moves, or one moved
 *    twice, is refused as well;
 *  - the chain is REFUSED whole when any member is not a frame: a sentence
 *    half read by frames and half by the sentence table is a reading nobody
 *    has vetted.
 *
 * Fail-closed, like every sub-grammar here: an argument outside a frame's
 * declared classes (a quantity "any number of", a descriptor naming a card,
 * "the top card of your library" — a move no Op spells) fails the member it
 * sits in, and the member is what the attribution names — so
 * `oracle:report --families` groups the gap under the frame it needs
 * ({@link frameOf}). The frame also refuses, BY NAME, every object ×
 * destination pair the sentence table still reads (a battlefield permanent
 * exiled — the `exile` Op's kind; the source returned from the graveyard;
 * a graveyard sweep onto the battlefield): a sentence two readers accept is
 * an ambiguity of the grammar (`wholeSentence`), never a card's.
 */

import type { TopCardIR } from "./topCardSentence";
import { readNumberWord } from "./quantity";
import { readManaCost } from "../../manaCost";
import type { ImpulsePlayIR } from "./impulsePlay";
import type { RemainExiledIR } from "./remainExiled";
import type { ExiledCardOfferIR } from "./exiledCardOffer";
import type { CompiledSpellFilter } from "../../../cards/compiledStatics";
import { PERMANENT_TYPES } from "../../../cards/types";
import type {
    CardType,
    Color,
    PlayerCounterKind,
    EffectCardFilter,
    EffectChoiceSuperlative,
    ManaCost,
    TargetRequirement,
} from "../../../cards/types";
import type { PermanentFilter } from "../../../cards/filters";
import { SELF_MARKER } from "../../normalize";
import type { ParseContext } from "../../types";
import {
    fail,
    ok,
    rule,
    type FailureTrace,
    type Rule,
    type RuleContext,
    type RuleResult,
} from "../../rule";
import type { CastProvenanceTest } from "../../../cards/castProvenance";
import { castProvenanceRule } from "./castProvenance";
import { isSelfPhrase } from "./cost";
import { durationRule, type DurationIR } from "./duration";
import {
    announcedTargetPronounRule,
    capitalise,
    readsAgainstBase,
    type CoinFlipBranchIR,
    groupSubject,
    hostSubject,
    isLandOnlyTarget,
    readAmount,
    subjectRule,
    whereXAmount,
    xTargetsSubject,
    type AmountIR,
    type EffectSentenceIR,
    type ReflexiveThisWayIR,
    type SentenceIR,
    type SubjectIR,
} from "./effectClause";
import { PLAYER_PHRASES, playerRefRule, type PlayerRefIR } from "./playerRef";
import {
    COLOR_OR_LIST,
    COLOR_WORDS,
    descriptorRule,
    type DescriptorIR,
    librarySearchFilterFromDescriptor,
    narrowedStackRequirement,
    opensTargetPhrase,
    ownPermanentChoiceFilterFromDescriptor,
    sacrificeFilterFromDescriptor,
    SUPERLATIVE_TAIL,
    superlativeFromClause,
    zoneChoiceFilterFromDescriptor,
} from "./targetFilter";
import {
    BASIC_LAND_SUBTYPE_ORDER,
    CREATURE_SUBTYPES,
    isPermanentSubtype,
} from "./subtypes";
import { readSubtypeList } from "./subtypeList";
import {
    readBecomeSubtypesFrame,
    type BecomeGrantIR,
} from "./becomeSubtypesFrame";
import {
    BECOMES_CARD_TYPE,
    readBecomeCardTypeFrame,
    type TimedCardTypeIR,
} from "./becomeCardTypeFrame";
import {
    LOSES_ALL_ABILITIES,
    readLoseAllAbilitiesFrame,
} from "./loseAllAbilitiesFrame";
import { readSetBasePTFrame, SETS_BASE_PT } from "./setBasePTFrame";
import {
    GAINS_QUOTED_ABILITY,
    readGrantQuotedAbilityFrame,
} from "./grantQuotedAbilityFrame";
import type { QuotedAbilityIR } from "./staticClause";
import {
    abilityControlsRule,
    controlsRule,
    isCounterKind,
    type ConditionIR,
    type GraveyardKindIR,
    type KickedRefIR,
} from "./condition";
import { keywordVocabulary } from "./keywordVocabulary";
import { hexproofFromKeywordsRule } from "./hexproofFromKeyword";
import type { KeywordIR } from "../ir";
import { readUnlessPayment, type UnlessPaymentIR } from "./unlessPayment";
import { zoneRefRule, type ZoneRefIR } from "./zoneRef";
import { splitEntryCounter } from "./entryCounter";
import type { ThisTurnTriggerIR } from "./thisTurnTrigger";
import {
    massSubjectRule,
    opponentsPluralRule,
    type PermanentSweepSelector,
} from "./massSubject";

export const VERB_FRAME = "verb frame";

/** CR 608.2c — the words that name the card an earlier frame found. */
export type PronounIR =
    | "it"
    | "that card"
    | "the card"
    | "them"
    | "those cards";
const SINGULAR_PRONOUNS: ReadonlySet<PronounIR> = new Set([
    "it",
    "that card",
    "the card",
]);
const PRONOUN = "(it|that card|the card|them|those cards)";
const PRONOUN_ONLY = new RegExp(`^${PRONOUN}$`);

/**
 * CR 400.7 — where a `moveZone` frame may put a FOUND card (the chain
 * pronoun class): the controller's own hand, the battlefield, an end of the
 * controller's library, the controller's graveyard, or exile.
 */
export type MoveDestination =
    | "hand"
    | "battlefield"
    | "library-top"
    | "library"
    | "graveyard"
    | "exile";

/** The object a `moveZone` frame moves — its argument classes. */
export type MoveObjectIR =
    /** The find of an earlier `search` frame, named by its pronoun. */
    | { readonly kind: "pronoun"; readonly pronoun: PronounIR }
    /** An announced target, the source, the site's anaphora, or a sweep. */
    | { readonly kind: "subject"; readonly subject: SubjectIR }
    /**
     * CR 404.2 — "the top creature card of your graveyard", "the bottom card
     * of target player's graveyard": a deterministic pick out of the ordered
     * pile. `owner` is the graveyard's: the controller or an announced player.
     */
    | {
          readonly kind: "graveyard-end";
          readonly position: "top" | "bottom";
          readonly cardType: CardType | null;
          readonly owner: "you" | "target-player";
      }
    /**
     * CR 400.7 — "<quantity> <descriptor> from your <hand|graveyard>": the
     * controller picks the cards from their own zone as the effect resolves.
     * `count` is the printed quantity: a number ("a", "two") or a range ("up
     * to two"). `random` (issue #1702) is "<quantity> <descriptor>
     * at random from your graveyard": the PRNG picks instead of the
     * controller, an exact count only.
     */
    | {
          readonly kind: "chosen";
          /** CR 400.1 — `"hand-or-graveyard"`: "from your hand or
           *  graveyard", one pick over both of the controller's zones. */
          readonly zone: "hand" | "graveyard" | "hand-or-graveyard";
          readonly filter: EffectCardFilter;
          readonly count: number | { readonly min: 0; readonly max: number };
          readonly random?: true;
          /** CR 202.3 — "<quantity> <descriptor> with total mana value N or
           *  less from your graveyard": a cap on the picks' summed mana value.
           *  A graveyard pick of several cards, onto the battlefield only. */
          readonly maxTotalManaValue?: number;
          /** CR 109.2a — "a creature card other than this card": the ability's
           *  own source is no candidate. A graveyard pick only, and only as
           *  the exile payment that has a leg for it (CR 118.12). */
          readonly excludeSource?: true;
      }
    /**
     * CR 400.7j — "a creature card put into your graveyard this way": the
     * controller picks one of the cards the sweep of the sentence before put
     * into their graveyard, as the effect resolves. A class of its own, not a
     * `chosen` card: a reader of that one would drop the "this way" and pick
     * from the whole graveyard.
     */
    | { readonly kind: "swept-card"; readonly filter: EffectCardFilter }
    /**
     * CR 404.1 + CR 701.13a — "all graveyards": every card in every player's
     * graveyard, none of them announced (CR 115.1). Exiled only.
     */
    | { readonly kind: "all-graveyards" }
    /** CR 400.3 — "a Forest you control": one of the controller's permanents. */
    | { readonly kind: "own-permanent"; readonly filter: EffectCardFilter }
    /**
     * CR 115.1 + CR 404.1 — "a card from an opponent's graveyard": the word
     * "target" is not printed, so nothing is announced; the controller picks
     * ONE card of that opponent's graveyard as the effect resolves (the
     * engine is two-player, ADR 0010: "an opponent" is the one opponent).
     * Exiled only.
     */
    | {
          readonly kind: "opponent-graveyard-card";
          readonly filter: EffectCardFilter;
      }
    /**
     * CR 115.1 — "a card an opponent owns from exile": nothing is
     * announced; the controller picks ONE exiled card the opponent owns as the
     * effect resolves (two-player, ADR 0010). Into its owner's graveyard only.
     */
    | { readonly kind: "opponent-exiled-card" }
    /**
     * CR 701.13a — "the top card of your library", "the top three
     * cards of target player's library": the first cards of an ordered
     * library, a deterministic pick. Exiled only (the `exileTopOfLibrary` Op
     * is the move that names them); `owner` is the library's player.
     */
    | {
          readonly kind: "library-top";
          readonly count: AmountIR;
          readonly owner: PlayerRefIR;
      }
    /**
     * CR 701.38 — "each permanent with the most votes or tied for most
     * votes": the outcome of the `vote` frame of the sentence before, folded
     * onto it by sentence assembly. Exiled only — the one tail printed.
     */
    | { readonly kind: "vote-winners" };

/**
 * What happens to a same-controller pair (`chooseOneOfPair`).
 *
 * - `sacrifice-one` — CR 701.21a: the pair's controller picks one of the two
 *   and sacrifices it ("That player sacrifices one of them of their choice.");
 *   `returnOther` — "Their controller chooses and sacrifices one of them.
 *   Return the other to its owner's hand.": the unpicked one is bounced.
 * - `exile-one-counters-other` — CR 701.13a + CR 122.1: the spell's
 *   controller picks one to exile and puts `count` `counter` counters on the
 *   other ("Exile one of those creatures and put two +1/+1 counters on the
 *   other.").
 */
export type PairFateIR =
    | { readonly kind: "sacrifice-one"; readonly returnOther?: true }
    | {
          readonly kind: "exile-one-counters-other";
          readonly counter: string;
          readonly count: number;
      };

/** CR 202.1a + CR 118.12a — "sacrifice this permanent unless you pay its mana
 *  cost": the payment is the SOURCE's own printed mana cost, read as the
 *  ability resolves. One with no mana cost is unpayable (CR 118.6). */
export interface OwnManaCostPaymentIR {
    readonly kind: "own-mana-cost";
}

/**
 * CR 608.2c — one sentence reading a card just exiled: what happens when it was
 * a creature card, or (`creature: false`, "a noncreature card") when it was not.
 */
export interface ExiledCardGateIR {
    readonly creature: boolean;
    readonly effect: EffectSentenceIR;
}

export type FrameIR =
    | {
          readonly frame: "search";
          /** What the search may find (CR 701.23a), as the Op's filter. */
          readonly filter: EffectCardFilter;
          /** The quantity and description as printed, kept for the prompt. */
          readonly phrase: string;
          /** How many cards the quantity names ("a" = 1, "three" = 3,
           *  "up to N" = N; "any number of" = {@link ANY_NUMBER}; "X" / "up
           *  to X" = the X the source announced, CR 107.3, unless `xIs`
           *  defines it). */
          readonly count: number | "X";
          /** CR 107.3 — the amount a "where X is …" tail defines for a
           *  `count` of "X" ("up to X basic land cards, where X is your
           *  speed"). Absent = the X the source announced. */
          readonly xIs?: AmountIR;
          /** "up to N" / "any number of": the quantity itself is a range,
           *  so the find is never compelled, whatever the description. A
           *  printed count ("three cards") is exact, clamped by what the
           *  library holds (CR 609.3) when no quality is stated. */
          readonly upTo: boolean;
          /** CR 701.20a — the reveal of the find, when the line prints one. */
          readonly reveal?: PronounIR;
      }
    | {
          readonly frame: "moveZone";
          readonly object: MoveObjectIR;
          /**
           * The destination zone (CR 400.1). The verb "exile" names
           * `{ zone: "exile", owner: "any" }` (CR 406.1 — one shared zone).
           */
          readonly to: ZoneRefIR;
          /** CR 110.5b — "onto the battlefield tapped". */
          readonly tapped: boolean;
          /**
           * CR 508.4 — "… to the battlefield tapped and attacking": the
           * permanent enters attacking, its controller choosing what it
           * attacks as it enters. Never printed without `tapped`.
           */
          readonly attacking?: true;
          /** CR 110.2a — "onto the battlefield under your control". */
          readonly under?: "you";
          /**
           * CR 122.6 — "to the battlefield with a finality counter on it":
           * the one counter the permanent ENTERS with, so no "enters" watcher
           * sees it arrive bare. The kinds are the closed set the shared
           * entry-counter rider reads (`entryCounter.ts`).
           */
          readonly withCounter?: string;
          /**
           * CR 406.3 — "exile it face down": the exiled card can't be examined
           * except by the player the instruction let look at it.
           */
          readonly faceDown?: true;
          /**
           * CR 701.24a — "shuffle it into its owner's library" /
           * "its owner shuffles it into their library": the move into the
           * library, then that library is shuffled. `to` is the owner's
           * library with no end.
           */
          readonly shuffle?: true;
          /** The member as printed, the prompt a chooser reads. */
          readonly phrase: string;
      }
    | {
          readonly frame: "shuffle";
          /** Whose library: the controller's, or the target player's whose
           *  library the sentence before searched ("Then that player
           *  shuffles", folded by sentence assembly). */
          readonly player: "you" | "that-player";
      }
    | {
          /**
           * CR 701.65a — airbend announced battlefield permanents. The stack
           * form ("creature or spell"), the open-ended count and a named
           * object ("that creature") stay refused, each under its own gap.
           */
          readonly frame: "airbend";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 709.5f — "unlock a locked door of <announced permanent>": the
           * controller chooses a locked half of it to unlock. CR 709.5j's
           * "door" is a half of a Room permanent.
           */
          readonly frame: "unlockHalf";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 709.5f/5g — "lock or unlock a door of <announced permanent>":
           * the controller locks an unlocked half or unlocks a locked one.
           */
          readonly frame: "lockOrUnlockHalf";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 701.66a — "earthbend N": the keyword action, whose rule text
           * announces a target ("target land you control") the printed line
           * leaves to the reminder. Read whole and lowered by the factory a
           * hand-written definition may splice (`earthbendOps`).
           */
          readonly frame: "earthbend";
          readonly subject: SubjectIR;
          readonly count: AmountIR;
      }
    | {
          readonly frame: "sacrifice";
          /** CR 701.21a — who sacrifices: the controller for the imperative
           *  ("Sacrifice a creature"), the named player otherwise ("Target
           *  player sacrifices …"). The pool is always their own permanents. */
          readonly player: PlayerRefIR;
          readonly object: SacrificedObjectIR;
          /** CR 118.12a — "unless you <payment>": the controller may pay
           *  instead, and the sacrifice happens only when they do not. Read
           *  on the source (or the pronoun for it) only: the payer and the
           *  owner of the loss are the same player. */
          readonly unless?: UnlessPaymentIR | OwnManaCostPaymentIR;
      }
    | {
          /**
           * CR 701.13a — "<player> exiles <quantity> <descriptor> they
           * control" and "<player> exiles <quantity> cards from their
           * hand / graveyard": the named player chooses among their own
           * objects as the effect applies. Nothing but the player is a
           * target (CR 115.1). The controller's own imperative ("Exile a
           * card from your hand") is the `moveZone` frame's.
           */
          readonly frame: "playerExiles";
          readonly player: PlayerRefIR;
          readonly object: PlayerExiledObjectIR;
      }
    | {
          /**
           * CR 701.9a + CR 118.12a — "Discard two cards unless you discard a
           * creature card": the controller may discard one card of the
           * printed type; if they don't, they discard `count` cards of their
           * choice (issue #8589). The rider is the frame's whole reason to
           * exist: the bare "Discard a card" is the sentence table's.
           */
          readonly frame: "discard";
          readonly count: number;
          readonly unless: Extract<UnlessPaymentIR, { kind: "discard-card" }>;
      }
    | {
          /**
           * CR 707.10 + CR 707.10c — "copy this spell and may choose a new
           * target for that copy": the resolving spell copies itself under the
           * control of the player the gating sentence names. Built by the
           * "If the player does" Composition Rule, never read from a chain
           * member, so it has no `VERB_FRAMES` opener.
           */
          readonly frame: "copySpell";
      }
    | {
          /**
           * CR 705.1 — "Flip a coin. If you win the flip, <A>. If you lose
           * the flip, <B>.": the controller flips; an unprinted outcome does
           * nothing. Built by `foldCoinFlip` from the flip and its outcome
           * sentences (`coinFlipSeries.ts`), never read from a chain member.
           */
          readonly frame: "coinFlip";
          readonly win?: CoinFlipBranchIR;
          readonly loss?: CoinFlipBranchIR;
      }
    | {
          /**
           * CR 705.2 — "Flip a coin until you lose a flip. Put <counters> on
           * <subject> for each flip you won.": the counters are scaled by the
           * flips won. Built by `foldCoinFlip`, never read from a chain member.
           */
          readonly frame: "coinFlipUntilLoss";
          readonly counters: Extract<EffectSentenceIR, { kind: "counters" }>;
      }
    | {
          /**
           * "You and target spell's controller bid life. You start the
           * bidding with a bid of N. … If you win the bidding, counter that
           * spell.": a life bidding against the target spell's controller,
           * whose win counters that spell (the `bidLife` Op). Built by
           * `foldLifeBidding` (`lifeBidding.ts`), never read from a chain
           * member.
           */
          readonly frame: "bidLife";
          readonly spell: SubjectIR;
          readonly openingBid: number;
      }
    | {
          /**
           * CR 702.16j — "you gain protection from everything
           * until your next turn": the controller is protected from every
           * object for the Op's intrinsic span (cleared at the start of their
           * next turn). The controller only: the Op takes a player, and the
           * corpus prints no other recipient this frame has a fixture for.
           */
          readonly frame: "protectionFromEverything";
      }
    | {
          /**
           * CR 611.2a — "you gain <keyword> until end of turn": the controller
           * gains a targeting keyword for the rest of the turn.
           * - Shroud (CR 702.18a).
           * - Hexproof (CR 702.11c), or hexproof from a colour (CR 702.11d).
           * - "Hexproof from A and from B", read as the two abilities
           *   CR 702.11f says it is.
           * The controller only, and only until end of turn: "until your next
           * turn" is a longer effect the Op does not hold.
           */
          readonly frame: "playerKeyword";
          readonly keywords: readonly string[];
      }
    | {
          /**
           * CR 611.2c — "permanents you control gain <keyword> until end of
           * turn", the second half of the compound subject "You and permanents
           * you control gain …" (read beside a `playerKeyword` frame): the
           * permanents the controller controls as the effect begins gain each
           * keyword, and the set does not change afterwards. Hexproof
           * (CR 702.11c) or hexproof from a colour (CR 702.11d), one keyword
           * per ability (CR 702.11f).
           */
          readonly frame: "controlledPermanentsKeyword";
          readonly keywords: readonly KeywordIR[];
      }
    | {
          /**
           * CR 611.2c + CR 101.2 — "Spells you control can't be countered this
           * turn": a rules-modifying effect, so it covers every spell the
           * controller controls this turn, including one cast after it began.
           * The controller only, every spell, this turn only: "other spells"
           * and a spell class are different effects.
           */
          readonly frame: "spellCounterImmunity";
      }
    /** CR 701.20 — "[You may] reveal / look at the top card of your library."
     *  and the sentences that read that card (`topCardSentence.ts`). */
    | ({ readonly frame: "topCard" } & TopCardIR)
    | {
          /**
           * CR 608.2c — "<effect> and <effect>": two effects followed in the
           * order written, as one instruction. Unlike a full stop it is ONE
           * sentence, so an "If you do" behind an optional action gates both.
           */
          readonly frame: "inOrder";
          readonly effects: readonly EffectSentenceIR[];
      }
    | {
          /**
           * CR 608.2c — "<effect> if <condition>": the effect happens only if
           * the condition holds as the spell resolves. A trailing condition
           * GATES the sentence it ends, which the sentence table reads as
           * usual; the gate reads no verb of its own.
           */
          readonly frame: "gate";
          readonly condition: GateConditionIR;
          readonly effect: EffectSentenceIR;
          /**
           * CR 608.2c — "Otherwise, <effect>": what happens instead when the
           * condition does not hold. Folded by `assembleSentences` only
           * behind a chosen player's branch; absent = nothing happens.
           */
          readonly otherwise?: EffectSentenceIR;
          /**
           * CR 608.2c — "<base>. If <condition>, <effect> instead.":
           * `otherwise` is the sentence before, which `effect` replaces, and
           * the condition is read before either happens. `elided`: `effect`
           * is the base with another amount, on the same announcement ("…
           * deals 6 damage instead").
           */
          readonly replaces?: { readonly elided: boolean };
      }
    | {
          /**
           * CR 118.12a — "<effect> unless they <payment>[ or <payment>]": the
           * player the effect acts on may make one of the payments, offered in
           * printed order, and the effect happens if they make none. `text` is
           * the effect as printed, which the prompt quotes.
           */
          readonly frame: "unlessPlayerPays";
          readonly effect: EffectSentenceIR;
          readonly text: string;
          readonly payments: readonly PlayerPaymentIR[];
      }
    | {
          /**
           * CR 122.1 + CR 608.2h — "for each <kind> counter on it, <effect>":
           * the effect performed once per counter of the kind on `holder`,
           * which must be the ability's own source.
           */
          readonly frame: "forEachSourceCounter";
          readonly counter: string;
          readonly holder: SubjectIR;
          readonly effect: EffectSentenceIR;
      }
    | {
          /**
           * CR 608.2c + CR 608.2h — "Exile <target cards from a graveyard>."
           * and the sentences reading what it exiled: "If a creature card was
           * exiled this way, <effect>" / "If it was a creature card, <effect>"
           * (`each: false`, over one target) or "For each creature card exiled
           * this way, <effect>" (`each: true`, one gate). Folded by
           * `assembleSentences`; a reading sentence alone names no exiled card.
           */
          readonly frame: "exiledCreatureCards";
          readonly exile: EffectSentenceIR;
          readonly each: boolean;
          readonly gates: readonly ExiledCardGateIR[];
      }
    | {
          /**
           * CR 500.7 — "Take an extra turn after this one" / "Target player
           * takes an extra turn after this one": `player` is the one who
           * takes the turn. A count ("two extra turns") and a rider on the
           * extra turn ("At the beginning of that turn's end step, you lose
           * the game") are different instructions and are not read.
           */
          readonly frame: "extraTurn";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 724.1 — "You control target player during that player's next
           * turn": `player` is the one whose next turn the controller
           * decides. Only the announced-player subject with that exact span
           * is read; "gain control of", a limited duration (CR 724.2) and a
           * rider on the turn ("After that turn, …") are other instructions.
           */
          readonly frame: "controlNextTurn";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 500.8 — "After this phase, there is an additional combat
           * phase": one more combat phase (five steps, CR 506.1) behind the
           * combat phase in progress. A main-phase anchor ("After this main
           * phase …") and a count ("two additional combat phases") are other
           * instructions and are not read.
           */
          readonly frame: "extraCombat";
      }
    | {
          /**
           * CR 614.10 — "You skip your next turn": the controller skips
           * their next turn. Only the controller is read; "target player
           * skips their next turn" earns the wider subject when a card
           * prints it standalone. `count` is a printed cardinal of two or
           * more ("you skip your next two turns"); absent, one turn.
           */
          readonly frame: "skipNextTurn";
          readonly count?: number;
      }
    | {
          /**
           * CR 119.7 + CR 611.2a — "<player> can't gain life for the rest of
           * the game": a game-long lock on the named player (Stigma Lasher's
           * "that player", the damaged one). `duration: "turn"` is "<player>
           * can't gain life this turn" (CR 514.2, issue #11229 — Skullcrack's
           * "Players", Roiling Vortex's "Your opponents"); no other duration
           * is read.
           */
          readonly frame: "restrictLifeGain";
          readonly player: PlayerRefIR;
          readonly duration?: "turn";
      }
    | {
          /**
           * CR 701.71a — "Empower Jace N": the keyword action, whose rule
           * text is itself a composition (create the Jace planeswalker token
           * if you control none, choose one, put N loyalty counters on it).
           * The ONE frame that lowers to several Ops: the keyword names the
           * whole action, so it is read whole and lowered by the factory a
           * hand-written definition splices (`empowerJaceOps`).
           */
          readonly frame: "empowerJace";
          readonly count: AmountIR;
      }
    | {
          /**
           * CR 504.1 + CR 614.10 — "you skip your draw step this turn": the
           * controller's draw step of the turn in progress does not happen.
           * The one-shot sentence, not the static "Skip your draw step."
           * (every one of their draw steps — a different effect).
           */
          readonly frame: "skipDrawStepThisTurn";
      }
    | {
          /**
           * CR 305.2 + CR 514.2 — "you may play an additional land this
           * turn" / "you may play up to three additional lands this turn":
           * `count` more land plays for the controller until the turn ends.
           * "X additional lands", "on each of your turns" (the Exploration
           * static) and another player differ from the frame's whole spelling
           * and stay refused.
           */
          readonly frame: "grantExtraLandDrops";
          readonly count: number;
      }
    | {
          /**
           * CR 400.11b + CR 514.2 — "you may play a card you own from outside
           * the game this turn": one play of a card from the controller's
           * outside-the-game pool until the turn ends. Another player, a
           * count or a narrowed card type differ from the frame's whole
           * spelling and stay refused.
           */
          readonly frame: "grantOutsideGamePlays";
      }
    | {
          /**
           * CR 615.1a — "Prevent all combat damage that would be dealt this
           * turn": the game-wide combat shield (Fog), naming no recipient
           * and no source. Read by whole spelling; another duration, "all
           * damage" or a narrowed set ("… by attacking creatures") stay
           * refused.
           */
          readonly frame: "preventAllCombatDamage";
      }
    | {
          /**
           * CR 615.7 + CR 601.2d — "Prevent the next N damage that would be
           * dealt this turn to any number of targets, divided as you choose":
           * ONE announced group of any targets, the printed N split among them
           * at announcement (each at least 1), a shield on each. `amount` is
           * the printed digits; X and a narrowed group stay refused.
           */
          readonly frame: "preventNextDamageDivided";
          readonly amount: number;
      }
    | {
          /**
           * CR 601.3b + CR 611.2a — "until your next turn, you may cast
           * sorcery spells as though they had flash": the controller's
           * timing permission for one printed card type, for the Op's
           * intrinsic span (cleared at the start of their next turn). "This
           * turn", another class of spell or another player differs from the
           * frame's whole spelling and stays refused.
           */
          readonly frame: "grantCastTiming";
          readonly cardType: "Sorcery";
      }
    | {
          /**
           * CR 726.1 — "you become the monarch": the controller takes the
           * designation. Only the bare "you" subject is read; "target
           * opponent becomes the monarch" earns the wider subject when a
           * card prints it standalone.
           */
          readonly frame: "becomeMonarch";
      }
    | {
          /**
           * CR 701.54 — "the Ring tempts you": the controller gets The Ring
           * if they have none, chooses a Ring-bearer, and is tempted. Only
           * the bare sentence is read.
           */
          readonly frame: "ringTempts";
      }
    | {
          /**
           * CR 701.62a — "manifest dread": the controller looks at the top two
           * cards of their library, manifests one, and bins the other. Only
           * the bare keyword action is read; "manifest dread twice" / "X
           * times" (CR 701.40e — repeated manifests) and "manifest the top
           * card of your library" (CR 701.40) are other sentences.
           */
          readonly frame: "manifestDread";
      }
    | {
          /**
           * CR 701.58a — "cloak the top card of your library": the controller
           * puts their library's top card onto the battlefield face down as a
           * 2/2 with ward {2}. The cloaked permanent is the chain's referent,
           * which a following "attach this Equipment to it" names. Only the
           * controller's own library and one card are read: "cloak the top
           * card of that player's library", "cloak the top two cards" (CR
           * 701.58e — one at a time) and a cloak from hand or from a pile are
           * other sentences.
           */
          readonly frame: "cloak";
      }
    | {
          /**
           * CR 701.3a + CR 301.5 — "attach this Equipment to it": the source
           * Equipment moves onto the permanent an earlier frame of the chain
           * put onto the battlefield (the cloak's), or the creature the
           * first half of an "and" did (`andChain.ts`). Read only behind such
           * an instruction: a bare "it" with nothing entered names the site's object,
           * which this frame never guesses.
           */
          readonly frame: "attachToEntered";
      }
    | {
          /**
           * CR 701.34a — "proliferate": the controller chooses any number of
           * permanents and/or players with a counter and gives each one more
           * of each kind. Only the bare keyword action is read; "proliferate
           * twice" / "X times" and "proliferate, then choose … this way" are
           * other sentences.
           */
          readonly frame: "proliferate";
      }
    | {
          /**
           * CR 701.48a — "learn": the controller may discard a card to draw
           * one, else may reveal a Lesson card they own from outside the game
           * and put it into their hand. Only the bare keyword action is read;
           * "learn twice" and "if you would learn" are other sentences.
           */
          readonly frame: "learn";
      }
    | {
          /**
           * CR 701.61a — "forage": the controller exiles three cards from
           * their graveyard or sacrifices a Food. Only the bare keyword
           * action is read, and it lowers only inside "you may forage"
           * (`lowerOptionalForage`) — the one printed form.
           */
          readonly frame: "forage";
      }
    | {
          /**
           * CR 104.2b — "you win the game": the controller wins through an
           * ability. Only the bare "you" subject is read; the gate ("if …",
           * "Then if …") is the enclosing clause's condition, never part of
           * the frame.
           */
          readonly frame: "winGame";
      }
    | {
          /**
           * CR 104.3e — "you lose the game": an effect states that the
           * controller loses. Only the bare "you" subject is read; the gate
           * ("If you don't, …") is the enclosing Composition Rule's.
           */
          readonly frame: "loseGame";
      }
    | {
          /**
           * CR 118.12 — "pay {2}{B}": the "[Do something]" of "[Do
           * something]. If [a player] doesn't, [effect]", a cost paid as the
           * ability resolves. Mana pips only. Never a chain member alone: the
           * `If you don't` Composition Rule folds the consequence in as the
           * chain's `otherwise`, and `assembleSentences` refuses a payment
           * left without one.
           */
          readonly frame: "pay";
          readonly mana: ManaCost;
          /** The pips as printed, for the prompt. */
          readonly phrase: string;
      }
    | {
          /**
           * CR 701.37a — "Monstrosity N": if the permanent the ability is
           * printed on isn't monstrous, put N +1/+1 counters on it and it
           * becomes monstrous. A printed count only: "Monstrosity X" (CR
           * 701.37c) is another form, whose X the becomes-monstrous trigger
           * reads back.
           */
          readonly frame: "monstrosity";
          readonly count: number;
      }
    | {
          /**
           * CR 701.46a — "Adapt N": if the permanent the ability is printed
           * on has no +1/+1 counters on it, put N +1/+1 counters on it. A
           * printed count only.
           */
          readonly frame: "adapt";
          readonly count: number;
      }
    | {
          /**
           * CR 701.10e — "double the number of <kind> counters on <object>":
           * the object gets as many counters of that kind as it already has.
           * The object is one subject or a sweep ("each creature you
           * control"), each member by its own count; "each kind of counter"
           * is another form.
           */
          readonly frame: "doubleCounters";
          readonly counter: string;
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 701.10a-c — "double <object>'s power[ and toughness] until end
           * of turn" / "double the power[ and toughness] of <object> until
           * end of turn": the object gets +X/+0 (or +X/+Y), X its power as
           * the ability resolves. One printed duration, "until end of turn";
           * toughness alone, a leading duration, "X times" and "perpetually"
           * are other forms.
           */
          readonly frame: "doublePT";
          readonly toughness: boolean;
          readonly subject: SubjectIR;
          readonly duration: DurationIR;
      }
    | {
          /**
           * CR 701.10d — "double <player>'s life total": the player gains or
           * loses the life that makes the new total twice the current one.
           * Two printed players, "your" and "target player's"; "its
           * controller's" is another form.
           */
          readonly frame: "doubleLifeTotal";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 122.1 — "remove a <kind> counter from <this
           * permanent>": one counter of the named kind leaves the source. One
           * counter, one named kind, the source itself; a count, a target and
           * "from among" are other forms. Whether one was removed is what an
           * "If you do" behind it reads (CR 118.12).
           */
          readonly frame: "removeCounters";
          readonly counter: string;
          readonly subject: SubjectIR;
          /**
           * CR 122.1 — "remove ALL <kind> counters from <object>": every
           * counter of the kind, from the source or from each permanent of a
           * swept set ("all permanents", "permanents that player controls").
           * An announced target is another form.
           */
          readonly all?: true;
      }
    | {
          /**
           * CR 122.1 — "remove a counter from <permanent>", no kind printed:
           * one counter of a kind the controller picks on resolution leaves
           * the source or one announced target. "From a <permanent> you
           * control" (a permanent picked on resolution) and a count are other
           * forms.
           */
          readonly frame: "removeAnyCounter";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 701.25a — "Surveil N": the controller looks at the top N cards
           * of their library, puts any number into their graveyard and the
           * rest back on top in any order. A printed count only.
           */
          readonly frame: "surveil";
          readonly count: number;
          /**
           * CR 701.25a + CR 400.7j — "If you put a card with mana value less
           * than or equal to <amount> into your graveyard this way, put that
           * card into your hand.": the sentence after a surveil 1, folded on
           * by `assembleSentences`. The card it puts there returns when its
           * mana value is at most the amount.
           */
          readonly toHandAtMost?: AmountIR;
      }
    | {
          /**
           * CR 701.20a + CR 400.7 — "<player> reveals cards from the top of
           * their library until they reveal <stop>, then puts those cards
           * into their graveyard" (and the controller's own "Reveal … until
           * you reveal …, then put all cards revealed this way into your
           * hand"): the walk and ONE destination for every revealed card,
           * the card that ended it included. `count` is how many matching
           * cards end the walk ("four land cards").
           */
          readonly frame: "revealUntilToZone";
          readonly player: PlayerRefIR;
          readonly filter: EffectCardFilter;
          readonly count: number;
          readonly to: "graveyard" | "hand";
      }
    | {
          /**
           * CR 701.9a — "Discard your hand": the controller discards every
           * card in their hand, no choice made (the `discard` Op's whole-hand
           * shape, `cards` omitted).
           */
          readonly frame: "discardHand";
      }
    | {
          /**
           * CR 701.20a + CR 701.9a + CR 105.2 — "<player> reveals their hand
           * and discards all cards of each of the sacrificed <type>'s
           * colors": the whole hand is shown, then every card that is ANY of
           * the colours of the permanent the spell's own additional cost
           * sacrificed. The victim is gone, so its colours are last known
           * information (CR 608.2h); the lowering checks the cost really
           * sacrificed one `sacrificedType`.
           */
          readonly frame: "revealHandDiscardSacrificedColors";
          readonly player: PlayerRefIR;
          readonly sacrificedType: CardType;
      }
    | {
          /**
           * CR 107.1c — "Choose a number": the controller nominates any
           * number of zero or more as the spell resolves, for a later
           * sentence of the same ability to read back ("that number").
           */
          readonly frame: "chooseNumber";
      }
    | {
          /**
           * CR 701.20a + CR 701.9a + CR 202.3 — "<player> reveals their hand
           * and discards all nonland cards with mana value equal to the
           * number": the whole hand is shown, then every nonland card whose
           * mana value is the number an earlier "Choose a number" nominated.
           */
          readonly frame: "revealHandDiscardChosenManaValue";
          readonly player: PlayerRefIR;
      }
    | {
          /**
           * CR 608.2d + CR 400.3 — "Target creature's owner puts it on their
           * choice of the top or bottom of their library": the OWNER of the
           * one announced permanent picks, as the effect applies, which end
           * of their own library it goes to.
           */
          readonly frame: "ownerLibraryEndChoice";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 723.3a — "<this permanent> becomes prepared": the permanent the
           * ability is printed on gains the prepared designation. Self only —
           * no printed card prepares another permanent.
           */
          readonly frame: "becomePrepared";
      }
    | {
          /**
           * CR 701.26a + CR 701.26b + CR 608.2d — "You may tap or untap target
           * <permanent>": the direction is picked on resolution, over ONE
           * announced target. The "may" is the verb's own and needs no
           * `optional` wrapper: only an untapped permanent can be tapped and
           * only a tapped one untapped, so one direction always does nothing,
           * and that direction IS declining.
           */
          readonly frame: "tapOrUntap";
          readonly subject: SubjectIR;
      }
    | {
          /**
           * CR 205.1b + CR 613.1d — "<object> becomes a <Subtype> in addition
           * to its other types", "That creature is a <Subtype> …", "It's a
           * <Subtype> …": one creature type added to one object, keeping the
           * object's own (layer 4). No printed duration, so it never ends
           * (CR 611.2a) — a timed or type-line-rewriting form is another
           * clause and is not read. `whileCounter` (CR 611.2b): "It's an
           * Island in addition to its other types for as long as it has a
           * flood counter on it", a basic LAND type kept by a counter.
           */
          readonly frame: "addSubtype";
          readonly subject: SubjectIR;
          readonly subtype: string;
          readonly whileCounter?: string;
      }
    | {
          /**
           * CR 205.1b + CR 613.1d (issue #3725) — "<object> becomes an
           * artifact in addition to its other types[ <duration>]": one card
           * type added to one object, keeping its own (layer 4). No printed
           * duration lasts until the end of the game (CR 611.2a). Artifact
           * only: the corpus's other card-type adds are "perpetually"
           * (digital-only) forms, and "becomes a creature" owes P/T
           * (`animate`'s).
           */
          readonly frame: "addCardType";
          readonly subject: SubjectIR;
          readonly cardType: "Artifact";
          readonly duration?: DurationIR;
      }
    | {
          /**
           * CR 612.1 + CR 613.1c (issue #2763) — "Change the text of <object>
           * by replacing all instances of one color word with another[ or one
           * basic land type with another][ <duration>]": a text-changing
           * effect on ONE object. `kinds` are the word families the line
           * names, in printed order; no printed duration lasts until the end
           * of the game (CR 611.2a).
           */
          readonly frame: "changeText";
          readonly subject: SubjectIR;
          readonly kinds: readonly ("color-word" | "land-type")[];
          readonly duration?: DurationIR;
      }
    | {
          /**
           * CR 701.27a — "Transform <this permanent>": the permanent the
           * ability is printed on turns over to its other face. Self only —
           * a transform aimed at another object ("transform it", "transform
           * target …") is a subject no fixture evidences.
           */
          readonly frame: "transform";
      }
    | {
          /**
           * CR 701.26b — "untap <this permanent>" as a member of a chain
           * ("untap {self} and transform it"): the source untaps, and the
           * chain's later "it" names it. A lone "Untap {self}." is the
           * sentence table's `tap-untap` kind, never this frame.
           */
          readonly frame: "untapSelf";
      }
    | {
          /**
           * CR 701.50a — "{self} connives": the source's controller draws a
           * card, then discards a card, and puts a +1/+1 counter on the source
           * if a nonland card was discarded. Connive N (CR 701.50d) and
           * another permanent conniving are other forms.
           */
          readonly frame: "conniveSelf";
      }
    | {
          /**
           * CR 712.11a + CR 400.7 — "Exile <this permanent>, then return it to
           * the battlefield transformed under <controller>'s control": read
           * whole, because nothing may be interposed between the two legs and
           * what returns is a new object showing its back face. Self only: the
           * named source, or the pronoun the lowering checks is the source
           * (CR 608.2c). `control` is the printed wording, `owner` the
           * possessive agreeing with the returned pronoun; `delayed` is CR
           * 603.7a's "exile it at end of combat, then …".
           */
          readonly frame: "exileReturnTransformed";
          readonly subject: "self" | "pronoun";
          readonly control: "owner" | "you";
          readonly delayed?: "next-end-of-combat";
      }
    | {
          /**
           * CR 122.1 — "<player> gets N poison/experience counters" and
           * "you get {E}{E}" (CR 107.14: one energy counter per symbol): a
           * counter kind a PLAYER holds is added to that player.
           */
          readonly frame: "playerCounters";
          readonly player: PlayerRefIR;
          readonly counter: PlayerCounterKind;
          readonly count: number;
      }
    | {
          /**
           * CR 707.2 + CR 111.1 — "create a token that's a copy of <object>"
           * / "create N tokens that are copies of <object>": the controller
           * creates tokens whose copiable values are the named object's. The
           * object is the source ("this creature"), ONE announced target, or
           * the creature an earlier sentence put onto the battlefield ("that
           * creature").
           */
          readonly frame: "copyToken";
          readonly source: SubjectIR;
          /** CR 107.3 — absent: one token; `announced-x`: the spell's
           *  announced X. */
          readonly count?: { readonly kind: "announced-x" };
          /** CR 707.9b — "except it's N/N": the copy's base power and
           *  toughness override the copied values. */
          readonly except?: {
              readonly power: number;
              readonly toughness: number;
          };
      }
    | {
          /**
           * CR 608.2d + CR 707.2 + CR 111.1 — "Choose <a permanent> you
           * control. Create a token that's a copy of it.": the controller
           * picks ONE of their own permanents `filter` matches as the effect
           * applies (untargeted), then creates a token copying it. Folded
           * from the two sentences by `assembleSentences`; `prompt` is the
           * printed choose sentence.
           */
          readonly frame: "copyTokenOfChosen";
          readonly filter: EffectCardFilter;
          readonly prompt: string;
      }
    | {
          /**
           * CR 608.2d + CR 205.2a + CR 701.8a — "Choose artifact or
           * enchantment. Destroy all permanents of the chosen type.": the
           * controller picks one of the printed card `types` as the effect
           * applies, then every permanent of that type is destroyed. Folded
           * from the two sentences by `assembleSentences`; `prompt` is the
           * printed choose sentence.
           */
          readonly frame: "destroyAllOfChosenCardType";
          readonly types: readonly CardType[];
          readonly prompt: string;
      }
    | {
          /**
           * CR 707.2 + CR 611.2a — "<this permanent|target X> becomes a copy
           * of <target Y>[ until end of turn]": an EXISTING permanent takes
           * the copiable values of another. The recipient is the source or an
           * announced target; the copied object is an announced target, which
           * may print "another target" (CR 115.3). `duration` is absent for an
           * indefinite copy.
           */
          readonly frame: "becomeCopy";
          readonly recipient: SubjectIR;
          /** CR 607.2a — `linked-exile`: "a creature card exiled with this
           *  Equipment", a card of the source's own linked exile pile. */
          readonly source:
              | SubjectIR
              | { readonly kind: "linked-exile"; readonly types: CardType[] };
          readonly duration?: DurationIR;
          /** CR 611.2b — "for as long as this Equipment remains attached to
           *  it": the copy lasts while the source stays attached to the
           *  recipient, the creature the head says it became attached to. */
          readonly whileAttached?: true;
      }
    | {
          /**
           * CR 601.2 + CR 400.7 — "you may cast target <card> from your
           * graveyard this turn": an impulse window over ONE announced card in
           * the controller's graveyard. `exilesOnResolve` is the folded
           * "If that spell would be put into your graveyard, exile it
           * instead." sentence (CR 614.1).
           */
          readonly frame: "grantCastFromGraveyard";
          readonly card: SubjectIR;
          readonly exilesOnResolve?: true;
      }
    | {
          /**
           * CR 601.3 + CR 611.2c — "<type> cards in your graveyard gain "You
           * may cast this card from your graveyard" until end of turn": the
           * same permission on every matching card there as the effect
           * resolves, none of them announced.
           */
          readonly frame: "grantCastEachFromGraveyard";
          readonly cardType: CardType;
      }
    | {
          /**
           * CR 608.2g + CR 118.9 — "you may cast target <card> from your
           * graveyard without paying its mana cost": no window is printed, so
           * the cast happens during this resolution or never, its mana cost
           * waived. `exilesOnResolve` is the same folded "If that spell would
           * be put into your graveyard, exile it instead." (CR 614.1a).
           */
          readonly frame: "castDuringResolution";
          readonly card: SubjectIR;
          readonly exilesOnResolve?: true;
      }
    | {
          /**
           * CR 701.38a — "Starting with you, each player votes for <a
           * permanent descriptor>": each player, the controller first and
           * then in turn order, votes for one permanent the descriptor
           * matches. Not a target (CR 115.1): the candidates are a
           * battlefield sweep. The frame produces the vote's outcome and
           * nothing else; the sentence after it ("Exile each permanent with
           * the most votes or tied for most votes") acts on it, folded in by
           * sentence assembly. An OPTION vote ("votes for death or taxes",
           * CR 701.38b) names no permanent and is refused.
           */
          readonly frame: "vote";
          readonly candidates: PermanentSweepSelector;
          /** The candidate phrase as printed ("a nonland permanent you
           *  don't control"), for the voters' prompt. */
          readonly phrase: string;
      }
    | {
          /**
           * CR 701.21a + CR 608.2b + CR 400.7 (issue #7206) — "Choose target
           * <type> a player controls and target <type> card in that player's
           * graveyard. If both targets are still legal as this ability
           * resolves, that player simultaneously sacrifices the <type> and
           * returns the <type> card to the battlefield.": two announced
           * targets read as one all-or-nothing unit. `returned` carries
           * `zoneOwnerOfPriorPermanentController` — the card is chosen from the
           * graveyard of the CONTROLLER of the `sacrificed` permanent.
           */
          readonly frame: "sacrificeAndReturn";
          readonly sacrificed: SubjectIR;
          readonly returned: SubjectIR;
      }
    | {
          /**
           * CR 115.1 + CR 601.2c — targets announced by a sentence that does
           * nothing to them ("Choose target creature you control and target
           * creature you don't control."): the slots, in printed order, that
           * later sentences name by descriptor, or the one group they name
           * back ("Choose target creature." … "that creature"). No Op; built by
           * the sentence rule or folded by `assembleSentences` from a
           * `choose-target-pair` head, never read from a member, so it has no
           * `VERB_FRAMES` opener.
           */
          readonly frame: "announceTargets";
          readonly targets: readonly Extract<SubjectIR, { kind: "target" }>[];
      }
    | {
          /**
           * CR 603.7a + CR 700.4 + CR 603.7c — "When it dies this turn,
           * return that card to the battlefield under its owner's control
           * with a +1/+1 counter on it at the beginning of the next end
           * step.": a delayed trigger watching the ONE creature announced
           * before it; when that creature dies, it creates a second delayed
           * trigger returning the card it became in the graveyard at the
           * next end step, entering with the counter (CR 122.6). Folded by
           * `assembleSentences` behind a `choose-watched-creature` head,
           * never read from a member, so it has no `VERB_FRAMES` opener.
           */
          readonly frame: "returnWhenDiesAtNextEndStep";
      }
    | {
          /**
           * CR 603.7a + CR 603.7b — "Whenever that creature deals combat damage
           * this turn, you may exile it. If you do, return it to the
           * battlefield under its owner's control.": a delayed trigger watching
           * the ONE creature targeted before it, firing each time that object
           * deals combat damage until the turn ends. Folded by
           * `assembleSentences`, never read from a member, so it has no
           * `VERB_FRAMES` opener.
           */
          readonly frame: "blinkOnCombatDamageThisTurn";
      }
    | {
          /**
           * CR 601.2c + CR 608.2d — "Choose two target creatures controlled by
           * the same player." and the sentence naming the pair's fate: ONE
           * announced group of two creatures sharing a controller
           * (`TargetRequirement.sameController`), then the `choice` Op's pick
           * between the two as the spell resolves (`candidates`, the leftover
           * bound by `bindOther`). Folded by `assembleSentences` from the head
           * and its fate; either alone is refused.
           */
          readonly frame: "chooseOneOfPair";
          readonly fate: PairFateIR;
      }
    | {
          /**
           * CR 701.42a — the meld ability's one atomic instruction. The holder
           * is the Op's own source, so only the counterpart is read.
           */
          readonly frame: "meld";
          readonly partnerType: CardType;
          readonly partnerName: string;
      }
    | {
          /** CR 601.2f — a floating reduction for the rest of the turn. */
          readonly frame: "reduceSpellCostThisTurn";
          readonly amount: number;
          readonly filter: CompiledSpellFilter;
      }
    | {
          readonly frame: "bringFromOutsideGame";
          /** What the card may be (`OUTSIDE_GAME_FILTERS`), as the Op's filter. */
          readonly filter: EffectCardFilter;
          /** The description as printed, kept for the prompt. */
          readonly phrase: string;
      }
    | {
          /**
           * CR 613.1f (issue #2125) — "<object> loses <keyword>[ until
           * <duration>]" and the group's "<objects> lose <keyword>[ and
           * <keyword>] until …": the removal twin of the keyword grant. No
           * printed duration is INDEFINITE (CR 611.2a — "If no duration is
           * stated, it lasts until the end of the game"). Lowers to one
           * `loseAbility` Op per keyword.
           */
          readonly frame: "loseAbility";
          readonly subject: SubjectIR;
          /** The engine's keyword strings (each vocabulary row's `ability`),
           *  in printed order: one, or the group's pair. */
          readonly abilities: readonly string[];
          readonly duration?: DurationIR;
      }
    | {
          /**
           * CR 122.5 — "move all counters from <object> onto <object>": every
           * counter, of every kind, leaves the first and lands on the second.
           * CR 122.8 — "put its / those counters on <object>": `from` is
           * `"departed"`, the object whose departure fired the trigger, whose
           * counters are put on the second as last-known information. The
           * lowering SITE confirms a departure head names that object
           * (issue #11428).
           */
          readonly frame: "moveCounters";
          readonly from: SubjectIR | "departed";
          readonly onto: SubjectIR;
      }
    | {
          /**
           * CR 205.1a + CR 613.1d/f + CR 611.2a — the SOURCE's own lasting
           * change: "<this creature> becomes a <creature types>[ with base
           * power and toughness N/N][ and gains <quoted ability>[ and
           * <quoted ability>]]". The printed types REPLACE its creature types
           * (the line states them whole), the base P/T is set (layer 7b), and
           * each quoted ability is granted; no duration is printed, so every
           * change is indefinite (CR 611.2a).
           */
          readonly frame: "becomeSubtypes";
          readonly subtypes: readonly string[];
          readonly basePT?: {
              readonly power: number;
              readonly toughness: number;
          };
          readonly grants: readonly BecomeGrantIR[];
      }
    | {
          /**
           * CR 205.1a + CR 613.1d — the SOURCE's card types REPLACED by one
           * noncreature type: "<source> becomes an enchantment" (indefinite,
           * CR 611.2a), or "until your next turn, <source> becomes a land and
           * gains "<mana ability>"", whose `timed` half holds the duration
           * and the ability granted for as long.
           */
          readonly frame: "becomeCardType";
          readonly type: "Enchantment" | "Land";
          readonly timed?: TimedCardTypeIR;
      }
    | {
          /**
           * CR 613.1f + CR 611.2a — "<subject> loses all abilities until end
           * of turn", with the base power and toughness (layer 7b) and the
           * colour and creature type (layers 5 and 4) the same sentence may
           * set for the same duration (Humble, Turn to Frog).
           */
          readonly frame: "loseAllAbilities";
          readonly subject: SubjectIR;
          readonly basePT?: {
              readonly power: number;
              readonly toughness: number;
          };
          readonly subtype?: string;
          readonly colors?: readonly Color[];
      }
    | {
          /**
           * CR 613.4b + CR 611.2a — "<subject> has base power and toughness
           * N/N until end of turn", with the keywords gained (layer 6) or the
           * creature type added (layer 4, CR 205.1b) for the same duration.
           */
          readonly frame: "setBasePT";
          readonly subject: SubjectIR;
          readonly power: number;
          readonly toughness: number;
          readonly grants?: readonly KeywordIR[];
          readonly addedSubtype?: string;
      }
    | {
          /**
           * CR 113.1a + CR 613.1f + CR 611.2a — "<target creature> gains
           * "<ability>" until end of turn", with the colour (layer 5), the
           * pump (layer 7c) and the keywords (layer 6) the same sentence
           * gives for the same duration, in the order it prints them.
           */
          readonly frame: "grantQuotedAbility";
          readonly subject: SubjectIR;
          readonly color?: Color;
          readonly pump?: {
              readonly power: number;
              readonly toughness: number;
          };
          readonly grants?: readonly KeywordIR[];
          readonly quoted: {
              readonly text: string;
              readonly ability: QuotedAbilityIR;
          };
      }
    | {
          /** CR 112.2 — the announced spell whose control changes. */
          readonly frame: "gainControlOfSpell";
          readonly requirement: TargetRequirement;
      }
    | {
          /** CR 115.7d — new targets for the spell the line announced. */
          readonly frame: "chooseNewTargets";
      }
    | {
          /**
           * CR 707.10 — the announced spell, or triggered ability, is copied
           * under the resolving controller's control. `newTargets` is set only by folding the
           * "You may choose new targets for the copy." sentence after it
           * (`assembleSentences`, CR 707.10c), never read from the member.
           */
          readonly frame: "copyTargetSpell";
          readonly requirement: TargetRequirement;
          readonly newTargets?: true;
      }
    | {
          /**
           * CR 603.7b — "When you next cast an instant or sorcery spell this
           * turn, copy that spell": a one-shot delayed trigger over the cast.
           * `newTargets` is folded in from the "You may choose new targets
           * for the copy." sentence after it (CR 707.10c).
           */
          readonly frame: "copyNextCast";
          readonly newTargets?: true;
      }
    | {
          /**
           * CR 603.7a + CR 603.7b — "Until the end of your next turn, whenever
           * you cast a spell, {self} deals N damage to <target>": a delayed
           * triggered ability with a stated duration, created by the resolving
           * spell and announcing its own targets at each firing (CR 603.3d).
           * The body is the source's own fixed damage alone, and the sentence
           * is the last of its clause: anything after it would be part of the
           * delayed ability's text. Other bodies, spell filters ("a creature
           * spell") and durations ("this turn") are neighbours, refused. Built
           * by `readSentence` over the damage sentence it wraps, never read
           * from a chain member, so it has no `VERB_FRAMES` opener.
           */
          readonly frame: "untilNextTurnEndCastTrigger";
          readonly text: string;
          readonly effect: Extract<EffectSentenceIR, { kind: "deal-damage" }>;
      }
    /** CR 603.7a / 603.7b — a triggered ability created for the rest of the
     *  turn. */
    | ThisTurnTriggerIR
    | {
          /** CR 707.10c — new targets for the copy the sentence before made;
           *  folded into that `copyTargetSpell` frame, never lowered alone. */
          readonly frame: "chooseNewTargetsForCopy";
      }
    | {
          /**
           * CR 701.23a + CR 701.23b + CR 201.2a — "search <player>'s
           * graveyard, hand, and library for <any number of|all> cards with
           * that name and exile them": one search of each of the three zones
           * for the cards sharing ONE name, every find exiled. "any number
           * of" never compels a find; "all" compels it in the graveyard only
           * (a public zone) — in the hand and the library, hidden zones, the
           * stated name is a quality, so no find is compelled (CR 701.23b).
           * The member reads its own "and exile them": the pronoun names the
           * finds of all three zones, which no single-zone frame binds.
           */
          readonly frame: "searchZonesForName";
          /** Whose zones: an announced player, or "its owner" — the owner of
           *  the card an earlier frame of the chain exiled (CR 404.1, a card
           *  is in its owner's graveyard). */
          readonly player:
              | { readonly kind: "player"; readonly ref: PlayerRefIR }
              | { readonly kind: "its-owner" };
          /** "all" (true) or "any number of" (false). */
          readonly all: boolean;
          /**
           * Where "that name" comes from — the sentence assembly settles it:
           * `chosen-name`, the pick of a preceding "Choose a card name."
           * (CR 201.4); `exiled-card`, the card an earlier frame of the same
           * chain exiled (the chain's "a card from an opponent's graveyard").
           * The reader writes `exiled-card` behind "its owner", else
           * `chosen-name`; the assembly refuses the line when the antecedent
           * it names is missing.
           */
          readonly name: "chosen-name" | "exiled-card";
          /** CR 701.24a — "Then that player shuffles." / "That player
           *  shuffles, …", folded by sentence assembly. */
          readonly shuffle?: true;
          /** CR 121.1 — "… then draws a card for each card exiled from their
           *  hand this way": the searched player draws one card per card the
           *  HAND search exiled, folded with the shuffle. */
          readonly drawPerHandExile?: true;
          /** The member as printed, the prompt the searcher reads. */
          readonly phrase: string;
      };

/**
 * CR 701.21a — what a `sacrifice` frame gives up: ONE named permanent (the
 * source, or the pronoun for it — no choice to make), or the sacrificing
 * player's CHOICE of permanents matching a descriptor.
 */
export type SacrificedObjectIR =
    | { readonly kind: "named"; readonly subject: SubjectIR }
    | {
          readonly kind: "chosen";
          readonly count: SacrificeCountIR;
          readonly filter: EffectCardFilter;
          /** CR 608.2h — "with the greatest power among creatures they
           *  control": the pick narrows to the permanents tied for the
           *  extreme stat. */
          readonly superlative?: EffectChoiceSuperlative;
          /** The printed "a creature" / "two lands", kept for the prompt. */
          readonly phrase: string;
      };

/** What a named player exiles of their own (`playerExiles`): permanents, read
 *  as an edict's are, or a printed count of cards in one zone. */
export type PlayerExiledObjectIR =
    | Extract<SacrificedObjectIR, { kind: "chosen" }>
    | {
          readonly kind: "cards";
          readonly zone: "hand" | "graveyard";
          readonly count: number;
          /** Absent for the bare "card". */
          readonly filter?: EffectCardFilter;
          /** The printed "a card" / "two cards", kept for the prompt. */
          readonly phrase: string;
      };

/**
 * The quantity classes the sacrifice frame reads: a printed count ("a",
 * "two"), "X" (CR 107.3), "that many" (the amount the head carried — a
 * damage head's, Phyrexian Negator) and "any number of" — a range the
 * chooser sizes.
 */
export type SacrificeCountIR =
    | Extract<AmountIR, { kind: "fixed" | "x" | "event-amount" }>
    | { readonly kind: "any-number" };

/**
 * One sentence read as frames. Deliberately WITHOUT a `kind`: the frame layer
 * is not a row of the sentence table (`EffectSentenceIR`'s kinds), and the
 * shrink-only kind census (`scripts/lib/sentence-kinds.ts`, read off this
 * source at two trees) counts the table alone — `FrameChainIR` is its one
 * declared kindless member. `kind?: undefined` lets every
 * `switch (sentence.kind)` fall through to the frame lowering without
 * narrowing by hand at each consumer.
 */
export interface FrameChainIR {
    readonly kind?: undefined;
    readonly frames: readonly FrameIR[];
    /** Opened by a sentence-initial "Then" (the ". Then" connector). */
    readonly continuation?: true;
    /**
     * CR 601.2 + CR 305.1 — "You may play that card this turn.": the
     * sentence behind a ONE-card exile of a library's top, folded in by
     * `assembleSentences` because "that card" means nothing alone.
     */
    readonly play?: ImpulsePlayIR;
    /**
     * CR 608.2d — "Choose one of them.": the sentence between an exile of
     * SEVERAL cards of a library's top and the "you may play that card" that
     * reads the pick. Folded in by `assembleSentences`; a chain that carries
     * it with no `play` behind it chooses for nothing and is refused.
     */
    readonly chooseOneExiled?: true;
    /**
     * CR 603.7a + CR 603.7c — "At the beginning of the next end step, if any
     * of those cards remain exiled, …": the delayed trigger behind a `play`
     * of several cards this turn, folded in by `assembleSentences`
     * (`remainExiled.ts`).
     */
    readonly remainExiled?: RemainExiledIR;
    /**
     * CR 608.2g — "[If this spell was bargained, ]you may cast the exiled card
     * without paying its mana cost …" and "Put the exiled card into your hand
     * if it wasn't cast this way.": the sentences behind a chain that exiled
     * its find, folded in by `assembleSentences` (`exiledCardOffer.ts`).
     * `gate` is the spell-site cost condition opening the offer; `toHand` the
     * route of the card the offer did not cast.
     */
    readonly exiledOffer?: ExiledCardOfferIR & {
        readonly gate?: KickedRefIR;
        readonly toHand?: true;
    };
    /**
     * CR 118.12 — the "If you do, <effect>." sentence behind the chain, folded
     * in by `assembleSentences` (the `If you do` Composition Rule): the
     * effect runs only on the evidence the chain's sacrifice left.
     */
    readonly then?: EffectSentenceIR;
    /**
     * CR 118.12 — the "Otherwise, <effect>." sentence behind `then`: what
     * happens when the chain's action was not done.
     */
    readonly thenOtherwise?: EffectSentenceIR;
    /** CR 603.12 — the sentence text when `then` is a reflexive ability. */
    readonly reflexive?: string;
    /** CR 603.12 — the sentences after the reflexive one, run in its body. */
    readonly reflexiveFollowers?: readonly EffectSentenceIR[];
    /** CR 603.12 — set by "When you discard a card this way" in place of
     *  "When you do". */
    readonly reflexiveThisWay?: ReflexiveThisWayIR;
    /**
     * CR 118.12 — the "If you don't, <effect>." sentence behind a lone `pay`
     * frame, folded in by `assembleSentences` (the `If you don't`
     * Composition Rule): the effect runs only when the payment was declined.
     */
    readonly otherwise?: EffectSentenceIR;
    /**
     * CR 603.7a + CR 603.7d — "At the beginning of your next upkeep, <chain>":
     * the chain (with its `otherwise`) is not done now but is the body of a
     * delayed triggered ability the resolving effect creates, controlled by
     * that effect's controller and firing at that player's own next upkeep.
     * `text` is the delayed ability as printed, completed by the fold.
     */
    readonly delayed?: {
        readonly timing: "your-next-upkeep";
        readonly text: string;
    };
    /**
     * CR 608.2c + CR 608.2h + CR 701.23h — "For each <noun> <verb>ed this
     * way, its controller searches their library for <a card>. Those players
     * put those cards …, then shuffle.": the chain is performed once by EACH
     * player who controlled (last known) one of the objects the sentence
     * before acted on, its search for that card once per such object — one
     * search for all of them (CR 701.23h). Folded in by `assembleSentences`
     * from the two sentences of `actedOnControllers.ts`; the lowering reads
     * the acted-on object off the walk and refuses any other antecedent.
     */
    readonly perActedOnController?: {
        readonly noun: CardType;
        readonly verb: "exile";
    };
    /**
     * CR 701.23a — "<player> [may ]search[es] their library for …": the chain
     * is performed by `player`, not the controller; `optional` is the printed
     * "may" (CR 608.2d), which covers the whole chain, the shuffle included.
     */
    readonly searcher?: {
        readonly player: PlayerRefIR;
        readonly optional: boolean;
    };
}

export type FrameName = FrameIR["frame"];

/**
 * CR 601.2i + CR 202.2 — the conditions a trailing gate reads: "an opponent
 * has cast a blue or black spell this turn", at least one spell an opponent
 * cast this turn that was one of `colors` as it became cast.
 */
export type GateConditionIR =
    | {
          readonly kind: "opponent-cast-spell-this-turn";
          readonly colors: readonly Color[];
      }
    /**
     * CR 608.2c + CR 109.5 — "If you control a Rabbit, <effect>": at least
     * one permanent the controller controls matches, as the spell resolves.
     * Read by the shared `controlsRule`, so a descriptor one controls site
     * accepts is never refused here.
     */
    | {
          readonly kind: "you-control";
          readonly condition: ConditionIR;
          /** "<effect> unless you control …": the gate opens when the
           *  condition does NOT hold. */
          readonly unless?: true;
      }
    /** CR 608.2c + CR 404.1 — "<effect> unless there are N or more [<kind>]
     *  cards in your graveyard": fewer than `atLeast` of them as the ability
     *  resolves. */
    | ({
          readonly kind: "graveyard-below";
          readonly atLeast: number;
      } & GraveyardKindIR)
    /** CR 102.2 + CR 608.2h — "<effect> for each opponent who <state>", with
     *  the one opponent of a two-player game. */
    | {
          readonly kind: "opponent-who";
          readonly state: PlayerStateIR;
          /** "Each opponent who <state> <verb>": the clause narrows the
           *  sentence's subject, so only that opponent's own actions are
           *  gated. Absent on the trailing "<effect> for each opponent who". */
          readonly subject?: true;
      }
    /** CR 608.2c — "Each player who <state> <verb>": the instruction every
     *  player performs, each of them only when their own state holds as the
     *  ability resolves. */
    | { readonly kind: "player-who"; readonly state: PlayerStateIR }
    /** CR 101.3 + CR 609.3 — "For each opponent who can't, <effect>", "Each
     *  opponent who can't <verb>": the opponent could not carry out the
     *  instruction just before (nothing was there to discard or sacrifice),
     *  read from what that instruction picked. */
    | { readonly kind: "could-not" }
    /**
     * CR 608.2c — "If that creature is a Bird, Frog, Otter, or Rat, <effect>",
     * "If it's legendary, it also gains …": the ONE object the sentences
     * before put onto the battlefield (CR 400.7 — read as it exists after it
     * arrived) or announced as a target has the quality as the ability
     * resolves. Which of the two it is, the lowering says; "that creature" is
     * one announced as a creature, "that land" as a land, "it" and "that
     * permanent" any permanent.
     */
    | {
          readonly kind: "that-creature-is";
          readonly quality: CreatureQualityIR;
          readonly printed: ObjectWordIR;
      }
    /**
     * CR 608.2c + CR 608.2h — "If it was an artifact", "If that creature was a
     * Human", "If that permanent had mana value 3 or less": the ONE target the
     * sentence before destroyed, exiled or returned, as it last existed on the
     * battlefield.
     */
    | {
          readonly kind: "that-object-was";
          readonly quality: PastQualityIR;
          readonly printed: ObjectWordIR;
      }
    /**
     * CR 608.2c + CR 208.1 — "If that creature's power is 2 or less,
     * <effect>": the power, as the ability resolves, of the ONE
     * creature an earlier sentence announced. `orControls` — "… or if you
     * control another Lizard": either condition opens the gate.
     */
    | {
          readonly kind: "that-creature-power";
          readonly is: "at-most" | "at-least";
          readonly power: number;
          readonly orControls?: ConditionIR;
      }
    /** CR 208.1 — "if creatures you control have total power N or greater":
     *  the sum of their powers as the ability resolves. */
    | { readonly kind: "total-power"; readonly atLeast: number }
    /** CR 107.3 — "If X is N or more": the X a sentence before it defined. */
    | { readonly kind: "x-at-least"; readonly atLeast: number }
    /** CR 119.1 — "if you have 10 or less life". */
    | {
          readonly kind: "life-total";
          readonly is: "at-most" | "at-least";
          readonly amount: number;
      }
    /** CR 119.1 + CR 102.2 — whose life total is strictly the higher one. */
    | { readonly kind: "more-life"; readonly who: "you" | "opponent" }
    /** CR 402.1 — "if you have nine or more cards in hand". */
    | {
          readonly kind: "hand-size";
          readonly is: "at-most" | "at-least";
          readonly count: number;
      }
    /** CR 401.1 — "if your library has no cards in it". */
    | { readonly kind: "library-empty" }
    /** CR 404.1 — "if there are seven or more cards in your graveyard", "if
     *  there is an Elf card in your graveyard". */
    | ({
          readonly kind: "graveyard-at-least";
          readonly atLeast: number;
      } & GraveyardKindIR)
    /** CR 109.5 + CR 102.2 — "if an opponent controls more lands than you". */
    | {
          readonly kind: "opponent-controls-more";
          readonly filter: PermanentFilter;
      }
    /**
     * CR 122.1 — "if it has three or more quest counters on it", "if there are
     * no oil counters on this creature" (exactly 0): the counters of one kind
     * on the ability's source, as they are once the sentence before is done.
     * `behind`: the condition is printed after its instruction, so a pronoun
     * may name what that instruction brought in.
     */
    | {
          readonly kind: "object-counters";
          readonly holder: SubjectIR;
          readonly counter: string;
          readonly is: "at-least" | "exactly";
          readonly count: number;
          readonly behind?: true;
      }
    /** CR 208.1 — "if its power is exactly 20", "if it has power 10 or
     *  greater": the source's power, read as `object-counters` is. */
    | {
          readonly kind: "object-power";
          readonly holder: SubjectIR;
          readonly is: "at-least" | "at-most" | "exactly";
          readonly power: number;
          readonly behind?: true;
      }
    /**
     * CR 608.2c + CR 205.4a — "If that creature isn't legendary, <effect>":
     * the creature the sentence before put onto the battlefield lacks the
     * legendary supertype, read as it exists after it arrived (CR 400.7).
     */
    | { readonly kind: "that-creature-not-legendary" }
    /**
     * CR 608.2c + CR 110.2 — "If you control that creature, <effect>": the
     * ONE creature target an earlier sentence announced is on the battlefield
     * under the controller's control as the ability resolves. Read by the
     * lowering against that announcement only (CR 608.2h).
     */
    | { readonly kind: "you-control-that-creature" }
    /**
     * CR 608.2c + CR 608.2h + CR 208.1 — "If that creature had power 2 or
     * less, <effect>": the power of the ONE creature an earlier sentence
     * acted on, as it last existed before that sentence moved it (the past
     * tense is the last-known information, never a live read).
     */
    | {
          readonly kind: "that-creature-had-power";
          readonly atMost: number;
      }
    /**
     * CR 601.2a — "If this spell was cast from anywhere other than your hand,
     * <effect>": the resolving spell was cast, and not from its controller's
     * hand. A spell site only: "this spell" names nothing else.
     */
    | { readonly kind: "cast-not-from-hand" }
    /**
     * CR 601.2a — "If this spell was cast from a graveyard / your hand,
     * <effect>": the zone the resolving spell was cast from. A spell site
     * only, as above.
     */
    | { readonly kind: "cast-from"; readonly zone: "graveyard" | "hand" }
    /**
     * CR 400.7d + CR 608.2c — "Then if you cast it from your hand, <effect>":
     * the spell the permanent that just entered was. A trigger site whose head
     * is one permanent entering only: "it" names nothing else.
     */
    | { readonly kind: "entered-cast"; readonly test: CastProvenanceTest }
    /**
     * CR 119.1 + CR 103.4 — "if your life total is less than or equal to half
     * your starting life total, <effect>": the controller's life total as the
     * ability resolves, against half the starting life total the game began
     * with.
     */
    | { readonly kind: "life-at-most-half-starting" }
    /**
     * CR 608.2c + CR 205.3 — "If this creature is a Spirit, <effect>": the
     * ability's own source has the creature type as the ability resolves
     * (the gate of a level ladder, which an earlier activation's type change
     * opens).
     */
    | { readonly kind: "self-is"; readonly subtype: string }
    /**
     * CR 608.2c + CR 608.2h — "<effect> unless this creature entered this
     * turn": the ability's own source has NOT entered the battlefield this
     * turn as the ability resolves, read off its last known information once
     * it has left.
     */
    | { readonly kind: "self-not-entered-this-turn" }
    /**
     * CR 119.3 + CR 608.2c — "If they lost life this turn, <effect>": the
     * named player's per-turn life-loss tally is above zero as the ability
     * resolves (losing 0 life never enters it). `player` is the player a
     * "Choose target opponent." sentence announced.
     */
    | {
          readonly kind: "player-lost-life-this-turn";
          readonly player: PlayerRefIR;
      }
    /**
     * CR 608.2b + CR 608.2c — "if this is the second time this ability has
     * resolved this turn": how many times the resolving triggered ability
     * has resolved this turn, this resolution included, is exactly `count`.
     * A trigger site only: the engine tallies triggered abilities alone.
     */
    | { readonly kind: "ability-resolution-count"; readonly count: number }
    /** CR 702.33d kicker, CR 701.59c collect evidence, CR 702.166b bargain —
     *  "if this spell was kicked", "if evidence was collected": one of the
     *  card's optional costs was paid. */
    | { readonly kind: "cost-paid"; readonly cost: KickedRefIR }
    /**
     * CR 118.8 + CR 608.2h — "if the discarded card wasn't a land card", "if
     * the sacrificed creature was a Giant": the ONE card or creature given up
     * to pay a cost of the resolving spell or ability, as it last existed.
     * Which site has one is the lowering's to say.
     */
    | {
          readonly kind: "cost-victim-was";
          readonly victim: "discarded card" | "sacrificed creature";
          readonly quality: CostVictimQualityIR;
          readonly negated?: true;
      }
    /** CR 702.131c — "if you have the city's blessing". */
    | { readonly kind: "city-blessing" }
    /** CR 102.1 + CR 102.2 — "if it's your turn"; "not" is the opponent's. */
    | { readonly kind: "active-player"; readonly who: "you" | "opponent" }
    /** "If you had a land enter the battlefield under your control
     *  this turn". */
    | { readonly kind: "land-entered-this-turn" }
    /** CR 608.2c — "if you control a Plains and an Island", "if there is an
     *  instant card and a sorcery card in your graveyard": each asked on its
     *  own, so one object may answer more than one. */
    | {
          readonly kind: "all-of";
          readonly conditions: readonly GateConditionIR[];
      };

/** CR 118.12a — a payment another player may make, and its printed words
 *  ("sacrifice a nonland permanent"), which the prompt names. */
export interface PlayerPaymentIR {
    readonly printed: string;
    readonly payment: UnlessPaymentIR;
}

/** What a player of a group is counted for (CR 608.2h — read as the ability
 *  resolves): the size of their hand, a comparison with the controller's hand
 *  or creatures, life lost this turn (CR 119.3), a permanent they control
 *  (CR 110.2 — "controls a <descriptor>", or one bearing the card's own name,
 *  CR 201.2), or the poison counters they have (CR 122.1f). */
export type PlayerStateIR =
    | { readonly kind: "hand-at-most"; readonly count: number }
    | { readonly kind: "more-cards-in-hand" }
    | { readonly kind: "fewer-creatures" }
    | { readonly kind: "lost-life" }
    | { readonly kind: "controls"; readonly condition: ConditionIR }
    | { readonly kind: "controls-named-self" }
    | { readonly kind: "poison-at-least"; readonly count: number };

/** Every keyword spelling the vocabulary reads, longest first so "first
 *  strike" wins over a shorter prefix, as one regex alternation. */
const KEYWORD_ALTERNATION = [...keywordVocabulary().keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");

/**
 * The plural subjects only the life-gain lock reads ("Players can't gain
 * life this turn", "Your opponents can't …"; CR 102.2 — in a two-player game
 * the opponent is the other player): a sweep of the player set, outside the
 * shared `PLAYER_PHRASES` so no other frame starts reading a plural subject
 * unannounced.
 */
const LIFE_GAIN_LOCK_SWEEPS: ReadonlyMap<string, PlayerRefIR> = new Map<
    string,
    PlayerRefIR
>([
    ["players", { kind: "each-player" }],
    ["your opponents", { kind: "each-opponent" }],
]);

/** CR 305.2 — the one-shot land-play sentence: one more, or "up to" one of
 *  the two counts the corpus prints (Journey of Discovery, Summer Bloom). */
const EXTRA_LAND_DROPS_THIS_TURN =
    /^you may play (?:an additional land|up to (two|three) additional lands) this turn$/i;

/**
 * The frames, each with the words that OPEN it — the one table the chain
 * reader dispatches on and `oracle:report --families` classifies by. A member
 * matching none is not a frame; a member matching one and failing inside is
 * that frame's gap.
 */
/** CR 701.20a — what ends a reveal-until walk, the card noun as printed
 *  singular ("a land card"); a plural stop ("four land cards") is read
 *  against the same row. */
export const REVEAL_UNTIL_FILTERS: ReadonlyMap<string, EffectCardFilter> =
    new Map<string, EffectCardFilter>([
        ["a basic land card", { type: "Land", supertype: "Basic" }],
        ["a land card", { type: "Land" }],
        ["a creature card", { type: "Creature" }],
        ["a white card", { color: "W" }],
        ["a nonland card", { excludeType: "Land" }],
    ]);
/** CR 701.20a + CR 400.7 — the `revealUntilToZone` frame, a named player's
 *  walk: subject, stop, destination. */
const REVEAL_UNTIL_TO_ZONE_PLAYER =
    /^(.+?) reveals cards from the top of their library until they reveal (.+), then puts (?:those cards|all cards revealed this way) into their (graveyard|hand)$/;
/** The same walk, the controller's own ("you"). */
const REVEAL_UNTIL_TO_ZONE_YOU =
    /^reveal cards from the top of your library until you reveal (.+), then put (?:those cards|all cards revealed this way) into your (graveyard|hand)$/;
/** A plural stop: "four land cards". */
const REVEAL_UNTIL_PLURAL_STOP = /^(\S+) (.+) cards$/;

export const VERB_FRAMES: readonly {
    readonly name: FrameName;
    readonly opens: RegExp;
}[] = [
    { name: "search", opens: /^search your library for /i },
    {
        name: "searchZonesForName",
        opens: /^search .+?(?:'|’)s graveyard, hand, and library for /i,
    },
    // Before `moveZone`, whose opener also reads "exile": a member this opens
    // and the reader refuses never falls back to a plain exile or flicker.
    {
        name: "exileReturnTransformed",
        opens: /^exile .+, then return \S+ to the battlefield transformed\b/i,
    },
    {
        name: "moveZone",
        // CR 701.24a — the shuffle spellings of a move into the owner's
        // library open it too, on "it" only: "Shuffle {self} into …" is the
        // resolving spell's own sentence (CR 608.2n,
        // `shuffle-self-into-library`), and a graveyard or an announced
        // target shuffled in is another sentence's.
        opens: /^(?:(?:put|exile|return) |shuffle it into its owner's library$|its owner shuffles it into their library$)/i,
    },
    {
        name: "shuffle",
        opens: /^(?:shuffle(?:$| and put )|(?:that|the) player shuffles\b)/i,
    },
    {
        name: "sacrifice",
        // The imperative, or a player reference the shared sub-grammar
        // reads followed by the finite verb. The phrases are plain words,
        // nothing to escape.
        opens: new RegExp(
            `^(?:sacrifice|(?:${PLAYER_PHRASES.join("|")}) sacrifices?) `,
            "i"
        ),
    },
    {
        name: "playerExiles",
        // Whole forms only: "exiles the top card", "exiles all cards from
        // their graveyard" and a random card are other sentences.
        opens: new RegExp(
            `^(?:${PLAYER_PHRASES.join("|")}) exiles (?!the |all |cards )(?!.* at random ).+ (?:(?:they|that player) controls?|from their (?:hand|graveyard))$`,
            "i"
        ),
    },
    {
        name: "discard",
        // The controller's own discard with the CR 118.12a rider — the only
        // discard this layer reads; the bare imperative stays the table's.
        opens: /^discard .+ unless you discard /i,
    },
    {
        name: "protectionFromEverything",
        opens: /^you gain protection from everything\b/i,
    },
    {
        name: "playerKeyword",
        opens: /^you (?:and permanents you control )?gain (?:hexproof|shroud)\b/i,
    },
    {
        name: "spellCounterImmunity",
        opens: /^spells you control can't be countered this turn\b/i,
    },
    {
        name: "extraTurn",
        opens: /^(?:take|(?:you take|target player takes)) an extra turn\b/i,
    },
    {
        name: "controlNextTurn",
        opens: /^you control target (?:player|opponent) during\b/i,
    },
    {
        name: "extraCombat",
        // Whole spellings only: a bare "there is an additional …" must not
        // open a member, or the comma split would cut the sentence in two.
        opens: /^(?:after this phase, there is an additional combat phase)\b/i,
    },
    // Turns only: "your next untap step" is another skip, never opened here.
    { name: "skipNextTurn", opens: /^you skip your next (?:\w+ )?turns?$/i },
    {
        name: "restrictLifeGain",
        // A player reference the shared sub-grammar reads, then the lock.
        opens: new RegExp(
            `^(?:${[...PLAYER_PHRASES, ...LIFE_GAIN_LOCK_SWEEPS.keys()].join("|")}) can't gain life\\b`,
            "i"
        ),
    },
    { name: "empowerJace", opens: /^empower jace\b/i },
    { name: "becomeMonarch", opens: /^you become the monarch\b/i },
    { name: "ringTempts", opens: /^the ring tempts you\b/i },
    { name: "manifestDread", opens: /^manifest dread\b/i },
    { name: "cloak", opens: /^cloak\b/i },
    // The whole member only: "attach this Equipment to target creature" is
    // the sentence table's attach, never this frame's.
    { name: "attachToEntered", opens: /^attach this equipment to it$/i },
    { name: "proliferate", opens: /^proliferate\b/i },
    { name: "learn", opens: /^learn\b/i },
    { name: "forage", opens: /^forage\b/i },
    { name: "winGame", opens: /^you win the game\b/i },
    { name: "loseGame", opens: /^you lose the game\b/i },
    { name: "pay", opens: /^pay \{/i },
    { name: "monstrosity", opens: /^monstrosity \S+$/i },
    { name: "adapt", opens: /^adapt \S+$/i },
    {
        name: "doubleCounters",
        opens: /^double the number of \S+ counters on /i,
    },
    {
        name: "doublePT",
        opens: /^double (?:the power |.+'s power\b|its power\b)/i,
    },
    { name: "doubleLifeTotal", opens: /^double .+ life total$/i },
    { name: "removeCounters", opens: /^remove \S+ \S+ counters? from /i },
    { name: "removeAnyCounter", opens: /^remove a counter from /i },
    {
        name: "revealUntilToZone",
        // The whole sentence: its ", then" is the walk's own destination,
        // never a join of two members.
        opens: /^(?:reveal|.+? reveals) cards from the top of (?:your|their) library until .+, then puts? (?:those cards|all cards revealed this way) into /i,
    },
    { name: "surveil", opens: /^surveil \S+$/i },
    { name: "discardHand", opens: /^discard your hand$/i },
    {
        name: "revealHandDiscardSacrificedColors",
        opens: /^.+ reveals their hand and discards all cards of each of the sacrificed \S+'s colors$/i,
    },
    {
        name: "revealHandDiscardChosenManaValue",
        opens: /^.+ reveals their hand and discards all nonland cards with mana value equal to the number$/i,
    },
    {
        name: "ownerLibraryEndChoice",
        opens: /^target .+'s owner puts it on their choice of the top or bottom of their library$/i,
    },
    { name: "becomePrepared", opens: /^\S+(?: \S+)? becomes prepared$/i },
    { name: "transform", opens: /^transform \S/i },
    { name: "untapSelf", opens: /^untap \{self\}$/i },
    { name: "conniveSelf", opens: /^\{self\} connives$/i },
    { name: "tapOrUntap", opens: /^you may tap or untap /i },
    { name: "airbend", opens: /^airbend \S/i },
    { name: "unlockHalf", opens: /^unlock a locked door of \S/i },
    { name: "lockOrUnlockHalf", opens: /^lock or unlock a door of \S/i },
    { name: "earthbend", opens: /^earthbend \S/i },
    {
        name: "changeText",
        opens: /^change the text of .+? by replacing all instances of /i,
    },
    // Listed BEFORE `addSubtype`, whose opener also matches the timeless
    // "becomes an artifact in addition to its other types" (`frameOf` takes
    // the first opener that matches).
    {
        name: "addCardType",
        opens: /^.+? becomes an artifact in addition to its other types(?: until .+)?$/i,
    },
    {
        name: "addSubtype",
        opens: /^(?:.+? (?:becomes|is)|it's) an? \S+ in addition to its other types(?: for as long as it has an? \S+ counter on it)?$/i,
    },
    {
        name: "playerCounters",
        // The finite verb behind a player reference, then a counter: the
        // energy symbols or a count word and a counter noun.
        opens: new RegExp(
            `^(?:${PLAYER_PHRASES.join("|")}) gets? (?:\\{e\\}|\\S+ \\S+ counters?\\b)`,
            "i"
        ),
    },
    {
        name: "skipDrawStepThisTurn",
        opens: /^you skip your draw step this turn$/i,
    },
    {
        name: "grantExtraLandDrops",
        opens: EXTRA_LAND_DROPS_THIS_TURN,
    },
    {
        name: "grantOutsideGamePlays",
        opens: /^you may play a card you own from outside the game this turn$/i,
    },
    {
        name: "preventAllCombatDamage",
        opens: /^prevent all combat damage that would be dealt this turn$/i,
    },
    {
        name: "preventNextDamageDivided",
        opens: /^prevent the next \d+ damage that would be dealt this turn to any number of targets, divided as you choose$/i,
    },
    {
        name: "grantCastTiming",
        opens: /^until your next turn, you may cast sorcery spells as though they had flash$/i,
    },
    {
        name: "copyToken",
        opens: /^[cC]reate (?:a token that's a copy|X tokens that are copies) of /,
    },
    {
        name: "becomeCopy",
        opens: /^(?:(?:this|target|another target) .+?|for as long as this equipment remains attached to it, that creature) becomes a copy of /i,
    },
    {
        name: "grantCastFromGraveyard",
        opens: /^you may cast target /i,
    },
    {
        name: "grantCastEachFromGraveyard",
        opens: /^\w+ cards in your graveyard gain "you may cast this card from your graveyard"/i,
    },
    {
        name: "sacrificeAndReturn",
        opens: /^choose target \S+ a player controls and target \S+ card in that player's graveyard$/i,
    },
    {
        name: "chooseOneOfPair",
        opens: /^choose two target creatures controlled by the same player$/i,
    },
    {
        name: "meld",
        opens: /^if you both own and control .+ named .+, exile them, then meld them into /i,
    },
    {
        name: "reduceSpellCostThisTurn",
        opens: /^.+ spells you cast this turn cost \{\d+\} less to cast$/i,
    },
    {
        name: "bringFromOutsideGame",
        opens: /^you may reveal an? [^,]+? card you own from outside the game /i,
    },
    {
        name: "vote",
        // The comma is the specified player's, not a member join: the piece
        // behind it opens no member, so `splitMembers` rejoins the two.
        opens: /^starting with you, each player votes for /i,
    },
    {
        name: "loseAbility",
        // The verb, then a Mechanics Registry keyword (or two joined by
        // "and") and the end of the member or its duration: "loses 2 life"
        // and "loses all abilities" never open it, so their gap keys stay
        // the table's.
        opens: new RegExp(
            `^.+? loses? (?:${KEYWORD_ALTERNATION})(?: and (?:${KEYWORD_ALTERNATION}))?(?: until .+)?$`,
            "i"
        ),
    },
    {
        name: "moveCounters",
        opens: /^(?:put (?:its|those) counters on |move all counters from .+? onto )/i,
    },
    {
        // The source, then a capitalised type: "{self} becomes a 3/3 Elk
        // creature" (the `become-creature` kind) opens on a digit and stays
        // the table's.
        name: "becomeSubtypes",
        opens: /^(?:\{self\}|[Tt]his creature) becomes an? [A-Z]/,
    },
    { name: "becomeCardType", opens: BECOMES_CARD_TYPE },
    { name: "loseAllAbilities", opens: LOSES_ALL_ABILITIES },
    { name: "setBasePT", opens: SETS_BASE_PT },
    { name: "grantQuotedAbility", opens: GAINS_QUOTED_ABILITY },
    {
        name: "gainControlOfSpell",
        opens: /^gain control of target (?:noncreature )?spell$/i,
    },
    {
        name: "chooseNewTargets",
        opens: /^you may choose new targets for it$/i,
    },
    {
        name: "copyTargetSpell",
        opens: /^copy target (?:instant or sorcery spell|triggered ability) you control$/i,
    },
    {
        name: "copyNextCast",
        opens: /^when you next cast an instant or sorcery spell this turn, copy that spell$/i,
    },
    {
        name: "chooseNewTargetsForCopy",
        opens: /^you may choose new targets for the copy$/i,
    },
];

function opensFrame(name: FrameName, member: string): boolean {
    return VERB_FRAMES.some(
        (frame) => frame.name === name && frame.opens.test(member)
    );
}

/** A chain piece that opens a member: a frame, its "then", a reveal, a shuffle. */
function opensMember(piece: string): boolean {
    return (
        frameOf(piece) !== null ||
        /^(?:then |reveal |shuffle|that player shuffles)/i.test(piece)
    );
}

/** The frame a span (a member, or a gap's unconsumed span) opens, if any. */
export function frameOf(span: string): FrameName | null {
    const member = span.replace(/^then /i, "");
    for (const frame of VERB_FRAMES)
        if (frame.opens.test(member)) return frame.name;
    return null;
}

/**
 * CR 712.11a — the printed shape of the `exileReturnTransformed` frame: the
 * exiled phrase, the delay, the returned pronoun, the control wording.
 */
const EXILE_RETURN_TRANSFORMED =
    /^exile (.+?)( at end of combat)?, then return (it|him|her) to the battlefield transformed under (its owner's|his owner's|her owner's|your) control$/;
/** The possessive each returned pronoun agrees with, as the corpus prints it. */
const OWNER_POSSESSIVE: Readonly<Record<string, string>> = {
    it: "its owner's",
    him: "his owner's",
    her: "her owner's",
};

/** CR 701.23a — the quantity classes the search frame reads. */
const SEARCH_ONE = /^(an?) (.+)$/;
const SEARCH_UP_TO = /^up to (\S+) (.+)$/;
const SEARCH_ANY_NUMBER = /^any number of (.+)$/;
const SEARCH_X = /^X (.+)$/;
const SEARCH_COUNT = /^(\S+) (.+)$/;
/**
 * "any number of": the engine's open-count idiom — the `choice` Op clamps a
 * range's `max` to the cards available, so the largest safe integer is "every
 * matching card" (Skyship Weatherlight's hand-written definition is the
 * reference). Lowered as `{ min: 0, max: ANY_NUMBER }`.
 */
export const ANY_NUMBER = Number.MAX_SAFE_INTEGER;
/**
 * CR 201.2 — "<descriptor> named <Name>": the name is the English name, taken
 * whole (lazy left side, so the first " named " splits). The filter carries
 * ONE name, so a name list is two finds and is refused: "named A or B",
 * "named A and/or a card named B", "named A and a card named B" — any "and",
 * "or", "and/or" or a second "named" inside the name. A name that holds the
 * card's own marker beside other words is no printed form either.
 */
const NAMED = /^(.+?) named (.+)$/;
const NAME_LIST = /\b(and|or|and\/or|named)\b/i;
const PROTECTION_FROM_EVERYTHING =
    "you gain protection from everything until your next turn";
/** CR 611.2a — the player-keyword frame's whole spelling: one keyword, or
 *  "hexproof from A and from B" (CR 702.11f), until end of turn. */
const PLAYER_KEYWORD =
    /^you gain (shroud|hexproof|hexproof from (white|blue|black|red|green)(?: and from (white|blue|black|red|green))?) until end of turn$/;
/** CR 611.2c — the compound subject "You and permanents you control gain
 *  <keyword> until end of turn": hexproof, or "hexproof from A[ and from
 *  B]" (CR 702.11f), the only keywords the corpus prints there. */
const PLAYER_AND_PERMANENTS_KEYWORD =
    /^you and permanents you control gain (hexproof|hexproof from (?:white|blue|black|red|green)(?: and from (?:white|blue|black|red|green))?) until end of turn$/;
/** CR 611.2c — the frame's whole spelling: every spell, the controller's,
 *  this turn. */
const SPELL_COUNTER_IMMUNITY =
    "spells you control can't be countered this turn";
/** CR 707.2 + CR 707.9b — the copy-token clause, whole: one token or the
 *  spell's X, the copied object, and the one "except" form read ("it's
 *  N/N"). A printed number ("two tokens that are copies") has no fixture and
 *  opens no frame. */
const COPY_TOKEN =
    /^create (?:a token that's a copy|(X) tokens that are copies) of (.+?)(?:, except it's (\d+)\/(\d+))?$/;
/** CR 707.2 — "<recipient> becomes a copy of <source>[ <duration>]". */
const BECOME_COPY =
    /^(.+?) becomes a copy of (.+?)(?: (until end of turn|until your next turn))?$/;
/** CR 611.2b + CR 607.2a — an Equipment's attach trigger body: the copy lasts
 *  while it stays attached, and copies a card of its linked exile pile. */
const BECOME_COPY_WHILE_ATTACHED =
    /^for as long as this equipment remains attached to it, that creature becomes a copy of a creature card exiled with this equipment$/i;
const CAST_FROM_GRAVEYARD_THIS_TURN =
    /^you may cast target (.+?) from your graveyard this turn$/;
/** CR 608.2g + CR 118.9 — the windowless grant, its mana cost waived. */
const CAST_FROM_GRAVEYARD_FREE =
    /^you may cast target (.+?) from your graveyard without paying its mana cost$/;
/** CR 601.3 — the mass grant, whole: "cast", never "play" (CR 305.1), and only
 *  the end-of-turn window. */
const CAST_EACH_FROM_GRAVEYARD_THIS_TURN =
    /^(\w+) cards in your graveyard gain "you may cast this card from your graveyard" until end of turn$/i;
/** CR 701.66a — "earthbend N", a printed count, or "earthbend X, where X is
 *  <quantity>" (CR 107.3). */
const EARTHBEND = /^earthbend (\S+?)(?:, where X is (.+))?$/i;
/** CR 701.66a — the target the keyword action's own rule text announces. */
const EARTHBENT_LAND = "target land you control";
/**
 * CR 701.71a — "empower Jace N", a printed count, or "empower Jace X, where X
 * is <quantity>" (CR 107.3): the tail defining X is the shared one.
 */
const EMPOWER_JACE = /^empower jace (\S+?)(?:, where X is (.+))?$/i;
/** CR 726.1 — the whole sentence, nothing trailing. */
const BECOME_MONARCH = "you become the monarch";
const RING_TEMPTS = "the Ring tempts you";
/** CR 104.2b — the whole sentence, nothing trailing. */
const WIN_GAME = "you win the game";
/** CR 104.3e — the whole sentence, nothing trailing. */
const LOSE_GAME = "you lose the game";
/** CR 118.12 — "pay" then mana pips only, whole. */
const PAY_MANA = /^pay ((?:\{[^{}]+\})+)$/;
/** CR 701.62a — the bare keyword action, nothing trailing. */
const MANIFEST_DREAD = "manifest dread";
/** CR 701.58a — the controller's own top card, one card, nothing trailing. */
const CLOAK_TOP = "cloak the top card of your library";
/** CR 701.61a — the bare keyword action, nothing trailing. */
const FORAGE = "forage";
/** CR 701.34a — the bare keyword action, nothing trailing. */
const PROLIFERATE = "proliferate";
/** CR 701.48a — the bare keyword action, nothing trailing. */
const LEARN = "learn";
/** CR 701.37a — the keyword action and its count, nothing trailing. */
const MONSTROSITY = /^monstrosity (\S+)$/;
/** CR 701.46a — the keyword action and its count, nothing trailing. */
const ADAPT = /^adapt (\S+)$/;
/** CR 701.10b + CR 701.10e — the object a doubling names: one subject, or a
 *  sweep, whose members each double by their own amount. */
function singleOrMassSubject(
    text: string,
    ctx: Parameters<typeof subjectRule.run>[1]
): RuleResult<SubjectIR> {
    if (!/^(?:all|each) /.test(text)) return subjectRule.run(text, ctx);
    const mass = massSubjectRule.run(text, ctx);
    return mass.ok
        ? ok({ kind: "mass" as const, ...mass.value } as SubjectIR)
        : mass;
}

/**
 * CR 122.1 — what "remove all <kind> counters from" names: a sweep ("all
 * permanents"), the permanents of the player the head named ("permanents that
 * player controls", CR 110.2), or one subject — which the lowering holds to
 * the source.
 */
function removeAllCountersObject(
    text: string,
    ctx: Parameters<typeof subjectRule.run>[1]
): RuleResult<SubjectIR> {
    const theirs = text.match(THAT_PLAYER_CONTROLS);
    if (theirs === null) return singleOrMassSubject(text, ctx);
    const mass = massSubjectRule.run(`all ${theirs[1]!}`, ctx);
    if (!mass.ok) return mass;
    if (mass.value.select.controller !== undefined)
        return fail("two controller clauses", text);
    return ok({
        kind: "mass" as const,
        ...mass.value,
        thatPlayerControls: true as const,
    } as SubjectIR);
}

/** CR 701.10e — one named counter kind, then the object it is doubled on. */
const DOUBLE_COUNTERS = /^double the number of (\S+) counters on (.+)$/;
/** CR 701.10a — "double <object>'s <stats> <duration>". */
const DOUBLE_PT_POSSESSIVE =
    /^double (.+?)'s (power and toughness|power) (until end of turn)$/;
/** CR 701.10a — "double its <stats> <duration>": the anaphor. */
const DOUBLE_PT_ITS =
    /^double its (power and toughness|power) (until end of turn)$/;
/** CR 701.10a — "double the <stats> of <object> <duration>". */
const DOUBLE_PT_OF =
    /^double the (power and toughness|power) of (.+?) (until end of turn)$/;
/** CR 701.10d — the player whose life total is doubled. */
const DOUBLE_LIFE_TOTAL = /^double (your|target player's) life total$/;
/** CR 122.1 — one counter of one named kind, then the object it leaves. */
const REMOVE_COUNTER = /^remove an? (\S+) counter from (.+)$/;
/** CR 122.1 — every counter of one named kind, then what it leaves. */
const REMOVE_ALL_COUNTERS = /^remove all ([a-z]+) counters from (.+)$/;
/** CR 110.2 — the swept permanents of the player the head named. */
const THAT_PLAYER_CONTROLS = /^(\S+) that player controls$/;
/** CR 122.1 — one counter of no printed kind, then the object it leaves. */
const REMOVE_ANY_COUNTER = /^remove a counter from (.+)$/;
/** CR 701.25a — "Surveil N", the count captured. */
const SURVEIL = /^surveil (\S+)$/;
/** The revealing player (CR 701.20a), then the type word the colours come from. */
const REVEAL_HAND_DISCARD_SACRIFICED_COLORS =
    /^(.+) reveals their hand and discards all cards of each of the sacrificed (\S+)'s colors$/;
/** The revealing player (CR 701.20a) whose nonland cards of the chosen mana
 *  value are discarded. */
const REVEAL_HAND_DISCARD_CHOSEN_MANA_VALUE =
    /^(.+) reveals their hand and discards all nonland cards with mana value equal to the number$/;
/** CR 608.2d — the announced permanent whose owner picks the library end. */
const OWNER_LIBRARY_END_CHOICE =
    /^(target .+)'s owner puts it on their choice of the top or bottom of their library$/;
/** CR 701.38a — an OBJECT vote: "a"/"an" and one permanent descriptor. */
const VOTE_FOR = /^starting with you, each player votes for (an? (.+))$/;
/** CR 701.38 — the vote's outcome, as the sentence after it names it. */
const VOTE_WINNERS =
    "each permanent with the most votes or tied for most votes";
/** The descriptor clauses a vote's candidates read, each one-to-one onto the
 *  `forEach` permanents selector. */
const VOTE_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "excludeTypes",
    "controller",
]);
const BECOMES_PREPARED = /^(.+) becomes prepared$/;
const TRANSFORM_OBJECT = /^transform (.+)$/;
/**
 * CR 122.1 + CR 107.14 — "<player> gets {E}{E}" (the optional trailing space
 * is what stripping the "(two energy counters)" reminder, CR 207.2a, leaves)
 * or "<player> gets two poison counters".
 */
const PLAYER_COUNTERS =
    /^(.+?) gets? (?:((?:\{E\})+) ?|(\S+) (poison|energy|experience) counters?)$/;
/** CR 500.7 — the one extra-turn spelling per subject; nothing trails "this one". */
const EXTRA_TURN =
    /^(?:(take)|(you take|target player takes)) an extra turn after this one$/;
/** CR 724.1 — the one player-control spelling; nothing trails "next turn". */
const CONTROL_NEXT_TURN =
    /^you control (target player|target opponent) during that player's next turn$/;
/** CR 119.7 — the life-gain lock, game-long (CR 611.2a) or "this turn"
 *  (CR 514.2); nothing trails either duration. */
const RESTRICT_LIFE_GAIN =
    /^(.+?) can't gain life (for the rest of the game|this turn)$/;
/** CR 614.10 — one turn, or a spelled cardinal of turns; nothing trails. */
const SKIP_NEXT_TURNS = /^you skip your next (?:turn|(\w+) turns)$/i;
/** CR 500.8 — the combat-anchored spellings, each ending at the phase noun. */
const EXTRA_COMBAT =
    /^(?:after this phase, there is an additional combat phase)$/;
const REVEAL = new RegExp(`^reveal ${PRONOUN}$`);
const SHUFFLE_AND_TOP = new RegExp(`^shuffle and put ${PRONOUN} on top$`);
/** CR 401.4 — "in any order" after a plural find on top of the library: the
 *  searcher's pick order is the order the cards stack in. */
const PUT_ON_TOP_ANY_ORDER = /^((?:them|those cards) on top) in any order$/;
const THAT_PLAYER_SHUFFLES =
    /^(?:that|the) player shuffles(?: their library)?$/;
/** CR 400.11b + CR 701.20a — the Wish cards' whole member. */
const BRING_FROM_OUTSIDE_GAME =
    /^you may reveal (.+?) you own from outside the game and put it into your hand$/;
/**
 * What a Wish may bring in from outside the game, as an `EffectCardFilter`.
 * Fail-closed by construction: a description with no row is one this grammar
 * has no fixture for, and the member is refused. A row is earned by a printed
 * form.
 */
const OUTSIDE_GAME_FILTERS = new Map<string, EffectCardFilter>([
    ["a sorcery card", { type: "Sorcery" }],
]);

/** CR 701.24a — the two spellings of shuffling one object into its owner's
 *  library: the imperative, and the owner as the acting player. */
const SHUFFLE_INTO_OWNERS_LIBRARY =
    /^(?:shuffle (it) into its owner's library|its owner shuffles (it) into their library)$/;
/** The three spellings of the zone-change verb and their destination joins. */
const MOVE_VERB = /^(put|exile|return) (.+)$/;
/** CR 400.3 — a card goes to its owner's graveyard, whose player "that player"
 *  is: the opponent who owns it. */
const OPPONENT_EXILED_CARD_TO_GRAVEYARD =
    /^put a card an opponent owns from exile into (?:that player's|its owner's) graveyard$/;
/** CR 406.3 — the face-down manner of an exile ("exile it face down"). */
const FACE_DOWN = " face down";
/** CR 404.1 — "all graveyards": every player's pile. */
const ALL_GRAVEYARDS = "all graveyards";
/** "put <object> <into|onto|on> <zone>" — the first preposition splits. */
const PUT_SPLIT = /^(.+?) (into|onto|on) (.+)$/;
/** "return <object> to <zone>" — the LAST " to " splits (CR 400.3 zones). */
const UNDER_YOUR_CONTROL = " under your control";
const TAPPED = " tapped";
/** CR 508.4 — the entry rider that puts the permanent into the combat. */
const TAPPED_AND_ATTACKING = " tapped and attacking";
/** CR 400.3 — the plural owners' hands a sweep returns to. */
const THEIR_OWNERS_HANDS = "their owners' hands";
const THEIR_OWNERS_HAND = "their owner's hand";
/** CR 400.3 — "Return each <permanent> to its owner's hand": the distributive
 *  sweep names one object at a time, so its destination is the singular
 *  owner's hand — a sweep destination behind "each" only. */
const EACH_SWEEP = /^each /;
const ITS_OWNERS_HAND = "its owner's hand";
/**
 * CR 400.3 + CR 108.3 — the singular-owner spelling of a sweep bounce:
 * "Return all artifacts target player owns to their hand" (Hurkyl's Recall).
 * The announced player is the sweep's whole scope, so the zone is "their
 * hand"; the selector's `owner` axis reads that player's cards on every
 * battlefield.
 */
const TARGET_PLAYER_OWNS = / target player owns$/;
const THEIR_HAND = "their hand";

/** CR 404.2 — an end of an ordered graveyard. */
const GRAVEYARD_END =
    /^the (top|bottom) (?:(\w+) )?card of (your|target player(?:'|’)s) graveyard$/;
/** CR 401.2 — an end of an ordered library: a move no Op spells, refused by name. */
const LIBRARY_TOP_CARDS = /^the top (?:\S+ )?cards? of (?:your|.+?) library$/;
/** The library ends the `library-top` class reads, exactly. */
const LIBRARY_TOP_EXACT =
    /^the top (?:(card)|(\S+) cards) of (your|target player's|target opponent's) library$/;
/** CR 400.7 — "<quantity> <descriptor> from <zone>". */
const FROM_ZONE = /^(.+) from (your hand|your graveyard|a graveyard|.+)$/;
/** CR 115.1 + CR 404.1 — "<a card> from an opponent's graveyard", untargeted. */
const FROM_AN_OPPONENTS_GRAVEYARD = /^(.+) from an opponent(?:'|’)s graveyard$/;
/** CR 400.7j — "a <descriptor> put into your graveyard this way". The "a
 *  graveyard" spelling picks over every player's pile, another pool. */
const PUT_INTO_YOUR_GRAVEYARD_THIS_WAY =
    /^an? (.+) put into your graveyard this way$/;
/** Issue #1702 — the "at random" that closes a chosen card's quantity phrase. */
const AT_RANDOM = /^(.+) at random$/;
/** CR 608.2c — "<A> card or a <B> card", two singular card nouns. */
const CARD_NOUN_DISJUNCTION = /^(.+ card) or an? (.+ card)$/;
/** CR 400.3 — "<a|an> <descriptor> you control". */
const OWN_PERMANENT = /^(an? .+ you control)$/;
/** CR 109.2 — "another <descriptor> you control": a permanent on the
 *  battlefield, the same pick with the source excluded. */
const ANOTHER_OWN_PERMANENT = /^another (.+ you control)$/;

/**
 * CR 400.1 — the destination a `put` member prints, by preposition. The
 * elided "on top" (the instant tutors' spelling) names the library the search
 * just looked through; every other destination is a zone reference the shared
 * sub-grammar reads.
 */
function readPutDestination(
    preposition: string,
    zone: string
): RuleResult<ZoneRefIR> {
    if (preposition === "on") {
        if (zone === "top")
            return ok({ zone: "library", owner: "you", position: "top" });
        // "on top of its owner's library" — the zone reference spells "the
        // top of …"; the article is the preposition's, not the phrase's.
        const ref = zoneRefRule.run(
            /^(?:top|bottom) of /.test(zone) ? `the ${zone}` : zone,
            undefined
        );
        if (ref.ok && ref.value.zone === "library" && ref.value.position)
            return ref;
        return fail(
            `"on ${zone}" is not a destination the moveZone frame reads`,
            zone
        );
    }
    const ref = zoneRefRule.run(zone, undefined);
    if (!ref.ok) return ref;
    const { zone: kind, position } = ref.value;
    if (position !== undefined)
        return fail(
            `"${preposition} ${zone}" is not a destination the moveZone frame reads`,
            zone
        );
    if (kind === "battlefield")
        return preposition === "onto"
            ? ref
            : fail('"into the battlefield" is not how a card enters', zone);
    if (preposition !== "into")
        return fail(
            `"onto ${zone}" is not a destination the moveZone frame reads`,
            zone
        );
    if (kind === "library")
        return fail(
            "a card goes on top of or on the bottom of a library, not back into it",
            zone
        );
    // CR 406.1 — exile is one shared zone with no owner; the verb "exile" is
    // its only spelling here, so "put … into exile" names no destination.
    if (kind === "exile")
        return fail(
            '"into exile" is not a destination the moveZone frame reads — the verb is "exile" (CR 406.1)',
            zone
        );
    return ref;
}

/** CR 400.3 — the plural spellings of the owners' hands a SWEEP returns to. */
function isSweepDestination(zone: string): boolean {
    return (
        zone === THEIR_OWNERS_HANDS ||
        zone === THEIR_OWNERS_HAND ||
        zone === THEIR_HAND
    );
}

/** CR 400.3 — the destination a `return` member prints after " to ". */
function readReturnDestination(zone: string): RuleResult<ZoneRefIR> {
    if (isSweepDestination(zone))
        return ok({ zone: "hand", owner: "its-owner" });
    const ref = zoneRefRule.run(zone, undefined);
    if (!ref.ok) return ref;
    if (ref.value.zone === "exile")
        return fail('a card is exiled, never "returned to exile"', zone);
    return ref;
}

/** The referent the chain has produced so far: the find of the last search. */
interface Referent {
    readonly plural: boolean;
    /** A `moveZone` has already taken the find out of the library. */
    readonly consumed: boolean;
    /**
     * CR 701.58a — not a find but the permanent a `cloak` frame put onto the
     * battlefield: named only by "attach this Equipment to it", never by a
     * `moveZone`, reveal or shuffle pronoun, and owed no later move.
     */
    readonly entered?: true;
    /**
     * CR 608.2c — not a find but the source itself, which an `untapSelf`
     * frame acted on: named only by the transform frame's "it".
     */
    readonly source?: true;
}

function agreeing(pronoun: PronounIR, referent: Referent): string | null {
    if (SINGULAR_PRONOUNS.has(pronoun) === referent.plural)
        return `"${pronoun}" does not agree in number with the cards found`;
    return null;
}

/**
 * CR 608.2d — "<a|an> <descriptor> you control" (lower-cased): ONE untargeted
 * permanent of the controller's, picked as the effect applies. The filter the
 * pick reads, or null when the span is not that phrase. Shared by the
 * own-permanent bounce ("Return a creature you control to its owner's hand")
 * and the "Choose <permanent> you control." marker (`effectClause.ts`).
 */
export function readOwnPermanentChoice(
    span: string,
    ctx: unknown
): RuleResult<EffectCardFilter> | null {
    // CR 109.2 — "another creature you control" names a permanent on the
    // battlefield other than the source itself (`excludeSource`, honoured by
    // the `choice` Op's battlefield pick).
    const another = span.match(ANOTHER_OWN_PERMANENT);
    if (another !== null) {
        const rest = readOwnPermanentChoice(`a ${another[1]!}`, ctx);
        if (rest === null || !rest.ok) return rest;
        return ok({ ...rest.value, excludeSource: true });
    }
    const own = span.match(OWN_PERMANENT);
    if (own === null) return null;
    const quantity = readChosenQuantity(own[1]!);
    if (typeof quantity === "string") return fail(quantity, span);
    if (quantity.count !== 1)
        return fail(
            "an own-permanent choice reads exactly one permanent",
            span
        );
    const descriptor = descriptorRule.run(quantity.noun, ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail(`"${span}" is not one permanent`, span);
    return ownPermanentChoiceFilterFromDescriptor(descriptor.value);
}

/** The quantity word(s) a chosen-card or own-permanent phrase opens with. */
function readChosenQuantity(
    phrase: string
): { readonly count: ChosenCount; readonly noun: string } | string {
    const upTo = phrase.match(/^up to (\S+) (.+)$/);
    if (upTo !== null) {
        const n = readNumberWord(upTo[1]!);
        if (n === null || n < 1)
            return `"up to ${upTo[1]}" is not a count the moveZone frame reads`;
        return { count: { min: 0, max: n }, noun: upTo[2]! };
    }
    if (/^any number of /.test(phrase))
        return '"any number of" is not a quantity class the moveZone frame reads';
    const one = phrase.match(/^an? (.+)$/);
    if (one !== null) return { count: 1, noun: one[1]! };
    // CR 107.3 — "X cards" is printed only as an additional COST (Skeletal
    // Scrying, Haunting Misery), the cost sub-grammar's; no effect prints it.
    if (/^X /.test(phrase))
        return '"X" is not a quantity class the moveZone frame reads — no effect prints it';
    const counted = phrase.match(/^(\S+) (.+)$/);
    if (counted !== null) {
        const n = readNumberWord(counted[1]!);
        if (n !== null && n >= 1) return { count: n, noun: counted[2]! };
    }
    return `"${phrase}" opens with no quantity the moveZone frame reads ("a", "N", "up to N")`;
}
type ChosenCount = Extract<MoveObjectIR, { kind: "chosen" }>["count"];

/** CR 202.3 — the set cap a graveyard pick's noun may close on: "creature
 *  cards with total mana value 4 or less". */
const TOTAL_MANA_VALUE_CAP = /^(.+) with total mana value (\d+) or less$/;

/**
 * Read the OBJECT of a `moveZone` member — one of the argument classes the
 * frame declares — or the reason it is none of them. `referent` is the find
 * of the chain's last search, when one is still in scope.
 */
function readMoveObject(
    span: string,
    ctx: unknown,
    referent: Referent | null
): RuleResult<MoveObjectIR> {
    const pronoun = span.match(PRONOUN_ONLY);
    if (pronoun !== null) {
        const word = pronoun[1] as PronounIR;
        if (referent !== null) {
            const disagreement = agreeing(word, referent);
            if (disagreement !== null) return fail(disagreement, span);
            return ok({ kind: "pronoun", pronoun: word });
        }
        // CR 608.2h / CR 400.7e — with no find in the chain, "it" is the
        // head's object and "that card" the card the head put into a
        // graveyard; both are the lowering site's to bind.
        if (word === "it")
            return ok({ kind: "subject", subject: { kind: "pronoun" } });
        if (word === "that card")
            return ok({ kind: "subject", subject: { kind: "that-card" } });
        return fail(`"${word}" names a card no frame before it found`, span);
    }
    // CR 601.2c — "X target <permanents>": the X-wide group, returned to
    // their owners' hands only (the lowering's sweep return). A frame that
    // lower-cases its text hands the printed "X" over as "x".
    const xTargets = /^[Xx] target /.test(span)
        ? xTargetsSubject(`X${span.slice(1)}`, ctx)
        : null;
    if (xTargets !== null)
        return xTargets.ok
            ? ok({ kind: "subject", subject: xTargets.value })
            : xTargets;
    if (opensTargetPhrase(span) || span.startsWith("another target ")) {
        const subject = subjectRule.run(span, ctx);
        return subject.ok
            ? ok({ kind: "subject", subject: subject.value })
            : subject;
    }
    // CR 608.2c — "those creatures": the group an earlier sentence announced.
    if (/^those \w+$/.test(span)) {
        const subject = subjectRule.run(span, ctx);
        return subject.ok
            ? ok({ kind: "subject", subject: subject.value })
            : subject;
    }
    if (span === VOTE_WINNERS) return ok({ kind: "vote-winners" as const });
    if (span === ALL_GRAVEYARDS) return ok({ kind: "all-graveyards" as const });
    if (/^(all|each) /.test(span)) {
        if (span.includes(" from "))
            return fail(
                "a sweep of cards in a zone is not an object the moveZone frame reads",
                span
            );
        const owned = TARGET_PLAYER_OWNS.test(span);
        const mass = massSubjectRule.run(
            owned ? span.replace(TARGET_PLAYER_OWNS, "") : span,
            ctx
        );
        if (!mass.ok) return mass;
        if (owned && mass.value.select.controller !== undefined)
            return fail("two owner clauses", span);
        return ok({
            kind: "subject",
            subject: {
                kind: "mass",
                ...mass.value,
                ...(owned ? { targetPlayerOwns: true as const } : {}),
            } as SubjectIR,
        });
    }
    const end = span.match(GRAVEYARD_END);
    if (end !== null) {
        let cardType: CardType | null = null;
        if (end[2] !== undefined) {
            const type = end[2].charAt(0).toUpperCase() + end[2].slice(1);
            if (!PERMANENT_CARD_TYPES.has(type))
                return fail(`"${end[2]}" is not a permanent card type`, span);
            cardType = type as CardType;
        }
        return ok({
            kind: "graveyard-end",
            position: end[1] as "top" | "bottom",
            cardType,
            owner: end[3] === "your" ? "you" : "target-player",
        });
    }
    const libraryTop = span.match(LIBRARY_TOP_EXACT);
    if (libraryTop !== null) {
        const word = libraryTop[1] === undefined ? libraryTop[2]! : "one";
        // The frame text is lower-cased: the printed "X" arrives as "x".
        const count = readAmount(word === "x" ? "X" : word);
        if (count === null) return fail(`"${word}" is not a count`, span);
        // "your" is "you"'s possessive; the others drop their "'s".
        const owner = playerRefRule.run(
            libraryTop[3] === "your"
                ? "you"
                : libraryTop[3]!.replace(/'s$/, ""),
            ctx
        );
        if (!owner.ok) return owner;
        return ok({ kind: "library-top", count, owner: owner.value });
    }
    if (LIBRARY_TOP_CARDS.test(span))
        return fail(
            "only the top of your library, or of an announced player's, is a move the moveZone frame reads",
            span
        );
    const own = readOwnPermanentChoice(span, ctx);
    if (own !== null)
        return own.ok ? ok({ kind: "own-permanent", filter: own.value }) : own;
    const swept = span.match(PUT_INTO_YOUR_GRAVEYARD_THIS_WAY);
    if (swept !== null) {
        const descriptor = descriptorRule.run(swept[1]!, ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail(`"${span}" is not one card`, span);
        const filter = zoneChoiceFilterFromDescriptor(descriptor.value);
        return filter.ok
            ? ok({ kind: "swept-card", filter: filter.value })
            : filter;
    }
    const fromOpponent = span.match(FROM_AN_OPPONENTS_GRAVEYARD);
    if (fromOpponent !== null) {
        const read = readChosenQuantity(fromOpponent[1]!);
        if (typeof read === "string") return fail(read, span);
        if (read.count !== 1)
            return fail(
                `"${fromOpponent[1]}" — only one card is picked from an opponent's graveyard`,
                span
            );
        const descriptor = descriptorRule.run(read.noun, ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail(`"${span}" is not one card`, span);
        const filter = zoneChoiceFilterFromDescriptor(descriptor.value);
        return filter.ok
            ? ok({ kind: "opponent-graveyard-card", filter: filter.value })
            : filter;
    }
    const from = span.match(FROM_ZONE);
    if (from !== null) {
        const zone = from[2]!;
        if (
            zone !== "your hand" &&
            zone !== "your graveyard" &&
            zone !== "your hand or graveyard"
        )
            return fail(
                `"from ${zone}" is not a zone the moveZone frame picks a card from (your hand, your graveyard, your hand or graveyard)`,
                span
            );
        // Issue #1702 — "two creature cards at random from your
        // graveyard": the quantity and descriptor read as for a chosen card,
        // the trailing "at random" hands the pick to the PRNG.
        const randomPick = from[1]!.match(AT_RANDOM);
        const picked = randomPick === null ? from[1]! : randomPick[1]!;
        if (randomPick !== null && zone !== "your graveyard")
            return fail(
                "a card at random is picked by the moveZone frame from your graveyard only",
                span
            );
        const read = readChosenQuantity(picked);
        if (typeof read === "string") return fail(read, span);
        // CR 202.3 — "up to two creature cards with total mana value 4 or
        // less": the cap describes the SET of picks, so it is read off the
        // noun before the per-card descriptor, on a graveyard pick of
        // several cards only.
        const capped = read.noun.match(TOTAL_MANA_VALUE_CAP);
        const maxTotalManaValue =
            capped === null ? undefined : Number(capped[2]);
        if (maxTotalManaValue !== undefined) {
            if (zone !== "your graveyard" || randomPick !== null)
                return fail(
                    "a total mana value cap is read on a pick from your graveyard only",
                    span
                );
            const most =
                typeof read.count === "number" ? read.count : read.count.max;
            if (most < 2)
                return fail("a total mana value caps a set of cards", span);
        }
        const quantity = capped === null ? read : { ...read, noun: capped[1]! };
        if (randomPick !== null && typeof quantity.count !== "number")
            return fail(
                '"up to N" is not a quantity of a pick at random — the PRNG picks an exact count',
                span
            );
        const plural =
            typeof quantity.count === "number"
                ? quantity.count > 1
                : quantity.count.max > 1;
        // CR 608.2c — "a <A> card or a <B> card": one pick, either
        // description. Each half is a whole singular card noun of its own,
        // read like the single noun; a plural count has no such form.
        const either = quantity.noun.match(CARD_NOUN_DISJUNCTION);
        const halves =
            either === null ? [quantity.noun] : [either[1]!, either[2]!];
        if (either !== null && plural)
            return fail(`"${from[1]}" is a disjunction of single cards`, span);
        const filters: EffectCardFilter[] = [];
        let excludeSource = false;
        for (const half of halves) {
            const descriptor = descriptorRule.run(half, ctx);
            if (!descriptor.ok) return descriptor;
            if ((descriptor.value.plural === true) !== plural)
                return fail(
                    `"${from[1]}" pairs the quantity with the wrong number`,
                    span
                );
            const { excludeSource: other, ...card } = descriptor.value;
            if (
                other === true &&
                (either !== null || zone !== "your graveyard")
            )
                return fail(
                    '"other than this card" is read on one card noun from your graveyard',
                    span
                );
            excludeSource = other === true;
            const read = zoneChoiceFilterFromDescriptor(card);
            if (!read.ok) return read;
            filters.push(read.value);
        }
        // CR 608.2c — read by the rules of English, each half keeps its own
        // clauses ("non-Avatar" qualifies the creature half only), so the
        // pick is the filter's `any` over the halves.
        return ok({
            kind: "chosen",
            zone:
                zone === "your hand"
                    ? "hand"
                    : zone === "your graveyard"
                      ? "graveyard"
                      : "hand-or-graveyard",
            filter: filters.length === 1 ? filters[0]! : { any: filters },
            count: quantity.count,
            ...(randomPick !== null ? { random: true as const } : {}),
            ...(maxTotalManaValue !== undefined ? { maxTotalManaValue } : {}),
            ...(excludeSource ? { excludeSource: true as const } : {}),
        });
    }
    const subject = subjectRule.run(span, ctx);
    if (!subject.ok) return subject;
    if (subject.value.kind === "player")
        return fail("a player is not an object a zone change moves", span);
    return ok({ kind: "subject", subject: subject.value });
}

/** CR 110.4 — the card types a permanent card may have. */
const PERMANENT_CARD_TYPES: ReadonlySet<string> = new Set([
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
]);

/** CR 110.4 — a chosen-card filter that admits permanent cards only. */
function isPermanentCardFilter(filter: EffectCardFilter): boolean {
    if (filter.excludeType !== undefined) return true;
    const types = filter.type;
    if (types === undefined) return false;
    return (Array.isArray(types) ? types : [types]).every((type) =>
        PERMANENT_CARD_TYPES.has(type)
    );
}

/** CR 601.2c — a target count that may announce more than one object. */
function announcesMany(count: TargetRequirement["count"]): boolean {
    if (typeof count === "number") return count > 1;
    if (count === "X") return true;
    return (
        count.max === undefined ||
        count.max === "X" ||
        typeof count.max !== "number" ||
        count.max > 1
    );
}

/**
 * The object × destination pairs the frame ADMITS at grammar time. Only the
 * pairs the sentence table STILL READS are refused here — a battlefield
 * permanent exiled (the `exile` Op's kind), the source exiled ("Exile
 * {self}", CR 608.2n) or returned from its graveyard to your hand (CR
 * 113.6b), a sweep sent anywhere but its owners' hands — so that a sentence
 * keeps ONE reader (`wholeSentence`'s ambiguity rule); the declared classes
 * (a found card, a graveyard's end card, a chosen card, an own permanent)
 * name their destinations outright; every other pair is the lowering's to
 * admit or refuse by name.
 */
function admits(
    object: MoveObjectIR,
    to: ZoneRefIR,
    verb: string,
    tapped: boolean,
    under: boolean,
    sweepDestination: boolean
): string | null {
    const dest = `${to.zone}${to.position ? `-${to.position}` : ""}`;
    if (tapped && to.zone !== "battlefield")
        return '"tapped" is a state only a permanent entering the battlefield has (CR 110.5b)';
    if (under && to.zone !== "battlefield")
        return '"under your control" is printed only with a battlefield destination (CR 110.2a)';
    // CR 400.3 — "their owners' hands" is the destination of MANY objects: a
    // sweep, or an announced group wider than one ("up to two target
    // nonblack creatures", Nightscape Battlemage); one object has one owner.
    if (
        sweepDestination &&
        !(
            object.kind === "subject" &&
            (object.subject.kind === "mass" ||
                object.subject.kind === "target-group" ||
                object.subject.kind === "that-group" ||
                (object.subject.kind === "target" &&
                    announcesMany(object.subject.requirement.count)))
        )
    )
        return "a plural owners' hands is the destination of a sweep or of a group of targets, not of one object (CR 400.3)";
    switch (object.kind) {
        case "vote-winners":
            // CR 701.38 — the one vote outcome printed is to remove them.
            return verb === "exile" && to.zone === "exile"
                ? null
                : "the permanents a vote chose are only exiled by this frame";
        case "all-graveyards":
            // CR 404.1 — the whole of every pile is exiled, nothing else.
            return verb === "exile" && to.zone === "exile" && !tapped
                ? null
                : "all graveyards are only exiled by this frame";
        case "library-top":
            // CR 701.13a — only exiling the top of a library has an Op
            // (`exileTopOfLibrary`); putting it elsewhere is another verb.
            return verb === "exile" && to.zone === "exile"
                ? null
                : "the top of a library is only exiled by this frame";
        case "pronoun":
            if (to.zone === "exile" || to.zone === "battlefield") return null;
            if (to.owner !== "you")
                return "a found card goes to your own hand, library or graveyard";
            return null;
        case "graveyard-end":
            if (tapped)
                return '"tapped" is not a rider of a graveyard\'s end card';
            // CR 404.2 — an announced player's graveyard: only its bottom
            // card exiled is printed (the end-card classes a fixture pins).
            if (object.owner === "target-player")
                return to.zone === "exile"
                    ? null
                    : "another player's graveyard end card is only exiled";
            if (to.zone === "exile" || to.zone === "battlefield") return null;
            if (
                to.zone === "library" &&
                to.position === "bottom" &&
                to.owner === "you"
            )
                return null;
            if (to.zone === "hand" && to.owner === "you") return null;
            return `"${dest}" is not where the moveZone frame puts a graveyard's end card`;
        case "opponent-exiled-card":
            return to.zone === "graveyard"
                ? null
                : "a card an opponent owns in exile is only put into its owner's graveyard";
        case "opponent-graveyard-card":
            return to.zone === "exile"
                ? null
                : "a card from an opponent's graveyard is only exiled";
        case "chosen":
            // CR 202.3 — the capped pick is printed onto the battlefield only.
            if (
                object.maxTotalManaValue !== undefined &&
                to.zone !== "battlefield"
            )
                return "a total mana value cap is printed on a return to the battlefield only";
            // CR 400.1 — the two-zone pick is read onto the battlefield only,
            // the one destination its `moveZone` source enters.
            if (
                object.zone === "hand-or-graveyard" &&
                to.zone !== "battlefield"
            )
                return "a card from your hand or graveyard is put onto the battlefield only";
            if (to.zone === "exile") return null;
            // CR 110.4 — only a permanent card can be put onto the
            // battlefield: a filter naming a permanent type, or the
            // "<Subtype> permanent card" exclusion of instants and sorceries.
            if (to.zone === "battlefield")
                return isPermanentCardFilter(object.filter)
                    ? null
                    : "only a permanent card is put onto the battlefield (CR 110.4)";
            if (
                to.zone === "library" &&
                to.position === "bottom" &&
                to.owner === "you"
            )
                return null;
            if (to.zone === "library" && to.position === "top")
                return 'cards put from the hand on top of the library in any order are the "putBack" sentence, not this frame (CR 401.4)';
            if (
                object.zone === "graveyard" &&
                to.zone === "hand" &&
                to.owner === "you"
            )
                return null;
            return `"${dest}" is not where the moveZone frame puts a chosen card from your ${object.zone}`;
        case "swept-card":
            // CR 110.4 — a permanent card, returned under your control: the
            // one tail printed.
            return to.zone === "battlefield" &&
                under &&
                !tapped &&
                isPermanentCardFilter(object.filter)
                ? null
                : "a card put into your graveyard this way is only returned to the battlefield under your control";
        case "own-permanent":
            return to.zone === "hand" && to.owner === "its-owner"
                ? null
                : "a permanent you control is returned to its owner's hand (CR 400.3)";
        case "subject": {
            const subject = object.subject;
            if (subject.kind === "mass")
                return verb === "return" &&
                    to.zone === "hand" &&
                    to.owner === "its-owner" &&
                    sweepDestination
                    ? null
                    : "a sweep is returned to its owners' hands only";
            // CR 601.2c — the X-wide group: permanents to their owners'
            // hands, cards in your graveyard to the battlefield.
            if (
                subject.kind === "target-group" &&
                subject.requirement.zone === "graveyard"
            )
                return verb === "return" && to.zone === "battlefield" && !under
                    ? null
                    : "an X-wide group of cards in your graveyard is returned to the battlefield only";
            if (subject.kind === "target-group")
                return verb === "return" &&
                    to.zone === "hand" &&
                    to.owner === "its-owner" &&
                    sweepDestination
                    ? null
                    : "an X-wide target group is returned to its owners' hands only";
            if (subject.kind === "self") {
                // CR 608.2n — "Exile {self}" is the resolving spell's own
                // kind; CR 113.6b — "Return this card to your hand" the
                // graveyard-functioning kind's.
                if (to.zone === "exile")
                    return "the source exiling itself is the exile-self kind, not this frame";
                if (to.zone === "hand" && to.owner === "you")
                    return "the source returned from your graveyard is the return-self-from-graveyard kind, not this frame";
                // CR 113.6b — so is "Return this card to the battlefield".
                if (to.zone === "battlefield" && to.owner === "any" && !under)
                    return "the source returned to the battlefield is the return-self-from-graveyard kind, not this frame";
                return null;
            }
            // CR 701.13a — a battlefield permanent is exiled by the `exile`
            // Op, the sentence table's kind, not moved by this frame.
            if (
                subject.kind === "target" &&
                subject.requirement.zone === undefined &&
                to.zone === "exile"
            )
                return "a battlefield permanent is exiled by the exile kind, not moved by this frame";
            return null;
        }
    }
}

/**
 * Read one `moveZone` member: the verb, its object and its destination.
 * `null` when the member opens no zone-change verb.
 */
function readMoveMember(
    lower: string,
    ctx: unknown,
    referent: Referent | null
): RuleResult<Extract<FrameIR, { frame: "moveZone" }>> | null {
    if (OPPONENT_EXILED_CARD_TO_GRAVEYARD.test(lower))
        return ok({
            frame: "moveZone",
            object: { kind: "opponent-exiled-card" },
            to: { zone: "graveyard", owner: "its-owner" },
            tapped: false,
            phrase: lower,
        });
    const shuffled = lower.match(SHUFFLE_INTO_OWNERS_LIBRARY);
    if (shuffled !== null) {
        const object = readMoveObject(
            shuffled[1] ?? shuffled[2]!,
            ctx,
            referent
        );
        if (!object.ok) return object;
        // CR 701.24a — one object, its OWNER's library: the trigger's own
        // card is the one the lowering reads (`namesOwnCardInGraveyard`).
        if (
            object.value.kind !== "subject" ||
            object.value.subject.kind !== "pronoun"
        )
            return fail(
                "only the source's own card is shuffled into its owner's library by this frame",
                lower
            );
        return ok({
            frame: "moveZone",
            object: object.value,
            to: { zone: "library", owner: "its-owner" },
            tapped: false,
            shuffle: true,
            phrase: lower,
        });
    }
    const verb = lower.match(MOVE_VERB);
    if (verb === null) return null;
    const word = verb[1]!;
    let rest = verb[2]!;
    let under = false;
    let tapped = false;
    // CR 122.6 — the entry-counter rider closing a battlefield destination.
    const rider = splitEntryCounter(rest);
    const withCounter = rider?.counter;
    if (rider !== null) rest = rider.rest;
    if (rest.endsWith(UNDER_YOUR_CONTROL)) {
        under = true;
        rest = rest.slice(0, -UNDER_YOUR_CONTROL.length);
    }
    let attacking = false;
    if (rest.endsWith(TAPPED_AND_ATTACKING)) {
        tapped = true;
        attacking = true;
        rest = rest.slice(0, -TAPPED_AND_ATTACKING.length);
    } else if (rest.endsWith(TAPPED)) {
        tapped = true;
        rest = rest.slice(0, -TAPPED.length);
    }
    let objectSpan: string;
    let to: RuleResult<ZoneRefIR>;
    let sweepDestination = false;
    let faceDown = false;
    if (word === "exile") {
        // CR 406.3 — "exile it face down": the manner of the exile, not part
        // of its object.
        if (rest.endsWith(FACE_DOWN)) {
            faceDown = true;
            rest = rest.slice(0, -FACE_DOWN.length);
        }
        objectSpan = rest;
        to = ok({ zone: "exile", owner: "any" });
    } else if (word === "put") {
        const split = rest.replace(PUT_ON_TOP_ANY_ORDER, "$1").match(PUT_SPLIT);
        if (split === null)
            return fail(
                '"put" needs a destination ("into", "onto", "on")',
                lower
            );
        objectSpan = split[1]!;
        to = readPutDestination(split[2]!, split[3]!);
    } else {
        const at = rest.lastIndexOf(" to ");
        if (at === -1)
            return fail('"return" needs a destination zone ("to …")', lower);
        objectSpan = rest.slice(0, at);
        const zone = rest.slice(at + " to ".length);
        sweepDestination =
            isSweepDestination(zone) ||
            (EACH_SWEEP.test(objectSpan) && zone === ITS_OWNERS_HAND);
        to = readReturnDestination(zone);
    }
    if (!to.ok) return to;
    // CR 303.4b — "Return enchanted creature to its owner's hand" on an
    // Aura's activated ability: the host, never announced (CR 115.10). Read
    // behind the hand return only — exiling the host is the `exile` Op's
    // (`effectClause.ts`), as an announced battlefield permanent's is.
    const host =
        word === "return" && to.value.zone === "hand"
            ? hostSubject(objectSpan, ctx)
            : null;
    const object: RuleResult<MoveObjectIR> =
        host === null
            ? readMoveObject(objectSpan, ctx, referent)
            : host.ok
              ? ok({ kind: "subject" as const, subject: host.value })
              : host;
    if (!object.ok) return object;
    const refused = admits(
        object.value,
        to.value,
        word,
        tapped,
        under,
        sweepDestination
    );
    if (refused !== null) return fail(refused, lower);
    // CR 508.4 — "tapped and attacking" is read on ONE announced card returned
    // from your graveyard: the `moveZone` target shape is the one carrier of
    // the engine's `attacking` entry, so a card chosen out of a hand or a
    // library is refused rather than read as entering outside the combat.
    if (attacking && !isAnnouncedGraveyardCard(object.value))
        return fail(
            '"tapped and attacking" is read only on a target card returned from your graveyard (CR 508.4)',
            lower
        );
    // CR 122.6 — a counter a permanent enters with names a battlefield entry.
    if (withCounter !== undefined && to.value.zone !== "battlefield")
        return fail(
            '"with a counter on it" is printed only with a battlefield destination (CR 122.6)',
            lower
        );
    return ok({
        frame: "moveZone",
        object: object.value,
        to: to.value,
        tapped,
        ...(attacking ? { attacking: true as const } : {}),
        ...(under ? { under: "you" as const } : {}),
        ...(withCounter !== undefined ? { withCounter } : {}),
        ...(faceDown ? { faceDown: true as const } : {}),
        phrase: lower,
    });
}

/** CR 115.1 + CR 404.1 — one announced card in the controller's graveyard. */
function isAnnouncedGraveyardCard(object: MoveObjectIR): boolean {
    return (
        object.kind === "subject" &&
        object.subject.kind === "target" &&
        object.subject.requirement.zone === "graveyard" &&
        object.subject.requirement.controller === "you" &&
        object.subject.requirement.count === 1
    );
}

/** CR 118.12a — where the sacrifice frame's payment rider begins. */
const UNLESS = " unless ";
/** CR 202.1a — the rider naming the sacrificed object's own mana cost. */
const OWN_MANA_COST_RIDER = "you pay its mana cost";
/** CR 101.4 — "of their choice" names the chooser the edict already has
 *  (the rule's own example, "Each player sacrifices a creature", has each
 *  player choose). Read behind a player head only: the imperative has no
 *  "their" to agree with. */
const OF_THEIR_CHOICE = " of their choice";
/** CR 107.3 / CR 120.3 — the quantity words that are not a printed count. */
const ANY_NUMBER_OF = /^any number of (.+)$/;
const THAT_MANY = /^that many (.+)$/;
const X_OF = /^X (.+)$/;
/** The two printed spellings of "not the source itself". */
const ANOTHER = "another ";
const OTHER_THAN = " other than ";
/**
 * "any number of" as a `choice` range: the chooser sizes the pick, so the
 * ceiling is above any reachable battlefield and the floor is zero — the
 * encoding the cost grammar's "Discard your hand" already uses for a count
 * no board reaches (`cost.ts`).
 */
export const ANY_NUMBER_CEILING = 99;

/**
 * CR 701.21a — the object of a `sacrifice` frame. A NAMED permanent is the
 * source (`{self}` / "this <noun>", the table `isSelfPhrase` keeps) or the
 * pronoun for it ("it") — both the controller's own, so the sacrifice is
 * legal by construction. "Enchanted creature" is NOT one: an Aura on an
 * opponent's creature names a permanent its controller cannot sacrifice, and
 * no corpus effect prints the form (the one printing is a cost). Anything
 * else is read as "<quantity> <descriptor>": a CHOSEN set, the shared
 * descriptor converted by `sacrificeFilterFromDescriptor`, which refuses
 * every clause the filter cannot say rather than widening the pool.
 */
function readSacrificedObject(
    text: string,
    ctx: unknown
): RuleResult<SacrificedObjectIR> {
    if (isSelfPhrase(text))
        return ok({ kind: "named" as const, subject: { kind: "self" } });
    if (text === "it")
        return ok({ kind: "named" as const, subject: { kind: "pronoun" } });
    let count: SacrificeCountIR;
    let noun: string;
    // "another creature" / "a creature other than this creature": the pool
    // is the chooser's permanents less the source itself — the filter's
    // `excludeSource`, the one encoding the hand-written edicts write.
    let excludeSource = false;
    const anyNumber = text.match(ANY_NUMBER_OF);
    const thatMany = text.match(THAT_MANY);
    const x = text.match(X_OF);
    if (text.startsWith(ANOTHER)) {
        count = { kind: "fixed", value: 1 };
        noun = text.slice(ANOTHER.length);
        excludeSource = true;
    } else if (anyNumber !== null) {
        count = { kind: "any-number" };
        noun = anyNumber[1]!;
    } else if (thatMany !== null) {
        count = { kind: "event-amount" };
        noun = thatMany[1]!;
    } else if (x !== null) {
        count = { kind: "x" };
        noun = x[1]!;
    } else {
        const at = text.indexOf(" ");
        const n = at === -1 ? null : readNumberWord(text.slice(0, at));
        if (n === null)
            return fail(
                `"${text}" is not an object the sacrifice frame reads (the source, "it", or "<quantity> <descriptor>")`,
                text
            );
        count = { kind: "fixed", value: n };
        noun = text.slice(at + 1);
    }
    const otherThan = noun.indexOf(OTHER_THAN);
    if (otherThan !== -1) {
        const excluded = noun.slice(otherThan + OTHER_THAN.length);
        if (!isSelfPhrase(excluded))
            return fail(
                `"other than ${excluded}" excludes something that is not the source`,
                excluded
            );
        noun = noun.slice(0, otherThan);
        excludeSource = true;
    }
    const tail = SUPERLATIVE_TAIL.exec(noun);
    const descriptor = descriptorRule.run(tail === null ? noun : tail[1]!, ctx);
    if (!descriptor.ok) return descriptor;
    // The noun's number is the quantity's: "a creature", "two creatures",
    // "X lands", "any number of permanents".
    const plural = count.kind !== "fixed" || count.value !== 1;
    if ((descriptor.value.plural === true) !== plural)
        return fail(`"${text}" disagrees in number`, noun);
    const filter = sacrificeFilterFromDescriptor(
        descriptor.value,
        COLOR_OR_LIST.test(noun)
    );
    if (!filter.ok) return filter;
    let superlative: EffectChoiceSuperlative | undefined;
    if (tail !== null) {
        // "two creatures with the greatest power" ranks each pick, not the
        // pool once — no encoding, so refused rather than read as one.
        if (count.kind !== "fixed" || count.value !== 1)
            return fail("a superlative selects ONE permanent", text);
        const read = superlativeFromClause(
            tail[2]!,
            tail[3]!,
            tail[4]!,
            filter.value,
            ctx
        );
        if (!read.ok) return read;
        superlative = read.value;
    }
    return ok({
        kind: "chosen" as const,
        count,
        filter: excludeSource
            ? { ...filter.value, excludeSource: true }
            : filter.value,
        ...(superlative === undefined ? {} : { superlative }),
        phrase: text,
    });
}

/** CR 701.9a — the discarded quantity: "a card", "two cards". */
const DISCARD_COUNT = /^(\S+) cards?$/;

/**
 * CR 701.9a + CR 118.12a — one `discard` member: "discard <count> cards
 * unless you discard <a typed card>". The payment is the shared unless-payment
 * sub-grammar's, narrowed to the typed discard it has a fixture for: "unless
 * you return a land you control …" (Tragic Lesson) or a condition ("unless you
 * attacked this turn", Chart a Course) is refused here, under its own gap.
 */
function readDiscardMember(
    lower: string,
    ctx: unknown
): RuleResult<Extract<FrameIR, { frame: "discard" }>> {
    const unlessAt = lower.indexOf(UNLESS);
    const object = lower.slice("discard ".length, unlessAt);
    const rider = lower.slice(unlessAt + UNLESS.length + "you ".length);
    const counted = object.match(DISCARD_COUNT);
    const word = counted === null ? null : counted[1]!;
    const count =
        word === null ? null : word === "a" ? 1 : readNumberWord(word);
    // The noun agrees with the count: "a card", "two cards".
    if (count === null || count < 1 || object.endsWith("cards") !== count > 1)
        return fail(`"${object}" is not a count of cards`, object);
    const payment = readUnlessPayment(rider, ctx as RuleContext);
    if (!payment.ok) return payment;
    if (
        payment.value.kind !== "discard-card" ||
        Object.keys(payment.value.filter).length === 0
    )
        return fail(
            `"unless you ${rider}" — only a typed discard is a rider the discard frame reads`,
            rider
        );
    return ok({
        frame: "discard" as const,
        count,
        unless: payment.value,
    });
}

/**
 * CR 701.21a — one `sacrifice` member: "sacrifice <object>" (the controller)
 * or "<player> sacrifices <object>[ of their choice]" (the named player), with
 * the CR 118.12a rider "unless you <payment>" on a named permanent. `null`
 * when the member opens no sacrifice frame.
 */
function readSacrificeMember(
    lower: string,
    ctx: unknown
): RuleResult<FrameIR> | null {
    let player: PlayerRefIR;
    let rest: string;
    const imperative = lower.startsWith("sacrifice ");
    if (imperative) {
        player = { kind: "you" };
        rest = lower.slice("sacrifice ".length);
    } else {
        const head = lower.match(/^(.+?) (sacrifices?) (.+)$/);
        if (head === null) return null;
        const ref = playerRefRule.run(head[1]!, ctx);
        if (!ref.ok) return null;
        // The verb agrees with its subject: "you sacrifice", "each player
        // sacrifices" — a line that disagrees is one we have misread.
        const plural = ref.value.kind === "you";
        if ((head[2] === "sacrifice") !== plural)
            return fail(
                `"${head[1]} ${head[2]}" — the verb does not agree with its subject`,
                lower
            );
        player = ref.value;
        rest = head[3]!;
    }
    let unless: UnlessPaymentIR | OwnManaCostPaymentIR | undefined;
    const unlessAt = rest.indexOf(UNLESS);
    if (unlessAt !== -1) {
        const rider = rest.slice(unlessAt + UNLESS.length);
        // CR 118.12a — "[a player may do something else]": the payer this
        // frame reads is the controller ("you"), who also owns the loss;
        // "unless they pay" (Slow Motion) and "unless any player pays" (Icy
        // Prison) are payer classes it does not declare, refused by name.
        if (!rider.startsWith("you "))
            return fail(
                `"unless ${rider}" — only "unless you <payment>" is a rider the sacrifice frame reads`,
                rider
            );
        if (rider === OWN_MANA_COST_RIDER) {
            unless = { kind: "own-mana-cost" as const };
        } else {
            const payment = readUnlessPayment(
                rider.slice("you ".length),
                ctx as RuleContext
            );
            if (!payment.ok) return payment;
            // A typed discard ("unless you discard a land card") has no
            // fixture on this frame: it is the `discard` frame's payment
            // (issue #8589).
            if (
                payment.value.kind === "discard-card" &&
                Object.keys(payment.value.filter).length > 0
            )
                return fail(
                    `"unless ${rider}" — a typed discard is not a payment the sacrifice frame reads`,
                    rider
                );
            unless = payment.value;
        }
        rest = rest.slice(0, unlessAt);
    }
    if (!imperative && rest.endsWith(OF_THEIR_CHOICE))
        rest = rest.slice(0, -OF_THEIR_CHOICE.length);
    const object = readSacrificedObject(rest, ctx);
    if (!object.ok) return object;
    // Only the source (or the pronoun for it) is sacrificed unless paid for;
    // "sacrifice a creature unless …" is not a printed form.
    if (unless !== undefined && object.value.kind !== "named")
        return fail("only the source is sacrificed unless paid for", rest);
    // CR 202.1a — "its mana cost" is the sacrificed object's, read only when
    // that object is the source itself ("this creature"): the pronoun in
    // "sacrifice it unless you pay its mana cost" names an object the
    // payment cannot bind.
    if (
        unless?.kind === "own-mana-cost" &&
        (object.value.kind !== "named" || object.value.subject.kind !== "self")
    )
        return fail(
            `"${rest}" — only the source's own mana cost is a payment the sacrifice frame reads`,
            rest
        );
    // CR 701.21a — a named permanent is the controller's to sacrifice; the
    // player reference belongs to the edict ("target player sacrifices a
    // creature"), never to "target player sacrifices it".
    if (object.value.kind === "named" && player.kind !== "you")
        return fail(
            `"${rest}" is a named permanent — only its controller sacrifices it`,
            rest
        );
    return ok({
        frame: "sacrifice" as const,
        player,
        object: object.value,
        ...(unless === undefined ? {} : { unless }),
    });
}

/** CR 701.13a — "<player> exiles <object>", the verb agreeing with one player. */
const PLAYER_EXILES = /^(.+?) exiles (.+)$/;
/** CR 109.4 — whose permanents the player chooses among: their own. */
const THEY_CONTROL = /^(.+) (?:they control|that player controls)$/;
const FROM_THEIR_ZONE = /^(\S+) (.+) from their (hand|graveyard)$/;

/**
 * CR 701.13a — one `playerExiles` member. The permanents are read by the
 * sacrifice frame's own object reader, so an edict that exiles accepts exactly
 * what one that sacrifices does; its "they control" closes the phrase, or sits
 * before a superlative ("a creature they control with the greatest mana value
 * among creatures they control").
 */
function readPlayerExilesMember(
    lower: string,
    ctx: unknown
): RuleResult<Extract<FrameIR, { frame: "playerExiles" }>> {
    const head = lower.match(PLAYER_EXILES)!;
    const player = playerRefRule.run(head[1]!, ctx);
    if (!player.ok) return player;
    if (player.value.kind === "you")
        return fail('"you exiles" does not agree with its subject', lower);
    const cards = head[2]!.match(FROM_THEIR_ZONE);
    if (cards !== null) {
        const count = readNumberWord(cards[1]!);
        if (count === null || count < 1)
            return fail(`"${cards[1]}" is not a printed count`, cards[1]!);
        const phrase = `${cards[1]} ${cards[2]}`;
        const zone = cards[3] as "hand" | "graveyard";
        const bare = cards[2] === "card" || cards[2] === "cards";
        if (bare) {
            if ((cards[2] === "cards") !== count > 1)
                return fail(`"${phrase}" disagrees in number`, phrase);
            return ok({
                frame: "playerExiles" as const,
                player: player.value,
                object: { kind: "cards" as const, zone, count, phrase },
            });
        }
        const descriptor = descriptorRule.run(cards[2]!, ctx);
        if (!descriptor.ok) return descriptor;
        if ((descriptor.value.plural === true) !== count > 1)
            return fail(`"${phrase}" disagrees in number`, phrase);
        const filter = zoneChoiceFilterFromDescriptor(descriptor.value);
        if (!filter.ok) return filter;
        return ok({
            frame: "playerExiles" as const,
            player: player.value,
            object: {
                kind: "cards" as const,
                zone,
                count,
                filter: filter.value,
                phrase,
            },
        });
    }
    const ranked = head[2]!.match(SUPERLATIVE_TAIL);
    const owned = (ranked === null ? head[2]! : ranked[1]!).match(THEY_CONTROL);
    // "a creature with the greatest power among creatures they control": the
    // set says whose they are.
    if (owned === null && ranked === null)
        return fail(`"${head[2]}" does not say whose it is`, head[2]!);
    const object = readSacrificedObject(
        owned === null ? head[2]! : owned[1]! + head[2]!.slice(owned[0].length),
        ctx
    );
    if (!object.ok) return object;
    if (object.value.kind !== "chosen")
        return fail(`"${head[2]}" names no choice`, head[2]!);
    // CR 608.2c — "another creature they control" sets aside an object the text
    // named before, never the source, which is not among their permanents.
    if (object.value.filter.excludeSource === true)
        return fail(
            `"${head[2]}" sets aside an object not read here`,
            head[2]!
        );
    return ok({
        frame: "playerExiles" as const,
        player: player.value,
        object: object.value,
    });
}

/**
 * CR 701.23a — "search <player>'s graveyard, hand, and library for <any number
 * of|all> cards with that name and exile them". The player is an announced
 * one ("target player", "target opponent") or "its owner" — the owner of the
 * card an earlier frame of the chain exiled, whose name "that name" then is.
 * Fail-closed: "up to N" (one count shared by three zones, which no `choice`
 * spells), "the same name as <object>" and every other player phrase are
 * refused here.
 */
const SEARCH_ZONES_FOR_NAME =
    /^search (.+?)(?:'|’)s graveyard, hand, and library for (any number of|all) cards with that name and exile them$/;

function readSearchZonesForName(
    member: string,
    ctx: unknown
): Extract<FrameIR, { frame: "searchZonesForName" }> | { refused: string } {
    const match = member.match(SEARCH_ZONES_FOR_NAME);
    if (match === null)
        return {
            refused: `"${member}" is not a three-zone search for cards with that name, all of them exiled`,
        };
    const all = match[2] === "all";
    const phrase = member;
    if (match[1] === "its owner")
        return {
            frame: "searchZonesForName",
            player: { kind: "its-owner" },
            all,
            name: "exiled-card",
            phrase,
        };
    const player = playerRefRule.run(match[1]!, ctx);
    if (!player.ok || player.value.kind !== "target")
        return {
            refused: `"${match[1]}" is not an announced player whose zones the search reads`,
        };
    return {
        frame: "searchZonesForName",
        player: { kind: "player", ref: player.value },
        all,
        name: "chosen-name",
        phrase,
    };
}

/**
 * CR 701.23a — the quantity that opens the search's object: how many cards,
 * whether the count is a range, and the noun phrase left for the descriptor.
 * A count word that is not one ("exactly two", "that many", "X") is refused by
 * name — a count the engine would have to invent is a card that resolves and
 * does nothing. "up to one" is refused too: no corpus card prints it, and
 * reading it would make "up to" and "a" two spellings of one class.
 */
function readSearchQuantity(rest: string):
    | {
          readonly count: number | "X";
          readonly upTo: boolean;
          readonly noun: string;
      }
    | { readonly refused: string } {
    const one = rest.match(SEARCH_ONE);
    if (one !== null) return { count: 1, upTo: false, noun: one[2]! };
    const upTo = rest.match(SEARCH_UP_TO);
    if (upTo !== null) {
        // CR 107.3 — "up to X": a range whose ceiling is X, the source's
        // announced X or the one a "where X is …" tail defines.
        if (upTo[1] === "X") return { count: "X", upTo: true, noun: upTo[2]! };
        const n = readNumberWord(upTo[1]!);
        if (n === null || n < 2)
            return {
                refused: `"up to ${upTo[1]}" is not a count of two or more`,
            };
        return { count: n, upTo: true, noun: upTo[2]! };
    }
    const anyNumber = rest.match(SEARCH_ANY_NUMBER);
    if (anyNumber !== null)
        return { count: ANY_NUMBER, upTo: true, noun: anyNumber[1]! };
    const x = rest.match(SEARCH_X);
    if (x !== null) return { count: "X", upTo: false, noun: x[1]! };
    const counted = rest.match(SEARCH_COUNT);
    const n = counted === null ? null : readNumberWord(counted[1]!);
    if (counted !== null && n !== null && n >= 2)
        return { count: n, upTo: false, noun: counted[2]! };
    return {
        refused: `"${rest}" is not a quantity class the search frame reads ("a", "an", a count of two or more, "up to N", "any number of")`,
    };
}

/** "basic Plains card or a creature card with mana value 1 or less": two
 *  whole descriptions, the second with its own article. */
const EITHER_CARD = /^(.+? card) or an? (.+)$/;

/**
 * CR 701.23a — a search whose description is one of two: each side is read on
 * its own, so its restrictions bind only itself, and the pair lowers to
 * `EffectCardFilter.any`.
 */
function readEitherCard(
    first: string,
    second: string,
    ctx: unknown
): RuleResult<EffectCardFilter> {
    const clauses: EffectCardFilter[] = [];
    for (const noun of [first, second]) {
        const descriptor = descriptorRule.run(noun, ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail(`"${noun}" is not one card`, noun);
        const filter = librarySearchFilterFromDescriptor(descriptor.value);
        if (!filter.ok) return filter;
        // CR 107.3 — the announced-X gate reads the top of the filter only.
        if (typeof filter.value.manaValueAtMost === "object")
            return fail(`"${noun}" bounds one side by X`, noun);
        clauses.push(filter.value);
    }
    return ok({ any: clauses });
}

/**
 * CR 208.1 — "a creature card with power 2 or less" / "with toughness 2 or
 * less": the library card's printed value bounded from above, lowered to
 * `EffectCardFilter.powerAtMost` / `toughnessAtMost` on top of the rest of the
 * description. A floor or an exact value is no ceiling and is refused by name;
 * a bound on either value (`powerOrToughnessFilter`) never reaches here.
 */
function searchFilterWithStatCeilings(
    descriptor: DescriptorIR
): RuleResult<EffectCardFilter> {
    const { powerFilter, toughnessFilter, ...rest } = descriptor;
    for (const [word, bound] of [
        ["power", powerFilter],
        ["toughness", toughnessFilter],
    ] as const) {
        if (
            bound !== undefined &&
            (bound.min !== undefined || bound.max === undefined)
        )
            return fail(
                `a library search bounds ${word} from above only ("with ${word} N or less")`,
                `${word}Filter`
            );
    }
    const filter = librarySearchFilterFromDescriptor(rest);
    if (!filter.ok) return filter;
    return ok({
        ...filter.value,
        ...(powerFilter?.max !== undefined && { powerAtMost: powerFilter.max }),
        ...(toughnessFilter?.max !== undefined && {
            toughnessAtMost: toughnessFilter.max,
        }),
    });
}

/**
 * CR 701.23a — the argument of a `search` frame: "<quantity> <descriptor>"
 * after "search <library> for ". Shared by the imperative member ("Search your
 * library for …") and the third-person one a per-player sentence prints ("its
 * controller searches their library for …", `actedOnControllers.ts`).
 */
export function readSearchFrame(
    rest: string,
    ctx: unknown
): Extract<FrameIR, { frame: "search" }> | { readonly refused: string } {
    const quantity = readSearchQuantity(rest);
    if ("refused" in quantity) return quantity;
    const { count, upTo } = quantity;
    // CR 201.2 — "a card named <Name>": the name is split off before the
    // descriptor reads the noun, and joins the filter after it.
    const named = quantity.noun.match(NAMED);
    const either =
        named === null && count === 1 && !upTo
            ? quantity.noun.match(EITHER_CARD)
            : null;
    let filter: RuleResult<EffectCardFilter>;
    if (either !== null) {
        filter = readEitherCard(either[1]!, either[2]!, ctx);
    } else {
        const descriptor = descriptorRule.run(
            named === null ? quantity.noun : named[1]!,
            ctx
        );
        if (!descriptor.ok) return { refused: descriptor.reason };
        if ((descriptor.value.plural === true) !== (count === "X" || count > 1))
            return {
                refused: `"${rest}" pairs the quantity with the wrong number`,
            };
        filter = searchFilterWithStatCeilings(descriptor.value);
    }
    if (!filter.ok) return { refused: filter.reason };
    if (named !== null && NAME_LIST.test(named[2]!))
        return {
            refused: `"named ${named[2]}" names more than one card name — a search filter carries one name (CR 201.2)`,
        };
    if (
        named !== null &&
        named[2]!.includes(SELF_MARKER) &&
        named[2] !== SELF_MARKER
    )
        return {
            refused: `"named ${named[2]}" puts the card's own name beside other words — not a name any card prints`,
        };
    return {
        frame: "search",
        filter:
            named === null
                ? filter.value
                : { ...filter.value, name: named[2]! },
        phrase: rest,
        count,
        upTo,
    };
}

/** CR 205.1b — "<object> becomes an artifact in addition to its other
 *  types[ <duration>]" (issue #3725). */
const ADD_CARD_TYPE =
    /^(.+?) becomes an artifact in addition to its other types(?: (until .+))?$/i;

/**
 * CR 205.1b + CR 611.2a (issue #3725) — the `addCardType` frame: ONE object
 * (an announced target, the source, an anaphor), read exactly as the subtype
 * add's subject is, and an optional printed duration.
 */
function readAddCardTypeFrame(
    lower: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "addCardType" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const [, named, until] = lower.match(ADD_CARD_TYPE)!;
    const subject =
        named === "it"
            ? ok({ kind: "that-creature" } as SubjectIR)
            : subjectRule.run(named!, ctx);
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (subject.value.kind === "mass")
        return {
            refused: `"${named}" — a group's card-type add is not read`,
        };
    if (until === undefined)
        return {
            frame: "addCardType",
            subject: subject.value,
            cardType: "Artifact",
        };
    const duration = durationRule.run(until, ctx);
    if (!duration.ok) return { refused: duration.reason, failure: duration };
    return {
        frame: "addCardType",
        subject: subject.value,
        cardType: "Artifact",
        duration: duration.value,
    };
}

/** CR 612.1 — "change the text of <object> by replacing all instances of
 *  <families>[ <duration>]" (issue #2763). Each family is spelled exactly. */
const CHANGE_TEXT =
    /^change the text of (.+?) by replacing all instances of (one color word with another|one basic land type with another|one color word with another or one basic land type with another)(?: (until .+))?$/i;

/**
 * CR 612.1 + CR 611.2a (issue #2763) — the `changeText` frame: ONE object (an
 * announced target, the source, an anaphor) and the word families the line
 * names. A family it does not spell (creature types, Artificial Evolution) is
 * no match, so the line stays refused.
 */
function readChangeTextFrame(
    lower: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "changeText" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const match = lower.match(CHANGE_TEXT);
    if (match === null)
        return {
            refused: `"${lower}" — only colour words and basic land types are replaced`,
        };
    const [, named, families, until] = match;
    const subject =
        named === "it"
            ? ok({ kind: "that-creature" } as SubjectIR)
            : subjectRule.run(named!, ctx);
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (subject.value.kind === "mass")
        return { refused: `"${named}" — a group's text change is not read` };
    const kinds: ("color-word" | "land-type")[] = [];
    if (families!.includes("color word")) kinds.push("color-word");
    if (families!.includes("basic land type")) kinds.push("land-type");
    if (until === undefined)
        return { frame: "changeText", subject: subject.value, kinds };
    const duration = durationRule.run(until, ctx);
    if (!duration.ok) return { refused: duration.reason, failure: duration };
    return {
        frame: "changeText",
        subject: subject.value,
        kinds,
        duration: duration.value,
    };
}

/** CR 611.2b + CR 122.1 — the basic land type a land has besides its own while a
 *  counter stays on it, said of the land the sentence before it targeted. */
const LAND_TYPE_WHILE_COUNTER =
    /^(?:it's|that land is) an? (\S+) in addition to its other types for as long as it has an? ([a-z]+) counter on it$/i;

const ADD_SUBTYPE =
    /^(?:(.+?) (becomes|is)|(it)'s) an? (\S+) in addition to its other types$/i;

/**
 * CR 205.1b + CR 205.3m — the `addSubtype` frame. The added subtype must be a
 * creature type: a land or artifact type lands on a recipient this frame has
 * not been shown (CR 205.3d), and "an artifact" is a card type, not a subtype.
 *
 * A LATER sentence's "It" is the same referent as its "that creature" —
 * CR 608.2c, the object the sentence before it named — and is read as that
 * subject, so the lowering's one antecedent walk answers for both. `subjectRule`
 * keeps the capitalised word unread for every other verb. "<subject> is a …"
 * is read on "that creature" only: on the source it is a static ability, the
 * static slot's to read.
 */
function readAddSubtypeFrame(
    lower: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "addSubtype" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const landType = lower.match(LAND_TYPE_WHILE_COUNTER);
    if (landType !== null) {
        const [, type, counterKind] = landType;
        // CR 205.3i — a basic land type, so a creature type ("a green
        // Dinosaur … for as long as") stays another clause.
        if (!BASIC_LAND_SUBTYPE_ORDER.includes(type!))
            return {
                refused: `"${type}" is not a basic land type (CR 205.3i)`,
            };
        return {
            frame: "addSubtype",
            subject: { kind: "announced-pronoun" },
            subtype: type!,
            whileCounter: counterKind!,
        };
    }
    const parts = lower.match(ADD_SUBTYPE);
    if (parts === null)
        return { refused: `"${lower}" keeps no basic land type by a counter` };
    const [, named, verb, contraction, subtype] = parts;
    if (!CREATURE_SUBTYPES.has(subtype!))
        return { refused: `"${subtype}" is not a creature type (CR 205.3m)` };
    if (contraction !== undefined || named === "it")
        return {
            frame: "addSubtype",
            subject: { kind: "that-creature" },
            subtype: subtype!,
        };
    const subject = subjectRule.run(named!, ctx);
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (verb === "is" && subject.value.kind !== "that-creature")
        return {
            refused: `"${named} is a ${subtype}" is not a one-shot subtype grant`,
        };
    return {
        frame: "addSubtype",
        subject: subject.value,
        subtype: subtype!,
    };
}

/** CR 122.8 — "put its / those counters on <object>". */
const PUT_DEPARTED_COUNTERS = /^put (?:its|those) counters on (.+)$/i;

/** CR 122.5 — "move all counters from <object> onto <object>". */
const MOVE_ALL_COUNTERS = /^move all counters from (.+?) onto (.+)$/i;

/** CR 122.5 / 122.8 (issue #11428) — the `moveCounters` frame's two forms;
 *  both objects are the shared `subjectRule`'s. */
function readMoveCountersFrame(
    lower: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "moveCounters" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const put = lower.match(PUT_DEPARTED_COUNTERS);
    if (put !== null) {
        const onto = subjectRule.run(put[1]!, ctx);
        if (!onto.ok) return { refused: onto.reason, failure: onto };
        return { frame: "moveCounters", from: "departed", onto: onto.value };
    }
    const move = lower.match(MOVE_ALL_COUNTERS);
    if (move === null)
        return { refused: `"${lower}" is not a counter move this frame reads` };
    const from = subjectRule.run(move[1]!, ctx);
    if (!from.ok) return { refused: from.reason, failure: from };
    const onto = subjectRule.run(move[2]!, ctx);
    if (!onto.ok) return { refused: onto.reason, failure: onto };
    return { frame: "moveCounters", from: from.value, onto: onto.value };
}

const LOSE_ABILITY = /^(.+?) (loses|lose) (.+?)(?: (until .+))?$/i;

/**
 * CR 109.5 + CR 102.2 — the group a keyword loss names: "<plural> your
 * opponents control" is the opponents' side (`opponentsPluralRule`, read here
 * and nowhere else the group subject is), anything else the plain group
 * subject.
 */
function opponentsGroup(named: string, ctx: unknown): RuleResult<SubjectIR> {
    if (!/ your opponents control$/.test(named))
        return groupSubject(named, ctx);
    const mass = opponentsPluralRule.run(named, ctx);
    return mass.ok
        ? ok({ kind: "mass" as const, ...mass.value } as SubjectIR)
        : mass;
}

/**
 * CR 613.1f + CR 611.2a (issue #2125) — the `loseAbility` frame. The singular
 * verb reads ONE object exactly as the keyword grant does (an announced
 * target, the source, an anaphor, the Aura's host); the plural verb reads a
 * GROUP, and only with a printed duration — a timeless group loss is a static
 * ability ("Creatures your opponents control lose flying"), the static
 * slot's to read. Only the group's verb reads a keyword PAIR ("lose hexproof
 * and indestructible until end of turn"): the singular object's pair is a
 * form no card prints, refused.
 */
function readLoseAbilityFrame(
    lower: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "loseAbility" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const [, named, verb, word, until] = lower.match(LOSE_ABILITY)!;
    // A keyword whose own name holds "and" ("daybound and nightbound") is
    // read whole before the span is split into a pair.
    const whole = word!.toLowerCase();
    const words = keywordVocabulary().has(whole)
        ? [whole]
        : whole.split(" and ");
    const abilities: string[] = [];
    for (const each of words) {
        const keyword = keywordVocabulary().get(each);
        if (keyword === undefined)
            return { refused: `"${each}" is not a Mechanics Registry keyword` };
        if (abilities.includes(keyword.ability))
            return { refused: `"${word}" names one keyword twice` };
        abilities.push(keyword.ability);
    }
    const plural = verb!.toLowerCase() === "lose";
    if (plural && until === undefined)
        return {
            refused: `"${named} lose ${word}" with no duration is a static ability`,
        };
    if (!plural && abilities.length > 1)
        return {
            refused: `"${named} loses ${word}" — only a group's loss reads a keyword pair`,
        };
    const subject = plural
        ? opponentsGroup(named!, ctx)
        : (hostSubject(named!, ctx) ?? subjectRule.run(named!, ctx));
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (plural !== (subject.value.kind === "mass"))
        return {
            refused: `"${named} ${verb}" — the verb's number disagrees with its subject`,
        };
    if (until === undefined)
        return {
            frame: "loseAbility",
            subject: subject.value,
            abilities,
        };
    const duration = durationRule.run(until, ctx);
    if (!duration.ok) return { refused: duration.reason, failure: duration };
    return {
        frame: "loseAbility",
        subject: subject.value,
        abilities,
        duration: duration.value,
    };
}

/**
 * CR 712.11a — one `exileReturnTransformed` member, or why it is refused. A
 * control wording the shape does not name, or a possessive disagreeing with
 * the returned pronoun, refuses rather than falling to the owner default.
 */
function readExileReturnTransformed(
    lower: string
):
    | Extract<FrameIR, { frame: "exileReturnTransformed" }>
    | { readonly refused: string } {
    const m = lower.match(EXILE_RETURN_TRANSFORMED);
    if (m === null)
        return {
            refused: `"${lower}" — not a return wording this frame reads`,
        };
    const [, exiled, delayed, returned, control] = m;
    const subject = isSelfPhrase(exiled!)
        ? ("self" as const)
        : /^(?:it|him|her)$/.test(exiled!)
          ? ("pronoun" as const)
          : null;
    if (subject === null)
        return {
            refused: `"${exiled}" — only the card itself returns transformed`,
        };
    if (control !== "your" && control !== OWNER_POSSESSIVE[returned!])
        return { refused: `"${returned}" does not agree with "${control}"` };
    return {
        frame: "exileReturnTransformed",
        subject,
        control: control === "your" ? "you" : "owner",
        ...(delayed !== undefined
            ? { delayed: "next-end-of-combat" as const }
            : {}),
    };
}

/**
 * CR 702.11c / 702.11d / 702.11f — the keywords "You and permanents you
 * control gain <keyword>" grants, as the registry rows a permanent's grant is
 * censused against: plain hexproof, or one "hexproof from <colour>" per
 * quality. `null` when the registry or the quality parser cannot name one.
 */
function playerAndPermanentsKeywords(
    keyword: string,
    ctx: unknown
): readonly KeywordIR[] | null {
    if (keyword === "hexproof") {
        const row = keywordVocabulary().get("hexproof");
        return row === undefined ? null : [row];
    }
    const read = hexproofFromKeywordsRule.run(keyword, ctx);
    return read.ok ? read.value : null;
}

/**
 * Read one member of the chain. Returns the frames it adds (a member may add
 * two: "shuffle and put that card on top"), the reveal it attaches to the
 * last search (`reveal`), or the reason it is refused. `null` when the member
 * opens no frame at all — the caller decides whether that fails the chain.
 */
/**
 * CR 701.20a + CR 400.7 — the `revealUntilToZone` frame: the subject (a
 * player reference, or the imperative's "you"), the stop (a card of the
 * `REVEAL_UNTIL_FILTERS` table, one or a printed count of them) and the
 * zone every revealed card goes to. The pronouns agree with the subject: a
 * named player's walk says "their … they … puts", the controller's "your …
 * you … put".
 */
function readRevealUntilToZone(
    member: string,
    ctx: unknown
):
    | Extract<FrameIR, { frame: "revealUntilToZone" }>
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const named = member.match(REVEAL_UNTIL_TO_ZONE_PLAYER);
    const own = named === null ? member.match(REVEAL_UNTIL_TO_ZONE_YOU) : null;
    if (named === null && own === null)
        return {
            refused: `"${member}" — the walk's pronouns do not agree with its player, or its destination is not a graveyard or a hand`,
        };
    let player: PlayerRefIR = { kind: "you" };
    if (named !== null && named[1] === "its controller")
        // CR 109.4 + CR 608.2h — the controller of the object the sentence
        // before acted on; the lowering reads it off that sentence.
        player = { kind: "acted-on-controller", noun: "it" };
    else if (named !== null) {
        const read = playerRefRule.run(named[1]!, ctx);
        if (!read.ok) return { refused: read.reason, failure: read };
        if (read.value.kind === "you")
            return { refused: `"${member}" — "you" takes "your", not "their"` };
        player = read.value;
    }
    const stop = named !== null ? named[2]! : own![1]!;
    const to = (named !== null ? named[3]! : own![2]!) as "graveyard" | "hand";
    const single = REVEAL_UNTIL_FILTERS.get(stop);
    if (single !== undefined)
        return {
            frame: "revealUntilToZone",
            player,
            filter: single,
            count: 1,
            to,
        };
    const plural = stop.match(REVEAL_UNTIL_PLURAL_STOP);
    const count = plural === null ? null : readNumberWord(plural[1]!);
    const filter =
        plural === null
            ? undefined
            : REVEAL_UNTIL_FILTERS.get(`a ${plural[2]} card`);
    if (count === null || count < 2 || filter === undefined)
        return {
            refused: `"${stop}" is not a stop this walk reads (a card of the filter table, one or a printed count)`,
        };
    return { frame: "revealUntilToZone", player, filter, count, to };
}

function readMember(
    member: string,
    ctx: unknown,
    referent: Referent | null,
    lastSearch: Extract<FrameIR, { frame: "search" }> | null
):
    | {
          readonly frames: readonly FrameIR[];
          readonly referent: Referent | null;
      }
    | { readonly reveal: PronounIR }
    | { readonly refused: string; readonly failure?: RuleResult<never> }
    | null {
    const lower = member[0]!.toLowerCase() + member.slice(1);

    // CR 701.3a + CR 608.2c — the permanent a cloak put onto the battlefield
    // is named by "attach this Equipment to it" and by no other member: every
    // other reader's pronoun means a FIND, and would bind the wrong object.
    if (opensFrame("attachToEntered", lower)) {
        if (referent?.entered !== true)
            return {
                refused: `"${member}" — "it" names no permanent an earlier frame put onto the battlefield`,
            };
        const source = (ctx as ParseContext).typeLine;
        if (
            !source.subtypes.includes("Equipment") ||
            source.types.includes("Creature")
        )
            return {
                refused: `"${member}" — only a noncreature Equipment's attach is read (CR 301.5)`,
            };
        return { frames: [{ frame: "attachToEntered" }], referent };
    }
    if (referent?.entered === true)
        return {
            refused: `"${member}" follows a cloak, whose permanent only "attach this Equipment to it" names`,
        };

    if (VERB_FRAMES[0]!.opens.test(lower)) {
        const search = readSearchFrame(
            lower.slice("search your library for ".length),
            ctx
        );
        if ("refused" in search) return search;
        return {
            frames: [search],
            referent: {
                plural: search.count === "X" || search.count > 1,
                consumed: false,
            },
        };
    }

    if (opensFrame("searchZonesForName", lower)) {
        const read = readSearchZonesForName(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }

    if (opensFrame("exileReturnTransformed", lower)) {
        const read = readExileReturnTransformed(lower);
        return "refused" in read ? read : { frames: [read], referent };
    }

    // CR 122.5 / 122.8 — read before the `moveZone` frame, whose "put"
    // opener would otherwise take "put its counters on …" for a zone move.
    if (opensFrame("moveCounters", lower)) {
        const read = readMoveCountersFrame(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }

    const reveal = lower.match(REVEAL);
    if (reveal !== null) {
        const pronoun = reveal[1] as PronounIR;
        if (referent === null)
            return {
                refused: `"${pronoun}" names a card no frame before it found`,
            };
        const disagreement = agreeing(pronoun, referent);
        if (disagreement !== null) return { refused: disagreement };
        if (lastSearch === null || lastSearch.reveal !== undefined)
            return {
                refused:
                    '"reveal" follows no search, or a search already revealed',
            };
        return { reveal: pronoun };
    }

    const shuffleTop = lower.match(SHUFFLE_AND_TOP);
    if (shuffleTop !== null) {
        const pronoun = shuffleTop[1] as PronounIR;

        if (referent === null)
            return {
                refused: `"${pronoun}" names a card no frame before it found`,
            };
        const disagreement = agreeing(pronoun, referent);
        if (disagreement !== null) return { refused: disagreement };
        if (referent.consumed)
            return {
                refused: `"put ${pronoun} on top" moves a card an earlier frame already put somewhere`,
            };
        return {
            frames: [
                { frame: "shuffle", player: "you" },
                {
                    frame: "moveZone",
                    object: { kind: "pronoun", pronoun },
                    to: { zone: "library", owner: "you", position: "top" },
                    tapped: false,
                    phrase: lower,
                },
            ],
            referent: { ...referent, consumed: true },
        };
    }

    const move = readMoveMember(lower, ctx, referent);
    if (move !== null) {
        // A sub-grammar's refusal (a target phrase, a descriptor) keeps its
        // own fragment and trace, as it did under the sentence table.
        if (!move.ok) return { refused: move.reason, failure: move };
        if (move.value.object.kind === "pronoun") {
            if (referent!.consumed)
                return {
                    refused: `"${move.value.phrase}" moves a card an earlier frame already put somewhere`,
                };
            return {
                frames: [move.value],
                referent: { ...referent!, consumed: true },
            };
        }
        return { frames: [move.value], referent };
    }

    if (lower === "shuffle")
        return { frames: [{ frame: "shuffle", player: "you" }], referent };
    if (THAT_PLAYER_SHUFFLES.test(lower))
        return {
            frames: [{ frame: "shuffle", player: "that-player" }],
            referent,
        };
    if (opensFrame("discard", lower)) {
        const read = readDiscardMember(lower, ctx);
        if (!read.ok) return { refused: read.reason, failure: read };
        return { frames: [read.value], referent };
    }

    if (opensFrame("playerExiles", lower)) {
        const read = readPlayerExilesMember(lower, ctx);
        // The refusal names the whole member, as the sacrifice frame's does.
        if (!read.ok) return { refused: read.reason };
        return { frames: [read.value], referent };
    }

    const sacrifice = readSacrificeMember(lower, ctx);
    if (sacrifice !== null) {
        // The refusal names the WHOLE member, whatever sub-grammar refused
        // inside it: the gap keys the retired kinds' backlog issues claim
        // stay where the refusal tables pin them (`playerEdict.test.ts`).
        if (!sacrifice.ok) return { refused: sacrifice.reason };
        // CR 608.2c — behind a find, "it" is the card the chain found (the
        // nearest antecedent), which this frame does not read: the source's
        // pronoun is the only "it" it sacrifices, so the member is refused
        // rather than read as the source.
        if (
            referent !== null &&
            sacrifice.value.frame === "sacrifice" &&
            sacrifice.value.object.kind === "named" &&
            sacrifice.value.object.subject.kind === "pronoun"
        )
            return {
                refused: `"${member}" — "it" names the card an earlier frame found; the sacrifice frame reads only the source's pronoun`,
            };
        // A sacrifice produces no referent a later frame could name: the
        // pronoun rule binds the LAST find, and this is not one.
        return { frames: [sacrifice.value], referent };
    }
    if (opensFrame("protectionFromEverything", lower)) {
        // CR 702.16j — the Op's span is "until your next turn", fixed: any
        // other duration is a different effect.
        if (lower !== PROTECTION_FROM_EVERYTHING)
            return {
                refused: `"${member}" — only "you gain protection from everything until your next turn" is read`,
            };
        return {
            frames: [{ frame: "protectionFromEverything" }],
            referent,
        };
    }
    if (opensFrame("spellCounterImmunity", lower)) {
        if (lower !== SPELL_COUNTER_IMMUNITY)
            return {
                refused: `"${member}" — only "spells you control can't be countered this turn" is read`,
            };
        return { frames: [{ frame: "spellCounterImmunity" }], referent };
    }
    if (opensFrame("playerKeyword", lower) && lower.startsWith("you and ")) {
        const compound = lower.match(PLAYER_AND_PERMANENTS_KEYWORD);
        if (compound === null)
            return {
                refused: `"${member}" — only "you and permanents you control gain hexproof[ from <colour>] until end of turn" is read`,
            };
        const keywords = playerAndPermanentsKeywords(compound[1]!, ctx);
        if (keywords === null)
            return {
                refused: `"${member}" — "${compound[1]}" is not a hexproof the engine can name (CR 702.11d)`,
            };
        // CR 611.2c — two recipients, one keyword list: the player, and the
        // permanents they control as the effect begins.
        return {
            frames: [
                {
                    frame: "playerKeyword",
                    keywords: keywords.map((k) => k.ability),
                },
                { frame: "controlledPermanentsKeyword", keywords },
            ],
            referent,
        };
    }
    if (opensFrame("playerKeyword", lower)) {
        const gained = lower.match(PLAYER_KEYWORD);
        if (gained === null)
            return {
                refused: `"${member}" — only "you gain shroud / hexproof / hexproof from <colour> until end of turn" is read`,
            };
        const keywords =
            gained[2] === undefined
                ? [gained[1]!]
                : [gained[2], gained[3]]
                      .filter((c): c is string => c !== undefined)
                      .map((color) => `hexproof from ${color}`);
        return {
            frames: [{ frame: "playerKeyword", keywords }],
            referent,
        };
    }
    if (opensFrame("extraTurn", lower)) {
        // CR 500.7 — "after this one" ends the instruction: a count or a
        // rider on the turn is a different effect.
        const taken = lower.match(EXTRA_TURN);
        if (taken === null)
            return {
                refused: `"${member}" — only "take an extra turn after this one" is read`,
            };
        const player = playerRefRule.run(
            taken[2] === undefined ? "you" : taken[2].replace(/ takes?$/, ""),
            ctx
        );
        if (!player.ok) return { refused: player.reason, failure: player };
        return {
            frames: [{ frame: "extraTurn", player: player.value }],
            referent,
        };
    }
    if (opensFrame("controlNextTurn", lower)) {
        // CR 724.1 — "during that player's next turn" ends the instruction:
        // another duration (CR 724.2) is a different effect.
        const controlled = lower.match(CONTROL_NEXT_TURN);
        if (controlled === null)
            return {
                refused: `"${member}" — only "you control target player during that player's next turn" is read`,
            };
        const player = playerRefRule.run(controlled[1]!, ctx);
        if (!player.ok) return { refused: player.reason, failure: player };
        return {
            frames: [{ frame: "controlNextTurn", player: player.value }],
            referent,
        };
    }
    if (opensFrame("extraCombat", lower)) {
        if (!EXTRA_COMBAT.test(lower))
            return {
                refused: `"${member}" — only "After this phase, there is an additional combat phase" is read`,
            };
        return { frames: [{ frame: "extraCombat" }], referent };
    }
    if (opensFrame("skipNextTurn", lower)) {
        const skipped = lower.match(SKIP_NEXT_TURNS);
        const count =
            skipped?.[1] === undefined ? 1 : readNumberWord(skipped[1]);
        if (skipped === null || count === null || (skipped[1] && count < 2))
            return {
                refused: `"${member}" — only "you skip your next turn" and "you skip your next <N> turns" are read`,
            };
        return {
            frames: [
                count === 1
                    ? { frame: "skipNextTurn" }
                    : { frame: "skipNextTurn", count },
            ],
            referent,
        };
    }
    if (opensFrame("restrictLifeGain", lower)) {
        const locked = lower.match(RESTRICT_LIFE_GAIN);
        if (locked === null)
            return {
                refused: `"${member}" — only "<player> can't gain life for the rest of the game" and "<player> can't gain life this turn" are read`,
            };
        const duration = locked[2] === "this turn" ? "turn" : undefined;
        const sweep = LIFE_GAIN_LOCK_SWEEPS.get(locked[1]!);
        const player =
            sweep === undefined
                ? playerRefRule.run(locked[1]!, ctx)
                : ({ ok: true, value: sweep } as const);
        if (!player.ok) return { refused: player.reason, failure: player };
        return {
            frames: [
                {
                    frame: "restrictLifeGain",
                    player: player.value,
                    ...(duration === undefined ? {} : { duration }),
                },
            ],
            referent,
        };
    }
    if (opensFrame("empowerJace", lower)) {
        const empower = lower.match(EMPOWER_JACE);
        if (empower === null)
            return {
                refused: `"${member}" — only "Empower Jace N" and "Empower Jace X, where X is <quantity>" are read`,
            };
        let count: AmountIR | null;
        if (empower[2] === undefined) count = readAmount(empower[1]!);
        else {
            // CR 107.3 — only the head's own X is bound by the tail.
            if (empower[1]!.toLowerCase() !== "x")
                return {
                    refused: `"${member}" — a "where X is" tail defines an X the head prints`,
                };
            const tail = whereXAmount(empower[2], ctx);
            if (!tail.ok) return { refused: tail.reason, failure: tail };
            if (tail.value.kind !== "counted")
                return {
                    refused: `"${member}" — only a counted set defines the X`,
                };
            count = tail.value;
        }
        if (
            count === null ||
            count.kind === "x" ||
            count.kind === "event-amount"
        )
            return {
                refused: `"${member}" — only a printed count or a counted X is read`,
            };
        return { frames: [{ frame: "empowerJace", count }], referent };
    }
    if (opensFrame("skipDrawStepThisTurn", lower))
        return { frames: [{ frame: "skipDrawStepThisTurn" }], referent };
    if (opensFrame("grantExtraLandDrops", lower)) {
        const upTo = lower.match(EXTRA_LAND_DROPS_THIS_TURN)?.[1];
        const count = upTo === undefined ? 1 : readNumberWord(upTo);
        if (count === null) return { refused: `"${upTo}" is not a count` };
        return { frames: [{ frame: "grantExtraLandDrops", count }], referent };
    }
    if (opensFrame("grantOutsideGamePlays", lower))
        return { frames: [{ frame: "grantOutsideGamePlays" }], referent };
    if (opensFrame("preventAllCombatDamage", lower))
        return { frames: [{ frame: "preventAllCombatDamage" }], referent };
    if (opensFrame("preventNextDamageDivided", lower))
        return {
            frames: [
                {
                    frame: "preventNextDamageDivided",
                    amount: Number(lower.match(/\d+/)![0]),
                },
            ],
            referent,
        };
    if (opensFrame("grantCastTiming", lower))
        return {
            frames: [{ frame: "grantCastTiming", cardType: "Sorcery" }],
            referent,
        };
    if (opensFrame("vote", lower)) {
        const vote = lower.match(VOTE_FOR);
        if (vote === null)
            return {
                refused: `"${member}" — only a vote for "a <permanent>" is read (an option vote names no object, CR 701.38b)`,
            };
        const descriptor = descriptorRule.run(vote[2]!, ctx);
        if (!descriptor.ok)
            return { refused: descriptor.reason, failure: descriptor };
        const candidates = voteCandidates(descriptor.value);
        if (typeof candidates === "string") return { refused: candidates };
        return {
            frames: [{ frame: "vote", candidates, phrase: vote[1]! }],
            referent,
        };
    }
    if (opensFrame("becomeMonarch", lower)) {
        if (lower !== BECOME_MONARCH)
            return {
                refused: `"${member}" — only the bare "You become the monarch" is read`,
            };
        return { frames: [{ frame: "becomeMonarch" }], referent };
    }
    if (opensFrame("ringTempts", lower)) {
        if (lower !== RING_TEMPTS)
            return {
                refused: `"${member}" — only the bare "The Ring tempts you" is read`,
            };
        return { frames: [{ frame: "ringTempts" }], referent };
    }
    if (opensFrame("manifestDread", lower)) {
        if (lower !== MANIFEST_DREAD)
            return {
                refused: `"${member}" — only the bare "Manifest dread" is read`,
            };
        return { frames: [{ frame: "manifestDread" }], referent };
    }
    if (opensFrame("cloak", lower)) {
        if (lower !== CLOAK_TOP)
            return {
                refused: `"${member}" — only "Cloak the top card of your library" is read`,
            };
        // CR 608.2c — a find still in scope would be shadowed by the cloaked
        // permanent, and its pronoun bound to the wrong object.
        if (referent !== null)
            return {
                refused: `"${member}" follows a frame whose card a later pronoun could still name`,
            };
        return {
            frames: [{ frame: "cloak" }],
            referent: { plural: false, consumed: false, entered: true },
        };
    }
    if (opensFrame("proliferate", lower)) {
        if (lower !== PROLIFERATE)
            return {
                refused: `"${member}" — only the bare "Proliferate" is read`,
            };
        return { frames: [{ frame: "proliferate" }], referent };
    }
    if (opensFrame("learn", lower)) {
        if (lower !== LEARN)
            return {
                refused: `"${member}" — only the bare "Learn" is read`,
            };
        return { frames: [{ frame: "learn" }], referent };
    }
    if (opensFrame("forage", lower)) {
        if (lower !== FORAGE)
            return {
                refused: `"${member}" — only the bare "Forage" is read`,
            };
        return { frames: [{ frame: "forage" }], referent };
    }
    if (opensFrame("winGame", lower)) {
        if (lower !== WIN_GAME)
            return {
                refused: `"${member}" — only the bare "You win the game" is read`,
            };
        return { frames: [{ frame: "winGame" }], referent };
    }
    if (opensFrame("loseGame", lower)) {
        if (lower !== LOSE_GAME)
            return {
                refused: `"${member}" — only the bare "You lose the game" is read`,
            };
        return { frames: [{ frame: "loseGame" }], referent };
    }
    if (opensFrame("pay", lower)) {
        const pay = lower.match(PAY_MANA);
        if (pay === null)
            return {
                refused: `"${member}" — only a payment of mana pips is read`,
            };
        const read = readManaCost(pay[1]!);
        if (!read.ok) return { refused: read.reason };
        return {
            frames: [{ frame: "pay", mana: read.cost, phrase: pay[1]! }],
            referent,
        };
    }
    if (opensFrame("monstrosity", lower)) {
        const count = readNumberWord(lower.match(MONSTROSITY)![1]!);
        if (count === null)
            return {
                refused: `"${member}" — only a printed count is read ("Monstrosity X" names its X elsewhere)`,
            };
        return { frames: [{ frame: "monstrosity", count }], referent };
    }
    if (opensFrame("adapt", lower)) {
        const count = readNumberWord(lower.match(ADAPT)![1]!);
        if (count === null)
            return {
                refused: `"${member}" — only a printed count is read`,
            };
        return { frames: [{ frame: "adapt", count }], referent };
    }
    if (opensFrame("doubleCounters", lower)) {
        const read = lower.match(DOUBLE_COUNTERS);
        if (read === null)
            return {
                refused: `"${member}" — only one named counter kind is read`,
            };
        const subject = singleOrMassSubject(read[2]!, ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        return {
            frames: [
                {
                    frame: "doubleCounters",
                    counter: read[1]!,
                    subject: subject.value,
                },
            ],
            referent,
        };
    }
    if (opensFrame("doublePT", lower)) {
        const possessive = lower.match(DOUBLE_PT_POSSESSIVE);
        const its = lower.match(DOUBLE_PT_ITS);
        const of = lower.match(DOUBLE_PT_OF);
        const read =
            its !== null
                ? { object: "it", stats: its[1]!, until: its[2]! }
                : of !== null
                  ? { object: of[2]!, stats: of[1]!, until: of[3]! }
                  : possessive !== null
                    ? {
                          object: possessive[1]!,
                          stats: possessive[2]!,
                          until: possessive[3]!,
                      }
                    : null;
        if (read === null)
            return {
                refused: `"${member}" — only "double <object>'s power[ and toughness] until end of turn" is read`,
            };
        const subject = singleOrMassSubject(read.object, ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        const duration = durationRule.run(read.until, ctx);
        if (!duration.ok)
            return { refused: duration.reason, failure: duration };
        return {
            frames: [
                {
                    frame: "doublePT",
                    toughness: read.stats === "power and toughness",
                    subject: subject.value,
                    duration: duration.value,
                },
            ],
            referent,
        };
    }
    if (opensFrame("doubleLifeTotal", lower)) {
        const read = lower.match(DOUBLE_LIFE_TOTAL);
        if (read === null)
            return {
                refused: `"${member}" — only your or target player's life total is read`,
            };
        const player = playerRefRule.run(
            read[1] === "your" ? "you" : "target player",
            ctx
        );
        if (!player.ok) return { refused: player.reason, failure: player };
        return {
            frames: [{ frame: "doubleLifeTotal", player: player.value }],
            referent,
        };
    }
    if (opensFrame("removeCounters", lower)) {
        const all = lower.match(REMOVE_ALL_COUNTERS);
        if (all !== null) {
            const subject = removeAllCountersObject(all[2]!, ctx);
            if (!subject.ok)
                return { refused: subject.reason, failure: subject };
            return {
                frames: [
                    {
                        frame: "removeCounters",
                        counter: all[1]!,
                        subject: subject.value,
                        all: true,
                    },
                ],
                referent,
            };
        }
        const read = lower.match(REMOVE_COUNTER);
        if (read === null)
            return { refused: `"${member}" — one counter of one kind is read` };
        const subject = subjectRule.run(read[2]!, ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        return {
            frames: [
                {
                    frame: "removeCounters",
                    counter: read[1]!,
                    subject: subject.value,
                },
            ],
            referent,
        };
    }
    if (opensFrame("removeAnyCounter", lower)) {
        const subject = subjectRule.run(
            lower.match(REMOVE_ANY_COUNTER)![1]!,
            ctx
        );
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        return {
            frames: [{ frame: "removeAnyCounter", subject: subject.value }],
            referent,
        };
    }
    if (opensFrame("surveil", lower)) {
        const count = readNumberWord(lower.match(SURVEIL)![1]!);
        if (count === null)
            return {
                refused: `"${member}" — only a printed count is read`,
            };
        return { frames: [{ frame: "surveil", count }], referent };
    }
    if (opensFrame("revealUntilToZone", lower)) {
        const read = readRevealUntilToZone(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("discardHand", lower))
        return { frames: [{ frame: "discardHand" }], referent };
    if (opensFrame("revealHandDiscardSacrificedColors", lower)) {
        const read = lower.match(REVEAL_HAND_DISCARD_SACRIFICED_COLORS)!;
        const player = playerRefRule.run(read[1]!, ctx);
        if (!player.ok) return { refused: player.reason, failure: player };
        const word = read[2]!;
        const type = PERMANENT_TYPES.find((t) => t.toLowerCase() === word);
        if (type === undefined)
            return { refused: `"${word}" is not a permanent type` };
        return {
            frames: [
                {
                    frame: "revealHandDiscardSacrificedColors",
                    player: player.value,
                    sacrificedType: type,
                },
            ],
            referent,
        };
    }
    if (opensFrame("revealHandDiscardChosenManaValue", lower)) {
        const read = lower.match(REVEAL_HAND_DISCARD_CHOSEN_MANA_VALUE)!;
        // Only the printed revealer has a fixture (Void).
        if (read[1] !== "target player")
            return {
                refused: `"${read[1]}" — only "target player" reveals for a chosen number`,
            };
        const player = playerRefRule.run(read[1]!, ctx);
        if (!player.ok) return { refused: player.reason, failure: player };
        return {
            frames: [
                {
                    frame: "revealHandDiscardChosenManaValue",
                    player: player.value,
                },
            ],
            referent,
        };
    }
    if (opensFrame("ownerLibraryEndChoice", lower)) {
        const subject = subjectRule.run(
            lower.match(OWNER_LIBRARY_END_CHOICE)![1]!,
            ctx
        );
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        if (subject.value.kind !== "target")
            return {
                refused: `"${member}" — only an announced permanent's owner is read`,
            };
        return {
            frames: [
                { frame: "ownerLibraryEndChoice", subject: subject.value },
            ],
            referent,
        };
    }
    if (opensFrame("becomePrepared", lower)) {
        const subject = lower.match(BECOMES_PREPARED)![1]!;
        if (!isSelfPhrase(subject))
            return {
                refused: `"${member}" — only the card itself becomes prepared`,
            };
        return { frames: [{ frame: "becomePrepared" }], referent };
    }
    if (opensFrame("changeText", lower)) {
        const read = readChangeTextFrame(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("addCardType", lower)) {
        const read = readAddCardTypeFrame(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("addSubtype", lower)) {
        const read = readAddSubtypeFrame(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("tapOrUntap", lower)) {
        const subject = subjectRule.run(
            lower.slice("you may tap or untap ".length),
            ctx
        );
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        // CR 115.1 — only ONE announced battlefield target: an anaphor, the
        // equipped creature and the source name their object another way,
        // and no card prints the two-way tap over a counted target.
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.zone !== undefined ||
            subject.value.requirement.count !== 1
        )
            return {
                refused: `"${member}" — tap or untap is read for one announced battlefield permanent`,
            };
        return {
            frames: [{ frame: "tapOrUntap", subject: subject.value }],
            referent,
        };
    }
    if (opensFrame("untapSelf", lower))
        return {
            frames: [{ frame: "untapSelf" }],
            referent: { plural: false, consumed: true, source: true },
        };
    if (opensFrame("conniveSelf", lower))
        return {
            frames: [{ frame: "conniveSelf" }],
            referent: { plural: false, consumed: true, source: true },
        };
    if (opensFrame("transform", lower)) {
        const object = lower.match(TRANSFORM_OBJECT)![1]!;
        // CR 608.2c — "untap {self} and transform it": the pronoun names the
        // source the member before acted on.
        if (object === "it" && referent?.source === true)
            return { frames: [{ frame: "transform" }], referent };
        if (!isSelfPhrase(object))
            return {
                refused: `"${member}" — only the card itself transforms`,
            };
        return { frames: [{ frame: "transform" }], referent };
    }
    if (opensFrame("airbend", lower)) {
        const subject = subjectRule.run(member.slice("airbend ".length), ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.zone !== undefined
        )
            return {
                refused: `"${member}" — airbend is read for announced battlefield permanents`,
            };
        return {
            frames: [{ frame: "airbend", subject: subject.value }],
            referent,
        };
    }
    // CR 709.5f/5g — the door's permanent is one announced battlefield
    // permanent; a named or swept object stays refused.
    for (const [name, opener] of [
        ["unlockHalf", "unlock a locked door of "],
        ["lockOrUnlockHalf", "lock or unlock a door of "],
    ] as const) {
        if (!opensFrame(name, lower)) continue;
        const subject = subjectRule.run(member.slice(opener.length), ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        if (
            subject.value.kind !== "target" ||
            subject.value.requirement.zone !== undefined
        )
            return {
                refused: `"${member}" — a door is read for one announced permanent`,
            };
        return { frames: [{ frame: name, subject: subject.value }], referent };
    }
    if (opensFrame("earthbend", lower)) {
        const earthbend = lower.match(EARTHBEND);
        if (earthbend === null)
            return {
                refused: `"${member}" — only "Earthbend N" and "Earthbend X, where X is <quantity>" are read`,
            };
        let count: AmountIR | null;
        if (earthbend[2] === undefined) {
            count = readAmount(earthbend[1]!);
            if (count?.kind !== "fixed")
                return {
                    refused: `"${member}" — an X no "where X is" tail defines`,
                };
        } else {
            // CR 107.3 — only the head's own X is bound by the tail.
            if (earthbend[1]!.toLowerCase() !== "x")
                return {
                    refused: `"${member}" — a "where X is" tail defines an X the head prints`,
                };
            const tail = whereXAmount(earthbend[2], ctx);
            if (!tail.ok) return { refused: tail.reason, failure: tail };
            count = tail.value;
            if (
                count.kind !== "counted" &&
                count.kind !== "mana-spent-on-source"
            )
                return {
                    refused: `"${member}" — only a counted set or the mana spent on the source defines the X`,
                };
        }
        const land = subjectRule.run(EARTHBENT_LAND, ctx);
        if (!land.ok) return { refused: land.reason, failure: land };
        return {
            frames: [{ frame: "earthbend", subject: land.value, count }],
            referent,
        };
    }
    if (opensFrame("playerCounters", lower)) {
        const counters = lower.match(PLAYER_COUNTERS);
        if (counters === null)
            return {
                refused: `"${member}" — only poison, energy and experience counters are read`,
            };
        const player = playerRefRule.run(counters[1]!, ctx);
        if (!player.ok) return { refused: player.reason, failure: player };
        const count =
            counters[2] !== undefined
                ? counters[2].length / 3
                : readNumberWord(counters[3]!);
        if (count === null)
            return { refused: `"${counters[3]}" is not a printed count` };
        return {
            frames: [
                {
                    frame: "playerCounters",
                    player: player.value,
                    counter:
                        counters[2] !== undefined
                            ? "energy"
                            : (counters[4] as PlayerCounterKind),
                    count,
                },
            ],
            referent,
        };
    }
    if (opensFrame("copyToken", lower)) {
        const copy = lower.match(COPY_TOKEN);
        if (copy === null)
            return { refused: `"${member}" is not a token copy clause` };
        // CR 107.3 — "X tokens" is the spell's announced X.
        const count =
            copy[1] === undefined
                ? undefined
                : { kind: "announced-x" as const };
        const objectSpan = copy[2]!;
        const subject = subjectRule.run(objectSpan, ctx);
        if (!subject.ok) return { refused: subject.reason, failure: subject };
        // CR 707.2 + CR 608.2h — the source, ONE announced target (never
        // "another", a group or a player), or the creature an earlier
        // sentence put onto the battlefield. A pronoun, a card or a sweep is
        // another copy effect (Populate, Clone Legion's for-each).
        const source = subject.value;
        const readable =
            source.kind === "self" ||
            (source.kind === "that-creature" && source.pronoun !== true) ||
            (source.kind === "target" &&
                source.another !== true &&
                (source.requirement.count ?? 1) === 1 &&
                source.requirement.type !== "player");
        if (!readable)
            return {
                refused: `"${objectSpan}" is not an object a token copy is read from — only the source, one target or that creature is`,
            };
        return {
            frames: [
                {
                    frame: "copyToken",
                    source,
                    ...(count === undefined ? {} : { count }),
                    ...(copy[3] === undefined
                        ? {}
                        : {
                              except: {
                                  power: Number(copy[3]),
                                  toughness: Number(copy[4]),
                              },
                          }),
                },
            ],
            referent,
        };
    }
    if (opensFrame("becomeCopy", lower)) {
        // CR 611.2b + CR 607.2a — the whole attached form, fixed words only:
        // "that creature" is the host the becomes-attached head names (CR
        // 608.2h), the copied card the one this Equipment's linked exile
        // exiled. Another recipient, copied object or duration beside the
        // "for as long as" is another sentence, refused.
        if (/^for as long as /i.test(lower)) {
            if (!BECOME_COPY_WHILE_ATTACHED.test(lower))
                return {
                    refused: `"${member}" — only "that creature becomes a copy of a creature card exiled with this Equipment" is read for as long as it remains attached`,
                };
            const recipient = subjectRule.run("that creature", ctx);
            if (!recipient.ok)
                return { refused: recipient.reason, failure: recipient };
            return {
                frames: [
                    {
                        frame: "becomeCopy",
                        recipient: recipient.value,
                        source: { kind: "linked-exile", types: ["Creature"] },
                        whileAttached: true,
                    },
                ],
                referent,
            };
        }
        const copy = lower.match(BECOME_COPY);
        if (copy === null)
            return { refused: `"${member}" is not a copy-becoming clause` };
        const recipient = subjectRule.run(copy[1]!, ctx);
        if (!recipient.ok)
            return { refused: recipient.reason, failure: recipient };
        // CR 707.2 — the recipient is the source or its own announcement; a
        // pronoun, a sweep or a host is another copy effect no fixture pins.
        if (
            recipient.value.kind !== "self" &&
            !(recipient.value.kind === "target" && !recipient.value.another)
        )
            return {
                refused: `"${copy[1]!}" is not a recipient a copy is read onto — only the source or a target is`,
            };
        const source = subjectRule.run(copy[2]!, ctx);
        if (!source.ok) return { refused: source.reason, failure: source };
        // CR 707.2 — the copied object is an announced target; "except it …"
        // (CR 707.9) and a chosen card are other forms.
        if (source.value.kind !== "target")
            return {
                refused: `"${copy[2]!}" is not an object a copy is read from — only an announced target is`,
            };
        let duration: DurationIR | undefined;
        if (copy[3] !== undefined) {
            const span = durationRule.run(copy[3], ctx);
            if (!span.ok) return { refused: span.reason, failure: span };
            duration = span.value;
        }
        return {
            frames: [
                {
                    frame: "becomeCopy",
                    recipient: recipient.value,
                    source: source.value,
                    ...(duration === undefined ? {} : { duration }),
                },
            ],
            referent,
        };
    }
    if (opensFrame("grantCastFromGraveyard", lower)) {
        // CR 601.2 + CR 400.7 — only the announced card of the controller's
        // own graveyard, cast this turn or — CR 608.2g + CR 118.9 — during
        // this resolution for free. "From a graveyard", a paid window-less
        // grant and a waiver beside a window are other effects.
        const grant = lower.match(CAST_FROM_GRAVEYARD_THIS_TURN);
        const free = lower.match(CAST_FROM_GRAVEYARD_FREE);
        const phrase = (grant ?? free)?.[1];
        if (phrase === undefined)
            return {
                refused: `"${member}" — only "you may cast target <card> from your graveyard" this turn or without paying its mana cost is read`,
            };
        const card = subjectRule.run(
            `target ${phrase} from your graveyard`,
            ctx
        );
        if (!card.ok) return { refused: card.reason, failure: card };
        if (card.value.kind !== "target" || isLandOnlyTarget(card.value))
            return {
                refused: `"${phrase}" is not an announced castable card`,
            };
        return {
            frames: [
                {
                    frame:
                        grant !== null
                            ? "grantCastFromGraveyard"
                            : "castDuringResolution",
                    card: card.value,
                },
            ],
            referent,
        };
    }
    if (opensFrame("grantCastEachFromGraveyard", lower)) {
        const word = lower.match(CAST_EACH_FROM_GRAVEYARD_THIS_TURN)?.[1];
        const cardType = PERMANENT_TYPES.find(
            (type) => type.toLowerCase() === word?.toLowerCase()
        );
        // CR 305.9 — a land card can't be cast as a spell.
        if (cardType === undefined || cardType === "Land")
            return {
                refused: `"${member}" — only "<castable permanent type> cards in your graveyard gain "You may cast this card from your graveyard" until end of turn" is read`,
            };
        return {
            frames: [{ frame: "grantCastEachFromGraveyard", cardType }],
            referent,
        };
    }
    const fromOutside = lower.match(BRING_FROM_OUTSIDE_GAME);
    if (fromOutside !== null) {
        // CR 608.2c — the member's own "it" is the Wish card; a find an
        // earlier search left unmoved would leave a later pronoun two
        // antecedents.
        if (referent !== null && !referent.consumed)
            return {
                refused:
                    "a card from outside the game is brought in while a found card is still put nowhere",
            };
        const phrase = fromOutside[1]!;
        const filter = OUTSIDE_GAME_FILTERS.get(phrase);
        if (filter === undefined)
            return {
                refused: `"${phrase}" is not a description of a card from outside the game`,
            };
        return {
            frames: [{ frame: "bringFromOutsideGame", filter, phrase }],
            referent,
        };
    }
    if (opensFrame("loseAbility", lower)) {
        const read = readLoseAbilityFrame(lower, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("becomeSubtypes", lower)) {
        const read = readBecomeSubtypesFrame(member, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("loseAllAbilities", member)) {
        const read = readLoseAllAbilitiesFrame(member, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("setBasePT", member)) {
        const read = readSetBasePTFrame(member, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("grantQuotedAbility", member)) {
        const read = readGrantQuotedAbilityFrame(member, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("becomeCardType", lower)) {
        const read = readBecomeCardTypeFrame(member, ctx);
        return "refused" in read ? read : { frames: [read], referent };
    }
    if (opensFrame("gainControlOfSpell", lower)) {
        const phrase = lower.slice("gain control of ".length);
        return {
            frames: [
                {
                    frame: "gainControlOfSpell",
                    requirement: narrowedStackRequirement(phrase) ?? {
                        type: "spell",
                        count: 1,
                    },
                },
            ],
            referent,
        };
    }
    if (opensFrame("chooseNewTargets", lower))
        return { frames: [{ frame: "chooseNewTargets" }], referent };
    // CR 707.10 + CR 115.1c — the stack phrase is read by exact spelling, the
    // opener's: one card-type pair, or a triggered ability (CR 113.3c; a
    // copy of an ability is itself an ability), controlled by the copier.
    if (opensFrame("copyTargetSpell", lower))
        return {
            frames: [
                {
                    frame: "copyTargetSpell",
                    requirement: (lower.includes("triggered ability")
                        ? {
                              type: "spell",
                              count: 1,
                              spellStackKind: "triggered-ability",
                              controller: "you",
                          }
                        : {
                              type: "spell",
                              count: 1,
                              spellTypeFilter: ["Instant", "Sorcery"],
                              controller: "you",
                          }) as TargetRequirement,
                },
            ],
            referent,
        };
    if (opensFrame("copyNextCast", lower))
        return { frames: [{ frame: "copyNextCast" }], referent };
    if (opensFrame("chooseNewTargetsForCopy", lower))
        return { frames: [{ frame: "chooseNewTargetsForCopy" }], referent };
    // A member a frame opens but reads no form of: the shuffle and the Wish
    // frames refuse it; a move or sacrifice member is the table's to read.
    if (
        VERB_FRAMES.some(
            (frame) =>
                (frame.name === "shuffle" ||
                    frame.name === "bringFromOutsideGame") &&
                frame.opens.test(lower)
        )
    )
        return { refused: `"${member}" is not a form of the frame it opens` };
    return null;
}

/**
 * CR 701.38b — the candidates of an object vote: the permanents a singular
 * descriptor names, as the `forEach` battlefield selector. Only type, negated
 * type and controller are read — each one-to-one onto the selector; any other
 * clause is refused by name rather than dropped (a dropped clause widens what
 * a player may vote for). "permanent" names every permanent type (CR 110.1),
 * so a union covering them all constrains nothing and is omitted.
 */
function voteCandidates(
    descriptor: DescriptorIR
): PermanentSweepSelector | string {
    for (const [field, value] of Object.entries(descriptor))
        if (value !== undefined && !VOTE_FIELDS.has(field))
            return `"${field}" is not a clause a vote's candidates read`;
    const filter: EffectCardFilter = {};
    const types = descriptor.types;
    if (
        types !== undefined &&
        !(
            types.length === PERMANENT_TYPES.length &&
            PERMANENT_TYPES.every((t) => types.includes(t))
        )
    )
        filter.type = types.length === 1 ? types[0]! : [...types];
    const excluded = descriptor.excludeTypes;
    if (excluded !== undefined)
        filter.excludeType =
            excluded.length === 1 ? excluded[0]! : [...excluded];
    // CR 102.2 — "you don't control" is the opponent's in a two-player game.
    const controller =
        descriptor.controller === "you"
            ? ("controller" as const)
            : descriptor.controller === "opponent"
              ? ("opponent" as const)
              : undefined;
    return {
        set: "permanents",
        zone: "battlefield",
        ...(controller !== undefined ? { controller } : {}),
        ...(Object.keys(filter).length > 0 ? { filter } : {}),
    };
}

/**
 * CR 608.2c — the members of one sentence: split at ", " (a leading "then"
 * dropped), then at a bare " and " whose right side opens a frame or is the
 * reveal argument — the comma-less spelling of the same join ("…for a basic
 * land card and reveal it", "…and put it onto the battlefield tapped"). An
 * " and " whose right side opens nothing stays in its member, so "a Forest
 * card and a Plains card" reaches the descriptor whole and is refused there.
 */
function splitMembers(body: string): string[] {
    // CR 712.11a — the exile and its transformed return are ONE member: the
    // ", then" inside it is the clause's own, never a join of two instructions.
    if (frameOf(body) === "exileReturnTransformed") return [body];
    // CR 400.7 — the reveal-until walk's ", then puts those cards" names the
    // walk's destination: one member.
    if (frameOf(body) === "revealUntilToZone") return [body];
    // CR 113.1a — a quoted ability is the granted ability's own text: its
    // commas and "and"s join nothing of this sentence.
    if (frameOf(body) === "becomeSubtypes") return [body];
    if (frameOf(body) === "becomeCardType") return [body];
    // CR 611.2a — the comma behind a leading "until end of turn" is the
    // duration's own.
    if (frameOf(body) === "loseAllAbilities") return [body];
    if (frameOf(body) === "setBasePT") return [body];
    // CR 113.1a — and the quoted ability's own commas join nothing either.
    if (frameOf(body) === "grantQuotedAbility") return [body];
    // CR 701.23a — the three-zone search reads its own "and exile them"
    // (the zone list's commas and "and" join nothing either).
    if (frameOf(body) === "searchZonesForName") return [body];
    // CR 608.2c — ", " joins members; a comma INSIDE a member (a type list,
    // "target artifact, creature, or enchantment") opens nothing and is
    // rejoined to the member it belongs to.
    const pieces: string[] = [];
    for (const piece of body.split(", ")) {
        if (pieces.length > 0 && !opensMember(piece))
            pieces[pieces.length - 1] += `, ${piece}`;
        else pieces.push(piece);
    }
    // " and " joins two frames inside one member ("…for a card and reveal
    // it"); an "and" inside a descriptor opens nothing. The Wish frame's
    // "… and put it into your hand" is its OWN move (one Op), never a second
    // member.
    const out: string[] = [];
    for (const [i, member] of pieces.entries()) {
        if (frameOf(member) === "bringFromOutsideGame") {
            out.push(member);
            continue;
        }
        const parts = (i === 0 ? member : member.replace(/^then /, "")).split(
            " and "
        );
        let current = parts[0]!;
        for (const part of parts.slice(1)) {
            if (frameOf(part) !== null || REVEAL.test(part)) {
                out.push(current);
                current = part;
            } else current = `${current} and ${part}`;
        }
        out.push(current);
    }
    return out;
}

/** The trailing-gate Composition Rule's label (a fixture's `rule`). */
export const TRAILING_GATE = "trailing gate";

/** CR 601.2i — "<effect> if an opponent has cast a <colour>[ or <colour>]
 *  spell this turn". */
const OPPONENT_CAST_SPELL_THIS_TURN =
    /^(.+) if an opponent has cast an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spell this turn$/;

/** CR 608.2c + CR 109.5 — "<effect> if you control <a descriptor>"; behind a
 *  chain (", then …") it would gate the last instruction alone. */
const TRAILING_IF_YOU_CONTROL =
    /^(?!If |You may |.*, then )(.+)(?<! instead) if (you (?:don(?:'|’)t )?control an? [^,]+)$/;

/**
 * CR 608.2c — the trailing-gate Composition Rule: "Draw a card if an opponent
 * has cast a blue or black spell this turn." The head is read by `inner` like
 * any sentence and the condition gates it as the spell resolves, so the gate
 * is a frame of its own (`gate`) around whatever the head reads.
 *
 * Two conditions read here: an opponent's spells of the named colours this turn
 * (CR 601.2i + CR 202.2), and the controls clause the leading gate reads ("You
 * gain 3 life if you control a Bat", CR 109.5). Fail-closed: a span that ends on
 * neither goes to `inner` whole, as does an option ("You may … if you control
 * …"), and a head `inner` cannot read fails the span.
 */
export function trailingGateSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(TRAILING_GATE, (span, ctx): RuleResult<SentenceIR> => {
        const controls = span.match(TRAILING_IF_YOU_CONTROL);
        if (controls !== null) {
            // CR 608.2c — "if you don't control a Snail": the same count, the
            // gate inverted.
            const unless = /^you don(?:'|’)t /.test(controls[2]!);
            const read = controlsRule.run(
                controls[2]!.replace(/^you don(?:'|’)t /, "you "),
                ctx
            );
            // A descriptor this count does not read ("a creature with power 4
            // or greater") is `resolutionConditionRule`'s to read or refuse.
            if (!read.ok) return unless ? read : inner.run(span, ctx);
            return gatedBody(
                {
                    kind: "you-control",
                    condition: read.value,
                    ...(unless ? { unless: true as const } : {}),
                },
                controls[1]!,
                inner,
                span,
                ctx
            );
        }
        const gated = span.match(OPPONENT_CAST_SPELL_THIS_TURN);
        if (gated === null) return inner.run(span, ctx);
        const parsed = inner.run(gated[1]!, ctx);
        if (!parsed.ok) return parsed;
        if (parsed.value.role !== "effect")
            return fail(
                `a condition gates an effect, not a ${parsed.value.role}`,
                span
            );
        const colors = [gated[2]!, gated[3]]
            .filter((word): word is string => word !== undefined)
            .map((word) => COLOR_WORDS.get(word)!);
        return ok({
            role: "effect" as const,
            effect: {
                frames: [
                    {
                        frame: "gate" as const,
                        condition: {
                            kind: "opponent-cast-spell-this-turn" as const,
                            colors,
                        },
                        effect: parsed.value.effect,
                    },
                ],
            },
        });
    });
}

/** The leading-gate Composition Rule's label (a fixture's `rule`). */
export const LEADING_GATE = "leading gate";

/** CR 608.2c + CR 208.1 — "If that creature's power is N or less, <effect>"
 *  (also "that creature has power N or less"), or "… or if you control <a
 *  descriptor>, <effect>": either is enough. */
const IF_THAT_CREATURE_POWER =
    /^(?:Then i|I)f that creature(?:(?:'|’)s power is| has power) (\d+) or (less|greater)(?: or if (you control [^,]+))?, (.+)$/;

/** CR 608.2c + CR 110.2 — "If you control that creature, <effect>". */
const IF_YOU_CONTROL_THAT_CREATURE = /^If you control that creature, (.+)$/;

/** CR 608.2h + CR 208.1 — "If that creature had power N or less, <effect>". */
const IF_THAT_CREATURE_HAD_POWER =
    /^If that creature had power (\d+) or less, (.+)$/;

/** CR 608.2c + CR 205.4a — "If that creature isn't legendary, <effect>". */
const IF_THAT_CREATURE_NOT_LEGENDARY =
    /^If that creature isn(?:'|’)t legendary, (.+)$/;

/**
 * CR 608.2c + CR 205.4a — "If that creature isn't legendary, <effect>" at a
 * spell site: the creature the sentence before put onto the battlefield. Any
 * other head goes to `inner` whole.
 */
export function leadingGateSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(LEADING_GATE, (span, ctx) => {
        const notLegendary = span.match(IF_THAT_CREATURE_NOT_LEGENDARY);
        return notLegendary === null
            ? inner.run(span, ctx)
            : gatedBody(
                  { kind: "that-creature-not-legendary" },
                  notLegendary[1]!,
                  inner,
                  span,
                  ctx
              );
    });
}

/** The cast-provenance gate's label (a fixture's `rule`). */
export const CAST_PROVENANCE_GATE = "cast provenance gate";

/** CR 608.2c — "[Then ]if you cast it from your hand, <effect>". */
const IF_CAST_PROVENANCE = /^(?:Then i|I)f ([^,]+ cast(?: [^,]+)?), (.+)$/;

/**
 * CR 608.2c + CR 400.7d — a later sentence of an enters trigger gated on the
 * spell the permanent was: "Then if you cast it from your hand, <effect>". The
 * clause is the shared `castProvenanceRule`'s. Right behind the head the same
 * words are an intervening "if" (CR 603.4), so the trigger slot runs this rule
 * on a capitalised sentence only. A clause it does not read hands the span to
 * `inner` ("If this spell was cast from a graveyard, …" is the leading gate's).
 */
export function castProvenanceGateRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(CAST_PROVENANCE_GATE, (span, ctx) => {
        if (span.endsWith(" instead")) return inner.run(span, ctx);
        const gated = span.match(IF_CAST_PROVENANCE);
        if (gated === null) return inner.run(span, ctx);
        const test = castProvenanceRule.run(gated[1]!, ctx);
        if (!test.ok) return inner.run(span, ctx);
        return gatedBody(
            { kind: "entered-cast", test: test.value },
            gated[2]!,
            inner,
            span,
            ctx
        );
    });
}

/** The controller-life gate's label (a fixture's `rule`). */
export const CONTROLLER_LIFE_GATE = "controller life gate";

/** CR 119.1 — "[Then] if your life total is less than or equal to half your
 *  starting life total, <effect>". */
const IF_LIFE_AT_MOST_HALF_STARTING =
    /^(?:Then i|I)f your life total is less than or equal to half your starting life total, (.+)$/;

/**
 * CR 608.2c + CR 119.1 — "Then if your life total is less than or equal to
 * half your starting life total, untap Cecil and transform it." The condition
 * is the controller's life total as the ability resolves; a sentence-initial
 * "Then" adds nothing a full stop does not already say (CR 608.2c). The body is
 * read by `inner` like any sentence and wrapped in the `gate` frame.
 *
 * Fail-closed: any other head goes to `inner` whole; another comparison
 * ("more than half", "less than half") or another player's life total is a
 * different sentence and stays refused.
 */
export function controllerLifeGateRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(CONTROLLER_LIFE_GATE, (span, ctx) => {
        const gated = span.match(IF_LIFE_AT_MOST_HALF_STARTING);
        if (gated === null) return inner.run(span, ctx);
        return gatedBody(
            { kind: "life-at-most-half-starting" },
            gated[1]!,
            inner,
            span,
            ctx
        );
    });
}

/** The resolution-count gate's label (a fixture's `rule`). */
export const RESOLUTION_COUNT_GATE = "resolution count gate";

const RESOLUTION_ORDINALS: ReadonlyMap<string, number> = new Map([
    ["first", 1],
    ["second", 2],
    ["third", 3],
]);

/** CR 608.2c — "[Then ]if this is the <ordinal> time this ability has
 *  resolved this turn, <effect>". */
const IF_NTH_RESOLUTION =
    /^(?:Then i|I)f this is the (\w+) time this ability has resolved this turn, (.+)$/;

/** CR 608.2c — "[Then ]<effect> if this is the <ordinal> time this ability
 *  has resolved this turn". */
const NTH_RESOLUTION_TRAILING =
    /^(?!If |You may )(?:Then )?(.+) if this is the (\w+) time this ability has resolved this turn$/;

/**
 * CR 608.2b + CR 608.2c — the resolution-count gate of a triggered ability:
 * "Then draw a card if this is the second time this ability has resolved
 * this turn.", "If this is the third time this ability has resolved this
 * turn, add {R}{R}{R}{R}.". The count is the ability's own tally this turn,
 * this resolution included — one whose every target went illegal did not
 * resolve and is not counted. The body is read by `inner` like any sentence
 * and wrapped in the `gate` frame, leading or trailing.
 *
 * Fail-closed: an ordinal past "third" or a joined one ("first or second"),
 * a body ending "instead" (the replacement sentence's), and an option
 * ("You may … if …") are refused or handed to `inner` whole.
 */
export function resolutionCountGateRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(RESOLUTION_COUNT_GATE, (span, ctx) => {
        if (span.endsWith(" instead")) return inner.run(span, ctx);
        const leading = span.match(IF_NTH_RESOLUTION);
        const trailing =
            leading === null ? span.match(NTH_RESOLUTION_TRAILING) : null;
        if (leading === null && trailing === null) return inner.run(span, ctx);
        const ordinal = leading !== null ? leading[1]! : trailing![2]!;
        const body = leading !== null ? leading[2]! : trailing![1]!;
        const count = RESOLUTION_ORDINALS.get(ordinal);
        if (count === undefined)
            return fail(`"${ordinal}" is not an ordinal this gate reads`, span);
        return gatedBody(
            { kind: "ability-resolution-count", count },
            body,
            inner,
            span,
            ctx
        );
    });
}

/** The self-is gate's label (a fixture's `rule`). */
export const SELF_IS_GATE = "self is gate";

/** CR 608.2c + CR 205.3 — "If this creature is a Spirit, <effect>". */
const IF_SELF_IS =
    /^If (?:\{self\}|this creature) is (an?) ([A-Z][a-z]+), (.+)$/;

/**
 * CR 608.2c — the rung gate of a level ladder: "If this creature is a Spirit,
 * it becomes a Kithkin Spirit Warrior …". The condition is the ability's own
 * source having the creature type as the ability resolves — no activation
 * restriction: an activation whose condition is false still resolves and
 * does nothing. The body's leading "it" / "he" / "she" names what the
 * condition names (the text read as English): the source, rewritten to its
 * marker so the body reads it as one.
 *
 * Fail-closed: any other head goes to `inner` whole; a type outside CR
 * 205.3m, a disagreeing article, or a body `inner` refuses fails the span.
 */
export function selfIsGateRule(inner: Rule<SentenceIR>): Rule<SentenceIR> {
    return rule(SELF_IS_GATE, (span, ctx) => {
        const gated = span.match(IF_SELF_IS);
        if (gated === null) return inner.run(span, ctx);
        const subtype = gated[2]!;
        if (!CREATURE_SUBTYPES.has(subtype))
            return fail(`"${subtype}" is not a CR 205.3m creature type`, span);
        if ((gated[1] === "an") !== /^[AEIOU]/.test(subtype))
            return fail(`"${gated[1]}" does not agree`, span);
        const body = gated[3]!.replace(/^(?:it|he|she) /, `${SELF_MARKER} `);
        return gatedBody({ kind: "self-is", subtype }, body, inner, span, ctx);
    });
}

/** The sentence behind a leading gate, read by `inner` and wrapped in the
 *  `gate` frame (or handed to the fold, for an optional hand cost). */
export function gatedBody(
    condition: GateConditionIR,
    body: string,
    inner: Rule<SentenceIR>,
    span: string,
    ctx: unknown
): RuleResult<SentenceIR> {
    const parsed = inner.run(capitalise(body), ctx);
    if (!parsed.ok) return parsed;
    if (parsed.value.role === "optional-hand-cost")
        return ok({
            role: "leading-gate" as const,
            condition,
            body: parsed.value,
        });
    // CR 608.2c — "If you do, <effect> unless <condition>": the condition
    // gates the effect the "if you do" sentence performs, inside it.
    if (parsed.value.role === "if-you-do")
        return ok({
            ...parsed.value,
            text: span,
            effect: gateFrame(condition, parsed.value.effect),
        });
    if (parsed.value.role !== "effect")
        return fail(
            `a condition gates an effect, not a ${parsed.value.role}`,
            span
        );
    return ok({
        role: "effect" as const,
        effect: gateFrame(condition, parsed.value.effect),
    });
}

/** The one `gate` frame holding `effect` behind `condition`. */
function gateFrame(
    condition: GateConditionIR,
    effect: EffectSentenceIR
): EffectSentenceIR {
    return { frames: [{ frame: "gate" as const, condition, effect }] };
}

/** CR 608.2c — a replacement's clause without its "instead", printed leading
 *  ("instead it gets …") or trailing ("… deals 5 damage to it instead"); null
 *  when the clause replaces nothing. */
export function withoutInstead(body: string): string | null {
    if (body.startsWith("instead ")) return body.slice("instead ".length);
    return body.endsWith(" instead") ? body.slice(0, -" instead".length) : null;
}

/**
 * CR 608.2c — the body of "If <condition>, <body>" behind an earlier sentence.
 * Without "instead" the condition gates it (`gatedBody`). With it, the body
 * REPLACES that sentence: a clause that restates only a magnitude ("it deals 4
 * damage", "put two of them into your hand and the rest …") is kept as printed
 * and read against that sentence by `assembleSentences`; any other must be a
 * whole effect of its own.
 */
export function followUpBody(
    condition: GateConditionIR,
    body: string,
    inner: Rule<SentenceIR>,
    span: string,
    ctx: RuleContext
): RuleResult<SentenceIR> {
    const replacement = withoutInstead(body);
    return replacement === null
        ? gatedBody(condition, body, inner, span, ctx)
        : replacementBody(condition, replacement, inner, span, ctx);
}

/** The body of a replacement, its "instead" taken off (`followUpBody`). */
export function replacementBody(
    condition: GateConditionIR,
    replacement: string,
    inner: Rule<SentenceIR>,
    span: string,
    ctx: RuleContext
): RuleResult<SentenceIR> {
    const read = inner.run(capitalise(replacement), ctx);
    const whole =
        read.ok && read.value.role === "effect" ? read.value.effect : null;
    const elided = readsAgainstBase(replacement);
    if (whole === null && !elided)
        return read.ok
            ? fail(
                  `an "instead" replaces an effect, not a ${read.value.role}`,
                  span
              )
            : read;
    return ok({
        role: "instead" as const,
        condition,
        ...(whole === null ? {} : { effect: whole }),
        ...(elided ? { elided: replacement } : {}),
    });
}

/** The words a condition names an earlier sentence's object by. */
export type ObjectWordIR =
    | "that creature"
    | "that permanent"
    | "that land"
    | "it";

/** What a gate may ask of the object it names (CR 109.3). */
export type CreatureQualityIR =
    /** CR 111.1 — "a token". */
    | { readonly is: "token" }
    /** CR 205.4a — "legendary". */
    | { readonly is: "legendary" }
    /** CR 205.2 — "an artifact creature": both types. */
    | { readonly is: "artifact-creature" }
    /** CR 205.3 — "a Goblin or Orc": it has at least one of the subtypes. */
    | { readonly is: "subtype"; readonly subtypes: readonly string[] }
    /** CR 205.2 — "a creature or planeswalker": it has at least one of the
     *  card types. */
    | { readonly is: "card-type"; readonly types: readonly CardType[] }
    /** CR 105.2 — "white or blue": it is at least one of the colours. */
    | { readonly is: "color"; readonly colors: readonly Color[] }
    /** CR 702 — "has infect". */
    | { readonly is: "keyword"; readonly keyword: string }
    /** CR 122.1 — "has a +1/+1 counter on it": one or more of that kind. */
    | { readonly is: "counter"; readonly counter: string }
    /** CR 702.185a — "was cast for its warp cost". */
    | { readonly is: "warped" };

/** What a gate may ask of an object as it last existed: the characteristics
 *  the engine keeps of a departed one. */
export type PastQualityIR =
    | Extract<CreatureQualityIR, { is: "subtype" }>
    | Extract<CreatureQualityIR, { is: "card-type" }>
    /** CR 202.3 — "had mana value N or less". */
    | { readonly is: "mana-value-at-most"; readonly manaValue: number };

/** What a gate may ask of a cost's victim: the characteristics its snapshot
 *  carries (CR 608.2h). */
export type CostVictimQualityIR = Extract<
    CreatureQualityIR,
    { is: "subtype" | "card-type" | "legendary" }
>;

const CREATURE_QUALITIES: ReadonlyMap<string, CreatureQualityIR> = new Map<
    string,
    CreatureQualityIR
>([
    ["a token", { is: "token" }],
    ["legendary", { is: "legendary" }],
    ["an artifact creature", { is: "artifact-creature" }],
]);

/** CR 110.4 — the permanent types a condition names, as printed. */
const PERMANENT_TYPE_WORDS: ReadonlyMap<string, CardType> = new Map<
    string,
    CardType
>([
    ["artifact", "Artifact"],
    ["creature", "Creature"],
    ["enchantment", "Enchantment"],
    ["land", "Land"],
    ["planeswalker", "Planeswalker"],
]);

/** Every word of an "A or B" pair read through `words`, or null. */
function readWordPair<T>(
    span: string,
    words: ReadonlyMap<string, T>
): readonly T[] | null {
    const read = span.split(" or ").map((word) => words.get(word));
    return read.length <= 2 && read.every((v): v is T => v !== undefined)
        ? read
        : null;
}

/** "a token", "legendary", "an artifact creature", one or two colours, or —
 *  behind its article — one or two card types, one CR 205.3 subtype or an
 *  or-list of them. */
export function readCreatureQuality(
    span: string
): RuleResult<CreatureQualityIR> {
    const listed = CREATURE_QUALITIES.get(span);
    if (listed !== undefined) return ok(listed);
    const colors = readWordPair(span, COLOR_WORDS);
    if (colors !== null) return ok({ is: "color" as const, colors });
    const [, article, noun] = span.match(/^(an?) (.+)$/) ?? [];
    if (article === undefined || noun === undefined)
        return fail(`"${span}" is not a quality this gate reads`, span);
    const types = readWordPair(noun, PERMANENT_TYPE_WORDS);
    if (types !== null)
        return (article === "an") === /^[aeiou]/.test(noun)
            ? ok({ is: "card-type" as const, types })
            : fail(`"${article}" does not agree`, span);
    const list = readSubtypeList(noun);
    const subtypes =
        list === null
            ? isPermanentSubtype(noun)
                ? [noun]
                : null
            : list.number === "singular" && list.conjunction === "or"
              ? list.subtypes
              : null;
    if (subtypes === null)
        return fail(
            `"${noun}" is not a CR 205.3 subtype or an or-list of them`,
            span
        );
    if ((article === "an") !== /^[AEIOU]/.test(subtypes[0]!))
        return fail(`"${article}" does not agree`, span);
    return ok({ is: "subtype" as const, subtypes });
}

/** "If <object word> <verb phrase>, <effect>", the condition's words apart from
 *  its body. A serial or-list carries commas of its own, the last one before
 *  "or". */
const IF_OBJECT =
    /^If (it|that (?:creature|permanent|land))((?:'|’)s| (?:is|has|had|was)) ((?:[^,]+, )+or [^\s,]+|[^,]+), (.+)$/;

/** CR 122.1 — "a +1/+1 counter on it". */
const ONE_COUNTER_ON_IT = /^an? (\S+) counter on it$/;
/** CR 202.3 — "mana value 3 or less". */
const MANA_VALUE_OR_LESS = /^mana value (\d+) or less$/;

type ObjectConditionIR = Extract<
    GateConditionIR,
    { kind: "that-creature-is" | "that-object-was" }
>;

/** The keywords a permanent carries as one bare ability string, which is what
 *  `hasAbility` matches. Closed on purpose: a parameterised keyword is stored
 *  with its operand ("ward {2}"), and a cost keyword (cycling, kicker) as a
 *  field of the definition, so a question about either would always be false. */
const BARE_KEYWORDS: ReadonlySet<string> = new Set([
    "deathtouch",
    "defender",
    "double strike",
    "first strike",
    "flying",
    "haste",
    "indestructible",
    "infect",
    "lifelink",
    "menace",
    "reach",
    "trample",
    "vigilance",
]);

/** The keyword a permanent simply has: one of `BARE_KEYWORDS`. */
function readBareKeyword(span: string): string | null {
    const keyword = keywordVocabulary().get(span);
    return keyword?.status === "implemented" && BARE_KEYWORDS.has(span)
        ? keyword.ability
        : null;
}

/** The condition "<object word> <verb> <rest>" asks, or null when it is no
 *  closed-set question about the object. */
function readObjectCondition(
    word: string,
    verb: string,
    rest: string
): ObjectConditionIR | null {
    const printed = word as ObjectWordIR;
    const live = (quality: CreatureQualityIR): ObjectConditionIR => ({
        kind: "that-creature-is",
        quality,
        printed,
    });
    const past = (quality: PastQualityIR): ObjectConditionIR => ({
        kind: "that-object-was",
        quality,
        printed,
    });
    switch (verb.trim().replace("’", "'")) {
        case "'s":
        case "is": {
            // "it's <quality>" is the pronoun's own contraction.
            if ((word === "it") !== (verb.trim() !== "is")) return null;
            const quality = readCreatureQuality(rest);
            return quality.ok ? live(quality.value) : null;
        }
        case "has": {
            const counter = rest.match(ONE_COUNTER_ON_IT)?.[1];
            if (counter !== undefined)
                return isCounterKind(counter)
                    ? live({ is: "counter", counter })
                    : null;
            const keyword = readBareKeyword(rest);
            return keyword === null ? null : live({ is: "keyword", keyword });
        }
        case "had": {
            const bound = rest.match(MANA_VALUE_OR_LESS)?.[1];
            return bound === undefined
                ? null
                : past({ is: "mana-value-at-most", manaValue: Number(bound) });
        }
        case "was": {
            if (rest === "cast for its warp cost")
                return live({ is: "warped" });
            const quality = readCreatureQuality(rest);
            return quality.ok &&
                (quality.value.is === "subtype" ||
                    quality.value.is === "card-type")
                ? past(quality.value)
                : null;
        }
        default:
            return null;
    }
}

/** The that-creature gate's label (a fixture's `rule`). */
export const THAT_CREATURE_GATE = "that creature gate";

/**
 * CR 608.2c — a later sentence gated on the object an earlier one named,
 * read as the ability resolves. Five heads:
 *
 * - "If that creature is a token, it also gains …" / "If it's legendary, …" /
 *   "If that creature has infect, …" / "If it was cast for its warp cost, …":
 *   it has the quality (`readObjectCondition`), and the body's leading "it"
 *   names the same object. A body with "instead" replaces the sentence before.
 * - CR 608.2h — "If it was an artifact, …", "If that permanent had mana value 3
 *   or less, …": what the target an earlier sentence removed last was.
 * - CR 110.2 — "If you control that creature, draw two cards.": the creature
 *   an earlier sentence announced as a target is under the controller's
 *   control.
 * - CR 208.1 — "If that creature's power is 2 or less, …", alone or beside "or
 *   if you control another Lizard": the announced creature's live value.
 * - CR 608.2h + CR 208.1 — "If that creature had power 2 or less, put a
 *   +1/+1 counter on this creature.": the creature an earlier sentence acted
 *   on had at most that power as it last existed.
 *
 * Shared by the spell and triggered sites, both of which announce targets a
 * later sentence reads; which object "that creature" names is the lowering's
 * to decide (`gatePredicate`), and it refuses every walk with more than one
 * candidate. Fail-closed: any other head goes to `inner` whole, and a body
 * `inner` refuses fails the span.
 */
export function thatCreatureGateRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(THAT_CREATURE_GATE, (span, ctx) => {
        const asked = span.match(IF_OBJECT);
        const condition =
            asked === null
                ? null
                : readObjectCondition(asked[1]!, asked[2]!, asked[3]!);
        if (condition !== null) {
            return followUpBody(
                condition,
                asked![4]!,
                announcedTargetPronounRule(inner),
                span,
                ctx
            );
        }
        // "If it's a land card, …" asks after a card, not a permanent: any
        // head outside the closed set is another reader's.
        if (span.endsWith(" instead")) return inner.run(span, ctx);
        const livePower = span.match(IF_THAT_CREATURE_POWER);
        if (livePower !== null) {
            const [, bound, side, alternative, body] = livePower;
            const controls =
                alternative === undefined
                    ? undefined
                    : abilityControlsRule.run(alternative, ctx);
            if (controls !== undefined && !controls.ok) return controls;
            return gatedBody(
                {
                    kind: "that-creature-power",
                    is: side === "less" ? "at-most" : "at-least",
                    power: Number(bound),
                    ...(controls === undefined
                        ? {}
                        : { orControls: controls.value }),
                },
                body!,
                announcedTargetPronounRule(inner),
                span,
                ctx
            );
        }
        const controls = span.match(IF_YOU_CONTROL_THAT_CREATURE);
        if (controls !== null)
            return gatedBody(
                { kind: "you-control-that-creature" },
                controls[1]!,
                inner,
                span,
                ctx
            );
        const power = span.match(IF_THAT_CREATURE_HAD_POWER);
        if (power !== null)
            return gatedBody(
                {
                    kind: "that-creature-had-power",
                    atMost: Number(power[1]),
                },
                power[2]!,
                inner,
                span,
                ctx
            );
        return inner.run(span, ctx);
    });
}

/**
 * CR 400.7 + CR 608.2h — "exile <object>, then return it / that card to the
 * battlefield": the returned card is a NEW object, the one the exile moved,
 * so the return reads the exile's binding, never the object the exile named.
 * That whole sentence is the `exile` kind's flicker (`effectClause.ts`); a
 * chain reading the two members apart would name the departed object twice.
 */
function isFlickerReturn(
    previous: FrameIR | undefined,
    next: readonly FrameIR[]
): boolean {
    const returned = next[0];
    return (
        previous?.frame === "moveZone" &&
        previous.to.zone === "exile" &&
        returned?.frame === "moveZone" &&
        returned.to.zone === "battlefield" &&
        returned.object.kind === "subject" &&
        (returned.object.subject.kind === "pronoun" ||
            returned.object.subject.kind === "that-card")
    );
}

/**
 * Read a whole sentence as a frame chain. `null` when its first member opens
 * no frame (the sentence is the table's to read), or when a sacrifice-only
 * chain meets a tail that is no frame (the `, then` rule's); a refusal when it opens one
 * and a member fails — attributed to THAT member, with the chain's progress
 * (how many members before it were read) so the deepest failure wins.
 */
export function readFrameChain(
    span: string,
    ctx: unknown,
    opts: {
        /**
         * CR 608.2c — a find the sentence BEFORE made, still in the library:
         * the chain's pronoun binds to it as to a find of its own first
         * member (the per-player chain of `actedOnControllers.ts`, whose
         * search is printed one sentence earlier).
         */
        readonly found?: { readonly plural: boolean };
    } = {}
): RuleResult<FrameChainIR> | null {
    const continuation = /^Then /.test(span);
    const body = continuation ? span.slice("Then ".length) : span;
    const members = splitMembers(body);
    if (members.length === 0 || frameOf(members[0]!) === null) return null;
    // CR 701.26b — a lone "Untap {self}" is the sentence table's tap-untap
    // kind; the frame reads it only as the head of a chain.
    if (members.length === 1 && frameOf(members[0]!) === "untapSelf")
        return null;
    const frames: FrameIR[] = [];
    let referent: Referent | null =
        opts.found === undefined
            ? null
            : { plural: opts.found.plural, consumed: false };
    const refuse = (reason: string, member: string, at: number) => {
        const trace: FailureTrace = {
            path: [VERB_FRAME],
            span: member,
            progress: at,
        };
        return fail(reason, member, trace);
    };
    for (const [i, member] of members.entries()) {
        const lastSearch = [...frames]
            .reverse()
            .find(
                (f): f is Extract<FrameIR, { frame: "search" }> =>
                    f.frame === "search"
            );
        const read = readMember(member, ctx, referent, lastSearch ?? null);
        if (read === null) {
            // CR 608.2c — "Sacrifice a creature, then draw a card": a chain of
            // sacrifice frames alone binds no pronoun a split could lose, so
            // the sentence is handed back to the `, then` Composition Rule,
            // which reads the head as this chain and the tail as the table's.
            // The parse is the same either way (`sentenceRule` falls back to
            // the `, then` read); what the hand-back changes is the gap's
            // attribution — the table's for the tail, not this frame's.
            if (i > 0 && frames.every((frame) => frame.frame === "sacrifice"))
                return null;
            return refuse(
                `"${member}" is not a verb frame this chain reads`,
                member,
                i
            );
        }
        if ("refused" in read)
            return read.failure !== undefined &&
                !read.failure.ok &&
                read.failure.fragment !== member
                ? read.failure
                : refuse(read.refused, member, i);
        if ("reveal" in read) {
            const at = frames.lastIndexOf(lastSearch!);
            frames[at] = { ...lastSearch!, reveal: read.reveal };
            continue;
        }
        if (isFlickerReturn(frames[frames.length - 1], read.frames))
            return refuse(
                "an exile, then a return of what it exiled to the battlefield, is the flicker of the exile kind (CR 400.7)",
                member,
                i
            );
        frames.push(...read.frames);
        referent = read.referent;
    }
    // CR 701.23a — a search finds a card for a reason: a find no later frame
    // puts anywhere is a sentence we have misread, not a search that ends in
    // the library.
    if (referent !== null && !referent.consumed && referent.entered !== true) {
        const last = members[members.length - 1]!;
        return refuse(
            "the found card is put nowhere — no frame after the search moves it",
            last,
            members.length
        );
    }
    return ok(
        continuation ? { frames, continuation: true as const } : { frames }
    );
}
