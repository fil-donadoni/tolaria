/**
 * The static-clause sub-grammar (CR 113.3d, CR 604.1).
 *
 * A static ability "is simply true" while its source is on the battlefield: it
 * has no trigger event, no cost and no resolution, so unlike every other slot
 * there is no shared skeleton to hang the reading on. What there IS instead is
 * a small set of SENTENCE FRAMES, each of which lowers to exactly one engine
 * encoding, and each of which is written here as its own rule:
 *
 *   "<plural descriptor> get +N/+N"                 → layer 7c `pt-buff`
 *   "<plural descriptor> have <keyword>"            → layer 6 `keyword-grant`
 *   "<spells> cost {N} more/less to cast"           → CR 601.2f `cost-modifier`
 *   "Each spell costs {N} more to cast except during its controller's turn"
 *                                                   → the same, turn-gated
 *   "Spells you cast from anywhere other than your hand cost {N} less to cast"
 *                                                   → the same, zone-gated
 *   "Domain — This spell costs {N} less to cast for each basic land type among
 *    lands you control"                             → CR 601.2f `domain-self-cost-reduction`
 *   "This spell costs {X} less to cast, where X is the greatest | total
 *    <characteristic> among | of <permanents> you control"
 *                                                   → CR 601.2f `aggregate-self-cost-reduction`
 *   "You may cast this spell as though it had flash if you pay {N} more to
 *    cast it"                                       → CR 601.3c `flash-surcharge`
 *   "Activated abilities of <permanents> cost {N} more to activate"
 *                                                   → CR 602.2b `cost-modifier`
 *   "Creatures can't attack you unless their controller pays {N} for each
 *    creature they control that's attacking you"   → CR 508.1d `attack-mana-tax`
 *   "<self> enters tapped[ with N <kind> counters on it]"
 *                                                   → CR 614.1c entry riders
 *   "<self> enters tapped unless you control a basic land"
 *                                                   → CR 614.1d `entersTappedUnlessControls`
 *   "If <self> was kicked, it enters with N <kind> counters on it",
 *   "<self> enters with N <kind> counters on it for each time it was kicked"
 *                                                   → kicker-counted riders
 *   "<self> doesn't untap during your untap step"   → the `does-not-untap` marker
 *   "<self> can't be blocked except by N or more creatures"
 *                                                   → the `minimum-blockers:N` marker
 *   "<self> can't be blocked by <colour> creatures" → CR 509.1b `block-restriction`
 *   "<self> can't be blocked"                       → CR 509.1b, the `unblockable` keyword
 *   "<self> can't attack unless defending player controls a <basic land type>"
 *                                                   → CR 508.1c `attack-restriction`
 *   "<self> attacks each combat if able"            → CR 508.1d `attack-requirement`
 *   "Skip your draw step"                          → CR 614.10 `drawStepReplacement`
 *   "If you would draw a card during your draw step, instead you may skip
 *    that draw. If you do, <body>", "If you would begin your draw step, you
 *    may skip that step instead. If you do, <body>"
 *                                                   → CR 614.1a / 614.10 `optional-draw-skip`
 *   "If <self> would be put into a graveyard from anywhere, reveal <self>
 *    and shuffle it into its owner's library instead"
 *                                                   → CR 614.1a `shuffleFromAnywhere`
 *   "If damage would be dealt to <self>, prevent that damage. Remove a
 *    +1/+1 counter from <self>"                     → CR 615 `damagePreventionCounterRemoval`
 *   "Prevent all [combat | noncombat] damage that would be dealt [to] [and
 *    dealt by] <parties>"                           → CR 615.1a `damage-prevention`
 *   "You [and <group>] have hexproof | shroud"      → CR 702.11c `player-keyword`
 *   "<grantee> may cast <class> spells [without paying
 *    their mana costs] [as though they had flash]"  → CR 601.3 `cast-permission`
 *   "While an opponent is choosing targets as part of casting a spell they
 *    control or activating an ability they control, that player must choose
 *    at least one Flagbearer on the battlefield if able"
 *                                                   → CR 601.2c `target-choice-requirement`
 *
 * The frames are combined with `oneOf`, never a cascade: they are told apart by
 * a verb in the middle of the line rather than by a first word, so "first rule
 * that matches" would be a genuine coin flip rather than a harmless one, and
 * `oneOf` turns a line two frames both accept into a failed card instead of an
 * arbitrary reading (`rule.ts`).
 *
 * ── What v1 refuses, and why each refusal is the point ────────────────────
 *
 * CONDITIONAL statics ("… as long as …", CR 611.3a) are read in both word
 * orders behind one closed set of conditions (`readStaticCondition`): what a
 * player controls, life gained or lost this turn. A graveyard count is read
 * behind its ability word only ("Threshold — …").
 * The controls count is not a second vocabulary — it is the `controls`
 * condition a trigger's intervening-if carries, over the shared descriptor.
 * Every other "as long as" ("it's untapped", "you have …") still fails the
 * line.
 *
 * ENCHANTED-scope statics are read by their own frames, which lean on the
 * Aura's "Enchant <filter>" line:
 *
 *   "Enchanted <noun> gets +N/+N[ and <rest>]"      → layer 7c, host scope
 *   "Enchanted <noun> has <keyword>[, …, and <kw>]" → layer 6, host scope
 *   'Enchanted <noun> has "<activated ability>"'    → layer 6 `activated-grant`
 *   "Enchanted <noun> can't attack[ or block]"      → CR 508.1c / 509.1b
 *   "Enchanted creature doesn't untap during its controller's untap step"
 *                                                   → CR 502.3 `does-not-untap`
 *   "You control enchanted <noun>"                  → layer 2 `control-change`
 *
 * "Enchanted" names ONE object — the Aura's host (CR 303.4b) — so these
 * frames carry no filter at all; the scope is an identity, and it is lowered
 * to the `AURA_AFFECTS_HOST` predicate every hand-written Aura declares. That
 * the card IS an Aura is a card-level fact, checked in `lower.ts` against the
 * enchant line, not here.
 *
 * EQUIPPED-scope statics are read by their own frame, beside the Equipment's
 * "Equip {N}" line:
 *
 *   "Equipped creature gets +N/+N[ and has <keyword>[, …, and <kw>]]"
 *   "Equipped creature has <keyword>[, …, and <kw>]"
 *
 * "Equipped creature" is the one creature the Equipment is attached to
 * (CR 301.5a), lowered to the same `AURA_AFFECTS_HOST` scope the Aura frames
 * use — the hand-written Equipment (Batterskull, Skullclamp) declares it too.
 * The frame reads the P/T clause and the keyword list, and one more form:
 *
 *   "Equipped creature gets +N/+N and loses <keyword>"
 *
 * (Colossus Hammer, Starforged Sword), and a P/T clause "for each <set>"
 * (Nettlecyst, `readCountedPump`). A quoted grant, "loses" with no P/T clause
 * before it or more than one keyword after it, "is every creature type" and a
 * combat restriction are each refused, as is the sentence on a card that is
 * not an Equipment.
 *
 * SINGULAR "gets" with any OTHER subject is refused: essentially every printed
 * "<x> gets +N/+N." with a singular subject is either attached-scope or
 * carries an "as long as" clause, so a rule for it would exist to accept the
 * half of a sentence it understood.
 */

import { readNumberWord, YOUR_SPEED } from "./quantity";
import { isEachSpell, readSpellClasses, readSpellFilter } from "./spellClass";
import {
    graveyardCastForLifeRule,
    playFromLibraryTopRule,
} from "./zoneCastPermission";
import type { SpellFilter } from "../../../cards/filters";
import type { CastProvenanceTest } from "../../../cards/castProvenance";
import { castProvenanceRule } from "./castProvenance";
import { isSelfPhrase } from "./cost";
import {
    abilityLossPtSetRule,
    animateManaValueRule,
    basicLandTypesAddRule,
    chosenTypePumpRule,
    chosenTypeYouControlPumpRule,
    readForEachTerm,
    selfPtCdaCountRule,
    selfPtCdaExiledTotalsRule,
    type CharacteristicStaticIR,
} from "./characteristicStatic";
import {
    controlsRule,
    graveyardCountRule,
    atLeastOtherControlledFilter,
    atMostControlledFilter,
    singularControlledFilter,
    type ConditionIR,
    type YouControlAtMostIR,
    type StaticConditionIR,
    lifeChangedAsLongAsRule,
    staticControlsRule,
} from "./condition";
import {
    assembleSentences,
    capitalise,
    sentenceRule,
    signedModifier,
    uncapitalise,
    type EffectSentenceIR,
} from "./effectClause";
import {
    COLOR_WORDS,
    descriptorRule,
    narrowedStackRequirement,
    permanentFilterFromDescriptor,
    staticSetDescriptorRule,
    staticFilterFromDescriptor,
    targetFilterRule,
    type DescriptorIR,
    type StaticFilterEvaluation,
} from "./targetFilter";
import { keywordVocabulary } from "./keywordVocabulary";
import {
    BASIC_LAND_SUBTYPE_ORDER,
    CREATURE_SUBTYPES,
    isPermanentSubtype,
    isInvariantPluralSubject,
} from "./subtypes";
import {
    readAbilityOnHost,
    registerQuotedAbilityReaders,
    type HostAbilityIR,
} from "./quotedAbilityReader";
import {
    quotedSentence,
    readLoss,
    readTypePhrase,
    splitPredicates,
    typeEffects,
    type CharacteristicEffectIR,
    type TypePhraseIR,
} from "./characteristicPredicate";
import type { KeywordIR, ManaRiderIR, SlotIR } from "../ir";
import { activatedSlot } from "../slots/activated";
import { manaAbilitySlot } from "../slots/manaAbility";
import { keywordLineSlot } from "../slots/keywordLine";
import { triggeredSlot } from "../slots/triggered";
import type { ParseContext } from "../../types";
import type {
    CardType,
    CastManaValueBound,
    CombatCounterpartFilter,
    CostReductionMeasure,
    GraveyardPlayPermission,
    Color,
    ManaCost,
    PlayerGuardAction,
    TargetRequirement,
} from "../../../cards/types";
import { PERMANENT_TYPES } from "../../../cards/types";
import { readManaCost } from "../../manaCost";
import { SELF_MARKER } from "../../normalize";
import { BASIC_LAND_TYPES } from "../../typeLine";
import type {
    CompiledAttackCondition,
    CompiledCdaTerm,
    CompiledPtBuffCount,
    CompiledSpellFilter,
} from "../../../cards/compiledStatics";
import { isOwnName } from "./ownName";
import {
    DAMAGE_PARTY_FILTER_FIELDS,
    type DamageMultiplySource,
    type DamageParty,
    type DamageRecipientScope,
    type GraveyardExileScope,
} from "../../../cards/compiledReplacements";
import { parseWard } from "../../../cards/abilities/ward";
import { readSubtypeList } from "./subtypeList";
import type { EffectCardFilter, PermanentFilter } from "../../../cards/types";
import {
    fail,
    ok,
    oneOf,
    pattern,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
    terminated,
} from "../../rule";

export const STATIC_CLAUSE = "static clause";

/** The permanent types an activation lock's sentence can name. */
type ActivationLockType = "Artifact" | "Creature" | "Land" | "Planeswalker";

/**
 * What one static line means.
 *
 * Two members carry an engine-side `PermanentFilter` rather than a
 * `DescriptorIR`: the descriptor → filter conversion is where a phrase the
 * static site cannot honour is REFUSED (`staticFilterFromDescriptor`), and
 * doing it at parse time is what makes "we read the line" and "we can encode
 * it" one answer instead of a parse that lowering later has to walk back.
 */
export type StaticClauseIR =
    /** CR 613 — the frames that SET a characteristic (`characteristicStatic.ts`). */
    | CharacteristicStaticIR
    /** CR 613.4c layer 7c — an anthem or a tribal lord. */
    | {
          readonly kind: "pt-buff";
          readonly filter: PermanentFilter;
          readonly power: number;
          readonly toughness: number;
          /** CR 702.179f — "+X/+0, where X is your speed": `power` and
           *  `toughness` are the amount PER point of the controller's speed. */
          readonly perYourSpeed?: true;
          /** CR 122.1 — "+N/+N for each <kind> counter on <this permanent>":
           *  the amount PER counter of the kind on the source. */
          readonly perSourceCounter?: SourceCountersCount;
      }
    /** CR 613.1f layer 6 — keywords granted to a matching set. */
    | {
          readonly kind: "keyword-grant";
          readonly filter: PermanentFilter;
          readonly keywords: readonly KeywordIR[];
      }
    /** CR 613.4b layer 7b — "<set> have base power and toughness N/N" /
     *  "<set> have base toughness N": base P/T set, both halves or toughness
     *  alone. */
    | {
          readonly kind: "base-pt-set";
          readonly filter: PermanentFilter;
          readonly power?: number;
          readonly toughness: number;
      }
    /** CR 113.1a + CR 613.1f layer 6 — a quoted activated, mana or triggered
     *  ability granted to a matching set. */
    | {
          readonly kind: "ability-grant";
          readonly filter: PermanentFilter;
          /** The quoted text, full stop included — the granted ability's own
           *  Oracle text. */
          readonly text: string;
          readonly ability: QuotedAbilityIR;
      }
    /** CR 701.6a + CR 101.2 — "[<class>] spells [you control] can't be
     *  countered". `spells` absent: every spell. */
    | {
          readonly kind: "spell-counter-immunity";
          readonly spells?: Omit<CompiledSpellFilter, "controller">;
          readonly controlledBy: "any-player" | "controller";
      }
    /**
     * CR 612.6 + CR 613.1c — "As long as the top card of your graveyard is a
     * creature card, <self> has the full text of that card and has the text
     * "<ability>"": a layer-3 full-text effect, with the quoted ability kept.
     */
    | {
          readonly kind: "full-text-effect";
          readonly from: "controller-graveyard-top";
          readonly requiresType: "Creature";
          /** The quoted ability's Oracle text, resolved to an id in `lower.ts`. */
          readonly retainedAbilityText: string;
      }
    /**
     * CR 113.6b + CR 611.3a — "As long as <self> is in your graveyard and you
     * control a <descriptor>, <filter> have <keyword>": a keyword grant whose
     * source functions from its owner's graveyard, gated on a controls count.
     */
    | {
          readonly kind: "graveyard-keyword-grant";
          readonly filter: PermanentFilter;
          readonly keyword: KeywordIR;
          readonly condition: ConditionIR;
      }
    /** CR 606.3 — raises the source's own loyalty activation allowance. */
    | {
          readonly kind: "loyalty-activation-allowance";
          readonly extra: number;
      }
    /** CR 601.2f — a cost modifier on a class of spells, or (CR 602.2b) on
     *  the activated abilities of a class of permanents. */
    | ({
          readonly kind: "cost-modifier";
          readonly direction: "more" | "less";
          /** Generic mana, or a mana cost when it has a coloured part. */
          readonly amount: number | ManaCost;
          /** CR 601.2i — "the first <type> spell you cast each turn". */
          readonly onlyAnnouncersNthSpellThisTurn?: {
              readonly nth: number;
              readonly types?: readonly CardType[];
          };
          /** "for each <permanent> you control": `amount` is per match. */
          readonly perControlled?: PermanentFilter;
          /** CR 601.2f — "except during its controller's turn". */
          readonly onlyOutsideAnnouncersTurn?: true;
          /** CR 601.2a — "from anywhere other than your hand". */
          readonly onlyOutsideAnnouncersHand?: true;
          /** CR 702.179f — "{X} less, where X is your speed": `amount` is
           *  the reduction PER point of the controller's speed. */
          readonly perYourSpeed?: true;
      } & (
          | {
                readonly spells: CompiledSpellFilter;
                readonly abilities?: never;
            }
          | {
                readonly abilities: PermanentFilter;
                readonly spells?: never;
            }
      ))
    /** CR 508.1d / 508.1h — a per-attacker mana cost to attack you. */
    | {
          readonly kind: "attack-mana-tax";
          readonly attackers: PermanentFilter;
          readonly perAttacker: number;
      }
    /** CR 508.1c — a flat prohibition: matching creatures can't attack you. */
    | {
          readonly kind: "attack-prohibition";
          readonly attackers: PermanentFilter;
      }
    /** CR 602.5 / 605.1a — "Activated abilities of <permanent types> [your
     *  opponents control] can't be activated[ unless they're mana
     *  abilities]": every matching permanent's activated abilities are locked
     *  while the source is on the battlefield, mana abilities included unless
     *  the tail exempts them. */
    | {
          readonly kind: "activation-lock";
          readonly permanentTypes: readonly ActivationLockType[];
          readonly opponentsOnly: boolean;
          readonly exemptManaAbilities: boolean;
      }
    /** CR 603.2 — "<objects> entering [or dying] don't cause abilities to
     *  trigger": the matching objects' entering (and dying) events trigger
     *  nothing while the source is on the battlefield. */
    | {
          readonly kind: "trigger-suppression";
          readonly types: readonly ("Artifact" | "Creature")[];
          readonly dying: boolean;
      }
    /** CR 601.3 / 118.9 — a board permission to cast a CLASS of spells. */
    | {
          readonly kind: "cast-permission";
          readonly grantee: "any-player" | "controller";
          readonly filter: EffectCardFilter;
          readonly withoutPayingManaCost?: true;
          readonly asThoughFlash?: true;
      }
    /** CR 614.1c / 122.1 — "<self> enters with N <kind> counters on it":
     *  the entry replacement with no other rider (Gemstone Mine). `"X"`:
     *  CR 107.3m — the X chosen as the spell was cast (Chalice of the Void),
     *  legal only on a card whose mana cost prints {X} (checked in `lower.ts`). */
    | {
          readonly kind: "enters-with-counters";
          readonly counters: {
              readonly type: string;
              /** `countedSet`: CR 614.12 — "… on it for each <set>", one
               *  counter per member of the set as the permanent enters. */
              readonly count:
                  | number
                  | "X"
                  | { readonly countedSet: CompiledCdaTerm };
          };
          /** CR 614.1c + CR 119.3 — "… on it if an opponent lost life this
           *  turn": the counters only when some opponent of the controller
           *  has lost life this turn as the permanent enters. */
          readonly ifOpponentLostLifeThisTurn?: true;
          /** CR 614.1c + CR 400.7d — "… on it if you cast it from your hand":
           *  the counters only when the spell this permanent was answers. */
          readonly ifCast?: CastProvenanceTest;
      }
    /** CR 614.1c / 122.1 — how this permanent enters. */
    | {
          readonly kind: "enters-tapped";
          readonly counters?: { readonly type: string; readonly count: number };
      }
    /** CR 614.12 — "As <self> enters, you may pay N life. If you
     *  don't, it enters tapped": the shockland pay-choice, made before the
     *  permanent enters (CR 614.12a). */
    | { readonly kind: "enters-tapped-unless-pay-life"; readonly life: number }
    /** CR 701.4a / 614.12 — "As <self> enters, you may behold a <quality>.
     *  If you don't, <self> enters tapped": the behold land's entry choice,
     *  made before the permanent enters (CR 614.12a). */
    | {
          readonly kind: "enters-tapped-unless-behold";
          readonly filter: PermanentFilter;
      }
    /** CR 614.1d — "<self> enters tapped unless you control <a descriptor>":
     *  the board-conditional entry replacement, read as the permanent enters. */
    | {
          readonly kind: "enters-tapped-unless-controls";
          readonly condition: ConditionIR | YouControlAtMostIR;
      }
    /** CR 614.1d — "<self> enters tapped if it's not your turn": the entry
     *  replacement conditioned on whose turn it is as the permanent enters. */
    | { readonly kind: "enters-tapped-if-not-your-turn" }
    /** CR 723.3a — "<self> enters prepared": the designation, given as the
     *  permanent enters (the `enters-tapped` shape). */
    | { readonly kind: "enters-prepared" }
    /**
     * CR 113.6g — "This spell can't be countered.": a card-level flag the
     * counter choke point reads (`CardDefinition.cantBeCountered`), on a
     * permanent spell and on an instant or sorcery alike.
     */
    | { readonly kind: "cant-be-countered" }
    /**
     * CR 103.6a — "If this card is in your opening hand, you may begin the
     * game with it on the battlefield": an opening-hand action the card
     * declares (`CardDefinition.openingHandAction`), taken in the CR 103.6
     * window before the first turn — not a static of the permanent.
     */
    | { readonly kind: "begin-on-battlefield" }
    /**
     * CR 903.3a — "<self> can be your commander.": a deck-construction ability
     * the card declares (`CardDefinition.deckConstructionAbility`), which
     * functions before the game begins (CR 113.6n) — not a static of the
     * permanent.
     */
    | { readonly kind: "can-be-your-commander" }
    /**
     * CR 100.2a / 113.6n — "A deck can have any number of cards named <self>.":
     * the other deck-construction ability, on the same card field.
     */
    | { readonly kind: "any-number-of-copies" }
    /**
     * CR 614.1c / 614.12a / 205.3m — "As this creature enters, choose a
     * creature type": a choice made BEFORE the permanent enters, over the
     * whole CR 205.3m creature-type list, kept on the permanent for the
     * abilities that read "the chosen type" (CR 607.2d).
     */
    | { readonly kind: "as-enters-choose-creature-type" }
    /**
     * CR 614.12a / 201.4 / 201.4a — "As this creature enters, choose a
     * nonland card name" (`names: "nonland"`) or "choose a card name"
     * (`names: "any"`): the name kept on the permanent (`chosenName`) for
     * the abilities that read "the chosen name".
     */
    | {
          readonly kind: "as-enters-choose-card-name";
          readonly names: "nonland" | "any";
      }
    /**
     * CR 614.1c / 614.12a — "As this artifact enters, choose an opponent": a
     * choice made BEFORE the permanent enters, kept on the permanent as its
     * `chosenPlayerId` for the abilities that read "the chosen player".
     */
    | { readonly kind: "as-enters-choose-opponent" }
    /** CR 614.12a / 105.1 — "As this enters, choose a color". */
    | { readonly kind: "as-enters-choose-color" }
    /** CR 614.12a — "As this enters, choose a color and an opponent": the two
     *  choices of one replacement, stored as `chosenModeId` and
     *  `chosenPlayerId`. */
    | { readonly kind: "as-enters-choose-color-and-opponent" }
    /** CR 614.1c / 614.12a — "<self> enters tapped. As it enters, choose a
     *  color": two replacement effects on the one entry, one line. */
    | { readonly kind: "enters-tapped-choose-color" }
    /** CR 601.3a — "Spells with the chosen name can't be cast." Reads the
     *  `chosenName` an `as-enters-choose-card-name` line of the SAME card
     *  made (checked in `lower.ts`). */
    | { readonly kind: "chosen-name-spells-cant-be-cast" }
    /** CR 602.5 / 113.7 — "Activated abilities of sources with the chosen
     *  name can't be activated[ unless they're mana abilities]." Reads the
     *  `chosenName` an `as-enters-choose-card-name` line of the SAME card
     *  made (checked in `lower.ts`); CR 605.1a — the tail exempts mana
     *  abilities. */
    | {
          readonly kind: "chosen-name-activation-lock";
          readonly exemptManaAbilities: boolean;
      }
    /**
     * CR 614.1c / 702.33e — "If this creature was kicked, it enters with N
     * <kind> counters on it" (`per: "kicked"`) and "This creature enters with
     * N <kind> counters on it for each time it was kicked" (`per: "each-kick"`,
     * CR 702.33d — a multikicked spell is kicked once per payment). An entry
     * rider like `enters-tapped`, whose COUNT is read off the kicker payment
     * record rather than printed.
     */
    | {
          readonly kind: "kicked-enters-with";
          /** `"discarded-card-mv"`: "X +1/+1 counters …, where X is the
           *  discarded card's mana value" — the card the kicker's discard leg
           *  gave up, read as it last existed (CR 608.2h). */
          readonly counters: {
              readonly type: string;
              readonly count: number | "discarded-card-mv";
          };
          readonly per: "kicked" | "each-kick";
          /** CR 702.33f — "kicked with its {1}{U} kicker": the PRINTED cost
           *  of the one kicker this rider reads, resolved to a kicker id in
           *  lowering (the id is a fact about the kicker line, not this one).
           *  Absent: "if this creature was kicked" — any kicker. */
          readonly kickedWith?: ManaCost;
          /** CR 614.1c — "… and with <keyword>" / "… and with \"<ability>\"":
           *  what the kicked permanent ALSO enters with, in printed order. */
          readonly grants?: readonly SelfGrantIR[];
      }
    /** CR 502.3 — "doesn't untap during your untap step". */
    | { readonly kind: "does-not-untap" }
    /** CR 509.1b — "<self> can't be blocked except by N or more creatures":
     *  an evasion restriction with no keyword name of its own (menace is the
     *  N = 2 keyword, CR 702.111b), lowered to the `minimum-blockers:N`
     *  marker the combat registry reads. */
    | { readonly kind: "minimum-blockers"; readonly count: number }
    /** CR 509.1b — "<self> can't be blocked": an evasion restriction no
     *  creature satisfies, lowered to the `unblockable` keyword the combat
     *  registry's evasion rule reads (the keyword Nightwhorl Hermit's
     *  threshold body grants). */
    | { readonly kind: "self-unblockable" }
    /** CR 401.5 — "Play with the top card of your library revealed". */
    | { readonly kind: "reveal-library-top" }
    /** CR 701.18c + CR 402.3 — "Your opponents play with their hands
     *  revealed": every other player's hand, face up to all, while the
     *  source is on the battlefield. */
    | { readonly kind: "reveal-hands"; readonly scope: "opponents" }
    /** CR 401.5 — "You may look at the top card of your library any time":
     *  the private half of the same rule, visible to the controller alone. */
    | { readonly kind: "look-at-library-top" }
    /** CR 305.1-analog — "You may play lands from your graveyard": the
     *  land-play special action with its hand zone lifted to the graveyard. */
    | { readonly kind: "graveyard-land-play" }
    /** CR 601.3 — "You may cast this card from your graveyard": the card's
     *  own permission, functioning from its owner's graveyard (CR 113.6b). */
    | { readonly kind: "cast-self-from-graveyard" }
    /** CR 601.3 + CR 102.1 — "Your opponents can't cast spells during your
     *  turn": a cast prohibition on every opponent of the source's controller
     *  while that controller is the active player. */
    | { readonly kind: "opponents-cant-cast-during-your-turn" }
    /** CR 601.3 + CR 101.2 — "Each player can't cast more than one
     *  [non<type>] spell each turn": a cast prohibition on every player who
     *  has already cast such a spell this turn. */
    | {
          readonly kind: "each-player-one-spell-per-turn";
          /** CR 205.2b — "noncreature spell": the one card type whose spells
           *  neither count nor are forbidden. Absent: every spell. */
          readonly excludeType?: CardType;
      }
    /** CR 601.3 + CR 101.2 — "You can't cast more than one spell each
     *  turn": the same cap, on the source's controller alone. */
    | { readonly kind: "you-one-spell-per-turn" }
    /** CR 601.3 + CR 105.2 — "Players can't cast spells that share a color
     *  with the spell most recently cast this turn": a cast prohibition on
     *  every player, read against the colours of the last spell cast. */
    | { readonly kind: "last-spell-colour-cast-lock" }
    /** CR 121.2b + CR 101.2 — "Each player can't draw more than one card each
     *  turn" / "Each opponent can't …": a cap on the cards each named player
     *  draws in a turn. */
    | {
          readonly kind: "per-turn-draw-cap";
          readonly players: "any" | "opponent";
          readonly max: number;
      }
    /** CR 601.3 + CR 202.3 — "Noncreature spells with mana value 4 or greater
     *  can't be cast" / "Each opponent can't cast noncreature spells with mana
     *  value greater than the number of lands that player controls": a cast
     *  prohibition on a class of spells above a mana value. */
    | {
          readonly kind: "mana-value-cast-lock";
          readonly casters: "any" | "opponent";
          readonly excludeType: CardType;
          readonly bound: CastManaValueBound;
      }
    /** CR 601.3 + CR 307.1 — "Each opponent can cast spells only any time
     *  they could cast a sorcery": every opponent of the source's controller
     *  held to sorcery timing for every spell. */
    | { readonly kind: "opponents-sorcery-timing-lock" }
    /**
     * CR 509.1b — "This creature can't block": the source's own printed
     * restriction as a BLOCKER. The Aura twin ("Enchanted creature can't
     * block") is an `enchanted-host` effect; this one binds the card itself.
     */
    | {
          readonly kind: "self-block-restriction";
          readonly sentence: string;
          /** CR 509.1b — "… unless you control more creatures than attacking
           *  player": the block is legal only while the blocker's controller
           *  controls more creatures than the attacker's controller. */
          readonly unlessControlMoreCreatures?: true;
          /** CR 509.1b — "… can block only creatures with flying": the block
           *  is legal only against an attacker matching this filter. */
          readonly onlyAgainst?: { readonly keyword: "flying" };
      }
    /**
     * CR 509.1b — "This creature can't be blocked [except] by <blocker
     * group>": the source's own printed evasion restriction, naming who may
     * NOT block it ("by") or the only creatures that may ("except by").
     */
    | ({
          readonly kind: "self-evasion-restriction";
          readonly sentence: string;
      } & (
          | { readonly neverAgainst: CombatCounterpartFilter }
          /** "… can't be blocked EXCEPT by <group>": only a blocker matching
           *  the group may block the source. */
          | { readonly onlyBlockedBy: CombatCounterpartFilter }
      ))
    /** CR 508.1d — "This creature attacks each combat if able": the source's
     *  own printed attack requirement. */
    | { readonly kind: "self-attack-requirement"; readonly sentence: string }
    /**
     * CR 508.1c — "This creature can't attack unless <condition>": the
     * source's own printed attack restriction, lifted when `unless` holds.
     */
    | {
          readonly kind: "self-attack-restriction";
          readonly unless: CompiledAttackCondition;
          readonly sentence: string;
      }
    /**
     * CR 502.3 — an untap-step lock over a SET: "Islands don't untap during
     * their controllers' untap steps" (`maxUntap: 0`), "players can't untap
     * more than one land during their untap steps" (`maxUntap: 1`). The
     * source's own "doesn't untap during your untap step" is the separate
     * `does-not-untap` marker above.
     */
    | {
          readonly kind: "untap-lock";
          readonly filter: PermanentFilter;
          readonly maxUntap: number;
          /** CR 611.3a — "As long as <self> is untapped, …". */
          readonly whileSourceUntapped?: true;
          /** CR 605.1a — "with an activated ability that isn't a mana ability". */
          readonly nonManaActivatedAbility?: true;
      }
    /** CR 614.10 / 502.3 — "Players skip their untap steps": no permanent of
     *  any player untaps. Lowered to an `untap-lock` over every permanent
     *  type — the encoding the hand-written Stasis writes. */
    | { readonly kind: "skip-untap-steps" }
    /** CR 614.1d — "<plural descriptor> enter tapped": a replacement on every
     *  matching permanent entering, whoever controls it. */
    | { readonly kind: "enters-tapped-lock"; readonly filter: PermanentFilter }
    /** CR 614.1d / 616.1 — "Lands you control enter untapped": a replacement
     *  on every matching permanent the source's controller controls,
     *  outranking a tapped-entry replacement on the same event. */
    | {
          readonly kind: "enters-untapped-replacement";
          readonly filter: PermanentFilter;
      }
    /** CR 614.1c — "Other creatures you control enter with an additional +1/+1
     *  counter on them[ for each opponent who lost life this turn]": a
     *  replacement on every matching permanent the source's controller
     *  controls as it enters. */
    | {
          readonly kind: "additional-entry-counters";
          readonly filter: PermanentFilter;
          readonly counterType: string;
          readonly count: number;
          readonly perOpponentWhoLostLife?: true;
      }
    /** CR 105.3 / 109.2a / 109.2b — "All cards that aren't on the
     *  battlefield, spells, and permanents are colorless": a layer-5 colour
     *  set over every object in every zone. */
    | {
          readonly kind: "every-object-color-set";
          readonly colors: readonly Color[];
      }
    /** CR 609.4b — "<You|Players> may spend mana as though it were mana of
     *  any color": the battlefield fixing permission, for the source's
     *  controller or for every player. */
    | {
          readonly kind: "mana-substitution";
          readonly breadth: "any-color";
          readonly grantee?: "each-player";
      }
    /** CR 704.5j — "The "legend rule" doesn't apply to creatures you
     *  control": the matching permanents are left out of that state-based
     *  action. */
    | {
          readonly kind: "legend-rule-exemption";
          readonly filter: PermanentFilter;
      }
    /** CR 614.10 / 504.1 — "Skip your draw step": an unconditional
     *  replacement of the controller's own turn-based draw. Lowered to
     *  `drawStepReplacement`, which suppresses the draw but not the step. */
    | { readonly kind: "skip-draw-step" }
    /**
     * CR 614.1a + CR 614.11 — "If you would draw a card during your draw step,
     * instead you may skip that draw. If you do, <body>" (`skips: "draw"`), or
     * CR 614.10 — "If you would begin your draw step, you may skip that step
     * instead. If you do, <body>" (`skips: "step"`): the draw-step
     * replacement flag plus the choice made AT the step. `effects` is the
     * shared effect grammar's reading of the "If you do" body.
     */
    | {
          readonly kind: "optional-draw-skip";
          readonly skips: "draw" | "step";
          readonly effects: readonly EffectSentenceIR[];
      }
    /** CR 305.2 — "You may play an additional land on each of your turns":
     *  `count` more land plays than the one CR 305.2a already grants. */
    | { readonly kind: "extra-land-drop"; readonly count: number }
    /**
     * CR 614.1a / 614.12 — "If <self> would enter, you may discard a <type>
     * card instead. If you do, put <self> onto the battlefield. If you
     * don't, put it into its owner's graveyard": an as-enters cost the
     * entering permanent's controller may decline, declining sending the
     * permanent to the graveyard.
     */
    | {
          readonly kind: "as-enters-discard";
          readonly filter: { readonly type: CardType };
      }
    /**
     * CR 614.1a / 701.21a — "If <self> would enter, sacrifice a <basic land
     * type> instead. If you do, put <self> onto the battlefield. If you
     * don't, put it into its owner's graveyard": the mandatory sibling of
     * `as-enters-discard`, sending the permanent to the graveyard only when
     * the controller has nothing to sacrifice.
     */
    | {
          readonly kind: "as-enters-sacrifice";
          readonly filter: PermanentFilter;
      }
    /**
     * CR 614.12a / 614.1c — "As <self> enters, exile any number of <type>
     * cards from your graveyard" (Sutured Ghoul): the controller picks any
     * number of their own matching graveyard cards, none included, and they
     * are exiled linked to the entering permanent (CR 607.2b).
     */
    | {
          readonly kind: "as-enters-exile-from-graveyard";
          readonly filter: { readonly type: CardType };
      }
    /**
     * CR 707.2 / 614.1c — "You may have <self> enter as a copy of a creature
     * card in a graveyard, except he's a <own subtypes> in addition to his
     * other types and has <keyword>": an optional as-enters copy whose source
     * is any graveyard's creature card, the except clause adding the
     * permanent's own subtypes and one keyword as copiable values (CR 707.9b, CR 707.9a).
     */
    | {
          readonly kind: "as-enters-graveyard-copy";
          readonly additionalSubtypes: readonly string[];
          readonly additionalKeyword: string;
      }
    /**
     * CR 707.2 / 614.1c / 400.7d — "You may have <self> enter as a copy of any
     * creature on the battlefield with mana value less than or equal to the
     * amount of mana spent to cast this creature, except it's a <subtype> in
     * addition to its other types and it has <keyword>": an optional as-enters
     * copy whose source's mana value is capped by the mana spent to cast the
     * entering permanent, the except clause adding one creature subtype and
     * one keyword as copiable values (CR 707.9b).
     */
    | {
          readonly kind: "as-enters-mana-capped-copy";
          readonly additionalSubtype: string;
          readonly additionalKeyword: string;
      }
    /** CR 702.11c / 702.18a — "You have hexproof", "You have shroud": a
     *  targeting keyword on the controller, and on each of `groups` printed
     *  beside them ("You and Humans you control have hexproof"). */
    | {
          readonly kind: "player-keyword";
          readonly keyword: KeywordIR;
          readonly groups: readonly PermanentFilter[];
      }
    /** CR 101.2 / 611.3a — "Spells and abilities your opponents control can't
     *  cause you to …": the actions an opponent's spell or ability can't make
     *  the source's controller perform. */
    | {
          readonly kind: "opponents-cant-cause";
          readonly actions: readonly PlayerGuardAction[];
      }
    /** CR 119.7 / 611.3a — "Players can't gain life": no player gains life
     *  while the source is on the battlefield. */
    | { readonly kind: "players-cant-gain-life" }
    /** CR 615.12 / 611.3a — "Damage can't be prevented": no damage is
     *  prevented, from any source to any recipient, while the source is on
     *  the battlefield. */
    | { readonly kind: "damage-cant-be-prevented" }
    /** CR 402.2 / 514.1 — "You have no maximum hand size" / "Players have no
     *  maximum hand size": the cleanup-step discard never applies to the
     *  holder. `holders` is whose maximum hand size is removed — the source's
     *  controller, or every player. */
    | {
          readonly kind: "no-maximum-hand-size";
          readonly holders: "controller" | "each-player";
      }
    /** CR 601.3 + CR 305.1 — "You may play lands and cast spells from the top
     *  of your library": the controller's permission to play the top land and
     *  cast the top spell of their own library. Lowered to the card-level
     *  `playsLandsFromTopOfLibrary` + `castsSpellsFromTopOfLibrary`.
     *  `spellFilter` is the class the permission names ("Goblin spells",
     *  "spells with mana value 4 or greater"); `spellsOnly` marks the
     *  wording with no land half. */
    | {
          readonly kind: "play-from-library-top";
          readonly spellsOnly?: true;
          readonly spellFilter?: SpellFilter;
      }
    /** CR 601.3 + CR 601.2b — "you may cast <class> spells from your graveyard
     *  by paying N life in addition to their other costs", as the engine's
     *  graveyard play permission record (ADR 0093). */
    | {
          readonly kind: "graveyard-cast";
          readonly permission: GraveyardPlayPermission;
      }
    /** CR 702.8a + CR 307.1 + CR 603.7a — "You may cast this spell as though
     *  it had flash. If you cast it any time a sorcery couldn't have been
     *  cast, the controller of the permanent it becomes sacrifices it at the
     *  beginning of the next cleanup step." Lowered to `castAsThoughFlash`
     *  and an entered trigger gated on the cast-time timing snapshot. */
    | { readonly kind: "flash-cast-cleanup-sacrifice" }
    /** CR 601.3c — "You may cast this spell as though it had flash if you pay
     *  {N} more to cast it." Lowered to `flashSurcharge`, the additional cost
     *  charged only on a cast outside sorcery timing. */
    | { readonly kind: "flash-surcharge"; readonly generic: number }
    /** CR 601.2f + CR 305.6 — "Domain — This spell costs {N} less to cast for
     *  each basic land type among lands you control." Lowered to a
     *  `selfCostReduction` on the domain census. */
    | { readonly kind: "domain-self-cost-reduction"; readonly generic: number }
    /** CR 601.2f — "This spell costs {N} less to cast if you control a
     *  <descriptor>." A flat reduction gated on the caster's board. Lowered
     *  to a `selfCostReduction` with `ifControls`. */
    | {
          readonly kind: "controls-self-cost-reduction";
          readonly generic: number;
          readonly ifControls: PermanentFilter;
      }
    /** CR 601.2c + CR 601.2f — "This spell costs {N} less to cast if it
     *  targets a <descriptor>." Lowered to a `selfCostReduction` with
     *  `ifTargets`. */
    | {
          readonly kind: "targets-self-cost-reduction";
          readonly reduction: ManaCost;
          readonly ifTargets: TargetRequirement;
      }
    /** CR 601.2b + CR 601.2f — "As an additional cost to cast this spell, you
     *  may sacrifice any number of <permanents>. This spell costs {N} less to
     *  cast for each permanent sacrificed this way." Lowered to
     *  `sacrificeCostReduction`. */
    | {
          readonly kind: "sacrifice-cost-reduction";
          readonly filter: PermanentFilter;
          readonly perPermanent: number;
      }
    /** CR 601.2b + CR 601.2f — the same cost paid by exiling cards of one
     *  colour from hand. Lowered to `handExileCostReduction`. */
    | {
          readonly kind: "hand-exile-cost-reduction";
          readonly color: Color;
          readonly perCard: number;
      }
    /** CR 601.2f + CR 404.1 — "This spell costs {N} less to cast for each
     *  <type> card in your graveyard", its exile-and-graveyard twin, and
     *  "{X} less …, where X is the number of cards in your graveyard that
     *  are …". Lowered to a `selfCostReduction` on the owned-cards census. */
    | {
          readonly kind: "owned-cards-self-cost-reduction";
          readonly generic: number;
          readonly cardTypes: readonly CardType[];
          readonly zones: readonly ("graveyard" | "exile")[];
          /** CR 716.2a — "and/or have an Adventure". */
          readonly orHasAdventure?: true;
      }
    /** CR 601.2f — "This spell costs {N} less to cast for each <thing>
     *  this turn", counted over one of the caster's per-turn tallies. Lowered
     *  to a `selfCostReduction` on that tally's census. */
    | {
          readonly kind: "turn-tally-self-cost-reduction";
          readonly generic: number;
          readonly countMode: TurnTallyCensus;
      }
    /** CR 601.2f — "This spell costs {X} less to cast, where X is the
     *  greatest | total power | toughness | mana value among | of <permanents>
     *  you control." Lowered to a `selfCostReduction` whose permanent count
     *  carries a `measure`. */
    | {
          readonly kind: "aggregate-self-cost-reduction";
          readonly filter: PermanentFilter;
          readonly aggregate: CostReductionMeasure["aggregate"];
          readonly characteristic: CostReductionMeasure["characteristic"];
      }
    /** CR 614.1a — "If <self> would be put into a graveyard from anywhere,
     *  reveal <self> and shuffle it into its owner's library instead".
     *  Lowered to `shuffleFromAnywhere`. */
    | { readonly kind: "shuffle-from-anywhere" }
    /** CR 615 — "If damage would be dealt to <self>, prevent that damage.
     *  Remove a +1/+1 counter from <self>". Lowered to
     *  `damagePreventionCounterRemoval`. */
    | { readonly kind: "damage-prevention-counter-removal" }
    /** CR 615.1a — "Prevent all [combat | noncombat] damage that would be
     *  dealt [to <parties>] [and dealt by <parties>]". Lowered to the
     *  `damage-prevention` replacement descriptor. `host` is the noun of an
     *  "enchanted <noun>" party (CR 303.4b). */
    | {
          readonly kind: "damage-prevention";
          readonly damage?: "combat" | "noncombat";
          readonly to?: readonly DamageParty[];
          readonly by?: readonly DamageParty[];
          readonly host?: HostNoun;
      }
    /** CR 614.1a + CR 120.4c — "If you control a creature, damage that would
     *  reduce your life total to less than N reduces it to N instead".
     *  Lowered to `damageLifeFloor`. */
    | { readonly kind: "damage-life-floor"; readonly floor: number }
    /** CR 614.1a / 121.2 — "If you would draw a card, draw N cards instead".
     *  Lowered to a `draw-count` compiled replacement. */
    | { readonly kind: "draw-count-replacement"; readonly count: number }
    /** CR 614.1a — "If a source you control would deal damage to an opponent
     *  or a permanent an opponent controls, it deals that much damage plus N
     *  instead". Lowered to a `damage-bonus` compiled replacement. */
    | {
          readonly kind: "damage-bonus-replacement";
          readonly amount: number;
          /** "a Lizard, Mouse, Otter, or Raccoon you control"; absent, any
           *  source you control. */
          readonly sourceSubtypes?: readonly string[];
          /** "to a permanent or player"; absent, an opponent or a permanent
           *  an opponent controls. */
          readonly recipient?: "any";
      }
    /** CR 701.10g — "If a source would deal damage to a permanent or player,
     *  it deals double that damage instead". Lowered to a `damage-multiply`
     *  compiled replacement. */
    | {
          readonly kind: "damage-double-replacement";
          readonly source: DamageMultiplySource;
          readonly recipient: DamageRecipientScope;
      }
    /** CR 614.1a / 111.1 — "If one or more tokens would be created [under
     *  your control], twice that many of those tokens are created instead".
     *  Lowered to a `token-count` compiled replacement. */
    | {
          readonly kind: "token-count-replacement";
          readonly controller: "you" | "any";
      }
    /** CR 614.1a / 122.6 — "If one or more +1/+1 counters would be put on a
     *  creature you control, that many plus one +1/+1 counters are put on it
     *  instead". Lowered to a `counter-count` compiled replacement. */
    | {
          readonly kind: "counter-count-replacement";
          readonly delta: number;
      }
    /** CR 614.1a / 122.6a — "If you would put one or more counters on a
     *  permanent or player, put twice that many of each of those kinds of
     *  counters on that permanent or player instead". Lowered to a
     *  `counter-count-you-put` compiled replacement. */
    | { readonly kind: "counter-count-you-put-replacement" }
    /** CR 614.1a — "If a creature an opponent controls would die, exile it
     *  instead" / "If a card [or token] would be put into <whose> graveyard
     *  from anywhere, exile it instead". Lowered to a `graveyard-exile`
     *  compiled replacement. */
    | {
          readonly kind: "graveyard-exile-replacement";
          readonly scope: GraveyardExileScope;
      }
    /** CR 104.3b — "You don't lose the game for having 0 or less life".
     *  Lowered to a `loss-exemption` compiled replacement. */
    | { readonly kind: "zero-life-loss-exemption" }
    /**
     * CR 601.2c — "While an opponent is choosing targets as part of casting a
     * spell they control or activating an ability they control, that player
     * must choose at least one <subtype> on the battlefield if able". The
     * objects that SATISFY the requirement are named by a creature type, not
     * by the source: the clause says "at least one Flagbearer", not "at least
     * one of me".
     */
    | {
          readonly kind: "target-choice-requirement";
          readonly binds: "opponents";
          readonly subtype: string;
      }
    /**
     * CR 611.3a / 613.4c — "This creature gets +N/+N as long as you control a
     * <descriptor>" / "Threshold — This creature gets +N/+N as long as there
     * are seven or more cards in your graveyard": the permanent's own layer-7c
     * buff, present only while the condition holds (re-checked at every layer
     * read).
     */
    | {
          readonly kind: "self-pt-buff-conditional";
          readonly power: number;
          readonly toughness: number;
          readonly condition: StaticConditionIR;
      }
    /**
     * CR 613.4c — "This creature gets +N/+N for each creature card in your
     * graveyard": the permanent's own layer-7c buff, per card of `cardTypes`
     * in its controller's graveyard (CR 404.1, CR 109.5).
     */
    | {
          readonly kind: "self-pt-buff-per-graveyard-card";
          readonly power: number;
          readonly toughness: number;
          readonly cardTypes: readonly CardType[];
      }
    /**
     * CR 613.4c — "This creature gets +N/+N for each <set>": the permanent's
     * own layer-7c buff, per member of the static counted set, re-read at
     * every stat read.
     */
    | {
          readonly kind: "self-pt-buff-counted";
          readonly power: number;
          readonly toughness: number;
          readonly count: CompiledCdaTerm | SourceCountersCount;
      }
    /**
     * CR 613.4c — "This creature gets +N/+N for each [other] <descriptor> you
     * control": the permanent's own layer-7c buff, per permanent of its
     * controller's that `filter` matches. "Other" is the filter's
     * `excludeSource`. `anyController` is "on the battlefield": the count is
     * not kept to one side.
     */
    | {
          readonly kind: "self-pt-buff-per-controlled";
          readonly power: number;
          readonly toughness: number;
          readonly filter: PermanentFilter;
          readonly anyController?: true;
      }
    /**
     * CR 303.4b — one or more effects on the Aura's host ("Enchanted creature
     * gets +2/+2 and has flying", "You control enchanted creature"). `host`
     * is the printed noun, kept so lowering can check it against the Aura's
     * own enchant restriction.
     */
    | {
          readonly kind: "enchanted-host";
          readonly host: HostNoun;
          readonly effects: readonly HostEffectIR[];
          /** CR 702.16n — "This effect doesn't remove this Aura." */
          readonly keepsThisAura?: true;
          /** CR 611.3a — "As long as enchanted <noun> is red or green, …":
           *  the effects apply only while the host is one of these colours. */
          readonly hostColors?: readonly Color[];
      }
    /** CR 205.1b / 613.1 — "<set> are Food artifacts in addition to their
     *  other types and have "<ability>"": the host frames' effects over a
     *  described set. */
    | {
          readonly kind: "set-characteristics";
          readonly filter: PermanentFilter;
          readonly effects: readonly HostEffectIR[];
      }
    /**
     * CR 301.5a — effects on the equipped creature ("Equipped creature gets
     * +1/+0 and has haste"). The scope is the Equipment's host, as an Aura's is
     * (CR 301.5f).
     */
    | {
          readonly kind: "equipped-host";
          readonly effects: readonly HostEffectIR[];
      }
    /**
     * CR 702.178a — "Max speed — <static ability>": an ability the object has
     * only as long as its controller's speed is 4. `effects` is the
     * permanent's own buff and keywords ("This creature gets +1/+2 and has
     * menace"); `others` is any other static clause the sentence names ("…
     * and other creatures you control have first strike", "Spells you cast
     * cost {1} less to cast"), read by the ordinary static grammar. Lowering
     * gates every effect either produces, and refuses one that has no
     * condition slot.
     */
    | {
          readonly kind: "max-speed";
          readonly effects: readonly PumpOrKeywordIR[];
          readonly others: readonly StaticClauseIR[];
      }
    /**
     * CR 611.3a — "As long as <condition>, <static ability>": the condition
     * printed in FRONT of the effect ("Threshold — As long as there are seven
     * or more cards in your graveyard, …", "As long as you've lost life this
     * turn, …"). `effects` is the permanent's own buff, keywords and "can't be
     * blocked" (CR 509.1b); `others` is another static clause ("creatures your
     * opponents control get -1/-0"). Lowering gates every effect on the
     * condition.
     */
    | {
          readonly kind: "as-long-as";
          readonly condition: StaticConditionIR;
          readonly effects: readonly PumpOrKeywordIR[];
          readonly others: readonly StaticClauseIR[];
      };

