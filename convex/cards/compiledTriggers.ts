/**
 * JSON-pure triggered-ability descriptors — the seam the Oracle compiler emits
 * a trigger through (issue #2698, PRD #2693).
 *
 * ── Why a descriptor rather than a `TriggeredAbility` ──────────────────────
 *
 * `TriggeredAbility.matches` is a REQUIRED CLOSURE (CR 603.2 — the ability has
 * to decide, per firing event, whether the event is its own). The Oracle
 * compiler emits JSON and only JSON: `CompiledDefinition` removes every
 * function-valued field from the type, and gate 5 (`oracle/gates.ts`) fails any
 * definition that does not survive a JSON round trip unchanged. So a compiled
 * card cannot hold a trigger directly — it holds a DESCRIPTOR of one, and this
 * module rebuilds the real ability at the registry seam.
 *
 * This is exactly the shape {@link TokenTriggeredAbility} already uses for a
 * token's own printed trigger (`cards/tokenTriggeredAbilities.ts`, issue
 * #2364): a small, censused, JSON-pure head + an Effect Script body, resolved
 * through the SAME trigger factories a hand-written card calls. Reusing the
 * factories rather than re-deriving `matches` here is what makes a compiled
 * card and a hand-written one the same object — which is the property the gold
 * harness measures (`oracle/gold.ts`).
 *
 * ── The head vocabulary is censused, not free-form ─────────────────────────
 *
 * `TriggerHead` is a closed union and {@link resolveCompiledTrigger}
 * switches on it exhaustively, so a head with no factory dispatch is a type
 * error rather than a card that compiles to an ability that never fires. It
 * grows one member per grammar rule that earns it, mirroring how an Effect Op
 * earns its registry row (ADR 0045) — never upfront.
 */

