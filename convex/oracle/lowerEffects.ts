/**
 * Lowering: effect SENTENCES → `EffectOp[]`, plus the target bookkeeping every
 * ability site shares (CR 601.2c via CR 602.2b / 603.3d, ADR 0045).
 *
 * Extracted from `lowerActivated.ts` when the triggered slot (#2698) became the
 * second consumer: a trigger's body is the SAME sentence list an activated
 * ability's is, and the one piece of cross-sentence bookkeeping in the grammar
 * — target SLOTS — has to be assigned by ONE walk at either site or the index
 * an Op points at drifts from the requirement that declares it.
 *
 * The site-specific parts stayed behind: an activated ability has a cost and
 * CR 602.5 restrictions, a triggered one has a head and a CR 603.4 condition.
 * What is here is exactly what both have.
 */

import {
    lowerTokenAbilityOf,
    type TokenAbilityFields,
} from "./tokenAbilityLowering";
import {
    SOURCE_CHOSEN_X_ON_CAST_REF,
    SOURCE_MANA_SPENT_ON_CAST_REF,
} from "../gre/effects/targetRef";
import {
    lowerUnlessPayment,
    unlessPaymentPrompt,
} from "./grammar/shared/unlessPayment";
import type { PaymentLegIR } from "./grammar/shared/optionalPayment";
import { ARTIFACT_SUBTYPES } from "./grammar/shared/subtypes";
import type {
    EffectObjectSelector,
    EffectOp,
    EffectMoveZone,
    CardSupertype,
    AdditionalCostKeyword,
    CardType,
    Color,
    CostLegs,
    EffectCardFilter,
    EffectCountSpec,
    EffectManaPool,
    EffectChoiceCount,
    EffectPlayerRef,
    EffectPredicate,
    EffectCaptureSource,
    EffectSignedValue,
    EffectTokenSpec,
    DurationSpec,
    EffectValue,
    KickerCost,
    ManaCost,
    TargetRequirement,
} from "../cards/types";
import { CARD_TYPES, PERMANENT_TYPES } from "../cards/types";
import { STARTING_LIFE } from "../gre/constants";
import {
    ADDITIONAL_LAND_DROP_ABILITY,
    GRAVEYARD_LAND_PLAY_ABILITY,
    LAND_SUBTYPE_MANA,
} from "../gre/constants";
import type { PermanentFilter } from "../cards/filters";
import {
    chooseColorEffects,
    colorChoiceModes,
} from "../cards/abilities/chooseColor";
import {
    PROTECTION_QUALITY_NAMES,
    protectionColorModes,
} from "../cards/abilities";
import { landTypeChangeEffects } from "../cards/abilities/chooseLandType";
import { earthbendOps } from "../cards/abilities/earthbend";
import { empowerJaceOps } from "../cards/abilities/empowerJace";
import { adaptOps } from "../cards/abilities/adapt";
import { equipAbility } from "../cards/abilities/equipment";
import { printManaCost } from "./manaCost";
import { learnOps } from "../cards/abilities/learn";
import type {
    GraveyardKindIR,
    KickedRefIR,
    SelfCounterThresholdIR,
} from "./grammar/shared/condition";
import {
    CHOSEN_NUMBER_BINDING,
    type PermanentSweepSelector,
} from "./grammar/shared/massSubject";
import { durationSpec, type DurationIR } from "./grammar/shared/duration";
import {
    capitalise,
    PRONOUN_MARKER,
    uncapitalise,
    type ActedOnCharacteristicIR,
    type ActedOnNounIR,
    type AmountIR,
    type CoinFlipBranchIR,
    type EffectSentenceIR,
    type ReflexiveThisWayIR,
    type SacrificedNoun,
    type LibraryRestIR,
    type LibraryRouteIR,
    type SubjectIR,
} from "./grammar/shared/effectClause";
import {
    announcedSlots,
    isUpToOneTarget,
    targetRequirementFromDescriptor,
    type DescriptorIR,
} from "./grammar/shared/targetFilter";
import {
    ANY_NUMBER,
    ANY_NUMBER_CEILING,
    type FrameChainIR,
    type CreatureQualityIR,
    type ObjectWordIR,
    type GateConditionIR,
    type PlayerStateIR,
    type FrameIR,
    type MoveObjectIR,
    type PairFateIR,
} from "./grammar/shared/verbFrames";
import type {
    AmongPickIR,
    AmongPickSentenceIR,
} from "./grammar/shared/fromAmong";
import type {
    TopCardConditionIR,
    TopCardMoveIR,
} from "./grammar/shared/topCardSentence";
import { SELF_MARKER } from "./normalize";
import type { ThisTurnTriggerIR } from "./grammar/shared/thisTurnTrigger";
import { lowerCreatedTrigger } from "./triggeredAbilityLowering";
import type { ImpulseWindowIR } from "./grammar/shared/impulsePlay";
import type { RemainExiledIR } from "./grammar/shared/remainExiled";
import type { PlayerRefIR } from "./grammar/shared/playerRef";
import type { CountedSetIR } from "./grammar/shared/quantity";
import type {
    CreateDefinedTokenIR,
    CreateEquipmentTokenIR,
    CreatePredefinedTokenIR,
    LinkedExileTokenIR,
    TokenIR,
} from "./grammar/shared/tokenSpec";
import {
    PREDEFINED_TOKEN_SPECS,
    ROLE_TOKEN_SPECS,
} from "../cards/sharedTokens";
import type { ZoneRefIR } from "./grammar/shared/zoneRef";
import type { QuotedAbilityIR } from "./grammar/shared/staticClause";

/**
 * CR 205.4a — "other than basic land cards": a card matches unless it is BOTH
 * a land and basic, which an AND-of-fields filter cannot spell on its own.
 */
const NOT_A_BASIC_LAND: EffectCardFilter = {
    any: [{ excludeType: "Land" }, { excludeSupertype: "Basic" }],
};

/**
 * A lowering step's outcome.
 *
 * Explicitly tagged rather than `T | string`: `playerRef` legitimately RESOLVES
 * to the string `"controller"` (`EffectPlayerRef` is a string union), so a
 * `typeof x === "string"` error check read every "you draw a card" as the
 * failure `"controller"` and made the card unparsed. A union whose success and
 * failure arms share a runtime type cannot be discriminated by that type.
 */
export type Lowered<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly reason: string };

export function lowered<T>(value: T): Lowered<T> {
    return { ok: true, value };
}

export function unlowerable<T>(reason: string): Lowered<T> {
    return { ok: false, reason };
}

/**
 * What the SITE lowering a sentence knows that the sentence itself cannot.
 *
 * Exactly one thing so far, and it is the CR 107.3 one: whether an `{X}` was
 * announced for this effect at all. The grammar reads the word "X" wherever it
 * reads a count word (`readAmount`), because that is a fact about the span;
 * whether the number exists is a fact about the COST, which lives on the card
 * (a spell's `{X}` pip) or on the ability (an activation cost's), never in the
 * sentence. A site that cannot announce an X refuses the sentence rather than
 * lowering it to a number it would have to invent — an `X` folded to 0 is a
 * card that resolves and does nothing, the exact silent shape this compiler
 * exists to refuse.
 */
export interface SiteOptions {
    /** CR 107.3 — the source announces a value for {X} (it has an `{X}` pip). */
    readonly allowX: boolean;
    /**
     * CR 107.3m — the site is its card's OWN enters-the-battlefield trigger
     * and the card's mana cost prints {X}: an X in an amount is the X the
     * spell that became the source was cast with, read off the source
     * permanent (`$source.chosenXOnCast`), never an X this ability announces.
     */
    readonly sourceCastX?: true;
    /**
     * CR 400.7d — the site is its card's OWN enters-the-battlefield trigger:
     * the source is the permanent the spell became, so "the amount of mana
     * spent to cast her" is that spell's. Absent, the phrase is refused.
     */
    readonly sourceEntered?: true;
    /** CR 113.6b — the ability being lowered functions from the graveyard. */
    readonly functionsFromGraveyard?: boolean;
    /**
     * CR 504.1 — the ability triggers at the beginning of its controller's
     * draw step, after the turn-based draw: the one site where "draw N
     * additional cards" names a draw the grammar can place. Absent = the
     * sentence is refused.
     */
    readonly ownDrawStep?: true;
    /**
     * CR 603.7 — the ability triggers during its controller's own turn at a
     * step BEFORE the end step ("at the beginning of combat on your turn"),
     * so "your next end step" is the next end step. Absent, "your next end
     * step" is refused: behind any other head it may be a later turn's.
     */
    readonly ownTurnBeforeEndStep?: true;
    /**
     * CR 107.3f — the binding a `payVariableMana` wrote ("$paid"), set while
     * the effect that FOLLOWS the payment is lowered: there `X` is the amount
     * paid, not an announced value, so `lowerAmount` reads `{ ref }` instead of
     * `{ X: true }` (and the site's own `allowX` is switched off, so a sweep's
     * announced-X path cannot read the wrong X). Absent = no payment is in
     * scope.
     */
    readonly paidBind?: string;
    /**
     * CR 201.5 — the card's PRINTED name, for the display strings a lowering
     * emits (today: a `mayPay` prompt).
     *
     * The same species of site fact as `allowX`: `normalize.ts` replaced the
     * card's own name with `SELF_MARKER` so the GRAMMAR could bind a REFERENT
     * rather than a string, and a sentence span therefore cannot know what to
     * put back. `lowerSpell.ts` makes the argument in full for a mode's picker
     * label — "{self} deals 5 damage" is never valid output, and it shipped on
     * 18 of 34 modal rows before PR #3044's review caught it. A prompt is read
     * by a player exactly as that label is.
     */
    readonly selfName: string;
    /**
     * CR 113.1a — registers an ability granted in quotation marks on the
     * card's `grantTemplates[]` (activated) or `triggeredGrantTemplates[]`
     * (triggered) and returns its template id and which list holds it. Absent = the
     * site cannot carry a granted template, and the sentence is refused.
     */
    readonly grantQuotedAbility?: (quoted: {
        readonly text: string;
        readonly ability: QuotedAbilityIR;
    }) => Lowered<{
        readonly id: string;
        readonly kind: "activated" | "triggered";
    }>;
    /**
     * CR 702.33e — the kicker costs this site's card prints, with their ids.
     *
     * A site fact for the reason `allowX` is one: "If this spell was kicked"
     * is a fact about the sentence, but whether the card HAS a kicker to have
     * been kicked with, and which id "its {1}{U} kicker" names, are facts about
     * the card's kicker line. Absent = the site reads no kicker at all, and a
     * kicked sentence there is refused rather than lowered into a gate that
     * can never open.
     */
    readonly kickers?: readonly KickerCost[];
    /**
     * CR 701.59c — "it" behind an evidence gate names the ONE target
     * the sentence before it announced ("Tap target creature. If evidence was
     * collected, put a stun counter on it."), and behind a conjunction whose
     * first half announced it ("Tap target creature and put a stun counter on
     * it", CR 608.2c). Set only by those two, so every other pronoun after an
     * announced target stays refused.
     */
    readonly pronounNamesAnnouncedTarget?: true;
    /**
     * CR 608.2c — the object the condition in front of this sentence asked
     * about ("If it's an Angel, put two +1/+1 counters on IT"): the nearest
     * antecedent its "it" can have. Set only on a gated sentence of one clause
     * (`gatedSite`), which introduces no nearer object of its own.
     */
    readonly conditionObject?: EffectObjectSelector;
    /**
     * CR 608.2c — the sentence-leading "It" of a sentence right after "Put a
     * +1/+1 counter on a creature you control" names the permanent that pick
     * chose: the sentence is lowered INSIDE the pick's `forEach`, so its "it"
     * is `$each`. Set only by `lowerSentence` on that walk.
     */
    readonly chosenPermanent?: EffectObjectSelector;
    /**
     * CR 608.2c — "those creatures", "them": the member the sentence is being
     * lowered for (`lowerOverGroup` runs it once per member of the set).
     */
    readonly groupMember?: EffectObjectSelector;
    /** CR 601.2c — the same words before a verb that takes a whole announced
     *  group at once ("Return those creatures to their owners' hands"). */
    readonly groupSlots?: readonly EffectObjectSelector[];
    /**
     * What this site's anaphora NAME. "that player" and "that
     * card" are read by the grammar as words; their referent is printed
     * outside the sentence (a trigger head: "each PLAYER'S upkeep", "enchanted
     * creature DIES", issue #4127), so only the site can supply it. Absent =
     * the site introduced no such referent, and a sentence using the word is
     * refused rather than bound to a guess.
     */
    readonly antecedents?: SiteAntecedents;
    /**
     * CR 118.1 + CR 608.2h — the site's activation cost SACRIFICED the source,
     * so the ability's stack item carries the source's last known
     * characteristics (`sacrificeSourceSnapshot`) and "its power" is readable
     * as `{ sacrificed: { read: "power" } }`. Absent = the source is still in
     * play, or was never the cost's victim, and the phrase is refused rather
     * than read off a snapshot that was never written.
     */
    readonly sourceSacrificed?: true;
    /**
     * CR 118.1 + CR 608.2h — the site's activation cost exiled the top card of
     * the controller's library, so the stack item carries that card's last
     * known characteristics (the additional-cost victim snapshot) and "the
     * exiled card's mana value" is readable as
     * `{ sacrificed: { read: "manaValue" } }`. Absent = no such leg: refused.
     */
    readonly costExiledTopCard?: true;
    /**
     * CR 118.1 + CR 608.2h — the site's activation cost sacrificed exactly one
     * creature (chosen, not the source), so the stack item carries its last
     * known characteristics: "the sacrificed creature's power". Absent =
     * refused.
     */
    readonly costSacrificedCreature?: true;
    /**
     * CR 118.1 + CR 608.2h — the site's activation cost sacrificed exactly
     * one permanent (chosen, not the source) matching this filter, and no
     * other leg writes the stack item's one cost-victim snapshot: "the
     * sacrificed artifact's mana value" reads it when the filter names that
     * one type. Absent = refused.
     */
    readonly costSacrificedPermanent?: PermanentFilter;
    /**
     * CR 603.12 + CR 608.2h — the site is the body of a reflexive ability, and
     * these bindings, captured into it, name what its triggering action was
     * done to: the snapshot of the one creature sacrificed ("that creature's
     * power"), the mana value of the one card discarded. Set by
     * `lowerReflexive` only.
     */
    readonly reflexiveObject?: ReflexiveObject;
    /**
     * CR 601.2f + CR 608.2h — the site is a spell whose additional cost
     * sacrifices one permanent matching this filter, so the stack item
     * carries that victim's last known characteristics and "the sacrificed
     * creature's colors" is readable as `{ sacrificed: { read: "colors" } }`
     * when the filter names that one type. Absent = no such cost: refused.
     */
    readonly costSacrificeFilter?: PermanentFilter;
    /**
     * CR 118.8 + CR 608.2h — the site is a spell whose one additional cost is
     * discarding exactly one card, readable as `costVictimMatchesFilter`: the
     * stack item keeps one snapshot of a card given up as a cost.
     */
    readonly costDiscardedCard?: true;
    /**
     * CR 608.2n — the site is a spell's own text (an instant or sorcery
     * resolving), so "shuffle this spell into its owner's library" has a card
     * on the stack to move. Absent = an ability's text: its stack item is no
     * card, and the sentence is refused rather than lowered into a no-op.
     */
    readonly resolvingSpell?: true;
    /**
     * CR 608.2b — the site can carry "This ability still resolves if its
     * target becomes illegal" (`TriggeredAbility.resolvesIfTargetsIllegal`).
     * Absent = it cannot (a spell, an activated ability), and a sentence
     * asking for it is refused rather than lowered into a fizzle.
     */
    readonly resolvesIfTargetsIllegal?: true;
    /**
     * CR 101.4 + CR 102.2 — the sentence is lowered as the body of a fan-out
     * over players (`lowerPlayerFanOut`): "each player" names the member being
     * iterated (`$each`), and "each opponent" the one opponent of the
     * two-player engine. Absent = both phrases stay refused, so a verb whose
     * fan-out has no fixture never folds a symmetrical effect onto one player.
     */
    readonly playerFanOut?: true;
    /** CR 608.2c — inside a fan-out, the member "they" / "their" names. */
    readonly fanOutPlayer?: EffectPlayerRef;
}

/** The referents a site's anaphora may name (see `SiteOptions.antecedents`). */
export interface SiteAntecedents {
    /** "that player". */
    readonly player?: EffectPlayerRef;
    /**
     * CR 110.2 — "its controller" / "that land's controller": the controller
     * of the LAND the head named — the Aura's host tapped for mana
     * (CR 303.4b) or a land entering (CR 603.6a). Set only by those heads.
     */
    readonly landController?: EffectPlayerRef;
    /**
     * CR 106.12 — set only by a tapped-for-mana head: whether the ability's
     * controller is the one who tapped, and the noun "that land | that
     * permanent produced" may call the permanent by (CR 106.1b), absent when
     * the head named neither. "An additional" needs this head.
     */
    readonly tappedForMana?: {
        readonly byController: boolean;
        readonly noun?: "land" | "permanent";
    };
    /** "that opponent" — set only by a head that names an OPPONENT. */
    readonly opponent?: EffectPlayerRef;
    /**
     * CR 506.2 + CR 508.5 — "defending player": the player the source is
     * attacking, set only by a head that is the source's own attack.
     */
    readonly defendingPlayer?: EffectPlayerRef;
    /**
     * CR 607.2a — "the exiled card": this object's linked exile, readable
     * only behind its own leaves-the-battlefield head.
     */
    readonly exiledCard?: true;
    /** CR 400.7d — "if you cast it": the head is ONE permanent entering, the
     *  source or another, whose entry event records its cast. */
    readonly enteredPermanent?: true;
    /** "that much" — the magnitude the head's event carried (CR 120.3). */
    readonly amount?: EffectValue;
    /**
     * "that creature" — the creature the head named: the Aura's host behind
     * "at the beginning of the upkeep of enchanted creature's controller"
     * (CR 303.4b). Absent = the head named no creature.
     */
    readonly creature?: EffectObjectSelector;
    /**
     * CR 608.2h — "that creature's controller" when the head's event names
     * the creature's controller itself (the tap of an Aura's host,
     * `$event.controllerId`): read off the event, so a creature or Aura gone
     * by resolution still names that player. Read only while `creature` is
     * still the head's own host. Absent = the host's live controller.
     */
    readonly creatureController?: EffectPlayerRef;
    /**
     * CR 603.10a + CR 608.2h — "that creature's toughness / power" and "that
     * creature's controller" behind a head whose subject is a creature that
     * DIED ("when enchanted creature dies"): what the death event recorded of
     * it as it left the battlefield, so an Aura or Equipment gone by
     * resolution still reads them. Absent = the head names no dead creature.
     */
    readonly diedCreature?: {
        readonly controller: EffectPlayerRef;
        readonly power: EffectValue;
        readonly toughness: EffectValue;
    };
    /**
     * CR 608.2h — the number of target slots announced BEFORE `creature` was
     * named. Set when the referent is a creature an earlier sentence put onto
     * the battlefield (`SentenceWalk.introduced`): targets announced before
     * that sentence are farther antecedents, one announced after it is the
     * nearer one. Absent = 0, the head's own creature.
     */
    readonly creatureAfterSlots?: number;
    /**
     * CR 608.2h — the head named an `object`, withheld from every sentence
     * after the first (`lowerTriggered.ts`). Not a referent: a marker that a
     * later "that creature" or "it" has the head's object as a second
     * candidate, so binding it to an earlier sentence's object is a guess.
     */
    readonly headNamedObject?: true;
    /**
     * CR 201.5 + CR 608.2h — the object `headNamedObject` marks is the source
     * itself ("When THIS creature enters"), which Oracle text calls "this
     * creature", never "that creature". Read only where that distinction
     * decides the referent (`headNamesAnotherObject`).
     */
    readonly headNamedSource?: true;
    /**
     * CR 303.4f — the creature an "enters" head on ANOTHER permanent fired
     * for: the host "attached to that creature" names. Read only by the
     * Aura-return sentence; the general "that creature" subject keeps its own
     * antecedent (`creature`).
     */
    readonly enteringCreature?: EffectObjectSelector;
    /**
     * CR 603.6a + CR 608.2h — the one object an "enters" head fired on, as a
     * sentence AFTER the first may name it in a condition ("If it's a Spider",
     * "If that land is a Mountain"), with the noun the head calls it by.
     */
    readonly headObject?: {
        readonly object: EffectObjectSelector;
        readonly noun: "creature" | "land" | "permanent";
    };
    /**
     * CR 608.2c — the head's SUBJECT is an object other than the source
     * ("Whenever a creature enters", "When enchanted creature dies"), whether
     * or not the head exposes it as a referent. A later "that creature" may
     * mean it, so binding the word to an announced target is a guess.
     */
    readonly headSubjectIsObject?: true;
    /** "that card" — a card a zone change put into a graveyard (CR 400.7e). */
    readonly card?: EffectObjectSelector;
    /**
     * CR 109.5 + CR 113.6k — "your graveyard" when the ability functions from
     * the graveyard: its source has no controller there, so "your" is the
     * source's OWNER, read off the event that put it there. Absent = the
     * source has a controller, and "your" is that player.
     */
    readonly graveyardOwner?: EffectPlayerRef;
    /**
     * CR 603.2 + CR 608.2h — "that spell": the spell a cast-trigger head
     * named (`$event.spell`, the stack-object field of `SPELL_CAST`).
     */
    readonly spell?: Extract<EffectOp, { op: "counter" }>["target"];
    /**
     * CR 404.1 / 110.2a — "that card" sits in the graveyard of the ability's
     * own controller (the head pins its owner), so putting it onto the
     * battlefield returns it under its owner's control.
     */
    readonly cardOwnedByController?: true;
    /**
     * "it" — the OBJECT the site's own text named before the sentence
     * (CR 608.2h): the source on a head whose subject IS the source, the
     * attacking or blocking creature on a per-creature combat head
     * (CR 508.3a / 509.3a). Absent = the site named no object, and a sentence
     * opening on the pronoun is refused rather than pointed at a guess.
     */
    readonly object?: EffectObjectSelector;
    /**
     * CR 603.10a + CR 122.8 — the head fires on an object LEAVING the
     * battlefield (it dies, leaves, is put into a graveyard from it), so "its
     * counters" / "those counters" name the counters that object left with
     * (`moveCounters`' `{ departed: true }`). Absent = no departure is in
     * scope, and the sentence is refused.
     */
    readonly departed?: true;
}

/** CR 608.2h — true when this site's "it" names the ability's own source. The
 *  one place the selector is read back as an identity rather than used, for
 *  the Op that can only ever act FROM the source (`dealDamage`). */
function pronounIsSource(site: SiteOptions): boolean {
    const object = site.antecedents?.object;
    return (
        object !== undefined &&
        "ref" in object &&
        (object as { ref?: unknown }).ref === "$source"
    );
}

/**
 * CR 400.7 — the subject is the trigger's OWN card ("it", "this creature")
 * and the head put that card into a graveyard (from the library, from the
 * battlefield or from anywhere): a card in a graveyard, `$source`, which the
 * `moveZone` target shape re-finds there by id. Read by every body that
 * moves it (exile, the battlefield, its owner's library); one test per head
 * position pins it (`ownCardFromGraveyard.test.ts`).
 */
function namesOwnCardInGraveyard(
    subject: SubjectIR,
    site: SiteOptions
): boolean {
    if (site.antecedents?.card === undefined) return false;
    return (
        subject.kind === "self" ||
        (subject.kind === "pronoun" && pronounIsSource(site))
    );
}

/** CR 113.8 — the head's card is the source itself, already in the graveyard
 *  the ability fires from (`lowerTriggered.ts`): its controller is its owner. */
function firesFromGraveyard(site: SiteOptions): boolean {
    const card = site.antecedents?.card;
    return (
        card !== undefined &&
        "ref" in card &&
        (card as { ref?: unknown }).ref === "$source"
    );
}

/**
 * CR 601.2d — a divided group's count, without the bound the budget already
 * imposes.
 *
 * Each target must receive at least 1 of the budget, so a fixed total of N
 * cannot be split among more than N targets, and the announcement caps an
 * open count at the total (`announcedTargetCount`). A printed "one, two, or
 * three" over 3 damage is therefore the same announcement as no `max` at all,
 * and is written the way the catalogue writes it (`{ min: 1 }`). A `max`
 * BELOW the budget ("one, two, or three" over 4 damage — Forked Lightning) is
 * a real limit the budget does not impose, and stays.
 */
function dividedCount(
    count: TargetRequirement["count"],
    total: number | "X"
): TargetRequirement["count"] {
    if (typeof count !== "object" || count.max === undefined) return count;
    if (
        typeof count.max === "number" &&
        typeof total === "number" &&
        count.max >= total
    )
        return { min: count.min };
    return count;
}

/**
 * CR 702.33e — the kicked budget of a divided prevention shield's
 * replacement ("prevent the next 6 damage this way instead"), or null when
 * the replacement is any other effect.
 */
function kickedDividedBudget(sentence: EffectSentenceIR): number | null {
    if (!("frames" in sentence) || sentence.frames.length !== 1) return null;
    const frame = sentence.frames[0]!;
    return frame.frame === "preventNextDamageDivided" ? frame.amount : null;
}

/**
 * CR 115.4 + CR 601.2d — the announced group of a divided prevention shield:
 * any number of any targets, the budget split among them (each at least 1, so
 * the announcement caps the count at the budget).
 */
function dividedPreventionGroup(total: number): TargetRequirement {
    return {
        type: "any",
        count: { min: 1 },
        divideAsChosen: { total, kind: "prevent" },
    };
}

/** CR 615.7 — the divided shield itself, expiring with the turn. */
function dividedPreventionOp(total: number): EffectOp {
    return {
        op: "preventDamage",
        mode: "next-n-divided",
        total,
        duration: { phase: "end-of-turn" },
    };
}

/** CR 107.3 — an effect magnitude to an `EffectValue`, X gated by the site. */
function lowerAmount(
    amount: AmountIR,
    site: SiteOptions
): Lowered<EffectValue> {
    if (amount.kind === "fixed") return lowered(amount.value);
    // CR 702.179f — "your speed" is the speed of the effect's controller.
    if (amount.kind === "speed")
        return lowered({ speed: { of: "controller" } });
    // CR 119.3 — the effect controller's life gained this turn.
    if (amount.kind === "life-gained-this-turn")
        return lowered({ lifeGainedThisTurn: { of: "controller" } });
    // CR 700.4 — the effect controller's tally of creatures that died
    // while they controlled them this turn.
    if (amount.kind === "creatures-died-under-your-control-this-turn")
        return lowered({
            creaturesDiedUnderControlThisTurn: { of: "controller" },
        });
    // CR 701.21a — the effect controller's sacrifices this turn.
    if (amount.kind === "sacrificed-this-turn")
        return lowered({
            sacrificedThisTurn: {
                of: "controller",
                ...(amount.subtype === undefined
                    ? {}
                    : { filter: { subtype: amount.subtype } }),
            },
        });
    // CR 207.2c + CR 305.6 — Domain is the effect controller's tally.
    if (amount.kind === "domain")
        return lowered({ domain: { of: "controller" } });
    if (amount.kind === "mana-spent-on-source")
        return site.sourceEntered === true
            ? lowered({ ref: SOURCE_MANA_SPENT_ON_CAST_REF })
            : unlowerable(
                  '"the amount of mana spent to cast" the source is read on its own enters trigger only (CR 400.7d)'
              );
    if (amount.kind === "event-amount")
        return site.antecedents?.amount !== undefined
            ? lowered(site.antecedents.amount)
            : unlowerable('"that much" names no amount at this site');
    // CR 208.1 — only the draw's unless-payment lowers this amount itself;
    // every other site refuses it rather than reading the cast or paid X.
    if (amount.kind === "source-power")
        return unlowerable(
            '"this creature\'s power" is read only by an unless-payment'
        );
    if (amount.kind === "sacrificed-source-characteristic")
        return site.sourceSacrificed === true
            ? lowered({ sacrificed: { read: amount.characteristic } })
            : unlowerable(
                  '"its power" names a source its own cost did not sacrifice (CR 608.2h)'
              );
    if (
        amount.kind === "cost-victim-characteristic" &&
        amount.noun === "creature" &&
        site.reflexiveObject?.sacrificedCreature !== undefined
    )
        return lowered({
            ref: `${site.reflexiveObject.sacrificedCreature}.${amount.characteristic}`,
        });
    if (amount.kind === "cost-victim-characteristic")
        return costSacrificed(amount.noun, site)
            ? lowered({ sacrificed: { read: amount.characteristic } })
            : unlowerable(
                  `"the sacrificed ${amount.noun}" names no ${amount.noun} this object's cost sacrificed (CR 608.2h)`
              );
    if (amount.kind === "cost-exiled-card-characteristic")
        return site.costExiledTopCard === true
            ? lowered({ sacrificed: { read: amount.characteristic } })
            : unlowerable(
                  '"the exiled card" names a card this ability\'s cost did not exile (CR 608.2h)'
              );
    // CR 120.1 — "its power" of a dealer only that dealer's sentence reads.
    if (amount.kind === "dealer-power")
        return unlowerable(
            '"its power" names a dealer this site does not announce (CR 120.1)'
        );
    if (
        amount.kind === "counted" ||
        amount.kind === "counted-difference" ||
        amount.kind === "printed-less-counted" ||
        amount.kind === "acted-on-characteristic" ||
        amount.kind === "head-creature-characteristic"
    )
        return unlowerable(
            `a ${amount.kind} amount is read only at a life-change site`
        );
    // CR 107.3 — "twice X": the spell's own announced X, scaled. A site whose
    // X is a payment or the cast-time X of a permanent is not read.
    if (amount.kind === "scaled-x")
        return site.allowX &&
            site.paidBind === undefined &&
            site.sourceCastX !== true
            ? lowered({ scaled: { value: { X: true }, times: amount.times } })
            : unlowerable(
                  '"twice X" is read only on a source that announces its own {X} (CR 107.3)'
              );
    if (site.paidBind !== undefined) return lowered({ ref: site.paidBind });
    if (site.sourceCastX === true)
        return lowered({ ref: SOURCE_CHOSEN_X_ON_CAST_REF });
    return site.allowX
        ? lowered({ X: true })
        : unlowerable(
              "an effect reads X but its source announces no {X} (CR 107.3)"
          );
}

/** CR 205.3m (issue #3721) — the ONE binding name the compiler uses for a
 *  chosen creature type. The `Choose a creature type.` sentence writes it and
 *  every `chosenType` descriptor in the same line reads it; they are separate
 *  rules in separate modules, so a shared constant is what keeps them in step.
 *  A per-line generated name would buy nothing: a line prints the instruction
 *  at most once (a second "Choose a creature type." would re-bind the same
 *  name, which `validateEffectScript` rejects as a duplicate bind — the
 *  correct answer, since no printed card does it). */
const CHOSEN_TYPE_BINDING = "$chosenType";
/** CR 205.3i / 305.6 — the two land-type picks of "Choose a land type and a
 *  basic land type", read back by "the first / second chosen type". Reserved
 *  constants for the reason `CHOSEN_TYPE_BINDING` gives. */
const FIRST_CHOSEN_LAND_TYPE_BINDING = "$firstChosenType";
const SECOND_CHOSEN_LAND_TYPE_BINDING = "$secondChosenType";
const NAMED_CARD_BINDING = "$named";
/** The picks binding of a card revealed at random from hand (CR 701.20a). */
const REVEALED_CARD_BINDING = "$revealed";

/**
 * CR 107.3 — the permanents a "where X is the number of <descriptor> target
 * opponent controls" tail counts, as the `count` construct's filter. Only a
 * colour (one) and a card type are read; any other clause is refused, never
 * dropped, because a dropped clause counts permanents the card does not mean.
 */
function boundCountFilter(descriptor: DescriptorIR): Lowered<EffectCardFilter> {
    const filter: EffectCardFilter = {};
    for (const [key, value] of Object.entries(descriptor)) {
        if (value === undefined || key === "plural") continue;
        if (key === "types") {
            // "permanents" names every permanent type, which is no narrowing.
            const types = value as readonly CardType[];
            if (types.length !== PERMANENT_TYPES.length)
                filter.type = [...types];
        } else if (key === "colors" && (value as Color[]).length === 1)
            filter.color = (value as Color[])[0]!;
        else
            return unlowerable(
                `a "${key}" clause has no cast-time count here (CR 601.2c)`
            );
    }
    return lowered(filter);
}

/** CR 109.2 + CR 404.1 — where a counted set's members are. */
type CountedZone = "battlefield" | "graveyard";

/** Descriptor clauses that are the noun's grammar or a scope the caller has
 *  already read into the count's `controller`: they narrow nothing. */
const COUNT_SCOPE_KEYS: ReadonlySet<string> = new Set([
    "plural",
    "subtypeUnion",
    "controller",
    "zone",
    "zoneOwner",
]);

/**
 * CR 608.2h — a counted descriptor's clauses as the `count` construct's filter.
 *
 * Each clause is mapped to the filter field that says the same thing, or the
 * count is refused: a dropped clause counts objects the card does not mean.
 * The clauses about a permanent's state exist on the battlefield only, where
 * the filter reads it live (CR 613).
 */
function countFilter(
    descriptor: DescriptorIR,
    zone: CountedZone
): Lowered<EffectCardFilter> {
    const onBattlefield = zone === "battlefield";
    // CR 404.1 — a graveyard holds cards; "card" names no permanent.
    if ((descriptor.card === true) === onBattlefield)
        return unlowerable(
            `the counted noun names no object in the ${zone} (CR 109.2)`
        );
    const filter: EffectCardFilter = {};
    const one = <T>(values: readonly T[]): T | T[] =>
        values.length === 1 ? values[0]! : [...values];
    for (const [key, value] of Object.entries(descriptor)) {
        if (value === undefined || COUNT_SCOPE_KEYS.has(key) || key === "card")
            continue;
        if (key === "types") filter.type = [...(value as CardType[])];
        // CR 205.4a — a supertype, or its negation ("nonbasic").
        else if (
            key === "supertypes" &&
            (value as CardSupertype[]).length === 1
        )
            filter.supertype = (value as CardSupertype[])[0]!;
        else if (key === "excludeSupertypes")
            filter.excludeSupertype = one(value as CardSupertype[]);
        else if (key === "excludeTypes")
            filter.excludeType = one(value as CardType[]);
        else if (key === "excludeSubtypes")
            filter.excludeSubtype = one(value as string[]);
        // CR 205.3 — an "and" / "and/or" list ("Squirrels, Bats, Lizards, and
        // Rats"): any of them, the OR `EffectCardFilter.subtype` reads an
        // array as. Without the list mark several subtypes are a stack of
        // adjectives, an intersection, and stay refused.
        else if (
            key === "subtypes" &&
            ((value as string[]).length === 1 ||
                descriptor.subtypeUnion === true)
        )
            filter.subtype = one(value as string[]);
        // CR 105.2 — any of the printed colours.
        else if (key === "colors") filter.color = one(value as Color[]);
        else if (key === "excludeColors")
            filter.excludeColor = one(value as Color[]);
        // CR 105.2b — two or more colours.
        else if (key === "multicolored") filter.colorCountAtLeast = 2;
        // CR 205.3m (issue #3721) — "for each permanent you control of that
        // type" (Luminescent Rain): the subtype is the answer a
        // `chooseCreatureType` Op bound earlier in this same script, read back
        // through `EffectCardFilter.subtype`'s ref form.
        else if (key === "chosenType")
            filter.subtype = { ref: CHOSEN_TYPE_BINDING };
        else if (!onBattlefield)
            return unlowerable(`a "${key}" clause has no graveyard count here`);
        // "other": every member but the source itself.
        else if (key === "excludeSource") filter.excludeSource = true;
        // CR 111.1 — tokens exist on the battlefield only (CR 111.8).
        else if (key === "token") filter.isToken = true;
        else if (key === "nontoken") filter.isToken = false;
        // CR 110.5 — the tapped status.
        else if (key === "tapped") filter.tapped = value === "tapped";
        // CR 508.1k — attacking alone; a blocking creature has no filter field.
        else if (
            key === "combatRole" &&
            (value as readonly string[]).join() === "attacking"
        ) {
            filter.isAttacking = true;
            // Only a creature attacks (CR 508.1a): said, as the
            // hand-written counts say it.
            if (descriptor.types === undefined) filter.type = "Creature";
        } else if (key === "requireAbility")
            filter.hasAbility = value as string;
        else if (key === "excludeAbility")
            filter.excludeAbility = value as string;
        // CR 208.1 — "creatures you control with power 4 or greater": the
        // effective power (CR 613.4).
        else if (key === "powerFilter") {
            const bound = value as NonNullable<DescriptorIR["powerFilter"]>;
            if (bound.min !== undefined) filter.powerAtLeast = bound.min;
            if (bound.max !== undefined) filter.powerAtMost = bound.max;
        } else
            return unlowerable(
                `a "${key}" clause has no resolution-time count here`
            );
    }
    return lowered(filter);
}

/**
 * CR 608.2c — "their hand", "creatures they control": the player the sentence
 * is about. Inside "each player …" that is each of them in turn; else the
 * player the line announced, or the one the head named.
 */
function countedTheyRef(
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectPlayerRef> {
    if (site.fanOutPlayer !== undefined) return lowered(site.fanOutPlayer);
    if (slots.requirements().some((r) => r.type === "player"))
        return playerRef({ kind: "chosen-player" }, slots, site);
    return playerRef({ kind: "that-player" }, slots, site);
}

/**
 * CR 608.2h — the set an amount counts, as the `count` construct. Every
 * descriptor clause is mapped or the count refused (`countFilter`).
 */
function lowerCountedSet(
    set: CountedSetIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectCountSpec> {
    if (set.kind === "cards-in-hand") {
        const controller =
            set.player.kind === "they"
                ? countedTheyRef(slots, site)
                : playerRef(set.player, slots, site);
        return controller.ok
            ? lowered({ zone: "hand", controller: controller.value })
            : controller;
    }
    if (set.kind === "source-counters")
        return unlowerable("counters on an object are no set of cards");
    // CR 115.1 — the permanents of a targeted opponent: the same
    // battlefield filter as the controller's own set, counted over the
    // announced player's board. The opponent is allocated only once the
    // filter is known to lower, so a refused clause announces no target.
    if (set.kind === "target-opponent-permanents") {
        // CR 115.1 — a player target announced earlier in the line may be the
        // same opponent ("Target opponent loses life equal to the number of
        // Islands target opponent controls"); a second slot would split them.
        if (slots.requirements().some((r) => r.type === "player"))
            return unlowerable(
                '"target opponent controls" beside another player target'
            );
        const filter = countFilter(set.permanents, "battlefield");
        if (!filter.ok) return filter;
        const opponent = slots.allocate({
            type: "player",
            count: 1,
            controller: "opponent",
        });
        if (!opponent.ok) return opponent;
        return lowered({
            zone: "battlefield",
            controller: { target: opponent.value },
            filter: filter.value,
        });
    }
    if (set.kind === "their-permanents") {
        const filter = countFilter(set.permanents, "battlefield");
        if (!filter.ok) return filter;
        const they = countedTheyRef(slots, site);
        if (!they.ok) return they;
        return lowered({
            zone: "battlefield",
            controller: they.value,
            filter: filter.value,
        });
    }
    // CR 201.2 + CR 404.1 — the cards bearing this card's own name.
    if (set.kind === "named-self-in-all-graveyards")
        return lowered({
            zone: "graveyard",
            acrossAllPlayers: true,
            filter: { name: site.selfName },
        });
    if (set.kind === "named-self-in-your-graveyard")
        return lowered({
            zone: "graveyard",
            controller: "controller",
            filter: { name: site.selfName },
        });
    const { descriptor } = set;
    const zone: CountedZone =
        set.kind === "graveyard-cards" || descriptor.zone === "graveyard"
            ? "graveyard"
            : "battlefield";
    const filter = countFilter(descriptor, zone);
    if (!filter.ok) return filter;
    // CR 109.2 — the whole-board scope carries no controller clause.
    const everyPlayer =
        set.kind === "graveyard-cards"
            ? set.owner === "all"
            : set.wholeBoard === true;
    if (everyPlayer)
        return lowered({ zone, acrossAllPlayers: true, filter: filter.value });
    if (set.kind === "graveyard-cards") {
        const they = countedTheyRef(slots, site);
        return they.ok
            ? lowered({ zone, controller: they.value, filter: filter.value })
            : they;
    }
    // CR 404.1 — "creature cards in your graveyard"; any other owner ("a
    // graveyard") is refused, not dropped.
    if (zone === "graveyard")
        return descriptor.zoneOwner === "you"
            ? lowered({ zone, controller: "controller", filter: filter.value })
            : unlowerable('a counted graveyard must be "your graveyard"');
    if (descriptor.controller === "you")
        return lowered({
            zone,
            controller: "controller",
            filter: filter.value,
        });
    if (descriptor.controller !== "opponent")
        return unlowerable('a counted set must be permanents "you control"');
    // CR 102.2 — two players (ADR 0010): your opponents are one opponent, but
    // an announced player may be you, and then "that player" is not them.
    return slots
        .requirements()
        .some((r) => r.type === "player" && r.controller !== "opponent")
        ? unlowerable(
              "an opponent's permanents beside a target that may be any player"
          )
        : lowered({ zone, controller: "opponent", filter: filter.value });
}

/**
 * CR 608.2h — a counted set as a value, `times` per member.
 *
 * Counters are read off the ability's own source: the `counters` value answers
 * from last known information once the source has left the battlefield.
 */
function lowerCounted(
    amount: Extract<AmountIR, { kind: "counted" }>,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectValue> {
    if (amount.set.kind === "source-counters") {
        // CR 608.2c — beside an announced object "it" may be that object, whose
        // counters nothing here reads.
        if (
            amount.set.pronoun === true &&
            slots
                .requirements()
                .some((r) => r.type !== "player" && r.type !== "any")
        )
            return unlowerable(
                '"counters on it" beside a target may name either object (CR 608.2c)'
            );
        // CR 603.10a — "it" is the object whose departure fired the trigger,
        // its counters read as it last existed on the battlefield.
        if (
            amount.set.pronoun === true &&
            amount.times === 1 &&
            site.antecedents?.departed === true
        )
            return lowered({
                counters: { of: { departed: true }, type: amount.set.counter },
            });
        if (amount.set.pronoun === true && !pronounIsSource(site))
            return unlowerable(
                '"counters on it" names an object that is not the source (CR 608.2h)'
            );
        const counters: EffectValue = {
            counters: { of: { ref: "$source" }, type: amount.set.counter },
        };
        return amount.times === 1
            ? lowered(counters)
            : unlowerable("a counter tally is read at one per counter");
    }
    const spec = lowerCountedSet(amount.set, slots, site);
    if (!spec.ok) return spec;
    return lowered({
        count:
            amount.times === 1
                ? spec.value
                : { ...spec.value, times: amount.times },
    });
}

/**
 * The amount of a life change (CR 119.3): everything `lowerAmount` reads, plus
 * a counted set and a characteristic of the object the sentence before acted on.
 * Only this site resolves them — the sets need the target slots and the
 * acted-on object lives on the walk.
 */
function lowerLifeAmount(
    amount: AmountIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectValue> {
    if (amount.kind === "counted")
        return lowerCounted(amount, walk.targets, site);
    // CR 208.1 — the greatest power over the controller's own creature set:
    // the counted set's battlefield filter, read as a maximum.
    if (amount.kind === "greatest-power") {
        const spec = lowerCountedSet(amount.set, walk.targets, site);
        if (!spec.ok) return spec;
        if (spec.value.zone !== "battlefield" || spec.value.acrossAllPlayers)
            return unlowerable(
                "a greatest power is read over the controller's own battlefield (CR 208.1)"
            );
        return lowered({
            greatestPower: {
                of: "controller",
                ...(spec.value.filter === undefined ||
                Object.keys(spec.value.filter).length === 0
                    ? {}
                    : { filter: spec.value.filter }),
            },
        });
    }
    if (amount.kind === "counted-difference") {
        // CR 107.1b — a signed difference; the consuming Op clamps it.
        const spec = lowerCountedSet(amount.set, walk.targets, site);
        if (!spec.ok) return spec;
        return lowered({
            difference: { from: { count: spec.value }, minus: amount.minus },
        });
    }
    if (amount.kind === "printed-less-counted") {
        // CR 107.1b — the mirror subtraction; equally clamped by the Op.
        const spec = lowerCountedSet(amount.set, walk.targets, site);
        if (!spec.ok) return spec;
        return lowered({
            difference: { from: amount.from, minus: { count: spec.value } },
        });
    }
    // CR 603.12 + CR 202.3 — "that card" in a reflexive body is the card whose
    // discard triggered it, until the body acts on an object of its own.
    if (
        amount.kind === "acted-on-characteristic" &&
        amount.noun === "card" &&
        amount.characteristic === "manaValue" &&
        site.reflexiveObject?.discardedManaValue !== undefined &&
        walk.actedOn === null
    )
        return lowered({ ref: site.reflexiveObject.discardedManaValue });
    if (amount.kind === "acted-on-characteristic")
        return lowerActedOnCharacteristic(
            amount.noun,
            amount.characteristic,
            walk
        );
    // CR 603.10a + CR 608.2h — "that creature's toughness" is the dead
    // creature the head named, and only while nothing earlier announced or
    // acted on another creature it could mean.
    if (amount.kind === "head-creature-characteristic") {
        const died = site.antecedents?.diedCreature;
        return died !== undefined &&
            walk.targets.requirements().length === 0 &&
            walk.actedOn === null
            ? lowered(died[amount.characteristic])
            : unlowerable(
                  `"that creature's ${amount.characteristic}" names no creature that died at this site (CR 608.2h)`
              );
    }
    return lowerAmount(amount, site);
}

/**
 * How many counters a put places (CR 122.6), or cards an exile of a library's
 * top moves: everything `lowerAmount` reads, plus a counted set ("a +1/+1
 * counter … for each Elf you control", "the top X cards …, where X is the
 * number of creatures you control").
 */
function lowerCounterAmount(
    amount: AmountIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectValue> {
    return amount.kind === "counted"
        ? lowerCounted(amount, slots, site)
        : lowerAmount(amount, site);
}

/** CR 110.4a — the card types "that permanent" can name. */
const ACTED_ON_PERMANENT_TYPES: ReadonlySet<string> = new Set(PERMANENT_TYPES);

/**
 * CR 205.3g + CR 110.4 — "target Vehicle card": a card named by an artifact
 * subtype only is an artifact card, a permanent card, so it can enter the
 * battlefield (the requirement's own type is the plain "card").
 */
function namesArtifactSubtypeCard(requirement: TargetRequirement): boolean {
    const filter = requirement.subtypeFilter;
    if (requirement.type !== "card" || filter === undefined) return false;
    const subtypes = typeof filter === "string" ? [filter] : filter;
    return (
        subtypes.length > 0 &&
        subtypes.every((subtype) => ARTIFACT_SUBTYPES.has(subtype))
    );
}

/**
 * CR 110.4 — "permanent card": the list naming EVERY permanent card type, and
 * only those. A shorter list is ambiguous here — "artifact creature card" and
 * "artifact or enchantment card" announce the same shape — but no card stacks
 * all six types as adjectives, so the full list is the "permanent" noun's OR
 * and each card it admits can enter the battlefield.
 */
function namesEveryPermanentType(types: readonly string[]): boolean {
    return (
        types.length === ACTED_ON_PERMANENT_TYPES.size &&
        types.every((type) => ACTED_ON_PERMANENT_TYPES.has(type))
    );
}

/** The phrase a noun was printed as, for a refusal a reader can find. */
const ACTED_ON_PHRASE: Readonly<Record<ActedOnNounIR, string>> = {
    it: "its",
    card: "that card's",
    permanent: "that permanent's",
};

/** The word a characteristic was printed as; the key is its snapshot slot. */
const ACTED_ON_WORD: Readonly<Record<ActedOnCharacteristicIR, string>> = {
    manaValue: "mana value",
    power: "power",
    toughness: "toughness",
};

/**
 * CR 202.3 / CR 208.1 + CR 608.2h — "<phrase> mana value" / "its power" /
 * "its toughness": one characteristic of the object an earlier sentence acted
 * on, read off the snapshot that sentence's Op took.
 *
 * The snapshot is the whole point. By the time this value is read the object
 * has left the battlefield — destroyed, or returned to a hand — so a live
 * read would find nothing and the effect would silently be worth 0. `bind` on
 * the acting Op captures the object as it last existed (CR 608.2h), and the
 * `ref` here reads that capture; the Op is given the binding here, on demand,
 * so a sentence that never asks for the value adds no binding. Power and
 * toughness are the EFFECTIVE values at that moment, so an anthem's bonus is
 * in the snapshot (CR 613.4c).
 *
 * "That permanent" additionally CONSTRAINS the antecedent: a permanent is a
 * card or token ON THE BATTLEFIELD (CR 110.1) of a permanent card type
 * (CR 110.4a), so BOTH facets of the recorded requirement are checked. The
 * zone facet is the one with teeth — "Return target creature card from your
 * graveyard to your hand" records a requirement whose type is `Creature` and
 * whose zone is the graveyard, and a type-only check would read the umbrella
 * noun off a card that was never a permanent. "Its" and "that card's" name
 * whatever the sentence before acted on, which is what makes the umbrella
 * noun worth reading separately.
 *
 * Power and toughness constrain it further, to a CREATURE on the battlefield.
 * A noncreature permanent has neither (CR 208.3), and `bindSnapshot` records
 * 0/0 for a card off the battlefield — which does have printed values
 * (CR 208.1), so this is an engine limit, not a rule — so either read would
 * be worth 0 without saying so.
 */
function lowerActedOnCharacteristic(
    noun: ActedOnNounIR,
    characteristic: ActedOnCharacteristicIR,
    walk: SentenceWalk
): Lowered<EffectValue> {
    const phrase = ACTED_ON_PHRASE[noun];
    const word = ACTED_ON_WORD[characteristic];
    const actedOn = walk.actedOn;
    // CR 701.20a + CR 202.3 — "that card's mana value" after a random reveal:
    // the revealed card never left its hand, so the value is read off the
    // picks binding IN that hand (an empty hand revealed nothing: 0).
    const revealedFrom = walk.revealedAtRandom;
    if (
        actedOn === null &&
        revealedFrom !== null &&
        noun === "card" &&
        characteristic === "manaValue"
    )
        return lowered({
            sum: {
                of: { ref: REVEALED_CARD_BINDING },
                read: "manaValue",
                zone: "hand",
                player: revealedFrom,
            },
        });
    // CR 701.20b — the top card a run revealed is still in the library.
    if (
        actedOn === null &&
        walk.topCard !== null &&
        noun === "card" &&
        characteristic === "manaValue"
    )
        return lowered(topCardManaValue(walk.topCard));
    if (actedOn === null)
        return unlowerable(
            `"${phrase} ${word}" names no object acted on before it (CR 608.2h)`
        );
    const readsPermanentStat = characteristic !== "manaValue";
    if (noun === "permanent" || readsPermanentStat) {
        const { type, zone, count } = actedOn.requirement;
        const types = announcedTypes(actedOn.requirement);
        // `bind` snapshots exactly ONE object, so a wider announcement leaves
        // the phrase naming whichever slot happened to be first. Every facet
        // is checked here rather than leaned on upstream: the sentence
        // grammar refuses a multi-object `destroy` today, and a check that is
        // fail-closed only because of that is fail-closed by accident.
        const admitted = readsPermanentStat
            ? types.every((one) => one === "Creature")
            : types.every((one) => ACTED_ON_PERMANENT_TYPES.has(one));
        if (
            types.length === 0 ||
            !admitted ||
            (zone !== undefined && zone !== "battlefield") ||
            count !== 1
        )
            return unlowerable(
                readsPermanentStat
                    ? `"${phrase} ${word}" is not read off the ${JSON.stringify(type)} in ${zone ?? "battlefield"} acted on before it — the snapshot records power and toughness only for a creature on the battlefield`
                    : `"that permanent" is not the ${JSON.stringify(type)} in ${zone ?? "battlefield"} acted on before it (CR 110.1)`
            );
    }
    const bind = actedOn.op.bind ?? walk.nextBind("that");
    actedOn.op.bind = bind;
    return lowered({ ref: `${bind}.${characteristic}` });
}

/**
 * CR 110.1 — a verb applied to every member of a sweep.
 *
 * `forEach` over the battlefield with the verb's Op reading `$each`, the shape
 * every hand-written sweep writes (Tranquility, Armageddon). A bound on the
 * announced X (CR 202.3 + CR 107.3) is an `if` INSIDE the iteration reading
 * the member's own mana value: `PermanentFilter` has no mana-value field, so
 * folding the bound into the selector would be dropped, and a dropped bound
 * destroys everything the sweep names.
 */
/**
 * CR 107.3 + CR 613.4c — "<subject> gets +X/+X until end of turn, where X is
 * <amount>": the amount an X step of a pump reads as the Op applies (CR
 * 608.2h). Two are read: the source's power (its live value, or last known
 * information once it has left — the `$source.power` ref) and a counted set;
 * any other is refused rather than lowered without a fixture.
 *
 * Over a group the amount is read once per member, and the rule wants ONE
 * answer for them all: a set narrowed by power, which the pump itself changes
 * as it goes, is refused.
 */
function lowerPumpX(
    sentence: Extract<EffectSentenceIR, { kind: "pump" }>,
    amount: AmountIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectValue> {
    if (amount.kind === "source-power")
        return walk.sourceModified
            ? unlowerable(
                  "a pump's X follows a sentence that changed the source, whose power is read as the script began (CR 608.2h)"
              )
            : lowered<EffectValue>({ ref: "$source.power" });
    // CR 202.3 + CR 404.1 — the largest mana value in the controller's own
    // graveyard, read as the pump is applied (CR 608.2h).
    if (amount.kind === "greatest-graveyard-mana-value")
        return lowered<EffectValue>({
            greatestManaValue: { zone: "graveyard", of: "controller" },
        });
    // CR 207.2c + CR 305.6 — Domain, one step per basic land type.
    if (amount.kind === "domain") return lowerAmount(amount, site);
    // CR 107.3a — the X the source announced; a site that announces none
    // refuses it (`lowerAmount`).
    if (amount.kind === "x") return lowerAmount(amount, site);
    // CR 119.3 — the controller's life gained this turn, read as the pump is
    // applied (CR 608.2h).
    if (amount.kind === "life-gained-this-turn")
        return lowerAmount(amount, site);
    if (amount.kind !== "counted")
        return unlowerable(
            `a ${amount.kind} amount has no fixture as a pump's X (CR 107.3)`
        );
    const x = lowerCounterAmount(amount, walk.targets, site);
    if (x.ok && isSwept(sentence.subject) && readsPower(x.value))
        return unlowerable(
            "a group's pump scales by an amount its own power changes (CR 608.2h)"
        );
    return x;
}

/**
 * CR 701.10d — the player gains or loses the life that makes their total twice
 * what it is: that total itself. A total below zero doubles into a LOSS of its
 * magnitude, so the sign picks the Op, read once before either acts.
 */
function doubleLifeOps(player: EffectPlayerRef): EffectOp[] {
    const total = { lifeTotal: { of: player } };
    return [
        {
            op: "if",
            predicate: { left: total, op: "ge", right: 1 },
            then: [{ op: "gainLife", player, amount: total }],
            else: [{ op: "loseLife", player, amount: { negate: total } }],
        },
    ];
}

/**
 * CR 701.10a-c — doubling a creature's power[ and toughness] is a `pump` by
 * the stat itself, read as the ability resolves: +X/+0 where X is its power.
 * A negative stat is added as it is (CR 701.10c — a -2 power gets -2/-0), so,
 * unlike a pump's X (`fromPositiveX`), nothing is clamped. The stat is read
 * from the object the pump names: an announced target's live stat
 * (`$target<N>.<stat>`), the source's (`$source.<stat>`) or a swept member's
 * (`$each.<stat>`).
 */
function lowerDoublePT(
    frame: Extract<FrameIR, { frame: "doublePT" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const stat = (
        target: EffectObjectSelector,
        name: "power" | "toughness"
    ): Lowered<EffectValue> => {
        if ("target" in target && typeof target.target === "number")
            return lowered<EffectValue>({
                ref: `$target${target.target}.${name}`,
            });
        if ("ref" in target && target.ref === "$each")
            return lowered<EffectValue>({ ref: `$each.${name}` });
        if ("ref" in target && target.ref === "$source") {
            if (site.resolvingSpell === true)
                return unlowerable("a spell has no permanent source to double");
            if (walk.sourceModified)
                return unlowerable(
                    "a doubling follows a sentence that changed the source, whose stats are read as the script began (CR 608.2h)"
                );
            return lowered<EffectValue>({ ref: `$source.${name}` });
        }
        return unlowerable(
            "a doubled object is an announced target, the source or a swept member (CR 701.10b)"
        );
    };
    const pump = (target: EffectObjectSelector): Lowered<EffectOp> => {
        const power = stat(target, "power");
        if (!power.ok) return power;
        const toughness = frame.toughness
            ? stat(target, "toughness")
            : lowered(0);
        if (!toughness.ok) return toughness;
        return lowered<EffectOp>({
            op: "pump",
            target,
            power: power.value,
            toughness: toughness.value,
            duration: durationSpec(frame.duration),
        });
    };
    if (isSwept(frame.subject)) {
        // The member's stat is its own, so a refusal is the same for each.
        const probe = pump({ ref: "$each" });
        if (!probe.ok) return probe;
        return sweepOps(frame.subject, site, walk.targets, (each) => {
            const op = pump(each);
            return op.ok ? op.value : [];
        });
    }
    const target = objectSelector(frame.subject, walk.targets, site);
    if (!target.ok) return target;
    const op = pump(target.value);
    return op.ok ? lowered([op.value]) : op;
}

/** True when a lowered value narrows a set by power. */
function readsPower(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    return Object.entries(node).some(
        ([key, value]) =>
            key === "powerAtLeast" || key === "powerAtMost" || readsPower(value)
    );
}

/**
 * CR 107.1b — a pump's X read off a creature's power is 0 when the power is
 * negative, so the pump happens only from 1 up: raw, a -2/-2 source would turn
 * "+X/+X" into a shrink and "-X/-X" into a growth. A counted X is never
 * negative.
 */
function fromPositiveX(pump: EffectOp, x: EffectValue | null): EffectOp {
    return x !== null && typeof x !== "number" && "ref" in x
        ? {
              op: "if",
              predicate: { left: x, op: "ge", right: 1 },
              then: [pump],
          }
        : pump;
}

/**
 * "for each OTHER …" excludes the object the instruction acts on,
 * and a count can exclude the source alone: read only when that object IS the
 * source.
 */
const OTHER_THAN_THE_SOURCE =
    '"other" beside an instruction on an object that is not the source';

function countsOthers(amount: AmountIR | undefined): boolean {
    return (
        amount?.kind === "counted" &&
        amount.set.kind === "permanents" &&
        amount.set.descriptor.excludeSource === true
    );
}

function isSourceSelector(target: EffectObjectSelector): boolean {
    return "ref" in target && target.ref === "$source";
}

/** One stat of a pump scaled by X: nothing for a printed 0, negated for a
 *  shrink. */
function xStep(step: number, x: EffectValue): EffectSignedValue {
    if (step === 0) return 0;
    const size = Math.abs(step);
    const value =
        size > 1 && typeof x === "object" && "count" in x
            ? { count: { ...x.count, times: (x.count.times ?? 1) * size } }
            : x;
    return step > 0 ? value : { negate: value };
}

/**
 * CR 601.2c + CR 608.2d — "Choose two target creatures controlled by the same
 * player." and its fate: ONE group of two creatures sharing a controller,
 * then a pick between the two made as the spell resolves. The pick is a
 * `choice` narrowed to the two announced slots, so the chooser clicks the
 * creature; `bindOther` names the one left over, which no slot can (which
 * slot it is depends on the pick). A creature gone by resolution leaves the
 * candidates (CR 608.2b) and, with it, any "other".
 */
function lowerSameControllerPair(
    fate: PairFateIR,
    slots: TargetSlots
): Lowered<EffectOp[]> {
    const first = slots.allocate({
        type: "Creature",
        count: 2,
        sameController: true,
    });
    if (!first.ok) return first;
    const candidates: EffectObjectSelector[] = [
        { target: first.value },
        { target: first.value + 1 },
    ];
    if (fate.kind === "sacrifice-one")
        // CR 701.21a — only a permanent's controller sacrifices it, and both
        // share one, so either slot names the chooser.
        return lowered([
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { controllerOf: { target: first.value } },
                zone: "battlefield",
                candidates,
                count: 1,
                prompt: "Choose which of the two creatures to sacrifice",
                bind: "$sacrificed",
                ...(fate.returnOther === true ? { bindOther: "$spared" } : {}),
            },
            { op: "sacrifice", permanents: { ref: "$sacrificed" } },
            // CR 400.3 — "Return the other to its owner's hand".
            ...(fate.returnOther === true
                ? [
                      {
                          op: "moveZone" as const,
                          target: { ref: "$spared" },
                          to: "hand" as const,
                      },
                  ]
                : []),
        ]);
    // CR 701.13a + CR 122.1 — the spell's controller picks the one exiled;
    // the counters go on the other. The two sit on their controller's
    // battlefield, not the chooser's, so that is the zone the pick reads
    // (`zoneOwnerId`) — the submit validator and the Bot's pool both look
    // there. A `choice` binds PICKS, so the exile reads its pick through
    // `forEach`.
    return lowered([
        {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            zoneOwnerId: { controllerOf: { target: first.value } },
            candidates,
            count: 1,
            prompt: "Choose which of the two creatures to exile",
            bind: "$exiled",
            bindOther: "$other",
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$exiled" },
            effects: [{ op: "exile", target: { ref: "$each" } }],
        },
        {
            op: "counters",
            action: "add",
            counter: fate.counter,
            target: { ref: "$other" },
            count: fate.count,
        },
    ]);
}

/** A subject the fan-out verbs read: a sweep, or an X-wide target group. */
type SweptSubjectIR = Extract<SubjectIR, { kind: "mass" | "target-group" }>;

/** Does this subject fan out over a set (`sweepOps`)? */
function isSwept(subject: SubjectIR): subject is SweptSubjectIR {
    return subject.kind === "mass" || subject.kind === "target-group";
}

/**
 * CR 601.2c + CR 107.3a — "X target <permanents>": the announced group is X
 * wide, so the site must announce an X, and the group takes no positional
 * slot — the verb runs once per member of the announced set (CR 608.2b skips
 * a member no longer legal). Like "each of X targets", it must be the ONLY
 * group: the sweep spans the whole flat target list (`TargetSlots.allocate`).
 */
function xTargetsOps(
    subject: Extract<SubjectIR, { kind: "target-group" }>,
    site: SiteOptions,
    slots: TargetSlots,
    verb: (target: EffectObjectSelector) => EffectOp | readonly EffectOp[]
): Lowered<EffectOp[]> {
    // A printed width ("each of up to two target creatures") announces no X.
    if (subject.requirement.count === "X" && !site.allowX)
        return unlowerable(
            "an X-wide target group needs a source that announces {X} (CR 107.3a)"
        );
    // The sweep below reads permanents; a graveyard group is only returned to
    // the battlefield (`lowerGroupReturn`).
    if (subject.requirement.zone === "graveyard")
        return unlowerable(
            "a group of graveyard cards is only returned to the battlefield"
        );
    const index = slots.allocate(subject.requirement, false, true);
    if (!index.ok) return index;
    return lowered([
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [verb({ ref: "$each" })].flat(),
        },
    ]);
}

function sweepOps(
    mass: SweptSubjectIR,
    site: SiteOptions,
    slots: TargetSlots,
    verb: (target: EffectObjectSelector) => EffectOp | readonly EffectOp[]
): Lowered<EffectOp[]> {
    if (mass.kind === "target-group")
        return xTargetsOps(mass, site, slots, verb);
    // CR 115.1 — "creatures TARGET PLAYER controls": the swept battlefield is
    // an announced player's, so the slot is allocated here, in sentence order,
    // and written onto the selector as its controller.
    let subject = mass;
    if (
        mass.targetPlayerControls === true ||
        mass.targetOpponentControls === true
    ) {
        // CR 115.1 + CR 102.2 — "target opponent" is a player slot the
        // opponent restriction narrows (`controller: "opponent"`).
        const index = slots.allocate(
            mass.targetOpponentControls === true
                ? { type: "player", count: 1, controller: "opponent" }
                : { type: "player", count: 1 }
        );
        if (!index.ok) return index;
        subject = {
            ...mass,
            select: { ...mass.select, controller: { target: index.value } },
        };
    }
    // CR 108.3 — "artifacts TARGET PLAYER owns": the announced player's
    // cards on every battlefield.
    if (mass.targetPlayerOwns === true) {
        const index = slots.allocate({ type: "player", count: 1 });
        if (!index.ok) return index;
        subject = {
            ...subject,
            select: { ...subject.select, owner: { target: index.value } },
        };
    }
    // CR 110.2 — "permanents THAT PLAYER controls": the head's player.
    if (mass.thatPlayerControls === true) {
        const named = site.antecedents?.player;
        if (named === undefined)
            return unlowerable('"that player" names no player at this site');
        if (slots.requirements().some((r) => r.type === "player"))
            return unlowerable(
                '"that player" may name the announced target, not the head\'s player'
            );
        subject = {
            ...subject,
            select: { ...subject.select, controller: named },
        };
    }
    // CR 110.2 — "lands ITS CONTROLLER controls": the head's land controller.
    if (mass.landControllerControls === true) {
        const named = site.antecedents?.landController;
        if (named === undefined)
            return unlowerable('"its controller" names no land at this site');
        subject = {
            ...subject,
            select: { ...subject.select, controller: named },
        };
    }
    const each: EffectObjectSelector = { ref: "$each" };
    const body = [verb(each)].flat();
    // CR 202.3 + CR 122.1 — "with mana value equal to the number of <kind>
    // counters on this <source>": an `if` over the iterated permanent's mana
    // value against the source's live counter tally (the `counters` value
    // reads last-known information once a cost sacrificed the source).
    if (subject.manaValueEqualsSourceCounters !== undefined)
        return lowered([
            {
                op: "forEach",
                select: subject.select,
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: { manaValue: { of: each } },
                            op: "eq",
                            right: {
                                counters: {
                                    of: { ref: "$source" },
                                    type: subject.manaValueEqualsSourceCounters,
                                },
                            },
                        },
                        then: body,
                    },
                ],
            },
        ]);
    if (!subject.manaValueAtMostX)
        return lowered([
            { op: "forEach", select: subject.select, effects: body },
        ]);
    if (!site.allowX)
        return unlowerable(
            "a sweep reads X but its source announces no {X} (CR 107.3)"
        );
    return lowered([
        {
            op: "forEach",
            select: subject.select,
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: { manaValue: { of: each } },
                        op: "le",
                        right: { X: true },
                    },
                    then: body,
                },
            ],
        },
    ]);
}

/**
 * CR 120.3 — "… to each creature and each player": a fixed two-set recipient
 * union, fanned out into the same pair of sweeps the hand-written cards write
 * (Pestilence) — one `forEach` over the battlefield's creatures, one over the
 * players — because the damage-family Ops this reads for (`dealDamage`,
 * `preventDamage`) name ONE recipient in `to`, never two disjoint sets.
 */
function eachCreatureAndPlayerOps(
    toCreature: (target: EffectObjectSelector) => EffectOp,
    toPlayer: (player: EffectPlayerRef) => EffectOp,
    creatures?: PermanentSweepSelector
): EffectOp[] {
    return [
        {
            op: "forEach",
            // CR 702.9a — the creature half may be narrowed ("each creature
            // without flying and each player").
            select: creatures ?? {
                set: "permanents",
                zone: "battlefield",
                filter: { type: "Creature" },
            },
            effects: [toCreature({ ref: "$each" })],
        },
        {
            op: "forEach",
            select: { set: "players" },
            effects: [toPlayer({ ref: "$each" })],
        },
    ];
}

/**
 * CR 701.8 — does this spell body destroy every land in play, unconditionally?
 *
 * The hand-written catalogue marks such a spell `destroysAllLands` (Armageddon)
 * because `spellWouldDestroyLandControlledBy` (`gre/targetFilters.ts`) reads
 * the spell DECLARATIVELY — it never runs the body — and answers only for a
 * single-target destroy or that flag. A compiled sweep is a `forEach`, which
 * that predicate does not walk, so without the marker Equinox could not counter
 * a compiled "Destroy all lands." while it counters the hand-written one.
 *
 * Exactly the shape `sweepOps` emits for an unscoped Land sweep and nothing
 * else: a controller scope, an "other" exclusion or a wider type list is a
 * different classification, and a sweep behind an `if` is not unconditional.
 */
export function destroysEveryLand(effects: readonly EffectOp[]): boolean {
    return effects.some((op) => {
        if (op.op !== "forEach" || op.select.set !== "permanents") return false;
        const { select } = op;
        const filter = select.filter;
        if (
            select.controller !== undefined ||
            select.owner !== undefined ||
            select.excludeSource === true ||
            select.excludeTargets === true ||
            filter === undefined ||
            Object.keys(filter).length !== 1 ||
            filter.type !== "Land"
        )
            return false;
        return (
            op.effects.length === 1 &&
            op.effects[0]!.op === "destroy" &&
            JSON.stringify(op.effects[0]) ===
                JSON.stringify({ op: "destroy", target: { ref: "$each" } })
        );
    });
}

/** CR 601.2c — is this count's width decided by the card rather than the cast? */
function fixedWidth(count: TargetRequirement["count"]): boolean {
    if (typeof count === "number") return true;
    if (count === "X") return false;
    return count.min === count.max;
}

/**
 * CR 115.3 — can an earlier group's picks actually exclude this one?
 *
 * `excludePriorTargets` is applied by merging the earlier picks into
 * `excludeInstanceIds`, and that merge keeps only `type: "permanent"` picks.
 * A group that selects anything else (a card in a graveyard, a player, a
 * spell) would carry the directive and never feel it.
 */
function excludableByPriorPicks(requirement: TargetRequirement): boolean {
    if (requirement.zone !== undefined && requirement.zone !== "battlefield")
        return false;
    const types = Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
    return types.every(
        (t) => t !== "player" && t !== "spell" && t !== "card" && t !== "any"
    );
}

/**
 * CR 601.2c — whether a recorded group is the sentence's requirement, as
 * `TargetSlots.allocate` announced it: the same object, or its copy carrying
 * the exclusion the printed "another" adds to a first group.
 */
function isAllocationOf(
    group: TargetRequirement,
    requirement: TargetRequirement
): boolean {
    return (
        group === requirement ||
        [firstAnother("source"), firstAnother("event-object")].some(
            (directive) =>
                JSON.stringify(group) ===
                JSON.stringify({ ...requirement, ...directive })
        )
    );
}

/** What a FIRST group's "another target" is other than: the ability's own
 *  source, or the object the trigger's event is about ("whenever this creature
 *  or another creature you control dies, return ANOTHER target …"). */
export type FirstAnother = "source" | "event-object";

/**
 * CR 115.3 — how a group's sentence marks an exclusion: `true` for a printed
 * "another target …", `"other"` for "up to N other target …" (whose
 * requirement already carries the first-group `excludeSource`), `false` for a
 * plain "target …".
 */
export type PrintedExclusion = boolean | "other";

/** The {@link PrintedExclusion} a target subject's sentence printed. */
export function printedExclusion(subject: {
    readonly another?: true;
    readonly other?: true;
}): PrintedExclusion {
    if (subject.another === true) return true;
    return subject.other === true ? "other" : false;
}

/**
 * CR 115.3 — a LATER group printing "another" or "other" may not name what an
 * earlier group named (`excludePriorTargets`). The "other" requirement's
 * `excludeSource` was the first-group reading, so it gives way here.
 */
function excludingPriorPicks(
    requirement: TargetRequirement,
    another: PrintedExclusion
): TargetRequirement {
    if (another !== "other")
        return { ...requirement, excludePriorTargets: true };
    const { excludeSource: _source, ...rest } = requirement;
    return { ...rest, excludePriorTargets: true };
}

function firstAnother(
    other: FirstAnother
): Pick<TargetRequirement, "excludeSource" | "excludeEventObject"> {
    return other === "source"
        ? { excludeSource: true }
        : { excludeEventObject: true };
}

/**
 * Collects the ability's target GROUPS as the sentences are walked.
 *
 * A group is one instance of the word "target" (CR 115.3) and occupies as many
 * positional slots as its count announces (`announcedSlots`); an Effect Script
 * indexes the FLAT concatenation of every group's slots, which is the shape
 * `gre/moves.ts` builds and `game.ts` commits onto the stack item. So the two
 * numbers this class hands out are different things and are kept apart: the
 * GROUP index is what `requirements()` is ordered by and what a replay counts,
 * the SLOT index is what `{ target: N }` carries.
 */
export class TargetSlots {
    /**
     * A permanent's first "another target" on an ability means other than the
     * one object the ability is talking about — its own source, or the one its
     * event names. The site knows which, the walk alone cannot tell (see
     * `allocate`); absent, the word is refused.
     */
    private readonly firstAnotherThan: FirstAnother | undefined;
    /** Is this a spell's announcement? It has no source on the battlefield
     *  for a first group's "other" to exclude. */
    private readonly onSpell: boolean;

    constructor(firstAnotherThan?: FirstAnother, onSpell: boolean = false) {
        this.firstAnotherThan = firstAnotherThan;
        this.onSpell = onSpell;
    }

    private readonly groups: TargetRequirement[] = [];
    /** The first positional slot of each group, parallel to `groups`. */
    private readonly firsts: number[] = [];
    private width = 0;

    /**
     * Announce a target, returning its FIRST positional index (CR 601.2c).
     *
     * `another` is the sentence's printed "ANOTHER target …" (CR 115.3). It
     * decides nothing about the filter and everything about which groups may
     * coexist:
     *
     *   - the FIRST group has no earlier instance of the word "target" to
     *     exclude. On a site that knows it is a permanent's ability talking
     *     about itself the word means "another" than the SOURCE
     *     (`excludeSource`), behind a "this or another … dies" head than the
     *     one that died (`excludeEventObject`); anywhere else this walk cannot
     *     tell that from the spell case, and refuses rather than guesses;
     *   - a LATER group may print it or not. Printed, it is the directive
     *     that forbids naming an object an earlier group already named
     *     (`excludePriorTargets`). Not printed, it is a second plain instance
     *     of the word "target", which CR 115.3 lets name the SAME object as
     *     the first — so it is announced as its own group with NO exclusion,
     *     never widened into the first group's count (that would forbid the
     *     repeat CR 601.2c allows, a narrower spell than the card);
     *
     * `"other"` is "up to N OTHER target …": its requirement already
     * carries `excludeSource`, which a FIRST group on a permanent's ability
     * keeps; a first group on a spell refuses (there is no source to be other
     * than), and a LATER group reads it as "another" (CR 115.3).
     *
     * Two further refusals keep a LATER group honest, and both are about
     * something the announcement cannot say rather than about the sentence:
     *
     *   - the flat slot list has NO GAPS, so every later group's index shifts
     *     with how many targets an earlier VARIABLE-WIDTH group was actually
     *     given. "Return up to two target creature cards … Another target
     *     creature gets -2/-2" would put the pump at slot 2 while a one-card
     *     pick leaves the creature AT slot 1 — the pump does nothing and the
     *     second `moveZone` bounces the creature instead. A group may follow
     *     only groups of fixed width.
     *   - `excludePriorTargets` is a directive the engine applies by merging
     *     the earlier picks into `excludeInstanceIds`, and that merge keeps
     *     only `type: "permanent"` picks (`game.ts` —
     *     `excludingPriorTargets`, mirrored in `gre/moves.ts` and
     *     `gre/activation.ts`). On a graveyard-card, player or spell group
     *     the word "another" would compile and then not be honoured — the
     *     one thing a fail-closed compiler may not do with a printed word.
     */
    allocate(
        requirement: TargetRequirement,
        another: PrintedExclusion = false,
        sweptSet: boolean | "narrowed" = false
    ): Lowered<number> {
        const slots = announcedSlots(requirement.count);
        // CR 601.2d — a divide group's op reads the announced split, not a
        // positional slot, so its open-ended count needs none. It does need
        // to be the ONLY group: the divide budget is scoped to the whole flat
        // target list (`finalizeDivideAmounts`, `dealDamageDividedAsChosen`),
        // so a second group would be folded into the split and take damage the
        // card never gave it (Fiery Justice's DIVERGENCE, tracked-by #2910).
        const divided = requirement.divideAsChosen !== undefined;
        if (divided && this.groups.length > 0)
            return unlowerable(
                "a divided group after another target group would share its budget (CR 601.2d)"
            );
        // CR 601.2c — a swept group ("each of X targets") is read through
        // `forEach { set: "targets" }`, which iterates whatever was announced,
        // so like a divided group it needs no positional slot; it too must be
        // the ONLY group, since the sweep spans the whole flat target list.
        // A "narrowed" sweep (`forEach { set: "targets", zone }`) reads only
        // its own group's picks, so an earlier group (the opponent whose board
        // bounds it) does not enter the set.
        // The sweep reads EVERY graveyard card the spell announced, so an
        // earlier group that can name one would be swept with it.
        if (
            sweptSet === "narrowed" &&
            this.groups.some(
                (g) => g.zone !== undefined && g.zone !== "battlefield"
            )
        )
            return unlowerable(
                "a swept graveyard group after another graveyard group would sweep both (CR 601.2c)"
            );
        // … and so would a later one.
        if (this.sweptGraveyard && requirement.zone === "graveyard")
            return unlowerable(
                "a graveyard group after a swept graveyard group would be swept with it (CR 601.2c)"
            );
        if (sweptSet === true && this.groups.length > 0)
            return unlowerable(
                "a swept target group after another target group would sweep both (CR 601.2c)"
            );
        if (slots === null && !divided && !sweptSet)
            return unlowerable(
                "a variable target count has no positional slot (CR 601.2c)"
            );
        if (this.groups.length === 0) {
            if (another === "other") {
                if (this.onSpell)
                    return unlowerable(
                        '"other target" names no earlier target here (CR 115.3)'
                    );
                this.groups.push(requirement);
            } else if (another && this.firstAnotherThan === undefined)
                return unlowerable(
                    '"another target" names no earlier target here (CR 115.3)'
                );
            else
                this.groups.push(
                    another
                        ? {
                              ...requirement,
                              ...firstAnother(this.firstAnotherThan!),
                          }
                        : requirement
                );
        } else {
            // CR 115.3 — the word "another" is the ONLY thing that excludes an
            // earlier pick. A plain second "target" (issue #3875: Agony Warp's
            // two pumps, Bounty of Might's three) is an independent group
            // that may name the same object, and a kicker-gated sentence is
            // always one (CR 702.33g, issue #4220): "has its effect only if
            // that spell was kicked", so its target is a NEW instance of the
            // word "target" whether or not the card printed "another", and
            // the announcement expresses it as its own group rather than as
            // a widened count (`announcedOnlyIfKicked`).
            const plain = !another;
            if (this.openEnded)
                return unlowerable(
                    "a target group after a variable-width announcement has no fixed positional slot (CR 601.2c)"
                );
            if (!plain && !excludableByPriorPicks(requirement))
                return unlowerable(
                    '"another target" is honoured only against battlefield permanents (CR 115.3)'
                );
            // CR 115.3 — a printed "another" is a DIRECTIVE on the later
            // group (`excludePriorTargets`, issue #3236): when the target walk
            // reaches it, every pick already made for an earlier group is
            // merged into `excludeInstanceIds`, which is the filter
            // `getLegalTargets`, `selectTarget` and the client's highlight
            // already read.
            this.groups.push(
                plain ? requirement : excludingPriorPicks(requirement, another)
            );
        }
        this.firsts.push(this.width);
        this.width += slots ?? 0;
        if (!fixedWidth(requirement.count)) this.openEnded = true;
        if (sweptSet === "narrowed") this.sweptGraveyard = true;
        return lowered(this.firsts[this.firsts.length - 1]!);
    }

    /** Does a `forEach { set: "targets", zone: "graveyard" }` read this
     *  announcement? It reads EVERY graveyard card of it, whichever group. */
    private sweptGraveyard = false;

    /**
     * Is the announcement's total width already decided by the CARD rather
     * than by the cast? A variable-width group ("up to two") and a kicked
     * widening both make it depend on choices made at announcement, and a
     * group allocated after either would be indexed from a width nobody can
     * write down at compile time.
     */
    private openEnded = false;

    requirements(): readonly TargetRequirement[] {
        return this.groups;
    }

    /** The first positional slot of group `index` (see the class header). */
    firstSlotOf(index: number): number | undefined {
        return this.firsts[index];
    }

    private kicked?: TargetRequirement;
    private kickerGatedGroups = 0;

    /**
     * CR 702.33g — settle the group(s) a kicker gate announced, into one of
     * the TWO encodings the engine has for "the spell's controller chooses
     * those targets only if that spell was kicked".
     *
     * 1. **The count-widening swap** (`CardDefinition.kickedTargetRequirement`)
     *    — the base requirement with a WIDER count, swapped in at
     *    announcement. The catalogue writes Magma Burst and Falling Timber
     *    ("any target" 1 → 2) this way, and the encoding carries the exclusion
     *    for free: CR 601.2c forbids naming one object twice for a single
     *    instance of the word "target", so a count of 2 is already "another".
     *    Admitted ONLY for a gate that printed "another" over the SAME
     *    descriptor the base announced — a wider count is the only thing it
     *    can say. PREFERRED when it applies, so every card already on it keeps
     *    its behaviour and its prompt (issue #4220).
     * 2. **The gated GROUP** (`TargetRequirement.announcedOnlyIfKicked`, issue
     *    #4220) — an independent group with its own descriptor and its own
     *    count, announced only on a kicked cast. This is the shape for a gate
     *    naming a DIFFERENT set ("Destroy target artifact or enchantment. If
     *    this spell was kicked, it deals damage ... to target creature"),
     *    which has no count to widen: widening would offer two artifacts, a
     *    different spell.
     *
     * Either way the announcement is OPEN-ENDED afterwards — its width now
     * depends on the kicker decision, so a later group's positional slot could
     * not be written down (`allocate` refuses one).
     */
    foldKickerGatedTargets(before: number): Lowered<true> {
        // UNREACHABLE by construction and kept for the same reason
        // `castAdjustedTargetRequirement`'s morph branch is (`game.ts`): both
        // settlements below set `openEnded`, so a SECOND gate's group is
        // refused by `allocate` first, with its own message ("a target group
        // after a variable-width announcement has no fixed positional slot"),
        // which `kickerLine.test.ts` pins. This is the line that stays right
        // if the width bookkeeping ever changes.
        if (this.kicked !== undefined || this.kickerGatedGroups > 0)
            return unlowerable(
                "two kicker gates each announce a target (CR 702.33g)"
            );
        if (this.groups.length !== before + 1)
            return unlowerable(
                "one kicker gate announces more than one target group (CR 702.33g)"
            );
        const base = this.groups[before - 1];
        const gated = this.groups[before]!;
        const gatedSlots = announcedSlots(gated.count);
        if (gatedSlots === null)
            return unlowerable(
                "a variable target count has no positional slot (CR 601.2c)"
            );
        const baseSlots =
            base === undefined ? null : announcedSlots(base.count);
        if (
            before === 1 &&
            base !== undefined &&
            baseSlots !== null &&
            JSON.stringify({ ...base, excludePriorTargets: true }) ===
                JSON.stringify(gated)
        ) {
            // Encoding 1. The group is dropped but its slots are NOT
            // reclaimed: the gated op already points at index `baseSlots`,
            // which only the kicked announcement fills, and a later group
            // reusing that index would collide with it.
            this.kicked = { ...base, count: baseSlots + gatedSlots };
            this.groups.pop();
            this.firsts.pop();
            this.openEnded = true;
            return lowered(true);
        }
        // Encoding 2. The group stays where it was allocated, carrying the
        // gate as a declaration the announcement reads (CR 601.2c — "A spell
        // may require some targets only if an alternative or additional cost
        // (such as a kicker cost) ... was chosen for it"). Its slots keep the
        // indices `allocate` handed the gated ops, because on a kicked cast
        // every earlier group is announced in full before it.
        this.groups[before] = { ...gated, announcedOnlyIfKicked: true };
        this.kickerGatedGroups += 1;
        this.openEnded = true;
        return lowered(true);
    }

    /**
     * CR 702.33g + CR 601.2d — a kicker gate that REPLACES a divided group's
     * budget ("prevent the next 6 damage this way instead"). The division is
     * announced with the targets, so the kicked announcement is the base
     * requirement with the new total, swapped in at cast
     * (`kickedTargetRequirement`); the group and its count are the same either
     * way, so no positional slot moves. Refused unless the base is the one
     * group, a divided one.
     */
    swapKickedDivideTotal(total: number): Lowered<true> {
        const base = this.groups[0];
        if (
            this.kicked !== undefined ||
            this.groups.length !== 1 ||
            base?.divideAsChosen === undefined
        )
            return unlowerable(
                "a kicked budget replaces the budget of the one divided group (CR 702.33g)"
            );
        this.kicked = {
            ...base,
            divideAsChosen: { ...base.divideAsChosen, total },
        };
        return lowered(true);
    }

    /**
     * CR 702.33g + CR 115.2 — a kicker gate that REPLACES the spell target's
     * mana-value limit ("counter that spell if its mana value is 4 or less
     * instead"). The kicked announcement is the base requirement with the new
     * limit, swapped in at cast (`kickedTargetRequirement`); the width is the
     * same either way, so no positional slot moves. Refused unless the base is
     * the one group, a spell target already carrying a limit to replace.
     */
    swapKickedMvLimit(mvMax: number): Lowered<true> {
        const base = this.groups[0];
        if (
            this.kicked !== undefined ||
            this.groups.length !== 1 ||
            base === undefined ||
            base.type !== "spell" ||
            base.mvFilter?.max === undefined
        )
            return unlowerable(
                "a kicked mana-value limit replaces the limit of the one spell target (CR 702.33g)"
            );
        this.kicked = { ...base, mvFilter: { max: mvMax } };
        return lowered(true);
    }

    /**
     * CR 702.174m — settle the announcement of a clause a promised gift puts IN
     * PLACE of the base effect. "The spell's controller chooses those targets
     * only if the gift was promised", and the base's only if it was not, so
     * exactly one of the two announcements is made and both index from slot 0
     * (`replacement` is the replacement's own allocator). Encoded as:
     *
     *  - the same requirement on both sides, or none on either: nothing to
     *    gate, the one announcement serves both branches;
     *  - both announce, differently: the swap (`kickedTargetRequirement`);
     *  - only the replacement announces: a gated group
     *    (`announcedOnlyIfKicked`), the whole announcement of a promised cast.
     *
     * Refused: an announcement before the replaced effect, more than one group
     * on a side, and a target only the base names (no encoding drops a group
     * because a cost WAS paid).
     */
    swapPromisedTargets(
        before: number,
        replacement: TargetSlots
    ): Lowered<true> {
        const swapped = replacement.requirements();
        const base = this.groups[0];
        if (
            before !== 0 ||
            this.groups.length > 1 ||
            swapped.length > 1 ||
            this.kicked !== undefined ||
            replacement.kicked !== undefined ||
            this.kickerGatedGroups + replacement.kickerGatedGroups > 0
        )
            return unlowerable(
                "a promised gift swaps one whole target announcement (CR 702.174m)"
            );
        const own = swapped[0];
        if (own === undefined)
            return base === undefined
                ? lowered(true)
                : unlowerable(
                      "a target only the unpromised effect names has no encoding (CR 702.174m)"
                  );
        if (base === undefined) {
            this.groups.push({ ...own, announcedOnlyIfKicked: true });
            this.firsts.push(0);
            this.kickerGatedGroups += 1;
        } else if (JSON.stringify(base) !== JSON.stringify(own)) {
            this.kicked = own;
        } else return lowered(true);
        this.openEnded = true;
        return lowered(true);
    }

    /** CR 702.33g — the swapped-in announcement, if a gate folded one. */
    kickedRequirement(): TargetRequirement | undefined {
        return this.kicked;
    }

    /** CR 702.33g (issue #4220) — did a gate declare a group announced only on
     *  a kicked cast? The SECOND of the two encodings, and like the first it
     *  is a SPELL's announcement: only `announceCast` filters its group list
     *  by the kicker payment, so a site whose targets are chosen anywhere else
     *  (an activated ability, a triggered ability, a mode) must refuse it
     *  rather than emit a group nothing would ever drop. */
    hasKickerGatedGroup(): boolean {
        return this.kickerGatedGroups > 0;
    }
}

/**
 * The bookkeeping ONE walk over an ability's sentence list owns.
 *
 * Two things now share the walk, for the same reason: both are cross-sentence
 * and both break silently when a second copy exists. Target SLOTS index the
 * requirements the ability declares, so an Op emitted by sentence 2 that
 * pointed into sentence 1's private allocator would dangle. BINDING NAMES are
 * script-wide identifiers (`validateEffectScript` rejects a dangling or
 * duplicated one), so two optional sentences in one ability must not both be
 * called `$may`.
 */
/**
 * CR 601.2c — the SAME announced targets, read a second time.
 *
 * An "instead" that restates a magnitude lowers its base effect and a twin, and
 * both name the one target the ability announced. The twin is lowered through
 * these slots: each allocation must be the requirement the base allocated at
 * that position, and gets the base's index back — never a second slot.
 */
class ReplayedTargetSlots extends TargetSlots {
    private readonly source: TargetSlots;
    private next: number;
    constructor(source: TargetSlots, from: number) {
        super();
        this.source = source;
        this.next = from;
    }
    override allocate(
        requirement: TargetRequirement,
        another: PrintedExclusion = false
    ): Lowered<number> {
        const prior = this.source.requirements()[this.next];
        // The base allocated the group, so the base's `excludePriorTargets`
        // is already on the recorded requirement; the replay's own span
        // carries the word again and must agree, which the equality below
        // checks once the directive is applied the same way. At group 0 there
        // is nothing for it to exclude, and the base class refuses the word
        // outright there — so the replay refuses it too rather than dropping
        // it and letting the equality pass.
        if (another === true && this.next === 0)
            return unlowerable(
                '"another target" names no earlier target here (CR 115.3)'
            );
        const asAllocated =
            another === false || (another === "other" && this.next === 0)
                ? requirement
                : excludingPriorPicks(requirement, another);
        if (
            prior === undefined ||
            JSON.stringify(prior) !== JSON.stringify(asAllocated)
        )
            return unlowerable(
                "the replacement names a target its base effect did not (CR 601.2c)"
            );
        const first = this.source.firstSlotOf(this.next);
        if (first === undefined)
            return unlowerable(
                "the replacement names a target its base effect did not (CR 601.2c)"
            );
        this.next += 1;
        return lowered(first);
    }
    override requirements(): readonly TargetRequirement[] {
        return this.source.requirements();
    }
    override firstSlotOf(index: number): number | undefined {
        return this.source.firstSlotOf(index);
    }
    /** How many of the source's slots the replay has read back. */
    consumed(): number {
        return this.next;
    }
}

type ForEachOp = Extract<EffectOp, { op: "forEach" }>;

/**
 * CR 608.2c — a set a later sentence may name back, by how its members are
 * reached:
 * - `swept`: the permanents one `forEach` froze as it was applied. The Op is
 *   kept so the reader can give it the `bindAll` that names them;
 * - `slots`: the one announced group, its slots positional (CR 601.2c);
 * - `targets`: the one announced group with no positional slots ("X target",
 *   "each of up to N target").
 * `types`: the card types every member was read as.
 */
type GroupReferent = { readonly types: readonly string[] } & (
    | { readonly kind: "swept"; readonly op: ForEachOp }
    | { readonly kind: "slots"; readonly slot: number; readonly width: number }
    | { readonly kind: "targets" }
);

export class SentenceWalk {
    readonly targets: TargetSlots;
    private readonly binds: { count: number };
    /** CR 107.3 — the X a "where X is …" sentence defined, as lowered. */
    definedX?: EffectValue;

    constructor(
        targets: TargetSlots = new TargetSlots(),
        binds: { count: number } = { count: 0 }
    ) {
        this.targets = targets;
        this.binds = binds;
    }

    /**
     * CR 603.3d — a walk for a REFLEXIVE ability's body: its targets are
     * announced when it goes on the stack, independently of the resolving
     * ability's, so it allocates from its own slots (index 0 is ITS first
     * target); binding names stay script-wide unique.
     */
    reflexive(): SentenceWalk {
        return new SentenceWalk(new TargetSlots(), this.binds);
    }

    /**
     * CR 702.174m — a walk for a clause that stands IN PLACE of the one just
     * lowered: its announcement replaces that one's, so it allocates from its
     * own slot 0; binding names stay script-wide unique.
     */
    replacing(): SentenceWalk {
        return new SentenceWalk(new TargetSlots(), this.binds);
    }

    /**
     * CR 608.2c — a walk for a clause that REPLACES the sentence just lowered:
     * the same announced targets, none of them acted on yet, because only one
     * of the two effects happens.
     */
    insteadOf(): SentenceWalk {
        return new SentenceWalk(this.targets, this.binds);
    }

    /** A walk over the same targets from `from`, sharing binding names. */
    replaying(from: number): SentenceWalk & {
        readonly targets: ReplayedTargetSlots;
    } {
        return new SentenceWalk(
            new ReplayedTargetSlots(this.targets, from),
            this.binds
        ) as SentenceWalk & { readonly targets: ReplayedTargetSlots };
    }
    /**
     * CR 608.2c — the player whose library the last `look-reorder` looked
     * at, when that player was announced as a target: the referent of "That
     * player looks at …" in the sentence after it. Set by that lowering only,
     * so the anaphora binds to nothing it was not written for.
     */
    /**
     * CR 608.2h — an earlier sentence acted on the ability's own source (a
     * counter, a pump). `$source` is snapshotted when the script starts, so a
     * later "its power" read off it would miss the change: that read is
     * refused rather than lowered one short.
     */
    sourceModified = false;
    /**
     * CR 608.2c — the one object the sentence just before put counters on,
     * pumped, granted a keyword to or had explore, when it is not an announced target: what
     * the next sentence's "It gains trample" or "for each blight counter on
     * it" names. Any other sentence in
     * between clears it.
     */
    lastActedOn: EffectObjectSelector | null = null;
    /** CR 608.2h — an earlier sentence handled an object other than the first
     *  announced target (`leavesAnnouncedObjectNearest`): a later "If it's a
     *  Goblin" may mean that one, and is refused. */
    handledAnother = false;
    libraryLookedAt: EffectPlayerRef | null = null;
    /**
     * CR 701.20a — the player whose hand the last "reveals a card at random"
     * sentence revealed from: the revealed card is still in that hand, so
     * "that card's mana value" in a later sentence reads the picks binding
     * there. Set by that lowering only.
     */
    revealedAtRandom: EffectPlayerRef | null = null;
    /**
     * CR 701.20a — the binding of the top card a `topCard` run revealed, while
     * the effect that reads it is lowered: what "that card's mana value" names
     * there, and nowhere after.
     */
    topCard: string | null = null;
    /**
     * CR 608.2h — the announced object the last sentence acted on, with the
     * Op that acted on it: the referent of "that creature's mana value" in
     * the sentence after it. The Op is kept (not a copy) so the reader can
     * give it the `bind` that snapshots the object before it changes zone;
     * set only by the lowerings that record it, so the anaphora binds to
     * nothing it was not written for.
     */
    actedOn: {
        /** A `destroy`, `exile` or announced-target `moveZone` — each carries `bind`. */
        readonly op: { op: string; bind?: string; to?: string };
        readonly requirement: TargetRequirement;
    } | null = null;

    /**
     * CR 111.1 / CR 400.7j — the ONE object the last sentence that put
     * something onto the battlefield put there without targeting it (a token
     * created, the top creature card of a graveyard returned), with the Op
     * that did it: the referent of "that creature" and of "it" in the
     * sentences after it ("Exile it at the beginning of the next end step").
     * The Op is kept so a reader can give it the `bind` that names the new
     * object (the same lazy binding `actedOn` uses). `slots` is the number of
     * target slots announced before it; a later announcement is a nearer
     * antecedent and clears it.
     */
    introduced: {
        readonly op: { bind?: string };
        readonly creature: boolean;
        /** CR 111.1 — the object is a token a sentence created. */
        readonly token?: true;
        readonly slots: number;
    } | null = null;

    /**
     * CR 608.2c — the `distributeCountersAsChosen` Op the LAST sentence
     * lowered to, with the counter kind it put on: the antecedent of "each
     * counter you put on a creature this way". The Op is kept so the reader
     * can give it the `bind` that records the counters actually placed; any
     * other sentence in between forgets it (`lowerSentence`).
     */
    distributed: {
        readonly op: { bind?: string };
        readonly counter: string;
    } | null = null;

    /**
     * CR 400.7j — the `destroy` Op of the sweep the sentence just before
     * lowered to, when nothing came before that sweep: the antecedent of "put
     * into your graveyard this way". The Op is kept so the reader can give it
     * the `bindAll` that records the cards that arrived. Only a sweep that
     * OPENS the effect is recorded — behind another sentence "this way" may
     * name what that one did too — and any later sentence forgets it.
     */
    sweptDestroy: { bindAll?: string } | null = null;
    /** Whether some sentence of this effect was already lowered. */
    anyLowered = false;

    /**
     * CR 608.2c — an earlier sentence dealt damage to the ONE announced target
     * (slot 0): the antecedent of "dealt damage this way". Set by the
     * `deal-damage` lowering only.
     */
    damagedTarget = false;

    /** A destroy/exile/move sat behind a gate, so no live read of its target is safe. */
    gatedRemoval = false;

    /** CR 400.7 — an earlier sentence moved a member of an announced group, so
     *  "those creatures" no longer names the group's slots. */
    groupMoved = false;

    /**
     * CR 608.2d + CR 608.2c — the body of the `forEach` over the ONE own
     * permanent the LAST sentence picked as it applied ("Put a +1/+1 counter
     * on a creature you control."): the referent of the next sentence's "It".
     * That sentence is lowered into this body with "it" as `$each`; any other
     * sentence forgets it (`lowerSentence`).
     */
    chosenPermanentBody: EffectOp[] | null = null;

    /**
     * CR 608.2c — the set the sentence just before acted on: what "them" and
     * "those creatures" name. A sentence that reads it keeps it; any other
     * sentence forgets it (`lowerSentence`).
     */
    group: GroupReferent | null = null;

    /** CR 608.2c — an earlier sentence swept the battlefield or created tokens,
     *  a nearer antecedent of "those creatures" than a group announced before
     *  it. */
    namedNearerSet = false;

    /** A binding name unique within this ability's script. */
    nextBind(prefix: string): string {
        this.binds.count += 1;
        return `$${prefix}${this.binds.count}`;
    }
}

/**
 * What an announced slot may hold, per KIND of verb — the allow-list
 * `selectorsFor` checks a slot against (issue #4192).
 *
 * - `battlefield`: destroy, tap/untap, regenerate, pump, keyword grant and
 *   counters. They read the characteristics of, and write to, a PERMANENT
 *   (CR 110.1), so a slot a player can fill, or one that selects a card in
 *   another zone, is a slot they cannot act on.
 * - `zone-change`: `moveZone`. It reads a card in ANY zone (a graveyard return
 *   is its commonest form), but a player is still not a thing that moves.
 * - `damage`: CR 115.4 / CR 120.3 — damage is dealt to a creature,
 *   planeswalker, battle OR player, so "any target" is exactly the slot it
 *   wants.
 */
type SlotReach = "battlefield" | "zone-change" | "damage";

/**
 * CR 509.1b + CR 701.19c — a creature-only turn lock ("can't block this turn",
 * "can't be regenerated this turn") on its subject. Behind the pronoun, the one
 * target announced before it must be announced as a creature: "it" after
 * "target permanent" may name a land, which neither lock reads.
 */
function announcedCreatureSelector(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectObjectSelector> {
    if (subject.kind === "announced-pronoun") {
        const only = soleObjectGroup(slots);
        if (
            only === null ||
            announcedTypes(only.requirement).join() !== "Creature"
        )
            return unlowerable(
                '"it" under a creature-only lock names one target announced as a creature (CR 608.2h)'
            );
    }
    return objectSelector(subject, slots, site);
}

/** The card types a slot announces, however many the requirement lists. */
function announcedTypes(requirement: TargetRequirement): ReadonlyArray<string> {
    return Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
}

/**
 * Why `reach` cannot act on this slot, or `null` when it can.
 *
 * Each refusal is its OWN string: `oracle:report --gap` ranks a refusal by the
 * text it carries, so two reasons are two Grammar Gaps and one shared reason
 * would size neither ("each stays refused under its own gap key",
 * `targetFilter.ts`). Neither collides with the colour change's own pair
 * (`colorChangeSelector`), whose subject is a different characteristic.
 */
function slotReachRefusal(
    requirement: TargetRequirement,
    reach: SlotReach
): string | null {
    if (reach === "damage") return null;
    // CR 115.4 — "any target" (and a printed "creature or player" union) may
    // be filled by a player, which is not an object (CR 109.1) and has none of
    // the characteristics these verbs read or write. A scalar `"player"` was
    // already refused, under its own reason, by the caller.
    if (announcedTypes(requirement).some((t) => t === "any" || t === "player"))
        return '"any target" may be a player, which is not an object (CR 115.4, CR 109.1)';
    if (reach === "zone-change") return null;
    // CR 400.1 / CR 110.1 — a permanent is a card ON THE BATTLEFIELD, and the
    // battlefield verbs write there. A `zone` other than the battlefield, or
    // the `"card"` type that only ever selects outside it, announces a slot
    // whose object is somewhere the verb does not reach.
    if (
        (requirement.zone !== undefined &&
            requirement.zone !== "battlefield") ||
        announcedTypes(requirement).includes("card")
    )
        return "a card outside the battlefield is not a permanent (CR 110.1, CR 400.1)";
    return null;
}

/** An announced group and the first positional slot it fills. */
interface AnnouncedGroup {
    readonly requirement: TargetRequirement;
    readonly slot: number;
}

/**
 * CR 608.2c + CR 109.1 — the ONE announced group a later "it" or "that
 * creature" can mean. A player is not an object, so a player announced beside
 * it ("Target player draws three cards. … tap target creature …") is no second
 * candidate; every other group is, and two candidates are none.
 */
function soleObjectGroup(slots: TargetSlots): AnnouncedGroup | null {
    const groups = slots.requirements();
    const objects = groups.flatMap((group, index) =>
        announcedTypes(group).every((type) => type === "player") ? [] : [index]
    );
    const slot = objects.length === 1 ? slots.firstSlotOf(objects[0]!) : null;
    return slot === null || slot === undefined
        ? null
        : { requirement: groups[objects[0]!]!, slot };
}

/**
 * CR 608.2c — whether an announced group is ONE object a later "it" can name:
 * exactly one target, or "up to one" (nothing chosen → "it" names nothing and
 * the instruction does nothing, CR 101.3).
 */
function namesAtMostOneObject(count: TargetRequirement["count"]): boolean {
    return count === 1 || isUpToOneTarget(count);
}

/**
 * CR 115.1 — the object(s) a verb acts on, and the ONE place a target group is
 * announced.
 *
 * `single` is what the two exported shapes differ by, and it is checked
 * BEFORE the allocation so a verb that cannot fan out refuses a wide
 * announcement instead of consuming a slot for it: acting on the first slot
 * and dropping the rest is the half-a-feature "up to two" used to be refused
 * for — the card would read as printed and do half of what it says.
 *
 * `reach` is the ALLOW-list of announced-slot shapes the calling verb can act
 * on (`SlotReach`): a shape the verb has not been shown is refused rather than
 * allocated, because the shape a refusal list forgets is the one that compiles
 * to an ability that is activated legally, targeted legally, and then reaches
 * an object that is not where it looks (issue #4192).
 */
function selectorsFor(
    subject: SubjectIR,
    slots: TargetSlots,
    single: boolean,
    reach: SlotReach,
    site: SiteOptions
): Lowered<EffectObjectSelector[]> {
    if (subject.kind === "self") return lowered([{ ref: "$source" }]);
    // CR 303.4b / CR 115.10 — the Aura's host is named by the ability's own
    // text, never announced, so no slot is consumed: `$host` is the attachment
    // snapshot every ability site is seeded with (issue #1341). Reached only
    // from the pump and keyword-grant verbs on an Aura and, CR 301.5a, the
    // counters verb on an Equipment's trigger — the verbs that parse it.
    if (subject.kind === "host") return lowered([{ ref: "$host" }]);
    // CR 608.2h — "it" names whatever the SITE printed before the sentence…
    if (subject.kind === "pronoun") {
        if (site.conditionObject !== undefined)
            return lowered([site.conditionObject]);
        // …unless the script has announced a target first, in which case THAT
        // is the nearer antecedent ("Destroy target creature. It …" names the
        // creature, not the head's subject) and the site's referent is the
        // wrong one. Refused rather than guessed — the same rule the
        // intervening-if pronoun guard applies one layer up.
        const only = soleObjectGroup(slots);
        if (
            site.pronounNamesAnnouncedTarget === true &&
            only !== null &&
            namesAtMostOneObject(only.requirement.count)
        )
            return lowered([{ target: only.slot }]);
        if (slots.requirements().length > 0)
            return unlowerable(
                '"it" follows an announced target, which is the nearer antecedent (CR 608.2h)'
            );
        const object = site.antecedents?.object;
        return object !== undefined
            ? lowered([object])
            : unlowerable('"it" names no object at this site');
    }
    // CR 608.2h — "that creature" names what the head named, unless an earlier
    // announced target is the nearer antecedent. A creature an earlier
    // sentence put onto the battlefield is nearer than the targets announced
    // before it (`SiteAntecedents.creatureAfterSlots`).
    if (subject.kind === "that-creature") {
        if (
            slots.requirements().length >
            (site.antecedents?.creatureAfterSlots ?? 0)
        )
            return unlowerable(
                '"that creature" follows an announced target, which is the nearer antecedent (CR 608.2h)'
            );
        const creature = site.antecedents?.creature;
        return creature !== undefined
            ? lowered([creature])
            : unlowerable('"that creature" names no creature at this site');
    }
    if (subject.kind === "player")
        return unlowerable("a player is not an object (CR 109.1)");
    // CR 400.7e — "that card" is a card in a graveyard, which only a zone
    // change can act on; `lowerMoveZone` binds it, every other verb refuses.
    if (subject.kind === "that-card")
        return unlowerable('"that card" is read only as a returned card');
    // CR 701.6a — "that spell" is read only by the counter verb.
    if (subject.kind === "that-spell")
        return unlowerable('"that spell" is read only as a countered spell');
    // CR 115.1 — a sweep announces nothing, so there is no slot to point at;
    // only the verbs that fan out (`sweepOps`) read one.
    if (subject.kind === "mass")
        return unlowerable("a sweep is not a single object (CR 110.1)");
    // CR 608.2d — an own-permanent pick is raised as the effect applies, so
    // there is no selector to point at; only the counters verb reads one.
    if (subject.kind === "own-permanent-choice")
        return unlowerable(
            "a permanent picked as the effect applies is read only by the counters verb (CR 608.2d)"
        );
    // CR 601.2c — an X-wide group has no positional slot for the same
    // reason: only the verbs that fan out (`sweepOps`) read one.
    if (subject.kind === "target-group")
        return unlowerable(
            "an X-wide target group has no positional slot (CR 601.2c)"
        );
    // CR 120.3 — the same two-set union, and the same reason: it names TWO
    // disjoint recipients, so there is no ONE slot to point at. Only
    // `deal-damage` and `prevent-next-damage` read it, and their own lowering
    // branches on the kind before reaching this helper.
    if (subject.kind === "each-creature-and-player")
        return unlowerable(
            "each creature and each player is two recipient sets, not one object (CR 120.3)"
        );
    if (subject.kind === "each-opponent-and-their-creatures")
        return unlowerable(
            "each opponent and their creatures is two recipient sets, not one object (CR 120.3)"
        );
    // CR 608.2c + CR 608.2h — a later spell sentence's "It" names the ONE
    // single-object target announced before it; `lowerSentence` has already
    // refused the walks where that slot no longer names the object.
    // CR 115.1 + CR 608.2c — "the creature you control" names the ONE group
    // announced under that descriptor; none or several is no referent.
    if (subject.kind === "announced-by-descriptor") {
        const groups = slots
            .requirements()
            .flatMap((group, index) =>
                JSON.stringify(group) === JSON.stringify(subject.requirement)
                    ? [index]
                    : []
            );
        const only = groups.length === 1 ? groups[0]! : null;
        const slot = only === null ? undefined : slots.firstSlotOf(only);
        return slot !== undefined &&
            namesAtMostOneObject(subject.requirement.count)
            ? lowered([{ target: slot }])
            : unlowerable(
                  "a target named by its descriptor names exactly one group announced before it (CR 608.2c)"
              );
    }
    // CR 608.2c — "that artifact": the one permanent announced before it, and
    // only when the announcement promised that type.
    if (subject.kind === "announced-by-type") {
        const group = soleObjectGroup(slots);
        const types = group === null ? [] : announcedTypes(group.requirement);
        const named =
            !headNamesAnotherObject(site) &&
            site.antecedents?.headSubjectIsObject !== true &&
            group !== null &&
            slotReachRefusal(group.requirement, "battlefield") === null &&
            !types.some((t) => t === "spell" || t === "spell-or-permanent") &&
            (subject.noun === null || types.join() === subject.noun);
        return named && namesAtMostOneObject(group.requirement.count)
            ? lowered([{ target: group.slot }])
            : unlowerable(
                  `"that ${(subject.noun ?? "permanent").toLowerCase()}" names no one target announced as such (CR 608.2c)`
              );
    }
    if (subject.kind === "that-group")
        return site.groupMember !== undefined
            ? lowered([site.groupMember])
            : site.groupSlots !== undefined && !single
              ? lowered([...site.groupSlots])
              : unlowerable(
                    "a set named back is read on a verb that acts on each member (CR 608.2c)"
                );
    if (subject.kind === "announced-pronoun") {
        if (
            site.chosenPermanent !== undefined &&
            slots.requirements().length === 0
        )
            return lowered([site.chosenPermanent]);
        const group = soleObjectGroup(slots);
        const only = group?.requirement;
        // CR 110.1 — the pronoun names a PERMANENT on the battlefield; a
        // spell or a card in another zone is not that object.
        return group !== null &&
            only !== undefined &&
            namesAtMostOneObject(only.count) &&
            (only.zone === undefined || only.zone === "battlefield") &&
            announcedTypes(only).every((type) =>
                ACTED_ON_PERMANENT_TYPES.has(type)
            )
            ? lowered([{ target: group.slot }])
            : unlowerable(
                  '"it" names the one permanent target announced before it, and there is not exactly one (CR 608.2h)'
              );
    }
    if (subject.requirement.type === "player")
        return unlowerable("a player is not an object (CR 109.1)");
    // CR 112.1 / CR 110.1 — a SPELL is a card on the STACK; a permanent is a
    // card on the battlefield. Every verb reaching this helper acts on the
    // battlefield, so a spell target here is a line misread, not a narrower
    // one: "Return target spell to its owner's hand" is CR 400.7's stack
    // departure, which has an Op of its own (`moveSpellFromStack`, issue
    // #2605) precisely because it is NOT a permanent bounce and NOT a counter
    // (CR 701.6a — a counter CANCELS the spell; a bounce does not, so nothing
    // watching for a countered spell sees one). Lowering it as `moveZone`
    // compiled Reprieve into a spell
    // that does something else. The stack verbs read their own selector.
    //
    // CR 115.2 — the "spell OR permanent" union is refused here for the same
    // reason and one more: half of what it announces is not on the
    // battlefield at all, so a battlefield verb reading it would act on some
    // of its legal targets and silently no-op on the rest. The only verbs
    // that may read it are the ones that work in both zones (`setColor`'s
    // layer-5 colour change, CR 613.1e), and they call their own selector.
    if (subject.requirement.type === "spell-or-permanent")
        // Its OWN reason, not the bare spell's: `oracle:report --gap` ranks a
        // refusal by the string it carries, and the two phrases are two
        // Grammar Gaps ("each stays refused under its own gap key",
        // `targetFilter.ts`). Collapsed, "Destroy target spell or permanent."
        // would rank inside "Destroy target spell." and neither would be
        // sized.
        return unlowerable(
            "a spell-or-permanent slot spans two zones; a battlefield verb reads one (CR 115.2)"
        );
    if (subject.requirement.type === "spell")
        return unlowerable(
            "a spell is on the stack, not the battlefield (CR 112.1)"
        );
    const refusal = slotReachRefusal(subject.requirement, reach);
    if (refusal !== null) return unlowerable(refusal);
    const width = announcedSlots(subject.requirement.count);
    if (width === null)
        return unlowerable(
            "a variable target count has no positional slot (CR 601.2c)"
        );
    if (single && width !== 1)
        return unlowerable(
            "this verb acts on one object, and the sentence announced more (CR 601.2c)"
        );
    // CR 107.3 — "with mana value X" reads the X the source announced; a
    // source with no {X} would silently read 0.
    if (
        (subject.requirement.mvFilter?.equals === "X" ||
            subject.requirement.mvFilter?.max === "X") &&
        !site.allowX
    )
        return unlowerable(
            "a target filter reads X but its source announces no {X} (CR 107.3)"
        );
    const first = slots.allocate(
        subject.requirement,
        printedExclusion(subject)
    );
    if (!first.ok) return first;
    return lowered(
        Array.from({ length: width }, (_, i) => ({ target: first.value + i }))
    );
}

/**
 * CR 702.34a / 514.2 (issue #4756) — "target instant or sorcery card in your
 * graveyard gains flashback until end of turn. The flashback cost is equal to
 * its mana cost." lowers to ONE `grantFlashback` on the announced slot.
 *
 * Read for exactly the subject the corpus prints: ONE target card in YOUR
 * graveyard whose type is instant, sorcery, or either. CR 702.34a lets a
 * flashback cast happen only "if the resulting spell is an instant or sorcery
 * spell", so a wider type ("target card") would grant a Flashback the card
 * could never use; another player's graveyard and "up to" counts are
 * neighbours no card prints, refused rather than guessed.
 */
function lowerGrantFlashback(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (
        subject.kind !== "target" ||
        subject.requirement.zone !== "graveyard" ||
        subject.requirement.controller !== "you"
    )
        return unlowerable(
            "a flashback grant is read for a target card in your graveyard (CR 702.34a)"
        );
    if (subject.requirement.count !== 1)
        return unlowerable(
            "a flashback grant is read for exactly one target (CR 702.34a)"
        );
    if (
        !announcedTypes(subject.requirement).every(
            (type) => type === "Instant" || type === "Sorcery"
        )
    )
        return unlowerable(
            "a flashback grant is read for an instant or sorcery card (CR 702.34a)"
        );
    const card = objectSelector(subject, slots, site, "zone-change");
    if (!card.ok) return card;
    if (!("target" in card.value))
        return unlowerable(
            "a flashback grant names an announced target (CR 702.34a)"
        );
    return lowered([{ op: "grantFlashback", card: card.value }]);
}

/** The single object a verb with no fan-out acts on (see `selectorsFor`). */
function objectSelector(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions,
    reach: SlotReach = "battlefield"
): Lowered<EffectObjectSelector> {
    const one = selectorsFor(subject, slots, true, reach, site);
    return one.ok ? lowered(one.value[0]!) : one;
}

/** CR 601.2c — an announced group of exactly N > 1 targets, N printed. */
function isExactGroup(subject: SubjectIR): boolean {
    return (
        subject.kind === "target" &&
        typeof subject.requirement.count === "number" &&
        subject.requirement.count > 1
    );
}

/**
 * CR 601.2c — every positional slot ONE announced target group occupies.
 *
 * `objectSelector`'s fan-out twin: "Return up to two target creature cards
 * from your graveyard to your hand" announces one group two slots wide, and
 * the Effect Script names each slot with its own op (`{ target: 0 }`,
 * `{ target: 1 }` — the shape the hand-written Force of Vigor already
 * writes). CR 601.2c — under an "up to N" head the player announces HOW MANY
 * targets they will choose, so a slot they did not fill was never a target at
 * all: its op finds nothing and does nothing, and the same pair of ops is
 * right for zero, one and two chosen targets.
 */
function objectSelectors(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectObjectSelector[]> {
    return selectorsFor(subject, slots, false, "zone-change", site);
}

/**
 * CR 613.1e — the object a layer-5 colour change acts on.
 *
 * The one selector in this file that spans both zones, because the effect
 * does: colour is a characteristic (CR 109.3) of an OBJECT (CR 109.1), and
 * CR 105.3's replacement applies to a spell on the stack exactly as it does
 * to a permanent ("target spell or permanent becomes the color of your
 * choice", Blind Seer; "target instant or sorcery spell …", Vodalian
 * Mystic). So it accepts the source, a permanent slot, a spell slot and
 * CR 115.2's union — everything `objectSelector` accepts, plus the two stack
 * shapes it refuses — and nothing else: a player has no colour (CR 109.1),
 * and a sweep announces no slot to point at (CR 115.1).
 */
function colorChangeSelector(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectObjectSelector> {
    if (subject.kind !== "target") return objectSelector(subject, slots, site);
    const requirement = subject.requirement;
    // An ALLOW-list, not a refusal list, because the two shapes that have to
    // be refused here are the two a refusal list forgets. `"any"` (CR 115.4 —
    // "any target") announces a slot a PLAYER can fill, and a player has no
    // colour; `zone: "graveyard"` announces a card outside both zones this Op
    // writes (`setColorOverride` reaches a permanent or a spell and nothing
    // else). Either one lowers to an ability that is legally activated, whose
    // target is legally chosen, and that then does nothing — the silent shape
    // the compiler exists to refuse. No printed card spells either, so this
    // guard is unreachable from the corpus today and stays as the second line.
    if (
        requirement.type === "spell" ||
        requirement.type === "spell-or-permanent"
    )
        return slotFor(requirement, slots);
    if (requirement.type === "player" || requirement.type === "any")
        return unlowerable("a player has no color (CR 109.1)");
    if (requirement.type === "card" || requirement.zone === "graveyard")
        return unlowerable(
            "a colour change reaches the battlefield and the stack (CR 613.1e)"
        );
    return slotFor(requirement, slots);
}

/**
 * CR 305.7 — the object a layer-4 land-type change acts on.
 *
 * An ALLOW-list of ONE shape, and the narrowest selector in this file,
 * because the rule it serves is narrow in the CR itself: CR 305.7 is written
 * about a LAND, and the sentence it reads never announces anything else. A
 * `setSubtype` pointed at a creature would write "Island" into that
 * creature's subtype line — CR 305.7's mana ability comes with the LAND card
 * type (CR 305.6), so the permanent would take the name and none of the
 * meaning, and the card would be legally activated, legally targeted, and
 * quietly wrong (the shape issue #4192 exists to refuse).
 *
 * `$source` is refused for the same reason and one more: the ability's own
 * source is a land only on a card that prints one, nothing in this file can
 * check that, and no corpus card spells the self form.
 *
 * The `count` leg is the one axis no printed line can reach — a plural
 * subject prints "become", which the rule's own pattern does not match — and
 * it is here anyway, like the second line of `colorChangeSelector` above,
 * because a fan-out this selector cannot express would otherwise lower to
 * `{ target: 0 }` and silently drop every other announced land.
 */
function landTypeChangeSelector(
    subject: SubjectIR,
    slots: TargetSlots
): Lowered<EffectObjectSelector> {
    if (subject.kind !== "target")
        return unlowerable(
            "a land-type change is read only on an announced target (CR 115.1)"
        );
    const requirement = subject.requirement;
    if (
        requirement.type !== "Land" ||
        requirement.count !== 1 ||
        (requirement.zone !== undefined && requirement.zone !== "battlefield")
    )
        return unlowerable(
            "a land-type change reaches ONE land on the battlefield (CR 110.1, CR 305.7)"
        );
    return slotFor(requirement, slots);
}

/** CR 115.1 / 205.1a — the ONE announced creature a chosen-type change
 *  reaches; any other subject shape would silently drop recipients. */
function chosenTypeSelector(
    subject: SubjectIR,
    slots: TargetSlots
): Lowered<EffectObjectSelector> {
    if (subject.kind !== "target")
        return unlowerable(
            "a chosen-type change is read only on an announced target (CR 115.1)"
        );
    const requirement = subject.requirement;
    if (
        requirement.type !== "Creature" ||
        requirement.count !== 1 ||
        (requirement.zone !== undefined && requirement.zone !== "battlefield")
    )
        return unlowerable(
            "a chosen-type change reaches ONE creature on the battlefield (CR 110.1, CR 205.1a)"
        );
    return slotFor(requirement, slots);
}

/** Announce `requirement` and point an Op at the slot it took (CR 601.2c). */
function slotFor(
    requirement: TargetRequirement,
    slots: TargetSlots
): Lowered<EffectObjectSelector> {
    const index = slots.allocate(requirement);
    return index.ok ? lowered({ target: index.value }) : index;
}

/**
 * CR 701.13a — "Exile target spell" / "Exile any number of target spells":
 * each announced spell leaves the stack for its owner's exile through
 * `moveSpellFromStack`, which is not a counter (CR 701.6a), so "can't be
 * countered" does not stop it. The one spell is its slot; the open-ended group
 * (CR 601.2c, from zero) is the announcement's only group, read through the
 * stack-narrowed `forEach { set: "targets", zone: "stack" }`. A flicker of a
 * spell and every other width are refused.
 */
function exileSpellsOps(
    sentence: Extract<EffectSentenceIR, { kind: "exile" }>,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const subject = sentence.subject;
    if (subject.kind !== "target")
        return unlowerable("a stack verb names an announced spell (CR 112.1)");
    if (sentence.returnsToBattlefield === true)
        return unlowerable(
            "a spell exiled from the stack is not returned by this frame (CR 400.7)"
        );
    const count = subject.requirement.count;
    if (count === 1) {
        const spell = spellSelector(subject, slots, site);
        if (!spell.ok) return spell;
        if ("ref" in spell.value)
            return unlowerable("an exiled spell is an announced spell");
        return lowered([
            {
                op: "moveSpellFromStack",
                target: spell.value,
                destination: "exile",
            },
        ]);
    }
    if (
        typeof count === "object" &&
        count.min === 0 &&
        count.max === undefined
    ) {
        const index = slots.allocate(subject.requirement, false, true);
        if (!index.ok) return index;
        return lowered([
            {
                op: "forEach",
                select: { set: "targets", zone: "stack" },
                effects: [
                    {
                        op: "moveSpellFromStack",
                        target: { ref: "$each" },
                        destination: "exile",
                    },
                ],
            },
        ]);
    }
    return unlowerable(
        "a spell group is exiled one spell or any number at a time (CR 601.2c)"
    );
}

/**
 * CR 112.1 — the announced SPELL a stack verb acts on.
 *
 * `objectSelector`'s twin one zone over, and separate for the reason that
 * helper refuses a spell at all: the two sets of verbs are disjoint, and a
 * single selector serving both would make every battlefield verb able to read
 * a stack object by accident.
 *
 * Its own guard is UNENTERABLE today and deliberately kept: the counter rule
 * checks the same two facts before it builds the IR (`effectClause.ts` — a
 * subject that is not an announced spell fails the sentence), so no input
 * reaches this refusal. It is the second line, on the side that would still
 * be right if a future stack verb reached here from a rule that did not
 * check — which is the only way a lowering learns of a grammar's mistake.
 */
function spellSelector(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<{ target: number } | { ref: string }> {
    // CR 603.2 + CR 608.2h — "counter it": the spell the head's event named,
    // unless an announced target is the nearer antecedent.
    if (subject.kind === "pronoun") {
        if (slots.requirements().length > 0)
            return unlowerable(
                '"it" follows an announced target, which is the nearer antecedent (CR 608.2h)'
            );
        const spell = site.antecedents?.spell;
        return spell !== undefined
            ? lowered(spell)
            : unlowerable('"it" names no spell at this site');
    }
    if (subject.kind !== "target" || subject.requirement.type !== "spell")
        return unlowerable("a stack verb names an announced spell (CR 112.1)");
    // CR 107.3 — "with mana value X" reads the X the source announced; a
    // source with no {X} would silently read 0.
    if (subject.requirement.mvFilter?.equals === "X" && !site.allowX)
        return unlowerable(
            "a target filter reads X but its source announces no {X} (CR 107.3)"
        );
    const index = slots.allocate(
        subject.requirement,
        printedExclusion(subject)
    );
    return index.ok ? lowered({ target: index.value }) : index;
}

function playerRef(
    ref: PlayerRefIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectPlayerRef> {
    switch (ref.kind) {
        case "you":
            return lowered("controller");
        // The player the site's head named; none, no binding.
        case "that-player":
        case "that-opponent": {
            const word =
                ref.kind === "that-player" ? "that player" : "that opponent";
            // A player the body itself introduced ("target opponent … That
            // player …") is the nearer antecedent; binding the head's would
            // name the wrong player, so the line is refused instead.
            if (slots.requirements().some((r) => r.type === "player"))
                return unlowerable(
                    `"${word}" may name the announced target, not the head's player`
                );
            const named =
                ref.kind === "that-player"
                    ? site.antecedents?.player
                    : site.antecedents?.opponent;
            return named !== undefined
                ? lowered(named)
                : unlowerable(`"${word}" names no player at this site`);
        }
        // CR 102.2 — the opponents of the head's player; the two-player
        // engine (ADR 0010) has exactly one per player.
        case "opponents-of-that-player": {
            if (slots.requirements().some((r) => r.type === "player"))
                return unlowerable(
                    '"that player" may name the announced target, not the head\'s player'
                );
            const named = site.antecedents?.player;
            return named !== undefined
                ? lowered({ opponentOf: named })
                : unlowerable('"that player" names no player at this site');
        }
        // CR 115.1d + CR 608.2c — the player a "Choose target opponent."
        // sentence announced: the ONE player group on the walk, or none.
        case "chosen-player": {
            const groups = slots.requirements();
            const players = groups.flatMap((r, i) =>
                r.type === "player" ? [i] : []
            );
            const slot =
                players.length === 1
                    ? slots.firstSlotOf(players[0]!)
                    : undefined;
            return slot !== undefined
                ? lowered({ target: slot })
                : unlowerable(
                      '"they" names the chosen player only when exactly one player target was announced'
                  );
        }
        // CR 702.5d — the player the source Aura is attached to: the
        // ability site's `$host`, which reads as a player when the Aura
        // enchants one (and skips the Op otherwise, CR 608.2b).
        case "enchanted-player":
            return lowered({ ref: "$host" });
        case "defending-player":
            return site.antecedents?.defendingPlayer !== undefined
                ? lowered(site.antecedents.defendingPlayer)
                : unlowerable(
                      '"defending player" names no player at this site'
                  );
        case "target": {
            const requirement: TargetRequirement = ref.opponent
                ? { type: "player", count: 1, controller: "opponent" }
                : { type: "player", count: 1 };
            const index = slots.allocate(requirement);
            return index.ok ? lowered({ target: index.value }) : index;
        }
        // CR 101.4 — "each player" / "each opponent" is a forEach over the
        // player set, and folding it into a single ref would silently make a
        // symmetrical effect one-sided. Refused until the construct is needed.
        case "each-player":
            return site.playerFanOut === true
                ? lowered({ ref: "$each" })
                : unlowerable('"each player" is not in grammar v0');
        case "each-opponent":
            return site.playerFanOut === true
                ? lowered("opponent")
                : unlowerable('"each player" is not in grammar v0');
        // Resolved by the damage lowering, which owns the walk it reads.
        case "that-creature-controller":
            return unlowerable(
                '"that creature\'s controller" is read only as a damage recipient'
            );
        // CR 110.2 — the controller of the land the head named.
        case "that-land-controller":
            return site.antecedents?.landController !== undefined
                ? lowered(site.antecedents.landController)
                : unlowerable(
                      '"that land\'s controller" names no land at this site'
                  );
        case "acted-on-controller":
            return unlowerable(
                '"its controller" is read only as a life recipient or a drawer'
            );
    }
}

/**
 * The damage recipient (CR 119.3), which may be an object OR a player —
 * "any target" is either at announcement, so the two cases share one slot.
 */
function damageTarget(
    subject: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectObjectSelector | { player: EffectPlayerRef }> {
    if (subject.kind === "player") {
        // CR 102.2 — in a two-player game "each opponent" is the one other
        // player, so the damage has one recipient exactly as printed.
        if (subject.player.kind === "each-opponent")
            return lowered({ player: "opponent" });
        const player = playerRef(subject.player, slots, site);
        return player.ok ? lowered({ player: player.value }) : player;
    }
    // CR 115.1 + CR 120.1 — "deals N damage to target player / opponent":
    // the recipient is a PLAYER announced as a target, which no object
    // selector names (CR 109.1). The slot is the player slot the "target
    // player" player reference announces, read as `{ player: { target } }`.
    if (
        subject.kind === "target" &&
        subject.requirement.type === "player" &&
        subject.requirement.count === 1
    ) {
        const index = slots.allocate(subject.requirement);
        return index.ok ? lowered({ player: { target: index.value } }) : index;
    }
    return objectSelector(subject, slots, site, "damage");
}

/**
 * CR 120.1 + CR 208.1 + CR 608.2h — one creature deals damage equal
 * to (twice) its own power to another (Rabid Bite, Polliwallop). The
 * DEALER is the damage source (`source`), so deathtouch, lifelink and
 * infect key off it, and its power is read live as the damage is dealt
 * (`$target<N>.power`). Each side is ONE creature: the dealer an
 * announced creature target or the "It" naming one an earlier
 * sentence announced, the recipient a creature target, or a "creature
 * or planeswalker" one (CR 120.3c). A dealer slot the legality gate
 * blanks deals nothing (CR 608.2b).
 */
function lowerDamageByPower(
    sentence: Extract<EffectSentenceIR, { kind: "deal-damage" }> & {
        dealer: SubjectIR;
    },
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (sentence.amount.kind !== "dealer-power")
        return unlowerable(
            "a creature dealer deals damage equal to its own power only (CR 120.1)"
        );
    const times = sentence.amount.times;
    const oneCreatureTarget = (side: SubjectIR): boolean =>
        side.kind === "target" &&
        side.requirement.type === "Creature" &&
        namesAtMostOneObject(side.requirement.count);
    const creatureOrPlaneswalkerTarget = (side: SubjectIR): boolean => {
        if (side.kind !== "target") return false;
        const types = announcedTypes(side.requirement);
        return (
            types.includes("Creature") &&
            types.every((t) => t === "Creature" || t === "Planeswalker") &&
            namesAtMostOneObject(side.requirement.count)
        );
    };
    const announced = slots.requirements();
    const announcedCreatureDealer =
        sentence.dealer.kind === "announced-pronoun" &&
        announced.length === 1 &&
        announced[0]!.type === "Creature" &&
        (announced[0]!.zone === undefined ||
            announced[0]!.zone === "battlefield") &&
        namesAtMostOneObject(announced[0]!.count);
    if (
        !(announcedCreatureDealer || oneCreatureTarget(sentence.dealer)) ||
        !creatureOrPlaneswalkerTarget(sentence.to)
    )
        return unlowerable(
            "damage equal to a creature's power is read from a single creature target to a single creature target (CR 120.1)"
        );
    // A `toDealer` sentence's `to` IS its dealer, so the recipient checks
    // above and below read the dealer's own requirement.
    // CR 115.3 — "other target creature" (Venom Blast) must exclude the
    // DEALER's slot, but reads here as `excludeSource`: the spell
    // itself, which excludes nothing. Refused until it lowers to the
    // dealer exclusion.
    if (
        sentence.to.kind === "target" &&
        sentence.to.requirement.excludeSource === true
    )
        return unlowerable(
            '"other target creature" would exclude the source, not the dealer (CR 115.3)'
        );
    const dealer = objectSelector(sentence.dealer, slots, site);
    if (!dealer.ok) return dealer;
    if (!("target" in dealer.value))
        return unlowerable(
            "the dealer of damage equal to its power is an announced target (CR 120.1)"
        );
    // CR 120.1 — "to itself": the dealer's own slot, announced once.
    const to =
        sentence.toDealer === true
            ? lowered(dealer.value)
            : objectSelector(sentence.to, slots, site, "damage");
    if (!to.ok) return to;
    const power = { ref: `$target${dealer.value.target}.power` };
    return lowered([
        {
            op: "dealDamage",
            amount:
                times === 1
                    ? power
                    : {
                          scaled: {
                              value: power,
                              times,
                          },
                      },
            to: to.value,
            source: dealer.value,
        },
    ]);
}

/**
 * CR 120.4a — damage whose excess is dealt to the creature's controller
 * instead: the damage sentence lowered as it stands, its one `dealDamage`
 * carrying `excessToController`. Behind "If the creature you control has
 * trample," the division is one arm of an `if` on the dealer, read as the
 * damage is dealt; without the keyword the same damage is dealt undivided.
 */
function lowerExcessToController(
    sentence: Extract<EffectSentenceIR, { kind: "deal-damage" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const base = lowerSentenceBody(
        { ...sentence, excessToController: undefined },
        walk,
        site
    );
    if (!base.ok) return base;
    const damage = base.value[0];
    if (
        base.value.length !== 1 ||
        damage?.op !== "dealDamage" ||
        !("target" in damage.to)
    )
        return unlowerable(
            "excess damage is divided on one creature target (CR 120.4a)"
        );
    const divided: EffectOp = { ...damage, excessToController: true };
    if (sentence.excessToController === "always") return lowered([divided]);
    if (damage.source === undefined)
        return unlowerable(
            '"the creature you control" names no dealer whose trample is read'
        );
    return lowered([
        {
            op: "if",
            predicate: {
                objectMatchesFilter: damage.source,
                filter: { hasAbility: "trample" },
            },
            then: [divided],
            else: [damage],
        },
    ]);
}

/** CR 608.2h — an Op that changes the ability's own source: `$source` by name,
 *  or a battlefield sweep the source may be a member of. */
function actsOnSource(op: EffectOp): boolean {
    if (op.op === "dealDamage") return false;
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].some(actsOnSource);
    if (op.op === "forEach")
        return (
            op.select.set === "permanents" &&
            op.select.controller !== "opponent" &&
            op.select.excludeSource !== true &&
            op.effects.some((inner) => inner.op !== "dealDamage")
        );
    const target = (op as { target?: unknown }).target;
    return (
        typeof target === "object" &&
        target !== null &&
        (target as { ref?: unknown }).ref === "$source"
    );
}

export function lowerSentence(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const stale = staleAnnouncedPronoun(sentence, walk);
    if (stale !== null) return unlowerable(stale);
    const chosenBody = walk.chosenPermanentBody;
    walk.chosenPermanentBody = null;
    const group = walk.group;
    walk.group = null;
    const named = groupNamed(sentence);
    if (named !== null)
        return lowerOverGroup(sentence, named, walk, site, group);
    if (chosenBody !== null && mentionsAnnouncedPronoun(sentence))
        return lowerIntoChosenPermanent(sentence, walk, site, chosenBody);
    const announced = walk.targets.requirements().length;
    const actedOn = walk.actedOn;
    const introduced = walk.introduced;
    const distributed = walk.distributed;
    const sweptDestroy = walk.sweptDestroy;
    const out = lowerSentenceBody(
        sentence,
        walk,
        movedCreatureSite(
            sentence,
            walk,
            announcedCreatureSite(
                sentence,
                walk,
                announcedPronounSite(
                    sentence,
                    walk,
                    introducedCreatureSite(
                        sentence,
                        walk,
                        lastActedOnSite(sentence, walk, site)
                    )
                )
            )
        )
    );
    walk.lastActedOn = out.ok ? soleOwnObject(out.value) : null;
    if (out.ok && !out.value.every(leavesAnnouncedObjectNearest))
        walk.handledAnother = true;
    if (out.ok && out.value.some(actsOnSource)) walk.sourceModified = true;
    if (out.ok && out.value.some(movesAnnouncedObject)) walk.groupMoved = true;
    // CR 608.2h — "that creature" names the object the LAST sentence acted
    // on. A sentence that announced a new target without recording itself
    // (a tap, a pump) makes the older referent stale, so it is dropped rather
    // than read past: an X read off the wrong object is a silent misread.
    if (
        walk.targets.requirements().length !== announced &&
        walk.actedOn === actedOn
    )
        walk.actedOn = null;
    // CR 608.2h — the object an earlier sentence put onto the battlefield is
    // the nearest antecedent only until some OTHER sentence intervenes: one
    // that creates several tokens, returns other cards, announces a target or
    // sits behind a gate may each have introduced a nearer one. So the
    // referent survives only the sentence that set it and the sentences that
    // read it; every other sentence forgets it, and a later "it" is refused
    // rather than bound to a guess.
    if (
        walk.introduced === introduced &&
        (walk.targets.requirements().length !== announced ||
            !readsIntroduced(sentence, introduced))
    )
        walk.introduced = null;
    // CR 608.2c — "this way" names the distribution of the sentence right
    // before; any other sentence in between makes the reference stale.
    if (
        walk.distributed === distributed &&
        sentence.kind !== "delayed-remove-distributed-counters"
    )
        walk.distributed = null;
    if (walk.sweptDestroy === sweptDestroy) walk.sweptDestroy = null;
    walk.anyLowered = true;
    if (out.ok) {
        walk.group = groupActedOn(out.value, walk, announced);
        if (out.value.some(namesPermanentSet)) walk.namedNearerSet = true;
    }
    return out;
}

/** Whether `op`, or an Op it holds, runs over a set of permanents or creates
 *  tokens. */
function namesPermanentSet(op: EffectOp): boolean {
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].some(namesPermanentSet);
    if (op.op === "forEach")
        return (
            op.select.set === "permanents" || op.effects.some(namesPermanentSet)
        );
    return op.op === "createToken" || op.op === "createTokenCopy";
}

/** The Ops that leave a permanent where it is, so the set they ran over is
 *  still that set (CR 400.7). An allowlist: any other Op refuses "them". */
const KEEPS_MEMBERS: ReadonlySet<EffectOp["op"]> = new Set<EffectOp["op"]>([
    "counters",
    "dealDamage",
    "gainControl",
    "grantAbility",
    "loseAbility",
    "loseAllAbilities",
    "pump",
    "restrictCombat",
    "setBasePT",
    "setColor",
    "setSubtype",
    "skipNextUntap",
    "tapUntap",
]);

/**
 * CR 608.2c — the set the sentence just lowered acted on, or `null` when it
 * acted on none, on more than one, or moved it. `announced` is the number of
 * target groups announced before the sentence.
 */
function groupActedOn(
    ops: readonly EffectOp[],
    walk: SentenceWalk,
    announced: number
): GroupReferent | null {
    const only = ops.length === 1 ? ops[0]! : null;
    if (only?.op === "forEach") {
        if (!memberVerbs(only).every((op) => KEEPS_MEMBERS.has(op.op)))
            return null;
        if (only.select.set === "permanents") {
            const type = only.select.filter?.type;
            return {
                kind: "swept",
                op: only,
                types: type === undefined ? [] : [type].flat(),
            };
        }
        const requirement = walk.targets.requirements()[0];
        return only.select.set === "targets" && requirement !== undefined
            ? { kind: "targets", types: announcedTypes(requirement) }
            : null;
    }
    // CR 601.2c — the group this sentence announced, acted on slot by slot.
    if (
        walk.targets.requirements().length === announced ||
        !ops.every((op) => KEEPS_MEMBERS.has(op.op))
    )
        return null;
    return announcedGroup(walk);
}

/** The Ops a sweep runs on each member, behind the X bound `sweepOps` writes
 *  as a guard. */
function memberVerbs(sweep: ForEachOp): readonly EffectOp[] {
    return xBoundBody(sweep) ?? sweep.effects;
}

/** CR 202.3 + CR 107.3 — the body behind `sweepOps`' "mana value X or less"
 *  guard, or `null` when the sweep carries none. */
function xBoundBody(sweep: ForEachOp): readonly EffectOp[] | null {
    const guard = sweep.effects.length === 1 ? sweep.effects[0]! : null;
    return guard?.op === "if" &&
        JSON.stringify(guard.predicate) ===
            JSON.stringify({
                left: { manaValue: { of: { ref: "$each" } } },
                op: "le",
                right: { X: true },
            })
        ? guard.then
        : null;
}

/** CR 608.2c — the ONE group of two or more permanents the script announced,
 *  while its slots still name it; else `null`. */
function announcedGroup(walk: SentenceWalk): GroupReferent | null {
    const group = soleObjectGroup(walk.targets);
    if (group === null || walk.groupMoved || walk.gatedRemoval) return null;
    const { requirement } = group;
    const width = announcedSlots(requirement.count);
    const types = announcedTypes(requirement);
    return width === null ||
        (width < 2 && !isOneOptionalOpponentTarget(requirement)) ||
        slotReachRefusal(requirement, "battlefield") !== null ||
        types.some((t) => t === "spell" || t === "spell-or-permanent")
        ? null
        : { kind: "slots", slot: group.slot, width, types };
}

/** CR 102.2 + CR 608.2c — "For each opponent, tap up to one target creature
 *  that player controls. Put a stun counter on each of those creatures.": the
 *  set is one target per opponent, so one slot with one opponent. No other
 *  printed text names a single optional target in the plural. */
function isOneOptionalOpponentTarget(requirement: TargetRequirement): boolean {
    return (
        requirement.controller === "opponent" &&
        isUpToOneTarget(requirement.count)
    );
}

/** CR 608.2c — the sentences a set named back is read on: one instruction
 *  carried out on each member, with nothing in it that is done once. */
const GROUP_KINDS: ReadonlySet<EffectSentenceIR["kind"]> = new Set<
    EffectSentenceIR["kind"]
>([
    "combat-restriction",
    "counters",
    "destroy",
    "grant-ability",
    "pump",
    "skip-next-untap",
    "tap-untap",
]);

/** The subject of a sentence that acts on each member of its group. */
function subjectPerMember(sentence: EffectSentenceIR): SubjectIR | undefined {
    if ("frames" in sentence) {
        const [only, ...more] = sentence.frames;
        return more.length === 0 && only?.frame === "loseAllAbilities"
            ? only.subject
            : undefined;
    }
    return GROUP_KINDS.has(sentence.kind)
        ? (sentence as { subject?: SubjectIR }).subject
        : undefined;
}

type ThatGroupIR = Extract<SubjectIR, { kind: "that-group" }>;

/** The phrase naming a set back anywhere in the sentence's IR, or `null`. */
function groupNamed(node: unknown): ThatGroupIR | null {
    if (typeof node !== "object" || node === null) return null;
    if ((node as { kind?: unknown }).kind === "that-group")
        return node as ThatGroupIR;
    for (const value of Object.values(node)) {
        const named = groupNamed(value);
        if (named !== null) return named;
    }
    return null;
}

/**
 * CR 608.2c + CR 611.2c — a sentence on the set an earlier one acted on
 * ("Destroy those creatures.", "Untap them."): the one lowering every verb of
 * `GROUP_KINDS` shares. The sentence is lowered with one member as its object
 * and run over the set: a swept set through the `bindAll` its own `forEach`
 * froze, never the sweep read again, so a permanent that matches only now is
 * no member; an announced group once per slot, or over the announced list. Any
 * other verb takes only an announced group, all its slots at once.
 */
function lowerOverGroup(
    sentence: EffectSentenceIR,
    named: ThatGroupIR,
    walk: SentenceWalk,
    site: SiteOptions,
    before: GroupReferent | null
): Lowered<EffectOp[]> {
    const perMember = subjectPerMember(sentence) === named;
    // "They" names the set of the sentence right before; a noun may reach
    // back to the one group announced, unless a sweep came after it.
    const group =
        before ??
        (named.pronoun === true || walk.namedNearerSet
            ? null
            : announcedGroup(walk));
    if (group === null)
        return unlowerable(
            named.pronoun === true
                ? '"them" names no set the sentence before acted on (CR 608.2c)'
                : `"those ${(named.noun ?? "permanent").toLowerCase()}s" names no one set acted on before it (CR 608.2c)`
        );
    if (headNamesSeveral(site) && group.kind === "slots" && before === null)
        return unlowerable(
            "a set named back may be the trigger head's (CR 608.2c)"
        );
    const creatures = group.types.join() === "Creature";
    if (
        (named.noun !== null && group.types.join() !== named.noun) ||
        (sentence.kind === "combat-restriction" && !creatures)
    )
        return unlowerable(
            "a set named back was not acted on as that type (CR 608.2c)"
        );
    if (
        (sentence.kind === "counters" && sentence.count.kind !== "fixed") ||
        (sentence.kind === "destroy" &&
            sentence.manaValueAtMost !== undefined) ||
        (sentence.kind === "tap-untap" && sentence.thenDrainsManaPool === true)
    )
        return unlowerable(
            "a set named back takes a fixed instruction, the same for each member"
        );
    const announced = walk.targets.requirements().length;
    const forMember = (member: EffectObjectSelector) =>
        lowerSentenceBody(sentence, walk, { ...site, groupMember: member });
    const ops: EffectOp[] = [];
    if (!perMember) {
        if (group.kind !== "slots")
            return unlowerable(
                "a set named back is read on a verb that acts on each member (CR 608.2c)"
            );
        const all = lowerSentenceBody(sentence, walk, {
            ...site,
            groupSlots: Array.from({ length: group.width }, (_, i) => ({
                target: group.slot + i,
            })),
        });
        if (!all.ok) return all;
        ops.push(...all.value);
    } else if (group.kind === "slots") {
        for (let i = 0; i < group.width; i += 1) {
            const one = forMember({ target: group.slot + i });
            if (!one.ok) return one;
            ops.push(...one.value);
        }
    } else {
        const body = forMember({ ref: "$each" });
        if (!body.ok) return body;
        ops.push({
            op: "forEach",
            select:
                group.kind === "targets"
                    ? { set: "targets" }
                    : { set: "bound", ref: nameSweptSet(group.op, walk) },
            effects: body.value,
        });
    }
    if (walk.targets.requirements().length !== announced)
        return unlowerable("a set named back beside a new target (CR 608.2c)");
    walk.lastActedOn = null;
    walk.actedOn = null;
    walk.introduced = null;
    walk.distributed = null;
    walk.sweptDestroy = null;
    walk.anyLowered = true;
    walk.handledAnother = true;
    if (group.kind === "swept" && actsOnSource(group.op))
        walk.sourceModified = true;
    if (sentence.kind === "destroy" || !perMember) walk.groupMoved = true;
    else walk.group = group;
    return lowered(ops);
}

/** CR 603.2 — a head that names an object of its own is a second candidate for
 *  a set named back at a distance. */
function headNamesSeveral(site: SiteOptions): boolean {
    return (
        headNamesAnotherObject(site) ||
        site.antecedents?.headSubjectIsObject === true
    );
}

/**
 * CR 608.2c — the name of the set a sweep froze, given to its `forEach` the
 * first time a later sentence reads it. An X bound `sweepOps` wrote as a guard
 * on each member moves onto the sweep's own filter first: the name must cover
 * the permanents acted on, not every one the sweep looked at.
 */
function nameSweptSet(sweep: ForEachOp, walk: SentenceWalk): string {
    if (sweep.bindAll !== undefined) return sweep.bindAll;
    const body = xBoundBody(sweep);
    if (body !== null && sweep.select.set === "permanents") {
        sweep.select = {
            ...sweep.select,
            filter: { ...sweep.select.filter, manaValueAtMost: { X: true } },
        };
        sweep.effects = [...body];
    }
    sweep.bindAll = walk.nextBind("group");
    return sweep.bindAll;
}

/**
 * CR 608.2c + CR 608.2h — the object the sentence just before acted on is what
 * this one's "it" names, where the site withholds the head's own referent from
 * a later sentence (`laterAntecedents`). With a target announced, the pronoun's
 * own guard decides (`selectorsFor`).
 */
function lastActedOnSite(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): SiteOptions {
    if (
        walk.lastActedOn === null ||
        walk.introduced !== null ||
        site.antecedents?.object !== undefined ||
        !mentionsPronoun(sentence)
    )
        return site;
    return {
        ...site,
        antecedents: { ...site.antecedents, object: walk.lastActedOn },
    };
}

/** Whether `op`, or an Op it holds, moves an announced slot's object to
 *  another zone (CR 400.7 — a new object there). */
function movesAnnouncedObject(op: EffectOp): boolean {
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].some(movesAnnouncedObject);
    if (
        op.op !== "destroy" &&
        op.op !== "exile" &&
        op.op !== "moveZone" &&
        op.op !== "sacrifice"
    )
        return false;
    const { target } = op as { target?: unknown };
    return typeof target === "object" && target !== null && "target" in target;
}

/** Whether `op` handles no object beside the first announced target, so a later
 *  "it" still names that target. An allowlist: any other Op may have handled a
 *  nearer object (a creature sacrificed, a card discarded or milled). */
function leavesAnnouncedObjectNearest(op: EffectOp): boolean {
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].every(
            leavesAnnouncedObjectNearest
        );
    if (op.op === "gainLife" || op.op === "loseLife") return true;
    // CR 120.1 — damage the spell or ability deals to that target or to a
    // player; a creature dealing it (`source`) is a nearer object, unless it
    // is that target dealing damage to itself.
    if (op.op === "dealDamage") {
        const toTarget = "target" in op.to && op.to.target === 0;
        if (op.source !== undefined)
            return toTarget && "target" in op.source && op.source.target === 0;
        return "player" in op.to || toTarget;
    }
    const { target } = op as { target?: unknown };
    return (
        typeof target === "object" &&
        target !== null &&
        (target as { target?: unknown }).target === 0
    );
}

/** The one object every one of `ops` puts counters on, pumps or grants an
 *  ability to, when a binding names it (never a target slot); else `null`. */
function soleOwnObject(ops: readonly EffectOp[]): EffectObjectSelector | null {
    const objects = ops.map((op) =>
        op.op === "counters" ||
        op.op === "pump" ||
        op.op === "grantAbility" ||
        op.op === "explore"
            ? op.target
            : null
    );
    const first = objects[0] ?? null;
    return first !== null &&
        "ref" in first &&
        objects.every((o) => o !== null && "ref" in o && o.ref === first.ref)
        ? first
        : null;
}

/**
 * CR 608.2c — "It gains vigilance and trample until end of turn." after "Put a
 * +1/+1 counter on a creature you control.": "it" is the permanent the pick
 * chose, so the sentence's Ops join the pick's `forEach` body with "it" as
 * `$each`. A sentence announcing a target of its own would announce it per
 * iteration, so it is refused. The body stays the referent for a further "It"
 * sentence right after this one.
 */
function lowerIntoChosenPermanent(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions,
    body: EffectOp[]
): Lowered<EffectOp[]> {
    const announced = walk.targets.requirements().length;
    const out = lowerSentenceBody(sentence, walk, {
        ...site,
        chosenPermanent: { ref: "$each" },
    });
    if (!out.ok) return out;
    if (walk.targets.requirements().length !== announced)
        return unlowerable(
            '"it" after a chosen permanent beside a new target (CR 608.2c)'
        );
    body.push(...out.value);
    walk.chosenPermanentBody = body;
    return lowered([]);
}

/**
 * CR 608.2h + CR 400.7 — why a sentence reading the `announced-pronoun` ("…
 * target creature. It gets +3/+3 …") cannot name the announced slot on this
 * walk, or `null` when it can (or reads no such pronoun). The slot stops
 * being the referent when an earlier sentence destroyed, exiled or moved the
 * target (the object it became is a new one the slot does not point at), put
 * another object onto the battlefield (the nearer antecedent), or removed the
 * target behind a gate that may not have opened.
 */
function staleAnnouncedPronoun(
    sentence: EffectSentenceIR,
    walk: SentenceWalk
): string | null {
    if (!mentionsAnnouncedPronoun(sentence)) return null;
    if (walk.actedOn !== null || walk.groupMoved)
        return '"it" follows a sentence that moved the announced target, so the slot no longer names it (CR 400.7)';
    if (walk.introduced !== null)
        return '"it" follows an object put onto the battlefield, a nearer antecedent than the announced target (CR 608.2h)';
    if (walk.gatedRemoval)
        return '"it" follows a gated removal of the announced target (CR 608.2h)';
    return null;
}

function mentionsAnnouncedPronoun(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const { kind } = node as { kind?: unknown };
    if (kind === "announced-pronoun" || kind === "announced-by-type")
        return true;
    return Object.values(node).some(mentionsAnnouncedPronoun);
}

/** The sentences that name `SentenceWalk.introduced` and so keep it alive. */
function readsIntroduced(
    sentence: EffectSentenceIR,
    introduced: SentenceWalk["introduced"]
): boolean {
    if (introduced === null) return false;
    if (sentence.kind === "delayed-removal") return true;
    return namesIntroduced(sentence, introduced.creature);
}

/**
 * CR 608.2h — the sentence reads the object an earlier sentence put onto the
 * battlefield: "that creature" when it is a creature, the printed "It" for
 * an object of any type (a returned Vehicle).
 */
function namesIntroduced(
    sentence: EffectSentenceIR,
    creature: boolean
): boolean {
    return creature
        ? mentionsThatCreature(sentence)
        : mentionsItObject(sentence);
}

/** True when a printed sentence-leading "It" subject sits in the sentence. */
function mentionsItObject(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const subject = node as { kind?: unknown; pronoun?: unknown };
    if (subject.kind === "that-creature" && subject.pronoun === true)
        return true;
    return Object.values(node).some(mentionsItObject);
}

/**
 * CR 608.2h + CR 400.7j — a sentence reading "that creature" after an earlier
 * sentence put ONE creature onto the battlefield names THAT creature (Shallow
 * Grave's "That creature gains haste until end of turn"), the nearer
 * antecedent than anything the head named. The site is rebound for that
 * sentence only, and the introducing Op is given its `bind` only when a
 * sentence actually reads it, so a script that never names the object binds
 * nothing.
 */
function introducedCreatureSite(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): SiteOptions {
    const introduced = walk.introduced;
    if (introduced === null || !namesIntroduced(sentence, introduced.creature))
        return site;
    // Already rebound to THIS object by the sentence that encloses this one
    // (a gate around "put a counter on that creature"): the creature is the
    // introduced object itself, not a second candidate.
    const creature = site.antecedents?.creature;
    if (
        introduced.op.bind !== undefined &&
        creature !== undefined &&
        "ref" in creature &&
        creature.ref === introduced.op.bind
    )
        return site;
    // A head that names a creature or object of its own ("Whenever a creature
    // you control attacks, create a token. That creature …") leaves two
    // candidates. Refused rather than guessed: the site loses its creature,
    // so the subject finds none.
    if (headNamesAnObject(site)) {
        return {
            ...site,
            antecedents: { ...site.antecedents, creature: undefined },
        };
    }
    const bind = introduced.op.bind ?? walk.nextBind("that");
    introduced.op.bind = bind;
    return {
        ...site,
        antecedents: {
            ...site.antecedents,
            creature: { ref: bind },
            creatureAfterSlots: introduced.slots,
        },
    };
}

/**
 * CR 608.2c — a sentence reading "that creature" after the script announced
 * ONE creature target names THAT target ("Target creature can't be
 * regenerated this turn. Damage that would be dealt to that creature …"),
 * the nearer antecedent than anything the head named. Rebound for that
 * sentence only, and only when the target is the sole candidate: a creature
 * an earlier sentence put onto the battlefield, an object the site's own text
 * named, or an earlier destroy or move of the target (it is no longer where
 * the slot points) each leave the word ambiguous or stale, and the site is
 * left as it was, so the subject is refused rather than bound to a guess.
 */
function announcedCreatureSite(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): SiteOptions {
    if (
        walk.introduced !== null ||
        walk.actedOn !== null ||
        !mentionsThatCreature(sentence) ||
        headNamesAnotherObject(site) ||
        site.antecedents?.headSubjectIsObject === true
    )
        return site;
    const only = soleAnnouncedCreature(walk);
    if (only === null) return site;
    return {
        ...site,
        antecedents: {
            ...site.antecedents,
            creature: { target: only.slot },
            creatureAfterSlots: walk.targets.requirements().length,
        },
    };
}

/**
 * CR 608.2c — a sentence reading "it" after an EARLIER sentence announced ONE
 * permanent target names THAT target ("Target creature gets +1/+3 until end
 * of turn. Untap it."): read with the rules of English, the target is the
 * nearer antecedent than anything the site's head named. Rebound for that
 * sentence only, and only while the target is the sole candidate and still
 * where its slot points: a creature an earlier sentence put onto the
 * battlefield is nearer (`introduced`), a destroy, exile or move of the
 * target made it a new object or none (CR 400.7, `actedOn`), a removal behind
 * a gate left its fate unknown, and a player, spell or card slot is no
 * permanent for "it" to act on (CR 109.1, CR 110.1). Each of those leaves the
 * site as it was, so the pronoun stays refused rather than bound to a guess.
 */
function announcedPronounSite(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): SiteOptions {
    if (
        walk.introduced !== null ||
        walk.actedOn !== null ||
        walk.gatedRemoval ||
        !mentionsPronoun(sentence) ||
        soleAnnouncedPermanent(walk) === null
    )
        return site;
    return { ...site, pronounNamesAnnouncedTarget: true };
}

/**
 * CR 608.2c — the ONE permanent target the script has announced (exactly one,
 * or "up to one"): the referent of a later sentence's "it". Null when the
 * walk announced anything else.
 */
function soleAnnouncedPermanent(walk: SentenceWalk): AnnouncedGroup | null {
    const group = soleObjectGroup(walk.targets);
    const only = group?.requirement;
    if (
        only === undefined ||
        !namesAtMostOneObject(only.count) ||
        only.announcedOnlyIfKicked === true ||
        announcedTypes(only).some(
            (type) => type === "spell" || type === "spell-or-permanent"
        ) ||
        slotReachRefusal(only, "battlefield") !== null
    )
        return null;
    return group;
}

/** True when a pronoun (`it`) subject, or a noun standing for it ("that
 *  artifact"), sits anywhere in the sentence's IR. */
function mentionsPronoun(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const { kind, frame } = node as { kind?: unknown; frame?: unknown };
    if (kind === "pronoun" || kind === "announced-by-type") return true;
    if (frame === "createThisTurnTrigger") return false;
    return Object.values(node).some(mentionsPronoun);
}

/**
 * CR 608.2c + CR 400.7j — a sentence reading "that creature" after the script
 * put its ONE announced creature card onto the battlefield names the permanent
 * that card became (Portal to Phyrexia's "It's a Phyrexian …"). CR 400.7 — the
 * slot still points at the card that left, so the move is given the `bind`
 * naming the new object, and only when a sentence reads it. The move sits
 * between the head and the sentence, so it is the nearer antecedent than
 * anything the head named. A gated move may not have happened: refused.
 */
function movedCreatureSite(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): SiteOptions {
    const moved = soleMovedObject(walk);
    if (moved === null || !namesIntroduced(sentence, moved.creature))
        return site;
    // CR 608.2h — a printed "It" may as well name an object the head named.
    if (!moved.creature && headNamesAnotherObject(site)) return site;
    const bind = moved.op.bind ?? walk.nextBind("that");
    moved.op.bind = bind;
    return {
        ...site,
        antecedents: {
            ...site.antecedents,
            creature: { ref: bind },
            creatureAfterSlots: 1,
        },
    };
}

/**
 * CR 608.2c + CR 400.7j — the ungated move that put the script's ONE announced
 * creature card onto the battlefield, shaped as `SentenceWalk.introduced` (the
 * one target slot announced before the referent): what a later "that
 * creature" or delayed "it" names. Null on every other walk.
 */
function soleMovedCreature(walk: SentenceWalk): SentenceWalk["introduced"] {
    const moved = soleMovedObject(walk);
    return moved !== null && moved.creature ? moved : null;
}

/**
 * CR 608.2c — the ungated move that put the script's ONE announced card onto
 * the battlefield, of any card type (`creature` says whether it is one). An
 * object a LATER sentence put there untargeted (`introduced` after that one
 * slot, Cauldron Dance's hand drop) is the nearer antecedent: no move then.
 */
function soleMovedObject(walk: SentenceWalk): SentenceWalk["introduced"] {
    const actedOn = walk.actedOn;
    if (
        actedOn === null ||
        actedOn.op.op !== "moveZone" ||
        actedOn.op.to !== "battlefield" ||
        actedOn.requirement.count !== 1 ||
        walk.targets.requirements().length !== 1 ||
        walk.gatedRemoval ||
        (walk.introduced !== null && walk.introduced.slots >= 1)
    )
        return null;
    return {
        op: actedOn.op,
        creature: announcedTypes(actedOn.requirement).every(
            (type) => type === "Creature"
        ),
        slots: 1,
    };
}

/**
 * CR 608.2c — the ONE creature target the script has announced, when it is
 * the only announcement and no gate sits in front of a removal of it: the
 * referent of a later "that creature". Null on every other walk.
 */
function soleAnnouncedCreature(walk: SentenceWalk): AnnouncedGroup | null {
    const group = soleObjectGroup(walk.targets);
    const only = group?.requirement;
    if (
        only === undefined ||
        only.type !== "Creature" ||
        only.count !== 1 ||
        only.zone !== undefined ||
        only.announcedOnlyIfKicked === true ||
        walk.gatedRemoval ||
        walk.groupMoved
    )
        return null;
    return group;
}

/**
 * CR 608.2c — the ONE creature group the script has announced, exactly one or
 * "up to one" (nothing chosen → the condition names nothing and reads false,
 * CR 608.2b): the referent of a later "If you control that creature".
 */
function soleAnnouncedCreatureUpToOne(
    walk: SentenceWalk
): AnnouncedGroup | null {
    const group = soleObjectGroup(walk.targets);
    const only = group?.requirement;
    if (
        only === undefined ||
        only.type !== "Creature" ||
        !namesAtMostOneObject(only.count) ||
        only.zone !== undefined ||
        only.announcedOnlyIfKicked === true
    )
        return null;
    return group;
}

/** CR 608.2h — the site's own text named a creature or object a later
 *  pronoun may still mean, beside the one an earlier sentence introduced. */
function headNamesAnObject(site: SiteOptions): boolean {
    const named = site.antecedents;
    return (
        named?.creature !== undefined ||
        named?.object !== undefined ||
        named?.headNamedObject === true
    );
}

/** CR 201.5 + CR 608.2h — the site's own text named an object OTHER than the
 *  source a later "that creature" may mean: the source is "this creature" in
 *  Oracle text, so a head naming only it leaves no second candidate. */
function headNamesAnotherObject(site: SiteOptions): boolean {
    const named = site.antecedents;
    // An announced slot is the body's own target (`announcedCreatureSite`).
    if (named?.creature !== undefined) return !("target" in named.creature);
    if (named?.object !== undefined)
        return !("ref" in named.object && named.object.ref === "$source");
    return named?.headNamedObject === true && named.headNamedSource !== true;
}

/** The verbs whose "each player" / "each opponent" subject fans out (CR 101.4). */
const PLAYER_FAN_OUT_KINDS: ReadonlySet<EffectSentenceIR["kind"]> = new Set([
    "draw",
    "mill",
    "discard",
    "life",
]);

/**
 * CR 101.4 — "Each player draws a card" / "each opponent loses 2 life": one
 * player verb performed by every player of a set. "each player" is a
 * `forEach` over the players in APNAP order with the member as the verb's
 * player (`$each`); a discard is `simultaneous`, so every player chooses
 * before any card is discarded and none sees another's pick first (CR 101.4a,
 * as Marsh Crocodile encodes it). "each opponent" is the ONE opponent of the
 * two-player engine (CR 102.2), so it lowers as that player with no loop.
 * `null` for every other sentence, which keeps its own lowering.
 */
function lowerPlayerFanOut(
    sentence: Exclude<EffectSentenceIR, { kind: undefined }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> | null {
    if (site.playerFanOut === true || !PLAYER_FAN_OUT_KINDS.has(sentence.kind))
        return null;
    const player = (sentence as { readonly player?: PlayerRefIR }).player;
    if (player?.kind !== "each-player" && player?.kind !== "each-opponent")
        return null;
    const body = lowerSentenceBody(sentence, walk, {
        ...site,
        playerFanOut: true,
        fanOutPlayer:
            player.kind === "each-player" ? { ref: "$each" } : "opponent",
    });
    if (!body.ok || player.kind === "each-opponent") return body;
    return lowered([
        {
            op: "forEach",
            select: { set: "players" },
            ...(sentence.kind === "discard"
                ? { simultaneous: true as const }
                : {}),
            effects: body.value,
        },
    ]);
}

/** True when a `that-creature` subject sits anywhere in the sentence's IR. */
function mentionsThatCreature(node: unknown): boolean {
    if (typeof node !== "object" || node === null) return false;
    const { kind, frame } = node as { kind?: unknown; frame?: unknown };
    if (kind === "that-creature") return true;
    // CR 603.7a — a created trigger's own body names what ITS event named;
    // only the creature it watches is read off this script.
    if (frame === "createThisTurnTrigger")
        return mentionsThatCreature((node as ThisTurnTriggerIR).watched);
    return Object.values(node).some(mentionsThatCreature);
}

/** What a created ability's script and target may not read: it is no
 *  permanent's, so it has no host, and the permanent that created it is not
 *  carried across, not even to be "other" than. */
const CREATED_TRIGGER_UNREADABLE =
    /"ref":"\$(?:source|host)\b|"excludeSource":true/;

/**
 * CR 603.7a — "Whenever <event> this turn, …" and "When <creature> dies this
 * turn, …". The ability is lowered as a printed one would be, then created
 * instead of printed: its head becomes the watch, its targets are announced at
 * each firing (CR 603.3d), and everything a printed ability may carry beyond
 * head, one target group and script is refused, the watch having no field for
 * it.
 */
function lowerThisTurnTrigger(
    sentence: ThisTurnTriggerIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { ability } = sentence;
    const { kind: _kind, head, effects, ...qualifiers } = ability;
    if (Object.values(qualifiers).some((value) => value !== undefined))
        return unlowerable(
            "a trigger created for the turn carries no intervening-if and no per-turn limit"
        );
    if (head.kind === "phase" || head.kind === "state")
        return unlowerable(
            "a trigger created for the turn watches an event, not a step or a state"
        );
    // CR 605.1b — a triggered mana ability resolves without the stack, which
    // the watch does not do.
    if (head.kind === "tapped-for-mana")
        return unlowerable(
            "a trigger created for the turn is no mana ability (CR 605.1b)"
        );
    // `scope`, `source` or whichever field the head names its own permanent by.
    if (/:"(?:self|host)"/.test(JSON.stringify(head)))
        return unlowerable(
            "a trigger created for the turn watches no event of its own source"
        );
    const oracleText = `${sentence.text.split(SELF_MARKER).join(site.selfName)}.`;
    const created = lowerCreatedTrigger({
        id: "this-turn",
        oracleText,
        cardName: site.selfName,
        head,
        effects,
    });
    if (!created.ok) return created;
    const {
        id: _id,
        oracleText: _text,
        head: watchedHead,
        effects: compiled,
        targetRequirement,
        ...rest
    } = created.ability;
    const script = [...compiled];
    const extra = Object.keys(rest);
    if (extra.length > 0)
        return unlowerable(
            `a trigger created for the turn carries no "${extra[0]}"`
        );
    const printed = JSON.stringify([script, targetRequirement ?? null]);
    if (CREATED_TRIGGER_UNREADABLE.test(printed))
        return unlowerable(
            "a trigger created for the turn does not read the permanent that created it"
        );
    // CR 603.7d — the source is the object that created the ability, whose
    // damage no form here has a fixture for.
    if (printed.includes('"op":"dealDamage'))
        return unlowerable(
            "damage by a trigger created for the turn has no fixture (CR 603.7d)"
        );
    if (sentence.watched === undefined)
        return lowered([
            {
                op: "delayedTrigger",
                timing: "this-turn-whenever",
                head: watchedHead,
                oracleText,
                ...(targetRequirement !== undefined
                    ? { targetRequirement }
                    : {}),
                effects: script,
            },
        ]);
    // CR 603.3d — the dies watch announces no target of its own.
    if (targetRequirement !== undefined)
        return unlowerable("a dies watch announces no target when it fires");
    const watched = objectSelector(sentence.watched, slots, site);
    if (!watched.ok) return watched;
    if (!("target" in watched.value) && !("ref" in watched.value))
        return unlowerable(
            "the watched creature is neither a target nor a binding"
        );
    return lowered([
        {
            op: "delayedTrigger",
            timing: "dies",
            oracleText,
            watch: watched.value,
            effects: script,
        },
    ]);
}

function lowerSentenceBody(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const slots = walk.targets;
    // The Verb Frame layer (`verbFrames.ts`): a sentence read as frames
    // carries no kind and lowers frame by frame, one Op each.
    if (sentence.kind === undefined)
        return lowerFrameChain(sentence, walk, site);
    const fanOut = lowerPlayerFanOut(sentence, walk, site);
    if (fanOut !== null) return fanOut;
    switch (sentence.kind) {
        case "pump": {
            // CR 115.1 — the subject announces its target before the amount
            // is lowered, so the pumped object is the first slot.
            const swept =
                sentence.subject.kind === "mass" ? sentence.subject : null;
            const target =
                swept === null
                    ? objectSelector(sentence.subject, slots, site)
                    : null;
            if (target !== null && !target.ok) return target;
            const x =
                sentence.perX === undefined
                    ? null
                    : lowerPumpX(sentence, sentence.perX, walk, site);
            if (x !== null && !x.ok) return x;
            // Only a count carries a per-member multiple; a tally
            // of another kind steps by one.
            if (
                x !== null &&
                !(typeof x.value === "object" && "count" in x.value) &&
                Math.max(
                    Math.abs(sentence.power),
                    Math.abs(sentence.toughness)
                ) > 1
            )
                return unlowerable(
                    "a pump of more than one per member needs a counted set"
                );
            if (
                countsOthers(sentence.perX) &&
                !(target !== null && isSourceSelector(target.value))
            )
                return unlowerable(OTHER_THAN_THE_SOURCE);
            const step = (n: number) => (x === null ? n : xStep(n, x.value));
            // CR 613.1f — each keyword rides the pump's one selector and its
            // one duration (CR 611.2a), after it in printed order; over a
            // sweep, the selector is each swept member.
            const pumpAndGrants = (
                target: EffectObjectSelector
            ): EffectOp[] => [
                fromPositiveX(
                    {
                        op: "pump",
                        target,
                        power: step(sentence.power),
                        toughness: step(sentence.toughness),
                        duration: durationSpec(sentence.duration),
                    },
                    x === null ? null : x.value
                ),
                ...(sentence.grants ?? []).map(({ ability }) => ({
                    op: "grantAbility" as const,
                    target,
                    ability,
                    duration: durationSpec(sentence.duration),
                })),
            ];
            return target === null
                ? sweepOps(swept!, site, slots, pumpAndGrants)
                : lowered(pumpAndGrants(target.value));
        }
        case "animate": {
            // CR 205.1b — the types are kept by a "still <types>" rider, or
            // by a type line printed "artifact creature" ("these effects also
            // allow the object to retain all of its prior card types and
            // subtypes"); the Op adds Creature in addition to them, so an
            // animation that keeps nothing (whose reading would replace the
            // types) has no encoding. "[creature types] artifact creature"
            // REPLACES the creature types the object had, which the Op cannot
            // do: read only on the source, a printed noncreature.
            const line = sentence.line;
            const keepsByArtifact =
                line !== undefined &&
                line.additionalTypes.includes("Artifact") &&
                (line.subtypes.length === 0 ||
                    sentence.subject.kind === "self");
            if (sentence.retainsTypes !== true && !keepsByArtifact)
                return unlowerable(
                    "an animation that does not say the permanents are still what they were replaces their types (CR 205.1a)"
                );
            const { power, toughness } = sentence;
            // CR 611.2a — no duration stated: the Op's indefinite animation.
            const duration =
                sentence.duration === undefined
                    ? {}
                    : { duration: durationSpec(sentence.duration) };
            // CR 205.1b + CR 613.1d — one object's animation: one op on the
            // source or the announced target, carrying the type line the
            // clause printed (`readAnimationLine`).
            if (sentence.line !== undefined) {
                const {
                    subtypes,
                    additionalTypes,
                    colors,
                    keywords,
                    allCreatureTypes,
                    quoted,
                } = sentence.line;
                const target =
                    sentence.subject.kind === "self"
                        ? lowered<EffectObjectSelector>({ ref: "$source" })
                        : objectSelector(sentence.subject, slots, site);
                if (!target.ok) return target;
                // CR 113.1a + CR 613.1f — a quoted ability rides a second Op
                // on the same object and duration, as `grantAbility`'s
                // activated or triggered leg reads the template off the
                // source. A quoted mana ability is another form.
                let granted:
                    | { grantedActivatedId: string }
                    | { grantedTriggeredId: string }
                    | undefined;
                if (quoted !== undefined) {
                    if (site.grantQuotedAbility === undefined)
                        return unlowerable(
                            "a quoted ability granted where no card template can carry it"
                        );
                    if (quoted.ability.kind === "mana-ability")
                        return unlowerable(
                            "an animation grants an activated or triggered ability only"
                        );
                    const id = site.grantQuotedAbility(quoted);
                    if (!id.ok) return id;
                    granted =
                        id.value.kind === "activated"
                            ? { grantedActivatedId: id.value.id }
                            : { grantedTriggeredId: id.value.id };
                }
                const [subtype, ...moreSubtypes] = subtypes;
                return lowered([
                    {
                        op: "animate",
                        target: target.value,
                        power,
                        toughness,
                        ...(subtype !== undefined ? { subtype } : {}),
                        ...(moreSubtypes.length > 0
                            ? { subtypes: moreSubtypes }
                            : {}),
                        ...(allCreatureTypes === true
                            ? { allCreatureTypes: true as const }
                            : {}),
                        ...(additionalTypes.length > 0
                            ? { additionalTypes: [...additionalTypes] }
                            : {}),
                        ...(colors.length > 0 ? { colors: [...colors] } : {}),
                        ...(keywords.length > 0
                            ? {
                                  grantedAbilities: keywords.map(
                                      (k) => k.ability
                                  ),
                              }
                            : {}),
                        ...duration,
                    },
                    ...(granted !== undefined
                        ? [
                              {
                                  op: "grantAbility" as const,
                                  target: target.value,
                                  ...granted,
                                  ...duration,
                              },
                          ]
                        : []),
                ]);
            }
            // CR 301.7b — a Vehicle's own animation: its printed P/T, every
            // type kept, Creature added; the Op crew lowers to.
            if (sentence.subject.kind === "self")
                return lowered([
                    {
                        op: "animate",
                        target: { ref: "$source" },
                        power,
                        toughness,
                        ...duration,
                    },
                ]);
            if (sentence.subject.kind !== "mass")
                return unlowerable(
                    "an animation reads a sweep, not one object"
                );
            return sweepOps(sentence.subject, site, slots, (target) => ({
                op: "animate",
                target,
                power,
                toughness,
                ...duration,
            }));
        }
        // CR 205.1a + CR 613.1d — the source's type line is replaced,
        // indefinitely (no `duration`): the same four Ops Oko's "becomes a
        // green Elk creature with base power and toughness 3/3" is written in.
        case "become-creature": {
            if (
                sentence.subject.kind !== "self" &&
                sentence.losesAllAbilities !== true
            )
                return unlowerable(
                    "a type-line replacement is lowered on the source only"
                );
            const selector = objectSelector(sentence.subject, slots, site);
            if (!selector.ok) return selector;
            const target = selector.value;
            return lowered([
                // CR 613.1f layer 6 — Oko's strip, written first as printed.
                ...(sentence.losesAllAbilities === true
                    ? [{ op: "loseAllAbilities" as const, target }]
                    : []),
                { op: "setCardTypes", target, types: ["Creature"] },
                { op: "setSubtype", target, subtypes: [sentence.subtype] },
                ...(sentence.colors.length > 0
                    ? [
                          {
                              op: "setColor" as const,
                              target,
                              colors: [...sentence.colors],
                          },
                      ]
                    : []),
                {
                    op: "setBasePT",
                    target,
                    power: sentence.power,
                    toughness: sentence.toughness,
                },
            ]);
        }
        case "grant-ability": {
            // CR 613.1f — one layer-6 grant per printed keyword, in printed
            // order ("gains flying and indestructible"); a group grant is the
            // same Ops over a sweep.
            const grants = (target: EffectObjectSelector): EffectOp[] =>
                [sentence.keyword, ...(sentence.andKeywords ?? [])].map(
                    ({ ability }) => ({
                        op: "grantAbility" as const,
                        target,
                        ability,
                        ...grantDuration(sentence.duration),
                    })
                );
            if (sentence.subject.kind === "mass")
                return sweepOps(sentence.subject, site, slots, grants);
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            // CR 608.2d — "your choice of <keyword> or <keyword>": the pick is
            // made as the ability resolves, one mode per printed keyword.
            if (sentence.orKeywords !== undefined)
                return lowered([
                    {
                        op: "optionChoice",
                        prompt: `Choose an ability (${site.selfName}).`,
                        modes: [sentence.keyword, ...sentence.orKeywords].map(
                            ({ ability }) => ({
                                id: ability.replace(/ /g, "-"),
                                label:
                                    ability[0]!.toUpperCase() +
                                    ability.slice(1),
                                effects: [
                                    {
                                        op: "grantAbility" as const,
                                        target: target.value,
                                        ability,
                                        ...grantDuration(sentence.duration),
                                    },
                                ],
                            })
                        ),
                    },
                ]);
            return lowered(grants(target.value));
        }
        case "grant-flashback":
            return lowerGrantFlashback(sentence.subject, slots, site);
        // CR 613.1e / CR 105.1 — the pick is the pre-existing `optionChoice`
        // Op, one mode per colour, each mode a single `setColor` (ADR 0045
        // "generalize, don't add" — no choice-kind construct). The builder is
        // the catalogue's own `chooseColorEffects`, imported rather than
        // re-derived: it is the shape five hand-written cards already ship,
        // so reusing it is what makes those cards round-trip instead of
        // diverging by a mode ordering nobody would notice.
        case "set-color-choice": {
            const target = colorChangeSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            // CR 105.2c — colorless is no colour, so no pick: the empty set.
            if (sentence.colorless === true)
                return lowered([
                    {
                        op: "setColor",
                        target: target.value,
                        colors: [],
                        ...(sentence.duration === undefined
                            ? {}
                            : { duration: durationSpec(sentence.duration) }),
                    },
                ]);
            return lowered(
                chooseColorEffects(
                    target.value,
                    sentence.duration === undefined
                        ? undefined
                        : durationSpec(sentence.duration),
                    `Choose a color (${site.selfName}).`
                )
            );
        }
        // CR 305.7 / CR 613.1d — the land types the line offers, each mode a
        // single `setSubtype` (ADR 0045 "generalize, don't add": the pick is
        // the pre-existing `optionChoice` Op, no choice-kind construct). The
        // builder is the catalogue's own `landTypeChangeEffects`, imported
        // rather than re-derived, so the hand-written Dream Thrush and Kavu
        // Recluse round-trip instead of diverging by a mode ordering nobody
        // would notice.
        case "set-land-type": {
            const target = landTypeChangeSelector(sentence.subject, slots);
            if (!target.ok) return target;
            return lowered(
                landTypeChangeEffects(
                    target.value,
                    sentence.offered,
                    durationSpec(sentence.duration),
                    `Choose a basic land type (${site.selfName}).`
                )
            );
        }
        case "deal-damage": {
            if (sentence.excessToController !== undefined)
                return lowerExcessToController(sentence, walk, site);
            // CR 120.1 — a creature other than the source is the dealer.
            if (sentence.dealer !== undefined)
                return lowerDamageByPower(
                    { ...sentence, dealer: sentence.dealer },
                    slots,
                    site
                );
            // CR 120.1 / 608.2h — `dealDamage` deals from the ability's own
            // source and has no field for another dealer, so "IT deals N
            // damage" is readable exactly when the site's "it" IS that source
            // (Pitchburn Devils' dies head). Behind a head that names another
            // creature the sentence is refused, not silently re-pointed at the
            // source — which would be a card dealing its damage from the wrong
            // object.
            // CR 608.2h + CR 208.1 — "(have) it deal damage equal to its
            // power" behind a trigger head: the creature the head named deals
            // its own power, which no cost sacrificed.
            if (
                sentence.sourceIsPronoun === true &&
                sentence.amount.kind === "sacrificed-source-characteristic" &&
                sentence.amount.characteristic === "power" &&
                site.sourceSacrificed !== true
            )
                return lowerHeadNamedDealerPower(sentence.to, slots, site);
            // CR 608.2h + CR 208.1 — "this creature deals damage equal to its
            // power": the ability's own source, which no cost sacrificed, so
            // its power is `$source.power` (live, or its last known power once
            // it has left). A spell has no permanent source to read.
            if (
                sentence.sourceIsActedOn === undefined &&
                sentence.amount.kind === "sacrificed-source-characteristic" &&
                sentence.amount.characteristic === "power" &&
                site.sourceSacrificed !== true &&
                site.resolvingSpell !== true
            ) {
                if (walk.sourceModified)
                    return unlowerable(
                        '"its power" follows a sentence that changed its source, and the source is read as the script began (CR 608.2h)'
                    );
                const to = damageTarget(sentence.to, slots, site);
                if (!to.ok) return to;
                return lowered([
                    {
                        op: "dealDamage",
                        amount: { ref: "$source.power" },
                        to: to.value,
                    },
                ]);
            }
            if (sentence.sourceIsPronoun === true && !pronounIsSource(site))
                return unlowerable(
                    '"it deals damage" names a dealer that is not this ability\'s source (CR 120.1)'
                );
            // CR 202.3 — the magnitude may be the mana value of the object an
            // earlier sentence acted on, which only the walk can resolve
            // (Orim's Thunder, issue #4221).
            // CR 107.1 — or a counted set ("equal to the number of Mountains
            // you control"), which needs the walk's target slots.
            const amount = lowerLifeAmount(sentence.amount, walk, site);
            if (!amount.ok) return amount;
            // CR 120.1 + CR 608.2h — "That artifact deals damage …": the
            // dealer is the object an earlier sentence acted on, its last
            // known information read off that Op's `bind` (Goblin Tinkerer).
            if (sentence.sourceIsActedOn !== undefined) {
                const source = actedOnDealer(sentence.sourceIsActedOn, walk);
                if (!source.ok) return source;
                const to = damageTarget(sentence.to, slots, site);
                if (!to.ok) return to;
                return lowered([
                    {
                        op: "dealDamage",
                        amount: amount.value,
                        to: to.value,
                        source: source.value,
                    },
                ]);
            }
            // CR 120.3 + CR 109.5 — "to each opponent and each creature they
            // control": both sets are dealt the damage at once, which is what
            // the no-target `dealDamageToEach` Op is (one primitive call over
            // the whole recipient set), not a pair of sequential sweeps.
            if (sentence.to.kind === "each-opponent-and-their-creatures")
                return lowered([
                    {
                        op: "dealDamageToEach",
                        amount: amount.value,
                        creatures: { controller: "opponent" },
                        players: "opponent",
                    },
                ]);
            // CR 120.3 — "to each creature and each player" names two
            // disjoint recipient sets; `dealDamage.to` names one, so this
            // fans out into a pair of sweeps instead of a single Op.
            if (sentence.to.kind === "each-creature-and-player")
                return lowered(
                    eachCreatureAndPlayerOps(
                        (target) => ({
                            op: "dealDamage",
                            amount: amount.value,
                            to: target,
                        }),
                        (player) => ({
                            op: "dealDamage",
                            amount: amount.value,
                            to: { player },
                        }),
                        sentence.to.creatures
                    )
                );
            // CR 120.3 + CR 702.9a — "to each creature without flying": one
            // sweep. CR 601.2c — "to each of up to two target creatures": the
            // announced group, each member dealt the whole amount.
            if (
                sentence.to.kind === "mass" ||
                sentence.to.kind === "target-group"
            )
                return sweepOps(sentence.to, site, slots, (target) => ({
                    op: "dealDamage",
                    amount: amount.value,
                    to: target,
                }));
            const to =
                sentence.to.kind === "player" &&
                sentence.to.player.kind === "that-creature-controller"
                    ? lowerThatCreatureController(walk, site)
                    : damageTarget(sentence.to, slots, site);
            if (!to.ok) return to;
            const damaged = to.value as { target?: number };
            if (
                damaged.target === 0 &&
                walk.targets.requirements().length === 1
            )
                walk.damagedTarget = true;
            // CR 615.12 + CR 614.9 — "If {self} would deal damage to a creature,
            // that damage can't be prevented or dealt instead to another
            // permanent or player": the lock holds only when the target IS a
            // creature (`objectMatchesFilter` reads the live target, false for
            // a player or a creature that already left), else ordinary damage.
            if (sentence.creatureDamageLock === true) {
                if (damaged.target === undefined)
                    return unlowerable(
                        "a creature damage lock needs a target slot to test"
                    );
                return lowered([
                    {
                        op: "if",
                        predicate: {
                            objectMatchesFilter: { target: damaged.target },
                            filter: { type: "Creature" },
                        },
                        then: [
                            {
                                op: "dealDamage",
                                amount: amount.value,
                                to: to.value,
                                unpreventable: true,
                                unredirectable: true,
                            },
                        ],
                        else: [
                            {
                                op: "dealDamage",
                                amount: amount.value,
                                to: to.value,
                            },
                        ],
                    },
                ]);
            }
            return lowered([
                { op: "dealDamage", amount: amount.value, to: to.value },
            ]);
        }
        case "deal-damage-each-player-count": {
            // CR 101.4 + CR 120.1 — a `forEach` over the players (APNAP), each
            // dealt the count of the set THEY control, scaled by `times`.
            if (sentence.sourceIsPronoun === true && !pronounIsSource(site))
                return unlowerable(
                    '"it deals damage" names a dealer that is not this ability\'s source (CR 120.1)'
                );
            const spec = lowerCountedSet(sentence.set, slots, site);
            if (!spec.ok) return spec;
            return lowered([
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: {
                                count: {
                                    ...spec.value,
                                    controller: { ref: "$each" },
                                    ...(sentence.times === 1
                                        ? {}
                                        : { times: sentence.times }),
                                },
                            },
                            to: { player: { ref: "$each" } },
                        },
                    ],
                },
            ]);
        }
        case "return-up-to-x-bounded-targets": {
            // CR 601.2c — "as you cast this spell" is the moment the count is
            // fixed; an ability has no cast to read it at.
            if (site.resolvingSpell !== true)
                return unlowerable(
                    '"as you cast this spell" names no spell at this site (CR 601.2c)'
                );
            // CR 107.3 — the count the "where X is" tail defines, over the
            // permanents the announced opponent controls.
            const filter = boundCountFilter(sentence.counted);
            if (!filter.ok) return filter;
            // CR 601.2c — the opponent is announced FIRST so the graveyard
            // group's bound can read their board (`{ target: slot }`).
            const opponent = slots.allocate({
                type: "player",
                count: 1,
                controller: "opponent",
            });
            if (!opponent.ok) return opponent;
            const requirement = targetRequirementFromDescriptor(
                sentence.cards,
                {
                    min: 0,
                    max: {
                        count: {
                            zone: "battlefield",
                            controller: { target: opponent.value },
                            filter: filter.value,
                        },
                    },
                }
            );
            if (!requirement.ok) return requirement;
            // The width is a fact about the cast: the group takes no
            // positional slot and the move reads the announced graveyard set.
            const index = slots.allocate(requirement.value, false, "narrowed");
            if (!index.ok) return index;
            return lowered([
                {
                    op: "forEach",
                    select: { set: "targets", zone: "graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            // A graveyard-card member names a card that is
                            // not a battlefield object: `from` re-derives it
                            // in the graveyard when the move runs.
                            from: "graveyard",
                            to: "hand",
                        },
                    ],
                },
            ]);
        }
        case "deal-damage-each-of-x-targets": {
            // CR 120.1 / 608.2h — the same dealer rule as `deal-damage`.
            if (sentence.sourceIsPronoun === true && !pronounIsSource(site))
                return unlowerable(
                    '"it deals damage" names a dealer that is not this ability\'s source (CR 120.1)'
                );
            const amount = lowerAmount(sentence.amount, site);
            if (!amount.ok) return amount;
            // CR 601.2c — the group's width IS the announced X, so the site
            // must announce one; the same gate the amount's "X" passes.
            if (!site.allowX)
                return unlowerable(
                    "an effect reads X but its source announces no {X} (CR 107.3)"
                );
            // The width is a fact about the cast: the group takes no
            // positional slot and the damage reads the announced set.
            const index = slots.allocate(
                { type: "any", count: "X" },
                false,
                true
            );
            if (!index.ok) return index;
            // CR 120.3 — each member of the announced set is dealt the whole
            // amount, one `dealDamage` per member.
            return lowered([
                {
                    op: "forEach",
                    select: { set: "targets" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: amount.value,
                            to: { ref: "$each" },
                        },
                    ],
                },
            ]);
        }
        case "deal-damage-divided": {
            // CR 120.1 / 608.2h — the same dealer rule as `deal-damage`.
            if (sentence.sourceIsPronoun === true && !pronounIsSource(site))
                return unlowerable(
                    '"it deals damage" names a dealer that is not this ability\'s source (CR 120.1)'
                );
            // `dealDamageDividedAsChosen.total` is a number or "X" and nothing
            // else; `lowerAmount` gates X on the site announcing one.
            if (
                sentence.amount.kind !== "fixed" &&
                sentence.amount.kind !== "x"
            )
                return unlowerable(
                    "a divided budget is a printed number or X (CR 601.2d)"
                );
            const budget = lowerAmount(sentence.amount, site);
            if (!budget.ok) return budget;
            const total: number | "X" =
                sentence.amount.kind === "fixed" ? sentence.amount.value : "X";
            const index = slots.allocate({
                ...sentence.among,
                count: dividedCount(sentence.among.count, total),
                divideAsChosen: { total },
            });
            if (!index.ok) return index;
            return lowered([{ op: "dealDamageDividedAsChosen", total }]);
        }
        case "distribute-counters": {
            // CR 601.2d — the counters twin of `deal-damage-divided`, the same
            // single divided group. The budget is a printed number: every
            // corpus "Distribute X …" defines X in a clause this sentence does
            // not read ("where X is …", a cast-time count), so X is refused.
            if (sentence.amount.kind !== "fixed")
                return unlowerable(
                    "a distributed budget is a printed number (CR 601.2d)"
                );
            const total = sentence.amount.value;
            const index = slots.allocate({
                ...sentence.among,
                count: dividedCount(sentence.among.count, total),
                divideAsChosen: { total, kind: "counters" },
            });
            if (!index.ok) return index;
            const op: Extract<EffectOp, { op: "distributeCountersAsChosen" }> =
                {
                    op: "distributeCountersAsChosen",
                    counter: sentence.counter,
                    total,
                };
            walk.distributed = { op, counter: sentence.counter };
            return lowered([op]);
        }
        case "delayed-remove-distributed-counters": {
            // CR 603.7a — the delayed trigger is created now; "this way"
            // (CR 608.2c) names the counters the sentence before put on, which
            // its Op records one entry per counter placed. The list is frozen
            // at scheduling and walked at fire time, one counter off each
            // entry's creature; a creature gone by then is skipped (CR 603.7c).
            const distributed = walk.distributed;
            if (distributed === null)
                return unlowerable(
                    '"put on a creature this way" names no counters an earlier sentence distributed (CR 608.2c)'
                );
            if (distributed.counter !== sentence.counter)
                return unlowerable(
                    `"${sentence.counter}" counters were not the ones distributed this way (CR 608.2c)`
                );
            const bind = distributed.op.bind ?? walk.nextBind("placed");
            distributed.op.bind = bind;
            const step =
                sentence.timing === "next-cleanup-step"
                    ? "cleanup step"
                    : "end step";
            return lowered([
                {
                    op: "delayedTrigger",
                    timing: sentence.timing,
                    oracleText: `For each ${sentence.counter} counter you put on a creature this way, remove a ${sentence.counter} counter from that creature at the beginning of the next ${step}.`,
                    capture: {
                        $placed: { select: { set: "bound", ref: bind } },
                    },
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "bound", ref: "$placed" },
                            effects: [
                                {
                                    op: "counters",
                                    action: "remove",
                                    counter: sentence.counter,
                                    target: { ref: "$each" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ]);
        }
        // CR 615.12 — the game-scoped anti-prevention lock. No fields, no
        // target, no duration argument: the Op is turn-scoped by construction
        // and cleared at CLEANUP (CR 514.2), exactly as Stomp's first line
        // reads it (issue #3303).
        case "suppress-damage-prevention":
            return lowered([{ op: "suppressDamagePrevention" }]);
        // CR 615.7 — a prevent-the-next-N shield on the announced recipient.
        // `preventDamage`'s `next-n` recipient union mirrors `dealDamage`'s,
        // so the same selector (and its "damage" reach, which admits "any
        // target") names it.
        case "prevent-next-damage": {
            // CR 120.3 — the same two-set fan-out `deal-damage` reads.
            if (sentence.to.kind === "each-creature-and-player")
                return lowered(
                    eachCreatureAndPlayerOps(
                        (target) => ({
                            op: "preventDamage",
                            mode: "next-n",
                            to: target,
                            amount: sentence.amount,
                            duration: durationSpec(sentence.duration),
                        }),
                        (player) => ({
                            op: "preventDamage",
                            mode: "next-n",
                            to: { player },
                            amount: sentence.amount,
                            duration: durationSpec(sentence.duration),
                        })
                    )
                );
            const to = damageTarget(sentence.to, slots, site);
            if (!to.ok) return to;
            return lowered([
                {
                    op: "preventDamage",
                    mode: "next-n",
                    to: to.value,
                    amount: sentence.amount,
                    duration: durationSpec(sentence.duration),
                },
            ]);
        }
        // CR 609.7a / 615.1a — "the next time a <qualifier> source of your
        // choice would deal damage to you this turn, prevent that damage": a
        // `pick-source` choice over every permanent and every spell on the
        // stack (never a target — the ability announces none), then a
        // one-event shield keyed on the picked id. The qualifier is the
        // choice's filter: one colour as itself, two as "any of them", a card
        // type as `type`.
        case "prevent-next-damage-from-chosen-source": {
            const bind = walk.nextBind("source");
            const { colors, cardType } = sentence;
            const filter: EffectCardFilter = {
                ...(colors === undefined
                    ? {}
                    : {
                          color: colors.length === 1 ? colors[0]! : [...colors],
                      }),
                ...(cardType === undefined ? {} : { type: cardType }),
            };
            // CR 609.7b — the same qualifier, rechecked by the shield when
            // the chosen source would deal damage.
            const match = {
                ...(colors === undefined ? {} : { colors: [...colors] }),
                ...(cardType === undefined ? {} : { cardType }),
            };
            const article = /^[aeiou]/.test(sentence.phrase) ? "an" : "a";
            return lowered([
                {
                    op: "choice",
                    kind: "pick-source",
                    player: "controller",
                    zone: "battlefield-or-stack",
                    ...(Object.keys(filter).length === 0 ? {} : { filter }),
                    count: 1,
                    prompt: `Choose ${article} ${sentence.phrase}.`,
                    bind,
                },
                {
                    op: "preventDamage",
                    mode: "next-from-source",
                    source: { ref: bind },
                    to: { player: "controller" },
                    duration: durationSpec(sentence.duration),
                    ...(Object.keys(match).length === 0 ? {} : { match }),
                },
            ]);
        }
        // CR 615.1a — the two-way combat shield on the ability's own source.
        // Only `this creature` is read: a printed announced target would need
        // a slot this clause has no fixture for.
        case "prevent-combat-damage-to-and-by":
            if (sentence.subject.kind !== "self")
                return unlowerable(
                    "a two-way combat prevention shield is read for the ability's own source only (CR 615.1a)"
                );
            return lowered([
                {
                    op: "preventDamage",
                    mode: "combat-to-and-by",
                    target: { ref: "$source" },
                    duration: durationSpec(sentence.duration),
                },
            ]);
        // CR 701.14a — two creatures fight. Each side is ONE creature: a
        // creature target ("up to one" included — CR 701.14b, a side never
        // chosen is no creature, so neither fights), or, on the instructed
        // side, the ability's own source ("This creature fights …", and the
        // "it" a head names as the source). A mass or player side is no fight.
        case "fight": {
            // CR 608.2c — a side named by its descriptor is the creature
            // announced under it ("Then those creatures fight each other.").
            const oneCreatureTarget = (side: SubjectIR): boolean =>
                (side.kind === "target" ||
                    side.kind === "announced-by-descriptor") &&
                side.requirement.type === "Creature" &&
                namesAtMostOneObject(side.requirement.count);
            const sourceSide =
                sentence.creature.kind === "self" ||
                // …unless "it" names an announced target instead, which no
                // check here has proven a creature.
                (sentence.creature.kind === "pronoun" &&
                    pronounIsSource(site) &&
                    site.pronounNamesAnnouncedTarget !== true);
            // CR 608.2c — "Target creature you control gets +2/+2 until end
            // of turn. It fights …": a later sentence's "It" names the ONE
            // target an earlier sentence announced, and that target is the
            // instructed side only when it was announced as a single creature
            // on the battlefield.
            const announced = slots.requirements();
            const announcedCreatureSide =
                sentence.creature.kind === "announced-pronoun" &&
                announced.length === 1 &&
                announced[0]!.type === "Creature" &&
                (announced[0]!.zone === undefined ||
                    announced[0]!.zone === "battlefield") &&
                namesAtMostOneObject(announced[0]!.count);
            if (
                !(
                    sourceSide ||
                    announcedCreatureSide ||
                    oneCreatureTarget(sentence.creature)
                ) ||
                !oneCreatureTarget(sentence.other)
            )
                return unlowerable(
                    "a fight is read between a single creature target on each side (CR 701.14a)"
                );
            const creature = objectSelector(sentence.creature, slots, site);
            if (!creature.ok) return creature;
            const other = objectSelector(sentence.other, slots, site);
            if (!other.ok) return other;
            return lowered([
                { op: "fight", creature: creature.value, other: other.value },
            ]);
        }
        // CR 615.1a + CR 510.2 — the one-way source-side combat shield on an
        // announced object (Kor Haven's "target attacking creature"). The
        // ability's own source is a shape no corpus card prints here.
        case "prevent-combat-damage-by": {
            if (sentence.subject.kind !== "target")
                return unlowerable(
                    "a source-side combat prevention shield is read for an announced target only (CR 615.1a)"
                );
            const source = objectSelector(sentence.subject, slots, site);
            if (!source.ok) return source;
            return lowered([
                {
                    op: "preventDamage",
                    mode: "all-from-source",
                    source: source.value,
                    combatOnly: true,
                },
            ]);
        }
        case "redirect-next-damage": {
            // CR 614.9 / 601.2c — the printed form is TWO instances of the
            // word "target", the second marked "another". The engine announces
            // that as ONE group of count 2 and relies on its own within-group
            // distinctness (CR 601.2c, issue #1951) rather than on
            // `excludePriorTargets`, which merges earlier picks into
            // `excludeInstanceIds` and so keeps only PERMANENT picks — on a
            // recipient group spanning players it would compile and then not
            // be honoured. Fail closed on anything else: both ends must be
            // announced targets with the SAME requirement, and the second must
            // carry the printed "another", or the group would let one recipient
            // be chosen twice and the shield would redirect damage to itself.
            const { from, to } = sentence;
            if (from.kind !== "target" || to.kind !== "target")
                return unlowerable(
                    "a redirection shield names two announced targets (CR 614.9)"
                );
            if (to.another !== true)
                return unlowerable(
                    'a redirection shield\'s destination is "another target" (CR 115.3)'
                );
            if (
                JSON.stringify(from.requirement) !==
                JSON.stringify(to.requirement)
            )
                return unlowerable(
                    "a redirection shield's two recipients are announced as one group, so they must be the same requirement (CR 601.2c)"
                );
            if (from.requirement.count !== 1)
                return unlowerable(
                    "a redirection shield reads a single recipient on each end (CR 614.9)"
                );
            const amount = lowerAmount(sentence.amount, site);
            if (!amount.ok) return amount;
            const first = slots.allocate({
                ...from.requirement,
                count: 2,
            });
            if (!first.ok) return first;
            return lowered([
                {
                    op: "redirectDamage",
                    from: { target: first.value },
                    to: { target: first.value + 1 },
                    amount: amount.value,
                    duration: durationSpec(sentence.duration),
                },
            ]);
        }
        case "draw": {
            // CR 504.1 + CR 121.1 — "additional" is relative to the draw
            // step's turn-based draw; anywhere else it has no referent.
            if (sentence.additional === true && site.ownDrawStep !== true)
                return unlowerable(
                    '"draw additional cards" outside an "at the beginning of your draw step" trigger'
                );
            // CR 109.4 + CR 608.2h — "Its controller draws a card".
            const player: Lowered<EffectPlayerRef> =
                sentence.player.kind === "acted-on-controller"
                    ? lowerActedOnController(sentence.player.noun, walk)
                    : playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const count = lowerLifeAmount(sentence.count, walk, site);
            if (!count.ok) return count;
            const draw: EffectOp = {
                op: "draw",
                player: player.value,
                count: count.value,
            };
            if (sentence.unlessPays === undefined) return lowered([draw]);
            // CR 118.12 — "unless that player pays {X}" is the `mayPay` +
            // `if not` pair: the payer may pay, and only a refusal draws.
            if (sentence.unlessPays.amount.kind !== "source-power")
                return unlowerable(
                    "an unless-payment reads only a source power"
                );
            const payer = playerRef(sentence.unlessPays.payer, slots, site);
            if (!payer.ok) return payer;
            const bind = walk.nextBind("may");
            return lowered([
                {
                    op: "mayPay",
                    player: payer.value,
                    // CR 208.1 — X is the source's power as the effect resolves.
                    cost: { genericEqualTo: { ref: "$source.power" } },
                    prompt: `Pay {X}, where X is ${site.selfName}'s power, to stop its controller drawing a card?`,
                    bind,
                },
                {
                    op: "if",
                    predicate: { not: { binding: bind } },
                    then: [draw],
                },
            ]);
        }
        case "destroy": {
            if (
                sentence.sameColorsGate === true &&
                !isExactGroup(sentence.subject)
            )
                return unlowerable(
                    "a colour-identity gate compares exactly two targets"
                );
            if (isSwept(sentence.subject))
                // CR 701.19c — "They can't be regenerated" rides every
                // destroy the sweep fans out.
                return sweepOps(sentence.subject, site, slots, (target) => {
                    const op: Extract<EffectOp, { op: "destroy" }> = {
                        op: "destroy",
                        target,
                        ...(sentence.cantBeRegenerated
                            ? { cantBeRegenerated: true as const }
                            : {}),
                    };
                    if (!walk.anyLowered) walk.sweptDestroy = op;
                    return op;
                });
            // CR 601.2c — an exact group ("two target artifacts and/or
            // enchantments"): one destroy per announced slot, each carrying
            // the plural "They can't be regenerated" (CR 701.19c). A mana-value
            // bound over the group is a form nothing prints.
            if (
                isExactGroup(sentence.subject) &&
                sentence.manaValueAtMost === undefined
            ) {
                const each = selectorsFor(
                    sentence.subject,
                    slots,
                    false,
                    "battlefield",
                    site
                );
                if (!each.ok) return each;
                const destroys = each.value.map((target) => ({
                    op: "destroy" as const,
                    target,
                    ...(sentence.cantBeRegenerated
                        ? { cantBeRegenerated: true as const }
                        : {}),
                }));
                if (sentence.sameColorsGate !== true) return lowered(destroys);
                // CR 105.2 — "unless either one is a color the other isn't":
                // the pair is destroyed only if both are exactly the same
                // colours, read live at resolution.
                const [first, second] = each.value;
                if (each.value.length !== 2 || !first || !second)
                    return unlowerable(
                        "a colour-identity gate compares exactly two targets"
                    );
                return lowered([
                    {
                        op: "if",
                        predicate: { sameColors: first, with: second },
                        then: destroys,
                    },
                ]);
            }
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            // CR 701.19c — a "can't be regenerated" clause is a property of
            // the destruction, not a second effect.
            const destroy: Extract<EffectOp, { op: "destroy" }> =
                sentence.cantBeRegenerated
                    ? {
                          op: "destroy",
                          target: target.value,
                          cantBeRegenerated: true,
                      }
                    : { op: "destroy", target: target.value };
            recordActedOn(walk, sentence.subject, destroy);
            if (sentence.manaValueAtMost === undefined)
                return lowered([destroy]);
            // CR 202.3 — the bound is read off the announced
            // target as the spell resolves; an `if` is the whole encoding.
            return lowered([
                {
                    op: "if",
                    predicate: {
                        left: { manaValue: { of: target.value } },
                        op: "le",
                        right: sentence.manaValueAtMost,
                    },
                    then: [destroy],
                },
            ]);
        }
        // CR 701.13a — exile the announced permanent. `bind` is stamped by
        // `recordActedOn` when a later sentence names it (CR 608.2h).
        case "exile": {
            // CR 701.13a + CR 112.1 — a spell is exiled off the STACK: the
            // stack departure, never the battlefield `exile` Op.
            if (
                sentence.subject.kind === "target" &&
                sentence.subject.requirement.type === "spell"
            )
                return exileSpellsOps(sentence, slots, site);
            // CR 400.7 — "it" behind a head that moved its object off the
            // battlefield (it died, left, went to a graveyard) names a card,
            // not a permanent: the `exile` Op's object is a permanent, so the
            // flicker of a departed object is refused.
            if (
                sentence.subject.kind === "pronoun" &&
                (site.antecedents?.departed === true ||
                    site.antecedents?.card !== undefined)
            )
                return unlowerable(
                    '"it" names an object that left the battlefield, which the exile Op cannot move (CR 400.7)'
                );
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            const exile: Extract<EffectOp, { op: "exile" }> = {
                op: "exile",
                target: target.value,
            };
            if (sentence.returnsToBattlefield === true) {
                // CR 400.7 + CR 608.2h — the flicker: the exile binds the
                // object it moved and the return reads that binding from
                // exile (`from: "exile"`), never the target slot, whose
                // object is gone. The returned permanent is a new object, so
                // nothing later reads it as the acted-on target.
                const bind = walk.nextBind("that");
                exile.bind = bind;
                const returned: Extract<EffectOp, { op: "moveZone" }> = {
                    op: "moveZone",
                    target: { ref: bind },
                    from: "exile",
                    to: "battlefield",
                    // CR 122.6 — entered with, not put on afterwards.
                    ...(sentence.entryCounter !== undefined
                        ? {
                              entersWithCounters: {
                                  [sentence.entryCounter]: 1,
                              },
                          }
                        : {}),
                };
                // CR 400.7j — the returned permanent is the one object a
                // later "that creature" of this effect finds, as it is now.
                walk.introduced = {
                    op: returned,
                    creature: subjectIsCreature(sentence.subject),
                    slots: walk.targets.requirements().length,
                };
                return lowered([exile, returned]);
            }
            recordActedOn(walk, sentence.subject, exile);
            return lowered([exile]);
        }
        // CR 701.6a — counter the announced spell, with CR 118.12a's punisher
        // when the sentence prints one.
        case "counter": {
            // CR 603.2 + CR 608.2h — "counter that spell" names the spell the
            // head's cast event carried: no announced slot, a ref to the event.
            if (sentence.subject.kind === "that-spell") {
                const spell = site.antecedents?.spell;
                if (spell === undefined)
                    return unlowerable(
                        '"that spell" names no spell at this site'
                    );
                return lowered([{ op: "counter", target: spell }]);
            }
            const target = spellSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            const counter: Extract<EffectOp, { op: "counter" }> = {
                op: "counter",
                target: target.value,
            };
            // CR 701.6a + CR 113.7a — the Counter rider "destroy that permanent"
            // acts on the SOURCE of a countered ability: the counter binds it,
            // a plain `destroy` reads the binding, and a countered spell binds nothing
            // (so the destroy skips an unwritten binding) — the oracle's own condition.
            if (sentence.destroysCounteredSource === true) {
                const source = walk.nextBind("source");
                counter.bindSource = source;
                return lowered([
                    counter,
                    { op: "destroy", target: { ref: source } },
                ]);
            }
            // CR 613.1f + CR 611.2b — the strip re-reads the SAME announced
            // slot the counter did (the Op resolves the countered ability's
            // source permanent from it), filtered to the printed types.
            if (sentence.losesAbilitiesOfCounteredSource === true) {
                if (!("target" in target.value))
                    return unlowerable(
                        "the ability-loss rider needs an announced target slot"
                    );
                return lowered([
                    counter,
                    {
                        op: "loseAllAbilitiesWhileSourceRemains",
                        target: target.value,
                        filter: {
                            type: ["Artifact", "Creature", "Planeswalker"],
                        },
                    },
                ]);
            }
            if (sentence.unlessPays === undefined) return lowered([counter]);
            // CR 118.12a — "[counter] unless [its controller pays]" MEANS
            // "its controller may pay; if they don't, counter it", which is
            // the `mayPay` + `if not` pair verbatim. The tally is Domain read
            // off the effect's OWN controller ("lands YOU control" — CR 109.5
            // names the spell's controller, never the taxed player), and the
            // price is the FOURTH `mayPay` cost leg: a generic amount built
            // from a runtime tally (`genericEqualTo`), never a base cost with
            // a reduction, which has nothing to subtract from.
            // The pronoun form is untaxed only (effectSentence refuses a taxed one).
            if (!("target" in target.value))
                return unlowerable('a taxed "it" names no announced spell');
            const bind = walk.nextBind("may");
            // CR 118.12a — the taxed player is the spell's controller.
            const taxed = { controllerOf: target.value };
            // CR 107.3a — "{X}" is the X the countering spell announced.
            const announcedX =
                sentence.unlessPays.kind === "announced-x"
                    ? lowerAmount({ kind: "x" }, site)
                    : undefined;
            if (announcedX !== undefined && !announcedX.ok) return announcedX;
            const payment: Extract<EffectOp, { op: "mayPay" }> =
                announcedX !== undefined
                    ? {
                          op: "mayPay",
                          player: taxed,
                          cost: { genericEqualTo: announcedX.value },
                          prompt: "Pay {X} to prevent your spell from being countered?",
                          bind,
                      }
                    : sentence.unlessPays.kind === "flat"
                      ? {
                            op: "mayPay",
                            player: taxed,
                            // A flat tax is a plain generic `ManaCost`.
                            cost: { X: sentence.unlessPays.amount },
                            prompt: `Pay {${sentence.unlessPays.amount}} to prevent your spell from being countered?`,
                            bind,
                        }
                      : {
                            op: "mayPay",
                            player: taxed,
                            // CR 109.5 — "lands YOU control" is the EFFECT's
                            // controller, never the taxed player; `times` is
                            // absent because the printed price is {1} per land
                            // type and the grammar reads no other
                            // (`COUNTER_DOMAIN_TAX`).
                            cost: {
                                genericEqualTo: {
                                    domain: { of: "controller" },
                                },
                            },
                            prompt: `Pay {1} for each basic land type among lands ${site.selfName}'s controller controls to prevent your spell from being countered?`,
                            bind,
                        };
            return lowered([
                payment,
                {
                    op: "if",
                    predicate: { not: { binding: bind } },
                    then: [counter],
                },
            ]);
        }
        // CR 115.7a — change the target of the announced spell.
        case "retarget": {
            const target = spellSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            if ("ref" in target.value)
                return unlowerable("retarget names an announced spell");
            return lowered([{ op: "retarget", target: target.value }]);
        }
        case "counter-limit-instead":
            return unlowerable(
                'a counter limit "instead" is a kicker gate\'s replacement (CR 702.33g)'
            );
        case "tap-untap": {
            // CR 608.2d — the controller's own pick, tapped member by member
            // (the shape `tap-chosen-per-counter` writes).
            if (sentence.subject.kind === "own-permanent-choice") {
                const bind = walk.nextBind("tapped");
                return lowered([
                    {
                        op: "choice",
                        kind: "choose-permanents",
                        player: "controller",
                        zone: "battlefield",
                        filter: sentence.subject.filter,
                        count: sentence.subject.count ?? 1,
                        prompt: sentence.subject.prompt,
                        bind,
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: bind },
                        effects: [
                            {
                                op: "tapUntap",
                                action: sentence.action,
                                target: { ref: "$each" },
                            },
                        ],
                    },
                ]);
            }
            if (isSwept(sentence.subject)) {
                const action = sentence.action;
                const sweep = sweepOps(
                    sentence.subject,
                    site,
                    slots,
                    (target) => ({
                        op: "tapUntap",
                        action,
                        target,
                    })
                );
                if (sentence.thenDrainsManaPool !== true || !sweep.ok)
                    return sweep;
                // CR 106.4 — "that player" is the announced player `sweepOps`
                // wrote onto the sweep's controller.
                const swept = sweep.value[0];
                const controller =
                    swept?.op === "forEach" && swept.select.set === "permanents"
                        ? swept.select.controller
                        : undefined;
                if (typeof controller !== "object" || !("target" in controller))
                    return unlowerable(
                        '"that player" names no announced player (CR 106.4)'
                    );
                return lowered([
                    ...sweep.value,
                    { op: "drainManaPool", player: controller },
                ]);
            }
            // CR 601.2c — a group of targets ("tap up to two target
            // creatures") is one tap per announced slot; a slot the player
            // left empty names nothing.
            const targets = selectorsFor(
                sentence.subject,
                slots,
                false,
                "battlefield",
                site
            );
            if (!targets.ok) return targets;
            return lowered(
                targets.value.map((target) => ({
                    op: "tapUntap" as const,
                    action: sentence.action,
                    target,
                }))
            );
        }
        case "skip-next-untap": {
            // CR 502.3 — effects can keep a permanent from untapping; one-shot flag.
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "skipNextUntap", target: target.value }]);
        }
        case "regenerate": {
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "regenerate", target: target.value }]);
        }
        case "combat-restriction": {
            const target = announcedCreatureSelector(
                sentence.subject,
                slots,
                site
            );
            if (!target.ok) return target;
            return lowered([
                {
                    op: "restrictCombat",
                    restriction: sentence.restriction,
                    target: target.value,
                },
            ]);
        }
        case "forced-block": {
            // CR 509.1c — the blocker is the announced creature; the attacker
            // it must block is the ability's own source.
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([
                {
                    op: "restrictCombat",
                    restriction: "must-block",
                    target: target.value,
                    attacker: { ref: "$source" },
                },
            ]);
        }
        case "lock-damage": {
            // CR 615.12 + CR 614.9 — both locks on the one recipient.
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "lockDamage", target: target.value }]);
        }
        case "exile-when-dies": {
            // CR 603.7a + CR 700.4 — the delayed trigger is created now and
            // watches the creature; when it dies, the body finds the card it
            // became in the graveyard by the id captured now (`from`), and
            // does nothing if that card has left the graveyard by then
            // (CR 603.7c).
            const watched = objectSelector(sentence.subject, slots, site);
            if (!watched.ok) return watched;
            if (!("target" in watched.value) && !("ref" in watched.value))
                return unlowerable(
                    "the watched creature is neither a target nor a binding"
                );
            return lowered([
                {
                    op: "delayedTrigger",
                    timing: "dies",
                    oracleText:
                        "When the creature dies this turn, exile the creature.",
                    watch: watched.value,
                    capture: { $captured: watched.value },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$captured" },
                            from: "graveyard",
                            to: "exile",
                        },
                    ],
                },
            ]);
        }
        case "prevent-regeneration": {
            const target = announcedCreatureSelector(
                sentence.subject,
                slots,
                site
            );
            if (!target.ok) return target;
            return lowered([
                { op: "preventRegeneration", target: target.value },
            ]);
        }
        case "player-lock": {
            // CR 102.2 — this engine is two-player, so "your opponents" is the
            // one opponent; the lock Op takes the relative player directly.
            const player: Lowered<EffectPlayerRef> =
                sentence.player === "opponents"
                    ? lowered("opponent")
                    : playerRef(
                          sentence.player === "defending"
                              ? { kind: "defending-player" }
                              : { kind: "target", opponent: false },
                          slots,
                          site
                      );
            if (!player.ok) return player;
            return lowered([
                sentence.casting === "all"
                    ? { op: "restrictCasting", player: player.value }
                    : {
                          op: "restrictCasting",
                          player: player.value,
                          cardTypes: [...sentence.casting],
                      },
                ...(sentence.activation
                    ? [
                          {
                              op: "restrictActivation" as const,
                              player: player.value,
                          },
                      ]
                    : []),
            ]);
        }
        case "land-play-lock": {
            // CR 305.1 + CR 101.2 — "Target player can't play lands this turn".
            const player = playerRef(
                { kind: "target", opponent: false },
                slots,
                site
            );
            if (!player.ok) return player;
            return lowered([{ op: "restrictLandPlay", player: player.value }]);
        }
        // CR 613.1b — the effect's controller gains control of the announced
        // permanent, for the printed duration (absent = indefinite).
        case "gain-control": {
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([
                {
                    op: "gainControl",
                    target: target.value,
                    controller: "controller",
                    ...(sentence.duration !== undefined
                        ? { duration: sentence.duration }
                        : {}),
                },
            ]);
        }
        // CR 701.12a — control of the source and of the announced permanent is
        // exchanged, or neither moves: both `gainControl` Ops sit behind one
        // gate that needs the source in play and the announced slot filled
        // and legal (a blanked or never-filled slot reads false, CR 608.2b).
        // CR 701.21a — otherwise the source is sacrificed. No new Op: the
        // pair is the decomposition the Mechanics Registry's `exchange` row
        // prescribes.
        case "exchange-control": {
            if (
                sentence.sacrificeUnlessExchanged !== true ||
                sentence.resolvesIfTargetIllegal !== true
            )
                return {
                    ok: false,
                    reason: "an exchange of control is read only with its sacrifice fallback and its resolves-if-illegal rider",
                };
            if (site.resolvesIfTargetsIllegal !== true)
                return {
                    ok: false,
                    reason: "only a triggered ability can still resolve with an illegal target (CR 608.2b)",
                };
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            if (!("target" in target.value))
                return {
                    ok: false,
                    reason: "an exchange of control names an announced target slot",
                };
            const source = { ref: "$source" } as const;
            return lowered([
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: source,
                        filter: {},
                        controlledBy: "controller",
                    },
                    then: [
                        {
                            op: "if",
                            predicate: {
                                targetIsAnother: {
                                    target: target.value.target,
                                },
                            },
                            then: [
                                {
                                    op: "gainControl",
                                    target: source,
                                    controller: {
                                        controllerOf: {
                                            target: target.value.target,
                                        },
                                    },
                                },
                                {
                                    op: "gainControl",
                                    target: target.value,
                                    controller: "controller",
                                },
                            ],
                            else: [{ op: "sacrifice", target: source }],
                        },
                    ],
                },
            ]);
        }
        // CR 701.3a — the source attaches to the announced permanent.
        case "attach": {
            // CR 608.2h + CR 701.3a — `attach` moves the ability's own source
            // and has no field for another mover, so "attach IT to …" is
            // readable exactly when the site's "it" IS that source (an
            // Equipment's own enters head). Behind any other head it is
            // refused, never re-pointed at the source.
            if (sentence.moverIsPronoun === true && !pronounIsSource(site))
                return unlowerable(
                    '"attach it" names a mover that is not this ability\'s source (CR 701.3a)'
                );
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "attach", target: target.value }]);
        }
        case "life": {
            // CR 102.2 — in a two-player game "each opponent" is the one other
            // player, as at the damage recipient. Read for a loss of a COUNTED
            // amount only ("each opponent loses X life …, where X is the number
            // of …"); a printed number is its own form, refused by `playerRef`.
            const player: Lowered<EffectPlayerRef> =
                sentence.player.kind === "acted-on-controller"
                    ? lowerActedOnController(sentence.player.noun, walk)
                    : sentence.player.kind === "each-opponent" &&
                        sentence.action === "lose" &&
                        sentence.amount.kind === "counted"
                      ? lowered("opponent")
                      : playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const amount = lowerLifeAmount(sentence.amount, walk, site);
            if (!amount.ok) return amount;
            return lowered([
                sentence.action === "gain"
                    ? {
                          op: "gainLife",
                          player: player.value,
                          amount: amount.value,
                      }
                    : {
                          op: "loseLife",
                          player: player.value,
                          amount: amount.value,
                      },
            ]);
        }
        case "counters": {
            // CR 122.1 — a swept put is the same Op over each member; CR
            // 601.2c — so is a put on each member of an announced group.
            if (
                sentence.subject.kind === "mass" ||
                sentence.subject.kind === "target-group"
            ) {
                if (countsOthers(sentence.count))
                    return unlowerable(OTHER_THAN_THE_SOURCE);
                const each = lowerCounterAmount(sentence.count, slots, site);
                if (!each.ok) return each;
                // The members are put one after another, so an amount their
                // counters move would differ from member to member.
                if (readsPower(each.value))
                    return unlowerable(
                        "a group's counters scale by an amount they change (CR 608.2h)"
                    );
                return sweepOps(sentence.subject, site, slots, (target) => ({
                    op: "counters",
                    action: "add",
                    counter: sentence.counter,
                    target,
                    count: each.value,
                }));
            }
            // CR 608.2d — "on a creature you control": the controller picks
            // one of their own permanents as the effect applies and the
            // counters go on it. The pick is routed through `forEach { set:
            // "bound" }`, as the own-permanent bounce routes it: a `choice`
            // Op's `bind` holds the raw picks, `counters.target` a selector.
            if (sentence.subject.kind === "own-permanent-choice") {
                if (countsOthers(sentence.count))
                    return unlowerable(OTHER_THAN_THE_SOURCE);
                const count = lowerCounterAmount(sentence.count, slots, site);
                if (!count.ok) return count;
                const bind = walk.nextBind("chosen");
                const body: EffectOp[] = [
                    {
                        op: "counters",
                        action: "add",
                        counter: sentence.counter,
                        target: { ref: "$each" },
                        count: count.value,
                    },
                ];
                // CR 608.2c — the next sentence's "It" is this pick.
                walk.chosenPermanentBody = body;
                return lowered([
                    {
                        op: "choice",
                        kind: "choose-permanents",
                        player: "controller",
                        zone: "battlefield",
                        filter: sentence.subject.filter,
                        count: 1,
                        prompt: sentence.subject.prompt,
                        bind,
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: bind },
                        effects: body,
                    },
                ]);
            }
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            const count = lowerCounterAmount(sentence.count, slots, site);
            if (!count.ok) return count;
            // CR 608.2h — a later "If X is N or more" reads this same X. Only
            // a tally the counters themselves cannot move is remembered.
            if (sentence.count.kind === "sacrificed-this-turn")
                walk.definedX = count.value;
            if (countsOthers(sentence.count) && !isSourceSelector(target.value))
                return unlowerable(OTHER_THAN_THE_SOURCE);
            const put: EffectOp = {
                op: "counters",
                action: "add",
                counter: sentence.counter,
                target: target.value,
                count: count.value,
            };
            if (sentence.then === undefined || sentence.reflexive === undefined)
                return lowered([put]);
            // CR 603.12 — "When you do": triggers only if a counter was put, so
            // the source gone (CR 608.2b) or a placement replaced to nothing
            // (CR 614.16) leaves no reflexive ability.
            const reflexive = lowerReflexive(
                sentence.reflexive,
                sentence.then,
                sentence.reflexiveFollowers,
                walk,
                site,
                {
                    keepsAntecedent: true,
                    ...(sentence.reflexiveIf === undefined
                        ? {}
                        : { intervening: sentence.reflexiveIf }),
                }
            );
            if (!reflexive.ok) return reflexive;
            const placed = walk.nextBind("placed");
            return lowered([
                { ...put, bindCount: placed },
                {
                    op: "if",
                    predicate: { left: { ref: placed }, op: "ge", right: 1 },
                    then: reflexive.value,
                },
            ]);
        }
        case "graveyard-sweep":
            // CR 400.7 — one simultaneous `forEach` over the controller's
            // graveyard cards of the type (Replenish).
            return lowered([
                {
                    op: "forEach",
                    select: {
                        set: "graveyard",
                        controller: "controller",
                        filter: { type: sentence.cardType },
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "battlefield",
                            // CR 110.5b — "… to the battlefield tapped".
                            ...(sentence.tapped === true
                                ? { tapped: true }
                                : {}),
                        },
                    ],
                },
            ]);
        case "return-self-from-graveyard":
            // CR 113.6b — only an ability that functions from the graveyard
            // can run this; the triggered and activated sites set it.
            if (site.functionsFromGraveyard !== true)
                return unlowerable(
                    "returning this card from the graveyard needs an ability that functions there"
                );
            // CR 603.7a + CR 603.7c — the delayed return captures the card
            // where it sits now and moves it only if it is still in the
            // graveyard at the next end step; a card that left and came back
            // is a new object the capture no longer names (CR 400.7).
            if (sentence.delayed !== undefined)
                return lowered([
                    {
                        op: "delayedTrigger",
                        timing: sentence.delayed,
                        oracleText:
                            "Return this card from your graveyard to the battlefield tapped at the beginning of the next end step.",
                        capture: { $self: { ref: "$source" } },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$self" },
                                from: "graveyard",
                                to: "battlefield",
                                tapped: true,
                            },
                        ],
                    },
                ]);
            if (sentence.attachedTo === undefined)
                return lowered([
                    {
                        op: "moveZone",
                        target: { ref: "$source" },
                        to: sentence.to,
                        // CR 110.5b — "… to the battlefield tapped".
                        ...(sentence.tapped === true ? { tapped: true } : {}),
                        // CR 508.4 — "… and attacking".
                        ...(sentence.attacking === true
                            ? { attacking: true }
                            : {}),
                    },
                ]);
            // CR 303.4f — the effect specifies the host, so no prompt is raised.
            if (site.antecedents?.enteringCreature === undefined)
                return unlowerable(
                    '"attached to that creature" needs a head that names the creature entering'
                );
            return lowered([
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    from: "graveyard",
                    to: "battlefield",
                    attachTo: site.antecedents.enteringCreature,
                },
            ]);
        case "each-player-puts":
            return lowerEachPlayerPuts(sentence, site);
        case "create-token":
            if ("linkedExileToken" in sentence)
                return lowerLinkedExileToken(sentence.linkedExileToken, site);
            if ("role" in sentence) {
                // CR 303.4i — the Role enters attached to the object, so the
                // sentence is one Op, never a creation and an attachment.
                const host = objectSelector(sentence.attachedTo, slots, site);
                if (!host.ok) return host;
                return lowered([
                    {
                        op: "createToken",
                        token: structuredClone(ROLE_TOKEN_SPECS[sentence.role]),
                        controller: "controller",
                        attachTo: host.value,
                    },
                ]);
            }
            if ("equipment" in sentence)
                return lowerEquipmentToken(sentence.equipment);
            return "predefined" in sentence
                ? lowerPredefinedToken(sentence, walk, site)
                : lowerCreateToken(sentence, walk, site);
        case "optional": {
            // CR 603.2 — an optional triggered ability's controller chooses on
            // resolution, and declining does NOTHING. That is a cost-free
            // `mayPay` (its `cost` OMITTED, issue #680) whose REQUIRED boolean
            // bind an `if` reads: no placeholder Op, no empty mode, no fifth
            // structural construct. The inner sentence is lowered by THIS
            // walk, so "you may tap target creature" allocates its slot once,
            // through the shared allocator, exactly as the bare sentence does.
            // CR 603.7a — "you may draw a card at the beginning of the next
            // turn's upkeep" asks at the upkeep, not on this resolution: the
            // gate would decide the schedule instead of the draw.
            if (sentence.effect.kind === "delayed-draw-next-upkeep")
                return unlowerable(
                    "an optional delayed draw is chosen at the delayed trigger, not here"
                );
            if (sentence.player?.kind === "target")
                return lowerTargetPlayerOptional(sentence, walk, site);
            if (sentence.player !== undefined)
                return lowerOptionalSacrificeByActedOn(sentence, walk);
            if (isForageSentence(sentence.effect))
                return lowerOptionalForage(sentence, walk, site);
            // CR 603.2 + CR 400.7 — "you may put a <descriptor> card from
            // your hand onto the battlefield": the pick's 0..1 count IS the
            // "may" (declining picks nothing), the shape every hand-written
            // hand→battlefield drop writes.
            const pick = optionalChosenMove(sentence.effect);
            if (pick !== null && sentence.then === undefined)
                return lowerOptionalChosenMove(pick, sentence.clause, walk);
            // CR 118.12 — "If you do" behind the pick: exiling a card from the
            // graveyard is a payment (`graveyardExileCost`, below); any other
            // move is done exactly when a card was picked.
            if (
                pick !== null &&
                !(
                    pick.object.kind === "chosen" &&
                    pick.object.zone === "graveyard" &&
                    pick.to.zone === "exile"
                )
            )
                return lowerOptionalChosenMoveThen(pick, sentence, walk, site);
            const graveyardExile = graveyardExileCost(sentence.effect);
            if (sentence.then !== undefined && graveyardExile !== null) {
                // CR 118.12 + CR 118.3 — exiling N picked cards is paid in full
                // or not at all, a `mayPay` GRAVEYARD leg's own contract: the
                // leg cannot be accepted short of N cards, so "If you do" reads
                // the payment, which no bind on the move could say of a count
                // above one.
                const gated = lowerThen(sentence, sentence.then, walk, site);
                if (!gated.ok) return gated;
                const paidBind = walk.nextBind("paid");
                return lowered([
                    {
                        op: "mayPay",
                        player: "controller",
                        cost: { graveyard: graveyardExile },
                        prompt: `${capitalise(sentence.clause.split(SELF_MARKER).join(site.selfName))}?`,
                        bind: paidBind,
                    },
                    {
                        op: "if",
                        predicate: { binding: paidBind },
                        then: gated.value,
                    },
                ]);
            }
            const inner = gatedSentence(sentence.effect, walk, site);
            if (!inner.ok) return inner;
            const sacrificed = sacrificeCost(inner.value);
            if (sentence.then !== undefined && sacrificed !== null) {
                // CR 118.12 + CR 118.3 — sacrificing N chosen permanents is
                // paid in full or not at all, a `mayPay` PERMANENT leg's own
                // contract: the leg cannot be accepted short of N, so "If you
                // do" reads the payment, which no bind on the sacrifice could
                // say of a count above one.
                const gated =
                    sentence.reflexive === undefined
                        ? gatedSentence(sentence.then, walk, site)
                        : lowerReflexive(
                              sentence.reflexive,
                              sentence.then,
                              sentence.reflexiveFollowers,
                              walk,
                              site
                          );
                if (!gated.ok) return gated;
                const paidBind = walk.nextBind("paid");
                return lowered([
                    {
                        op: "mayPay",
                        player: "controller",
                        cost: { permanent: sacrificed },
                        prompt: `${capitalise(sentence.clause.split(SELF_MARKER).join(site.selfName))}?`,
                        bind: paidBind,
                    },
                    {
                        op: "if",
                        predicate: { binding: paidBind },
                        then: gated.value,
                    },
                ]);
            }
            const bind = walk.nextBind("may");
            // CR 118.12 — "[A player] may [do something]. If [that player]
            // does, [effect]": the optional action is a COST paid as the
            // ability resolves, and the effect happens only if it was paid in
            // full (CR 118.3 — a cost the resources do not cover is not paid:
            // a source already gone cannot be sacrificed). Saying yes is not
            // paying, so the gate reads the EVIDENCE the action left — the
            // bind of the Op that moved or sacrificed something (the same gate
            // `sacrifice-source` keeps) — and an action that leaves none
            // (a mill) is refused rather than gated on the answer alone,
            // unless nothing can stop it once chosen (`isBegunOnceChosen`).
            let paid = inner.value;
            let then: EffectOp[] = [];
            if (
                sentence.then !== undefined &&
                (searchesAZone(inner.value) ||
                    isLoneDamage(inner.value) ||
                    isWholeHandDiscard(inner.value) ||
                    // CR 603.12 — "When you do" triggers on the event itself,
                    // which an answer does not say happened.
                    (sentence.reflexive === undefined &&
                        isBegunOnceChosen(inner.value, walk)))
            ) {
                // CR 118.12b — after an optional search, "If you do" checks
                // whether the player chose to search, not whether any card
                // was found or moved: the gate is the answer itself.
                // CR 118.12 — so after an optional damage ("you may have it
                // deal damage …"): dealing damage is always begun once
                // chosen, "regardless of what events actually occurred".
                // CR 118.12 + CR 701.9a — so after "you may discard your
                // hand": the whole hand is discarded once chosen, an empty
                // one included, so choosing IS paying.
                const gated =
                    sentence.reflexive === undefined
                        ? gatedSentence(sentence.then, walk, site)
                        : lowerReflexive(
                              sentence.reflexive,
                              sentence.then,
                              sentence.reflexiveFollowers,
                              walk,
                              site
                          );
                if (!gated.ok) return gated;
                if (
                    actsOnAnnouncedTarget(inner.value) &&
                    walk.targets.requirements().length !== 1
                )
                    return unlowerable(
                        '"If you do" reads an action on one target of several, which may be gone while the ability still resolves (CR 608.2b)'
                    );
                then = gated.value;
            } else if (
                sentence.then !== undefined &&
                removedCountersEvidence(inner.value, walk) !== null
            ) {
                // CR 118.12 + CR 122.1 — "you may remove a counter. If you
                // do, …": paid when a counter was actually removed.
                const removal = removedCountersEvidence(inner.value, walk)!;
                const gated =
                    sentence.reflexive === undefined
                        ? gatedSentence(sentence.then, walk, site)
                        : lowerReflexive(
                              sentence.reflexive,
                              sentence.then,
                              sentence.reflexiveFollowers,
                              walk,
                              site
                          );
                if (!gated.ok) return gated;
                paid = removal.ops;
                then = [
                    {
                        op: "if",
                        predicate: removal.predicate,
                        then: gated.value,
                    },
                ];
            } else if (sentence.then !== undefined) {
                const evidence = paidEvidence(inner.value, walk);
                const acted =
                    evidence === null ? pickActedOn(inner.value) : null;
                if (acted !== null) {
                    // CR 118.12 — "you may return a land you control to its
                    // owner's hand": paid when one was picked and acted on.
                    const gated = lowerThen(
                        sentence,
                        sentence.then,
                        walk,
                        site
                    );
                    if (!gated.ok) return gated;
                    const offered: EffectOp[] = [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: `${capitalise(sentence.clause.split(SELF_MARKER).join(site.selfName))}?`,
                            bind,
                        },
                        {
                            op: "if",
                            predicate: { binding: bind },
                            then: [
                                ...inner.value,
                                {
                                    op: "if",
                                    predicate: {
                                        picksNonEmpty: { ref: acted.bind },
                                    },
                                    then: gated.value,
                                },
                            ],
                        },
                    ];
                    return lowered(
                        acted.needs === undefined
                            ? offered
                            : [
                                  {
                                      op: "if",
                                      predicate: acted.needs,
                                      then: offered,
                                  },
                              ]
                    );
                }
                if (evidence === null)
                    return unlowerable(
                        '"If you do" reads an optional action that leaves no evidence it was paid (CR 118.12)'
                    );
                const gated =
                    sentence.reflexive === undefined
                        ? gatedSentence(sentence.then, walk, site)
                        : lowerReflexive(
                              sentence.reflexive,
                              sentence.then,
                              sentence.reflexiveFollowers,
                              walk,
                              site,
                              sacrificedObject(evidence.ops, evidence.bind)
                          );
                if (!gated.ok) return gated;
                paid = evidence.ops;
                then = [
                    {
                        op: "if",
                        predicate: {
                            boundMatchesFilter: { ref: evidence.bind },
                            filter: {},
                        },
                        then: gated.value,
                    },
                ];
            }
            return lowered([
                {
                    op: "mayPay",
                    // CR 603.2 — "you" on a triggered ability is its
                    // controller; no other site emits this shape today.
                    player: "controller",
                    prompt: `${capitalise(sentence.clause.split(SELF_MARKER).join(site.selfName))}?`,
                    bind,
                },
                {
                    op: "if",
                    predicate: { binding: bind },
                    then: [...paid, ...then],
                },
            ]);
        }
        case "optional-hand-cost-then": {
            // CR 608.2c + CR 701.13a — the hand exile / discard is a `mayPay` HAND cost
            // leg (ADR 0079), so declining it, or an empty hand, leaves the
            // REQUIRED bind false and the gated effect undone.
            const cards = sentence.cards ?? { count: 1, filter: {} };
            if (
                sentence.reflexiveThisWay !== undefined &&
                sentence.reflexive !== undefined
            ) {
                if (sentence.action !== "discard" || cards.count !== 1)
                    return unlowerable(
                        '"When you discard a card this way" follows no one discard of one card you picked'
                    );
                return lowerDiscardedThisWay(
                    discardPick(
                        cards.filter,
                        `${sentence.clause}?`,
                        walk.nextBind("discard")
                    ),
                    {
                        then: sentence.effect,
                        reflexive: sentence.reflexive,
                        followers: sentence.reflexiveFollowers,
                        thisWay: sentence.reflexiveThisWay,
                    },
                    walk,
                    site
                );
            }
            const inner =
                sentence.reflexive === undefined
                    ? gatedSentence(sentence.effect, walk, site)
                    : lowerReflexive(
                          sentence.reflexive,
                          sentence.effect,
                          sentence.reflexiveFollowers,
                          walk,
                          site,
                          { keepsAntecedent: true }
                      );
            if (!inner.ok) return inner;
            const bind = walk.nextBind("paid");
            return lowered([
                {
                    op: "mayPay",
                    player: "controller",
                    cost: {
                        hand: {
                            action: sentence.action,
                            requirements: [
                                { filter: cards.filter, count: cards.count },
                            ],
                        },
                    },
                    prompt: `${sentence.clause}?`,
                    bind,
                },
                {
                    op: "if",
                    predicate: { binding: bind },
                    then: inner.value,
                },
            ]);
        }
        case "draw-then-ranged-topdeck": {
            // CR 121.1 + CR 119.4 + CR 401.4 — draw N, then one ranged 0..M
            // pick among the cards drawn this turn, each card NOT put back on
            // top costing `costPerKept` life. The two printed per-card options
            // ("pay L life" / "put on top") collapse into that one pick: the
            // reachable outcomes are identical (`rangedTopdeck`).
            return lowered([
                {
                    op: "draw",
                    player: "controller",
                    count: sentence.count,
                },
                {
                    op: "rangedTopdeck",
                    player: "controller",
                    pool: "drawn-this-turn",
                    max: sentence.max,
                    costPerKept: sentence.costPerKept,
                },
            ]);
        }
        case "reveal-hand-pick": {
            // CR 701.20a — the hand is revealed to every player first; CR
            // 701.9b — the CONTROLLER picks from it (`zoneOwnerId` names whose
            // hand); the picked card is discarded (CR 701.9a) or exiled (CR
            // 701.13a). The Duress / Thoughtseize template.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const bind = walk.nextBind("picked");
            const { filter, phrase } = sentence;
            const ifYouDo =
                sentence.route === "discard-then-draw" ||
                sentence.route === "exile-then-draw";
            const optional = ifYouDo || sentence.optional === true;
            const discard: EffectOp = {
                op: "discard",
                player: player.value,
                cards: { ref: bind },
            };
            const exile: EffectOp = {
                op: "moveZone",
                cards: { ref: bind },
                player: player.value,
                from: "hand",
                to: "exile",
            };
            // CR 601.2f + CR 305.1 — "its owner may play it" for as long as
            // it stays exiled: the grantee is the hand's owner, and the tax
            // rides on the exiled card, outliving this ability's source.
            const ownerPlay: EffectOp[] =
                sentence.ownerMayPlay === undefined
                    ? []
                    : [
                          {
                              op: "grantCastFromExile",
                              card: { ref: bind },
                              player: player.value,
                              window: "while-exiled",
                              includesLand: true,
                              costIncrease: {
                                  X: sentence.ownerMayPlay.costIncrease,
                              },
                          },
                      ];
            const routed: EffectOp[] =
                sentence.route === "discard"
                    ? [discard]
                    : sentence.route === "exile"
                      ? [exile, ...ownerPlay]
                      : // CR 608.2c — "If you do": no card chosen, no
                        // discard or exile and no draw.
                        [
                            {
                                op: "if",
                                predicate: { picksNonEmpty: { ref: bind } },
                                then: [
                                    sentence.route === "exile-then-draw"
                                        ? exile
                                        : discard,
                                    {
                                        op: "draw",
                                        player: player.value,
                                        count: 1,
                                    },
                                ],
                            },
                        ];
            const verb =
                sentence.route === "exile" && optional ? "exile" : "choose";
            return lowered([
                // CR 400.2 — a looked-at hand is shown to the controller alone.
                sentence.look === true
                    ? { op: "lookHand", player: player.value }
                    : { op: "reveal", player: player.value, zone: "hand" },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zoneOwnerId: player.value,
                    zone: "hand",
                    ...(Object.keys(filter).length === 0 ? {} : { filter }),
                    count: optional ? { min: 0, max: 1 } : 1,
                    prompt: `${optional ? `You may ${verb}` : "Choose"} ${phrase} from that player's hand.`,
                    bind,
                },
                ...routed,
            ]);
        }
        case "loot": {
            // CR 121.1 then CR 701.9a — draw, then discard cards of the
            // controller's choice: the draw / choose-hand-card / discard
            // sequence every hand-written looter writes.
            const draw = lowerAmount(sentence.draw, site);
            if (!draw.ok) return draw;
            const discard = lowerAmount(sentence.discard, site);
            if (!discard.ok) return discard;
            if (typeof discard.value !== "number")
                return unlowerable("a loot discards a printed number of cards");
            const bind = walk.nextBind("discard");
            return lowered([
                { op: "draw", player: "controller", count: draw.value },
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: discard.value,
                    prompt:
                        discard.value === 1
                            ? "Discard a card."
                            : `Discard ${countWord(discard.value)} cards.`,
                    bind,
                },
                { op: "discard", player: "controller", cards: { ref: bind } },
            ]);
        }
        case "shuffle-hand-redraw": {
            // CR 701.24a + CR 121.1 — the whole hand goes into the library,
            // the library is shuffled, and as many cards are drawn as the hand
            // held. `bindCount` captures that size as the hand moves: the
            // `draw` after it cannot recount a hand the move has emptied.
            const bind = walk.nextBind("handSize");
            return lowered([
                {
                    op: "moveZone",
                    player: "controller",
                    from: "hand",
                    to: "library",
                    bindCount: bind,
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                { op: "draw", player: "controller", count: { ref: bind } },
            ]);
        }
        case "shuffle-own-graveyard-into-library": {
            // CR 701.24a + CR 404.1 — the whole graveyard moves to the
            // library, then the library is shuffled (Feldon's Cane's shape).
            // CR 109.5 — "your" is the source's owner when the ability
            // functions from a graveyard.
            const player = site.antecedents?.graveyardOwner ?? "controller";
            return lowered([
                {
                    op: "moveZone",
                    player,
                    from: "graveyard",
                    to: "library",
                },
                { op: "libraryLook", action: "shuffle", player },
            ]);
        }
        case "search-target-library": {
            // CR 701.23a (search) + CR 701.24a (shuffle) — the CONTROLLER
            // looks through the TARGET player's library (`zoneOwnerId`), the
            // found cards leave it for exile (CR 406.1) or that player's
            // graveyard (CR 404.1), and the owner shuffles when the line says
            // so. A plain count is MANDATORY (CR 701.23b: plain "cards" states
            // no quality, so the search must find them); "up to N" is the
            // optional range. The interpreter clamps either to what the
            // library holds (CR 609.3).
            const owner = playerRef(sentence.player, slots, site);
            if (!owner.ok) return owner;
            const bind = walk.nextBind("found");
            const noun =
                (sentence.count === 1
                    ? "a card"
                    : `${countWord(sentence.count)} cards`) +
                (sentence.flashback ? " with flashback" : "");
            return lowered([
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    zoneOwnerId: owner.value,
                    // CR 702.34a — "with flashback" narrows what the search
                    // may find to cards carrying a flashback cost.
                    ...(sentence.flashback
                        ? { filter: { hasFlashback: true as const } }
                        : {}),
                    count: sentence.upTo
                        ? { min: 0, max: sentence.count }
                        : sentence.count,
                    prompt: `Search that player's library for ${sentence.upTo ? "up to " : ""}${noun}.`,
                    bind,
                },
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: owner.value,
                    from: "library",
                    to: sentence.route,
                },
                ...(sentence.shuffle
                    ? [
                          {
                              op: "libraryLook" as const,
                              action: "shuffle" as const,
                              player: owner.value,
                          },
                      ]
                    : []),
            ]);
        }
        case "mill": {
            // CR 701.17a — the top cards of the player's library go to their
            // graveyard. No `bind` unless a pick reads the milled cards back
            // ("a land card was milled this way" is a later sentence the
            // grammar refuses).
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const count = lowerLifeAmount(sentence.count, walk, site);
            if (!count.ok) return count;
            if (sentence.battlefieldPick !== undefined)
                return lowerMillPutOntoBattlefield(
                    player.value,
                    count.value,
                    sentence.battlefieldPick,
                    walk
                );
            if (sentence.pick === undefined) {
                const milled: EffectOp = {
                    op: "mill",
                    player: player.value,
                    count: count.value,
                };
                if (
                    sentence.then === undefined ||
                    sentence.reflexive === undefined
                )
                    return lowered([milled]);
                // CR 603.12 — "When you do": the reflexive ability follows
                // the mill, announcing its own targets (CR 603.3d).
                const reflexive = lowerReflexive(
                    sentence.reflexive,
                    sentence.then,
                    sentence.reflexiveFollowers,
                    walk,
                    site
                );
                if (!reflexive.ok) return reflexive;
                return lowered([milled, ...reflexive.value]);
            }
            return lowerMillPick(
                player.value,
                count.value,
                sentence.pick,
                walk
            );
        }
        case "optional-shuffle-that-player-library": {
            // CR 701.24a + CR 608.2c — "that player" is the player whose
            // library the sentence before looked at; with no such sentence
            // (or a gate that forgot it) it names no one we can.
            const looked = walk.libraryLookedAt;
            if (looked === null)
                return unlowerable(
                    '"that player" names no library announced before it'
                );
            const bind = walk.nextBind("may");
            return lowered([
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Have that player shuffle?",
                    bind,
                },
                {
                    op: "if",
                    predicate: { binding: bind },
                    then: [
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: looked,
                        },
                    ],
                },
            ]);
        }
        case "shuffle-graveyard-into-library": {
            // CR 601.2c + CR 404.1 + CR 701.24a — the cards are TARGETS,
            // announced with the player: a second group of up to N cards whose
            // zone owner is the player the first group named
            // (`zoneOwnerOfPriorPlayerTarget`). The directive reads the FIRST
            // player among the earlier picks, so a body that already
            // announced a target (a player, or "any target" that may be one)
            // is refused rather than bound to the wrong player.
            const announcedEarlier = slots.requirements().length > 0;
            if (announcedEarlier)
                return unlowerable(
                    '"their graveyard" may name an earlier announced player (CR 601.2c)'
                );
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            // The width is a fact about the cast: the group takes no
            // positional slot and the move reads the announced graveyard set.
            const cards = slots.allocate(
                {
                    type: "card",
                    count: { min: 0, max: sentence.max },
                    zone: "graveyard",
                    controller: "any",
                    zoneOwnerOfPriorPlayerTarget: true,
                },
                false,
                "narrowed"
            );
            if (!cards.ok) return cards;
            // CR 608.2b — a card that left the graveyard is an illegal target
            // and the sweep skips it; CR 400.3 — each card goes to its
            // owner's library, which is that player's.
            return lowered([
                {
                    op: "forEach",
                    select: { set: "targets", zone: "graveyard" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "graveyard",
                            to: "library",
                        },
                    ],
                },
                { op: "libraryLook", action: "shuffle", player: player.value },
            ]);
        }
        case "tap-chosen-per-counter": {
            // CR 701.26a — the named player picks among their own untapped
            // permanents as many as the source has counters (the count is
            // read as the choice is raised), then each is tapped. Routed
            // through `forEach { set: "bound" }` like `untap-chosen-permanents`.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const bind = walk.nextBind("tapped");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: player.value,
                    zone: "battlefield",
                    filter: sentence.filter,
                    count: {
                        counters: {
                            of: { ref: "$source" },
                            type: sentence.counterType,
                        },
                    },
                    prompt: `Tap ${sentence.phrase} you control.`,
                    bind,
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: bind },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { ref: "$each" },
                        },
                    ],
                },
            ]);
        }
        case "untap-chosen-permanents": {
            // CR 701.26b + CR 109.2 — the controller picks up to N permanents
            // from every battlefield (nothing is announced), each is untapped.
            // The pick is routed through `forEach { set: "bound" }` because a
            // `choice` Op's `bind` holds raw picks while `tapUntap.target`
            // wants a selector (the Frantic Search shape).
            const bind = walk.nextBind("untapped");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    allControllers: true,
                    filter: sentence.filter,
                    count: { min: 0, max: sentence.max },
                    prompt: `${capitalise(sentence.phrase)}.`,
                    bind,
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: bind },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "untap",
                            target: { ref: "$each" },
                        },
                    ],
                },
            ]);
        }
        case "exile-same-name-library-copies":
            return unlowerable(
                '"For each card exiled this way, search … same name" follows no graveyard exile'
            );
        case "exile-graveyard-and-library-copies": {
            // CR 205.4a + CR 701.23h + CR 701.23b — the graveyard sweep binds
            // the cards it exiled; the library is then searched ONCE for every
            // exiled name, the searcher free to find none of them; one shuffle.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const exiled = walk.nextBind("exiled");
            const found = walk.nextBind("found");
            return lowered([
                {
                    op: "moveZone",
                    player: player.value,
                    fromZones: ["graveyard"],
                    filter: structuredClone(NOT_A_BASIC_LAND),
                    to: "exile",
                    bindAll: exiled,
                },
                {
                    op: "if",
                    predicate: { picksNonEmpty: { ref: exiled } },
                    then: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            zoneOwnerId: structuredClone(player.value),
                            filter: { name: { ref: exiled } },
                            count: { min: 0, max: 999 },
                            prompt: "Search that player's library for cards with the same name as a card exiled this way.",
                            bind: found,
                        },
                        {
                            op: "moveZone",
                            cards: { ref: found },
                            player: structuredClone(player.value),
                            from: "library",
                            to: "exile",
                        },
                    ],
                },
                ...(sentence.shuffle
                    ? [
                          {
                              op: "libraryLook" as const,
                              action: "shuffle" as const,
                              player: player.value,
                          },
                      ]
                    : []),
            ]);
        }
        case "exile-graveyard": {
            // CR 404.1 + CR 701.13a — the whole-zone `moveZone` shape: every
            // card in the announced player's graveyard goes to exile.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            if (sentence.exceptBasicLands)
                return lowered([
                    {
                        op: "moveZone",
                        player: player.value,
                        fromZones: ["graveyard"],
                        filter: structuredClone(NOT_A_BASIC_LAND),
                        to: "exile",
                    },
                ]);
            return lowered([
                {
                    op: "moveZone",
                    player: player.value,
                    from: "graveyard",
                    to: "exile",
                },
            ]);
        }
        case "put-back": {
            // CR 401.4 — the player chooses the cards (and their order) from
            // their own hand. "you" is the controller's own `putBack`.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            return lowered([
                {
                    op: "putBack",
                    player: player.value,
                    count: sentence.count,
                    prompt: putBackPrompt(sentence.count),
                },
            ]);
        }
        case "draw-put-back": {
            // CR 121.1 then CR 401.4 — the draw, then the controller puts
            // cards from their (now larger) hand back on top.
            const draw = lowerAmount(sentence.draw, site);
            if (!draw.ok) return draw;
            return lowered([
                { op: "draw", player: "controller", count: draw.value },
                {
                    op: "putBack",
                    player: "controller",
                    count: sentence.count,
                    prompt: putBackPrompt(sentence.count),
                },
            ]);
        }
        case "shuffle-self-into-library": {
            // CR 608.2n + CR 701.24a — the resolving spell, never an ability.
            if (site.resolvingSpell !== true)
                return unlowerable(
                    "only a spell's own text has a card to shuffle into the library"
                );
            return lowered([{ op: "shuffleSelfIntoLibrary" }]);
        }
        // CR 601.3 + CR 305.1 — "you" is the ability's controller; omitting
        // `actions` is the Op's own "play lands AND cast spells" default.
        case "exile-until-leaves": {
            // CR 610.3 — the exile arms the `$source`-keyed bundle (ADR 0028)
            // whose return the card pass adds as the source's own departure
            // trigger (`linkExile.ts`). A spell has no permanent to leave.
            if (site.resolvingSpell === true)
                return unlowerable(
                    '"until this leaves the battlefield" needs a permanent source (CR 610.3)'
                );
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            const exile: EffectOp = {
                op: "exileWithAttachments",
                target: target.value,
            };
            // CR 608.2h — a later "that creature had power …" reads this
            // object as it last existed (`actedOn`, bound lazily).
            recordActedOn(walk, sentence.subject, exile);
            return lowered([exile]);
        }
        case "return-exiled": {
            // CR 607.2a — the linked exile's card comes back under
            // its owner's control; only a head that names it can say "the".
            if (site.antecedents?.exiledCard !== true)
                return unlowerable(
                    '"the exiled card" names no exile linked to this ability (CR 607.2a)'
                );
            // CR 400.7 — a card goes to its OWNER's hand; the selector spans
            // every player's exile, and the card pass links the exile half.
            if (sentence.to === "hand")
                return lowered([
                    {
                        op: "moveZone",
                        target: { exiledWithSource: true },
                        to: "hand",
                    },
                ]);
            return lowered([{ op: "returnExiledForSource" }]);
        }
        case "return-all-exiled-with": {
            // CR 607.2a — "exiled with it" names this object's linked exile;
            // "it" is the source only behind its own leaves head.
            if (site.antecedents?.exiledCard !== true)
                return unlowerable(
                    '"cards exiled with it" names no exile linked to this ability (CR 607.2a)'
                );
            // CR 110.2a — each owner puts their own cards onto the
            // battlefield, so each enters under its owner's control; one
            // instruction, so the pile enters as one event.
            return lowered([
                {
                    op: "forEach",
                    select: { set: "exiledWithSource" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "exile",
                            to: "battlefield",
                        },
                    ],
                },
            ]);
        }
        case "graveyard-play":
            return lowered([
                sentence.forage === undefined
                    ? { op: "grantGraveyardPlay", player: "controller" }
                    : {
                          op: "grantGraveyardPlay",
                          player: "controller",
                          actions: ["cast"],
                          cardTypes: ["Creature"],
                          additionalCost: "forage",
                          ...(sentence.forage.finality
                              ? { entersWithCounter: "finality" as const }
                              : {}),
                      },
            ]);
        // CR 614.1a — the controller's graveyard, this turn only.
        case "graveyard-redirect":
            return lowered([
                { op: "armGraveyardRedirect", player: "controller" },
            ]);
        case "exile-if-dies": {
            // CR 614.1a + CR 608.2h — the replacement lands on "that
            // creature", the ONE creature target announced before it.
            const only = soleAnnouncedCreature(walk);
            if (only === null)
                return unlowerable(
                    '"that creature" names no single creature target announced before it (CR 608.2h)'
                );
            return lowered([
                { op: "exileOnDeath", target: { target: only.slot } },
            ]);
        }
        case "prevent-regeneration-damaged": {
            // CR 701.19c + CR 608.2c — "a creature dealt damage this way" is
            // the ONE target announced before it; the Op no-ops on a player,
            // which is what "a creature" means for an "any target" spell.
            const announced = slots.requirements();
            const only = announced.length === 1 ? announced[0]! : null;
            if (
                only === null ||
                (only.type !== "Creature" && only.type !== "any") ||
                only.count !== 1 ||
                only.zone !== undefined ||
                only.announcedOnlyIfKicked === true ||
                !walk.damagedTarget ||
                walk.gatedRemoval
            )
                return unlowerable(
                    '"a creature dealt damage this way" names no single target announced before it (CR 608.2c)'
                );
            return lowered([
                { op: "preventRegeneration", target: { target: 0 } },
            ]);
        }
        case "exile-self": {
            // CR 608.2n — the resolving spell, never an ability: on a
            // permanent the same words exile the permanent itself.
            if (site.resolvingSpell !== true)
                return unlowerable(
                    "only a spell's own text has a card to exile instead of its graveyard"
                );
            return lowered([{ op: "exileSelf" }]);
        }
        case "explore": {
            // CR 701.44a — one permanent explores once.
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "explore", target: target.value }]);
        }
        case "name-card":
            // CR 201.4 — the controller names the card; the binding is the one
            // the later "that name" sentence reads back as a name filter.
            return lowered([
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: sentence.prompt,
                    bind: NAMED_CARD_BINDING,
                    ...(sentence.restriction === undefined
                        ? {}
                        : { nameRestriction: sentence.restriction }),
                },
            ]);
        case "reveal-random-hand-card": {
            // CR 701.20a — one random card of the player's hand, revealed
            // where it stays; the picks binding is what "that card" reads.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            walk.revealedAtRandom = player.value;
            return lowered([
                {
                    op: "reveal",
                    player: player.value,
                    zone: "hand",
                    random: true,
                    bind: REVEALED_CARD_BINDING,
                },
            ]);
        }
        case "named-card-reveal-gate": {
            // CR 201.2a — the revealed card is still in the hand when asked.
            const inner = gatedSentence(sentence.effect, walk, site);
            if (!inner.ok) return inner;
            return lowered([
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: REVEALED_CARD_BINDING },
                        player: "controller",
                        zone: "hand",
                        filter: { name: { ref: NAMED_CARD_BINDING } },
                    },
                    then: inner.value,
                },
            ]);
        }
        case "discard-named-from-hand": {
            // CR 701.20a — the hand is revealed first, so the discard reads
            // cards every player has seen; CR 701.9a — ALL cards with the name.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            return lowered([
                { op: "reveal", player: player.value, zone: "hand" },
                {
                    op: "discard",
                    player: player.value,
                    filter: { name: { ref: NAMED_CARD_BINDING } },
                },
            ]);
        }
        case "dig-named-to-hand": {
            // CR 701.20a — "your library": the controller's.
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            if (typeof count.value !== "number")
                return unlowerable("a named reveal of a variable count");
            return lowered([
                {
                    op: "digMatchingToHand",
                    player: "controller",
                    look: count.value,
                    filter: { name: { ref: NAMED_CARD_BINDING } },
                    destination: "exile",
                },
            ]);
        }
        case "delayed-draw-next-upkeep": {
            // CR 603.7a — the controller of the resolving ability controls the
            // delayed trigger; its body is the draw alone, so the shown text
            // is rebuilt from the one printed count.
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            if (count.value !== 1)
                return unlowerable(
                    "only a one-card delayed draw has a printed body"
                );
            return lowered([
                {
                    op: "delayedTrigger",
                    timing: "next-upkeep",
                    oracleText:
                        "At the beginning of the next turn's upkeep, draw a card.",
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ]);
        }
        case "delayed-removal": {
            // CR 603.7a — the delayed trigger is created now; its body acts on
            // the object an earlier sentence put onto the battlefield
            // (CR 608.2h "it"), carried across by `capture` (resolved to that
            // object's id now, re-bound when the trigger fires; gone by then,
            // the body skips, CR 608.2b). To sacrifice it is its controller's
            // act (CR 701.21a), so the body names no player.
            //
            // CR 608.2c + CR 400.7 — the object is either one put there
            // without a target (`introduced`) or the ONE announced creature
            // card an earlier sentence returned there (Goryo's Vengeance): the
            // slot still points at the card that left, so the move is given
            // the `bind` naming the permanent it became.
            const introduced = walk.introduced ?? soleMovedCreature(walk);
            // CR 701.21a — "Its controller sacrifices it": whoever controls
            // the object as the trigger resolves sacrifices it, so "it" may
            // also be the ONE announced target an earlier sentence read
            // (Celestial Sword), captured as announced.
            if (introduced === null && sentence.subject === "its controller") {
                const announced = slots.requirements();
                if (
                    announced.length !== 1 ||
                    walk.actedOn !== null ||
                    walk.gatedRemoval ||
                    walk.handledAnother ||
                    headNamesAnObject(site)
                )
                    return unlowerable(
                        '"it" names no single object announced before it (CR 608.2h)'
                    );
                return lowered([
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText:
                            "Its controller sacrifices it at the beginning of the next end step.",
                        capture: { $captured: { target: 0 } },
                        effects: [
                            { op: "sacrifice", target: { ref: "$captured" } },
                        ],
                    },
                ]);
            }
            if (introduced === null)
                return unlowerable(
                    '"it" names no object an earlier sentence put onto the battlefield (CR 608.2h)'
                );
            if (slots.requirements().length > introduced.slots)
                return unlowerable(
                    '"it" follows an announced target, which is the nearer antecedent (CR 608.2h)'
                );
            // CR 608.2h — "that creature" names a creature, never a token or
            // card of another type an earlier sentence put there.
            if (sentence.printed === "that creature" && !introduced.creature)
                return unlowerable(
                    '"that creature" names no creature an earlier sentence put onto the battlefield (CR 608.2h)'
                );
            // CR 111.1 + CR 608.2h — "that token" names a token an earlier
            // sentence created, never a card it returned.
            if (sentence.printed === "that token" && introduced.token !== true)
                return unlowerable(
                    '"that token" names no token an earlier sentence created (CR 608.2h)'
                );
            // The site's own object (a head whose subject is the source, a
            // per-creature combat head) is a second candidate: refused.
            if (headNamesAnObject(site))
                return unlowerable(
                    '"it" may name the site\'s own object or the one an earlier sentence put onto the battlefield (CR 608.2h)'
                );
            const bind = introduced.op.bind ?? walk.nextBind("that");
            introduced.op.bind = bind;
            const verb = sentence.verb === "exile" ? "Exile" : "Sacrifice";
            const referent = sentence.printed ?? "it";
            const shown =
                sentence.subject === "its controller"
                    ? "Its controller sacrifices it"
                    : `${verb} ${referent}`;
            return lowered([
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText: `${shown} at the beginning of the next end step.`,
                    capture: { $captured: { ref: bind } },
                    effects: [
                        { op: sentence.verb, target: { ref: "$captured" } },
                    ],
                },
            ]);
        }
        case "delayed-return": {
            // CR 603.7 — "your next end step" is the next end step only where
            // the site fires on its controller's turn before it.
            if (sentence.yours === true && site.ownTurnBeforeEndStep !== true)
                return unlowerable(
                    '"your next end step" may be a later turn\'s behind this head (CR 603.7)'
                );
            // CR 603.7a + CR 400.7j — "Return it to its owner's hand …" after
            // a sentence put ONE card onto the battlefield names the permanent
            // it became: the move is given the `bind` the body captures.
            const introducedByEarlier =
                sentence.referent === "it" &&
                sentence.destination === "hand" &&
                sentence.timing === "next-end-step"
                    ? (walk.introduced ?? soleMovedObject(walk))
                    : null;
            if (introducedByEarlier !== null) {
                if (
                    slots.requirements().length > introducedByEarlier.slots ||
                    headNamesAnObject(site)
                )
                    return unlowerable(
                        '"it" may name an announced target or the site\'s own object (CR 608.2h)'
                    );
                const bind =
                    introducedByEarlier.op.bind ?? walk.nextBind("that");
                introducedByEarlier.op.bind = bind;
                const when = sentence.yours === true ? "your" : "the";
                // CR 400.3 — "your hand" is the owner's hand the move reaches.
                const hand =
                    sentence.printedYourHand === true
                        ? "your hand"
                        : "its owner's hand";
                return lowered([
                    {
                        op: "delayedTrigger",
                        timing: sentence.timing,
                        oracleText: `Return it to ${hand} at the beginning of ${when} next end step.`,
                        capture: { $c: { ref: bind } },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$c" },
                                to: "hand",
                            },
                        ],
                    },
                ]);
            }
            if (sentence.yours === true)
                return unlowerable(
                    '"your next end step" is read after a returned card only'
                );
            if (sentence.printedYourHand === true)
                return unlowerable(
                    '"your hand" is read after a card an earlier sentence put onto the battlefield only (CR 400.3)'
                );
            // CR 603.7a — the delayed trigger is created now; its body moves
            // the one object the sentence names, carried across by `capture`
            // (gone or moved by then, the body skips, CR 608.2b).
            let capture: EffectCaptureSource;
            if (sentence.referent !== "it") {
                capture = { ref: "$source" };
            } else {
                // CR 608.2h — "it" / "that card" is the ONE announced object.
                const announced = slots.requirements();
                const actedOn = walk.actedOn;
                // Returned TO THE BATTLEFIELD, the referent is a card the
                // exile below made of the target ("that card", or "it"),
                // never a permanent a head named — that one is already on
                // the battlefield, so a head's object is no candidate there.
                const namesExiledCard = sentence.destination === "battlefield";
                if (
                    announced.length !== 1 ||
                    walk.gatedRemoval ||
                    (headNamesAnObject(site) && !namesExiledCard)
                )
                    return unlowerable(
                        '"it" names no single object announced before it (CR 608.2h)'
                    );
                if (sentence.destination === "battlefield") {
                    // A card returned from exile: the exile sentence's object.
                    if (
                        actedOn === null ||
                        actedOn.op.op !== "exile" ||
                        !isAllocationOf(announced[0]!, actedOn.requirement)
                    )
                        return unlowerable(
                            '"it" returned to the battlefield names no object exiled by the sentence before it (CR 608.2h)'
                        );
                    const bind = actedOn.op.bind ?? walk.nextBind("that");
                    actedOn.op.bind = bind;
                    capture = { ref: bind };
                } else {
                    if (actedOn !== null)
                        return unlowerable(
                            '"it" may name the object an earlier sentence moved or the announced target (CR 608.2h)'
                        );
                    capture = { target: 0 };
                }
            }
            const when =
                sentence.timing === "next-end-step" ? "end" : "cleanup";
            const where =
                sentence.destination === "hand"
                    ? "its owner's hand"
                    : "the battlefield under its owner's control";
            const what =
                sentence.referent !== "it"
                    ? sentence.referent
                    : sentence.destination === "battlefield"
                      ? "that card"
                      : "it";
            const rider =
                sentence.entryCounter !== undefined
                    ? ` with ${/^[aeiou]/.test(sentence.entryCounter) ? "an" : "a"} ${sentence.entryCounter} counter on it`
                    : "";
            // The capture name follows the hand-written delayed-return
            // convention: `$self` for the source, `$c` for a bound object.
            const name =
                "ref" in capture && capture.ref === "$source" ? "$self" : "$c";
            return lowered([
                {
                    op: "delayedTrigger",
                    timing: sentence.timing,
                    oracleText: `Return ${what} to ${where}${rider} at the beginning of the next ${when} step.`,
                    capture: { [name]: capture },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: name },
                            ...(sentence.destination === "battlefield"
                                ? { from: "exile" as const }
                                : {}),
                            to: sentence.destination,
                            // CR 122.6 — entered with, not put on afterwards.
                            ...(sentence.entryCounter !== undefined
                                ? {
                                      entersWithCounters: {
                                          [sentence.entryCounter]: 1,
                                      },
                                  }
                                : {}),
                        },
                    ],
                },
            ]);
        }
        case "look-hand":
        case "look-random-hand": {
            // CR 400.2 — a private look: `looker` is omitted, so it defaults
            // to the resolving controller (CR 113.7).
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            return lowered([
                {
                    op:
                        sentence.kind === "look-hand"
                            ? "lookHand"
                            : "lookRandomHand",
                    player: player.value,
                },
            ]);
        }
        case "discard-at-random": {
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            return lowered([
                {
                    op: "discardAtRandom",
                    player: player.value,
                    count: count.value,
                },
            ]);
        }
        case "discard": {
            // CR 701.9b — the affected player CHOOSES. The interpreter clamps
            // the pick to the hand. The choice / discard pair is the one every
            // hand-written "target player discards N cards" writes (Mind
            // Rot), the choice raised for the player who discards.
            //
            // "you" (the imperative "Discard a card") is the controller's own
            // choice: the loot's `choose-hand-card` / discard pair, a
            // different Pending Choice kind the Bot values differently.
            if (sentence.player.kind === "you") {
                if (
                    sentence.count.kind !== "fixed" ||
                    sentence.count.value !== 1
                )
                    return unlowerable(
                        "the controller's own discard is read for one card"
                    );
                const bind = walk.nextBind("discard");
                return lowered([
                    {
                        op: "choice",
                        kind: "choose-hand-card",
                        player: "controller",
                        zone: "hand",
                        count: 1,
                        prompt: "Discard a card.",
                        bind,
                    },
                    {
                        op: "discard",
                        player: "controller",
                        cards: { ref: bind },
                    },
                ]);
            }
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            if (typeof count.value !== "number")
                return unlowerable("a discard names a printed number of cards");
            const bind = walk.nextBind("discard");
            return lowered([
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: player.value,
                    zone: "hand",
                    count: count.value,
                    prompt:
                        count.value === 1
                            ? "Discard a card."
                            : `Discard ${countWord(count.value)} cards.`,
                    bind,
                },
                { op: "discard", player: player.value, cards: { ref: bind } },
            ]);
        }
        // CR 122.1 + CR 701.21a — the source's tally, read as the sentence
        // resolves (after any counter an earlier sentence put on it), gates
        // its sacrifice.
        case "sacrifice-source-at-counters":
            return lowered([
                {
                    op: "if",
                    predicate: {
                        left: {
                            counters: {
                                of: { ref: "$source" },
                                type: sentence.counter,
                            },
                        },
                        op: "ge",
                        right: sentence.atLeast,
                    },
                    then: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ]);
        case "conjunction": {
            // CR 608.2c — the halves in the order printed, each through the
            // shared walk so a target announced in one is allocated once.
            const ops: EffectOp[] = [];
            // A pair whose "it" names the first half's target reads the later
            // halves through the same site fact the evidence gate sets.
            for (const [index, effect] of sentence.effects.entries()) {
                const half = lowerSentence(
                    effect,
                    walk,
                    index > 0 && sentence.pronounNamesAnnouncedTarget === true
                        ? { ...site, pronounNamesAnnouncedTarget: true }
                        : site
                );
                if (!half.ok) return half;
                ops.push(...half.value);
            }
            return lowered(ops);
        }
        case "look-distribute":
            return lowerLookDistribute(sentence, walk, site);
        case "reveal-top-to-hand": {
            // CR 701.20a — the one card revealed always goes to hand; the
            // match-all `filter` leaves nothing for `destination`, so its
            // value is inert (`destination` is required by the Op's shape).
            const dig: EffectOp = {
                op: "digMatchingToHand",
                player: "controller",
                look: 1,
                filter: {},
                destination: "graveyard",
            };
            if (sentence.life === undefined) return lowered([dig]);
            // CR 119.3 — "equal to its mana value" reads the card just put
            // into hand, snapshotted under the Op's own `bind`.
            return lowered([
                { ...dig, bind: "$revealed" },
                {
                    op: sentence.life === "lose" ? "loseLife" : "gainLife",
                    player: "controller",
                    amount: { manaValue: { of: { ref: "$revealed" } } },
                },
            ]);
        }
        case "reveal-until": {
            // CR 701.20a — "your library": the controller's.
            const walkOp = {
                op: "revealUntilMatch",
                player: "controller",
                filter: sentence.filter,
                match: sentence.match,
                rest: sentence.rest,
            } as const;
            if (
                sentence.offerMatchFree !== true &&
                sentence.offerMatchForDiscard === undefined
            )
                return lowered([walkOp]);
            // CR 406.3 — both routes exile, public anyway; the Op's `bind`
            // names the card that ended the walk. CR 608.2g + CR 118.9 — that
            // card is offered during this resolution, its cost waived or replaced
            // by a discard. A library with no match binds nothing, so nothing is offered.
            const hit = walk.nextBind("hit");
            return lowered([
                { ...walkOp, bind: hit },
                {
                    op: "castDuringResolution",
                    player: "controller",
                    card: { ref: hit },
                    source: "exile",
                    ...(sentence.offerMatchForDiscard !== undefined
                        ? { alternativeDiscard: sentence.offerMatchForDiscard }
                        : { free: true as const }),
                },
            ]);
        }
        case "first-player-may-reveal-until": {
            // CR 603.3d — the trigger announces an opposing player who
            // controls more creatures than the head's player; the strict
            // comparison already excludes the baseline seat. The player is
            // only announced: the dig below belongs to the head's player.
            // The baseline `than: "active"` is the upkeep player's seat, so
            // only a head naming the active player may be read.
            const first = site.antecedents?.player;
            if (
                typeof first !== "object" ||
                !("ref" in first) ||
                first.ref !== "$event.activePlayerId"
            )
                return unlowerable(
                    '"the first player" is not the player whose phase it is'
                );
            const announced = slots.allocate({
                type: "player",
                count: 1,
                playerControlsMoreThan: { type: "Creature", than: "active" },
            });
            if (!announced.ok) return announced;
            // CR 701.20a — "may reveal": the cost-free `mayPay` pair binds
            // whether the head's player took the option.
            return lowered([
                {
                    op: "mayPay",
                    player: first,
                    prompt: "Reveal cards from the top of your library until you reveal a creature card?",
                    bind: "$revealed",
                },
                {
                    op: "if",
                    predicate: { binding: "$revealed" },
                    then: [
                        {
                            op: "revealUntilMatch",
                            player: first,
                            filter: sentence.filter,
                            match: sentence.match,
                            rest: sentence.rest,
                        },
                    ],
                },
            ]);
        }
        case "search-reveal-pile-pick": {
            // CR 701.23d — a search for a bare quantity must find that many
            // (or as many as the library holds: the exact `count` clamps).
            // CR 701.20a — the reveal makes the pile public, which is what
            // lets the chooser pick from a hidden zone (`choose-library-card`
            // is refused without it). The pick goes to hand; moving the whole
            // pile to the graveyard after it moves only "the rest", since the
            // pick has already left the library. CR 701.24a — then shuffle.
            // CR 701.23a / 701.23b (issue #6475) — "up to N cards with
            // different names": the count is a ceiling (a hidden zone, the
            // searcher may find fewer) and the set is pairwise distinct.
            const chooser = playerRef(sentence.chooser, slots, site);
            if (!chooser.ok) return chooser;
            const found = walk.nextBind("found");
            const picked = walk.nextBind("picked");
            const pickedWord = sentence.picks === 1 ? "one" : "two";
            const restTo = sentence.pickTo === "hand" ? "graveyard" : "hand";
            return lowered([
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    count: sentence.upTo
                        ? { min: 0, max: sentence.count }
                        : sentence.count,
                    ...(sentence.distinctBy
                        ? { distinctBy: sentence.distinctBy }
                        : {}),
                    prompt: `Search your library for ${sentence.upTo ? "up to " : ""}${countWord(sentence.count)} cards${sentence.distinctBy ? " with different names" : ""}.`,
                    bind: found,
                },
                { op: "reveal", player: "controller", cards: { ref: found } },
                {
                    op: "choice",
                    kind: "choose-library-card",
                    player: chooser.value,
                    zoneOwnerId: "controller",
                    zone: "library",
                    candidates: [{ ref: found }],
                    count: sentence.picks,
                    prompt:
                        sentence.picks === 1
                            ? "Choose one of the revealed cards. Its owner puts that card into their hand and the rest into their graveyard."
                            : `Choose ${pickedWord} of the revealed cards. Its owner puts the chosen cards into their ${sentence.pickTo} and the rest into their ${restTo}.`,
                    bind: picked,
                },
                {
                    op: "moveZone",
                    cards: { ref: picked },
                    player: "controller",
                    from: "library",
                    to: sentence.pickTo,
                },
                {
                    op: "moveZone",
                    cards: { ref: found },
                    player: "controller",
                    from: "library",
                    to: restTo,
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ]);
        }
        case "divide-library-piles": {
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            // CR 700.3 — the opponent splits the revealed window, the
            // controller takes one pile to hand and the other goes to the
            // graveyard.
            return lowered([
                {
                    op: "divideIntoPiles",
                    objects: {
                        set: "library-top",
                        player: "controller",
                        count: count.value,
                    },
                    divider:
                        sentence.form === "separates"
                            ? "opponent"
                            : "controller",
                    chooser:
                        sentence.form === "separates"
                            ? "controller"
                            : "opponent",
                    dividePrompt: "Separate the revealed cards into two piles.",
                    pickPrompt:
                        sentence.form === "separates"
                            ? "Choose a pile: it goes to your hand, the other to your graveyard."
                            : "Choose a pile: it goes to the other player's hand, the rest to their graveyard.",
                    chosenBind: "$chosenPile",
                    otherBind: "$otherPile",
                    chosenEffect: [
                        {
                            op: "moveZone",
                            cards: { ref: "$chosenPile" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                    ],
                    otherEffect: [
                        {
                            op: "moveZone",
                            cards: { ref: "$otherPile" },
                            player: "controller",
                            from: "library",
                            to: "graveyard",
                        },
                    ],
                },
            ]);
        }
        case "look-reorder": {
            const count = lowerAmount(sentence.count, site);
            if (!count.ok) return count;
            if (sentence.looker === "that-player") {
                // CR 608.2c — "That player" is the player the sentence before
                // looked at; with no such sentence it names no one we can.
                const chooser = walk.libraryLookedAt;
                if (chooser === null)
                    return unlowerable(
                        '"that player" names no player announced before it'
                    );
                const player = playerRef(sentence.library, slots, site);
                if (!player.ok) return player;
                return lowered([
                    {
                        op: "scryReorder",
                        player: player.value,
                        chooser,
                        count: count.value,
                        destination: "none",
                    },
                ]);
            }
            const player = playerRef(sentence.library, slots, site);
            if (!player.ok) return player;
            if (player.value === "controller")
                return lowered([
                    {
                        op: "scryReorder",
                        player: player.value,
                        count: count.value,
                        destination: "none",
                    },
                ]);
            // The library is another player's but the looker is "you": the
            // card overrides CR 401.4's default (the owner arranges), so the
            // controller orders it (`chooser`, the fateseal seam).
            walk.libraryLookedAt = player.value;
            return lowered([
                {
                    op: "scryReorder",
                    player: player.value,
                    chooser: "controller",
                    count: count.value,
                    destination: "none",
                },
            ]);
        }
        case "keep-one-of-each-permanent-type":
            // CR 101.4 — every player's pick is made (APNAP order) before any
            // sacrifice: `simultaneous`. CR 701.21a — the sweep sacrifices
            // every permanent the chooser controls that was not kept; one
            // permanent may answer several types (the Op's cover rule).
            return lowered([
                {
                    op: "forEach",
                    select: { set: "players" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "chooseCategorized",
                            player: { ref: "$each" },
                            zone: "battlefield",
                            categories: sentence.types.map((type) => ({
                                label: type,
                                filter: { type },
                            })),
                            onPicked: "keep",
                            sweep: { action: "sacrifice" },
                            prompt: "Choose an artifact, a creature, an enchantment, and a land to keep; the rest are sacrificed.",
                        },
                    ],
                },
            ]);
        case "choose-one-per-category":
            return lowered(lowerChooseOnePerCategory(sentence));
        case "phase-out": {
            // CR 702.26b — one announced permanent; the Op fixes the return
            // (its controller's next untap step, CR 702.26a).
            const target = objectSelector(sentence.subject, slots, site);
            if (!target.ok) return target;
            return lowered([{ op: "phaseOut", target: target.value }]);
        }
        case "scry": {
            // CR 701.22a — look at the top N, any number to the bottom, the
            // rest back on top in any order: `scryReorder` to the bottom.
            const count = lowerLifeAmount(sentence.count, walk, site);
            if (!count.ok) return count;
            return lowered([
                {
                    op: "scryReorder",
                    player: "controller",
                    count: count.value,
                    destination: "library-bottom",
                },
            ]);
        }
        case "kicked": {
            // CR 702.33g — a kicked limit swap emits no Op: the announcement
            // itself is swapped, and the counter in front runs unchanged.
            if (sentence.effect.kind === "counter-limit-instead") {
                const left = kickedValue(sentence.kicked, site.kickers ?? []);
                if (!left.ok) return left;
                const swapped = walk.targets.swapKickedMvLimit(
                    sentence.effect.mvMax
                );
                if (!swapped.ok) return swapped;
                return lowered([]);
            }
            // CR 702.33g — a target inside the gate is chosen only if the
            // spell was kicked; a card-level `targetRequirement` would demand
            // it on every cast, so the announcement either SWAPS a wider one
            // in (`kickedTargetRequirement`) or declares the gate on the group
            // itself (`announcedOnlyIfKicked`). `foldKickerGatedTargets` picks
            // between them; measured on the walk, so a target allocated by
            // the inner sentence is seen however it was reached.
            const before = walk.targets.requirements().length;
            const inner = gatedSentence(
                sentence.effect,
                walk,
                sentence.kicked.kind === "evidence"
                    ? { ...site, pronounNamesAnnouncedTarget: true }
                    : site
            );
            if (!inner.ok) return inner;
            if (walk.targets.requirements().length !== before) {
                // CR 702.174m covers a promised part only; a target chosen
                // because the cost went UNPAID has no encoding.
                if (sentence.unpaid === true)
                    return unlowerable(
                        "a target announced only if the gift wasn't promised has no encoding (CR 702.174m)"
                    );
                const folded = walk.targets.foldKickerGatedTargets(before);
                if (!folded.ok) return folded;
            }
            const left = kickedValue(sentence.kicked, site.kickers ?? []);
            if (!left.ok) return left;
            return lowered([
                {
                    op: "if",
                    predicate: {
                        left: left.value,
                        op: sentence.unpaid === true ? "lt" : "ge",
                        right: 1,
                    },
                    then: inner.value,
                },
            ]);
        }
        case "controls-more": {
            // CR 608.2c + CR 109.5 — read when the spell resolves: strictly
            // more permanents the filter matches under an opponent's control
            // than under the controller's. Targets inside the gate are still
            // announced (CR 601.2c); only the effect is conditional.
            // `"opponent"` is the one opponent the interpreter resolves, which
            // is every opponent in the two-player and solo games this engine
            // runs; the trigger gate (`controlsMore`) checks each opponent.
            const filter = countFilterOf(sentence.condition.filter);
            if (!filter.ok) return filter;
            const inner = gatedSentence(sentence.effect, walk, site);
            if (!inner.ok) return inner;
            return lowered([
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "opponent",
                                filter: filter.value,
                            },
                        },
                        op: "gt",
                        right: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: structuredClone(filter.value),
                            },
                        },
                    },
                    then: inner.value,
                },
            ]);
        }
        case "replace-if-kicked": {
            // CR 702.33e + CR 608.2c — kicked: the replacement happens; else the
            // base does. Both halves of a KICKED pair are sweeps
            // (`foldKickedInstead`), so no target may be announced on either
            // side: a slot allocated in one branch only has no encoding there
            // (CR 702.33g).
            const before = walk.targets.requirements().length;
            const base = gatedSentence(sentence.base, walk, site);
            if (!base.ok) return base;
            let replacement: Lowered<EffectOp[]>;
            const budget = kickedDividedBudget(sentence.replacement);
            if (budget !== null) {
                // CR 702.33g + CR 601.2d — a kicked BUDGET: the same group,
                // announced with the kicked total (the swap), and the shield's
                // `total` mirroring it in the kicked branch.
                const swapped = walk.targets.swapKickedDivideTotal(budget);
                if (!swapped.ok) return swapped;
                replacement = lowered([dividedPreventionOp(budget)]);
                if (!replacement.ok) return replacement;
            } else if (sentence.kicked.kind === "gift") {
                // CR 702.174m — the replacement announces targets of its own,
                // and only when the gift was promised.
                const own = walk.replacing();
                replacement = gatedSentence(sentence.replacement, own, site);
                if (!replacement.ok) return replacement;
                const swapped = walk.targets.swapPromisedTargets(
                    before,
                    own.targets
                );
                if (!swapped.ok) return swapped;
                // A removal in either branch leaves the object's fate open.
                if (own.gatedRemoval) walk.gatedRemoval = true;
            } else {
                // The replacement may re-name the base's own announced targets
                // (CR 601.2c — chosen once), never announce one of its own.
                const replay = walk.replaying(before);
                replacement = gatedSentence(sentence.replacement, replay, site);
                if (!replacement.ok) return replacement;
                if (
                    replay.targets.consumed() !==
                    walk.targets.requirements().length
                )
                    return unlowerable(
                        "a target announced in only one branch of a kicked replacement has no encoding (CR 702.33g)"
                    );
            }
            const left = kickedValue(sentence.kicked, site.kickers ?? []);
            if (!left.ok) return left;
            const predicate: EffectPredicate = {
                left: left.value,
                op: "ge",
                right: 1,
            };
            // A replacement that does the base's own work and more ("destroy
            // two target …" for "destroy target …") gates only what it adds;
            // one that adds nothing changed the announcement alone, and the
            // swap above is the whole difference. One read per slot, so the
            // group's slots compare as the one half they both receive
            // (`gre/targetRoles.ts`).
            const extendsBase = base.value.every(
                (op, index) =>
                    JSON.stringify(op) ===
                    JSON.stringify(replacement.value[index])
            );
            if (sentence.kicked.kind === "gift" && extendsBase) {
                const added = replacement.value.slice(base.value.length);
                return lowered(
                    added.length === 0
                        ? base.value
                        : [...base.value, { op: "if", predicate, then: added }]
                );
            }
            return lowered([
                {
                    op: "if",
                    predicate,
                    then: replacement.value,
                    else: base.value,
                },
            ]);
        }
        case "coin-flip-series": {
            // CR 107.1c + CR 705.2 (issue #3813, ADR 0144) — the nomination,
            // the series bounded by it and stopped at the first loss, and the
            // payoff gated on no flip lost ("if you win all the flips") and
            // scaled by the flips made. A literal comparand is a positive
            // integer in the value grammar, so "no losses" is `< 1`.
            const player = playerRef(sentence.player, slots, site);
            if (!player.ok) return player;
            const perFlip: EffectValue =
                sentence.perFlip === 1
                    ? { ref: "$flips" }
                    : {
                          scaled: {
                              value: { ref: "$flips" },
                              times: sentence.perFlip,
                          },
                      };
            return lowered([
                {
                    op: "chooseNumber",
                    player: "controller",
                    prompt: "Choose a number.",
                    bind: "$n",
                },
                {
                    op: "coinFlipSeries",
                    count: { ref: "$n" },
                    untilLoss: true,
                    bindFlips: "$flips",
                    bindLosses: "$losses",
                },
                {
                    op: "if",
                    predicate: {
                        left: { ref: "$losses" },
                        op: "lt",
                        right: 1,
                    },
                    then: [
                        { op: "draw", player: player.value, count: perFlip },
                    ],
                },
            ]);
        }
        case "choose-color-grant-protection": {
            // CR 702.16a / 105.1 — "<one object> gains protection from the
            // color of your choice": the pick is this sentence's own, on
            // resolution. Target or source, permanent only: protection on a
            // player, a spell or a graveyard card is another form.
            if (sentence.ofYourChoice === true) {
                const subject = sentence.subject;
                if (subject.kind !== "self" && subject.kind !== "target")
                    return unlowerable(
                        "protection of your choice reads a target or the source"
                    );
                if (
                    subject.kind === "target" &&
                    (subject.requirement.zone === "graveyard" ||
                        (
                            [
                                "player",
                                "any",
                                "card",
                                "spell",
                                "spell-or-permanent",
                            ] as unknown[]
                        ).includes(subject.requirement.type))
                )
                    return unlowerable(
                        "protection of your choice reads a permanent target"
                    );
                const target = objectSelector(subject, slots, site);
                if (!target.ok) return target;
                return lowered([
                    {
                        op: "optionChoice",
                        prompt: `Choose a color (${site.selfName}).`,
                        modes: protectionColorModes(
                            ["W", "U", "B", "R", "G"],
                            target.value,
                            durationSpec(sentence.duration)
                        ),
                    },
                ]);
            }
            // CR 613.1f — evidenced by exactly one corpus form (Glory): a
            // plain controller-scoped sweep. A target-player sweep or an
            // X-bounded one is a different selector shape (`sweepOps`'s two
            // extra branches) with no fixture behind it here — refused
            // rather than silently dropping the qualifier.
            if (sentence.subject.kind !== "mass")
                return unlowerable(
                    "protection from the chosen color reads only a mass subject (no fixture covers a single object)"
                );
            if (
                sentence.subject.targetPlayerControls === true ||
                sentence.subject.targetOpponentControls === true ||
                sentence.subject.targetPlayerOwns === true ||
                sentence.subject.manaValueEqualsSourceCounters !== undefined ||
                sentence.subject.manaValueAtMostX === true
            )
                return unlowerable(
                    "protection from the chosen color reads only a plain controller-scoped sweep (no fixture covers a target-player or X-bounded one)"
                );
            const select = sentence.subject.select;
            const duration = durationSpec(sentence.duration);
            return lowered([
                {
                    op: "optionChoice",
                    prompt: `Choose a color (${site.selfName}).`,
                    modes: colorChoiceModes((color) => [
                        {
                            op: "forEach",
                            select,
                            effects: [
                                {
                                    op: "grantAbility",
                                    target: { ref: "$each" },
                                    ability: `protection from ${PROTECTION_QUALITY_NAMES[color]}`,
                                    duration,
                                },
                            ],
                        },
                    ]),
                },
            ]);
        }
        // CR 205.3m (issue #3721) — "Choose a creature type." The bind name is
        // a RESERVED constant rather than something the grammar invents,
        // because the descriptor that reads it back ("of that type") is parsed
        // in a different sentence by a different rule: the two agree by naming
        // the same constant, which `tsc` checks, instead of by convention.
        case "choose-creature-type":
            return lowered([
                {
                    op: "chooseCreatureType",
                    player: "controller",
                    prompt:
                        sentence.exclude === undefined
                            ? "Choose a creature type"
                            : `Choose a creature type other than ${sentence.exclude.join(", ")}.`,
                    bind: CHOSEN_TYPE_BINDING,
                    ...(sentence.exclude === undefined
                        ? {}
                        : { exclude: [...sentence.exclude] }),
                },
            ]);
        // CR 205.1a / 611.2 (issue #4316) — the chosen type replaces the
        // subject's CREATURE types only (`family: "creature"`), reverting at
        // `duration`. Reads the SAME reserved binding the choose sentence
        // writes; a line without that sentence leaves the ref unbound, which
        // `validateEffectScript` refuses.
        case "set-chosen-creature-type": {
            const target = chosenTypeSelector(sentence.subject, slots);
            if (!target.ok) return target;
            return lowered([
                {
                    op: "setSubtype",
                    target: target.value,
                    subtypes: { ref: CHOSEN_TYPE_BINDING },
                    family: "creature",
                    duration: durationSpec(sentence.duration),
                },
            ]);
        }
        // CR 205.3i / 305.6 — two picks, the second of a BASIC land type.
        case "choose-land-types":
            return lowered([
                {
                    op: "chooseLandType",
                    player: "controller",
                    prompt: "Choose a land type",
                    bind: FIRST_CHOSEN_LAND_TYPE_BINDING,
                },
                {
                    op: "chooseLandType",
                    player: "controller",
                    prompt: "Choose a basic land type",
                    bind: SECOND_CHOSEN_LAND_TYPE_BINDING,
                    basic: true,
                },
            ]);
        // CR 305.7 / 611.2 — every land of the first pick, snapshotted as the
        // `forEach` starts (CR 611.2c — the affected set is fixed when the
        // effect begins), has its land types replaced by the second pick
        // until `duration`. Reads the bindings the choose sentence writes; a
        // line without it leaves the refs unbound, which
        // `validateEffectScript` refuses.
        case "set-chosen-land-type":
            return lowered([
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: {
                            type: "Land",
                            subtype: { ref: FIRST_CHOSEN_LAND_TYPE_BINDING },
                        },
                    },
                    effects: [
                        {
                            op: "setSubtype",
                            target: { ref: "$each" },
                            subtypes: { ref: SECOND_CHOSEN_LAND_TYPE_BINDING },
                            family: "land",
                            duration: durationSpec(sentence.duration),
                        },
                    ],
                },
            ]);
        case "replace-mana-production-color":
            return lowered([
                {
                    op: "replaceManaProductionColor",
                    player: "controller",
                    color: sentence.color,
                },
            ]);
        case "grant-mana-substitution":
            return lowered([
                {
                    op: "grantManaSubstitution",
                    player: "controller",
                    from: sentence.from,
                    breadth: sentence.breadth,
                },
            ]);
        case "pay-mana-then": {
            // CR 118.12 + CR 608.2c — the fixed payment is a `mayPay` cost
            // (mana, or energy — CR 107.14): declining, or being unable to
            // pay, leaves the REQUIRED bind false and the gated effect undone.
            // CR 603.12 — after "When you do" the gated effect is a reflexive
            // ability the payment triggers, announcing its own targets.
            if (sentence.legs !== undefined)
                return lowerPaymentLegs(
                    sentence,
                    sentence.legs,
                    sentence.gated ?? "",
                    walk,
                    site
                );
            const inner =
                sentence.reflexive === undefined
                    ? gatedSentence(sentence.effect, walk, site)
                    : lowerReflexive(
                          sentence.reflexive,
                          sentence.effect,
                          sentence.reflexiveFollowers,
                          walk,
                          site,
                          { keepsAntecedent: true }
                      );
            if (!inner.ok) return inner;
            const bind = walk.nextBind("paid");
            return lowered([
                {
                    op: "mayPay",
                    // CR 603.2 — "you" on a triggered ability is its controller.
                    player: "controller",
                    cost: sentence.cost,
                    prompt: capitalise(
                        sentence.clause.split(SELF_MARKER).join(site.selfName)
                    ),
                    bind,
                },
                {
                    op: "if",
                    predicate: { binding: bind },
                    then: inner.value,
                },
            ]);
        }
        case "player-attack-protection":
            // CR 508.1c — the controller can't be attacked this way until
            // their next turn; the Op owns the boundary (`gre/phases.ts`).
            return lowered([
                {
                    op: "restrictAttackers",
                    player: "controller",
                },
            ]);
        case "assigns-no-combat-damage": {
            // CR 510.1c — the source itself assigns nothing this turn.
            if (sentence.subjectIsPronoun !== true)
                return lowered([
                    {
                        op: "markAssignsNoCombatDamage",
                        target: { ref: "$source" },
                    },
                ]);
            // CR 608.2h — "it": the creature the trigger head named.
            const object = headNamedCreature(site);
            return object === null
                ? unlowerable(
                      '"it assigns no combat damage" names no creature the head named (CR 608.2h)'
                  )
                : lowered([
                      { op: "markAssignsNoCombatDamage", target: object },
                  ]);
        }
        case "effect-and-assigns-no-combat-damage": {
            const head = lowerSentence(sentence.effect, walk, site);
            if (!head.ok) return head;
            return lowered([
                ...head.value,
                { op: "markAssignsNoCombatDamage", target: { ref: "$source" } },
            ]);
        }
        case "pay-variable-then": {
            // CR 107.3f — the nomination and the payment are ONE decision, and
            // nominating 0 IS "if you don't" (an effect of X = 0 and declining
            // are the same game state), so there is no separate may-pay gate:
            // the payoff reads the amount paid, as every hand-written
            // `payVariableMana` card does.
            const bind = walk.nextBind("paid");
            const inner = gatedSentence(sentence.effect, walk, {
                ...site,
                allowX: false,
                paidBind: bind,
            });
            if (!inner.ok) return inner;
            // Nominating 0 is "if you don't" ONLY when the payoff scales with
            // X; a flat payoff would be granted for a payment of {0}.
            if (!JSON.stringify(inner.value).includes(`"ref":"${bind}"`))
                return unlowerable(
                    "a variable payment whose payoff never reads X (CR 107.3f)"
                );
            return lowered([
                {
                    op: "payVariableMana",
                    // CR 603.2 — "you" on a triggered ability is its controller.
                    player: "controller",
                    prompt: capitalise(
                        sentence.clause.split(SELF_MARKER).join(site.selfName)
                    ),
                    bind,
                },
                ...inner.value,
            ]);
        }
        case "grant-spell-mana-substitution":
            return lowered([
                {
                    op: "grantSpellManaSubstitution",
                    player: "controller",
                    breadth: sentence.breadth,
                },
            ]);
        case "add-mana": {
            // CR 500.5 + CR 514.2 — the mana's lifetime rides on every
            // `addMana` this sentence lowers to; the fold that set it admits
            // only the two branches below that read it.
            const lifetime =
                sentence.persistsUntil === undefined
                    ? {}
                    : { persistsUntil: sentence.persistsUntil };
            if (
                sentence.persistsUntil !== undefined &&
                (sentence.perSet !== undefined ||
                    sentence.thatPlayer === true ||
                    (sentence.anyOneColor !== undefined &&
                        !(
                            sentence.anyOneColor.kind === "fixed" &&
                            sentence.anyOneColor.value === 1
                        )))
            )
                return unlowerable(
                    "a mana lifetime is read on a fixed or one-mana-of-any-color deposit to the controller only"
                );
            if (sentence.additional === true)
                return lowerAdditionalMana(sentence, slots, site);
            if (sentence.producedBy !== undefined) {
                // CR 106.1b + CR 605.4a — the types are the ones the permanent
                // the head tapped for mana produced; "that land" needs a head
                // that tapped a land, "that permanent" one that tapped a
                // nonland permanent.
                if (sentence.persistsUntil !== undefined)
                    return unlowerable(
                        "a mana lifetime is not read on a produced-type deposit"
                    );
                if (
                    site.antecedents?.tappedForMana?.noun !==
                    sentence.producedBy
                )
                    return unlowerable(
                        `"that ${sentence.producedBy} produced" names no permanent this head tapped for mana`
                    );
                if (sentence.thatPlayer !== true)
                    return lowered([{ op: "addManaOfProducedType" }]);
                const recipient = playerRef(
                    { kind: "that-player" },
                    slots,
                    site
                );
                if (!recipient.ok) return recipient;
                return lowered([
                    {
                        op: "addManaOfProducedType",
                        player: recipient.value,
                    },
                ]);
            }
            if (sentence.anyOneColor !== undefined) {
                // CR 106.1a + CR 107.3 — the colour is picked as the effect
                // resolves: one `optionChoice` mode per colour, each adding
                // the whole amount in that colour. Only a counted amount and
                // the printed "one mana of any color" have fixtures; an
                // unbound X or any other magnitude is refused.
                const amount = sentence.anyOneColor;
                if (sentence.thatPlayer === true)
                    return unlowerable(
                        '"X mana of any one color" goes to the controller only'
                    );
                if (amount.kind === "fixed" && amount.value === 1)
                    return lowered([
                        {
                            op: "optionChoice",
                            prompt: `${site.selfName}: add mana of which color?`,
                            modes: colorChoiceModes((color) => [
                                {
                                    op: "addMana",
                                    mana: { [color]: 1 },
                                    ...lifetime,
                                },
                            ]),
                        },
                    ]);
                if (amount.kind !== "counted")
                    return unlowerable(
                        '"X mana of any one color" reads only "where X is the number of …"'
                    );
                const count = lowerCounted(amount, slots, site);
                if (!count.ok) return count;
                return lowered([
                    {
                        op: "optionChoice",
                        prompt: `${site.selfName}: add mana of which color?`,
                        modes: colorChoiceModes((color) => [
                            {
                                op: "addMana",
                                mana: { [color]: count.value },
                            },
                        ]),
                    },
                ]);
            }
            if (sentence.perSet !== undefined) {
                const picks = sentence.pickPerMember;
                if (picks !== undefined) {
                    const spec = lowerCountedSet(sentence.perSet, slots, site);
                    if (!spec.ok) return spec;
                    // CR 608.2d — each member's mana is its own pick, so the
                    // set is walked, not counted. Only the controller's own
                    // permanents have a fixture.
                    const { zone, controller, filter, ...rest } = spec.value;
                    if (
                        zone !== "battlefield" ||
                        controller !== "controller" ||
                        filter === undefined ||
                        filter.excludeSource !== undefined ||
                        Object.keys(rest).length > 0
                    )
                        return unlowerable(
                            '"Add {A} or {B} for each …" reads permanents you control only'
                        );
                    return lowered([
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone,
                                controller,
                                filter,
                            },
                            effects: [
                                {
                                    op: "optionChoice",
                                    prompt: `${site.selfName}: add mana of which color?`,
                                    modes: colorChoiceModes((color) => [
                                        { op: "addMana", mana: { [color]: 1 } },
                                    ]).filter((mode) =>
                                        picks.some((c) => c === mode.color)
                                    ),
                                },
                            ],
                        },
                    ]);
                }
                const mana = manaPerMember(
                    sentence.mana,
                    sentence.perSet,
                    slots,
                    site
                );
                if (!mana.ok) return mana;
                return lowered([{ op: "addMana", mana: mana.value }]);
            }
            if (sentence.thatPlayer !== true)
                return lowered([
                    { op: "addMana", mana: sentence.mana, ...lifetime },
                ]);
            const player = playerRef({ kind: "that-player" }, slots, site);
            if (!player.ok) return player;
            return lowered([
                { op: "addMana", mana: sentence.mana, player: player.value },
            ]);
        }
        case "add-mana-instead-if":
            // CR 608.2c — the count is met: the replacement is added; else the
            // base is. One `if`, so exactly one of the two pools is produced.
            return lowered([
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: sentence.condition.zone,
                                controller: "controller",
                            },
                        },
                        op: "ge",
                        right: sentence.condition.atLeast,
                    },
                    then: [{ op: "addMana", mana: sentence.replacement }],
                    else: [{ op: "addMana", mana: sentence.base }],
                },
            ]);
        default: {
            const never: never = sentence;
            return unlowerable(
                `no lowering for effect ${JSON.stringify(never)}`
            );
        }
    }
}

/**
 * CR 605.1b — "<recipient> adds an additional <mana>": the mana a
 * tapped-for-mana trigger adds beside what the tap produced. The recipient is
 * the tapped permanent's controller, printed ("its controller") or elided
 * behind a head whose tapper is the ability's controller.
 */
function lowerAdditionalMana(
    sentence: Extract<EffectSentenceIR, { readonly kind: "add-mana" }>,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const tap = site.antecedents?.tappedForMana;
    if (tap === undefined)
        return unlowerable(
            '"an additional" mana needs a head that tapped a permanent for mana'
        );
    if (sentence.persistsUntil !== undefined)
        return unlowerable("a mana lifetime is not read on additional mana");
    const landController = site.antecedents?.landController;
    if (sentence.itsController === true && landController === undefined)
        return unlowerable('"its controller" names no player at this site');
    if (sentence.itsController !== true && !tap.byController)
        return unlowerable(
            '"add an additional" goes to a tapper this head does not make the controller'
        );
    const recipient =
        sentence.itsController === true ? { player: landController! } : {};
    if (sentence.anyColorPicks !== undefined)
        // CR 106.1a — each mana's colour is its own pick as the ability
        // resolves, by the player it is added for.
        return lowered(
            Array.from({ length: sentence.anyColorPicks }, () => ({
                op: "optionChoice" as const,
                ...recipient,
                prompt: `${site.selfName}: add mana of which color?`,
                modes: colorChoiceModes((color) => [
                    { op: "addMana", mana: { [color]: 1 }, ...recipient },
                ]),
            }))
        );
    if (sentence.perSet === undefined)
        return lowered([{ op: "addMana", mana: sentence.mana, ...recipient }]);
    const mana = manaPerMember(sentence.mana, sentence.perSet, slots, site);
    if (!mana.ok) return mana;
    return lowered([{ op: "addMana", mana: mana.value, ...recipient }]);
}

/** Every pip produced once per member of the counted
 *  set (a pip written n times: n per member). */
function manaPerMember(
    pips: EffectManaPool,
    set: CountedSetIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectManaPool> {
    const mana: EffectManaPool = {};
    for (const [color, n] of Object.entries(pips)) {
        const amount = lowerCounted(
            { kind: "counted", times: n as number, set },
            slots,
            site
        );
        if (!amount.ok) return amount;
        mana[color as keyof EffectManaPool] = amount.value;
    }
    return lowered(mana);
}

/**
 * CR 701.23a — a search chain lowered for the controller, handed to `player`.
 * Only the Ops such a chain emits — the search `choice`, the `reveal` and
 * `moveZone` of its find, the shuffle — are rewritten; any other Op refuses
 * the chain (one whose actor this rewrite has not been taught).
 */
function searchChainFor(
    ops: readonly EffectOp[],
    player: EffectPlayerRef
): Lowered<EffectOp[]> {
    const handed: EffectOp[] = [];
    for (const op of ops) {
        if (
            (op.op === "choice" &&
                op.kind === "search-library" &&
                op.player === "controller") ||
            (op.op === "reveal" &&
                "cards" in op &&
                op.player === "controller") ||
            (op.op === "moveZone" &&
                "cards" in op &&
                op.player === "controller" &&
                op.from === "library") ||
            (op.op === "libraryLook" &&
                op.action === "shuffle" &&
                op.player === "controller")
        ) {
            handed.push({ ...op, player } as EffectOp);
            continue;
        }
        return unlowerable(
            `"${op.op}" is not an Op a search chain hands to another player`
        );
    }
    return lowered(handed);
}

/**
 * The player a search chain names. CR 109.4 + CR 608.2h: "its controller" and
 * "that <noun>'s controller" are read off the snapshot the removal before took;
 * so is "that player" after a removal of a permanent an OPPONENT controls, the
 * one player such an announcement names — unless the site's head named a player
 * too, when the words have two readings and the line is refused.
 */
function searcherRef(
    ref: PlayerRefIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectPlayerRef> {
    if (ref.kind === "acted-on-controller")
        return lowerActedOnController(ref.noun, walk);
    if (ref.kind === "each-player") return lowered({ ref: "$each" });
    // CR 102.2 — the one other player of a two-player game.
    if (ref.kind === "each-opponent") return lowered("opponent");
    if (ref.kind === "that-player" && walk.actedOn !== null) {
        if (
            site.antecedents?.player !== undefined ||
            walk.actedOn.requirement.controller !== "opponent"
        )
            return unlowerable(
                '"that player" names no single player the removal before it announced'
            );
        return lowerActedOnController("it", walk);
    }
    return playerRef(ref, walk.targets, site);
}

/**
 * CR 701.23a + CR 608.2d — "<player> [may ]search[es] their library for …, put
 * it …, then shuffle." The "may" covers the whole chain: a player who declines
 * neither searches nor shuffles, so it is a cost-free `mayPay` gating it. CR
 * 101.4 — "each player" acts in APNAP order, the order `forEach` over the
 * players runs in.
 */
function lowerSearcherChain(
    sentence: FrameChainIR,
    searcher: NonNullable<FrameChainIR["searcher"]>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { searcher: _, ...chain } = sentence;
    if (Object.keys(chain).some((k) => k !== "frames" && k !== "continuation"))
        return unlowerable(
            "a sentence that reads back another player's search is not read"
        );
    const player = searcherRef(searcher.player, walk, site);
    if (!player.ok) return player;
    const inner = lowerFrameChain(chain, walk, site);
    if (!inner.ok) return inner;
    const handed = searchChainFor(inner.value, player.value);
    if (!handed.ok) return handed;
    let ops = handed.value;
    if (searcher.optional) {
        const search = ops[0]!;
        if (search.op !== "choice")
            return unlowerable("a named player's chain opens with its search");
        const bind = walk.nextBind("may");
        ops = [
            {
                op: "mayPay",
                player: player.value,
                prompt: `${search.prompt.replace(/\.$/, "")}?`,
                bind,
            },
            { op: "if", predicate: { binding: bind }, then: ops },
        ];
    }
    return lowered(
        searcher.player.kind === "each-player"
            ? [{ op: "forEach", select: { set: "players" }, effects: ops }]
            : ops
    );
}

/**
 * CR 608.2c + CR 608.2h + CR 701.23h — a frame chain performed by every
 * player who controlled one of the objects the sentence before acted on
 * ("For each creature exiled this way, its controller searches their library
 * for a basic land card. Those players put those cards onto the battlefield
 * tapped, then shuffle.").
 *
 * The acted-on `exile` binds what it moved (`bind` snapshots the object's
 * last-known controller before it leaves, CR 608.2h); `boundCount` of that
 * binding filtered by controller is how many objects a player lost. Each
 * player with at least one runs the chain ONCE: CR 701.23h makes one search
 * instruction per object, before the shuffle, a single search for all those
 * cards — so the `choice` finds up to that count (a stated quality never
 * compels the find, CR 701.23b), then the move and the shuffle are theirs. A
 * player who lost nothing neither searches nor shuffles.
 *
 * The chain is lowered by the ordinary frame lowering for the controller,
 * then handed to `$each` (`searchChainFor`). The `boundCount` reads a binding of an earlier `forEach` body
 * only, so the removal must be a sweep — the overload body's — or
 * `validateEffectScript` refuses the script.
 */
function lowerPerActedOnController(
    sentence: FrameChainIR,
    per: NonNullable<FrameChainIR["perActedOnController"]>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { noun, verb } = per;
    const actedOn = walk.actedOn;
    if (
        actedOn === null ||
        actedOn.op.op !== verb ||
        actedOn.requirement.type !== noun ||
        actedOn.requirement.count !== 1
    )
        return unlowerable(
            `"For each ${noun.toLowerCase()} ${verb}d this way" names no ${noun.toLowerCase()} the sentence before ${verb}d (CR 608.2c)`
        );
    // The fold builds the chain from frames alone (`foldActedOnControllers`).
    const inner = lowerFrameChain({ frames: sentence.frames }, walk, site);
    if (!inner.ok) return inner;
    const bind = actedOn.op.bind ?? walk.nextBind("exiled");
    actedOn.op.bind = bind;
    const each: EffectPlayerRef = { ref: "$each" };
    const lost: EffectValue = {
        boundCount: { of: { ref: bind }, controller: { ref: "$each" } },
    };
    const handed = searchChainFor(inner.value, each);
    if (!handed.ok) return handed;
    const ops: EffectOp[] = [];
    for (const op of handed.value) {
        if (op.op === "reveal")
            return unlowerable(
                "a per-controller search that reveals its find is not a printed form"
            );
        if (op.op !== "choice") {
            ops.push(op);
            continue;
        }
        if (
            typeof op.count !== "object" ||
            !("min" in op.count) ||
            op.count.min !== 0 ||
            op.count.max !== 1
        )
            return unlowerable(
                "a per-controller search finds one card per object"
            );
        ops.push({
            ...op,
            count: { min: 0, max: structuredClone(lost) },
            prompt: `${op.prompt.replace(/\.$/, "")} for each of your ${noun.toLowerCase()}s ${verb}d this way.`,
        });
    }
    return lowered([
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                {
                    op: "if",
                    predicate: { left: lost, op: "ge", right: 1 },
                    then: ops,
                },
            ],
        },
    ]);
}

/**
 * Lower a sentence behind a gate ("you may", "if this spell was kicked").
 *
 * A library looked at behind a gate may never have been looked at, so it is
 * no antecedent for a "That player" after the gate: the walk's referent is
 * restored to what it was before the gated sentence.
 */
/**
 * CR 712.11a — the source returns transformed. Omitted `controller` is its
 * owner, so only "under your control" prints one. CR 608.2c — a pronoun must be
 * the site's source: "it" naming a head's other object, or following an
 * announced target, is refused. CR 603.7a — the delayed form is created now, its
 * body carrying the source across by `capture`.
 */
function lowerExileReturnTransformed(
    frame: Extract<FrameIR, { frame: "exileReturnTransformed" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp> {
    if (site.resolvingSpell === true)
        return unlowerable(
            "only a permanent's ability has a permanent to return transformed"
        );
    if (
        frame.subject === "pronoun" &&
        (!pronounIsSource(site) || walk.targets.requirements().length > 0)
    )
        return unlowerable(
            '"it" does not name the ability\'s own source here (CR 608.2c)'
        );
    const controller =
        frame.control === "you" ? { controller: "controller" as const } : {};
    if (frame.delayed === undefined)
        return lowered({
            op: "exileAndReturnTransformed",
            target: { ref: "$source" },
            ...controller,
        });
    const under = frame.control === "you" ? "your" : "its owner's";
    return lowered({
        op: "delayedTrigger",
        timing: frame.delayed,
        oracleText: `Exile it at end of combat, then return it to the battlefield transformed under ${under} control.`,
        capture: { $self: { ref: "$source" } },
        effects: [
            {
                op: "exileAndReturnTransformed",
                target: { ref: "$self" },
                ...controller,
            },
        ],
    });
}

/**
 * The Verb Frame chain (`verbFrames.ts`, issue #6557), one Op per frame in
 * printed order (CR 608.2c). The chain's referent — the find of the last
 * `search` — is the binding the `moveZone` frames and the search's own reveal
 * read; the grammar refused every pronoun with no referent, so a frame that
 * reads one here and finds none is a bug in the reader, not a card.
 *
 *  - `search` (CR 701.23a): the `choice` over the controller's library. The
 *    find is OPTIONAL when the description states a quality (CR 701.23b — a
 *    search of a hidden zone for cards with a stated quality never compels
 *    it) or the quantity is a range ("up to N", "any number of"); a search
 *    for plain "a card" or "three cards" states no quality and MUST find
 *    that many, clamped by what the library holds (CR 609.3). Two arguments
 *    are the SITE's to settle: "with mana value X or less" reads the X the
 *    source announced (CR 107.3 — refused where none is, and where X is a
 *    paid amount the filter cannot carry), and "named <self>" carries the
 *    normaliser's marker, put back as the printed name here (CR 201.2) in
 *    the filter and in the prompt.
 *    The reveal (CR 701.20a) comes right after the choice, while the card is
 *    still in the library: it keeps its all-players knowledge through the
 *    move, and a later shuffle clears knowledge only of the cards still in
 *    the library. A search that finds nothing binds nothing, so every frame
 *    reading the binding is a no-op (CR 101.3).
 *  - `moveZone` (CR 400.7): the found cards leave the library for the printed
 *    destination, tapped when the line says so (CR 110.5b).
 *  - `shuffle` (CR 701.24a): the controller's library. "That player
 *    shuffles" is legal only folded onto the `search-target-library` kind by
 *    sentence assembly; reaching it here means the fold did not happen.
 *  - `bringFromOutsideGame` (CR 400.11b + CR 701.20a): the Op owns the whole
 *    member — the optional pick over the hidden outside-the-game pool, the
 *    reveal and the move to hand (outside the game is not a zone, so no
 *    `choice`/`moveZone` pair can name it).
 */
/**
 * CR 118.12 — "Pay {2}{B}. If you don't, <effect>": the payment is a cost
 * paid as the ability resolves, so it is a `mayPay` whose REQUIRED bind is
 * false when the player declines or cannot pay, and the consequence runs
 * behind `if { not }`. Read only under "At the beginning of your next
 * upkeep, …" (CR 603.7a): the two are the body of a delayed triggered
 * ability, controlled by the resolving effect's controller (CR 603.7d /
 * 603.7e) and firing at that player's own next upkeep (`next-upkeep` +
 * `targetPlayer`).
 */
function lowerDeclinedPayment(
    sentence: FrameChainIR,
    otherwise: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const frame = sentence.frames[0];
    if (sentence.frames.length !== 1 || frame?.frame !== "pay")
        return unlowerable('"If you don\'t, …" follows no lone payment');
    const inner = gatedSentence(otherwise, walk, site);
    if (!inner.ok) return inner;
    const bind = walk.nextBind("paid");
    const body: EffectOp[] = [
        {
            op: "mayPay",
            // CR 603.7d — "you" is the delayed ability's controller, the
            // player who controlled the spell as it resolved.
            player: "controller",
            cost: frame.mana,
            prompt: `Pay ${frame.phrase}?`,
            bind,
        },
        {
            op: "if",
            predicate: { not: { binding: bind } },
            then: inner.value,
        },
    ];
    if (sentence.delayed === undefined)
        return unlowerable("a payment is read only under its delayed head");
    return lowered([
        {
            op: "delayedTrigger",
            timing: "next-upkeep",
            targetPlayer: "controller",
            oracleText: sentence.delayed.text,
            effects: body,
        },
    ]);
}

function lowerFrameChain(
    sentence: FrameChainIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (sentence.otherwise !== undefined)
        return lowerDeclinedPayment(sentence, sentence.otherwise, walk, site);
    if (sentence.delayed !== undefined)
        return unlowerable("a delayed payment has no consequence");
    if (sentence.searcher !== undefined)
        return lowerSearcherChain(sentence, sentence.searcher, walk, site);
    if (sentence.perActedOnController !== undefined)
        return lowerPerActedOnController(
            sentence,
            sentence.perActedOnController,
            walk,
            site
        );
    // CR 608.2d — a pick no later sentence reads back chooses for nothing.
    if (sentence.chooseOneExiled === true && sentence.play === undefined)
        return unlowerable(
            '"Choose one of them" is read only with "you may play that card" behind it'
        );
    const ops: EffectOp[] = [];
    let found: string | null = null;
    // CR 701.58a — the `cloak` Op of the chain, whose permanent a later
    // "attach this Equipment to it" reads back through its `bind`.
    let cloaked: Extract<EffectOp, { op: "cloak" }> | null = null;
    // CR 701.38 — a vote's outcome binding, waiting for the frame that acts
    // on it; the one right after the vote, or the chain is misread.
    let voted: string | null = null;
    // CR 201.2 + CR 404.1 — the one card an earlier frame picked out of a
    // graveyard and exiled: its name and its owner, the antecedents of a
    // later three-zone search's "that name" and "its owner".
    let exiledPick: { bind: string; owner: EffectPlayerRef } | null = null;
    for (const frame of sentence.frames) {
        if (
            voted !== null &&
            !(
                frame.frame === "moveZone" &&
                frame.object.kind === "vote-winners"
            )
        )
            return unlowerable(
                "a vote is followed by something other than what it decides"
            );
        switch (frame.frame) {
            case "sacrifice": {
                const lowered = lowerSacrificeFrame(frame, walk, site);
                if (!lowered.ok) return lowered;
                ops.push(...lowered.value);
                break;
            }
            case "playerExiles": {
                const lowered = lowerPlayerExilesFrame(frame, walk, site);
                if (!lowered.ok) return lowered;
                ops.push(...lowered.value);
                break;
            }
            case "discard":
                ops.push(...lowerDiscardFrame(frame, walk));
                break;
            case "search": {
                const bind = walk.nextBind("found");
                if (typeof frame.filter.manaValueAtMost === "object") {
                    // CR 107.3f — "you may pay {X}. If you do, …": X is in
                    // the text, not in a cost, and is chosen as it is paid;
                    // it lives in the payment's binding, which
                    // `EffectCardFilter.manaValueAtMost` cannot read.
                    if (site.paidBind !== undefined)
                        return unlowerable(
                            '"with mana value X or less" reads an X chosen as it was paid (CR 107.3f), which a card filter cannot carry'
                        );
                    if (!site.allowX)
                        return unlowerable(
                            "a search filter reads X but its source announces no {X} (CR 107.3)"
                        );
                }
                const filter =
                    frame.filter.name === SELF_MARKER
                        ? { ...frame.filter, name: site.selfName }
                        : frame.filter;
                const statedQuality = Object.keys(filter).length > 0;
                // CR 107.3 — "X cards": the X the source announced (or the
                // one a "where X is …" tail defines), an exact computed count
                // (clamped to the library when no quality is stated, CR
                // 609.3); "up to X" is a range whose ceiling is that X,
                // resolved as the choice is raised.
                let count: EffectChoiceCount;
                if (frame.count === "X") {
                    const amount = lowerAmount(
                        frame.xIs ?? { kind: "x" },
                        site
                    );
                    if (!amount.ok) return amount;
                    if (frame.upTo) count = { min: 0, max: amount.value };
                    else if (statedQuality)
                        return unlowerable(
                            'a search for "X" cards that states a quality is a range up to X, which no Op count reads'
                        );
                    else count = amount.value;
                } else {
                    count =
                        statedQuality || frame.upTo
                            ? { min: 0, max: frame.count }
                            : frame.count;
                }
                ops.push({
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    ...(statedQuality ? { filter } : {}),
                    count,
                    prompt: `Search your library for ${frame.phrase.split(SELF_MARKER).join(site.selfName)}.`,
                    bind,
                });
                if (frame.reveal !== undefined)
                    ops.push({
                        op: "reveal",
                        player: "controller",
                        cards: { ref: bind },
                    });
                found = bind;
                break;
            }
            case "vote": {
                // CR 701.38a — the controller votes first, then each player
                // in turn order; the Op binds the permanents with the most
                // votes or tied for most, and acts on none of them.
                voted = walk.nextBind("winners");
                ops.push({
                    op: "vote",
                    candidates: frame.candidates,
                    prompt: `Vote for ${frame.phrase}.`,
                    bind: voted,
                });
                break;
            }
            case "moveZone": {
                // CR 701.38 — "Exile each permanent with the most votes or
                // tied for most votes": every winner, none of them a target
                // (CR 115.1), so hexproof and protection do not save one.
                if (frame.object.kind === "vote-winners") {
                    if (voted === null)
                        return unlowerable(
                            '"each permanent with the most votes" follows no vote'
                        );
                    ops.push({
                        op: "forEach",
                        select: { set: "bound", ref: voted },
                        effects: [{ op: "exile", target: { ref: "$each" } }],
                    });
                    voted = null;
                    break;
                }
                // CR 601.2 + CR 305.1 — the exile of the top of a library
                // that "you may play that card" reads back binds its card.
                const exiledBind =
                    sentence.play !== undefined &&
                    frame.object.kind === "library-top"
                        ? walk.nextBind("exiled")
                        : undefined;
                const moved = lowerMoveFrame(
                    frame,
                    found,
                    walk,
                    site,
                    exiledBind
                );
                if (!moved.ok) return moved;
                ops.push(...moved.value);
                // CR 201.2 — the card a later "with that name" names.
                if (frame.object.kind === "opponent-graveyard-card") {
                    const pick = moved.value[0];
                    exiledPick =
                        pick?.op === "choice" && pick.bind !== undefined
                            ? { bind: pick.bind, owner: "opponent" }
                            : null;
                }
                // CR 608.2d — "Choose one of them.": the pick is among the
                // cards THIS exile moved, never one already in exile.
                let playable = exiledBind;
                if (
                    exiledBind !== undefined &&
                    sentence.chooseOneExiled === true
                ) {
                    playable = walk.nextBind("chosen");
                    ops.push({
                        op: "choice",
                        kind: "choose-exile-card",
                        player: "controller",
                        zone: "exile",
                        candidates: [{ ref: exiledBind }],
                        count: 1,
                        prompt: "Choose one of the exiled cards.",
                        bind: playable,
                    });
                }
                if (playable !== undefined && sentence.play !== undefined)
                    ops.push({
                        op: "grantCastFromExile",
                        card: { ref: playable },
                        player: "controller",
                        window: sentence.play.window,
                        // CR 305.1 — "play", not "cast": a land among the
                        // exiled cards is playable too.
                        includesLand: true,
                    });
                if (sentence.remainExiled !== undefined) {
                    if (playable === undefined)
                        return unlowerable(
                            '"those cards" names no exile of the top of a library'
                        );
                    const delayed = lowerRemainExiled(
                        sentence.remainExiled,
                        playable
                    );
                    if (!delayed.ok) return delayed;
                    ops.push(delayed.value);
                }
                break;
            }
            case "searchZonesForName": {
                const searched = lowerSearchZonesForName(
                    frame,
                    exiledPick,
                    walk,
                    site
                );
                if (!searched.ok) return searched;
                ops.push(...searched.value);
                break;
            }
            case "shuffle":
                if (frame.player === "that-player")
                    return unlowerable(
                        '"Then that player shuffles." follows no search of a target library'
                    );
                ops.push({
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                });
                break;
            case "coinFlip": {
                // CR 705.1 — the controller flips; each printed outcome is a
                // branch run through the same op list an `if` branch is, the
                // unprinted one a deliberate no-op (issue #1367).
                const branch = (
                    b: CoinFlipBranchIR | undefined
                ): Lowered<{ consequence: string; effects: EffectOp[] }> => {
                    if (b === undefined)
                        return lowered({
                            consequence: "Nothing happens.",
                            effects: [],
                        });
                    const inner = gatedSentence(b.effect, walk, site);
                    if (!inner.ok) return inner;
                    return lowered({
                        consequence: `${capitalise(
                            b.clause.split(SELF_MARKER).join(site.selfName)
                        )}.`,
                        effects: inner.value,
                    });
                };
                const win = branch(frame.win);
                if (!win.ok) return win;
                const loss = branch(frame.loss);
                if (!loss.ok) return loss;
                ops.push({ op: "coinFlip", win: win.value, loss: loss.value });
                break;
            }
            case "coinFlipUntilLoss": {
                // CR 705.2 — flip until the first lost flip; the counters are
                // scaled by the flips won ("for each flip you won").
                const target = objectSelector(
                    frame.counters.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                const count = lowerAmount(frame.counters.count, site);
                if (!count.ok) return count;
                if (typeof count.value !== "number")
                    return unlowerable(
                        '"for each flip you won" scales only a printed number of counters'
                    );
                ops.push(
                    {
                        op: "coinFlipSeries",
                        untilLoss: true,
                        bindWins: "$wins",
                    },
                    {
                        op: "counters",
                        action: "add",
                        counter: frame.counters.counter,
                        target: target.value,
                        count:
                            count.value === 1
                                ? { ref: "$wins" }
                                : {
                                      scaled: {
                                          value: { ref: "$wins" },
                                          times: count.value,
                                      },
                                  },
                    }
                );
                break;
            }
            case "copySpell":
                return unlowerable(
                    '"copy this spell" is read only behind a sacrificing player\'s "If the player does"'
                );
            // A life bidding against the target spell's controller; the win
            // counters that same spell (the `bidLife` Op, issue #15477).
            case "bidLife": {
                const spell = spellSelector(frame.spell, walk.targets, site);
                if (!spell.ok) return spell;
                if (!("target" in spell.value))
                    return unlowerable(
                        "a life bidding names an announced target spell"
                    );
                const won = walk.nextBind("won");
                ops.push(
                    {
                        op: "bidLife",
                        rival: { controllerOf: spell.value },
                        openingBid: frame.openingBid,
                        bind: won,
                    },
                    {
                        op: "if",
                        predicate: { binding: won },
                        then: [{ op: "counter", target: spell.value }],
                    }
                );
                break;
            }
            // CR 702.16j — the Op's span ("until your next turn") is intrinsic
            // and the frame reads that wording only.
            case "protectionFromEverything":
                ops.push({
                    op: "setProtectionFromEverything",
                    player: "controller",
                });
                break;
            // CR 611.2a / 702.11f — one Op per keyword: "hexproof from A and
            // from B" is two separate abilities.
            case "playerKeyword":
                for (const keyword of frame.keywords)
                    ops.push({
                        op: "grantPlayerKeyword",
                        player: "controller",
                        keyword,
                    });
                break;
            // CR 611.2c — the permanents are the ones the controller controls
            // as the effect begins: one sweep at resolution, each permanent
            // granted every keyword until end of turn.
            case "controlledPermanentsKeyword":
                ops.push({
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                    },
                    effects: frame.keywords.map((keyword) => ({
                        op: "grantAbility" as const,
                        target: { ref: "$each" },
                        ability: keyword.ability,
                        duration: { phase: "end-of-turn" as const },
                    })),
                });
                break;
            // CR 611.2c + CR 101.2 — the controller's spells this turn.
            case "spellCounterImmunity":
                ops.push({
                    op: "grantSpellCounterImmunity",
                    player: "controller",
                });
                break;
            // CR 608.2c — each effect lowers through the same walk, in order.
            case "topCard": {
                const run = lowerTopCard(frame, walk, site);
                if (!run.ok) return run;
                ops.push(...run.value);
                break;
            }
            case "inOrder": {
                for (const effect of frame.effects) {
                    const inner = lowerSentence(effect, walk, site);
                    if (!inner.ok) return inner;
                    ops.push(...inner.value);
                }
                break;
            }
            // CR 608.2c — the condition is read as the spell resolves; the
            // gated sentence lowers through the same walk, so a target it
            // announces is still announced (CR 601.2c).
            case "gate": {
                // The condition first: it reads the creature the sentence
                // before introduced, which the gated sentence forgets.
                if (frame.replaces !== undefined) {
                    const replaced = lowerReplacement(
                        frame,
                        frame.replaces.elided,
                        walk,
                        site
                    );
                    if (!replaced.ok) return replaced;
                    ops.push(...replaced.value);
                    break;
                }
                if (frame.condition.kind === "player-who") {
                    const swept = lowerPlayerWho(frame, walk, site);
                    if (!swept.ok) return swept;
                    ops.push(...swept.value);
                    break;
                }
                // CR 101.3 — the instruction before it picked nothing: the
                // opponent had nothing to discard or sacrifice.
                if (frame.condition.kind === "could-not") {
                    const picked = opponentPickEvidence(ops);
                    if (picked === null)
                        return unlowerable(
                            '"who can\'t" follows no instruction the one opponent carries out by picking what it acts on (CR 101.3)'
                        );
                    if (frame.otherwise !== undefined)
                        return unlowerable(
                            'an "Otherwise" behind "who can\'t" is not read'
                        );
                    const inner = gatedSentence(frame.effect, walk, site);
                    if (!inner.ok) return inner;
                    ops.push({
                        op: "if",
                        predicate: { picksNonEmpty: { ref: picked } },
                        then: [],
                        else: inner.value,
                    });
                    break;
                }
                if (frame.condition.kind === "all-of") {
                    const joined = conditionPredicates(
                        frame.condition,
                        walk,
                        site
                    );
                    if (!joined.ok) return joined;
                    const inner = gatedSentence(frame.effect, walk, site);
                    if (!inner.ok) return inner;
                    if (frame.otherwise !== undefined)
                        return unlowerable(
                            'an "Otherwise" behind two joined conditions is not read (CR 608.2c)'
                        );
                    ops.push(...nestedIfs(joined.value, inner.value));
                    break;
                }
                const predicate = gatePredicate(frame.condition, walk, site);
                if (!predicate.ok) return predicate;
                const head = gatedHeadObject(frame.condition, walk, site);
                const inner = gatedSentence(
                    frame.effect,
                    walk,
                    gatedSite(frame, predicate.value, site)
                );
                if (!inner.ok) return inner;
                // CR 608.2c — "Each opponent who <state> <verb>": the clause
                // narrows its subject only, so the gated ops are that
                // opponent's own.
                if (
                    frame.condition.kind === "opponent-who" &&
                    frame.condition.subject === true &&
                    !inner.value.every((op) => actsOnOpponent(op, inner.value))
                )
                    return unlowerable(
                        '"Each opponent who <state>" gates an instruction about someone else too (CR 608.2c)'
                    );
                if (
                    pronounBehind(frame.condition) &&
                    !inner.value.every(handlesOnlyTheSource)
                )
                    return unlowerable(
                        "a pronoun behind an instruction that handles an object of its own may name that one (CR 608.2h)"
                    );
                // CR 608.2h — an object gone by resolution still answers with
                // its last known information, and the engine keeps none for an
                // event's object: sound only where the effect needs it there.
                if (
                    head !== null &&
                    !inner.value.every((op) => actsOnObject(op, head))
                )
                    return unlowerable(
                        "an effect on something else than the object the head named, gated on what that object is, needs its last known information (CR 608.2h)"
                    );
                // CR 608.2c — "… or if you control another Lizard": the same
                // effect when only the second condition holds.
                if (
                    frame.condition.kind === "that-creature-power" &&
                    frame.condition.orControls !== undefined
                ) {
                    const second = gatePredicate(
                        {
                            kind: "you-control",
                            condition: frame.condition.orControls,
                        },
                        walk,
                        site
                    );
                    if (!second.ok) return second;
                    if (frame.otherwise !== undefined)
                        return unlowerable(
                            'an "Otherwise" behind two alternative conditions is not read (CR 608.2c)'
                        );
                    ops.push({
                        op: "if",
                        predicate: predicate.value,
                        then: inner.value,
                        else: [
                            {
                                op: "if",
                                predicate: second.value,
                                then: inner.value,
                            },
                        ],
                    });
                    break;
                }
                // CR 608.2c — "Otherwise": the branch taken when the
                // condition fails, through the same walk.
                const otherwise =
                    frame.otherwise === undefined
                        ? undefined
                        : gatedSentence(frame.otherwise, walk, site);
                if (otherwise !== undefined && !otherwise.ok) return otherwise;
                ops.push({
                    op: "if",
                    predicate: predicate.value,
                    then: inner.value,
                    ...(otherwise === undefined
                        ? {}
                        : { else: otherwise.value }),
                });
                break;
            }
            // CR 118.12a — the effect, or the payment that avoids it.
            case "unlessPlayerPays": {
                const avoided = lowerUnlessPlayerPays(frame, walk, site);
                if (!avoided.ok) return avoided;
                ops.push(...avoided.value);
                break;
            }
            // CR 122.1 — the effect once per counter on the source.
            case "forEachSourceCounter": {
                const repeated = lowerForEachSourceCounter(frame, walk, site);
                if (!repeated.ok) return repeated;
                ops.push(repeated.value);
                break;
            }
            // CR 608.2c — "exiled this way": the exile and what reads it.
            case "exiledCreatureCards": {
                const read = lowerExiledCreatureCards(frame, walk, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            // CR 500.7 — the Op fronts the LIFO extra-turn queue.
            case "extraTurn": {
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push({ op: "extraTurn", player: player.value });
                break;
            }
            // CR 724.1 — the controller decides for the named player during
            // that player's next turn.
            case "controlNextTurn": {
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push({ op: "controlNextTurn", player: player.value });
                break;
            }
            // CR 119.7 + CR 611.2a — the named player can't gain life for
            // the rest of the game, or this turn only (CR 514.2).
            case "restrictLifeGain": {
                const duration =
                    frame.duration === undefined
                        ? {}
                        : { duration: frame.duration };
                // "Players": every player, a forEach over the player set
                // (never a selector of its own).
                if (frame.player.kind === "each-player") {
                    ops.push({
                        op: "forEach",
                        select: { set: "players" },
                        effects: [
                            {
                                op: "restrictLifeGain",
                                player: { ref: "$each" },
                                ...duration,
                            },
                        ],
                    });
                    break;
                }
                // CR 102.2 — in a two-player game "your opponents" / "each
                // opponent" is the one other player.
                if (frame.player.kind === "each-opponent") {
                    ops.push({
                        op: "restrictLifeGain",
                        player: "opponent",
                        ...duration,
                    });
                    break;
                }
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push({
                    op: "restrictLifeGain",
                    player: player.value,
                    ...duration,
                });
                break;
            }
            // CR 500.8 — one more combat phase behind the one in progress.
            case "extraCombat":
                ops.push({ op: "extraCombat" });
                break;
            // CR 614.10a — the controller's next turn does not happen; each
            // further turn counted is one more skip, accumulated on the count.
            case "skipNextTurn":
                for (let i = 0; i < (frame.count ?? 1); i++)
                    ops.push({ op: "skipNextTurn", player: "controller" });
                break;
            // CR 701.71a — the keyword action's whole composition, the one
            // factory a hand-written definition splices (Guard C round-trip).
            case "empowerJace": {
                const count = lowerLifeAmount(frame.count, walk, site);
                if (!count.ok) return count;
                ops.push(...empowerJaceOps(count.value));
                break;
            }
            // CR 701.62a — "your library": the ability's controller (or the
            // spell's) manifests from their own library.
            case "manifestDread":
                ops.push({ op: "manifestDread", player: "controller" });
                break;
            // CR 701.58a — "your library": the ability's controller (or the
            // spell's) cloaks their own top card.
            case "cloak":
                cloaked = { op: "cloak", player: "controller" };
                ops.push(cloaked);
                break;
            // CR 701.3a + CR 301.5 — the source Equipment onto the permanent
            // the chain's cloak put onto the battlefield, or, behind an "and"
            // (`andChain.ts`), the one creature the instruction before it did;
            // that Op binds it only now, so an entry nothing reads back
            // carries no binding. CR 400.7j — a card that never entered binds
            // nothing, and the Equipment stays where it is.
            case "attachToEntered": {
                const entered = walk.introduced ?? soleMovedObject(walk);
                if (cloaked === null && !entered?.creature)
                    return unlowerable(
                        '"attach this Equipment to it" follows no single creature put onto the battlefield'
                    );
                const op = cloaked ?? entered!.op;
                op.bind ??= walk.nextBind(
                    cloaked === null ? "that" : "cloaked"
                );
                ops.push({ op: "attach", target: { ref: op.bind } });
                break;
            }
            // CR 701.34a — the ability's controller (or the spell's) is the
            // one who proliferates, choosing among every permanent and player.
            case "proliferate":
                ops.push({ op: "proliferate", player: "controller" });
                break;
            // CR 701.48a — the ability's controller (or the spell's) learns:
            // the shared `learnOps` composition, its discard answer bound
            // under a name fresh within this script.
            case "learn":
                ops.push(...learnOps(walk.nextBind("learned")));
                break;
            // CR 701.61a — forage is printed only as "you may forage", read
            // whole by `lowerOptionalForage`; a bare "Forage." is no form.
            case "forage":
                return unlowerable('"Forage" is read only as "you may forage"');
            // CR 726.1 — the controller takes the monarch designation.
            case "becomeMonarch":
                ops.push({ op: "becomeMonarch" });
                break;
            // CR 701.54 — the Ring tempts the controller.
            case "ringTempts":
                ops.push({ op: "ringTempts", player: "controller" });
                break;
            // CR 104.2b — the controller wins the game.
            case "winGame":
                ops.push({ op: "winGame", player: "controller" });
                break;
            // CR 104.3e — the controller loses the game.
            case "loseGame":
                ops.push({ op: "loseGame", player: "controller" });
                break;
            // CR 118.12 — a payment is lowered with its consequence only
            // (`lowerDeclinedPayment`); `assembleSentences` refuses it bare.
            case "pay":
                return unlowerable(
                    '"Pay {cost}" is lowered only with its "If you don\'t, …"'
                );
            // CR 701.37a / 701.37b — "this permanent": only permanents can
            // become monstrous, so a spell's own text has nothing to act on.
            case "monstrosity":
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to make monstrous"
                    );
                ops.push({
                    op: "monstrosity",
                    target: { ref: "$source" },
                    count: frame.count,
                });
                break;
            // CR 701.46a — "this permanent has no +1/+1 counters on it": a
            // spell's own text has no permanent to adapt.
            case "adapt":
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to adapt"
                    );
                ops.push(...adaptOps(frame.count));
                break;
            // CR 701.10b-c — the object gets +X/+0, X its power as the
            // ability resolves; a negative power doubles into a larger shrink.
            case "doublePT": {
                const doubled = lowerDoublePT(frame, walk, site);
                if (!doubled.ok) return doubled;
                ops.push(...doubled.value);
                break;
            }
            case "doubleLifeTotal": {
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push(...doubleLifeOps(player.value));
                break;
            }
            // CR 701.10e — as many counters of the kind as the object
            // already has: the count is read off the same object.
            case "doubleCounters": {
                const double = (target: EffectObjectSelector): EffectOp => ({
                    op: "counters",
                    action: "add",
                    counter: frame.counter,
                    target,
                    count: { counters: { of: target, type: frame.counter } },
                });
                if (isSwept(frame.subject)) {
                    const swept = sweepOps(
                        frame.subject,
                        site,
                        walk.targets,
                        double
                    );
                    if (!swept.ok) return swept;
                    ops.push(...swept.value);
                    break;
                }
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push(double(target.value));
                break;
            }
            // CR 122.1 — one counter of the kind leaves the source. Only the
            // source itself: a removal from another object is no printed form
            // here, and "If you do" reads the clamped count it reports.
            case "removeCounters": {
                // CR 122.1 — "remove all <kind> counters": as many as the
                // object carries, read off that same object as it resolves.
                if (frame.all === true) {
                    const strip = (target: EffectObjectSelector): EffectOp => ({
                        op: "counters",
                        action: "remove",
                        counter: frame.counter,
                        target,
                        count: {
                            counters: { of: target, type: frame.counter },
                        },
                    });
                    if (isSwept(frame.subject)) {
                        const swept = sweepOps(
                            frame.subject,
                            site,
                            walk.targets,
                            strip
                        );
                        if (!swept.ok) return swept;
                        ops.push(...swept.value);
                        break;
                    }
                    const whole = objectSelector(
                        frame.subject,
                        walk.targets,
                        site
                    );
                    if (!whole.ok) return whole;
                    if (
                        !("ref" in whole.value && whole.value.ref === "$source")
                    )
                        return unlowerable(
                            "every counter of a kind is removed from the source or a swept set only"
                        );
                    ops.push(strip(whole.value));
                    break;
                }
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                if (!("ref" in target.value && target.value.ref === "$source"))
                    return unlowerable(
                        "a counter removal is read from the source only"
                    );
                ops.push({
                    op: "counters",
                    action: "remove",
                    counter: frame.counter,
                    target: target.value,
                    count: 1,
                });
                break;
            }
            // CR 122.1 — one counter, its kind picked on resolution, leaves
            // the source or one announced target. A swept set is no printed
            // form.
            case "removeAnyCounter": {
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push({ op: "removeAnyCounter", target: target.value });
                break;
            }
            // CR 701.25a — look at the top N, any number into the graveyard,
            // the rest back on top in any order: `scryReorder` to the
            // graveyard.
            case "surveil": {
                if (frame.toHandAtMost === undefined) {
                    ops.push({
                        op: "scryReorder",
                        player: "controller",
                        count: frame.count,
                        destination: "graveyard",
                    });
                    break;
                }
                // CR 701.25a + CR 400.7j — "If you put a card with mana value
                // less than or equal to <amount> into your graveyard this way,
                // put that card into your hand": `bindAll` holds the card the
                // surveil put there, and its mana value is read off the
                // graveyard (CR 202.3). Nothing put there sums to 0 and the
                // move then finds no card (CR 609.3).
                const atMost = lowerAmount(frame.toHandAtMost, site);
                if (!atMost.ok) return atMost;
                const surveiled = walk.nextBind("surveiled");
                ops.push(
                    {
                        op: "scryReorder",
                        player: "controller",
                        count: frame.count,
                        destination: "graveyard",
                        bindAll: surveiled,
                    },
                    {
                        op: "if",
                        predicate: {
                            left: {
                                sum: {
                                    of: { ref: surveiled },
                                    read: "manaValue",
                                    zone: "graveyard",
                                    player: "controller",
                                },
                            },
                            op: "le",
                            right: atMost.value,
                        },
                        then: [
                            {
                                op: "moveZone",
                                cards: { ref: surveiled },
                                player: "controller",
                                from: "graveyard",
                                to: "hand",
                            },
                        ],
                    }
                );
                break;
            }
            // CR 701.9a — every card in the controller's hand, no choice: the
            // `discard` Op's whole-hand shape (Wheel of Fortune's encoding).
            case "discardHand":
                ops.push({ op: "discard", player: "controller" });
                break;
            // CR 701.20a — the hand is revealed first; CR 701.9a + CR 105.2 —
            // then ALL cards that are any of the victim's colours, read off
            // the cost snapshot (CR 608.2h). Only a cost that sacrificed
            // exactly the printed type wrote that snapshot.
            case "revealHandDiscardSacrificedColors": {
                const types = site.costSacrificeFilter?.types;
                const sacrificed =
                    types === undefined
                        ? []
                        : Array.isArray(types)
                          ? types
                          : [types];
                if (
                    sacrificed.length !== 1 ||
                    sacrificed[0] !== frame.sacrificedType
                )
                    return unlowerable(
                        `"the sacrificed ${frame.sacrificedType.toLowerCase()}" names no permanent this spell's additional cost sacrificed (CR 608.2h)`
                    );
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push(
                    { op: "reveal", player: player.value, zone: "hand" },
                    {
                        op: "discard",
                        player: player.value,
                        filter: { color: { sacrificed: { read: "colors" } } },
                    }
                );
                break;
            }
            // CR 107.1c — the nomination, bound for the sentence that reads
            // it back ("that number"); the assembly proved one follows.
            case "chooseNumber":
                ops.push({
                    op: "chooseNumber",
                    player: "controller",
                    prompt: "Choose a number.",
                    bind: CHOSEN_NUMBER_BINDING,
                });
                break;
            // CR 701.20a — the hand is revealed first; CR 701.9a + CR 202.3 —
            // then every nonland card whose mana value is the nominated one.
            case "revealHandDiscardChosenManaValue": {
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push(
                    { op: "reveal", player: player.value, zone: "hand" },
                    {
                        op: "discard",
                        player: player.value,
                        filter: {
                            excludeType: "Land",
                            manaValueEquals: { ref: CHOSEN_NUMBER_BINDING },
                        },
                    }
                );
                break;
            }
            // CR 608.2d — the owner announces the end as the effect applies:
            // an `optionChoice` raised to the owner of the one announced
            // permanent, each mode the move to one end (CR 400.3 — its
            // owner's library).
            case "ownerLibraryEndChoice": {
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                if (!("target" in target.value))
                    return unlowerable(
                        "the owner's choice reads one announced permanent"
                    );
                const announced = { target: target.value.target };
                ops.push({
                    op: "optionChoice",
                    player: { ownerOf: announced },
                    prompt: "Put it on the top or bottom of your library.",
                    modes: [
                        {
                            id: "top",
                            label: "Top of library",
                            effects: [
                                {
                                    op: "moveZone",
                                    target: announced,
                                    to: "library",
                                    position: 1,
                                },
                            ],
                        },
                        {
                            id: "bottom",
                            label: "Bottom of library",
                            effects: [
                                {
                                    op: "moveZone",
                                    target: announced,
                                    to: "library",
                                    position: "bottom",
                                },
                            ],
                        },
                    ],
                });
                break;
            }
            // CR 723.3a — "this permanent": a spell's own text has no
            // permanent to prepare. The Op's seam refuses a permanent with no
            // prepare spell or one already prepared.
            case "becomePrepared":
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to prepare"
                    );
                ops.push({ op: "becomePrepared", target: { ref: "$source" } });
                break;
            // CR 122.5 / 122.8 (issue #11428) — every counter of every kind.
            // "its / those counters" names the object whose departure fired
            // the trigger; only a departure head supplies it.
            case "moveCounters": {
                if (
                    frame.from === "departed" &&
                    site.antecedents?.departed !== true
                )
                    return unlowerable(
                        '"its counters" names a departed object only behind a leaves-the-battlefield head'
                    );
                const source =
                    frame.from === "departed"
                        ? lowered({ departed: true as const })
                        : objectSelector(frame.from, walk.targets, site);
                if (!source.ok) return source;
                const onto = objectSelector(frame.onto, walk.targets, site);
                if (!onto.ok) return onto;
                ops.push({
                    op: "moveCounters",
                    source: source.value,
                    onto: onto.value,
                });
                break;
            }
            // CR 613.1f (issue #2125) — one Op per keyword removed; an omitted
            // duration is INDEFINITE (CR 611.2a), so the field is omitted, not
            // written. A group's loss is the same Ops over ONE sweep (CR
            // 611.2c — one set, fixed at resolution, and a "target opponent"
            // announced once).
            case "loseAbility": {
                const keywordLoss = (
                    target: EffectObjectSelector
                ): EffectOp[] =>
                    frame.abilities.map((ability) => ({
                        op: "loseAbility",
                        target,
                        ability,
                        ...(frame.duration === undefined
                            ? {}
                            : { duration: durationSpec(frame.duration) }),
                    }));
                if (frame.subject.kind === "mass") {
                    const sweep = sweepOps(
                        frame.subject,
                        site,
                        walk.targets,
                        keywordLoss
                    );
                    if (!sweep.ok) return sweep;
                    ops.push(...sweep.value);
                    break;
                }
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push(...keywordLoss(target.value));
                break;
            }
            // CR 205.1b + CR 613.1d — one creature type added, indefinitely
            // (CR 611.2a). CR 205.3d — a creature type needs a creature.
            case "addSubtype": {
                const subject = frame.subject;
                if (
                    subject.kind === "target" &&
                    (subject.requirement.type !== "Creature" ||
                        (subject.requirement.zone !== undefined &&
                            subject.requirement.zone !== "battlefield"))
                )
                    return unlowerable(
                        "a creature type is added to a creature on the battlefield (CR 205.3d)"
                    );
                const target = objectSelector(subject, walk.targets, site);
                if (!target.ok) return target;
                // CR 205.3d — a land type needs a land.
                if (
                    frame.whileCounter !== undefined &&
                    walk.targets.requirements()[0]?.type !== "Land"
                )
                    return unlowerable(
                        "a land type is added to a land (CR 205.3d)"
                    );
                ops.push({
                    op: "addSubtype",
                    target: target.value,
                    subtype: frame.subtype,
                    ...(frame.whileCounter !== undefined
                        ? { whileCounter: frame.whileCounter }
                        : {}),
                });
                break;
            }
            // CR 612.1 + CR 613.1c (issue #2763) — one text change on a
            // permanent or a spell, for the printed duration or indefinitely
            // (CR 611.2a). The same allow-list as a colour change: a player
            // or a card in another zone has no text this Op reaches.
            case "changeText": {
                const target = colorChangeSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push({
                    op: "addTextChange",
                    target: target.value,
                    kinds: [...frame.kinds],
                    ...(frame.duration === undefined
                        ? {}
                        : { duration: durationSpec(frame.duration) }),
                });
                break;
            }
            // CR 205.1b + CR 613.1d (issue #3725) — one card type added,
            // keeping the object's own, for the printed duration or
            // indefinitely (CR 611.2a). A permanent on the battlefield only.
            case "addCardType": {
                const subject = frame.subject;
                if (
                    subject.kind === "target" &&
                    subject.requirement.zone !== undefined &&
                    subject.requirement.zone !== "battlefield"
                )
                    return unlowerable(
                        "a card type is added to a permanent on the battlefield (CR 205.1b)"
                    );
                const target = objectSelector(subject, walk.targets, site);
                if (!target.ok) return target;
                ops.push({
                    op: "addCardType",
                    target: target.value,
                    cardType: frame.cardType,
                    ...(frame.duration === undefined
                        ? {}
                        : { duration: durationSpec(frame.duration) }),
                });
                break;
            }
            // CR 701.26a + CR 701.26b + CR 608.2d — one announced target, the
            // direction picked on resolution. Precedent: Twiddle's modes.
            case "tapOrUntap": {
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push({
                    op: "optionChoice",
                    // A second announced target needs telling apart from the
                    // first: both prompts otherwise read the same.
                    prompt:
                        typeof target.value === "object" &&
                        "target" in target.value &&
                        target.value.target > 0
                            ? "Tap or untap the other target?"
                            : "Tap or untap the target?",
                    modes: (
                        [
                            ["tap", "Tap"],
                            ["untap", "Untap"],
                        ] as const
                    ).map(([action, label]) => ({
                        id: action,
                        label,
                        effects: [
                            {
                                op: "tapUntap" as const,
                                action,
                                target: target.value,
                            },
                        ],
                    })),
                });
                break;
            }
            // CR 701.65a — one Op per announced object: each is airbended, and
            // each card's own owner holds its permission.
            case "airbend": {
                const targets = objectSelectors(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!targets.ok) return targets;
                for (const target of targets.value)
                    ops.push({ op: "airbend", target });
                break;
            }
            // CR 709.5f — unlock a locked half of the announced permanent.
            case "unlockHalf": {
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push({ op: "unlockHalf", target: target.value });
                break;
            }
            // CR 709.5f/5g — lock an unlocked half or unlock a locked one: the
            // controller picks the action, then the half.
            case "lockOrUnlockHalf": {
                const target = objectSelector(
                    frame.subject,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                ops.push({
                    op: "optionChoice",
                    prompt: "Lock or unlock a door.",
                    modes: [
                        {
                            id: "lock",
                            label: "Lock a door",
                            effects: [{ op: "lockHalf", target: target.value }],
                        },
                        {
                            id: "unlock",
                            label: "Unlock a door",
                            effects: [
                                { op: "unlockHalf", target: target.value },
                            ],
                        },
                    ],
                });
                break;
            }
            // CR 701.66a — the keyword action's whole composition on the land
            // it announces; the count is read with every slot allocated.
            case "earthbend": {
                const land = objectSelector(frame.subject, walk.targets, site);
                if (!land.ok) return land;
                const count = lowerLifeAmount(frame.count, walk, site);
                if (!count.ok) return count;
                ops.push(...earthbendOps(count.value, land.value));
                break;
            }
            // CR 701.27a / 701.27g — "this permanent" turns over; a spell's own
            // text has no permanent to transform. The engine's `transform`
            // primitive ignores a permanent that already transformed since
            // the ability was put on the stack.
            case "transform":
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to transform"
                    );
                ops.push({ op: "transform", target: { ref: "$source" } });
                break;
            // CR 701.26b — the source untaps; a spell has no permanent.
            case "untapSelf":
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to untap"
                    );
                ops.push({
                    op: "tapUntap",
                    action: "untap",
                    target: { ref: "$source" },
                });
                break;
            // CR 701.50a — the controller draws, then discards a card of
            // their choice; a nonland discard puts a +1/+1 counter on the
            // source. A spell has no permanent to connive.
            case "conniveSelf": {
                if (site.resolvingSpell === true)
                    return unlowerable(
                        "only a permanent's ability has a permanent to connive"
                    );
                const bind = walk.nextBind("connived");
                ops.push(
                    { op: "draw", player: "controller", count: 1 },
                    {
                        op: "choice",
                        kind: "choose-hand-card",
                        player: "controller",
                        zone: "hand",
                        count: 1,
                        prompt: "Connive: discard a card.",
                        bind,
                    },
                    {
                        op: "discard",
                        player: "controller",
                        cards: { ref: bind },
                    },
                    {
                        op: "if",
                        predicate: {
                            picksMatchFilter: { ref: bind },
                            player: "controller",
                            filter: { excludeType: "Land" },
                        },
                        then: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    }
                );
                break;
            }
            case "exileReturnTransformed": {
                const flip = lowerExileReturnTransformed(frame, walk, site);
                if (!flip.ok) return flip;
                ops.push(flip.value);
                break;
            }
            // CR 701.20a + CR 400.7 — the walk, every revealed card (the one
            // that ended it included) to one zone: `revealUntilMatch` with the
            // match and the rest sent to the same place. A library with no
            // match is revealed whole and all of it goes there; drawing from
            // the emptied library is what loses the game, later (CR 704.5b).
            case "revealUntilToZone": {
                // CR 102.2 — in a two-player game "each opponent" is the one
                // other player.
                const player =
                    frame.player.kind === "each-opponent"
                        ? lowered<EffectPlayerRef>("opponent")
                        : frame.player.kind === "acted-on-controller"
                          ? lowerActedOnController(frame.player.noun, walk)
                          : playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push({
                    op: "revealUntilMatch",
                    player: player.value,
                    filter: frame.filter,
                    ...(frame.count > 1 ? { matchCount: frame.count } : {}),
                    match: frame.to,
                    rest: frame.to,
                });
                break;
            }
            // CR 122.1 — a counter kind a player holds, added to that player.
            case "playerCounters": {
                const player = playerRef(frame.player, walk.targets, site);
                if (!player.ok) return player;
                ops.push({
                    op: "addPlayerCounter",
                    player: player.value,
                    counter: frame.counter,
                    amount: frame.count,
                });
                break;
            }
            // CR 504.1 — the controller's draw step of this turn is skipped.
            case "skipDrawStepThisTurn":
                ops.push({ op: "skipDrawStepThisTurn", player: "controller" });
                break;
            // CR 305.2 + CR 514.2 — `count` more land plays for the
            // controller, until CLEANUP.
            case "grantExtraLandDrops":
                ops.push({
                    op: "grantExtraLandDrops",
                    player: "controller",
                    count: frame.count,
                });
                break;
            // CR 615.1a — the game-wide combat shield: turn-scoped by
            // construction, so the Op carries no duration and names nothing.
            case "preventAllCombatDamage":
                ops.push({ op: "preventDamage", mode: "all-combat" });
                break;
            // CR 615.7 + CR 601.2d — the divided shield: the one announced
            // group carries the budget (`divideAsChosen`, kind "prevent"),
            // and the Op's `total` mirrors it, as the engine requires.
            case "preventNextDamageDivided": {
                const index = walk.targets.allocate(
                    dividedPreventionGroup(frame.amount)
                );
                if (!index.ok) return index;
                ops.push(dividedPreventionOp(frame.amount));
                break;
            }
            // CR 400.11b + CR 514.2 — one play of a card the controller owns
            // from outside the game, until CLEANUP.
            case "grantOutsideGamePlays":
                ops.push({
                    op: "grantOutsideGamePlays",
                    player: "controller",
                    count: 1,
                });
                break;
            // CR 601.3b — the controller may cast spells of that card type as
            // though they had flash; the Op owns the "until your next turn"
            // boundary (`advanceTurn`).
            case "grantCastTiming":
                ops.push({
                    op: "grantCastTiming",
                    player: "controller",
                    cardTypes: [frame.cardType],
                });
                break;
            // CR 707.2 + CR 111.1 — the controller creates the token.
            case "copyToken": {
                const source = objectSelector(frame.source, walk.targets, site);
                if (!source.ok) return source;
                const copy: Extract<EffectOp, { op: "createTokenCopy" }> = {
                    op: "createTokenCopy",
                    source: source.value,
                    controller: "controller",
                };
                // CR 707.9b — the copiable P/T the "except" overrides.
                if (frame.except !== undefined)
                    copy.except = {
                        basePower: frame.except.power,
                        baseToughness: frame.except.toughness,
                    };
                if (frame.count?.kind === "announced-x") {
                    // CR 107.3 — the count is the spell's own announced X.
                    const x = lowerAmount({ kind: "x" }, site);
                    if (!x.ok) return x;
                    copy.count = x.value;
                }
                ops.push(copy);
                // CR 111.1 + CR 608.2h — ONE token is the object a later
                // "it" of this effect names ("Sacrifice it at the beginning
                // of the next end step"); the Op's `bind` names only the last
                // of several, so more name none. What it copies decides its
                // types (CR 707.2), unknown here, so it is never "that
                // creature".
                if (frame.count === undefined)
                    walk.introduced = {
                        op: copy,
                        creature: false,
                        token: true,
                        slots: walk.targets.requirements().length,
                    };
                break;
            }
            // CR 608.2d + CR 707.2 — the controller picks one of their own
            // permanents as the effect applies (nothing is announced), then
            // creates a token copying it. The pick is routed through
            // `forEach { set: "bound" }`: a `choice` Op's `bind` holds the raw
            // picks, while `createTokenCopy.source` wants a snapshot ref.
            case "copyTokenOfChosen": {
                const bind = walk.nextBind("chosen");
                ops.push(
                    {
                        op: "choice",
                        kind: "choose-permanents",
                        player: "controller",
                        zone: "battlefield",
                        filter: frame.filter,
                        count: 1,
                        prompt: frame.prompt,
                        bind,
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: bind },
                        effects: [
                            {
                                op: "createTokenCopy",
                                source: { ref: "$each" },
                                controller: "controller",
                            },
                        ],
                    }
                );
                break;
            }
            // CR 608.2d + CR 205.2a — the controller picks one printed card
            // type as the effect applies; CR 701.8a — every permanent of that
            // type is destroyed, whoever controls it. One `optionChoice` mode
            // per type, each a destroy sweep (the `colorChoiceModes` shape).
            case "destroyAllOfChosenCardType": {
                ops.push({
                    op: "optionChoice",
                    prompt: `${frame.prompt} (${site.selfName}).`,
                    modes: frame.types.map((type) => ({
                        id: type,
                        label: type,
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    filter: { type },
                                },
                                effects: [
                                    { op: "destroy", target: { ref: "$each" } },
                                ],
                            },
                        ],
                    })),
                });
                break;
            }
            // CR 707.2 + CR 611.2a — the recipient is announced (or is the
            // source) BEFORE the copied object, so its slot comes first.
            case "becomeCopy": {
                const target = objectSelector(
                    frame.recipient,
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                // CR 607.2a — the linked exile pile, narrowed to the printed
                // card type, is read at resolution: no slot.
                const source =
                    frame.source.kind === "linked-exile"
                        ? lowered({
                              exiledWithSource: true as const,
                              types: [...frame.source.types],
                          })
                        : objectSelector(frame.source, walk.targets, site);
                if (!source.ok) return source;
                ops.push({
                    op: "becomeCopy",
                    target: target.value,
                    source: source.value,
                    ...(frame.duration === undefined
                        ? {}
                        : { duration: durationSpec(frame.duration) }),
                    // CR 611.2b — while the source stays attached to it.
                    ...(frame.whileAttached
                        ? { forAsLongAs: "source-remains-attached" as const }
                        : {}),
                });
                break;
            }
            // CR 601.2 + CR 400.7 — the announced graveyard card may be cast
            // this turn; the folded rider exiles it as it leaves the stack.
            case "grantCastFromGraveyard": {
                const card = objectSelector(
                    frame.card,
                    walk.targets,
                    site,
                    "zone-change"
                );
                if (!card.ok) return card;
                ops.push({
                    op: "grantCastFromGraveyard",
                    card: card.value,
                    player: "controller",
                    window: "this-turn",
                    ...(frame.exilesOnResolve ? { exilesOnResolve: true } : {}),
                });
                break;
            }
            // CR 601.3 + CR 611.2c — the cards of the type in the controller's
            // graveyard as this resolves, each permitted this turn.
            case "grantCastEachFromGraveyard":
                ops.push({
                    op: "forEach",
                    select: {
                        set: "graveyard",
                        controller: "controller",
                        filter: { type: frame.cardType },
                    },
                    effects: [
                        {
                            op: "grantCastFromGraveyard",
                            card: { ref: "$each" },
                            player: "controller",
                            window: "this-turn",
                        },
                    ],
                });
                break;
            // CR 608.2g + CR 118.9 — the announced graveyard card is offered
            // during this resolution, its mana cost waived; the folded rider
            // exiles it as it leaves the stack (CR 614.1a).
            case "castDuringResolution": {
                const card = objectSelector(
                    frame.card,
                    walk.targets,
                    site,
                    "zone-change"
                );
                if (!card.ok) return card;
                ops.push({
                    op: "castDuringResolution",
                    card: card.value,
                    player: "controller",
                    source: "graveyard",
                    free: true,
                    ...(frame.exilesOnResolve ? { exilesOnResolve: true } : {}),
                });
                break;
            }
            // CR 701.21a + CR 608.2b + CR 400.7 — the two announced targets
            // of a swap, acted on together only when both are still legal.
            case "sacrificeAndReturn": {
                const sacrificed = objectSelector(
                    frame.sacrificed,
                    walk.targets,
                    site
                );
                if (!sacrificed.ok) return sacrificed;
                const returned = objectSelector(
                    frame.returned,
                    walk.targets,
                    site,
                    "zone-change"
                );
                if (!returned.ok) return returned;
                if (
                    !("target" in sacrificed.value) ||
                    !("target" in returned.value)
                )
                    return unlowerable("a swap acts on two announced targets");
                ops.push({
                    op: "sacrificeAndReturn",
                    sacrificed: sacrificed.value,
                    returned: returned.value,
                });
                break;
            }
            // CR 115.1 + CR 601.2c — targets announced and nothing done to
            // them yet: their slots are taken here, in printed order, for the
            // later sentences that name them by descriptor.
            case "announceTargets": {
                for (const target of frame.targets) {
                    const announced = selectorsFor(
                        target,
                        walk.targets,
                        false,
                        "battlefield",
                        site
                    );
                    if (!announced.ok) return announced;
                }
                break;
            }
            // CR 603.7a + CR 700.4 — the dies watch on the ONE creature
            // announced before it ("it", CR 608.2h). Its body runs once, when
            // the creature dies, and creates the end-step return of the card
            // it became in the graveyard (CR 400.7e), captured now by the
            // watch's own id; gone from the graveyard by the end step, the
            // return does nothing (CR 603.7c). CR 122.6 — the counter is one
            // the card enters with, not one put on afterwards.
            case "returnWhenDiesAtNextEndStep": {
                const watched = objectSelector(
                    { kind: "announced-pronoun" },
                    walk.targets,
                    site
                );
                if (!watched.ok) return watched;
                const back =
                    "Return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.";
                ops.push({
                    op: "delayedTrigger",
                    timing: "dies",
                    oracleText: `When it dies this turn, ${back.charAt(0).toLowerCase()}${back.slice(1)}`,
                    watch: watched.value,
                    capture: { $captured: watched.value },
                    effects: [
                        {
                            op: "delayedTrigger",
                            timing: "next-end-step",
                            oracleText: back,
                            capture: { $c: { ref: "$captured" } },
                            effects: [
                                {
                                    op: "moveZone",
                                    target: { ref: "$c" },
                                    from: "graveyard",
                                    to: "battlefield",
                                    entersWithCounters: { "+1/+1": 1 },
                                },
                            ],
                        },
                    ],
                });
                break;
            }
            // CR 603.7a + CR 603.7b — the watch follows one object, and its body
            // reads the creature that dealt the damage off the live event. CR
            // 400.7 — the return reads the card the exile bound, so a creature
            // already gone when the trigger resolves returns nothing.
            case "blinkOnCombatDamageThisTurn": {
                const requirements = walk.targets.requirements();
                if (
                    requirements.length !== 1 ||
                    requirements[0]!.type !== "Creature" ||
                    requirements[0]!.count !== 1
                )
                    return unlowerable(
                        '"that creature" names one announced target creature'
                    );
                const watched = objectSelector(
                    { kind: "announced-pronoun" },
                    walk.targets,
                    site
                );
                if (!watched.ok) return watched;
                ops.push({
                    op: "delayedTrigger",
                    timing: "this-turn-watched-creature-deals-combat-damage",
                    oracleText:
                        "Whenever that creature deals combat damage this turn, you may exile it. If you do, return it to the battlefield under its owner's control.",
                    watch: watched.value,
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Exile it? If you do, return it to the battlefield under its owner's control.",
                            bind: "$may",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may" },
                            then: [
                                {
                                    op: "exile",
                                    target: { ref: "$event.damageSource" },
                                    bind: "$exiled",
                                },
                                {
                                    op: "moveZone",
                                    target: { ref: "$exiled" },
                                    from: "exile",
                                    to: "battlefield",
                                },
                            ],
                        },
                    ],
                });
                break;
            }
            // CR 601.2c + CR 608.2d — the pair and the pick between the two.
            case "chooseOneOfPair": {
                const pair = lowerSameControllerPair(frame.fate, walk.targets);
                if (!pair.ok) return pair;
                ops.push(...pair.value);
                break;
            }
            // CR 701.42a — the holder is the Op's own source, never a field.
            case "meld":
                ops.push({
                    op: "meld",
                    partner: {
                        type: frame.partnerType,
                        name: frame.partnerName,
                    },
                });
                break;
            // CR 601.2f — `SpellFilter` has no controller: the Op's `player`
            // says whose spells these are.
            case "reduceSpellCostThisTurn": {
                const { types, subtypes, colors, excludeTypes } = frame.filter;
                ops.push({
                    op: "reduceSpellCostThisTurn",
                    player: "controller",
                    amount: { X: frame.amount },
                    filter: {
                        ...(types ? { types: [...types] } : {}),
                        ...(subtypes ? { subtypes: [...subtypes] } : {}),
                        ...(colors ? { colors: [...colors] } : {}),
                        ...(excludeTypes
                            ? { excludeTypes: [...excludeTypes] }
                            : {}),
                    },
                });
                break;
            }
            case "bringFromOutsideGame":
                ops.push({
                    op: "bringFromOutsideGame",
                    player: "controller",
                    filter: frame.filter,
                    prompt: `Reveal ${frame.phrase} you own from outside the game.`,
                });
                break;
            // CR 112.2 — the announced spell moves to the resolving controller.
            case "gainControlOfSpell": {
                const target = spellSelector(
                    { kind: "target", requirement: frame.requirement },
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                if ("ref" in target.value)
                    return unlowerable("gain control names an announced spell");
                ops.push({
                    op: "gainControlOfSpell",
                    target: target.value,
                    controller: "controller",
                });
                break;
            }
            // CR 707.10 + CR 707.10c — the announced spell is copied under
            // the resolving controller's control, its controller offered new
            // targets. The copy that keeps its targets has no fixture.
            case "copyTargetSpell": {
                if (frame.newTargets !== true)
                    return unlowerable(
                        "a copy of a target spell is read only with its new-targets offer"
                    );
                const target = spellSelector(
                    { kind: "target", requirement: frame.requirement },
                    walk.targets,
                    site
                );
                if (!target.ok) return target;
                if ("ref" in target.value)
                    return unlowerable("a copy names an announced spell");
                ops.push({
                    op: "copySpell",
                    target: target.value,
                    newTargets: true,
                });
                break;
            }
            // CR 603.7b — the delayed body copies the spell the cast event
            // names (CR 707.10); only the form with the offer has a fixture.
            case "copyNextCast":
                if (frame.newTargets !== true)
                    return unlowerable(
                        "a next-cast copy is read only with its new-targets offer"
                    );
                ops.push({
                    op: "delayedTrigger",
                    timing: "this-turn-next-instant-sorcery-cast",
                    oracleText:
                        "When you next cast an instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy.",
                    effects: [
                        {
                            op: "copySpell",
                            target: { ref: "$event.spell" },
                            newTargets: true,
                        },
                    ],
                });
                break;
            // CR 603.7d — the source of the ability is the resolving spell,
            // whose card the fired ability still deals its damage from. A
            // permanent's ability would name a permanent as its source, which
            // the body does not carry across: refused.
            case "untilNextTurnEndCastTrigger": {
                if (site.resolvingSpell !== true)
                    return unlowerable(
                        "a cast watch is created only by a resolving spell"
                    );
                // CR 603.3d — its targets are announced at each firing, on the
                // delayed ability's own slots, never on the spell's.
                const inner = walk.reflexive();
                const body = lowerSentence(frame.effect, inner, site);
                if (!body.ok) return body;
                const requirements = inner.targets.requirements();
                if (requirements.length !== 1)
                    return unlowerable(
                        "a cast watch announces one target group"
                    );
                ops.push({
                    op: "delayedTrigger",
                    timing: "until-end-of-your-next-turn-spell-cast",
                    oracleText: `${frame.text.split(SELF_MARKER).join(site.selfName)}.`,
                    targetRequirement: requirements[0]!,
                    effects: body.value,
                });
                break;
            }
            case "createThisTurnTrigger": {
                const created = lowerThisTurnTrigger(frame, walk.targets, site);
                if (!created.ok) return created;
                ops.push(...created.value);
                break;
            }
            case "chooseNewTargetsForCopy":
                return unlowerable(
                    '"new targets for the copy" follows no copy of a target spell'
                );
            // CR 205.1a + CR 613.4b + CR 113.1a — a level-ladder rung: the
            // source's creature types are replaced, its base P/T set and each
            // quoted ability granted, all with no duration (CR 611.2a).
            case "becomeSubtypes": {
                const read = lowerBecomeSubtypes(frame, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            case "loseAllAbilities": {
                const read = lowerLoseAllAbilities(frame, walk.targets, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            case "setBasePT": {
                const read = lowerSetBasePT(frame, walk.targets, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            case "grantQuotedAbility": {
                const read = lowerGrantQuotedAbility(frame, walk.targets, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            case "becomeCardType": {
                const read = lowerBecomeCardType(frame, site);
                if (!read.ok) return read;
                ops.push(...read.value);
                break;
            }
            // CR 115.7d — "it" reads the one spell announced before it. No
            // "may" gate: declining the offer leaves the targets unchanged.
            case "chooseNewTargets": {
                const announced = walk.targets.requirements();
                if (announced.length !== 1 || announced[0]!.type !== "spell")
                    return unlowerable(
                        '"new targets for it" names one announced spell'
                    );
                ops.push({
                    op: "retarget",
                    target: { target: 0 },
                    chooseNew: true,
                });
                break;
            }
        }
    }
    if (voted !== null)
        return unlowerable("a vote decides nothing no later frame acts on");
    if (sentence.exiledOffer !== undefined) {
        const offer = lowerExiledCardOffer(sentence, found, walk, site);
        if (!offer.ok) return offer;
        ops.push(...offer.value);
    }
    if (sentence.then === undefined) return lowered(ops);
    if (
        sentence.reflexiveThisWay !== undefined &&
        sentence.reflexive !== undefined
    )
        return lowerDiscardedThisWay(
            ops,
            {
                then: sentence.then,
                reflexive: sentence.reflexive,
                followers: sentence.reflexiveFollowers,
                thisWay: sentence.reflexiveThisWay,
            },
            walk,
            site
        );
    // CR 118.12 — "If you do" behind the chain: the gated effect runs on the
    // EVIDENCE the sacrifice left (the bind of the Op that moved something;
    // an empty bind — the source already gone, nothing picked — fails the
    // gate, CR 118.3), never on the instruction alone.
    const sacrificed =
        sentence.reflexive === undefined
            ? null
            : paidEvidence(ops, walk, "sacrificed");
    const inner =
        sentence.reflexive === undefined
            ? gatedSentence(sentence.then, walk, site)
            : lowerReflexive(
                  sentence.reflexive,
                  sentence.then,
                  sentence.reflexiveFollowers,
                  walk,
                  site,
                  sacrificed === null
                      ? {}
                      : sacrificedObject(sacrificed.ops, sacrificed.bind)
              );
    if (!inner.ok) return inner;
    if (sentence.reflexive !== undefined && alwaysCarriedOut(ops, walk))
        return lowered([...ops, ...inner.value]);
    // CR 118.12 — "Otherwise, <effect>": the cost was not paid (nothing could
    // be picked, or the source was already gone), so the other branch runs.
    const otherwise =
        sentence.thenOtherwise === undefined
            ? undefined
            : gatedSentence(sentence.thenOtherwise, walk, site);
    if (otherwise !== undefined && !otherwise.ok) return otherwise;
    const elseBranch = otherwise === undefined ? {} : { else: otherwise.value };
    // CR 118.12 + CR 122.1 — a counter removal pays by the count it removed.
    const removal = removedCountersEvidence(ops, walk);
    if (removal !== null)
        return lowered([
            ...removal.ops,
            {
                op: "if",
                predicate: removal.predicate,
                then: inner.value,
                ...elseBranch,
            },
        ]);
    const evidence = sacrificed ?? paidEvidence(ops, walk, "sacrificed");
    // CR 603.12 — "When you do" names the LAST instruction, so an earlier
    // move is no evidence of it.
    if (
        sentence.reflexive !== undefined &&
        evidence !== null &&
        (evidence.ops[evidence.ops.length - 1] as { bind?: string }).bind !==
            evidence.bind
    )
        return unlowerable(
            '"When you do" follows an instruction that leaves no evidence it was done (CR 603.12)'
        );
    if (evidence === null) {
        const acted = pickActedOn(ops);
        if (acted === null || acted.needs !== undefined)
            return unlowerable(
                '"If you do" follows a chain that leaves no evidence it was done (CR 118.12)'
            );
        return lowered([
            ...ops,
            {
                op: "if",
                predicate: { picksNonEmpty: { ref: acted.bind } },
                then: inner.value,
                ...elseBranch,
            },
        ]);
    }
    return lowered([
        ...evidence.ops,
        {
            op: "if",
            predicate: {
                boundMatchesFilter: { ref: evidence.bind },
                filter: {},
            },
            then: inner.value,
            ...elseBranch,
        },
    ]);
}

/**
 * CR 701.23a + CR 701.23b + CR 201.2a — the three-zone search for the cards
 * sharing one name, every find exiled: a `choice` per zone, all three made
 * before anything moves (so the name stays readable), then the `moveZone` of
 * each zone's finds. "any number of" never compels a find; "all" compels it in
 * the graveyard, a public zone — there the sweep is a filtered `moveZone` with
 * no pick — while the hand and the library stay optional picks, the name being
 * a stated quality of a hidden zone's search (CR 701.23b, Splinter's example).
 * The name is the "Choose a card name." pick (CR 201.4) or the card the chain
 * exiled before; "its owner" is that card's owner. The folded tail: the
 * searched player shuffles (CR 701.24a), then draws one card per card the
 * HAND search exiled (CR 121.1).
 */
function lowerSearchZonesForName(
    frame: Extract<FrameIR, { frame: "searchZonesForName" }>,
    exiledPick: { bind: string; owner: EffectPlayerRef } | null,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    let player: EffectPlayerRef;
    let nameRef: string;
    if (frame.name === "exiled-card") {
        if (exiledPick === null || frame.player.kind !== "its-owner")
            return unlowerable(
                '"its owner\'s graveyard, hand, and library" follows no card the chain exiled'
            );
        player = exiledPick.owner;
        nameRef = exiledPick.bind;
    } else {
        if (frame.player.kind !== "player")
            return unlowerable('"its owner" names no exiled card');
        const ref = playerRef(frame.player.ref, walk.targets, site);
        if (!ref.ok) return ref;
        player = ref.value;
        nameRef = NAMED_CARD_BINDING;
    }
    const filter: EffectCardFilter = { name: { ref: nameRef } };
    const any = { min: 0, max: ANY_NUMBER };
    const fromGraveyard = frame.all ? null : walk.nextBind("fromGraveyard");
    const fromHand = walk.nextBind("fromHand");
    const fromLibrary = walk.nextBind("fromLibrary");
    const ops: EffectOp[] = [];
    if (fromGraveyard !== null)
        ops.push({
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            zoneOwnerId: player,
            filter,
            count: any,
            prompt: "Exile any number of cards with that name from the graveyard.",
            bind: fromGraveyard,
        });
    ops.push(
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            zoneOwnerId: player,
            filter,
            count: any,
            prompt: "Exile any number of cards with that name from the hand.",
            bind: fromHand,
        },
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            zoneOwnerId: player,
            filter,
            count: any,
            prompt: "Exile any number of cards with that name from the library.",
            bind: fromLibrary,
        },
        fromGraveyard === null
            ? {
                  op: "moveZone",
                  player,
                  fromZones: ["graveyard"],
                  filter,
                  to: "exile",
              }
            : {
                  op: "moveZone",
                  cards: { ref: fromGraveyard },
                  player,
                  from: "graveyard",
                  to: "exile",
              },
        {
            op: "moveZone",
            cards: { ref: fromHand },
            player,
            from: "hand",
            to: "exile",
        },
        {
            op: "moveZone",
            cards: { ref: fromLibrary },
            player,
            from: "library",
            to: "exile",
        }
    );
    if (frame.drawPerHandExile === true && frame.shuffle !== true)
        return unlowerable(
            "a draw per card exiled from a hand follows no shuffle"
        );
    if (frame.shuffle === true)
        ops.push({ op: "libraryLook", action: "shuffle", player });
    if (frame.drawPerHandExile === true)
        ops.push({
            op: "draw",
            player,
            count: { setSize: { of: { ref: fromHand } } },
        });
    return lowered(ops);
}

/** What an action on picked objects left: see `pickActedOn`. */
interface ActedOnPick {
    /** The pick; empty when there was nothing to act on. */
    readonly bind: string;
    /** CR 118.3 — what must hold for the action to be offered at all: a pick
     *  of several is paid in full or not at all. */
    readonly needs?: EffectPredicate;
}

/**
 * CR 118.12 — the evidence an action on objects the controller picks leaves:
 * the ops are the pick and the one thing done to it — a permanent of theirs
 * returned to its owner's hand, tapped or given counters ("Blight 2"), or a
 * card moved out of a zone. A pick that found nothing is a cost not paid.
 * `null` for any other shape.
 */
function pickActedOn(ops: readonly EffectOp[]): ActedOnPick | null {
    const pick = ops[ops.length - 2];
    const move = ops[ops.length - 1];
    if (pick?.op !== "choice" || typeof pick.count !== "number") return null;
    const one = pick.count === 1;
    if (move?.op === "moveZone" && "cards" in move)
        return one && move.cards.ref === pick.bind ? { bind: pick.bind } : null;
    if (pick.kind !== "choose-permanents" || move?.op !== "forEach")
        return null;
    const select = move.select as { set?: unknown; ref?: unknown };
    const body = move.effects[0];
    if (
        select.set !== "bound" ||
        select.ref !== pick.bind ||
        move.effects.length !== 1
    )
        return null;
    if (one)
        return (body?.op === "moveZone" && body.to === "hand") ||
            // CR 701.68a — blight: one creature took the counters.
            (body?.op === "counters" && body.action === "add") ||
            isTapOfUntapped(pick, body)
            ? { bind: pick.bind }
            : null;
    return isTapOfUntapped(pick, body) && pick.filter !== undefined
        ? {
              bind: pick.bind,
              needs: {
                  left: {
                      count: {
                          zone: "battlefield",
                          controller: "controller",
                          filter: pick.filter,
                      },
                  },
                  op: "ge",
                  right: pick.count,
              },
          }
        : null;
}

/** CR 701.26a — the pick is of untapped permanents, so tapping them happens. */
function isTapOfUntapped(
    pick: Extract<EffectOp, { op: "choice" }>,
    body: EffectOp | undefined
): boolean {
    return (
        body?.op === "tapUntap" &&
        body.action === "tap" &&
        pick.filter?.tapped === false
    );
}

/** CR 701.61a — the sentence is the bare keyword action "forage". */
function isForageSentence(effect: EffectSentenceIR): boolean {
    return (
        effect.kind === undefined &&
        effect.frames.length === 1 &&
        effect.frames[0]!.frame === "forage"
    );
}

/**
 * CR 701.61a + CR 118.12 + CR 603.12 — "you may forage. If you do, <effect>"
 * / "… When you do, <effect>": the `forage` Op asks whether and how (its
 * `optional` decline is the "may", so no cost-free `mayPay` precedes it) and
 * binds whether the controller foraged — the evidence the gated sentence, or
 * the reflexive ability, reads. With nothing behind it ("At the beginning of
 * combat on your turn, you may forage.") the action is the whole effect.
 */
function lowerOptionalForage(
    sentence: Extract<EffectSentenceIR, { kind: "optional" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const bind = walk.nextBind("foraged");
    const forage: EffectOp = {
        op: "forage",
        player: "controller",
        optional: true,
        bind,
    };
    if (sentence.then === undefined) return lowered([forage]);
    const gated =
        sentence.reflexive === undefined
            ? gatedSentence(sentence.then, walk, site)
            : lowerReflexive(
                  sentence.reflexive,
                  sentence.then,
                  sentence.reflexiveFollowers,
                  walk,
                  site
              );
    if (!gated.ok) return gated;
    return lowered([
        forage,
        { op: "if", predicate: { binding: bind }, then: gated.value },
    ]);
}

/**
 * CR 608.2d — "Target opponent may draw a card": the announced player makes
 * the choice as the effect is applied, and declining does nothing. A
 * cost-free `mayPay` asked of that player, whose bind gates the draw; the
 * chooser is the SAME slot the inner draw announced, so the player is
 * targeted once (CR 115.1).
 */
function lowerTargetPlayerOptional(
    sentence: Extract<EffectSentenceIR, { kind: "optional" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (sentence.effect.kind !== "draw" || sentence.then !== undefined)
        return unlowerable(
            "an announced player's option is read only over that player's own draw"
        );
    const inner = gatedSentence(sentence.effect, walk, site);
    if (!inner.ok) return inner;
    const draw = inner.value[0];
    if (inner.value.length !== 1 || draw?.op !== "draw")
        return unlowerable("an announced player's option gates one draw");
    const bind = walk.nextBind("may");
    return lowered([
        {
            op: "mayPay",
            player: draw.player,
            prompt: `${capitalise(sentence.clause)}?`,
            bind,
        },
        { op: "if", predicate: { binding: bind }, then: [draw] },
    ]);
}

/**
 * CR 701.21a + CR 118.12 + CR 707.10 — "Then that permanent's controller may
 * sacrifice a land of their choice. If the player does, they may copy this
 * spell and may choose a new target for that copy."
 *
 * The acted-on object's controller pays a sacrifice as a `mayPay` PERMANENT
 * cost leg; declining it, or having no such permanent, leaves the bind false
 * and the gated copy undone. The player is the snapshot read of the object the
 * sentence before removed (CR 608.2h) and is also the "they" the copy is
 * offered to, as a second, cost-free decision (CR 707.10 — "may copy").
 */
function lowerOptionalSacrificeByActedOn(
    sentence: Extract<EffectSentenceIR, { kind: "optional" }>,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    const { player, effect, then } = sentence;
    const frame =
        effect.kind === undefined && effect.frames.length === 1
            ? effect.frames[0]!
            : null;
    const copies =
        then !== undefined &&
        then.kind === undefined &&
        then.frames.length === 1 &&
        then.frames[0]!.frame === "copySpell";
    if (
        player?.kind !== "acted-on-controller" ||
        frame === null ||
        frame.frame !== "sacrifice" ||
        frame.object.kind !== "chosen" ||
        frame.object.count.kind !== "fixed" ||
        frame.object.count.value !== 1 ||
        frame.object.superlative !== undefined ||
        !copies
    )
        return unlowerable(
            "a player other than the controller may sacrifice one chosen permanent only to gate a copy of this spell"
        );
    const types = frame.object.filter.type;
    if (types === undefined || Object.keys(frame.object.filter).length !== 1)
        return unlowerable(
            "the sacrificed permanent is described by its card type alone"
        );
    const who = lowerActedOnController(player.noun, walk);
    if (!who.ok) return who;
    const paid = walk.nextBind("paid");
    const copy = walk.nextBind("copy");
    return lowered([
        {
            op: "mayPay",
            player: who.value,
            cost: {
                permanent: {
                    action: "sacrifice",
                    filter: { types },
                    count: 1,
                },
            },
            prompt: `${sentence.clause}?`,
            bind: paid,
        },
        {
            op: "if",
            predicate: { binding: paid },
            then: [
                {
                    op: "mayPay",
                    player: who.value,
                    prompt: "They may copy this spell and may choose a new target for that copy?",
                    bind: copy,
                },
                {
                    op: "if",
                    predicate: { binding: copy },
                    then: [{ op: "copyResolvingSpell", player: who.value }],
                },
            ],
        },
    ]);
}

/**
 * CR 701.9a + CR 118.12a — the `discard` frame: "discard N cards unless you
 * discard a creature card" MEANS "you may discard a creature card; if you
 * don't, discard N cards". The typed discard is a `mayPay` HAND cost leg
 * (ADR 0079) — a hand with no card of the type cannot pay it, so the bind
 * stays false — and the declined branch is the loot's `choose-hand-card` /
 * `discard` pair, the controller's own choice (CR 701.9b). Declining with a
 * card of the type in hand is legal: the two discarded cards may include one.
 */
function lowerDiscardFrame(
    frame: Extract<FrameIR, { frame: "discard" }>,
    walk: SentenceWalk
): EffectOp[] {
    const paid = walk.nextBind("may");
    const chosen = walk.nextBind("discard");
    const many =
        frame.count === 1 ? "a card" : `${countWord(frame.count)} cards`;
    return [
        {
            op: "mayPay",
            player: "controller",
            cost: lowerUnlessPayment(frame.unless),
            prompt: `Discard ${frame.unless.object} instead of ${many}?`,
            bind: paid,
        },
        {
            op: "if",
            predicate: { not: { binding: paid } },
            then: [
                {
                    op: "choice",
                    kind: "choose-hand-card",
                    player: "controller",
                    zone: "hand",
                    count: frame.count,
                    prompt: `Discard ${many}.`,
                    bind: chosen,
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: chosen },
                },
            ],
        },
    ];
}

/**
 * CR 701.21a — the `sacrifice` frame, one of two shapes:
 *
 *  - a NAMED permanent (the source, the pronoun for it): one `sacrifice` Op on the object selector; with the CR
 *    118.12a rider, the `mayPay` + `if not` pair verbatim ("sacrifice it
 *    unless you <payment>" MEANS "you may pay; if you don't, sacrifice it" —
 *    Phyrexian Dreadnought), the payment one `CostLegs` leg;
 *  - a CHOSEN set (an edict): the sacrificing player CHOOSES among their own
 *    permanents, then those permanents are sacrificed — the pair every
 *    hand-written edict writes (Innocent Blood, Liliana of the Veil), the
 *    choice raised for the player who sacrifices, never the caster. A player
 *    with no matching permanent gets no candidates, so neither the prompt nor
 *    the sacrifice happens (CR 101.3 — an impossible instruction is ignored).
 */
function lowerSacrificeFrame(
    frame: Extract<FrameIR, { frame: "sacrifice" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const slots = walk.targets;
    if (frame.object.kind === "named") {
        const target = objectSelector(frame.object.subject, slots, site);
        if (!target.ok) return target;
        if (frame.unless === undefined)
            return lowered([{ op: "sacrifice", target: target.value }]);
        const bind = walk.nextBind("may");
        const payment = frame.unless;
        return lowered([
            payment.kind === "own-mana-cost"
                ? {
                      // CR 202.1a / 118.6 — the source's own printed cost,
                      // unreduced; read as the ability resolves.
                      op: "mayPay",
                      player: "controller",
                      cost: { manaCostOf: { ref: "$source" }, reducedBy: 0 },
                      prompt: "Pay its mana cost, or sacrifice it?",
                      bind,
                  }
                : {
                      op: "mayPay",
                      player: "controller",
                      cost: lowerUnlessPayment(payment),
                      prompt: unlessPaymentPrompt(payment, site.selfName),
                      bind,
                  },
            {
                op: "if",
                predicate: { not: { binding: bind } },
                then: [{ op: "sacrifice", target: target.value }],
            },
        ]);
    }
    const { object } = frame;
    const bind = walk.nextBind("sacrifice");
    // "any number of" — the chooser sizes the pick, zero up (CR 701.21a); a
    // printed count, "X" or "that many" is the amount grammar's.
    let count: EffectChoiceCount;
    if (object.count.kind === "any-number")
        count = { min: 0, max: ANY_NUMBER_CEILING };
    else {
        const amount = lowerAmount(object.count, site);
        if (!amount.ok) return amount;
        count = amount.value;
    }
    const edict = (player: EffectPlayerRef): EffectOp[] => [
        {
            op: "choice",
            kind: "sacrifice-permanents",
            player,
            zone: "battlefield",
            filter: object.filter,
            ...(object.superlative === undefined
                ? {}
                : { superlative: object.superlative }),
            count,
            prompt: `Sacrifice ${object.phrase}.`,
            bind,
        },
        { op: "sacrifice", permanents: { ref: bind } },
    ];
    // CR 101.4 — "each player": every player chooses in APNAP order, then all
    // the picks are sacrificed together.
    if (frame.player.kind === "each-player")
        return lowered([
            {
                op: "forEach",
                select: { set: "players" },
                simultaneous: true,
                effects: edict({ ref: "$each" }),
            },
        ]);
    // CR 102.2 — in a two-player game "each opponent" is the one other
    // player, and the edict is one-sided exactly as printed.
    if (frame.player.kind === "each-opponent")
        return lowered(edict("opponent"));
    const player = playerRef(frame.player, slots, site);
    if (!player.ok) return player;
    return lowered(edict(player.value));
}

/**
 * CR 701.13a — the `playerExiles` frame: the named player chooses among their
 * own permanents or cards, then those are exiled. A player with fewer than the
 * printed number exiles what they have (CR 609.3).
 */
function lowerPlayerExilesFrame(
    frame: Extract<FrameIR, { frame: "playerExiles" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    // CR 101.4 — every player chooses before any card moves: no walk over the
    // players splits a pick from the exile that follows it.
    if (frame.player.kind === "each-player")
        return unlowerable(
            "each player's own exile is not read as one simultaneous event (CR 101.4)"
        );
    const { object } = frame;
    const player: Lowered<EffectPlayerRef> =
        frame.player.kind === "each-opponent"
            ? lowered("opponent")
            : playerRef(frame.player, walk.targets, site);
    if (!player.ok) return player;
    const bind = walk.nextBind("exiled");
    const prompt =
        object.kind === "cards"
            ? `Exile ${object.phrase} from your ${object.zone}.`
            : // The phrase is read by the chooser: a superlative's own "among
              // creatures they control" is second person there.
              `Exile ${object.superlative === undefined ? `${object.phrase} you control` : object.phrase.replace(/(?:they control|that player controls)$/, "you control")}.`;
    if (object.kind === "cards")
        return lowered(
            chosenMoveOps(
                {
                    kind: "chosen",
                    zone: object.zone,
                    filter: object.filter ?? {},
                    count: object.count,
                },
                { zone: "exile", owner: "any" },
                false,
                bind,
                prompt,
                object.count,
                player.value
            )
        );
    let count: EffectChoiceCount;
    if (object.count.kind === "any-number")
        count = { min: 0, max: ANY_NUMBER_CEILING };
    else {
        const amount = lowerAmount(object.count, site);
        if (!amount.ok) return amount;
        count = amount.value;
    }
    return lowered([
        {
            op: "choice",
            kind: "choose-permanents",
            player: player.value,
            zone: "battlefield",
            filter: object.filter,
            ...(object.superlative === undefined
                ? {}
                : { superlative: object.superlative }),
            count,
            prompt,
            bind,
        },
        {
            op: "forEach",
            select: { set: "bound", ref: bind },
            effects: [{ op: "exile", target: { ref: "$each" } }],
        },
    ]);
}

/**
 * CR 608.2g + CR 118.9 — the offer behind a chain that exiled its search's
 * find (`exiledCardOffer.ts`): a free cast during resolution of that card,
 * capped by the resulting spell's mana value (CR 406.3b) and gated by the
 * spell-site cost condition that opened it (CR 702.166b "If this spell was
 * bargained"); then, when printed, the card the offer did not cast goes to
 * the hand (CR 400.7).
 */
function lowerExiledCardOffer(
    sentence: FrameChainIR,
    found: string | null,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const offer = sentence.exiledOffer!;
    if (found === null)
        return unlowerable('"the exiled card" names a card no search found');
    const castBind = offer.toHand === true ? walk.nextBind("cast") : undefined;
    const cast: EffectOp = {
        op: "castDuringResolution",
        player: "controller",
        card: { ref: found },
        source: "exile",
        free: true,
        ...(offer.manaValueAtMost !== undefined
            ? { manaValueAtMost: offer.manaValueAtMost }
            : {}),
        ...(castBind !== undefined ? { resultBind: castBind } : {}),
    };
    // CR 400.7 — the card the offer did not cast leaves exile for the hand.
    // Inside the branch that offered, so the cast's outcome binding is in
    // scope; a gate that stays closed offers nothing and routes it at once.
    const toHand: EffectOp = {
        op: "moveZone",
        cards: { ref: found },
        player: "controller",
        from: "exile",
        to: "hand",
    };
    const offered: EffectOp[] =
        castBind === undefined
            ? [cast]
            : [
                  cast,
                  {
                      op: "if",
                      predicate: { not: { binding: castBind } },
                      then: [toHand],
                  },
              ];
    if (offer.gate === undefined) return lowered(offered);
    const left = kickedValue(offer.gate, site.kickers ?? []);
    if (!left.ok) return left;
    const ops: EffectOp[] = [
        {
            op: "if",
            predicate: { left: left.value, op: "ge", right: 1 },
            then: offered,
            ...(castBind !== undefined ? { else: [toHand] } : {}),
        },
    ];
    return lowered(ops);
}

/**
 * One `moveZone` frame (`verbFrames.ts`, issue #6631), by its object class:
 *
 *  - the chain PRONOUN: the find of the search before it leaves the library
 *    for the printed destination (CR 400.7), tapped when the line says so
 *    (CR 110.5b);
 *  - a SUBJECT: the announced target, the source, the site's anaphora or a
 *    sweep, lowered by `lowerMoveZone` — the path the retired `move-zone`
 *    sentence kind took, so every Compiled Definition it produced is
 *    unchanged. "It" at a site whose head put a card into a graveyard names
 *    that card (CR 400.7e), as "that card" does;
 *  - a GRAVEYARD END CARD (CR 404.2): the positional `moveZone` selector; an
 *    announced player's graveyard allocates its player slot here;
 *  - a CHOSEN CARD: the `choice` out of the controller's own zone, then the
 *    `moveZone` of the picks;
 *  - an OWN PERMANENT (CR 400.3): the `choice` on the controller's
 *    battlefield, routed through `forEach { set: "bound" }` because the
 *    `moveZone.target` shape wants a snapshot ref.
 */
function lowerMoveFrame(
    frame: Extract<FrameIR, { frame: "moveZone" }>,
    found: string | null,
    walk: SentenceWalk,
    site: SiteOptions,
    exiledBind?: string
): Lowered<EffectOp[]> {
    const slots = walk.targets;
    const { object, to, tapped } = frame;
    // CR 406.3 — a face-down exile is read only of a searched card, whose
    // searcher looked at it (the `moveZone` Op's `cards` shape).
    if (frame.faceDown === true && object.kind !== "pronoun")
        return unlowerable(
            `"${frame.phrase}" exiles face down an object no search found`
        );
    // CR 122.6 — the entry counter rides an announced card's return, or a
    // card the controller picks out of their own graveyard (the `cards`
    // shape's `entersWithCounters`).
    if (
        frame.withCounter !== undefined &&
        object.kind !== "subject" &&
        !(object.kind === "chosen" && object.zone === "graveyard")
    )
        return unlowerable(
            `"${frame.phrase}" gives an entry counter to an object no target announced`
        );
    // CR 701.24a + CR 400.7 — "shuffle it into its owner's library": the
    // trigger's own card leaves the graveyard the head put it in for its
    // owner's library, which is then shuffled. The owner is read off the
    // moved card (CR 108.3 — a stolen permanent's owner is not the
    // ability's controller).
    if (frame.shuffle === true) {
        if (
            object.kind !== "subject" ||
            !namesOwnCardInGraveyard(object.subject, site)
        )
            return unlowerable(
                `"${frame.phrase}": only the trigger's own card, put into a graveyard by its head, is shuffled by this frame`
            );
        const bind = walk.nextBind("shuffled");
        return lowered([
            {
                op: "moveZone",
                target: { ref: "$source" },
                to: "library",
                bind,
            },
            {
                op: "libraryLook",
                action: "shuffle",
                player: { ref: `${bind}.owner` },
            },
        ]);
    }
    switch (object.kind) {
        // CR 701.38 — lowered by the chain, which holds the vote's binding.
        case "vote-winners":
            return unlowerable(
                '"each permanent with the most votes" follows no vote'
            );
        case "pronoun": {
            if (found === null)
                return unlowerable(
                    `"${frame.phrase}" names a card no frame found`
                );
            return lowered([
                {
                    op: "moveZone",
                    cards: { ref: found },
                    player: "controller",
                    from: "library",
                    to: movableDestination(to),
                    ...(tapped ? { tapped: true } : {}),
                    ...(frame.faceDown === true ? { faceDown: true } : {}),
                },
            ]);
        }
        case "subject": {
            const subject = object.subject;
            // CR 400.7 + CR 112.1 — a spell is on the stack, not the
            // battlefield: "Return target spell to its owner's hand" is the
            // stack departure `moveSpellFromStack` spells, and NOT a counter
            // (CR 701.6a cancels the spell; a bounce does not).
            if (
                subject.kind === "target" &&
                subject.requirement.type === "spell"
            ) {
                if (to.zone !== "hand" || to.owner !== "its-owner")
                    return unlowerable(
                        `a spell is not moved to ${to.owner}'s ${to.zone} by this frame (CR 400.7)`
                    );
                const spell = spellSelector(subject, slots, site);
                if (!spell.ok) return spell;
                if ("ref" in spell.value)
                    return unlowerable(
                        "a spell bounce names an announced spell"
                    );
                return lowered([
                    {
                        op: "moveSpellFromStack",
                        target: spell.value,
                        destination: "hand",
                    },
                ]);
            }
            // CR 608.2n — on a spell's own text "Return {self} to its owner's
            // hand" names the RESOLVING spell, a card on the stack that no
            // `$source` snapshot reaches: it goes to the hand instead of the
            // graveyard, the hand sibling of "Exile {self}".
            if (
                subject.kind === "self" &&
                site.resolvingSpell === true &&
                to.zone === "hand" &&
                to.owner === "its-owner"
            )
                return lowered([{ op: "returnSelfToHand" }]);
            // CR 608.2c + CR 701.13a — "If that creature is a Zombie, exile
            // it": the permanent the condition asked about, on the
            // battlefield, so it is the `exile` Op's.
            if (
                to.zone === "exile" &&
                (subject.kind === "that-creature" ||
                    subject.kind === "pronoun") &&
                site.conditionObject !== undefined &&
                frame.withCounter === undefined
            )
                return lowered([{ op: "exile", target: site.conditionObject }]);
            // CR 608.2c + CR 701.13a — "Tap target creature. … exile that
            // creature": the permanent an earlier sentence announced, still on
            // the battlefield.
            if (
                to.zone === "exile" &&
                (subject.kind === "that-creature" ||
                    subject.kind === "pronoun") &&
                site.antecedents?.card === undefined &&
                frame.withCounter === undefined
            ) {
                const announced = objectSelector(subject, slots, site);
                const group = soleObjectGroup(slots);
                if (
                    announced.ok &&
                    "target" in announced.value &&
                    group !== null
                ) {
                    const op: Extract<EffectOp, { op: "exile" }> = {
                        op: "exile",
                        target: announced.value,
                    };
                    walk.actedOn = { op, requirement: group.requirement };
                    return lowered([op]);
                }
            }
            // CR 701.13a — the target shape's `moveZone` re-derives a departed
            // object in a graveyard and SKIPS a battlefield one bound for
            // exile or a graveyard: the source, "that creature" or the
            // head's "it" reach those zones only behind a head that put the
            // object into a graveyard; on the battlefield that is the
            // `exile` Op's kind, or a sacrifice, never this frame.
            if (
                (to.zone === "exile" || to.zone === "graveyard") &&
                (subject.kind === "self" ||
                    subject.kind === "that-creature" ||
                    subject.kind === "pronoun") &&
                site.antecedents?.card === undefined
            )
                return unlowerable(
                    `a permanent on the battlefield is not put into ${to.zone} by this frame — only a card a head put into a graveyard is`
                );
            // "that card" names the head's card only while no earlier
            // sentence introduced an object of its own.
            if (
                subject.kind === "that-card" &&
                (walk.actedOn !== null ||
                    walk.libraryLookedAt !== null ||
                    slots.requirements().length > 0)
            )
                return unlowerable(
                    '"that card" may name an object an earlier sentence introduced'
                );
            const moved = lowerMoveZone(
                subject,
                to,
                slots,
                site,
                frame.under,
                tapped,
                frame.withCounter,
                frame.attacking === true
            );
            // CR 608.2h — "that creature" names ONE object, so a WIDE group
            // (an "up to N" head fanned out over several ops) leaves no
            // referent: recording the first op's would name whichever target
            // happened to be picked first. One op, one referent; more than
            // one, none.
            if (moved.ok && moved.value.length === 1)
                recordActedOn(walk, subject, moved.value[0]!);
            return moved;
        }
        case "all-graveyards":
            // CR 404.1 + CR 701.13a — every player's graveyard to exile: the
            // filter-driven `moveZone` sweep (an empty filter takes every
            // card), once for the controller's pile and once for the
            // opponent's.
            return lowered(
                (["controller", "opponent"] as const).map(
                    (player): EffectOp => ({
                        op: "moveZone",
                        player,
                        fromZones: ["graveyard"],
                        filter: {},
                        to: "exile",
                    })
                )
            );
        case "library-top": {
            // CR 701.13a + CR 406.3 — the top cards of the player's library
            // go to exile. `bindAll` only when the sentence behind reads the
            // exiled card back ("you may play that card").
            const owner = playerRef(object.owner, slots, site);
            if (!owner.ok) return owner;
            const count = lowerCounterAmount(object.count, slots, site);
            if (!count.ok) return count;
            return lowered([
                {
                    op: "exileTopOfLibrary",
                    player: owner.value,
                    count: count.value,
                    ...(exiledBind === undefined
                        ? {}
                        : { bindAll: exiledBind }),
                },
            ]);
        }
        case "graveyard-end": {
            // CR 404.2 — the positional selector `moveZone` ships; an
            // announced player's graveyard is a player slot allocated here.
            let player: EffectPlayerRef = "controller";
            if (object.owner === "target-player") {
                const index = slots.allocate({ type: "player", count: 1 });
                if (!index.ok) return index;
                player = { target: index.value };
            }
            const move: Extract<EffectOp, { op: "moveZone" }> = {
                op: "moveZone",
                target: {
                    zone: "graveyard",
                    position: object.position,
                    player,
                    ...(object.cardType !== null
                        ? { filter: { type: object.cardType } }
                        : {}),
                },
                to: movableDestination(to) as EffectMoveZone,
                ...(tapped ? { tapped: true } : {}),
            };
            // CR 400.7j — the returned card is an object later sentences of
            // this effect can find.
            if (to.zone === "battlefield")
                walk.introduced = {
                    op: move,
                    creature: object.cardType === "Creature",
                    slots: slots.requirements().length,
                };
            return lowered([move]);
        }
        case "chosen":
            // A pick names no instance outside the battlefield.
            if (object.excludeSource === true)
                return unlowerable(
                    '"other than this card" is read on the exile an "If you do" gates (CR 118.12)'
                );
            // Issue #1702 — a pick at random is an exact count: a range would
            // fall through to a player's choice, a different selection.
            if (object.random === true && typeof object.count !== "number")
                return unlowerable("a pick at random reads an exact count");
            // CR 603.2 — every printed hand→battlefield drop says "you may"
            // (folded into the pick's range by the `optional` wrapper); the
            // bare instruction is not a printed form.
            if (object.zone !== "graveyard" && to.zone === "battlefield")
                return unlowerable(
                    "an unconditional put from the hand onto the battlefield is not a printed form"
                );
            return lowered(
                chosenMoveOps(
                    object,
                    to,
                    tapped,
                    walk.nextBind("picked"),
                    `${capitalise(frame.phrase)}.`,
                    object.count,
                    "controller",
                    frame.withCounter
                )
            );
        case "swept-card": {
            // CR 400.7j — the pick is out of what the sweep before put into
            // the controller's graveyard, never what was already there.
            const swept = walk.sweptDestroy;
            if (swept === null)
                return unlowerable(
                    '"put into your graveyard this way" follows no sweep that opens the effect'
                );
            swept.bindAll ??= walk.nextBind("destroyed");
            const bind = walk.nextBind("picked");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: swept.bindAll }],
                    filter: object.filter,
                    count: 1,
                    prompt: `${capitalise(frame.phrase)}.`,
                    bind,
                },
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: "controller",
                    from: "graveyard",
                    // CR 110.2a — "under your control": `player` puts it there,
                    // so it enters under theirs.
                    to: "battlefield",
                },
            ]);
        }
        case "opponent-exiled-card": {
            // CR 115.1 — nothing is announced: the controller picks one card
            // the opponent owns in exile, and it goes to that player's
            // graveyard (CR 400.3).
            const bind = walk.nextBind("picked");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-exile-card",
                    player: "controller",
                    zone: "exile",
                    zoneOwnerId: "opponent",
                    count: 1,
                    prompt: `${capitalise(frame.phrase)}.`,
                    bind,
                },
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: "opponent",
                    from: "exile",
                    to: "graveyard",
                },
            ]);
        }
        case "opponent-graveyard-card": {
            // CR 115.1 + CR 404.1 — no target is announced: the controller
            // picks one card of the (one, ADR 0010) opponent's graveyard as
            // the effect resolves, and that card is exiled.
            const bind = walk.nextBind("picked");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    zoneOwnerId: "opponent",
                    ...(Object.keys(object.filter).length > 0
                        ? { filter: object.filter }
                        : {}),
                    count: 1,
                    prompt: `${capitalise(frame.phrase)}.`,
                    bind,
                },
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: "opponent",
                    from: "graveyard",
                    to: "exile",
                },
            ]);
        }
        case "own-permanent": {
            // CR 400.3 — the controller picks one of their own permanents and
            // it returns to its owner's hand. The pick is routed through
            // `forEach { set: "bound" }`: a `choice` Op's `bind` holds the raw
            // picks, while `moveZone.target` wants a snapshot ref.
            const bind = walk.nextBind("bounce");
            return lowered([
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: object.filter,
                    count: 1,
                    prompt: `${capitalise(frame.phrase)}.`,
                    bind,
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: bind },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "hand",
                        },
                    ],
                },
            ]);
        }
    }
}

/**
 * CR 118.12 — the `mayPay` graveyard leg an optional "exile N cards from your
 * graveyard" is: a pick of a fixed count by the controller from their own
 * graveyard, sent to exile and nothing more. Any other action reads `null`.
 */
function graveyardExileCost(
    sentence: EffectSentenceIR
): NonNullable<CostLegs["graveyard"]> | null {
    if (sentence.kind !== undefined || sentence.frames.length !== 1)
        return null;
    const frame = sentence.frames[0]!;
    if (frame.frame !== "moveZone" || frame.object.kind !== "chosen")
        return null;
    const { zone, filter, count, random, maxTotalManaValue, excludeSource } =
        frame.object;
    if (
        zone !== "graveyard" ||
        frame.to.zone !== "exile" ||
        frame.faceDown === true ||
        frame.withCounter !== undefined ||
        typeof count !== "number" ||
        random === true ||
        maxTotalManaValue !== undefined
    )
        return null;
    return {
        action: "exile-chosen",
        filter,
        count,
        ...(excludeSource === true ? { excludeSource } : {}),
    };
}

/** CR 110.4 — "a permanent": the filter lists every permanent type and says
 *  nothing else, so it restricts nothing. */
function isAnyPermanent(filter: EffectCardFilter | undefined): boolean {
    if (filter === undefined || Object.keys(filter).length !== 1) return false;
    const types = filter.type;
    return (
        Array.isArray(types) &&
        PERMANENT_TYPES.every((type) => types.includes(type))
    );
}

/**
 * CR 701.21a + CR 118.3 — the controller's own edict of a fixed count above
 * one, or of any one permanent (a `sacrifice-permanents` pick and the sacrifice of the picks), as a
 * `mayPay` PERMANENT leg: payable only while N matching permanents remain.
 * `null` for any other shape, a count of one with a printed filter included —
 * that one leaves its evidence on the sacrifice's bind. The pick filter's clauses map onto the
 * leg's `PermanentFilter`; a clause it cannot carry refuses the shape.
 */
function sacrificeCost(
    ops: readonly EffectOp[]
): NonNullable<CostLegs["permanent"]> | null {
    if (ops.length !== 2) return null;
    const [pick, sacrifice] = ops as [EffectOp, EffectOp];
    if (pick.op !== "choice" || sacrifice.op !== "sacrifice") return null;
    if (
        pick.kind !== "sacrifice-permanents" ||
        pick.player !== "controller" ||
        typeof pick.count !== "number" ||
        (pick.count < 2 && !isAnyPermanent(pick.filter))
    )
        return null;
    if (
        !("permanents" in sacrifice) ||
        sacrifice.permanents === undefined ||
        !("ref" in sacrifice.permanents) ||
        sacrifice.permanents.ref !== pick.bind
    )
        return null;
    if (isAnyPermanent(pick.filter))
        return { action: "sacrifice", filter: {}, count: pick.count };
    const from = pick.filter ?? {};
    const known = new Set(["type", "excludeType", "excludeSource"]);
    if (Object.keys(from).some((key) => !known.has(key))) return null;
    if (from.type === undefined) return null;
    const filter: PermanentFilter = {
        types: Array.isArray(from.type) ? [...from.type] : from.type,
        ...(from.excludeType !== undefined
            ? {
                  excludeTypes: Array.isArray(from.excludeType)
                      ? [...from.excludeType]
                      : from.excludeType,
              }
            : {}),
        ...(from.excludeSource === true ? { excludeSource: true } : {}),
    };
    return { action: "sacrifice", filter, count: pick.count };
}

/** CR 118.12 — the optional action is ONE damage event, which nothing can
 *  stop the player from beginning once chosen (a prevented or zero damage is
 *  still the action done): "If you do" reads the answer. */
function isLoneDamage(ops: readonly EffectOp[]): boolean {
    return ops.length === 1 && ops[0]!.op === "dealDamage";
}

/**
 * CR 118.12 — an action nothing can stop once chosen, "regardless of what
 * events actually occurred": the controller's own draw (CR 121.3 — an empty
 * library included), a token created, or ONE instruction on the one target the
 * ability announced, legal or the ability would not be resolving (CR 608.2b).
 * A tap is not one of them: a permanent already tapped cannot be tapped (CR
 * 701.26a), and saying yes is no evidence there.
 */
function isBegunOnceChosen(
    ops: readonly EffectOp[],
    walk: SentenceWalk
): boolean {
    const op = ops[0];
    if (ops.length !== 1 || op === undefined) return false;
    if (op.op === "draw") return op.player === "controller";
    if (op.op === "createToken") return op.controller === "controller";
    const requirements = walk.targets.requirements();
    return (
        actsOnAnnouncedTarget(ops) &&
        requirements.length === 1 &&
        requirements[0]!.count === 1
    );
}

/** One instruction on the announced target: its control, its destruction, its
 *  untapping ("target tapped creature"), its player's life. */
function actsOnAnnouncedTarget(ops: readonly EffectOp[]): boolean {
    const op = ops[0];
    if (ops.length !== 1 || op === undefined) return false;
    const announced = (selector: unknown): boolean =>
        typeof selector === "object" &&
        selector !== null &&
        "target" in selector;
    return (
        ((op.op === "gainControl" || op.op === "destroy") &&
            announced(op.target)) ||
        (op.op === "loseLife" && announced(op.player))
    );
}

/** CR 701.9a — "discard your hand": the `discard` Op's whole-hand shape, no
 *  picked set and no filter, alone. */
function isWholeHandDiscard(ops: readonly EffectOp[]): boolean {
    const op = ops[0];
    return (
        ops.length === 1 &&
        op?.op === "discard" &&
        op.cards === undefined &&
        op.filter === undefined
    );
}

/**
 * CR 608.2h — the creature a trigger head named, as the "it" of its body:
 * the source itself, or the one attacker a per-creature firing names
 * (`$event.combatant`, CR 508.3a). `null` when the site named neither.
 */
function headNamedCreature(site: SiteOptions): EffectObjectSelector | null {
    const object = site.antecedents?.object;
    if (object === undefined || !("ref" in object)) return null;
    const ref = (object as { ref?: unknown }).ref;
    return ref === "$source" || ref === "$event.combatant" ? object : null;
}

/**
 * CR 608.2h + CR 208.1 + CR 120.1 — "(have) it deal damage equal to its power
 * to <recipient>": the creature the head named deals damage equal to its own
 * power as the ability resolves. Behind the source's own head the source
 * deals it (`$source.power`, its last known power if it left); behind a
 * per-creature head the event's creature is the dealer, named on the Op so
 * deathtouch, lifelink and "a source deals damage" key off it, and its power
 * is the event's `combatantPower` row.
 */
function lowerHeadNamedDealerPower(
    recipient: SubjectIR,
    slots: TargetSlots,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const dealer = headNamedCreature(site);
    if (dealer === null)
        return unlowerable(
            '"it deals damage equal to its power" names no creature the head named (CR 608.2h)'
        );
    const to = damageTarget(recipient, slots, site);
    if (!to.ok) return to;
    const fromSource =
        "ref" in dealer && (dealer as { ref?: unknown }).ref === "$source";
    return lowered([
        fromSource
            ? {
                  op: "dealDamage",
                  amount: { ref: "$source.power" },
                  to: to.value,
              }
            : {
                  op: "dealDamage",
                  amount: { ref: "$event.combatantPower" },
                  to: to.value,
                  source: dealer,
              },
    ]);
}

/**
 * CR 118.12b — whether an optional action is a search of a zone: its "If you
 * do" reads the choice to search, so it needs no evidence Op.
 */
function searchesAZone(ops: readonly EffectOp[]): boolean {
    return ops.some((op) => op.op === "choice" && op.kind === "search-library");
}

/**
 * CR 118.12 + CR 122.1 — the evidence a counter removal leaves: the number it
 * ACTUALLY removed (`bindCount` of the `counters` or `removeAnyCounter` Op,
 * clamped to the counters present), so an object with none pays nothing (CR
 * 118.3). The ops with that bind stamped on the LAST Op, and the predicate
 * reading it, or `null` when the ops do not end in a removal.
 */
function removedCountersEvidence(
    ops: readonly EffectOp[],
    walk: SentenceWalk
): { readonly ops: EffectOp[]; readonly predicate: EffectPredicate } | null {
    const last = ops[ops.length - 1];
    if (
        last === undefined ||
        !(
            last.op === "removeAnyCounter" ||
            (last.op === "counters" && last.action === "remove")
        )
    )
        return null;
    const removed = walk.nextBind("removed");
    return {
        ops: [...ops.slice(0, -1), { ...last, bindCount: removed }],
        predicate: { left: { ref: removed }, op: "ge", right: 1 },
    };
}

/**
 * CR 118.12 — the evidence an optional action leaves when it is paid: the bind
 * of the LAST Op that sacrificed or moved something, given one here when the
 * lowering wrote none. An action with no such Op (a draw, a life change, a
 * tap) has nothing an `If you do` can read, and `null` says so.
 */
function paidEvidence(
    ops: readonly EffectOp[],
    walk: SentenceWalk,
    prefix = "did"
): { readonly ops: EffectOp[]; readonly bind: string } | null {
    for (let i = ops.length - 1; i >= 0; i--) {
        const op = ops[i]!;
        if (op.op !== "sacrifice" && op.op !== "moveZone") continue;
        // A picked card's move binds onto the battlefield or into exile only
        // (`EffectOp`); elsewhere the pick itself is the evidence.
        if (
            op.op === "moveZone" &&
            "cards" in op &&
            op.to !== "battlefield" &&
            op.to !== "exile"
        )
            return null;
        // A picked set's sacrifice binds its FIRST pick (the interpreter's
        // CR 608.2h snapshot) — nothing picked, nothing bound, gate shut.
        // That is whole evidence only for a pick of exactly one: a count of
        // two paid with one creature would still bind (CR 118.3 — a cost is
        // paid in full or not at all), so a larger pick is no evidence here.
        if ("permanents" in op && op.permanents !== undefined) {
            const ref = (op.permanents as { ref?: string }).ref;
            const pick = ops.find(
                (candidate) =>
                    candidate.op === "choice" &&
                    (candidate as { bind?: string }).bind === ref
            ) as { count?: unknown } | undefined;
            // …and no earlier sacrifice stands in for it: the LAST cost is
            // the one "If you do" asks about (CR 118.12), or nothing is.
            if (pick?.count !== 1) return null;
        } else if (!("target" in op) && !("cards" in op)) continue;
        const existing = (op as { bind?: string }).bind;
        const bind = existing ?? walk.nextBind(prefix);
        const stamped = existing === undefined ? { ...op, bind } : op;
        return {
            ops: [...ops.slice(0, i), stamped as EffectOp, ...ops.slice(i + 1)],
            bind,
        };
    }
    return null;
}

/** Every binding name an Op list reads (`ref`, `binding`) and every one it defines (`bind`). */
function collectBindings(
    node: unknown,
    reads: Set<string>,
    defines: Set<string>
): void {
    if (Array.isArray(node)) {
        for (const item of node) collectBindings(item, reads, defines);
        return;
    }
    if (typeof node !== "object" || node === null) return;
    // A `forEach` names its own member.
    if ((node as { op?: unknown }).op === "forEach") defines.add("$each");
    for (const [key, value] of Object.entries(node)) {
        if (typeof value === "string" && value.startsWith("$")) {
            if (key === "bind") defines.add(value);
            else if (key === "ref" || key === "binding")
                reads.add(value.split(".")[0]!);
        } else collectBindings(value, reads, defines);
    }
}

/** CR 122.1 — "<the source> has N or more <kind> counters on it". */
function selfCountersPredicate(
    threshold: SelfCounterThresholdIR
): EffectPredicate {
    return {
        left: {
            counters: { of: { ref: "$source" }, type: threshold.counter },
        },
        op: "ge",
        right: threshold.atLeast,
    };
}

/** CR 603.12 + CR 608.2h — see `SiteOptions.reflexiveObject`. */
interface ReflexiveObject {
    readonly sacrificedCreature?: string;
    readonly discardedManaValue?: string;
}

/** What the action before "When you do" hands its reflexive ability. */
interface ReflexiveOptions {
    /** CR 603.4 — the ability's intervening "if". */
    readonly intervening?: SelfCounterThresholdIR;
    readonly object?: ReflexiveObject;
    /** The bindings the body may read, each with what is captured under it. */
    readonly captured?: Readonly<Record<string, EffectCaptureSource>>;
    /** CR 202.3 — the cap on the announced target's mana value. */
    readonly targetManaValueAtMost?: EffectValue;
    /** The action touched no object but the source (a payment, a discard, a
     *  counter on it), so "it" still names what the head named. Absent, the
     *  object acted on is the nearer antecedent and the pronoun is refused. */
    readonly keepsAntecedent?: true;
}

/**
 * The site a reflexive body is read at: the resolving ability's, less what its
 * own stack item carries (X, the cost's last known information, CR 608.2h) and
 * the reflexive ability's does not.
 */
function reflexiveSite(
    site: SiteOptions,
    { object, keepsAntecedent }: ReflexiveOptions
): SiteOptions {
    const own: SiteOptions = {
        ...site,
        allowX: false,
        ...(object === undefined ? {} : { reflexiveObject: object }),
        ...(keepsAntecedent === true || site.antecedents === undefined
            ? {}
            : { antecedents: laterAntecedents(site.antecedents) }),
    };
    delete (own as { sourceSacrificed?: unknown }).sourceSacrificed;
    delete (own as { costExiledTopCard?: unknown }).costExiledTopCard;
    delete (own as { costSacrificedCreature?: unknown }).costSacrificedCreature;
    delete (own as { costSacrificeFilter?: unknown }).costSacrificeFilter;
    delete (own as { costSacrificedPermanent?: unknown })
        .costSacrificedPermanent;
    return own;
}

/**
 * CR 608.2h — whether the site's cost sacrificed exactly one permanent that
 * "the sacrificed <noun>" names, so the stack item's one cost-victim snapshot
 * is that permanent's: "permanent" names any victim; any other noun, a victim
 * whose filter prints that one card type.
 */
function costSacrificed(noun: SacrificedNoun, site: SiteOptions): boolean {
    if (noun === "creature" && site.costSacrificedCreature === true)
        return true;
    const filter = site.costSacrificeFilter ?? site.costSacrificedPermanent;
    if (filter === undefined) return false;
    if (noun === "permanent") return true;
    const types = [filter.types ?? []].flat();
    return types.length === 1 && types[0]!.toLowerCase() === noun;
}

/** Whether a script names a target slot at or past `announced`: one its own
 *  ability never announced. A token's abilities announce their own. */
function readsUnannouncedTarget(node: unknown, announced: number): boolean {
    if (Array.isArray(node))
        return node.some((child) => readsUnannouncedTarget(child, announced));
    if (node === null || typeof node !== "object") return false;
    return Object.entries(node).some(([key, value]) => {
        if (key === "token") return false;
        if (key === "target" && typeof value === "number")
            return value >= announced;
        return readsUnannouncedTarget(value, announced);
    });
}

/** Whether an Op reads a characteristic off the source (`$source.power`). */
function readsSourceCharacteristic(ops: readonly EffectOp[]): boolean {
    return JSON.stringify(ops).includes('"$source.');
}

/**
 * CR 603.12 + CR 608.2h — the sacrifice that left `bind` as its evidence, as
 * what a reflexive body may read: "that creature" names it when the pick was
 * one creature, and nothing otherwise.
 */
function sacrificedObject(
    ops: readonly EffectOp[],
    bind: string
): ReflexiveOptions {
    const pick = ops.find(
        (op) => op.op === "choice" && op.kind === "sacrifice-permanents"
    ) as Extract<EffectOp, { op: "choice" }> | undefined;
    const last = ops[ops.length - 1];
    return last?.op === "sacrifice" &&
        last.bind === bind &&
        pick?.count === 1 &&
        pick.filter?.type === "Creature"
        ? {
              object: { sacrificedCreature: bind },
              captured: { [bind]: { ref: bind } },
          }
        : {};
}

/** CR 701.9a — a card picked from the controller's hand and discarded:
 *  "you may discard a card" is the pick that may take none. */
function discardPick(
    filter: EffectCardFilter,
    prompt: string,
    bind: string
): EffectOp[] {
    return [
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            ...(Object.keys(filter).length === 0 ? {} : { filter }),
            count: { min: 0, max: 1 },
            prompt,
            bind,
        },
        { op: "discard", player: "controller", cards: { ref: bind } },
    ];
}

/**
 * CR 118.12a + CR 701.9a — "<effect> unless you discard a card", as the pick
 * that may take none: a `mayPay` pays the same discard but does not say WHICH
 * card, and the reflexive ability asks. `declined` is what happens when no card
 * was. Other shapes pass through unchanged.
 */
function namedDiscardPayment(
    ops: readonly EffectOp[],
    walk: SentenceWalk
): { readonly ops: readonly EffectOp[]; readonly declined?: EffectOp[] } {
    const [pay, gate, ...rest] = ops;
    if (
        rest.length > 0 ||
        pay?.op !== "mayPay" ||
        pay.player !== "controller" ||
        gate?.op !== "if" ||
        gate.else !== undefined ||
        JSON.stringify(gate.predicate) !==
            JSON.stringify({ not: { binding: pay.bind } })
    )
        return { ops };
    const hand = (pay.cost as CostLegs | undefined)?.hand;
    const [only, ...more] = hand?.requirements ?? [];
    if (
        hand?.action !== "discard" ||
        only?.count !== 1 ||
        more.length > 0 ||
        Object.keys(pay.cost!).length !== 1
    )
        return { ops };
    const bind = walk.nextBind("discard");
    return {
        ops: discardPick(only.filter, pay.prompt, bind),
        declined: gate.then,
    };
}

/**
 * CR 603.12 — "<instructions>. When you discard a <class> card this way,
 * <effect>.": the ONE discard of one card the controller picked among those
 * instructions triggers the reflexive ability, if the card was of that class.
 * Zero or several discards leave "a card this way" naming no one card.
 */
function lowerDiscardedThisWay(
    before: readonly EffectOp[],
    sentence: {
        readonly then: EffectSentenceIR;
        readonly reflexive: string;
        readonly followers: readonly EffectSentenceIR[] | undefined;
        readonly thisWay: ReflexiveThisWayIR;
    },
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { ops, declined } = namedDiscardPayment(before, walk);
    const discards = ops.filter((op) => op.op === "discard");
    const [discard] = discards;
    const picks =
        // Counted at every depth: a gated second discard is a second one.
        JSON.stringify(ops).split('"op":"discard"').length === 2 &&
        discards.length === 1 &&
        discard?.op === "discard" &&
        discard.player === "controller" &&
        "cards" in discard &&
        discard.cards !== undefined &&
        "ref" in discard.cards
            ? discard.cards.ref
            : null;
    const pick = ops.find((op) => op.op === "choice" && op.bind === picks) as
        | Extract<EffectOp, { op: "choice" }>
        | undefined;
    const most =
        typeof pick?.count === "object" && "max" in pick.count
            ? pick.count.max
            : pick?.count;
    if (picks === null || most !== 1)
        return unlowerable(
            '"When you discard a card this way" follows no one discard of one card you picked'
        );
    const { filter } = sentence.thisWay;
    const manaValue: EffectValue = {
        sum: {
            of: { ref: picks },
            read: "manaValue",
            zone: "discarded",
            player: "controller",
        },
    };
    const name = walk.nextBind("manaValue");
    const reflexive = lowerReflexive(
        sentence.reflexive,
        sentence.then,
        sentence.followers,
        walk,
        site,
        {
            keepsAntecedent: true,
            object: { discardedManaValue: name },
            captured: { [name]: { value: manaValue } },
            ...(sentence.thisWay.targetAtMostItsManaValue === true
                ? { targetManaValueAtMost: manaValue }
                : {}),
        }
    );
    if (!reflexive.ok) return reflexive;
    const any: EffectPredicate = { picksNonEmpty: { ref: picks } };
    const ofClass: EffectPredicate = {
        picksMatchFilter: { ref: picks },
        player: "controller",
        filter,
        zone: "discarded",
    };
    const unfiltered = Object.keys(filter).length === 0;
    const triggered: EffectOp[] = unfiltered
        ? reflexive.value
        : [{ op: "if", predicate: ofClass, then: reflexive.value }];
    if (declined === undefined && !unfiltered)
        return lowered([...ops, ...triggered]);
    return lowered([
        ...ops,
        {
            op: "if",
            predicate: any,
            then: triggered,
            ...(declined === undefined ? {} : { else: declined }),
        },
    ]);
}

/**
 * CR 603.12 — the instructions that need no evidence behind "When you do": the
 * last one creates a printed number of tokens, which nothing the controller
 * lacks can stop, or exiles the one target, without which the whole ability
 * does not resolve (CR 608.2b).
 */
function alwaysCarriedOut(ops: readonly EffectOp[], walk: SentenceWalk) {
    const last = ops[ops.length - 1];
    if (last?.op === "createToken")
        return last.count === undefined || typeof last.count === "number";
    const announced = walk.targets.requirements();
    return (
        (last?.op === "exile" || last?.op === "moveZone") &&
        "target" in last &&
        last.target !== undefined &&
        "target" in last.target &&
        announced.length === 1 &&
        announced[0]!.count === 1
    );
}

/**
 * CR 603.12 — "[action]. When you do, <effect>.": the effect becomes a
 * REFLEXIVE triggered ability, a separate stack object that announces its own
 * targets (CR 603.3d) once the action has been performed. `capture` is the only
 * data crossing into the body (`validateEffectScript`): the caller names the
 * bindings its action left (`captured`), and a body reading any other binding
 * of the resolving ability is refused rather than lowered with a dangling ref
 * (CR 608.2h).
 */
function lowerReflexive(
    text: string,
    then: EffectSentenceIR,
    followers: readonly EffectSentenceIR[] | undefined,
    walk: SentenceWalk,
    site: SiteOptions,
    options: ReflexiveOptions = {}
): Lowered<EffectOp[]> {
    const { intervening, captured } = options;
    const inner = walk.reflexive();
    const body = lowerReflexiveBody(
        then,
        followers ?? [],
        inner,
        reflexiveSite(site, options)
    );
    if (!body.ok) return body;
    const requirements = inner.targets.requirements();
    if (requirements.length > 1)
        return unlowerable(
            "a reflexive ability announcing more than one target group is not a printed form (CR 603.3d)"
        );
    const [group] = requirements;
    const slots =
        group === undefined
            ? 0
            : typeof group.count === "number"
              ? group.count
              : Infinity;
    if (readsUnannouncedTarget(body.value, slots))
        return unlowerable(
            "a reflexive ability names a target the resolving ability announced (CR 603.3d)"
        );
    const reads = new Set<string>();
    const defines = new Set<string>();
    collectBindings(body.value, reads, defines);
    const capture: Record<string, EffectCaptureSource> = {};
    for (const name of reads) {
        if (defines.has(name)) continue;
        // CR 603.12 — the reflexive ability has the source of the ability
        // that created it; the engine binds `$source` afresh in its body. A
        // characteristic is another matter: the source may be gone by then.
        if (name === "$source" && !readsSourceCharacteristic(body.value))
            continue;
        const source = captured?.[name];
        if (source === undefined)
            return unlowerable(
                `a reflexive ability reads "${name}", which crosses no capture (CR 608.2h)`
            );
        capture[name] = source;
    }
    if (
        options.targetManaValueAtMost !== undefined &&
        (requirements.length !== 1 || requirements[0]!.mvFilter !== undefined)
    )
        return unlowerable(
            "a mana value cap needs one target group with no cap of its own (CR 202.3)"
        );
    const predicate =
        intervening === undefined ? null : selfCountersPredicate(intervening);
    const trigger: EffectOp = {
        op: "reflexiveTrigger",
        oracleText: text.endsWith(".") ? text : `${text}.`,
        ...(Object.keys(capture).length === 0 ? {} : { capture }),
        ...(requirements.length === 1
            ? { targetRequirement: requirements[0]! }
            : {}),
        ...(options.targetManaValueAtMost === undefined
            ? {}
            : { targetManaValueAtMost: options.targetManaValueAtMost }),
        effects:
            predicate === null
                ? body.value
                : [{ op: "if", predicate, then: body.value }],
    };
    // CR 603.4 — an intervening "if" is checked as the ability would trigger,
    // and again (inside the body) as it resolves.
    return lowered(
        predicate === null
            ? [trigger]
            : [{ op: "if", predicate, then: [trigger] }]
    );
}

/**
 * CR 603.12 — the reflexive ability's body: "When you do, <effect>." and
 * every sentence printed after it, walked in order on the reflexive's OWN
 * walk, so a follower's "it" / "that creature" reads the target the reflexive
 * announced (CR 603.3d), never one of the resolving ability's. CR 608.2h — the
 * head's referent reaches the first sentence only, as at the trigger site.
 */
function lowerReflexiveBody(
    then: EffectSentenceIR,
    followers: readonly EffectSentenceIR[],
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const ops: EffectOp[] = [];
    for (const [index, sentence] of [then, ...followers].entries()) {
        const out = lowerSentence(
            sentence,
            walk,
            index === 0 || site.antecedents === undefined
                ? site
                : { ...site, antecedents: laterAntecedents(site.antecedents) }
        );
        if (!out.ok) return out;
        ops.push(...out.value);
    }
    return lowered(ops);
}

/**
 * CR 608.2h — what a site's anaphora may name in a sentence AFTER the first.
 * The head's "it" reaches the FIRST sentence and no further: every later
 * sentence has a nearer antecedent by construction — the object the sentence
 * before it created, drew, moved or acted on ("…, create a 1/1 Soldier token.
 * Destroy it") — and the lowering can see only some of those (an ANNOUNCED
 * target, `selectorsFor`). Reading past the first sentence would bind "it" to
 * the head's referent in exactly the cases where it means something else, so
 * the referent is dropped and marked instead, and the pronoun is refused: the
 * fail-closed half of ADR 0105 § 2. "its controller" may likewise mean an
 * object the first sentence acted on, so the head's land is withheld too.
 */
export function laterAntecedents(
    antecedents: SiteAntecedents
): SiteAntecedents {
    const { object } = antecedents;
    const later: SiteAntecedents = {
        ...antecedents,
        ...(object !== undefined ? { headNamedObject: true as const } : {}),
        ...(object !== undefined && "ref" in object && object.ref === "$source"
            ? { headNamedSource: true as const }
            : {}),
    };
    delete (later as { object?: unknown }).object;
    delete (later as { landController?: unknown }).landController;
    return later;
}

/**
 * CR 613.1f — the Ops of a `loseAllAbilities` frame: the strip until end of
 * turn, then what the same sentence sets for the same duration, in the order it
 * prints them.
 */
function lowerLoseAllAbilities(
    frame: Extract<FrameIR, { frame: "loseAllAbilities" }>,
    slots: SentenceWalk["targets"],
    site: SiteOptions
): Lowered<EffectOp[]> {
    const duration: DurationSpec = { phase: "end-of-turn" };
    const { basePT, subtype, colors = [] } = frame;
    const strip = (target: EffectObjectSelector): EffectOp[] => [
        { op: "loseAllAbilities", target, duration },
        ...(colors.length > 0
            ? [
                  {
                      op: "setColor" as const,
                      target,
                      colors: [...colors],
                      duration,
                  },
              ]
            : []),
        // CR 205.1a — only the creature types are replaced: the sentence names
        // no card type.
        ...(subtype !== undefined
            ? [
                  {
                      op: "setSubtype" as const,
                      target,
                      subtypes: [subtype],
                      family: "creature" as const,
                      duration,
                  },
              ]
            : []),
        ...(basePT !== undefined
            ? [{ op: "setBasePT" as const, target, ...basePT, duration }]
            : []),
    ];
    if (isSwept(frame.subject))
        return sweepOps(frame.subject, site, slots, strip);
    const targets = selectorsFor(
        frame.subject,
        slots,
        false,
        "battlefield",
        site
    );
    return targets.ok ? lowered(targets.value.flatMap(strip)) : targets;
}

/** CR 613.4b — the Ops of a `setBasePT` frame, each lasting until end of turn,
 *  in the order the sentence prints them. CR 611.2c: a group is the permanents
 *  matching as the effect resolves, which is the `forEach`'s own reading. */
function lowerSetBasePT(
    frame: Extract<FrameIR, { frame: "setBasePT" }>,
    slots: SentenceWalk["targets"],
    site: SiteOptions
): Lowered<EffectOp[]> {
    const duration: DurationSpec = { phase: "end-of-turn" };
    const { power, toughness, grants = [], addedSubtype } = frame;
    const set = (target: EffectObjectSelector): EffectOp[] => [
        { op: "setBasePT", target, power, toughness, duration },
        ...grants.map(({ ability }) => ({
            op: "grantAbility" as const,
            target,
            ability,
            duration,
        })),
        ...(addedSubtype !== undefined
            ? [
                  {
                      op: "addSubtype" as const,
                      target,
                      subtype: addedSubtype,
                      duration,
                  },
              ]
            : []),
    ];
    if (isSwept(frame.subject))
        return sweepOps(frame.subject, site, slots, set);
    const targets = selectorsFor(
        frame.subject,
        slots,
        false,
        "battlefield",
        site
    );
    return targets.ok ? lowered(targets.value.flatMap(set)) : targets;
}

/**
 * CR 113.1a + CR 613.1f — the Ops of a `grantQuotedAbility` frame, each lasting
 * until end of turn, in the order the sentence prints them: the colour, the
 * pump, the keywords, then the quoted ability, whose template the site
 * registers on the card (`grantAbility` reads it off the resolving source).
 */
function lowerGrantQuotedAbility(
    frame: Extract<FrameIR, { frame: "grantQuotedAbility" }>,
    slots: SentenceWalk["targets"],
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (site.grantQuotedAbility === undefined)
        return unlowerable(
            "a quoted ability granted where no card template can carry it"
        );
    const template = site.grantQuotedAbility(frame.quoted);
    if (!template.ok) return template;
    const duration: DurationSpec = { phase: "end-of-turn" };
    const { color, pump, grants = [] } = frame;
    const grant = (target: EffectObjectSelector): EffectOp[] => [
        ...(color !== undefined
            ? [
                  {
                      op: "setColor" as const,
                      target,
                      colors: [color],
                      duration,
                  },
              ]
            : []),
        ...(pump !== undefined
            ? [{ op: "pump" as const, target, ...pump, duration }]
            : []),
        ...grants.map(({ ability }) => ({
            op: "grantAbility" as const,
            target,
            ability,
            duration,
        })),
        template.value.kind === "activated"
            ? {
                  op: "grantAbility" as const,
                  target,
                  grantedActivatedId: template.value.id,
                  duration,
              }
            : {
                  op: "grantAbility" as const,
                  target,
                  grantedTriggeredId: template.value.id,
                  duration,
              },
    ];
    const targets = selectorsFor(
        frame.subject,
        slots,
        false,
        "battlefield",
        site
    );
    return targets.ok ? lowered(targets.value.flatMap(grant)) : targets;
}

/**
 * The Ops of a `becomeCardType` frame, every one on `$source`. CR 205.1a — the
 * subtypes of the lost types go with them only while those types are gone,
 * which layer 4 derives from the card-type set itself (`correlatedSubtypes`,
 * `gre/layers2to5.ts`): no subtype Op is owed, and one would outlast that.
 */
function lowerBecomeCardType(
    frame: Extract<FrameIR, { frame: "becomeCardType" }>,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const target = { ref: "$source" } as const;
    const { timed } = frame;
    const lasting =
        timed !== undefined ? { duration: durationSpec(timed.duration) } : {};
    const ops: EffectOp[] = [
        { op: "setCardTypes", target, types: [frame.type], ...lasting },
    ];
    if (timed === undefined) return lowered(ops);
    if (site.grantQuotedAbility === undefined)
        return unlowerable(
            "a quoted ability granted where no card template can carry it"
        );
    // CR 113.1a + CR 613.1f — the quoted ability, for as long.
    const template = site.grantQuotedAbility(timed.quoted);
    if (!template.ok) return template;
    ops.push({
        op: "grantAbility",
        target,
        ...(template.value.kind === "activated"
            ? { grantedActivatedId: template.value.id }
            : { grantedTriggeredId: template.value.id }),
        ...lasting,
    });
    return lowered(ops);
}

/** The Ops of a `becomeSubtypes` frame, every one on `$source`. */
function lowerBecomeSubtypes(
    frame: Extract<FrameIR, { frame: "becomeSubtypes" }>,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const source = { ref: "$source" } as const;
    const ops: EffectOp[] = [
        { op: "setSubtype", target: source, subtypes: [...frame.subtypes] },
    ];
    if (frame.basePT !== undefined)
        ops.push({
            op: "setBasePT",
            target: source,
            power: frame.basePT.power,
            toughness: frame.basePT.toughness,
        });
    for (const grant of frame.grants) {
        switch (grant.kind) {
            case "graveyard-land-play":
                ops.push({
                    op: "grantAbility",
                    target: source,
                    ability: GRAVEYARD_LAND_PLAY_ABILITY,
                });
                break;
            case "additional-land-drop":
                ops.push({
                    op: "grantAbility",
                    target: source,
                    ability: ADDITIONAL_LAND_DROP_ABILITY,
                });
                break;
            case "quoted": {
                if (site.grantQuotedAbility === undefined)
                    return unlowerable(
                        "a quoted ability granted where no card template can carry it"
                    );
                const template = site.grantQuotedAbility(grant);
                if (!template.ok) return template;
                ops.push(
                    template.value.kind === "triggered"
                        ? {
                              op: "grantAbility",
                              target: source,
                              grantedTriggeredId: template.value.id,
                          }
                        : {
                              op: "grantAbility",
                              target: source,
                              grantedActivatedId: template.value.id,
                          }
                );
                break;
            }
        }
    }
    return lowered(ops);
}

/**
 * CR 608.2c — a gate's condition as an `if` predicate, read as the spell
 * resolves.
 *
 * - CR 601.2i + CR 202.2 — "an opponent has cast a blue or black spell this
 *   turn" is at least one spell of those colours in the opponent's cast
 *   tally. `"opponent"` is the one opponent the interpreter resolves, which
 *   is every opponent in the two-player and solo games this engine runs.
 * - CR 109.5 — "you control a Rabbit" is a `count` of the controller's
 *   matching permanents, at least the clause's own threshold.
 * - CR 400.7 + CR 205.3 — "that creature is a Bird, …" reads the creature the
 *   sentence before put onto the battlefield (`SentenceWalk.introduced`), or
 *   the one target announced, as it is NOW: a live match, false once it is gone
 *   (a token exiled never returns). With no such creature the gate names
 *   nothing and is refused.
 */
function gatePredicate(
    condition: GateConditionIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectPredicate> {
    switch (condition.kind) {
        case "opponent-cast-spell-this-turn":
            return lowered({
                left: {
                    spellsCastThisTurn: {
                        of: "opponent",
                        colors: [...condition.colors],
                    },
                },
                op: "ge",
                right: 1,
            });
        case "you-control": {
            // CR 110.1 — "another" leaves out the ability's source; a spell on
            // the stack is no permanent, so there is none to leave out.
            if (
                condition.condition.filter.excludeSource === true &&
                site.resolvingSpell === true
            )
                return unlowerable(
                    '"another" names no permanent a resolving spell is'
                );
            const filter = countFilterOf(condition.condition.filter, {
                subtypes: true,
                excludeSource: true,
                power: true,
            });
            if (!filter.ok) return filter;
            return lowered({
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: filter.value,
                    },
                },
                op: condition.unless === true ? "lt" : "ge",
                right: condition.condition.atLeast,
            });
        }
        case "graveyard-below":
            return lowered({
                left: graveyardKindCount(condition),
                op: "lt",
                right: condition.atLeast,
            });
        case "opponent-who":
            return playerStatePredicate(condition.state, "opponent", site);
        // Lowered by the `gate` frame itself: the one inside the sweep, the
        // other from the ops the instruction before it left.
        case "player-who":
        case "could-not":
            return unlowerable(
                "a group's gate is read only as a sentence's own frame"
            );
        case "you-control-that-creature": {
            const only = soleAnnouncedCreatureUpToOne(walk);
            if (mayNameAnotherObject(walk, site) || only === null)
                return unlowerable(
                    '"If you control that creature" names no single creature target announced before it (CR 608.2h)'
                );
            // CR 608.2b — "up to one" with nothing chosen, or a target gone
            // from the battlefield, reads false: there is no creature to
            // control.
            return lowered({
                objectMatchesFilter: { target: only.slot },
                filter: {},
                controlledBy: "controller",
            });
        }
        // CR 608.2c — the resolving triggered ability's own tally this turn,
        // this resolution included (the engine counts it before the effect
        // runs); an ability with no tally — not a trigger — reads 0.
        case "ability-resolution-count":
            return lowered({
                left: { abilityResolutionCount: true },
                op: "eq",
                right: condition.count,
            });
        // CR 119.1 + CR 103.4 — the controller's life total against half the
        // starting life total; the engine starts every player at
        // `STARTING_LIFE` (no variant with another total is played).
        case "life-at-most-half-starting":
            return lowered({
                left: { lifeTotal: { of: "controller" } },
                op: "le",
                right: Math.floor(STARTING_LIFE / 2),
            });
        case "cast-not-from-hand":
            // CR 601.2a — "this spell" is the resolving spell; an ability
            // has no cast zone to read.
            if (site.resolvingSpell !== true)
                return unlowerable(
                    '"If this spell was cast from anywhere other than your hand" names no resolving spell (CR 601.2a)'
                );
            return lowered({ castNotFromZone: "hand" });
        case "cast-from":
            if (site.resolvingSpell !== true)
                return unlowerable(
                    `"If this spell was cast from" a ${condition.zone} names no resolving spell (CR 601.2a)`
                );
            return lowered({ castFromZone: condition.zone });
        case "entered-cast":
            // CR 400.7d — "it" is the permanent whose entry fired the
            // ability; the entry event carries its cast.
            if (site.antecedents?.enteredPermanent !== true)
                return unlowerable(
                    '"If you cast it" needs a head that fires when one permanent enters'
                );
            return lowered({ enteredCast: { ...condition.test } });
        case "that-creature-had-power": {
            // CR 608.2h — "that creature" is the ONE creature the sentence
            // before exiled until the source leaves (the one antecedent the
            // corpus prints this gate behind); its power is read off the
            // snapshot that exile takes before the move.
            const actedOn = walk.actedOn;
            if (
                actedOn === null ||
                actedOn.op.op !== "exileWithAttachments" ||
                walk.introduced !== null ||
                walk.gatedRemoval ||
                actedOn.requirement.type !== "Creature" ||
                actedOn.requirement.count !== 1
            )
                return unlowerable(
                    '"that creature had power" names no single creature acted on before it (CR 608.2h)'
                );
            const bind = actedOn.op.bind ?? walk.nextBind("that");
            actedOn.op.bind = bind;
            return lowered({
                left: { ref: `${bind}.power` },
                op: "le",
                right: condition.atMost,
            });
        }
        // CR 119.3 — the named player's per-turn life-loss tally; losing 0
        // life never enters it, so "lost life" is a tally of at least 1.
        case "player-lost-life-this-turn": {
            const player = playerRef(condition.player, walk.targets, site);
            if (!player.ok) return player;
            return lowered({
                left: { lifeLostThisTurn: { of: player.value } },
                op: "ge",
                right: 1,
            });
        }
        // CR 118.8b + CR 607 — the linked cost's own payment record.
        case "cost-paid": {
            if (site.resolvingSpell !== true)
                return unlowerable(
                    "a paid optional cost names no resolving spell (CR 702.33e)"
                );
            const paid = kickedValue(condition.cost, site.kickers ?? []);
            return paid.ok
                ? lowered({ left: paid.value, op: "ge", right: 1 })
                : paid;
        }
        case "cost-victim-was":
            return costVictimPredicate(condition, site);
        case "city-blessing":
            return lowered({ hasCityBlessing: "controller" });
        // CR 102.1 — `"opponent"` is the one opponent of a two-player game.
        case "active-player":
            return lowered({
                isActivePlayer:
                    condition.who === "you" ? "controller" : "opponent",
            });
        case "land-entered-this-turn":
            return lowered({ landEnteredThisTurn: "controller" });
        case "all-of":
            return unlowerable(
                "two joined conditions are not one predicate (CR 608.2c)"
            );
        // CR 608.2h — the source's entry stamp as it resolves, or as it last
        // existed on the battlefield once it has left. A resolving spell is
        // no permanent that entered.
        case "self-not-entered-this-turn":
            if (site.resolvingSpell === true)
                return unlowerable(
                    '"this creature entered this turn" names no permanent a resolving spell is'
                );
            return lowered({
                objectMatchesFilter: { ref: "$source" },
                filter: { enteredThisTurn: false },
                lastKnown: true,
            });
        // CR 608.2c — the source's own creature type, read as it resolves.
        case "self-is":
            return lowered({
                objectMatchesFilter: { ref: "$source" },
                filter: { subtype: condition.subtype },
            });
        // CR 205.4a — the returned creature, as it now is, lacks the
        // legendary supertype.
        case "that-creature-not-legendary": {
            const introduced = walk.introduced ?? soleMovedCreature(walk);
            if (introduced === null || !introduced.creature)
                return unlowerable(
                    '"that creature" names no creature the sentence before put onto the battlefield (CR 608.2h)'
                );
            const bind = introduced.op.bind ?? walk.nextBind("that");
            introduced.op.bind = bind;
            return lowered({
                objectMatchesFilter: { ref: bind },
                filter: { excludeSupertype: "Legendary" },
            });
        }
        case "that-creature-power": {
            const object = gatedObject("that creature", walk, site);
            if (object === null)
                return unlowerable(
                    '"that creature\'s power" names no single creature the sentences before put onto the battlefield or announced (CR 608.2h)'
                );
            return lowered({
                objectMatchesFilter: object,
                filter:
                    condition.is === "at-most"
                        ? { powerAtMost: condition.power }
                        : { powerAtLeast: condition.power },
            });
        }
        case "that-creature-is": {
            const object = gatedObject(condition.printed, walk, site);
            if (object === null)
                return unlowerable(
                    `"${condition.printed}" names no single object the sentences before put onto the battlefield or announced (CR 608.2h)`
                );
            // A question the announcement already answers means the target was
            // read too narrowly ("target Griffin" as a Griffin creature).
            const { quality } = condition;
            if (
                quality.is === "card-type" &&
                "target" in object &&
                typeof object.target === "number" &&
                announcedTypes(
                    walk.targets.requirements()[object.target]!
                ).every((type) => quality.types.some((t) => t === type))
            )
                return unlowerable(
                    `"${condition.printed}" is asked about a card type its announcement already settles`
                );
            // CR 122.1 — counters are a tally, not a characteristic.
            if (condition.quality.is === "counter")
                return lowered({
                    left: {
                        counters: {
                            of: object,
                            type: condition.quality.counter,
                        },
                    },
                    op: "ge",
                    right: 1,
                });
            return lowered({
                objectMatchesFilter: object,
                filter: creatureQualityFilter(condition.quality),
            });
        }
        case "that-object-was": {
            // CR 608.2h — the target the sentence before removed, off the
            // snapshot that Op takes before the move.
            const actedOn = walk.actedOn;
            if (
                actedOn === null ||
                walk.introduced !== null ||
                walk.gatedRemoval ||
                walk.handledAnother ||
                headNamesAnotherObject(site) ||
                site.antecedents?.headSubjectIsObject === true ||
                walk.targets.requirements().length !== 1 ||
                !namesAtMostOneObject(actedOn.requirement.count) ||
                slotReachRefusal(actedOn.requirement, "battlefield") !== null ||
                !wordFitsRequirement(condition.printed, actedOn.requirement)
            )
                return unlowerable(
                    `"${condition.printed} was" names no single target the sentence before removed (CR 608.2h)`
                );
            const bind = actedOn.op.bind ?? walk.nextBind("that");
            actedOn.op.bind = bind;
            return lowered({
                boundMatchesFilter: { ref: bind },
                filter:
                    condition.quality.is === "mana-value-at-most"
                        ? { manaValueAtMost: condition.quality.manaValue }
                        : creatureQualityFilter(condition.quality),
            });
        }
        // CR 107.3 — the X an earlier sentence of this effect defined.
        case "x-at-least":
            return walk.definedX === undefined
                ? unlowerable(
                      '"If X is …" reads no X this effect defined (CR 107.3)'
                  )
                : lowered({
                      left: walk.definedX,
                      op: "ge",
                      right: condition.atLeast,
                  });
        // CR 208.1 — the sum of the powers of the controller's creatures.
        case "total-power":
            return lowered({
                left: { totalPower: { of: "controller" } },
                op: "ge",
                right: condition.atLeast,
            });
        case "life-total":
            return boundPredicate(
                { lifeTotal: { of: "controller" } },
                condition.is,
                condition.amount
            );
        case "more-life": {
            const mine: EffectValue = { lifeTotal: { of: "controller" } };
            const theirs: EffectValue = { lifeTotal: { of: "opponent" } };
            return lowered(
                condition.who === "you"
                    ? { left: mine, op: "gt", right: theirs }
                    : { left: theirs, op: "gt", right: mine }
            );
        }
        case "hand-size":
            return boundPredicate(
                { count: { zone: "hand", controller: "controller" } },
                condition.is,
                condition.count
            );
        case "library-empty":
            return boundPredicate(
                { count: { zone: "library", controller: "controller" } },
                "at-most",
                0
            );
        case "graveyard-at-least":
            return lowered({
                left: graveyardKindCount(condition),
                op: "ge",
                right: condition.atLeast,
            });
        case "opponent-controls-more": {
            const filter = countFilterOf(condition.filter, { subtypes: true });
            if (!filter.ok) return filter;
            const controlled = (
                controller: "controller" | "opponent"
            ): EffectValue => ({
                count: {
                    zone: "battlefield",
                    controller,
                    filter: filter.value,
                },
            });
            return lowered({
                left: controlled("opponent"),
                op: "gt",
                right: controlled("controller"),
            });
        }
        // CR 608.2h — a source gone by resolution answers with its last known
        // counters (`getCounterCount`) and power (`lastKnown`).
        case "object-counters": {
            const holder = conditionSource(condition.holder, walk, site);
            if (!holder.ok) return holder;
            return boundPredicate(
                { counters: { of: holder.value, type: condition.counter } },
                condition.is,
                condition.count
            );
        }
        case "object-power": {
            const holder = conditionSource(condition.holder, walk, site);
            if (!holder.ok) return holder;
            return lowered({
                objectMatchesFilter: holder.value,
                filter: {
                    ...(condition.is === "at-most"
                        ? {}
                        : { powerAtLeast: condition.power }),
                    ...(condition.is === "at-least"
                        ? {}
                        : { powerAtMost: condition.power }),
                },
                lastKnown: true,
            });
        }
    }
}

/** The comparison each printed bound makes. */
const BOUND_OPS = {
    "at-least": "ge",
    "at-most": "le",
    exactly: "eq",
} as const;

/** "`left` is N or more / N or less / exactly N". A compared amount is a
 *  positive number, so none at all ("0 or less", "no cards") is "fewer than
 *  one"; "0 or more" asks nothing and is refused. */
function boundPredicate(
    left: EffectValue,
    is: keyof typeof BOUND_OPS,
    bound: number
): Lowered<EffectPredicate> {
    if (bound > 0) return lowered({ left, op: BOUND_OPS[is], right: bound });
    return is === "at-least"
        ? unlowerable('"0 or more" is no condition')
        : lowered({ left, op: "lt", right: 1 });
}

/**
 * CR 608.2c + CR 608.2h — the object a condition asks about, when it is the
 * ability's own source: named by itself, or by a pronoun that means it here.
 * Any other object is refused: once gone, the engine keeps none of its last
 * known counters or power. A resolving spell is no permanent (CR 110.1).
 */
function conditionSource(
    holder: SubjectIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectObjectSelector> {
    if (site.resolvingSpell === true)
        return unlowerable(
            "a resolving spell has no counters and no power to ask about (CR 110.1)"
        );
    const object = objectSelector(holder, walk.targets, site);
    if (!object.ok) return object;
    return isSourceSelector(object.value)
        ? object
        : unlowerable(
              "a condition on an object other than the source needs its last known information (CR 608.2h)"
          );
}

/** CR 608.2h — a condition printed behind its instruction, its object named by
 *  a pronoun: an object the instruction brought in would be the nearer
 *  antecedent. */
function pronounBehind(condition: GateConditionIR): boolean {
    return (
        (condition.kind === "object-counters" ||
            condition.kind === "object-power") &&
        condition.behind === true &&
        condition.holder.kind === "pronoun"
    );
}

/** Whether `op` handles no single object beside the source, so a pronoun after
 *  it still means what it did before. An allowlist: any other Op may name a
 *  nearer object. */
function handlesOnlyTheSource(op: EffectOp): boolean {
    switch (op.op) {
        case "draw":
        case "gainLife":
        case "loseLife":
        case "winGame":
        case "loseGame":
            return true;
        case "forEach":
            return op.select.set === "permanents";
        default:
            return actsOnSource(op);
    }
}

/**
 * CR 608.2c + CR 608.2h — the object "If that creature is …" / "If it's …"
 * names: the one the sentence before put onto the battlefield, else the ONE
 * target announced so far — a creature for "that creature", a land for "that
 * land", any permanent for "it" and "that permanent" — else, with nothing
 * announced, the object the trigger's head named (`gatedHeadObject`). The
 * target is refused wherever something nearer, or its own departure, leaves
 * the word ambiguous (`mayNameAnotherObject`).
 */
function gatedObject(
    printed: ObjectWordIR,
    walk: SentenceWalk,
    site: SiteOptions
): EffectObjectSelector | null {
    const introduced = walk.introduced;
    if (introduced !== null) {
        if (
            !introduced.creature ||
            printed === "that permanent" ||
            printed === "that land"
        )
            return null;
        const bind = introduced.op.bind ?? walk.nextBind("that");
        introduced.op.bind = bind;
        return { ref: bind };
    }
    // CR 400.7j — the announced card the sentence before put onto the
    // battlefield: the permanent it became.
    const moved = soleMovedObject(walk);
    if (moved !== null) {
        if (
            walk.handledAnother ||
            headNamesAnotherObject(site) ||
            site.antecedents?.headSubjectIsObject === true ||
            printed === "that land" ||
            (printed === "that creature" && !moved.creature)
        )
            return null;
        const bind = moved.op.bind ?? walk.nextBind("that");
        moved.op.bind = bind;
        return { ref: bind };
    }
    const head = headObjectNamed(printed, walk, site);
    if (head !== null) return head;
    const announced =
        printed === "that creature"
            ? soleAnnouncedCreatureUpToOne(walk)
            : soleAnnouncedPermanent(walk);
    return announced === null ||
        !wordFitsRequirement(printed, announced.requirement) ||
        walk.handledAnother ||
        mayNameAnotherObject(walk, site)
        ? null
        : { target: announced.slot };
}

/** CR 608.2c — whether `printed` may name an object announced as
 *  `requirement`: a noun narrower than the announcement would be a guess. */
function wordFitsRequirement(
    printed: ObjectWordIR,
    requirement: TargetRequirement
): boolean {
    if (printed !== "that creature" && printed !== "that land") return true;
    const type = printed === "that land" ? "Land" : "Creature";
    return announcedTypes(requirement).every((t) => t === type);
}

/** CR 608.2h — the object the trigger's head named, when `printed` can mean
 *  nothing else: no target announced, nothing moved, created or acted on by an
 *  earlier sentence. */
function headObjectNamed(
    printed: ObjectWordIR,
    walk: SentenceWalk,
    site: SiteOptions
): EffectObjectSelector | null {
    const head = site.antecedents?.headObject;
    if (
        head === undefined ||
        walk.targets.requirements().length > 0 ||
        walk.introduced !== null ||
        walk.actedOn !== null ||
        walk.groupMoved ||
        walk.gatedRemoval ||
        walk.handledAnother ||
        (printed !== "it" && printed !== `that ${head.noun}`)
    )
        return null;
    return head.object;
}

/** The head's object a gate asks about, or null when it asks about another. */
function gatedHeadObject(
    condition: GateConditionIR,
    walk: SentenceWalk,
    site: SiteOptions
): EffectObjectSelector | null {
    return condition.kind === "that-creature-is" && walk.introduced === null
        ? headObjectNamed(condition.printed, walk, site)
        : null;
}

/** CR 608.2c — the site a gated sentence is lowered at: the object the
 *  condition asked about is what a one-clause body's "it" names. */
function gatedSite(
    frame: Extract<FrameIR, { frame: "gate" }>,
    predicate: EffectPredicate,
    site: SiteOptions
): SiteOptions {
    const { condition } = frame;
    const asksAboutObject =
        condition.kind === "that-creature-is" ||
        // Printed in front, the condition names the object first.
        ((condition.kind === "object-counters" ||
            condition.kind === "object-power") &&
            condition.behind !== true);
    if (!asksAboutObject || !isOneClause(frame.effect)) return site;
    const object = predicateObject(predicate);
    return object === null ? site : { ...site, conditionObject: object };
}

/** The object a predicate about one object reads. */
function predicateObject(
    predicate: EffectPredicate
): EffectObjectSelector | null {
    if ("objectMatchesFilter" in predicate)
        return predicate.objectMatchesFilter;
    if (
        "left" in predicate &&
        typeof predicate.left === "object" &&
        "counters" in predicate.left &&
        !("departed" in predicate.left.counters.of)
    )
        return predicate.left.counters.of;
    return null;
}

/** One clause, one verb: nothing in it can introduce an object nearer to its
 *  "it" than the condition's. */
function isOneClause(sentence: EffectSentenceIR): boolean {
    return sentence.kind === undefined
        ? sentence.frames.length === 1 &&
              sentence.frames[0]!.frame !== "inOrder" &&
              sentence.frames[0]!.frame !== "gate"
        : sentence.kind === "counters" ||
              sentence.kind === "destroy" ||
              sentence.kind === "tap-untap";
}

/** Whether `op` does nothing but act on `object`. */
function actsOnObject(op: EffectOp, object: EffectObjectSelector): boolean {
    if (op.op === "if")
        return [...op.then, ...(op.else ?? [])].every((inner) =>
            actsOnObject(inner, object)
        );
    const { target } = op as { target?: unknown };
    return JSON.stringify(target) === JSON.stringify(object);
}

/**
 * CR 118.8 + CR 608.2h — "the discarded card wasn't a land card": the quality
 * read off the one snapshot the stack item keeps of what a cost gave up.
 * Refused where the site's costs give up no such object, or may give up more
 * than one.
 */
function costVictimPredicate(
    condition: Extract<GateConditionIR, { kind: "cost-victim-was" }>,
    site: SiteOptions
): Lowered<EffectPredicate> {
    const types = site.costSacrificeFilter?.types;
    const paid =
        condition.victim === "discarded card"
            ? site.costDiscardedCard === true
            : site.costSacrificedCreature === true ||
              (types?.length === 1 && types[0] === "Creature");
    if (!paid)
        return unlowerable(
            `"the ${condition.victim}" names nothing this object's costs give up (CR 608.2h)`
        );
    if (condition.negated !== true)
        return lowered({
            costVictimMatchesFilter: creatureQualityFilter(condition.quality),
        });
    const { quality } = condition;
    return quality.is === "card-type" && quality.types.length === 1
        ? lowered({
              costVictimMatchesFilter: { excludeType: quality.types[0]! },
          })
        : unlowerable(
              `"wasn't" is read of one card type, not of a ${quality.is}`
          );
}

/** CR 608.2c — a condition as the predicates that must all hold: "and" joins
 *  two, and nothing else is more than one. */
function conditionPredicates(
    condition: GateConditionIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectPredicate[]> {
    const parts =
        condition.kind === "all-of" ? condition.conditions : [condition];
    const predicates: EffectPredicate[] = [];
    for (const part of parts) {
        const read = gatePredicate(part, walk, site);
        if (!read.ok) return read;
        predicates.push(read.value);
    }
    return lowered(predicates);
}

/**
 * CR 608.2c — `then` when every predicate holds, else `otherwise`. The
 * predicate vocabulary has no conjunction and no fifth construct to add one
 * (ADR 0045), so the conjunction is the nesting: `if A { if B { then } else
 * { otherwise } } else { otherwise }`. `if` branches see a CLONE of the
 * bindings in scope (`validateEffectScript`), so a bind inside the repeated
 * script is legal in each.
 */
function nestedIfs(
    predicates: readonly EffectPredicate[],
    then: EffectOp[],
    otherwise?: EffectOp[]
): EffectOp[] {
    let script = then;
    for (const predicate of [...predicates].reverse())
        script = [
            {
                op: "if",
                predicate,
                then: script,
                ...(otherwise === undefined
                    ? {}
                    : { else: structuredClone(otherwise) }),
            },
        ];
    return script;
}

/** Whether a condition asks about an object an earlier sentence named, rather
 *  than about a player, the resolving spell or its source. */
function asksAboutEarlierObject(condition: GateConditionIR): boolean {
    switch (condition.kind) {
        case "that-creature-is":
        case "that-creature-power":
        case "that-creature-had-power":
        case "that-creature-not-legendary":
        case "that-object-was":
        case "you-control-that-creature":
            return true;
        default:
            return false;
    }
}

/**
 * CR 608.2c — "<base>. If <condition>, <effect> instead.": exactly one of the
 * two happens, and which is decided before either does, so the condition and
 * the replacement read the announced targets as the base's own announcement
 * left them. The replacement announces none of its own: a spell's targets are
 * chosen before its condition is read (CR 601.2c).
 *
 * A condition about the base's own object is refused when the base may have
 * handled one nearer than its target, or when an earlier sentence moved it.
 */
function lowerReplacement(
    frame: Extract<FrameIR, { frame: "gate" }>,
    elided: boolean,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (frame.otherwise === undefined)
        return unlowerable('"instead" replaces no effect (CR 608.2c)');
    const aboutObject = asksAboutEarlierObject(frame.condition);
    const objectHandled =
        walk.actedOn !== null ||
        walk.introduced !== null ||
        walk.gatedRemoval ||
        walk.groupMoved ||
        walk.handledAnother;
    if (aboutObject && objectHandled)
        return unlowerable(
            '"instead" on a condition about an object an earlier sentence may have moved (CR 608.2h)'
        );
    const from = walk.targets.requirements().length;
    const base = gatedSentence(frame.otherwise, walk, site);
    if (!base.ok) return base;
    const announced = walk.targets.requirements().length;
    // CR 608.2c — "instead" upgrades the effect on the target, printed as the
    // one effect of the sentence that announced it. Behind any other sentence
    // it would replace the wrong half.
    if (aboutObject && (announced === from || base.value.length !== 1))
        return unlowerable(
            '"instead" follows a sentence other than the single effect it replaces (CR 608.2c)'
        );
    const later: SiteOptions =
        site.antecedents === undefined
            ? site
            : { ...site, antecedents: laterAntecedents(site.antecedents) };
    const replacing = walk.insteadOf();
    replacing.handledAnother =
        objectHandled || !base.value.every(leavesAnnouncedObjectNearest);
    const predicates = conditionPredicates(frame.condition, replacing, later);
    if (!predicates.ok) return predicates;
    const replay = walk.replaying(from);
    const effect = lowerSentence(
        frame.effect,
        elided ? replay : replacing,
        elided ? site : gatedSite(frame, predicates.value[0]!, later)
    );
    if (!effect.ok) return effect;
    if (
        walk.targets.requirements().length !== announced ||
        (elided && replay.targets.consumed() !== announced)
    )
        return unlowerable(
            "the replacement does not name the target its base effect did (CR 601.2c)"
        );
    // Whichever half ran may have moved the target (CR 400.7).
    if (effect.value.some(movesAnnouncedObject) || replacing.actedOn !== null)
        walk.gatedRemoval = true;
    return lowered(nestedIfs(predicates.value, effect.value, base.value));
}

/** CR 608.2h — "that creature" or "it" may be something other than the target
 *  an earlier sentence announced: a creature put onto the battlefield since, an
 *  object the head named, or — the target having been removed — a new object, or
 *  one whose fate a gate left unknown (CR 400.7). */
function mayNameAnotherObject(walk: SentenceWalk, site: SiteOptions): boolean {
    return (
        walk.introduced !== null ||
        walk.actedOn !== null ||
        walk.groupMoved ||
        walk.gatedRemoval ||
        headNamesAnotherObject(site) ||
        site.antecedents?.headSubjectIsObject === true
    );
}

function creatureQualityFilter(
    quality: Exclude<CreatureQualityIR, { is: "counter" }>
): EffectCardFilter {
    switch (quality.is) {
        case "token":
            return { isToken: true };
        case "legendary":
            return { supertype: "Legendary" };
        case "artifact-creature":
            // `type` is an or-list, so the second type is its own clause.
            return { type: "Artifact", any: [{ type: "Creature" }] };
        case "card-type":
            return { type: [...quality.types] };
        case "color":
            return { color: [...quality.colors] };
        case "keyword":
            return { hasAbility: quality.keyword };
        case "warped":
            return { warped: true };
        case "subtype":
            return {
                subtype:
                    quality.subtypes.length === 1
                        ? quality.subtypes[0]!
                        : [...quality.subtypes],
            };
    }
}

function gatedSentence(
    sentence: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const antecedent = walk.libraryLookedAt;
    const actedOn = walk.actedOn;
    const inner = lowerSentence(sentence, walk, site);
    walk.libraryLookedAt = antecedent;
    // An object put onto the battlefield behind the gate may not exist, and
    // one put there before it may no longer be the nearest antecedent: no
    // later sentence names either.
    walk.introduced = null;
    // CR 608.2c — a sweep behind the gate may not have happened either.
    walk.sweptDestroy = null;
    // A removal behind the gate may or may not have happened, and the restore
    // below forgets it: remember that the announced object's fate is unknown.
    if (walk.actedOn !== actedOn) walk.gatedRemoval = true;
    walk.actedOn = actedOn;
    return inner;
}

/** CR 102.2 + CR 608.2h — the state of the one opponent, as a comparison. */
/**
 * CR 608.2c — "Each player who <state> <verb>": the instruction is the sweep
 * "Each player <verb>" reads (one `forEach` over the players), and each
 * iteration is gated on that player's own state. A sweep whose players act
 * together (CR 101.4, `simultaneous`) is not split into gated halves.
 */
function lowerPlayerWho(
    frame: Extract<FrameIR, { frame: "gate" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (frame.condition.kind !== "player-who")
        return unlowerable("not a player group's gate");
    if (frame.otherwise !== undefined)
        return unlowerable('an "Otherwise" behind a player group is not read');
    const inner = gatedSentence(frame.effect, walk, site);
    if (!inner.ok) return inner;
    const sweep = inner.value.length === 1 ? inner.value[0]! : undefined;
    if (
        sweep?.op !== "forEach" ||
        Object.keys(sweep.select).length !== 1 ||
        (sweep.select as { set?: unknown }).set !== "players" ||
        sweep.simultaneous === true ||
        sweep.bindAll !== undefined
    )
        return unlowerable(
            '"Each player who <state>" gates an instruction each player performs on their own (CR 608.2c)'
        );
    const predicate = playerStatePredicate(
        frame.condition.state,
        { ref: "$each" },
        site
    );
    if (!predicate.ok) return predicate;
    return lowered([
        {
            ...sweep,
            effects: [
                { op: "if", predicate: predicate.value, then: sweep.effects },
            ],
        },
    ]);
}

/**
 * Whether `op` is the one opponent's own action: it names them as its player
 * or token controller, or sacrifices what a `choice` of theirs in `ops` bound.
 */
function actsOnOpponent(op: EffectOp, ops: readonly EffectOp[]): boolean {
    if ((op as { player?: unknown }).player === "opponent") return true;
    if (op.op === "createToken") return op.controller === "opponent";
    if (op.op === "sacrifice" && "permanents" in op) {
        const ref = (op.permanents as { ref?: unknown }).ref;
        return ops.some(
            (other) =>
                other.op === "choice" &&
                other.bind === ref &&
                other.player === "opponent"
        );
    }
    return false;
}

/**
 * CR 101.3 + CR 701.9b — the pick an instruction of the one opponent left: a
 * `choice` of exactly one object that opponent makes, and the discard or
 * sacrifice of what it bound. An empty pick is an opponent who could not carry
 * the instruction out; a larger count is not read, since an opponent who did
 * part of it (CR 609.3) is neither. `null` when the ops end in anything else.
 */
function opponentPickEvidence(ops: readonly EffectOp[]): string | null {
    const pick = ops[ops.length - 2];
    const act = ops[ops.length - 1];
    if (pick?.op !== "choice" || pick.player !== "opponent" || pick.count !== 1)
        return null;
    if (act?.op === "discard")
        return act.player === "opponent" && act.cards?.ref === pick.bind
            ? pick.bind
            : null;
    if (act?.op === "sacrifice")
        return "permanents" in act &&
            (act.permanents as { ref?: unknown }).ref === pick.bind
            ? pick.bind
            : null;
    return null;
}

/**
 * CR 608.2h — the state of ONE player of a group, as the ability resolves:
 * `member` is the one opponent (CR 102.2) or the player a sweep is at
 * (`{ ref: "$each" }`).
 */
function playerStatePredicate(
    state: PlayerStateIR,
    member: EffectPlayerRef,
    site: SiteOptions
): Lowered<EffectPredicate> {
    const hand = (controller: EffectPlayerRef): EffectValue => ({
        count: { zone: "hand", controller },
    });
    const creatures = (controller: EffectPlayerRef): EffectValue => ({
        count: {
            zone: "battlefield",
            controller,
            filter: { type: "Creature" },
        },
    });
    switch (state.kind) {
        case "hand-at-most":
            return lowered({
                left: hand(member),
                op: "le",
                right: state.count,
            });
        case "more-cards-in-hand":
            return lowered({
                left: hand(member),
                op: "gt",
                right: hand("controller"),
            });
        case "fewer-creatures":
            return lowered({
                left: creatures(member),
                op: "lt",
                right: creatures("controller"),
            });
        case "lost-life":
            return lowered({
                left: { lifeLostThisTurn: { of: member } },
                op: "ge",
                right: 1,
            });
        // CR 110.2 — a permanent the member controls, counted live.
        case "controls": {
            if (state.condition.filter.excludeSource === true)
                return unlowerable(
                    '"another" names the source beside a player\'s own board'
                );
            const filter = countFilterOf(state.condition.filter, {
                subtypes: true,
                power: true,
            });
            if (!filter.ok) return filter;
            return lowered({
                left: {
                    count: {
                        zone: "battlefield",
                        controller: member,
                        filter: filter.value,
                    },
                },
                op: "ge",
                right: state.condition.atLeast,
            });
        }
        // CR 201.2 — a permanent bearing this card's own name.
        case "controls-named-self":
            return lowered({
                left: {
                    count: {
                        zone: "battlefield",
                        controller: member,
                        filter: { name: site.selfName },
                    },
                },
                op: "ge",
                right: 1,
            });
        // CR 122.1f — the member's poison counters.
        case "poison-at-least":
            return lowered({
                left: { playerCounters: { of: member, type: "poison" } },
                op: "ge",
                right: state.count,
            });
    }
}

/**
 * CR 118.12a — "<effect> unless they <payment>[ or <payment>]" MEANS "they may
 * <payment>; if they don't, <effect>": one `mayPay` per payment, each offered
 * only when the one before was declined, around the effect. The payer is the
 * player every op of the effect acts on (`actingPlayer`); under "each player"
 * each of them is offered their own payment inside the sweep.
 */
function lowerUnlessPlayerPays(
    frame: Extract<FrameIR, { frame: "unlessPlayerPays" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const effect = gatedSentence(frame.effect, walk, site);
    if (!effect.ok) return effect;
    const sweep = effect.value.length === 1 ? effect.value[0]! : undefined;
    if (
        sweep !== undefined &&
        sweep.op === "forEach" &&
        "set" in sweep.select &&
        sweep.select.set === "players"
    ) {
        const each = avoidable(frame, sweep.effects, walk, site);
        return each.ok ? lowered([{ ...sweep, effects: each.value }]) : each;
    }
    return avoidable(frame, effect.value, walk, site);
}

/** `ops`, behind the payments that avoid them. */
function avoidable(
    frame: Extract<FrameIR, { frame: "unlessPlayerPays" }>,
    ops: readonly EffectOp[],
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const payer = actingPlayer(ops);
    if (payer === null || payer === "controller")
        return unlowerable(
            `"unless they …" follows an effect that acts on no one other player ("${frame.text}")`
        );
    const binds = frame.payments.map(() => walk.nextBind("may"));
    return lowered(
        frame.payments.reduceRight<EffectOp[]>(
            (declined, { printed, payment }, i) => [
                {
                    op: "mayPay",
                    player: payer,
                    cost: lowerUnlessPayment(payment),
                    prompt: `${capitalise(printed)} to avoid "${uncapitalise(frame.text).split(SELF_MARKER).join(site.selfName).split(PRONOUN_MARKER).join("it")}"?`,
                    bind: binds[i]!,
                },
                {
                    op: "if",
                    predicate: { not: { binding: binds[i]! } },
                    then: declined,
                },
            ],
            [...ops]
        )
    );
}

/** The one player every op of `ops` acts on, or `null`. A `sacrifice` or
 *  `discard` of picks is its chooser's, already read off the `choice`. */
function actingPlayer(ops: readonly EffectOp[]): EffectPlayerRef | null {
    let acting: EffectPlayerRef | null = null;
    for (const op of ops) {
        const player: EffectPlayerRef | null | undefined =
            op.op === "loseLife" ||
            op.op === "choice" ||
            op.op === "discard" ||
            op.op === "mill"
                ? op.player
                : op.op === "dealDamage" && "player" in op.to
                  ? op.to.player
                  : op.op === "sacrifice" && "permanents" in op
                    ? acting
                    : null;
        if (player === null || player === undefined) return null;
        if (
            acting !== null &&
            JSON.stringify(acting) !== JSON.stringify(player)
        )
            return null;
        acting = player;
    }
    return acting;
}

/**
 * CR 608.2h + CR 122.1 — "for each blight counter on it, <effect>": the counters
 * are counted once, as the sentence is reached, and the effect is performed
 * that many times. "It" must be the ability's source: what the head named, or
 * the object the sentence just before put a counter of the same kind on.
 */
function lowerForEachSourceCounter(
    frame: Extract<FrameIR, { frame: "forEachSourceCounter" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp> {
    const holder = objectSelector(frame.holder, walk.targets, site);
    if (!holder.ok) return holder;
    if (JSON.stringify(holder.value) !== '{"ref":"$source"}')
        return unlowerable(
            `"for each ${frame.counter} counter on it" counts on something other than the source`
        );
    const announced = walk.targets.requirements().length;
    const effect = gatedSentence(frame.effect, walk, site);
    if (!effect.ok) return effect;
    // CR 603.3d — "for each counter on it, exile up to one target …" announces
    // one target PER counter, which one slot repeated would not.
    if (walk.targets.requirements().length !== announced)
        return unlowerable(
            "a repeated effect that announces a target announces one per repetition (CR 603.3d)"
        );
    return lowered({
        op: "forEach",
        select: {
            set: "times",
            count: { counters: { of: holder.value, type: frame.counter } },
        },
        effects: effect.value,
    });
}

/**
 * CR 608.2c + CR 608.2h — "Exile <target cards from a graveyard>. If a creature
 * card was exiled this way, <effect>" / "If it was a creature card, <effect>" /
 * "For each creature card exiled this way, <effect>". Each announced slot's move
 * binds the card as it last was in the graveyard, and nothing when its target
 * was gone (CR 608.2b); each gate's effect then runs once behind each bind that
 * was (or, for "noncreature", was not) a creature card. The "if" form over
 * several targets would run it more than once, so it is refused there. Behind
 * "you may exile", the gates join the accepted branch: a declined exile binds
 * no card for them to read.
 */
function lowerExiledCreatureCards(
    sentence: Extract<FrameIR, { frame: "exiledCreatureCards" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const from = walk.targets.requirements().length;
    const exile = lowerSentence(sentence.exile, walk, site);
    if (!exile.ok) return exile;
    const announced = walk.targets.requirements().slice(from);
    if (announced.length !== 1 || announced[0]!.zone !== "graveyard")
        return unlowerable(
            '"exiled this way" follows no exile of target cards from a graveyard'
        );
    const [ask, accepted] = exile.value;
    const optional =
        exile.value.length === 2 &&
        ask?.op === "mayPay" &&
        accepted?.op === "if" &&
        accepted.else === undefined &&
        "binding" in accepted.predicate &&
        accepted.predicate.binding === ask.bind
            ? { ask, accepted }
            : null;
    const binds: string[] = [];
    const ops: EffectOp[] = [];
    for (const op of optional?.accepted.then ?? exile.value) {
        if (
            op.op !== "moveZone" ||
            op.to !== "exile" ||
            !("target" in op) ||
            !("target" in op.target) ||
            op.bind !== undefined
        )
            return unlowerable(
                '"exiled this way" follows a sentence that does more than exile its targets'
            );
        const bind = walk.nextBind("exiled");
        binds.push(bind);
        ops.push({ ...op, bind });
    }
    if (!sentence.each && binds.length !== 1)
        return unlowerable(
            '"If a creature card was exiled this way" reads one exiled card'
        );
    for (const { creature, effect } of sentence.gates) {
        const inner = gatedSentence(effect, walk, site);
        if (!inner.ok) return inner;
        for (const bind of binds)
            ops.push({
                op: "if",
                predicate: {
                    boundMatchesFilter: { ref: bind },
                    filter: creature
                        ? { type: "Creature" }
                        : { excludeType: "Creature" },
                },
                then: structuredClone(inner.value),
            });
    }
    if (walk.targets.requirements().length !== from + 1)
        return unlowerable(
            'an effect behind "exiled this way" announces a target of its own'
        );
    return lowered(
        optional === null
            ? ops
            : [optional.ask, { ...optional.accepted, then: ops }]
    );
}

/**
 * A controls clause's `PermanentFilter` as the `count` construct's
 * `EffectCardFilter` — CR 205.2a types, CR 105.1 colours and, where the
 * caller admits it, one CR 205.3 subtype. Any other field is refused rather
 * than dropped: a dropped clause counts permanents the card does not mean.
 */
export function countFilterOf(
    filter: PermanentFilter,
    admits: {
        /** CR 205.3 — ONE subtype ("you control a Bird"), at the sites that
         *  have a fixture for it. */
        readonly subtypes?: true;
        /** CR 608.2c — "another": the count drops the resolving ability's own
         *  source. */
        readonly excludeSource?: true;
        /** CR 208.1 — "with power 4 or greater", matched live (CR 613.4). */
        readonly power?: true;
    } = {}
): Lowered<EffectCardFilter> {
    const out: EffectCardFilter = {};
    for (const [key, value] of Object.entries(filter)) {
        if (value === undefined) continue;
        if (key === "types") out.type = [...(value as CardType[])];
        else if (key === "colors") out.color = [...(value as Color[])];
        else if (
            key === "subtypes" &&
            admits.subtypes === true &&
            (value as string[]).length === 1
        )
            out.subtype = (value as string[])[0]!;
        else if (key === "excludeSource" && admits.excludeSource === true)
            out.excludeSource = true;
        else if (key === "powerAtLeast" && admits.power === true)
            out.powerAtLeast = value as number;
        else if (key === "powerAtMost" && admits.power === true)
            out.powerAtMost = value as number;
        else
            return unlowerable(
                `a "${key}" clause has no resolution-time count here`
            );
    }
    return lowered(out);
}

/** CR 404.1 — the cards in the controller's graveyard a count reads: every
 *  card, or those of one of `types` / with one of `subtypes`. */
function graveyardKindCount(kind: GraveyardKindIR): EffectValue {
    const filter: EffectCardFilter = {
        ...(kind.types !== undefined && { type: [...kind.types] }),
        ...(kind.subtypes !== undefined && { subtype: [...kind.subtypes] }),
    };
    return {
        count: {
            zone: "graveyard",
            controller: "controller",
            ...(Object.keys(filter).length > 0 && { filter }),
        },
    };
}

/** CR 608.2h — the subject is one announced creature ("target creature you
 *  control"), so the object a flicker returns is a creature as well. */
function subjectIsCreature(subject: SubjectIR): boolean {
    return subject.kind === "target" && subject.requirement.type === "Creature";
}

/** CR 401.4 — the picker's prompt for a `putBack`. */
function putBackPrompt(count: number): string {
    return count === 1
        ? "Choose a card from your hand to put on top of your library."
        : `Choose ${countWord(count)} cards from your hand to put on top of your library (last picked ends up on top).`;
}

/** A small count as the word Oracle text prints ("two"), for a prompt. */
function countWord(n: number): string {
    const words = [
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
    ];
    return words[n] ?? String(n);
}

/**
 * CR 110.2 + CR 608.2h — "that creature's controller" as a damage recipient.
 *
 * Read only when the spell announced exactly ONE target and it is a single
 * creature: with two announced objects "that creature" could name either, and
 * a guess would hit the wrong player. A creature the earlier sentence removed
 * (destroy) is gone from the battlefield by the time this sentence resolves, so
 * its controller is read from the `bind` snapshot (CR 608.2h last-known
 * information); a creature that stays (tap, pump, counter) is read live.
 */
function lowerThatCreatureController(
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<{ player: EffectPlayerRef }> {
    const announced = walk.targets.requirements();
    // CR 303.4b + CR 608.2h — behind a head whose subject is the Aura's host
    // ("whenever enchanted creature becomes tapped, this Aura deals 2 damage
    // to that creature's controller"), with nothing announced and nothing
    // acted on before it, "that creature" is the host. Its controller is the
    // one the head's event named (`creatureController`) when it names one,
    // else read off the `$host` snapshot.
    const creature = site.antecedents?.creature;
    // CR 603.10a — behind "when enchanted creature dies" the creature is gone
    // by resolution: its controller is the one the death event recorded.
    const died = site.antecedents?.diedCreature;
    if (announced.length === 0 && walk.actedOn === null && died !== undefined)
        return lowered({ player: died.controller });
    if (
        announced.length === 0 &&
        walk.actedOn === null &&
        creature !== undefined &&
        "ref" in creature &&
        creature.ref === "$host"
    )
        return lowered({
            player: site.antecedents?.creatureController ?? {
                ref: "$host.controller",
            },
        });
    const only = announced.length === 1 ? announced[0]! : null;
    if (
        only === null ||
        only.type !== "Creature" ||
        only.count !== 1 ||
        only.announcedOnlyIfKicked === true ||
        walk.gatedRemoval
    )
        return unlowerable(
            '"that creature\'s controller" names no single creature target announced before it (CR 608.2h)'
        );
    const actedOn = walk.actedOn;
    if (actedOn === null)
        return lowered({ player: { controllerOf: { target: 0 } } });
    const bind = actedOn.op.bind ?? walk.nextBind("that");
    actedOn.op.bind = bind;
    return lowered({ player: { ref: `${bind}.controller` } });
}

/**
 * CR 109.4 + CR 608.2h — "its controller" / "that artifact's controller" as a
 * life recipient: the controller of the one announced object the sentence
 * before acted on, read from the `bind` snapshot the acting Op took (the
 * object has left the battlefield by now). `noun` is "it" or a card type,
 * which must be the type of the one announced target.
 */
function lowerActedOnController(
    noun: string,
    walk: SentenceWalk
): Lowered<EffectPlayerRef> {
    const announced = walk.targets.requirements();
    const only = announced.length === 1 ? announced[0]! : null;
    const actedOn = walk.actedOn;
    if (
        only === null ||
        only.count !== 1 ||
        only.announcedOnlyIfKicked === true ||
        walk.gatedRemoval ||
        actedOn === null ||
        actedOn.requirement !== only ||
        // CR 109.4 — only a battlefield permanent has a controller; a card in
        // a graveyard snapshots its owner there.
        (only.zone !== undefined && only.zone !== "battlefield") ||
        (noun !== "it" &&
            // CR 300.1 — "that permanent" names an announced permanent of any
            // type (PERMANENT_TYPES, a "nonland permanent" among them).
            (noun === "permanent"
                ? announcedTypes(only).join() !== PERMANENT_TYPES.join()
                : announcedTypes(only).join() !==
                  noun.charAt(0).toUpperCase() + noun.slice(1)))
    )
        return unlowerable(
            `"${noun === "it" ? "its" : `that ${noun}'s`} controller" names no single object announced and acted on before it (CR 608.2h)`
        );
    const bind = actedOn.op.bind ?? walk.nextBind("that");
    actedOn.op.bind = bind;
    return lowered({ ref: `${bind}.controller` });
}

/**
 * CR 120.1 + CR 608.2h — "that <noun>" as a damage SOURCE: the object the
 * last sentence acted on, named by the same noun its announcement printed
 * ("Destroy target artifact. That artifact deals …"). A noun that is not
 * that announcement's single type names some other object, and is refused.
 */
function actedOnDealer(
    noun: string,
    walk: SentenceWalk
): Lowered<EffectObjectSelector> {
    const actedOn = walk.actedOn;
    if (actedOn === null)
        return unlowerable(
            `"that ${noun}" names no object acted on before it (CR 608.2h)`
        );
    const { type, zone, count } = actedOn.requirement;
    if (
        typeof type !== "string" ||
        type.toLowerCase() !== noun ||
        count !== 1 ||
        (zone !== undefined && zone !== "battlefield")
    )
        return unlowerable(
            `"that ${noun}" is not the ${JSON.stringify(type)} acted on before it (CR 608.2h)`
        );
    const bind = actedOn.op.bind ?? walk.nextBind("that");
    actedOn.op.bind = bind;
    return lowered({ ref: bind });
}

/** Remember the announced object a sentence acted on (see `actedOn`). */
function recordActedOn(
    walk: SentenceWalk,
    subject: SubjectIR,
    op: EffectOp
): void {
    if (subject.kind !== "target") return;
    if (
        op.op === "destroy" ||
        op.op === "exile" ||
        op.op === "exileWithAttachments" ||
        (op.op === "moveZone" && "target" in op)
    )
        walk.actedOn = { op, requirement: subject.requirement };
}

/**
 * CR 603.2 + CR 400.7 — the one frame chain whose "you may" folds into the
 * pick: a single `moveZone` frame of a chosen card from the controller's own
 * zone, printed with a quantity of exactly one. `null` for every other
 * optional sentence, which keeps the `mayPay` gate.
 */
function optionalChosenMove(
    sentence: EffectSentenceIR
): Extract<FrameIR, { frame: "moveZone" }> | null {
    if (sentence.kind !== undefined || sentence.frames.length !== 1)
        return null;
    const frame = sentence.frames[0]!;
    if (frame.frame !== "moveZone" || frame.object.kind !== "chosen")
        return null;
    // Issue #1702 — a pick at random has no chooser to decline it: its "you may"
    // stays the `mayPay` gate.
    if (frame.object.random === true) return null;
    return frame.object.count === 1 ? frame : null;
}

/**
 * CR 400.7 — "You may put a <descriptor> card from your hand onto the
 * battlefield": a 0..1 pick of the controller's own zone, then the `moveZone`
 * of that pick. The pick's range IS the "may" (declining picks nothing), and
 * the prompt is the printed clause behind its "You may", the shape every
 * hand-written hand→battlefield drop writes (Goblin Lackey).
 */
function lowerOptionalChosenMove(
    frame: Extract<FrameIR, { frame: "moveZone" }>,
    clause: string,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    if (frame.object.kind !== "chosen") return unlowerable("not a chosen pick");
    if (frame.object.excludeSource === true)
        return unlowerable(
            '"other than this card" is read on the exile an "If you do" gates (CR 118.12)'
        );
    const ops = chosenMoveOps(
        frame.object,
        frame.to,
        frame.tapped,
        "$picked",
        `You may ${clause}.`,
        { min: 0, max: 1 },
        "controller",
        frame.withCounter
    );
    // CR 400.7j — the at-most-one card the pick put onto the battlefield is
    // an object later sentences of this effect can find (Through the
    // Breach's "That creature gains haste"): none picked, the `bind` holds
    // nothing and every reader skips (CR 608.2b).
    const move = ops[ops.length - 1]!;
    if (
        frame.to.zone === "battlefield" &&
        move.op === "moveZone" &&
        "cards" in move
    )
        walk.introduced = {
            op: move,
            creature: frame.object.filter.type === "Creature",
            slots: walk.targets.requirements().length,
        };
    return lowered(ops);
}

/**
 * CR 118.12 — "You may put a card from your hand on the bottom of your library.
 * If you do, <effect>": the 0..1 pick is the "may", and a card picked is the
 * action done.
 */
function lowerOptionalChosenMoveThen(
    pick: Extract<FrameIR, { frame: "moveZone" }>,
    sentence: Extract<EffectSentenceIR, { kind: "optional" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const moved = lowerOptionalChosenMove(pick, sentence.clause, walk);
    if (!moved.ok) return moved;
    const choice = moved.value[0];
    if (choice?.op !== "choice" || sentence.then === undefined)
        return unlowerable('"If you do" follows no optional pick');
    const gated = lowerThen(sentence, sentence.then, walk, site);
    if (!gated.ok) return gated;
    return lowered([
        ...moved.value,
        {
            op: "if",
            predicate: { picksNonEmpty: { ref: choice.bind } },
            then: gated.value,
        },
    ]);
}

/** The sentence behind an action on an object of its own, which is a nearer
 *  antecedent for "it" than what the trigger head named. */
function lowerThen(
    sentence: {
        readonly reflexive?: string;
        readonly reflexiveFollowers?: readonly EffectSentenceIR[];
    },
    then: EffectSentenceIR,
    walk: SentenceWalk,
    site: SiteOptions,
    keepsAntecedent = false
): Lowered<EffectOp[]> {
    if (sentence.reflexive !== undefined)
        return lowerReflexive(
            sentence.reflexive,
            then,
            sentence.reflexiveFollowers,
            walk,
            site,
            keepsAntecedent ? { keepsAntecedent: true } : {}
        );
    return gatedSentence(
        then,
        walk,
        keepsAntecedent || site.antecedents === undefined
            ? site
            : { ...site, antecedents: laterAntecedents(site.antecedents) }
    );
}

/**
 * CR 118.12 + CR 118.3 — "You may <action>[ or <action>]. If you do, <effect>"
 * over cost legs (`optionalPayment.ts`): each action a `mayPay` leg, paid in
 * full or not at all. With two, the second is offered when the first was
 * declined or could not be paid, so either one, or neither, is the player's
 * choice, and the effect happens once behind whichever was paid.
 */
function lowerPaymentLegs(
    sentence: Extract<EffectSentenceIR, { kind: "pay-mana-then" }>,
    legs: NonNullable<
        Extract<EffectSentenceIR, { kind: "pay-mana-then" }>["legs"]
    >,
    gated: string,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const [first, second] = legs;
    const named = (text: string): string =>
        text.split(SELF_MARKER).join(site.selfName);
    const then = lowerThen(
        sentence,
        sentence.effect,
        walk,
        site,
        !legs.some((leg) => leg?.actsOnObject === true)
    );
    if (!then.ok) return then;
    const ask = (question: string): string =>
        `${named(question)}? ${named(gated)}`;
    const offer = (
        leg: PaymentLegIR,
        question: string,
        declined?: readonly EffectOp[]
    ): EffectOp[] => {
        const bind = walk.nextBind("paid");
        return [
            {
                op: "mayPay",
                player: "controller",
                cost: leg.cost,
                prompt: ask(question),
                bind,
            },
            {
                op: "if",
                predicate: { binding: bind },
                then: structuredClone(then.value),
                ...(declined === undefined ? {} : { else: [...declined] }),
            },
        ];
    };
    if (second === undefined)
        return lowered(offer(first, capitalise(first.clause)));
    return lowered(
        offer(
            first,
            `${capitalise(first.clause)} (or skip to ${second.clause})`,
            offer(second, capitalise(second.clause))
        )
    );
}

/**
 * CR 400.7 — the `choice` of cards out of the controller's own hand or
 * graveyard and the `moveZone` of the picks, in that order: the two Ops the
 * chosen-card class of the moveZone frame lowers to — or, for a pick "at
 * random", the `selectAtRandom` of the picks in the `choice`'s place.
 */
function chosenMoveOps(
    object: Extract<MoveObjectIR, { kind: "chosen" }>,
    to: ZoneRefIR,
    tapped: boolean,
    bind: string,
    prompt: string,
    count: Extract<EffectOp, { op: "choice" }>["count"],
    chooser: EffectPlayerRef = "controller",
    withCounter?: string
): EffectOp[] {
    const move: EffectOp = {
        op: "moveZone",
        cards: { ref: bind },
        player: chooser,
        from: object.zone,
        to: movableDestination(to),
        ...(tapped ? { tapped: true } : {}),
        // CR 122.6 — "with a <kind> counter on it": given as it enters.
        ...(withCounter !== undefined
            ? { entersWithCounters: { [withCounter]: 1 } }
            : {}),
    };
    // Issue #1702 — "at random": the PRNG picks the exact count
    // the frame admitted (never a range — the caller refuses one), out of
    // the same pool.
    if (
        object.random === true &&
        typeof count === "number" &&
        object.zone !== "hand-or-graveyard"
    )
        return [
            {
                op: "selectAtRandom",
                zone: object.zone,
                ...(Object.keys(object.filter).length > 0
                    ? { filter: object.filter }
                    : {}),
                count,
                bind,
            },
            move,
        ];
    // CR 400.1 — the two-zone pick ("from your hand or graveyard") is
    // `choose-graveyard-card`'s second pool, the one kind it pairs with.
    const choice: Extract<EffectOp, { op: "choice" }> = {
        op: "choice",
        kind:
            object.zone === "hand"
                ? "choose-hand-card"
                : "choose-graveyard-card",
        player: chooser,
        zone: object.zone,
        ...(Object.keys(object.filter).length > 0
            ? { filter: object.filter }
            : {}),
        // CR 202.3 — "with total mana value N or less": the set cap.
        ...(object.maxTotalManaValue !== undefined
            ? { maxTotalManaValue: object.maxTotalManaValue }
            : {}),
        count,
        prompt,
        bind,
    };
    return [choice, move];
}

/**
 * CR 400.1 — a frame destination as the `cards`-shape `moveZone` names it:
 * the top of the library is its own value, the bottom is the plain library
 * (the leg pushes, i.e. bottoms, the card).
 */
function movableDestination(to: ZoneRefIR): EffectMoveZone | "library-top" {
    if (to.zone === "library")
        return to.position === "top" ? "library-top" : "library";
    return to.zone;
}

/**
 * CR 101.4 — "Each player [may] put[s] a <type> card from their
 * graveyard/hand onto the battlefield": a `forEach` over the players, each
 * choosing one of their own cards, then the `moveZone` of that choice.
 */
function lowerEachPlayerPuts(
    sentence: Extract<EffectSentenceIR, { kind: "each-player-puts" }>,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { from, types, optional } = sentence;
    const noun = types.map((type) => type.toLowerCase());
    const list =
        noun.length === 1
            ? noun[0]!
            : `${noun.slice(0, -1).join(", ")}, or ${noun[noun.length - 1]}`;
    const article = /^[aeiou]/.test(list) ? "an" : "a";
    const bind = "$picked";
    return lowered([
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                {
                    op: "choice",
                    kind:
                        from === "graveyard"
                            ? "choose-graveyard-card"
                            : "choose-hand-card",
                    player: { ref: "$each" },
                    zone: from,
                    filter: {
                        type: types.length === 1 ? types[0]! : [...types],
                    },
                    count: optional ? { min: 0, max: 1 } : 1,
                    prompt: `${site.selfName}: put ${article} ${list} card from your ${from} onto the battlefield${optional ? " (or none)" : ""}.`,
                    bind,
                },
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: { ref: "$each" },
                    from,
                    to: "battlefield",
                },
            ],
        },
    ]);
}

/**
 * CR 603.7a + CR 603.7c — "At the beginning of the next end step, if any of
 * those cards remain exiled, put them into your graveyard, then create a
 * <token> for each card put into your graveyard this way.": a delayed trigger
 * whose body moves the exiled cards still there, frozen as the exile bound
 * them, and counts what reached the graveyard (a card played since left
 * exile; one a replacement sent elsewhere was not put there "this way").
 * DIVERGENCE (out of scope): the engine's delayed triggers carry no
 * intervening-if (CR 603.4), so with none left the trigger still resolves,
 * doing nothing.
 */
function lowerRemainExiled(
    remain: RemainExiledIR,
    exiled: string
): Lowered<EffectOp> {
    const token = lowerTokenSpec(remain.perCard);
    if (!token.ok) return token;
    return lowered({
        op: "delayedTrigger",
        timing: "next-end-step",
        oracleText:
            remain.followUp === undefined
                ? remain.printed
                : `${remain.printed} ${remain.followUp}`,
        capture: { $exiled: { select: { set: "bound", ref: exiled } } },
        effects: [
            {
                op: "moveZone",
                cards: { ref: "$exiled" },
                player: "controller",
                from: "exile",
                to: "graveyard",
                bindCount: "$moved",
            },
            {
                op: "createToken",
                token: token.value,
                controller: "controller",
                count: { ref: "$moved" },
            },
        ],
    });
}

/** CR 111.3 — the characteristics a defined token is created with. */
function lowerTokenSpec(token: TokenIR): Lowered<EffectTokenSpec> {
    // CR 702.1 — a keyword the engine does not implement is a token that
    // silently lacks it (Guard A, #962).
    const keywords =
        token.keyword === null
            ? []
            : [token.keyword, ...(token.andKeywords ?? [])];
    for (const keyword of keywords)
        if (keyword.status !== "implemented")
            return unlowerable(
                `the token's keyword "${keyword.ability}" is not implemented`
            );
    const spec: EffectTokenSpec = {
        name: token.name ?? token.subtypes.join(" "),
        // CR 205.2a — "artifact creature token": both card types, in the
        // order `GOLEM_TOKEN` writes them.
        types:
            token.noncreature !== undefined
                ? [token.noncreature]
                : token.artifact
                  ? ["Artifact", "Creature"]
                  : ["Creature"],
        ...(token.subtypes.length > 0 ? { subtypes: [...token.subtypes] } : {}),
        ...(token.legendary === true
            ? { supertypes: ["Legendary" as const] }
            : {}),
        ...(token.noncreature === undefined
            ? { power: token.power, toughness: token.toughness }
            : {}),
        colors: [...token.colors],
    };
    if (keywords.length > 0)
        spec.staticAbilities = keywords.map((keyword) => keyword.ability);
    if (token.perOther !== undefined) {
        const { power, toughness, subtype } = token.perOther;
        spec.staticEffectKeys = [
            `self-gets-per-other=${power}/${toughness}/${subtype}`,
        ];
    }
    if (token.saddleAndCrewBonus !== undefined) {
        spec.crewPowerBonus = token.saddleAndCrewBonus;
        spec.saddlePowerBonus = token.saddleAndCrewBonus;
    }
    const quotedAbilities = token.abilities ?? [];
    for (let i = 0; i < quotedAbilities.length; i++) {
        const slug = spec.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const fields = lowerTokenAbilityOf(
            quotedAbilities[i]!,
            `${slug}-token-ability${i === 0 ? "" : `-${i + 1}`}`
        );
        if (!fields.ok) return unlowerable(fields.reason);
        addTokenAbility(spec, fields.value);
    }
    return lowered(spec);
}

/**
 * CR 111.1 — create creature tokens (CR 205.2a: also artifacts when printed
 * so, and then colorless — CR 105.2c, `colors: []`), lowered to `createToken`
 * in the shape every hand-written producer writes: the controller creates them (CR 111.2),
 * the name is the one the sentence gives, else the subtypes — a DEVIATION from
 * CR 111.4, which appends the word "Token", kept because it is the
 * catalogue's convention for every unnamed token and the key
 * `token-prints.json` art is looked up by — and the art is NOT pinned on the spec: the runtime resolves
 * it per producer from `token-prints.json` (`tokenPrintIdFor`), and the
 * compiled pool's art-completeness guard (`tokenPrintLookup.test.ts`) holds
 * every compiled producer to it.
 *
 * "where X is that <noun>'s mana value" (CR 202.3) reads the object the
 * sentence before acted on, snapshotted by that Op's `bind` before it left
 * the battlefield (CR 608.2h) — the Artifact Mutation shape. A noun that is
 * not the announced object's type names an object we cannot point at.
 */
function lowerCreateToken(
    sentence: Extract<
        EffectSentenceIR,
        { kind: "create-token" } & CreateDefinedTokenIR
    >,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { token, count } = sentence;
    // CR 111.2 — "you" create the tokens unless the sentence names who does.
    const creator =
        sentence.creator === undefined
            ? lowered<EffectPlayerRef>("controller")
            : playerRef(sentence.creator, walk.targets, site);
    if (!creator.ok) return creator;
    const built = lowerTokenSpec(token);
    if (!built.ok) return built;
    const spec = built.value;
    // CR 508.4 — "that's tapped and attacking": the token enters tapped and
    // attacking, the shape Gut, True Soul Zealot's hand-written token writes.
    if (sentence.tapped === true) spec.entersTapped = true;
    if (sentence.tappedAndAttacking === true) {
        spec.entersTapped = true;
        spec.entersAttacking = true;
    }
    const op: Extract<EffectOp, { op: "createToken" }> = {
        op: "createToken",
        token: spec,
        controller: creator.value,
    };
    if (count.kind === "fixed") {
        if (count.value !== 1) op.count = count.value;
        // CR 111.1 — ONE token is an object later sentences can name; the
        // Op's `bind` names only the last of several, so more name none.
        else
            walk.introduced = {
                op,
                creature: token.noncreature === undefined,
                token: true,
                slots: walk.targets.requirements().length,
            };
        return lowered([op]);
    }
    if (count.kind === "announced-x") {
        // CR 107.3 — the count is the spell's own announced X.
        const x = lowerAmount({ kind: "x" }, site);
        if (!x.ok) return x;
        op.count = x.value;
        return lowered([op]);
    }
    if (count.kind === "nontoken-creatures-to-your-graveyard-this-turn") {
        // CR 700.4 — the controller's own per-turn tally: "your graveyard" is
        // the graveyard of the player who controls the ability.
        op.count = {
            nontokenCreaturesToGraveyardThisTurn: { of: "controller" },
        };
        return lowered([op]);
    }
    if (count.kind === "creatures-exiled-under-opponents-control-this-turn") {
        // CR 406.2 — the opponents' per-turn exile tally.
        op.count = {
            creaturesExiledUnderControlThisTurn: { of: "opponent" },
        };
        return lowered([op]);
    }
    if (count.kind === "counted") {
        const amount = lowerLifeAmount(count.amount, walk, site);
        if (!amount.ok) return amount;
        op.count = amount.value;
        return lowered([op]);
    }
    const actedOn = walk.actedOn;
    if (actedOn === null)
        return unlowerable(
            `"that ${count.noun}" names no object acted on before it (CR 608.2h)`
        );
    const type = actedOn.requirement.type;
    if (!namesActedOnObject(count.noun, actedOn.requirement))
        return unlowerable(
            `"that ${count.noun}" is not the ${JSON.stringify(type)} acted on before it`
        );
    const bind = actedOn.op.bind ?? walk.nextBind("that");
    actedOn.op.bind = bind;
    op.count = { ref: `${bind}.manaValue` };
    return lowered([op]);
}

/** Adds one quoted ability's fields to the token spec being built. */
function addTokenAbility(
    spec: EffectTokenSpec,
    fields: TokenAbilityFields
): void {
    if (fields.staticAbilities !== undefined)
        spec.staticAbilities = [
            ...(spec.staticAbilities ?? []),
            ...fields.staticAbilities,
        ];
    if (fields.staticEffectKeys !== undefined)
        spec.staticEffectKeys = [
            ...(spec.staticEffectKeys ?? []),
            ...fields.staticEffectKeys,
        ];
    if (fields.activatedAbilities !== undefined)
        spec.activatedAbilities = [
            ...(spec.activatedAbilities ?? []),
            ...fields.activatedAbilities,
        ];
    if (fields.triggeredAbilities !== undefined)
        spec.triggeredAbilities = [
            ...(spec.triggeredAbilities ?? []),
            ...fields.triggeredAbilities,
        ];
}

/**
 * Whether "that <noun>" names the one object the sentence before acted on.
 * A type word must BE the announced type. "That permanent" is the umbrella
 * noun (CR 110.1): it names one object on the battlefield whose every
 * announced type is a permanent type (Deliver from Chaos's "target artifact
 * or creature"), because `bind` snapshots exactly one object.
 */
function namesActedOnObject(
    noun: string,
    requirement: TargetRequirement
): boolean {
    if (
        typeof requirement.type === "string" &&
        requirement.type.toLowerCase() === noun
    )
        return true;
    if (noun !== "permanent") return false;
    const types = announcedTypes(requirement);
    return (
        types.length > 0 &&
        types.every((one) => ACTED_ON_PERMANENT_TYPES.has(one)) &&
        (requirement.zone === undefined ||
            requirement.zone === "battlefield") &&
        requirement.count === 1
    );
}

/**
 * CR 111.1 + CR 301.5 + CR 702.6a — a named colorless Equipment artifact
 * token: its printed static as token static keys (`cards/tokenStaticEffects`)
 * and its equip ability, the shape a hand-written one writes.
 */
function lowerEquipmentToken(
    equipment: CreateEquipmentTokenIR["equipment"]
): Lowered<EffectOp[]> {
    for (const keyword of equipment.keywords)
        if (keyword.status !== "implemented")
            return unlowerable(
                `the Equipment grants "${keyword.ability}", which is not implemented`
            );
    const slug = equipment.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const token: EffectTokenSpec = {
        name: equipment.name,
        types: ["Artifact"],
        subtypes: ["Equipment"],
        ...(equipment.legendary ? { supertypes: ["Legendary" as const] } : {}),
        staticEffectKeys: [
            `equipped-creature-gets=${equipment.power}/${equipment.toughness}`,
            ...equipment.keywords.map(
                (keyword) => `equipped-creature-has=${keyword.ability}` as const
            ),
        ],
        activatedAbilities: [
            equipAbility({
                id: `${slug}-token-equip`,
                cost: equipment.equip,
                oracleText: `Equip ${printManaCost(equipment.equip)}`,
            }),
        ],
    };
    return lowered([{ op: "createToken", token, controller: "controller" }]);
}

/**
 * CR 111.10 — "Create <count> [tapped] <Name> token[s]": the predefined token's
 * characteristics are its definition's (CR 111.10a Treasure … 111.10v
 * Mutagen), looked up in the engine's one name→spec table, so a compiled
 * Treasure is the very token every hand-written producer creates. The
 * controller creates them (CR 111.2). "Tapped" is the creating effect's own
 * modification (CR 111.10), carried on the spec as `entersTapped` — the shape
 * Mishra, Lost to Phyrexia's hand-written "two tapped Powerstone tokens"
 * writes.
 *
 * A predefined token is no creature, so it introduces no referent for a later
 * "that creature"; nothing after it is read as naming it.
 */
function lowerPredefinedToken(
    sentence: CreatePredefinedTokenIR,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const shared = PREDEFINED_TOKEN_SPECS[sentence.predefined];
    const token: EffectTokenSpec = structuredClone(shared);
    if (sentence.tapped) token.entersTapped = true;
    const op: Extract<EffectOp, { op: "createToken" }> = {
        op: "createToken",
        token,
        controller: "controller",
    };
    const { count } = sentence;
    if (count.kind === "announced-x") {
        // CR 107.3 — the count is the X this site announced; a site that
        // announces none refuses, exactly as every other X magnitude does.
        const x = lowerAmount({ kind: "x" }, site);
        if (!x.ok) return x;
        op.count = x.value;
    } else if (count.kind === "counted") {
        const amount = lowerLifeAmount(count.amount, walk, site);
        if (!amount.ok) return amount;
        op.count = amount.value;
    } else if (count.value !== 1) op.count = count.value;
    return lowered([op]);
}

/**
 * The binding the linked exile's snapshot travels under: written by the card
 * pass onto the exile instruction (`linkExile.ts`, `captureBinding`) and read
 * back here (`recallCapturedBinding`). One name per card, since a card links
 * at most one such exile.
 */
export const LINKED_EXILE_BINDING = "$exiled";

/**
 * CR 607.2a + CR 111.2 — "The exiled card's owner creates an X/X … creature
 * token, where X is the mana value of the exiled card". The exiled card is a
 * new object in exile (CR 400.7), and the leaves trigger resolves arbitrarily
 * long after the exile, so both reads come from the snapshot the exile
 * instruction took as the card left the battlefield (the deviation from
 * CR 608.2h's current-information read is stated in `linkExile.ts`), handed to
 * this source: `recallCapturedBinding` restores it, and the token is created by the
 * card's OWNER (CR 108.3), X/X from its mana value (CR 202.3). Nothing
 * captured — the exile found no target — declares nothing, so the token's
 * size and creator are unresolved and no token is created. Only a head that
 * names the linked exile may say "the exiled card".
 */
function lowerLinkedExileToken(
    token: LinkedExileTokenIR,
    site: SiteOptions
): Lowered<EffectOp[]> {
    if (site.antecedents?.exiledCard !== true)
        return unlowerable(
            '"the exiled card" names no exile linked to this ability (CR 607.2a)'
        );
    const size = { ref: `${LINKED_EXILE_BINDING}.manaValue` };
    return lowered([
        { op: "recallCapturedBinding", bind: LINKED_EXILE_BINDING },
        {
            op: "createToken",
            token: {
                name: token.subtypes.join(" "),
                types: ["Creature"],
                subtypes: [...token.subtypes],
                power: size,
                toughness: size,
                colors: [...token.colors],
            },
            controller: { ref: `${LINKED_EXILE_BINDING}.owner` },
        },
    ]);
}

/** CR 118.8b — the cost entries printed as "As an additional cost to cast
 *  this spell, you may <keyword action> …", which "this spell's additional
 *  cost" can name. */
const PLAIN_OPTIONAL_COSTS: ReadonlySet<AdditionalCostKeyword> = new Set([
    "blight",
]);

/**
 * CR 702.33d / 702.33f — the value a kicked gate reads.
 *
 * "Kicked" (CR 702.33d) is "any of that spell's kicker costs" paid, which is
 * the stack item's whole kicker tally — `{ kickerCount: true }`, the reading
 * the hand-written catalogue uses for the phrase. "Kicked with its {A}
 * kicker" (CR 702.33f) names ONE of two or more kicker costs by its printed
 * cost, and reads that kicker's own payment record. A cost that matches no
 * kicker, or more than one, is a sentence linked to nothing we can name.
 */
export function kickedValue(
    kicked: KickedRefIR,
    kickers: readonly KickerCost[]
): Lowered<EffectValue> {
    if (kickers.length === 0)
        return unlowerable(
            "a kicked condition on a card that prints no kicker (CR 702.33e)"
        );
    if (kicked.kind === "evidence") {
        // CR 701.59c / 607 — the linked ability reads this card's own entry.
        const entry = kickers.find((k) => k.keyword === "collect-evidence");
        return entry === undefined
            ? unlowerable(
                  '"if evidence was collected" on a card with no optional collect evidence cost (CR 701.59c)'
              )
            : lowered({ additionalCostPaid: entry.id });
    }
    if (kicked.kind === "gift") {
        // CR 702.174k — the gift was promised iff its cost entry was paid.
        const entry = kickers.find((k) => k.keyword === "gift");
        return entry === undefined
            ? unlowerable(
                  '"if the gift was promised" on a card with no gift (CR 702.174k)'
              )
            : lowered({ additionalCostPaid: entry.id });
    }
    if (kicked.kind === "bargained") {
        // CR 702.166b — bargained iff the bargain cost entry was paid.
        const entry = kickers.find((k) => k.keyword === "bargain");
        return entry === undefined
            ? unlowerable(
                  '"if this spell was bargained" on a card with no bargain (CR 702.166b)'
              )
            : lowered({ additionalCostPaid: entry.id });
    }
    if (kicked.kind === "additional-cost") {
        // CR 118.8b — "this spell's additional cost": the card's ONE optional
        // cost entry, and one printed as a plain keyword action ("you may
        // blight N"); beside a second cost entry the phrase names no one cost.
        const [entry, ...others] = kickers;
        return entry === undefined ||
            others.length > 0 ||
            entry.keyword === undefined ||
            !PLAIN_OPTIONAL_COSTS.has(entry.keyword)
            ? unlowerable(
                  '"if this spell\'s additional cost was paid" on a card with no single optional additional cost (CR 118.8b)'
              )
            : lowered({ additionalCostPaid: entry.id });
    }
    // CR 702.33d — "kicked" is about kicker costs alone.
    const kickerCosts = kickers.filter(
        (k) => k.keyword === undefined || k.keyword === "kicker"
    );
    if (kicked.kind === "any")
        return kickerCosts.length === 0
            ? unlowerable(
                  "a kicked condition on a card that prints no kicker (CR 702.33e)"
              )
            : lowered({ kickerCount: true });
    if (kickerCosts.length < 2)
        return unlowerable(
            'only a card with two or more kicker costs names "its [A] kicker" (CR 702.33f)'
        );
    const printed = manaKey(kicked.mana);
    const named = kickerCosts.filter(
        (k) => k.mana !== undefined && manaKey(k.mana) === printed
    );
    if (named.length !== 1)
        return unlowerable(
            `"its kicker" names ${named.length} of this card's kicker costs (CR 702.33f)`
        );
    return lowered({ additionalCostPaid: named[0]!.id });
}

/** A key-order-insensitive identity for a fixed `ManaCost` (no nested pips). */
function manaKey(mana: ManaCost): string {
    return JSON.stringify(
        Object.entries(mana).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    );
}

/**
 * CR 401.4 — look at (CR 701.20a: or reveal) the top of your library and route
 * it: `lookDistribute`, the Op every hand-written card of this shape uses.
 *
 * "Put all <Subtype> cards revealed this way into your hand" keeps EVERY
 * matching card: `take` is the whole window and `optional: false`, so the
 * clamp to the matching count (`lookDistribute` keeps at most the filtered
 * cards) makes the keep exactly "all of them". "Put <N> of them" is a pick of
 * N. The rest go to the bottom in the owner's chosen order (CR 401.4) by
 * default, in a random order (`randomBottom`), or to the graveyard.
 */
function lowerLookDistribute(
    sentence: Extract<EffectSentenceIR, { kind: "look-distribute" }>,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    // CR 107.3 — a counted window ("where X is the number of lands you
    // control") reads its set as the look resolves.
    const look = lowerLifeAmount(sentence.count, walk, site);
    if (!look.ok) return look;
    const route = sentence.route;
    if (route.kind === "split-hand-bottom-exile")
        return lowerWindowSplit(look.value, route.play, walk);
    if (route.kind === "revealed-pick-offer")
        return lowerRevealedPickOffer(look.value, route, walk);
    if (route.kind === "all-of-type" || route.kind === "all-of-chosen-type") {
        // CR 701.20a — the revealed window splits with no player choice:
        // every card of the type to the hand, the rest to the graveyard
        // (`digMatchingToHand`, the Op where the filter alone decides).
        const dig = (type: CardType): EffectOp => ({
            op: "digMatchingToHand",
            player: "controller",
            look: look.value,
            filter: { type },
            destination: "graveyard",
        });
        if (route.kind === "all-of-type") return lowered([dig(route.type)]);
        // CR 608.2d — the type is chosen as the effect applies, before the
        // reveal: one mode per printed type, each running its own split.
        return lowered([
            {
                op: "optionChoice",
                prompt: `${route.prompt} (${site.selfName}).`,
                modes: route.types.map((type) => ({
                    id: type,
                    label: type,
                    effects: [dig(type)],
                })),
            },
        ]);
    }
    if (route.kind === "all-of-subtype")
        return lowered([
            {
                op: "lookDistribute",
                player: "controller",
                look: look.value,
                take: look.value,
                keepTo: "hand",
                filter: { subtype: route.subtype },
                optional: false,
                reveal: "window",
            },
        ]);
    if (route.kind === "pick-from-among") {
        // CR 608.2c — "them" is the window: one card the filter admits ("up to
        // two" of them), which the controller may decline. CR 701.20a — a revealed
        // window shows every card; a look shows only the card "reveal it"
        // names, after the pick. `foldLibraryRoute` admits only those two.
        // CR 110.1 — a pick onto the battlefield PUTS the card there (never
        // casts it), and shows it by doing so: no reveal is lowered.
        const onto = route.pick.to === "battlefield";
        if (route.mandatory === true) {
            // CR 609.3 — no "You may": a card the filter admits is taken
            // (`optional` omitted, the keep clamped to what matches). CR
            // 701.20a — the window was revealed, so every card is shown.
            const op: Extract<EffectOp, { op: "lookDistribute" }> = {
                op: "lookDistribute",
                keepTo: "battlefield",
                player: "controller",
                look: look.value,
                take: 1,
                filter: route.pick.pick.filter,
                ...(route.pick.tapped === true ? { tapped: true } : {}),
                reveal: "window",
            };
            return lowered([withLibraryRest(op, route.rest)]);
        }
        const op: Extract<EffectOp, { op: "lookDistribute" }> = {
            op: "lookDistribute",
            keepTo: onto ? "battlefield" : "hand",
            player: "controller",
            look: look.value,
            // CR 107.1c — "any number of" may keep the whole window; the
            // filter clamps the keep to the cards it admits.
            take:
                route.pick.anyNumber === true
                    ? look.value
                    : (route.pick.upTo ?? 1),
            filter: route.pick.pick.filter,
            optional: true,
            ...(onto
                ? route.pick.tapped === true
                    ? { tapped: true }
                    : {}
                : { reveal: sentence.reveal ? "window" : "kept" }),
        };
        return lowered([withLibraryRest(op, route.rest)]);
    }
    if (route.kind === "pick-per-category") {
        // CR 608.2c — one keep per category out of the revealed window; a
        // card matching several categories is kept for only one of them.
        const op: Extract<EffectOp, { op: "revealAndCategorize" }> =
            route.axis === "card-type"
                ? {
                      // CR 205.2a — "you may put a card of that type": each
                      // card type is a category, and the pick may take none.
                      op: "revealAndCategorize",
                      player: "controller",
                      look: look.value,
                      reveal: "window",
                      optional: true,
                      categories: CARD_TYPES.map((type) => ({
                          label: type,
                          filter: { type },
                      })),
                      prompt: "Put up to one card of each card type into your hand.",
                  }
                : {
                      // CR 105.5 — "choose a card that's exactly those
                      // colors": mandatory, one per color pair.
                      op: "revealAndCategorize",
                      player: "controller",
                      look: look.value,
                      reveal: "window",
                      categories: COLOR_PAIR_CATEGORIES.map((pair) => ({
                          label: pair.label,
                          filter: exactColorsFilter(pair.colors),
                      })),
                      prompt: "Choose a card of each color pair to put into your hand.",
                  };
        if (route.rest === "graveyard") op.destination = "graveyard";
        if (route.rest === "bottom-random-order") op.randomBottom = true;
        return lowered([op]);
    }
    const take = lowerAmount(route.count, site);
    if (!take.ok) return take;
    const op: Extract<EffectOp, { op: "lookDistribute" }> = {
        op: "lookDistribute",
        keepTo: "hand",
        player: "controller",
        look: look.value,
        take: take.value,
    };
    return lowered([withLibraryRest(op, route.rest)]);
}

/**
 * CR 701.20e + CR 608.2c — "Put one of them into your hand, put one of them on
 * the bottom of your library, and exile one of them. You may play the exiled
 * card this turn.": the looked-at window outlives the look (`libraryLook`
 * binds it), the hand pick moves first, then the exile pick, then whatever of
 * the window is still in the library — the one card left — goes to the
 * bottom. Picking the exiled card of the last two is picking the bottomed
 * one, so the two choices are the printed ones. CR 305.1 — "play": a land
 * exiled this way is playable too. A window of two fills the hand pick, then
 * the exile pick, and bottoms nothing — the order the hand-written card
 * resolved in; the printed order would bottom before it exiles.
 */
function lowerWindowSplit(
    look: EffectValue,
    play: ImpulseWindowIR | undefined,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    if (play === undefined)
        return unlowerable(
            '"exile one of them" is read only with "You may play the exiled card" behind it'
        );
    const window = walk.nextBind("window");
    const hand = walk.nextBind("hand");
    const exiled = walk.nextBind("exiled");
    const pick = (prompt: string, bind: string): EffectOp => ({
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: window }],
        count: 1,
        prompt,
        bind,
    });
    return lowered([
        {
            op: "libraryLook",
            action: "look",
            player: "controller",
            count: look,
            bind: window,
        },
        pick("Put one of them into your hand.", hand),
        {
            op: "moveZone",
            cards: { ref: hand },
            player: "controller",
            from: "library",
            to: "hand",
        },
        pick(
            "Exile one of them. The other goes on the bottom of your library.",
            exiled
        ),
        {
            op: "moveZone",
            cards: { ref: exiled },
            player: "controller",
            from: "library",
            to: "exile",
        },
        {
            op: "grantCastFromExile",
            card: { ref: exiled },
            player: "controller",
            window: play,
            includesLand: true,
        },
        {
            op: "moveZone",
            cards: { ref: window },
            player: "controller",
            from: "library",
            to: "library-bottom-random",
        },
    ]);
}

type TopCardFrame = Extract<FrameIR, { frame: "topCard" }>;

/** The mana value of the top card bound as `card`, read where it still is
 *  (CR 202.3e — an X in its cost is 0 there). */
function topCardManaValue(card: string): EffectValue {
    return {
        sum: {
            of: { ref: card },
            read: "manaValue",
            zone: "library",
            player: "controller",
        },
    };
}

/** What a run asks of the card bound as `card`, as a filter over it. */
function topCardFilter(
    condition: TopCardConditionIR | null,
    site: SiteOptions
): Lowered<EffectCardFilter | null> {
    if (condition === null) return lowered(null);
    switch (condition.kind) {
        case "matches":
            return lowered(condition.filter);
        // CR 205.3m — read off the permanent the ability is printed on.
        case "shares-creature-type":
            return site.resolvingSpell === true
                ? unlowerable(
                      "only a permanent's ability has a creature to share a type with"
                  )
                : lowered({ sharesCreatureTypeWith: { ref: "$source" } });
        case "same-mana-value-as-spell":
            return unlowerable(
                "a comparison with a spell is no filter over a card"
            );
    }
}

/** What a run asks of the card bound as `card`, as a predicate. An empty
 *  library bound nothing, so there is no card to ask about (CR 609.3). */
function topCardPredicate(
    condition: TopCardConditionIR | null,
    card: string,
    site: SiteOptions
): Lowered<readonly EffectPredicate[]> {
    const present: EffectPredicate = { picksNonEmpty: { ref: card } };
    if (condition === null) return lowered([present]);
    if (condition.kind === "same-mana-value-as-spell") {
        const spell = site.antecedents?.spell;
        if (spell === undefined)
            return unlowerable('"that spell" names no spell at this site');
        // CR 202.3e — the spell's X counts on the stack, the card's does not.
        return lowered([
            present,
            {
                left: { manaValue: { of: spell } },
                op: "eq",
                right: topCardManaValue(card),
            },
        ]);
    }
    const filter = topCardFilter(condition, site);
    if (!filter.ok) return filter;
    return lowered([
        {
            picksMatchFilter: { ref: card },
            player: "controller",
            zone: "library",
            filter: filter.value!,
        },
    ]);
}

/** `then` behind every predicate, outermost first. */
function behindPredicates(
    predicates: readonly EffectPredicate[],
    then: EffectOp[]
): EffectOp[] {
    return predicates.reduceRight<EffectOp[]>(
        (inner, predicate) => [{ op: "if", predicate, then: inner }],
        then
    );
}

/** The card bound as `card`, moved out of the library where `move` says. */
function moveTopCard(card: string, move: TopCardMoveIR): EffectOp {
    return {
        op: "moveZone",
        cards: { ref: card },
        player: "controller",
        from: "library",
        // One card on the bottom has no order to randomise (CR 401.4).
        to: move.to === "library-bottom" ? "library-bottom-random" : move.to,
        ...(move.tapped ? { tapped: true } : {}),
    };
}

const TOP_CARD_PLACE: Record<TopCardMoveIR["to"], string> = {
    hand: "into your hand",
    battlefield: "onto the battlefield",
    graveyard: "into your graveyard",
    "library-bottom": "on the bottom of your library",
};

/** `ops`, behind a cost-free yes or no (CR 608.2d). */
function offered(
    prompt: string,
    ops: EffectOp[],
    walk: SentenceWalk
): EffectOp[] {
    const bind = walk.nextBind("may");
    return [
        { op: "mayPay", player: "controller", prompt, bind },
        { op: "if", predicate: { binding: bind }, then: ops },
    ];
}

/**
 * CR 701.20 + CR 608.2c — a run about the top card of the controller's library
 * (`topCardSentence.ts`). The window binds the card where it is; every later
 * instruction reads or moves it by that binding, so the card stays on top
 * unless one of them moves it.
 */
function lowerTopCard(
    frame: TopCardFrame,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const { window } = frame;
    // CR 608.2c — a revealed card routed by what it is, with nothing to choose:
    // one Op says it whole.
    if (
        frame.then === "put" &&
        window.act === "reveal" &&
        !window.optional &&
        !frame.move.tapped &&
        frame.move.to !== "library-bottom" &&
        frame.fallback?.optional !== true &&
        frame.fallback?.to !== "library-bottom"
    ) {
        const filter = topCardFilter(frame.condition, site);
        if (!filter.ok) return filter;
        return lowered([
            {
                op: "revealTopAndRoute",
                player: "controller",
                routes: [{ filter: filter.value!, to: frame.move.to }],
                fallback: frame.fallback?.to ?? "stay",
            },
        ]);
    }
    const card = walk.nextBind("window");
    const opening: EffectOp =
        window.act === "look"
            ? {
                  op: "libraryLook",
                  action: "look",
                  player: "controller",
                  count: 1,
                  bind: card,
              }
            : {
                  op: "reveal",
                  player: "controller",
                  zone: "library",
                  count: 1,
                  bind: card,
              };
    const body =
        frame.then === "effect"
            ? lowerTopCardEffect(frame, card, walk, site)
            : window.act === "look"
              ? lowerTopCardOffer(frame, card, walk, site)
              : lowerTopCardRoute(frame, card, walk, site);
    if (!body.ok) return body;
    const ops = [opening, ...body.value];
    return lowered(
        window.optional
            ? offered(
                  `${window.act === "look" ? "Look at" : "Reveal"} the top card of your library?`,
                  ops,
                  walk
              )
            : ops
    );
}

/** An effect that reads the revealed card, or happens because of what it is. */
function lowerTopCardEffect(
    frame: Extract<TopCardFrame, { then: "effect" }>,
    window: string,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const ops: EffectOp[] = [];
    let card = window;
    if (frame.offer !== undefined) {
        // CR 701.20e — only the controller has seen the card, so the offer is
        // a pick of it or of nothing; a card it may not show is not pickable.
        const filter = topCardFilter(frame.offer.condition, site);
        if (!filter.ok) return filter;
        card = walk.nextBind("revealed");
        ops.push(
            topCardPick(
                window,
                card,
                filter.value,
                "You may reveal that card."
            ),
            { op: "reveal", player: "controller", cards: { ref: card } }
        );
    }
    const predicates = topCardPredicate(frame.condition, card, site);
    if (!predicates.ok) return predicates;
    const outer = walk.topCard;
    walk.topCard = card;
    // CR 608.2c — from the reveal on, "that card" is the revealed one, not the
    // object an earlier sentence handled.
    walk.actedOn = null;
    walk.revealedAtRandom = null;
    const inner = gatedSentence(frame.effect, walk, site);
    walk.topCard = outer;
    if (!inner.ok) return inner;
    // CR 608.2c — a mandatory reveal gates nothing: an effect that only reads
    // the card's value happens over an empty library too, for 0.
    const always = frame.condition === null && !frame.window.optional;
    ops.push(
        ...(always && frame.offer === undefined
            ? inner.value
            : behindPredicates(predicates.value, inner.value))
    );
    return lowered(ops);
}

/** The pick of the one looked-at card, or of nothing. */
function topCardPick(
    window: string,
    bind: string,
    filter: EffectCardFilter | null,
    prompt: string
): EffectOp {
    return {
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: window }],
        ...(filter === null ? {} : { filter }),
        count: { min: 0, max: 1 },
        prompt,
        bind,
    };
}

/**
 * CR 701.20e + CR 608.2c — a card only looked at, offered to the battlefield or
 * (revealed) to the hand: the offer is a pick of it or of nothing, a card that
 * does not match is never offered, and the fallback covers both.
 */
function lowerTopCardOffer(
    frame: Extract<TopCardFrame, { then: "put" }>,
    window: string,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const filter = topCardFilter(frame.condition, site);
    if (!filter.ok) return filter;
    const printed =
        frame.condition.kind === "matches"
            ? frame.condition.card.replace(/^an? /, "the ")
            : "that card";
    const put = walk.nextBind("put");
    const { move, fallback } = frame;
    const ops: EffectOp[] = [
        topCardPick(
            window,
            put,
            filter.value,
            frame.reveals
                ? `You may reveal ${printed} and put it into your hand.`
                : `You may put ${printed} onto the battlefield${move.tapped ? " tapped" : ""}.`
        ),
        ...(frame.reveals
            ? [
                  {
                      op: "reveal",
                      player: "controller",
                      cards: { ref: put },
                  } satisfies EffectOp,
              ]
            : []),
        moveTopCard(put, move),
    ];
    if (fallback === undefined) return lowered(ops);
    // CR 609.3 — a card already put elsewhere is no longer in the library, so
    // the mandatory move finds nothing to do.
    if (!fallback.optional)
        return lowered([...ops, moveTopCard(window, fallback)]);
    return lowered([
        ...ops,
        {
            op: "if",
            predicate: {
                picksMatchFilter: { ref: window },
                player: "controller",
                zone: "library",
                filter: {},
            },
            then: offered(
                `Put the card ${TOP_CARD_PLACE[fallback.to]}?`,
                [moveTopCard(window, fallback)],
                walk
            ),
        },
    ]);
}

/** CR 701.20a — a revealed card put where the sentence says for what it is,
 *  by the moves one routing Op does not spell: tapped, to the bottom, or an
 *  optional "Otherwise". */
function lowerTopCardRoute(
    frame: Extract<TopCardFrame, { then: "put" }>,
    window: string,
    walk: SentenceWalk,
    site: SiteOptions
): Lowered<EffectOp[]> {
    const predicates = topCardPredicate(frame.condition, window, site);
    if (!predicates.ok) return predicates;
    const [predicate] = predicates.value;
    const { fallback } = frame;
    const otherwise =
        fallback === undefined
            ? undefined
            : fallback.optional
              ? offered(
                    `Put the card ${TOP_CARD_PLACE[fallback.to]}?`,
                    [moveTopCard(window, fallback)],
                    walk
                )
              : [moveTopCard(window, fallback)];
    const branch: EffectOp = {
        op: "if",
        predicate: predicate!,
        then: [moveTopCard(window, frame.move)],
        ...(otherwise === undefined ? {} : { else: otherwise }),
    };
    // An empty library has no card to put anywhere (CR 609.3).
    return lowered(
        fallback?.optional === true
            ? behindPredicates([{ picksNonEmpty: { ref: window } }], [branch])
            : [branch]
    );
}

/**
 * CR 608.2c + CR 701.20a — "You may reveal a creature card … from among them.
 * You may put it onto the battlefield if it's your turn. If you don't put it
 * onto the battlefield, put it into your hand. Put the rest …": the look is
 * private and binds the window, the pick of zero or one is shown to every
 * player, and the offer is asked only for a card that was revealed while the
 * controller is the active player (CR 102.1). Each later move takes what is
 * still in the library: the revealed card if it was not put onto the
 * battlefield, for whatever reason, then the rest of the window.
 */
function lowerRevealedPickOffer(
    look: EffectValue,
    route: Extract<LibraryRouteIR, { kind: "revealed-pick-offer" }>,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    if (route.rest !== "bottom-random-order")
        return unlowerable(
            "a revealed pick offered to the battlefield is read only with the rest on the bottom in a random order"
        );
    const window = walk.nextBind("window");
    const revealed = walk.nextBind("revealed");
    const put = walk.nextBind("put");
    const move = (
        ref: string,
        to: "battlefield" | "hand" | "library-bottom-random"
    ): EffectOp => ({
        op: "moveZone",
        cards: { ref },
        player: "controller",
        from: "library",
        to,
    });
    return lowered([
        {
            op: "libraryLook",
            action: "look",
            player: "controller",
            count: look,
            bind: window,
        },
        {
            op: "choice",
            kind: "choose-library-card",
            player: "controller",
            zone: "library",
            candidates: [{ ref: window }],
            filter: route.pick.filter,
            count: { min: 0, max: 1 },
            prompt: `You may reveal ${route.pick.card}.`,
            bind: revealed,
        },
        { op: "reveal", player: "controller", cards: { ref: revealed } },
        {
            op: "if",
            predicate: { picksNonEmpty: { ref: revealed } },
            then: [
                {
                    op: "if",
                    predicate: { isActivePlayer: "controller" },
                    then: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Put the revealed card onto the battlefield?",
                            bind: put,
                        },
                        {
                            op: "if",
                            predicate: { binding: put },
                            then: [move(revealed, "battlefield")],
                        },
                    ],
                },
            ],
        },
        move(revealed, "hand"),
        move(window, "library-bottom-random"),
    ]);
}

/**
 * CR 105.5 — "a color pair … means exactly two of the five colors", the ten
 * pairs in the order the rule lists them.
 */
const COLOR_PAIR_CATEGORIES: readonly {
    readonly label: string;
    readonly colors: readonly [Color, Color];
}[] = [
    { label: "White and blue", colors: ["W", "U"] },
    { label: "White and black", colors: ["W", "B"] },
    { label: "Blue and black", colors: ["U", "B"] },
    { label: "Blue and red", colors: ["U", "R"] },
    { label: "Black and red", colors: ["B", "R"] },
    { label: "Black and green", colors: ["B", "G"] },
    { label: "Red and green", colors: ["R", "G"] },
    { label: "Red and white", colors: ["R", "W"] },
    { label: "Green and white", colors: ["G", "W"] },
    { label: "Green and blue", colors: ["G", "U"] },
];

/**
 * CR 105.2 + CR 105.2b — a card that is EXACTLY the two `colors`: none of the
 * other three, and at least two colors, so both of the pair (a mono-coloured
 * card of either colour and a colourless card both fail the count).
 */
function exactColorsFilter(colors: readonly [Color, Color]): EffectCardFilter {
    return {
        excludeColor: (["W", "U", "B", "R", "G"] as const).filter(
            (color) => !colors.includes(color)
        ),
        colorCountAtLeast: 2,
    };
}

/**
 * CR 701.17a + CR 400.2 — "Mill N cards. You may put a land card from among
 * them into your hand.": the pick reaches EXACTLY the cards this mill put into
 * the graveyard, never one that was already there. `mill.bindAll` records the
 * milled set and the public-zone `choice.candidates` scopes the pick to it
 * (issue #2600). Only your own mill: "your hand" is the controller's, and a
 * card milled from another player's library is not theirs to take.
 */
function lowerMillPick(
    player: EffectPlayerRef,
    count: EffectValue,
    pick: AmongPickSentenceIR,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    if (player !== "controller")
        return unlowerable('"from among them" picks from your own mill only');
    // CR 400.2 — a milled card is public; there is nothing for "reveal" to show.
    if (pick.reveal)
        return unlowerable(
            'a milled card is already public; "reveal it" shows nothing'
        );
    const milled = walk.nextBind("milled");
    const picked = walk.nextBind("pick");
    return lowered([
        { op: "mill", player, count, bindAll: milled },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            candidates: [{ ref: milled }],
            filter: pick.pick.filter,
            // CR 608.2d — a mandatory pick of a set with no match does
            // nothing; the count is clamped to what the set holds.
            count: pick.mandatory === true ? 1 : { min: 0, max: 1 },
            prompt: `${pick.mandatory === true ? "Put" : "You may put"} ${pick.pick.card} from among the milled cards into your hand.`,
            bind: picked,
        },
        {
            op: "moveZone",
            cards: { ref: picked },
            player: "controller",
            from: "graveyard",
            to: "hand",
        },
    ]);
}

/**
 * CR 608.2c + CR 701.17a — "Mill N cards. Then put a creature card from among
 * them onto the battlefield.": the same bound-set scoping as `lowerMillPick`,
 * but the pick is MANDATORY (`count: 1`, clamped to what the set holds, so a
 * set with no match does nothing — CR 608.2d) and the card enters the
 * battlefield. Only your own mill.
 */
function lowerMillPutOntoBattlefield(
    player: EffectPlayerRef,
    count: EffectValue,
    pick: AmongPickIR,
    walk: SentenceWalk
): Lowered<EffectOp[]> {
    if (player !== "controller")
        return unlowerable('"from among them" picks from your own mill only');
    // CR 110.4a — only a permanent card can be put onto the battlefield.
    const types = [pick.filter.type].flat();
    if (
        pick.filter.type === undefined ||
        !types.every((t) => ACTED_ON_PERMANENT_TYPES.has(t as string))
    )
        return unlowerable(
            "only a permanent card is put onto the battlefield from among them"
        );
    const milled = walk.nextBind("milled");
    const picked = walk.nextBind("pick");
    return lowered([
        { op: "mill", player, count, bindAll: milled },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            candidates: [{ ref: milled }],
            filter: pick.filter,
            count: 1,
            prompt: `Put ${pick.card} from among the milled cards onto the battlefield.`,
            bind: picked,
        },
        {
            op: "moveZone",
            cards: { ref: picked },
            player: "controller",
            from: "graveyard",
            to: "battlefield",
        },
    ]);
}

/** CR 401.4 — where the cards a `lookDistribute` does not keep go. */
function withLibraryRest(
    op: Extract<EffectOp, { op: "lookDistribute" }>,
    rest: LibraryRestIR
): Extract<EffectOp, { op: "lookDistribute" }> {
    if (rest === "graveyard") op.destination = "graveyard";
    if (rest === "bottom-random-order") op.randomBottom = true;
    return op;
}

/**
 * CR 404.1 + CR 110.4 — does the requirement announce permanent cards in YOUR
 * graveyard? ONE permanent type: a list in `requirement.type` is an OR to the
 * engine ("artifact creature card" would admit any artifact card or any
 * creature card), and a non-permanent type ("card", instant, sorcery) names an
 * object that cannot enter the battlefield.
 */
function namesYourReanimableCard(requirement: TargetRequirement): boolean {
    return (
        requirement.zone === "graveyard" &&
        requirement.controller === "you" &&
        (typeof requirement.type === "string"
            ? ACTED_ON_PERMANENT_TYPES.has(requirement.type) ||
              namesArtifactSubtypeCard(requirement)
            : namesEveryPermanentType(requirement.type))
    );
}

/**
 * CR 601.2c + CR 603.6a — "Return up to two target creature cards from your
 * graveyard to the battlefield": ONE instruction over every announced card, so
 * the cards enter as one event and each sees the others enter. The batch reads
 * the announced graveyard set, so the group takes no positional slot whatever
 * its width ("two", "up to three", X).
 */
function lowerGroupReturn(
    subject: Extract<SubjectIR, { kind: "target" | "target-group" }>,
    slots: TargetSlots,
    site: SiteOptions,
    tapped: boolean,
    attacking: boolean
): Lowered<EffectOp[]> {
    const { requirement } = subject;
    if (!namesYourReanimableCard(requirement))
        return unlowerable(
            "a group returned to the battlefield names permanent cards in your graveyard (CR 110.4)"
        );
    if (attacking)
        return unlowerable(
            "a group returned to the battlefield attacking has no encoding (CR 508.4)"
        );
    // CR 107.3 — the width, or the bound, reads the X the source announced.
    if (
        (requirement.count === "X" ||
            requirement.mvFilter?.equals === "X" ||
            requirement.mvFilter?.max === "X") &&
        !site.allowX
    )
        return unlowerable(
            "a returned group reads X but its source announces no {X} (CR 107.3)"
        );
    const index = slots.allocate(
        requirement,
        subject.kind === "target" ? printedExclusion(subject) : false,
        "narrowed"
    );
    if (!index.ok) return index;
    return lowered([
        {
            op: "forEach",
            select: { set: "targets", zone: "graveyard" },
            simultaneous: true,
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    to: "battlefield",
                    // CR 110.5b — part of every member's entry.
                    ...(tapped ? { tapped: true } : {}),
                },
            ],
        },
    ]);
}

/**
 * CR 400.6 — a zone change of an object already in play.
 *
 * Only the destinations whose `moveZone` shape is unambiguous are lowered.
 * "to the top of your library" exists in the engine but reads a DIFFERENT
 * source zone than the one this sentence implies, and guessing the source is
 * how a recursion effect becomes a reanimation one. "To the battlefield" is
 * lowered for exactly ONE source: a target, or a group of them, in YOUR
 * graveyard, where the sentence itself names the zone it leaves.
 */
function lowerMoveZone(
    subject: SubjectIR,
    zone: ZoneRefIR,
    slots: TargetSlots,
    site: SiteOptions,
    under?: "you",
    tapped = false,
    withCounter?: string,
    attacking = false
): Lowered<EffectOp[]> {
    // CR 110.5b — "onto the battlefield tapped": the entering permanent.
    // CR 508.4 — "… and attacking": it enters into the combat as well.
    const entering = (
        op: Extract<EffectOp, { op: "moveZone" }>
    ): Extract<EffectOp, { op: "moveZone" }> => ({
        ...op,
        ...(tapped ? { tapped: true } : {}),
        ...(attacking ? { attacking: true } : {}),
    });
    // CR 508.4 — the attacking entry rides only the reanimation of one
    // announced card from your graveyard (the frame admits no other object);
    // every other zone pair below would drop it, so it is refused there.
    if (
        attacking &&
        (zone.zone !== "battlefield" ||
            under !== undefined ||
            subject.kind !== "target" ||
            subject.requirement.zone !== "graveyard")
    )
        return unlowerable(
            '"tapped and attacking" rides only an announced card returned from your graveyard to the battlefield'
        );
    // CR 122.6 + CR 122.1b — "return target … card from your graveyard to
    // the battlefield with an indestructible counter on it": the counter is
    // placed AS the card enters (`entersWithCounters`). Read on the
    // reanimation below only; every other zone pair refuses it.
    if (withCounter !== undefined) {
        if (
            under !== undefined ||
            zone.zone !== "battlefield" ||
            subject.kind !== "target" ||
            subject.requirement.zone !== "graveyard" ||
            subject.requirement.controller !== "you" ||
            subject.requirement.count !== 1
        )
            return unlowerable(
                "an entry counter rides only one announced card returned from your graveyard to the battlefield"
            );
        const plain = lowerMoveZone(
            subject,
            zone,
            slots,
            site,
            under,
            tapped,
            undefined,
            attacking
        );
        if (!plain.ok) return plain;
        return lowered(
            plain.value.map((op) =>
                op.op === "moveZone"
                    ? { ...op, entersWithCounters: { [withCounter]: 1 } }
                    : op
            )
        );
    }
    // CR 110.2a + CR 400.7 — "put target creature card from a graveyard onto
    // the battlefield under your control": ANY graveyard, the controller of
    // the ability controls the new object. One announced permanent card.
    if (under === "you") {
        if (
            zone.zone !== "battlefield" ||
            subject.kind !== "target" ||
            subject.requirement.zone !== "graveyard" ||
            subject.requirement.count !== 1 ||
            typeof subject.requirement.type !== "string" ||
            !ACTED_ON_PERMANENT_TYPES.has(subject.requirement.type)
        )
            return unlowerable(
                "only one permanent card from a graveyard is put under your control in grammar v0"
            );
        const taken = objectSelectors(subject, slots, site);
        if (!taken.ok) return taken;
        return lowered(
            taken.value.map((target) =>
                entering({
                    op: "moveZone",
                    target,
                    to: "battlefield",
                    controller: "controller",
                })
            )
        );
    }
    // CR 400.7 + CR 110.2a — "put it onto the battlefield" behind a head
    // that put the SOURCE into a graveyard: the card enters from the zone the
    // head put it in, under the control of the player the effect tells to
    // put it there (the ability's controller), or of its owner when the line
    // says so. CR 113.8 — a head that fires from the graveyard (its card is
    // `$source` itself) has the owner for controller, the `moveZone`
    // default; only a battlefield departure's controller may be another
    // player. A card gone from there by resolution is a new object
    // (CR 400.7), and `moveZone` leaves it where it is.
    if (zone.zone === "battlefield" && namesOwnCardInGraveyard(subject, site))
        return lowered([
            entering({
                op: "moveZone",
                target: { ref: "$source" },
                to: "battlefield",
                ...(zone.owner === "its-owner" || firesFromGraveyard(site)
                    ? {}
                    : { controller: "controller" as const }),
            }),
        ]);
    // CR 400.7e — "return that card to its owner's hand": the card the site's
    // zone change put into a graveyard. Only the hand is read — the one
    // destination a printed line asks for — so no other zone pair is claimed.
    if (subject.kind === "that-card") {
        const card = site.antecedents?.card;
        if (card === undefined)
            return unlowerable('"that card" names no card at this site');
        // A self head calls its own card "it" ("shuffle it into …"); "that
        // card" there names no other card, and is left unread.
        if (firesFromGraveyard(site))
            return unlowerable(
                '"that card" behind a self head names no card but the source'
            );
        // CR 701.13a — "exile that card": the card sits in a graveyard, so it
        // is the graveyard-card `moveZone`, not the battlefield `exile` Op.
        if (zone.zone === "exile")
            return lowered([{ op: "moveZone", target: card, to: "exile" }]);
        // CR 110.2a — "return that card to the battlefield", only behind a
        // head that makes the card's owner the ability's controller — or
        // "… under its owner's control", which names the owner outright: the
        // `moveZone` default (no `controller`) is exactly that player.
        if (zone.zone === "battlefield") {
            if (
                zone.owner !== "its-owner" &&
                site.antecedents?.cardOwnedByController !== true
            )
                return unlowerable(
                    '"that card" may be put onto the battlefield only from its controller\'s own graveyard'
                );
            return lowered([
                entering({ op: "moveZone", target: card, to: "battlefield" }),
            ]);
        }
        // CR 401.2 — "put it on top of / on the bottom of its owner's
        // library": the card moves by id and the top is the 1-based slot the
        // target shape repositions to; no position pushes, i.e. bottoms it.
        if (zone.zone === "library" && zone.owner === "its-owner")
            return lowered([
                zone.position === "top"
                    ? { op: "moveZone", target: card, to: "library-top" }
                    : { op: "moveZone", target: card, to: "library" },
            ]);
        if (zone.zone !== "hand" || zone.owner !== "its-owner")
            return unlowerable(
                "\"that card\" is returned only to its owner's hand, to exile, to the battlefield or to an end of its owner's library"
            );
        return lowered([{ op: "moveZone", target: card, to: "hand" }]);
    }
    // CR 603.6a — several announced cards from your graveyard to the
    // battlefield enter as ONE event, which one `moveZone` per slot does not
    // say.
    if (
        zone.zone === "battlefield" &&
        (subject.kind === "target-group" ||
            (subject.kind === "target" &&
                !namesAtMostOneObject(subject.requirement.count))) &&
        subject.requirement.zone === "graveyard"
    )
        return lowerGroupReturn(subject, slots, site, tapped, attacking);
    // CR 400.3 + CR 110.1 — "Return all permanents to their owners' hands":
    // one `moveZone` to the hand per swept permanent. Only the hand: it is the
    // one destination a printed sweep return asks for. CR 601.2c — an X-wide
    // target group ("Return X target nonland permanents to their owners'
    // hands") is the same return over the announced set.
    if (isSwept(subject)) {
        if (zone.zone !== "hand" || zone.owner !== "its-owner")
            return unlowerable(
                "a sweep is returned to its owners' hands in grammar v0"
            );
        return sweepOps(subject, site, slots, (target) => ({
            op: "moveZone",
            target,
            to: "hand",
        }));
    }
    // CR 400.3 — an object can only ever reach its OWNER's hand, so "to your
    // hand" and "to its owner's hand" name the same zone exactly when the
    // object is yours. A card in YOUR graveyard is: it got there as a
    // countered, discarded, destroyed or sacrificed object, or as a resolved
    // instant or sorcery, and CR 404.1 puts each of those on top of its
    // OWNER's graveyard. A permanent you merely control is NOT, and reading
    // "to your hand" as `to: "hand"` there would compile a bounce into a
    // theft that the engine would then silently undo.
    // A permanent the requirement says you OWN (CR 108.3) is yours by the
    // same reading.
    const yourHand =
        zone.zone === "hand" &&
        zone.owner === "you" &&
        subject.kind === "target" &&
        (subject.requirement.owner === "you" ||
            (subject.requirement.zone === "graveyard" &&
                subject.requirement.controller === "you"));
    const targets = objectSelectors(subject, slots, site);
    if (!targets.ok) return targets;
    // CR 400.7 / CR 110.2a — "return target creature card from your graveyard
    // to the battlefield": the card becomes a NEW object and enters under the
    // control of the player the effect tells to put it there. The graveyard is
    // YOURS (CR 404.1 files a card in its OWNER's graveyard), so owner and the
    // controller the engine gives a reanimated card coincide. Any other source
    // (a graveyard that is not yours, a library, a hand, exile) names a
    // different owner/controller question this rule does not answer. Exactly
    // ONE target here: several enter together (`lowerGroupReturn`, above).
    // CR 601.2c — "up to one" is still one object: an unfilled slot was never
    // a target, and its op finds nothing.
    const reanimated =
        zone.zone === "battlefield" &&
        subject.kind === "target" &&
        namesAtMostOneObject(subject.requirement.count) &&
        namesYourReanimableCard(subject.requirement);
    const each = (
        to: "hand" | "graveyard" | "exile" | "battlefield"
    ): Lowered<EffectOp[]> =>
        lowered(
            targets.value.map((target) => ({ op: "moveZone", target, to }))
        );
    if (zone.zone === "hand" && (zone.owner === "its-owner" || yourHand))
        return each("hand");
    if (zone.zone === "graveyard" && zone.owner === "its-owner")
        return each("graveyard");
    if (zone.zone === "exile") return each("exile");
    if (reanimated)
        return lowered(
            targets.value.map((target) =>
                entering({ op: "moveZone", target, to: "battlefield" })
            )
        );
    // CR 400.3 — "put target creature you control on top of its owner's
    // library": an object only ever reaches its OWNER's library, and "on top"
    // is the 1-based `position: 1` that `moveZone` ships (Teferi, Oust). One
    // announced object only: N objects put on top at once need the owner's
    // chosen order, which a sequence of single Ops does not give.
    // CR 601.2c — "up to one" is still one object: a slot left unfilled was
    // never a target, so its op finds nothing and does nothing.
    const oneObject =
        (subject.kind === "target" &&
            namesAtMostOneObject(subject.requirement.count)) ||
        subject.kind === "self" ||
        subject.kind === "pronoun" ||
        subject.kind === "that-creature";
    // CR 401.2 — "on top of its owner's library": a battlefield permanent
    // takes the 1-based `position: 1`; a card that may sit in a graveyard —
    // an announced graveyard card, "that card", or the source / "it" behind
    // a head that put it there — takes `to: "library-top"`, the one value
    // the graveyard leg repositions with (a `position` on a graveyard card
    // is ignored by the engine and the card is appended, i.e. bottomed).
    const maybeInGraveyard =
        (subject.kind === "target" &&
            subject.requirement.zone === "graveyard") ||
        ((subject.kind === "self" || subject.kind === "pronoun") &&
            site.antecedents?.card !== undefined);
    // CR 400.3 — "on top of / on the bottom of YOUR library" is its owner's
    // library exactly when the card is yours: a card in YOUR graveyard is
    // (CR 404.1, the `yourHand` argument above), so the pair reads as the
    // owner's library there and nowhere else.
    const ownersLibrary =
        zone.zone === "library" &&
        (zone.owner === "its-owner" ||
            (zone.owner === "you" &&
                subject.kind === "target" &&
                subject.requirement.zone === "graveyard" &&
                subject.requirement.controller === "you"));
    if (ownersLibrary && zone.position === "top" && oneObject)
        return lowered(
            targets.value.map((target) =>
                maybeInGraveyard
                    ? { op: "moveZone", target, to: "library-top" }
                    : { op: "moveZone", target, to: "library", position: 1 }
            )
        );
    // CR 401.2 — "on the bottom of its owner's library": `"bottom"` is the
    // position the battlefield leg takes; a graveyard-sourced card is pushed,
    // which bottoms it, so the position is written only for a permanent.
    if (ownersLibrary && zone.position === "bottom" && oneObject)
        return lowered(
            targets.value.map((target) =>
                subject.kind === "target" &&
                subject.requirement.zone === "graveyard"
                    ? { op: "moveZone", target, to: "library" }
                    : {
                          op: "moveZone",
                          target,
                          to: "library",
                          position: "bottom",
                      }
            )
        );
    return unlowerable(
        `"${zone.zone}" is not a zone destination in grammar v0`
    );
}

/**
 * Declare the announced targets on the ability (CR 601.2c).
 *
 * Exported, and taking the requirement list as a PARAMETER rather than reading
 * `slots` from the closure, for the reason `routeLineWith` gives one directory
 * over: the `groups = false` refusal below is the TRIGGER site's ceiling, and a
 * triggered ability reaches it through `TargetSlots.allocate` admitting a
 * second group (issue #3875). Injecting the list keeps the branch testable on
 * its own, independent of what `allocate` admits at any moment.
 *
 * A group the site cannot DECLARE is UNLOWERABLE, never a silent drop: the ops
 * already reference `{target: 0}` and `{target: 1}` positionally, so dropping
 * the requirements would emit a definition whose script points at targets
 * nothing declares. An unparsed card costs nothing; a dangling target ref is a
 * card that is broken on the stack.
 *
 * `groups` is the site's own answer to "can I carry a SECOND instance of the
 * word target?" (CR 115.3), and it is a fact about the engine shape the site
 * writes onto, not about the sentence: a spell and an activated ability each
 * lower onto an `additionalTargetRequirements` list, and so does a triggered
 * ability whose head's factory forwards one (`TARGET_GROUP_HEADS`,
 * `compiledTriggers.ts`). Every other head keeps the one-group ceiling.
 */
export function declareTargets(
    ability: {
        targetRequirement?: TargetRequirement;
        additionalTargetRequirements?: TargetRequirement[];
    },
    requirements: readonly TargetRequirement[],
    groups: boolean = false
): string | null {
    if (requirements.length > 1 && !groups)
        return `${requirements.length} target groups were announced but this site declares at most one (CR 601.2c)`;
    if (requirements.length === 0) return null;
    // CR 702.33g / 601.2c (issue #4220) — `targetRequirement` is the group
    // EVERY cast announces, so a kicker-gated group may never sit there: a
    // card whose only target is inside the gate (Probe) declares none and puts
    // its one group on `additionalTargetRequirements`, which is the list the
    // announcement filters before choosing which group opens the selection
    // (`castAnnouncedTargetGroups`, `gre/kicker.ts`). The catalogue guard
    // (`kickerGatedGroups.catalogue.test.ts`) asserts the same invariant over
    // hand-written cards.
    if (requirements[0]!.announcedOnlyIfKicked) {
        ability.additionalTargetRequirements = [...requirements];
        return null;
    }
    ability.targetRequirement = requirements[0];
    if (requirements.length > 1)
        ability.additionalTargetRequirements = requirements.slice(1);
    return null;
}

const COLOR_CATEGORIES: readonly { label: string; color: Color }[] = [
    { label: "White", color: "W" },
    { label: "Blue", color: "U" },
    { label: "Black", color: "B" },
    { label: "Red", color: "R" },
    { label: "Green", color: "G" },
];

/**
 * CR 101.4 + CR 701.21a / CR 701.9a — `chooseCategorized` over a closed
 * category axis. Every player's pick is made (APNAP order) before any
 * sacrifice, so the sacrificing leg is `simultaneous`; a hand is revealed
 * (CR 701.20a) to everyone before the colour pick, as a pass of its own.
 */
function lowerChooseOnePerCategory(
    sentence: Extract<EffectSentenceIR, { kind: "choose-one-per-category" }>
): EffectOp[] {
    const eachPlayer = (
        effects: EffectOp[],
        simultaneous = false
    ): EffectOp => ({
        op: "forEach",
        select: { set: "players" },
        ...(simultaneous ? { simultaneous: true } : {}),
        effects,
    });
    const player: EffectPlayerRef = { ref: "$each" };
    if (sentence.axis === "color")
        return [
            eachPlayer([{ op: "reveal", player, zone: "hand" }]),
            eachPlayer([
                {
                    op: "chooseCategorized",
                    player,
                    zone: "hand",
                    categories: COLOR_CATEGORIES.map(({ label, color }) => ({
                        label,
                        filter: { color },
                    })),
                    onPicked: "keep",
                    sweep: {
                        filter: { excludeType: "Land" },
                        action: "discard",
                    },
                    prompt: "Choose one card of each color to keep.",
                },
            ]),
        ];
    const categories = Object.keys(LAND_SUBTYPE_MANA).map((subtype) => ({
        label: subtype,
        filter: { subtype },
    }));
    if (sentence.rest === "return-chosen")
        return [
            eachPlayer([
                {
                    op: "chooseCategorized",
                    player,
                    zone: "battlefield",
                    categories,
                    onPicked: "returnToHand",
                    prompt: "Choose a land of each basic land type to return to hand.",
                },
            ]),
        ];
    return [
        eachPlayer(
            [
                {
                    op: "chooseCategorized",
                    player,
                    zone: "battlefield",
                    categories,
                    onPicked: "keep",
                    sweep: { filter: { type: "Land" }, action: "sacrifice" },
                    prompt: "Choose a land of each basic land type to keep; the rest are sacrificed.",
                },
            ],
            true
        ),
    ];
}

/**
 * CR 611.2 — a grant's printed duration, or none: an omitted `duration` is
 * the indefinite grant of CR 611.2a ("If no duration is stated, it lasts until
 * the end of the game").
 */
function grantDuration(duration: DurationIR | undefined): {
    readonly duration?: DurationSpec;
} {
    return duration === undefined ? {} : { duration: durationSpec(duration) };
}