/** The two effects a "gets +N/+N[ and has <keyword list>]" predicate names. */
export type PumpOrKeywordIR = Extract<
    HostEffectIR,
    { kind: "pt-buff" } | { kind: "keyword-grant" }
>;

/** CR 613.1f layer 6 — the ability-removing half of "gets +N/+N and loses
 *  <keyword>". */
export type KeywordRemoveIR = Extract<HostEffectIR, { kind: "keyword-remove" }>;

/** What a kicked entry rider's "and with …" tail grants the permanent itself
 *  — the three host-effect shapes that name an ABILITY (CR 614.1c). */
export type SelfGrantIR = Extract<
    HostEffectIR,
    | { kind: "keyword-grant" }
    | { kind: "activated-grant" }
    | { kind: "triggered-grant" }
>;

/** What "enchanted <noun>" names: a card type, or any permanent. */
export type HostNoun = CardType | "permanent";

/** An ability printed in quotation marks: an activated, mana or triggered
 *  ability (CR 614.1c — "… and with '<ability>'", Necravolver's "Whenever
 *  this creature deals damage, you gain that much life."). */
export type QuotedAbilityIR = Extract<
    SlotIR,
    { kind: "activated" } | { kind: "mana-ability" } | { kind: "triggered" }
>;

/** One effect a host frame applies to the enchanted permanent. */
export type HostEffectIR =
    /** CR 205.1 / 105.3 / 613.4b — what the permanent now IS. */
    | CharacteristicEffectIR
    /** CR 613.4c layer 7c. `count`: "+N/+N for each <set>", the pair per
     *  member of the static counted set. */
    | {
          readonly kind: "pt-buff";
          readonly power: number;
          readonly toughness: number;
          readonly count?: CompiledCdaTerm | SourceCountersCount;
      }
    /** CR 613.1f layer 6. */
    | { readonly kind: "keyword-grant"; readonly keyword: KeywordIR }
    /**
     * CR 702.16i — "protection from each color among permanents you control":
     * one protection from each colour, each granted only while the source's
     * controller controls a permanent of that colour (CR 611.3a — re-read at
     * every moment, so the set follows the board).
     */
    | {
          readonly kind: "controlled-color-protection";
          readonly grants: readonly {
              readonly keyword: KeywordIR;
              readonly condition: StaticConditionIR;
          }[];
      }
    /** CR 613.1f layer 6 — an ability-removing effect: "… and loses flying". */
    | { readonly kind: "keyword-remove"; readonly keyword: KeywordIR }
    /** CR 113.1a / 613.1f — an ability granted in quotation marks. */
    | {
          readonly kind: "activated-grant";
          /** The quoted text, full stop included — the granted ability's
           *  own Oracle text. */
          readonly text: string;
          readonly ability: QuotedAbilityIR;
      }
    /** CR 113.1a / 613.1f — the TRIGGERED twin of `activated-grant` above,
     *  for a quoted ability the triggered slot reads (issue #4139 —
     *  Necravolver's "Whenever this creature deals damage, you gain that
     *  much life."). Kept as its own member, never folded into
     *  `activated-grant`, because the two lower onto different card-level
     *  destinations (`grantTemplates[]` vs `triggeredGrantTemplates[]`). */
    | {
          readonly kind: "triggered-grant";
          readonly text: string;
          readonly ability: QuotedAbilityIR;
      }
    /** CR 613.1b layer 2. */
    | { readonly kind: "control-change" }
    /**
     * CR 305.7 — "Enchanted land is an Island": the land's land types are SET
     * to one basic land type (layer 4), and it loses every ability its rules
     * text generates (layer 6), keeping only the intrinsic mana ability its
     * new type grants (CR 305.6).
     */
    | { readonly kind: "land-type-set"; readonly subtype: string }
    /**
     * CR 502.3 — "Enchanted creature doesn't untap during its controller's
     * untap step": the host keeps its tapped state through the untap step of
     * the player who controls it, which is the per-permanent `does-not-untap`
     * marker the untap step reads, granted to the host.
     */
    | { readonly kind: "does-not-untap" }
    /**
     * CR 508.1c / 509.1b. `sentence` is the restriction ALONE ("Enchanted
     * creature can't block.") — the rejection reason the engine shows, which
     * must not carry a P/T clause the same line also printed; it is the text
     * the hand-written catalogue writes (Maniacal Rage, Hobble).
     */
    | {
          readonly kind: "attack-restriction" | "block-restriction";
          readonly sentence: string;
      };

// ── Shared pieces ──────────────────────────────────────────────────────────

/**
 * Whether a subject may be a printed subtype list ("Rabbits, Bats, Birds, and
 * Mice", CR 205.3). Only the lord P/T frame has a fixture for one; every other
 * frame keeps refusing the list.
 */
type SubtypeUnion = "admitted" | "refused";

/**
 * Read the subject of an anthem or a lord sentence.
 *
 * PLURAL is required, not incidental: "Creatures you control" describes a SET,
 * and the singular "This creature" / "Enchanted creature" sentences are the
 * two shapes this grammar deliberately does not read (see the header). Without
 * the check, "Enchanted creature" would not parse anyway — but by accident,
 * and an accident is not a guarantee.
 *
 * A leading "All " is stripped, and only there. CR 109.1: "All creatures" and
 * "Creatures" describe the same set, so the word carries no filtering meaning
 * — but it is not an adjective the descriptor grammar knows, so a line that
 * uses it would otherwise be refused for a phrasing difference rather than for
 * anything about the card (342 corpus lines open with it).
 */
function readSubject(
    span: string,
    evaluation: StaticFilterEvaluation,
    subtypeUnion: SubtypeUnion = "refused"
): RuleResult<PermanentFilter> {
    const printed = span.startsWith("All ") ? span.slice("All ".length) : span;
    if (printed.length === 0) return fail("empty static subject", span);
    // CR 205.2b — "Land creatures you control": a creature that is ALSO a
    // land. The descriptor grammar refuses stacked card types (a list of types
    // is a union at every site that reads one), so the conjunction is read
    // here, at the frames whose filter can say it (`requireTypes`).
    const landCreatures = printed.startsWith(LAND_CREATURES);
    const head = landCreatures
        ? `Creatures${printed.slice(LAND_CREATURES.length)}`
        : printed;
    const descriptor = (
        subtypeUnion === "admitted" ? staticSetDescriptorRule : descriptorRule
    ).run(head, undefined);
    if (!descriptor.ok) return descriptor;
    const value: DescriptorIR = descriptor.value;
    if (value.plural !== true && !isInvariantPluralSubject(value))
        return fail(
            "a continuous static effect over a set needs a plural subject",
            span
        );
    const filter = staticFilterFromDescriptor(value, evaluation);
    if (!filter.ok || !landCreatures) return filter;
    return ok({ ...filter.value, requireTypes: ["Land"] });
}

/** CR 205.2b — the one stacked card-type subject the static frames read. */
const LAND_CREATURES = "Land creatures";

/** " your opponents control" — the opponents' battlefield, plural. */
const YOUR_OPPONENTS_CONTROL = " your opponents control";

/**
 * CR 109.5 + CR 102.2 — "Creatures your opponents control": the set read by
 * {@link readSubject}, on the opponents' side. "Your" is the ability's
 * controller.
 *
 * Read by the frame that owes it and not by the descriptor's qualifier table,
 * for the reason `opponentsPluralRule` is not a qualifier either: every other
 * reader of a descriptor (a target, a cost, an entry lock) has no fixture for
 * the opponents' plural and must keep refusing it.
 */
function readSubjectOfEitherSide(
    span: string,
    evaluation: StaticFilterEvaluation
): RuleResult<PermanentFilter> {
    if (!span.endsWith(YOUR_OPPONENTS_CONTROL))
        return readSubject(span, evaluation);
    const filter = readSubject(
        span.slice(0, -YOUR_OPPONENTS_CONTROL.length),
        evaluation
    );
    if (!filter.ok) return filter;
    if (filter.value.controllerRelation !== undefined)
        return fail("two controller clauses", span);
    return ok({ ...filter.value, controllerRelation: "opponents" });
}

const OTHER_PREFIX = "Other ";

/** CR 122.1 — "<set> with [<kind>] counters on them". */
const SET_WITH_COUNTERS = /^(.+) with (?:([^ ]+) )?counters on them$/;
/** CR 122.1 — "<permanent> with a[n] [<kind>] counter on it". */
const EACH_WITH_COUNTER = /^(.+) with an? (?:([^ ]+) )?counter on it$/;
/** A printed counter kind: "+1/+1", "oil". "no counters on them", "two
 *  counters" and "one or more counters" are other clauses, refused. */
const COUNTER_KIND = /^(?:[+-]\d+\/[+-]\d+|(?!no$|more$)[a-z]+)$/;

/**
 * The subject of an anthem or a keyword grant, with the counter clause it may
 * end in: "Permanents you control with counters on them", "Creatures you
 * control with +1/+1 counters on them", and the singular "Each [other]
 * creature you control with a +1/+1 counter on it", which names the same set.
 * `each` is whether the sentence's verb is singular: a plural
 * subject behind it, or "each" behind a plural verb, is refused.
 */
function readCountedSubject(
    span: string,
    each: boolean,
    evaluation: StaticFilterEvaluation,
    readPlural: (head: string) => RuleResult<PermanentFilter>
): RuleResult<PermanentFilter> {
    const eachHead = span.match(/^Each (other )?(.+)$/);
    if ((eachHead !== null) !== each)
        return fail("the subject and its verb disagree in number", span);
    const counted = span.match(each ? EACH_WITH_COUNTER : SET_WITH_COUNTERS);
    const kind = counted?.[2];
    if (
        kind !== undefined &&
        (!COUNTER_KIND.test(kind) || readNumberWord(kind) !== null)
    )
        return fail(`"${kind}" is not a kind of counter`, kind);
    const head = counted?.[1] ?? span;
    const filter =
        eachHead === null
            ? readPlural(head)
            : readEachSubject(
                  head.replace(/^Each (?:other )?/, ""),
                  eachHead[1] !== undefined,
                  evaluation
              );
    if (!filter.ok || counted === null) return filter;
    return ok({
        ...filter.value,
        hasCounter: kind === undefined ? {} : { type: kind },
    });
}

/**
 * "Other <plural descriptor> you control": the set without the source itself,
 * which is `excludeSource`. The descriptor grammar has no
 * "other" adjective, so the word is read here, at the frames that owe it.
 */
function readOtherSubject(
    span: string,
    evaluation: StaticFilterEvaluation,
    subtypeUnion: SubtypeUnion = "refused"
): RuleResult<PermanentFilter> {
    const other = span.startsWith(OTHER_PREFIX);
    const filter = readSubject(
        other ? span.slice(OTHER_PREFIX.length) : span,
        evaluation,
        subtypeUnion
    );
    if (!filter.ok || !other) return filter;
    return ok({ ...filter.value, excludeSource: true });
}

/** `pair`-style unique split, over a separator that may occur several times. */
function splitOnce<T>(
    span: string,
    sep: string,
    read: (left: string, right: string) => RuleResult<T> | null
): { hits: T[]; misses: string[] } {
    const hits: T[] = [];
    const misses: string[] = [];
    let at = span.indexOf(sep);
    while (at !== -1) {
        const result = read(span.slice(0, at), span.slice(at + sep.length));
        if (result !== null) {
            if (result.ok) hits.push(result.value);
            else misses.push(result.reason);
        }
        at = span.indexOf(sep, at + 1);
    }
    return { hits, misses };
}

/**
 * The `pair` combinator's unique-split guarantee, for a rule whose two sides
 * are read by hand rather than by two `Rule`s.
 *
 * `pair` itself cannot be used here: its `right` side is a `Rule` that sees
 * only its own span, and every frame below needs the split point to be chosen
 * by what the LEFT side turned out to be. The guarantee it exists to provide —
 * every occurrence tried, exactly one reading accepted — is reproduced
 * verbatim, because a frame that took the first viable separator would pick
 * the wrong "have" in a sentence with two.
 */
function uniqueSplit<T>(
    label: string,
    span: string,
    sep: string,
    read: (left: string, right: string) => RuleResult<T> | null
): RuleResult<T> {
    const { hits, misses } = splitOnce(span, sep, read);
    if (hits.length === 1) return ok(hits[0]!);
    if (hits.length === 0)
        return fail(
            misses.length > 0
                ? `${label} — ${[...new Set(misses)].join("; ")}`
                : `${label} — no "${sep}" in the span`,
            span
        );
    return fail(
        `ambiguous ${label}: ${hits.length} viable "${sep}" split points`,
        span
    );
}

// ── Count: the counters of a named kind on the source (CR 122.1) ──────────

/** The pump count "for each <kind> counter on <this permanent>" lowers to. */
type SourceCountersCount = Extract<
    CompiledPtBuffCount,
    { readonly kind: "source-counters" }
>;

/** The counter kinds the phrase names: a word ("charge", "oil") or the one
 *  P/T kind, "+1/+1" (CR 122.1a), keyed as the engine keys it. */
const PER_NAMED_COUNTER = /^for each ([a-z]+|\+1\/\+1) counter on (.+)$/;

/**
 * CR 122.1 + CR 613.4c — "for each <kind> counter on <referent>": the counters
 * of one named kind, counted on the SOURCE. The referent is the source's own
 * phrase ("this Equipment", its name) or, where the sentence's subject IS the
 * source, the pronoun ("This creature gets … on it": `selfPronoun`). Any other
 * referent is refused: "on it" beside a set and "on them" count the counters
 * on each AFFECTED permanent, another form. `undefined` when the phrase counts
 * no named counter kind, so the caller's other readings still run.
 */
function readSourceCounterCount(
    phrase: string,
    ctx: unknown,
    selfPronoun: boolean
): RuleResult<SourceCountersCount> | undefined {
    const match = phrase.match(PER_NAMED_COUNTER);
    if (match === null) return undefined;
    const referent = match[2]!;
    const onSource =
        isSelfPhrase(referent) ||
        isOwnName(referent, ctx) ||
        (selfPronoun && referent === "it");
    // "+1/+1 counter on <a set>" is the counted set's own phrase (a permanent
    // with a counter on it): left to that reader, not refused here.
    if (!onSource && match[1] === "+1/+1") return undefined;
    if (!onSource)
        return fail(
            `"${phrase}" counts the counters on "${referent}", not on the source`,
            phrase
        );
    return ok({ kind: "source-counters" as const, counterType: match[1]! });
}

// ── Frame: anthem / lord P/T (CR 613.4c) ───────────────────────────────────

const PT_MODIFIER = /^([+-]\d+)\/([+-]\d+)$/;
/** CR 122.1 — "+N/+N for each <kind> counter on <this permanent>". */
const PT_PER_COUNTER_MODIFIER = /^([+-]\d+)\/([+-]\d+) (for each .+)$/;
/** CR 107.3 + CR 702.179f — "+X/+0, where X is your speed": each side is X
 *  (one per point of speed) or a printed 0. */
const PT_SPEED_MODIFIER = new RegExp(
    `^([+-])(X|0)\\/([+-])(X|0), where X is ${YOUR_SPEED}$`
);

/** One side of a speed-sized modifier, per point of speed. */
function perSpeedSide(sign: string, value: string): number {
    return value === "X" ? (sign === "-" ? -1 : 1) : 0;
}

export const anthemRule: Rule<StaticClauseIR> = rule(
    "anthem",
    (span, ctx): RuleResult<StaticClauseIR> =>
        uniqueSplit(
            "anthem",
            span,
            " get ",
            (subject, modifier): RuleResult<StaticClauseIR> | null => {
                const perCounterMatch = modifier.match(PT_PER_COUNTER_MODIFIER);
                const perCounter =
                    perCounterMatch === null
                        ? undefined
                        : readSourceCounterCount(
                              perCounterMatch[3]!,
                              ctx,
                              false
                          );
                if (perCounter !== undefined && !perCounter.ok)
                    return perCounter;
                const pt =
                    perCounter !== undefined
                        ? perCounterMatch
                        : modifier.match(PT_MODIFIER);
                const perSpeed =
                    pt === null ? modifier.match(PT_SPEED_MODIFIER) : null;
                if (pt === null && perSpeed === null) return null;
                // CR 613.4c — "Other Merfolk you control get +1/+1": the set
                // without the source itself (`excludeSource`), read by the helper
                // the keyword-grant frame shares; every other subject may name
                // either side's battlefield.
                // A printed subtype list is read on the lord's own side only:
                // "Other Rabbits, Bats, Birds, and Mice you control" (CR 205.3).
                const filter = readCountedSubject(
                    subject,
                    false,
                    "recomputed",
                    (head) =>
                        head.startsWith(OTHER_PREFIX)
                            ? readOtherSubject(head, "recomputed", "admitted")
                            : readSubjectOfEitherSide(head, "recomputed")
                );
                if (!filter.ok) return filter;
                if (perSpeed !== null) {
                    // CR 702.179f — the buff follows the controller's speed, read
                    // at every stat read; a modifier with no X has nothing for
                    // the tail to define.
                    if (perSpeed[2] !== "X" && perSpeed[4] !== "X")
                        return fail(
                            '"where X is your speed" defines an X the modifier does not print',
                            modifier
                        );
                    return ok({
                        kind: "pt-buff" as const,
                        filter: filter.value,
                        power: perSpeedSide(perSpeed[1]!, perSpeed[2]!),
                        toughness: perSpeedSide(perSpeed[3]!, perSpeed[4]!),
                        perYourSpeed: true as const,
                    });
                }
                return ok({
                    kind: "pt-buff" as const,
                    filter: filter.value,
                    power: signedModifier(pt![1]!),
                    toughness: signedModifier(pt![2]!),
                    ...(perCounter !== undefined
                        ? { perSourceCounter: perCounter.value }
                        : {}),
                });
            }
        )
);

// ── Frame: conditional self P/T (CR 611.3a) ────────────────────────────────

/** CR 207.2c — whether `condition` is the one the ability word heads:
 *  Threshold a graveyard count, Descend N "N or more permanent cards in your
 *  graveyard" (CR 110.4a), Metalcraft "you control three or more artifacts",
 *  Infusion "you gained life this turn". */
function abilityWordNames(word: string, condition: StaticConditionIR): boolean {
    const descend = word.match(/^Descend (\d+)$/);
    if (descend !== null)
        return (
            condition.kind === "graveyard-count" &&
            condition.atLeast === Number(descend[1]) &&
            [...(condition.types ?? [])].sort().join() ===
                [...PERMANENT_TYPES].sort().join()
        );
    if (word === "Threshold")
        return (
            condition.kind === "graveyard-count" &&
            condition.types === undefined &&
            condition.subtypes === undefined
        );
    if (word === "Metalcraft")
        return (
            condition.kind === "controls" &&
            condition.atLeast === 3 &&
            JSON.stringify(condition.filter) === '{"types":["Artifact"]}'
        );
    return (
        condition.kind === "life-changed-this-turn" &&
        condition.player === "you" &&
        condition.directions.includes("gained")
    );
}

/** CR 122.1 — "<self> has a[n] <kind> counter on it|him|her": a named kind
 *  only (a "+1/+1" or bare "a counter" is another reading). */
const SOURCE_HAS_COUNTER = /^(.+) has an? ([a-z]+) counter on (?:it|him|her)$/;

/**
 * CR 611.3a — the condition an "as long as" names, in front of its static or
 * behind it: a controls count (`staticControlsRule`) or a life-this-turn
 * phrase (CR 119.3). One reader for both word orders, so a condition one of
 * them accepts is never refused by the other. The graveyard count is the
 * shared one (`graveyardCountRule`) over one kind of card; the plain count
 * is printed behind its ability word only.
 */
function readStaticCondition(
    span: string,
    ctx: RuleContext
): RuleResult<StaticConditionIR> {
    const counter = span.match(SOURCE_HAS_COUNTER);
    if (counter !== null && isSelfPhrase(counter[1]!)) {
        return ok({
            kind: "source-has-counter" as const,
            counterType: counter[2]!,
        });
    }
    if (
        span.startsWith("you control ") ||
        span.startsWith("an opponent controls ")
    )
        return staticControlsRule.run(span, ctx);
    if (/^there (?:are|is) /.test(span)) {
        // The plain count is printed behind Threshold only, which its own
        // readers take; here the count names a kind of card.
        const count = graveyardCountRule.run(span, ctx);
        return !count.ok ||
            count.value.types !== undefined ||
            count.value.subtypes !== undefined
            ? count
            : fail(
                  "the plain graveyard count is printed behind Threshold",
                  span
              );
    }
    return lifeChangedAsLongAsRule.run(span, ctx);
}

const SELF_STATIC_AS_LONG_AS =
    /^(?:(Threshold|Infusion|Metalcraft|Descend [48]) \u2014 )?(.+?) ((?:gets|has) .+) as long as (.+)$/;

/**
 * "This creature gets +1/+1 as long as you control a blue creature.", "This
 * creature has flying as long as you control an artifact.", "Metalcraft —
 * This creature gets +2/+2 and has trample as long as you control three or
 * more artifacts.": the permanent's own buff and keywords, their condition
 * behind them (`readStaticCondition`). Any other tail fails.
 */
export const selfConditionalPumpRule: Rule<StaticClauseIR> = rule(
    "conditional self pump",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(SELF_STATIC_AS_LONG_AS);
        if (match === null)
            return fail(
                'not "<self> gets +N/+N[ and has …] as long as …"',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[2]!)))
            return fail(`"${match[2]}" is not the permanent itself`, span);
        const effects = readPumpAndKeywords(
            match[3]!,
            "the permanent itself",
            span
        );
        if (!effects.ok) return effects;
        // CR 207.2c — an ability word is printed only in front of the one
        // condition it names, so any other tail behind it is a line we have
        // misread (`abilityWordNames`).
        const condition: RuleResult<StaticConditionIR> =
            match[1] === "Threshold"
                ? graveyardCountRule.run(match[4]!, ctx)
                : readStaticCondition(match[4]!, ctx);
        if (!condition.ok) return condition;
        if (
            match[1] !== undefined &&
            !abilityWordNames(match[1], condition.value)
        )
            return fail(`"${match[1]}" does not name this condition`, span);
        const [only, ...rest] = effects.value;
        if (only?.kind === "pt-buff" && rest.length === 0)
            return ok({
                kind: "self-pt-buff-conditional" as const,
                power: only.power,
                toughness: only.toughness,
                condition: condition.value,
            });
        return ok({
            kind: "as-long-as" as const,
            condition: condition.value,
            effects: effects.value,
            others: [],
        });
    }
);

// ── Frame: a static ability behind a Threshold condition (CR 611.3a) ──────