import {
    castProvenanceHolds,
    castRecordOfEntry,
    enteredFromYourGraveyard,
    type CastProvenanceTest,
} from "./castProvenance";
import { isStrictlyMostCommonColor } from "./colorPlurality";
import { countControlledMatching } from "./controlledCount";
import {
    lifeChangedThisTurn,
    type LifeChangedThisTurnCondition,
} from "./lifeChangedThisTurn";
import { readEffectivePT } from "./effectivePT";
import type {
    DamageSourceFilter,
    PermanentFilter,
    PlayerFilter,
    SpellFilter,
} from "./filters";
import type {
    AbilityMode,
    AdditionalCostTwin,
    AttackersDeclaredEvent,
    CardType,
    Color,
    CounterAddedEvent,
    EffectOp,
    GameEvent,
    GameEventType,
    ModeSelection,
    PermanentLeftEvent,
    PermanentView,
    SourceTapCondition,
    SpellContext,
    TapManaBonusForPotential,
    EffectPlayerRef,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "./types";
import type {
    CardDefinition,
    ExpandedCardBackFace,
    ExpandedCardDefinition,
    ExpandedClassLevelBar,
    ExpandedCaseSections,
    ExpandedStationThreshold,
} from "./types";
import {
    abilityControllerOf,
    chosenColorOf,
    countDomain,
    countGraveyardCardTypes,
    UNDECIDABLE_TRIGGER_GATE,
} from "./types";
import { getEventFieldRow } from "./eventFields";
import type { Phase } from "../gre/types";
import type { CastFromZone } from "../gre/state/declarations";
import { COLORED_MANA_COLORS } from "../gre/manaColors";
import { hasMaxSpeed } from "../gre/speed";
import { manaAddedByAbilityThisTurn } from "../gre/manaAddedByAbility";
import { attackerUnblockedTrigger } from "./abilities/triggers/attackerUnblockedTrigger";
import { becameTargetTrigger } from "./abilities/triggers/becameTargetTrigger";
import { doorUnlockedTrigger } from "./abilities/triggers/doorUnlockedTrigger";
import { transformsTrigger } from "./abilities/triggers/transformsTrigger";
import { becameAttachedTrigger } from "./abilities/triggers/becameAttachedTrigger";
import { turnedFaceUpTrigger } from "./abilities/triggers/turnedFaceUpTrigger";
import { becameMonstrousTrigger } from "./abilities/triggers/becameMonstrousTrigger";
import { attacksTrigger } from "./abilities/triggers/attacksTrigger";
import { attacksOrBlocksTrigger } from "./abilities/triggers/attacksOrBlocksTrigger";
import {
    blockTrigger,
    type BlockSide,
} from "./abilities/triggers/blockTrigger";
import { entersOrAttacksTrigger } from "./abilities/triggers/entersOrAttacksTrigger";
import { unionTrigger } from "./abilities/triggers/unionTrigger";
import { entersOrUpkeepTrigger } from "./abilities/triggers/entersOrUpkeepTrigger";
import {
    damageDealtTrigger,
    type DamageDealtTargetSpec,
} from "./abilities/triggers/damageDealtTrigger";
import {
    damageTakenTrigger,
    type DamageTakenTargetSpec,
} from "./abilities/triggers/damageTakenTrigger";
import { diedTrigger } from "./abilities/triggers/diedTrigger";
import { enteredTrigger } from "./abilities/triggers/enteredTrigger";
import {
    causedByOpponent,
    leftTrigger,
    type LeftScope,
    type LeftZone,
    wasSacrificed,
} from "./abilities/triggers/leftTrigger";
import { entersOrLeavesTrigger } from "./abilities/triggers/entersOrLeavesTrigger";
import {
    librarySearchedTrigger,
    type LibrarySearchedScope,
} from "./abilities/triggers/librarySearchedTrigger";
import {
    giftGivenTrigger,
    type GiftGivenScope,
} from "./abilities/triggers/giftGivenTrigger";
import { expendTrigger } from "./abilities/triggers/expendTrigger";
import { foragedTrigger } from "./abilities/triggers/foragedTrigger";
import { crimeCommittedTrigger } from "./abilities/triggers/crimeCommittedTrigger";
import { targetsChosenTrigger } from "./abilities/triggers/targetsChosenTrigger";
import {
    spellKickedTrigger,
    type SpellKickedScope,
} from "./abilities/triggers/spellKickedTrigger";
import {
    CARD_MILLED_FILTER_FIELDS,
    cardMilledTrigger,
    type CardMilledFilter,
    type CardMilledScope,
} from "./abilities/triggers/cardMilledTrigger";
import { counterAddedTrigger } from "./abilities/triggers/counterAddedTrigger";
import { counterRemovedTrigger } from "./abilities/triggers/counterRemovedTrigger";
import { lifeChangedTrigger } from "./abilities/triggers/lifeChangedTrigger";
import { graveyardEntryTrigger } from "./abilities/triggers/graveyardEntryTrigger";
import { libraryToGraveyardTrigger } from "./abilities/triggers/libraryToGraveyardTrigger";
import { selfGraveyardEntryTrigger } from "./abilities/triggers/selfGraveyardEntryTrigger";
import {
    cardIsInOwnerGraveyard,
    creatureCardDirectlyAboveInGraveyard,
    creatureCardsAboveInGraveyard,
    graveyardSize,
} from "./graveyardOrder";
import { holdsExileBundle } from "./abilities/exileBundle";
import { exiledCardCounterCount } from "./exileCounters";
import { stateTrigger } from "./abilities/triggers/stateTrigger";
import { phaseTrigger } from "./abilities/triggers/phaseTrigger";
import {
    firstSpellOfSubtypeThisTurn,
    nthSpellOfTypeThisTurn,
    nthSpellThisTurn,
    spellCastTrigger,
    type SpellCastTriggerArgs,
} from "./abilities/triggers/spellCastTrigger";
import { tappedTrigger } from "./abilities/triggers/tappedTrigger";
import { abilityActivatedTrigger } from "./abilities/triggers/abilityActivatedTrigger";
import {
    drawTrigger,
    nthDrawThisTurn,
    type DrawTriggerArgs,
    type DrawTriggerScope,
} from "./abilities/triggers/drawTrigger";
import {
    discardTrigger,
    type DiscardTriggerScope,
} from "./abilities/triggers/discardTrigger";
import {
    lifeLostTrigger,
    type LifeLostTriggerScope,
} from "./abilities/triggers/lifeLostTrigger";
import { untapTrigger } from "./abilities/triggers/untapTrigger";
import { exertedTrigger } from "./abilities/triggers/exertedTrigger";
import {
    tokenCreatedTrigger,
    type TokenCreatedScope,
} from "./abilities/triggers/tokenCreatedTrigger";
import {
    cardsExiledTrigger,
    type CardsExiledFromZone,
    type CardsExiledScope,
} from "./abilities/triggers/cardsExiledTrigger";
import {
    cardsPutIntoLibraryTrigger,
    type CardsPutIntoLibraryScope,
} from "./abilities/triggers/cardsPutIntoLibraryTrigger";
import {
    cardLeftGraveyardTrigger,
    type CardLeftGraveyardScope,
} from "./abilities/triggers/cardLeftGraveyardTrigger";
import { cycledTrigger } from "./abilities/cycling";
import { classLevelGainedTrigger } from "./abilities/classLevels";
import { toSolveTriggerDescriptor } from "./abilities/caseSections";
import {
    additionalCostPaidCondition,
    wasKickedCondition,
    withAdditionalCostTwin,
    type DamageSourceScope,
    type PermanentScope,
    type PlayerRelationScope,
    type TriggerScope,
} from "./abilities/triggers/shared";

/**
 * CR 603.4 — an intervening-if condition, as data.
 *
 * One member only, and deliberately so: the corpus measurement behind #2698
 * found 1,113 cards behind 1,086 DISTINCT condition fragments, i.e. an almost
 * perfectly flat tail. A condition vocabulary sized to that tail would be a
 * hundred one-card rules; a vocabulary sized to what actually repeats is one
 * rule. `controls` is that rule ("if you control a Goblin"), and the next
 * member is earned by a fragment count, not by anticipation.
 */
export type CompiledControlsCondition =
    | {
          readonly kind: "controls";
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /**
     * CR 614.1d — the same count read from the other end: "unless you control
     * two or fewer other lands" holds while the controller's matching
     * permanents number `atMost` or fewer. "Other" is the filter's own
     * `excludeSource`; an entering permanent is not yet on the battlefield
     * while its entry replacement is checked (CR 614.12), so the scan never
     * meets it either way.
     */
    | {
          readonly kind: "controls";
          readonly filter: PermanentFilter;
          readonly atMost: number;
      };

/**
 * CR 603.4 — whose battlefield an `atMost` count reads: the ability's
 * controller (CR 109.5 "you"), the controller's opponent (CR 506.2 — the
 * defending player of a two-player game), every opponent at once
 * (`each-opponent` — "your opponents control no creatures" is false while ONE
 * of them controls one, CR 102.2), any one player (CR 102.1 —
 * "a player controls no creatures" holds when some player does), every
 * player at once (`each-player` — "if no creatures are on the battlefield":
 * every permanent has a controller, CR 110.2, so the battlefield holds none
 * exactly when each player controls none), or the player the source chose as
 * it entered (`chosen-player` — CR 614.12a, its stored `chosenPlayerId`; a
 * source that chose none reads no player and fails closed).
 */
export type ControlsSubject =
    | "you"
    | "opponent"
    | "each-opponent"
    | "any-player"
    | "each-player"
    | "chosen-player";

/**
 * The trigger-site conditions: `controls`, shared with the static slot's "as
 * long as you control …" (`compiledStatics.ts`), plus the members only an
 * intervening-if reads — they name the FIRING EVENT's player, and a static
 * ability has no firing event.
 */
export type TriggerCondition =
    | CompiledControlsCondition
    /**
     * CR 603.4 — "if <player> control(s) no <descriptor>": the `controls`
     * count read from the other end, `atMost` rather than `atLeast` (issue
     * #5274). Trigger-site only because of the subject: "defending player"
     * names the firing attack's player, which a static has no event to take
     * from.
     */
    | {
          readonly kind: "controls";
          readonly player: ControlsSubject;
          readonly filter: PermanentFilter;
          readonly atMost: number;
      }
    /**
     * CR 603.4 — "if it's the first instant spell, the first sorcery spell, or
     * the first Otter spell …": at least one of `conditions` holds at the same
     * check — the "or" sibling of `all-of`. Each is read exactly as it is read
     * alone; an empty list holds for nothing.
     */
    | {
          readonly kind: "any-of";
          readonly conditions: readonly TriggerCondition[];
      }
    /**
     * CR 601.2i + CR 205.3 + CR 603.4 — "if it's the first Otter spell other
     * than Alania you've cast this turn": the spell the cast event names has
     * `subtype` and its caster had cast no earlier spell with it this turn,
     * read off the per-spell record the event snapshotted as the spell became
     * cast. `exceptSelf` leaves spells of the source's own card out of both
     * sides ("other than Alania"). Checked as the trigger would trigger and
     * again as it resolves. Any other event fails closed.
     */
    | {
          readonly kind: "first-spell-of-subtype-this-turn";
          readonly subtype: string;
          readonly exceptSelf?: true;
      }
    /**
     * CR 603.4 + CR 402.1 — "… and have no cards in hand" / "if that player
     * has one or fewer cards in hand": a hand holds at most `atMost` cards,
     * checked as the trigger would trigger and again as it resolves. The hand
     * is the ability controller's, or — with `player` — that of the player a
     * censused `$event` player field names (`PHASE_BEGIN.activePlayerId`),
     * read through `EVENT_FIELD_REGISTRY` as `basic-land-types` reads its
     * player. An absent view, or an event without the field, fails closed.
     */
    | {
          readonly kind: "hand-count";
          readonly player?: { readonly eventField: string };
          readonly atMost: number;
      }
    /**
     * CR 603.4 / CR 603.8 — "if you control no permanents other than this
     * enchantment and have no cards in hand": every one of `conditions` holds
     * at the same check. Each is read exactly as it is read alone.
     */
    | {
          readonly kind: "all-of";
          readonly conditions: readonly TriggerCondition[];
      }
    /**
     * CR 603.8 + CR 105.2 — "the chosen color isn't the most common color
     * among nontoken permanents the chosen player controls or is tied for
     * most common": among that player's permanents `filter` matches, the
     * colour the source chose as it entered (`chosenModeId`, CR 614.12a) does
     * not outnumber every other colour. True with no coloured permanent at
     * all: every colour is tied at none. A source that chose no colour or no
     * player fails closed.
     */
    | {
          readonly kind: "chosen-color-not-most-common";
          readonly player: "chosen-player";
          readonly filter: PermanentFilter;
      }
    /**
     * CR 603.4 — "whenever a Forest you control enters, if you control at
     * least five OTHER Forests": the controller's `atLeast` count of `filter`,
     * leaving out the permanent whose entry fired the trigger
     * (`PERMANENT_ENTERED.instanceId`). Read the same way as the trigger would
     * trigger and as it resolves, so a permanent that left by then is simply
     * not there to leave out. Any other firing event fails closed.
     */
    | {
          readonly kind: "controls-other-than-entering";
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /**
     * CR 603.4 + CR 102.2 — "if an opponent controls three or more
     * creatures": the `atLeast` count over the controller's opponents, true
     * when one of them meets it. Trigger-site only: the static slot reads its
     * opponent half as `opponent-controls` (`compiledStatics.ts`).
     */
    | {
          readonly kind: "controls";
          readonly player: "opponent";
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /**
     * CR 305.6 / 603.4 — "if there are four or more basic land types among
     * lands THAT PLAYER controls" (Mask of Intolerance, issue #4127). The
     * player is a censused `$event` player field of the firing event
     * (`PHASE_BEGIN.activePlayerId` — the player whose upkeep it is), read
     * through `EVENT_FIELD_REGISTRY` so the condition and the body name "that
     * player" through ONE authority. The count is `countDomain`, the scan
     * every Domain reader in the engine already uses.
     */
    | {
          readonly kind: "basic-land-types";
          readonly player: { readonly eventField: string };
          readonly atLeast: number;
      }
    /**
     * CR 109.5 + CR 603.4 — "if an opponent controls more lands than you" /
     * "if that player controls more lands than each other player": a strict
     * comparison of per-player counts of the permanents `filter` matches.
     * `subject` names the player whose count must be the larger: any opponent
     * of the ability's controller, a player named by a censused `$event`
     * player field ("that player"), or any player at all. `than` is `you` (the
     * controller) or `each-other-player` (strictly more than EVERY other
     * player, so a tie for the most fails).
     */
    | {
          readonly kind: "controls-more";
          readonly subject:
              | { readonly kind: "opponent" }
              | { readonly kind: "any-player" }
              | { readonly kind: "event-player"; readonly eventField: string };
          readonly than: "you" | "each-other-player";
          readonly filter: PermanentFilter;
      }
    /**
     * CR 603.4 — "if a player has more life than each other
     * player" / "if an opponent has more life than you": the strict
     * comparison `controls-more` makes, over life totals instead of a count
     * of permanents. `subject` and `than` read as they do there.
     */
    | {
          readonly kind: "life-more";
          readonly subject:
              | { readonly kind: "opponent" }
              | { readonly kind: "any-player" }
              | { readonly kind: "event-player"; readonly eventField: string };
          readonly than: "you" | "each-other-player";
      }
    /**
     * CR 610.3 / ADR 0028 — the source holds an exile-and-return bundle
     * (`holdsExileBundle`). NOT an intervening-if: nothing is printed. It gates
     * the return an "exile … until this leaves the battlefield" creates, a
     * second one-shot effect that exists only if the first exiled something,
     * so it is checked when the departure fires and never re-checked.
     */
    | { readonly kind: "holds-exile-bundle" }
    /**
     * CR 702.33f + CR 603.4 — "if it was kicked with its {R} kicker": the
     * permanent's own payment record for ONE named kicker
     * (`additionalCostPaidCondition`), decided from the source alone. An
     * entered-self or a cast-self head only: the record is a fact fixed as the
     * spell was cast (CR 601.2b), read off the permanent that spell became
     * (CR 702.33f) or off the spell's own stack item.
     */
    | { readonly kind: "kicker-paid"; readonly kickerId: string }
    /**
     * CR 702.33d + CR 603.4 — "when you cast this spell, if it was kicked": at
     * least one of the spell's kicker costs was paid, read off the stack item
     * the head fired on (`wasKickedCondition`). A cast-self head only.
     */
    | { readonly kind: "spell-kicked" }
    /**
     * CR 400.7d + CR 603.4 — "if you cast it any time a sorcery couldn't have
     * been cast": the cast-time snapshot `castOffSorceryTiming` the spell
     * stamped on the permanent it became (CR 307.1 / 117.1a), decided from the
     * source alone. Entered heads only, for the reason `kicker-paid` gives.
     */
    | { readonly kind: "cast-off-sorcery-timing" }
    /**
     * CR 702.74a + CR 603.4 — "when this permanent enters, if its evoke cost
     * was paid": the `evoked` marker the cast stamped on the stack item that
     * became the permanent, decided from the source alone. Entered heads
     * only, for the reason `kicker-paid` gives.
     */
    | { readonly kind: "evoked" }
    /**
     * CR 702.109a — "if this spell's dash cost was paid": the `dashed` marker
     * the cast stamped on the stack item that became the permanent, decided
     * from the source alone. Entered heads only, for the reason `kicker-paid`
     * gives.
     */
    | { readonly kind: "dashed" }
    /**
     * CR 601.2h + CR 603.4 — "if {R}{R} was spent to cast it": at least
     * `atLeast` mana of `color` paid the spell's total cost, read off the
     * per-colour snapshot (`notedManaSpentOnCast`) the cast fixed on the
     * permanent it became, decided from the source alone. Entered heads only,
     * for the reason `kicker-paid` gives; a card noting the spend declares
     * `noteManaSpent`.
     */
    | {
          readonly kind: "mana-spent-to-cast";
          readonly color: string;
          readonly atLeast: number;
      }
    /**
     * CR 603.4 — "if this permanent is an enchantment": the
     * source's CURRENT card types (`self.types`, the live view), checked as
     * the trigger would trigger and again as it resolves.
     */
    | { readonly kind: "self-has-type"; readonly type: CardType }
    /**
     * CR 603.4 — "if it's on the battlefield": the source is still on the
     * battlefield, checked as the trigger would trigger and again as it
     * resolves. Read off the state view, so an absent view fails closed.
     * Matches by instance id: a source blinked while the ability is on the
     * stack returns under the same id (CR 400.7) and still passes, because
     * `selfView` carries no departed-object signal — out of scope here.
     */
    | { readonly kind: "self-on-battlefield" }
    /**
     * CR 603.4 + CR 404.1 — "if this card is in your graveyard": the source
     * is in its owner's graveyard, checked as the trigger would trigger and
     * again as it resolves, so a response that moves the card away leaves
     * the ability doing nothing. Read off the state view, so an absent view
     * fails closed. Functions from the graveyard (`zone`).
     */
    | { readonly kind: "self-in-graveyard" }
    /**
     * CR 122.1 + CR 603.4 — "if this card is exiled with a <kind> counter on
     * it": the source sits in some player's exile carrying at least one
     * counter of `counterType`, read off the LIVE exile pile
     * (`exiledCardCounterCount`), checked as the trigger would trigger and
     * again as it resolves. A card that left exile, or lost its last such
     * counter, fails; an absent view fails closed. Functions from exile
     * (`zone`, CR 113.6b).
     */
    | {
          readonly kind: "self-exiled-with-counter";
          readonly counterType: string;
      }
    /**
     * CR 122.1 + CR 603.4 (issue #11428) — the object carries a counter of
     * ANY kind, checked as the trigger would trigger and again as it
     * resolves. `self`: the source's live counters ("if The Ozolith has
     * counters on it"). `departed`: the counters the object whose departure
     * fired the trigger LEFT WITH ("if it had counters on it"), read off the
     * firing `PERMANENT_LEFT` / `CREATURE_DIED` (CR 603.10a) — the same
     * event both times, so the answer cannot change. Any other event fails
     * closed. `counterType` narrows it to one kind of counter and `atLeast`
     * to a count of them ("whenever there are four or more tide counters on
     * this permanent" — the state of a CR 603.8 state trigger); absent, any
     * kind counts, and one is enough.
     */
    | {
          readonly kind: "has-counters";
          readonly object: "self" | "departed";
          readonly counterType?: string;
          readonly atLeast?: number;
      }
    /**
     * CR 122.1 + CR 603.8 — "when this permanent has no ice counters on it":
     * the source's live count of ONE kind of counter is at most `atMost`. A
     * state head's condition (the state it watches), read off the source
     * alone, so it needs no state view.
     */
    | {
          readonly kind: "self-counters";
          readonly counterType: string;
          readonly atMost: number;
      }
    /**
     * CR 726.1 + CR 603.4 — "if you're the monarch": the ability's controller
     * holds the monarch designation (`TriggerStateView.monarchId`), checked as
     * the trigger would trigger and again as it resolves. No monarch in the
     * game (CR 726.1) and an absent view both fail closed.
     */
    | { readonly kind: "you-are-monarch" }
    /**
     * CR 603.4 — "if no creatures attacked this turn": no creature
     * of any player was declared as an attacker this turn, read off the
     * game-level `TriggerStateView.creatureAttackedThisTurn` flag (an attacker
     * removed from combat, or dead, still attacked), checked as the trigger
     * would trigger and again as it resolves. An absent view fails closed.
     */
    | { readonly kind: "no-creature-attacked-this-turn" }
    /**
     * CR 603.4 + CR 700.4 — "if a creature died this turn": at least one
     * creature was put into a graveyard from the battlefield this turn, read
     * off the game-level `TriggerStateView.deathsThisTurn` tally, checked as
     * the trigger would trigger and again as it resolves. An absent view
     * fails closed.
     */
    | { readonly kind: "creature-died-this-turn" }
    /**
     * CR 603.4 — "if this creature started the turn untapped": the source's
     * own `startedTurnUntapped` marker, stamped as its controller's untap
     * step begins, checked as the trigger would trigger and again as it
     * resolves.
     */
    | { readonly kind: "self-started-turn-untapped" }
    /**
     * CR 603.4 — "if that player controls a Plains": at least `atLeast`
     * permanents matching `filter` under the control of the player a censused
     * `$event` player field names (`PHASE_BEGIN.activePlayerId`, the player
     * whose upkeep it is), read through `EVENT_FIELD_REGISTRY` as
     * `basic-land-types` reads its player. An event that does not carry the
     * field fails closed.
     */
    | {
          readonly kind: "event-player-controls";
          readonly player: { readonly eventField: string };
          readonly filter: PermanentFilter;
          readonly atLeast: number;
      }
    /**
     * CR 603.4 — "if this creature didn't attack this turn": the source's own
     * `hasAttackedThisTurn` marker (set as it is declared an attacker, kept
     * through the cleanup step), checked as the trigger would trigger and
     * again as it resolves.
     */
    | { readonly kind: "self-did-not-attack-this-turn" }
    /**
     * CR 120.3 + CR 603.4 — "if this creature dealt damage to an opponent this
     * turn": the source's own `dealtDamageToOpponentThisTurn` flag (set where
     * damage is dealt to a player other than its controller, cleared at
     * cleanup), checked as the trigger would trigger and again as it
     * resolves. The flag only goes false → true within a turn, so the two
     * checks read the same answer.
     */
    | { readonly kind: "self-dealt-damage-to-opponent-this-turn" }
    /**
     * CR 603.4 — "if this creature attacked or blocked this combat": the
     * source's own `hasAttackedThisTurn` / `hasBlockedThisTurn` markers (set as
     * it is declared an attacker or a blocker, kept past the end of combat
     * step), checked as the trigger would trigger and again as it resolves.
     * The lowering puts it behind an end-of-combat head only, where the
     * markers answer for the combat just fought; a turn with an extra combat
     * (CR 500.8) is the one place they also remember an earlier one.
     */
    | { readonly kind: "self-attacked-or-blocked-this-combat" }
    /**
     * CR 601.2i + CR 603.4 — "if it's the second creature spell you cast this
     * turn": the spell the cast event names has `type` and is its caster's
     * `n`th spell of that type this turn, read off the per-type tally the
     * event snapshotted as the spell became cast. Checked as the trigger
     * would trigger and again as it resolves. Any other event fails closed.
     */
    | {
          readonly kind: "nth-spell-of-type-this-turn";
          readonly n: number;
          readonly type: CardType;
      }
    /**
     * CR 702.178a + CR 702.179e — "Max speed — <triggered ability>": "as long
     * as your speed is 4, this object has" the ability. NOT an intervening-if:
     * without max speed the object has no such ability to trigger, but one that
     * triggered is on the stack independently of its source and is not re-read
     * as it resolves. An absent view fails closed.
     */
    | { readonly kind: "you-have-max-speed" }
    /**
     * CR 603.4 + CR 404.1 — "if there are seven or more cards in your
     * graveyard" (Threshold, CR 207.2c), "if there are four or more permanent
     * cards in your graveyard", "if there is an Elf card in your graveyard":
     * at least `atLeast` cards in the ability controller's graveyard — of one
     * of `types`, or with one of `subtypes`, when either is set — checked as
     * the trigger would trigger and again as it resolves. An absent view
     * fails closed.
     */
    | {
          readonly kind: "graveyard-count";
          readonly atLeast: number;
          readonly types?: readonly CardType[];
          readonly subtypes?: readonly string[];
      }
    /**
     * CR 603.4 + CR 207.2c — "if there are four or more card types among
     * cards in your graveyard" (Delirium): at least `atLeast` distinct card
     * types among the cards in the ability controller's graveyard, counted
     * by `countGraveyardCardTypes`, the count every Delirium reader shares.
     * Checked as the trigger would trigger and again as it resolves. A view
     * with no graveyard for the controller fails closed.
     */
    | { readonly kind: "graveyard-card-types"; readonly atLeast: number }
    /**
     * CR 603.4 + CR 603.10a — "if it was a creature": the departed object
     * had this card type as it left, read off the last-known type line the
     * firing `CREATURE_DIED` / `PERMANENT_LEFT` snapshotted. The same event
     * is read both times, so the answer cannot change. Any other event fails
     * closed.
     */
    | { readonly kind: "departed-had-type"; readonly type: CardType }
    /**
     * CR 404.2 + CR 603.4 — "if this card is in your graveyard with a
     * creature card directly above it": the card on top of the source in its
     * owner's pile is a creature card. Read off the state view, so an absent
     * view fails closed. Functions from the graveyard (`zone`), which the
     * lowering sets beside it.
     */
    | { readonly kind: "graveyard-creature-above" }
    /**
     * CR 404.2 + CR 603.4 — "if this card is in your graveyard with three or
     * more creature cards above it": at least `atLeast` creature cards sit
     * anywhere above the source in its owner's pile, not only directly on top
     * of it. Read off the state view, so an absent view fails closed.
     * Functions from the graveyard (`zone`).
     */
    | {
          readonly kind: "graveyard-creature-cards-above";
          readonly atLeast: number;
      }
    /**
     * CR 601.2h + CR 603.4 — "if no mana was spent to cast it": the spell the
     * cast head fired on paid its total cost with no mana (a zero-cost spell,
     * one cast without paying its mana cost, a fully convoked one). Read off
     * the SPELL_CAST event (`manaSpentToCast`), which fixes it as the spell is
     * cast, so the resolution re-check reads the same answer. An event that
     * does not carry the count fails closed.
     *
     * `colored` — "if no colored mana was spent to cast it" (CR 105.1): mana of
     * any of the five colours shuts it, colourless mana does not. Read off the
     * event's per-colour record (`manaSpentToCastByColor`), under the same
     * contract.
     */
    | { readonly kind: "no-mana-spent-to-cast"; readonly colored?: true }
    /**
     * CR 603.4 + CR 400.7d — "if you cast it", "if it was cast", "if it wasn't
     * cast", "if you didn't cast it from your hand": the question
     * `CastProvenanceTest` asks of the spell that became the entering
     * permanent. Read off the PERMANENT_ENTERED event, which fixes it as the
     * permanent enters, so the resolution re-check reads the same answer. Any
     * other firing event fails closed, a negated question included.
     */
    | ({ readonly kind: "was-cast" } & CastProvenanceTest)
    /**
     * CR 603.4 + CR 601.2a — "if they entered or were cast from a graveyard":
     * the entering permanent came out of a graveyard, straight onto the
     * battlefield or by way of the stack as a spell cast from there. Any
     * player's graveyard. Read off the PERMANENT_ENTERED event
     * (`enteredFromGraveyard`), which fixes it as the permanent enters, so the
     * resolution re-check reads the same answer. Any other firing event fails
     * closed.
     *
     * `graveyard: "yours"` is "if it entered from your graveyard or you cast
     * it from your graveyard": put onto the battlefield, the card was in its
     * owner's graveyard (CR 400.3), so its owner is the ability controller;
     * cast, the ability controller cast it, and the card is theirs. The owner
     * is read off the event too (`ownerId`), so the re-check does not need
     * the permanent to still be there.
     */
    | {
          readonly kind: "entered-or-cast-from-graveyard";
          readonly graveyard?: "yours";
      }
    /**
     * CR 603.4 + CR 601.2i — "if you've cast another spell this turn": the
     * ability controller has cast at least `atLeast` spells this turn, read off
     * the live per-turn tally as the trigger would trigger and again as it
     * resolves. Under a "when you cast this spell" head the tally already
     * counts that spell, so "another" is `atLeast: 2`. An absent view fails
     * closed. `excludeType` counts only the spells without that card type
     * ("if you've cast a noncreature spell this turn"): the tally less its
     * entry in the per-type split, since a spell counts once under each of its
     * types (CR 205.2b). `includeTypes` counts only the spells that are at
     * least one of those types ("if you've cast three or more instant and
     * sorcery spells this turn"): the per-type entries summed, which is exact
     * only for types a spell cannot hold together (instant and sorcery).
     */
    | {
          readonly kind: "spells-cast-this-turn";
          readonly atLeast: number;
          readonly excludeType?: CardType;
          readonly includeTypes?: readonly CardType[];
      }
    /**
     * CR 603.4 + CR 121.1 — "if you've drawn two or more cards this turn",
     * "if you've drawn more than one card this turn" (`atLeast: 2`): the
     * ability controller has drawn at least `atLeast` cards this turn, read
     * off the live per-turn tally as the trigger would trigger and again as it
     * resolves. A card put into hand without being drawn is not in the tally.
     * An absent view fails closed.
     */
    | { readonly kind: "cards-drawn-this-turn"; readonly atLeast: number }
    /**
     * CR 119.3 + CR 603.4 — "if you gained or lost life this turn", "if you
     * gained and lost life this turn", "if an opponent lost life this turn":
     * the per-turn life tallies (`TriggerStateView.lifeGainedThisTurn` /
     * `lifeLostThisTurn`) of `player` — the controller, or any one of the
     * controller's opponents. `directions` are the tallies read; `all` is
     * "and" (every listed tally above 0), `any` is "or". `atLeast` is "3 or
     * more life". A tally of 0 is no change (CR 119.9), and an absent view
     * fails closed.
     */
    | LifeChangedThisTurnCondition
    /**
     * CR 603.4 — "if this artifact is untapped" / "if this artifact is
     * tapped": the source's CURRENT tapped state, checked as the trigger would
     * trigger and again as it resolves. On a phase head the expansion restates
     * it as `sourceTapCondition`, the data the Bot decides a step's gate from.
     */
    | { readonly kind: "self-tap-state"; readonly state: SourceTapCondition }
    /**
     * CR 305.2a + CR 603.4 — "if it wasn't the first land you played this
     * turn": the ability controller has played at least `atLeast` lands this
     * turn, the land that fired the head included. An absent view fails
     * closed.
     */
    | { readonly kind: "lands-played-this-turn"; readonly atLeast: number }
    /**
     * CR 603.4 + CR 109.5 — "if a card left your graveyard this turn": a card
     * left the ability controller's graveyard this turn, to any zone, read off
     * that player's `leftGraveyardThisTurn` tally as the trigger would trigger
     * and again as it resolves. An absent view fails closed.
     */
    | { readonly kind: "card-left-your-graveyard-this-turn" }
    /**
     * CR 603.4 — "if you haven't added mana with this ability this turn":
     * THIS ability's resolution has not added a mana this turn, read off the
     * source's own record (`manaAddedByAbilitiesThisTurn`, keyed by the
     * ability's id) as the trigger would trigger and again as it resolves. A
     * resolution that added nothing (an X of 0, a declined "may") leaves it
     * true, so the ability triggers again later in the turn.
     */
    | { readonly kind: "no-mana-added-by-this-ability-this-turn" }
    /**
     * CR 603.4 + CR 509.3b — "if at least one other Wall creature is blocking
     * that creature and no non-Wall creatures are blocking that creature":
     * every creature blocking the attacker the firing pair names matches
     * `filter`, and at least `othersAtLeast` of them are not the source. Read
     * off the live block graph as the block is declared and again as the
     * ability resolves, so a blocker removed from combat in between
     * (CR 506.4) no longer counts. Any event but a block pair, and an absent
     * view, fail closed.
     */
    | {
          readonly kind: "attacker-blocked-only-by";
          readonly filter: PermanentFilter;
          readonly othersAtLeast: number;
      }
    /**
     * CR 603.4 + CR 701.21a — "if it wasn't sacrificed": the departure that
     * fired the head was anything but a sacrifice (a destruction, a
     * state-based action, an effect that puts the permanent there). Read off
     * the PERMANENT_LEFT event (`cause`), which fixes it as the permanent
     * leaves, so the resolution re-check reads the same answer. Any other
     * firing event fails closed.
     */
    | { readonly kind: "departed-not-sacrificed" }
    /**
     * CR 603.4 + CR 111.1 — "when this creature dies, if it isn't a token":
     * the dying creature was not a token. Read off the `CREATURE_DIED` event
     * (`creatureIsToken`), which fixes it as the creature leaves (CR 603.10a),
     * so the resolution re-check reads the same answer after a token has
     * ceased to exist. A token copy of the source (CR 707.2) carries the same
     * ability, and its own death fails the condition. Any other firing event
     * fails closed.
     */
    | { readonly kind: "departed-not-token" };

/**
 * The predicate of a condition decided from the SOURCE permanent alone — a
 * fact fixed as the spell that became it was cast (CR 400.7d) — or
 * `undefined` for a condition that reads the board or the firing event.
 */
function selfDecidedGate(
    condition: TriggerCondition
): ((self: PermanentView) => boolean) | undefined {
    if (condition.kind === "kicker-paid")
        return additionalCostPaidCondition(condition.kickerId);
    if (condition.kind === "spell-kicked") return wasKickedCondition;
    if (condition.kind === "cast-off-sorcery-timing")
        return (self) => self.castOffSorceryTiming === true;
    if (condition.kind === "evoked") return (self) => self.evoked === true;
    if (condition.kind === "dashed") return (self) => self.dashed === true;
    if (condition.kind === "mana-spent-to-cast")
        return (self) =>
            (self.notedManaSpentOnCast?.[condition.color] ?? 0) >=
            condition.atLeast;
    return undefined;
}

/**
 * Whether a self-decided gate has an object to read behind this head: the
 * permanent entering, or (for a kicked gate, CR 702.33d) the spell being cast.
 */
function selfGateFitsHead(
    condition: TriggerCondition,
    head: TriggerHead
): boolean {
    const entering = head.kind === "entered" && head.scope === "self";
    const casting = head.kind === "spell-cast" && head.scope === "self";
    if (condition.kind === "spell-kicked") return casting;
    if (condition.kind === "kicker-paid") return entering || casting;
    return entering;
}

/** CR 205.2 — "to a creature": the damaged permanent's type. */
const CREATURE_FILTER: PermanentFilter = { types: ["Creature"] };

/**
 * The shared subject and object of the three block heads (CR 509.3).
 * `scope` absent is the source itself — the only reading before the scoped
 * one, and the descriptor every compiled self head keeps byte for byte.
 */
export interface BlockHeadFields {
    /** CR 109.2 — whose creature the subject is, relative to the source. */
    readonly scope?: PermanentScope;
    /** CR 509.3f — the subject's characteristics as the block is declared,
     *  read off the event's type-line snapshot. */
    readonly filter?: PermanentFilter;
    /** CR 509.3b / 509.3d — the object "a creature" ("blocks A CREATURE",
     *  "becomes blocked BY A CREATURE"): one firing per creature on the other
     *  side of the block, not one per subject creature. */
    readonly perPair?: true;
    /** CR 509.3b / 509.3d — the object's characteristics ("becomes blocked by
     *  a GREEN creature", "blocks a WHITE creature"): the creature on the
     *  other side of the pair, read off the pair event's snapshot. Per pair
     *  only: the object exists on no other block event, so without
     *  `perPair` the filter fails closed and the ability never fires. */
    readonly objectFilter?: PermanentFilter;
    /** CR 603.2c — "by ONE OR MORE creatures" / "one or more creatures you
     *  control block": the confirmations one declaration emits fire the
     *  ability once (`blockTrigger`'s `oncePerEventBatch`). */
    readonly oncePerEventBatch?: true;
}

/** The trigger heads the compiler can emit (CR 603.2 / 603.6a). Closed. */
export type TriggerHead =
    /** CR 603.6a — "when [this / another creature] enters". */
    | {
          readonly kind: "entered";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
          /** CR 201.5 — "this <object> or another <filtered subject>": the
           *  source's own entry is not held to `filter` (`enteredTrigger`'s
           *  `orSelf`). */
          readonly orSelf?: true;
          /** CR 305.1 — "whenever you PLAY a land": a land played as the
           *  special action, never one an effect puts there
           *  (`enteredTrigger`'s `played`). */
          readonly played?: true;
          /** CR 400.3 — "enters from YOUR GRAVEYARD": out of the graveyard
           *  of the ability's controller, never cast from it
           *  (`enteredTrigger`'s `fromGraveyard`). */
          readonly fromGraveyard?: "yours";
          /** CR 603.6a + CR 603.2c — "whenever ONE OR MORE <permanents>
           *  enter": one event that puts several permanents onto the
           *  battlefield triggers the ability once, not once per permanent
           *  (`enteredTrigger`'s `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
      }
    /** CR 603.6 — "when [this / a] creature dies". */
    | {
          readonly kind: "died";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
          /** CR 201.5 — "this creature or another <filtered subject> dies":
           *  the source's own death is not held to `filter` (`diedTrigger`'s
           *  `orSelf`). */
          readonly orSelf?: true;
          /** CR 603.2c — "whenever one or more creatures die": one firing per
           *  event batch (`diedTrigger`'s `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
          /** CR 603.2 + CR 120.1 — "a creature dealt damage by THIS creature
           *  this turn dies": the source is one of the dying creature's
           *  damage sources this turn, read off the death's own record
           *  (`diedTrigger`'s `damagedBySourceThisTurn`). */
          readonly damagedBySourceThisTurn?: true;
      }
    /**
     * CR 603.6c + CR 603.10a — "when this permanent leaves the battlefield",
     * "whenever a creature an opponent controls leaves the battlefield",
     * "whenever this creature or another creature you control leaves the
     * battlefield without dying": a permanent of `scope` matching `filter`
     * moving from the battlefield to one of `toZone` (`leftTrigger`; the
     * source's own departure is found by the look-back scan, CR 603.10a).
     * `toZone` omitted is every exit. Scope `linked-token` is "when the token
     * leaves the battlefield": the one token the source created and is linked
     * to (`linkedTokenId`), whoever controls it.
     */
    | {
          readonly kind: "left";
          readonly scope: LeftScope;
          readonly filter?: PermanentFilter;
          readonly toZone?: readonly LeftZone[];
          /** CR 701.8a — "whenever a spell or ability an opponent controls
           *  destroys …": the departure was a destruction, and an opponent of
           *  the ability's controller controls the spell or ability that
           *  caused it. */
          readonly destroyedBy?: "opponent";
          /** CR 603.2c — "whenever ONE OR MORE <permanents> leave the
           *  battlefield …": one firing per event batch (`leftTrigger`'s
           *  `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 603.2 / 603.6a / 603.6c — "when this permanent enters or leaves the
     * battlefield": ONE Oracle line over the source's own entry and its own
     * departure to any zone (`entersOrLeavesTrigger`). Self only.
     */
    | { readonly kind: "enters-or-leaves" }
    /**
     * CR 603.2 / 603.6a / 701.21a — "when this artifact enters and when you
     * sacrifice it": ONE Oracle line over the source's own entry and its own
     * sacrifice (`entersOrLeavesTrigger` + `wasSacrificed` on the departure
     * half). Self only.
     */
    | { readonly kind: "enters-or-sacrificed" }
    /**
     * CR 701.21a — "whenever you sacrifice a <type>", "when you sacrifice this
     * permanent", "whenever an opponent sacrifices a creature": a permanent of
     * `scope` matching `filter` moved to its owner's graveyard as a sacrifice
     * (`leftTrigger` + `wasSacrificed`). `filter` absent is "a permanent".
     */
    | {
          readonly kind: "sacrificed";
          readonly scope: LeftScope;
          readonly filter?: PermanentFilter;
          /** CR 603.2c — "you sacrifice one or more <X>". */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 701.23a — "whenever an opponent searches their library"
     * (`librarySearchedTrigger`).
     */
    | {
          readonly kind: "library-searched";
          readonly scope: LibrarySearchedScope;
      }
    /** CR 702.174c — "whenever you give a gift" (`giftGivenTrigger`). */
    | { readonly kind: "gift-given"; readonly scope: GiftGivenScope }
    /** CR 702.33d — "whenever [you / an opponent / a player] kicks a spell"
     *  (`spellKickedTrigger`): one firing per kick. */
    | {
          readonly kind: "spell-kicked";
          readonly scope: SpellKickedScope;
          readonly filter?: SpellFilter;
      }
    /** CR 701.17a — "whenever [you / an opponent / a player] mills a <type>
     *  card", "when this card is milled" (`cardMilledTrigger`): the shared
     *  scope read against the milled card's owner, one firing per card unless
     *  `oncePerEventBatch` (CR 603.2c, "one or more"). */
    | {
          readonly kind: "card-milled";
          readonly scope: CardMilledScope;
          readonly filter?: CardMilledFilter;
          readonly oncePerEventBatch?: true;
      }
    /** CR 700.14 — "whenever you expend N" (`expendTrigger`). */
    | {
          readonly kind: "expend";
          readonly scope: "you";
          readonly amount: number;
      }
    /** CR 701.61a — "whenever you forage" (`foragedTrigger`). */
    | { readonly kind: "foraged"; readonly scope: "you" }
    /** CR 700.13 — "whenever you commit a crime" (`crimeCommittedTrigger`). */
    | { readonly kind: "crime-committed"; readonly scope: "you" }
    /** CR 601.2c + CR 602.2b + CR 603.3d — "whenever a player chooses one or
     *  more targets" (`targetsChosenTrigger`): any player, any target. Hand-
     *  written only: no grammar rule emits it. */
    | { readonly kind: "targets-chosen" }
    /** CR 606.2 + CR 606.3 — "whenever you activate a loyalty ability"
     *  (`abilityActivatedTrigger`): only a permanent's controller activates
     *  its loyalty abilities, so "you" is the controller of the permanent. */
    | { readonly kind: "loyalty-ability-activated"; readonly scope: "you" }
    /**
     * CR 122.6 + CR 603.2 — "whenever you put one or more +1/+1 counters on
     * a creature you control" (`counterAddedTrigger`): one firing per
     * placement on each such creature, only when the controller is the
     * player who put them on (`CounterAddedEvent.placedBy`).
     */
    | {
          readonly kind: "counters-put";
          readonly placedBy: "you";
          readonly scope: "yours";
          readonly counterType: string;
      }
    /** CR 119.9 — "whenever [you / an opponent / a player] gains life"
     *  (`lifeChangedTrigger`): one firing per life-gain event. */
    | { readonly kind: "life-gained"; readonly scope: PlayerRelationScope }
    /** CR 119.3 + CR 603.2 — "whenever you gain or lose life during your
     *  turn" (`lifeChangedTrigger`, both directions). */
    | {
          readonly kind: "life-gained-or-lost";
          readonly scope: "your";
          readonly duringYourTurn: true;
      }
    /**
     * CR 603.6c — "when this Aura is put into a graveyard from the battlefield"
     * (`toZone` narrows the exit, as `leftTrigger`'s own field does), and its
     * non-self form "whenever a spell or ability an opponent controls causes a
     * land to be put into your graveyard from the battlefield" (Sacred
     * Ground): the permanent's `filter`, the graveyard's OWNER (`ownedBy` —
     * CR 404.1, which is not its controller: a land you own but an opponent
     * controls goes to YOUR graveyard) and the departure's cause (`causedBy`,
     * the `causerControllerId` a resolving spell or ability stamps).
     */
    | {
          readonly kind: "left-to-graveyard";
          readonly scope: LeftScope;
          readonly filter?: PermanentFilter;
          readonly ownedBy?: "you";
          readonly causedBy?: "opponent";
      }
    /**
     * CR 603.6c / 113.6k — "when this card is put into your graveyard from your
     * library": the source is the card that moved and functions from the
     * graveyard it landed in (`libraryToGraveyardTrigger`).
     */
    | { readonly kind: "library-to-graveyard" }
    /**
     * CR 603.2 / 603.6c — "whenever [another / a <colour>] card is put into
     * [a / an opponent's / your] graveyard from anywhere": one ability over the
     * four events that partition every way a card reaches a graveyard
     * (`graveyardEntryTrigger`).
     */
    | {
          readonly kind: "graveyard-entry";
          readonly scope?: undefined;
          readonly graveyard: "any" | "yours" | "opponents";
          readonly excludeSelf?: true;
          readonly colors?: readonly Color[];
          /** CR 205.2a — "a PERMANENT card": the card has one of these card
           *  types in the graveyard it reached. */
          readonly cardTypes?: readonly CardType[];
          /** CR 603.2c — "whenever ONE OR MORE cards are put into": one
           *  firing per event batch, not one per card. */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 603.6c / 113.6k — "when <this> is put into a graveyard from
     * anywhere": the self form. The source is the card that moved and
     * functions from the graveyard it landed in, always its owner's
     * (CR 400.3), so no field narrows it (`selfGraveyardEntryTrigger`).
     */
    | { readonly kind: "graveyard-entry"; readonly scope: "self" }
    /**
     * CR 508.3a — "whenever [this creature / a creature you control] attacks".
     * `scope` absent is the source itself, the only reading before issue #4151
     * and the one a hand-written `attacksTrigger({ scope: "self" })` writes.
     */
    | {
          readonly kind: "attacks";
          readonly scope?: PermanentScope;
          /** CR 508.3a — the attacker's characteristics as it is declared
           *  ("whenever a Samurai or Warrior you control attacks alone"),
           *  tested per declared attacker on top of `scope`. */
          readonly filter?: PermanentFilter;
          /** CR 508.3d + CR 603.2c — "whenever you attack", "whenever one or
           *  more creatures you control attack": ONE firing for the
           *  declaration (`ATTACKERS_DECLARED` carries every attacker,
           *  CR 508.1m), so the per-attacker fan-out is left off. Scoped
           *  only. */
          readonly oncePerEventBatch?: true;
          /** CR 702.171b — "attacks while saddled": fires only while the
           *  source is saddled as it is declared an attacker. Self only. */
          readonly whileSaddled?: true;
          /** CR 506.5 — "attacks alone": fires only when the subject is the
           *  ONE creature declared as an attacker. Any scope, the host
           *  included: a cardinality test on the declaration, never a
           *  subject of its own. Under a non-self scope the declaration IS
           *  the firing (one attacker, one event), so no per-attacker
           *  fan-out, and the lone attacker is `$event.soleAttacker`. */
          readonly alone?: true;
          /** CR 122.1 + CR 508.3a — "a creature you control with a +1/+1
           *  counter on it attacks": the attacker the firing names has at
           *  least one counter of this kind as it is declared. Scoped only. */
          readonly withCounter?: string;
          /** CR 508.3a — "whenever [a creature] attacks A PLAYER": the
           *  attacker is declared attacking a player, not a planeswalker or a
           *  battle. Tested per declared attacker, beside `filter`. */
          readonly attacking?: "player";
          /** CR 508.1 — a count of the declaration, the twin of `alone`:
           *  at least N of the declared attackers pass `filter` and
           *  `attacking` ("two or more creatures you control attack a
           *  player", "equipped creature and at least one other creature
           *  attack"). Every declared attacker has one controller
           *  (CR 508.1a), so a "you control" scope counts the same creatures;
           *  a one-creature subject counts itself and the others. The
           *  declaration is the firing: no per-attacker fan-out. */
          readonly attackersAtLeast?: number;
          /** CR 508.3a + CR 603.2 — "attacks WHILE YOU CONTROL a token": the
           *  ability's controller controls a permanent matching this filter
           *  as the attack is declared. A trigger condition, read when the
           *  event fires and never re-checked (not an intervening "if",
           *  CR 603.4). Self only. */
          readonly whileYouControl?: PermanentFilter;
      }
    /**
     * CR 508.3a / 509.3a — "whenever a creature attacks or blocks": ONE Oracle
     * line spanning two events, firing once per attacking or blocking
     * creature and naming it `$event.combatant`.
     */
    | { readonly kind: "attacks-or-blocks"; readonly scope: PermanentScope }
    /**
     * CR 509.3a / 509.3b — "whenever <subject> blocks [a creature]"
     * (`blockTrigger`, the blocker's side). See {@link BlockHeadFields}.
     */
    | ({ readonly kind: "blocks" } & BlockHeadFields)
    /**
     * CR 509.3a-d — "whenever <subject> blocks or becomes blocked [by a
     * creature]": ONE Oracle line over both sides of the block (CR 603.2).
     */
    | ({ readonly kind: "blocks-or-becomes-blocked" } & BlockHeadFields)
    /**
     * CR 603.2 / 603.6a / 508.3a — "whenever this permanent enters or
     * attacks": ONE Oracle line over the source's own entry and attack.
     */
    | { readonly kind: "enters-or-attacks" }
    /**
     * CR 603.2 / 603.6a / 603.2b — "when this permanent enters and at the
     * beginning of your upkeep": ONE Oracle line over the source's own entry
     * and its controller's upkeep.
     */
    | { readonly kind: "enters-or-upkeep" }
    /** CR 119.3 / 510.1 — "whenever this creature deals combat damage to a player". */
    | { readonly kind: "combat-damage-to-player" }
    /**
     * CR 120.3 / 603.2 — "whenever [this / enchanted] creature deals damage
     * [to an opponent / to a creature]". Combat or not: the Oracle words do not
     * narrow it, so neither does the head. `source: "host"` is CR 303.4b's
     * Aura host; `source: "yours"` is any source the ability's controller
     * controls, narrowed by `sourceFilter` ("a CREATURE you control").
     */
    | {
          readonly kind: "damage-dealt";
          readonly source: DamageSourceScope;
          /** CR 120.3 — the damage source's characteristics, as the event
           *  snapshotted them (CR 603.10). */
          readonly sourceFilter?: DamageSourceFilter;
          /** CR 120.3 — `player-or-planeswalker` is the modern combat
           *  template; `permanent` is a permanent matching
           *  `recipientFilter` (absent: any permanent). */
          readonly recipient:
              | "any"
              | "opponent"
              | "creature"
              | "player"
              | "player-or-planeswalker"
              | "permanent";
          readonly recipientFilter?: PermanentFilter;
          /** CR 510.2 — only combat damage fires it; absent = any damage. */
          readonly combat?: true;
          /** CR 510.2 + CR 603.2c — "whenever ONE OR MORE creatures you
           *  control deal combat damage to a player": the damage is dealt
           *  simultaneously, so the ability fires once per batch
           *  (`damageDealtTrigger`'s `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 120.3 / 303.4b — "whenever [enchanted / this] creature is dealt
     * damage" (`damageTakenTrigger`). `scope` names the recipient: the
     * source itself, its Aura host, a permanent matching `filter`, a player
     * matching `player`, or anything at all. `source` / `sourceFilter` narrow
     * the dealer (CR 120.3, as the event snapshotted it, CR 603.10); `combat`
     * is CR 510.2's combat damage only.
     */
    | DamageTakenHead
    /** CR 509.1h / 508.3f — "whenever [this / enchanted / a creature you
     *  control] attacks and isn't blocked". `scope` absent is the source
     *  itself; it names the attacker relative to the source (CR 109.2). */
    | {
          readonly kind: "attacks-unblocked";
          readonly scope?: PermanentScope;
          /** CR 508.3a — "attack YOU and aren't blocked": the attacker
           *  attacks a player, not a planeswalker or a battle (the `attacks`
           *  head's own field). Under `opponents` that player is the
           *  ability's controller (CR 506.2, two-player). */
          readonly attacking?: "player";
          /** CR 603.2c — "whenever ONE OR MORE creatures … aren't blocked":
           *  one firing for the block declaration
           *  (`attackerUnblockedTrigger`'s `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
      }
    /**
     * CR 509.3c / 509.3d — "whenever <subject> becomes blocked [by a
     * creature]" (`blockTrigger`, the attacker's side).
     */
    | ({ readonly kind: "becomes-blocked" } & BlockHeadFields)
    /** CR 708.8 — "when this creature is turned face up". Self only. */
    | { readonly kind: "turned-face-up" }
    | { readonly kind: "transforms" }
    /** CR 709.5h — "when you unlock this door" (`doorUnlockedTrigger`):
     *  the source was given the unlocked designation of `door`, the half the
     *  ability is printed on. The compiled half carries no `door`; the split
     *  derivation stamps it as it merges the half's text
     *  (`cards/splitCard.ts`), so every presented definition names it. */
    | { readonly kind: "door-unlocked"; readonly door?: "left" | "right" }
    /** CR 701.37a — "when this creature becomes monstrous"
     *  (`becameMonstrousTrigger`): the transition only, so once per object
     *  (CR 701.37b); the shared permanent scope reads the permanent that
     *  became monstrous. */
    | { readonly kind: "became-monstrous"; readonly scope: PermanentScope }
    /** CR 701.3a — "whenever this Equipment becomes attached to a creature"
     *  (`becameAttachedTrigger`): the source itself became attached to a host
     *  of `hostType`; absent is any host. */
    | { readonly kind: "became-attached"; readonly hostType?: CardType }
    /** CR 701.26a — tap: "whenever [this permanent / a land an opponent
     *  controls] becomes tapped" (any tap, `tappedTrigger`): a permanent of
     *  `scope` matching `filter`; `host` is the Aura's host (CR 303.4b). */
    | {
          readonly kind: "tapped";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
      }
    /**
     * CR 605.1b + CR 303.4b — "whenever enchanted land is tapped for mana":
     * the Aura host's mana-ability tap. The trigger is itself a mana ability
     * (CR 605.1b) and resolves without the stack. `any` is "whenever a player
     * taps a land for mana" (CR 106.12): every land, whoever controls it, or
     * every permanent matching `filter` ("whenever a Mountain is tapped for
     * mana"). `yours` is "whenever you tap a <filter> for mana": a permanent
     * you control matching `filter`. On `host` a filter is the kind the head
     * calls the host by ("enchanted Forest"). `self` is the source's own tap for mana, the rider a
     * pain creature's "{T}: Add {B}. This creature deals 1 damage to you." is
     * written as; a body that adds no mana uses the stack.
     */
    | {
          readonly kind: "tapped-for-mana";
          readonly scope: "host" | "any" | "yours" | "self";
          readonly filter?: PermanentFilter;
      }
    /** CR 603.2 — "whenever this creature becomes the target of a spell or
     *  ability" (any spell or ability); `scope: "host"` (CR 303.4b) — "when
     *  enchanted creature becomes the target of a spell or ability";
     *  `scope: "yours"` — "whenever a creature you control becomes …";
     *  `scope: "another-yours"` — "another permanent you control becomes …"
     *  (any type, never the source); `scope: "you-or-yours"` — "you or a
     *  permanent you control becomes …" (CR 115.1: the controller as a player
     *  target, or any permanent of theirs, the source included). `by`
     *  (CR 109.4) — the targeting spell or ability's controller: "you
     *  control" / "an opponent controls". */
    | {
          readonly kind: "became-target";
          readonly scope?: "host" | "yours" | "another-yours" | "you-or-yours";
          readonly by?: "you" | "opponent";
          /** CR 115.1 — "becomes the target of a SPELL": the targeting
           *  object is a spell, never an ability. */
          readonly sourceKind?: "spell";
          /** CR 603.2c — "one or more creatures you control become the
           *  target": the targets one spell or ability announces fire the
           *  ability once (`becameTargetTrigger`'s `oncePerEventBatch`). */
          readonly oncePerEventBatch?: true;
      }
    /** CR 702.29c — "when you cycle this card". */
    | { readonly kind: "cycled" }
    /** CR 603.8 — "when this creature's power is N or greater" (state trigger). */
    | { readonly kind: "power-reached"; readonly atLeast: number }
    /** CR 717.2a — "when this Class becomes level N". */
    | { readonly kind: "class-level-gained"; readonly level: number }
    /** CR 603.6a — "at the beginning of [your/each] <step>". */
    | {
          readonly kind: "phase";
          readonly phase: Phase;
          /** Every step the head names, when more than one (CR 500.1). */
          readonly phases?: readonly Phase[];
          readonly scope: TriggerScope;
      }
    /**
     * CR 603.2 — "whenever [you / an opponent / a player] casts a [black /
     * nonred] spell"; `self` is "when you cast this spell", functioning from
     * the stack (CR 113.6k, `spellCastTrigger`'s `functionsFromStack`).
     */
    | {
          readonly kind: "spell-cast";
          readonly scope: "you" | "opponent" | "any" | "self";
          readonly filter?: SpellFilter;
          /** CR 601.2i — only the caster's Nth spell this turn fires it. */
          readonly nthSpellThisTurn?: number;
          /** CR 707.10 — "whenever you cast or copy": a copy of a spell
           *  fires it too (`spellCastTrigger`'s `alsoOnCopy`). */
          readonly alsoOnCopy?: true;
          /** CR 603.2 + 102.1 — "whenever … casts … during your turn / an
           *  opponent's turn / their turn": only a spell cast while the active
           *  player is the ability's controller (`you`), an opponent of theirs
           *  (`opponent`) or the caster (`caster`) fires it. Part of the
           *  trigger event, tested once as the spell is cast, never
           *  re-checked; an absent view fails closed. */
          readonly duringTurnOf?: "you" | "opponent" | "caster";
          /** CR 601.2a — "whenever you cast a spell from exile": only a spell
           *  moved to the stack from this zone fires it. A fact of the cast
           *  (`SpellCastEvent.spellCastFromZone`), tested once as the spell
           *  is cast; an event with no zone fails closed. */
          readonly castFromZone?: CastFromZone;
          /** CR 202.3e + 603.2 — "whenever a player casts a spell with mana
           *  value equal to the number of charge counters on this artifact":
           *  the counter kind whose tally on the SOURCE the cast spell's mana
           *  value (`SpellCastEvent.spellManaValue`, X included) must equal.
           *  Tested once as the spell is cast, never re-checked; an absent
           *  tally reads as zero, an event with no mana value fails closed. */
          readonly manaValueEqualsSourceCounters?: string;
      }
    /** CR 121.1 / 120.3 — "whenever [you / a player / an opponent] draws a
     *  card": one firing per card drawn (`drawTrigger`). */
    | {
          readonly kind: "card-drawn";
          readonly scope: DrawTriggerScope;
          /** CR 504.1 — "except the first one they draw in each of their
           *  draw steps": the draw step's turn-based draw does not fire it
           *  (`drawTrigger`'s `exceptTurnBasedDraw`). */
          readonly exceptTurnBasedDraw?: true;
          /** CR 121.2 — "when you draw your THIRD card in a turn": only the
           *  drawing player's Nth draw this turn fires it (`nthDrawThisTurn`,
           *  read off `CardDrawnEvent.drawIndexThisTurn`). */
          readonly nthDrawThisTurn?: number;
      }
    /** CR 701.9 — "whenever [you / a player / an opponent] discards a card"
     *  (`discardTrigger`); `oncePerEventBatch` is CR 603.2c's "one or more
     *  cards", one firing per discard batch. */
    | {
          readonly kind: "card-discarded";
          readonly scope: DiscardTriggerScope;
          readonly oncePerEventBatch?: true;
      }
    /** CR 119.3 — "whenever [you / a player / an opponent] loses life"
     *  (`lifeLostTrigger`): one firing per life-loss occurrence. */
    | { readonly kind: "life-lost"; readonly scope: LifeLostTriggerScope }
    /** CR 701.26b — untap: "whenever [this / a] <permanent> becomes untapped"
     *  (`untapTrigger`): a permanent of `scope` matching `filter`. */
    | {
          readonly kind: "untapped";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
      }
    /** CR 701.43a — exert: "whenever you exert a creature" (`scope:
     *  "yours"`, a creature `filter`), or the "when you do" trigger linked to
     *  "You may exert this creature as it attacks" (`scope: "self"`, CR
     *  701.43d / 607.2h) — `exertedTrigger`, either payment site. */
    | {
          readonly kind: "exerted";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
      }
    /** CR 111.1 — "whenever [you / an opponent / a player] creates one or
     *  more tokens" (`tokenCreatedTrigger`); `filter` narrows the tokens
     *  ("a creature token"). */
    | {
          readonly kind: "tokens-created";
          readonly scope: TokenCreatedScope;
          readonly filter?: PermanentFilter;
      }
    /** CR 406.2 — "whenever one or more cards [you own] are put into exile
     *  from <zones> [during your turn]" (`cardsExiledTrigger`). */
    | {
          readonly kind: "cards-exiled";
          readonly scope: CardsExiledScope;
          readonly fromZones: readonly CardsExiledFromZone[];
          /** CR 603.2 — "during your turn": only an exile while the
           *  ability's controller is the active player fires it. */
          readonly duringYourTurn?: true;
      }
    /** CR 401.4 — "whenever one or more cards are put into [your / an
     *  opponent's / a] library" (`cardsPutIntoLibraryTrigger`). */
    | {
          readonly kind: "cards-put-into-library";
          readonly scope: CardsPutIntoLibraryScope;
      }
    /** CR 404.1 — "whenever a [<type>] card leaves [your / an opponent's / a]
     *  graveyard" (`cardLeftGraveyardTrigger`). */
    | {
          readonly kind: "card-left-graveyard";
          readonly graveyard: CardLeftGraveyardScope;
          readonly cardTypes?: readonly CardType[];
      }
    /** CR 602.2 — "whenever [you / an opponent] activates an ability of a
     *  <permanent>" (`abilityActivatedTrigger`): the activated permanent of
     *  `scope` matching `filter`; `loyaltyAbility` is CR 606's loyalty
     *  abilities only. */
    | {
          readonly kind: "ability-activated";
          readonly scope: PermanentScope;
          readonly filter?: PermanentFilter;
          readonly loyaltyAbility?: true;
      }
    /** CR 122.1 + CR 122.6 — "whenever one or more <counters> are put on
     *  <a permanent>" (`counterAddedTrigger`): a permanent of `scope` matching
     *  `filter`; `counterType` absent is any kind of counter; `placedBy: "you"`
     *  is "whenever YOU put …", the event's placer being this ability's
     *  controller. `crosses` is a count the placement crosses — CR 715.2b's
     *  "was less than N and became at least N", for any N listed. `placedByAbility`
     *  is the triggered ability whose resolution put them on — CR 702.100b's
     *  "evolves", the counters its evolve ability puts on. */
    | {
          readonly kind: "counter-added";
          readonly scope: PermanentScope;
          readonly counterType?: string;
          readonly filter?: PermanentFilter;
          readonly placedBy?: "you";
          readonly crosses?: readonly number[];
          readonly placedByAbility?: string;
      }
    /** CR 122.1 + CR 603.2 — "when the last <counter> counter is removed
     *  from this permanent / card" (`counterRemovedTrigger`): the removal
     *  that leaves none of `counterType` on the source, however it leaves.
     *  CR 702.63a's Vanishing and CR 702.62a's Suspend print it; the
     *  descriptor's `zone` is where it functions from (CR 113.6b). */
    | {
          readonly kind: "counter-removed";
          readonly scope: "self";
          readonly counterType: string;
          readonly last: true;
      }
    /** CR 603.8 — a state trigger over any state the descriptor's
     *  `condition` names ("when there are no ice counters on this
     *  permanent"): the condition IS the trigger, read at every state check
     *  and never again as the ability resolves (`stateTrigger`). */
    | { readonly kind: "state" }
    /**
     * CR 603.2 — "when this creature enters or dies": ONE Oracle line whose
     * trigger event is either of two events the vocabulary already names, so
     * ONE triggered ability (`unionTrigger`) listening to both. Each half is a
     * head of its own kind, expanded by its own factory; a half is never a
     * union.
     */
    | {
          readonly kind: "union";
          readonly heads: readonly [TriggerHead, TriggerHead];
      };

/** The `damage-taken` head: one recipient shape per `damageTakenTrigger`
 *  target member, plus the dealer side the factory also narrows on. */
export type DamageTakenHead = {
    readonly kind: "damage-taken";
    readonly source?: DamageSourceScope;
    readonly sourceFilter?: DamageSourceFilter;
    /** CR 120.2a / 120.2b — `true` combat damage only, `false` noncombat
     *  damage only; absent = damage of any kind. */
    readonly combat?: boolean;
    /** CR 603.2c — "whenever ONE OR MORE opponents are dealt damage": one
     *  firing for damage dealt at once (`damageTakenTrigger`'s
     *  `oncePerEventBatch`). */
    readonly oncePerEventBatch?: true;
} & (
    | { readonly scope: "self" | "host" | "any" }
    | { readonly scope: "permanent"; readonly filter?: PermanentFilter }
    | { readonly scope: "player"; readonly player: PlayerFilter }
);

/**
 * One compiled triggered ability. Every field is JSON — this interface has no
 * `matches` / `resolve` to lose, which is the whole point (see the header).
 */
export interface TriggerDescriptor {
    readonly id: string;
    readonly oracleText: string;
    readonly head: TriggerHead;
    /** CR 603.4 — re-checked at resolution; the trigger fizzles when false.
     *  Under a `state` head it is the state itself (CR 603.8), never re-checked. */
    readonly condition?: TriggerCondition;
    /**
     * CR 603.2h — the ability triggers at most this many times each turn per
     * source ("if you haven't added mana with this ability this turn"). The
     * heads whose factory takes it: phase, entered, attacks, became-target,
     * cards-exiled, spell-cast and the life-change heads.
     */
    readonly maxTriggersPerTurn?: number;
    /**
     * CR 603.2h — "Do this only once each turn.": the bind of the body's one
     * `mayPay` decision, whose "yes" is the indicated action
     * (`TriggeredAbility.oncePerTurnAction`). Battlefield abilities only.
     */
    readonly oncePerTurnAction?: string;
    /**
     * CR 113.6b — the zone the ability functions from, when not the
     * battlefield. "At the beginning of your upkeep, if this card is in your
     * graveyard, …" (Gigapede, Genesis): the printed intervening-if names the
     * zone, and is ALSO the `self-in-graveyard` condition, which CR 603.4
     * checks again as the ability resolves. Only the
     * heads whose factory takes a zone (`zonedHead`): phase, non-self
     * `entered`, `card-milled`, `card-drawn`, non-self `spell-cast` and
     * `attacks-unblocked` (a graveyard only for the last four), and
     * `counter-removed`; any other head refuses it rather than drop it.
     */
    readonly zone?: "graveyard" | "exile";
    /** CR 603.3d — announced as the trigger goes on the stack. */
    readonly targetRequirement?: TargetRequirement;
    /** CR 603.3d + CR 601.2c — further target requirements announced beside
     *  `targetRequirement` ("target creature and target player"). Only on
     *  the heads `TARGET_GROUP_HEADS` names. */
    readonly additionalTargetRequirements?: readonly TargetRequirement[];
    /** CR 608.2b — "This ability still resolves if its target becomes
     *  illegal." Entered heads only (`resolveCompiledTrigger` refuses the
     *  rest). */
    readonly resolvesIfTargetsIllegal?: true;
    /** ADR 0045 — the resolution body. Required: there is no escape hatch.
     *  Empty beside `modes`, whose chosen mode carries the body instead. */
    readonly effects: readonly EffectOp[];
    /**
     * CR 700.2b / 603.3c — a MODAL trigger: the controller announces the mode
     * as the ability goes on the stack, and the mode supplies the target and
     * the body. Entered, attacks, enters-or-attacks, tapped and damage-dealt
     * heads — the factories that take modes (`resolveCompiledTrigger` refuses
     * the rest).
     */
    readonly modes?: readonly AbilityMode[];
    /**
     * CR 700.2 — how many of `modes` are announced: "choose three" is
     * `{ min: 3, max: 3 }`. Absent is exactly one. Beside `modes` only.
     */
    readonly modeSelection?: ModeSelection;
    /**
     * CR 702.175a — this trigger is the TRIGGER half of an additional-cost
     * keyword (Offspring), linked to the `kickers[]` entry it names. Stamped
     * onto the ability by the same `withAdditionalCostTwin` the keyword's
     * hand-written factory uses. Needs a `kicker-paid` condition on the same
     * cost id and an entered-self head: the twin's trigger fires only when
     * its own cost was paid (CR 702.175b).
     */
    readonly additionalCostTwin?: AdditionalCostTwin;
    /**
     * CR 707.9b — a copy effect whose exception gives the copy THIS ability
     * ("except … it has this ability", Vesuvan Doppelganger): the ability
     * keeps functioning on the source after it becomes a copy of another
     * object (`TriggeredAbility.retainedThroughCopy`, read by
     * `effectiveTriggeredAbilities`).
     */
    readonly retainedThroughCopy?: true;
    /**
     * CR 603.7a / 603.7b — "Until end of turn, whenever …": the SPELL's own
     * resolution creates this ability (a delayed triggered ability with a
     * stated duration), so it functions from the graveyard the spell lands in
     * (`zone: "graveyard"`, required beside it) and fires only during the turn
     * that resolution happened. The engine arms it as the spell resolves
     * (`GameState.turnScopedTriggerGrants`, cleared at cleanup) and
     * `matches` reads the grant, so a later turn's event never fires it.
     */
    readonly untilEndOfTurn?: true;
}

/** ADR 0182 §4 — a firing test a declared escape holds: the shape of
 *  `TriggeredAbility.matches`. */
export type TriggerEventPredicate = (
    event: GameEvent,
    self: PermanentView,
    state?: TriggerStateView
) => boolean;

/** ADR 0182 §4 / ADR 0045 — an imperative resolution body, for a protocol
 *  card only. */
export type TriggerResolveBody = (ctx: SpellContext, event: GameEvent) => void;

/** A descriptor's body: an Effect Script, or the declared `resolve` escape.
 *  Beside `resolve` only, `aiEffects` is the Bot's valuation-only shadow of
 *  the imperative body (PRD #1423), never executed; a script values itself. */
type TriggerDescriptorBody =
    | {
          readonly effects: readonly EffectOp[];
          readonly resolve?: undefined;
          readonly aiEffects?: undefined;
          readonly manaAbility?: undefined;
          readonly manaBonusForPotential?: undefined;
      }
    | {
          readonly resolve: TriggerResolveBody;
          readonly effects?: undefined;
          readonly aiEffects?: readonly EffectOp[];
          /**
           * CR 605.1b — the imperative body could add mana, so a trigger on a
           * `tapped-for-mana` head is a mana ability (CR 605.4a: it resolves
           * without the stack). A script body is read for it; a closure
           * cannot be, so its author states it. `tapped-for-mana` heads only.
           */
          readonly manaAbility?: true;
          /**
           * CR 605.4 — the extra mana the imperative body adds, declared to
           * the predictive potential-mana models (castability gate + auto-tap
           * solver), which never run a closure. Beside `manaAbility` only.
           */
          readonly manaBonusForPotential?: TapManaBonusForPotential;
      };

/**
 * ADR 0182 §4 — a descriptor with a head, as a card file may author it: the
 * JSON form plus the two escapes a head admits.
 *
 * `narrow` is a NARROWING PREDICATE, for a firing test the head vocabulary
 * cannot say. The head stays truthful — the tightest kind, scope and filter
 * that are a superset of the events the ability fires on — and `narrow` is
 * ANDed into the derived `matches`, so it is tested once, when the event
 * occurs (CR 603.2). It is NOT `condition`: that is the intervening "if",
 * re-checked as the ability resolves (CR 603.4). The two slots never stand in
 * for each other. A `narrow` carries Guard C's marker naming the open Grammar
 * Gap issue for the missing vocabulary item, on the comment run directly
 * above it (`triggerEscapes.test.ts`).
 */
/** CR 700.2b — the head kinds whose trigger factories take `modes` as an
 *  argument of their own. Every other head carries them through
 *  {@link withAnnouncedModes}. */
export const MODAL_TRIGGER_HEADS: ReadonlySet<TriggerHead["kind"]> = new Set<
    TriggerHead["kind"]
>(["entered", "attacks", "enters-or-attacks", "tapped", "damage-dealt"]);

/** CR 603.3c — the heads whose ability can skip the announcement sweep that
 *  asks for a mode: a tapped-for-mana trigger that could add mana is a mana
 *  ability, which never goes on the stack (CR 605.4a), and a state trigger
 *  (`state`, and `power-reached`, which `stateTrigger` builds) is pushed with
 *  no announcement at all (`applyStateTriggers`). A mode list behind them
 *  could go unchosen, so it is refused. */
const UNANNOUNCED_HEADS: ReadonlySet<TriggerHead["kind"]> = new Set<
    TriggerHead["kind"]
>(["tapped-for-mana", "state", "power-reached"]);

/** CR 700.2b — whether a modal triggered ability may stand behind `kind`: the
 *  one authority the expansion's check and the compiler's modal gate share. */
export function headTakesModes(kind: TriggerHead["kind"]): boolean {
    return !UNANNOUNCED_HEADS.has(kind);
}

/** CR 603.3d + CR 601.2c — the head kinds whose trigger factories take
 *  `additionalTargetRequirements`, a second instance of the word "target": the
 *  one authority the expansion's check and the compiler share. */
export const TARGET_GROUP_HEADS: ReadonlySet<TriggerHead["kind"]> = new Set<
    TriggerHead["kind"]
>(["entered", "phase", "attacks"]);

export type HeadedTriggerDescriptor = Omit<TriggerDescriptor, "effects"> &
    TriggerDescriptorBody & {
        readonly narrow?: TriggerEventPredicate;
    };

/**
 * ADR 0182 §4 — a HEADLESS descriptor: allowed only where no head is an
 * honest superset of the events the ability fires on. The author's own
 * `matches` decides firing, over the engine events in `event`; it carries the
 * same marker as a narrowing predicate. Takes only the fields every head
 * shares — the ones bound to a head kind (`modes`, …) have nothing here to be
 * bound to. What a head would derive, headless the author states:
 * the zone the ability functions from (CR 113.6b, `zone`), and the one firing per event batch of a "one or more" trigger
 * (CR 603.2c, `oncePerEventBatch`).
 */
export type HeadlessTriggerDescriptor = Pick<
    TriggerDescriptor,
    | "id"
    | "oracleText"
    | "condition"
    | "targetRequirement"
    | "oncePerTurnAction"
> &
    TriggerDescriptorBody & {
        readonly head?: undefined;
        readonly event: GameEventType | GameEventType[];
        readonly matches: TriggerEventPredicate;
        readonly zone?: TriggerDescriptor["zone"];
        readonly oncePerEventBatch?: true;
    };

/** ADR 0182 §1 — every form a card's `triggerDescriptors` may hold. The
 *  compiler emits the JSON {@link TriggerDescriptor} only. */
export type AuthoredTriggerDescriptor =
    | HeadedTriggerDescriptor
    | HeadlessTriggerDescriptor;

/**
 * CR 603.4 — whether every creature blocking the firing pair's attacker
 * matches `condition.filter`, with at least `othersAtLeast` of them other than
 * the source.
 */
function attackerBlockedOnlyBy(
    condition: Extract<TriggerCondition, { kind: "attacker-blocked-only-by" }>,
    event: GameEvent,
    self: PermanentView,
    state: TriggerStateView
): boolean {
    const combat = state.combat;
    if (event?.type !== "BLOCKERS_CONFIRMED" || combat === undefined)
        return false;
    const { attackerId } = event;
    // CR 506.4 — nothing blocks an attacker that was removed from combat.
    if (!combat.attackerIds.includes(attackerId)) return false;
    // CR 702.22h — a creature blocking one member of a band blocks them all.
    const blocked = combat.bands?.find((b) => b.memberIds.includes(attackerId))
        ?.memberIds ?? [attackerId];
    // CR 506.4 — a blocker that left the battlefield is on no row below.
    const isBlocking = (
        permanent: TriggerStateView["players"][number]["battlefield"][number]
    ): boolean =>
        permanent.types.includes("Creature") &&
        (combat.blockerAssignments[permanent.id] ?? []).some((id) =>
            blocked.includes(id)
        );
    let others = 0;
    const onlyMatching = state.players.every((p) => {
        const battlefield = p.battlefield.filter(isBlocking);
        others += battlefield.filter((c) => c.id !== self.id).length;
        return (
            countControlledMatching(
                { ...p, battlefield },
                condition.filter,
                self,
                Infinity,
                state
            ) === battlefield.length
        );
    });
    return onlyMatching && others >= condition.othersAtLeast;
}

/**
 * CR 402.1 — whose hand a `hand-count` reads: the ability controller's, or
 * the player the condition's `$event` field names. An event that does not
 * carry the field names nobody (`null`), so the count fails closed.
 */
function handCountPlayerId(
    condition: Extract<TriggerCondition, { kind: "hand-count" }>,
    event: GameEvent | undefined,
    self: PermanentView
): string | null {
    if (condition.player === undefined) return abilityControllerOf(self);
    if (event === undefined) return null;
    const row = getEventFieldRow(event.type, condition.player.eventField);
    return row?.family === "player" ? (row.resolve(event) ?? null) : null;
}

/**
 * CR 603.4 — the condition as a live predicate.
 *
 * Counts the ABILITY CONTROLLER's battlefield, never the whole board: "if you
 * control a Goblin" is CR 109.5's "you", the ability's controller. A state
 * view that is absent fails CLOSED (the trigger does not fire) rather than
 * defaulting to true — an intervening-if that silently passes when it cannot
 * be evaluated is the "dropped intervening-if" misparse this compiler exists
 * to avoid, arriving one layer lower.
 */
function conditionHolds(
    condition: TriggerCondition,
    event: GameEvent,
    self: PermanentView,
    state: TriggerStateView | undefined,
    abilityId: string
): boolean {
    if (condition.kind === "all-of")
        return condition.conditions.every((part) =>
            conditionHolds(part, event, self, state, abilityId)
        );
    if (condition.kind === "any-of")
        return condition.conditions.some((part) =>
            conditionHolds(part, event, self, state, abilityId)
        );
    if (condition.kind === "first-spell-of-subtype-this-turn")
        return (
            event?.type === "SPELL_CAST" &&
            firstSpellOfSubtypeThisTurn(condition.subtype, {
                exceptSelf: condition.exceptSelf === true,
            })(event, self, state)
        );
    // A self-decided gate rides the factory's `conditionOnSelf` and never
    // reaches here; answering it keeps the union exhaustive and the answer
    // honest.
    if (
        condition.kind === "kicker-paid" ||
        condition.kind === "spell-kicked" ||
        condition.kind === "cast-off-sorcery-timing" ||
        condition.kind === "evoked" ||
        condition.kind === "dashed" ||
        condition.kind === "mana-spent-to-cast"
    )
        return selfDecidedGate(condition)!(self);
    if (condition.kind === "self-has-type")
        return self.types.includes(condition.type);
    if (condition.kind === "self-did-not-attack-this-turn")
        return self.hasAttackedThisTurn !== true;
    if (condition.kind === "self-dealt-damage-to-opponent-this-turn")
        return self.dealtDamageToOpponentThisTurn === true;
    if (condition.kind === "self-attacked-or-blocked-this-combat")
        return (
            self.hasAttackedThisTurn === true ||
            self.hasBlockedThisTurn === true
        );
    if (condition.kind === "self-counters")
        return (
            (self.counters?.[condition.counterType] ?? 0) <= condition.atMost
        );
    if (condition.kind === "self-tap-state")
        return (self.isTapped === true) === (condition.state === "tapped");
    if (condition.kind === "self-started-turn-untapped")
        return self.startedTurnUntapped === true;
    if (condition.kind === "no-mana-added-by-this-ability-this-turn")
        return !manaAddedByAbilityThisTurn(self, abilityId);
    if (condition.kind === "has-counters") {
        const counters =
            condition.object === "self"
                ? self.counters
                : event?.type === "PERMANENT_LEFT" ||
                    event?.type === "CREATURE_DIED"
                  ? event.countersBeforeLeave
                  : undefined;
        const count =
            condition.counterType === undefined
                ? Object.values(counters ?? {}).reduce((a, n) => a + n, 0)
                : (counters?.[condition.counterType] ?? 0);
        return count >= (condition.atLeast ?? 1);
    }
    if (condition.kind === "nth-spell-of-type-this-turn")
        return (
            event?.type === "SPELL_CAST" &&
            nthSpellOfTypeThisTurn(condition.n, { types: condition.type })(
                event,
                self,
                state
            )
        );
    if (condition.kind === "was-cast")
        return (
            event?.type === "PERMANENT_ENTERED" &&
            castProvenanceHolds(
                condition,
                castRecordOfEntry(event),
                abilityControllerOf(self)
            )
        );
    if (condition.kind === "entered-or-cast-from-graveyard")
        return (
            event?.type === "PERMANENT_ENTERED" &&
            event.enteredFromGraveyard === true &&
            (condition.graveyard !== "yours" ||
                enteredFromYourGraveyard(event, abilityControllerOf(self)))
        );
    if (condition.kind === "departed-had-type") {
        const types =
            event?.type === "CREATURE_DIED"
                ? event.creatureTypes
                : event?.type === "PERMANENT_LEFT"
                  ? event.types
                  : undefined;
        return types?.includes(condition.type) === true;
    }
    if (condition.kind === "departed-not-sacrificed")
        return event?.type === "PERMANENT_LEFT" && !wasSacrificed(event);
    if (condition.kind === "departed-not-token")
        return (
            event?.type === "CREATURE_DIED" && event.creatureIsToken !== true
        );
    if (state === undefined) return false;
    if (condition.kind === "graveyard-card-types") {
        const graveyard = state.players.find(
            (p) => p.id === abilityControllerOf(self)
        )?.graveyard;
        return (
            graveyard !== undefined &&
            countGraveyardCardTypes(graveyard) >= condition.atLeast
        );
    }
    if (condition.kind === "self-in-graveyard")
        return cardIsInOwnerGraveyard(state, self);
    if (condition.kind === "self-exiled-with-counter")
        return (
            (exiledCardCounterCount(state, self, condition.counterType) ?? 0) >
            0
        );
    if (condition.kind === "self-on-battlefield")
        return state.players.some((p) =>
            p.battlefield.some((permanent) => permanent.id === self.id)
        );
    if (condition.kind === "you-are-monarch")
        return (
            state.monarchId !== undefined &&
            state.monarchId === abilityControllerOf(self)
        );
    if (condition.kind === "no-creature-attacked-this-turn")
        return state.creatureAttackedThisTurn !== true;
    if (condition.kind === "creature-died-this-turn")
        return (state.deathsThisTurn ?? 0) > 0;
    if (condition.kind === "you-have-max-speed") {
        const controller = state.players.find(
            (p) => p.id === abilityControllerOf(self)
        );
        return controller !== undefined && hasMaxSpeed(controller);
    }
    if (condition.kind === "graveyard-creature-above")
        return creatureCardDirectlyAboveInGraveyard(state, self);
    if (condition.kind === "graveyard-creature-cards-above")
        return creatureCardsAboveInGraveyard(state, self) >= condition.atLeast;
    if (condition.kind === "hand-count") {
        const playerId = handCountPlayerId(condition, event, self);
        const player = state.players.find((p) => p.id === playerId);
        return player !== undefined && player.hand.length <= condition.atMost;
    }
    if (condition.kind === "graveyard-count")
        return (
            graveyardKindCount(state, abilityControllerOf(self), condition) >=
            condition.atLeast
        );
    if (condition.kind === "no-mana-spent-to-cast") {
        if (event?.type !== "SPELL_CAST") return false;
        if (condition.colored !== true) return event.manaSpentToCast === 0;
        const spent = event.manaSpentToCastByColor;
        return (
            spent !== undefined &&
            COLORED_MANA_COLORS.every((color) => (spent[color] ?? 0) === 0)
        );
    }
    if (condition.kind === "spells-cast-this-turn") {
        const caster = state.players.find(
            (p) => p.id === abilityControllerOf(self)
        );
        if (condition.includeTypes !== undefined)
            return (
                condition.includeTypes.reduce(
                    (sum, type) =>
                        sum + (caster?.spellTypesCastThisTurn?.[type] ?? 0),
                    0
                ) >= condition.atLeast
            );
        const excluded =
            condition.excludeType === undefined
                ? 0
                : (caster?.spellTypesCastThisTurn?.[condition.excludeType] ??
                  0);
        return (
            (caster?.spellsCastThisTurn ?? 0) - excluded >= condition.atLeast
        );
    }
    if (condition.kind === "cards-drawn-this-turn")
        return (
            (state.players.find((p) => p.id === abilityControllerOf(self))
                ?.drawnThisTurn?.length ?? 0) >= condition.atLeast
        );
    if (condition.kind === "life-changed-this-turn")
        return lifeChangedThisTurn(condition, abilityControllerOf(self), state);
    if (condition.kind === "lands-played-this-turn") {
        const controller = state.players.find(
            (p) => p.id === abilityControllerOf(self)
        );
        return (controller?.landsPlayedThisTurn ?? 0) >= condition.atLeast;
    }
    if (condition.kind === "card-left-your-graveyard-this-turn")
        return (
            (state.players.find((p) => p.id === abilityControllerOf(self))
                ?.leftGraveyardThisTurn ?? 0) > 0
        );
    if (condition.kind === "holds-exile-bundle")
        return holdsExileBundle(event, self, state);
    if (condition.kind === "attacker-blocked-only-by")
        return attackerBlockedOnlyBy(condition, event, self, state);
    if (condition.kind === "basic-land-types") {
        // CR 603.4 — fail CLOSED on a field the event does not carry, like
        // the absent state view above. A hand-built stack item may carry no
        // firing event at all.
        if (event === undefined) return false;
        const row = getEventFieldRow(event.type, condition.player.eventField);
        const playerId = row?.family === "player" ? row.resolve(event) : null;
        if (playerId === undefined || playerId === null) return false;
        return countDomain(state as never, playerId) >= condition.atLeast;
    }
    if (condition.kind === "event-player-controls") {
        if (event === undefined) return false;
        const row = getEventFieldRow(event.type, condition.player.eventField);
        const playerId = row?.family === "player" ? row.resolve(event) : null;
        const player = state.players.find((p) => p.id === playerId);
        if (player === undefined) return false;
        return (
            countControlledMatching(
                player,
                condition.filter,
                self,
                condition.atLeast,
                state
            ) >= condition.atLeast
        );
    }
    if ("atMost" in condition) {
        const subject = "player" in condition ? condition.player : "you";
        const players = subjectPlayers(subject, self, state);
        const holds = (p: TriggerStateView["players"][number]) =>
            countControlledMatching(
                p,
                condition.filter,
                self,
                condition.atMost + 1,
                state
            ) <= condition.atMost;
        return subject === "each-player" || subject === "each-opponent"
            ? players.length > 0 && players.every(holds)
            : players.some(holds);
    }
    if (condition.kind === "chosen-color-not-most-common")
        return chosenColorNotMostCommon(condition, self, state);
    if (condition.kind === "controls-more")
        return controlsMore(condition, event, self, state);
    if (condition.kind === "life-more")
        return strictlyMore(
            new Map(state.players.map((p) => [p.id, p.life])),
            condition,
            event,
            self
        );
    if (condition.kind === "controls-other-than-entering") {
        if (event?.type !== "PERMANENT_ENTERED") return false;
        const entered = event.instanceId;
        return subjectPlayers("you", self, state).some(
            (p) =>
                countControlledMatching(
                    {
                        ...p,
                        battlefield: p.battlefield.filter(
                            (permanent) => permanent.id !== entered
                        ),
                    },
                    condition.filter,
                    self,
                    condition.atLeast,
                    state
                ) >= condition.atLeast
        );
    }
    return subjectPlayers(
        "player" in condition ? condition.player : "you",
        self,
        state
    ).some(
        (p) =>
            countControlledMatching(
                p,
                condition.filter,
                self,
                condition.atLeast,
                state
            ) >= condition.atLeast
    );
}

/**
 * CR 603.4 — a condition read off the board alone, for a reader that has a
 * board but no firing event (the Bot pricing a held card's enters ability on
 * the board its cast leaves behind, `ai/heldPredicate.ts`). Only a `controls`
 * count (or an `all-of` / `any-of` of them) is answered, by the same
 * `conditionHolds` the engine checks; every other member may read the event
 * and is `undefined`.
 */
export function boardConditionHolds(
    condition: TriggerCondition,
    self: PermanentView,
    state: TriggerStateView
): boolean | undefined {
    if (condition.kind === "all-of" || condition.kind === "any-of") {
        const parts = condition.conditions.map((part) =>
            boardConditionHolds(part, self, state)
        );
        if (parts.some((part) => part === undefined)) return undefined;
        return condition.kind === "all-of"
            ? parts.every(Boolean)
            : parts.some(Boolean);
    }
    if (condition.kind !== "controls") return undefined;
    // CR 614.12a — that player is chosen before the source enters, by a
    // replacement this board has not applied: the count is not read here.
    if ("player" in condition && condition.player === "chosen-player")
        return undefined;
    return conditionHolds(condition, undefined as never, self, state, "");
}

/**
 * CR 603.4 — the players a `controls` count reads: the ability's controller
 * (CR 109.5), each of their opponents (CR 102.2), the player the source chose
 * as it entered (CR 614.12a), or every player for `any-player` and
 * `each-player`; the count holds when one of them meets it
 * (when all of them do, for `each-player` and `each-opponent`). An empty list (a state view
 * missing the controller) fails CLOSED.
 */
function subjectPlayers(
    subject: ControlsSubject,
    self: PermanentView,
    state: TriggerStateView
): TriggerStateView["players"] {
    const you = abilityControllerOf(self);
    return state.players.filter((p) =>
        subject === "any-player" || subject === "each-player"
            ? true
            : subject === "you"
              ? p.id === you
              : subject === "chosen-player"
                ? self.chosenPlayerId !== undefined &&
                  p.id === self.chosenPlayerId
                : p.id !== you
    );
}

/** CR 603.8 + CR 105.2 — the chosen colour does not strictly outnumber every
 *  other among the chosen player's permanents `filter` matches. No chosen
 *  colour or no chosen player: nothing to compare, so it fails closed. */
function chosenColorNotMostCommon(
    condition: Extract<
        TriggerCondition,
        { kind: "chosen-color-not-most-common" }
    >,
    self: PermanentView,
    state: TriggerStateView
): boolean {
    const [chosen] = chosenColorOf(self);
    if (chosen === undefined) return false;
    return subjectPlayers(condition.player, self, state).some(
        (p) =>
            !isStrictlyMostCommonColor(chosen, (color, cap) =>
                countControlledMatching(
                    p,
                    { ...condition.filter, colors: color },
                    self,
                    cap,
                    state
                )
            )
    );
}

/** CR 109.5 + CR 603.4 — the strict per-player comparison over the count
 *  of the permanents each player controls that `filter` matches. */
function controlsMore(
    condition: Extract<TriggerCondition, { kind: "controls-more" }>,
    event: GameEvent,
    self: PermanentView,
    state: TriggerStateView
): boolean {
    const counts = new Map<string, number>();
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        counts.set(
            p.id,
            countControlledMatching(p, condition.filter, self, Infinity, state)
        );
    }
    return strictlyMore(counts, condition, event, self);
}

/**
 * CR 109.5 + CR 603.4 — whether the subject's per-player value is strictly
 * the larger: than the controller's (`you`), or than EVERY other player's
 * (`each-other-player`, so a tie for the most fails). Fails CLOSED when the
 * controller, or the player a `$event` field should name, has no value.
 */
function strictlyMore(
    counts: ReadonlyMap<string, number>,
    condition: Extract<
        TriggerCondition,
        { kind: "controls-more" } | { kind: "life-more" }
    >,
    event: GameEvent,
    self: PermanentView
): boolean {
    const you = abilityControllerOf(self);
    const mine = counts.get(you);
    if (mine === undefined) return false;
    const subject = condition.subject;
    const larger = (id: string): boolean => {
        const count = counts.get(id)!;
        if (condition.than === "you") return id !== you && count > mine;
        // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
        for (const [other, n] of counts)
            if (other !== id && n >= count) return false;
        return true;
    };
    if (subject.kind === "opponent")
        return [...counts.keys()].some((id) => id !== you && larger(id));
    if (subject.kind === "any-player") return [...counts.keys()].some(larger);
    // CR 603.4 — fail CLOSED on a field the event does not carry, like the
    // absent state view above.
    if (event === undefined) return false;
    const row = getEventFieldRow(event.type, subject.eventField);
    const playerId = row?.family === "player" ? row.resolve(event) : null;
    if (playerId === undefined || playerId === null) return false;
    return counts.has(playerId) && larger(playerId);
}

/**
 * One descriptor → the real ability, through the trigger factories (ADR 0182
 * §2). The ability KEEPS the head — and the condition, when there is one — it
 * was derived from: `matches` is built from them, so they are the data a
 * non-engine reader reads in place of the closure. The engine never reads
 * either.
 *
 * ADR 0182 §4 — the declared escapes ride the same seam: a narrowing
 * predicate is ANDed into the derived `matches` and kept as `headNarrow`; a
 * `resolve` body replaces the script; a headless descriptor keeps its own
 * `matches` and is stamped `headless`.
 */
export function resolveCompiledTrigger(
    descriptor: AuthoredTriggerDescriptor
): TriggeredAbility {
    if (descriptor.head === undefined) return expandHeadless(descriptor);
    const {
        narrow,
        resolve,
        aiEffects,
        manaAbility,
        manaBonusForPotential,
        ...json
    } = descriptor;
    if (resolve !== undefined && descriptor.modes !== undefined)
        throw new Error(
            `trigger ${descriptor.id}: a resolve body cannot sit beside modes, whose chosen mode carries the body (CR 700.2b)`
        );
    if (
        (manaAbility !== undefined || manaBonusForPotential !== undefined) &&
        (descriptor.head.kind !== "tapped-for-mana" || manaAbility !== true)
    )
        throw new Error(
            `trigger ${descriptor.id}: a declared mana ability needs a tapped-for-mana head, and a potential-mana bonus a declared mana ability (CR 605.1b)`
        );
    const ability = expandDescriptor({
        ...json,
        effects: json.effects ?? [],
    } as TriggerDescriptor);
    const kept: TriggeredAbility = {
        ...ability,
        head: descriptor.head,
        ...(descriptor.condition !== undefined
            ? { headCondition: descriptor.condition }
            : {}),
    };
    return withDeclaredManaAbility(
        withResolveBody(withNarrowing(kept, narrow), resolve, aiEffects),
        manaAbility,
        manaBonusForPotential
    );
}

/** CR 605.1b / 605.4 — a `resolve` body's declared mana-ability status and
 *  its predictive bonus, stamped where `tappedTrigger` stamps a script's. */
function withDeclaredManaAbility(
    ability: TriggeredAbility,
    manaAbility: true | undefined,
    bonus: TapManaBonusForPotential | undefined
): TriggeredAbility {
    if (manaAbility === undefined) return ability;
    return {
        ...ability,
        manaAbility: true,
        ...(bonus !== undefined ? { manaBonusForPotential: bonus } : {}),
    };
}

/**
 * ADR 0182 §2, §7 — what a KEYWORD's trigger hands its factory beside the
 * head: the keyword's body in the factory's own shape. It is engine code, as
 * a protocol card's `resolve` is (ADR 0045), and the factory scopes it
 * exactly as it scopes a hand-written call's (`phaseTrigger` hands `resolve`
 * the player whose step it is). Never a firing test: that is the head, or a
 * declared escape (§4).
 */
export interface KeywordTriggerBody {
    readonly resolve?: (
        ctx: SpellContext,
        event: never,
        scopedPlayerId: string
    ) => void;
    readonly resolveSteps?: ((
        ctx: SpellContext,
        scopedPlayerId: string
    ) => void)[];
    /** The Bot's shadow script for an imperative body (PRD #1423). */
    readonly aiEffects?: EffectOp[];
    /**
     * CR 603.4 — the intervening "if" the keyword's own reminder text prints
     * ("if this card is suspended", "if X is 5 or more"), read off engine
     * bookkeeping no condition kind names. Checked as the ability triggers and
     * again as it resolves; `condition` / `conditionOnSelf` are its
     * check-time half where the factory stamps the Bot's `gate` from it.
     */
    readonly interveningIf?: (
        event: never,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    readonly condition?: (
        event: never,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    readonly conditionOnSelf?: (self: PermanentView) => boolean;
}

/** A keyword's trigger: a descriptor whose body may be the keyword's own. */
export type KeywordTriggerDescriptor = Omit<
    TriggerDescriptor,
    "effects" | "condition"
> &
    KeywordTriggerBody & {
        readonly effects?: readonly EffectOp[];
    };

/** CR 113.6b — the zone a `spell-cast` head functions from ("whenever you
 *  cast a spell, … return this card from your graveyard"): a graveyard only.
 *  The self form already functions from the stack (CR 113.6k), so it names
 *  no other zone. */
function spellCastZone(
    descriptor: TriggerDescriptor,
    head: Extract<TriggerHead, { kind: "spell-cast" }>
): "graveyard" {
    if (head.scope === "self" || descriptor.zone !== "graveyard")
        throw new Error(
            `trigger ${descriptor.id}: a spell-cast head functions from a graveyard only, and never in its self form`
        );
    return descriptor.zone;
}

/** CR 113.6m — the zone a `card-drawn` head functions from ("when you draw
 *  your third card in a turn, return this card from your graveyard"): a
 *  graveyard only, the card already there as the card is drawn. */
function drawnZone(descriptor: TriggerDescriptor): "graveyard" {
    if (descriptor.zone !== "graveyard")
        throw new Error(
            `trigger ${descriptor.id}: a card-drawn head functions from a graveyard, never from ${descriptor.zone}`
        );
    return descriptor.zone;
}

/** CR 113.6b — the zone an `entered` head functions from: a graveyard only
 *  (`enteredTrigger`); an exiled card watches no entry. */
function enteredZone(descriptor: TriggerDescriptor): "graveyard" {
    if (descriptor.zone !== "graveyard")
        throw new Error(
            `trigger ${descriptor.id}: an entered head functions from a graveyard, never from ${descriptor.zone}`
        );
    return descriptor.zone;
}

/** CR 113.6m — the zone an `attacks` head functions from: a graveyard only
 *  (`attacksTrigger`), in its one-firing-per-declaration form (CR 508.3d) —
 *  the graveyard scan fans no declaration out per attacker. */
function attacksZone(
    descriptor: TriggerDescriptor,
    head: Extract<TriggerHead, { kind: "attacks" }>
): "graveyard" {
    if (
        descriptor.zone !== "graveyard" ||
        head.oncePerEventBatch !== true ||
        descriptor.maxTriggersPerTurn !== undefined
    )
        throw new Error(
            `trigger ${descriptor.id}: an attacks head functions from a graveyard only, once per declaration`
        );
    return descriptor.zone;
}

/** CR 113.6b — the zone an `attacks-unblocked` head functions from: a
 *  graveyard only (`attackerUnblockedTrigger`). */
function unblockedZone(descriptor: TriggerDescriptor): "graveyard" {
    // CR 603.2c — the graveyard scan fires per event and folds no batch.
    if (
        descriptor.head.kind === "attacks-unblocked" &&
        descriptor.head.oncePerEventBatch === true
    )
        throw new Error(
            `trigger ${descriptor.id}: an attacks-unblocked head functioning from a graveyard folds no batch (CR 603.2c)`
        );
    if (descriptor.zone !== "graveyard")
        throw new Error(
            `trigger ${descriptor.id}: an attacks-unblocked head functions from a graveyard, never from ${descriptor.zone}`
        );
    return descriptor.zone;
}

/**
 * ADR 0182 §7 — the trigger a keyword builds (an expander under
 * `cards/abilities/`) goes through
 * the SAME head dispatch a card's own descriptor does, so the expanded
 * ability keeps its head like every other.
 */
export function expandKeywordTrigger(
    descriptor: KeywordTriggerDescriptor
): TriggeredAbility {
    const {
        resolve,
        resolveSteps,
        aiEffects,
        interveningIf,
        condition,
        conditionOnSelf,
        ...json
    } = descriptor;
    // Several heads rebuild the factory's `condition` from their own gate, so
    // a keyword's check-time half would be dropped there without a word.
    if (
        condition !== undefined &&
        descriptor.head.kind !== "entered" &&
        descriptor.head.kind !== "phase"
    )
        throw new Error(
            `keyword trigger ${descriptor.id}: a check-time condition rides an entered or phase head only, never ${descriptor.head.kind}`
        );
    const body: KeywordTriggerBody = {
        ...(resolve !== undefined ? { resolve } : {}),
        ...(resolveSteps !== undefined ? { resolveSteps } : {}),
        ...(aiEffects !== undefined ? { aiEffects } : {}),
        ...(interveningIf !== undefined ? { interveningIf } : {}),
        ...(condition !== undefined ? { condition } : {}),
        ...(conditionOnSelf !== undefined ? { conditionOnSelf } : {}),
    };
    const ability = expandDescriptor(
        { ...json, effects: json.effects ?? [] } as TriggerDescriptor,
        body
    );
    return { ...ability, head: descriptor.head };
}

/**
 * ADR 0182 §4 — a keyword trigger no head is an honest superset of yet: the
 * ability its factory built, kept whole and declared HEADLESS, so the escape
 * census counts it. The call site carries Guard C's marker naming the open
 * issue for the missing vocabulary item, on the comment run directly above.
 */
export function keywordHeadlessTrigger(
    ability: TriggeredAbility
): TriggeredAbility {
    return { ...ability, headless: true };
}

/** CR 603.2 — the narrowing predicate is part of the trigger event: tested in
 *  `matches`, once, as the event occurs — never in `interveningIf`. */
function withNarrowing(
    ability: TriggeredAbility,
    narrow: TriggerEventPredicate | undefined
): TriggeredAbility {
    if (narrow === undefined) return ability;
    const derived = ability.matches;
    return {
        ...ability,
        matches: (event, self, state) =>
            derived(event, self, state) && narrow(event, self, state),
        headNarrow: narrow,
    };
}

/** ADR 0045 — a protocol card's imperative body stands in for the script,
 *  with the Bot's shadow of it when the author wrote one (PRD #1423). */
function withResolveBody(
    ability: TriggeredAbility,
    resolve: TriggerResolveBody | undefined,
    aiEffects: readonly EffectOp[] | undefined
): TriggeredAbility {
    if (resolve === undefined) return ability;
    const bodied: TriggeredAbility = {
        ...ability,
        resolve,
        ...(aiEffects !== undefined ? { aiEffects: aiEffects.slice() } : {}),
    };
    delete bodied.effects;
    return bodied;
}

/** ADR 0182 §4 — a headless descriptor: the author's `matches` decides firing,
 *  with the descriptor's condition gated exactly as a headed one's is. */
function expandHeadless(
    descriptor: HeadlessTriggerDescriptor
): TriggeredAbility {
    const condition = descriptor.condition;
    if (condition !== undefined && selfDecidedGate(condition) !== undefined)
        throw new Error(
            `trigger ${descriptor.id}: a ${condition.kind} condition is read off a head, and a headless descriptor has none`
        );
    if (
        descriptor.oncePerTurnAction !== undefined &&
        descriptor.zone !== undefined
    )
        throw new Error(
            `trigger ${descriptor.id}: oncePerTurnAction is read on the battlefield only (CR 603.2h)`
        );
    if (descriptor.manaAbility !== undefined)
        throw new Error(
            `trigger ${descriptor.id}: a declared mana ability needs a tapped-for-mana head (CR 605.1b)`
        );
    const gating = conditionGating(condition, descriptor.id);
    const own = descriptor.matches;
    const check = gating.condition;
    const ability: TriggeredAbility = {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        event: descriptor.event,
        // CR 603.4 — the check-time half of the condition is read as the
        // event occurs, beside the author's own firing test.
        matches:
            check === undefined
                ? own
                : (event, self, state) =>
                      own(event, self, state) && check(event, self, state),
        ...(gating.interveningIf !== undefined
            ? { interveningIf: gating.interveningIf }
            : {}),
        ...(check !== undefined ? { gate: UNDECIDABLE_TRIGGER_GATE } : {}),
        ...(descriptor.targetRequirement !== undefined
            ? { targetRequirement: descriptor.targetRequirement }
            : {}),
        ...(descriptor.zone !== undefined ? { zone: descriptor.zone } : {}),
        ...(descriptor.oncePerEventBatch === true
            ? { oncePerEventBatch: true }
            : {}),
        ...(descriptor.oncePerTurnAction !== undefined
            ? { oncePerTurnAction: descriptor.oncePerTurnAction }
            : {}),
        ...(condition !== undefined ? { headCondition: condition } : {}),
        headless: true,
        ...(descriptor.resolve !== undefined
            ? {
                  resolve: descriptor.resolve,
                  ...(descriptor.aiEffects !== undefined
                      ? { aiEffects: descriptor.aiEffects.slice() }
                      : {}),
              }
            : { effects: descriptor.effects as EffectOp[] }),
    };
    return ability;
}

/**
 * CR 603.2 — a union head: each half expanded through the head dispatch as
 * the descriptor's own head would be (the same id, body, targets and
 * condition), then merged into one ability. A keyword's imperative body is
 * scoped per factory, so it never rides a union.
 */
function expandUnionHead(
    descriptor: TriggerDescriptor,
    head: Extract<TriggerHead, { kind: "union" }>,
    body: KeywordTriggerBody | undefined
): TriggeredAbility {
    if (body !== undefined)
        throw new Error(
            `trigger ${descriptor.id}: a keyword body is scoped by one factory, never by a union of two`
        );
    const [first, second] = head.heads.map((half) => {
        if (half.kind === "union")
            throw new Error(
                `trigger ${descriptor.id}: a union half is a head of its own kind, never another union`
            );
        return resolveTriggerHead({ ...descriptor, head: half });
    }) as [TriggeredAbility, TriggeredAbility];
    return unionTrigger({ parts: [first, second] });
}

function expandDescriptor(
    descriptor: TriggerDescriptor,
    body?: KeywordTriggerBody
): TriggeredAbility {
    const headAbility = resolveTriggerHead(descriptor, body);
    if (
        descriptor.oncePerTurnAction !== undefined &&
        descriptor.zone !== undefined
    )
        throw new Error(
            `compiled trigger ${descriptor.id}: oncePerTurnAction is read on the battlefield only (CR 603.2h)`
        );
    // CR 603.2h — the action gate is read by the trigger scan for every head.
    // CR 707.9b — so is the copy exception that keeps the ability.
    const ability: TriggeredAbility = {
        ...headAbility,
        ...(descriptor.oncePerTurnAction !== undefined
            ? { oncePerTurnAction: descriptor.oncePerTurnAction }
            : {}),
        ...(descriptor.retainedThroughCopy === true
            ? { retainedThroughCopy: true }
            : {}),
        // CR 700.2 — how many of the factory's modes are announced.
        ...(descriptor.modeSelection !== undefined
            ? { modeSelection: descriptor.modeSelection }
            : {}),
    };
    const twin = descriptor.additionalCostTwin;
    if (twin === undefined) return withUntilEndOfTurn(ability, descriptor);
    const condition = descriptor.condition;
    if (condition?.kind !== "kicker-paid" || condition.kickerId !== twin.costId)
        throw new Error(
            `compiled trigger ${descriptor.id}: an additional-cost twin is gated on its own cost being paid (CR 702.175b)`
        );
    return withUntilEndOfTurn(
        withAdditionalCostTwin(ability, twin),
        descriptor
    );
}

/**
 * CR 603.7a / 603.7b — "until end of turn": the delayed trigger a spell's
 * resolution created exists for the rest of that turn only. The ability reads
 * its controller's grant (armed as the spell resolves, cleared at cleanup) as
 * part of the trigger event, so it is tested once, when the event occurs.
 */
function withUntilEndOfTurn(
    ability: TriggeredAbility,
    descriptor: TriggerDescriptor
): TriggeredAbility {
    if (descriptor.untilEndOfTurn !== true) return ability;
    if (descriptor.zone !== "graveyard")
        throw new Error(
            `compiled trigger ${descriptor.id}: an until-end-of-turn trigger is created by a spell and functions from its graveyard (CR 603.7a)`
        );
    const derived = ability.matches;
    return {
        ...ability,
        untilEndOfTurn: true,
        matches: (event, self, state) =>
            derived(event, self, state) &&
            (state?.turnScopedTriggerGrants?.includes(self.controllerId) ??
                false),
    };
}

/**
 * CR 603.4 — a descriptor's condition as the check-time `condition` and the
 * resolution-time `interveningIf`. The SAME predicate is passed as both, which
 * is what an intervening-if clause means: checked when the ability would
 * trigger and re-checked as it resolves. A predicate over the whole
 * `GameEvent` union is assignable to each factory's event-narrowed slot
 * (contravariance), and a `basic-land-types` condition reads "that player"
 * off it, so one closure serves every head without a per-factory copy that
 * could drift.
 */
function conditionGating(
    condition: TriggerCondition | undefined,
    abilityId: string
): {
    condition?: TriggerEventPredicate;
    interveningIf?: TriggerEventPredicate;
} {
    if (condition === undefined) return {};
    const gate: TriggerEventPredicate = (event, self, state) =>
        conditionHolds(condition, event, self, state, abilityId);
    // CR 610.3 — a printed-nowhere gate is checked once, at the departure: it
    // is no CR 603.4 clause to re-check. CR 702.178a — max speed decides
    // whether the object HAS the ability, which is no CR 603.4 clause either.
    return condition.kind === "holds-exile-bundle" ||
        condition.kind === "you-have-max-speed"
        ? { condition: gate }
        : { condition: gate, interveningIf: gate };
}

/**
 * CR 700.2b / 603.3c — a mode list behind a head whose factory takes no
 * `modes`. The modes are chosen as the ability is put on the stack and the
 * chosen ones resolve (`resolveChosenModes`), whatever the trigger event, so
 * the head's factory builds the ability around an empty script and the modes
 * replace that script. A factory that wraps or extends its script would leave
 * part of its body outside the modes: it is refused, never half-applied.
 */
function withAnnouncedModes(
    descriptor: TriggerDescriptor & { modes: readonly AbilityMode[] },
    body: KeywordTriggerBody | undefined
): TriggeredAbility {
    const kind = descriptor.head.kind;
    if (!headTakesModes(kind))
        throw new Error(
            `compiled trigger ${descriptor.id}: a ${kind} head's ability is never announced, so no mode can be chosen (CR 603.3c)`
        );
    if (body !== undefined)
        throw new Error(
            `compiled trigger ${descriptor.id}: a keyword body is no mode list`
        );
    const script: EffectOp[] = [];
    const built = resolveTriggerHead({
        ...descriptor,
        modes: undefined,
        modeSelection: undefined,
        effects: script,
    });
    if (
        built.effects !== script ||
        built.resolve !== undefined ||
        built.resolveSteps !== undefined
    )
        throw new Error(
            `compiled trigger ${descriptor.id}: the ${kind} factory wraps its script, so a mode list has nowhere to ride (CR 700.2b)`
        );
    const { effects: _script, ...ability } = built;
    return { ...ability, modes: descriptor.modes.slice() };
}

function resolveTriggerHead(
    descriptor: TriggerDescriptor,
    body?: KeywordTriggerBody
): TriggeredAbility {
    const head = descriptor.head;
    if (descriptor.modes !== undefined && !MODAL_TRIGGER_HEADS.has(head.kind))
        return withAnnouncedModes(
            descriptor as TriggerDescriptor & {
                modes: readonly AbilityMode[];
            },
            body
        );
    // A keyword's own body in the factory's shape stands in for the script.
    const imperative =
        body?.resolve !== undefined || body?.resolveSteps !== undefined;
    const effects = imperative
        ? (undefined as unknown as EffectOp[])
        : (descriptor.effects as EffectOp[]);
    const targeting =
        descriptor.targetRequirement !== undefined
            ? { targetRequirement: descriptor.targetRequirement }
            : {};
    // CR 603.4 — the condition gates through `conditionGating`, unless a
    // self-decided gate carries it.
    // CR 702.33f / CR 400.7d — a cast-time fact (a kicker paid, the timing
    // used) is decided from the permanent alone, so it rides the factory's
    // `conditionOnSelf` (a DECIDED gate the bot's value model can evaluate)
    // instead of an opaque `condition` closure.
    const onSelf =
        descriptor.condition !== undefined
            ? selfDecidedGate(descriptor.condition)
            : undefined;
    if (onSelf !== undefined && !selfGateFitsHead(descriptor.condition!, head))
        throw new Error(
            `compiled trigger ${descriptor.id}: a ${descriptor.condition!.kind} condition has no source to read behind a ${head.kind} head`
        );
    const gating =
        onSelf !== undefined
            ? {}
            : conditionGating(descriptor.condition, descriptor.id);
    if (
        descriptor.maxTriggersPerTurn !== undefined &&
        head.kind !== "phase" &&
        head.kind !== "entered" &&
        head.kind !== "died" &&
        head.kind !== "attacks" &&
        head.kind !== "became-target" &&
        head.kind !== "life-gained" &&
        head.kind !== "life-gained-or-lost" &&
        head.kind !== "cards-exiled" &&
        head.kind !== "spell-cast" &&
        head.kind !== "crime-committed"
    )
        throw new Error(
            `compiled trigger ${descriptor.id}: maxTriggersPerTurn needs a phase, entered, died, attacks, became-target, life-change, cards-exiled, spell-cast or crime-committed head`
        );
    if (descriptor.resolvesIfTargetsIllegal && head.kind !== "entered")
        throw new Error(
            `compiled trigger ${descriptor.id}: resolvesIfTargetsIllegal needs an entered head`
        );
    // CR 700.2 — a mode count counts the modes beside it.
    if (
        descriptor.modeSelection !== undefined &&
        descriptor.modes === undefined
    )
        throw new Error(
            `compiled trigger ${descriptor.id}: modeSelection needs modes to count`
        );
    if (
        descriptor.additionalTargetRequirements !== undefined &&
        !TARGET_GROUP_HEADS.has(head.kind)
    )
        throw new Error(
            `compiled trigger ${descriptor.id}: additionalTargetRequirements need an entered, phase or attacks head`
        );
    refuseUnplacedFields(descriptor);
    // CR 700.2b — the chosen mode carries the body, so the ability-level
    // script is dropped beside `modes`.
    const modal =
        descriptor.modes !== undefined
            ? { effects: undefined, modes: descriptor.modes.slice() }
            : {};
    const common = {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        effects,
        ...targeting,
        ...gating,
        // Each factory types its own `resolve` event; the body was written
        // against the factory its head names.
        ...(body as object | undefined),
    };
    switch (head.kind) {
        case "entered":
            return enteredTrigger({
                ...common,
                ...modal,
                ...(descriptor.additionalTargetRequirements !== undefined
                    ? {
                          additionalTargetRequirements:
                              descriptor.additionalTargetRequirements.slice(),
                      }
                    : {}),
                ...(descriptor.resolvesIfTargetsIllegal
                    ? { resolvesIfTargetsIllegal: true }
                    : {}),
                ...(onSelf !== undefined ? { conditionOnSelf: onSelf } : {}),
                ...(descriptor.zone !== undefined
                    ? { zone: enteredZone(descriptor) }
                    : {}),
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.orSelf === true ? { orSelf: true } : {}),
                ...(head.played === true ? { played: true } : {}),
                ...(head.fromGraveyard !== undefined
                    ? { fromGraveyard: head.fromGraveyard }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "died": {
            if (head.scope === "host") {
                // CR 700.4 + CR 603.10a — the host put into a graveyard. The
                // state-based action that follows (CR 704.5m for an Aura,
                // CR 704.5n for an Equipment) detaches the source before the
                // trigger is collected, so `self.attachedTo` names nothing by
                // then: the death's last-known attachments decide it, as for
                // Skullclamp's hand-written head (`wasAttachedToLeaver`). The
                // ability listens to `CREATURE_DIED` rather than
                // `PERMANENT_LEFT`: only the death event carries the dead
                // creature's power and toughness (issue #12789).
                const inherited = (
                    gating as {
                        condition?: (
                            event: GameEvent,
                            self: PermanentView,
                            state?: TriggerStateView
                        ) => boolean;
                    }
                ).condition;
                return diedTrigger({
                    ...common,
                    condition: (event, self, state) =>
                        (event.attachmentsBeforeLeave?.includes(self.id) ??
                            false) &&
                        (inherited === undefined ||
                            inherited(event, self, state)),
                    scope: "any",
                    ...(head.filter !== undefined
                        ? { filter: head.filter }
                        : {}),
                });
            }
            return diedTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.orSelf === true ? { orSelf: true } : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
                ...(head.damagedBySourceThisTurn === true
                    ? { damagedBySourceThisTurn: true }
                    : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        }
        case "left":
            return leftTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.toZone !== undefined ? { toZone: head.toZone } : {}),
                ...(head.destroyedBy !== undefined
                    ? { destroyedBy: head.destroyedBy }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            });
        case "enters-or-leaves":
            return entersOrLeavesTrigger(common);
        case "enters-or-sacrificed": {
            // CR 701.21a — the departure half is a sacrifice, never a
            // destroy, bounce or exile; ANDed with any compiled condition.
            const inherited = (
                gating as {
                    condition?: (
                        event: GameEvent,
                        self: PermanentView,
                        state?: TriggerStateView
                    ) => boolean;
                }
            ).condition;
            return entersOrLeavesTrigger({
                ...common,
                condition: (event, self, state) =>
                    (event.type !== "PERMANENT_LEFT" || wasSacrificed(event)) &&
                    (inherited === undefined || inherited(event, self, state)),
            });
        }
        case "sacrificed": {
            // CR 701.21a — a sacrifice, never a destroy, bounce or mill; ANDed
            // with any compiled condition the line carries.
            const inherited = (
                gating as {
                    condition?: (
                        event: GameEvent,
                        self: PermanentView,
                        state?: TriggerStateView
                    ) => boolean;
                }
            ).condition;
            return leftTrigger({
                ...common,
                condition: (event, self, state) =>
                    wasSacrificed(event) &&
                    (inherited === undefined || inherited(event, self, state)),
                scope: head.scope,
                toZone: "graveyard",
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.oncePerEventBatch ? { oncePerEventBatch: true } : {}),
            });
        }
        case "library-searched":
            return librarySearchedTrigger({ ...common, scope: head.scope });
        case "gift-given":
            return giftGivenTrigger({ ...common, scope: head.scope });
        case "card-milled":
            return cardMilledTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined
                    ? { filter: cardMilledFilter(descriptor.id, head.filter) }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
                ...cardMilledZone(descriptor),
            });
        case "spell-kicked":
            return spellKickedTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        case "expend":
            return expendTrigger({ ...common, amount: head.amount });
        case "foraged":
            return foragedTrigger(common);
        case "crime-committed":
            return crimeCommittedTrigger({
                ...common,
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "targets-chosen":
            return targetsChosenTrigger(common);
        case "loyalty-ability-activated":
            // CR 606.3 — the activator of a loyalty ability controls the
            // permanent, so "you activate" is a permanent of yours.
            return abilityActivatedTrigger({
                ...common,
                scope: "yours",
                loyaltyAbility: true,
            });
        case "counters-put": {
            // CR 122.6 — "you put": the event's placer is this ability's
            // controller. No placer recorded → not "you" → no firing.
            const printed = (gating as { condition?: CounterAddedCondition })
                .condition;
            return counterAddedTrigger({
                ...common,
                scope: head.scope,
                counterType: head.counterType,
                // CR 109.2 — "a creature you control": the permanent is a
                // creature as the counters are put on (the event's snapshot).
                filter: { types: "Creature" },
                condition: (event, self, state) =>
                    event.placedBy === self.controllerId &&
                    (printed === undefined || printed(event, self, state)),
            });
        }
        case "life-gained":
            return lifeChangedTrigger({
                ...common,
                directions: ["gained"],
                scope: head.scope,
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "life-gained-or-lost":
            return lifeChangedTrigger({
                ...common,
                directions: ["gained", "lost"],
                scope: head.scope,
                duringYourTurn: head.duringYourTurn,
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "left-to-graveyard": {
            // CR 404.1 — the owner of the card, which `PERMANENT_LEFT` carries
            // as last-known information; the departure's cause is the
            // `causedByOpponent` helper the hand-written Sacred Ground reads.
            const { ownedBy, causedBy } = head;
            const inherited = (
                gating as {
                    condition?: (
                        event: GameEvent,
                        self: PermanentView,
                        state?: TriggerStateView
                    ) => boolean;
                }
            ).condition;
            const gate =
                ownedBy === undefined && causedBy === undefined
                    ? {}
                    : {
                          condition: (
                              event: PermanentLeftEvent,
                              self: PermanentView,
                              state?: TriggerStateView
                          ) =>
                              (ownedBy === undefined ||
                                  event.ownerId === self.controllerId) &&
                              (causedBy === undefined ||
                                  causedByOpponent(event, self)) &&
                              (inherited === undefined ||
                                  inherited(event, self, state)),
                      };
            return leftTrigger({
                ...common,
                ...gate,
                scope: head.scope,
                toZone: "graveyard",
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        }
        case "library-to-graveyard":
            return libraryToGraveyardTrigger({ ...common });
        case "graveyard-entry":
            if (head.scope === "self")
                return selfGraveyardEntryTrigger({ ...common });
            return graveyardEntryTrigger({
                ...common,
                graveyard: head.graveyard,
                ...(head.excludeSelf === true
                    ? { excludeSelf: true as const }
                    : {}),
                ...(head.colors !== undefined ? { colors: head.colors } : {}),
                ...(head.cardTypes !== undefined
                    ? { cardTypes: head.cardTypes }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            });
        case "attacks":
            // CR 508.3a — the rule is per CREATURE, so a non-self scope fires
            // once per matching declared attacker and names it
            // `$event.combatant`. Under `self` the fan-out is a no-op (exactly
            // one attacker can match), and the flag is left OFF there so a
            // compiled "whenever this creature attacks" stays byte-identical
            // to the hand-written `attacksTrigger({ scope: "self" })` the gold
            // harness compares it against (`oracle/gold.ts`).
            // CR 506.5 — "attacks alone" fires only on a one-creature
            // declaration, which is already the firing for that one creature:
            // a fan-out would hand the gate a length-1 batch for EVERY
            // attacker and read each of them as alone.
            return attacksTrigger({
                ...common,
                ...modal,
                ...(descriptor.additionalTargetRequirements !== undefined
                    ? {
                          additionalTargetRequirements:
                              descriptor.additionalTargetRequirements.slice(),
                      }
                    : {}),
                ...(descriptor.zone !== undefined
                    ? { zone: attacksZone(descriptor, head) }
                    : {}),
                scope: head.scope ?? "self",
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.scope !== undefined &&
                head.scope !== "self" &&
                head.oncePerEventBatch !== true &&
                head.alone !== true &&
                head.attackersAtLeast === undefined
                    ? { perAttacker: true as const }
                    : {}),
                ...(head.attacking !== undefined
                    ? { attacking: head.attacking }
                    : {}),
                ...(head.attackersAtLeast !== undefined
                    ? { attackersAtLeast: head.attackersAtLeast }
                    : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
                ...attackHeadGate(
                    head,
                    (gating as { condition?: AttackCondition }).condition
                ),
            });
        case "attacks-or-blocks":
            return attacksOrBlocksTrigger({ ...common, scope: head.scope });
        case "blocks":
            return blockTrigger({
                ...common,
                ...blockHeadArgs(head, "blocker"),
            });
        case "blocks-or-becomes-blocked":
            return blockTrigger({
                ...common,
                ...blockHeadArgs(head, "either"),
            });
        case "union":
            return expandUnionHead(descriptor, head, body);
        case "enters-or-attacks":
            return entersOrAttacksTrigger({ ...common, ...modal });
        case "enters-or-upkeep":
            return entersOrUpkeepTrigger(common);
        case "combat-damage-to-player":
            // CR 510.1 — combat damage only, dealt BY this permanent, to a
            // player. `relation: "any"` because "a player" is symmetric: in a
            // two-player game the source's controller can be dealt combat
            // damage by their own creature (Goblin Lackey never can, but the
            // grammar must not encode which).
            return damageDealtTrigger({
                ...common,
                source: "self",
                isCombat: true,
                target: { kind: "player", player: { relation: "any" } },
            });
        case "damage-dealt": {
            const target = damageDealtTarget(head);
            return damageDealtTrigger({
                ...common,
                ...modal,
                source: head.source,
                ...(head.sourceFilter !== undefined
                    ? { sourceFilter: head.sourceFilter }
                    : {}),
                ...(head.combat === true ? { isCombat: true } : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
                ...(target !== undefined ? { target } : {}),
            });
        }
        case "damage-taken":
            return damageTakenTrigger({
                ...common,
                target: damageTakenTarget(head),
                ...(head.source !== undefined ? { source: head.source } : {}),
                ...(head.sourceFilter !== undefined
                    ? { sourceFilter: head.sourceFilter }
                    : {}),
                ...(head.combat !== undefined ? { isCombat: head.combat } : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            });
        case "attacks-unblocked":
            return attackerUnblockedTrigger({
                ...common,
                ...(descriptor.zone !== undefined
                    ? { zone: unblockedZone(descriptor) }
                    : {}),
                ...(head.scope !== undefined ? { scope: head.scope } : {}),
                ...(head.attacking !== undefined
                    ? { attacking: head.attacking }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            });
        case "becomes-blocked":
            return blockTrigger({
                ...common,
                ...blockHeadArgs(head, "attacker"),
            });
        case "turned-face-up":
            return turnedFaceUpTrigger(common);
        case "became-monstrous":
            return becameMonstrousTrigger({ ...common, scope: head.scope });
        case "transforms":
            return transformsTrigger(common);
        case "door-unlocked":
            return doorUnlockedTrigger({
                ...common,
                ...(head.door !== undefined ? { door: head.door } : {}),
            });
        case "became-attached":
            return becameAttachedTrigger({
                ...common,
                ...(head.hostType !== undefined
                    ? { hostType: head.hostType }
                    : {}),
            });
        case "tapped":
            return tappedTrigger({
                ...common,
                ...modal,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        case "tapped-for-mana": {
            // CR 605.1b — a for-mana tap trigger is a mana ability when it has
            // no target and COULD add mana, whatever else it does beside it
            // (Overabundance); any other body (a rider like Manabarbs') uses
            // the stack.
            const addsMana =
                common.targetRequirement === undefined &&
                common.effects?.some(couldAddMana) === true;
            // CR 205.2a — "a player taps a LAND": the tapped permanent's type,
            // unless the head names a narrower one ("whenever a Mountain is
            // tapped for mana").
            const anyLand = head.scope === "any" && head.filter === undefined;
            const filter = anyLand ? { types: "Land" as const } : head.filter;
            // CR 605.4 — the extra mana is declared to the predictive
            // potential-mana models (castability gate + auto-tap solver).
            const amount = addsMana
                ? potentialExtraMana(
                      common.effects ?? [],
                      head.scope === "yours"
                  )
                : undefined;
            // The host's bonus and one over a filter are declared; over every
            // land only a produced-type one is, whose unit is the land's own
            // colours: the models under- rather than over-count.
            const appliesTo =
                head.scope === "host"
                    ? ("host" as const)
                    : head.filter !== undefined
                      ? { filter: head.filter }
                      : amount?.kind === "perProducedColor" &&
                          filter !== undefined
                        ? { filter }
                        : undefined;
            return tappedTrigger({
                ...common,
                scope: head.scope,
                ...(filter !== undefined ? { filter } : {}),
                forMana: true,
                ...(addsMana ? { manaAbility: true } : {}),
                ...(appliesTo !== undefined && amount !== undefined
                    ? { manaBonusForPotential: { appliesTo, amount } }
                    : {}),
            });
        }
        case "became-target":
            return becameTargetTrigger({
                ...common,
                ...(head.scope !== undefined ? { scope: head.scope } : {}),
                ...(head.by !== undefined ? { by: head.by } : {}),
                ...(head.sourceKind !== undefined
                    ? { sourceKind: head.sourceKind }
                    : {}),
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "cycled":
            return cycledTrigger(common);
        case "class-level-gained":
            // CR 717.2a — the factory a hand-written Class calls. Levels are
            // gained one at a time and only upward, so the head alone says when
            // it fires, and a Class line prints no gate beside it.
            if (descriptor.condition !== undefined)
                throw new Error(
                    `compiled trigger ${descriptor.id}: a class level head takes no condition`
                );
            return classLevelGainedTrigger({
                id: common.id,
                level: head.level,
                oracleText: common.oracleText,
                ...targeting,
                effects: common.effects,
            });
        case "power-reached": {
            // CR 603.8 — the predicate is the trigger, read as it triggers and
            // never again as it resolves. A state trigger takes no
            // intervening-if or other gate of its own.
            if (descriptor.condition !== undefined)
                throw new Error(
                    `compiled trigger ${descriptor.id}: a state trigger takes no condition`
                );
            return stateTrigger({
                id: common.id,
                oracleText: common.oracleText,
                // CR 613.4 — the EFFECTIVE power (counters 7c, anthems 7d), read
                // through the layer pipeline: the server's `state` is the live
                // GameState, whose `self` carries only the base power.
                condition: (self, state) =>
                    readEffectivePower(self, state) >= head.atLeast,
                effects: common.effects,
            });
        }
        case "phase": {
            // CR 603.4 — a condition on the source's tapped state is restated
            // as `sourceTapCondition`, which the Bot decides per player's step
            // (issue #5578). The factory mirrors `interveningIf` into
            // `matches`, so the check-time half is dropped rather than left as
            // an opaque gate the Bot cannot read.
            const tapState =
                descriptor.condition?.kind === "self-tap-state"
                    ? descriptor.condition.state
                    : undefined;
            return phaseTrigger({
                ...common,
                ...(tapState !== undefined
                    ? { condition: undefined, sourceTapCondition: tapState }
                    : {}),
                ...(descriptor.zone !== undefined
                    ? { zone: descriptor.zone }
                    : {}),
                ...(descriptor.additionalTargetRequirements !== undefined
                    ? {
                          additionalTargetRequirements:
                              descriptor.additionalTargetRequirements.slice(),
                      }
                    : {}),
                phase: head.phase,
                ...(head.phases !== undefined ? { phases: head.phases } : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
                scope: head.scope,
            });
        }
        case "spell-cast": {
            const ability = spellCastTrigger({
                ...common,
                ...(onSelf !== undefined ? { conditionOnSelf: onSelf } : {}),
                scope: head.scope === "opponent" ? "opponents" : head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.alsoOnCopy === true ? { alsoOnCopy: true } : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
                ...spellOrdinalGate(
                    head.nthSpellThisTurn,
                    head.filter,
                    manaValueEqualsCountersGate(
                        head.manaValueEqualsSourceCounters,
                        castFromZoneGate(
                            head.castFromZone,
                            turnWindowGate(
                                head.duringTurnOf,
                                (gating as { condition?: SpellCastCondition })
                                    .condition
                            )
                        )
                    )
                ),
            });
            return descriptor.zone === undefined
                ? ability
                : { ...ability, zone: spellCastZone(descriptor, head) };
        }
        case "card-drawn": {
            const ability = drawTrigger({
                ...common,
                scope: head.scope,
                ...(head.exceptTurnBasedDraw === true
                    ? { exceptTurnBasedDraw: true }
                    : {}),
                ...drawOrdinalGate(
                    head.nthDrawThisTurn,
                    (gating as { condition?: DrawCondition }).condition
                ),
            });
            return descriptor.zone === undefined
                ? ability
                : { ...ability, zone: drawnZone(descriptor) };
        }
        case "card-discarded":
            return discardTrigger({
                ...common,
                scope: head.scope,
                ...(head.oncePerEventBatch === true
                    ? { oncePerEventBatch: true }
                    : {}),
            });
        case "life-lost":
            return lifeLostTrigger({ ...common, scope: head.scope });
        case "untapped":
            return untapTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        case "exerted":
            return exertedTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        case "tokens-created":
            return tokenCreatedTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
            });
        case "cards-exiled":
            return cardsExiledTrigger({
                ...common,
                scope: head.scope,
                fromZones: head.fromZones.slice(),
                ...(head.duringYourTurn === true
                    ? { duringYourTurn: true }
                    : {}),
                ...(descriptor.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: descriptor.maxTriggersPerTurn }
                    : {}),
            });
        case "cards-put-into-library":
            return cardsPutIntoLibraryTrigger({
                id: common.id,
                oracleText: common.oracleText,
                scope: head.scope,
                effects: common.effects,
            });
        case "card-left-graveyard":
            return cardLeftGraveyardTrigger({
                id: common.id,
                oracleText: common.oracleText,
                graveyard: head.graveyard,
                ...(head.cardTypes !== undefined
                    ? { cardTypes: head.cardTypes.slice() }
                    : {}),
                effects: common.effects,
            });
        case "ability-activated":
            return abilityActivatedTrigger({
                ...common,
                scope: head.scope,
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(head.loyaltyAbility === true
                    ? { loyaltyAbility: true }
                    : {}),
            });
        case "counter-added": {
            // The head's own firing tests, ANDed with any printed condition.
            const printed = (gating as { condition?: CounterAddedCondition })
                .condition;
            const fires = counterAddedHeadTest(head);
            return counterAddedTrigger({
                ...common,
                scope: head.scope,
                ...(head.counterType !== undefined
                    ? { counterType: head.counterType }
                    : {}),
                ...(head.filter !== undefined ? { filter: head.filter } : {}),
                ...(fires !== undefined
                    ? {
                          condition: (
                              event: CounterAddedEvent,
                              self: PermanentView,
                              state?: TriggerStateView
                          ) =>
                              fires(event, self) &&
                              (printed === undefined ||
                                  printed(event, self, state)),
                      }
                    : {}),
            });
        }
        case "counter-removed":
            return counterRemovedTrigger({
                ...common,
                ...(descriptor.zone !== undefined
                    ? { zone: descriptor.zone }
                    : {}),
                scope: head.scope,
                counterType: head.counterType,
                last: head.last,
            });
        case "state": {
            // CR 603.8 — the descriptor's condition IS the state: read at
            // every state check, never again as the ability resolves.
            const stateCondition = descriptor.condition;
            if (stateCondition === undefined)
                throw new Error(
                    `compiled trigger ${descriptor.id}: a state head needs the condition that is its state (CR 603.8)`
                );
            return stateTrigger({
                id: common.id,
                oracleText: common.oracleText,
                condition: (self, state) =>
                    conditionHolds(
                        stateCondition,
                        { type: "STATE_CHECK" },
                        self,
                        state,
                        descriptor.id
                    ),
                ...(body?.resolve !== undefined
                    ? { resolve: body.resolve as (ctx: SpellContext) => void }
                    : { effects: common.effects }),
            });
        }
        default: {
            const never: never = head;
            throw new Error(
                `compiled trigger: no factory for head ${JSON.stringify(never)}`
            );
        }
    }
}

/**
 * CR 120.3 + CR 109.2 — the recipient a `damage-taken` head names, as the
 * factory's target spec: `self` is the receiver being this very permanent,
 * `host` its Aura host (CR 303.4b).
 */
function damageTakenTarget(head: DamageTakenHead): DamageTakenTargetSpec {
    switch (head.scope) {
        case "self":
            return {
                kind: "permanent",
                filter: { controllerRelation: "self" },
            };
        case "host":
            return { kind: "host" };
        case "any":
            return { kind: "any" };
        case "permanent":
            return head.filter !== undefined
                ? { kind: "permanent", filter: head.filter }
                : { kind: "permanent" };
        case "player":
            return { kind: "player", player: head.player };
    }
}

/**
 * The heads whose factory takes no target requirement, and the heads whose
 * factory takes no CR 603.4 condition (no resolution-time re-check, or no
 * condition at all): a field one of them was given would be dropped without
 * a word, so the expansion refuses it instead. Functions, not module
 * constants: keyword modules expand their triggers while this module is
 * still loading (a circular import), before any `const` here is initialised.
 */
function isUntargetedHead(kind: TriggerHead["kind"]): boolean {
    switch (kind) {
        case "card-discarded":
        case "life-lost":
        case "untapped":
        case "tokens-created":
        case "cards-exiled":
        case "cards-put-into-library":
        case "card-left-graveyard":
        case "counter-added":
        case "counter-removed":
        case "state":
        case "spell-kicked":
        case "card-milled":
            return true;
        default:
            return false;
    }
}

/** CR 205.2a — the head's filter, refused when it names a field the
 *  `CARD_MILLED` event does not snapshot (only the card types). */
function cardMilledFilter(
    id: string,
    filter: CardMilledFilter
): CardMilledFilter {
    const unread = Object.keys(filter).filter(
        (key) => !CARD_MILLED_FILTER_FIELDS.has(key)
    );
    if (unread.length > 0)
        throw new Error(
            `compiled trigger ${id}: a card-milled head reads only the milled card's types, never ${unread.join(", ")}`
        );
    return filter;
}

/** CR 113.6b / 113.6k — the zone a card-milled head functions from: the
 *  self form always the graveyard the card was milled into (the factory
 *  places it), any other a graveyard only when the descriptor says so.
 *  CR 603.2c — the graveyard scan fires per event and folds no batch, so
 *  "one or more" is refused on a head that functions there. */
function cardMilledZone(descriptor: TriggerDescriptor): { zone?: "graveyard" } {
    const head = descriptor.head;
    if (
        head.kind === "card-milled" &&
        head.oncePerEventBatch === true &&
        (head.scope === "self" || descriptor.zone !== undefined)
    )
        throw new Error(
            `trigger ${descriptor.id}: a card-milled head functioning from a graveyard folds no batch (CR 603.2c)`
        );
    if (descriptor.zone === undefined) return {};
    if (descriptor.zone !== "graveyard")
        throw new Error(
            `trigger ${descriptor.id}: a card-milled head functions from a graveyard, never from ${descriptor.zone}`
        );
    return { zone: descriptor.zone };
}

function isUnconditionedHead(kind: TriggerHead["kind"]): boolean {
    return (
        kind === "cards-put-into-library" ||
        kind === "card-left-graveyard" ||
        kind === "spell-kicked"
    );
}

function refuseUnplacedFields(descriptor: TriggerDescriptor): void {
    const kind = descriptor.head.kind;
    if (descriptor.targetRequirement !== undefined && isUntargetedHead(kind))
        throw new Error(
            `compiled trigger ${descriptor.id}: a ${kind} head's factory announces no target (CR 603.3d)`
        );
    if (descriptor.condition !== undefined && isUnconditionedHead(kind))
        throw new Error(
            `compiled trigger ${descriptor.id}: a ${kind} head's factory re-checks no condition as it resolves (CR 603.4)`
        );
    // CR 113.6b — a zone the head's factory does not take would be dropped,
    // and the ability would watch from the battlefield instead.
    if (descriptor.zone !== undefined && !zonedHead(kind))
        throw new Error(
            `compiled trigger ${descriptor.id}: a ${kind} head's factory functions from the battlefield only (CR 113.6b)`
        );
}

/** CR 113.6b — the heads whose factory takes the zone the ability functions
 *  from. */
function zonedHead(kind: TriggerHead["kind"]): boolean {
    return (
        kind === "phase" ||
        kind === "entered" ||
        kind === "card-milled" ||
        kind === "card-drawn" ||
        kind === "spell-cast" ||
        kind === "attacks" ||
        kind === "attacks-unblocked" ||
        kind === "counter-removed"
    );
}

/**
 * CR 120.3 — the recipient a `damage-dealt` head names, as the factory's
 * target spec; `any` is no narrowing at all.
 */
function damageDealtTarget(
    head: Extract<TriggerHead, { kind: "damage-dealt" }>
): DamageDealtTargetSpec | undefined {
    if (head.recipientFilter !== undefined && head.recipient !== "permanent")
        throw new Error(
            `damage-dealt head: a recipientFilter narrows a permanent recipient only, never ${head.recipient}`
        );
    switch (head.recipient) {
        case "any":
            return undefined;
        case "opponent":
            return { kind: "player", player: { relation: "opponent" } };
        case "player":
            return { kind: "player", player: { relation: "any" } };
        case "creature":
            return { kind: "permanent", filter: CREATURE_FILTER };
        case "player-or-planeswalker":
            return { kind: "player-or-planeswalker" };
        case "permanent":
            return head.recipientFilter !== undefined
                ? { kind: "permanent", filter: head.recipientFilter }
                : { kind: "permanent" };
    }
}

/** CR 509.3 — a block head's subject and object as `blockTrigger` takes
 *  them; an absent field stays absent, so a self head expands as before. */
function blockHeadArgs(
    head: BlockHeadFields,
    side: BlockSide
): {
    side: BlockSide;
    scope?: PermanentScope;
    filter?: PermanentFilter;
    perPair?: true;
    objectFilter?: PermanentFilter;
    oncePerEventBatch?: true;
} {
    return {
        side,
        ...(head.scope !== undefined ? { scope: head.scope } : {}),
        ...(head.filter !== undefined ? { filter: head.filter } : {}),
        ...(head.perPair === true ? { perPair: true as const } : {}),
        ...(head.objectFilter !== undefined
            ? { objectFilter: head.objectFilter }
            : {}),
        ...(head.oncePerEventBatch === true
            ? { oncePerEventBatch: true as const }
            : {}),
    };
}

type CounterAddedHead = Extract<TriggerHead, { kind: "counter-added" }>;

/**
 * CR 603.2 — the firing tests a `counter-added` head prints beyond scope,
 * type and filter, read off the event as it occurs; `undefined` when it
 * prints none. CR 122.6 — "you put": the event's placer is this ability's
 * controller. CR 715.2b — the count "was less than N and became at least N"
 * for some listed N. CR 702.100b — the counters were put on by the named
 * triggered ability resolving.
 */
function counterAddedHeadTest(
    head: CounterAddedHead
): ((event: CounterAddedEvent, self: PermanentView) => boolean) | undefined {
    const { placedBy, crosses, placedByAbility } = head;
    if (
        placedBy === undefined &&
        crosses === undefined &&
        placedByAbility === undefined
    )
        return undefined;
    return (event, self) =>
        (placedBy !== "you" || event.placedBy === self.controllerId) &&
        (crosses === undefined ||
            crosses.some(
                (n) => event.total - event.added < n && event.total >= n
            )) &&
        (placedByAbility === undefined ||
            event.byTriggeredAbilityId === placedByAbility);
}

type CounterAddedCondition = (
    event: CounterAddedEvent,
    self: PermanentView,
    state?: TriggerStateView
) => boolean;

type AttackCondition = (
    event: AttackersDeclaredEvent,
    self: PermanentView,
    state?: TriggerStateView
) => boolean;

/** The narrowing an attack head prints on the declaration itself — CR 702.171b
 *  "while saddled", CR 506.5 "alone", CR 122.1 "with a +1/+1 counter on it" —
 *  on top of any printed condition: it decides whether the ability triggers
 *  and is never re-checked. */
function attackHeadGate(
    head: Extract<TriggerHead, { kind: "attacks" }>,
    printed: AttackCondition | undefined
): { condition?: AttackCondition } {
    if (
        head.whileSaddled !== true &&
        head.alone !== true &&
        head.withCounter === undefined &&
        head.whileYouControl === undefined
    )
        return {};
    const withCounter = head.withCounter;
    const whileYouControl = head.whileYouControl;
    return {
        condition: (event, self, state) =>
            (head.whileSaddled !== true || self.saddled === true) &&
            (head.alone !== true || event.attackerIds.length === 1) &&
            (withCounter === undefined ||
                attackerHasCounter(event, withCounter, state)) &&
            (whileYouControl === undefined ||
                youControlMatching(whileYouControl, self, state)) &&
            (printed === undefined || printed(event, self, state)),
    };
}

/**
 * CR 508.3a + CR 603.2 — "attacks while you control a token": the ability's
 * controller (CR 109.5) controls a permanent `filter` matches as the attack is
 * declared. No state to read → nothing is known to be controlled → the head
 * does not fire.
 */
function youControlMatching(
    filter: PermanentFilter,
    self: PermanentView,
    state: TriggerStateView | undefined
): boolean {
    if (state === undefined) return false;
    const controller = state.players.find((p) => p.id === self.controllerId);
    return (
        controller !== undefined &&
        countControlledMatching(controller, filter, self, 1, state) >= 1
    );
}

/**
 * CR 122.1 + CR 508.3a — a scoped attack head fires once per declared
 * attacker (`perAttacker`: the event names exactly one), and "with a +1/+1
 * counter on it" asks that ONE creature, as it is declared, for a counter of
 * the kind. No state to read → no counter is known → the head does not fire.
 */
function attackerHasCounter(
    event: AttackersDeclaredEvent,
    kind: string,
    state: TriggerStateView | undefined
): boolean {
    if (state === undefined || event.attackerIds.length !== 1) return false;
    const attackerId = event.attackerIds[0];
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        const battlefield = players[i]!.battlefield;
        for (let j = 0; j < battlefield.length; j++) {
            const permanent = battlefield[j]!;
            if (permanent.id === attackerId)
                return (permanent.counters?.[kind] ?? 0) > 0;
        }
    }
    return false;
}

type SpellCastCondition = NonNullable<SpellCastTriggerArgs["condition"]>;

/** CR 603.2 + 102.1 — "during your turn / an opponent's turn / their turn",
 *  on top of any printed condition: the active player (the player whose turn
 *  it is) as the spell is cast is the ability's controller, an opponent of
 *  theirs, or the caster. Part of the trigger event, so it decides whether the
 *  ability triggers and is never re-checked; an absent view fails closed. */
function turnWindowGate(
    duringTurnOf: "you" | "opponent" | "caster" | undefined,
    printed: SpellCastCondition | undefined
): SpellCastCondition | undefined {
    if (duringTurnOf === undefined) return printed;
    const inWindow: SpellCastCondition = (event, self, state) => {
        if (state === undefined) return false;
        const active = state.activePlayerId;
        switch (duringTurnOf) {
            case "you":
                return active === self.controllerId;
            case "opponent":
                return active !== self.controllerId;
            case "caster":
                return active === event.casterId;
        }
    };
    return printed === undefined
        ? inWindow
        : (event, self, state) =>
              inWindow(event, self, state) && printed(event, self, state);
}

/** CR 601.2a — the head's cast-from-zone gate, on top of any printed
 *  condition: the zone the spell was moved to the stack from, read off the
 *  cast event, deciding whether the ability triggers and never re-checked. */
function castFromZoneGate(
    zone: CastFromZone | undefined,
    printed: SpellCastCondition | undefined
): SpellCastCondition | undefined {
    if (zone === undefined) return printed;
    const fromZone: SpellCastCondition = (event) =>
        event.spellCastFromZone === zone;
    return printed === undefined
        ? fromZone
        : (event, self, state) =>
              fromZone(event, self, state) && printed(event, self, state);
}

/** CR 202.3e + 603.2 — the head's mana-value-equals-counters gate, on top of
 *  any printed condition: the cast spell's stack mana value against the
 *  source's tally of `kind` counters (an absent tally is zero), deciding
 *  whether the ability triggers and never re-checked. An event with no mana
 *  value fails closed. */
function manaValueEqualsCountersGate(
    kind: string | undefined,
    printed: SpellCastCondition | undefined
): SpellCastCondition | undefined {
    if (kind === undefined) return printed;
    const equalsCounters: SpellCastCondition = (event, self) =>
        event.spellManaValue !== undefined &&
        event.spellManaValue === (self.counters?.[kind] ?? 0);
    return printed === undefined
        ? equalsCounters
        : (event, self, state) =>
              equalsCounters(event, self, state) && printed(event, self, state);
}

type DrawCondition = NonNullable<DrawTriggerArgs["condition"]>;

/** CR 121.2 — the head's Nth-draw gate, on top of any printed condition: it
 *  decides whether the ability triggers and is never re-checked. */
function drawOrdinalGate(
    n: number | undefined,
    printed: DrawCondition | undefined
): { condition?: DrawCondition } {
    if (n === undefined)
        return printed === undefined ? {} : { condition: printed };
    const nth = nthDrawThisTurn(n);
    return {
        condition:
            printed === undefined
                ? nth
                : (event, self, state) =>
                      nth(event, self, state) && printed(event, self, state),
    };
}

/** CR 601.2i — the head's Nth-spell gate, on top of any printed condition:
 *  it decides whether the ability triggers and is never re-checked. */
function spellOrdinalGate(
    n: number | undefined,
    filter: SpellFilter | undefined,
    printed: SpellCastCondition | undefined
): { condition?: SpellCastCondition } {
    if (n === undefined)
        return printed === undefined ? {} : { condition: printed };
    // CR 205.2b — "their first noncreature spell" counts only spells without
    // that type; an unfiltered head counts every spell the caster cast.
    const excluded = filter?.excludeTypes;
    // A per-type tally answers one type only; any other ordinal scope has no
    // counter to read, so it fails loud rather than miscounting.
    if (
        filter?.types !== undefined ||
        (Array.isArray(excluded) && excluded.length > 1)
    )
        throw new Error(
            `compiled trigger: an ordinal over ${JSON.stringify(filter)} has no per-type tally`
        );
    const excludedType = Array.isArray(excluded) ? excluded[0] : excluded;
    const nth =
        excludedType !== undefined
            ? nthSpellOfTypeThisTurn(n, { excludeTypes: excludedType })
            : nthSpellThisTurn(n);
    return {
        condition:
            printed === undefined
                ? nth
                : (event, self, state) =>
                      nth(event, self, state) && printed(event, self, state),
    };
}

function readEffectivePower(
    self: PermanentView,
    state: TriggerStateView
): number {
    return readEffectivePT(self, state).power;
}

/** ADR 0182 §8 — one slot's descriptors, rebuilt. The slot holds descriptors or
 *  the abilities they expand to, never both: `built` is what it already carries,
 *  and a definition that carries some (an expanded one spread under new
 *  descriptors) is refused rather than losing them. */
function rebuildTriggers(
    card: string,
    descriptors: readonly AuthoredTriggerDescriptor[],
    built: readonly TriggeredAbility[] | undefined
): TriggeredAbility[] {
    if (descriptors.length > 0 && built !== undefined && built.length > 0)
        throw new Error(
            `${card}: a slot holds both Trigger Descriptors and the triggered abilities they expand to`
        );
    return descriptors.map(resolveCompiledTrigger);
}

/** CR 717.2a — a Class section's descriptors, rebuilt in place on their bar so
 *  `expandClassLevelBars`, which runs after this seam, gates them exactly as it
 *  gates a hand-written section. */
function expandBarTriggers(base: CardDefinition): CardDefinition {
    const bars = base.classLevelBars;
    if (bars?.some((b) => b.triggerDescriptors) !== true) return base;
    return {
        ...base,
        classLevelBars: bars.map((bar) => {
            const { triggerDescriptors: descriptors, ...rest } = bar;
            if (descriptors === undefined) return bar;
            return {
                ...rest,
                triggeredAbilities: rebuildTriggers(
                    base.name,
                    descriptors,
                    (bar as ExpandedClassLevelBar).triggeredAbilities
                ),
            };
        }),
    };
}

/** CR 722.2a (issue #10528) — a station striation's descriptors, rebuilt in
 *  place on their threshold so `expandStationThresholds`, which runs after this
 *  seam, charge-gates them. */
function expandStationTriggers(base: CardDefinition): CardDefinition {
    const thresholds = base.stationThresholds;
    if (thresholds?.some((t) => t.triggerDescriptors) !== true) return base;
    return {
        ...base,
        stationThresholds: thresholds.map((threshold) => {
            const { triggerDescriptors: descriptors, ...rest } = threshold;
            if (descriptors === undefined) return threshold;
            return {
                ...rest,
                triggeredAbilities: rebuildTriggers(
                    base.name,
                    descriptors,
                    (threshold as ExpandedStationThreshold).triggeredAbilities
                ),
            };
        }),
    };
}

/** CR 720.3a / 702.169c — a Case's "To solve" line and the triggers of its
 *  "Solved" section, rebuilt in place so `expandCaseSections`, which runs after
 *  this seam, gates them. */
function expandCaseTriggers(base: CardDefinition): CardDefinition {
    const sections = base.caseSections as ExpandedCaseSections | undefined;
    // Rebuilt already: a definition registered expanded.
    if (sections === undefined || sections.toSolve.ability !== undefined)
        return base;
    const { triggerDescriptors: descriptors, ...solved } =
        base.caseSections!.solved;
    const expanded: ExpandedCaseSections = {
        toSolve: {
            ...sections.toSolve,
            ability: resolveCompiledTrigger(
                toSolveTriggerDescriptor(sections.toSolve)
            ),
        },
        solved:
            descriptors === undefined
                ? solved
                : {
                      ...solved,
                      triggeredAbilities: rebuildTriggers(
                          base.name,
                          descriptors,
                          sections.solved.triggeredAbilities
                      ),
                  },
    };
    return { ...base, caseSections: expanded };
}

/** CR 712.6d — a compiled back face's descriptors, rebuilt onto the face on the
 *  card that declares it: `registerBackFaceDefinition` and a cold decode of the
 *  face's id (`printedBackFaceTriggers`) both read `backFace.triggeredAbilities`
 *  off the expanded card. */
export function expandBackFaceTriggers(
    base: CardDefinition
): CardDefinition & { backFace?: ExpandedCardBackFace } {
    const { backFace } = base;
    if (backFace?.triggerDescriptors === undefined)
        // No descriptor left to rebuild: the face already is the expanded one.
        return base as CardDefinition & { backFace?: ExpandedCardBackFace };
    const { triggerDescriptors: descriptors, ...face } = backFace;
    return {
        ...base,
        backFace: {
            ...face,
            triggeredAbilities: rebuildTriggers(
                base.name,
                descriptors,
                (backFace as ExpandedCardBackFace).triggeredAbilities
            ),
        },
    };
}

/**
 * ADR 0054 seam — rebuild every compiled descriptor into a real triggered
 * ability, and REMOVE the descriptor field from the expanded definition.
 *
 * Removing it is not tidiness. The expanded definition is what every engine
 * read sees (`getDefinition`) and what the gold harness compares against a
 * hand-written card; leaving the descriptor on it would make a compiled card
 * differ from its hand-written twin by a field that carries no behaviour, and
 * the harness would report that as a compiler defect on every trigger card.
 */
export function expandCompiledTriggers(
    raw: CardDefinition
): ExpandedCardDefinition {
    const base = expandBackFaceTriggers(
        expandCaseTriggers(expandStationTriggers(expandBarTriggers(raw)))
    );
    const {
        triggerDescriptors: descriptors = [],
        triggerGrantDescriptors: grantDescriptors = [],
        ...rest
    } = base;
    // Nothing to rebuild at the top level: a vanilla card, or a definition
    // registered already expanded (a token, a token copy), returned as is.
    if (descriptors.length === 0 && grantDescriptors.length === 0)
        return base as ExpandedCardDefinition;
    const expanded = rest as ExpandedCardDefinition;
    return {
        ...expanded,
        ...(descriptors.length > 0
            ? {
                  triggeredAbilities: rebuildTriggers(
                      base.name,
                      descriptors,
                      expanded.triggeredAbilities
                  ),
              }
            : {}),
        // CR 614.1c — a kicked entry rider's granted trigger (Necravolver): the
        // SAME factory dispatch a printed trigger uses, kept off the source's
        // own `triggeredAbilities[]`.
        ...(grantDescriptors.length > 0
            ? {
                  triggeredGrantTemplates: rebuildTriggers(
                      base.name,
                      grantDescriptors,
                      expanded.triggeredGrantTemplates
                  ),
              }
            : {}),
    };
}

/**
 * CR 605.1b — an op that could add mana as it resolves: an `addMana`, or a
 * choice one of whose modes adds some ("adds an additional one mana of any
 * color" is one `optionChoice` over the colours).
 */
function couldAddMana(op: EffectOp): boolean {
    if (op.op === "addMana" || op.op === "addManaOfProducedType") return true;
    return (
        op.op === "optionChoice" &&
        op.modes.some((mode) => mode.effects.some(couldAddMana))
    );
}

/** True when `player` is who tapped the permanent: its controller, or the
 *  ability's own controller behind a head that makes them one (`yours`). */
function namesTapper(
    player: EffectPlayerRef | undefined,
    tapperIsController: boolean
): boolean {
    return (
        (typeof player === "object" &&
            "ref" in player &&
            player.ref === "$event.controllerId") ||
        (tapperIsController &&
            (player === undefined || player === "controller"))
    );
}

/**
 * CR 605.4 — the extra mana a tapped-for-mana body guarantees the tapper, as
 * the predictive models state it, or undefined when they could not: what the
 * body does beside adding mana is no part of the answer.
 */
function potentialExtraMana(
    effects: readonly EffectOp[],
    tapperIsController: boolean
): TapManaBonusForPotential["amount"] | undefined {
    const adding = effects.filter(couldAddMana);
    const only = adding.length === 1 ? adding[0] : undefined;
    // "One mana of any type that land produced."
    if (only?.op === "addManaOfProducedType")
        return namesTapper(only.player, tapperIsController)
            ? { kind: "perProducedColor", count: 1 }
            : undefined;
    // "One mana of the chosen color" (CR 607.2d).
    if (only?.op === "addMana" && only.mana.chosen !== undefined)
        return Object.keys(only.mana).length === 1 &&
            typeof only.mana.chosen === "number" &&
            namesTapper(only.player, tapperIsController)
            ? { kind: "chosenColor", count: only.mana.chosen }
            : undefined;
    // "One mana of any color", "two mana in any combination of colors": one
    // choice per mana.
    if (adding.every((op) => isAnyColorChoice(op, tapperIsController)))
        return { kind: "anyColor", count: adding.length };
    const mana = fixedExtraMana(adding, tapperIsController);
    return mana === undefined ? undefined : { kind: "fixed", mana };
}

/** The five colours (CR 105.1) a choice must offer to be "any color". */
const ANY_COLOR: readonly Color[] = ["W", "U", "B", "R", "G"];

/**
 * "One mana of any color" to the tapper: an `optionChoice` whose modes each add
 * exactly one mana of one colour, the five colours among them. Fewer colours
 * are no bonus the models could state.
 */
function isAnyColorChoice(op: EffectOp, tapperIsController: boolean): boolean {
    if (op.op !== "optionChoice") return false;
    const colors = new Set<Color>();
    for (let i = 0; i < op.modes.length; i++) {
        const mode = op.modes[i];
        if (mode.effects.length !== 1) return false;
        const one = fixedExtraMana(mode.effects, tapperIsController);
        const entries = one === undefined ? [] : Object.entries(one);
        if (entries.length !== 1 || entries[0][1] !== 1) return false;
        colors.add(entries[0][0] as Color);
    }
    return ANY_COLOR.every((color) => colors.has(color));
}

/** CR 605.4 — the constant mana a script of lone `addMana` Ops adds, or
 *  undefined when any pip is not a plain count (the models then see none).
 *  `tapperIsController` is a head whose tapped permanent the ability's
 *  controller controls (`yours`), so the controller is the tapper too. */
function fixedExtraMana(
    effects: readonly EffectOp[],
    tapperIsController: boolean
): Partial<Record<Color, number>> | undefined {
    if (effects.length === 0) return undefined;
    const total: Partial<Record<Color, number>> = {};
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op !== "addMana") return undefined;
        // The models credit the TAPPED permanent's controller: any other
        // recipient gets no bonus.
        if (!namesTapper(op.player, tapperIsController)) return undefined;
        const entries2 = Object.entries(op.mana);
        for (let j = 0; j < entries2.length; j++) {
            const [color, amount] = entries2[j];
            if (typeof amount !== "number" || color === "chosen")
                return undefined;
            total[color as Color] = (total[color as Color] ?? 0) + amount;
        }
    }
    return total;
}

/**
 * CR 404.1 — how many cards in `playerId`'s graveyard a `graveyard-count`
 * condition counts: every card, or those of one of `types` / with one of
 * `subtypes`. A card the view gives no subtypes has none.
 */
function graveyardKindCount(
    state: TriggerStateView,
    playerId: string,
    kind: {
        readonly types?: readonly CardType[];
        readonly subtypes?: readonly string[];
    }
): number {
    const { types, subtypes } = kind;
    if (types === undefined && subtypes === undefined)
        return graveyardSize(state, playerId);
    const graveyard =
        state.players.find((p) => p.id === playerId)?.graveyard ?? [];
    return graveyard.filter(
        (card) =>
            (types === undefined ||
                types.some((t) => card.types.includes(t))) &&
            (subtypes === undefined ||
                subtypes.some((t) => card.subtypes?.includes(t) === true))
    ).length;
}