const THRESHOLD_AS_LONG_AS = /^Threshold \u2014 As long as ([^,]+), (.+)$/;
const SELF_PUMP_UNBLOCKABLE =
    /^(.+?) gets ([+-]\d+)\/([+-]\d+)( and can't be blocked)?$/;

/**
 * CR 207.2c + CR 611.3a — "Threshold — As long as there are seven or more
 * cards in your graveyard, <static ability>". Threshold is an ability word
 * with no rules meaning; the condition it heads is the graveyard count, and
 * any other condition behind the word is a line we have misread. Two bodies:
 *  - the permanent's own buff, optionally "and can't be blocked" (CR 509.1b,
 *    the evasion the engine reads as the `unblockable` keyword) — Mind Drill
 *    Assailant, Nightwhorl Hermit;
 *  - a set-wide anthem, read by the ordinary anthem frame — Mindwhisker's
 *    "creatures your opponents control get -1/-0".
 * Every other body ("and has flying", "and can't block", a quoted grant, "all
 * creatures able to block this creature do so") fails whole.
 */
export const graveyardThresholdStaticRule: Rule<StaticClauseIR> = rule(
    "graveyard threshold static",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const head = span.match(THRESHOLD_AS_LONG_AS);
        if (head === null)
            return fail('not "Threshold — As long as <count>, <static>"', span);
        const condition = graveyardCountRule.run(head[1]!, ctx);
        if (!condition.ok) return condition;
        if (!abilityWordNames("Threshold", condition.value))
            return fail('"Threshold" does not name this condition', span);
        const body = head[2]!;
        const self = body.match(SELF_PUMP_UNBLOCKABLE);
        if (self !== null && isSelfPhrase(uncapitalise(self[1]!))) {
            const effects: PumpOrKeywordIR[] = [
                {
                    kind: "pt-buff",
                    power: signedModifier(self[2]!),
                    toughness: signedModifier(self[3]!),
                },
            ];
            if (self[4] !== undefined) {
                const unblockable = keywordVocabulary().get("unblockable");
                if (unblockable === undefined)
                    return fail('no "unblockable" keyword to grant', span);
                effects.push({ kind: "keyword-grant", keyword: unblockable });
            }
            return ok({
                kind: "as-long-as" as const,
                condition: condition.value,
                effects,
                others: [],
            });
        }
        const anthem = anthemRule.run(capitalise(body), ctx);
        if (!anthem.ok) return fail(anthem.reason, span);
        return ok({
            kind: "as-long-as" as const,
            condition: condition.value,
            effects: [],
            others: [anthem.value],
        });
    }
);

// ── Frame: a static ability behind "As long as …" (CR 611.3a) ─────────────

const AS_LONG_AS = /^(?:(Descend [48]) \u2014 )?As long as ([^,]+), (.+)$/;

/**
 * "As long as you've lost life this turn, this creature has flying and
 * vigilance" (Essence Channeler); "As long as an opponent lost life this turn,
 * each other Vampire you control enters with an additional +1/+1 counter on
 * it" (Vampire Socialite); "As long as you control ten or more lands,
 * creatures you control get +2/+2" (Fecund Greenshell). The condition is the
 * one the reversed word order reads (`readStaticCondition`); the body is the
 * permanent's own buff and keywords, or any other static clause the grammar
 * reads. Whether that clause's effects can be gated is lowering's
 * question: one with no condition slot fails there, never ships ungated.
 */
const asLongAsStaticRule: Rule<StaticClauseIR> = rule(
    "as long as static",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const head = span.match(AS_LONG_AS);
        if (head === null)
            return fail('not "As long as <condition>, <static>"', span);
        const condition = readStaticCondition(head[2]!, ctx);
        if (!condition.ok) return condition;
        // CR 207.2c — the ability word heads the one condition it names.
        if (
            head[1] !== undefined &&
            !abilityWordNames(head[1], condition.value)
        )
            return fail(`"${head[1]}" does not name this condition`, span);
        const body = head[3]!;
        const self = body.match(SELF_PREDICATE);
        if (self !== null && isSelfPhrase(uncapitalise(self[1]!))) {
            const effects = readPumpAndKeywords(
                self[2]!,
                "the permanent itself",
                span
            );
            if (!effects.ok) return effects;
            return ok({
                kind: "as-long-as" as const,
                condition: condition.value,
                effects: effects.value,
                others: [],
            });
        }
        const inner = staticClauseRule.run(capitalise(body), ctx);
        if (!inner.ok) return fail(inner.reason, span);
        return ok({
            kind: "as-long-as" as const,
            condition: condition.value,
            effects: [],
            others: [inner.value],
        });
    }
);

// ── Frame: self P/T per graveyard card (CR 613.4c) ─────────────────────────

const SELF_PUMP_PER_GRAVEYARD_CREATURE =
    /^This creature gets (\+\d+)\/(\+\d+) for each creature card in your graveyard$/;

/**
 * "This creature gets +1/+1 for each creature card in your graveyard." The
 * whole sentence is the form: another card type, another graveyard, or a count
 * joined to a second one ("for each creature you control and each creature
 * card in your graveyard") is its own form and fails the frame.
 */
export const selfPumpPerGraveyardCardRule: Rule<StaticClauseIR> = rule(
    "self pump per graveyard card",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(SELF_PUMP_PER_GRAVEYARD_CREATURE);
        if (match === null)
            return fail(
                'not "This creature gets +N/+N for each creature card in your graveyard"',
                span
            );
        return ok({
            kind: "self-pt-buff-per-graveyard-card" as const,
            power: signedModifier(match[1]!),
            toughness: signedModifier(match[2]!),
            cardTypes: ["Creature"],
        });
    }
);

const SELF_PUMP_PER_CONTROLLED =
    /^(.+) gets ([+-]\d+)\/([+-]\d+) for each (.+) you control$/;

/**
 * "This creature gets +1/+0 for each other Rat you control." The counted
 * object is one singular descriptor on the source's own side; two counts
 * joined ("and each creature card in your graveyard"), a named card, a count
 * on every battlefield and any rider behind the count are forms of their own
 * and fail here.
 */
export const selfPumpPerControlledRule: Rule<StaticClauseIR> = rule(
    "self pump per controlled permanent",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(SELF_PUMP_PER_CONTROLLED);
        if (match === null)
            return fail(
                'not "<self> gets +N/+N for each <descriptor> you control"',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(`"${match[1]}" is not the permanent itself`, span);
        const descriptor = descriptorRule.run(match[4]!, ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail('"each" introduces a singular descriptor', span);
        const filter = permanentFilterFromDescriptor(descriptor.value, {
            colors: true,
            excludeSource: true,
            tapped: true,
        });
        if (!filter.ok) return filter;
        return ok({
            kind: "self-pt-buff-per-controlled" as const,
            power: signedModifier(match[2]!),
            toughness: signedModifier(match[3]!),
            filter: filter.value,
        });
    }
);

const SELF_PUMP_PER_NAMESAKE = new RegExp(
    `^This creature gets (\\+\\d+)/(\\+\\d+) for each other creature (?:(on the battlefield) named ${SELF_MARKER}|you control named ${SELF_MARKER}|named ${SELF_MARKER} you control)$`
);

/**
 * "This creature gets +1/+1 for each other creature on the battlefield named
 * Relentless Rats." The counted object is identified by the source's own name
 * (CR 201.2), on every battlefield or on its controller's alone. A count of
 * cards named anything else is another form and fails here.
 */
const selfPumpPerNamesakeRule: Rule<StaticClauseIR> = rule(
    "self pump per namesake",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(SELF_PUMP_PER_NAMESAKE);
        const name = (ctx as Partial<ParseContext> | undefined)?.card?.name;
        if (match === null || name === undefined)
            return fail(
                'not "This creature gets +N/+N for each other creature named <self>"',
                span
            );
        return ok({
            kind: "self-pt-buff-per-controlled" as const,
            power: signedModifier(match[1]!),
            toughness: signedModifier(match[2]!),
            filter: { types: "Creature", name, excludeSource: true },
            ...(match[3] !== undefined ? { anyController: true as const } : {}),
        });
    }
);

const SELF_PUMP_COUNTED = /^(.+) gets ([+-]\d+)\/([+-]\d+) (for each .+)$/;

/**
 * CR 613.4c — "This creature gets +1/+1 for each artifact you control",
 * "<name> gets +1/+0 for each card in your hand": the permanent's own bonus
 * per member of the static counted set ({@link readForEachTerm}). The one
 * self-bonus rule over a set: the two frames above are its first readings,
 * kept because a token's static key is chosen off their shape, and every
 * other set goes to the shared reader. A set that reader refuses, and any
 * rider after it, fail here.
 */
const selfPumpPerCountedSetRule: Rule<StaticClauseIR> = rule(
    "self pump per counted set",
    (span, ctx): RuleResult<StaticClauseIR> => {
        for (const frame of [
            selfPumpPerGraveyardCardRule,
            selfPumpPerControlledRule,
        ]) {
            const read = frame.run(span, ctx);
            if (read.ok) return read;
        }
        const match = span.match(SELF_PUMP_COUNTED);
        if (match === null)
            return fail('not "<self> gets +N/+N for each <set>"', span);
        const subject = match[1]!;
        if (!isSelfPhrase(uncapitalise(subject)) && !isOwnName(subject, ctx))
            return fail(`"${subject}" is not the permanent itself`, span);
        const count =
            readSourceCounterCount(match[4]!, ctx, true) ??
            readForEachTerm(match[4]!, ctx);
        if (!count.ok) return count;
        return ok({
            kind: "self-pt-buff-counted" as const,
            power: signedModifier(match[2]!),
            toughness: signedModifier(match[3]!),
            count: count.value,
        });
    }
);

// ── Frame: keyword grant (CR 613.1f) ───────────────────────────────────────

export const keywordGrantRule: Rule<StaticClauseIR> = rule(
    "keyword grant",
    (span): RuleResult<StaticClauseIR> =>
        uniqueSplit(
            "keyword grant",
            span,
            span.startsWith("Each ") ? " has " : " have ",
            (subject, tail) => {
                // CR 702.1 — the granted keywords go through the SAME registry
                // vocabulary the keyword-line slot reads, so a keyword the
                // engine does not implement is recorded as a planned mechanic
                // rather than shipped as an inert grant.
                const keywords = readGrantedKeywords(tail);
                if (!keywords.ok) return null;
                // CR 201.5 — "Other enchantments you control have shroud": the
                // set without the source itself, which is `excludeSource`. The
                // descriptor grammar has no "other" adjective, so the word is
                // read here, at the one frame that owes it. "Goblins and Orcs
                // you control" is a union (CR 205.3).
                const filter = readCountedSubject(
                    subject,
                    span.startsWith("Each "),
                    "materialised",
                    (head) => readOtherSubject(head, "materialised", "admitted")
                );
                if (!filter.ok) return filter;
                return ok({
                    kind: "keyword-grant" as const,
                    filter: filter.value,
                    keywords: keywords.value,
                });
            }
        )
);

// ── Frame: base P/T set over a set (CR 613.4b) ─────────────────────────────

const BASE_PT_SET =
    /^(.+) have base (?:power and toughness (\d+)\/(\d+)|toughness (\d+))$/;

/**
 * "Creatures your opponents control have base toughness 1" (Maha, Its Feathers
 * Night) and "Other creatures have base power and toughness 1/1" (Godhead of
 * Awe). CR 613.4b: the value is SET in layer 7b, so counters and anthems still
 * apply on top. The anchored text refuses every neighbour: a value printed as
 * X, a duration, a second effect behind it ("… and are Bears in addition to
 * their other types"), and "base power N" alone, which no static line prints.
 */
const basePtSetRule: Rule<StaticClauseIR> = pattern(
    "base P/T set",
    BASE_PT_SET,
    (match): RuleResult<StaticClauseIR> => {
        const subject = match[1]!;
        const filter = subject.startsWith(OTHER_PREFIX)
            ? readOtherSubject(subject, "recomputed")
            : readSubjectOfEitherSide(subject, "recomputed");
        if (!filter.ok) return filter;
        return ok({
            kind: "base-pt-set" as const,
            filter: filter.value,
            ...(match[2] !== undefined
                ? { power: Number(match[2]), toughness: Number(match[3]) }
                : { toughness: Number(match[4]) }),
        });
    }
);

// ── Frame: quoted ability granted to a set (CR 113.1a, CR 613.1f) ──────────

/**
 * CR 106.6 — which rider sentences say only what the mana may be SPENT on.
 * Every other rider acts on the permanent that made the mana, and a set-wide
 * grant has no fixture for one.
 */
const IS_SPEND_RESTRICTION: Readonly<Record<ManaRiderIR["kind"], boolean>> = {
    "creature-spells-only": true,
    "instant-or-sorcery-spells-only": true,
    "creature-spells-mv4-or-x-only": true,
    "not-nonartifact-spells": true,
    "damage-to-controller": false,
    "draw-card": false,
    "sacrifice-without-counters": false,
    "return-source-at-next-untap": false,
    "once-per-turn": false,
    "instant-only": false,
    "activate-only-if-any": false,
};

/**
 * Why a mana ability is not one a set is granted, or null. What the quote may
 * say is closed: a cost of {T}, of sacrificing the recipient, or of both, a
 * production that is fixed or a plain colour choice, and spending restrictions
 * as the only riders.
 */
function refusedSetManaAbility(
    granted: Extract<QuotedAbilityIR, { kind: "mana-ability" }>
): string | null {
    if (granted.maxSpeed === true || granted.exhaust === true)
        return "a gated mana ability granted to a set";
    if (
        granted.cost.atoms.some(
            (atom) => atom.kind !== "tap" && atom.kind !== "sacrifice-self"
        )
    )
        return "a mana ability granted to a set that costs more than {T} and the recipient itself";
    const { produces } = granted;
    if (
        (produces.kind !== "fixed" && produces.kind !== "choice") ||
        (produces.kind === "choice" &&
            produces.dealsDamageToControllerOnColoredTap !== undefined) ||
        (produces.riders ?? []).some(
            (rider) => !IS_SPEND_RESTRICTION[rider.kind]
        )
    )
        return "a mana ability granted to a set that does more than add mana with a spending restriction";
    return null;
}

/**
 * CR 113.1a + CR 613.1f — '<plural descriptor> have "<ability>"', "other"
 * included: the set-wide twin of the Aura host's quoted grant. The quote is
 * read by the shared reader (`quotedAbilityReader.ts`) with the SET as its
 * host, so "this creature" inside it is the recipient (the engine resolves a
 * granted ability with the recipient as its source).
 *
 *  - an activated or a triggered ability, on a set naming ONE card type (the
 *    type "this <noun>" is checked against);
 *  - a mana ability (CR 605.1a), within {@link refusedSetManaAbility}'s bounds,
 *    on any set;
 *  - a keyword line ("Ward—Pay 2 life."): the keyword grant it would be if it
 *    were printed without quotation marks (CR 702.1).
 *
 * Refused: a static ability in the quote — the engine grants no static ability
 * to a set, only the effects one would have.
 */
export const quotedGrantRule: Rule<StaticClauseIR> = rule(
    "quoted ability grant",
    (span, rawCtx): RuleResult<StaticClauseIR> =>
        uniqueSplit(
            "quoted ability grant",
            span,
            " have ",
            (subject, tail): RuleResult<StaticClauseIR> | null => {
                const quoted = tail.match(QUOTED_TAIL);
                if (quoted === null) return null;
                const filter = readOtherSubject(subject, "materialised");
                if (!filter.ok) return filter;
                const types = [filter.value.types ?? []].flat() as CardType[];
                if (types.length === 0)
                    return fail(
                        "a quoted ability granted to a set naming no card type",
                        span
                    );
                const read = readAbilityOnHost(
                    quoted[1]!,
                    {
                        types,
                        nouns: [
                            "permanent",
                            ...(types.length === 1
                                ? [types[0]!.toLowerCase()]
                                : []),
                        ],
                    },
                    rawCtx as ParseContext
                );
                if (!read.ok) return read;
                const { text, ability } = read.value;
                if (ability.kind === "static")
                    return fail("a static ability granted to a set", span);
                if (ability.kind === "keywords")
                    return ok({
                        kind: "keyword-grant" as const,
                        filter: filter.value,
                        keywords: ability.keywords,
                    });
                if (ability.kind === "mana-ability") {
                    const refused = refusedSetManaAbility(ability);
                    if (refused !== null) return fail(refused, span);
                } else if (types.length !== 1)
                    return fail(
                        "a quoted ability granted to a set naming no single card type",
                        span
                    );
                else if (
                    ability.kind === "activated" &&
                    (ability.maxSpeed === true || ability.exhaust === true)
                )
                    return fail("a gated ability granted to a set", span);
                return ok({
                    kind: "ability-grant" as const,
                    filter: filter.value,
                    text,
                    ability,
                });
            }
        )
);

// ── Frame: a class of spells that can't be countered (CR 101.2) ────────────

const SPELLS_CANT_BE_COUNTERED =
    /^(.+? spells|Spells)( you control)? can't be countered$/;

/**
 * "Spells you control can't be countered." (Hexing Squelcher), "Creature
 * spells can't be countered." (Gaea's Herald). CR 701.6a + CR 101.2: a counter
 * aimed at a covered spell does nothing. The class is the shared spell-class
 * reader's (`spellClass.ts`), whole: types, subtypes, colours ("Green spells
 * you control") and an excluded type. A power or a keyword is refused, as is a
 * sentence naming abilities too, a duration, or a second effect.
 */
const spellsCantBeCounteredRule: Rule<StaticClauseIR> = pattern(
    "spells can't be countered",
    SPELLS_CANT_BE_COUNTERED,
    (match): RuleResult<StaticClauseIR> => {
        // "This spell can't be countered" is the spell's own flag, and its
        // singular noun never reaches this pattern.
        const spells = readSpellFilter(match[1]!);
        if (!spells.ok) return spells;
        // Whose spells they are is `controlledBy`: a "you cast" head is not
        // this sentence.
        const { controller, ...named } = spells.value;
        if (controller !== undefined)
            return fail(
                'the spells are "you control", not "you cast"',
                match[1]!
            );
        return ok({
            kind: "spell-counter-immunity" as const,
            ...(Object.keys(named).length > 0 ? { spells: named } : {}),
            controlledBy:
                match[2] === undefined
                    ? ("any-player" as const)
                    : ("controller" as const),
        });
    }
);

// ── Frame: keyword grant from the graveyard (CR 113.6b) ────────────────────

const GRAVEYARD_KEYWORD_GRANT =
    /^As long as (.+?) is in your graveyard and (you control [^,]+), (.+) have ([^,]+)$/;

/**
 * "As long as this card is in your graveyard and you control a Mountain,
 * creatures you control have haste." (Anger.) CR 113.6b: the static ability
 * states the zone it functions in, so the source is the graveyard card. The
 * condition is the shared "you control a <descriptor>" clause (CR 611.3a); its
 * neighbours (another zone, another condition, a non-keyword grant) stay
 * refused by the anchored regex and the shared readers.
 */
export const graveyardKeywordGrantRule: Rule<StaticClauseIR> = rule(
    "graveyard keyword grant",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(GRAVEYARD_KEYWORD_GRANT);
        if (match === null)
            return fail(
                'not "As long as <self> is in your graveyard and …"',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(`"${match[1]}" is not the card itself`, span);
        const keyword = keywordVocabulary().get(match[4]!.toLowerCase());
        if (keyword === undefined)
            return fail(`"${match[4]}" is not a keyword`, span);
        const condition = controlsRule.run(match[2]!, ctx);
        if (!condition.ok) return condition;
        const filter = readSubject(match[3]!, "materialised");
        if (!filter.ok) return filter;
        return ok({
            kind: "graveyard-keyword-grant" as const,
            filter: filter.value,
            keyword,
            condition: condition.value,
        });
    }
);

// ── Frame: full text of another object (CR 612.6) ──────────────────────────

const FULL_TEXT_EFFECT =
    /^As long as the top card of your graveyard is a creature card, (.+?) has the full text of that card and has the text "([^"]+)"$/;

/**
 * "As long as the top card of your graveyard is a creature card, this
 * creature has the full text of that card and has the text "{2}: Discard a
 * card."" (Volrath's Shapeshifter.) CR 612.6: the object whose text is taken
 * is the top card of the controller's graveyard (CR 404.1), and the quoted
 * text is the host's own ability it keeps. Other zones, other card types and a
 * bare "has the full text" with no retained ability stay refused by the
 * anchored regex.
 */
export const fullTextEffectRule: Rule<StaticClauseIR> = rule(
    "full text effect",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(FULL_TEXT_EFFECT);
        if (match === null)
            return fail(
                'not "As long as the top card of your graveyard is a creature card, … has the full text of that card and has the text "…""',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(`"${match[1]}" is not the card itself`, span);
        return ok({
            kind: "full-text-effect" as const,
            from: "controller-graveyard-top" as const,
            requiresType: "Creature" as const,
            retainedAbilityText: match[2]!,
        });
    }
);

// ── Frame: cost modifier (CR 601.2f) ───────────────────────────────────────

const COST_MODIFIER = /^(.+?) (costs?) ((?:\{[^{}]+\})+) (more|less) to cast$/;

/**
 * CR 606.3 (issue #3339) — "You may activate the loyalty abilities of <this>
 * twice each turn rather than only once." The allowance is self-scoped, so the
 * object must be the source; a class of permanents ("planeswalkers you control",
 * Oath of Teferi) is another scope, refused here.
 */
export const loyaltyActivationAllowanceRule: Rule<StaticClauseIR> = pattern(
    "loyalty activation allowance",
    /^You may activate the loyalty abilities of (.+) twice each turn rather than only once$/,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(match[1]!)
            ? ok({ kind: "loyalty-activation-allowance" as const, extra: 1 })
            : fail(`"${match[1]}" is not the source`, match[0]!)
);

export const costModifierRule: Rule<StaticClauseIR> = pattern(
    "cost modifier",
    COST_MODIFIER,
    (match): RuleResult<StaticClauseIR> => {
        const [, head, verb, printed, direction] = match;
        const spells = readSpellFilter(head!);
        if (!spells.ok) return spells;
        if ((verb === "costs") !== isEachSpell(head!))
            return fail("the verb's number is not its subject's", match[0]!);
        const generic = printed!.match(/^\{(\d+)\}$/);
        if (generic !== null)
            return ok({
                kind: "cost-modifier" as const,
                spells: spells.value,
                direction: direction as "more" | "less",
                amount: Number(generic[1]),
            });
        // CR 118.7b — a coloured REDUCTION spills onto generic mana, and the
        // cards printing one add a sentence saying it doesn't.
        if (direction === "less")
            return fail("a coloured reduction is not read here", printed!);
        const amount = readFixedAmount(printed!);
        if (!amount.ok) return amount;
        return ok({
            kind: "cost-modifier" as const,
            spells: spells.value,
            direction: "more" as const,
            amount: amount.value,
        });
    }
);

/**
 * CR 601.2f + CR 702.179f — "<spells> cost {X} less to cast, where X is your
 * speed" (Samut, the Driving Force): one generic mana off per point of the
 * controller's speed, read as the cost is determined. Only "less": no card
 * prints a speed-sized tax.
 */
export const speedCostReductionRule: Rule<StaticClauseIR> = pattern(
    "speed cost reduction",
    new RegExp(`^(.+) cost \\{X\\} less to cast, where X is ${YOUR_SPEED}$`),
    (match): RuleResult<StaticClauseIR> => {
        const spells = readSpellFilter(match[1]!);
        if (!spells.ok) return spells;
        return ok({
            kind: "cost-modifier" as const,
            spells: spells.value,
            direction: "less" as const,
            amount: 1,
            perYourSpeed: true as const,
        });
    }
);

/**
 * CR 601.2f — "Each spell costs {N} more to cast except during its
 * controller's turn" (Defense Grid). A spell's controller is its caster
 * (CR 601.2a), so the gate is "the caster is not the active player". Only the
 * gated tax is read: no printed card says the bare "Each spell costs …".
 */
export const offTurnCostModifierRule: Rule<StaticClauseIR> = pattern(
    "off-turn cost modifier",
    /^Each spell costs \{(\d+)\} more to cast except during its controller's turn$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "cost-modifier" as const,
            spells: {},
            direction: "more" as const,
            amount: Number(match[1]),
            onlyOutsideAnnouncersTurn: true as const,
        })
);

/**
 * CR 601.2f / 601.2a — "Spells you cast from anywhere other than your hand cost
 * {N} less to cast" (Sage of the Beyond, Bilbo). The zone is the one the spell
 * moves out of as it is proposed. Only this whole sentence is read: a class of
 * spells before it, a "more" after it or a named zone in its place has no
 * fixture and stays refused.
 */
export const nonHandCastCostReductionRule: Rule<StaticClauseIR> = pattern(
    "non-hand cast cost reduction",
    /^Spells you cast from anywhere other than your hand cost \{(\d+)\} less to cast$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "cost-modifier" as const,
            spells: { controller: "you" as const },
            direction: "less" as const,
            amount: Number(match[1]),
            onlyOutsideAnnouncersHand: true as const,
        })
);

/**
 * CR 601.2f + CR 305.6 — the spell's own reduction, counted by the basic land
 * types among its caster's lands. CR 207.2c gives "Domain" no rules meaning, so
 * the census comes from the words after it; the head is still part of the
 * anchor because every printed copy carries it. Another census ("for each
 * artifact you control") or another subject has no fixture and stays refused.
 */
export const domainSelfCostReductionRule: Rule<StaticClauseIR> = pattern(
    "domain self cost reduction",
    /^Domain \u2014 This spell costs \{(\d+)\} less to cast for each basic land type among lands you control$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "domain-self-cost-reduction" as const,
            generic: Number(match[1]),
        })
);

/**
 * CR 601.2f — the spell's own flat reduction, owed while its caster controls a
 * matching permanent ("This spell costs {1} less to cast if you control an
 * Otter"). The object is read by the shared controls clause, so a descriptor
 * the intervening "if" accepts means the same thing here. A count ("two or
 * more"), an opponent's board or an
 * event ("if a creature died this turn") is another form and stays refused.
 */
export const controlsSelfCostReductionRule: Rule<StaticClauseIR> = rule(
    "controls self cost reduction",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(CONTROLS_SELF_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "This spell costs {N} less to cast if you control …"',
                span
            );
        const filter = singularControlledFilter(match[2]!, span, ctx);
        if (!filter.ok) return filter;
        return ok({
            kind: "controls-self-cost-reduction" as const,
            generic: Number(match[1]),
            ifControls: filter.value,
        });
    }
);

const CONTROLS_SELF_COST_REDUCTION =
    /^This spell costs \{(\d+)\} less to cast if you control (.+)$/;

/**
 * CR 601.2c + CR 601.2f — the spell's own reduction, owed when one of its
 * targets is the named object ("This spell costs {1} less to cast if it targets
 * an attacking or tapped creature"). The object is what "target <phrase>" would
 * name, so it is read by the target rules themselves: a permanent, a card in a
 * graveyard or a spell on the stack. A player, a bound of X (the condition is
 * judged with no chosen X), and a phrase no target rule reads ("a spell or
 * ability that targets …") stay refused.
 */
export const targetsSelfCostReductionRule: Rule<StaticClauseIR> = rule(
    "targets self cost reduction",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(TARGETS_SELF_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "This spell costs {N} less to cast if it targets a …"',
                span
            );
        const reduction = readFixedAmount(match[1]!);
        if (!reduction.ok) return reduction;
        const phrase = `target ${match[2]!}`;
        const spell = narrowedStackRequirement(phrase);
        const target =
            spell === null ? targetFilterRule.run(phrase, ctx) : ok(spell);
        if (!target.ok) return target;
        const types = [target.value.type].flat();
        if (types.includes("player") || types.includes("any"))
            return fail("a reduction for targeting a player is not read", span);
        if (/\bX\b/.test(match[2]!))
            return fail("a target bounded by X is not read here", span);
        return ok({
            kind: "targets-self-cost-reduction" as const,
            reduction: reduction.value,
            ifTargets: target.value,
        });
    }
);

const TARGETS_SELF_COST_REDUCTION =
    /^This spell costs ((?:\{[^{}]+\})+) less to cast if it targets an? (.+)$/;

/** CR 118.7a-c / 601.2f — a printed amount a cost is reduced or increased by: a
 *  fixed number of generic mana, of coloured mana, or both. A variable, hybrid or Phyrexian amount is refused. */
function readFixedAmount(printed: string): RuleResult<ManaCost> {
    const read = readManaCost(printed);
    if (!read.ok) return fail(read.reason, read.fragment);
    const { cost } = read;
    if (
        Object.keys(cost).length === 0 ||
        Object.values(cost).some((amount) => typeof amount !== "number")
    )
        return fail(`${printed} is not a fixed amount of mana`, printed);
    return ok(cost);
}

/** CR 601.2i — the ordinals an "each turn" cost modifier prints. */
const NTH_SPELLS: ReadonlyMap<string, number> = new Map([
    ["first", 1],
    ["second", 2],
]);

const NTH_SPELL_COST_REDUCTION =
    /^The (\S+) (.+ )?spell you cast each turn costs ((?:\{[^{}]+\})+) less to cast(?: for each (.+) you control(?: with an? (\S+) counter on it)?)?$/;

/**
 * CR 601.2f + CR 601.2i — "The first instant or sorcery spell you cast each turn
 * costs {U} less to cast for each land you control with a flood counter on it"
 * and "The second spell you cast each turn costs {1} less to cast". The class is
 * bare card types, the only split the turn's tallies keep: a subtype, "kicked",
 * "face-down" or a zone stays refused, and so does a later spell of a union,
 * whose tallies would count a two-type spell twice.
 */
export const nthSpellCostReductionRule: Rule<StaticClauseIR> = rule(
    "nth spell cost reduction",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(NTH_SPELL_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "The first … spell you cast each turn costs {N} less to cast"',
                span
            );
        const nth = NTH_SPELLS.get(match[1]!);
        if (nth === undefined)
            return fail(`"${match[1]}" is not a read ordinal`, match[1]!);
        const spells = readSpellFilter(
            `${capitalise(
                `${(match[2] ?? "").replace(" or ", " and ")}spells`
            )} you cast`
        );
        if (!spells.ok) return spells;
        const { types, controller: _you, ...rest } = spells.value;
        if (Object.keys(rest).length > 0)
            return fail(
                `"${match[2]}" is not a class of card types alone`,
                match[2] ?? span
            );
        if (nth > 1 && (types?.length ?? 0) > 1)
            return fail("a later spell of a union of types", match[2]!);
        const reduction = readFixedAmount(match[3]!);
        if (!reduction.ok) return reduction;
        const generic = reduction.value.X;
        const each =
            match[4] === undefined
                ? null
                : eachControlledFilter(match[4], match[5], ctx);
        if (each !== null && !each.ok) return each;
        return ok({
            kind: "cost-modifier" as const,
            spells: spells.value,
            direction: "less" as const,
            amount:
                Object.keys(reduction.value).length === 1 &&
                typeof generic === "number"
                    ? generic
                    : reduction.value,
            onlyAnnouncersNthSpellThisTurn: {
                nth,
                ...(types !== undefined ? { types } : {}),
            },
            ...(each !== null ? { perControlled: each.value } : {}),
        });
    }
);

/** The filter behind "for each <head> you control[ with a <kind> counter on
 *  it]" (CR 122.1): one singular permanent on the source's own side. */
function eachControlledFilter(
    head: string,
    counterKind: string | undefined,
    ctx: RuleContext
): RuleResult<PermanentFilter> {
    if (
        counterKind !== undefined &&
        (!COUNTER_KIND.test(counterKind) ||
            readNumberWord(counterKind) !== null)
    )
        return fail(`"${counterKind}" is not a kind of counter`, counterKind);
    const descriptor = descriptorRule.run(head, ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail('"each" introduces a singular descriptor', head);
    const filter = permanentFilterFromDescriptor(descriptor.value);
    if (!filter.ok) return filter;
    return ok({
        ...filter.value,
        ...(counterKind !== undefined
            ? { hasCounter: { type: counterKind } }
            : {}),
    });
}

/**
 * CR 601.2b + CR 601.2f + CR 118.8b — an optional additional cost of any size
 * that pays for itself: "As an additional cost to cast this spell, you may
 * sacrifice any number of nonland permanents. This spell costs {1} less to cast
 * for each permanent sacrificed this way." The two sentences are one rule: the
 * second counts what the first gave up. What is given up is permanents the
 * caster sacrifices (any class the descriptor grammar reads) or cards of one
 * colour exiled from hand. Cards exiled from the graveyard, permanents tapped,
 * and a second reduction beside this one stay refused.
 */
export const optionalCostReductionRule: Rule<StaticClauseIR> = rule(
    "optional additional cost reduction",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(OPTIONAL_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "you may … any number of … less to cast for each … this way"',
                span
            );
        const [, verb, given, generic, noun, participle] = match;
        const each = Number(generic);
        if (verb === "exile") {
            const color = COLOR_WORDS.get(
                given!.match(/^(\S+) cards from your hand$/)?.[1] ?? ""
            );
            if (color === undefined)
                return fail(`"${given}" is not cards of one colour`, given!);
            if (noun !== "card" || participle !== "exiled")
                return fail("the reduction counts something else", span);
            return ok({
                kind: "hand-exile-cost-reduction" as const,
                color,
                perCard: each,
            });
        }
        const filter = pluralPermanentFilter(given!, ctx);
        if (!filter.ok) return filter;
        if (
            participle !== "sacrificed" ||
            !namesTheSacrificed(noun!, filter.value)
        )
            return fail("the reduction counts something else", span);
        return ok({
            kind: "sacrifice-cost-reduction" as const,
            filter: filter.value,
            perPermanent: each,
        });
    }
);

const OPTIONAL_COST_REDUCTION =
    /^As an additional cost to cast this spell, you may (sacrifice|exile) any number of ([^.]+)\. This spell costs \{(\d+)\} less to cast for each (\w+) (sacrificed|exiled) this way$/;

/** The filter behind "any number of <plural descriptor>", with no controller:
 *  only the payer's own permanents can be sacrificed (CR 701.21a). */
function pluralPermanentFilter(
    head: string,
    ctx: RuleContext
): RuleResult<PermanentFilter> {
    const descriptor = descriptorRule.run(head, ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural !== true)
        return fail('"any number of" introduces a plural descriptor', head);
    if (descriptor.value.controller !== undefined)
        return fail("a cost is paid with the payer's own permanents", head);
    return permanentFilterFromDescriptor(descriptor.value);
}

/** Whether "for each <noun> sacrificed this way" counts every sacrificed
 *  permanent: "permanent" always does, a card type when it is the one type the
 *  cost asks for. */
function namesTheSacrificed(noun: string, filter: PermanentFilter): boolean {
    return (
        noun === "permanent" ||
        [filter.types ?? []].flat().join() === capitalise(noun)
    );
}

/**
 * CR 601.2f + CR 404.1 — the spell's own reduction, counted over the cards its
 * caster owns in a zone. Each census is one printed phrase: "instant and
 * sorcery card" is a card of either type, and "you own in exile and in your
 * graveyard" adds the face-up cards the caster owns in exile (CR 406.3a). The
 * "where X is the number of cards …" wording is the same census at {1} per
 * card, and "and/or have an Adventure" adds cards of any type that have one
 * (CR 716.2a). A census with no fixture ("creature card in your graveyard", "noncreature,
 * nonland card", "card type among cards") stays refused under its own key.
 */
export const ownedCardsSelfCostReductionRule: Rule<StaticClauseIR> = rule(
    "owned cards self cost reduction",
    (span): RuleResult<StaticClauseIR> => {
        const each = span.match(OWNED_CARDS_SELF_COST_REDUCTION);
        const numbered = span.match(OWNED_CARDS_NUMBER_SELF_COST_REDUCTION);
        const phrase = each?.[2] ?? numbered?.[1];
        if (phrase === undefined)
            return fail(
                'not "This spell costs … less to cast" counted over owned cards',
                span
            );
        const censuses =
            each === null ? NUMBERED_CARD_CENSUSES : OWNED_CARD_CENSUSES;
        const census = censuses.get(phrase);
        if (census === undefined)
            return fail(`"${phrase}" is not an owned-card census`, span);
        return ok({
            kind: "owned-cards-self-cost-reduction" as const,
            generic: each === null ? 1 : Number(each[1]),
            ...census,
        });
    }
);

const OWNED_CARDS_SELF_COST_REDUCTION =
    /^This spell costs \{(\d+)\} less to cast for each (.+)$/;

const OWNED_CARDS_NUMBER_SELF_COST_REDUCTION =
    /^This spell costs \{X\} less to cast, where X is the number of (.+)$/;

/** The censuses printed after "where X is the number of". */
const NUMBERED_CARD_CENSUSES: ReadonlyMap<
    string,
    {
        readonly cardTypes: readonly CardType[];
        readonly zones: readonly ("graveyard" | "exile")[];
        readonly orHasAdventure?: true;
    }
> = new Map([
    [
        "cards in your graveyard that are instant cards, sorcery cards, and/or have an Adventure",
        {
            cardTypes: ["Instant", "Sorcery"],
            zones: ["graveyard"],
            orHasAdventure: true,
        },
    ],
]);

const OWNED_CARD_CENSUSES: ReadonlyMap<
    string,
    {
        readonly cardTypes: readonly CardType[];
        readonly zones: readonly ("graveyard" | "exile")[];
    }
> = new Map([
    [
        "instant and sorcery card in your graveyard",
        { cardTypes: ["Instant", "Sorcery"], zones: ["graveyard"] },
    ],
    [
        "creature card you own in exile and in your graveyard",
        { cardTypes: ["Creature"], zones: ["exile", "graveyard"] },
    ],
]);

/** The per-turn tallies a self cost reduction counts over. */
type TurnTallyCensus = "cards-discarded-this-turn";

/** "for each <phrase> this turn" → the tally it counts. A cycled card was
 *  discarded to pay its cost (CR 702.29a), so "cycled or discarded" is the
 *  one discard tally (CR 701.9a). */
const TURN_TALLY_CENSUSES: ReadonlyMap<string, TurnTallyCensus> = new Map([
    ["card you've cycled or discarded", "cards-discarded-this-turn"],
]);

const TURN_TALLY_SELF_COST_REDUCTION =
    /^This spell costs \{(\d+)\} less to cast for each (.+) this turn$/;

/**
 * CR 601.2f — the spell's own reduction, {N} generic per unit of one of its
 * caster's per-turn tallies ("for each card you've cycled or discarded this
 * turn"). Each tally is one printed phrase; a turn history with no tally
 * ("card you've drawn", "creature that died") stays refused under its own
 * key, as does a coloured amount.
 */
export const turnTallySelfCostReductionRule: Rule<StaticClauseIR> = rule(
    "turn tally self cost reduction",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(TURN_TALLY_SELF_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "This spell costs {N} less to cast for each … this turn"',
                span
            );
        const countMode = TURN_TALLY_CENSUSES.get(match[2]!);
        if (countMode === undefined)
            return fail(`"${match[2]}" is not a per-turn tally`, match[2]!);
        return ok({
            kind: "turn-tally-self-cost-reduction" as const,
            generic: Number(match[1]),
            countMode,
        });
    }
);

/**
 * CR 601.2f — the spell's own reduction by the greatest or total power,
 * toughness or mana value of the permanents its caster controls ("where X is
 * the greatest mana value among Elementals you control"). "Among" belongs to
 * the greatest and "of" to the total. Power and toughness are read of
 * creatures only: a noncreature permanent has neither (CR 208.3). Another
 * player's board, a count, "historic" and a turn history are other forms and
 * stay refused.
 */
export const aggregateSelfCostReductionRule: Rule<StaticClauseIR> = rule(
    "aggregate self cost reduction",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(AGGREGATE_SELF_COST_REDUCTION);
        if (match === null)
            return fail(
                'not "This spell costs {X} less to cast, where X is the greatest | total <characteristic> …"',
                span
            );
        const characteristic = MEASURED_CHARACTERISTICS.get(
            (match[1] ?? match[3])!
        )!;
        const measured = match[2] ?? match[4]!;
        const filter = measuredPermanentsFilter(measured, ctx);
        if (!filter.ok) return filter;
        if (
            characteristic !== "manaValue" &&
            [filter.value.types ?? []].flat().join() !== "Creature"
        )
            return fail(
                "only a creature has power and toughness (CR 208.3)",
                measured
            );
        return ok({
            kind: "aggregate-self-cost-reduction" as const,
            filter: filter.value,
            aggregate: match[1] !== undefined ? "greatest" : "total",
            characteristic,
        });
    }
);

const AGGREGATE_SELF_COST_REDUCTION =
    /^This spell costs \{X\} less to cast, where X is the (?:greatest (power|toughness|mana value) among (.+)|total (power|toughness|mana value) of (.+))$/;

const MEASURED_CHARACTERISTICS: ReadonlyMap<
    string,
    CostReductionMeasure["characteristic"]
> = new Map([
    ["power", "power"],
    ["toughness", "toughness"],
    ["mana value", "manaValue"],
]);

/** "<permanents> you control[ with <keyword>]" — a plural set on the caster's
 *  own side (CR 109.5). A type beside a subtype is refused: the filter would
 *  AND the two, and an or-list means either. */
function measuredPermanentsFilter(
    span: string,
    ctx: RuleContext
): RuleResult<PermanentFilter> {
    const descriptor = descriptorRule.run(span, ctx);
    if (!descriptor.ok) return descriptor;
    const { controller, requireAbility, ...rest } = descriptor.value;
    if (rest.plural !== true || controller !== "you")
        return fail("a measured set is plural and you control it", span);
    if (rest.types !== undefined && rest.subtypes !== undefined)
        return fail("a card type beside a subtype", span);
    const filter = permanentFilterFromDescriptor(rest);
    if (!filter.ok) return filter;
    return ok({
        ...filter.value,
        ...(requireAbility !== undefined ? { requireAbility } : {}),
    });
}

/**
 * CR 601.3c — "You may cast this spell as though it had flash if you pay {N}
 * more to cast it." A permission priced by the timing used: the surcharge is
 * owed only on a cast a sorcery could not have made. The sibling riders
 * conditioned on the board or on a non-mana cost ("if you control a Human", "if
 * you behold a Dragon as an additional cost") differ from the anchored text and
 * stay refused.
 */
export const flashSurchargeRule: Rule<StaticClauseIR> = pattern(
    "flash surcharge",
    /^You may cast this spell as though it had flash if you pay \{(\d+)\} more to cast it$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({ kind: "flash-surcharge" as const, generic: Number(match[1]) })
);

/**
 * CR 602.2b — "Activated abilities of <permanents> cost {N} more to activate"
 * (Gloom). Activating an ability follows 601.2b–i, so 601.2f's cost increase
 * applies to its activation cost. The subject is a plural permanent class,
 * read by the same `readSubject` an anthem uses. Only "more" is read: every
 * printed "less" form either names a non-battlefield source ("creature cards
 * in your graveyard") or carries a floor sentence this frame has no reading
 * for, and the bare ones have no fixture.
 */
export const abilityCostModifierRule: Rule<StaticClauseIR> = pattern(
    "activated ability cost modifier",
    /^Activated abilities of (.+) cost \{(\d+)\} more to activate$/,
    (match): RuleResult<StaticClauseIR> => {
        const sources = readSubject(match[1]!, "materialised");
        if (!sources.ok) return sources;
        return ok({
            kind: "cost-modifier" as const,
            abilities: sources.value,
            direction: "more" as const,
            amount: Number(match[2]),
        });
    }
);

// ── Frame: attack tax (CR 508.1d / 508.1h) ─────────────────────────────────

/**
 * CR 508.1d / 508.1h — "<Creatures | Nonblack creatures> can't attack you
 * unless their controller pays {N} for each creature they control that's
 * attacking you" (Ghostly Prison, Propaganda, Windborn Muse; Elephant Grass).
 * A cost to attack, determined and paid as attackers are declared. The
 * "Nonblack" subject is a negated colour (CR 105.2), carried as
 * `excludeColors`; no other qualified subject is printed in the corpus.
 */
export const attackManaTaxRule: Rule<StaticClauseIR> = pattern(
    "attack mana tax",
    /^(Creatures|Nonblack creatures) can't attack you unless their controller pays \{(\d+)\} for each creature they control that's attacking you$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "attack-mana-tax" as const,
            attackers:
                match[1] === "Creatures"
                    ? { types: ["Creature"] }
                    : { types: ["Creature"], excludeColors: ["B"] },
            perAttacker: Number(match[2]),
        })
);

// ── Frame: attack prohibition (CR 508.1c) ──────────────────────────────────

/**
 * CR 508.1c — "<Colour> creatures can't attack you" (Elephant Grass): a
 * restriction on the creatures the source's controller is attacked by. Only a
 * single positive colour word qualifies the bare "creatures" noun; a negated
 * colour ("Nonblack creatures") and a payment rider are other forms and stay
 * refused.
 */
export const attackProhibitionRule: Rule<StaticClauseIR> = pattern(
    "attack prohibition",
    /^(White|Blue|Black|Red|Green) creatures can't attack you$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "attack-prohibition" as const,
            attackers: {
                types: ["Creature"],
                colors: COLOR_WORDS.get(match[1]!.toLowerCase())!,
            },
        })
);

// ── Frame: activation lock (CR 602.5 / 605.1a) ─────────────────────────────

/** The plural permanent types an activation lock prints. */
const ACTIVATION_LOCK_TYPES: ReadonlyMap<string, ActivationLockType> = new Map([
    ["artifacts", "Artifact"],
    ["creatures", "Creature"],
    ["lands", "Land"],
    ["planeswalkers", "Planeswalker"],
]);

/** "A", "A and B" or "A, B, and C": the printed list, each type once. */
function readActivationLockTypes(
    span: string
): RuleResult<readonly ActivationLockType[]> {
    const refusal = fail(`"${span}" is not a list of permanent types`, span);
    if (!/^\w+(?: and \w+|(?:, \w+)+, and \w+)?$/.test(span)) return refusal;
    const types: ActivationLockType[] = [];
    for (const word of span.split(/, and |, | and /)) {
        const type = ACTIVATION_LOCK_TYPES.get(word);
        if (type === undefined || types.includes(type)) return refusal;
        types.push(type);
    }
    return ok(types);
}

/**
 * CR 602.5 — "Activated abilities of creatures can't be activated" (Cursed
 * Totem), "… of creatures your opponents control …" (Linvala, Keeper of
 * Silence), "… of artifacts and creatures … unless they're mana abilities"
 * (Damping Matrix): a player can't begin to activate a prohibited ability. A
 * mana ability is an activated ability, locked unless the tail exempts it.
 * Anchored on the whole sentence: only a list of the printed permanent types,
 * that one controller relation and that one tail, so a qualified noun
 * ("nontoken creatures"), "the chosen permanent" and a duration refuse.
 */
export const activationLockRule: Rule<StaticClauseIR> = pattern(
    "activation lock",
    /^Activated abilities of (.+?)( your opponents control)? can't be activated( unless they're mana abilities)?$/,
    (match): RuleResult<StaticClauseIR> => {
        const permanentTypes = readActivationLockTypes(match[1]!);
        if (!permanentTypes.ok) return permanentTypes;
        return ok({
            kind: "activation-lock" as const,
            permanentTypes: permanentTypes.value,
            opponentsOnly: match[2] !== undefined,
            exemptManaAbilities: match[3] !== undefined,
        });
    }
);

// ── Frame: trigger suppression (CR 603.2) ──────────────────────────────────

/**
 * CR 603.2 — "Creatures entering don't cause abilities to trigger" (Torpor
 * Orb), "Artifacts and creatures entering [the battlefield] …" (Doorkeeper
 * Thrull, Karn, Argent Defender) and "Creatures entering or dying …"
 * (Hushbringer). Anchored on the whole sentence: only the two printed nouns,
 * only entering with an optional dying, so a controller scope, another verb
 * or a narrower noun ("nontoken creatures") refuses.
 */
export const triggerSuppressionRule: Rule<StaticClauseIR> = pattern(
    "trigger suppression",
    /^(Creatures|Artifacts and creatures) entering(?: the battlefield)?( or dying)? don't cause abilities to trigger$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "trigger-suppression" as const,
            types:
                match[1] === "Creatures"
                    ? (["Creature"] as const)
                    : (["Artifact", "Creature"] as const),
            dying: match[2] !== undefined,
        })
);

// ── Frame: board cast permission (CR 601.3 / 118.9) ────────────────────────

const CAST_PERMISSION = /^(You|Any player) may cast (.+)$/;
const FREE_TAIL = " without paying their mana costs";
const FLASH_TAIL = " as though they had flash";
const HAND_FREE_TAIL = ` from your hand${FREE_TAIL}`;

/**
 * `DescriptorIR` fields a cast permission can honour.
 *
 * Fail-closed and PER-CONSUMER, like the cost modifier's own list one function
 * up: the two lower to different shapes, so a field one can feed honestly is
 * not automatically a field the other can. `mvFilter` is here and absent
 * there because `EffectCardFilter` has `manaValueAtMost` and
 * `CompiledSpellFilter` has nothing to put a ceiling in; `controller` is
 * absent from BOTH here — the grantee comes from the sentence HEAD ("You may
 * cast" / "Any player may cast"), so a "you cast" inside the class phrase
 * would be a second, contradicting answer to the same question and is refused
 * rather than quietly dropped.
 */
const CAST_PERMISSION_DESCRIPTOR_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "excludeTypes",
    "subtypes",
    "supertypes",
    "colors",
    "mvFilter",
    "card",
    "plural",
]);

/** One spell class as the engine's hand-card filter (`EffectCardFilter`). */
function castPermissionClassFilter(
    value: DescriptorIR
): RuleResult<EffectCardFilter> {
    for (const [field, present] of Object.entries(value)) {
        if (present === undefined) continue;
        if (CAST_PERMISSION_DESCRIPTOR_FIELDS.has(field)) continue;
        return fail(
            `"${field}" is not expressible as a cast-permission filter (CR 601.3)`,
            field
        );
    }
    // CR 205.4a — `EffectCardFilter.supertype` holds ONE supertype, not a set.
    if (value.supertypes !== undefined && value.supertypes.length !== 1)
        return fail(
            "a cast permission over several supertypes is not expressible (CR 205.4a)",
            JSON.stringify(value.supertypes)
        );
    // CR 202.3 — the filter expresses a CEILING and nothing else, so a floor
    // ("with mana value 3 or greater") would silently widen to every card.
    if (value.mvFilter !== undefined && value.mvFilter.min !== undefined)
        return fail(
            "a mana-value FLOOR is not expressible as a cast-permission filter (CR 202.3)",
            JSON.stringify(value.mvFilter)
        );
    // CR 107.3 — "mana value X" names the announced X, which the filter has no
    // field for; dropping it would widen the permission to every card.
    if (value.mvFilter?.equals !== undefined || value.mvFilter?.max === "X")
        return fail(
            "a mana-value X is not expressible as a cast-permission filter (CR 107.3)",
            JSON.stringify(value.mvFilter)
        );
    const filter: EffectCardFilter = {
        ...(value.types !== undefined ? { type: [...value.types] } : {}),
        ...(value.excludeTypes !== undefined
            ? { excludeType: [...value.excludeTypes] }
            : {}),
        ...(value.subtypes !== undefined
            ? { subtype: [...value.subtypes] }
            : {}),
        ...(value.supertypes !== undefined
            ? { supertype: value.supertypes[0]! }
            : {}),
        ...(value.colors !== undefined ? { color: [...value.colors] } : {}),
        ...(value.mvFilter?.max !== undefined
            ? { manaValueAtMost: value.mvFilter.max }
            : {}),
    };
    if (Object.keys(filter).length === 0)
        return fail("cast-permission filter matches everything", "filter");
    return ok(filter);
}

/**
 * The whole class phrase as ONE `EffectCardFilter`.
 *
 * A union lowers to `any[]` — the one disjunctive clause list
 * `handCardMatchesFilter` supports (`gre/alternativeCost.ts`), which recurses
 * through the same matcher. Uniform on purpose: "creature and enchantment
 * spells" could also be written `type: ["Creature", "Enchantment"]`, and two
 * spellings of one filter is two ids for one permission
 * (`oracle/castPermissionId.ts`) — the split identity the derived id exists to
 * prevent.
 *
 * A union carrying a mana-value ceiling is REFUSED. "creature and enchantment
 * spells with mana value 3 or less" puts the ceiling on the last alternative
 * alone, which is a reading, not the reading; no corpus sentence combines
 * them, so the honest answer is to refuse rather than to pick one.
 */
function readCastPermissionFilter(span: string): RuleResult<EffectCardFilter> {
    const classes = readSpellClasses(span);
    if (!classes.ok) return classes;
    // "You may cast spells as though they had flash." (Vedalken Orrery) — a
    // permission over every spell is exactly what the card says, so the empty
    // filter is the right answer here rather than the "matches everything"
    // refusal a class phrase that projected to nothing earns.
    if (classes.value.length === 0) return ok({});
    const filters: EffectCardFilter[] = [];
    for (const value of classes.value) {
        if (classes.value.length > 1 && value.mvFilter !== undefined)
            return fail(
                "a mana-value ceiling on a UNION of spell classes is ambiguous (CR 202.3)",
                span
            );
        const filter = castPermissionClassFilter(value);
        if (!filter.ok) return filter;
        filters.push(filter.value);
    }
    return ok(filters.length === 1 ? filters[0]! : { any: filters });
}

/**
 * "<grantee> may cast <class> spells [without paying their mana costs]
 * [and] [as though they had flash]" — Aluren, Vedalken Orrery, Dracogenesis.
 *
 * The two terms are INDEPENDENT by contract (the Mechanics Registry says so,
 * and `StaticCastPermission` carries them as two booleans): a frame that only
 * read Aluren's combination would be Aluren-shaped, which is what the engine
 * work behind issue #2706 explicitly avoided.
 *
 * ── What this frame refuses, by name ──────────────────────────────────────
 *
 * SINGULAR permissions — "a spell with mana value 3 or less from your hand
 * without paying its mana cost" (the As Foretold / Expertise family), "the
 * first creature spell you cast each turn", "up to two … spells". They are
 * once-per-turn or counter-gated one-shots, not a standing permission over a
 * class, and `StaticCastPermission` has nowhere to put the gate — a card
 * shipped through this frame would grant the permission every turn, forever.
 *
 * NON-FREE alternative costs — "by paying {E} rather than paying their mana
 * costs" (Primal Prayers). `withoutPayingManaCost` means CR 118.9's free cast
 * and nothing else; there is no field for a cost that is merely DIFFERENT.
 *
 * DURATION tails — "spells this turn" (Borne Upon a Wind), "sorcery spells
 * this turn" (Complete the Circuit). The class reader would refuse these
 * anyway, because "this turn" is not a qualifier the descriptor grammar
 * knows — but by ACCIDENT, and an accident is not a guarantee (the same
 * argument the module header makes for the plural check). It is worth stating
 * deliberately because no static rule consults `ParseContext.typeLine`: this
 * is the whole of what keeps an INSTANT out of a slot that means "true while
 * this permanent is on the battlefield" (CR 604.1).
 *
 * ZONE phrases — "from the top of your library", "from among cards exiled
 * with …", and "from your hand" anywhere but directly before the free tail of
 * the controller's grant. `collectCastPermissions` is hand-only by contract,
 * so Omniscience's "spells from your hand without paying their mana costs" is
 * read (it restates that scope); every other placement is unread — and a
 * permission the compiler did not finish reading is one it must not emit.
 *
 * PREDICATES the filter cannot express — "historic spells", "colorless
 * spells", "Aura spells with enchant creature". `EffectCardFilter` has no
 * historic and no colorless predicate; each is its own filter primitive, not
 * this frame's business (they surface as the descriptor grammar's own reason).
 */
export const castPermissionRule: Rule<StaticClauseIR> = pattern(
    "cast permission",
    CAST_PERMISSION,
    (match): RuleResult<StaticClauseIR> => {
        const grantee = match[1] === "You" ? "controller" : "any-player";
        let body = match[2]!;

        if (/ by paying | rather than paying /.test(body))
            return fail(
                "an alternative cost that is not free is not a cast permission (CR 118.9)",
                body
            );
        if (/^(a|an|the|up to|target) /.test(body))
            return fail(
                "a SINGULAR cast permission is a one-shot, not a standing class permission (CR 601.3)",
                body
            );
        // The one zone phrase read: "You may cast spells from your hand
        // without paying their mana costs" (Omniscience). A board permission
        // reaches the hand and nothing else (`collectCastPermissions`), so
        // the phrase restates the engine's own scope — read only in front of
        // the free tail and only on the controller's grant, where it is
        // printed; every other placement falls to the refusal below.
        if (grantee === "controller" && body.endsWith(HAND_FREE_TAIL))
            body = body.slice(0, -HAND_FREE_TAIL.length) + FREE_TAIL;
        // Every other zone/source spelling, not an enumerated few: "from the
        // top of your library", "from among cards exiled with …", "from an
        // opponent's graveyard", "from your hand" anywhere else. No other
        // sentence this frame accepts contains the word at all, so the bare
        // preposition is the fail-closed test — an enumeration would leave
        // the next spelling to be refused by accident somewhere downstream.
        if (/ from /.test(body))
            return fail(
                "a cast permission naming a zone or source is not read by this frame (CR 601.3)",
                body
            );

        let rest = body;
        let asThoughFlash = false;
        let withoutPayingManaCost = false;
        let conjunction = false;
        if (rest.endsWith(FLASH_TAIL)) {
            asThoughFlash = true;
            rest = rest.slice(0, -FLASH_TAIL.length);
            if (rest.endsWith(" and")) {
                conjunction = true;
                rest = rest.slice(0, -" and".length);
            }
        }
        if (rest.endsWith(FREE_TAIL)) {
            withoutPayingManaCost = true;
            rest = rest.slice(0, -FREE_TAIL.length);
        }
        if (!asThoughFlash && !withoutPayingManaCost)
            return fail(
                "a cast permission granting neither term is inert (CR 601.3)",
                body
            );
        // The " and" above was stripped on the strength of the flash tail
        // ALONE, so whether it joined anything this frame read is only known
        // now. Recorded rather than re-tested: the strip already removed it,
        // and a later `endsWith(" and")` could therefore never fire — it would
        // read as a guard while being dead code, which is worse than no guard.
        // Both halves matter: the conjunction with no free tail
        // ("creature spells and as though they had flash"), and the reversed
        // tail order, which leaves its own " and" behind.
        if (conjunction && !withoutPayingManaCost)
            return fail("unread conjunction in a cast permission", body);
        if (rest.endsWith(" and"))
            return fail("unread conjunction in a cast permission", body);
        if (/ (this turn|this game|until )/.test(rest))
            return fail(
                "a DURATION-scoped permission is not a board static (CR 604.1)",
                rest
            );

        const filter = readCastPermissionFilter(rest);
        if (!filter.ok) return filter;
        return ok({
            kind: "cast-permission" as const,
            grantee,
            filter: filter.value,
            ...(withoutPayingManaCost
                ? { withoutPayingManaCost: true as const }
                : {}),
            ...(asThoughFlash ? { asThoughFlash: true as const } : {}),
        });
    }
);

// ── Frame: entry riders (CR 614.1c / 122.1) ────────────────────────────────

const ENTERS_TAPPED = /^(.+) enters tapped$/;
const ENTERS_TAPPED_WITH =
    /^(.+) enters tapped with (\S+) (\S+) counters? on it$/;

/**
 * "<self> enters tapped[ with N <kind> counters on it]".
 *
 * BOTH readings are `oneOf` alternatives rather than one regex with an
 * optional tail: an optional group is how "enters tapped with two depletion
 * counters on it" silently compiles to a land that enters tapped and never
 * gets its counters — the prefix-match defect this compiler exists to refuse,
 * arriving through a `?` instead of through an unanchored regex.
 */
const entersTappedPlain: Rule<StaticClauseIR> = pattern(
    "enters tapped",
    ENTERS_TAPPED,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "enters-tapped" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const entersTappedWithCounters: Rule<StaticClauseIR> = pattern(
    "enters tapped with counters",
    ENTERS_TAPPED_WITH,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const count = readNumberWord(match[2]!);
        if (count === null)
            return fail(`"${match[2]}" is not a number word`, match[2]!);
        return ok({
            kind: "enters-tapped" as const,
            counters: { type: match[3]!, count },
        });
    }
);

const ENTERS_TAPPED_UNLESS_PAY_LIFE =
    /^As (.+) enters, you may pay (\S+) life\. If you don't, it enters tapped$/;

/**
 * "As <self> enters, you may pay N life. If you don't, it enters tapped" — the
 * shockland entry choice (CR 614.12 / 614.12a: the choice is made before the
 * permanent enters). Anchored on the WHOLE two-sentence line: another cost
 * ("pay {1}"), another rider ("it enters with a stun counter") or a trailing
 * clause is a different form and refuses, never reads as this one.
 */
const entersTappedUnlessPayLife: Rule<StaticClauseIR> = pattern(
    "enters tapped unless pay life",
    ENTERS_TAPPED_UNLESS_PAY_LIFE,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const life = readNumberWord(match[2]!);
        if (life === null || life < 1)
            return fail(`"${match[2]}" is not a life amount`, match[2]!);
        return ok({ kind: "enters-tapped-unless-pay-life" as const, life });
    }
);

const ENTERS_TAPPED_UNLESS_BEHOLD =
    /^As (.+) enters, you may behold (an? .+)\. If you don't, (.+) enters tapped$/;

/**
 * CR 701.4a — "As <self> enters, you may behold a <quality>. If you don't,
 * <self> enters tapped" (Theorist's Sanctum): the entry choice of CR 614.12 /
 * 614.12a with the keyword action BEHOLD in the pay slot — reveal a <quality>
 * card from your hand or choose a <quality> permanent you control. The
 * quality is ONE singular descriptor read by the shared controls-clause
 * reader ("a Jace", "an Elf"); a count ("behold three Elementals") or a
 * second clause is a different form and refuses. Anchored on the WHOLE
 * two-sentence line, the reminder text already stripped.
 */
const entersTappedUnlessBehold: Rule<StaticClauseIR> = rule(
    "enters tapped unless behold",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = ENTERS_TAPPED_UNLESS_BEHOLD.exec(span);
        if (match === null)
            return fail("not an enters-tapped-unless-behold clause", span);
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        if (match[3] !== "it" && !isSelfPhrase(match[3]!))
            return fail(
                `"${match[3]}" is not this permanent (CR 109.2)`,
                match[3]!
            );
        const filter = singularControlledFilter(match[2]!, span, ctx);
        if (!filter.ok) return filter;
        return ok({
            kind: "enters-tapped-unless-behold" as const,
            filter: filter.value,
        });
    }
);

const ENTERS_TAPPED_UNLESS_CONTROLS =
    /^(.+) enters tapped unless you control (.+)$/;

/**
 * CR 614.1d — "<self> enters tapped unless you control <an object>": the
 * entry replacement gated on the controller's board. The object is the shared
 * controls clause of a static (`staticControlsRule`, with live supertypes:
 * CR 205.4c), so every object it reads gates entry too: "a basic land", one basic
 * land type ("a Forest", CR 305.6, the Eldraine castles), the check lands' "a
 * Forest or a Plains" (either subtype counts), "a planeswalker", "a legendary
 * creature", "a Mount or Vehicle", the counts "two or more basic lands" and
 * "three or more other Mountains". Its upper bound "two or fewer other lands"
 * (the fast lands) is read here, as no "as long as" prints one. "Another" is
 * refused: the entering permanent is not on the battlefield while the
 * replacement is checked (CR 614.12), so no corpus card names it. "Other" is
 * kept as the filter's `excludeSource` all the same, so the data says what the
 * card prints.
 */
const entersTappedUnlessControls: Rule<StaticClauseIR> = rule(
    "enters tapped unless controls",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = ENTERS_TAPPED_UNLESS_CONTROLS.exec(span);
        if (match === null)
            return fail("not an enters-tapped-unless-controls clause", span);
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const object = match[2]!;
        if (object.startsWith("another "))
            return fail('"another" excludes a permanent not yet here', span);
        if (/ or fewer /.test(object)) {
            if (!/^\S+ or fewer other lands$/.test(object))
                return fail('the upper bound counts "other lands"', span);
            const counted = atMostControlledFilter(object, span, ctx, {
                supertypes: true,
            });
            if (!counted.ok) return counted;
            return ok({
                kind: "enters-tapped-unless-controls" as const,
                condition: counted.value,
            });
        }
        const condition = staticControlsRule.run(`you control ${object}`, ctx);
        if (!condition.ok) return condition;
        if (condition.value.kind !== "controls")
            return fail("not a count of your own permanents", span);
        return ok({
            kind: "enters-tapped-unless-controls" as const,
            condition: condition.value,
        });
    }
);

const ENTERS_TAPPED_IF_CONTROLS_MORE =
    /^If you control (\S+ or more other lands), (.+) enters tapped$/;

/**
 * CR 614.1d — "If you control two or more other lands, this land enters
 * tapped" (the Adventures in the Forgotten Realms creature lands): the
 * contrapositive of the fast land's "… unless you control two or fewer other
 * lands". Entering tapped when the count reaches N is entering tapped unless
 * it stays at N-1 or fewer, so the clause lowers to the same upper-bound
 * controls condition (`atMost`, the source excluded) the fast lands carry — no
 * second engine field. The count is read through the shared "N or more other"
 * reader, so its refusals (a numeral, a bare count, another object) hold here.
 */
const entersTappedIfControlsMore: Rule<StaticClauseIR> = rule(
    "enters tapped if controls N or more",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = ENTERS_TAPPED_IF_CONTROLS_MORE.exec(span);
        if (match === null)
            return fail("not an enters-tapped-if-controls clause", span);
        if (!isSelfPhrase(uncapitalise(match[2]!)))
            return fail(
                `"${match[2]}" is not this permanent (CR 109.2)`,
                match[2]!
            );
        const counted = atLeastOtherControlledFilter(match[1]!, span, ctx);
        if (!counted.ok) return counted;
        if (counted.value.kind !== "controls" || !("atLeast" in counted.value))
            return fail("not a controls count", span);
        return ok({
            kind: "enters-tapped-unless-controls" as const,
            condition: {
                kind: "controls" as const,
                filter: counted.value.filter,
                atMost: counted.value.atLeast - 1,
            },
        });
    }
);

const ENTERS_TAPPED_IF_NOT_YOUR_TURN =
    /^(.+) enters tapped if it's not your turn$/;

/**
 * CR 614.1d — "This creature enters tapped if it's not your turn": "you" is
 * the controller the permanent enters under (CR 109.5). Self only, and that
 * one condition: every other "enters tapped if" is a form of its own.
 */
const entersTappedIfNotYourTurn: Rule<StaticClauseIR> = pattern(
    "enters tapped if not your turn",
    ENTERS_TAPPED_IF_NOT_YOUR_TURN,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "enters-tapped-if-not-your-turn" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

/**
 * CR 723.3a — "<self> enters prepared": "some spells and abilities … state
 * that a permanent enters prepared". Self only — a subject naming other
 * permanents is a different clause, refused.
 */
const entersPrepared: Rule<StaticClauseIR> = pattern(
    "enters prepared",
    /^(.+) enters prepared$/,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "enters-prepared" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

/**
 * CR 113.6g — the ability functions on the stack, so it is a static ability of
 * the SPELL and this one frame reads it whatever the card's type line says: the
 * spell slot's effect clause never reads the line, so the router sees one hit.
 * Exact spelling: a conditional "can't be countered if …" is another form with
 * a resolution-time question this flag cannot answer, and stays refused.
 */
const THIS_SPELL_CANT_BE_COUNTERED = "This spell can't be countered";

const cantBeCounteredRule: Rule<StaticClauseIR> = rule(
    "this spell can't be countered",
    (span): RuleResult<StaticClauseIR> =>
        span === THIS_SPELL_CANT_BE_COUNTERED
            ? ok({ kind: "cant-be-countered" as const })
            : fail(`not "${THIS_SPELL_CANT_BE_COUNTERED}"`, span)
);

/**
 * CR 103.6a — "If a card allows a player to begin the game with that card on
 * the battlefield, the player taking this action puts that card onto the
 * battlefield." The Leyline template, exact: the action is taken from the
 * opening hand in the CR 103.6 window, so it lowers to the card's
 * `openingHandAction` declaration. A neighbour carrying its own gate or rider
 * (Gemstone Caverns' "and you're not the starting player … with a luck
 * counter on it") is another form and stays refused.
 */
const BEGIN_ON_BATTLEFIELD =
    "If this card is in your opening hand, you may begin the game with it on the battlefield";

const beginOnBattlefieldRule: Rule<StaticClauseIR> = rule(
    "begin the game on the battlefield",
    (span): RuleResult<StaticClauseIR> =>
        span === BEGIN_ON_BATTLEFIELD
            ? ok({ kind: "begin-on-battlefield" as const })
            : fail(`not "${BEGIN_ON_BATTLEFIELD}"`, span)
);

/**
 * CR 903.3a — "Some cards have an ability that states the card can be your
 * commander. This ability modifies the rules for deck construction, and it
 * functions before the game begins." Exact, on the card's own name: it lowers
 * to the card's `deckConstructionAbility` declaration. A rider naming a
 * second commander or widening the deck ("If it is, your deck can contain
 * …", "If she is, a Huatli card can also be your commander") is another
 * ability and stays refused.
 */
const CAN_BE_YOUR_COMMANDER = `${SELF_MARKER} can be your commander`;

const canBeYourCommanderRule: Rule<StaticClauseIR> = rule(
    "can be your commander",
    (span): RuleResult<StaticClauseIR> =>
        span === CAN_BE_YOUR_COMMANDER
            ? ok({ kind: "can-be-your-commander" as const })
            : fail(`not "${CAN_BE_YOUR_COMMANDER}"`, span)
);

/**
 * CR 113.6n — "An ability that modifies the rules for deck construction
 * functions before the game begins." The one it modifies here is the four-card
 * limit of CR 100.2a. Exact, on the card's own name; a capped neighbour ("A
 * deck can have up to seven cards named …") is another form and stays refused.
 */
const ANY_NUMBER_OF_COPIES = `A deck can have any number of cards named ${SELF_MARKER}`;

const anyNumberOfCopiesRule: Rule<StaticClauseIR> = rule(
    "a deck can have any number of copies",
    (span): RuleResult<StaticClauseIR> =>
        span === ANY_NUMBER_OF_COPIES
            ? ok({ kind: "any-number-of-copies" as const })
            : fail(`not "${ANY_NUMBER_OF_COPIES}"`, span)
);

/** "on it", or its gendered object spelling on a named character (issue #7627). */
const ENTERS_WITH =
    /^(.+) enters with (\S+) (\S+) counters? on (?:it|him|her)$/;

/**
 * "<self> enters with N <kind> counters on it" — the unconditional entry
 * replacement (CR 614.1c / 122.1), the plain sibling of `entersTappedWithCounters`
 * above. Anchored on "on it" with nothing after: the kicked forms below carry
 * their own gate ("If … was kicked, it enters with …", "… for each time it was
 * kicked") and are read by their own rules, so a tail here is another form and
 * refuses, never reads as this one.
 */
const entersWithCounters: Rule<StaticClauseIR> = pattern(
    "enters with counters",
    ENTERS_WITH,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        // CR 107.3m — "enters with X … counters": the replacement reads the
        // X chosen for the spell that became this permanent. Only a bare
        // "X" — a "where X is …" tail is another form and fails the anchor.
        if (match[2] === "X")
            return ok({
                kind: "enters-with-counters" as const,
                counters: { type: match[3]!, count: "X" as const },
            });
        const count = readNumberWord(match[2]!);
        if (count === null)
            return fail(`"${match[2]}" is not a number word`, match[2]!);
        // CR 122.1 — "no counters" is not a printed count, and a rider that
        // places nothing would be a silent no-op.
        if (count < 1)
            return fail(`"${match[2]}" places no counters`, match[2]!);
        return ok({
            kind: "enters-with-counters" as const,
            counters: { type: match[3]!, count },
        });
    }
);

const ENTERS_WITH_COUNTED =
    /^(.+) enters with an? (\S+) counter on (?:it|him|her) (for each .+)$/;

/**
 * CR 614.1c + CR 614.12 — "This creature enters with a +1/+1 counter on it for
 * each creature card in your graveyard": one counter per member of the static
 * counted set ({@link readForEachTerm}), counted once as the permanent enters.
 * Only "a" counter per member: "two counters for each" is another form, and
 * so is a set the shared reader refuses.
 */
const entersWithCountedRule: Rule<StaticClauseIR> = rule(
    "enters with counters per counted set",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(ENTERS_WITH_COUNTED);
        if (match === null)
            return fail(
                'not "<self> enters with a <kind> counter on it for each <set>"',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const count = readForEachTerm(match[3]!, ctx);
        if (!count.ok) return count;
        return ok({
            kind: "enters-with-counters" as const,
            counters: {
                type: match[2]!,
                count: { countedSet: count.value },
            },
        });
    }
);

const ENTERS_WITH_IF_OPPONENT_LOST_LIFE =
    /^(.+) enters with (\S+) (\S+) counters? on it if an opponent lost life this turn$/;

/**
 * "<self> enters with N <kind> counters on it if an opponent lost life this
 * turn" — the same CR 614.1c entry replacement, its count gated on the
 * per-turn life-loss tally (CR 119.3) read as the permanent enters. Printed
 * counts only: an "X" here would name no announced value worth gating.
 */
const entersWithCountersIfOpponentLostLife: Rule<StaticClauseIR> = pattern(
    "enters with counters if an opponent lost life",
    ENTERS_WITH_IF_OPPONENT_LOST_LIFE,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const count = readNumberWord(match[2]!);
        if (count === null || count < 1)
            return fail(`"${match[2]}" is not a printed count`, match[2]!);
        return ok({
            kind: "enters-with-counters" as const,
            counters: { type: match[3]!, count },
            ifOpponentLostLifeThisTurn: true as const,
        });
    }
);

const ENTERS_WITH_IF_CAST =
    /^(.+) enters with (\S+) (\S+) counters? on (?:it|him|her) if (.+ cast.*)$/;

/**
 * "<self> enters with N <kind> counters on it if you cast it from your hand" —
 * the same CR 614.1c entry replacement, its count gated on the spell this
 * permanent was (CR 400.7d), the clause read by the shared
 * `castProvenanceRule`. Printed counts only.
 */
const entersWithCountersIfCast: Rule<StaticClauseIR> = rule(
    "enters with counters if cast",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(ENTERS_WITH_IF_CAST);
        if (match === null) return fail("not a cast-gated entry rider", span);
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const count = readNumberWord(match[2]!);
        if (count === null || count < 1)
            return fail(`"${match[2]}" is not a printed count`, match[2]!);
        const test = castProvenanceRule.run(match[4]!, ctx);
        if (!test.ok) return test;
        return ok({
            kind: "enters-with-counters" as const,
            counters: { type: match[3]!, count },
            ifCast: test.value,
        });
    }
);

// ── Frame: as-enters creature-type choice (CR 614.1c / 614.12a) ────────────

const AS_ENTERS_CHOOSE_CREATURE_TYPE =
    /^As (.+) enters, choose a creature type$/;

/**
 * "As <self> enters, choose a creature type" — CR 614.12a's replacement, made
 * as the permanent enters. Anchored on the WHOLE sentence: a tail ("other than
 * Wall", "that isn't …") or a different choice ("a color") is another form and
 * refuses here, never reads as the plain one.
 */
const asEntersChooseCreatureType: Rule<StaticClauseIR> = pattern(
    "as enters choose a creature type",
    AS_ENTERS_CHOOSE_CREATURE_TYPE,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "as-enters-choose-creature-type" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: as-enters card-name choice (CR 614.12a / 201.4) ─────────────────

const AS_ENTERS_CHOOSE_CARD_NAME =
    /^As (.+) enters, choose a (nonland )?card name$/;

/**
 * "As <self> enters, choose a [nonland ]card name" — anchored on the WHOLE
 * sentence: "nonland" is the one characteristic read (CR 201.4a restricts
 * the legal names to it); any other characteristic ("a land card name"), an
 * "other than …" tail or a lead-in ("look at an opponent's hand, then …") is
 * another form and refuses here. Without it every card name is legal (CR
 * 201.4).
 */
const asEntersChooseCardName: Rule<StaticClauseIR> = pattern(
    "as enters choose a card name",
    AS_ENTERS_CHOOSE_CARD_NAME,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "as-enters-choose-card-name" as const,
                  names: match[2] ? ("nonland" as const) : ("any" as const),
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: as-enters opponent choice (CR 614.1c / 614.12a) ─────────────────

const AS_ENTERS_CHOOSE_OPPONENT = /^As (.+) enters, choose an opponent$/;

/**
 * "As <self> enters, choose an opponent" — anchored on the WHOLE sentence: a
 * different chooser or object ("a player", "a card name … and an opponent")
 * is another form and refuses here.
 */
const asEntersChooseOpponent: Rule<StaticClauseIR> = pattern(
    "as enters choose an opponent",
    AS_ENTERS_CHOOSE_OPPONENT,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "as-enters-choose-opponent" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: as-enters colour choice (CR 614.12a / 105.1) ────────────────────

const AS_ENTERS_CHOOSE_COLOR = /^As (.+) enters, choose a color$/;

/**
 * "As <self> enters, choose a color" — anchored on the WHOLE sentence: "a color
 * other than black", "a color and an opponent" and "a color word" are other
 * choices and refuse here. `lower.ts` refuses a card that chooses and never
 * reads the choice.
 */
const asEntersChooseColor: Rule<StaticClauseIR> = pattern(
    "as enters choose a color",
    AS_ENTERS_CHOOSE_COLOR,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "as-enters-choose-color" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const AS_ENTERS_CHOOSE_COLOR_AND_OPPONENT =
    /^As (.+) enters, choose a color and an opponent$/;

/**
 * "As <self> enters, choose a color and an opponent" — both choices of the one
 * entry (CR 614.12a), anchored on the WHOLE sentence: "an opponent and a
 * color" and "a color and a player" are other forms and refuse here.
 */
const asEntersChooseColorAndOpponent: Rule<StaticClauseIR> = pattern(
    "as enters choose a color and an opponent",
    AS_ENTERS_CHOOSE_COLOR_AND_OPPONENT,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "as-enters-choose-color-and-opponent" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const ENTERS_TAPPED_CHOOSE_COLOR =
    /^(.+) enters tapped\. As it enters, choose a color$/;

/**
 * "This land enters tapped. As it enters, choose a color" (Uncharted Haven):
 * the entry rider and the colour choice printed as one line. Both modify how
 * the permanent enters (CR 614.1c, 614.12a), so the line is the two frames
 * above at once; "it" is the first sentence's subject. "a color other than
 * <colour>" is another choice and refuses, as on its own line.
 */
const entersTappedChooseColor: Rule<StaticClauseIR> = pattern(
    "enters tapped and choose a color",
    ENTERS_TAPPED_CHOOSE_COLOR,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "enters-tapped-choose-color" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: the chosen-name cast lock (CR 601.3a) ───────────────────────────

const chosenNameSpellsCantBeCast: Rule<StaticClauseIR> = pattern(
    "chosen name spells cant be cast",
    /^Spells with the chosen name can't be cast$/,
    (): RuleResult<StaticClauseIR> =>
        ok({ kind: "chosen-name-spells-cant-be-cast" as const })
);

// ── Frame: the chosen-name activation lock (CR 602.5 / 605.1a) ─────────────

/**
 * CR 602.5 / 113.7 — "Activated abilities of sources with the chosen name
 * can't be activated[ unless they're mana abilities]" (Phyrexian Revoker,
 * Pithing Needle). Anchored on the whole sentence: the one tail read is the
 * CR 605.1a mana-ability exemption; any other qualifier refuses.
 */
const chosenNameActivationLock: Rule<StaticClauseIR> = pattern(
    "chosen name activation lock",
    /^Activated abilities of sources with the chosen name can't be activated( unless they're mana abilities)?$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "chosen-name-activation-lock" as const,
            exemptManaAbilities: match[1] !== undefined,
        })
);

// ── Frame: kicked entry riders (CR 614.1c / 702.33e) ───────────────────────

const KICKED_ENTERS_WITH =
    /^If (.+?) was kicked(?: with its (\{[^ ]+\}) kicker)?, it enters with (\S+) (\S+) counters? on it(?: and with (.+))?$/;
const ENTERS_WITH_EACH_KICK =
    /^(.+) enters with (\S+) (\S+) counters? on it for each time it was kicked$/;
const QUOTED_TAIL = /^"([^"]+)"$/;

/**
 * "If this creature was kicked[ with its {A} kicker], it enters with N <kind>
 * counters on it[ and with <keyword list> | and with \"<ability>\"]."
 *
 * Every optional part is READ, never skipped: a captured "with its {A}
 * kicker" becomes the kicker the rider is linked to (CR 702.33f), and a
 * captured "and with …" tail must parse WHOLE as a keyword list or ONE quoted
 * ability, or the card fails — so no printed extension can compile to its
 * counters alone (the prefix-match defect ADR 0105 exists to refuse). Still
 * refused:
 *
 *  - "… for each nonbasic land your opponents control" — a different count;
 *  - a quoted ability the activated / mana slots do not read — "Whenever this
 *    creature deals damage, you gain that much life." (a triggered grant) and
 *    "This creature can attack as though it didn't have defender." (a static
 *    one, Prison Barricade) have no self-grant reader yet.
 *
 * The CARD-level half — which kicker "kicked" and "with its {A} kicker" name,
 * and that the tally is 0 or 1 — is checked in lowering, which sees the kicker
 * line this sentence is linked to (CR 702.33e).
 */
const kickedEntersWithRule: Rule<StaticClauseIR> = rule(
    "kicked enters with counters",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(KICKED_ENTERS_WITH);
        if (match === null)
            return fail("not a kicked entry rider this grammar knows", span);
        const base = kickedCounters(match[1]!, match[3]!, match[4]!, "kicked");
        if (!base.ok) return base;
        let kickedWith: ManaCost | undefined;
        if (match[2] !== undefined) {
            const mana = readManaCost(match[2]);
            if (!mana.ok) return fail(mana.reason, mana.fragment);
            kickedWith = mana.cost;
        }
        let grants: readonly SelfGrantIR[] | undefined;
        if (match[5] !== undefined) {
            const tail = readSelfGrants(match[5], ctx as ParseContext);
            if (!tail.ok) return tail;
            grants = tail.value;
        }
        return ok({
            ...(base.value as Extract<
                StaticClauseIR,
                { kind: "kicked-enters-with" }
            >),
            ...(kickedWith !== undefined ? { kickedWith } : {}),
            ...(grants !== undefined ? { grants } : {}),
        });
    }
);

/**
 * The "and with …" tail of a kicked entry rider (CR 614.1c): a keyword list,
 * or ONE ability in quotation marks, read by the same readers the enchanted
 * host frame uses — the ability the permanent enters with is exactly what it
 * would be if printed on it (CR 113.1a).
 */
function readSelfGrants(
    span: string,
    ctx: ParseContext
): RuleResult<readonly SelfGrantIR[]> {
    const quoted = span.match(QUOTED_TAIL);
    if (quoted !== null) {
        const ability = readQuotedAbilityIn(quoted[1]!, ctx);
        if (!ability.ok) return ability;
        return ok([
            {
                kind:
                    ability.value.kind === "triggered"
                        ? ("triggered-grant" as const)
                        : ("activated-grant" as const),
                text: quoted[1]!,
                ability: ability.value,
            },
        ]);
    }
    const keywords = readGrantedKeywords(span);
    if (!keywords.ok) return keywords;
    return ok(
        keywords.value.map((keyword) => ({
            kind: "keyword-grant" as const,
            keyword,
        }))
    );
}

const KICKED_ENTERS_WITH_DISCARDED_MV =
    /^If (.+?) was kicked, it enters with (.+?) and with X (\S+) counters on it, where X is the discarded card's mana value$/;

/**
 * "If this creature was kicked, it enters with <keyword list> and with X
 * <kind> counters on it, where X is the discarded card's mana value." — the
 * grants printed FIRST, and a count read off the card the kicker's discard
 * leg gave up (CR 702.33a / 701.9a; its mana value as it last existed in
 * hand, CR 608.2h). That the card's one kicker discards exactly one card — so
 * "the discarded card" has a referent — is checked in lowering, which sees
 * the kicker line.
 */
const kickedEntersWithDiscardedMvRule: Rule<StaticClauseIR> = rule(
    "kicked enters with discarded card's mana value in counters",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(KICKED_ENTERS_WITH_DISCARDED_MV);
        if (match === null)
            return fail(
                "not a kicked entry rider counting the discarded card",
                span
            );
        const subject = match[1]!;
        if (!isSelfPhrase(uncapitalise(subject)))
            return fail(
                `"${subject}" is not this permanent (CR 109.2)`,
                subject
            );
        const grants = readSelfGrants(match[2]!, ctx as ParseContext);
        if (!grants.ok) return grants;
        return ok({
            kind: "kicked-enters-with" as const,
            counters: { type: match[3]!, count: "discarded-card-mv" as const },
            per: "kicked" as const,
            grants: grants.value,
        });
    }
);

/** "This creature enters with a +1/+1 counter on it for each time it was
 *  kicked." (CR 702.33c/d — Multikicker's usual reader). */
const entersWithEachKickRule: Rule<StaticClauseIR> = pattern(
    "enters with counters for each kick",
    ENTERS_WITH_EACH_KICK,
    (match): RuleResult<StaticClauseIR> =>
        kickedCounters(match[1]!, match[2]!, match[3]!, "each-kick")
);

function kickedCounters(
    subject: string,
    countWord: string,
    type: string,
    per: "kicked" | "each-kick"
): RuleResult<StaticClauseIR> {
    if (!isSelfPhrase(uncapitalise(subject)))
        return fail(`"${subject}" is not this permanent (CR 109.2)`, subject);
    const count = readNumberWord(countWord);
    if (count === null)
        return fail(`"${countWord}" is not a number word`, countWord);
    return ok({
        kind: "kicked-enters-with" as const,
        counters: { type, count },
        per,
    });
}

// ── Frame: the untap-step marker (CR 502.3) ────────────────────────────────

const DOES_NOT_UNTAP = /^(.+) doesn't untap during your untap step$/;

/**
 * "<self> doesn't untap during your untap step" (Basalt Monolith, Mana Vault).
 *
 * "during ITS CONTROLLER's untap step" is a DIFFERENT sentence — it is what an
 * Aura says about its host — and the regex will not match it, which is the
 * intended outcome: the two differ by whose untap step is meant, and the
 * `does-not-untap` marker means the source's own.
 */
const doesNotUntapRule: Rule<StaticClauseIR> = pattern(
    "does not untap",
    DOES_NOT_UNTAP,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "does-not-untap" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: the minimum-blockers evasion restriction (CR 509.1b) ────────────

const SELF_MINIMUM_BLOCKERS =
    /^(.+) can't be blocked except by ([a-z]+) or more creatures$/;

/**
 * "<self> can't be blocked except by N or more creatures" (Phyrexian Colossus,
 * Rampaging Ceratops, Troll of Khazad-dûm) — CR 509.1b: an evasion ability is
 * a restriction on blocking, checked against the whole block declaration.
 * N is a spelled number word of at least two (one blocker is no restriction).
 * Anything after "creatures" — "… with flying", "… and/or …" — fails the
 * anchored pattern and stays refused, as does a subject other than the source
 * itself ("Each creature you control with menace …" grants to others).
 */
const selfMinimumBlockersRule: Rule<StaticClauseIR> = pattern(
    "self minimum blockers",
    SELF_MINIMUM_BLOCKERS,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const count = readNumberWord(match[2]!);
        if (count === null || count < 2)
            return fail(
                `"${match[2]}" is not a blocker count of two or more`,
                match[2]!
            );
        return ok({ kind: "minimum-blockers" as const, count });
    }
);

const SELF_CANT_BLOCK = /^(.+) can't block$/;

const SELF_CANT_BLOCK_UNLESS_MORE =
    /^(.+) can't block unless you control more creatures than attacking player$/;

/**
 * "<self> can't block unless you control more creatures than attacking player"
 * (Goblin Goon, Mogg Toady) — CR 509.1b. The one conditional tail read; any
 * other "unless …" stays refused.
 */
const selfCantBlockUnlessMoreCreaturesRule: Rule<StaticClauseIR> = pattern(
    "self can't block unless more creatures",
    SELF_CANT_BLOCK_UNLESS_MORE,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "self-block-restriction" as const,
                  sentence: `${match[1]!} can't block unless you control more creatures than attacking player.`,
                  unlessControlMoreCreatures: true as const,
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

/**
 * "<self> can't block" (Craven Giant, Kavu Aggressor) — CR 509.1b. Only the
 * bare sentence: "can't attack or block", "can't block <set>" and a tail
 * ("… unless …") do not match, so they stay refused.
 */
const selfCantBlockRule: Rule<StaticClauseIR> = pattern(
    "self can't block",
    SELF_CANT_BLOCK,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "self-block-restriction" as const,
                  sentence: `${match[1]!} can't block.`,
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const SELF_BLOCKS_ONLY_FLYERS = /^(.+) can block only creatures with flying$/;

/**
 * "<self> can block only creatures with flying" (Brazen Borrower, Cloud
 * Sprite, Welkin Tern) — CR 509.1b: a blocker-side restriction the attacker
 * must satisfy. Only the flying counterpart is read: the filter vocabulary is
 * closed (`CombatCounterpartFilter`), so "can block only creatures with power
 * N or greater" or any other tail fails to match and stays refused rather
 * than being approximated.
 */
const selfBlocksOnlyFlyersRule: Rule<StaticClauseIR> = pattern(
    "self can block only creatures with flying",
    SELF_BLOCKS_ONLY_FLYERS,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "self-block-restriction" as const,
                  sentence: `${match[1]!} can block only creatures with flying.`,
                  onlyAgainst: { keyword: "flying" as const },
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const SELF_CANT_ATTACK_UNLESS_MORE_CREATURES =
    /^(.+) can't attack unless you control more creatures than defending player$/;

/**
 * "<self> can't attack unless you control more creatures than defending
 * player" (Goblin Goon, Mogg Toady) — CR 508.1c. Only this one condition: the
 * unconditional "can't attack" and every other "unless" tail do not match.
 */
const selfCantAttackUnlessMoreCreaturesRule: Rule<StaticClauseIR> = pattern(
    "self can't attack unless more creatures",
    SELF_CANT_ATTACK_UNLESS_MORE_CREATURES,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "self-attack-restriction" as const,
                  unless: "more-creatures-than-defender" as const,
                  sentence: `${match[1]!} can't attack unless you control more creatures than defending player.`,
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

const SELF_CANT_ATTACK_UNLESS_DEFENDER_CONTROLS =
    /^(.+) can't attack unless defending player controls an? ([A-Z][a-z]+)$/;

/**
 * "<self> can't attack unless defending player controls an Island" (Sea
 * Monster, Vodalian Serpent) — CR 508.1c. The argument is one basic land type
 * (CR 205.3i); any other noun ("a blue permanent", "a snow land", "a creature
 * with flying") is a condition the descriptor does not state and stays refused.
 */
const selfCantAttackUnlessDefenderControlsRule: Rule<StaticClauseIR> = pattern(
    "self can't attack unless defending player controls a land type",
    SELF_CANT_ATTACK_UNLESS_DEFENDER_CONTROLS,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        if (!BASIC_LAND_SUBTYPE_ORDER.includes(match[2]!))
            return fail(
                `"${match[2]}" is not a basic land type (CR 205.3i)`,
                match[2]!
            );
        return ok({
            kind: "self-attack-restriction" as const,
            unless: { defenderControlsSubtype: match[2]! },
            sentence: `${match[0]}.`,
        });
    }
);

// ── Frame: the printed attack requirement (CR 508.1d) ──────────────────────

/**
 * "<self> attacks each combat if able" (Urborg Drake, Juggernaut) — CR 508.1d.
 * Only the bare sentence on the source itself: a rider ("… unless you control
 * another Ally", "… and can't attack its owner"), a granted form ("Enchanted
 * creature …") and a named player to attack do not match and stay refused.
 */
const selfAttackRequirementRule: Rule<StaticClauseIR> = pattern(
    "self attacks each combat if able",
    /^(.+) attacks each combat if able$/,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "self-attack-requirement" as const,
                  sentence: `${match[0]}.`,
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: the evasion restriction over a blocker group (CR 509.1b) ────────

/**
 * The blocker group of an evasion restriction, read by the shared object
 * descriptor (`descriptorRule`) and narrowed to the closed
 * `CombatCounterpartFilter` vocabulary: a plural creature noun with exactly
 * one narrowing — one colour (CR 105.1), flying (CR 702.9) or a power bound
 * (CR 208.1). Anything else the descriptor reads ("Walls", "artifact
 * creatures", "creatures with flying or reach", two narrowings at once) names
 * a group the combat validator cannot test, so it is refused, never
 * approximated.
 */
function readBlockerGroup(
    span: string,
    ctx: RuleContext
): RuleResult<CombatCounterpartFilter> {
    const read = descriptorRule.run(span, ctx);
    if (!read.ok) return read;
    const { plural, types, ...narrowing } = read.value;
    if (plural !== true || types?.length !== 1 || types[0] !== "Creature")
        return fail("a blocker group is a plural creature noun", span);
    const keys = Object.keys(narrowing);
    if (keys.length !== 1)
        return fail("a blocker group carries exactly one narrowing", span);
    if (narrowing.colors?.length === 1)
        return ok({ color: narrowing.colors[0]! });
    if (narrowing.requireAbility === "flying")
        return ok({ keyword: "flying" as const });
    if (narrowing.powerFilter !== undefined)
        return ok({ power: { ...narrowing.powerFilter } });
    return fail(`the combat validator cannot test "${keys[0]}"`, span);
}

/** CR 509.1b — "<self> can't be blocked [except] by <blocker group>". */
const SELF_EVASION_BY_GROUP = /^(.+) can't be blocked (except )?by (.+)$/;

/**
 * "<self> can't be blocked by blue creatures" (Lightning Mare), "… by
 * creatures with power 2 or less" (Steel Leaf Champion), "… by creatures with
 * flying", and "<self> can't be blocked except by creatures with flying"
 * (Silhana Ledgewalker) — CR 509.1b: the source's own evasion restriction,
 * naming the blockers that may NOT block it ("by") or the only ones that may
 * ("except by"). The group is the shared descriptor's read
 * (`readBlockerGroup`). A granted ("Enchanted creature …"), "this turn" or
 * conditioned form does not match: the subject must be the source itself.
 */
const selfEvasionByGroupRule: Rule<StaticClauseIR> = rule(
    "self can't be blocked by a blocker group",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(SELF_EVASION_BY_GROUP);
        if (match === null)
            return fail(
                'not "<self> can\'t be blocked [except] by <creatures>"',
                span
            );
        if (!isSelfPhrase(uncapitalise(match[1]!)))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const group = readBlockerGroup(match[3]!, ctx);
        if (!group.ok) return group;
        return ok({
            kind: "self-evasion-restriction" as const,
            sentence: `${match[0]}.`,
            ...(match[2] === undefined
                ? { neverAgainst: group.value }
                : { onlyBlockedBy: group.value }),
        });
    }
);

// ── Frame: the unconditional evasion restriction (CR 509.1b) ──────────────

/**
 * "<self> can't be blocked" (Phantom Warrior, Invisible Stalker) — CR 509.1b:
 * a restriction no blocker satisfies, the engine's `unblockable` keyword. Only
 * the bare sentence: "… except by …", "… by <set>", "… as long as …", "… this
 * turn" and a granted form ("Enchanted creature can't be blocked") do not
 * match and stay refused.
 */
const selfCantBeBlockedRule: Rule<StaticClauseIR> = pattern(
    "self can't be blocked",
    /^(.+) can't be blocked$/,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({ kind: "self-unblockable" as const })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frames: untap-step locks over a set (CR 502.3) ─────────────────────────

/**
 * The only `PermanentFilter` fields the untap locks read: the card types and
 * subtypes of the permanents they name. Anything else a subject can carry
 * ("you control", "tapped", a colour, an exclusion) changes WHOSE permanents
 * or WHICH ones the lock binds, and `untapStep` reads none of it — it binds
 * the active player's own permanents — so a subject carrying one is refused
 * rather than silently widened.
 */
const LOCK_SUBJECT_FIELDS: ReadonlySet<string> = new Set(["types", "subtypes"]);

function readLockSubject(span: string): RuleResult<PermanentFilter> {
    const filter = readSubject(span, "recomputed");
    if (!filter.ok) return filter;
    const extra = Object.keys(filter.value).find(
        (field) => !LOCK_SUBJECT_FIELDS.has(field)
    );
    if (extra !== undefined)
        return fail(`"${extra}" is not a field an untap lock reads`, span);
    return filter;
}

const SET_DOES_NOT_UNTAP =
    /^(.+) don't untap during their controllers' untap steps$/;

/**
 * "Islands don't untap during their controllers' untap steps" (Choke, Curse of
 * Marit Lage). CR 502.3: the active player untaps their permanents, and the
 * lock removes the named set from that. Each controller's own untap step is
 * what the engine already binds (`collectUntapRestrictions`), so "their
 * controllers'" needs no further reading.
 */
const setDoesNotUntapRule: Rule<StaticClauseIR> = pattern(
    "set does not untap",
    SET_DOES_NOT_UNTAP,
    (match): RuleResult<StaticClauseIR> => {
        const filter = readLockSubject(match[1]!);
        if (!filter.ok) return filter;
        return ok({
            kind: "untap-lock" as const,
            filter: filter.value,
            maxUntap: 0,
        });
    }
);

const LAND_UNTAP_CAP =
    /^As long as (.+) is untapped, players can't untap more than one land during their untap steps$/;

/**
 * "As long as this artifact is untapped, players can't untap more than one land
 * during their untap steps" (Winter Orb). CR 502.3 caps the lands each player
 * untaps at one; CR 611.3a gates it on the SOURCE being untapped. "land" is the
 * only noun printed in a pool this rule reads, so it is spelled out rather than
 * captured.
 */
const landUntapCapRule: Rule<StaticClauseIR> = pattern(
    "land untap cap",
    LAND_UNTAP_CAP,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(match[1]!)
            ? ok({
                  kind: "untap-lock" as const,
                  filter: { types: ["Land"] },
                  maxUntap: 1,
                  whileSourceUntapped: true as const,
              })
            : fail(`"${match[1]}" is not this permanent`, match[1]!)
);

const NON_MANA_LAND_LOCK =
    /^Each land with an activated ability that isn't a mana ability doesn't untap during its controller's untap step$/;

/**
 * Tsabo's Web's one printed sentence, read WHOLE. CR 605.1a defines a mana
 * ability; the engine's `useStack` is its test (`hasNonManaActivatedAbility`),
 * which is why the clause is a named flag and not a general "with an ability"
 * qualifier — no other card prints the qualifier, so a wildcard would accept a
 * shape nobody has printed.
 */
const nonManaAbilityLandLockRule: Rule<StaticClauseIR> = pattern(
    "non-mana-ability land lock",
    NON_MANA_LAND_LOCK,
    (): RuleResult<StaticClauseIR> =>
        ok({
            kind: "untap-lock" as const,
            filter: { types: ["Land"] },
            maxUntap: 0,
            nonManaActivatedAbility: true as const,
        })
);

const COUNTER_MARKED_LOCK =
    /^Each permanent with an? ([a-z]+) counter on it doesn't untap during its controller's untap step$/;

/**
 * "Each permanent with an hourglass counter on it doesn't untap during its
 * controller's untap step" (Temporal Distortion). CR 502.3: the lock removes
 * from each active player's untap the permanents carrying a counter of the
 * named kind (CR 122.1), whoever controls them — read off the permanent's
 * live counters as the untap step runs, so it follows the marks. A kindless
 * "with a counter on it" is another form.
 */
const counterMarkedLockRule: Rule<StaticClauseIR> = pattern(
    "counter-marked untap lock",
    COUNTER_MARKED_LOCK,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "untap-lock" as const,
            filter: { hasCounter: { type: match[1]! } },
            maxUntap: 0,
        })
);

const SKIP_UNTAP_STEPS = /^Players skip their untap steps$/;

/**
 * "Players skip their untap steps" (Stasis). CR 614.10 makes a skipped step a
 * replacement; the engine models it as the untap lock over every permanent
 * (the hand-written Stasis's encoding), so the untap step still runs and
 * simply untaps nothing. "Skip your untap step" (singular, the controller's own)
 * is a different sentence and stays refused by the anchored regex.
 */
const skipUntapStepsRule: Rule<StaticClauseIR> = pattern(
    "skip untap steps",
    SKIP_UNTAP_STEPS,
    (): RuleResult<StaticClauseIR> => ok({ kind: "skip-untap-steps" as const })
);

const SET_ENTER_TAPPED = /^(.+) enter tapped$/;

/**
 * The fields one member of an enters-tapped group may carry: its card types,
 * subtypes and supertypes, kept or excluded ("nonbasic lands", "snow lands",
 * "non-Phyrexian creatures"). The scan reads each of them off the entering
 * permanent itself (`filterMatches` in `entersTappedByReplacement`); a field
 * about the permanent's place on the battlefield ("tapped", "attacking") has
 * no answer before it enters, so it is refused.
 */
const ENTERS_TAPPED_MEMBER_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
    "excludeSubtypes",
    "supertypes",
    "excludeSupertypes",
]);

const LIST_OF_THREE = /^(.+), (.+), and (.+)$/;

/**
 * The group an enters-tapped replacement names: one plural descriptor or a
 * printed list of them ("Artifacts and lands", "Artifacts, creatures, and
 * lands", "Creatures and nonbasic lands"), then an optional "your opponents
 * control" that binds the WHOLE list (CR 109.5: the entering permanent's
 * controller, an opponent of the source's). A list of bare card types is the
 * union of its types (CR 205.2a); a list in which any member carries a
 * qualifier is the disjunction of its members (`any`), so "nonbasic" stays on
 * the lands it was printed beside.
 */
function readEntersTappedGroup(span: string): RuleResult<PermanentFilter> {
    const opponents = span.endsWith(YOUR_OPPONENTS_CONTROL);
    const list = opponents
        ? span.slice(0, -YOUR_OPPONENTS_CONTROL.length)
        : span;
    const three = list.match(LIST_OF_THREE);
    const at = list.indexOf(" and ");
    const sides =
        three !== null
            ? [three[1]!, three[2]!, three[3]!]
            : at === -1
              ? [list]
              : [list.slice(0, at), list.slice(at + " and ".length)];
    const members: PermanentFilter[] = [];
    for (const side of sides) {
        const member = readSubject(capitalise(side), "recomputed");
        if (!member.ok) return member;
        const extra = Object.keys(member.value).find(
            (field) => !ENTERS_TAPPED_MEMBER_FIELDS.has(field)
        );
        if (extra !== undefined)
            return fail(
                `"${extra}" is not a field an enters-tapped group reads`,
                side
            );
        // No printed list names a subtype beside a card type ("Artifacts
        // and Goblins"): such a member is a shape no fixture pins.
        if (sides.length > 1 && member.value.subtypes !== undefined)
            return fail("a subtype in an enters-tapped list", side);
        members.push(member.value);
    }
    const bare = members.every(
        (m) => Object.keys(m).length === 1 && m.types !== undefined
    );
    const group: PermanentFilter =
        members.length === 1
            ? members[0]!
            : bare
              ? {
                    types: members.flatMap(
                        (m) => [m.types ?? []].flat() as CardType[]
                    ),
                }
              : { any: members };
    return ok(
        opponents ? { ...group, controllerRelation: "opponents" } : group
    );
}

/**
 * "Artifacts and lands enter tapped" (Root Maze), "Nonbasic lands enter
 * tapped" (Zhao, the Moon Slayer), "Artifacts, creatures, and lands your
 * opponents control enter tapped" (Kismet). CR 614.1d: a replacement effect
 * on the matching permanents as they enter. The plural verb is what tells it
 * from the self rider "<self> enters tapped" (`entersTappedPlain`); the group
 * is {@link readEntersTappedGroup}'s.
 */
const setEntersTappedRule: Rule<StaticClauseIR> = pattern(
    "set enters tapped",
    SET_ENTER_TAPPED,
    (match): RuleResult<StaticClauseIR> => {
        const filter = readEntersTappedGroup(match[1]!);
        if (!filter.ok) return filter;
        return ok({
            kind: "enters-tapped-lock" as const,
            filter: filter.value,
        });
    }
);

const LANDS_ENTER_UNTAPPED = /^Lands you control enter untapped$/;

/**
 * "Lands you control enter untapped" (Spelunking, Horizon Explorer), read
 * WHOLE. CR 614.1d: a replacement effect on the matching permanents as they
 * enter; CR 616.1 lets their controller apply it after any tapped-entry
 * replacement, so the engine's `enters-untapped-replacement` answers untapped.
 * Every card printing the frame names lands, so the subject is not a wildcard:
 * "Creatures you control enter untapped" would be a shape nobody has printed
 * (the axis of variation shows up with card #2 — ADR 0137).
 */
const landsEnterUntappedRule: Rule<StaticClauseIR> = pattern(
    "lands enter untapped",
    LANDS_ENTER_UNTAPPED,
    (): RuleResult<StaticClauseIR> =>
        ok({
            kind: "enters-untapped-replacement" as const,
            filter: { types: ["Land"], controllerRelation: "you" as const },
        })
);

// ── Frame: additional counters on other permanents (CR 614.1c) ────────────

const PER_OPPONENT_WHO_LOST_LIFE =
    "( for each opponent who lost life this turn)?";
const SET_ENTERS_WITH_ADDITIONAL = new RegExp(
    `^(.+) enter with (\\S+) additional (\\S+) counters? on them${PER_OPPONENT_WHO_LOST_LIFE}$`
);
const EACH_ENTERS_WITH_ADDITIONAL = new RegExp(
    `^Each (other )?(.+) enters with (\\S+) additional (\\S+) counters? on it${PER_OPPONENT_WHO_LOST_LIFE}$`
);

/** The permanents of an "Each [other] <singular descriptor>" subject. */
function readEachSubject(
    descriptor: string,
    other: boolean,
    evaluation: StaticFilterEvaluation
): RuleResult<PermanentFilter> {
    const read = descriptorRule.run(descriptor, undefined);
    if (!read.ok) return read;
    if (read.value.plural === true)
        return fail('"each" names one permanent at a time', descriptor);
    const filter = staticFilterFromDescriptor(read.value, evaluation);
    if (!filter.ok || !other) return filter;
    return ok({ ...filter.value, excludeSource: true });
}

/**
 * "Other creatures you control enter with an additional +1/+1 counter on
 * them[ for each opponent who lost life this turn]" and "Each [other]
 * <permanent> you control enters with an additional <kind> counter on it" —
 * a replacement effect on how OTHER permanents enter (CR 614.1c, CR 614.12).
 * The subject names its controller's own permanents; a set of everybody's, an
 * opponent's, a count of anything else, "X additional" and any rider fail
 * whole.
 */
const additionalEntryCountersRule: Rule<StaticClauseIR> = rule(
    "additional entry counters",
    (span): RuleResult<StaticClauseIR> => {
        const set = span.match(SET_ENTERS_WITH_ADDITIONAL);
        const each =
            set === null ? span.match(EACH_ENTERS_WITH_ADDITIONAL) : null;
        if (set === null && each === null)
            return fail(
                'not "<permanents> enter with an additional <kind> counter on them"',
                span
            );
        const filter =
            set !== null
                ? readOtherSubject(set[1]!, "recomputed")
                : readEachSubject(
                      each![2]!,
                      each![1] !== undefined,
                      "recomputed"
                  );
        if (!filter.ok) return filter;
        if (filter.value.controllerRelation !== "you")
            return fail("the permanents of no named controller", span);
        const [word, counterType, perOpponent] = (
            set !== null ? set.slice(2) : each!.slice(3)
        ) as [string, string, string | undefined];
        const count = readNumberWord(word);
        if (count === null || count < 1)
            return fail(`"${word}" is not a printed count`, word);
        return ok({
            kind: "additional-entry-counters" as const,
            filter: filter.value,
            counterType,
            count,
            ...(perOpponent !== undefined
                ? { perOpponentWhoLostLife: true as const }
                : {}),
        });
    }
);

// ── Frame: a forced target choice (CR 601.2c) ──────────────────────────────

/**
 * The Flagbearer cycle's one printed sentence (Standard Bearer, Coalition
 * Honor Guard, Coalition Flag). Read WHOLE, with the creature type spelled as
 * the cards spell it, and nothing else: no card prints the clause about any
 * other type, so a wildcard here would accept a shape nobody has printed
 * (the axis of variation shows up with card #2 — ADR 0137). Its neighbours
 * stay refused under their own gap keys — "While choosing targets as part of
 * casting a spell or activating an ability, your opponents must choose at
 * least one Flagbearer if able" (Enroll in the Coalition) is a different
 * sentence, and a rule that read both would be a rule that read a line it had
 * no fixture for.
 *
 * The sentence itself scopes the clause to a CAST or an ABILITY ACTIVATION
 * (CR 601.2c for a spell; CR 602.2b applies the same rules to an activated
 * ability), which is what the engine's `target-choice-requirement` static
 * reads (`gre/targetChoiceRequirements.ts`); nothing here restates that scope.
 */
const OPPONENT_TARGET_CHOICE =
    /^While an opponent is choosing targets as part of casting a spell they control or activating an ability they control, that player must choose at least one (Flagbearer) on the battlefield if able$/;

const targetChoiceRequirementRule: Rule<StaticClauseIR> = pattern(
    "target choice requirement",
    OPPONENT_TARGET_CHOICE,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "target-choice-requirement" as const,
            binds: "opponents" as const,
            subtype: match[1]!,
        })
);

// ── Frame: the skipped draw step (CR 614.10) ───────────────────────────────

/**
 * "Skip your draw step" (Necropotence, Yawgmoth's Bargain). CR 614.10: an
 * effect that causes a player to skip a step is a replacement effect, and this
 * one is unconditional — no "may", no "next", no other step.
 *
 * The engine's encoding (`drawStepReplacement`) suppresses the turn-based draw
 * (CR 504.1) and still runs the step, so a beginning-of-draw-step trigger
 * fires as it does for the hand-written Necropotence. That is the engine's
 * pre-existing reading of the flag, not this rule's: the flag is shared with
 * Fasting and Island Sanctuary, whose own DRAW trigger must run. The
 * whole-step skip is `docs/findings/4304-draw-step-flag-skips-draw-not-step.md`.
 * Every neighbour
 * ("Skip your untap step", "Skip your next draw step", "You may skip your draw
 * step", "Each player skips their draw step") differs from this sentence and
 * stays refused: the anchored regex reads exactly the printed one.
 *
 * `Skip` is capitalised because the clause IS the sentence — nothing precedes
 * it to have lower-cased it — and the slot has already consumed the full stop.
 */
const SKIP_DRAW_STEP = /^Skip your draw step$/;

const skipDrawStepRule: Rule<StaticClauseIR> = pattern(
    "skip draw step",
    SKIP_DRAW_STEP,
    (): RuleResult<StaticClauseIR> => ok({ kind: "skip-draw-step" as const })
);

// ── Frame: the optional draw skip (CR 614.1a / 614.10) ─────────────────────

/**
 * Two printed openings, one engine encoding:
 *
 *   "If you would draw a card during your draw step, instead you may skip that
 *    draw. If you do, <body>." (Island Sanctuary.) CR 614.1a: "instead" makes
 *    the skip a replacement effect of the turn-based draw (CR 504.1), and "you
 *    may" leaves it optional — declining draws the card.
 *   "If you would begin your draw step, you may skip that step instead. If you
 *    do, <body>." (Fasting.) CR 614.10: skipping a step is a replacement
 *    effect, and CR 614.10a says nothing scheduled for the skipped step
 *    happens.
 *
 * Both lower to the hand-written encoding: `drawStepReplacement` suppresses
 * the turn-based draw and the card's own DRAW-step trigger offers the choice
 * (see `lower.ts`), declining drawing the card. For the step opening that is
 * the engine's reading, not CR 614.10a's: the step still begins, so another
 * beginning-of-draw-step trigger fires and priority is given even when the
 * step is skipped — the divergence the shared flag already carries
 * (`docs/findings/4304-draw-step-flag-skips-draw-not-step.md`). The two
 * openings agree on everything a player can see without such a trigger: no
 * draw, and the "If you do" body.
 *
 * Each opening is anchored whole; its neighbours ("you may skip that draw
 * instead", "instead skip that step", "skip your next draw step") stay
 * refused. The body is the shared effect grammar: what "If you do" does is not
 * this frame's business.
 */
const OPTIONAL_DRAW_SKIP_OPENINGS: readonly {
    readonly skips: "draw" | "step";
    readonly opening: RegExp;
}[] = [
    {
        skips: "draw",
        opening:
            /^If you would draw a card during your draw step, instead you may skip that draw\. If you do, (.+)$/,
    },
    {
        skips: "step",
        opening:
            /^If you would begin your draw step, you may skip that step instead\. If you do, (.+)$/,
    },
];

const optionalDrawSkipRule: Rule<StaticClauseIR> = rule(
    "optional draw skip",
    (span, ctx): RuleResult<StaticClauseIR> => {
        for (const { skips, opening } of OPTIONAL_DRAW_SKIP_OPENINGS) {
            const match = span.match(opening);
            if (match === null) continue;
            const body = sentenceRule.run(capitalise(match[1]!), ctx);
            if (!body.ok) return body;
            const assembled = assembleSentences([body.value], {
                site: "optional draw skip",
                rejectRestrictions:
                    'an activation restriction (CR 602.5) has no meaning after "If you do"',
            });
            if (!assembled.ok) return fail(assembled.reason, span);
            return ok({
                kind: "optional-draw-skip" as const,
                skips,
                effects: assembled.effects,
            });
        }
        return fail("not the optional draw skip", span);
    }
);

// ── Frame: the self-shuffle replacement (CR 614.1a) ─────────────────────────

/**
 * "If <self> would be put into a graveyard from anywhere, reveal <self> and
 * shuffle it into its owner's library instead." (Blightsteel Colossus,
 * Darksteel Colossus, Progenitus, Legacy Weapon.) CR 614.1a: "instead" makes it
 * a replacement effect, so the card never reaches the graveyard — no
 * dies/discarded/milled event fires for it. The engine encoding is the one the
 * hand-written Blightsteel Colossus already carries
 * (`shuffleFromAnywhereReplacement`, issue #2106), including its one confessed
 * simplification: the CR 701.20a reveal is not modelled (tracked-by: #2557).
 *
 * Both self references must name THIS object (CR 201.5). Every neighbour stays
 * refused by the anchored regex: the "When <self> is put into a graveyard from
 * anywhere" TRIGGER (Emrakul, the Aeons Torn — CR 603, not a replacement), an
 * exile redirect, and a wording without "reveal". The same sentence on an
 * instant (Nexus of Fate) is a separate Grammar Gap under the spell slot.
 */
const SHUFFLE_FROM_ANYWHERE =
    /^If (.+) would be put into a graveyard from anywhere, reveal (.+) and shuffle it into its owner's library instead$/;

const shuffleFromAnywhereRule: Rule<StaticClauseIR> = pattern(
    "shuffle from anywhere",
    SHUFFLE_FROM_ANYWHERE,
    (match): RuleResult<StaticClauseIR> => {
        for (const phrase of [match[1]!, match[2]!])
            if (!isSelfPhrase(phrase))
                return fail(
                    `"${phrase}" is not this object (CR 201.5)`,
                    phrase
                );
        return ok({ kind: "shuffle-from-anywhere" as const });
    }
);

// ── Frame: the self damage-prevention shield with a counter cost (CR 615) ───

/**
 * "If damage would be dealt to <self>, prevent that damage. Remove a +1/+1
 * counter from <self>." (Phantom Centaur, Phantom Nishoba, Phantom Tiger, …)
 * CR 615.1a: the word "prevent" makes it a prevention effect; the second
 * sentence is its additional effect, one counter per damage EVENT. Both
 * subjects must name THIS object (CR 201.5). The anchored regex refuses every
 * neighbour: a damage SOURCE filter ("If a source would deal damage …"), a
 * partial prevention ("prevent 1 of that damage"), a per-point removal (Rock
 * Hydra's "for each 1 damage"), a different counter kind, and a count other
 * than one.
 */
const DAMAGE_PREVENTION_COUNTER_REMOVAL =
    /^If damage would be dealt to (.+), prevent that damage\. Remove a \+1\/\+1 counter from (.+)$/;

const damagePreventionCounterRemovalRule: Rule<StaticClauseIR> = pattern(
    "damage prevention counter removal",
    DAMAGE_PREVENTION_COUNTER_REMOVAL,
    (match): RuleResult<StaticClauseIR> => {
        for (const phrase of [match[1]!, match[2]!])
            if (!isSelfPhrase(phrase))
                return fail(
                    `"${phrase}" is not this object (CR 201.5)`,
                    phrase
                );
        return ok({ kind: "damage-prevention-counter-removal" as const });
    }
);

// ── Frame: the conditional life floor (CR 614.1a) ───────────────────────────

/**
 * "If you control a creature, damage that would reduce your life total to less
 * than 1 reduces it to 1 instead." (Worship.) CR 614.1a: "instead" makes it a
 * replacement effect; CR 120.4c: it acts on the result of damage, the life
 * loss. Both numbers must be the same N. The anchored text refuses every
 * neighbour: an unconditional floor, another condition ("As long as you have
 * N or more life"), a duration ("Until end of turn, …"), and an emblem.
 */
const DAMAGE_LIFE_FLOOR =
    /^If you control a creature, damage that would reduce your life total to less than (\d+) reduces it to (\d+) instead$/;

const damageLifeFloorRule: Rule<StaticClauseIR> = pattern(
    "damage life floor",
    DAMAGE_LIFE_FLOOR,
    (match): RuleResult<StaticClauseIR> => {
        if (match[1] !== match[2])
            return fail(
                `floor "${match[1]}" differs from "${match[2]}"`,
                match[2]!
            );
        return ok({
            kind: "damage-life-floor" as const,
            floor: Number(match[1]),
        });
    }
);

// ── Frame: the draw-count replacement (CR 614.1a) ──────────────────────────

/**
 * "If you would draw a card, draw two cards instead." (Thought Reflection,
 * Mr. Spock; behind max speed, Vnwxt.) CR 614.1a: "instead" makes it a
 * replacement effect of each single-card draw the controller would make
 * (CR 121.2: a multi-card instruction is that many individual draws). The
 * anchored text refuses every neighbour: a duration ("Until end of turn, if
 * you would draw …" — a resolving effect, not a static), an exception ("…
 * except the first one you draw in each of your draw steps"), a step scope
 * ("… during your draw step"), another player ("If an opponent would draw"),
 * and a count of one (a no-op, a phrase we misread).
 */
const DRAW_COUNT_REPLACEMENT =
    /^If you would draw a card, draw (\S+) cards instead$/;

const drawCountReplacementRule: Rule<StaticClauseIR> = pattern(
    "draw count replacement",
    DRAW_COUNT_REPLACEMENT,
    (match): RuleResult<StaticClauseIR> => {
        const count = readNumberWord(match[1]!);
        if (count === null || count < 2)
            return fail(`"${match[1]}" is not a count above one`, match[1]!);
        return ok({ kind: "draw-count-replacement" as const, count });
    }
);

// ── Frame: the damage-bonus replacement (CR 614.1a) ────────────────────────

/**
 * "If a source you control would deal damage to an opponent or a permanent an
 * opponent controls, it deals that much damage plus N instead." (Behind max
 * speed, Far Fortune.) CR 614.1a: "instead" makes it a replacement effect;
 * no "prevent", so it is neither prevention nor redirection (CR 615.1a). The
 * source may be a singular "or" list of subtypes — "a Lizard, Mouse, Otter, or
 * Raccoon you control" (Valley Flamecaller, CR 205.3) — and the damage may be
 * "to a permanent or player", either side's. The anchored text refuses every
 * neighbour: another source filter ("a red source", Torbran; "another source",
 * Thor; "a spell", Rem Karolus), "noncombat damage" (Artist's Talent), and a
 * counter-scaled amount (Fated Firepower).
 */
const DAMAGE_BONUS_REPLACEMENT =
    /^If an? (.+) you control would deal damage to (an opponent or a permanent an opponent controls|a permanent or player), it deals that much damage plus (\d+) instead$/;

const damageBonusReplacementRule: Rule<StaticClauseIR> = pattern(
    "damage bonus replacement",
    DAMAGE_BONUS_REPLACEMENT,
    (match): RuleResult<StaticClauseIR> => {
        const amount = Number(match[3]);
        if (amount < 1)
            return fail(`"plus ${match[3]}" adds nothing`, match[3]!);
        const source = match[1]!;
        const list = source === "source" ? null : readSubtypeList(source);
        if (
            source !== "source" &&
            (list === null ||
                list.conjunction !== "or" ||
                list.number !== "singular")
        )
            return fail(
                `"a ${source}" is not a source this frame reads`,
                source
            );
        return ok({
            kind: "damage-bonus-replacement" as const,
            amount,
            ...(list !== null ? { sourceSubtypes: list.subtypes } : {}),
            ...(match[2] === "a permanent or player"
                ? { recipient: "any" as const }
                : {}),
        });
    }
);

// ── Frame: the damage-doubling replacement (CR 701.10g) ────────────────────

/** The printed recipients, each with the "to that …" tails that name it back;
 *  the tail may be absent ("it deals double that damage instead"). */
const DOUBLED_RECIPIENTS: ReadonlyMap<
    string,
    { readonly scope: DamageRecipientScope; readonly tails: readonly string[] }
> = new Map([
    [
        "a permanent or player",
        { scope: "any" as const, tails: ["permanent or player"] },
    ],
    ["an opponent", { scope: "opponent" as const, tails: ["player"] }],
    [
        "an opponent or a permanent an opponent controls",
        { scope: "opponent-side" as const, tails: ["player or permanent"] },
    ],
]);

/**
 * CR 701.10g — "If <a source> would deal damage to <a recipient>, it deals
 * double that damage[ to that <recipient>] instead." A replacement effect. Four
 * sources ("a source", "a source you control", "a creature you control", "a
 * Giant source you control") and the three recipients above. The anchored text
 * refuses every neighbour: "combat damage" / "noncombat damage", a source with
 * another quality ("a red source", "a source you control with an odd mana
 * value"), a chosen or enchanted player, and a duration ("this turn").
 */
const DAMAGE_DOUBLE_REPLACEMENT =
    /^If an? (source|source you control|creature you control|(\S+) source you control) would deal damage to (.+?), it deals double that damage(?: to that (.+))? instead$/;

function doubledDamageSource(
    phrase: string,
    subtype: string | undefined
): DamageMultiplySource | null {
    if (phrase === "source") return { controller: "any" };
    if (phrase === "source you control") return { controller: "you" };
    if (phrase === "creature you control")
        return { controller: "you", type: "Creature" };
    return subtype !== undefined && isPermanentSubtype(subtype)
        ? { controller: "you", subtype }
        : null;
}

const damageDoubleReplacementRule: Rule<StaticClauseIR> = pattern(
    "damage doubling replacement",
    DAMAGE_DOUBLE_REPLACEMENT,
    (match): RuleResult<StaticClauseIR> => {
        const source = doubledDamageSource(match[1]!, match[2]);
        if (source === null)
            return fail(
                `"a ${match[1]}" is not a source this frame reads`,
                match[1]!
            );
        const recipient = DOUBLED_RECIPIENTS.get(match[3]!);
        if (recipient === undefined)
            return fail(
                `"${match[3]}" is not a recipient this frame reads`,
                match[3]!
            );
        if (match[4] !== undefined && !recipient.tails.includes(match[4]))
            return fail(
                `"that ${match[4]}" does not name "${match[3]}"`,
                match[4]
            );
        return ok({
            kind: "damage-double-replacement" as const,
            source,
            recipient: recipient.scope,
        });
    }
);

// ── Frame: the token-count replacement (CR 614.1a) ─────────────────────────

/**
 * "If one or more tokens would be created under your control, twice that many
 * of those tokens are created instead." (Adrix and Nev, Exalted Sunborn,
 * Elspeth, Storm Slayer); its older printing "If an effect would create one or
 * more tokens under your control, it creates twice that many of those tokens
 * instead." (Parallel Lives, Anointed Procession, Doubling Season); and the
 * unscoped "If one or more tokens would be created, twice that many of those
 * tokens are created instead." (Primal Vigor). CR 614.1a: "instead" makes it a
 * replacement effect of the creation (CR 111.1). The anchored text refuses
 * every neighbour: a duration ("Until end of turn, if …" — a resolving
 * effect, not a static), a token filter ("… creature tokens …", "… Treasure
 * tokens …"), an additive rewrite ("… those tokens plus …"), and the older
 * printing without its controller scope (no corpus card prints it).
 */
const TOKEN_COUNT_REPLACEMENT =
    /^If one or more tokens would be created( under your control)?, twice that many of those tokens are created instead$/;
const TOKEN_COUNT_REPLACEMENT_EFFECT =
    /^If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead$/;

const tokenCountReplacementRule: Rule<StaticClauseIR> = oneOf(
    "token count replacement",
    [
        pattern(
            "token count replacement — tokens would be created",
            TOKEN_COUNT_REPLACEMENT,
            (match): RuleResult<StaticClauseIR> =>
                ok({
                    kind: "token-count-replacement" as const,
                    controller: match[1] === undefined ? "any" : "you",
                })
        ),
        pattern(
            "token count replacement — an effect would create",
            TOKEN_COUNT_REPLACEMENT_EFFECT,
            (): RuleResult<StaticClauseIR> =>
                ok({
                    kind: "token-count-replacement" as const,
                    controller: "you",
                })
        ),
    ]
);

// ── Frame: the counter-count replacement (CR 614.1a) ───────────────────────

/**
 * "If one or more +1/+1 counters would be put on a creature you control, that
 * many plus one +1/+1 counters are put on it instead." (Hardened Scales,
 * Michelangelo, Weirdness to 11, Yoshimaru, Beloved Companion, High Score).
 * CR 614.1a: "instead" makes it a replacement effect of the placement, and
 * CR 122.6 makes "counters being put on" cover a creature entering with them
 * too. The anchored text refuses every neighbour: another arithmetic ("twice
 * that many" — Corpsejack Menace, its own gap), another addend ("plus two"),
 * another counter ("-1/-1", "one or more counters"), another object ("on a
 * creature" unscoped, "on a permanent you control"), another pronoun ("on
 * that creature" — Conclave Mentor, its own gap) and a duration ("Until end
 * of turn, if …" — a resolving effect, not a static).
 */
const COUNTER_COUNT_PLUS_ONE =
    /^If one or more \+1\/\+1 counters would be put on a creature you control, that many plus one \+1\/\+1 counters are put on it instead$/;

const counterCountReplacementRule: Rule<StaticClauseIR> = pattern(
    "counter count replacement",
    COUNTER_COUNT_PLUS_ONE,
    (): RuleResult<StaticClauseIR> =>
        ok({ kind: "counter-count-replacement" as const, delta: 1 })
);

/**
 * "If you would put one or more counters on a permanent or player, put twice
 * that many of each of those kinds of counters on that permanent or player
 * instead." (Innkeeper's Talent, Vorinclex, Monstrous Raider.) Scoped on the
 * player who puts the counters (CR 122.6a), not on what gets them. The whole
 * sentence is one text: a recipient filter ("on a creature you control", Dr.
 * Joseph M'Benga), another placer ("an effect", Doubling Season) and another
 * arithmetic ("that many plus one", Doc Samson) are neighbours, refused.
 */
const COUNTER_COUNT_YOU_PUT_TWICE =
    "If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead";

const counterCountYouPutReplacementRule: Rule<StaticClauseIR> = rule(
    "counter count replacement — you would put",
    (span): RuleResult<StaticClauseIR> =>
        span === COUNTER_COUNT_YOU_PUT_TWICE
            ? ok({ kind: "counter-count-you-put-replacement" as const })
            : fail('not the "if you would put … counters" sentence', span)
);

// ── Frame: the graveyard exile replacement (CR 614.1a) ─────────────────────

/**
 * "If a creature an opponent controls would die, exile it instead." (Misery's
 * Shadow, Stone of Erech, Vren, the Relentless) — CR 700.4: "dies" is "is put
 * into a graveyard from the battlefield". And "If a card or token would be put
 * into your graveyard from anywhere, exile it instead." (Festival of Embers,
 * Necrodominance) — CR 400.3: an object only goes to its owner's graveyard, so
 * whose graveyard it is scopes on the owner. And "If a card would be put into
 * <an opponent's | your> graveyard from anywhere, exile it instead." (Leyline
 * of the Void, Yawgmoth's Agenda) — CR 108.2b: a token is not a card, so that
 * wording leaves it alone. CR 614.1a: "instead" makes each a replacement
 * effect. The anchored text refuses every neighbour: another subject ("If
 * another creature …", "If a nontoken creature …", "If a Warlock you control
 * …", "If an instant or sorcery card …"), a damage history ("… dealt damage
 * this turn …"), a previous controller ("If a card you didn't control …"), a
 * rider ("… instead. When you do, …", "… with a void counter on it"), a
 * duration ("… from anywhere this turn …"), every player's graveyard ("… a
 * graveyard …"), and the unprinted "card or token … an opponent's graveyard".
 */
const OPPONENT_CREATURE_DIES_EXILE =
    /^If a creature an opponent controls would die, exile it instead$/;
const YOUR_GRAVEYARD_EXILE =
    /^If a card or token would be put into your graveyard from anywhere, exile it instead$/;
const CARD_INTO_GRAVEYARD_EXILE =
    /^If a card would be put into (your|an opponent's) graveyard from anywhere, exile it instead$/;

const graveyardExileReplacementRule: Rule<StaticClauseIR> = oneOf(
    "graveyard exile replacement",
    [
        pattern(
            "graveyard exile replacement — a creature an opponent controls would die",
            OPPONENT_CREATURE_DIES_EXILE,
            (): RuleResult<StaticClauseIR> =>
                ok({
                    kind: "graveyard-exile-replacement" as const,
                    scope: {
                        kind: "creature-dies" as const,
                        controller: "opponent" as const,
                    },
                })
        ),
        pattern(
            "graveyard exile replacement — into your graveyard from anywhere",
            YOUR_GRAVEYARD_EXILE,
            (): RuleResult<StaticClauseIR> =>
                ok({
                    kind: "graveyard-exile-replacement" as const,
                    scope: {
                        kind: "into-graveyard" as const,
                        owner: "you" as const,
                    },
                })
        ),
        pattern(
            "graveyard exile replacement — a card into a player's graveyard from anywhere",
            CARD_INTO_GRAVEYARD_EXILE,
            (match): RuleResult<StaticClauseIR> =>
                ok({
                    kind: "graveyard-exile-replacement" as const,
                    scope: {
                        kind: "into-graveyard" as const,
                        owner:
                            match[1] === "your"
                                ? ("you" as const)
                                : ("opponent" as const),
                        cardsOnly: true as const,
                    },
                })
        ),
    ]
);

// ── Frames: the enchanted host (CR 303.4b) ────────────────────────────────

/** The nouns "enchanted" is printed with, and the card type each names. */
const HOST_NOUNS: ReadonlyMap<string, HostNoun> = new Map<string, HostNoun>([
    ["creature", "Creature"],
    ["artifact", "Artifact"],
    ["land", "Land"],
    ["enchantment", "Enchantment"],
    ["planeswalker", "Planeswalker"],
    ["permanent", "permanent"],
]);

const HOST_NOUN_ALTERNATION = [...HOST_NOUNS.keys()].join("|");
const ENCHANTED_SUBJECT = new RegExp(
    `^Enchanted (${HOST_NOUN_ALTERNATION}) (.+)$`
);
const YOU_CONTROL_HOST = new RegExp(
    `^You control enchanted (${HOST_NOUN_ALTERNATION})$`
);
const HOST_PT = /^gets ([+-]\d+)\/([+-]\d+)(?: and (.+))?$/;
const QUOTED_GRANT = /^has "([^"]+)"$/;
const HOST_LAND_TYPE = /^is (an?) (\S+)$/;
/** CR 502.3 — the host's untap lock, the whole predicate. */
const HOST_DOES_NOT_UNTAP = "doesn't untap during its controller's untap step";

/**
 * CR 305.7 — "Enchanted land is a Swamp" / "… is an Island": the land's land
 * types are SET to that one basic land type. Read only as the WHOLE predicate
 * of a land host: CR 305.7 is a rule about lands, and about the five basic
 * land types (CR 305.6) — "is a Mountain, Forest, and Plains", "is the chosen
 * type", "is snow" and "is every basic land type in addition to its other
 * types" are other forms, refused here.
 */
function readHostLandType(
    rest: string,
    host: HostNoun
): RuleResult<HostEffectIR> | undefined {
    const match = rest.match(HOST_LAND_TYPE);
    if (match === null) return undefined;
    const article = match[1]!;
    const subtype = match[2]!;
    if (host !== "Land")
        return fail(`a land type set on a ${host} host (CR 305.7)`, rest);
    if (!BASIC_LAND_TYPES.has(subtype))
        return fail(`"${subtype}" is not a basic land type (CR 305.6)`, rest);
    if ((article === "an") !== /^[AEIOU]/.test(subtype))
        return fail(`"${article} ${subtype}" is not an Oracle article`, rest);
    return ok({ kind: "land-type-set" as const, subtype });
}

/**
 * CR 702.16n — the Aura-keeping rider. Anchored at the END of the sentence and only
 * ever accepted beside a protection grant (see `enchantedHostRule`), because
 * that is the only thing it modifies.
 */
const KEEPS_THIS_AURA = ". This effect doesn't remove this Aura";

/** CR 105.1 — the five colour words protection is printed with here. */
const COLOUR_WORDS: ReadonlySet<string> = new Set([
    "white",
    "blue",
    "black",
    "red",
    "green",
]);

const PROTECTION_FROM = "protection from ";

/** "this Aura" / "this enchantment" — the granting Aura, never the host. */
const SELF_AURA_PHRASE = /\bthis (aura|enchantment)\b/i;

/**
 * "flying", "flying and first strike", "flying, first strike, and trample",
 * "protection from green and from blue" — a list of keywords a host is
 * granted.
 *
 * Every item must be a keyword the registry vocabulary names, or a
 * "protection from <colour>" (CR 702.16a) — the one parameterised keyword read
 * here, and only in its colour family, which is the family every engine
 * consult site answers (`gre/protection.ts`). "protection from green and from
 * blue" is two instances (CR 702.16a: each "from" names a quality), which is
 * exactly how the hand-written catalogue writes it — two `staticAbilities`
 * strings, never one. Anything else fails the list, never drops an item.
 */
function wardKeywordIR(ability: string): KeywordIR | undefined {
    const row = keywordVocabulary().get("ward");
    return row === undefined ? undefined : { ...row, ability };
}

function readGrantedKeywords(span: string): RuleResult<readonly KeywordIR[]> {
    // A serial list ends in "and" ("flying, first strike, and trample");
    // a bare comma list ("shroud, flying") is not an Oracle keyword list.
    if (span.includes(", ") && !/(, | )and [^,]+$/.test(span))
        return fail(
            'a keyword list whose last item is not joined by "and"',
            span
        );
    const items = span.split(/, and |, | and /);
    const out: KeywordIR[] = [];
    let previousWasProtection = false;
    for (const raw of items) {
        const item = raw.toLowerCase();
        let colour: string | undefined;
        if (item.startsWith(PROTECTION_FROM))
            colour = item.slice(PROTECTION_FROM.length);
        else if (previousWasProtection && item.startsWith("from "))
            colour = item.slice("from ".length);
        if (colour !== undefined) {
            if (!COLOUR_WORDS.has(colour))
                return fail(
                    `"${item}" is not a colour protection quality (CR 702.16a)`,
                    raw
                );
            const protection = keywordVocabulary().get("protection");
            if (protection === undefined)
                return fail("protection is not in the registry", raw);
            out.push({ ...protection, ability: `${PROTECTION_FROM}${colour}` });
            previousWasProtection = true;
            continue;
        }
        previousWasProtection = false;
        // CR 702.21a — a granted "ward {N}", the string `expandWard` reads.
        const keyword =
            keywordVocabulary().get(item) ??
            (item.startsWith("ward {") && parseWard(item) !== null
                ? wardKeywordIR(item)
                : undefined);
        if (keyword === undefined)
            return fail(`"${raw}" is not a keyword ability`, raw);
        out.push(keyword);
    }
    const names = out.map((k) => k.ability);
    if (new Set(names).size !== names.length)
        return fail("a keyword granted twice in one sentence", span);
    return ok(out);
}

/**
 * The ability inside 'has "…"' — read by the SAME slots that read a printed
 * one, because a granted ability is exactly what it would be if it were
 * printed on the host (CR 113.1a).
 *
 * The parse context's TYPE LINE is the host's, not the Aura's: the ability
 * belongs to the enchanted permanent, and the activated slots ask the type
 * line whether a permanent is what they are reading. "Enchanted permanent"
 * names no single type to put there: its host's type line is left EMPTY
 * (unknown, `hostTypeOnly`), so a reader asking for a type fails closed, and
 * only a triggered ability is read — the activated slots are the ones that
 * consult the type line.
 *
 * Exactly one slot must accept it, the router's own unique-dispatch rule
 * (`router.ts`); a line both an activated and a mana reading accept is a
 * grammar defect to report, not a coin to flip.
 */
function readQuotedAbility(
    text: string,
    host: HostNoun,
    ctx: ParseContext
): RuleResult<QuotedAbilityIR> {
    // The Aura's own name inside the quote would be the AURA (CR 201.5a), a
    // different object from the one the ability is granted to — and so is
    // "this Aura" / "this enchantment", which modern Oracle text prints in
    // place of the name and `normalize` leaves alone. Lowered, either would
    // bind to `$source`, which for a granted ability is the HOST: "Return
    // this Aura to its owner's hand" would bounce the creature.
    if (text.includes(ctx.selfMarker) || SELF_AURA_PHRASE.test(text))
        return fail("a granted ability naming the Aura itself", text);
    if (host === "permanent")
        return soleQuotedReading(
            text,
            {
                ...ctx,
                typeLine: {
                    types: [],
                    supertypes: [],
                    subtypes: [],
                    hostTypeOnly: true,
                },
            },
            [triggeredSlot],
            (value): value is QuotedAbilityIR => value.kind === "triggered"
        );
    return readQuotedAbilityIn(text, {
        ...ctx,
        typeLine: {
            types: [host],
            supertypes: [],
            subtypes: [],
            hostTypeOnly: true,
        },
    });
}

/**
 * The slot dispatch at the heart of {@link readQuotedAbility}, with the parse
 * context already set to the permanent the ability will BELONG to. Shared with
 * the kicked entry rider (CR 614.1c), whose quoted ability belongs to the card
 * itself — so its own type line is the right one, and "this creature" inside
 * the quote is the card, not a different object.
 */
function readQuotedAbilityIn(
    text: string,
    ctx: ParseContext
): RuleResult<QuotedAbilityIR> {
    return soleQuotedReading(
        text,
        ctx,
        [activatedSlot, manaAbilitySlot, triggeredSlot],
        (value): value is QuotedAbilityIR =>
            value.kind === "activated" ||
            value.kind === "mana-ability" ||
            value.kind === "triggered"
    );
}

/** The one reading `slots` give the quote, of a kind `admits` names. */
function soleQuotedReading<T extends SlotIR>(
    text: string,
    ctx: ParseContext,
    slots: readonly Rule<SlotIR>[],
    admits: (value: SlotIR) => value is T
): RuleResult<T> {
    const hits: T[] = [];
    const misses: string[] = [];
    for (const slot of slots) {
        const r = slot.run(text, ctx);
        if (!r.ok) {
            misses.push(r.reason);
            continue;
        }
        if (!admits(r.value))
            return fail("a quoted ability no host is read with", text);
        hits.push(r.value);
    }
    if (hits.length === 1) return ok(hits[0]!);
    if (hits.length > 1)
        return fail("ambiguous quoted ability: two slots consumed it", text);
    return fail(`quoted ability — ${[...new Set(misses)].join("; ")}`, text);
}

// The one registration of the slots a quote may belong to (CR 113.1a): the
// effect clause and the token description cannot import them (cycle), so they
// read through `quotedAbilityReader.ts`. The static clause is wrapped in a
// closure because its rule is declared further down this module.
registerQuotedAbilityReaders({
    abilities: readQuotedAbilityIn,
    triggered: (text, ctx) => {
        const read = triggeredSlot.run(text, ctx);
        if (!read.ok) return read;
        const { value } = read;
        return value.kind === "triggered"
            ? ok(value)
            : fail("a modal triggered ability no effect creates", text);
    },
    any: (text, ctx) =>
        soleQuotedReading(
            text,
            ctx,
            [
                activatedSlot,
                manaAbilitySlot,
                triggeredSlot,
                keywordLineSlot,
                rule("quoted static ability", (span, inner) => {
                    const read = terminated(".", staticClauseRule).run(
                        span,
                        inner
                    );
                    return read.ok
                        ? ok({ kind: "static" as const, clause: read.value })
                        : read;
                }),
            ],
            (value): value is HostAbilityIR =>
                value.kind === "activated" ||
                value.kind === "mana-ability" ||
                value.kind === "triggered" ||
                value.kind === "keywords" ||
                value.kind === "static"
        ),
});

const COUNTED_PUMP =
    /^gets ([+-]\d+)\/([+-]\d+) (for each .+?)(?: and has (.+))?$/;

/**
 * CR 613.4c — "gets +1/+1 for each enchantment you control[ and has first
 * strike]": a host's bonus per member of the static counted set
 * ({@link readForEachTerm}), re-read at every stat read, then at most one
 * keyword list. `undefined` when the predicate prints no "for each".
 */
function readCountedPump(
    predicate: string,
    ctx: unknown
): RuleResult<readonly HostEffectIR[]> | undefined {
    const match = predicate.match(COUNTED_PUMP);
    if (match === null) return undefined;
    // CR 122.1 — "for each charge counter on this Equipment": the Aura's or
    // Equipment's own tally; "on it" would name the host, refused.
    const onSource = readSourceCounterCount(match[3]!, ctx, false);
    if (onSource !== undefined)
        return onSource.ok ? hostPumpEffects(match, onSource.value) : onSource;
    const count = readForEachTerm(match[3]!, ctx);
    if (!count.ok) return count;
    // "Other" names the object the sentence sets apart. On a host bonus that
    // is the Aura or Equipment only when the set names a card type and it is
    // not creature: "each other creature you control" sets apart the HOST,
    // which no filter can name, and a set with no card type ("each other Elf")
    // may hold the host too, so both are refused.
    const term = count.value;
    if (
        "filter" in term &&
        term.filter.excludeSource === true &&
        [term.filter.types ?? "Creature"].flat().includes("Creature")
    )
        return fail(
            `"${match[3]}" — "other" beside a creature sets apart the host, not the source`,
            predicate
        );
    return hostPumpEffects(match, count.value);
}

/** The counted host bonus, then at most one keyword list after "and has". */
function hostPumpEffects(
    match: RegExpMatchArray,
    count: CompiledCdaTerm | SourceCountersCount
): RuleResult<readonly HostEffectIR[]> {
    const effects: HostEffectIR[] = [
        {
            kind: "pt-buff",
            power: signedModifier(match[1]!),
            toughness: signedModifier(match[2]!),
            count,
        },
    ];
    if (match[4] !== undefined) {
        const keywords = readGrantedKeywords(match[4]);
        if (!keywords.ok) return keywords;
        for (const keyword of keywords.value)
            effects.push({ kind: "keyword-grant", keyword });
    }
    return ok(effects);
}

/** What follows "Enchanted <noun> gets +N/+N and" — or the whole predicate. */
function readHostPredicate(
    span: string,
    subject: string,
    host: HostNoun,
    ctx: ParseContext
): RuleResult<readonly HostEffectIR[]> {
    const sentence = `${subject} ${span}.`;
    // CR 502.3 — the host's controller's untap step, the one a creature
    // host untaps in. Read on a creature host only: the form the corpus
    // prints under this rule's fixture; another noun keeps its own gap.
    if (span === HOST_DOES_NOT_UNTAP) {
        if (host !== "Creature")
            return fail(
                `"${subject} ${span}" — the untap lock is read on a creature host only`,
                span
            );
        return ok([{ kind: "does-not-untap" as const }]);
    }
    if (span === "can't attack")
        return ok([{ kind: "attack-restriction" as const, sentence }]);
    if (span === "can't block")
        return ok([{ kind: "block-restriction" as const, sentence }]);
    if (span === "can't attack or block")
        return ok([
            { kind: "attack-restriction" as const, sentence },
            { kind: "block-restriction" as const, sentence },
        ]);
    const quoted = span.match(QUOTED_GRANT);
    if (quoted !== null) {
        const ability = readQuotedAbility(quoted[1]!, host, ctx);
        if (!ability.ok) return ability;
        return ok([
            {
                kind:
                    ability.value.kind === "triggered"
                        ? ("triggered-grant" as const)
                        : ("activated-grant" as const),
                text: quoted[1]!,
                ability: ability.value,
            },
        ]);
    }
    if (span === HAS_CONTROLLED_COLOR_PROTECTION) {
        const read = readControlledColorProtection(ctx);
        if (!read.ok) return read;
        return ok([read.value]);
    }
    if (span.startsWith("has ")) {
        const keywords = readGrantedKeywords(span.slice("has ".length));
        if (!keywords.ok) return keywords;
        return ok(
            keywords.value.map((keyword) => ({
                kind: "keyword-grant" as const,
                keyword,
            }))
        );
    }
    return fail(`"${span}" is not an effect this frame reads on a host`, span);
}

/** CR 702.16i — the "each colour" protection, by its one printed spelling. */
const HAS_CONTROLLED_COLOR_PROTECTION =
    "has protection from each color among permanents you control";

/**
 * CR 702.16i — "protection from each color among permanents you control" is
 * "protection from white", "protection from blue", … for each colour in the
 * set, as separate abilities. Each is read with the condition that puts its
 * colour in the set, spelled as the "as long as" reader reads it, so the gate
 * is the one "As long as you control a red permanent, …" already compiles to.
 */
function readControlledColorProtection(
    ctx: ParseContext
): RuleResult<Extract<HostEffectIR, { kind: "controlled-color-protection" }>> {
    const protection = keywordVocabulary().get("protection");
    if (protection === undefined)
        return fail("protection is not in the registry", PROTECTION_FROM);
    const grants: {
        readonly keyword: KeywordIR;
        readonly condition: StaticConditionIR;
    }[] = [];
    for (const colour of COLOUR_WORDS) {
        const condition = readStaticCondition(
            `you control a ${colour} permanent`,
            ctx
        );
        if (!condition.ok) return condition;
        grants.push({
            keyword: { ...protection, ability: `${PROTECTION_FROM}${colour}` },
            condition: condition.value,
        });
    }
    return ok({ kind: "controlled-color-protection" as const, grants });
}

/**
 * "Enchanted <noun> <predicate>[. This effect doesn't remove this Aura]".
 *
 * The predicate is an optional P/T modifier, then at most ONE of: a keyword
 * list, a quoted ability, or a combat restriction — the shapes the corpus
 * prints ("gets +2/+2 and has flying", "gets +2/+2 and can't block"). Every
 * other tail ("gets +2/+2 as long as …", "gets +X/+X, where X is …", "has
 * shroud as long as it's untapped", "is goaded", "attacks each combat if
 * able") fails the frame whole rather than compiling the half it read.
 */
const enchantedHostRule: Rule<StaticClauseIR> = rule(
    "enchanted host",
    (span, ctx): RuleResult<StaticClauseIR> => {
        let body = span;
        let keepsThisAura = false;
        if (body.endsWith(KEEPS_THIS_AURA)) {
            keepsThisAura = true;
            body = body.slice(0, -KEEPS_THIS_AURA.length);
        }
        const match = body.match(ENCHANTED_SUBJECT);
        if (match === null)
            return fail('not an "Enchanted <noun>" sentence', span);
        const host = HOST_NOUNS.get(match[1]!)!;
        let rest = match[2]!;
        const effects: HostEffectIR[] = [];
        const landType = readHostLandType(rest, host);
        if (landType !== undefined) {
            if (!landType.ok) return landType;
            effects.push(landType.value);
            rest = "";
        }
        const counted =
            host === "Creature" ? readCountedPump(rest, ctx) : undefined;
        if (counted !== undefined) {
            if (!counted.ok) return counted;
            effects.push(...counted.value);
            rest = "";
        }
        const pt = rest.match(HOST_PT);
        if (pt !== null) {
            effects.push({
                kind: "pt-buff",
                power: signedModifier(pt[1]!),
                toughness: signedModifier(pt[2]!),
            });
            if (pt[3] === undefined) rest = "";
            else rest = pt[3];
        }
        if (rest.length > 0) {
            const more = readHostPredicate(
                rest,
                `Enchanted ${match[1]!}`,
                host,
                ctx as ParseContext
            );
            if (!more.ok) return more;
            effects.push(...more.value);
        }
        // CR 702.16n — the rider modifies a protection grant and nothing else.
        if (
            keepsThisAura &&
            !effects.some(
                (e) =>
                    (e.kind === "keyword-grant" &&
                        e.keyword.ability.startsWith(PROTECTION_FROM)) ||
                    e.kind === "controlled-color-protection"
            )
        )
            return fail(
                '"This effect doesn\'t remove this Aura" without a protection grant (CR 702.16n)',
                span
            );
        return ok({
            kind: "enchanted-host" as const,
            host,
            effects,
            ...(keepsThisAura ? { keepsThisAura: true as const } : {}),
        });
    }
);

/** "You control enchanted <noun>" (Control Magic, Steal Artifact). */
const youControlHostRule: Rule<StaticClauseIR> = pattern(
    "control enchanted host",
    YOU_CONTROL_HOST,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "enchanted-host" as const,
            host: HOST_NOUNS.get(match[1]!)!,
            effects: [{ kind: "control-change" as const }],
        })
);

/** "As long as enchanted <noun> is <colour>[ or <colour>], it has "…"". */
const HOST_COLOUR_GATED_GRANT = new RegExp(
    `^As long as enchanted (${HOST_NOUN_ALTERNATION}) is (white|blue|black|red|green)(?: or (white|blue|black|red|green))?, it (has ".+")$`
);

/**
 * CR 303.4b + CR 611.3a + CR 613.1f — "As long as enchanted permanent is red
 * or green, it has "<triggered ability>"" (Essence Leak): a quoted triggered
 * ability granted to the host only while the host is one of the colours, read
 * live at every layer-6 derivation. The predicate is the host frame's own
 * quoted-grant reader (`it has "…"` only, so a buff or a keyword never
 * matches); a type condition ("is a Wizard") fails the frame whole.
 */
const hostColourGatedGrantRule: Rule<StaticClauseIR> = rule(
    "host colour gated grant",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(HOST_COLOUR_GATED_GRANT);
        if (match === null)
            return fail(
                'not "As long as enchanted <noun> is <colour>, it has "<ability>""',
                span
            );
        const host = HOST_NOUNS.get(match[1]!)!;
        const words = [match[2]!, match[3]].filter(
            (word): word is string => word !== undefined
        );
        if (words.length === 2 && words[0] === words[1])
            return fail(`"${words[0]} or ${words[1]}" repeats a colour`, span);
        const effects = readHostPredicate(
            match[4]!,
            `Enchanted ${match[1]!}`,
            host,
            ctx as ParseContext
        );
        if (!effects.ok) return effects;
        // Lowering reads the gate onto a triggered grant only, and refuses
        // the card when the quote is any other ability.
        return ok({
            kind: "enchanted-host" as const,
            host,
            effects: effects.value,
            hostColors: words.map((word) => COLOR_WORDS.get(word)!),
        });
    }
);

// ── Frame: the equipped creature (CR 301.5a) ──────────────────────────────

const EQUIPPED_SUBJECT = /^Equipped creature (.+)$/;
const EQUIPPED_QUOTED_GRANT =
    /^(?:gets ([+-]\d+)\/([+-]\d+) and )?has ("[^"]+")$/;

/**
 * "Equipped creature gets +N/+N[ and has <keyword list>]" and "Equipped
 * creature has <keyword list>" (Boots of Speed, Skinwing, Zephyr Boots).
 *
 * CR 301.5a — the equipped creature is the creature the Equipment is attached
 * to; the sentence names that ONE object, so the frame carries no filter. The
 * card must be an Equipment (CR 301.5): CR 301.5f lets any permanent say
 * "equipped creature", but no golden pins a non-Equipment printing it, so the
 * sentence there is refused, not read. The P/T clause may count a set ("for
 * each artifact you control", `readCountedPump`). The P/T clause may also be
 * followed by ONE quoted ability ("… and has \"{T}: …\""), or the quoted
 * ability may stand alone. Every other tail — "loses", "is every creature
 * type", "can't block" — fails the frame whole.
 */
const equippedHostRule: Rule<StaticClauseIR> = rule(
    "equipped host",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(EQUIPPED_SUBJECT);
        if (match === null)
            return fail('not an "Equipped creature" sentence', span);
        if (!(ctx as ParseContext).typeLine.subtypes.includes("Equipment"))
            return fail(
                '"equipped creature" on a card that is not an Equipment (CR 301.5)',
                span
            );
        const loses = readPumpAndLosesKeyword(match[1]!, span);
        if (loses !== undefined) {
            if (!loses.ok) return loses;
            return ok({ kind: "equipped-host" as const, effects: loses.value });
        }
        // CR 113.1a — "[gets +N/+N and ]has \"<ability>\"": the quoted
        // ability is read on the creature that gains it, by the shared
        // reader the characteristic sentence uses (`readPredicateGrant`).
        const quoted = match[1]!.match(EQUIPPED_QUOTED_GRANT);
        if (quoted !== null) {
            const grant = readPredicateGrant(
                quoted[3]!,
                "Creature",
                ctx as ParseContext
            );
            if (!grant.ok) return grant;
            return ok({
                kind: "equipped-host" as const,
                effects: [
                    ...(quoted[1] !== undefined
                        ? [
                              {
                                  kind: "pt-buff" as const,
                                  power: signedModifier(quoted[1]),
                                  toughness: signedModifier(quoted[2]!),
                              },
                          ]
                        : []),
                    ...grant.value,
                ],
            });
        }
        // CR 509.1b — "gets +N/+N and can't be blocked": the P/T clause and
        // the evasion no creature satisfies, the `unblockable` keyword the
        // combat rules read (as the self buff's Threshold form lowers it).
        const unblockable = match[1]!.match(PUMP_AND_UNBLOCKABLE);
        if (unblockable !== null) {
            const keyword = keywordVocabulary().get("unblockable");
            if (keyword === undefined)
                return fail('no "unblockable" keyword to grant', span);
            return ok({
                kind: "equipped-host" as const,
                effects: [
                    {
                        kind: "pt-buff",
                        power: signedModifier(unblockable[1]!),
                        toughness: signedModifier(unblockable[2]!),
                    },
                    { kind: "keyword-grant", keyword },
                ],
            });
        }
        const counted = readCountedPump(match[1]!, ctx);
        if (counted !== undefined) {
            if (!counted.ok) return counted;
            return ok({
                kind: "equipped-host" as const,
                effects: counted.value,
            });
        }
        const effects = readPumpAndKeywords(
            match[1]!,
            "an equipped creature",
            span
        );
        if (!effects.ok) return effects;
        return ok({ kind: "equipped-host" as const, effects: effects.value });
    }
);

// ── Frames: what a permanent IS (CR 205.1, 105.3, 613.4b) ──────────────────

const STILL_LAND = /(?:\. It's still a land| that's still a land)$/;
const PREDICATE_PT = /^gets? ([+-]\d+)\/([+-]\d+)$/;
const PREDICATE_BASE_PT =
    /^(?:has|have) base power and toughness (\d+)\/(\d+)$/;
const PREDICATE_GRANT = /^(?:has|have) (.+)$/;
const SELF_EQUIPMENT_PHRASE = /\bthis equipment\b/i;

/** The subject of a characteristic sentence, as its predicates need it. */
interface CharacteristicSubject {
    /** "Enchanted creature" — the restriction sentences quote it. */
    readonly printed: string;
    /** The one card type the subject names, if it names one. */
    readonly type?: CardType;
    /** Absent over a set: a restriction names one attached permanent. */
    readonly host?: HostNoun;
}

/**
 * Every predicate of one sentence that says what its subject IS, in the order
 * the layers apply them (CR 613.1): card types, subtypes, colours, the loss of
 * abilities, then the grants, so a sentence that both strips and grants keeps
 * its own grants ("loses all OTHER abilities").
 *
 * `undefined` when no predicate names a characteristic — the sentence belongs
 * to the pump and keyword frames, which own it.
 */
function readCharacteristicPredicates(
    text: string,
    subject: CharacteristicSubject,
    ctx: ParseContext
): RuleResult<readonly HostEffectIR[]> | undefined {
    const stillLand = subject.type === "Land" && STILL_LAND.test(text);
    const parts = splitPredicates(
        stillLand ? text.replace(STILL_LAND, "") : text
    );
    let phrase: TypePhraseIR | undefined;
    let losesAbilities = false;
    let losesCardTypes = false;
    let other = false;
    let characteristic = false;
    const grants: string[] = [];
    const effects: HostEffectIR[] = [];
    for (const part of parts) {
        if (/^(?:is|are) /.test(part)) {
            if (phrase !== undefined)
                return fail("two type phrases on one subject", text);
            const read = readTypePhrase(part, stillLand);
            if (!read.ok) return read;
            phrase = read.value;
            if (phrase.grant !== undefined) grants.push(phrase.grant);
            characteristic = true;
            continue;
        }
        const loss = readLoss(part);
        if (loss !== undefined) {
            losesAbilities ||= loss.abilities;
            losesCardTypes ||= loss.cardTypes;
            other ||= loss.other && loss.abilities;
            characteristic = true;
            continue;
        }
        const base = part.match(PREDICATE_BASE_PT);
        if (base !== null) {
            effects.push({
                kind: "pt-set",
                power: Number(base[1]),
                toughness: Number(base[2]),
            });
            characteristic = true;
            continue;
        }
        const pump = part.match(PREDICATE_PT);
        if (pump !== null) {
            effects.push({
                kind: "pt-buff",
                power: signedModifier(pump[1]!),
                toughness: signedModifier(pump[2]!),
            });
            continue;
        }
        const grant = part.match(PREDICATE_GRANT);
        if (grant !== null) {
            grants.push(grant[1]!);
            continue;
        }
        if (subject.host === undefined)
            return fail(`"${part}" is not an effect read on a set`, text);
        const more = readHostPredicate(
            part,
            subject.printed,
            // CR 502.3 — the untap lock is the same marker on any permanent.
            part === HOST_DOES_NOT_UNTAP ? "Creature" : subject.host,
            ctx
        );
        if (!more.ok) return more;
        effects.push(...more.value);
    }
    if (!characteristic) return undefined;
    if (stillLand && phrase === undefined)
        return fail('"It\'s still a land" on no type phrase', text);
    const typed: HostEffectIR[] = [];
    if (phrase !== undefined) {
        const read = typeEffects(phrase, subject.type, losesCardTypes);
        if (!read.ok) return read;
        typed.push(...read.value);
    } else if (losesCardTypes)
        return fail("card types lost and none printed (CR 205.1a)", text);
    // CR 613.1f — "other" abilities are the ones this sentence does not give.
    if (other && grants.length === 0)
        return fail('"all other abilities" with no ability printed', text);
    const granted: HostEffectIR[] = [];
    // CR 113.1a — a quoted ability is read on the type the permanent HAS once
    // the sentence applies.
    const becomes =
        phrase !== undefined && phrase.types.length > 0
            ? phrase.types[phrase.types.length - 1]
            : subject.type;
    for (const grant of grants) {
        const read = readPredicateGrant(grant, becomes, ctx);
        if (!read.ok) return read;
        granted.push(...read.value);
    }
    return ok([
        ...typed.filter(
            (e) => e.kind !== "ability-loss" && e.kind !== "pt-set"
        ),
        ...(losesAbilities || typed.some((e) => e.kind === "ability-loss")
            ? [{ kind: "ability-loss" as const }]
            : []),
        ...typed.filter((e) => e.kind === "pt-set"),
        ...effects,
        ...granted,
    ]);
}

/** What stands behind "has" / "with": ONE quoted ability, or keywords. */
function readPredicateGrant(
    grant: string,
    type: CardType | undefined,
    ctx: ParseContext
): RuleResult<readonly HostEffectIR[]> {
    const quoted = grant.match(QUOTED_TAIL);
    if (quoted === null) {
        const keywords = readGrantedKeywords(grant);
        if (!keywords.ok) return keywords;
        if (keywords.value.some((k) => k.ability === "flash"))
            return fail("flash does nothing on the battlefield", grant);
        return ok(
            keywords.value.map((keyword) => ({
                kind: "keyword-grant" as const,
                keyword,
            }))
        );
    }
    const text = quotedSentence(quoted[1]!);
    if (SELF_EQUIPMENT_PHRASE.test(text))
        return fail("a granted ability naming the Equipment itself", grant);
    const ability = readQuotedAbility(text, type ?? "permanent", ctx);
    if (!ability.ok) return ability;
    return ok([
        {
            kind:
                ability.value.kind === "triggered"
                    ? ("triggered-grant" as const)
                    : ("activated-grant" as const),
            text,
            ability: ability.value,
        },
    ]);
}

/**
 * "Enchanted <noun> …" / "Equipped creature …" where a predicate says what the
 * permanent IS: its types, its colours, its base P/T, or that it loses its
 * abilities (Sugar Coat, Frogify, Imprisoned in the Moon, Dub). A sentence
 * with no such predicate is refused here: the host frames above own it.
 */
const hostCharacteristicsRule: Rule<StaticClauseIR> = rule(
    "host characteristics",
    (span, rawCtx): RuleResult<StaticClauseIR> => {
        const ctx = rawCtx as ParseContext;
        const enchanted = span.match(ENCHANTED_SUBJECT);
        const equipped = span.match(EQUIPPED_SUBJECT);
        if (enchanted === null && equipped === null)
            return fail('not an "Enchanted" or "Equipped" sentence', span);
        if (equipped !== null && !ctx.typeLine.subtypes.includes("Equipment"))
            return fail(
                '"equipped creature" on a card that is not an Equipment (CR 301.5)',
                span
            );
        const host: HostNoun =
            enchanted !== null ? HOST_NOUNS.get(enchanted[1]!)! : "Creature";
        const predicate = enchanted !== null ? enchanted[2]! : equipped![1]!;
        // CR 305.7 — "Enchanted land is an Island" is the enchanted-host
        // frame's own reading.
        if (host === "Land" && HOST_LAND_TYPE.test(predicate))
            return fail("the land-type set has its own frame", span);
        const effects = readCharacteristicPredicates(
            predicate,
            {
                printed:
                    enchanted !== null
                        ? `Enchanted ${enchanted[1]!}`
                        : "Equipped creature",
                host,
                ...(host !== "permanent" ? { type: host } : {}),
            },
            ctx
        );
        if (effects === undefined)
            return fail("no predicate names a characteristic", span);
        if (!effects.ok) return effects;
        return enchanted !== null
            ? ok({
                  kind: "enchanted-host" as const,
                  host,
                  effects: effects.value,
              })
            : ok({ kind: "equipped-host" as const, effects: effects.value });
    }
);

const SET_PREDICATE = /^(.+?) ((?:are|have|get) .+)$/;

/**
 * "<Set> are <types> in addition to their other types[ and have …]" (Ygra,
 * Eater of All; Kudo, King Among Bears; Ragost, Deft Gastronaut). CR 205.1b:
 * the types are ADDED. A set whose types are replaced is another form.
 *
 * CR 613.6 — the effect goes on applying to the set it started with, so a set
 * described by what the sentence itself changes ("Noncreature artifacts are
 * creatures …") is refused: the engine asks the set again in each layer.
 */
const setCharacteristicsRule: Rule<StaticClauseIR> = rule(
    "set characteristics",
    (span, rawCtx): RuleResult<StaticClauseIR> => {
        const match = span.match(SET_PREDICATE);
        if (match === null) return fail("not a plural predicate", span);
        if (!match[2]!.includes(" in addition to their other "))
            return fail("no types added to a set (CR 205.1b)", span);
        const subject = match[1]!;
        const filter = subject.startsWith(OTHER_PREFIX)
            ? readOtherSubject(subject, "materialised", "admitted")
            : readSubject(subject, "materialised", "admitted");
        if (!filter.ok) return filter;
        const printed = filter.value.types ?? [];
        const types = typeof printed === "string" ? [printed] : printed;
        const effects = readCharacteristicPredicates(
            match[2]!,
            {
                printed: subject,
                ...(types.length === 1 ? { type: types[0] as CardType } : {}),
            },
            rawCtx as ParseContext
        );
        if (effects === undefined)
            return fail("no predicate names a characteristic", span);
        if (!effects.ok) return effects;
        const excluded = [
            filter.value.excludeTypes ?? [],
            filter.value.excludeSubtypes ?? [],
        ].flat();
        const added = effects.value.flatMap((e): readonly string[] =>
            e.kind === "card-types"
                ? e.add
                : e.kind === "subtypes"
                  ? e.subtypes
                  : []
        );
        if (added.some((word) => (excluded as string[]).includes(word)))
            return fail("a set the sentence itself empties (CR 613.6)", span);
        return ok({
            kind: "set-characteristics" as const,
            filter: filter.value,
            effects: effects.value,
        });
    }
);

const SET_COLORLESS = /^(.+) are colorless$/;

/** CR 109.2a / 109.2b — the subject naming every object in every zone: cards
 *  outside the battlefield, spells on the stack, and permanents. */
const EVERY_OBJECT =
    "All cards that aren't on the battlefield, spells, and permanents";

/**
 * "<Set> are colorless" (Thran Lens, Ghostflame Sliver) and its every-object
 * subject (Mycosynth Lattice). CR 105.3: "Effects may also make a colored
 * object become colorless" — a layer-5 colour SET (CR 613.1e) to no colour
 * (CR 105.2c), never "in addition". A described set is read as the anthem
 * subjects are; the every-object subject is read whole, since CR 109.2a /
 * 109.2b lift it off the battlefield and the descriptor grammar names
 * permanents only. A colour word, a tail or a narrower list of zones is
 * another form.
 */
const setColorlessRule: Rule<StaticClauseIR> = rule(
    "set colorless",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(SET_COLORLESS);
        if (match === null) return fail('not "<set> are colorless"', span);
        const subject = match[1]!;
        if (subject === EVERY_OBJECT)
            return ok({ kind: "every-object-color-set" as const, colors: [] });
        const filter = readSubject(subject, "materialised", "admitted");
        if (!filter.ok) return filter;
        return ok({
            kind: "set-characteristics" as const,
            filter: filter.value,
            effects: [{ kind: "colors" as const, mode: "set", colors: [] }],
        });
    }
);

const SPEND_MANA_AS_ANY_COLOR =
    /^(You|Players) may spend mana as though it were mana of any color$/;

/**
 * "You may spend mana as though it were mana of any color" (Chromatic
 * Orrery), "Players may spend …" (Mycosynth Lattice). CR 609.4b: the
 * permission changes only how a cost may be paid; "any color" is the five
 * colours (CR 105.1), so a {C} pip still wants colourless mana. "You" is the
 * source's controller (CR 109.5); "Players" is every player. A "to <cost>"
 * tail scopes the permission to one cost and is another form, as are "any
 * type" and a coloured source mana ("white mana as though …").
 */
const spendManaAsAnyColorRule: Rule<StaticClauseIR> = pattern(
    "spend mana as any color",
    SPEND_MANA_AS_ANY_COLOR,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "mana-substitution" as const,
            breadth: "any-color" as const,
            ...(match[1] === "Players"
                ? { grantee: "each-player" as const }
                : {}),
        })
);

/** The plural of each basic land type (CR 305.6), as a set sentence prints it. */
const BASIC_LAND_TYPE_PLURALS: ReadonlyMap<string, string> = new Map([
    ["Plains", "Plains"],
    ["Islands", "Island"],
    ["Swamps", "Swamp"],
    ["Mountains", "Mountain"],
    ["Forests", "Forest"],
]);
const SET_LAND_TYPE = /^(.+) are (\S+)$/;

/**
 * "Nonbasic lands are Mountains" (Blood Moon), "Nonbasic lands are Islands"
 * (Harbinger of the Seas), "Lands you control are Plains". CR 305.7: the
 * lands' land types are SET to that basic land type, and every ability their
 * rules text generated goes with them; the host frame's `land-type-set`
 * effect, over a group. The group is a plural LAND descriptor
 * whose only other words are supertypes or a controller: a group named by a
 * land type ("All Mountains are Plains") is described by what the sentence
 * itself replaces (CR 613.6) and is refused, as is any non-land group.
 */
const setLandTypeRule: Rule<StaticClauseIR> = rule(
    "set land type",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(SET_LAND_TYPE);
        if (match === null) return fail('not "<lands> are <type>"', span);
        const subtype = BASIC_LAND_TYPE_PLURALS.get(match[2]!);
        if (subtype === undefined)
            return fail(
                `"${match[2]}" is not a basic land type (CR 305.6)`,
                match[2]!
            );
        const filter = readSubject(match[1]!, "recomputed");
        if (!filter.ok) return filter;
        const { types, ...rest } = filter.value;
        if (types === undefined || [types].flat().join() !== "Land")
            return fail("a land type set on a group that is not lands", span);
        const extra = Object.keys(rest).find(
            (field) =>
                field !== "supertypes" &&
                field !== "excludeSupertypes" &&
                field !== "controllerRelation"
        );
        if (extra !== undefined)
            return fail(`"${extra}" on a land type set (CR 613.6)`, span);
        return ok({
            kind: "set-characteristics" as const,
            filter: filter.value,
            effects: [{ kind: "land-type-set" as const, subtype }],
        });
    }
);

const PUMP_AND_LOSES = /^gets ([+-]\d+)\/([+-]\d+) and loses (.+)$/;
/** CR 509.1b — the equipped creature's buff and "can't be blocked", whole. */
const PUMP_AND_UNBLOCKABLE = /^gets ([+-]\d+)\/([+-]\d+) and can't be blocked$/;

/**
 * "gets +N/+N and loses <keyword>" — a P/T clause (CR 613.4c, layer 7c) and
 * ONE keyword the creature loses (CR 613.1f, layer 6: an ability-removing
 * effect). `undefined` when the predicate is not this shape, so the ordinary
 * pump-and-grant reader gets it. A list after "loses", "loses all
 * abilities" or a word the keyword vocabulary does not name fails whole.
 */
function readPumpAndLosesKeyword(
    predicate: string,
    /** The whole sentence, the span a refusal names. */
    span: string
): RuleResult<readonly (PumpOrKeywordIR | KeywordRemoveIR)[]> | undefined {
    const match = predicate.match(PUMP_AND_LOSES);
    if (match === null) return undefined;
    const lost = match[3]!;
    const keyword = keywordVocabulary().get(lost.toLowerCase());
    if (keyword === undefined)
        return fail(
            `"loses ${lost}" — not ONE keyword the vocabulary names`,
            span
        );
    if (keyword.status !== "implemented")
        return fail(
            `"loses ${lost}" — the engine does not implement the keyword`,
            span
        );
    return ok([
        {
            kind: "pt-buff" as const,
            power: signedModifier(match[1]!),
            toughness: signedModifier(match[2]!),
        },
        { kind: "keyword-remove" as const, keyword },
    ]);
}

/**
 * "gets +N/+N[ and has <keyword list>]" or "has <keyword list>" — a P/T
 * clause, one keyword list, or both. Any other tail (a quoted ability,
 * "loses", "can't block", "for each …", "as long as …") fails whole.
 */
function readPumpAndKeywords(
    predicate: string,
    subject: string,
    /** The whole sentence, the span a refusal names. */
    span: string
): RuleResult<readonly PumpOrKeywordIR[]> {
    let rest = predicate;
    const effects: PumpOrKeywordIR[] = [];
    const pt = rest.match(HOST_PT);
    if (pt !== null) {
        effects.push({
            kind: "pt-buff",
            power: signedModifier(pt[1]!),
            toughness: signedModifier(pt[2]!),
        });
        rest = pt[3] ?? "";
    }
    if (rest.length > 0) {
        if (!rest.startsWith("has ") || QUOTED_GRANT.test(rest))
            return fail(
                `"${rest}" is not an effect this frame reads on ${subject}`,
                span
            );
        const keywords = readGrantedKeywords(rest.slice("has ".length));
        if (!keywords.ok) return keywords;
        // CR 702.8a — flash functions in the zones a card is played from: a
        // permanent on the battlefield that "has flash" gains nothing, so
        // "this creature has flash as long as …" is about the card elsewhere.
        if (keywords.value.some((k) => k.ability === "flash"))
            return fail("flash does nothing on the battlefield", span);
        for (const keyword of keywords.value)
            effects.push({ kind: "keyword-grant", keyword });
    }
    return ok(effects);
}

// ── Frame: a static ability behind max speed (CR 702.178a) ────────────────

const MAX_SPEED_HEAD = /^Max speed \u2014 (.+)$/;
const SELF_PREDICATE = /^(.+?) ((?:gets|has) .+)$/;
const SELF_AND_OTHERS = /^(.+?) (has .+?) and (other .+ have .+)$/;

/**
 * CR 702.178a — "Max speed — <static ability>". Max speed is a keyword, not
 * an ability word: the ability behind it exists only as long as its
 * controller's speed is 4, so the head survives as the effects' condition.
 * Three bodies:
 *  - the permanent's own buff and keywords — "This creature gets +1/+1 and
 *    has menace" (Walking Sarcophagus, Swiftwing Assailant);
 *  - its own keywords and a grant to a set — "Tsagan has deathtouch and other
 *    creatures you control have first strike" (Tsagan, Raider Warlord);
 *  - any other static clause the grammar reads — "Spells you cast cost {1}
 *    less to cast" (Racers' Scoreboard).
 * Whether the clause's effects CAN be gated is lowering's question
 * (`lowerMaxSpeed`): a clause that reads but has no condition slot fails
 * there, rather than shipping ungated.
 */
const maxSpeedStaticRule: Rule<StaticClauseIR> = rule(
    "max speed static",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const head = span.match(MAX_SPEED_HEAD);
        if (head === null) return fail('not "Max speed — <static>"', span);
        const body = head[1]!;
        const mixed = body.match(SELF_AND_OTHERS);
        if (mixed !== null && isSelfPhrase(uncapitalise(mixed[1]!))) {
            const effects = readPumpAndKeywords(
                mixed[2]!,
                "the permanent itself",
                span
            );
            if (!effects.ok) return effects;
            const others = staticClauseRule.run(capitalise(mixed[3]!), ctx);
            if (!others.ok) return fail(others.reason, span);
            return ok({
                kind: "max-speed" as const,
                effects: effects.value,
                others: [others.value],
            });
        }
        const self = body.match(SELF_PREDICATE);
        if (self !== null && isSelfPhrase(uncapitalise(self[1]!))) {
            const effects = readPumpAndKeywords(
                self[2]!,
                "the permanent itself",
                span
            );
            if (!effects.ok) return effects;
            return ok({
                kind: "max-speed" as const,
                effects: effects.value,
                others: [],
            });
        }
        // A body the static grammar cannot read fails with no trace of its
        // own: most "Max speed —" lines are triggers or activations, read by
        // their own slots, and an inner static trace would win their blame.
        const inner = staticClauseRule.run(body, ctx);
        if (!inner.ok) return fail(inner.reason, span);
        return ok({
            kind: "max-speed" as const,
            effects: [],
            others: [inner.value],
        });
    }
);

// ── Frame: an additional land play (CR 305.2) ───────────────────────────────

/**
 * "You may play an additional land on each of your turns." (Exploration) /
 * "You may play two additional lands on each of your turns." (Azusa, Lost but
 * Seeking). CR 305.2: a player can normally play one land per turn; effects can
 * raise the number, here by the count the sentence names — the bounded
 * analogue of an unlimited allowance. Its neighbours ("As long as you
 * control another Elf, …", "N+ | …") add a condition the engine encoding has
 * no place for and stay refused by the anchored regex.
 */
const EXTRA_LAND_DROP =
    /^You may play (?:an additional land|(two) additional lands) on each of your turns$/;

const extraLandDropRule: Rule<StaticClauseIR> = pattern(
    "additional land play",
    EXTRA_LAND_DROP,
    (match, span): RuleResult<StaticClauseIR> => {
        const count = match[1] === undefined ? 1 : readNumberWord(match[1]);
        if (count === null) return fail(`"${match[1]}" is not a count`, span);
        return ok({ kind: "extra-land-drop" as const, count });
    }
);

// ── Frame: the library-top reveal (CR 401.5) ──────────────────────────────

/**
 * "Play with the top card of your library revealed." (Goblin Spy, Courser of
 * Kruphix.) CR 401.5: an effect tells a player to play with the top card of
 * their library revealed. The sentence is the whole clause; the opponent
 * variants ("Your opponents play with…") and the companion "you may look at"
 * permission name a different audience or effect and stay refused by the
 * anchored match.
 */
const REVEAL_LIBRARY_TOP = "Play with the top card of your library revealed";

const revealLibraryTopRule: Rule<StaticClauseIR> = rule(
    "library top reveal",
    (span): RuleResult<StaticClauseIR> =>
        span === REVEAL_LIBRARY_TOP
            ? ok({ kind: "reveal-library-top" as const })
            : fail("not the library-top reveal template", span)
);

// ── Frame: the opponents' revealed hands (CR 701.18c) ─────────────────────

/**
 * "Your opponents play with their hands revealed." (Telepathy, Seer's
 * Vision.) CR 701.18c: "play" here means play the game, so the clause is a
 * continuous instruction for as long as the source is on the battlefield;
 * CR 402.3 is the rule it overrides — a player cannot otherwise look at
 * another player's hand. The sentence is the whole clause; "Players play
 * with their hands revealed" and "Play with your hand revealed" name another
 * audience and stay refused by the exact match.
 */
const REVEAL_OPPONENTS_HANDS = "Your opponents play with their hands revealed";

const revealOpponentsHandsRule: Rule<StaticClauseIR> = rule(
    "opponents hands reveal",
    (span): RuleResult<StaticClauseIR> =>
        span === REVEAL_OPPONENTS_HANDS
            ? ok({ kind: "reveal-hands" as const, scope: "opponents" as const })
            : fail("not the opponents-hands reveal template", span)
);

/**
 * "You may look at the top card of your library any time." (Sphinx of Jwar
 * Isle, Mystic Forge.) CR 401.5: an effect may say that a player may look at
 * the top card of their library — the private half of the reveal above, read
 * live off the battlefield and shown to the controller alone. The sentence is
 * the whole clause; "Players may look at …" and "You may look at the top
 * card of target player's library" name another audience or library and stay
 * refused by the exact match.
 */
const LOOK_AT_LIBRARY_TOP =
    "You may look at the top card of your library any time";

const lookAtLibraryTopRule: Rule<StaticClauseIR> = rule(
    "library top look",
    (span): RuleResult<StaticClauseIR> =>
        span === LOOK_AT_LIBRARY_TOP
            ? ok({ kind: "look-at-library-top" as const })
            : fail("not the library-top look template", span)
);

// ── Frame: play lands from the graveyard (CR 305.1) ────────────────────────

/**
 * "You may play lands from your graveyard." (Crucible of Worlds, Ramunap
 * Excavator.) CR 305.1 lets a player play a land card from their hand; this
 * permission lifts that zone to the controller's own graveyard, unlimited and
 * player-wide, as the engine's one graveyard play permission record (ADR
 * 0093). The once-per-turn and "cast spells" variants ("During each of your
 * turns, you may play a land and cast a permanent spell … from your
 * graveyard", Muldrotha) carry gates and a cast half this exact match does
 * not read, and stay refused.
 */
const GRAVEYARD_LAND_PLAY = "You may play lands from your graveyard";

const graveyardLandPlayRule: Rule<StaticClauseIR> = rule(
    "graveyard land play",
    (span): RuleResult<StaticClauseIR> =>
        span === GRAVEYARD_LAND_PLAY
            ? ok({ kind: "graveyard-land-play" as const })
            : fail("not the graveyard land-play template", span)
);

// ── Frame: play lands and cast spells from the graveyard (CR 601.3) ────────

/**
 * "You may play lands and cast spells from your graveyard." (Yawgmoth's
 * Agenda.) The land half is the frame above (CR 305.1); the cast half adds the
 * permission CR 601.3 asks for, any castable spell, for its normal costs.
 * Both halves land in the one graveyard play permission record (ADR 0093),
 * unlimited and ungated. "this turn" (a turn-scoped grant), a class of spell
 * or another player differs from the exact match and stays refused.
 */
const GRAVEYARD_LAND_PLAY_AND_CAST =
    "You may play lands and cast spells from your graveyard";

const graveyardLandPlayAndCastRule: Rule<StaticClauseIR> = rule(
    "graveyard land play and cast",
    (span): RuleResult<StaticClauseIR> =>
        span === GRAVEYARD_LAND_PLAY_AND_CAST
            ? ok({
                  kind: "graveyard-cast" as const,
                  permission: { actions: ["play-land", "cast"] },
              })
            : fail("not the graveyard land-play-and-cast template", span)
);

// ── Frame: cast this card from your graveyard (CR 601.3) ───────────────────

/**
 * "You may cast this card from your graveyard." (Hogaak, Arisen Necropolis;
 * behind "Max speed —", Lightwheel Enhancements.) CR 601.3 — a rule or effect
 * must allow the cast; this one is the card's own, a static ability that
 * functions from its owner's graveyard (CR 113.6b) and licenses the cast for
 * the card's normal cost. Every rider ("as long as you control a Zombie",
 * "by paying … rather than", "If you do, it enters with …") differs from the
 * exact match and stays refused.
 */
const CAST_SELF_FROM_GRAVEYARD = "You may cast this card from your graveyard";

const castSelfFromGraveyardRule: Rule<StaticClauseIR> = rule(
    "cast self from graveyard",
    (span): RuleResult<StaticClauseIR> =>
        span === CAST_SELF_FROM_GRAVEYARD
            ? ok({ kind: "cast-self-from-graveyard" as const })
            : fail("not the cast-from-your-graveyard template", span)
);

// ── Frame: the turn-scoped opponent cast lock (CR 601.3) ───────────────────

/**
 * "Your opponents can't cast spells during your turn." (Tidal Barracuda,
 * Voice of Victory, Dragonlord Dromoka.) CR 601.3: a player can begin to cast
 * a spell only if no effect prohibits it; this one prohibits every opponent of
 * the source's controller while that controller is the active player (CR
 * 102.1). A class of spell ("can't cast noncreature spells"), another window
 * ("during combat") or another caster ("Players can't …") differs from the
 * exact match and stays refused.
 */
const OPPONENTS_CANT_CAST_DURING_YOUR_TURN =
    "Your opponents can't cast spells during your turn";

const opponentsCantCastDuringYourTurnRule: Rule<StaticClauseIR> = rule(
    "opponent cast lock during your turn",
    (span): RuleResult<StaticClauseIR> =>
        span === OPPONENTS_CANT_CAST_DURING_YOUR_TURN
            ? ok({ kind: "opponents-cant-cast-during-your-turn" as const })
            : fail("not the opponent cast-lock template", span)
);

// ── Frame: the last-spell colour lock (CR 601.3) ───────────────────────────

/**
 * "Players can't cast spells that share a color with the spell most recently
 * cast this turn." (Mana Maze.) CR 601.3: a player can begin to cast a spell
 * only if no effect prohibits it; this one prohibits every player, the
 * source's controller included, from casting a spell with a colour (CR 105.2)
 * in common with the last spell cast this turn, by anyone. Another caster,
 * window, class or relation differs from the exact match and stays refused.
 */
const LAST_SPELL_COLOUR_CAST_LOCK =
    "Players can't cast spells that share a color with the spell most recently cast this turn";

const lastSpellColourCastLockRule: Rule<StaticClauseIR> = rule(
    "last-spell colour cast lock",
    (span): RuleResult<StaticClauseIR> =>
        span === LAST_SPELL_COLOUR_CAST_LOCK
            ? ok({ kind: "last-spell-colour-cast-lock" as const })
            : fail("not the last-spell colour lock template", span)
);

// ── Frame: the per-turn spell cap (CR 601.3) ───────────────────────────────

/**
 * "Each player can't cast more than one spell each turn." (Rule of Law,
 * Arcane Laboratory, Eidolon of Rhetoric, High Noon.) CR 601.3: a player can
 * begin to cast a spell only if no effect prohibits it; this one prohibits
 * every player who has already cast a spell this turn, counting spells cast
 * before the source arrived. CR 101.2: the "can't" outweighs any permission.
 * Another caster ("Your opponents can't …", "Enchanted player can't …") or
 * another count differs from the match and stays refused.
 */
const EACH_PLAYER_ONE_SPELL_PER_TURN =
    "Each player can't cast more than one spell each turn";

/**
 * "You can't cast more than one spell each turn." (Moderation, Yawgmoth's
 * Agenda, Colfenor's Plans.) The same CR 601.3 prohibition, on the source's
 * controller alone ("you", CR 109.5); its opponents cast freely.
 */
const YOU_ONE_SPELL_PER_TURN = "You can't cast more than one spell each turn";

/**
 * The same cap on one class of spells, in its two wordings: "Each player can't
 * cast more than one noncreature spell each turn." (Deafening Silence) and
 * "Each player who has cast a nonartifact spell this turn can't cast additional
 * nonartifact spells." (Ethersworn Canonist). The second names the class twice,
 * and only when both names agree is the spell counted the spell forbidden. The
 * class is the exclusion of ONE card type: a subtype ("non-Phyrexian"), a
 * colour, a positive type or two exclusions stay refused.
 */
const EACH_PLAYER_ONE_CLASS_SPELL_PER_TURN =
    /^Each player can't cast more than one (\S+) spell each turn$/;
const EACH_PLAYER_NO_ADDITIONAL_CLASS_SPELLS =
    /^Each player who has cast an? (\S+) spell this turn can't cast additional \1 spells$/;

/** The one card type a class of spells excludes ("noncreature spells"), and
 *  nothing else about them. */
function readOneExcludedType(named: string): RuleResult<CardType> {
    const filter = readSpellFilter(named);
    if (!filter.ok) return filter;
    const { excludeTypes, ...rest } = filter.value;
    return Object.keys(rest).length > 0 || excludeTypes?.length !== 1
        ? fail(
              "a class of spells other than one excluded card type has no fixture",
              named
          )
        : ok(excludeTypes[0]!);
}

const eachPlayerOneSpellPerTurnRule: Rule<StaticClauseIR> = rule(
    "per-turn spell cap",
    (span): RuleResult<StaticClauseIR> => {
        if (span === EACH_PLAYER_ONE_SPELL_PER_TURN)
            return ok({ kind: "each-player-one-spell-per-turn" as const });
        if (span === YOU_ONE_SPELL_PER_TURN)
            return ok({ kind: "you-one-spell-per-turn" as const });
        const named =
            EACH_PLAYER_ONE_CLASS_SPELL_PER_TURN.exec(span)?.[1] ??
            EACH_PLAYER_NO_ADDITIONAL_CLASS_SPELLS.exec(span)?.[1];
        if (named === undefined)
            return fail("not the per-turn spell cap template", span);
        const excludeType = readOneExcludedType(`${named} spells`);
        if (!excludeType.ok) return excludeType;
        return ok({
            kind: "each-player-one-spell-per-turn" as const,
            excludeType: excludeType.value,
        });
    }
);

// ── Frame: the per-turn draw cap (CR 121.2b) ───────────────────────────────

const PER_TURN_DRAW_CAP =
    /^Each (player|opponent) can't draw more than one card each turn$/;

/**
 * "Each player can't draw more than one card each turn." (Spirit of the
 * Labyrinth) and "Each opponent can't draw more than one card each turn."
 * (Narset, Parter of Veils; Leovold, Emissary of Trest.) CR 121.2b: the cap
 * applies to individual card draws, and CR 101.2 puts it above any instruction
 * to draw. Another player, another count or another window matches neither form
 * and stays refused, as does the flat "Players can't draw cards".
 */
const perTurnDrawCapRule: Rule<StaticClauseIR> = rule(
    "per-turn draw cap",
    (span): RuleResult<StaticClauseIR> => {
        const capped = PER_TURN_DRAW_CAP.exec(span)?.[1];
        if (capped === undefined)
            return fail("not the per-turn draw cap template", span);
        return ok({
            kind: "per-turn-draw-cap" as const,
            players:
                capped === "player" ? ("any" as const) : ("opponent" as const),
            max: 1,
        });
    }
);

// ── Frame: the mana-value cast lock (CR 601.3) ─────────────────────────────

const SPELLS_OF_MANA_VALUE_CANT_BE_CAST =
    /^(.+ spells) with mana value (\d+) or greater can't be cast$/;
const OPPONENTS_CANT_CAST_ABOVE_THEIR_LANDS =
    /^Each opponent can't cast (.+ spells) with mana value greater than the number of lands that player controls$/;

/**
 * "Noncreature spells with mana value 4 or greater can't be cast." (Gaddock
 * Teeg) and "Each opponent can't cast noncreature spells with mana value
 * greater than the number of lands that player controls." (Lavinia, Azorius
 * Renegade.) CR 601.3: a prohibition on beginning to cast a class of spells,
 * bounded by mana value (CR 202.3). The class is the shared spell-class
 * reader's, kept only when it is the exclusion of ONE card type. A lower range
 * ("3 or less"), a parity ("even mana values"), a chosen number or another
 * count ("the number of turns they have begun") matches neither sentence and
 * stays refused, as does an unnamed class or a positive type.
 */
const manaValueCastLockRule: Rule<StaticClauseIR> = rule(
    "mana-value cast lock",
    (span): RuleResult<StaticClauseIR> => {
        const atLeast = SPELLS_OF_MANA_VALUE_CANT_BE_CAST.exec(span);
        const aboveLands = OPPONENTS_CANT_CAST_ABOVE_THEIR_LANDS.exec(span);
        const named = atLeast?.[1] ?? aboveLands?.[1];
        if (named === undefined)
            return fail("not the mana-value cast lock template", span);
        const excludeType = readOneExcludedType(named);
        if (!excludeType.ok) return excludeType;
        return ok({
            kind: "mana-value-cast-lock" as const,
            casters: atLeast ? ("any" as const) : ("opponent" as const),
            excludeType: excludeType.value,
            bound: atLeast
                ? { atLeast: Number(atLeast[2]) }
                : { greaterThan: "lands-caster-controls" as const },
        });
    }
);

// ── Frame: the opponent sorcery-timing lock (CR 601.3) ─────────────────────

/**
 * "Each opponent can cast spells only any time they could cast a sorcery."
 * (Teferi, Time Raveler; Teferi, Mage of Zhalfir; Teferi, Druid of Argoth.)
 * CR 601.3: a player can begin to cast a spell only if no effect prohibits
 * it; this one prohibits every opponent of the source's controller from
 * casting outside the window CR 307.1 gives a sorcery. Another caster ("Each
 * player …"), a class of spell ("… creature spells only …") or another window
 * differs from the exact match and stays refused.
 */
const OPPONENTS_SORCERY_TIMING_LOCK =
    "Each opponent can cast spells only any time they could cast a sorcery";

const opponentsSorceryTimingLockRule: Rule<StaticClauseIR> = rule(
    "opponent sorcery-timing lock",
    (span): RuleResult<StaticClauseIR> =>
        span === OPPONENTS_SORCERY_TIMING_LOCK
            ? ok({ kind: "opponents-sorcery-timing-lock" as const })
            : fail("not the opponent sorcery-timing lock template", span)
);

// ── Frame: the as-enters discard (CR 614.1a) ────────────────────────────────

/**
 * "If this artifact would enter, you may discard a land card instead. If you
 * do, put this artifact onto the battlefield. If you don't, put it into its
 * owner's graveyard." (Mox Diamond.) CR 614.1a: "instead" makes it a
 * replacement effect of the permanent entering, and CR 701.9 defines the
 * discard it offers. Both self references must name THIS object (CR 201.5).
 * The two follow-up sentences are the whole of the replacement — "If you do"
 * is the discard paid, "If you don't" its decline — and a rider other than
 * the graveyard (an exile redirect, a sacrifice) differs from the anchored
 * text and stays refused.
 */
const AS_ENTERS_DISCARD =
    /^If (.+) would enter, you may discard a land card instead\. If you do, put (.+) onto the battlefield\. If you don't, put it into its owner's graveyard$/;

const asEntersDiscardRule: Rule<StaticClauseIR> = pattern(
    "as-enters discard",
    AS_ENTERS_DISCARD,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(match[1]!) || !isSelfPhrase(match[2]!))
            return fail(
                "the discarding permanent is not this object",
                match[0]
            );
        return ok({
            kind: "as-enters-discard" as const,
            filter: { type: "Land" as const },
        });
    }
);

/**
 * "If this land would enter, sacrifice a Forest instead. If you do, put this
 * land onto the battlefield. If you don't, put it into its owner's
 * graveyard." (Heart of Yavimaya.) CR 614.1a makes the "instead" a
 * replacement effect of the entry and CR 701.21a defines the sacrifice. Only
 * a basic land type names the victim: that is the whole printed family, and a
 * broader noun ("a land", "a creature") differs from the anchored text and
 * stays refused. As with the discard form, a rider other than the graveyard
 * on the decline branch stays refused.
 */
const AS_ENTERS_SACRIFICE =
    /^If (.+) would enter, sacrifice an? (Plains|Island|Swamp|Mountain|Forest) instead\. If you do, put (.+) onto the battlefield\. If you don't, put it into its owner's graveyard$/;

const asEntersSacrificeRule: Rule<StaticClauseIR> = pattern(
    "as-enters sacrifice",
    AS_ENTERS_SACRIFICE,
    (match): RuleResult<StaticClauseIR> => {
        if (!isSelfPhrase(match[1]!) || !isSelfPhrase(match[3]!))
            return fail(
                "the sacrificing permanent is not this object",
                match[0]
            );
        return ok({
            kind: "as-enters-sacrifice" as const,
            filter: { subtypes: match[2]! },
        });
    }
);

// ── Frame: the as-enters graveyard exile (CR 614.12a) ──────────────────────

/**
 * "As <self> enters, exile any number of creature cards from your graveyard."
 * (Sutured Ghoul.) CR 614.12a: an "as … enters" clause is a replacement
 * effect, so the exile happens before the permanent exists and the cards it
 * exiles are the linked pile CR 607.2b lets the permanent's other abilities
 * read. Anchored on the whole sentence and on creature cards: another card
 * type, a fixed count ("two creature cards"), or an opponent's graveyard
 * differs from the anchored text and stays refused.
 */
const AS_ENTERS_EXILE_FROM_GRAVEYARD =
    /^As (.+) enters, exile any number of creature cards from your graveyard$/;

const asEntersExileFromGraveyardRule: Rule<StaticClauseIR> = pattern(
    "as enters exile from graveyard",
    AS_ENTERS_EXILE_FROM_GRAVEYARD,
    (match): RuleResult<StaticClauseIR> =>
        isSelfPhrase(uncapitalise(match[1]!))
            ? ok({
                  kind: "as-enters-exile-from-graveyard" as const,
                  filter: { type: "Creature" as const },
              })
            : fail(`"${match[1]}" is not this permanent (CR 109.2)`, match[1]!)
);

// ── Frame: the as-enters copy of a graveyard card (CR 707.2) ───────────────

/**
 * "ChoH'a' — You may have Voq enter as a copy of a creature card in a
 * graveyard, except he's a Klingon Spy in addition to his other types and has
 * menace." CR 614.1c: "enter as a copy" is a replacement effect, so the copy
 * source is chosen before the permanent exists, from every graveyard (CR
 * 707.2). CR 707.9b / CR 707.9a: the except clause's subtypes and keyword join
 * the copiable values. CR 207.2d: the leading flavor word has no rules meaning.
 *
 * Anchored on the whole sentence. The subtypes the clause adds must be the
 * permanent's OWN printed subtypes — the clause keeps what the card is — so a
 * subtype the type line does not print is refused rather than read against a
 * table. "Any creature card", a name or P/T exception, "enter tapped", another
 * pronoun or a second keyword differ from the anchored text and stay refused.
 */
const AS_ENTERS_GRAVEYARD_COPY =
    /^(?:[A-Z][^—{}.,]* — )?You may have (.+) enter as a copy of a creature card in a graveyard, except he's an? ([A-Z][^,]*) in addition to his other types and has (\S+)$/;

const asEntersGraveyardCopyRule: Rule<StaticClauseIR> = rule(
    "as enters copy of a graveyard card",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(AS_ENTERS_GRAVEYARD_COPY);
        if (match === null)
            return fail("not an as-enters graveyard copy", span);
        if (!isSelfPhrase(match[1]!))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        const subtypes = match[2]!.split(" ");
        const own = (ctx as ParseContext).typeLine.subtypes;
        if (
            subtypes.length !== own.length ||
            subtypes.some((s, i) => s !== own[i])
        )
            return fail(
                "the except clause names subtypes the card does not print",
                match[2]!
            );
        const keyword = keywordVocabulary().get(match[3]!);
        if (keyword === undefined || keyword.status !== "implemented")
            return fail(
                `"${match[3]}" is not an implemented keyword (CR 702.1)`,
                match[3]!
            );
        return ok({
            kind: "as-enters-graveyard-copy" as const,
            additionalSubtypes: subtypes,
            additionalKeyword: keyword.ability,
        });
    }
);

// ── Frame: the mana-capped as-enters copy (CR 707.2) ───────────────────────

/**
 * "You may have this creature enter as a copy of any creature on the
 * battlefield with mana value less than or equal to the amount of mana spent to
 * cast this creature, except it's a Bird in addition to its other types and it
 * has flying." (Mockingbird.) CR 614.1c: "enter as a copy" is a replacement
 * effect, chosen before the permanent exists (CR 707.2). CR 400.7d: the cap
 * reads the mana spent to cast the spell this permanent was — 0 when it was not
 * cast. CR 707.9b: the except clause's subtype and keyword join the copiable
 * values.
 *
 * Anchored on the whole sentence. One creature subtype, one implemented
 * keyword; the cap names this creature's own cast. A cap read off another
 * object, "other creature types", a second keyword or a quoted ability differ
 * from the anchored text and stay refused.
 */
const AS_ENTERS_MANA_CAPPED_COPY =
    /^You may have (.+) enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast this creature, except it's an? ([A-Z][a-z]+) in addition to its other types and it has (\S+)$/;

const asEntersManaCappedCopyRule: Rule<StaticClauseIR> = rule(
    "as enters copy capped by mana spent",
    (span): RuleResult<StaticClauseIR> => {
        const match = span.match(AS_ENTERS_MANA_CAPPED_COPY);
        if (match === null)
            return fail("not a mana-capped as-enters copy", span);
        if (!isSelfPhrase(match[1]!))
            return fail(
                `"${match[1]}" is not this permanent (CR 109.2)`,
                match[1]!
            );
        if (!CREATURE_SUBTYPES.has(match[2]!))
            return fail(
                `"${match[2]}" is not a creature type (CR 205.3m)`,
                match[2]!
            );
        const keyword = keywordVocabulary().get(match[3]!);
        if (keyword === undefined || keyword.status !== "implemented")
            return fail(
                `"${match[3]}" is not an implemented keyword (CR 702.1)`,
                match[3]!
            );
        return ok({
            kind: "as-enters-mana-capped-copy" as const,
            additionalSubtype: match[2]!,
            additionalKeyword: keyword.ability,
        });
    }
);

// ── Frame: the static damage prevention (CR 615.1a) ─────────────────────────

/** The parties one phrase names, and the noun of an "enchanted <noun>". */
interface DamagePartiesIR {
    readonly parties: readonly DamageParty[];
    readonly host?: HostNoun;
}

const DAMAGE_HOST = new RegExp(`^enchanted (${HOST_NOUN_ALTERNATION})$`);
const YOU_AND = "you and ";

/** CR 611.3a — "[other] <plural descriptor>": a set read as the damage would
 *  be dealt, so a combat role is live ("attacking creatures you control"). */
function readDamageGroup(span: string): RuleResult<DamageParty> {
    const filter = readOtherSubject(capitalise(span), "recomputed");
    if (!filter.ok) return filter;
    const unread = Object.keys(filter.value).find(
        (field) => !DAMAGE_PARTY_FILTER_FIELDS.has(field)
    );
    if (unread !== undefined)
        return fail(`"${unread}" is not a field a damage party reads`, span);
    return ok({ kind: "permanents" as const, filter: filter.value });
}

/**
 * Who a static prevention names: "you", the permanent itself, the enchanted or
 * equipped creature, a group, or "you and <group>". One reader for the damage
 * dealt TO them and the damage dealt BY them.
 */
function readDamageParties(
    span: string,
    ctx: RuleContext
): RuleResult<DamagePartiesIR> {
    if (span === "you") return ok({ parties: [{ kind: "you" }] });
    if (isSelfPhrase(span)) return ok({ parties: [{ kind: "self" }] });
    const enchanted = span.match(DAMAGE_HOST);
    if (enchanted !== null)
        return ok({
            parties: [{ kind: "host" }],
            host: HOST_NOUNS.get(enchanted[1]!)!,
        });
    if (span === "equipped creature")
        return (ctx as ParseContext).typeLine.subtypes.includes("Equipment")
            ? ok({ parties: [{ kind: "host" }] })
            : fail(
                  '"equipped creature" on a card that is not an Equipment (CR 301.5)',
                  span
              );
    const withYou = span.startsWith(YOU_AND);
    const group = readDamageGroup(withYou ? span.slice(YOU_AND.length) : span);
    if (!group.ok) return group;
    return ok({
        parties: withYou ? [{ kind: "you" }, group.value] : [group.value],
    });
}

const DAMAGE_PREVENTION =
    /^Prevent all (?:(combat|noncombat) )?damage that would be dealt (to and dealt by|to|by) (.+)$/;

/**
 * "Prevent all [combat | noncombat] damage that would be dealt to <parties>",
 * "… by <parties>", "… to and dealt by <parties>." (Crystal Barricade,
 * Cho-Manno, Dolmen Gate, Demonic Torment, Fog Bank.) CR 615.1a: "prevent"
 * makes it a prevention effect; CR 611.3a: it applies to whatever its text
 * indicates as the damage would be dealt. The party reader refuses every
 * neighbour by reading the phrase whole: a duration ("… this turn"), a source
 * filter behind the recipient ("… by sources you don't control"), a target.
 * A player deals no damage by this wording, so "by you" is refused. A GROUP as
 * the source is read for combat damage alone: the engine names a group's
 * member by the permanent on the battlefield, which a source of noncombat
 * damage may have left (CR 608.2h).
 */
const damagePreventionRule: Rule<StaticClauseIR> = rule(
    "static damage prevention",
    (span, ctx): RuleResult<StaticClauseIR> => {
        const match = span.match(DAMAGE_PREVENTION);
        if (match === null)
            return fail(
                'not "Prevent all damage that would be dealt to | by <whom>"',
                span
            );
        const damage = match[1] as "combat" | "noncombat" | undefined;
        const direction = match[2]!;
        const read = readDamageParties(match[3]!, ctx);
        if (!read.ok) return read;
        const { parties, host } = read.value;
        const by = direction !== "to";
        if (by && parties.some((party) => party.kind === "you"))
            return fail('"dealt by you" names no source of damage', span);
        if (
            by &&
            damage !== "combat" &&
            parties.some((party) => party.kind === "permanents")
        )
            return fail(
                "a group's noncombat damage: a source may have left the battlefield",
                span
            );
        return ok({
            kind: "damage-prevention" as const,
            ...(damage !== undefined ? { damage } : {}),
            ...(direction !== "by" ? { to: parties } : {}),
            ...(by ? { by: parties } : {}),
            ...(host !== undefined ? { host } : {}),
        });
    }
);

// ── Frame: a targeting keyword on the player (CR 702.11c, CR 702.18a) ──────

const PLAYER_KEYWORD =
    /^You(?: and (.+)|, (.+), and (.+))? have (shroud|hexproof)$/;

/**
 * "You have hexproof." (Leyline of Sanctity), "You have shroud." (Ivory Mask),
 * "You and Humans you control have hexproof." (Sigarda, Heron's Grace), "You,
 * planeswalkers you control, and other creatures you control have hexproof."
 * (Shalai, Voice of Plenty). CR 702.11c / 702.18a: the keyword on a PLAYER is
 * its own rule, so the player is the bearer and no permanent stands for them;
 * each group beside them is granted the same keyword (CR 702.11b). The
 * controller only: "Players have shroud" and "Your opponents have hexproof"
 * name other holders. "Hexproof from <quality>" and protection are other
 * keywords, whose static form on a player no engine gate reads.
 */
const playerKeywordRule: Rule<StaticClauseIR> = pattern(
    "player keyword",
    PLAYER_KEYWORD,
    (match): RuleResult<StaticClauseIR> => {
        const keyword = keywordVocabulary().get(match[4]!);
        if (keyword === undefined)
            return fail(`no "${match[4]}" keyword to give a player`, match[4]!);
        const printed =
            match[1] !== undefined
                ? [match[1]]
                : match[2] !== undefined
                  ? [...match[2].split(", "), match[3]!]
                  : [];
        const groups: PermanentFilter[] = [];
        for (const group of printed) {
            const filter = readOtherSubject(
                capitalise(group),
                "materialised",
                "admitted"
            );
            if (!filter.ok) return filter;
            groups.push(filter.value);
        }
        return ok({ kind: "player-keyword" as const, keyword, groups });
    }
);

// ── Frame: opponents can't cause you to … (CR 101.2) ───────────────────────

/**
 * "Spells and abilities your opponents control can't cause you to sacrifice
 * permanents." (Sigarda, Host of Herons; Tajuru Preserver), "… to discard
 * cards or sacrifice permanents." (Tamiyo, Collector of Tales). CR 101.2: the
 * "can't" wins over the effect directing the action, so that part of the
 * opponent's spell does nothing. Anchored on the whole sentence: only the two
 * printed action lists, so another source ("Triggered abilities you control"),
 * another action ("exile", "search their library") or a narrower object
 * ("creature tokens") refuses.
 */
const opponentsCantCauseRule: Rule<StaticClauseIR> = pattern(
    "opponents can't cause you to",
    /^Spells and abilities your opponents control can't cause you to (discard cards or )?sacrifice permanents$/,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "opponents-cant-cause" as const,
            actions:
                match[1] === undefined
                    ? (["sacrifice"] as const)
                    : (["discard", "sacrifice"] as const),
        })
);

// ── Frame: the each-player life-gain lock (CR 119.7) ───────────────────────

/**
 * "Players can't gain life." (Giant Cindermaw, Rampaging Ferocidon, Leyline
 * of Punishment, Sunspine Lynx.) CR 119.7: a player who can't gain life gains
 * none, and a replacement of that gain does nothing; CR 611.3a: a static
 * ability's effect applies at any given moment to whatever its text
 * indicates, so the lock holds exactly while the source does. Every player,
 * the source's controller included. Another holder ("Your opponents …",
 * "Enchanted player …"), a duration ("… this turn", a one-shot effect) or a
 * second rule ("… or remove poison counters") differs from the exact match
 * and stays refused.
 */
const PLAYERS_CANT_GAIN_LIFE = "Players can't gain life";

const playersCantGainLifeRule: Rule<StaticClauseIR> = rule(
    "players can't gain life",
    (span): RuleResult<StaticClauseIR> =>
        span === PLAYERS_CANT_GAIN_LIFE
            ? ok({ kind: "players-cant-gain-life" as const })
            : fail("not the each-player life-gain lock template", span)
);

// ── Frame: the game-wide prevention lock (CR 615.12) ───────────────────────

/**
 * "Damage can't be prevented." (Leyline of Punishment, Sunspine Lynx,
 * Everlasting Torment, Spider-Punk.) CR 615.12: unpreventable damage passes
 * every applicable prevention effect, and an existing shield is not reduced by
 * it; CR 611.3a: a static ability's effect applies at any given moment to
 * whatever its text indicates, so the lock holds exactly while the source
 * does. Every source, every recipient, combat or not. A duration ("… this
 * turn", Stomp's one-shot), a scoped subject ("Combat damage …", "Damage that
 * would be dealt by …") or a second clause ("… or redirected") differs from
 * the exact match and stays refused.
 */
const DAMAGE_CANT_BE_PREVENTED = "Damage can't be prevented";

const damageCantBePreventedRule: Rule<StaticClauseIR> = rule(
    "damage can't be prevented",
    (span): RuleResult<StaticClauseIR> =>
        span === DAMAGE_CANT_BE_PREVENTED
            ? ok({ kind: "damage-cant-be-prevented" as const })
            : fail("not the game-wide prevention lock template", span)
);

// ── Frame: no maximum hand size (CR 402.2) ──────────────────────────────────

/**
 * "You have no maximum hand size." (Reliquary Tower, Spellbook, Thought
 * Vessel.) "Players have no maximum hand size." (Anvil of Bogardan, Folio of
 * Fancies.) CR 402.2: each player has a maximum hand size, normally seven,
 * and discards down to it as part of their cleanup step (CR 514.1); this
 * clause removes the cap for its holders. Only the two holders the corpus
 * prints are read: a numeric cap ("Your maximum hand size is N"), a raise
 * ("is increased by N"), and the compound "… and don't lose the game for …"
 * differ from the anchored text and stay refused.
 */
const NO_MAXIMUM_HAND_SIZE = /^(You|Players) have no maximum hand size$/;

const noMaximumHandSizeRule: Rule<StaticClauseIR> = pattern(
    "no maximum hand size",
    NO_MAXIMUM_HAND_SIZE,
    (match): RuleResult<StaticClauseIR> =>
        ok({
            kind: "no-maximum-hand-size" as const,
            holders:
                match[1] === "You"
                    ? ("controller" as const)
                    : ("each-player" as const),
        })
);

// ── Frame: no loss for 0 or less life (CR 104.3b) ──────────────────────────

/**
 * "You don't lose the game for having 0 or less life." (Georgiou, Terran
 * Emperor, Lich, Phyrexian Unlife.) It switches off ONE way of losing, the
 * state-based action of CR 704.5a: poison, an empty library and an effect that
 * says a player loses still apply. Read whole, so its neighbours stay refused:
 * "You can't lose the game" (every way of losing), a condition in front ("As
 * long as …, you don't lose …") and the compound "You have no maximum hand size
 * and don't lose …".
 */
const ZERO_LIFE_LOSS_EXEMPTION =
    /^You don(?:'|’)t lose the game for having 0 or less life$/;

const zeroLifeLossExemptionRule: Rule<StaticClauseIR> = pattern(
    "zero life loss exemption",
    ZERO_LIFE_LOSS_EXEMPTION,
    (): RuleResult<StaticClauseIR> =>
        ok({ kind: "zero-life-loss-exemption" as const })
);

// ── Frame: the legend rule doesn't apply (CR 704.5j) ───────────────────────

/**
 * "The "legend rule" doesn't apply to creatures you control." (Council of
 * Reeds.) CR 704.5j: the state-based action that has a player keep one of
 * several same-name legendary permanents; this clause leaves the named set out
 * of it. Read whole: the unqualified sentence (Mirror Gallery) and every other
 * subject ("permanents you control", "tokens you control", "Slivers you
 * control", "commanders you control") are their own gap keys, refused until a
 * card earns their fixture.
 */
const CREATURE_LEGEND_RULE_EXEMPTION =
    'The "legend rule" doesn\'t apply to creatures you control';

const legendRuleExemptionRule: Rule<StaticClauseIR> = rule(
    "legend rule exemption",
    (span): RuleResult<StaticClauseIR> =>
        span === CREATURE_LEGEND_RULE_EXEMPTION
            ? ok({
                  kind: "legend-rule-exemption" as const,
                  filter: {
                      types: ["Creature"],
                      controllerRelation: "you" as const,
                  },
              })
            : fail("not the legend-rule exemption sentence", span)
);

// ── Frame: flash permission with an off-timing sacrifice (CR 702.8a) ───────

/**
 * The Mirage/Visions template, whole: "You may cast this spell as though it
 * had flash. If you cast it any time a sorcery couldn't have been cast, the
 * controller of the permanent it becomes sacrifices it at the beginning of
 * the next cleanup step." (Spider Climb, Parapet, Necromancy.) Two sentences,
 * ONE ability: the permission (CR 702.8a's "any time you could cast an
 * instant", granted without the keyword) and the price of using it, keyed on
 * the timing USED (CR 307.1 — when a sorcery could have been cast), with a
 * CR 603.7a delayed sacrifice at the cleanup step (CR 514.3a). The first
 * sentence alone (Rout's "as though it had flash" with a surcharge) and an
 * end-step or "destroy" variant differ from the anchored text and stay
 * refused.
 */
const FLASH_CAST_CLEANUP_SACRIFICE =
    "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step";

const flashCastCleanupSacrificeRule: Rule<StaticClauseIR> = rule(
    "flash cast cleanup sacrifice",
    (span): RuleResult<StaticClauseIR> =>
        span === FLASH_CAST_CLEANUP_SACRIFICE
            ? ok({ kind: "flash-cast-cleanup-sacrifice" as const })
            : fail("not the flash-cast cleanup-sacrifice template", span)
);

// ── The clause ─────────────────────────────────────────────────────────────

export const staticClauseRule: Rule<StaticClauseIR> = subGrammar(
    STATIC_CLAUSE,
    oneOf(STATIC_CLAUSE, [
        anthemRule,
        keywordGrantRule,
        basePtSetRule,
        quotedGrantRule,
        spellsCantBeCounteredRule,
        graveyardKeywordGrantRule,
        fullTextEffectRule,
        costModifierRule,
        speedCostReductionRule,
        nonHandCastCostReductionRule,
        domainSelfCostReductionRule,
        controlsSelfCostReductionRule,
        targetsSelfCostReductionRule,
        nthSpellCostReductionRule,
        ownedCardsSelfCostReductionRule,
        turnTallySelfCostReductionRule,
        aggregateSelfCostReductionRule,
        optionalCostReductionRule,
        flashSurchargeRule,
        loyaltyActivationAllowanceRule,
        offTurnCostModifierRule,
        abilityCostModifierRule,
        attackManaTaxRule,
        attackProhibitionRule,
        activationLockRule,
        triggerSuppressionRule,
        castPermissionRule,
        entersTappedPlain,
        entersTappedWithCounters,
        entersTappedUnlessPayLife,
        entersTappedUnlessBehold,
        entersTappedUnlessControls,
        entersTappedIfControlsMore,
        entersTappedIfNotYourTurn,
        entersPrepared,
        cantBeCounteredRule,
        beginOnBattlefieldRule,
        canBeYourCommanderRule,
        anyNumberOfCopiesRule,
        entersWithCounters,
        entersWithCountedRule,
        entersWithCountersIfOpponentLostLife,
        entersWithCountersIfCast,
        asEntersChooseCreatureType,
        asEntersChooseCardName,
        asEntersChooseOpponent,
        asEntersChooseColor,
        asEntersChooseColorAndOpponent,
        entersTappedChooseColor,
        chosenNameSpellsCantBeCast,
        chosenNameActivationLock,
        kickedEntersWithRule,
        kickedEntersWithDiscardedMvRule,
        entersWithEachKickRule,
        doesNotUntapRule,
        selfMinimumBlockersRule,
        selfCantBlockRule,
        selfCantBlockUnlessMoreCreaturesRule,
        selfBlocksOnlyFlyersRule,
        selfCantAttackUnlessMoreCreaturesRule,
        selfCantAttackUnlessDefenderControlsRule,
        selfAttackRequirementRule,
        selfEvasionByGroupRule,
        selfCantBeBlockedRule,
        setDoesNotUntapRule,
        landUntapCapRule,
        nonManaAbilityLandLockRule,
        counterMarkedLockRule,
        skipUntapStepsRule,
        setEntersTappedRule,
        landsEnterUntappedRule,
        additionalEntryCountersRule,
        targetChoiceRequirementRule,
        skipDrawStepRule,
        optionalDrawSkipRule,
        extraLandDropRule,
        revealLibraryTopRule,
        revealOpponentsHandsRule,
        lookAtLibraryTopRule,
        graveyardLandPlayRule,
        graveyardLandPlayAndCastRule,
        graveyardCastForLifeRule,
        castSelfFromGraveyardRule,
        opponentsCantCastDuringYourTurnRule,
        lastSpellColourCastLockRule,
        eachPlayerOneSpellPerTurnRule,
        perTurnDrawCapRule,
        manaValueCastLockRule,
        opponentsSorceryTimingLockRule,
        asEntersDiscardRule,
        asEntersSacrificeRule,
        asEntersExileFromGraveyardRule,
        asEntersGraveyardCopyRule,
        asEntersManaCappedCopyRule,
        playerKeywordRule,
        opponentsCantCauseRule,
        playersCantGainLifeRule,
        damageCantBePreventedRule,
        noMaximumHandSizeRule,
        zeroLifeLossExemptionRule,
        legendRuleExemptionRule,
        playFromLibraryTopRule,
        flashCastCleanupSacrificeRule,
        shuffleFromAnywhereRule,
        damagePreventionCounterRemovalRule,
        damagePreventionRule,
        damageLifeFloorRule,
        drawCountReplacementRule,
        damageBonusReplacementRule,
        damageDoubleReplacementRule,
        tokenCountReplacementRule,
        counterCountReplacementRule,
        counterCountYouPutReplacementRule,
        graveyardExileReplacementRule,
        selfConditionalPumpRule,
        graveyardThresholdStaticRule,
        asLongAsStaticRule,
        selfPumpPerNamesakeRule,
        selfPumpPerCountedSetRule,
        abilityLossPtSetRule,
        chosenTypePumpRule,
        chosenTypeYouControlPumpRule,
        animateManaValueRule,
        basicLandTypesAddRule,
        selfPtCdaCountRule,
        selfPtCdaExiledTotalsRule,
        enchantedHostRule,
        hostColourGatedGrantRule,
        youControlHostRule,
        equippedHostRule,
        hostCharacteristicsRule,
        setLandTypeRule,
        setCharacteristicsRule,
        setColorlessRule,
        spendManaAsAnyColorRule,
        maxSpeedStaticRule,
    ])
);
