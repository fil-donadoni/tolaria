// Macro-move enumeration for the vs-AI Bot (ADR 0000, issue #110).
//
// `enumerateMoves(state, playerId)` returns the complete set of legal ATOMIC
// macro-moves at the current decision point: a single `Move` bundles a player's
// full intent (which spell, which targets, which X, which attacker set, which
// blocker assignment) so the search/random layer can pick ONE and the executor
// (`src/lib/ai/executor.ts`) replays it through the EXISTING granular mutations.
// No new Convex move surface is introduced.
//
// PURE: no Math.random, no mutation, no ctx. Reuses the same legality helpers
// the human UI uses (`getLegalActions`, `getLegalTargets`, combat validators)
// so an enumerated move that the server then rejects is a bug, not a feature —
// the server stays the sole authority (ADR 0074), this is only a candidate list.
//
// Combinatorial windows (attacker subsets, blocker assignments, multi-target
// spells, X spells) are bounded by `MAX_COMBINATIONS`: for the small positions
// that matter to play and to tests the full set is enumerated; pathological
// boards are capped to a representative bounded sample (see comments at each
// site) rather than exploding. Caps are documented, never silent.

import {
    permissionAdditionalLife,
    withPermissionCosts,
} from "./graveyardPermissionCost";
import { flattenForageCost, type ForageHalf } from "./forage";
import { openForageHalvesFor } from "./activation";
import { outsideGamePlaysRemaining, outsideGamePool } from "./outsideGame";
import {
    isAlreadySelectedTarget,
    pickedControllerIdsFor,
} from "./targetFilters";
import { activationEvidenceUnpayable } from "./collectEvidence";
import { findPermanent } from "./lookup";
import { playerNamedByPriorTarget } from "./targetGroupWalk";
import { canonicalMoveKeyer, canonicalTargetOrderer } from "./canonicalMoveKey";
import { enumerateRepeatLoopMoves } from "./repeatLoopMoves";
import { targetConditionalCostPricings } from "./targetConditionalCostPricing";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    ActivatedAbility,
    AlternativeCost,
    Color,
    EffectOp,
    ManaCost,
    SpellMode,
    TargetRequirement,
    TargetSelection,
} from "../cards/types";
import { castProhibitionReason } from "../cards/castRestrictions";
import { canExileHandAtMulligan } from "./mulligan";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import {
    searchTapSacrificingAbility,
    type PoolDrawUnit,
} from "./searchTapPlan";
import type { ShortcutStep } from "./types";
import {
    normalizeManaCost,
    canPayDiscardLastDrawn,
    canPayRemoveCounterCost,
    canPayLifeCost,
    canPayDiscardAtRandom,
    canPayExileTopOfLibrary,
    applyCostModifiers,
    getCastManaSubstitutions,
    getCostModifiers,
    getAbilityManaSubstitutions,
    resolveTargetRequirementCount,
    isUnrestrictedRiderUnit,
    restrictedUnitAllowsSpell,
    restrictionAllowsAbility,
    restrictionAllowsSpell,
    restrictionChosenCreatureType,
    sourceRestrictionSubject,
    spellRestrictionSubject,
    type TargetCountAnnouncement,
} from "./state";
import { deriveXFromTargetSpellMv, resolveAbilityManaCost } from "./activation";
import { classLevelActivationViolation } from "../cards/abilities/classLevels";
import {
    enlistAssignments,
    enlistCandidates,
    enlistInstanceCount,
    type EnlistPair,
} from "../cards/abilities/enlist";
import { EVOKE_SACRIFICE_TRIGGER_ID } from "../cards/abilities/evoke";
import { splitSecondSpellOnStack } from "../cards/abilities/splitSecond";
import { activationPreconditionViolation } from "./activationPrecondition";
import {
    affordableAlternativeCosts,
    announceableXForHandLeg,
    altCostPermanentLegSparesTapPlan,
    handCardMatchesFilter,
} from "./alternativeCost";
import { mayExertAsAttacks } from "./exert";
import {
    castAlternativeCostForZone,
    castExileCostOccupiesPayWithSlot,
    castRawManaCost,
    flashbackLifeCost,
    exileCastPermitted,
    exileCastRoutes,
    lifeForManaCostPayment,
    stateWithDeclinedExileRoute,
    stateWithGraveyardPermissionCast,
    graveyardCastMechanism,
    graveyardMechanismKeepsManaCost,
    modalBackCastLicensed,
    ownScopedGraveyardCastId,
    requiredGraveyardAlternativeCostId,
    type CastFromZone,
} from "./castCost";
import { BESTOW_TARGET_REQUIREMENT, hasLegalBestowHost } from "./bestow";
import {
    isEmergeAlternativeCost,
    largestEmergeReduction,
    reduceGenericCost,
} from "./emerge";
import {
    additionalCostDiscardXCeiling,
    additionalCostPayXLifeCeiling,
    additionalCostLegs,
    payableAdditionalCostLegs,
    resolveAdditionalCosts,
    foldAdditionalCostMana,
} from "./additionalCost";
import {
    castAnnouncedTargetGroups,
    enumerateKickerVariants,
    withModeDerivedPayments,
    canPayKickerLegs,
    foldBuybackCost,
    foldKickerCosts,
    kickedTargetRequirement,
    targetGatePaid,
    kickerLifeCost,
    paidKickersAnnounceX,
    paidKickersMinX,
    paidKickersRequireDistinctColorX,
    type KickerPayments,
} from "./kicker";
// CR 601.2c (issue #4193) — whether a group's announced slots receive
// different halves of the effect, so the enumerator knows when an ORDERING is
// its own announcement rather than the same one twice.
import { announcedRoleScript, announcedTargetSlotsDiffer } from "./targetRoles";
import { spliceAugmentedDefinition, splicedTargetGroups } from "./splice";
import {
    announceableModeCombinations,
    modeInstanceTargetGroups,
} from "./modeSelection";
import { announcementModeFacts, modeHasLegalTargets } from "./modeAnnouncement";
import {
    getLegalActions,
    graveyardPermissionCastLegal,
    libraryTopAnnouncementLicensed,
    selectGraveyardPlayPermission,
    libraryTopCastGrant,
    isCastableLibraryTopSpell,
    libraryTopCastLifeCost,
    libraryTopReplacementChoices,
    libraryTopReplacementDeclinable,
    getLegalTargets,
    getProducibleManaSourceView,
    manaTapOptionChoiceIndex,
    type ProducibleManaSourceView,
    maxAffordableX,
    maxAffordableXOverCost,
    maxAffordableDistinctColorX,
    buildManaSourceUnits,
    solveHybridGenericLegs,
    solvePhyrexianSplit,
    genericManaShortfall,
    improviseArtifacts,
    targetingSourceFromCard,
    pendingTargetingSource,
    pendingTargetLegalityPlayer,
    castPermissionRequiredFor,
    flashSurchargeOf,
    flashSurchargeRequired,
    foldFlashSurchargeCost,
    applySourceDirectives,
    abilityTargetRequirement,
} from "./rules";
import {
    castPermissionAltCosts,
    isCastPermissionAltCostId,
} from "./castPermissions";
// issue #2283 — the origin classification that decides whether a live
// `pendingTarget` is the bot's own half-built announcement (hands off) or a
// selection the engine raised at it (must answer).
import {
    announcedTargetCount,
    pendingTargetCountMaxReached,
    pendingTargetOrigin,
    keepableTargets,
    raisedPendingTargetOwedBy,
    requirementFromPendingTarget,
} from "./pendingTargetOrigin";
// CR 601.2c — the requirement that an announcement must choose a Flagbearer if
// able. The enumerator drops the tuples the server would refuse mid-apply.
import {
    activeTargetChoiceRequirements,
    groupPicksObeyTargetChoice,
    obeysTargetChoiceRequirements,
    requirementGroupCanSatisfy,
} from "./targetChoiceRequirements";
import {
    applyGenericOffset,
    consumeColoredAndHybridPips,
    costPipSequence,
    additionalFuelCards,
    genericFuelOf,
    genericPortion,
    greedyDistinctColorMatch,
    pipsCoverable,
    type PipSource,
} from "./payWith";
import {
    PHYREXIAN_LIFE_PER_PIP,
    foldPhyrexianManaAdditions,
    phyrexianActivationLifePipOptions,
    phyrexianManaAdditions,
    phyrexianPipCount,
} from "./phyrexian";
import { getEffectivePower } from "./layers";
import {
    getEffectiveActivatedAbilities,
    isAnimatedCreature,
} from "./activatedAbilities";
import {
    canPayTapOtherCost,
    crewPowerContribution,
    tapOtherPowerBonus,
} from "./tapOtherCost";
import type { ActivationCostPicks } from "./activationCostPicks";
import {
    enumerateActivationCostPicks,
    planGenericSubstitution,
} from "./activationCostPicks";
import {
    canPayKickerAlongsideCastSacrifices,
    kickerTapLegPicks,
    enumerateCastCostPicks,
    planCastCostPicks,
    planCollectEvidencePicks,
    withKickerEvidencePicks,
    type CastCostPicks,
} from "./castCostPicks";
// Issue #2420 — the ONE model of a `tapOtherFilter` mana ability (Urza, Lord
// High Artificer), shared with the castability census (`coloredCostLeftover`,
// rules.ts) so the plan and the Cast affordance can never disagree.
import {
    NO_MANA_CONVERTER_LEGS,
    collectManaConverterLegs,
} from "./manaConverters";
import { addHandColorUsefulness } from "./manaColors";
import {
    MANA_COLORS,
    normalizedHybridPips,
    declaresAsEntersMode,
    isPlaneswalker,
    canPayPermanentGiveUpCostLegs,
    isTapLockedBySummoningSickness,
    finiteManaCounterLeg,
    finiteManaUsesRemaining,
    manaGateBattlefields,
    isCreature,
    manaValue,
    manaTapOptionSpendsUnplannedResource,
    manaTapSpendsFiniteUse,
    mayHaveCostedManaTapOption,
    mayHaveNonTapManaAbility,
    mayRemoveCountersForMana,
    pureGenericManaSubCost,
    getManaTapOptionRestriction,
    type ManaTapPlanContext,
    liveStaticDefinition,
    isAppendedSacrificeManaTapOption,
} from "./constants";
import {
    costedManaOptionKey,
    costedManaUpgradeCandidates,
    costedManaUpgradeSets,
    isTapAndGenericManaOnly,
    type CostedManaUpgrades,
} from "./manaAvailability";
import {
    getRequiredAttackerIds,
    pinnedAttackDefenderOf,
    getMaxBlockTargets,
    validateAttackerEligibility,
    validateBlockerEligibility,
    getAttackerCap,
    getBlockerCap,
    maxObeyableAttackRequirements,
    declaredAttackRestrictionViolation,
    getMinimumBlockers,
} from "./combat";
import { isSorceryTimingFor } from "./phases";
import { currentLoyalty, loyaltyActivationViolation } from "./loyalty";
import { fairShareQuotas, splitAttackTargets } from "./ai/attackSplits";
import { effectivePermanentView } from "./permanentView";
import {
    FACE_DOWN_CARD_ID,
    getInstanceManaCost,
    tryGetDefinition,
} from "../cards";
import { matchesPermanentFilter } from "../cards/filters";
import { liveSupertypesOf, countSnowLands } from "./snow";
import { canSummonCompanion } from "./companion";
import {
    castSubjectDefinition,
    castSubjectView,
    independentCastOptionsFor,
    isFaceChoiceCastId,
    ridesManaCostReplacement,
} from "./castMode";
import { landPlayFaces, type PlayLandFace } from "./modalLandPlay";
import { offersPrintedCast } from "./splitCast";
import { morphCastAlternativeCost, turnableFaceUpPermanents } from "./morph";
import { plottableHandCards } from "./plot";
import { unlockableHalves } from "./unlock";
import type { SplitHalfSide } from "../cards/splitCard";
import { foretellableHandCards } from "./foretell";
import { suspendableHandCards } from "./suspend";
import { canPayRetraceDiscard, hasRetrace } from "./retrace";
import { flashbackExileEligibleCount } from "./flashback";
import { hasEscape } from "./escape";
import { harmonizeReductionFor, largestHarmonizeCreature } from "./harmonize";
import { substituteColorFilter } from "./textChanges";
// Choice-node candidate generation (PRD #1423, issue #1425) — a live
// `PendingChoice` becomes an in-tree decision node whose candidate answers this
// enumerator surfaces.
import { choiceCandidates, forcedChoiceAnswer } from "./ai/choiceCandidates";
// Dominance pruning (issue #1887) — the generic "this move is provably
// dominated by `pass`" seam. Opt-in per caller (see `EnumerateMovesOptions`).
import {
    isDominatedNoOpMove,
    isProbeEligibleMove,
    tickOnlyLoyaltyMovesDominated,
} from "./ai/dominance";
import { reducerFirstDominatedCasts } from "./ai/sequencingDominance";
import {
    isFutileThisTurnMove,
    isMisdirectedThisTurnMove,
} from "./ai/futileShield";
import {
    triggerHasNoLegalTarget,
    withoutFutileKickerVariants,
} from "./ai/futileKicker";
import { collapseInterchangeableMoves } from "./ai/interchangeable";
import { enumerateDoomedManaFloatMoves } from "./ai/doomedManaFloat";
import {
    enumerateDecisionCostManaMoves,
    hasDecisionCostManaOption,
} from "./ai/decisionCostMana";

/** One land tap the executor must perform to fund a cast/activation.
 *
 *  `abilityId` (issue #2420) is present ONLY when this entry ACTIVATES the
 *  source's own non-tap mana ability (CR 605.1a / 605.3c — `useStack: false`,
 *  cost has no `cost.tap`) rather than tapping the source for {T} mana; the
 *  executor and the search-side coarse applier both branch on it, routing
 *  through `activateManaAbility` instead of `tapForPayment`. Two shapes ride
 *  it:
 *   - `tapOtherIds` present — a `cost.tapOtherFilter` leg (Urza, Lord High
 *     Artificer): the permanent(s) the cost ACTUALLY taps. `cardInstanceId`
 *     itself (the ability's source) is never tapped by this payment
 *     (CR 602.1).
 *   - `tapOtherIds` absent — a pure `cost.mana` leg (Farrelite Priest /
 *     Initiate's Ebon Hand's "{1}: Add <color>."). Its generic sub-cost is
 *     funded by whichever plain (non-ability) `ManaTap` entries precede it in
 *     the SAME plan — `planManaPayment` always orders them first so the pool
 *     already covers this activation by the time it runs. */
export type ManaTap = {
    cardInstanceId: string;
    manaChoiceIndex?: number;
    abilityId?: string;
    tapOtherIds?: string[];
};

/** A mana payment as `planManaPayment` plans it: the taps, plus — only when
 *  the plan drew on mana already floating — `poolDraw`, the units it spent
 *  (CR 106.4). The live executor reads the entries alone and the server
 *  spends the pool at commit; the search debits `poolDraw`
 *  (`applyTapPlanInSearch`, `searchTapPlan.ts`), so floating mana pays at most
 *  once per branch (issue #12100). */
export type ManaTapPlan = ManaTap[] & { poolDraw?: PoolDrawUnit[] };

/** A single legal macro-move. Each kind is realised by the executor through a
 *  fixed sequence of EXISTING mutations (see `executeMove`). */
export type Move =
    | { kind: "pass" }
    | { kind: "mulligan"; decision: "keep" | "mull" | "exile-hand" }
    | {
          /** Post-mulligan bottoming submission (CR 103.5). Realised through the
           *  existing `submitResolutionChoice` mutation (kind "mulligan-bottom");
           *  the choice identity is read from the active pending choice. */
          kind: "mulligan-bottom";
          stackItemId: string;
          step: number;
          choiceId: string;
          cardInstanceIds: string[];
      }
    | {
          /** Generic mid-resolution choice submission (CR 608.2 / ADR 0016) —
           *  the bot's legal default for any zone-pick `PendingChoiceKind`
           *  (search-library, discard, scry, …). Realised through the same
           *  `submitResolutionChoice` mutation as `mulligan-bottom`; the choice
           *  identity is read from the active pending choice. */
          kind: "resolution-choice";
          stackItemId: string;
          step: number;
          choiceId: string;
          cardInstanceIds: string[];
          /** CR 701.22 / 701.25 / 701.44a (issue #2996) — the SECOND ordered
           *  list an `order-top` submission carries: the looked-at cards NOT
           *  kept on top, sent to `PendingChoice.destination` (the bottom of
           *  the library for scry, the graveyard for surveil / Explore's
           *  keep-or-bin tail). `cardInstanceIds` and this list must PARTITION
           *  the choice's `candidateIds` exactly — `applyPendingChoiceSubmit`
           *  enforces it.
           *
           *  Widening this Move rather than adding a Move kind is deliberate:
           *  the submission mutation, the executor entry point and the resume
           *  path are all the ones `resolution-choice` already drives; only
           *  the payload was too narrow to express "bin this one". Optional,
           *  so every pre-existing producer (a `search-library` find, an
           *  `option-pick` mode, the brain's minimal-legal default) is
           *  unchanged and reads as "keep everything". */
          secondZoneIds?: string[];
      }
    | {
          /** Yes/no answer to a `may-pay` pending choice (CR 117.3a / 118.4),
           *  realised through the existing `submitMayPay` mutation — a separate
           *  executor entry point from `submitResolutionChoice` (ADR 0016). The
           *  choice identity is read from the active pending choice; only the
           *  boolean (and, for a sacrifice-leg pick, the chosen victim ids)
           *  travels on the Move. */
          kind: "may-pay";
          accept: boolean;
          /** CR 608.2g — the mana abilities activated BEFORE an accept is
           *  submitted, planned by `planManaPayment` for the cost's mana leg.
           *  The sandbox's `applyMayPaySubmit` pays from the pool, which CR
           *  500.5 empties at every step boundary, so without this a Bot could
           *  only ever accept against mana already floating. Absent when the pool already covers it. */
          tapPlan?: ManaTap[];
          /** CR 701.21a — chosen sacrifice victim id(s) when the accepted cost's
           *  sacrifice leg admits a real choice. Omitted otherwise. */
          sacrificeIds?: string[];
          /** CR 701.9 / 118.3 (issue #899) — chosen hand card id(s) when the
           *  accepted cost's discard leg admits a real choice. Omitted
           *  otherwise. Mirrors `sacrificeIds`; both travel to the same
           *  `submitMayPay` entry point. */
          discardIds?: string[];
          /** CR 118.3 / 118.12a — chosen graveyard card id(s) when the
           *  accepted cost carries a graveyard leg (always a real choice).
           *  Omitted otherwise. */
          graveyardIds?: string[];
      }
    | {
          /** Yes/no answer to a `land-entry-tapped` pending choice (shock lands,
           *  CR 614.12 / ADR 0051), realised through the dedicated
           *  `submitLandEntryChoice` mutation. Like `may-pay` only the boolean
           *  travels; the choice identity is read from the active pending
           *  choice. */
          kind: "land-entry";
          accept: boolean;
      }
    | {
          /** Yes/no answer to a `draw-replacement` pending choice (Zur's
           *  Weirding, CR 614 / ADR 0061), realised through the dedicated
           *  `submitDrawReplacementPay` mutation. Like `land-entry` only the
           *  boolean travels (accept = pay the life to bin the revealed card);
           *  the choice identity is read from the active pending choice. */
          kind: "draw-replacement";
          accept: boolean;
      }
    | {
          /** Answer to a `replacement-order` pending choice (CR 616.1, ADR
           *  0190), realised through the dedicated `submitReplacementOrder`
           *  mutation: the id of the offered effect to apply first. The
           *  choice identity is read from the active pending choice. */
          kind: "replacement-order";
          optionId: string;
      }
    | {
          /** Yes/no answer to a `miracle-reveal` pending choice (CR 702.94a),
           *  realised through the dedicated `submitMiracleReveal` mutation.
           *  Only the boolean travels; the choice identity is read from the
           *  active pending choice. */
          kind: "miracle-reveal";
          reveal: boolean;
      }
    | {
          /** Decline a reflexive `madness-cast` pending choice (CR 702.35a),
           *  realised through the dedicated `submitMadnessDecline` mutation. No
           *  data travels; the choice identity is read from the active pending
           *  choice. The ACCEPT ("Cast") is a normal `cast-spell` move on the
           *  exiled card, never this — the bot's minimal policy always declines. */
          kind: "madness-decline";
      }
    | {
          /** Decline a reflexive `rebound-cast` pending choice (CR 702.88c),
           *  realised through the dedicated `submitReboundDecline` mutation. No
           *  data travels; the choice identity is read from the active pending
           *  choice. The ACCEPT ("Cast") is a normal `cast-spell` move on the
           *  exiled card, never this — the bot's minimal policy always
           *  declines, mirroring `madness-decline`. Unlike Madness, declining
           *  leaves the card exiled (no zone change, CR 702.88c). */
          kind: "rebound-decline";
      }
    | {
          /** Name a card for a `name-card` pending choice (CR 202.3 / ADR 0016)
           *  — the bot's legal default when it is targeted by a name-a-card
           *  effect (Petra Sphinx), and the search's forced answer in-tree
           *  (`nameCardAnswer`, issue #6676). Realised through the dedicated
           *  `submitNameCard` mutation; the choice identity is read from the
           *  active pending choice, only the name string travels on the Move. */
          kind: "name-card";
          cardName: string;
      }
    | {
          /** Answer a `number-pick` pending choice with the nominated amount
           *  (CR 107.1b / 107.3f, issue #1701), realised through the dedicated
           *  `submitNumberChoice` mutation. Like `name-card` only the scalar
           *  travels; the choice identity is read from the active pending
           *  choice, and the server re-validates the amount against the
           *  choice's live range (for a paying nomination, the payer's
           *  spendable pool). Amount 0 IS the decline — there is no separate
           *  accept flag. */
          kind: "number-choice";
          amount: number;
          /** CR 608.2g (issue #3569) — the mana abilities activated BEFORE the
           *  nomination is submitted: "if an effect gives a player the option
           *  to pay mana, they may activate mana abilities before taking that
           *  action". Planned by `planManaPayment` for the generic cost
           *  `{ X: amount }`, so it carries exactly the shortfall between the
           *  live pool and what this answer pays, in the same shape every
           *  other mana payment in the tree uses.
           *
           *  Without it a paying nomination's ceiling is whatever is already
           *  floating, and CR 500.5 / 106.4 empty the pool at every step and
           *  phase boundary — so at the moment a cycled trigger or an upkeep
           *  trigger asks the question the pool is empty BY RULE and the only
           *  legal answer the Bot could ever give was 0.
           *
           *  ABSENT / empty means "the pool already covers it", which is every
           *  pre-existing producer and every non-paying nomination. */
          tapPlan?: ManaTap[];
      }
    | {
          /** Acknowledge a suspended `random-reveal` flip (CR 705.2, ADR 0023).
           *  Carries no choice data — the engine drew and persisted the
           *  outcome; this only means "resume". Realised through the
           *  `submitRandomRevealAck` mutation; the choice identity is read from
           *  the active pending choice. A no-decision reveal: the bot acks just
           *  as the human client auto-acks when the animation ends. */
          kind: "random-reveal-ack";
          stackItemId: string;
          choiceId: string;
      }
    | {
          kind: "play-land";
          cardInstanceId: string;
          /** CR 712.9 (ADR 0122 §2) — which FACE is put onto the
           *  battlefield: "a player playing a modal double-faced card … as a
           *  land chooses one of its faces that's a land before putting it
           *  onto the battlefield."
           *
           *  ABSENT means `"front"`, which is what a land play has always
           *  meant — an ordinary Forest carries no marker and every existing
           *  Move, blade entry and executor keeps comparing equal. Only a
           *  modal back face names itself, and the ten `land // land`
           *  pathways are why the field exists at all: for those, both values
           *  are legal on the same card. */
          face?: PlayLandFace;
      }
    | {
          /** CR 116.2 / 702.139a (ADR 0064) — the `summon-companion` special
           *  action. No card id (the source is `player.companion`, not a hand
           *  card) and no tap plan: the fixed generic {3} is solved and
           *  applied server-side in one shot by the shared auto-tap solver
           *  (`canSummonCompanion`/`summonCompanion`, gre/companion.ts /
           *  game.ts) — there's no colored-pip choice for the executor to
           *  replay. */
          kind: "summon-companion";
      }
    | {
          /** CR 116.2b / 702.37e (issue #2705) — the `turn-face-up` special
           *  action: turn a face-down permanent you control with a morph
           *  ability face up by paying its morph cost. The engine's SECOND
           *  special action, and deliberately not shaped like the first:
           *  where `summon-companion` is per-PLAYER, fixed-cost and once per
           *  game, this one is per-PERMANENT (hence `cardInstanceId`),
           *  VARIABLE-cost (the permanent's own printed morph cost, read
           *  through `faceDownOf`), repeatable, and available to EITHER
           *  player at ANY priority — CR 116.2b grants it with no timing
           *  restriction at all, which is the whole point of the mechanic.
           *
           *  No tap plan, for the same reason `summon-companion` carries
           *  none: the cost is solved and applied server-side in one shot by
           *  the shared auto-tap solver (`canTurnFaceUp` /
           *  `morphTurnUpPaymentPlan`, gre/morph.ts, and the
           *  `turnPermanentFaceUp` mutation in game.ts), so there is no
           *  coloured-pip choice for the executor to replay. */
          kind: "turn-face-up";
          cardInstanceId: string;
      }
    | {
          /** CR 116.2k / 702.170a — the `plot` special action: exile a card
           *  with plot from your hand by paying its plot cost, during your
           *  main phase with the stack empty; it becomes plotted (castable
           *  free from exile on a later turn, CR 702.170d). Per-CARD (hence
           *  `cardInstanceId`), sorcery-timed, repeatable. No tap plan, like
           *  `turn-face-up`: the cost is solved and paid server-side in one
           *  shot (`canPlot` / `plotPaymentPlan`, gre/plot.ts, and the
           *  `plotCard` mutation in game.ts). */
          kind: "plot";
          cardInstanceId: string;
      }
    | {
          /** CR 709.5e / 116 — the unlock special action: pay the mana cost
           *  of a LOCKED half of a permanent split card you control to give it
           *  that half's unlocked designation, during your main phase with
           *  the stack empty. The morph shape (per-PERMANENT, the permanent's
           *  own cost, repeatable) with the sorcery-window gate; one Move per
           *  locked half (hence `side`). No tap plan, like `turn-face-up`:
           *  the cost is solved and paid server-side in one shot
           *  (`canUnlockHalf` / `unlockPaymentPlan`, gre/unlock.ts, and the
           *  `unlockHalf` mutation in game.ts). */
          kind: "unlock-half";
          cardInstanceId: string;
          side: SplitHalfSide;
      }
    | {
          /** CR 116.2h / 702.143a — the `foretell` special action: pay {2} and
           *  exile a card with foretell from your hand face down, any time you
           *  have priority during your own turn; it becomes foretold
           *  (castable from exile for its foretell cost on a later turn).
           *  Per-CARD, repeatable, no tap plan: the {2} is solved and paid
           *  server-side in one shot (`canForetell`, gre/foretell.ts, and the
           *  `foretellCard` mutation in game.ts). */
          kind: "foretell";
          cardInstanceId: string;
      }
    | {
          /** CR 116.2f / 702.62a — the `suspend` special action: pay a card's
           *  suspend cost and exile it from your hand with N time counters,
           *  any time you could begin to cast it from hand (its own timing,
           *  CR 702.62c, the suspend check). Per-CARD, repeatable, no plan
           *  carried on the Move: the cost is solved and paid server-side in
           *  one shot (`canSuspend`,
           *  gre/suspend.ts, and the `suspendCard` mutation in game.ts). */
          kind: "suspend";
          cardInstanceId: string;
      }
    | {
          kind: "cast-spell";
          cardInstanceId: string;
          /** CR 601.3 (issue #2971) — the zone this cast comes FROM. Absent
           *  means the hand, which is every cast the enumerator emitted before
           *  the exile / graveyard loops landed.
           *
           *  Carried rather than re-derived: both search sandboxes used to
           *  GUESS the zone (hand, unless the id happened to be the library
           *  top), and a guess is exactly what breaks on the shapes this field
           *  exists for — a cross-player exile grant puts the card in the
           *  OPPONENT's exile, and a graveyard card is indistinguishable from
           *  a hand card by id alone. The real mutation derives the zone
           *  server-side (`locateCastSource`, game.ts) from the same
           *  permissions the enumerator gated on, so the executor forwards
           *  nothing extra to `announceCast` — this field is for the SANDBOXES,
           *  which have no `locateCastSource`. */
          castFromZone?: CastFromZone;
          /** CR 700.2a (ADR 0094) — the announced mode instances, printed
           *  order. One Move per announceable mode COMBINATION (issue #2265,
           *  `announceableModeCombinations`). */
          chosenModeIds?: string[];
          /** ADR 0094 — how many of `targets` each mode instance owns, in
           *  instance order; present only when more than one instance was
           *  announced. The server tallies the same spans itself during the
           *  target walk, so the executor sends nothing extra — this is for
           *  the SANDBOXES, which copy `targets` straight onto the stack item
           *  and would otherwise resolve a multi-instance spell with no spans
           *  (`modeInstances` throws). */
          modeTargetCounts?: number[];
          /** CR 118.9 — id of the ALTERNATIVE casting cost this variant pays
           *  instead of the printed mana cost, forwarded verbatim to
           *  `announceCast.alternativeCostId`. Absent = the ordinary cast.
           *
           *  Bestow (CR 702.103a, issue #2388) is why the field exists at all:
           *  a PRICE-ONLY alternative cost (Gush, Fireblast) changes nothing
           *  but what the caster pays, so a Bot that never picks one merely
           *  plays suboptimally, while a Bot that never picks Bestow cannot
           *  reach a whole class of board state (an Aura on a creature) no
           *  other move produces. The enumerator emits it today for Bestow, Morph
           *  (CR 702.37a, issue #2705) and Dash (CR 702.109a, issue #1964);
           *  every one of those is a cast MODE, and what a mode implies about
           *  the resulting stack item is stamped by the shared census both
           *  search executors read (`gre/castMode.ts`, issue #2796) — adding a
           *  further alt-cost variant needs its own enumeration and its own
           *  cost here, plus a row there if it is a mode rather than a price. */
          alternativeCostId?: string;
          /** CR 601.2b / 118.9 (issue #7525) — forwarded verbatim to
           *  `announceCast.declineManaCostReplacement`: this library-top cast
           *  rides a permission that keeps the mana cost (Mystic Forge) rather
           *  than the covering one that replaces it (Bolas's Citadel). */
          declineManaCostReplacement?: true;
          /** CR 601.3 / 601.2b — forwarded verbatim to
           *  `announceCast.viaGraveyardPermission`: this graveyard cast rides
           *  the graveyard play permission that charges a cost rather than the
           *  card's own retrace or "you may cast this card from your
           *  graveyard" (`graveyardPermissionCastChoice`). */
          viaGraveyardPermission?: true;
          /** CR 601.2b / 118.8 — which leg of a CASTER-CHOSEN additional cost
           *  ("discard a card or pay 3 life", Bitter Triumph) this variant
           *  pays, by `AdditionalCostLeg.id`. One Move per PAYABLE leg, the
           *  same shape `chosenModeId` uses for modes; absent for a card with
           *  no disjunction. `applyMove` charges the leg in the search tree and
           *  `executor.ts` names it to `announceCast`, so the Bot's valuation
           *  and the server's payment see the same cost. */
          additionalCostLegId?: string;
          /** CR 702.33 (issue #2081) — how many times EACH of this card's
           *  Kickers this variant pays, keyed by `KickerCost.id` (absent =
           *  not kicked at all). One Move per BOUNDED payment combination —
           *  see the bound rationale on `enumerateKickerVariants`
           *  (`gre/kicker.ts`). Forwarded verbatim to `announceCast
           *  .kickerPayments`; the MANA leg is already folded into `tapPlan`
           *  and the LIFE leg into `payLife` below, both at enumeration time,
           *  so the search values the payment it actually charges. */
          kickerPayments?: KickerPayments;
          /** CR 702.27a (issue #2081) — whether this variant pays the card's
           *  Buyback cost (absent/false = not paid). The extra mana is already
           *  folded into `tapPlan`. Forwarded verbatim to `announceCast
           *  .buyback`. */
          buybackPaid?: boolean;
          chosenX?: number;
          /** CR 107.3a / 601.2h (issue #4506) — the DISTINCT colours this
           *  variant announces for X, when a paid Kicker's `{X}` carries
           *  `xSpendDistinctColors` (Emblazoned Golem). Picked greedily off
           *  the board (`greedyDistinctColorMatch`) at enumeration time,
           *  forwarded verbatim to `announceCast.chosenXColors`. Absent for
           *  every card without such a leg, or when `chosenX` is 0. */
          chosenXColors?: Color[];
          targets: TargetSelection[];
          /** CR 601.2c — whether the executor owes a trailing `confirmTargets`
           *  after its batched `selectTargets`. Computed by
           *  `announcedTargetsNeedConfirm` from the RESOLVED count reaching its
           *  max, NOT from the requirement being variable-count: a variable
           *  selection filled to its max auto-finalized on the last pick and
           *  needs none, while one answered with ZERO targets needs one and has
           *  no `selectTargets` call to ride on (issue #2870). */
          confirmTargets: boolean;
          /** Lands to tap, in order, to cover the cost (pool mana is auto-used
           *  by the server at commit and needs no tap; the search debits it
           *  through `poolDraw`). */
          tapPlan: ManaTapPlan;
          /** CR 107.4f / 702.33a — total life paid for this cast: Phyrexian
           *  pips ({C/P}) chosen to be paid with life (2 per pip) plus any paid
           *  Kicker's LIFE leg (CR 119.4). The mana-paid pips are already
           *  folded into `tapPlan`. Absent / 0 when neither applies. Deducted
           *  in `applyMove`. */
          payLife?: number;
          /** CR 601.2f / 701.21 / 701.13 (issue #2135) — the cards named to pay
           *  this cast's MANDATORY additional-cost parks (a filtered sacrifice
           *  — the card's own `additionalCosts.sacrificeFilter` plus Drought's
           *  board-wide static sacrifice — and the exile additional cost, Soul
           *  Exchange). The server parks a `pendingCast` for each and never
           *  commits until they are answered, so the pick travels ON the move:
           *  `applyMove`/`applyMoveInSearch` remove exactly these cards in the
           *  search, and `executor.ts` names exactly these cards to the server.
           *  K=1 for every cast-side park (`gre/parkKinds.ts`), so this is the
           *  single deterministic plan, never a variant axis. Absent for a cast
           *  with no such park. */
          castCostPicks?: CastCostPicks;
          /** CR 702.180a/b — the creature a harmonize cast taps for its
           *  reduction, forwarded to `announceCast`'s `harmonizeCreatureId`.
           *  Absent = tap none. */
          harmonizeCreatureId?: string;
          /** CR 702.126a — the artifacts this cast taps for Improvise, each
           *  paying {1} of the generic cost (already taken off `tapPlan`).
           *  The executor taps each with `tapArtifactForImprovise` before the
           *  mana payment; the sandboxes tap them in `commitCastInSearch`.
           *  Absent = tap none. */
          improviseArtifactIds?: string[];
      }
    | {
          kind: "activate-ability";
          cardInstanceId: string;
          abilityId: string;
          /** CR 701.61a — the half of a forage cost this activation pays. */
          forageHalf?: ForageHalf;
          /** CR 700.2 / 602.2b (issue #1341) — the mode(s) of a MODAL
           *  activated ability (Umezawa's Jitte), locked in at announcement.
           *  One move variant per announceable mode combination (ADR 0094,
           *  issue #2265), each carrying its instances' own targets. */
          chosenModeIds?: string[];
          /** ADR 0094 — per-instance target spans, as on `cast-spell`. */
          modeTargetCounts?: number[];
          chosenX?: number;
          targets: TargetSelection[];
          /** CR 601.2c via CR 602.2b — as on `cast-spell` above:
           *  `announcedTargetsNeedConfirm` against the LAST target group's
           *  resolved count, never "is the requirement variable-count". */
          confirmTargets: boolean;
          /** CR 602.1 (issue #3081) — when the ability's cost declares `{T}`,
           *  NO entry here may name the ability's own source: the {T} leg
           *  spends that permanent, and the server re-checks it UNTAPPED at
           *  commit (CR 302.1). A plan that tapped it for mana therefore paid
           *  the mana leg in full and then had the whole activation dropped.
           *  See `planManaPayment`'s `barredSourceId`. */
          tapPlan: ManaTapPlan;
          /** CR 107.4f — how many of the ability's Phyrexian pips are paid
           *  with 2 life each; the mana-paid pips are already in `tapPlan`.
           *  Present whenever the cost has a Phyrexian pip (0 included — the
           *  server's default without it is most-life), absent otherwise. */
          phyrexianLifePips?: number;
          /** CR 602.1 / 118 — the cards named to pay the ability's DEFERRED
           *  cost legs (discard / exile-from-graveyard / tap-other). The
           *  server parks a `pendingActivation` for each of them and never
           *  commits until they are answered, so the pick travels ON the move:
           *  `applyMove` applies exactly these cards in the search, and
           *  `executor.ts` names exactly these cards to the server. Absent for
           *  an ability with no such leg. */
          costPicks?: ActivationCostPicks;
      }
    | {
          /** CR 605.3a / 106.4 (issue #8355) — activate a permanent's plain
           *  {T} mana ability STANDALONE, holding the mana in the pool. Offered
           *  only in the doomed-source window (`ai/doomedManaFloat.ts`): an
           *  item on the stack removes this untapped source on resolution, and
           *  the floated mana has a spender afterwards. Everywhere else the
           *  planner funds costs on demand and this Move is never emitted.
           *  Realised through `tapUntap` (`executor.ts`). */
          kind: "activate-mana-ability";
          cardInstanceId: string;
          /** The tap mutations' index into the source's mana option list —
           *  present exactly when they require one (`needIndex`). */
          manaChoiceIndex?: number;
          /** CR 605.1a (issue #3990) — present on a DECISION-COST
           *  activation (`ai/decisionCostMana.ts`): a mana ability whose cost
           *  gives up a chosen permanent or card ("Sacrifice a creature: Add
           *  {C}{C}."), which the planner never spends, or one that needs
           *  priority (CR 602.5e, "Activate only as an instant"). Names the
           *  ability the option activates; absent on the doomed-source
           *  float. */
          abilityId?: string;
          /** The victims / discards that activation's cost names, answering
           *  the park `tapUntap` opens (`beginNonStackFilterCostActivation`) —
           *  the same picks `activate-ability` carries. Absent when the server
           *  settles the whole payment itself (a fungible board). */
          costPicks?: ActivationCostPicks;
          /** CR 602.5e / 605.3b (issue #15134) — the named ability needs
           *  priority and adds its mana through its Effect Script (no tap
           *  option exists for it): realised through `activateManaAbility`,
           *  which resolves the script and asks what it asks. */
          scripted?: true;
      }
    | {
          /** Activate an ability granted to the PLAYER by an effect (CR 113.1b,
           *  issue #2903) — Channel's "Pay 1 life: Add {C}." until end of turn.
           *  A player-level grant has no source permanent, so unlike
           *  `activate-ability` this move carries no `cardInstanceId`; it names
           *  the grant instance and the template by id, and the executor hands
           *  `activatePlayerAbility` (`convex/game.ts`) the instance id.
           *
           *  The template is a REFERENCE (`sourceCardId` + `abilityId`) resolved
           *  through the card-definition lookup at activation time — both the
           *  enumerator and the search applier do that lookup, since there is no
           *  instance to read the ability off. A mana ability (Channel's) is a
           *  legal move here in a way it is not for `enumerateAbilityMoves`:
           *  those are funded on demand by `planManaPayment` off a PERMANENT,
           *  while a player grant hangs off the player and cannot be reached by
           *  the tap planner, so it must be its own standalone move. */
          kind: "activate-granted-ability";
          /** The `GrantedAbilityInstance.id` (`grant-N`), the handle the
           *  `activatePlayerAbility` mutation names. */
          grantedAbilityInstanceId: string;
          /** The ability's id on the template's source card definition. */
          abilityId: string;
          /** The card definition id whose `activatedAbilities[]` holds the
           *  template. */
          sourceCardId: string;
      }
    | {
          /** Answer an ENGINE-RAISED pending target selection (issue #2283) —
           *  a targeted trigger's targets (CR 603.3d), a retarget (CR 115.7)
           *  or a spell copy’s retarget (CR 707.10c). Unlike the target
           *  tuple that rides ON a `cast-spell` / `activate-ability` move, this
           *  is a STANDALONE submission: nobody announced anything, the engine
           *  simply owes the controller a choice, and until it is answered the
           *  game cannot advance at all.
           *
           *  Realised through the SAME mutations a human's clicks make —
           *  `selectTargets` (batched) then `confirmTargets` when the count is
           *  a range. Divide-as-you-choose amounts are deliberately NOT carried:
           *  `applyOneTargetSelection` treats `amount` as optional and the
           *  engine auto-divides ≥1-each at finalize (CR 601.2d), which is
           *  always a legal split and one less thing that can be rejected. */
          kind: "submit-target";
          /** The additional targets to pick, in order. May be EMPTY for an "up
           *  to N" selection the bot declines (min 0) — then only
           *  `confirmTargets` fires (`selectTargets` rejects an empty array). */
          targets: TargetSelection[];
          /** CR 601.2c — a variable-count selection needs an explicit
           *  `confirmTargets`; a fixed-N one auto-finalizes on the last pick
           *  and MUST NOT be confirmed (the selection is already gone). */
          confirmTargets: boolean;
      }
    | {
          kind: "declare-attackers";
          attackerIds: string[];
          /** CR 508.1g / 701.43d — the declared attackers whose OPTIONAL
           *  "you may exert this creature as it attacks" cost the bot chooses
           *  to pay. Absent (or empty) = decline, which is always a legal
           *  answer. A subset rather than a boolean because each offer is
           *  independent: with two Glorybringers the bot may exert one and not
           *  the other. */
          exertIds?: string[];
          /** CR 508.1g / 702.154 — the OPTIONAL enlist costs the bot chooses to
           *  pay: each attacker with the creature it taps. Absent = decline,
           *  always a legal answer. */
          enlists?: EnlistPair[];
          /** CR 508.1a (issue #1220) — optional per-attacker planeswalker attack
           *  target (attackerId → planeswalkerId). Absent attackers attack the
           *  defending player. Lets the bot direct an attack at a planeswalker. */
          attackTargets?: Record<string, string>;
      }
    | {
          kind: "declare-blockers";
          /** blocker → the single attacker it blocks (single-block this slice). */
          assignments: { blockerId: string; attackerId: string }[];
      }
    | {
          /** CR 733.2a — propose a shortcut: ONE repetition of a loop the
           *  detector certified from this position (`repeatLoopMoves.ts`).
           *  Realised through the `proposeShortcut` mutation, which
           *  re-certifies `steps` and derives the count itself; the other
           *  player then answers one `shortcut-response` choice (CR 733.2b).
           *  The whole loop is ONE Move, so the evaluation reads the board the
           *  repetitions leave a ply later instead of ~40 identical plies
           *  away (ADR 0102). */
          kind: "repeat-loop";
          /** The proposer's choices for one repetition — the
           *  `proposeShortcut` argument, verbatim. */
          steps: ShortcutStep[];
          /** The certified repetition count (the certificate's `total`).
           *  Informational: the server derives its own. */
          repetitions: number;
      }
    | {
          /** CR 733.2b — answer a `shortcut-response` choice: accept every
           *  proposed repetition (`deviateAt` absent), or name repetition
           *  `deviateAt` as the place this player acts differently. Realised
           *  through the `respondToShortcut` mutation. */
          kind: "shortcut-response";
          deviateAt?: number;
      };

/** CR 116.2 — the SPECIAL ACTIONS this engine models as `Move` kinds.
 *
 *  A special action is a game action that "doesn't use the stack and can't be
 *  responded to" (CR 116): nothing is put on the stack, the pass cycle resets,
 *  and priority stays with the player who took it. Those three consequences are
 *  identical for every member, which is why they are a SET rather than three
 *  copies of one `case` — the engine's first special action
 *  (`summon-companion`, ADR 0064) hardcoded them, and morph's `turn-face-up`
 *  (issue #2705) is what forced the shape out into the open.
 *
 *  What is deliberately NOT shared is legality or cost: `play-land` is once per
 *  turn at sorcery speed (CR 116.2a), `summon-companion` is once per game for a
 *  fixed {3} (CR 116.2g), and `turn-face-up` is unlimited, at any priority, for
 *  a cost that differs per permanent (CR 116.2b). Each keeps its own predicate;
 *  only the "no stack, no response, keeps priority" consequence is common.
 *
 *  The remaining CR 116.2 actions (the planar die, the two effect-granted
 *  forms) are not modelled — none has a shipped card that reaches them. */
export const SPECIAL_ACTION_MOVE_KINDS: ReadonlySet<Move["kind"]> = new Set([
    // CR 116.2a — playing a land.
    "play-land",
    // CR 116.2g / 702.139a — putting a chosen companion into hand for {3}.
    "summon-companion",
    // CR 116.2b / 702.37e — turning a face-down permanent face up.
    "turn-face-up",
    // CR 116.2k / 702.170a — exiling a card with plot from hand.
    "plot",
    // CR 116.2h / 702.143a — exiling a card with foretell from hand.
    "foretell",
    // CR 116.2f / 702.62a — exiling a card with suspend from hand.
    "suspend",
    // CR 709.5e — paying a locked half's unlock cost.
    "unlock-half",
]);

/** CR 712.9 — one `play-land` Move per FACE of `card` that is a land, in
 *  printed order.
 *
 *  THE minter, so the three enumeration sites (hand, graveyard, library top)
 *  cannot disagree about how many plays a card offers or how a face is named.
 *  The FRONT face's Move omits `face` entirely rather than spelling it out:
 *  every land in the catalogue is played as its only face, and an unmarked
 *  Move is what keeps the shipped blade entries, the executors' equality
 *  checks and the decision corpus comparing exactly as they did. */
function landPlayMoves(card: CardInstanceState): Move[] {
    return landPlayFaces(card).map((face: PlayLandFace) =>
        face === "front"
            ? { kind: "play-land", cardInstanceId: card.id }
            : { kind: "play-land", cardInstanceId: card.id, face }
    );
}

/** Upper bound on combinations emitted per combinatorial window. Keeps a
 *  20-creature board from emitting 2^20 attacker subsets. Small real/test
 *  positions stay well under this and are enumerated exhaustively. */
export const MAX_COMBINATIONS = 64;

/** The floor of {@link modeCombinationBudget}: however many mode combinations
 *  a card offers, each keeps at least this many moves beneath it. */
export const MIN_MOVES_PER_MODE_COMBINATION = 4;

/** Issue #2265 — how many moves ONE announced mode combination may emit (its
 *  X values × payment plans × target tuples). The mode level itself is never
 *  cut (`announceableModeCombinations`); the level beneath it shares the
 *  per-card `MAX_COMBINATIONS` window evenly, so a "choose two" card's sixth
 *  combination is enumerated at all rather than starved by the first one's
 *  target tuples. One combination (a non-modal card) keeps the whole window —
 *  its enumeration is unchanged. */
export function modeCombinationBudget(combinationCount: number): number {
    if (combinationCount <= 1) return MAX_COMBINATIONS;
    return Math.max(
        MIN_MOVES_PER_MODE_COMBINATION,
        Math.floor(MAX_COMBINATIONS / combinationCount)
    );
}

/** A mode combination whose moves hit {@link modeCombinationBudget} (issue
 *  #2265). Never silent: an unreported cap reads as "covered everything".
 *  `dropped` counts the moves refused at the budget — a LOWER bound, since the
 *  target-tuple generator beneath is itself capped at `MAX_COMBINATIONS`. */
export type ModeCombinationTruncation = {
    cardInstanceId: string;
    cardName: string;
    /** Present for an activated ability's mode list. */
    abilityId?: string;
    chosenModeIds: string[];
    emitted: number;
    dropped: number;
};

/** Per-combination admission for {@link modeCombinationBudget}. `offer` takes
 *  every move a combination could emit; `settle` returns the ones kept, in the
 *  order they were offered; `report` hands every combination that refused at
 *  least one move to `sink`.
 *
 *  WHICH moves a cut combination keeps is decided by `canonicalMoveKey`, never
 *  by offer order (issue #10981). Offer order follows the board's own walk —
 *  absolute `players[]` index, zone position, instance ids — which differs
 *  between a live game and that game rebuilt from its `ScenarioSpec`, so a
 *  first-come cut kept a different subset of the SAME legal moves on each
 *  board. The canonical key is the frame both builds share (seat relative to
 *  the decider, card by definition), so the lowest `budget` keys are the same
 *  moves on both. A combination within its budget keeps every move in offer
 *  order, exactly as before, and pays for no key at all. */
function modeCombinationLedger(combinationCount: number) {
    const budget = modeCombinationBudget(combinationCount);
    const counts = new Map<string, { ids: string[]; moves: Move[] }>();
    const offered: Move[] = [];
    const dropped = (row: { moves: Move[] }) =>
        Math.max(0, row.moves.length - budget);
    return {
        offer(ids: string[], move: Move): void {
            const key = ids.join("+");
            const row = counts.get(key) ?? { ids, moves: [] };
            counts.set(key, row);
            row.moves.push(move);
            offered.push(move);
        },
        settle(state: GameState, deciderId: string): Move[] {
            const cut = new Set<Move>();
            let keyOf: ((move: Move) => string) | undefined;
            counts.forEach((row) => {
                if (dropped(row) === 0) return;
                keyOf ??= canonicalMoveKeyer(state, deciderId);
                const key = keyOf;
                const ranked = row.moves
                    .map((move) => ({ move, key: key(move) }))
                    .sort((a, b) =>
                        a.key < b.key ? -1 : a.key > b.key ? 1 : 0
                    );
                for (let i = budget; i < ranked.length; i++) {
                    cut.add(ranked[i].move);
                }
            });
            return cut.size === 0
                ? offered
                : offered.filter((move) => !cut.has(move));
        },
        report(
            sink: ((t: ModeCombinationTruncation) => void) | undefined,
            base: {
                cardInstanceId: string;
                cardName: string;
                abilityId?: string;
            }
        ): void {
            if (!sink) return;
            counts.forEach((row) => {
                const refused = dropped(row);
                if (refused === 0) return;
                sink({
                    ...base,
                    chosenModeIds: row.ids,
                    emitted: budget,
                    dropped: refused,
                });
            });
        },
    };
}

// ---------------------------------------------------------------------------
// Mana payment planning
// ---------------------------------------------------------------------------

/** HOW one ACTIVATION of mana gets produced from a `PlanSource` (issue #2420,
 *  yield-aware since issue #3027).
 *
 *  The planner's unit of account is a PHYSICAL PERMANENT, never an ability:
 *  every untapped permanent is at most one `PlanSource`, and consuming it
 *  removes it from the pool of sources, so the same permanent can never be
 *  spent twice however the mana is realised. That identity is what makes the
 *  double-tap impossible by construction rather than by bookkeeping (review
 *  round 3, finding 1: a `reserved`-set fix that missed the plain-tap leg let
 *  one Mox Sapphire be tapped once plainly and once as Urza's fodder, a plan
 *  the search valued as legal and the executor rejected outright).
 *
 *  Issue #3027 kept that identity verbatim and changed only what consuming a
 *  source YIELDS: `produces` carries the whole `ManaCost` of the one
 *  activation (Black Lotus's "Add three mana of any one color" is `{U:3}`,
 *  Sol Ring's is `{C:2}`), and the surplus lands in the plan-local floating
 *  pool rather than on the source. `undefined` means the ordinary case — one
 *  mana of whichever colour the option was selected for — so every option on
 *  a board of lands and `{T}` rocks stays the shared, allocation-free
 *  singleton it was. */
type PlanOption =
    /** The permanent taps itself — its own `{T}` ability, a basic land
     *  subtype's intrinsic `{T}: Add C` (CR 305.6), or pool mana. */
    | { via: "tap"; manaChoiceIndex?: number; produces?: ManaCost }
    /** The permanent's OWN `useStack: false` ability whose whole cost is N
     *  GENERIC mana (Farrelite Priest's "{1}: Add {W}"). It taps nothing —
     *  CR 602.1 — and is funded from OTHER plain sources, so the source is
     *  still spent (one activation per plan; see `fundGenericFromPlain`).
     *  `produces` is the GROSS yield; the `generic` sub-cost is funded
     *  separately, which nets to exactly what the castability census's own
     *  netting produces (`getProducibleManaUnits`, rules.ts). */
    | {
          via: "mana-cost";
          abilityId: string;
          manaChoiceIndex?: number;
          generic: number;
          produces?: ManaCost;
      }
    /** The permanent taps ITSELF through an ability whose cost carries more
     *  than the tap — Arena of Glory's "{R}, {T}, Exert this land: Add {R}{R}"
     *  (issue #3359). Emitted as a PLAIN `ManaTap` carrying the option's
     *  `manaChoiceIndex`, because that is exactly how the server executes it:
     *  `tapSourceIntoPayment` resolves the index against the same unified
     *  option list and pays the whole cost (`applyManaAbilityManaCost` +
     *  `applyManaAbilityExertCost`). `leg` is the option's OWN normalized mana
     *  cost, funded from OTHER plain sources whose taps this planner orders
     *  first; the remaining legs are the ones the tap itself executes. Reached
     *  only for an option `manaTapOptionSpendsUnplannedResource` admits for
     *  THIS plan, so a resource is never spent for nothing. */
    | {
          via: "costed-tap";
          manaChoiceIndex?: number;
          leg: Record<string, number>;
          produces?: ManaCost;
      }
    /** ANOTHER permanent's `tapOtherFilter` mana ability (Urza, Lord High
     *  Artificer) taps THIS one as its cost. The mana belongs to the
     *  permanent that gets tapped — see `manaConverters.ts` for why that is
     *  the exact model and not merely a convenient one. Always one mana:
     *  `isSingleTapOtherManaAbility` admits no other shape, and the census
     *  bounds converter capacity at one unit per physical permanent for the
     *  same reason. */
    | {
          via: "converter";
          converterId: string;
          abilityId: string;
          /** A TAPPING converter's reserved fodder (Springleaf Drum): the
           *  row is the converter itself, and this is what its cost taps. */
          fodderId?: string;
          /** CR 605.1a — the colour's index into a choice output. */
          manaChoiceIndex?: number;
      };

/** Total mana one activation of `opt` produces. `produces` absent is the
 *  ordinary one-mana case (issue #3027). */
function optionYieldTotal(opt: PlanOption): number {
    if (opt.via === "converter" || !opt.produces) return 1;
    let total = 0;
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        total += opt.produces[c] ?? 0;
    }
    return total;
}

/** Cached `{ via: "tap" }` realisations (issue #2420). Every permanent on an
 *  ordinary board contributes one per colour it makes; the values are
 *  immutable and never escape into a `ManaTap`, so one instance per choice
 *  index is enough and the planner allocates nothing per option.
 *
 *  Issue #3027 — a MULTI-mana option (Black Lotus, Sol Ring) needs its own
 *  `produces`, so it cannot share a singleton keyed on the choice index
 *  alone; those allocate. An ordinary board has none and keeps the cache. */
const PLAIN_TAP_OPTION: PlanOption = { via: "tap" };
const PLAIN_TAP_OPTION_BY_INDEX: PlanOption[] = [];
function plainTapOption(
    manaChoiceIndex: number | undefined,
    produces?: ManaCost
): PlanOption {
    if (produces) return { via: "tap", manaChoiceIndex, produces };
    if (manaChoiceIndex === undefined) return PLAIN_TAP_OPTION;
    return (PLAIN_TAP_OPTION_BY_INDEX[manaChoiceIndex] ??= {
        via: "tap",
        manaChoiceIndex,
    });
}

/** The `ManaCost` a `PlanOption` must carry explicitly, or `undefined` for the
 *  ordinary one-mana case the shared singletons cover (issue #3027). A
 *  multi-COLOUR single-mana option (one tap, one mana, several colours to
 *  choose from) is still one unit per colour entry in `detailed`, so only a
 *  genuine 2+ total earns a `produces`. Exits at 2 — the answer is a boolean
 *  in disguise, and this runs per option per permanent on the hot path. */
function explicitYield(mana: ManaCost): ManaCost | undefined {
    let total = 0;
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        total += mana[c] ?? 0;
        if (total >= 2) return mana;
    }
    return undefined;
}

/** Cost legs a `{T}` mana activation may carry and still have its FULL yield
 *  credited (issue #3027, review finding 1). `tapSourceIntoPayment`
 *  (`convex/game.ts`) executes exactly these as part of the same tap: the tap
 *  itself, a SELF-sacrifice (`activateFixedSacrificeManaAbility` / the
 *  sacrifice branch — this is why Black Lotus commits end to end), and a FIXED
 *  counter-removal leg (`applyManaAbilityRemoveCounterCost`, issue #2712 — the
 *  depletion lands' "Remove a depletion counter from this land").
 *
 *  `removeCounter` earns its row on the SAME test the other two pass, and on
 *  both halves of it: the tap path executes the leg, AND the leg can never be
 *  unfunded, because `getActivatedManaAbility` / `getManaTapOptionsDetailed`
 *  drop an ability whose counters the source does not have — so an option that
 *  reaches this function is one whose whole cost the emitted tap really pays.
 *  Without the row a depletion land credited ONE mana and `planManaPayment`
 *  returned null for a two-mana cast it can pay on its own, which is the bot
 *  never playing the card at all. */
const TAP_YIELD_CREDITABLE_COST_LEGS: ReadonlySet<string> = new Set([
    "tap",
    "sacrifice",
    "removeCounter",
]);

/** Cost legs a `{T}` mana activation may carry and still be PLANNABLE as a
 *  COSTED option (issue #3359). A superset of
 *  {@link TAP_YIELD_CREDITABLE_COST_LEGS}, which asks a different question:
 *  that set is what the emitted tap pays ON ITS OWN, this one is what the tap
 *  pays once THIS PLANNER has done its part. Exactly two legs are added, and
 *  each is added because something now pays it:
 *
 *   - `mana` — funded by `fundManaLegFromPlain` below, whose taps are pushed
 *     BEFORE this entry so the pool already covers the activation when
 *     `tapSourceIntoPayment` charges it (`applyManaAbilityManaCost`).
 *   - `exertThis` — paid by the search's one `applyTapPlanInSearch` through
 *     `manaTapExertsSource` / `payExertActivationCost`, the same authority the
 *     mutation's `applyManaAbilityExertCost` uses.
 *
 *  DENY-BY-DEFAULT over the cost's own keys, like its sibling: a leg added to
 *  `ActivatedAbility["cost"]` later is excluded until someone reviews it here,
 *  and an excluded leg simply falls back to the one-mana plain-tap realisation
 *  — never a plan the server refuses. Plannable is NOT sufficient on its own:
 *  the option must ALSO be one `manaTapOptionSpendsUnplannedResource` admits
 *  for this plan, which is what keeps the legs from being spent for nothing. */
const COSTED_TAP_PLANNABLE_COST_LEGS: ReadonlySet<string> = new Set([
    ...TAP_YIELD_CREDITABLE_COST_LEGS,
    "mana",
    "exertThis",
]);

/** True when every leg of this `{T}` mana activation's cost is one the planner
 *  can pay — see {@link COSTED_TAP_PLANNABLE_COST_LEGS}. */
function tapActivationCostIsPlannable(ability: ActivatedAbility): boolean {
    const entries2 = Object.entries(ability.cost);
    for (let i = 0; i < entries2.length; i++) {
        const [leg, value] = entries2[i];
        if (value === undefined || value === false) continue;
        if (!COSTED_TAP_PLANNABLE_COST_LEGS.has(leg)) return false;
    }
    return true;
}

/** True when the whole cost of a `{T}` mana activation is paid by the tap the
 *  plan already emits, so the activation's ENTIRE yield is really available.
 *
 *  `isAutoPayableManaAbilityCost` (`constants.ts`) short-circuits on
 *  `if (cost.tap) return true` — deliberately, "always payable regardless of
 *  what else rides along" — so an ability whose cost is `{T}` PLUS something
 *  else reaches the plain-tap realisation below. That was harmless while a
 *  source was worth one mana and `sources.length < totalRequired` capped it;
 *  crediting the GROSS yield of such an ability is not, because nothing ever
 *  plans the other leg. Measured on this branch before this guard:
 *  Apprentice Wizard ("{U}, {T}: Add {C}{C}{C}") alone returned a plan for a
 *  {3} cost with the {U} unfunded, and Orcish Lumberjack ("{T}, Sacrifice a
 *  Forest: Add {R}{R}{R}") returned one with no Forest chosen — plans the
 *  server rejects outright, and which the search would meanwhile value as
 *  legal (`applyTapPlanInSearch` only marks sources tapped).
 *
 *  DENY-BY-DEFAULT over the cost's own keys, so a leg added to
 *  `ActivatedAbility["cost"]` later is excluded until someone reviews it here
 *  rather than silently inheriting the gross credit. Denied means the source
 *  falls back to one mana — its exact pre-issue-#3027 behaviour, never a plan
 *  the server refuses. */
function tapActivationExecutesWholeCost(
    ability: ActivatedAbility | undefined
): boolean {
    // `undefined` = an intrinsic basic-land-subtype option (CR 305.6): a bare
    // {T} with no riders at all.
    if (!ability) return true;
    const entries2 = Object.entries(ability.cost);
    for (let i = 0; i < entries2.length; i++) {
        const [leg, value] = entries2[i];
        if (value === undefined || value === false) continue;
        if (!TAP_YIELD_CREDITABLE_COST_LEGS.has(leg)) return false;
    }
    return true;
}

/** True when `candidate` is a second plain `{T}` realisation of a colour `held`
 *  already covers, and one activation of it makes more mana: Fanatic of Rhonas's
 *  Ferocious `{G}{G}{G}{G}` beside its own `{G}` (CR 605.1a — two mana abilities
 *  of one permanent, of which ONE tap activates one). Reads only `tap`
 *  realisations, so every option this is true of is one the emitted tap pays
 *  whole; a costed or `mana-cost` option keeps its own admission path. */
function isHigherYieldTap(candidate: PlanOption, held: PlanOption): boolean {
    return (
        candidate.via === "tap" &&
        held.via === "tap" &&
        optionYieldTotal(candidate) > optionYieldTotal(held)
    );
}

/** One pass of {@link planManaPayment} over a board. The first pass keeps the
 *  first option per colour and reports whether a higher-yield one was passed
 *  over; the second, run only when the first found no plan, funds that option.
 *  A last pass, run only when neither found one, admits the destructive
 *  alternatives the first two passed over. */
type PlanManaPass = {
    fundHigherYield: boolean;
    higherYieldOptionSeen: boolean;
    /** CR 605.3a / 601.2g — admit a "{T}, Sacrifice this permanent: Add …"
     *  alternative appended behind a source's plain `{T}` option
     *  (`isAppendedSacrificeManaTapOption`: Tinder Farm's {R}{W} beside its
     *  {G}). The sacrifice is immediate and irreversible, so the source is
     *  thrown away only for a cost no plan without it pays. */
    admitSacrificeAlternatives: boolean;
    sacrificeAlternativeSeen: boolean;
    /** Issue #14529 — `costedManaUpgradeCandidates`, and the ones this pass
     *  plans through their costed ability. */
    upgradeCandidates: ReadonlySet<string>;
    upgraded: CostedManaUpgrades;
};

type PlanSource = {
    /** undefined = mana already in the pool (no tap needed). */
    cardInstanceId?: string;
    /** A pool source drawn from `PlayerState.restrictedMana` (CR 106.6): the
     *  unit's index there, so the search debits the bucket it came from.
     *  Absent on a fungible `manaPool` unit and on every permanent. */
    restrictedIndex?: number;
    options: Map<Color, PlanOption>;
    /** CR 118.3 (issue #3530) — at least one of this source's realisations
     *  spends a FINITE mana source's charge. Only ever set when the caller
     *  passed a `finiteSourcePolicy`, so an ordinary plan carries no flag and
     *  no lookup was paid to decide it. */
    finite?: boolean;
    /** CR 601.2g (issue #3359) — this source's stored realisation is a COSTED
     *  option (Arena of Glory's "{R}, {T}, Exert this land: Add {R}{R}"). Only
     *  ever set under the `spend` policy, which is the only policy that builds
     *  such a realisation at all, so an ordinary plan carries no flag. */
    costed?: boolean;
    /** Issue #14529 — this source is planned through its costed mana ability
     *  instead of its free one, and is taken first so its funders are still
     *  unspent. */
    upgraded?: boolean;
};

/** What a plan does about a FINITE mana source — one whose mana ability pays by
 *  removing counters from itself, so every activation spends a charge it can
 *  never get back (CR 118.3 / 122.1, issue #3530).
 *
 *  `spare` refuses those realisations outright; `spend` takes them ahead of
 *  everything else. Both exist so `castTapPlans` can offer the Bot the payment
 *  the greedy plan did NOT make — the choice used to be settled inside this
 *  planner, before the search ever saw a second candidate, which is why "pay
 *  with the basics, not the depletion land" could not be written as a Verdict.
 *  Omitted (the default) = today's single greedy plan, byte-identical. */
export type FiniteSourcePolicy = "spare" | "spend";

/** True when `source`'s resolved option for `color` is a PLAIN tap (a {T}
 *  ability, a basic-land-subtype `{T}: Add C`, or pool mana). Used exclusively
 *  to fund a mana-cost ability's OWN sub-cost: letting Farrelite Priest fund a
 *  DIFFERENT mana-cost ability's activation (or itself) would recurse — one
 *  level of generic-for-colour conversion only (issue #2420). A `converter`
 *  realisation is excluded for the same fail-closed reason: it is a second
 *  ability activation whose ordering against the funded one this greedy
 *  planner does not model. */
function isPlainTapSource(
    source: Pick<PlanSource, "cardInstanceId" | "options">,
    color: Color
): boolean {
    if (!source.cardInstanceId) return true; // pool mana
    return source.options.get(color)?.via === "tap";
}

/** Selection tie-break rank (issue #2420): a realisation that costs nothing
 *  beyond the permanent itself (0) is always preferred over one that has to
 *  BURN ANOTHER SOURCE to fund it (1, the `mana-cost` shape). Without it the
 *  colour loop's "first index wins" tie-break spent both a Plains and a
 *  Farrelite Priest to produce the one {W} the Plains alone covers. Every
 *  option on a board with no such ability ranks 0, so ordinary boards keep
 *  byte-identical source selection. */
function planOptionRank(source: PlanSource, color: Color): number {
    // Issue #3359 — a `costed-tap` realisation burns another source to fund its
    // own mana leg exactly as `mana-cost` does, so it ranks with it: a
    // self-sufficient source covers the pip first whenever one is available.
    const via = source.options.get(color)?.via;
    return via === "mana-cost" || via === "costed-tap" ? 1 : 0;
}

/** The mana-source views ONE enumeration of ONE position has already derived
 *  (issue #10755), keyed by the permanent.
 *
 *  `planManaPaymentPass` derives every untapped permanent's view to price one
 *  cost, and `enumerateMoves` prices one cost per activated ability, per
 *  announceable X of each, per cast and per alternative cost: on a board of
 *  twenty permanents holding a dozen standing abilities that is the same
 *  twelve views derived some forty times, each a walk of both battlefields
 *  (an activation restriction, a land-mana substitution, a board-counted
 *  amount). A view reads the position and nothing else, so within one
 *  enumeration the second derivation is the first one again.
 *
 *  Valid only while `state` is not mutated, like a `ManaCensusMemo`: the
 *  scope is opened by `enumerateMoves` for the state it was handed, lives for
 *  that one synchronous call, and a plan for ANY other state object (the
 *  declined-route copy `declinedExileRouteMoves` builds) reads past it. */
type PlanSourceViewScope = {
    state: GameState;
    views: Map<CardInstanceState, ProducibleManaSourceView>;
};
let planSourceViewScope: PlanSourceViewScope | null = null;

/** `getProducibleManaSourceView` for one source of a payment plan, read
 *  through the enumeration's scope when `state` is the one it was opened
 *  for. A view is never mutated by the planner, so sharing one is safe. */
function planSourceView(
    state: GameState,
    perm: CardInstanceState,
    controllerId: string,
    boardBattlefields: ReturnType<typeof manaGateBattlefields>
): ProducibleManaSourceView {
    const scope = planSourceViewScope;
    const views =
        scope !== null && scope.state === state ? scope.views : undefined;
    const derived = views?.get(perm);
    if (derived !== undefined) return derived;
    const view = getProducibleManaSourceView(
        perm,
        controllerId,
        boardBattlefields,
        state
    );
    views?.set(perm, view);
    return view;
}

/** Greedy tap plan covering a normalized mana cost (CR 601.2f). Returns the
 *  ordered land taps to perform, or `null` when the cost cannot be paid.
 *  Mirrors `canPotentiallyPayCost` (rules.ts) — same one-source-one-mana
 *  model — but emits the concrete sources; the mirror is now closer than it
 *  used to be (issue #1751 finding 4, closed fully by issue #1754):
 *  `getProducibleManaOptions` below is called with a real, BOTH-PLAYERS
 *  `battlefields` view built from `state` via the shared `manaGateBattlefields`
 *  helper (`constants.ts`, issue #1754 finding 6) — the SAME helper
 *  `coloredCostLeftover`/rules.ts calls from `opts.state` — so ANY
 *  board-dependent mana source's `canActivate` — self-referential
 *  (Mox Opal's Metalcraft, Fanatic of Rhonas's Ferocious) or
 *  opponent-scanning (Fellwar Stone, whose `getManaChoices` walks every
 *  OTHER player's battlefield) — is evaluated against a real board here
 *  exactly like it is by the human castability gate. Before issue #1751 this
 *  planner passed no board at all; before issue #1754 it passed a SELF-ONLY
 *  view (own controllerId + own battlefield alone), which covered the
 *  self-referential case but still starved Fellwar Stone of any opponent
 *  permanents to see. Pool mana is modelled as zero-tap sources and is
 *  consumed by the server at commit, so it never appears in the returned taps. */
function planManaPaymentPass(
    pass: PlanManaPass,
    state: GameState,
    player: PlayerState,
    cost: Record<string, number>,
    /** CR 609.4b (issue #2890) — the CAST this plan pays for, when there is
     *  one. Routed through the shared `getCastManaSubstitutions` so a
     *  cast-scoped "spend mana as though it were mana of any color/type"
     *  permission (Robber of the Rich's stolen card, North Star's one-shot
     *  grant) widens what each source can pay, under exactly the same scoping
     *  the real payment applies — including North Star's "that spell's MANA
     *  cost" limit, which `cost` (kicker folded, or an alternative cost) is
     *  compared against. Omitted for an activated ability's cost and for
     *  morph, which the permission never reaches. */
    cast?: {
        cardInstanceId: string;
        cardDef: CardDefinition | null | undefined;
        chosenX?: number;
        /** CR 702.103b (issue #3359) — this cast is a BESTOW cast, so the spell
         *  is an Aura and not a creature spell. It is the one fact about the
         *  cast that `cardDef` cannot answer, and the plan context below needs
         *  it: `manaRiderStackStamps` drops `dynamicHasteFromMana` for a
         *  bestowed cast, so a planner without this flag would pay an exert and
         *  a mana leg for a rider the stack item then discards — the same gate
         *  `autoTapForPayment` (`convex/game.ts`) applies on the human path. */
        bestowed?: boolean;
    },
    /** CR 602.1 / 609.4b (issue #2944) — the permanent whose ACTIVATED ability
     *  this plan pays for, when there is one. Mutually exclusive with `cast` by
     *  construction: a cost is either a spell's or an ability's. Routed through
     *  the shared `getAbilityManaSubstitutions` so an activation-scoped
     *  substitution static (Agatha's Soul Cauldron) widens what each source can
     *  pay here under EXACTLY the scoping `activateAbilityOnState` applies at
     *  commit. Omitting it is the morph / special-action case and yields the
     *  unscoped set, as before. */
    abilitySource?: CardInstanceState,
    /** CR 602.1 / 601.2f (issue #3081) — the permanent BARRED from funding this
     *  plan, because paying the cost this plan covers already taps it. An
     *  activated ability whose cost declares `{T}` taps its own source as part
     *  of that cost, so the source is not available to also produce mana for
     *  the cost's MANA leg: the two legs are paid from the same physical
     *  permanent and only one of them can have it.
     *
     *  Before this, the ability enumerator built its source list from every
     *  untapped permanent the player controlled — the source included — so a
     *  land with both a `{T}: Add <color>` mana ability and a
     *  `<mana>, {T}: <effect>` ability funded its own activation. Two failures
     *  followed, and the second is the visible one.
     *
     *  Affordability over-counts: the plan needs one fewer OTHER source than
     *  the cost, so the Move is enumerated on a board that cannot complete it.
     *
     *  And the activation is then SILENTLY DROPPED. The Bot announces with an
     *  empty pool, so the server takes its DEFERRED branch (`pendingActivation`,
     *  game.ts): the {T} leg is NOT paid at announce — the source deliberately
     *  stays untapped, to be re-checked untapped at commit (CR 302.1). The
     *  executor then walks the tap plan, whose entry for the source taps it
     *  FOR MANA; the pool is paid in full, and `tryAutoCommitPendingActivation`
     *  reaches `pa.tapSource` with `card.isTapped` already true, reads that as
     *  a benign double-commit race and discards the whole pending activation
     *  without an error (game.ts, "Benign double-commit race"). The lands stay
     *  tapped, the mana stays spent, nothing reaches the stack — the Bot
     *  tapping four permanents a turn, every turn. A fifth land does not help:
     *  the plan is minimum-cardinality and still selects the source itself.
     *
     *  Barred at the SOURCE-LIST level, so the exclusion reaches the `capacity`
     *  early reject and the greedy selection by construction rather than by two
     *  agreeing filters. The permanent stays available to fund a DIFFERENT
     *  ability or a spell, exactly as before; only THIS plan cannot have it.
     *  Cast, bestow, morph and dash pass nothing and are unchanged. */
    barredSourceId?: string,
    /** CR 118.3 (issue #3530) — how this plan treats FINITE mana sources. See
     *  `FiniteSourcePolicy`. Undefined on every pre-existing call site, and
     *  then nothing below it runs: the plan is the same greedy plan it was. */
    finiteSourcePolicy?: FiniteSourcePolicy,
    /** CR 601.2g / 106.6 (issue #3359) — how this plan treats a COSTED mana
     *  option: one whose ability charges mana of its own and/or exerts its
     *  source, admitted only when the plan is reaching for what those legs buy.
     *
     *  `spare` (the default, and every pre-existing call site) never builds such
     *  a realisation at all, so the plan is byte-identical to the one this
     *  planner has always returned — the free option keeps the colour and the
     *  costed one stays out of reach. `spend` builds it, prefers it ahead of
     *  every other source so the funders are still unspent when its own leg
     *  needs them, and lets `castTapPlans` offer the result as a SECOND
     *  candidate.
     *
     *  Two candidates rather than one settled answer, for the reason issue
     *  #3530 established for finite sources: the greedy plan is one payment,
     *  and a payment the planner settles alone can never be an Eval Pair, so
     *  "take the haste" would be unrepresentable as a Verdict. It also has to be
     *  a second plan rather than a replacement, measured: replacing the free
     *  option in place STRANDED payable casts (Arena plus one Mountain stopped
     *  paying for any two-drop at all, because the plan could no longer fall
     *  back to the free {R}). */
    costedOptionPolicy?: "spare" | "spend"
): ManaTapPlan | null {
    const totalRequired =
        (cost.X ?? 0) +
        MANA_COLORS.reduce((s, c) => s + (cost[c] ?? 0), 0) +
        normalizedHybridPips(cost).length;
    if (totalRequired === 0) return [];

    // Issue #1754 — both-players view, built once per call and shared across
    // every source below via the same `manaGateBattlefields` helper (issue
    // #1754 finding 6, `constants.ts`) the gate's `coloredCostLeftover`
    // (rules.ts) builds from `opts.state`, so THIS payment-planning path
    // (fixed-cost sources, actually tapping for a cost already settled on) is
    // board-aware for every board-dependent mana ability, not only the
    // self-referential ones a self-only view already covered. Issue #1757
    // closed the one remaining gap this used to flag: the {X} CEILING
    // `enumerateCastMoves` computes before ever reaching this function now
    // passes its own `state` into `maxAffordableX` too (below), so a
    // board-dependent source (Fellwar Stone) that funds a larger X is visible
    // to the ceiling exactly like it is to this planner.
    const boardBattlefields = manaGateBattlefields(state);
    /** Issue #3530 — the `spend` half of the policy, read once. */
    const preferFinite = finiteSourcePolicy === "spend";
    /** Issue #3359 — the `spend` half of the costed-option policy, read once.
     *  False on every pre-existing call site, and then every costed branch
     *  below is dead and this planner is the one it has always been. */
    const preferCosted = costedOptionPolicy === "spend";

    /** CR 106.6 / 601.2g (issue #3359) — what this mana is about to be spent
     *  on, in the SAME shape `autoTapForPayment` (`convex/game.ts`) builds for
     *  the HUMAN auto-tap solver. Both automatic planners then ask ONE
     *  authority (`manaTapOptionSpendsUnplannedResource`) whether a costed mana
     *  option may be taken, so the Bot and the human-facing solver can no
     *  longer disagree about which options an automatic planner is allowed to
     *  spend a resource on.
     *
     *  Built LAZILY and at most once per call: only the costed-option branch
     *  below asks for it, and no option on an ordinary board — every land,
     *  every `{T}` rock — ever reaches that branch. With no `cast` there is no
     *  context at all, which is the byte-identical pre-issue answer for an
     *  activation, a morph and every other payment. */
    let planContextMemo: { value: ManaTapPlanContext | undefined } | undefined;
    const planContext = (): ManaTapPlanContext | undefined => {
        if (!planContextMemo) {
            planContextMemo = {
                value: cast
                    ? {
                          payingForCreatureSpell:
                              !cast.bestowed &&
                              (cast.cardDef?.types.includes("Creature") ??
                                  false),
                          spellAlreadyHasHaste:
                              cast.cardDef?.staticAbilities?.includes(
                                  "haste"
                              ) ?? false,
                          // CR 609.4b — the ABILITY payment's own substitution
                          // set, never this cast's: a cast-scoped permission
                          // (North Star, Robber of the Rich) never reaches a
                          // mana ability's activation cost, so validating the
                          // option's leg with it would admit a plan
                          // `applyManaAbilityManaCost` then refuses.
                          abilityManaSubstitutions: getAbilityManaSubstitutions(
                              state,
                              player.id,
                              undefined
                          ),
                      }
                    : undefined,
            };
        }
        return planContextMemo.value;
    };

    const sources: PlanSource[] = [];
    /** Upper bound on the mana this board can produce — one activation per
     *  physical permanent, taking that permanent's largest single yield
     *  (issue #3027). Only ever used to reject early, so an over-estimate is
     *  safe and an under-estimate would drop payable plans. */
    let capacity = 0;
    const cList = MANA_COLORS;
    for (let j = 0; j < cList.length; j++) {
        const c = cList[j];
        const n = player.manaPool[c] ?? 0;
        for (let i = 0; i < n; i++) {
            sources.push({ options: new Map([[c, { via: "tap" }]]) });
            capacity++;
        }
    }
    // CR 106.6 (issue #3235) — a tagged-but-UNRESTRICTED floating unit (a rider,
    // or firebending's end-of-combat lifetime) may pay for anything, so it is a
    // zero-tap source exactly like fungible pool mana above. `getLegalActions`
    // already folds eligible restricted mana into its own affordability census
    // (`rules.ts`), and this planner disagreeing with it in the direction that
    // makes the bot weaker is the gap
    // `docs/findings/3354-bot-mana-readers-miss-restricted-pool.md` records:
    // the move is simply never enumerated, so nothing reds and the seat passes
    // holding mana. Firebending is the first source that produces such a unit
    // WITHOUT a deliberate tap — a trigger the bot cannot decline — which is
    // the condition that finding named as the day the gap opens.
    // Genuinely restricted units are still excluded: their eligibility depends
    // on the cost being paid, and folding them in unconditionally would have
    // the bot enumerate casts the server then refuses.
    // Walked by index rather than through `unrestrictedFloatingMana`, whose
    // filtered copy loses the index the search debits by (issue #12100); the
    // membership test is the same one authority, `isUnrestrictedRiderUnit`.
    const unitList = player.restrictedMana ?? [];
    for (let j = 0; j < unitList.length; j++) {
        const unit = unitList[j];
        if (!isUnrestrictedRiderUnit(unit) || unit.amount <= 0) continue;
        if (!(MANA_COLORS as readonly string[]).includes(unit.color)) continue;
        const color = unit.color as Color;
        for (let i = 0; i < unit.amount; i++) {
            sources.push({
                options: new Map([[color, { via: "tap" }]]),
                restrictedIndex: j,
            });
            capacity++;
        }
    }
    // CR 106.6 — floating RESTRICTED mana the spell being cast may legally
    // spend (Workshop mana banked for an artifact spell) is a zero-tap source,
    // the planner-side twin of the `restrictedMana` loop in
    // `buildManaSourceUnits` (rules.ts), so the gate and this plan agree on
    // when a cast is payable. Only a cast names a spell; an activation or morph
    // plan takes none.
    if (cast?.cardDef) {
        const unitList2 = player.restrictedMana ?? [];
        for (let j = 0; j < unitList2.length; j++) {
            const unit = unitList2[j];
            if (!(MANA_COLORS as readonly string[]).includes(unit.color))
                continue;
            // Already a source via `unrestrictedFloatingMana` above.
            if (isUnrestrictedRiderUnit(unit)) continue;
            if (
                !restrictedUnitAllowsSpell(
                    unit,
                    cast.cardDef.types,
                    cast.cardInstanceId,
                    cast.cardDef.supertypes ?? [],
                    spellRestrictionSubject(cast.cardDef)
                )
            )
                continue;
            const color = unit.color as Color;
            for (let i = 0; i < unit.amount; i++) {
                sources.push({
                    options: new Map([[color, { via: "tap" }]]),
                    restrictedIndex: j,
                });
                capacity++;
            }
        }
    }
    // Issue #2420 — ONE cheap pass classifying every permanent (tapped ones
    // included: a `tapOtherFilter` ability carries no {T}, so a tapped Urza
    // is still a converter). `mayHaveNonTapManaAbility` reads the PRINTED
    // definition, and on an ordinary board — lands and `{T}` rocks — it is
    // false throughout, which then skips BOTH the converter scan and the
    // per-permanent post-layer ability walk below (review round 3, finding 3:
    // this planner is on `enumerateCastMoves`'s hot path, i.e. every ISMCTS
    // rollout, and must not make an ordinary board pay for a feature no card
    // on it has).
    const nonTapFlags: boolean[] = [];
    let anyNonTapManaAbility = false;
    const permList = player.battlefield;
    for (let j = 0; j < permList.length; j++) {
        const perm = permList[j];
        const flag = mayHaveNonTapManaAbility(perm);
        nonTapFlags.push(flag);
        if (flag) anyNonTapManaAbility = true;
    }
    // Which permanents ANOTHER permanent's `tapOtherFilter` mana ability
    // (Urza, Lord High Artificer) can tap for mana, and into which colours.
    // The SAME authority the castability census reads (`coloredCostLeftover`,
    // rules.ts), so a board this planner can pay and a board the census
    // offers "cast" on are decided by one model.
    const converterLegs = anyNonTapManaAbility
        ? collectManaConverterLegs(state, player)
        : NO_MANA_CONVERTER_LEGS;
    for (
        let permIndex = 0;
        permIndex < player.battlefield.length;
        permIndex++
    ) {
        const perm = player.battlefield[permIndex];
        if (perm.isTapped) continue;
        // Issue #3081 — the ability's own `{T}` already spends this permanent.
        // Skipped BEFORE `capacity` is credited and before the converter
        // widening below, so neither the early reject nor the greedy selection
        // can see it: a converter leg naming this permanent as its fodder is
        // just as unpayable, since the fodder tap is the tap the cost took.
        if (perm.id === barredSourceId) continue;
        // Issue #1754 — full both-players board view: covers Mox Opal /
        // Fanatic of Rhonas (self-referential) AND Fellwar Stone
        // (opponent-scanning), matching the gate's board visibility exactly.
        // ONE scan per permanent: `view` carries the colour→index map, the
        // raw option list it was derived from AND the index convention, so
        // recovering which ABILITY backs a colour costs no second scan
        // (review round 3, finding 3 — the second scan measured 55-65% on the
        // hot `enumerateCastMoves` path).
        const view = planSourceView(state, perm, player.id, boardBattlefields);
        // CR 302.1 / 302.6 (issue #2420) — summoning sickness restricts only
        // a {T}/{Q}-in-cost ability, never a source's activation in general.
        const sick = isTapLockedBySummoningSickness(perm);
        // From the prefilter pass above: false for every permanent on an
        // ordinary board, and then the post-layer ability walk below is
        // skipped entirely and summoning sickness gates the whole permanent
        // exactly as it did before this issue.
        const mayBeNonTap = nonTapFlags[permIndex];
        // Issue #3530 — only when a policy asked the question, and behind the
        // same cheap printed-definition prefilter the search's own counter
        // model uses: an ordinary board answers false per permanent and every
        // finite branch below is dead.
        const mayBeFinite =
            finiteSourcePolicy !== undefined && mayRemoveCountersForMana(perm);
        let sourceIsFinite = false;
        /** Issue #3359 — set when a COSTED realisation is what this source
         *  ended up storing, so the selection below can take it first. */
        let sourceIsCosted = false;
        const upgradeCandidate = pass.upgradeCandidates.has(perm.id);
        const upgradedKey = pass.upgraded.get(perm.id);
        const upgraded = upgradedKey !== undefined;
        const options = new Map<Color, PlanOption>();
        /** The largest yield of any ONE realisation stored on this permanent —
         *  its whole contribution to `capacity`, since only one activation per
         *  permanent is ever executed (issue #3027). */
        let permCapacity = 0;
        if (mayBeNonTap || !sick) {
            const abilities = mayBeNonTap
                ? getEffectiveActivatedAbilities(perm)
                : undefined;
            /** Lazily resolved post-layer ability list for the yield check
             *  below, on a board the prefilter spared the walk (issue #3027).
             *  Allocated only when this permanent has a 2+-mana option. */
            let permAbilities:
                | ReturnType<typeof getEffectiveActivatedAbilities>
                | undefined;
            for (let index = 0; index < view.detailed.length; index++) {
                const opt = view.detailed[index];
                const src = opt.source;
                // CR 106.6 — an option whose own ability restricts what its
                // mana may pay for is planned only for a cast that restriction
                // permits; otherwise the tap would deposit into
                // `restrictedMana` and strand (the cost stays unpaid). Same
                // per-option predicate as the gate's census
                // (`manaAvailability.ts`).
                const optionRestriction = getManaTapOptionRestriction(
                    perm,
                    src
                );
                if (
                    optionRestriction !== null &&
                    !(cast?.cardDef
                        ? restrictionAllowsSpell(
                              optionRestriction,
                              cast.cardDef.types,
                              cast.cardDef.supertypes ?? [],
                              spellRestrictionSubject(cast.cardDef),
                              restrictionChosenCreatureType(
                                  optionRestriction,
                                  perm
                              )
                          )
                        : // CR 106.6 — an activation plan's mana may pay an
                          // "artifact-ability" restriction (Soldevi Machinist)
                          // for an artifact source's ability.
                          abilitySource !== undefined &&
                          restrictionAllowsAbility(
                              optionRestriction,
                              abilitySource.types,
                              sourceRestrictionSubject(abilitySource),
                              restrictionChosenCreatureType(
                                  optionRestriction,
                                  perm
                              )
                          ))
                )
                    continue;
                // `undefined` = an intrinsic basic-land-subtype option
                // (CR 305.6), which is always a plain {T} — as is every
                // option at all when the prefilter said so.
                const ability =
                    abilities && src.kind === "activated"
                        ? abilities.find(
                              ({ ability: a }) => a.id === src.abilityId
                          )?.ability
                        : undefined;
                // CR 602.1 — a `tapOtherFilter` leg taps a DIFFERENT
                // permanent, so its mana is never THIS permanent's own unit;
                // it is attributed to whichever permanent it taps, below.
                if (ability?.cost.tapOtherFilter) continue;
                // A basic-subtype option and a `cost.tap` ability both drop
                // out while sick-locked; a pure `cost.mana` ability
                // (Farrelite Priest) stays — it taps nothing of its own, so
                // summoning sickness never applied to it (CR 302.6).
                if (sick && (!ability || ability.cost.tap)) continue;
                // CR 118.3 (issue #3530) — is THIS realisation a finite
                // source's charge? Resolved off the ability's own fixed
                // `cost.removeCounter` leg, never a card name or a counter
                // type. `spare` drops the option, so a plan built under it
                // simply cannot reach the charge; `spend` marks the source so
                // the selection below takes it first.
                if (mayBeFinite && src.kind === "activated") {
                    const resolvedFinite = (
                        abilities ??
                        (permAbilities ??= getEffectiveActivatedAbilities(perm))
                    ).find(({ ability: a }) => a.id === src.abilityId)?.ability;
                    if (
                        resolvedFinite &&
                        finiteManaCounterLeg(resolvedFinite) !== null
                    ) {
                        if (finiteSourcePolicy === "spare") continue;
                        sourceIsFinite = true;
                    }
                }
                // CR 605.3a — a destructive alternative behind a plain option
                // waits for the last pass (`admitSacrificeAlternatives`).
                if (isAppendedSacrificeManaTapOption(view.detailed, index)) {
                    pass.sacrificeAlternativeSeen = true;
                    if (!pass.admitSacrificeAlternatives) continue;
                }
                const manaChoiceIndex = manaTapOptionChoiceIndex(view, index);
                // Issue #3027 — the QUANTITY this one activation makes, which
                // the planner used to discard (it read `opt.mana[c] > 0` and
                // kept the boolean) while the castability census it mirrors
                // has counted one unit per individual mana since issue #132.
                let realisation: PlanOption;
                // Issue #14529 — a candidate is planned through ONE side: its
                // costed ability when this pass upgrades it, the free one
                // otherwise. An unfunded costed option is a plan the server
                // refuses.
                const manaOnly =
                    upgradeCandidate &&
                    src.kind === "activated" &&
                    isTapAndGenericManaOnly(perm, src.abilityId);
                if (upgraded) {
                    if (
                        !manaOnly ||
                        src.kind !== "activated" ||
                        costedManaOptionKey(src) !== upgradedKey
                    )
                        continue;
                    const mana = (
                        abilities ??
                        (permAbilities ??= getEffectiveActivatedAbilities(perm))
                    ).find(({ ability: a }) => a.id === src.abilityId)?.ability
                        .cost.mana;
                    if (!mana) continue;
                    const produces = explicitYield(opt.mana);
                    realisation = {
                        via: "costed-tap",
                        manaChoiceIndex,
                        leg: normalizeManaCost(mana),
                        ...(produces ? { produces } : {}),
                    };
                } else if (manaOnly && !preferCosted) {
                    continue;
                } else if (!ability || ability.cost.tap) {
                    // A gross yield is credited only when the tap pays the
                    // WHOLE cost — see `tapActivationExecutesWholeCost`.
                    //
                    // `ability` being undefined here does NOT mean "no ability
                    // to check": the prefilter above skips the post-layer
                    // walk entirely on an ordinary board, so `abilities` is
                    // undefined and every option looks intrinsic. Only
                    // `src.kind === "basic"` really is (CR 305.6); an
                    // `"activated"` option must be resolved before its yield
                    // can be trusted. The lookup happens ONLY when the option
                    // makes 2+ mana — false for every land and {T} rock — so
                    // the hot path still pays nothing for it, and a resolution
                    // that finds nothing falls back to one mana.
                    const produces = explicitYield(opt.mana);
                    let creditable: ManaCost | undefined;
                    /** Issue #3359 — the option's OWN normalized mana leg, set
                     *  only for a COSTED option this plan is allowed to take.
                     *  `{}` is a real value (an exert-only cost has no mana
                     *  leg); `undefined` means "not a costed realisation". */
                    let costedLeg: Record<string, number> | undefined;
                    if (produces) {
                        const resolved =
                            src.kind === "basic"
                                ? undefined
                                : (
                                      abilities ??
                                      (permAbilities ??=
                                          getEffectiveActivatedAbilities(perm))
                                  ).find(
                                      ({ ability: a }) => a.id === src.abilityId
                                  )?.ability;
                        const whole =
                            src.kind === "basic"
                                ? true
                                : !!resolved &&
                                  tapActivationExecutesWholeCost(resolved);
                        if (whole) creditable = produces;
                        // CR 601.2g / 106.6 (issue #3359) — the option whose
                        // cost the tap does NOT execute on its own: Arena of
                        // Glory's "{R}, {T}, Exert this land: Add {R}{R}". It
                        // used to fall straight through to the one-mana
                        // fallback, so the Bot could not reach the second half
                        // of the card at all. It is reachable now under TWO
                        // conditions, and both are needed:
                        //
                        //   * every leg is one this planner pays
                        //     (`tapActivationCostIsPlannable`) — deny-by-
                        //     default, so an unfunded leg still falls back to
                        //     one mana rather than becoming a plan the server
                        //     rejects (the issue #3027 review finding);
                        //   * the SHARED admission authority says this plan may
                        //     spend those legs — i.e. the plan is reaching for
                        //     what they buy. Same call, same context shape the
                        //     human auto-tap solver makes, so a resource is
                        //     never spent for nothing and the two planners
                        //     cannot drift.
                        else if (
                            preferCosted &&
                            resolved &&
                            tapActivationCostIsPlannable(resolved) &&
                            !manaTapOptionSpendsUnplannedResource(
                                perm,
                                src,
                                planContext()
                            )
                        ) {
                            costedLeg = resolved.cost.mana
                                ? normalizeManaCost(resolved.cost.mana)
                                : {};
                        }
                    }
                    realisation =
                        costedLeg === undefined
                            ? plainTapOption(manaChoiceIndex, creditable)
                            : {
                                  via: "costed-tap",
                                  manaChoiceIndex,
                                  leg: costedLeg,
                                  // GROSS yield: the leg is funded separately
                                  // below, which nets to exactly what the
                                  // payment really produces.
                                  ...(produces ? { produces } : {}),
                              };
                } else {
                    const generic = pureGenericManaSubCost(
                        ability.cost.mana ?? {}
                    );
                    // `isAutoPayableManaAbilityCost` (constants.ts) admits
                    // only tap | tapOtherFilter | pure-generic mana, and the
                    // first two are handled above — so a non-tap ability with
                    // a non-pure-generic `cost.mana` cannot reach here. Fail
                    // closed rather than mis-tap if one ever does.
                    if (generic === null) continue;
                    // A non-tap ability admitted here has ONLY its pure-generic
                    // `cost.mana` leg (`isAutoPayableManaAbilityCost` rejects
                    // every `NEVER_AUTO_PAYABLE_COST_LEGS` member on this
                    // path), and `fundGenericFromPlain` plans exactly that leg
                    // — so the gross yield IS creditable here.
                    const produces = explicitYield(opt.mana);
                    realisation = {
                        via: "mana-cost",
                        abilityId: ability.id,
                        manaChoiceIndex,
                        generic,
                        ...(produces ? { produces } : {}),
                    };
                }
                let stored = false;
                const cList2 = MANA_COLORS;
                for (let j = 0; j < cList2.length; j++) {
                    const c = cList2[j];
                    if ((opt.mana[c] ?? 0) <= 0) continue;
                    const held = options.get(c);
                    // A higher-yield `{T}` option of a colour already held waits
                    // for the second pass, whose `capacity` then counts it: a
                    // plan the smaller option covers keeps the smaller option.
                    const higherYield =
                        held !== undefined &&
                        isHigherYieldTap(realisation, held);
                    if (higherYield) pass.higherYieldOptionSeen = true;
                    // FIRST option wins — except that an admitted COSTED option
                    // replaces the free one it shares a colour with (issue
                    // #3359). Without the exception Arena of Glory's "{T}: Add
                    // {R}" always won the colour and the {R}{R} option was
                    // unreachable however the plan was built. The replacement is
                    // safe precisely because admission already asked whether
                    // this plan is reaching for what the costed legs buy —
                    // `solveSmartAutoTap` prefers it over the free option on the
                    // human path for the same reason. Never both: ONE physical
                    // permanent, ONE activation.
                    if (
                        held &&
                        !(
                            realisation.via === "costed-tap" &&
                            held.via !== "costed-tap"
                        ) &&
                        !(higherYield && pass.fundHigherYield)
                    ) {
                        continue;
                    }
                    options.set(c, realisation);
                    stored = true;
                }
                if (stored) {
                    if (realisation.via === "costed-tap") sourceIsCosted = true;
                    const y = optionYieldTotal(realisation);
                    if (y > permCapacity) permCapacity = y;
                }
            }
        }
        // The converter widening (see `manaConverters.ts`): only for a colour
        // this permanent cannot already produce by itself — its own tap is
        // strictly cheaper than an extra activation for the same mana.
        const legList = converterLegs.get(perm.id) ?? [];
        for (let j = 0; j < legList.length; j++) {
            const leg = legList[j];
            // Issue #3081's rule for the fodder a tapping converter reserves:
            // the cost being funded already taps it.
            if (leg.fodderId !== undefined && leg.fodderId === barredSourceId)
                continue;
            const cList3 = leg.colors;
            for (let k = 0; k < cList3.length; k++) {
                const c = cList3[k];
                if (options.has(c)) continue;
                const choiceIndex = leg.choiceIndexByColor?.[c];
                options.set(c, {
                    via: "converter",
                    converterId: leg.converterId,
                    abilityId: leg.abilityId,
                    ...(leg.fodderId !== undefined
                        ? { fodderId: leg.fodderId }
                        : {}),
                    ...(choiceIndex !== undefined
                        ? { manaChoiceIndex: choiceIndex }
                        : {}),
                });
                // A converter leg is always exactly one mana
                // (`isSingleTapOtherManaAbility`).
                if (permCapacity < 1) permCapacity = 1;
            }
        }
        if (options.size === 0) continue;
        sources.push({
            cardInstanceId: perm.id,
            options,
            ...(sourceIsFinite ? { finite: true } : {}),
            ...(sourceIsCosted ? { costed: true } : {}),
            ...(upgraded ? { upgraded: true } : {}),
        });
        // Issue #3027 — the cheap early reject must count what the board can
        // actually MAKE, not how many permanents it has: `sources.length` is
        // the yield-blind count that rejected a Black Lotus paying {U}{U}
        // before a single pip was considered. One activation per permanent,
        // so a source contributes the largest yield of any ONE realisation.
        // `permCapacity` is accumulated as the options are built (above), so
        // an ordinary board pays no second pass over the map for it.
        capacity += permCapacity;
    }
    if (capacity < totalRequired) return null;

    // CR 609.4b (issue #2890) — a live mana substitution widens what a source
    // may PAY, not what it produces: a source that taps for `from` can now
    // satisfy a `to` pip, realised by the very same tap. Applied to the working
    // copy only, ONE hop (two substitution rules never chain), and only where
    // the source cannot already make the colour — its own production is always
    // the cheaper realisation. This keeps the Bot's payment planner in step
    // with the castability gate it shares a board model with; without it the
    // gate would offer a cast this planner could not fund and the move would be
    // silently dropped, so the Bot could never use the permission at all.
    const substitutions = cast
        ? getCastManaSubstitutions(
              state,
              player,
              cast.cardInstanceId,
              cast.cardDef,
              cost,
              cast.chosenX
          )
        : getAbilityManaSubstitutions(state, player.id, abilitySource);
    const remaining = sources.map((s) => {
        const options = new Map(s.options);
        for (let i = 0; i < substitutions.length; i++) {
            const sub = substitutions[i];
            const via = s.options.get(sub.from as Color);
            if (via && !options.has(sub.to as Color)) {
                options.set(sub.to as Color, via);
            }
        }
        // Issue #3530 — the finite flag travels with the working copy, or the
        // `spend` policy's selection key below would read undefined on every
        // source and prefer nothing.
        return {
            cardInstanceId: s.cardInstanceId,
            ...(s.restrictedIndex !== undefined
                ? { restrictedIndex: s.restrictedIndex }
                : {}),
            options,
            /** CR 609.4b (PR #3748 review, finding 1) — the UN-widened map: the
             *  colours this source really produces, before the substitution
             *  widening above. A substitution widens what a source may pay
             *  toward THIS CAST's cost; it says nothing about what it may pay
             *  toward a mana ABILITY's own activation cost, which the server
             *  settles with `getAbilityManaSubstitutions` instead. Funding a
             *  costed option's leg off a widened colour therefore emits a plan
             *  `applyManaAbilityManaCost` throws on — see
             *  `fundManaLegFromPlain`. */
            native: s.options,
            ...(s.finite ? { finite: true } : {}),
            // Issue #3359 — the costed flag travels with the working copy for
            // the same reason the finite one does: the `spend` selection key
            // below reads it off `remaining`, not off `sources`.
            ...(s.costed ? { costed: true } : {}),
            ...(s.upgraded ? { upgraded: true } : {}),
        };
    });
    const taps: ManaTapPlan = [];
    /** The floating units this plan spends (issue #12100), allocated on the
     *  first one: a plan that draws none carries no `poolDraw` at all. */
    let poolDraw: PoolDrawUnit[] | undefined;

    /** Mana this plan has already PRODUCED and not yet spent (issue #3027).
     *
     *  This is where the surplus of a multi-mana activation lives, and it is
     *  deliberately NOT a "partly spent source": the physical permanent is
     *  still removed from `remaining` the instant it is used, exactly as
     *  before, so "one permanent, one activation" stays true BY CONSTRUCTION
     *  rather than by bookkeeping (see `PlanOption`'s header for what the
     *  bookkeeping version cost). The planner therefore only ever sees
     *  UNSPENT permanents and FLOATING mana — never a half-used source. Any
     *  mana still floating when the plan completes is simply left in the pool
     *  and empties at end of step (CR 500.4), which is what a human tapping a
     *  Lotus for a two-mana spell also does. */
    const floating: Partial<Record<Color, number>> = {};
    let floatingTotal = 0;

    /** Credit one activation's whole yield. `color` is the colour the option
     *  was selected FOR, and doubles as the identity of an option with no
     *  explicit `produces` — the ordinary one-mana case.
     *
     *  The last branch is a CR 609.4b SUBSTITUTION realisation: `remaining`
     *  below maps `sub.to` onto the option that produces `sub.from`, so the
     *  option's own `produces` does not contain the colour it was selected
     *  for. A substitution rule licenses spending mana of `from` as `to`, so
     *  the quantity creditable as `color` is the amount of the ONE substituted
     *  colour, not the option's total (issue #3027, review finding 2). A
     *  single-colour yield is therefore credited whole — every mana of it is
     *  `from` (Sol Ring's `{C}{C}` under a `C → U` grant really does pay
     *  {U}{U}) — while a MIXED yield credits one, because the option does not
     *  record which of its colours the substitution matched and only that
     *  component qualifies. Crediting the total there would let one tap of a
     *  `{W}{U}` source pay two red pips under Sunglasses of Urza's `W → R`, of
     *  which only the white one may legally be spent as red. Under-crediting
     *  is always safe: it is what the same source paid before this issue. */
    const creditYield = (opt: PlanOption, color: Color): void => {
        const produces = opt.via === "converter" ? undefined : opt.produces;
        if (produces && (produces[color] ?? 0) > 0) {
            const cList = MANA_COLORS;
            for (let i = 0; i < cList.length; i++) {
                const c = cList[i];
                const n = produces[c] ?? 0;
                if (n > 0) {
                    floating[c] = (floating[c] ?? 0) + n;
                    floatingTotal += n;
                }
            }
            return;
        }
        let credited = 1;
        if (produces) {
            let colours = 0;
            let only = 0;
            const cList2 = MANA_COLORS;
            for (let i = 0; i < cList2.length; i++) {
                const c = cList2[i];
                const n = produces[c] ?? 0;
                if (n > 0) {
                    colours++;
                    only = n;
                }
            }
            if (colours === 1) credited = only;
        }
        floating[color] = (floating[color] ?? 0) + credited;
        floatingTotal += credited;
    };

    /** Spend one floating mana of `color`, if any. */
    const spendFloating = (color: Color): boolean => {
        const n = floating[color] ?? 0;
        if (n <= 0) return false;
        floating[color] = n - 1;
        floatingTotal--;
        return true;
    };

    /** Spend one floating mana of ANY colour on a generic pip, in
     *  `MANA_COLORS` order so the choice is deterministic. */
    const spendFloatingAny = (): boolean => {
        if (floatingTotal <= 0) return false;
        const cList = MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            if ((floating[c] ?? 0) > 0) {
                floating[c]!--;
                floatingTotal--;
                return true;
            }
        }
        return false;
    };

    /** Fund `count` GENERIC mana strictly from PLAIN sources — never another
     *  non-tap mana ability (`isPlainTapSource`) — pushing the funding taps
     *  onto `taps` BEFORE the caller's own entry so the pool already covers
     *  it when that entry is realised. `false` when the plain pool can't
     *  cover it (issue #2420). */
    const fundGenericFromPlain = (count: number): boolean => {
        let need = count;
        while (need > 0) {
            // Issue #3027 — mana this plan has already produced pays the
            // sub-cost before any further permanent is committed to it.
            if (spendFloatingAny()) {
                need--;
                continue;
            }
            let idx = -1;
            let bestSize = Infinity;
            for (let i = 0; i < remaining.length; i++) {
                const s = remaining[i];
                const color = s.options.keys().next().value as
                    | Color
                    | undefined;
                if (color === undefined) continue;
                if (!isPlainTapSource(s, color)) continue;
                if (!s.cardInstanceId) {
                    // Pool mana — free, always preferred.
                    idx = i;
                    break;
                }
                if (s.options.size < bestSize) {
                    bestSize = s.options.size;
                    idx = i;
                }
            }
            if (idx === -1) return false;
            const color = remaining[idx].options.keys().next().value as Color;
            if (!consume(idx, color)) return false;
            if (!spendFloatingAny()) return false;
            need--;
        }
        return true;
    };

    /** Fund a COSTED option's own normalized mana leg (issue #3359) strictly
     *  from PLAIN sources, pushing their taps BEFORE the caller's own entry so
     *  the pool already covers the activation when `tapSourceIntoPayment`
     *  charges it — the exact ordering `runTapPlan` (`src/lib/ai/executor.ts`)
     *  preserves and `applyManaAbilityManaCost` depends on.
     *
     *  The coloured twin of `fundGenericFromPlain`, which funds the generic
     *  remainder here rather than being duplicated. `isPlainTapSource` keeps
     *  the funding one level deep: a costed option may never be funded by
     *  another ability activation, whose ordering against it this greedy
     *  planner does not model. `false` when the plain pool cannot cover the
     *  leg, and the caller then falls back to another source. */
    const fundManaLegFromPlain = (leg: Record<string, number>): boolean => {
        // FAIL CLOSED on a pip shape this loop does not fund (PR #3748 review).
        // `normalizeManaCost` can emit a key that is neither a colour nor `X` —
        // a guild-hybrid "R/W" — and funding every other pip while silently
        // ignoring that one emits a plan whose leg nothing pays. Unreachable
        // today only because `manaTapOptionRiderIsSought` (constants.ts)
        // happens to refuse a `cost.mana` whose values are not all numbers, and
        // a fail-closed property must not live in another module.
        const keyList = Object.keys(leg);
        for (let j = 0; j < keyList.length; j++) {
            const key = keyList[j];
            if (key === "X") continue;
            if (!(MANA_COLORS as readonly string[]).includes(key)) return false;
        }
        const cList = MANA_COLORS;
        for (let j = 0; j < cList.length; j++) {
            const c = cList[j];
            let need = leg[c] ?? 0;
            while (need > 0) {
                // Mana this plan already produced pays the leg before any
                // further permanent is committed to it (issue #3027).
                if (spendFloating(c)) {
                    need--;
                    continue;
                }
                let idx = -1;
                let bestSize = Infinity;
                for (let i = 0; i < remaining.length; i++) {
                    const s = remaining[i];
                    // CR 609.4b (PR #3748 review, finding 1) — NATIVE colours
                    // only. `s.options` was widened by this CAST's
                    // substitutions, and the server pays a mana ability's own
                    // cost under `getAbilityManaSubstitutions`, which does not
                    // carry a cast-scoped permission (North Star's one-shot,
                    // Robber of the Rich's exiled card). Funding {R} off a
                    // Forest that is red only for the spell therefore emits a
                    // plan `applyManaAbilityManaCost` rejects, rolling the whole
                    // mutation back. Under-admitting here is always safe; the
                    // human path reaches the same verdict through
                    // `costSubstitutions` (`gre/autoTap.ts`).
                    if (!s.native.has(c)) continue;
                    if (!isPlainTapSource(s, c)) continue;
                    if (!s.cardInstanceId) {
                        // Pool mana — free, always preferred.
                        idx = i;
                        break;
                    }
                    if (s.options.size < bestSize) {
                        bestSize = s.options.size;
                        idx = i;
                    }
                }
                if (idx === -1) return false;
                if (!consume(idx, c)) return false;
                if (!spendFloating(c)) return false;
                need--;
            }
        }
        const generic = leg.X ?? 0;
        return generic === 0 || fundGenericFromPlain(generic);
    };

    const consume = (idx: number, color: Color): boolean => {
        const src = remaining[idx];
        const cardInstanceId = src.cardInstanceId;
        if (!cardInstanceId) {
            // Pool mana — consumed by the server at commit, never a tap. Still
            // credited and debited like any other yield (issue #3027) so the
            // caller has ONE spend path; the net effect is unchanged. Recorded
            // in `poolDraw` under its NATIVE colour (a CR 609.4b substitution
            // may have selected it for another), so the search can debit it.
            remaining.splice(idx, 1);
            const native = src.native.keys().next().value as Color;
            (poolDraw ??= []).push(
                src.restrictedIndex === undefined
                    ? { color: native }
                    : { color: native, restrictedIndex: src.restrictedIndex }
            );
            floating[color] = (floating[color] ?? 0) + 1;
            floatingTotal++;
            return true;
        }
        const opt = src.options.get(color);
        if (!opt) return false;
        // The source is spent whichever way its mana is realised — ONE
        // physical permanent, ONE unit (issue #2420). Removed BEFORE the
        // `mana-cost` funding below so an ability can never fund itself.
        remaining.splice(idx, 1);
        if (opt.via === "converter") {
            // CR 602.1 — the ability's cost taps THIS permanent; its own
            // source (Urza) is never tapped by it and is not a source row at
            // all, so no plan can spend either of them twice.
            // A TAPPING converter (Springleaf Drum) is the row itself and
            // taps its reserved fodder beside its own {T}.
            taps.push({
                cardInstanceId: opt.converterId,
                abilityId: opt.abilityId,
                tapOtherIds: [opt.fodderId ?? cardInstanceId],
                ...(opt.manaChoiceIndex !== undefined
                    ? { manaChoiceIndex: opt.manaChoiceIndex }
                    : {}),
            });
            creditYield(opt, color);
            return true;
        }
        if (opt.via === "costed-tap") {
            // CR 601.2f (issue #3359) — the option's own mana leg is funded
            // FIRST, so its taps precede this entry in the plan. The emitted
            // entry is a PLAIN tap carrying the choice index: the server
            // executes it through `tapSourceIntoPayment`, which resolves the
            // index against the same option list and pays the whole cost. The
            // gross yield is credited only after the leg was funded, so the
            // ability can never fund itself.
            if (!fundManaLegFromPlain(opt.leg)) return false;
            taps.push(
                opt.manaChoiceIndex === undefined
                    ? { cardInstanceId }
                    : { cardInstanceId, manaChoiceIndex: opt.manaChoiceIndex }
            );
            creditYield(opt, color);
            return true;
        }
        if (opt.via === "mana-cost") {
            if (opt.generic > 0 && !fundGenericFromPlain(opt.generic)) {
                return false;
            }
            taps.push({
                cardInstanceId,
                abilityId: opt.abilityId,
                ...(opt.manaChoiceIndex !== undefined
                    ? { manaChoiceIndex: opt.manaChoiceIndex }
                    : {}),
            });
            // GROSS yield, credited only after the sub-cost above was funded
            // — so the ability can never fund itself and the net matches the
            // census's own netting (issue #3027).
            creditYield(opt, color);
            return true;
        }
        taps.push(
            opt.manaChoiceIndex === undefined
                ? { cardInstanceId }
                : { cardInstanceId, manaChoiceIndex: opt.manaChoiceIndex }
        );
        creditYield(opt, color);
        return true;
    };

    // Issue #2420 review round 2 finding 1 — a `consume()` failure must
    // SKIP the failed source, never null the WHOLE plan. Only the
    // `mana-cost` shape can still fail (Farrelite Priest with nothing plain
    // left to fund its {1}); the `converter` shape cannot, because the
    // permanent it taps IS the source row being consumed and that row only
    // ever holds an UNTAPPED, not-yet-spent permanent. One unexecutable
    // source must not destroy a plan other sources can still satisfy.
    //
    // `pickCandidate` returns the current best (idx, color) among sources
    // not yet excluded this need, or `null` when none remain. A failed
    // `consume()` call can partially mutate `remaining` / `taps` before
    // returning false (a `mana-cost` sub-cost funding itself from plain
    // sources, then running out) — those partial effects are rolled back
    // before the source is marked excluded and the next candidate is tried.
    const consumeBest = (
        pickCandidate: (
            excluded: Set<PlanSource>
        ) => { idx: number; color: Color } | null
    ): boolean => {
        const excluded = new Set<PlanSource>();
        for (;;) {
            const candidate = pickCandidate(excluded);
            if (!candidate) return false;
            const src = remaining[candidate.idx];
            const remainingSnapshot = remaining.slice();
            const tapsLen = taps.length;
            const poolDrawLen = poolDraw?.length ?? 0;
            // Issue #3027 — the floating pool is part of the partial effect a
            // failed `consume()` can leave behind (`fundGenericFromPlain`
            // spends from it), so it rolls back with `remaining` and `taps`.
            // ONLY the `mana-cost` realisation can fail after touching it:
            // a plain tap and a converter credit as their last act and return
            // true, so a board with no such ability — every ordinary one —
            // allocates no snapshot at all.
            // Issue #3359 — a `costed-tap` realisation can fail after touching
            // the floating pool for exactly the same reason (`fundManaLegFromPlain`
            // spends from it, then runs out), so it snapshots too.
            const canFailVia = src.options.get(candidate.color)?.via;
            const canFail =
                canFailVia === "mana-cost" || canFailVia === "costed-tap";
            const floatingSnapshot = canFail ? { ...floating } : undefined;
            const floatingTotalSnapshot = floatingTotal;
            if (consume(candidate.idx, candidate.color)) return true;
            remaining.length = 0;
            remaining.push(...remainingSnapshot);
            taps.length = tapsLen;
            if (poolDraw) poolDraw.length = poolDrawLen;
            if (floatingSnapshot) {
                const cList = MANA_COLORS;
                for (let i = 0; i < cList.length; i++) {
                    const c = cList[i];
                    floating[c] = floatingSnapshot[c];
                }
            }
            floatingTotal = floatingTotalSnapshot;
            excluded.add(src);
        }
    };

    /** Issue #10325 — the coloured + hybrid pips of `cost` in the order the
     *  two loops below pay them, so a pick can look ahead at the pips still
     *  owed after it (`pipIndex + 1` on). */
    const planPips = costPipSequence(cost, normalizedHybridPips(cost));

    /** Issue #10325 — can every pip after `pipIndex` still get its own source
     *  once `remaining[skipIdx]` is spent? Each unspent source and each
     *  floating mana counts as ONE unit — the castability probe's model
     *  (`consumeColoredAndHybridPips`), which never credits a multi-mana
     *  source's surplus, so a "no" here is conservative and only ever narrows
     *  the pick below, never fails the plan. */
    const restCoverableWithout = (
        skipIdx: number,
        pipIndex: number
    ): boolean => {
        if (pipIndex >= planPips.length - 1) return true;
        const units: PipSource[] = [];
        for (let i = 0; i < remaining.length; i++) {
            if (i !== skipIdx) units.push(remaining[i].options);
        }
        const cList = MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            const n = floating[c] ?? 0;
            for (let k = 0; k < n; k++) units.push(new Set<Color>([c]));
        }
        return pipsCoverable(units, planPips, pipIndex + 1);
    };

    /** The best (source, colour) to pay pip `pipIndex` of `planPips`, payable
     *  by any of `colors` (one colour for a plain pip, two for a guild-hybrid
     *  pip — CR 107.4e), by the lexicographic (preference, rank,
     *  colour-count, yield) key. The least-flexible source goes first, as
     *  `consumeColoredAndHybridPips` does for the castability census this
     *  planner mirrors — and, like it (issue #10325), only while that source
     *  leaves the pips after this one coverable: otherwise the best source
     *  that does. The key's own tie-break is battlefield order, so without
     *  the lookahead a `{U}{B}` cost spent its `{U}` on the `{U}{B}` dual
     *  whenever that dual came first, and found no `{B}`. When no source
     *  passes the lookahead the unrestricted pick stands (the unit model may
     *  be the one that is short — a surplus it does not credit). */
    const pickSourceForPip = (
        colors: readonly Color[],
        excluded: Set<PlanSource>,
        pipIndex: number
    ): { idx: number; color: Color } | null => {
        const best = bestSourceForPip(colors, excluded);
        if (best === null || restCoverableWithout(best.idx, pipIndex)) {
            return best;
        }
        return (
            bestSourceForPip(colors, excluded, (i) =>
                restCoverableWithout(i, pipIndex)
            ) ?? best
        );
    };

    /** {@link pickSourceForPip}'s key, over the sources `admit` accepts. */
    const bestSourceForPip = (
        colors: readonly Color[],
        excluded: Set<PlanSource>,
        admit?: (idx: number) => boolean
    ): { idx: number; color: Color } | null => {
        let bestIdx = -1;
        let bestColor: Color = colors[0];
        let bestSize = Infinity;
        let bestRank = Infinity;
        let bestYield = Infinity;
        let bestPref = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const s = remaining[i];
            if (excluded.has(s)) continue;
            if (admit && colors.some((c) => s.options.has(c)) && !admit(i)) {
                continue;
            }
            for (let j = 0; j < colors.length; j++) {
                const c = colors[j];
                const opt = s.options.get(c);
                if (!opt) continue;
                // Issue #3530 — under `spend` a finite source outranks
                // every other key, because the whole point of that plan is
                // to be the one that spends the charge. 1 for every source
                // under every other policy, so the lexicographic key below
                // decides exactly as it did before.
                // Issue #3359 — and under `spend` the COSTED source is what
                // the whole plan is for, so it outranks every other key for
                // the same reason: taking it last would leave its own mana
                // leg with no unspent funder and fail the plan outright.
                const pref =
                    s.upgraded ||
                    (preferFinite && s.finite) ||
                    (preferCosted && s.costed)
                        ? 0
                        : 1;
                const rank = planOptionRank(s, c);
                // Lexicographic (rank, colour-count, YIELD). The yield key
                // is last and only ever separates sources the first two
                // tie, so a board of one-mana sources — every land, every
                // {T} rock — keeps byte-identical selection (issue #3027).
                // Where it does fire it stops the greedy burning a Black
                // Lotus on a pip an equally flexible single-mana source
                // already covers.
                const yieldTotal = optionYieldTotal(opt);
                if (
                    pref < bestPref ||
                    (pref === bestPref &&
                        (rank < bestRank ||
                            (rank === bestRank &&
                                (s.options.size < bestSize ||
                                    (s.options.size === bestSize &&
                                        yieldTotal < bestYield)))))
                ) {
                    bestIdx = i;
                    bestColor = c;
                    bestSize = s.options.size;
                    bestRank = rank;
                    bestYield = yieldTotal;
                    bestPref = pref;
                }
            }
        }
        return bestIdx === -1 ? null : { idx: bestIdx, color: bestColor };
    };

    // Colored requirements first, taking the least-flexible source that can
    // produce that color (basic land before dual, etc.) — but never one that
    // has to burn a SECOND source to fund itself while a self-sufficient one
    // is available (`planOptionRank`, issue #2420).
    // `pipIndex` walks `planPips` in step with both loops (issue #10325).
    let pipIndex = 0;
    const cList4 = MANA_COLORS;
    for (let j = 0; j < cList4.length; j++) {
        const c = cList4[j];
        let need = cost[c] ?? 0;
        while (need > 0) {
            const at = pipIndex++;
            // Issue #3027 — mana a previous activation already produced pays
            // this pip before any further permanent is committed, so a source
            // is never tapped while its own surplus would cover the need.
            if (spendFloating(c)) {
                need--;
                continue;
            }
            const ok = consumeBest((excluded) =>
                pickSourceForPip([c], excluded, at)
            );
            if (!ok) return null;
            // STRUCTURALLY UNREACHABLE, kept fail-closed (issue #3027 review
            // finding 6): the option was selected because it produces `c`, so
            // `creditYield` has just credited at least one `c`. It is here so
            // that a future `creditYield` branch which does not can never
            // silently under-pay a pip instead of failing the plan.
            if (!spendFloating(c)) return null;
            need--;
        }
    }

    // CR 107.4e / 601.2f (issue #4934) — guild-hybrid pips, after the single
    // colour pips (which are less flexible) and before the generic remainder:
    // each `"A/B"` key is paid by ONE mana of A or of B. Without this the
    // planner ignored the key — an empty plan for `{ "G/U": 2 }` on no lands.
    const entries = normalizedHybridPips(cost);
    for (let j = 0; j < entries.length; j++) {
        const [first, second] = entries[j];
        const pip: readonly Color[] = [first, second];
        const at = pipIndex++;
        const floated = pip.find((c) => spendFloating(c));
        if (floated !== undefined) continue;
        const picked = { color: first };
        const ok = consumeBest((excluded) => {
            const candidate = pickSourceForPip(pip, excluded, at);
            if (candidate) picked.color = candidate.color;
            return candidate;
        });
        if (!ok) return null;
        // As for a plain pip: the selected option credited at least one mana
        // of the colour it was selected for.
        if (!spendFloating(picked.color)) return null;
    }

    /** CR 601.2h — which floating unit pays a generic pip: the one the live
     *  payer gives up, so the branch keeps what the real seat keeps once
     *  `applyTapPlanInSearch` debits `poolDraw` (issue #12100). The Bot answers
     *  the parked spend choice by draining the colour its OTHER hand spells
     *  need least, canonical W,U,B,R,G,C order breaking ties
     *  (`chooseManaSpendOrder`); the same order here, from the same reading
     *  (`addHandColorUsefulness`). A pool of one colour is the first unit,
     *  and the hand is read only when the pool mixes colours. */
    let handUsefulness: Record<string, number> | undefined;
    const nativePoolColor = (s: (typeof remaining)[number]): string =>
        s.native.keys().next().value as string;
    const poolUnitForGeneric = (excluded: ReadonlySet<PlanSource>): number => {
        let first = -1;
        let mixed = false;
        for (let i = 0; i < remaining.length; i++) {
            const s = remaining[i];
            if (s.cardInstanceId || excluded.has(s)) continue;
            if (first === -1) first = i;
            else if (nativePoolColor(s) !== nativePoolColor(remaining[first]))
                mixed = true;
        }
        if (!mixed) return first;
        if (!handUsefulness) {
            handUsefulness = {};
            for (let i = 0; i < player.hand.length; i++) {
                const card = player.hand[i];
                if (card.id === cast?.cardInstanceId) continue;
                if (card.types?.includes("Land")) continue;
                const def = tryGetDefinition(
                    (card.card as { id?: string }).id ?? ""
                );
                if (!def?.manaCost) continue;
                addHandColorUsefulness(
                    handUsefulness,
                    normalizeManaCost(def.manaCost),
                    MANA_COLORS
                );
            }
        }
        let best = -1;
        let bestUse = Infinity;
        let bestOrder = Infinity;
        for (let i = first; i < remaining.length; i++) {
            const s = remaining[i];
            if (s.cardInstanceId || excluded.has(s)) continue;
            const color = nativePoolColor(s);
            const use = handUsefulness[color] ?? 0;
            const order = (MANA_COLORS as readonly string[]).indexOf(color);
            if (use < bestUse || (use === bestUse && order < bestOrder)) {
                best = i;
                bestUse = use;
                bestOrder = order;
            }
        }
        return best;
    };

    // Generic remainder: prefer pool sources (no tap), then least-flexible card.
    let generic = cost.X ?? 0;
    while (generic > 0) {
        // Floating first (issue #3027): the surplus of a coloured activation
        // pays the generic remainder — a Black Lotus tapped for the {U} of
        // {1}{U} funds the {1} with the two mana it already made.
        if (spendFloatingAny()) {
            generic--;
            continue;
        }
        if (remaining.length === 0) return null;
        const ok = consumeBest((excluded) => {
            // Issue #3530 (PR #3566 review finding 6) — under `spend` a finite
            // source outranks pool mana too, or the plan whose whole purpose is
            // to spend the charge silently pays from the pool instead, the two
            // plans come back identical and the second candidate is dropped.
            // `preferFinite` is false on every other call, and then this is the
            // pre-existing pool-first short-circuit, unchanged.
            const holdForFinite =
                (preferFinite &&
                    remaining.some((s) => s.finite && !excluded.has(s))) ||
                // Issue #3359 — the costed twin: pool mana taken first would
                // leave the costed option unreached and the two plans identical,
                // so the second candidate would be dropped as a duplicate.
                (preferCosted &&
                    remaining.some((s) => s.costed && !excluded.has(s))) ||
                remaining.some((s) => s.upgraded && !excluded.has(s));
            let idx = holdForFinite ? -1 : poolUnitForGeneric(excluded);
            if (idx !== -1) {
                const color = remaining[idx].options.keys().next().value as
                    | Color
                    | undefined;
                if (color !== undefined) return { idx, color };
            }
            // Least-flexible card, preferring a self-sufficient realisation
            // over one that has to burn a second source to fund itself
            // (`planOptionRank`, issue #2420). On a board with no such
            // ability every rank is 0 and this is the pre-existing
            // "smallest option set, first colour" pick, unchanged.
            let bestSize = Infinity;
            let bestRank = Infinity;
            let bestYield = Infinity;
            let bestPref = Infinity;
            let bestColor: Color | undefined;
            idx = -1;
            for (let i = 0; i < remaining.length; i++) {
                const s = remaining[i];
                if (excluded.has(s)) continue;
                // Same finite-first / costed-first key as the coloured loop
                // (issue #3530, issue #3359).
                const pref =
                    s.upgraded ||
                    (preferFinite && s.finite) ||
                    (preferCosted && s.costed)
                        ? 0
                        : 1;
                let rank = Infinity;
                let color: Color | undefined;
                s.options.forEach((_v, c) => {
                    const r = planOptionRank(s, c);
                    if (r < rank) {
                        rank = r;
                        color = c;
                    }
                });
                if (color === undefined) continue;
                // Same lexicographic (rank, colour-count, yield) tie-break as
                // the coloured loop — see there (issue #3027).
                const yieldTotal = optionYieldTotal(s.options.get(color)!);
                if (
                    pref < bestPref ||
                    (pref === bestPref &&
                        (rank < bestRank ||
                            (rank === bestRank &&
                                (s.options.size < bestSize ||
                                    (s.options.size === bestSize &&
                                        yieldTotal < bestYield)))))
                ) {
                    bestSize = s.options.size;
                    bestRank = rank;
                    bestYield = yieldTotal;
                    bestPref = pref;
                    bestColor = color;
                    idx = i;
                }
            }
            if (idx === -1 || bestColor === undefined) return null;
            return { idx, color: bestColor };
        });
        if (!ok) return null;
        // Structurally unreachable, kept fail-closed — see the coloured loop.
        if (!spendFloatingAny()) return null;
        generic--;
    }

    if (poolDraw && poolDraw.length > 0) taps.poolDraw = poolDraw;
    return taps;
}

/** Greedy tap plan covering a normalized mana cost (CR 601.2f), or `null` when
 *  the cost cannot be paid; {@link planManaPaymentPass} holds the model and each
 *  parameter's contract.
 *
 *  A source's contribution is the realisation the plan needs (CR 601.2g: the
 *  player activates mana abilities before paying). The first pass uses each
 *  source's first option per colour, so `{G}` off Fanatic of Rhonas stays its
 *  `{T}: Add {G}`. Only when that finds no plan does a second pass fund the
 *  higher-yield option of the same colour, whose surplus floats (CR 106.4) as it
 *  does for any burst source. A board with no such option never pays the second
 *  pass. */
export function planManaPayment(
    ...args: PlanManaPaymentArgs
): ManaTapPlan | null {
    const [state, player] = args;
    const upgradeCandidates = costedManaUpgradeCandidates(
        player.battlefield,
        player.id,
        manaGateBattlefields(state),
        state
    );
    // Issue #14529 — the free side of every candidate first; only a cost no
    // such plan pays reaches for a costed one, the same order as the gate.
    const sets = [
        new Map<string, string>(),
        ...costedManaUpgradeSets(upgradeCandidates),
    ];
    for (let i = 0; i < sets.length; i++) {
        const plan = planManaPaymentPasses(
            {
                fundHigherYield: false,
                higherYieldOptionSeen: false,
                admitSacrificeAlternatives: false,
                sacrificeAlternativeSeen: false,
                upgradeCandidates: new Set(upgradeCandidates.map((c) => c.id)),
                upgraded: sets[i],
            },
            args
        );
        if (plan !== null) return plan;
    }
    return null;
}

function planManaPaymentPasses(
    pass: PlanManaPass,
    args: PlanManaPaymentArgs
): ManaTapPlan | null {
    const plan = planManaPaymentPass(pass, ...args);
    if (plan !== null) return plan;
    if (pass.higherYieldOptionSeen) {
        pass.fundHigherYield = true;
        const funded = planManaPaymentPass(pass, ...args);
        if (funded !== null) return funded;
    }
    if (!pass.sacrificeAlternativeSeen) return null;
    pass.admitSacrificeAlternatives = true;
    return planManaPaymentPass(pass, ...args);
}

type PlanManaPaymentArgs =
    Parameters<typeof planManaPaymentPass> extends [PlanManaPass, ...infer Args]
        ? Args
        : never;

/** Does `tapPlan` spend a FINITE mana source's charge (CR 118.3, issue #3530)?
 *  Asked of the SAME option list `applyTapPlanInSearch` resolves the removal against,
 *  so "this plan spends a use" is what the search's own model will do with it. */
function planSpendsFiniteUse(
    state: GameState,
    player: PlayerState,
    tapPlan: ManaTap[]
): boolean {
    let battlefields: ReturnType<typeof manaGateBattlefields> | undefined;
    for (let i = 0; i < tapPlan.length; i++) {
        const tap = tapPlan[i];
        // A converter entry activates ANOTHER permanent's ability and taps no
        // charge of its own (CR 602.1). Keyed on `abilityId` because that is
        // exactly how `applyTapPlanInSearch` (searchTapPlan.ts) decides which
        // entries can remove counters at all: this predicate must answer "did
        // the model spend a charge", so it reads the plan the same way the
        // model does, not a second way that could disagree with it.
        if (tap.abilityId) continue;
        const src = player.battlefield.find((c) => c.id === tap.cardInstanceId);
        if (!src || !mayRemoveCountersForMana(src)) continue;
        // Built at most once per plan, like `planManaPayment`'s own copy
        // (PR #3566 review finding 8), and only on a board that has a
        // counter-paying source at all.
        battlefields ??= manaGateBattlefields(state);
        if (
            manaTapSpendsFiniteUse(
                src,
                player.id,
                battlefields,
                tap.manaChoiceIndex
            )
        ) {
            return true;
        }
    }
    return false;
}

/** The tap plans a cast may be offered with — ONE on every ordinary board, TWO
 *  when the choice is about a FINITE mana source (CR 118.3 / 122.1, issue
 *  #3530).
 *
 *  WHY A SECOND PLAN EXISTS AT ALL. `planManaPayment` returns one greedy plan,
 *  so the Bot's candidate set for a cast held a single `cast-spell` Move and
 *  the payment was settled inside the planner, before the search saw it. A
 *  Verdict is the position plus every candidate the Bot could legally make
 *  there; with one candidate there is no Eval Pair, so "pay with the two basics
 *  rather than the depletion land" was unrepresentable in the corpus and no
 *  weight fit could reach it — which is exactly half of what issue #3530 fixes,
 *  the other half being the `finiteManaUses` term that prices the charge.
 *
 *  THE SECOND PLAN IS THE OTHER ANSWER TO THE FINITE QUESTION, whichever one
 *  the greedy did not give. The issue's own board — a two-use land at full
 *  charge, two basics, a two-drop in hand — is answered by the greedy with the
 *  BASICS, because the smallest-yield tie-break (issue #3027) prefers a
 *  one-mana source for a one-mana pip; there the alternative is the plan that
 *  spends the land. On a board where the greedy does reach for the charge, the
 *  alternative is the plan that spares it. Both directions or neither: a rule
 *  that only widened the spending greedy would emit nothing at all on the very
 *  position the issue measures.
 *
 *  THE BRANCHING-FACTOR BUDGET. This runs on `enumerateCastMoves`, i.e. every
 *  ISMCTS rollout, so a board with no finite source must cost nothing and must
 *  yield byte-identical moves: the untapped-permanent prefilter is the first
 *  thing asked, and it is one cached definition lookup per permanent. Past it,
 *  a second plan is emitted ONLY when it exists AND it answers the finite
 *  question the other way — never for a second plan that merely reorders two
 *  renewable sources. */
export function castTapPlans(
    state: GameState,
    player: PlayerState,
    cost: Record<string, number>,
    cast?: {
        cardInstanceId: string;
        cardDef: CardDefinition | null | undefined;
        chosenX?: number;
        /** CR 702.103b (issue #3359) — forwarded verbatim to
         *  `planManaPayment`, where it gates the costed-option plan context. */
        bestowed?: boolean;
    }
): ManaTapPlan[] {
    const greedy = planManaPayment(state, player, cost, cast);
    if (greedy === null) return [];
    const plans: ManaTapPlan[] = [greedy];
    const boardHasFiniteSource = player.battlefield.some(
        (perm) => !perm.isTapped && finiteManaUsesRemaining(perm) > 0
    );
    if (boardHasFiniteSource) {
        const greedySpends = planSpendsFiniteUse(state, player, greedy);
        const alternative = planManaPayment(
            state,
            player,
            cost,
            cast,
            undefined,
            undefined,
            greedySpends ? "spare" : "spend"
        );
        if (
            alternative !== null &&
            planSpendsFiniteUse(state, player, alternative) !== greedySpends
        ) {
            plans.push(alternative);
        }
    }
    // CR 601.2g / 106.6 (issue #3359) — the COSTED-option candidate: the plan
    // that reaches for a mana option whose own legs buy something (Arena of
    // Glory's exert, and the haste its {R}{R} rides on). The greedy plan above
    // never takes one — `costedOptionPolicy` defaults to `spare`, which does not
    // even build the realisation — so without this the Bot could not use the
    // second half of such a card at all.
    //
    // A SECOND PLAN rather than a different greedy, for the reason the finite
    // branch above is one, plus a measured one: making the costed option
    // replace the free one inside the single greedy pass stranded payable casts
    // outright (Arena plus one Mountain stopped paying for any two-drop),
    // because a plan that commits to the costed option has no free fallback
    // left when the funder runs out. Offering both leaves the choice to the
    // search, where it is an Eval Pair a Verdict can speak about.
    //
    // Gated by the same cheap printed-definition prefilter the finite branch
    // uses, so an ordinary board pays one cached lookup per untapped permanent
    // and never a second planning pass.
    // Gated on a CONTEXT that could admit something, not merely on a board that
    // carries such a card (PR #3748 review). Admission needs a non-bestowed
    // creature cast whose spell does not already have haste, so without one the
    // second pass is guaranteed to reproduce the greedy plan and be dropped as
    // a duplicate. Chromatic Star and Mana Cylix pass the board prefilter on
    // their `{T}` + `cost.mana` shape, so this is what keeps a board carrying
    // one off a second full planning pass per cast candidate on the hot
    // `enumerateCastMoves` path.
    const costedCastDef = cast?.cardDef;
    const contextCouldAdmit =
        !!costedCastDef &&
        !cast?.bestowed &&
        costedCastDef.types.includes("Creature") &&
        !costedCastDef.staticAbilities?.includes("haste");
    const boardHasCostedOption =
        contextCouldAdmit &&
        player.battlefield.some(
            (perm) => !perm.isTapped && mayHaveCostedManaTapOption(perm)
        );
    if (boardHasCostedOption) {
        const costedPlan = planManaPayment(
            state,
            player,
            cost,
            cast,
            undefined,
            undefined,
            undefined,
            "spend"
        );
        // Dropped when it is unrealisable (no funder for the option's own mana
        // leg) or when it came back as a plan already offered — the option was
        // refused by the shared admission authority, so the `spend` pass simply
        // reproduced the greedy plan.
        if (
            costedPlan !== null &&
            !plans.some((existing) => sameTapPlan(existing, costedPlan))
        ) {
            plans.push(costedPlan);
        }
    }
    return plans;
}

/** Two tap plans naming the same taps, in the same order, with the same choice
 *  indices (issue #3359). The identity `castTapPlans` needs so a second
 *  candidate that is really the first one again is never offered to the search
 *  as a distinct Move. */
function sameTapPlan(a: readonly ManaTap[], b: readonly ManaTap[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (
            a[i].cardInstanceId !== b[i].cardInstanceId ||
            a[i].manaChoiceIndex !== b[i].manaChoiceIndex ||
            a[i].abilityId !== b[i].abilityId
        ) {
            return false;
        }
        const aOther = a[i].tapOtherIds ?? [];
        const bOther = b[i].tapOtherIds ?? [];
        if (
            aOther.length !== bOther.length ||
            aOther.some((id, j) => id !== bOther[j])
        ) {
            return false;
        }
    }
    return true;
}

// ---------------------------------------------------------------------------
// Combination helpers
// ---------------------------------------------------------------------------

/** All size-`k` combinations of `items`, capped at `MAX_COMBINATIONS`.
 *  Exported for reuse by the Expected-Input-driven enumeration
 *  (`legalActions.ts`, issue #801). */
export function combinations<T>(items: T[], k: number): T[][] {
    const out: T[][] = [];
    const pick = (start: number, acc: T[]) => {
        if (out.length >= MAX_COMBINATIONS) return;
        if (acc.length === k) {
            out.push(acc.slice());
            return;
        }
        for (let i = start; i < items.length; i++) {
            acc.push(items[i]);
            pick(i + 1, acc);
            acc.pop();
        }
    };
    pick(0, []);
    return out;
}

/** Power set of `items`, capped at `MAX_COMBINATIONS`. */
function powerSet<T>(items: T[]): T[][] {
    const out: T[][] = [[]];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const next: T[][] = [];
        for (let j = 0; j < out.length; j++) {
            const subset = out[j];
            next.push(subset);
            if (out.length + next.length <= MAX_COMBINATIONS) {
                next.push(subset.concat([item]));
            }
        }
        out.length = 0;
        out.push(...next);
        if (out.length >= MAX_COMBINATIONS) break;
    }
    return out;
}

// ---------------------------------------------------------------------------
// Cast / target / X / mode expansion
// ---------------------------------------------------------------------------

/** Variable-count requirements (X or {min,max}) do NOT auto-advance inside the
 *  executor's batched `selectTargets` — they rest for their own confirm — which
 *  is why only the LAST target group of an announcement may be one. Structural
 *  gate only; whether a confirm is actually owed is
 *  `announcedTargetsNeedConfirm` below, which reads the RESOLVED count. */
function isVariableCount(req: TargetRequirement | undefined): boolean {
    if (!req) return false;
    return req.count === "X" || typeof req.count === "object";
}

/** CR 601.2c — does the executor's batched `selectTargets` leave the
 *  announcement's LAST target group RESTING, so the Move owes a trailing
 *  `confirmTargets`?
 *
 *  Answered from the RESOLVED count the announcing mutation will open the
 *  selection with (`announcedTargetCount`, the shared authority) against the
 *  number of targets this Move picked for that group — never from "the
 *  requirement is variable-count AND the tuple is non-empty", which was wrong
 *  at both ends of an "up to N" range (issue #2870):
 *
 *    - **0 chosen** — the only possible answer when the board offers no legal
 *      target and `min` is 0 (Pest Infestation for X ≥ 1 with no artifacts or
 *      enchantments in play). `selectTargets` rejects an empty array, so the
 *      submission is confirm-ONLY; declaring `confirmTargets: false` sent no
 *      mutation at all, left the `PendingTarget` live, and the next
 *      `tapForPayment` threw against an expected input of `"target"`.
 *    - **max chosen** — the last pick already auto-finalized the selection
 *      (`applyOneTargetSelection` → `advanceTargetGroupOrFinalize`), so a
 *      confirm afterwards throws "No target selection in progress".
 *
 *  Both stranded the announcement at an owed `"target"` input of ANNOUNCED
 *  origin, which the owed-target gate is fail-closed against by design, so the
 *  Bot answered `no-move` and the liveness ladder span cast → cancel → re-cast.
 *
 *  Assumes the executor submits no per-target divide `amount` (it does not), so
 *  CR 601.2d's budget-spent auto-finalize cannot fire mid-batch; only the count
 *  cap `announcedTargetCount` already applies is in play. */
function announcedTargetsNeedConfirm(
    lastReq: TargetRequirement | undefined,
    lastGroupSize: number,
    chosenX: number | undefined,
    announcement?: TargetCountAnnouncement
): boolean {
    const count = announcedTargetCount(lastReq, chosenX, { announcement });
    // No selection is opened at all — nothing to confirm.
    if (count === undefined) return false;
    return !pendingTargetCountMaxReached(count, lastGroupSize);
}

/** CR 601.2c — the announcement the Bot's enumerator reads a group's count
 *  against: the announcing player, the announced card, the earlier groups'
 *  picks. Mirrors the server's `advanceTargetGroupOrFinalize` reading. */
function announcementOf(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    priorTargets: readonly TargetSelection[]
): TargetCountAnnouncement {
    return {
        state,
        controllerId: player.id,
        sourceInstanceId: card.id,
        priorTargets,
    };
}

/** Whether a group's count is bounded by a text-defined quantity
 *  (`TargetCountQuantity`) — the one count shape whose width depends on the
 *  earlier groups' picks, so its tuples are enumerated per prefix. */
function hasTextDefinedMax(req: TargetRequirement | undefined): boolean {
    const count = req?.count;
    return (
        typeof count === "object" &&
        typeof count.max === "object" &&
        count.max !== null
    );
}

// Exported for a direct unit test (issue #2365) — proof that the bot's
// per-requirement count resolution no longer lets an unresolved `"X"` reach
// `enumerateTargetTuples`'s `for (let size = min; size <= max; size++)` loop
// below it, where `size <= "X"` used to coerce to `NaN` (always false) and
// silently drop every non-empty tuple instead of erroring.
export function targetCount(
    req: TargetRequirement,
    chosenX: number | undefined,
    announcement?: TargetCountAnnouncement
): {
    min: number;
    max: number;
} {
    // Single shared resolver (issue #2365) — this used to re-derive the
    // literal `"X"` case inline and fall through `req.count.max ?? min` for
    // the object form, which passed an unresolved `"X"` string straight
    // through for an `{ min, max: "X" }` "up to X" range.
    const resolved = resolveTargetRequirementCount(req.count, chosenX, {
        announcement,
    });
    if (typeof resolved === "number") return { min: resolved, max: resolved };
    return { min: resolved.min, max: resolved.max ?? resolved.min };
}

/** Every ORDERING of `items`, capped at {@link MAX_COMBINATIONS}. Used only
 *  for a target group whose announced slots receive DIFFERENT halves of the
 *  effect (CR 601.2c, issue #4193) — see `orderedSlots` on
 *  {@link enumerateTargetTuples}. */
function permutations<T>(items: T[]): T[][] {
    const out: T[][] = [];
    const walk = (acc: T[], rest: T[]) => {
        if (out.length >= MAX_COMBINATIONS) return;
        if (rest.length === 0) {
            out.push(acc.slice());
            return;
        }
        for (let i = 0; i < rest.length; i++) {
            acc.push(rest[i]);
            walk(acc, rest.slice(0, i).concat(rest.slice(i + 1)));
            acc.pop();
        }
    };
    walk([], items);
    return out;
}

/** CR 601.2c (issue #4193) — which of an announcement's groups have slots that
 *  receive DIFFERENT halves of the effect, index-aligned with `groups`, or
 *  `undefined` when none do (every card but Jilt today, and the shape that
 *  leaves {@link enumerateTargetGroupTuples} on its cheaper combination path).
 *
 *  A group's slot window is `[offset, offset + count)` in the FLAT announced
 *  list the script reads positionally, so the offsets are accumulated left to
 *  right. A variable-count group does not decide its own width until its picks
 *  are in, so it and everything after it are left unordered — fail-closed, and
 *  vacuous in practice: an ordered group only exists on the count-widening
 *  kicked announcement (CR 702.33g), which is always a card's sole group. */
function orderedGroupFlags(
    effects: readonly EffectOp[] | undefined,
    groups: (TargetRequirement | undefined)[],
    chosenX: number | undefined
): boolean[] | undefined {
    if (!effects) return undefined;
    const flags: boolean[] = [];
    let offset = 0;
    let ordered = false;
    for (let i = 0; i < groups.length; i++) {
        const req = groups[i];
        if (!req) {
            flags.push(false);
            continue;
        }
        const resolved = resolveTargetRequirementCount(req.count, chosenX);
        if (typeof resolved !== "number") break;
        const differs = announcedTargetSlotsDiffer(effects, offset, resolved);
        flags.push(differs);
        ordered ||= differs;
        offset += resolved;
    }
    return ordered ? flags : undefined;
}

/** CR 601.2c — a spell group with no printed maximum and no divide budget
 *  ("any number of target spells"). */
function isOpenEndedSpellGroup(req: TargetRequirement): boolean {
    return (
        req.type === "spell" &&
        typeof req.count === "object" &&
        req.count.max === undefined &&
        req.divideAsChosen === undefined
    );
}

/** Every legal target tuple for one (mode) requirement at a chosen X. Returns
 *  `[[]]` (the empty tuple) when the requirement is absent or satisfiable with
 *  zero targets, so a no-target cast is always represented.
 *
 *  `orderedSlots` (CR 601.2c, issue #4193) says the group's announced slots
 *  receive DIFFERENT halves of the effect, so WHICH pick lands in which slot
 *  is a decision, not bookkeeping: kicked Jilt returns slot 0 to its owner's
 *  hand and burns slot 1, so `[big, small]` and `[small, big]` are two
 *  different spells. `combinations` emits each SET once, in board order, which
 *  meant the Bot could only ever announce one of the two and never scored the
 *  other — the "Move that was never enumerated" shape, not an evaluation gap.
 *  Every other group stays on combinations: for a symmetric group the
 *  orderings are the same spell, so permuting would only multiply the move set
 *  against the `MAX_COMBINATIONS` cap. */
function enumerateTargetTuples(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    req: TargetRequirement | undefined,
    chosenX: number | undefined,
    orderedSlots: boolean = false,
    priorTargets: readonly TargetSelection[] = []
): TargetSelection[][] {
    if (!req) return [[]];
    // CR 601.2c — the announcement a text-defined count bound is read against:
    // the server reads it when its walk reaches this group, over the picks
    // the earlier groups made.
    const announcement = announcementOf(state, player, card, priorTargets);
    // CR 612.6 — a color-targeted requirement follows the source's active
    // color-word changes (Sleight of Mind on a Circle of Protection retargets
    // its "<color> source of your choice" to the new color).
    const effReq =
        req.colorFilter !== undefined
            ? {
                  ...req,
                  colorFilter: substituteColorFilter(card, req.colorFilter),
              }
            : req;
    const legal = getLegalTargets(
        state,
        effReq,
        // moves.ts enumerates legal targets for casting a spell from hand, so
        // the source is always a spell (vs an activated ability). The bot
        // enumerator reads the SAME gate the human path does.
        targetingSourceFromCard(card, true),
        player.id,
        chosenX
    );
    // CR 601.2c / 601.2d — when the ANNOUNCEMENT opens no target selection at
    // all, the only tuple is the empty one. `targetCount` below sees the count
    // alone, so it misses the zero DIVIDE BUDGET case (#2905 review, item 2):
    // Spoils of War / Meteor Shower at X = 0 carry `count: { min: 1 }`, which
    // resolves to a 1-target tuple, while `announceCast` sets
    // `requiresTargets = false` and opens nothing. The executor's
    // `selectTargets` is gated on the tuple being non-empty rather than on
    // `confirmTargets`, so it fired against no selection and threw — the same
    // freeze this issue is about, reached through the count rather than the
    // confirm.
    if (announcedTargetCount(effReq, chosenX, { announcement }) === undefined) {
        return [[]];
    }
    const { min, max: countMax } = targetCount(effReq, chosenX, announcement);
    // CR 601.2c — "any number of target spells": an open-ended spell group
    // may name any subset of the legal spells, so every size up to them is a
    // move. Read at the minimum alone it offered only the empty announcement.
    // Open-ended groups on other objects stay at their minimum (the stack is
    // small; a battlefield subset sweep is not).
    const max = isOpenEndedSpellGroup(effReq) ? legal.length : countMax;
    if (max === 0) return [[]];

    const canonicalOrder = canonicalTargetOrderer(state, player.id);
    const tuples: TargetSelection[][] = [];
    for (let size = min; size <= max; size++) {
        if (size === 0) {
            tuples.push([]);
            continue;
        }
        const comboList = combinations(legal, size);
        for (let i = 0; i < comboList.length; i++) {
            const combo = comboList[i];
            // CR 601.2c (issue #1104) — a `sameController`-constrained
            // requirement's per-candidate legality is unconstrained in
            // isolation (checked by `getLegalTargets` above, correctly:
            // nothing to compare against for a lone candidate); the
            // constraint is COMBINATORIAL — every permanent in the combo
            // must share one live controller. `combinations` has no notion
            // of that relation, so it's enforced as a post-filter here,
            // mirroring the single-authority check `selectTarget` runs
            // per-pick (`sameControllerDescriptor`, `gre/targetFilters.ts`).
            if (!comboMeetsControllerRelation(state, effReq, combo)) continue;
            // CR 601.2c (issue #4193) — an ordered group's arrangements are
            // different announcements of the same spell, so each is its own
            // Move. A size-1 group allocates nothing extra. A symmetric group
            // is ONE announcement, arranged in the canonical frame (issue
            // #11151): `combinations` follows the board walk — absolute seat,
            // zone position — so two builds of one position announced the
            // same set in two orders and keyed apart.
            const arrangementList =
                combo.length <= 1
                    ? [combo]
                    : orderedSlots
                      ? permutations(combo)
                      : [canonicalOrder(combo)];
            for (let j = 0; j < arrangementList.length; j++) {
                const arrangement = arrangementList[j];
                tuples.push(arrangement);
                if (tuples.length >= MAX_COMBINATIONS) return tuples;
            }
        }
    }
    // A spell that requires ≥1 target but has none stays castable only when the
    // requirement is optional (min 0); otherwise getLegalActions wouldn't have
    // offered "cast". Guard anyway so we never emit an unfulfillable move.
    return tuples.length > 0 ? tuples : min === 0 ? [[]] : [];
}

/** CR 601.2c — every legal target tuple across ALL of a cast's independent
 *  target GROUPS (the primary requirement plus each
 *  `additionalTargetRequirements` entry, card- or mode-level), as the FLAT
 *  concatenation the rest of the pipeline expects.
 *
 *  Flat is the authoritative shape, not a convenience: `finalizeTargetSelection`
 *  (`game.ts`) commits `[...priorSelected, ...selected]` onto the stack item in
 *  declaration order, and an Effect Script reads groups positionally off that
 *  one list (`{ target: 0 }` = the artifact, `{ target: 1 }` = the enchantment
 *  for Hull Breach's third mode). Producing the same flat list here means both
 *  the executor (one batched `selectTargets`) and the in-search appliers — which
 *  copy `move.targets` straight onto the stack item — get the complete
 *  announcement, so mode `both` no longer evaluates identically to mode
 *  `artifact` in the tree.
 *
 *  Groups are enumerated independently against the SAME pre-cast board the
 *  server validates each group against in `announceCast`, and the cartesian
 *  product is capped at `MAX_COMBINATIONS`. An empty group list, or one whose
 *  requirements are all absent/zero-count, yields the single empty tuple.
 *
 *  Each tuple carries `lastGroupSize` — how many of its targets belong to the
 *  LAST group (issue #2870). The flat list alone cannot answer that, and the
 *  last group is the only one whose fill level decides whether the
 *  announcement rests for a `confirmTargets` (`announcedTargetsNeedConfirm`);
 *  deriving it from `targets.length` treats a multi-group cast's fixed prefix
 *  as if it filled the variable group.
 *
 *  `modeInstances` (ADR 0094, issue #2265) describes an announcement of
 *  several mode instances: `count` is how many were chosen and
 *  `groupInstances` tags each group with the instance that owns it. Each tuple
 *  then also carries `modeTargetCounts` — ONE span per chosen instance, a
 *  targetless instance included (the server seeds `chosenModeIds.map(() =>
 *  0)`; a shorter list makes `modeInstances` throw at resolution) — the per-instance spans the server's
 *  target walk tallies — and "another target" (CR 115.3) excludes only the
 *  picks of the group's OWN instance: CR 700.2d lets a different instance
 *  choose the same object (`priorTargetsOfSameModeInstance`, the walk's rule). */
function enumerateTargetGroupTuples(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    groups: (TargetRequirement | undefined)[],
    chosenX: number | undefined,
    modeInstances?: { count: number; groupInstances: readonly number[] },
    orderedGroups?: readonly boolean[]
): {
    targets: TargetSelection[];
    lastGroupSize: number;
    lastGroupPrior: readonly TargetSelection[];
    modeTargetCounts?: number[];
}[] {
    type Tuple = {
        targets: TargetSelection[];
        lastGroupSize: number;
        /** The earlier picks the LAST group's count was read over — its own
         *  mode instance's, as the server's walk reads them (CR 601.2c). */
        lastGroupPrior: readonly TargetSelection[];
        modeTargetCounts?: number[];
    };
    const groupInstances = modeInstances?.groupInstances;
    // CR 601.2c (issue #3805) — the Flagbearer-style requirements binding this
    // chooser. Empty on every ordinary board, and everything below it is then
    // dead weight the `length === 0` guards skip: one battlefield walk is the
    // whole cost of the rule for a game that never sees one.
    const choiceRequirements = activeTargetChoiceRequirements(state, player.id);
    const choiceSource = targetingSourceFromCard(card, true);
    /** Can a group AFTER `g` still take an object the requirement wants? The
     *  Bot-side mirror of `deferrableSlots` (`targetChoiceRequirements.ts`) —
     *  the server lets the chooser defer past this group exactly when one can. */
    const canSatisfyAfter = (g: number): boolean =>
        groups
            .slice(g + 1)
            .some((req) =>
                requirementGroupCanSatisfy(
                    state,
                    choiceRequirements,
                    req,
                    choiceSource,
                    player.id,
                    chosenX,
                    "later"
                )
            );
    let acc: Tuple[] = [
        {
            targets: [],
            lastGroupSize: 0,
            lastGroupPrior: [],
            ...(modeInstances
                ? {
                      modeTargetCounts: new Array<number>(
                          modeInstances.count
                      ).fill(0),
                  }
                : {}),
        },
    ];
    for (let g = 0; g < groups.length; g++) {
        const req = groups[g];
        const tuplesAfter = (prior: readonly TargetSelection[]) =>
            enumerateTargetTuples(
                state,
                player,
                card,
                req,
                chosenX,
                orderedGroups?.[g] ?? false,
                prior
            );
        // CR 601.2c — a text-defined bound is read over the earlier groups'
        // picks, so its tuples differ per prefix; every other group's are
        // the same for all of them and are enumerated once.
        const sharedTuples = hasTextDefinedMax(req)
            ? undefined
            : tuplesAfter([]);
        // CR 601.2c — a group with no legal way to be filled makes the whole
        // announcement illegal (`announceCast` throws "Not enough legal
        // targets"), so the cast is not a move at all.
        if (sharedTuples?.length === 0) return [];
        // CR 601.2c — this group's own share of the requirement: whether its
        // legal set can answer one at all ("if able"), how many of its slots
        // the chooser is FORCED to fill (the deferral window inside the
        // group), and whether a later group could take the satisfier instead.
        const groupCanSatisfy = requirementGroupCanSatisfy(
            state,
            choiceRequirements,
            req,
            choiceSource,
            player.id,
            chosenX,
            "here"
        );
        const laterCanSatisfy =
            choiceRequirements.length > 0 && canSatisfyAfter(g);
        const groupMinSlots = req ? targetCount(req, chosenX).min : 0;
        const instance = groupInstances?.[g];
        const next: Tuple[] = [];
        const prefixList = acc;
        for (let i = 0; i < prefixList.length; i++) {
            const prefix = prefixList[i];
            // The picks "another target" may exclude: every earlier pick, or
            // with mode instances only the trailing span this group's own
            // instance has filled so far (instances fill in printed order).
            const priorPicks =
                instance !== undefined && prefix.modeTargetCounts
                    ? prefix.targets.slice(
                          prefix.targets.length -
                              prefix.modeTargetCounts[instance]
                      )
                    : prefix.targets;
            const tupleList = sharedTuples ?? tuplesAfter(priorPicks);
            for (let j = 0; j < tupleList.length; j++) {
                const tuple = tupleList[j];
                // CR 115.3 "another target" (issue #3236) — the group may not
                // re-pick a permanent an earlier group chose; the engine lowers
                // the same directive into `excludeInstanceIds` when the walk
                // reaches this group (`excludingPriorTargets`, `game.ts`).
                if (
                    req?.excludePriorTargets &&
                    tuple.some(
                        (t) =>
                            t.type === "permanent" &&
                            priorPicks.some(
                                (p) => p.type === "permanent" && p.id === t.id
                            )
                    )
                ) {
                    continue;
                }
                // CR 601.2c + CR 404.1 (issue #2912) — "cards from target
                // player's graveyard": every card must sit in the graveyard of
                // the player an earlier group announced; the engine lowers the
                // same directive into `zoneOwnerId` when the walk reaches this
                // group (`zoneOwnedByPriorPlayerTarget`, `game.ts`).
                if (req?.zoneOwnerOfPriorPlayerTarget) {
                    const owner = priorPicks.find((p) => p.type === "player");
                    if (
                        tuple.some(
                            (t) =>
                                t.type === "graveyard-card" &&
                                t.playerId !== owner?.id
                        )
                    ) {
                        continue;
                    }
                }
                // CR 601.2c + CR 404.1 (issue #7206) — "target artifact card in
                // THAT player's graveyard": every card must sit in the graveyard
                // of the CONTROLLER of the permanent an earlier group announced
                // (`zoneOwnedByPriorPlayerTarget`, which lowers the same
                // directive into `zoneOwnerId` when the walk reaches the group).
                if (req?.zoneOwnerOfPriorPermanentController) {
                    const perm = priorPicks.find((p) => p.type === "permanent");
                    const controller = perm
                        ? findPermanent(state, perm.id)?.controllerId
                        : undefined;
                    if (
                        tuple.some(
                            (t) =>
                                t.type === "graveyard-card" &&
                                (controller === undefined ||
                                    t.playerId !== controller)
                        )
                    ) {
                        continue;
                    }
                }
                // CR 601.2c + CR 110.2 (issue #11230) — "target creature THAT
                // player or that planeswalker's controller controls": every
                // permanent must be controlled by the player an earlier pick
                // names (`controlledByPriorTargetPlayer`, which lowers the same
                // directive into `controlledByPlayerId` when the walk reaches
                // the group). No such player fails closed, as the walk does.
                if (req?.controlledByPriorTarget) {
                    const named = playerNamedByPriorTarget(state, priorPicks);
                    if (
                        tuple.some(
                            (t) =>
                                t.type === "permanent" &&
                                (named === undefined ||
                                    findPermanent(state, t.id)?.controllerId !==
                                        named)
                        )
                    ) {
                        continue;
                    }
                }
                // CR 601.2c — the per-pick rule, read as a property of this
                // group's picks (`groupPicksObeyTargetChoice`). A tuple the
                // server would refuse half-way through is not a move.
                if (
                    choiceRequirements.length > 0 &&
                    !obeysTargetChoiceRequirements(
                        state,
                        choiceRequirements,
                        prefix.targets
                    ) &&
                    !groupPicksObeyTargetChoice(
                        state,
                        choiceRequirements,
                        tuple,
                        groupMinSlots,
                        {
                            canSatisfyHere: groupCanSatisfy,
                            canSatisfyLater: laterCanSatisfy,
                        }
                    )
                ) {
                    continue;
                }
                let modeTargetCounts = prefix.modeTargetCounts;
                if (modeTargetCounts && instance !== undefined) {
                    modeTargetCounts = modeTargetCounts.slice();
                    modeTargetCounts[instance] += tuple.length;
                }
                next.push({
                    targets: prefix.targets.concat(tuple),
                    lastGroupSize: tuple.length,
                    lastGroupPrior: priorPicks,
                    ...(modeTargetCounts ? { modeTargetCounts } : {}),
                });
                if (next.length >= MAX_COMBINATIONS) break;
            }
            if (next.length >= MAX_COMBINATIONS) break;
        }
        // Every tuple collided with an earlier group's pick — no legal way to
        // fill this group distinctly, so no legal announcement.
        if (next.length === 0) return [];
        acc = next;
    }
    // CR 601.2c — "if any effects say that an object must be chosen as a
    // target, the player chooses targets so that they obey the maximum
    // possible number of such effects" (Flagbearer). Applied to the WHOLE
    // announcement, which is the shape this function produces and the shape
    // the rule is written about; the server applies the same rule pick by
    // pick, so an announcement dropped here is one `selectTargets` would have
    // thrown on half-way through.
    return acc;
}

/** CR 601.2c — whether `combo` obeys the requirement's cross-slot controller
 *  relation: one shared controller (`sameController`), or no two targets under
 *  one player (`differentControllers`, issue #14048). A requirement stating
 *  neither accepts any combo. */
function comboMeetsControllerRelation(
    state: GameState,
    requirement: Pick<
        TargetRequirement,
        "sameController" | "differentControllers"
    >,
    combo: TargetSelection[]
): boolean {
    if (requirement.sameController && !comboSharesController(state, combo))
        return false;
    const controllers = pickedControllerIdsFor(
        state,
        requirement.differentControllers,
        combo
    );
    return (
        controllers === undefined || new Set(controllers).size === combo.length
    );
}

/** CR 601.2c (issue #1104) — true iff every PERMANENT-type target in `combo`
 *  shares one live controllerId (Barrin's Spite's "two target creatures
 *  controlled by the same player"), and every GRAVEYARD-card target shares one
 *  graveyard owner (CR 404.1 — "from a single graveyard"). A combo of size
 *  ≤ 1, or one with no such members, trivially passes (nothing to compare). */
function comboSharesController(
    state: GameState,
    combo: TargetSelection[]
): boolean {
    let controllerId: string | undefined;
    let graveyardOwnerId: string | undefined;
    for (let i = 0; i < combo.length; i++) {
        const t = combo[i];
        if (t.type === "graveyard-card") {
            const owner = state.players.find((p) =>
                p.graveyard.some((c) => c.id === t.id)
            )?.id;
            if (owner === undefined) return false; // CR 608.2b — shouldn't happen
            if (graveyardOwnerId === undefined) graveyardOwnerId = owner;
            else if (graveyardOwnerId !== owner) return false;
            continue;
        }
        if (t.type !== "permanent") continue;
        let found: string | undefined;
        const pList = state.players;
        for (let j = 0; j < pList.length; j++) {
            const p = pList[j];
            const card = p.battlefield.find((c) => c.id === t.id);
            if (card) {
                found = card.controllerId;
                break;
            }
        }
        if (found === undefined) return false; // CR 608.2b — shouldn't happen
        if (controllerId === undefined) controllerId = found;
        else if (controllerId !== found) return false;
    }
    return true;
}

/** CR 603.3d / 115.7 / 707.10c (issue #2283) — every legal answer to the
 *  ENGINE-RAISED pending target selection `playerId` owes right now.
 *
 *  Returns `[]` when there is no such selection: no pending target, one owed to
 *  the OPPONENT, or one this player is mid-ANNOUNCING (a `"cast"` / `"ability"`
 *  continuation the executor drives atomically inside one cast/activation
 *  sequence — surfacing moves there would let a second decision interleave into
 *  a half-built announcement). The classification is
 *  `raisedPendingTargetOwedBy`, compile-time exhaustive over
 *  `PendingTarget["kind"]`.
 *
 *  Legality comes from the same `getLegalTargets` + lowered-requirement pair
 *  the accepting site (`applyOneTargetSelection`, `game.ts`) validates with, so
 *  an enumerated submission is one the server accepts — a rejected submission
 *  re-freezes the bot exactly as hard as no submission at all. */
export function enumerateRaisedTargetMoves(
    state: GameState,
    playerId: string
): Move[] {
    const pt = raisedPendingTargetOwedBy(state, playerId);
    if (!pt) return [];

    const already = pt.selected.length;
    const newlyLegal = getLegalTargets(
        state,
        requirementFromPendingTarget(pt),
        // CR 702.16b / 611 — protection and `cantBeTargeted` guards read the
        // source's live characteristics; the same helper the human path uses.
        pendingTargetingSource(state, pt.cardInstanceId, pt.kind),
        pendingTargetLegalityPlayer(state, pt, playerId),
        pt.chosenX,
        // CR 601.2c — objects already chosen under this requirement are
        // excluded by `getLegalTargets` itself (the single authority).
        pt.selected
    );
    // CR 115.7d / 707.10c — a current target may stay even if illegal by now.
    const kept = keepableTargets(state, pt);
    const legal = newlyLegal.concat(
        kept.filter((t) => !isAlreadySelectedTarget(t, newlyLegal))
    );
    const isKept = (t: TargetSelection) => isAlreadySelectedTarget(t, kept);

    const minTotal = typeof pt.count === "number" ? pt.count : pt.count.min;
    const rawMax =
        typeof pt.count === "number"
            ? pt.count
            : (pt.count.max ?? already + legal.length);
    // CR 601.2d — a divide-as-you-choose selection can never have more targets
    // than points to divide (each target must receive at least 1).
    const budgetMax =
        pt.divideTotal !== undefined
            ? pt.divideTotal
            : Number.POSITIVE_INFINITY;
    const maxTotal = Math.min(rawMax, budgetMax, already + legal.length);

    const lo = Math.max(0, minTotal - already);
    const hi = maxTotal - already;
    if (hi < lo) return [];

    const moves: Move[] = [];
    for (let size = lo; size <= hi; size++) {
        const total = already + size;
        // CR 601.2c — a fixed-N selection auto-finalizes on the last pick, so
        // confirming it afterwards hits "No target selection in progress".
        const confirmTargets = !pendingTargetCountMaxReached(pt.count, total);
        if (size === 0) {
            // "Up to N" declined. `selectTargets` rejects an empty array, so
            // this submission is confirm-only — and it is legal only when the
            // selection can actually rest at zero.
            if (confirmTargets) {
                moves.push({
                    kind: "submit-target",
                    targets: [],
                    confirmTargets,
                });
            }
            continue;
        }
        const comboList = combinations(legal, size);
        for (let i = 0; i < comboList.length; i++) {
            const combo = comboList[i];
            // CR 601.2c (issue #1104) — `sameController` is a COMBINATORIAL
            // constraint `getLegalTargets` cannot see per-candidate; mirror the
            // post-filter `enumerateTargetTuples` applies for casts.
            // Targets all left unchanged owe it nothing (CR 115.7d).
            if (
                !combo.every(isKept) &&
                !comboMeetsControllerRelation(state, pt, combo)
            ) {
                continue;
            }
            moves.push({
                kind: "submit-target",
                targets: combo,
                confirmTargets,
            });
            if (moves.length >= MAX_COMBINATIONS) return moves;
        }
    }
    // CR 601.2c does NOT reach here: this enumerator answers only RAISED
    // selections (`raisedPendingTargetOwedBy` — a trigger choosing its targets,
    // a retarget), and the rule binds a player "choosing targets as part of
    // casting a spell or activating an ability". The announcement path is
    // `enumerateTargetGroupTuples`, which does apply it.
    return moves;
}

/** Every legal `cast-spell` Move for ONE card out of ONE zone, priced through
 *  `castRawManaCost` (the single cost authority every real commit site reads).
 *
 *  Exported for `gre/ai/choiceCandidates.ts` (issue #2983). Both reflexive
 *  cast windows are choice NODES: the Madness window (CR 702.35a) and the
 *  Rebound window (CR 702.88a). Their candidates come from a generator rather
 *  than from this module's own priority-window walk, and it must offer the SAME
 *  cast, at the SAME price, this function would. Calling it is what makes that
 *  true by construction instead of by review; the codebase already carries two
 *  hand-rolled reimplementations of "build a cast" (issue #2473) and a third
 *  is exactly what this export exists to avoid.
 *
 *  The resulting import cycle (`moves` → `choiceCandidates` → `moves`) is safe:
 *  this is a hoisted function DECLARATION referenced only from inside a
 *  function body over there, so neither module reads the other's bindings while
 *  it initialises. `cast-window-choice.bot.test.ts` covers it. */
export function enumerateCastMoves(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    /** CR 118.9-analog / 119.4 (issue #2398, Bolas's Citadel) — when set, this
     *  cast pays NO mana at all and instead pays this much life, because the
     *  permission that supplied it replaces the whole mana cost
     *  (`libraryTopCastLifeCost`, gre/rules.ts — the same single authority the
     *  server's commit sites read, so the enumerated Move and the mutation
     *  charge the identical amount). Absent for every ordinary cast. */
    opts?: {
        lifeInsteadOfMana?: number;
        castFromZone?: CastFromZone;
        /** CR 601.2b / 118.9 (issue #7525) — a library-top cast announced
         *  under a permission that KEEPS the mana cost although another
         *  covering one replaces it: priced at the printed cost, never `{}`. */
        declineManaCostReplacement?: true;
        /** Issue #2265 — receives every mode combination whose moves hit
         *  `modeCombinationBudget`. */
        onTruncated?: (t: ModeCombinationTruncation) => void;
    }
): Move[] {
    const castFromZone = opts?.castFromZone ?? "hand";
    // CR 118.9 / 601.3 — a board `cast-permission` static (Aluren) offers this
    // cast a zero-mana ALTERNATIVE cost. It is a real, separately-valued line
    // for the Bot, not a discount on the printed one: it costs no mana at all
    // and (with `asThoughFlash`) can be taken at instant speed, so the search
    // must be able to choose it against the printed cast rather than inherit
    // one of the two. Enumerated by re-entering the SAME builder with the cost
    // replaced — so modes, kickers, buyback, additional-cost legs, X and target
    // groups are all the machinery the printed branch already has, never a
    // parallel copy that can drift (the `lifeInsteadOfMana` precedent).
    //
    // CR 709.3 / 118.9a (ADR 0121) — for a SPLIT card each alternative is ONE
    // half's free cast (`castPermissionAltCosts` carries the half in its id),
    // and the re-entered builder enumerates exactly that half: its own
    // targets, no mana. A bare permission id would name neither half.
    const permissionMoves = castPermissionAltCosts(
        state,
        player.id,
        card,
        castFromZone
    ).flatMap((alt) =>
        enumerateCastMovesFromZone(state, player, card, {
            ...opts,
            chosenAltCost: alt,
        }).map((m) =>
            m.kind === "cast-spell" ? { ...m, alternativeCostId: alt.id } : m
        )
    );
    // CR 601.3c / 118.9b — when the permission is the ONLY thing licensing the
    // cast right now, its alternative cost is MANDATORY (`announceCast` rejects
    // a paid announcement outright). Enumerating the printed-cost variants here
    // would hand the executor a Move the mutation refuses — the #2283/#2284
    // bot-freeze class — so they are dropped, not merely deprioritised.
    //
    // CR 709.3a — a split card has no printed cast to ask this of: each half
    // answers for itself in the independent-options loop.
    const permissionRequired =
        offersPrintedCast(
            tryGetDefinition((card.card as { id?: string }).id ?? "") ??
                undefined
        ) && castPermissionRequiredFor(state, player.id, card, castFromZone);
    const printedMoves = permissionRequired
        ? []
        : enumerateCastMovesFromZone(state, player, card, opts);
    // CR 118.9 / 702.74a (issue #4900) — the card's OWN alternative costs
    // (`alternativeCosts[]`, Evoke): Force of Will's and Solitude's pitch,
    // Mulldrifter's cheaper evoke. Re-entered through the same builder as the
    // permission casts above, priced at the alternative cost's MANA leg, so a
    // card whose printed cost the Bot cannot afford — the situation a pitch
    // cost exists for — still enumerates its cast. Before this the printed
    // loop was the only way in, and a zero-land Solitude offered only `pass`.
    const ownAltMoves = permissionRequired
        ? []
        : searchPayableOwnAlternativeCosts(
              state,
              player,
              card,
              castFromZone,
              opts?.lifeInsteadOfMana
          ).flatMap((alt) =>
              enumerateCastMovesFromZone(state, player, card, {
                  ...opts,
                  chosenAltCost: alt,
              })
                  // Bot-only prune (issue #4900 review) — a pitch that
                  // DECLINES every target of an "up to" spell (Force of
                  // Vigor with nothing to destroy) trades its cards for
                  // nothing; offered anyway it dilutes every line's mean the
                  // way a target-less evoke does (`evokeCastIsWasteful`).
                  .filter(
                      (m) =>
                          m.kind !== "cast-spell" ||
                          m.targets.length > 0 ||
                          !castDefinitionHasSpellTarget(card)
                  )
                  // Issue #4935 review — a permanent leg beside a NON-EMPTY tap
                  // plan (a cost tax on the alternative cost: Thalia) fails
                  // closed. The search charges the leg after the taps, and a
                  // tapped land splits a pool of interchangeable victims
                  // (`identityKey`), so it would re-plan victims the server
                  // auto-resolved before the taps and drop the cast.
                  // CR 702.119a — emerge is exempt: its victim is NAMED on
                  // the Move whenever the server would park for it, and a
                  // named victim replaces the sandbox's own post-tap
                  // auto-resolve (`applyAlternativeCostPermanentLegForSearch`),
                  // so the taps cannot re-plan it. A leg that takes only
                  // tapped permanents (CR 702.188a, web-slinging) is exempt
                  // too: no victim is in the tap plan, and an auto-resolved
                  // one travels as `announcedSacrificeIds`.
                  .filter(
                      (m) =>
                          m.kind !== "cast-spell" ||
                          !alt.permanent ||
                          m.tapPlan.length === 0 ||
                          altCostPermanentLegSparesTapPlan(alt) ||
                          isEmergeAlternativeCost(
                              tryGetDefinition(
                                  (card.card as { id?: string }).id ?? ""
                              ) ?? undefined,
                              alt
                          )
                  )
                  .map((m) =>
                      m.kind === "cast-spell"
                          ? { ...m, alternativeCostId: alt.id }
                          : m
                  )
          );
    const moves = withPermissionCostLegs(
        printedMoves.concat(ownAltMoves, permissionMoves),
        state,
        player,
        card
    );
    if (castFromZone === "hand") return moves;
    // Stamp the zone once, here, rather than at each of the four `moves.push`
    // sites below (printed cost, bestow, morph, dash) — a new cast variant
    // cannot forget it.
    return moves.map((m) =>
        m.kind === "cast-spell" ? { ...m, castFromZone } : m
    );
}

/** CR 118.9 / 702.74a (issue #4900) — the card's OWN alternative costs
 *  (`alternativeCosts[]` and Evoke) the search can both ENUMERATE and PAY, out
 *  of the affordable list every cast-option surface reads
 *  (`affordableAlternativeCosts`, which already checks the condition, life and
 *  hand legs). The other rows of that list — bestow, dash, warp, overload,
 *  morph, Adventure, split — have their own branches in
 *  `enumerateCastMovesFromZone`, and the board permissions theirs in
 *  `enumerateCastMoves`.
 *
 *  A PERMANENT leg (Fireblast's "sacrifice two Mountains", Daze's "return an
 *  Island") rides on the Move as `castCostPicks.sacrificeIds`
 *  (`planCastCostPicks`), the way the additional-cost parks do.
 *
 *  Fail CLOSED on the shapes the search cannot pay yet:
 *   - a PERMANENT leg beside a MANA leg — the tap plan is priced without
 *     knowing which permanents the leg gives up, so it could tap a land the
 *     same Move sacrifices. Two shapes are exempt: emerge, whose victim is
 *     named, and a leg that takes only TAPPED permanents
 *     (`altCostPermanentLegSparesTapPlan`, CR 702.188a web-slinging);
 *   - an ENERGY leg — no shipped alternative cost carries one.
 *  Both are left unenumerated (dead for the Bot, never a freeze). A HYBRID pip
 *  in the MANA leg (the ECL evoke trio's `{G/U}{G/U}`) is enumerable: the
 *  tap plan prices it (`planManaPayment`).
 *
 *  Hand casts, and graveyard casts whose mechanism pays the mana cost (CR
 *  118.9a, issue #12195): any other zone is already priced by that zone's own
 *  alternative (flashback, escape, a permission — `castRawManaCost`), and CR
 *  118.9a forbids stacking a second one on it. */
function searchPayableOwnAlternativeCosts(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    castFromZone: CastFromZone,
    lifeInsteadOfMana: number | undefined
): AlternativeCost[] {
    if (lifeInsteadOfMana !== undefined) return [];
    // CR 118.9a (issue #12195) — out of the graveyard only under a mechanism
    // that pays "its mana cost" (retrace, jump-start, a permission): the SAME
    // authority the gate, `announceCast` and the client picker read. Flashback
    // / escape / harmonize ARE alternative costs and stack no second one; any
    // other zone is priced by its own permission.
    if (castFromZone === "graveyard") {
        const mechanism = graveyardCastMechanism(
            state,
            player,
            card,
            player.id
        );
        if (
            mechanism === undefined ||
            !graveyardMechanismKeepsManaCost(mechanism, card)
        ) {
            return [];
        }
    } else if (castFromZone !== "hand") {
        return [];
    }
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (!def || !offersPrintedCast(def)) return [];
    // The live cast merges every hand leg it owes — the alternative cost's
    // and an additional cost's discard — into ONE picker
    // (`buildCastHandCostChoice`), while the search charges the alternative
    // leg alone (`applyAlternativeCostHandLegForSearch`): the two could
    // charge different cards. No shipped card carries both, so fail closed.
    if (def.additionalCosts !== undefined) return [];
    const ownIds = new Set(
        (def.alternativeCosts ?? [])
            .concat(
                def.evoke ? [def.evoke] : [],
                def.emerge ? [def.emerge] : []
            )
            .map((a) => a.id)
    );
    if (ownIds.size === 0) return [];
    return affordableAlternativeCosts(state, player, card).filter(
        (a) =>
            ownIds.has(a.id) &&
            (a.permanent === undefined ||
                manaValue(a.mana) === 0 ||
                altCostPermanentLegSparesTapPlan(a) ||
                // CR 702.119a — emerge's mana leg IS priced against its
                // permanent leg: the Move names the victim and the tap plan
                // carries its reduction (`emergeReduction` below).
                isEmergeAlternativeCost(def, a)) &&
            (a.energy ?? 0) === 0 &&
            !(
                a.id === def.evoke?.id &&
                evokeCastIsWasteful(state, player, card, def)
            )
    );
}

/** Whether `card`'s definition announces a SPELL-level target group (the
 *  printed `targetRequirement` or a mode's), for the zero-target pitch prune
 *  in `enumerateCastMoves`. */
function castDefinitionHasSpellTarget(card: CardInstanceState): boolean {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    return (
        def?.targetRequirement !== undefined ||
        (def?.modes ?? []).some((m) => m.targetRequirement !== undefined)
    );
}

/** Bot-only prune (issue #4900, the #938 copy-on-ETB precedent) — an EVOKE
 *  cast is legal but strictly wasteful when none of the card's own triggered
 *  abilities can do anything: CR 702.74a sacrifices the permanent as it
 *  enters, so the cast trades the card (and a pitched one) for its ETB
 *  triggers alone, and a trigger whose every effect lands on a target does
 *  nothing with no legal target (Subtlety with no creature spell on the
 *  stack, Solitude with no other creature). Offered anyway, it is a strictly
 *  bad child at EVERY Bot decision node where the card sits in hand, and the
 *  tree's exploration of it drags every line's mean reward down (measured on
 *  the issue #4217 Snapcaster pair: −0.12 on all three root candidates).
 *
 *  Conservative, from card data alone: the cast is kept unless EVERY
 *  triggered ability other than the evoke sacrifice declares a single
 *  `targetRequirement`, no modes, and no legal target on the current board.
 *  A trigger with no target requirement (Grief-style "target opponent" always
 *  has one; a draw or a search has none) keeps the cast. CR legality is
 *  unchanged — this only constrains the Bot's move generation, never a
 *  human/server cast. */
function evokeCastIsWasteful(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: ExpandedCardDefinition
): boolean {
    const own = (def.triggeredAbilities ?? []).filter(
        (t) => t.id !== EVOKE_SACRIFICE_TRIGGER_ID
    );
    if (own.length === 0) return false;
    return own.every((t) => triggerHasNoLegalTarget(state, player, card, t));
}

/** CR 107.3a / 702.33a (issue #2141) — the candidate X values for a cast
 *  whose ONLY variable is a paid Kicker's `{X}`: `0..ceiling`, the ceiling
 *  priced over the whole cast cost (printed cost plus every paid Kicker) by
 *  {@link maxAffordableXOverCost}. How much one point of X costs is read off
 *  the same fold the tap plan uses (the cost at X = 1 minus the cost at
 *  X = 0), so a `{X}{X}` or Multikicker `{X}` leg needs no case of its own. */
function kickerXValues(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition,
    rawCost: ManaCost,
    kickerPayments: KickerPayments | undefined
): number[] {
    // CR 107.3a / 601.2h (issue #4506) — a Kicker whose `{X}` carries
    // `xSpendDistinctColors` (Emblazoned Golem) can't be priced at X = 1 the
    // way the generic branch below does: folding needs the caster's actual
    // colour PICK, which doesn't exist yet at enumeration time, and no fixed
    // per-unit generic cost exists to divide by (five Plains price X = 1 the
    // same as X = 5). Bound the ceiling directly from the board's reachable
    // DISTINCT colours instead — `maxAffordableDistinctColorX`, the same
    // greedy `enumerateCastMovesFromZone`'s own per-candidate colour pick
    // uses, so the two can't disagree about which X values are reachable.
    // CR 107.3 / 601.2b (issue #3248) — a paid Kicker's lower bound on X
    // ("X can't be 0", Thieving Skydiver): the same `paidKickersMinX` the
    // cast mutation enforces, so the Bot never enumerates an announcement
    // `announceCast` would refuse.
    const floor = paidKickersMinX(def, kickerPayments);
    const range = (ceiling: number) =>
        Array.from({ length: ceiling + 1 }, (_, i) => i).filter(
            (x) => x >= floor
        );
    if (paidKickersRequireDistinctColorX(def, kickerPayments)) {
        const fixed = normalizeManaCost(rawCost, { chosenX: 0 });
        foldKickerCosts(fixed, def, kickerPayments, 0);
        const ceiling = maxAffordableDistinctColorX(player, card, fixed, state);
        return range(ceiling);
    }
    const priced = (x: number) => {
        const cost = normalizeManaCost(rawCost, { chosenX: x });
        foldKickerCosts(cost, def, kickerPayments, x);
        return cost;
    };
    const fixed = priced(0);
    const total = (cost: Record<string, number>) =>
        Object.values(cost).reduce((sum, n) => sum + n, 0);
    const ceiling = maxAffordableXOverCost(
        player,
        card,
        fixed,
        total(priced(1)) - total(fixed),
        state
    );
    return range(ceiling);
}

/** CR 702.126a — the order an Improvise cast taps its artifacts in: every
 *  artifact pays the same {1}, so the ones that cost the caster least go
 *  first — a non-creature artifact before a creature (a tapped creature can
 *  neither attack nor block), then the lowest-power creature. Stable, so a
 *  board of identical artifacts keeps battlefield order. */
function improviseTapOrder(
    state: GameState,
    artifacts: CardInstanceState[]
): CardInstanceState[] {
    const cost = (a: CardInstanceState) =>
        isCreature(a) ? 1 + Math.max(0, getEffectivePower(state, a)) : 0;
    return artifacts
        .map((a, i) => ({ a, i, c: cost(a) }))
        .sort((x, y) => x.c - y.c || x.i - y.i)
        .map(({ a }) => a);
}

/** CR 601.2b — a permission's additional cost is owed by EVERY way of casting
 *  the card under it (dash, overload, an alternative cost): each Move that
 *  names no leg yet becomes one per payable leg, or `announceCast` refuses it. */
function withPermissionCostLegs(
    moves: Move[],
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): Move[] {
    const printed = tryGetDefinition((card.card as { id?: string }).id ?? "");
    // CR 601.3e — two faces may ride two permissions, so the cost is asked per
    // announcement; many Moves share one.
    const owedBy = new Map<
        string | undefined,
        | {
              legs: ReturnType<typeof payableAdditionalCostLegs> | undefined;
              life: number;
          }
        | undefined
    >();
    const owedFor = (alternativeCostId: string | undefined) => {
        if (!owedBy.has(alternativeCostId)) {
            const announced = { alternativeCostId };
            const def = withPermissionCosts(
                state,
                player.id,
                card,
                printed,
                announced
            );
            const owesLeg = additionalCostLegs(def?.additionalCosts).length > 0;
            owedBy.set(
                alternativeCostId,
                def === printed
                    ? undefined
                    : {
                          legs: owesLeg
                              ? payableAdditionalCostLegs(
                                    player,
                                    def?.additionalCosts,
                                    card.id
                                )
                              : undefined,
                          // CR 119.4 — a permission's life with no leg to ride
                          // on (the search charges a chosen leg's life by its
                          // id) joins the Move's own life payment.
                          life: permissionAdditionalLife(
                              state,
                              player.id,
                              card,
                              announced
                          ),
                      }
            );
        }
        return owedBy.get(alternativeCostId);
    };
    return moves.flatMap((move): Move[] => {
        if (
            move.kind !== "cast-spell" ||
            move.additionalCostLegId !== undefined
        )
            return [move];
        const owed = owedFor(move.alternativeCostId);
        if (owed === undefined) return [move];
        const { legs, life } = owed;
        if (legs)
            return legs.map((leg) => ({
                ...move,
                additionalCostLegId: leg.id,
            }));
        const payLife = (move.payLife ?? 0) + life;
        if (payLife > player.life) return [];
        return [payLife > 0 ? { ...move, payLife } : move];
    });
}

function enumerateCastMovesFromZone(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    opts?: {
        lifeInsteadOfMana?: number;
        castFromZone?: CastFromZone;
        /** CR 601.2b / 118.9 (issue #7525) — a library-top cast announced
         *  under a permission that KEEPS the mana cost although another
         *  covering one replaces it: priced at the printed cost, never `{}`. */
        declineManaCostReplacement?: true;
        /** CR 118.9 — this pass prices the cast under ONE chosen alternative
         *  cost: a board permission's free cast (`castPermissionAltCosts`,
         *  no mana leg) or the card's own (`alternativeCosts[]` / Evoke, issue
         *  #4900). The mana cost is replaced by the alternative's mana leg (or
         *  nothing), its life leg joins `payLife`, and no OTHER alternative
         *  cost may ride along (CR 118.9a — only one alternative cost per
         *  spell), so the bestow / morph / dash / warp / overload / Adventure /
         *  split branches below are skipped for it. The caller stamps the id
         *  onto every Move this pass returns. */
        chosenAltCost?: AlternativeCost;
        onTruncated?: (t: ModeCombinationTruncation) => void;
    }
): Move[] {
    const cardId = (card.card as { id?: string }).id;
    // CR 702.47a (issue #2394) — the splice seam, the same one `announceCast`
    // and `finalizeTargetSelection` call at their own definition lookups: the
    // definition this enumerator prices carries one synthesized cost entry per
    // splice-eligible card in the caster's hand, so `enumerateKickerVariants`
    // makes each reveal a Move axis and `foldKickerCosts` charges its mana.
    // Without it the Bot would never enumerate a splice at all — the kind of
    // gap no suite reds, it just leaves the mechanic invisible to the AI.
    const def = withPermissionCosts(
        state,
        player.id,
        card,
        spliceAugmentedDefinition(
            cardId ? tryGetDefinition(cardId) : undefined,
            player,
            card.id
        ),
        { alternativeCostId: opts?.chosenAltCost?.id }
    );
    const lifeInsteadOfMana = opts?.lifeInsteadOfMana;
    // CR 119.4 — a player may pay life only while their life total covers it.
    //
    // CR 709.3b (issue #3344) — for a SPLIT card the amount depends on WHICH
    // half is announced ("if you cast Assault, the resulting spell is a red
    // spell with a mana value of 1", CR 709.4b), and the caller can only
    // compute it for the card. So a split card skips this WHOLE-CARD refusal —
    // it has no printed cast for the refusal to be about (`offersPrintedCast`)
    // — and each half prices its own life in the independent-options loop at
    // the bottom of this function.
    //
    // CR 601.3e (issue #7526) — off the library top the refusal is per
    // announcement instead: an Adventure or morph cast licensed by a grant
    // that keeps the mana cost owes no life at all, so the library-top caller
    // drops each Move whose own life payment the caster cannot cover.
    // CR 607.2b — out of exile under a linked-exile permission, likewise: the
    // exile caller drops each Move whose own life payment is not covered.
    if (
        opts?.castFromZone !== "library" &&
        opts?.castFromZone !== "exile" &&
        lifeInsteadOfMana !== undefined &&
        player.life < lifeInsteadOfMana &&
        offersPrintedCast(
            tryGetDefinition((card.card as { id?: string }).id ?? "") ??
                undefined
        )
    ) {
        return [];
    }
    // CR 601.3 / 702.34a / 702.35a — what this cast actually PAYS from the zone
    // it comes from, through `castRawManaCost` (`gre/castCost.ts`), the ONE
    // authority the real commit paths read. Byte-identical to the previous
    // `getInstanceManaCost(card)` for a HAND cast — that is exactly what the
    // helper returns for `"hand"` — while a flashback cast now prices the
    // flashback cost, a madness cast the madness cost, and a waived exile /
    // graveyard grant nothing at all, instead of the printed cost none of them
    // pays. Before this the enumerator had no way to reach those costs at all:
    // the helper lived in `convex/game.ts`, which imports this module.
    const castFromZone: CastFromZone = opts?.castFromZone ?? "hand";
    const chosenAltCost = opts?.chosenAltCost;
    // CR 702.34a / 119.4 — the flashback cost's "Pay N life" leg (Deep
    // Analysis): priced through the one seam the server commit reads, and a
    // cast the caster's life cannot cover is not a legal move.
    const flashbackLife =
        chosenAltCost === undefined && lifeInsteadOfMana === undefined
            ? flashbackLifeCost(state, card, castFromZone)
            : 0;
    if (flashbackLife > 0 && player.life < flashbackLife) return [];
    const printedCost =
        chosenAltCost !== undefined
            ? (chosenAltCost.mana ?? {})
            : lifeInsteadOfMana !== undefined
              ? {}
              : (castRawManaCost(
                    state,
                    card,
                    castFromZone,
                    undefined,
                    opts?.declineManaCostReplacement
                ) ?? {});
    // CR 107.4e — a `{2/W}` pip is paid with its cheapest AFFORDABLE leg; the
    // Bot enumerates the cast with those legs folded into ordinary pips, and
    // none affordable means no cast, exactly as the castability gate decides.
    const rawCost = solveHybridGenericLegs(
        player,
        card,
        printedCost,
        undefined,
        state
    );
    if (rawCost === null) return [];

    // Bot-only prune (#938): a copy-on-ETB spell (Clone, Copy Artifact, Vesuvan
    // Doppelganger, Dance of Many) is a legal but strictly wasteful cast when no
    // permanent it could copy exists — it resolves into a do-nothing permanent
    // while spending its mana and a card. Skip enumerating the cast while NO
    // permanent on ANY battlefield matches the declarative `copySourceFilter`
    // (the copy is chosen "of any … on the battlefield", so all controllers
    // count). CR legality is unchanged — this only constrains the Bot's move
    // generation, never a human/server cast. Keyed off card data so the whole
    // copy-on-ETB class inherits the guard without a card-id allowlist.
    if (def?.copySourceFilter) {
        const hasCopySource = state.players.some((p) =>
            p.battlefield.some((c) =>
                // Layered view, not the raw instance: a `colors`/P-T clause on
                // a copy filter would otherwise fail CLOSED and silently
                // suppress the cast for the bot (issue #1209 — the same class
                // as the cost pre-checks below).
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    def.copySourceFilter!,
                    { supertypesOf: liveSupertypesOf }
                )
            )
        );
        if (!hasCopySource) return [];
    }

    // Modal spells (CR 700.2): one variant per mode, each with its own targets.
    //
    // CR 601.2c — a variant's target requirements are a LIST of independent
    // GROUPS, not a single requirement: the primary one plus every entry of
    // `additionalTargetRequirements` (Fumarole's "target creature and target
    // land"; Hull Breach's third mode, whose groups live on the MODE, issue
    // #1953). Reading only the primary requirement here enumerated a mode-3
    // Hull Breach with ONE target: `announceCast` then filled group 0, left the
    // enchantment group pending, and the executor's next `tapForPayment` threw
    // on `assertExpectedInput(expect: "priority")` — the Bot stalling on a move
    // it generated itself.
    //
    // Both `??` chains below are the SAME shape `announceCast` uses, checked
    // line by line against `game.ts`:
    //  - primary  ← `chosenMode?.targetRequirement ??
    //    castAdjustedTargetRequirement(cardDef, kickerPayments)`
    //    (game.ts `activeTargetRequirement`). `??`, NOT a ternary on `mode`:
    //    a modal card whose chosen MODE carries no requirement while the CARD
    //    does — Prismatic Ward, Chromatic Armor, Magical Hack, Phantasmal
    //    Terrain, Sleight of Mind, where `modes` are the as-enters colour /
    //    subtype pick and the target lives on the card — must still fall back
    //    to the card level. A ternary yielded `undefined` for every mode, so
    //    the Bot emitted one zero-target cast per colour and the executor's
    //    next `tapForPayment` threw the same `expect: "priority"` stall.
    //    `castAdjustedTargetRequirement` is mirrored here by
    //    `kickedTargetRequirement` (`gre/kicker.ts`) — a Kicker payment can no
    //    longer collapse to the base requirement (issue #2081): the fallback
    //    now reads whichever `kickerPayments` THIS variant actually pays.
    //  - extra    ← `chosenMode?.additionalTargetRequirements ??
    //    cardDef.additionalTargetRequirements ?? []` (game.ts
    //    `additionalRequirements`) — textually the same chain.
    const groupsFor = (
        mode?: {
            targetRequirement?: TargetRequirement;
            additionalTargetRequirements?: TargetRequirement[];
        },
        kickerPayments?: KickerPayments
    ): TargetRequirement[] => {
        const primary =
            mode?.targetRequirement ??
            (def ? kickedTargetRequirement(def, kickerPayments) : undefined);
        const extra =
            mode?.additionalTargetRequirements ??
            def?.additionalTargetRequirements ??
            [];
        // CR 702.33g / 601.2c (issue #4220) — a group announced only if the
        // spell was kicked (or its gift promised, CR 702.174m) belongs to
        // exactly the variants that PAY that cost. Same authority `announceCast` filters with, passed THIS
        // variant's payments: enumerating a gated group on an unkicked
        // variant hands the executor a `selectTargets` the mutation rejects
        // (it never opened that group), and omitting it on a kicked one
        // leaves the announcement half-filled and the next `tapForPayment`
        // throwing `assertExpectedInput(expect: "priority")` — the same
        // Bot-stalls-on-its-own-move shape Hull Breach's groups had.
        // CR 702.47d — a splice reveal's target groups follow the spell's
        // own, from the SAME list `announceCast` appends (`splicedTargetGroups`).
        return castAnnouncedTargetGroups(
            [primary].concat(extra),
            targetGatePaid(def, kickerPayments)
        ).concat(splicedTargetGroups(def ?? undefined, kickerPayments));
    };
    // CR 614.12a (issue #2019) — a card whose modal pick is an AS-ENTERS choice
    // (Voice of All, Prismatic Ward, Quirion Elves, Jihad) does not announce a
    // mode: `announceCast` rejects a supplied `chosenModeId` outright, so
    // enumerating one Move per mode here would generate moves the mutation
    // throws on. The pick is answered later, at the CR 614 chokepoint, through
    // the ordinary `option-pick` PendingChoice the Brain already realises.
    //
    // Issue #2265 — the mode level is a COMBINATION, not a single mode: a
    // "choose two" / "choose one or more" / repeatable list (ADR 0094) announces
    // several instances at once. Every announceable combination is enumerated
    // (`announceableModeCombinations`, the server's own legality question);
    // only the moves beneath a combination are budgeted — see
    // `modeCombinationBudget`. The count reads the announcement's facts, and
    // CR 601.4 lets it consider the kicker decision, so the shapes are built
    // per kicker variant.
    const announcesModes =
        !!def?.modes && def.modes.length > 0 && !declaresAsEntersMode(def);
    const modeShapesFor = (
        kickerPayments: KickerPayments | undefined
    ): {
        chosenModeIds: string[] | undefined;
        mode: SpellMode | undefined;
        groupInstances: number[] | undefined;
        multiGroups: TargetRequirement[] | undefined;
    }[] => {
        if (!announcesModes || !def?.modes) {
            return [
                {
                    chosenModeIds: undefined,
                    mode: undefined,
                    groupInstances: undefined,
                    multiGroups: undefined,
                },
            ];
        }
        const modes = def.modes;
        return announceableModeCombinations({
            modes,
            selection: def.modeSelection,
            facts: announcementModeFacts(state, player, {
                def,
                kickerPayments,
            }),
            isModeLegal: (modeId) =>
                modeHasLegalTargets(
                    state,
                    modes.find((m) => m.id === modeId)!,
                    targetingSourceFromCard(card, true),
                    player.id,
                    undefined
                ),
            ownerName: def.name,
        }).map((ids) => {
            if (ids.length === 1) {
                return {
                    chosenModeIds: ids,
                    mode: modes.find((m) => m.id === ids[0]),
                    groupInstances: undefined,
                    multiGroups: undefined,
                };
            }
            // ADR 0094 — several instances flatten into independent groups in
            // printed order, each tagged with the instance that owns it; no
            // card-level fallback (`announceCast`'s `multiModeGroups`).
            const tagged = modeInstanceTargetGroups(modes, ids);
            return {
                chosenModeIds: ids,
                mode: undefined,
                groupInstances: tagged.map((g) => g.instance),
                multiGroups: tagged.map((g) => g.requirement),
            };
        });
    };

    // CR 601.2b / 118.8 / 601.2h — a CASTER-CHOSEN additional cost is a real
    // decision with real board consequences (discard a card vs lose 3 life), so
    // the Bot gets ONE Move per PAYABLE leg and the search values them against
    // each other — exactly the modal treatment above. `payableAdditionalCostLegs`
    // is the SAME authority `getLegalActions`' cast gate and the human client's
    // picker read, so a leg enumerated here is always a leg `announceCast`
    // accepts. A card with no disjunction yields the single `undefined` variant,
    // leaving every existing card's enumeration byte-identical; a card whose
    // every leg is unpayable never reaches here at all (the gate above already
    // dropped "cast").
    const legVariants: (string | undefined)[] = (() => {
        const payable = payableAdditionalCostLegs(
            player,
            def?.additionalCosts,
            card.id
        );
        return payable.length > 0 ? payable.map((l) => l.id) : [undefined];
    })();
    // CR 702.33 (issue #2081) — one Move per BOUNDED Kicker-payment variant
    // (see the bound rationale on `enumerateKickerVariants`, gre/kicker.ts),
    // always including `undefined` (not kicked). A card with no `kickers`
    // yields the single `undefined` variant, leaving every non-Kicker card's
    // enumeration byte-identical.
    // Issue #6904 — Bot-only: a variant paying a futile Kicker (its only
    // payoff a gated targeted trigger with no legal target) is dominated.
    const kickerVariants: (KickerPayments | undefined)[] = def
        ? withoutFutileKickerVariants(
              state,
              player,
              card,
              def,
              enumerateKickerVariants(state, player, def, card)
          )
        : [undefined];
    // CR 702.27a (issue #2081) — Buyback is a simple binary axis: pay the flat
    // extra mana cost, or don't. No shipped card combines Buyback with a
    // Kicker (catalogue census, issue #2081 investigation), so this axis and
    // `kickerVariants` are never both non-trivial for the same card — the
    // cross product below stays cheap regardless.
    const buybackVariants: boolean[] = def?.buyback ? [false, true] : [false];
    // CR 601.2f / 601.2h — a paid Kicker's permanent legs are owed on top of the
    // cast's own sacrifices (the `oneOf` leg's, the base filter's, Drought's), so
    // they are priced together, here below the leg cross-product because only
    // here is the paired leg known.
    const announceVariants = legVariants.flatMap((additionalCostLegId) =>
        kickerVariants
            .filter(
                (kickerPayments) =>
                    !def ||
                    canPayKickerAlongsideCastSacrifices(
                        state,
                        player,
                        card,
                        def,
                        additionalCostLegId,
                        kickerPayments,
                        opts?.castFromZone
                    )
            )
            .flatMap((choicePayments) =>
                buybackVariants.flatMap((buybackPaid) =>
                    modeShapesFor(choicePayments).flatMap(
                        ({
                            chosenModeIds,
                            mode,
                            groupInstances,
                            multiGroups,
                        }) => {
                            // CR 702.120a / 702.172a / 601.2h — the escalate
                            // or spree count follows THIS combination, written
                            // by the same helper `announceCast` uses, and a
                            // combination whose extra-mode cost the Bot
                            // cannot pay (discard two with one card in hand)
                            // is dropped here rather than offered and
                            // rejected live. Identity for every card without
                            // a mode-derived entry.
                            const kickerPayments = def
                                ? withModeDerivedPayments(
                                      def,
                                      choicePayments,
                                      chosenModeIds ?? []
                                  )
                                : choicePayments;
                            if (
                                def &&
                                kickerPayments !== choicePayments &&
                                (!canPayKickerAlongsideCastSacrifices(
                                    state,
                                    player,
                                    card,
                                    def,
                                    additionalCostLegId,
                                    kickerPayments,
                                    opts?.castFromZone
                                ) ||
                                    !canPayKickerLegs(
                                        state,
                                        player,
                                        def,
                                        kickerPayments,
                                        card.id,
                                        card
                                    ))
                            ) {
                                return [];
                            }
                            return [
                                {
                                    chosenModeIds,
                                    groupInstances,
                                    additionalCostLegId,
                                    kickerPayments,
                                    buybackPaid,
                                    groups:
                                        multiGroups ??
                                        groupsFor(mode, kickerPayments),
                                    // CR 601.2c (issue #4193) — the script whose slot
                                    // reads decide whether a group's announced targets
                                    // are interchangeable. `undefined` for a several-
                                    // instance announcement (ADR 0094): each instance
                                    // owns its own slot window, which this one flat
                                    // script cannot be sliced into, so those groups
                                    // stay on combinations.
                                    slotRoleEffects: multiGroups
                                        ? undefined
                                        : announcedRoleScript(
                                              def ?? undefined,
                                              mode
                                          ),
                                },
                            ];
                        }
                    )
                )
            )
    );

    // X spells: enumerate X = 0..maxAffordable. Fixed (numeric) costs use a
    // single X = undefined. The X ceiling comes from the SHARED
    // `maxAffordableX` (rules.ts) — the same helper the human castability gate
    // uses — passed the SAME `state` the gate's own `hasEnoughLegalTargets`
    // call forwards (issue #1757; previously omitted here, so a board-dependent
    // mana source — Fellwar Stone, a Metalcraft-satisfied Mox Opal — reached a
    // higher ceiling at the gate than the Bot ever enumerated) — so the Bot
    // and `hasEnoughLegalTargets`'s own probe can never disagree on the
    // reachable range. That agreement is scoped to the gate's PROBE, not to
    // the cast path's actual reachable range: `maxAffordableX` deliberately
    // does not model CR 601.2f cost reductions (mirrors
    // `canPotentiallyPayCost`), while this loop's `normCost` DOES fold
    // `applyCostModifiers` per candidate X below, and `announceCast`
    // (game.ts) enforces no `maxAffordableX` ceiling at all on the human's
    // announced X — so under a live cost reducer a human can legally announce
    // an X the Bot never enumerates here. Each X this loop DOES enumerate is
    // still re-checked below via `planManaPayment`, so an X the shared greedy
    // ceiling over-counts is filtered there (never over-offered) — the
    // asymmetry only ever under-enumerates the Bot's X range, never
    // over-offers it.
    // CR 107.3 — a board-count upper bound on X ("X can't be greater than the
    // number of snow lands you control", Winter's Chill) caps the enumeration
    // to the same ceiling the cast mutation enforces, so the Bot never offers
    // an X the human cast path would reject.
    const hasX = typeof rawCost.X === "string";
    // CR 107.3b (issue #2398 review round 1 finding 5; widened by issue #2971
    // review finding 1) — `announceCast` decides whether this cast OWES an X
    // from the card's PRINTED mana cost (`cardDef.manaCost`), never from the
    // cost the zone actually charges, and rejects a Move with no `chosenX`
    // outright ("Must choose X (>= 0) for this spell"). So whenever the printed
    // cost carries an `{X}` that the zone cost does NOT — a library-top cast
    // whose mana cost the permission replaced, a Flashback cost with no X of
    // its own (Flash of Insight, printed {X}{1}{U}, flashback {1}{U}), a waived
    // exile/graveyard grant on an X spell (Fireball under Dauthi Voidwalker) —
    // "the only legal choice for X is 0", and the enumeration announces exactly
    // that rather than omitting `chosenX` and relying on the mutation to fill
    // it in. `executor.ts` forwards `move.chosenX` verbatim, so an omission
    // here IS the #2283/#2284 bot-freeze class: a Move the server refuses.
    // Derived from the two costs rather than from `lifeInsteadOfMana`, which
    // named only the library-top instance of the same shape.
    // CR 601.2b / 118.8 (issue #2980) — ONE shape escapes that lock: a
    // flashback cost whose own NON-MANA leg carries the variable ("Flashback—
    // {1}{U}, Exile X blue cards from your graveyard", Flash of Insight). CR
    // 601.2b makes the caster announce "the value of that variable" for any
    // variable cost paid as the spell is cast, not only one in the MANA cost,
    // and `announceCast` agrees: its own lock fires solely for the library-top
    // mana-cost replacement (`libraryTopPayment`), so it accepts any X ≥ 0
    // here and sizes the exile picker to it. The enumerator was strictly
    // STRICTER than the server, which made the whole flashback half of that
    // card unreachable for the Bot at any X but 0 — i.e. useless.
    // Gated on `!hasEscape` for the same reason `buildCastExileCostChoice` is
    // (CR 702.138 escape beats CR 702.34 flashback): under Underworld Breach an
    // escape cast of Flash of Insight pays `{X}{1}{U}` in MANA, so its ceiling
    // is `maxAffordableX` — not the count of blue cards in the graveyard, which
    // is what the flashback cost spends (issue #2980 review, F6).
    //
    // Read off the RAW `additionalCosts` rather than the leg-resolved spec:
    // `xValues` is computed once for the whole card, above the `announceVariants`
    // cross-product where `additionalCostLegId` is chosen. Inert today — Flash
    // of Insight declares the field top-level and no card carries it inside a
    // `oneOf` leg — but a card that did would keep this ceiling for every leg.
    const flashbackExileX =
        castFromZone === "graveyard" && !hasEscape(state, card)
            ? def?.additionalCosts?.flashbackExileFromGraveyard
            : undefined;
    // CR 601.2b / 118.4 (issue #2714) — the third shape a cast can owe an X
    // for: an additional cost whose COUNT is the announced X ("discard X
    // cards", Sickening Dreams), paid in cards rather than mana and carried on
    // a card whose printed cost has no `{X}` pip at all. Read off the RAW
    // `additionalCosts` for the same reason `flashbackExileX` is — `xValues` is
    // computed once per card, above the `announceCostLegId` cross-product.
    const discardXCeiling = additionalCostDiscardXCeiling(
        player,
        def?.additionalCosts,
        card.id
    );
    // CR 601.2b / 119.4 (issue #8271) — the same shape paid in LIFE ("pay X
    // life", Toxic Deluge). Before this the Move carried no X at all, so the
    // only cast the Bot could weigh was X = 0: a sweep that sweeps nothing.
    const payXLifeCeiling = additionalCostPayXLifeCeiling(
        player,
        def?.additionalCosts
    );
    // CR 107.3a — an alternative cost whose hand leg names X ("exile a black
    // card with mana value X", the Shoal cycle): X is announced, and the only
    // values worth a Move are the mana values the hand can actually pitch.
    const pitchXValues =
        chosenAltCost !== undefined
            ? announceableXForHandLeg(player, chosenAltCost, card.id)
            : undefined;
    const xLockedToZero =
        !hasX &&
        typeof getInstanceManaCost(card)?.X === "string" &&
        flashbackExileX === undefined &&
        discardXCeiling === undefined &&
        payXLifeCeiling === undefined &&
        pitchXValues === undefined;
    // CR 118.8 (issue #2980) — when the variable is paid in GRAVEYARD CARDS
    // rather than mana, the eligible fodder is the ceiling: `maxAffordableX`
    // prices X against untapped mana and would answer 0 for a flashback cast
    // that has already spent every land on its fixed `{1}{U}`, which is
    // precisely the position Flash of Insight is cast from. The per-X
    // `planCastCostPicks` below re-checks payability and drops any X this
    // ceiling over-counts, so the two can only ever under-offer.
    const xCeiling =
        payXLifeCeiling !== undefined
            ? payXLifeCeiling
            : discardXCeiling !== undefined
              ? discardXCeiling
              : flashbackExileX !== undefined
                ? flashbackExileEligibleCount(
                      player,
                      flashbackExileX.color,
                      card.id
                  )
                : def?.castXUpperBound === "snow-lands"
                  ? Math.min(
                        maxAffordableX(player, card, state),
                        countSnowLands(player.battlefield)
                    )
                  : maxAffordableX(player, card, state);
    // CR 601.2b — a cast announces an X whenever a variable cost is paid as it
    // is cast: an `{X}` in the cost the ZONE charges (`hasX`), or — issue #2980
    // — a flashback cost whose non-mana leg carries the variable instead
    // (Flash of Insight), or — issue #2714 — an additional cost whose count is
    // the variable (Sickening Dreams). Neither non-mana shape adds anything to
    // `normCost` (`normalizeManaCost` folds an X the cost does not have as 0),
    // so those variants differ only in the CARDS they spend: the exile cost
    // `planCastCostPicks` prices below, or the discard the sandbox charges
    // through `applyAdditionalCostLegForSearch`.
    const announceableXValues: (number | undefined)[] = xLockedToZero
        ? [0]
        : pitchXValues !== undefined
          ? pitchXValues
          : hasX ||
              flashbackExileX !== undefined ||
              discardXCeiling !== undefined ||
              payXLifeCeiling !== undefined
            ? Array.from({ length: xCeiling + 1 }, (_, i) => i)
            : [undefined];
    // CR 601.2e / 202.3e — the castability gate judged the spell at X = 0;
    // `announceCast` refuses an X whose mana value a lock forbids, so it is
    // never enumerated. Card-level, not per variant: a Kicker's own X
    // (`kickerXValues`) is outside the mana cost and moves no mana value.
    const xValues = announceableXValues.filter(
        (x) =>
            x === undefined ||
            x === 0 ||
            castProhibitionReason(player.id, card, state, x) === undefined
    );

    // CR 107.4f — a Phyrexian cost ({B/P}, {U/P}) is paid pip-by-pip with mana
    // or 2 life. The Bot takes the most-life affordable split (the canonical
    // line for these cards: pay life, keep mana up); `solvePhyrexianSplit` folds
    // the mana-paid pips into the colored cost below and reports the life owed.
    const phyPips = phyrexianPipCount(rawCost);

    // CR 601.2f (ADR 0063, issue #1337, perf hoist issue #1663) — hoisted out
    // of the mode×X loop below: `getCostModifiers` scans the FULL battlefield
    // of both players for cost-modifier static effects, and its result is
    // mode/X-invariant — no shipped `appliesToSpell` predicate reads the
    // spell's chosen mode or X (they only read the announced card's static
    // characteristics, board state and the modifier's own carrier permanent).
    // Computing it once per candidate card instead of once per (mode, X)
    // avoids N+1 redundant full-battlefield scans for an X spell, which
    // matters here since `enumerateCastMoves` runs inside the ISMCTS search
    // loop. If a future `appliesToSpell` predicate becomes mode/X-dependent,
    // this hoist must be revisited (move the call back inside the loop).
    // CR 601.2a — the CASTER, explicitly (see `announcerId`): the default
    // `card.controllerId` is the zone owner for a cross-player exile cast, not
    // the announcing player.
    const costModifiers = getCostModifiers(
        state,
        card,
        "spell",
        undefined,
        player.id
    );
    const costPricings = targetConditionalCostPricings(
        state,
        card,
        player.id,
        def,
        costModifiers
    );
    // CR 702.119a / 601.2f — an emerge cast's reduction by its victim's mana
    // value. The Move names the LARGEST-mana-value victim
    // (`planCastCostPicks`), so the tap plan is priced with that victim's
    // reduction — exactly what the server takes off once the pick lands. Board-
    // and card-only, so hoisted beside the modifiers.
    const emergeReduction =
        chosenAltCost !== undefined &&
        isEmergeAlternativeCost(def ?? undefined, chosenAltCost)
            ? largestEmergeReduction(player, chosenAltCost)
            : 0;
    // CR 702.180a/b / 601.2f — a harmonize cast taps up to one creature and is
    // reduced by its power. The Move names the creature buying the LARGEST
    // reduction — emerge's victim rule above — and the tap plan is priced with
    // it and kept off it (the creature is tapped for harmonize, so it cannot
    // also tap for mana). A board whose only big creature is also its needed
    // mana source therefore offers no harmonize Move.
    const harmonizeCreature =
        castFromZone === "graveyard" &&
        graveyardCastMechanism(state, player, card, player.id) === "harmonize"
            ? largestHarmonizeCreature(state, player)
            : undefined;
    const harmonizeReduction = harmonizeCreature
        ? harmonizeReductionFor(state, harmonizeCreature)
        : 0;
    // CR 702.126a — the artifacts an Improvise cast may tap for its generic
    // cost beyond what the mana census already pays with, cheapest tap first.
    // Board-only, so hoisted beside the modifiers; `[]` for every other spell.
    const improvisable = improviseTapOrder(
        state,
        improviseArtifacts(player, card, state).filter(
            (a) => a.id !== harmonizeCreature?.id
        )
    );

    // CR 601.3c / 601.2f (issue #2146) — the conditional-flash SURCHARGE the
    // Invasion cycle prices its off-window cast at ("You may cast this spell as
    // though it had flash if you pay {2} more to cast it"). Mandatory once the
    // cast happens outside the caster's own sorcery window, and `announceCast`
    // charges it there unconditionally — so the tap plan built below MUST cover
    // it or the Bot announces a cast it can never pay for: the executor
    // announces FIRST and taps afterwards, so the cast parks in `pendingCast`,
    // `enumerateMoves` returns [] while one is open, and the only exit left is
    // the `abort-announcement` rung — tap for nothing, cancel, re-enumerate the
    // identical move (the bot-freeze shape). Verdict and amount are
    // mode/X-invariant (board + card only), so both are hoisted here beside
    // `costModifiers` rather than recomputed per (mode, X).
    const flashSurchargeOwed = flashSurchargeRequired(
        state,
        player.id,
        card,
        castFromZone
    );
    const flashSurcharge = flashSurchargeOf(card);

    const moves: Move[] = [];
    // Issue #2265 — with more than one announceable mode combination, each
    // combination gets its own share of the window (`modeCombinationBudget`)
    // and the loop never returns early: a combination later in printed order
    // must not be starved by an earlier one's target tuples. A single
    // combination keeps the historical whole-window early return.
    const modeCombinationCount = new Set(
        announceVariants.flatMap((v) =>
            v.chosenModeIds ? [v.chosenModeIds.join("+")] : []
        )
    ).size;
    const perModeCombination = modeCombinationCount > 1;
    const modeLedger = modeCombinationLedger(modeCombinationCount);
    // CR 709.3 — a SPLIT card has NO printed cast: "a player chooses which
    // half of a split card they are casting before putting it onto the
    // stack", so the only casts it offers are the two half options the
    // independent-options block below enumerates. Without this the Bot would
    // offer a cast for the 709.4b summed cost that `announceCast` rejects —
    // the #2283/#2284 bot-freeze shape. `offersPrintedCast`
    // (`cards/splitCard.ts`) is the same predicate the human gate reads.
    const entries2 = offersPrintedCast(def ?? undefined)
        ? announceVariants
        : [];
    for (let j = 0; j < entries2.length; j++) {
        const {
            chosenModeIds,
            groupInstances,
            groups,
            additionalCostLegId,
            kickerPayments,
            buybackPaid,
            slotRoleEffects,
        } = entries2[j];
        // CR 601.2c — the executor sends every announced target in ONE batched
        // `selectTargets` call and then AT MOST ONE trailing `confirmTargets`.
        // A fixed-count group auto-advances inside that batch
        // (`advanceTargetGroupOrFinalize` mutates the pending target in place,
        // so the batch's identity pin still holds), which is what makes a flat
        // concatenation of the groups executable. A VARIABLE-count group
        // (X / `{min,max}`) does NOT auto-advance — it waits for its own
        // confirm — so only the LAST group may be variable; anything else
        // would need a confirm mid-batch the executor has no shape for. This
        // is a structural property of the requirement list, not a card list:
        // no shipped card has a non-final variable group, and if one lands the
        // Bot declines to enumerate it rather than emitting an unexecutable
        // move.
        if (groups.slice(0, -1).some((g) => isVariableCount(g))) continue;
        const lastReq = groups[groups.length - 1];
        // CR 601.2f / 701.21 / 701.13 (issue #2135) — the mandatory
        // additional-cost parks: the card's OWN filtered sacrifice
        // (`additionalCosts.sacrificeFilter`, flattened through the chosen
        // `oneOf` leg) plus Drought's board-wide static sacrifice (CR 118.8),
        // and the exile additional cost (Soul Exchange, CR 701.13). K=1 for
        // every cast-side park (`gre/parkKinds.ts`) but a non-fungible victim:
        // each plan is carried ON the move so the search applies exactly what
        // the executor later submits. Computed once per announce-variant — the plan is
        // X-invariant (it reads the board and the flattened additional cost,
        // never the chosen X). `null` = a leg has no legal payment (e.g. a
        // black spell under Drought with no Swamp), which the castability gate
        // does not check for static sacrifices; fail closed rather than emit a
        // move the executor cannot pay.
        // CR 702.34a / 118.8 (issue #2980) — ONE leg is X-dependent: Flash of
        // Insight's `flashbackExileFromGraveyard` exiles exactly the announced
        // X cards. For that card, and only that card, the plan is recomputed
        // per candidate X inside the loop below; every other cast keeps the
        // hoist (the plan reads the board and the flattened additional cost,
        // never the chosen X), so no X spell pays for a battlefield rescan per
        // candidate X.
        const exilePlanDependsOnX =
            castFromZone === "graveyard" &&
            def?.additionalCosts?.flashbackExileFromGraveyard !== undefined;
        // ADR 0091 Amendment I — a spell that reads its cost-sacrifice
        // snapshot (CR 608.2h) owes one plan per distinct victim; every other
        // cast gets the single plan back.
        const hoistedCostPickList: (CastCostPicks | undefined)[] =
            def && !exilePlanDependsOnX
                ? enumerateCastCostPicks(
                      state,
                      player,
                      card,
                      def,
                      additionalCostLegId,
                      {
                          castFromZone,
                          ...(chosenAltCost?.permanent
                              ? { altCost: chosenAltCost }
                              : {}),
                      }
                  )
                : [undefined];
        if (hoistedCostPickList.length === 0) continue;
        // CR 107.3a / 601.2b (issue #2141) — a paid "Kicker {X}" (Verdeloth the
        // Ancient) makes THIS variant announce an X its printed cost does not
        // carry, so the X axis is per announce-variant, not per card: the
        // unkicked variant keeps `[undefined]`, the kicked one ranges 0..its
        // ceiling. A card whose printed cost already has X shares that one X
        // (CR 107.3a) and keeps the card-level range.
        const variantXValues =
            def &&
            xValues.length === 1 &&
            xValues[0] === undefined &&
            paidKickersAnnounceX(def, kickerPayments)
                ? kickerXValues(
                      state,
                      player,
                      card,
                      def,
                      rawCost,
                      kickerPayments
                  )
                : xValues;
        const pricedVariants = variantXValues.flatMap((x) =>
            costPricings.flatMap((pricing) =>
                hoistedCostPickList.map((hoistedCostPicks) => ({
                    x,
                    pricing,
                    hoistedCostPicks,
                }))
            )
        );
        for (let k = 0; k < pricedVariants.length; k++) {
            const { x, pricing, hoistedCostPicks } = pricedVariants[k];
            const normCost = normalizeManaCost(rawCost, { chosenX: x ?? 0 });
            // CR 107.3a / 601.2h (issue #4506) — this variant's caster-chosen
            // DISTINCT colours for X (Emblazoned Golem's Kicker), picked the
            // same way `kickerXValues`'s own ceiling bounded `x`: leftover
            // sources after the FIXED (X = 0) cost, greedily matched
            // (`greedyDistinctColorMatch` — the same primitive
            // `maxAffordableDistinctColorX` uses, so ceiling and pick can't
            // disagree). `x` never exceeds that ceiling, so the match should
            // return exactly `x` colours; the length check fails the variant
            // closed rather than emit an announcement `normalizeManaCost`'s
            // own fold would then reject.
            let chosenXColors: Color[] | undefined;
            if (
                def &&
                x &&
                paidKickersRequireDistinctColorX(def, kickerPayments)
            ) {
                const fixed = normalizeManaCost(rawCost, { chosenX: 0 });
                foldKickerCosts(fixed, def, kickerPayments, 0);
                const leftover = consumeColoredAndHybridPips(
                    buildManaSourceUnits(player, card, { state }),
                    fixed,
                    normalizedHybridPips(fixed)
                );
                chosenXColors = leftover
                    ? greedyDistinctColorMatch(leftover, x)
                    : [];
                if (chosenXColors.length !== x) continue;
            }
            // CR 702.33a / 601.2f (issue #2081) — a paid Kicker's MANA leg
            // joins the total ON TOP of the printed cost (CR 702.33a), folded
            // BEFORE the flash surcharge and cost modifiers, mirroring
            // `game.ts`'s cast-commit fold order exactly (`foldKickerCosts`
            // called before `foldFlashSurchargeCost`/`applyCostModifiers`
            // there). No-op for the `undefined` (unkicked) variant and for
            // every card without `kickers`.
            if (def)
                foldKickerCosts(
                    normCost,
                    def,
                    kickerPayments,
                    x,
                    chosenXColors
                );
            // CR 702.27a / 601.2f (issue #2081) — mirrors the fold above for
            // Buyback's flat extra mana cost. No-op unless this variant's
            // `buybackPaid` axis chose to pay it.
            if (def) foldBuybackCost(normCost, def, buybackPaid);
            // CR 601.2f — "forage or pay {B}": the announced leg's mana.
            foldAdditionalCostMana(
                normCost,
                resolveAdditionalCosts(
                    def?.additionalCosts,
                    additionalCostLegId
                )
            );
            // CR 601.3c / 601.2f — the surcharge is an ADDITIONAL cost, so it
            // joins the total BEFORE cost modifiers apply, exactly where
            // `announceCast` / `finalizeTargetSelection` fold it (they call the
            // same helper). No-op for every card without the rider and for the
            // same card inside its caster's sorcery window.
            foldFlashSurchargeCost(
                normCost,
                flashSurcharge,
                flashSurchargeOwed
            );
            // CR 601.2f (ADR 0063, issue #1337) — fold in battlefield
            // cost-modifier static effects (Stone Calendar, Mana Matrix,
            // Planar Gate, Power Artifact, Urza's Filter) AND a spell's own
            // `selfCostReduction` (Emry) before planning the tap payment,
            // mirroring the gate (`canPotentiallyPayCost` in rules.ts, which
            // folds the same modifiers onto whatever cost the branch probes —
            // unconditionally, on every cast branch, since issue #2981; it was
            // an opt-in flag set on three branches before that). Without this
            // the enumerator built its tap plan from the unreduced printed cost
            // and disagreed with `getLegalActions` — the bot could never cast a
            // spell whose affordability depends on a reduction. `costModifiers` is
            // hoisted above the loop (see comment there) — only
            // `applyCostModifiers` (mutating the per-iteration `normCost`)
            // stays here. `pricing.modifiers` is `costModifiers` itself, or —
            // for a target-conditional self reduction — one of its two
            // pricings (`targetConditionalCostPricings`).
            // CR 107.4f — the Phyrexian pips paid with mana are part of the mana
            // cost the modifiers apply to, so they fold in first, as the commit
            // folds them.
            const phyrexianSplit =
                phyPips > 0
                    ? solvePhyrexianSplit(player, card, rawCost, x ?? 0, state)
                    : undefined;
            if (phyrexianSplit === null) continue;
            if (phyrexianSplit)
                foldPhyrexianManaAdditions(
                    normCost,
                    phyrexianSplit.manaAdditions
                );
            if (pricing.modifiers) {
                applyCostModifiers(normCost, pricing.modifiers);
            }
            // CR 702.119a — after the modifiers, as the commit applies it.
            reduceGenericCost(normCost, emergeReduction);
            reduceGenericCost(normCost, harmonizeReduction);
            // CR 118.9-analog / 119.4 (issue #2398) — a cast whose mana cost
            // the permission replaced starts its life leg at the substituted
            // amount; a Phyrexian split (below) can only add to it, and no
            // shipped card combines the two.
            //
            // CR 702.33a / 119.4 (issue #2081) — a paid Kicker's LIFE leg
            // (Phyrexian Scuta's "pay 3 life") joins the same total; no
            // shipped card combines a life-leg Kicker with either of the
            // replacements above.
            let payLife =
                (lifeInsteadOfMana ?? 0) +
                flashbackLife +
                // CR 118.9 / 119.4 (issue #4900) — the chosen alternative
                // cost's life leg (Force of Will's "pay 1 life").
                (chosenAltCost?.life ?? 0) +
                (def ? kickerLifeCost(def, kickerPayments) : 0) +
                // CR 119.4 (issue #8271) — the announced X, paid in life. The
                // real commit charges it itself (`additionalCostLifePayment`);
                // the Move carries it so the search's sandbox does too.
                (payXLifeCeiling !== undefined ? (x ?? 0) : 0);
            if (phyrexianSplit) {
                // `+=`, not `=` (issue #2398 review round 1, finding 5): the
                // substituted life above is a payment this cast already owes,
                // so a Phyrexian split ADDS to it rather than replacing it —
                // what the comment on `payLife`'s initializer has always
                // claimed. Unreachable today (a replaced cost is `{}`, whose
                // `phyPips` is 0), so this is the comment and the code agreeing
                // rather than a behaviour change.
                payLife += phyrexianSplit.lifePips * PHYREXIAN_LIFE_PER_PIP;
            }
            // CR 702.66 / 601.2g — Delve (`payWith`, ADR 0063): graveyard cards
            // exiled while casting pay for {1} of GENERIC mana each, so a spell
            // the Bot cannot pay for with mana alone may still be castable.
            // Discount the generic portion by exactly the MINIMUM number of
            // exiles the caster is forced to make — the same
            // `genericManaShortfall` the announce path uses to seed
            // `offsetGeneric.min`, so the tap plan below and the delve pick the
            // driver later submits (`cast-exile-cost`, which exiles `min`) cover
            // the cost between them with nothing left over and nothing missing.
            // Without this the enumerator drops the cast entirely and the Bot
            // never casts a delve spell off a short board.
            // CR 702.66 / 601.2g — Delve rides the cast's ONE exile-picker
            // slot, so it is unavailable when this cast's own exile additional
            // cost has already claimed it (an escape cast, a non-mana flashback
            // cast). `announceCast` gates the delve picker the same way; an
            // enumerator that discounted the cost anyway would build a tap plan
            // short of what the server charges and park the announcement
            // unpayable (issue #2980 review, F1).
            const payWithFuel = genericFuelOf(card);
            const delveFuel =
                payWithFuel &&
                !castExileCostOccupiesPayWithSlot(
                    state,
                    player,
                    card,
                    castFromZone,
                    {
                        additionalCosts: resolveAdditionalCosts(
                            def?.additionalCosts,
                            additionalCostLegId
                        ),
                        chosenX: x,
                    }
                )
                    ? additionalFuelCards(player, card)
                    : [];
            // CR 701.21a — the permanents a `sacrificeCostReduction` gives up.
            let reductionVictims: string[] = [];
            if (payWithFuel && delveFuel.length > 0) {
                const shortfall = genericManaShortfall(
                    player,
                    card,
                    normCost,
                    state
                );
                // CR 601.2f — a card pays `perCard` generic points, so the
                // forced exile count is the shortfall rounded UP to whole cards.
                const forcedCards = Math.min(
                    delveFuel.length,
                    Math.ceil(
                        Math.min(
                            genericPortion(normCost),
                            Number.isFinite(shortfall) ? shortfall : 0
                        ) / payWithFuel.perCard
                    )
                );
                applyGenericOffset(normCost, forcedCards * payWithFuel.perCard);
                if (payWithFuel.zone === "battlefield")
                    reductionVictims = delveFuel
                        .slice(0, forcedCards)
                        .map((c) => c.id);
            }
            const castCostPicks = withKickerEvidencePicks(
                exilePlanDependsOnX
                    ? planCastCostPicks(
                          state,
                          player,
                          card,
                          def,
                          additionalCostLegId,
                          { castFromZone, chosenX: x }
                      )
                    : hoistedCostPicks,
                player,
                def ?? undefined,
                kickerPayments,
                card.id
            );
            // `null` = a leg has no legal payment: a black spell under Drought
            // with no Swamp (which the castability gate does not check at all),
            // or an exile cost the graveyard cannot fund at THIS X (which the
            // gate cannot check, since it runs before an X is announced). Fail
            // closed rather than emit a move the executor announces and cannot
            // pay.
            if (castCostPicks === null) continue;
            // Issue #3530 — one plan on every ordinary board, two when the
            // payment choice is about a finite mana source's charge.
            // CR 702.78a — a plan may not spend a creature the paid tap leg takes.
            const tapLegPicks = def
                ? kickerTapLegPicks(state, player, card, def, kickerPayments)
                : undefined;
            if (tapLegPicks === null) continue;
            // CR 702.126a — Improvise: each artifact tapped pays {1} of the
            // GENERIC cost (`tapArtifactIntoImprovisePayment` reduces the
            // pending cast's numeric `X` only). Tap exactly the MINIMUM the
            // caster is forced to — what mana alone cannot cover, the same
            // `genericManaShortfall` the delve discount above reads (an
            // Improvise tap is a `payWith` pseudo-source it excludes) — so
            // the tap plan below and these taps pay the cost between them
            // with nothing left over. Without this the cast is never offered
            // on a board that needs its artifacts to pay for it.
            let improviseArtifactIds: string[] | undefined;
            if (improvisable.length > 0) {
                const sacrificed = new Set(castCostPicks?.sacrificeIds ?? []);
                const fuel = improvisable.filter(
                    (a) => !sacrificed.has(a.id) && !tapLegPicks?.has(a.id)
                );
                const shortfall = genericManaShortfall(
                    player,
                    card,
                    normCost,
                    state
                );
                const forced = Math.min(
                    normCost.X ?? 0,
                    Number.isFinite(shortfall) ? shortfall : 0
                );
                if (forced > fuel.length) continue;
                if (forced > 0) {
                    improviseArtifactIds = fuel
                        .slice(0, forced)
                        .map((a) => a.id);
                    normCost.X = (normCost.X ?? 0) - forced;
                }
            }
            const sacrificedForMana = (tap: ManaTapPlan[number]): boolean => {
                const source = player.battlefield.find(
                    (c) => c.id === tap.cardInstanceId
                );
                return (
                    source !== undefined &&
                    searchTapSacrificingAbility(
                        state,
                        player.id,
                        source,
                        tap
                    ) !== null
                );
            };
            const tapPlans = castTapPlans(state, player, normCost, {
                cardInstanceId: card.id,
                cardDef: def,
                chosenX: x,
            }).filter(
                (plan) =>
                    !plan.some(
                        (tap) =>
                            tapLegPicks?.has(tap.cardInstanceId) ||
                            tap.cardInstanceId === harmonizeCreature?.id ||
                            improviseArtifactIds?.includes(
                                tap.cardInstanceId
                            ) ||
                            // CR 601.2h — one permanent can't be sacrificed for
                            // its mana and for the reduction.
                            (reductionVictims.includes(tap.cardInstanceId) &&
                                sacrificedForMana(tap))
                    )
            );
            if (tapPlans.length === 0) continue;
            // The plan loop is OUTSIDE the target loop (PR #3566 review
            // finding 5): both are capped by `MAX_COMBINATIONS`, so pushing two
            // moves per tuple would have halved the TARGETS and X values a
            // depletion-land board ever enumerates. This way the cap truncates
            // the alternative PAYMENT first and the move set degrades to
            // exactly the pre-issue one. The generator is re-run per plan
            // rather than materialised, so the single-plan case allocates
            // nothing new.
            // CR 601.2c (issue #4193) — hoisted out of the plan loop: it walks
            // the whole Effect Script, depends only on the script, the groups
            // and X, and `enumerateMoves` runs at every ISMCTS node.
            const ordered = orderedGroupFlags(slotRoleEffects, groups, x);
            for (let i2 = 0; i2 < tapPlans.length; i2++) {
                const tapPlan = tapPlans[i2];
                const entries4 = enumerateTargetGroupTuples(
                    state,
                    player,
                    card,
                    groups,
                    x,
                    chosenModeIds && groupInstances
                        ? { count: chosenModeIds.length, groupInstances }
                        : undefined,
                    ordered
                );
                for (let i3 = 0; i3 < entries4.length; i3++) {
                    const {
                        targets,
                        lastGroupSize,
                        lastGroupPrior,
                        modeTargetCounts,
                    } = entries4[i3];
                    // CR 601.2f — the tap plan above was priced for ONE
                    // answer to "do the targets earn the target-conditional
                    // self reduction?"; a tuple answering the other way is
                    // charged a different total at the commit (more: an
                    // unpayable cast parked; less: mana overpaid), so it
                    // belongs to the other pricing's plan, not this one.
                    if (
                        pricing.earnsReduction !== undefined &&
                        pricing.earnsReduction.earnedBy(targets) !==
                            pricing.earnsReduction.earned
                    ) {
                        continue;
                    }
                    const castMove: Move = {
                        kind: "cast-spell",
                        cardInstanceId: card.id,
                        ...(chosenModeIds ? { chosenModeIds } : {}),
                        ...(modeTargetCounts ? { modeTargetCounts } : {}),
                        ...(additionalCostLegId ? { additionalCostLegId } : {}),
                        ...(kickerPayments ? { kickerPayments } : {}),
                        ...(buybackPaid ? { buybackPaid } : {}),
                        chosenX: x,
                        ...(chosenXColors ? { chosenXColors } : {}),
                        targets,
                        // Only the LAST group can be variable (guarded above), so
                        // it alone decides whether the cast needs a confirm.
                        confirmTargets: announcedTargetsNeedConfirm(
                            lastReq,
                            lastGroupSize,
                            x,
                            announcementOf(state, player, card, lastGroupPrior)
                        ),
                        tapPlan,
                        ...(payLife > 0 ? { payLife } : {}),
                        ...(castCostPicks ? { castCostPicks } : {}),
                        ...(harmonizeCreature
                            ? { harmonizeCreatureId: harmonizeCreature.id }
                            : {}),
                        ...(improviseArtifactIds
                            ? { improviseArtifactIds }
                            : {}),
                    };
                    if (perModeCombination && chosenModeIds) {
                        modeLedger.offer(chosenModeIds, castMove);
                        continue;
                    }
                    moves.push(castMove);
                    if (!perModeCombination && moves.length >= MAX_COMBINATIONS)
                        return moves;
                }
            }
        }
    }
    moves.push(...modeLedger.settle(state, player.id));
    modeLedger.report(opts?.onTruncated, {
        cardInstanceId: card.id,
        cardName: def?.name ?? card.id,
    });

    // CR 702.103a/b (issue #2388) — the BESTOW cast mode: "As you cast this
    // spell, you may choose to cast it bestowed. If you do, you pay [cost]
    // rather than its mana cost", and the spell "becomes an Aura enchantment
    // and gains enchant creature". A second, independent variant axis rather
    // than another `modeVariants` entry, because it changes BOTH halves of
    // what a mode row carries: the base cost (`def.bestow.mana`, not the
    // printed cost) and the target groups (the gained "enchant creature", not
    // the card's own `targetRequirement` — a bestow creature has none). The
    // loop above is written around a single `rawCost`, so folding a
    // second cost into it would mean threading a cost through the X /
    // Phyrexian / delve machinery for a mode that has none of those: no
    // printed Bestow cost carries {X} or a Phyrexian pip, and a bestow cast is
    // never a delve/flashback cast.
    //
    // `hasLegalBestowHost` is only a cheap pre-filter; the real gate is
    // `enumerateTargetGroupTuples` below, which emits nothing when no creature
    // is a legal target — so the Bot can never announce a bestow cast the
    // mutation would reject for want of a target (the executor announces
    // first and taps afterwards, which is exactly the shape that strands it in
    // `pendingCast`).
    // CR 701.59a / 701.59b — collect evidence as a bestow cost's leg (Detective's
    // Phoenix) is planned up front: an unpayable one drops the variant (the
    // announcement would throw), a payable one rides the Move as the exile
    // picks the executor submits and the sandbox charges.
    const bestowEvidencePicks = def?.bestow
        ? planCollectEvidencePicks(player, def.bestow, card.id)
        : undefined;
    if (
        def?.bestow &&
        chosenAltCost === undefined &&
        bestowEvidencePicks !== null &&
        hasLegalBestowHost(state)
    ) {
        const bestowCost = normalizeManaCost(def.bestow.mana ?? {}, {
            chosenX: 0,
        });
        foldFlashSurchargeCost(bestowCost, flashSurcharge, flashSurchargeOwed);
        // CR 601.2f — the same battlefield cost modifiers the printed-cost
        // branch folds; a bestow cost is a mana cost like any other.
        const bestowModifiers = getCostModifiers(
            state,
            card,
            "spell",
            undefined,
            player.id
        );
        applyCostModifiers(bestowCost, bestowModifiers);
        const bestowTapPlans = castTapPlans(state, player, bestowCost, {
            cardInstanceId: card.id,
            cardDef: def,
            // CR 702.103b (issue #3359) — a bestowed cast is an Aura spell, so
            // a creature-only mana rider never fires on it and its cost legs
            // must not be spent reaching for one.
            bestowed: true,
        });
        if (bestowTapPlans.length > 0) {
            // Plan loop outside the target loop (PR #3566 review finding 5).
            for (let j = 0; j < bestowTapPlans.length; j++) {
                const bestowTapPlan = bestowTapPlans[j];
                const entries5 = enumerateTargetGroupTuples(
                    state,
                    player,
                    card,
                    [BESTOW_TARGET_REQUIREMENT],
                    undefined
                );
                for (let k = 0; k < entries5.length; k++) {
                    const { targets, lastGroupSize } = entries5[k];
                    moves.push({
                        kind: "cast-spell",
                        cardInstanceId: card.id,
                        alternativeCostId: def.bestow.id,
                        targets,
                        // CR 601.2c — the gained "enchant creature" is a
                        // fixed-count single group, so it auto-finalizes on the
                        // last pick and owes no trailing confirm. Read through the
                        // shared predicate rather than hardcoded, so a future
                        // bestow-shaped requirement cannot silently keep the wrong
                        // literal.
                        confirmTargets: announcedTargetsNeedConfirm(
                            BESTOW_TARGET_REQUIREMENT,
                            lastGroupSize,
                            undefined
                        ),
                        tapPlan: bestowTapPlan,
                        ...(bestowEvidencePicks
                            ? { castCostPicks: bestowEvidencePicks }
                            : {}),
                    });
                    if (moves.length >= MAX_COMBINATIONS) return moves;
                }
            }
        }
    }

    // CR 702.37a/c — the MORPH cast mode: "You may cast this card as a 2/2
    // face-down creature with no text, no name, no subtypes, and no mana cost
    // by paying {3} rather than paying its mana cost." A third variant axis
    // beside the printed-cost loop and Bestow, and for the same reason Bestow
    // is one: it replaces the base cost (the rule's flat {3}, never the
    // printed one) AND the object cast (a face-down 2/2 with no text, hence
    // no targets, no modes and no X — `morphCards.test.ts` enforces that a
    // morph card declares none of those, so there is nothing here to thread).
    //
    // The Bot needs this variant for the same reason it needed Bestow: every
    // other alternative cost only changes what the caster PAYS, so skipping
    // one is merely suboptimal, while skipping this one puts a whole class of
    // board state — a face-down creature, and the unmorph line that follows —
    // permanently out of reach.
    const morphCast = morphCastAlternativeCost(def ?? undefined);
    if (morphCast && chosenAltCost === undefined) {
        const morphCost = normalizeManaCost(morphCast.mana ?? {}, {
            chosenX: 0,
        });
        foldFlashSurchargeCost(morphCost, flashSurcharge, flashSurchargeOwed);
        // CR 601.2f / 702.37c / 707.2 (issue #2970 review) — the same
        // battlefield cost modifiers every other cast branch folds, but read
        // against the FACE-DOWN characteristics: a face-down spell is a
        // colourless, nameless 2/2 creature spell, so "any effects … that
        // would apply to casting a card with these characteristics" are the
        // ones keyed on those, not on the real card's. The instance is still
        // face up at enumeration time, hence the throwaway view — the SAME one
        // `announceCast` and `getLegalActions` price against, so the tap plan
        // and the charged total cannot disagree. This was previously written
        // off as unreachable in the shipped pool; it is not — Gloom
        // (`lea/black.cards.ts`) keys on colour, which a face-down spell loses, and
        // taxed a face-down Exalted Angel {3}.
        const morphModifiers = getCostModifiers(
            state,
            // The shared seam, not a local `faceDownCastView` call: every site
            // that prices a cast asks `castSubjectView` what the announced cast
            // IS, so the enumerator, the gate and the payment cannot drift
            // apart when a new mode needs a view (PR #3302 review finding 1).
            castSubjectView(card, morphCast.id),
            "spell",
            undefined,
            player.id
        );
        applyCostModifiers(morphCost, morphModifiers);
        const morphTapPlanList = castTapPlans(state, player, morphCost);
        for (let j = 0; j < morphTapPlanList.length; j++) {
            const morphTapPlan = morphTapPlanList[j];
            moves.push({
                kind: "cast-spell",
                cardInstanceId: card.id,
                alternativeCostId: morphCast.id,
                targets: [],
                confirmTargets: false,
                tapPlan: morphTapPlan,
            });
            if (moves.length >= MAX_COMBINATIONS) return moves;
        }
    }

    // CR 702.109a (issue #1964) / CR 702.185a (issue #1268) — the PRICE-ONLY
    // cast modes, Dash and Warp. "You may cast this creature by paying [cost]
    // rather than paying its mana cost": unlike Bestow/Morph/Overload, neither
    // changes anything about the object cast — same creature, same (usually
    // absent) targets — only what the caster PAYS and what later happens to the
    // permanent. One loop rather than two branches, because a second copy is
    // how the first one would ship with a fix the other never got.
    //
    // They were entirely unreachable to the Bot without this: the printed-cost
    // loop above reads only `getInstanceManaCost` (the PRINTED cost), so a card
    // whose printed cost the Bot can't afford — the exact situation both
    // keywords exist for — enumerates ZERO cast moves, and the value model has
    // nothing to bite on without the discounted Move for the search to choose.
    //
    // No shipped card of either kind carries a spell-level
    // `targetRequirement`/`modes` (CR 702.109 dash creatures are never modal,
    // and a creature's own ETB target, if any, belongs to its TRIGGERED ability
    // — announced when THAT ability goes on the stack, CR 603.3d, never to the
    // cast itself) — skip enumerating (fail CLOSED) rather than silently drop a
    // target group a future such card might carry. Also skipped under the
    // `lifeInsteadOfMana` replacement (CR 118.9 stacking with another cost
    // replacement is an edge case no shipped card combination reaches).
    // CR 702.185a — Warp's own permission names the HAND ("you may cast this
    // card from your hand by paying [cost]"), which Dash's (702.109a) does not.
    // Offered from anywhere else it would let a warp-exiled card be re-cast for
    // its warp cost, re-arming its own exile for ever; the same gate is applied
    // by `affordableAlternativeCosts` and at both cast-commit sites.
    // CR 702.176a — Impending rides the same loop: its cost is an untargeted
    // alternative cost on a creature card, and what it changes (time counters,
    // "not a creature" while they last) is stamped by the cast-mode census
    // (`gre/castMode.ts`), so the search sees the two boards side by side.
    const priceOnlyCosts = [def?.dash].concat(
        card.zone === "hand" ? [def?.warp] : [],
        [def?.impending]
    );
    for (let j = 0; j < priceOnlyCosts.length; j++) {
        const priceOnlyCost = priceOnlyCosts[j];
        if (
            priceOnlyCost &&
            lifeInsteadOfMana === undefined &&
            chosenAltCost === undefined &&
            !def?.targetRequirement &&
            !(def?.modes && def.modes.length > 0)
        ) {
            const altCost = normalizeManaCost(priceOnlyCost.mana ?? {}, {
                chosenX: 0,
            });
            foldFlashSurchargeCost(altCost, flashSurcharge, flashSurchargeOwed);
            // CR 601.2f — the same battlefield cost modifiers every other cast
            // branch folds.
            const altModifiers = getCostModifiers(
                state,
                card,
                "spell",
                undefined,
                player.id
            );
            applyCostModifiers(altCost, altModifiers);
            const altTapPlanList = castTapPlans(state, player, altCost, {
                cardInstanceId: card.id,
                cardDef: def,
            });
            for (let k = 0; k < altTapPlanList.length; k++) {
                const altTapPlan = altTapPlanList[k];
                moves.push({
                    kind: "cast-spell",
                    cardInstanceId: card.id,
                    alternativeCostId: priceOnlyCost.id,
                    targets: [],
                    confirmTargets: false,
                    tapPlan: altTapPlan,
                });
                if (moves.length >= MAX_COMBINATIONS) return moves;
            }
        }
    }

    // CR 702.96a (issue #3215) — the OVERLOAD cast mode: "You may choose to pay
    // [cost] rather than pay this spell's mana cost", and if you do, every
    // "target" in the spell's text becomes "each". A FIFTH variant axis, and the
    // one the printed-cost loop above can never stand in for: an overload cast
    // is a different SPELL, not a cheaper one — overloaded Damn is a wrath and
    // printed Damn is a removal spell, and the search cannot prefer either
    // unless it can see both. The two enumerate side by side, so the tree picks
    // on the resulting board rather than on price.
    //
    // Unlike the Dash branch above, this one deliberately does NOT skip a card
    // carrying a `targetRequirement`: every overload card has one — it is the
    // requirement CR 702.96b rewrites — and the overloaded cast announces no
    // targets against it (`targets: []`, exactly the morph shape). The modal
    // case is likewise not a reason to skip: `announceCast` ignores a chosen
    // mode's requirement for an overload cast for the same CR 702.96a reason.
    if (
        def?.overload &&
        lifeInsteadOfMana === undefined &&
        // CR 118.9a — overload is an alternative cost; it never rides on
        // another one.
        chosenAltCost === undefined
    ) {
        const overloadCost = normalizeManaCost(def.overload.mana ?? {}, {
            chosenX: 0,
        });
        foldFlashSurchargeCost(
            overloadCost,
            flashSurcharge,
            flashSurchargeOwed
        );
        // CR 601.2f–h — 702.96a routes an overload cast through the ordinary
        // alternative-cost rules, so the same battlefield cost modifiers every
        // other cast branch folds apply to the OVERLOAD cost, not the printed
        // one.
        const overloadModifiers = getCostModifiers(
            state,
            card,
            "spell",
            undefined,
            player.id
        );
        applyCostModifiers(overloadCost, overloadModifiers);
        const overloadTapPlanList = castTapPlans(state, player, overloadCost, {
            cardInstanceId: card.id,
            cardDef: def,
        });
        for (let j = 0; j < overloadTapPlanList.length; j++) {
            const overloadTapPlan = overloadTapPlanList[j];
            moves.push({
                kind: "cast-spell",
                cardInstanceId: card.id,
                alternativeCostId: def.overload.id,
                targets: [],
                confirmTargets: false,
                tapPlan: overloadTapPlan,
            });
            if (moves.length >= MAX_COMBINATIONS) return moves;
        }
    }

    // CR 716.3 / 709.3 — the INDEPENDENT cast options (`castMode.ts`): the
    // Adventure and a split card's two halves, i.e. every option that is a
    // different SPELL rather than a cheaper price for the printed one. This is
    // the seam that makes both mechanics reachable for the Bot
    // (`.claude/rules/gre-development.md` § Bot reachability): Petty Theft is
    // an instant-speed bounce and Brazen Borrower a 3/1 flier, Wane is a
    // Disenchant and Wax a combat trick, so each enumerates side by side with
    // the others and the tree picks on the resulting board.
    //
    // Unlike every branch above they must enumerate TARGETS: each half carries
    // its own `targetRequirement` (CR 716.3a / 709.3a — only the chosen half is
    // evaluated), so the target tuples are built against the SUBJECT view, not
    // the printed card. Without that the Bot would offer a zero-target cast the
    // mutation refuses, which is the #2283/#2284 bot-freeze shape.
    //
    // `independentCastOptionsFor` (not the per-mechanic builders) is what
    // withdraws the Adventure on a card exiled by its own Adventure
    // (CR 716.3d) and what a third such mode would join.
    const altList =
        chosenAltCost === undefined
            ? // CR 712.8c — a modal card's back face only where the licence this
              // cast rides reaches it: the authority `getLegalActions` and
              // `announceCast` ask.
              independentCastOptionsFor(
                  card,
                  modalBackCastLicensed(
                      state,
                      player,
                      card,
                      castFromZone,
                      player.id
                  ),
                  castFromZone === "exile"
                      ? { state, casterId: player.id }
                      : undefined
              )
            : // CR 601.2b — "a player can't apply two alternative methods of
              // casting or two alternative costs to a single spell": an Adventure
              // never rides on a chosen alternative cost (issue #4900). A split
              // card gets here with one only as a board permission's free cast of
              // ONE half (CR 709.3), whose id names that half: choosing a half is
              // no alternative cost, so it is the one option this pass walks.
              isFaceChoiceCastId(def ?? undefined, chosenAltCost.id)
              ? [chosenAltCost]
              : [];
    for (let j = 0; j < altList.length; j++) {
        const alt = altList[j];
        // CR 601.2b / 118.9a (PR review finding 1) — "a player can't apply two
        // alternative methods of casting … to a single spell", and a cast off
        // a permission that REPLACES the mana cost with life (Bolas's Citadel)
        // is one such method. A second one is refused by `announceCast`, so
        // its Move must not be enumerated — the #2283/#2284 freeze shape, and
        // the reason the dash and overload branches above keep their own
        // `lifeInsteadOfMana` guards. `ridesManaCostReplacement` names the
        // exemptions, for the reasons `announceCast`'s own states: choosing a
        // split half (CR 709.3) or a modal back face (CR 712.8b) is not a
        // price at all, and the Adventure's ruling says it is no alternative
        // cost (issue #7570).
        //
        // CR 601.3e (issues #7205, #7526) — off the top of the library both
        // questions are asked of THIS announcement's grant, never the whole
        // card's `lifeInsteadOfMana`: a filtered permission's uncovered half
        // is no cast, and an Adventure (Chop Down under a Melek-shaped grant)
        // may be licensed by a grant that keeps the mana cost while the
        // printed card rides the Citadel. `getLegalActions` and `announceCast`
        // answer through the same predicate.
        if (
            castFromZone === "library"
                ? !libraryTopAnnouncementLicensed(
                      state,
                      player,
                      card,
                      alt.id,
                      opts?.declineManaCostReplacement
                  )
                : lifeInsteadOfMana !== undefined &&
                  !ridesManaCostReplacement(def ?? undefined, alt.id)
        ) {
            continue;
        }
        // CR 601.3c / 118.9b, per half (CR 709.3a) — a half that only a board
        // permission licenses right now is cast under it or not at all, so its
        // paid announcement is a Move `announceCast` refuses. The free one
        // rides its own id and passes.
        if (
            !isCastPermissionAltCostId(alt.id) &&
            castPermissionRequiredFor(
                state,
                player.id,
                card,
                castFromZone,
                alt.id
            )
        ) {
            continue;
        }
        const subject = castSubjectView(card, alt.id);
        const subjectDef = castSubjectDefinition(def ?? undefined, alt.id);
        // CR 709.3 (issue #3344) — from a NON-hand zone the half pays what
        // that zone's permission says, not its own printed cost: the escape
        // cost under Underworld Breach, no mana at all off a Bolas's Citadel.
        // `castAlternativeCostForZone` is the SAME seam `announceCast`
        // resolves the announced option through, so the tap plan the Bot
        // builds and the total the mutation charges cannot disagree — the
        // #2283/#2284 bot-freeze shape. Identity for a hand cast and for the
        // Adventure, which is priced by its own alternative characteristics
        // (CR 716.3a) unless a permission replaces the mana cost (issue #7570).
        const zoneAlt = castAlternativeCostForZone(
            state,
            card,
            castFromZone,
            alt.id,
            alt,
            opts?.declineManaCostReplacement
        );
        const altCost = normalizeManaCost(zoneAlt?.mana ?? {}, { chosenX: 0 });
        foldFlashSurchargeCost(altCost, flashSurcharge, flashSurchargeOwed);
        // CR 601.2f–h — 716.3 / 709.3 route these casts through the
        // ordinary alternative-cost rules, so the battlefield cost
        // modifiers every other cast branch folds apply to the HALF's cost.
        applyCostModifiers(
            altCost,
            getCostModifiers(state, subject, "spell", undefined, player.id)
        );
        const altTapPlans = castTapPlans(state, player, altCost, {
            cardInstanceId: card.id,
            cardDef: subjectDef,
        });
        if (altTapPlans.length === 0) continue;
        // Plan loop outside the target loop, for the reason the printed-cost
        // branch gives (PR #3566 review finding 5).
        // CR 119.4 / 709.3b — the life a cost-replacing library-top permission
        // (Bolas's Citadel) charges for THIS half, read from the same single
        // authority the gate and all three commit sites read. 0 for every other
        // cast, and a half the caster cannot pay for is dropped rather than
        // offered — `getLegalActions` refuses it too.
        //
        // Keyed on the ZONE, never on the whole card's `lifeInsteadOfMana`
        // (issue #7205): a filtered grant may license the HALF under a
        // different permission than the card, and the half's grant is what
        // `castRawManaCost` and `announceCast` charge (CR 601.3e).
        // CR 607.2b / 709.3b — likewise out of exile under a linked-exile
        // permission that replaces the mana cost: the announced half's or
        // Adventure's own mana value, the amount `announceCast` charges.
        const altPayLife =
            castFromZone === "library"
                ? libraryTopCastLifeCost(
                      state,
                      player,
                      card,
                      alt.id,
                      opts?.declineManaCostReplacement
                  )
                : castFromZone === "exile"
                  ? (lifeForManaCostPayment(
                        state,
                        card,
                        "exile",
                        alt.id,
                        opts?.declineManaCostReplacement
                    )?.life ?? 0)
                  : 0;
        if (altPayLife > player.life) continue;
        // CR 601.2c — EVERY group the subject announces, in order: a fused
        // split spell (CR 702.102b) announces the left half's group and then
        // the right half's as an additional one.
        const altGroups: (TargetRequirement | undefined)[] = [
            subjectDef?.targetRequirement,
        ].concat(subjectDef?.additionalTargetRequirements ?? []);
        const altLastReq = altGroups[altGroups.length - 1];
        // CR 601.2c (issue #4193) — the SUBJECT's script, paired with the
        // SUBJECT's requirements above: an Adventure or split half is its own
        // definition (CR 716.3a/b, ADR 0120 §4), so reading the printed card
        // here would pick one half's targets by the other half's rules.
        const altOrdered = orderedGroupFlags(
            announcedRoleScript(subjectDef, undefined),
            altGroups,
            undefined
        );
        for (let k = 0; k < altTapPlans.length; k++) {
            const altTapPlan = altTapPlans[k];
            const entries6 = enumerateTargetGroupTuples(
                state,
                player,
                subject,
                altGroups,
                undefined,
                undefined,
                altOrdered
            );
            for (let i2 = 0; i2 < entries6.length; i2++) {
                const { targets, lastGroupSize } = entries6[i2];
                moves.push({
                    kind: "cast-spell",
                    cardInstanceId: card.id,
                    alternativeCostId: alt.id,
                    targets,
                    confirmTargets: announcedTargetsNeedConfirm(
                        altLastReq,
                        lastGroupSize,
                        undefined
                    ),
                    tapPlan: altTapPlan,
                    ...(altPayLife > 0 ? { payLife: altPayLife } : {}),
                });
                if (moves.length >= MAX_COMBINATIONS) return moves;
            }
        }
    }
    return moves;
}

// ---------------------------------------------------------------------------
// Activated abilities (conservative: tap + mana stack abilities only)
// ---------------------------------------------------------------------------

/** CR 107.3a — a backstop on the chosen-X walk in
 *  {@link enumerateAbilityMoves}: the walk stops at the first X the payment
 *  planner cannot fund, which on any real board comes long before this. */
const MAX_ACTIVATION_X = 20;

function enumerateAbilityMoves(
    state: GameState,
    player: PlayerState,
    perm: CardInstanceState,
    opts?: {
        anyPlayerOnly?: boolean;
        zone?: "battlefield" | "graveyard" | "hand" | "exile";
        /** Issue #2265 — see `enumerateCastMoves`' `onTruncated`. */
        onTruncated?: (t: ModeCombinationTruncation) => void;
    }
): Move[] {
    // CR 611.2a / 613.1f (layer 6) — read the POST-LAYER ability set, the
    // same authority every other consumer reads (`getEffectiveActivatedAbilities`),
    // not the definition's printed list. A permanent whose definition declares
    // NO activated abilities can still hold granted ones (an Aura's
    // `activated-grant` static effect, a resolving `grantActivatedAbility`),
    // and the printed-list-only early return this replaces made every such
    // grant invisible to the bot (issue #2469). The authority also applies
    // the "loses all abilities" rule PER ability by timestamp (CR 613.7,
    // `grantOutrankedByAbilityLoss`) rather than the coarse all-or-nothing
    // this enumerator used to apply on `abilitiesSuppressedBy`: a grant
    // NEWER than the suppression survives, one older does not.
    // CR 701.61a — a forage cost is one variant per half the payer can pay,
    // each flattened so every gate and picker below reads plain legs; no open
    // half drops the ability (CR 118.3).
    const effectiveAbilities = getEffectiveActivatedAbilities(perm).flatMap(
        (
            entry
        ): {
            ability: ActivatedAbility;
            forageHalf?: ForageHalf;
        }[] =>
            entry.ability.cost.forage
                ? openForageHalvesFor(state, player, perm.id).map((half) => ({
                      ability: {
                          ...entry.ability,
                          cost: flattenForageCost(entry.ability.cost, half),
                      },
                      forageHalf: half,
                  }))
                : [entry]
    );
    if (effectiveAbilities.length === 0) return [];

    const fromGraveyard = opts?.zone === "graveyard";
    const fromHand = opts?.zone === "hand";
    const fromExile = opts?.zone === "exile";
    const moves: Move[] = [];
    for (let j = 0; j < effectiveAbilities.length; j++) {
        const { ability, forageHalf } = effectiveAbilities[j];
        // When scanning an opponent's permanent (CR 113.3c / 602.1), only "any
        // player may activate" and "only your opponents may activate" abilities
        // are legal for this player.
        if (
            opts?.anyPlayerOnly &&
            !ability.activatableByAnyPlayer &&
            !ability.activatableByOpponentsOnly
        )
            continue;
        // On the player's OWN permanent, an "only your opponents may activate"
        // ability (Clergy) is never a legal move for the controller (CR 602.1).
        if (!opts?.anyPlayerOnly && ability.activatableByOpponentsOnly)
            continue;
        // CR 113.6 / 702.29a / 702.129a — a zone-restricted ability functions
        // ONLY from the zone it opts into: Cycling (`activateFromHand`) from
        // the hand, Ashen Ghoul / Eternalize (`activateFromGraveyard`) from the
        // graveyard. Mirrors the server gate (`game.ts` activateAbility) and
        // the human UI gate (`getStackAbilities` / `getGraveyardStackAbilities`,
        // src/lib/card-utils.ts).
        //
        // Before issue #2339 this enumerator scanned the BATTLEFIELD only and
        // skipped both flags unconditionally, so the bot was structurally blind
        // to every graveyard-source ability — Ashen Ghoul included. `zone` now
        // says which zone the caller is scanning, and the gate is the same
        // rule read from either side.
        if (fromGraveyard) {
            if (!ability.activateFromGraveyard) continue;
            // A card in a graveyard is not a permanent (CR 110.1), so it has no
            // tap state and a {T} leg is unpayable there.
            if (ability.cost.tap) continue;
        } else if (fromHand) {
            // CR 702.29a / 702.49a (issue #2390) — the HAND scan, the exact
            // twin of the graveyard one above. Until this issue no caller
            // passed `zone: "hand"` at all, so the `else` below skipped every
            // `activateFromHand` ability and the bot was structurally blind to
            // Cycling and to Ninjutsu alike: not a bad evaluation, no move.
            if (!ability.activateFromHand) continue;
            // A card in hand is not a permanent (CR 110.1) — no tap state, so
            // a {T} leg is unpayable there.
            if (ability.cost.tap) continue;
        } else if (fromExile) {
            // CR 113.6b / 602.2 — the EXILE scan: an ability GRANTED to an
            // exiled card ("Activate only if this card is exiled", Q, Stacking
            // the Deck) functions only there. An exiled card is not a
            // permanent (CR 110.1), so a {T} leg is unpayable.
            if (!ability.activateFromExile) continue;
            if (ability.cost.tap) continue;
        } else if (
            ability.activateFromHand ||
            ability.activateFromGraveyard ||
            ability.activateFromExile
        ) {
            continue;
        }
        // Only abilities that use the stack are macro-moves here; mana abilities
        // are funded on demand by the cast planner. The one exception, a mana
        // ability whose cost gives up a chosen permanent or card (CR 118.1),
        // is its own window: `enumerateDecisionCostManaMoves`.
        if (!ability.useStack) continue;
        // CR 602.5 (issue #3441) — the ability's own printed restriction
        // (`canActivate`), evaluated through the SAME predicate the mutation's
        // legality gate reads, against the source exactly as the server
        // resolves it (a battlefield permanent, or the graveyard/hand card of
        // a zone-restricted ability). This used to skip every closure-gated
        // ability outright, so the bot never activated Barbarian Ring's
        // threshold ability even when the server would have accepted it. The
        // per-turn cap (`oncePerTurn` / `maxActivationsPerTurn`) is read there
        // too, through `activationCap`.
        if (activationPreconditionViolation(state, perm, ability) !== null) {
            continue;
        }
        // CR 606 (issue #2491) — a loyalty ability (planeswalker) carries a
        // signed `cost.loyalty` and three restrictions: the per-permanent
        // once-per-turn lock (CR 606.3), the controller's own main phase with
        // an empty stack (CR 606.3), and the negative-cost floor (CR 606.6).
        // This enumerator used to skip every one of them unconditionally — 13
        // shipped planeswalkers, 37 loyalty abilities, none reachable by the
        // bot — because the rule lived only on the mutation path and
        // `convex/gre/**` cannot import `convex/game.ts`. The rule now lives
        // HERE, in pure engine code (`gre/loyalty.ts`), and the mutation's
        // `assertLoyaltyActivationLegal` is a throwing wrapper over this exact
        // predicate. One authority, so the enumerator can never offer a
        // loyalty move the server rejects — the divergence that half-applies
        // the bot's `activateAbility → selectTarget` sequence.
        if (loyaltyActivationViolation(state, perm, ability) !== null) continue;
        // CR 702.142a (Boast, issue #2375) — "Activate only if this creature
        // attacked this turn". A DECLARATIVE field, so every consumer (not
        // only this enumerator, which since issue #3441 also evaluates a
        // `canActivate` closure) can read it. Mirrors the server's own
        // `assertActivationTimingLegal`; `hasAttackedThisTurn` is absent (not
        // `false`) when the creature did not attack, so the comparison is
        // against `true`.
        if (
            ability.requiresAttackedThisTurn &&
            perm.hasAttackedThisTurn !== true
        ) {
            continue;
        }
        // CR 717.2a (issue #3234) — the class level gates, DECLARATIVE for
        // exactly the reason the Boast one above is. Shared predicate
        // with the server's `assertActivationTimingLegal`, so this enumerator
        // can never offer a level-up the mutation would reject.
        if (classLevelActivationViolation(perm, ability) !== null) continue;
        // CR 611.1 — a self-animate ability (manlands: Mishra's Factory, Jade
        // Statue) is a no-op while the source is already animated (one
        // animation at a time; `state.ts` `animateAsCreature` returns early
        // when `card.animation` is set). Enumerating it would let the bot pay
        // the activation cost for zero gain, so it's not a legal macro-move
        // while animated — unless a later effect took the creature type away,
        // when activating again does change something (issue #7212).
        if (isAnimatedCreature(ability, perm)) {
            continue;
        }
        // CR 702.171a/b — saddling an already-saddled permanent is legal but
        // changes nothing (the designation is held until end of turn), so
        // paying the tap-other cost again is pure loss — the self-animate
        // reasoning right above, for the designation.
        if (perm.saddled === true && onlySaddlesSelf(ability)) {
            continue;
        }
        // CR 117.1b — phase/turn restrictions.
        if (
            ability.activationPhaseRestriction &&
            ability.activationPhaseRestriction.length > 0 &&
            !ability.activationPhaseRestriction.includes(state.phase)
        ) {
            continue;
        }
        if (ability.controllerTurnOnly && state.activePlayerId !== player.id) {
            continue;
        }
        // CR 602.5d / 307.5 — "activate only as a sorcery" (Equip is the
        // canonical shape). Without this the enumerator hands the bot an
        // Equip move in DECLARE_ATTACKERS; the server rejects it, but a
        // TARGETED ability rejected mid-chain leaves the bot's `activateAbility
        // → selectTarget` sequence half-applied. Mirrors the server's own
        // `assertActivationTimingLegal`.
        if (ability.sorcerySpeedOnly && !isSorceryTimingFor(state, player.id)) {
            continue;
        }
        // Tap cost: source must be untapped and not summoning-locked.
        if (ability.cost.tap) {
            if (perm.isTapped) continue;
            if (isTapLockedBySummoningSickness(perm)) continue;
        }
        // CR 118.3 — "discard the last card you drew this turn" cost
        // (Jandor's Ring) is unpayable when no such card is in hand.
        if (ability.cost.discardLastDrawn && !canPayDiscardLastDrawn(player)) {
            continue;
        }
        // CR 118 / 122.1c — "remove N <type> counters" (Thallid) is unpayable
        // when the source is short. The server validates this up front and
        // throws, so without the gate the bot enumerates — and, since issue
        // #1920 made an activation's payoff visible, PREFERS — a move the
        // mutation rejects. Measured before this gate: a Thallid with one spore
        // counter, turn 3 precombat main, 200 iterations at seed 1, chose the
        // activation (1.0 against `pass` 0.99826) while `main` chose `pass`.
        if (
            ability.cost.removeCounter &&
            !canPayRemoveCounterCost(perm, ability.cost.removeCounter)
        ) {
            continue;
        }
        // CR 119.4 — a life cost is unpayable below that much life; the server
        // throws "Not enough life" on the same comparison.
        if (
            ability.cost.life !== undefined &&
            !canPayLifeCost(player, ability.cost.life)
        ) {
            continue;
        }
        // CR 118.3 — "discard a card at random" is illegal with an EMPTY hand
        // (Ring of Renewal, Coral Helm); the server throws "No card in hand to
        // discard". The one cost leg whose payer does not throw — it clamps to
        // hand size — so it read as safe while being illegal, and the search
        // pushed an activation the mutation rejects.
        if (ability.cost.discardAtRandom && !canPayDiscardAtRandom(player)) {
            continue;
        }
        // CR 118.3 — "Exile the top card of your library" is illegal with an
        // EMPTY library; the server throws "No card in library to exile".
        if (
            ability.cost.exileTopOfLibrary &&
            !canPayExileTopOfLibrary(player)
        ) {
            continue;
        }
        // CR 602.1 / 118.5 — "sacrifice a permanent matching <filter>" cost is
        // unpayable when no matching permanent is on the player's battlefield
        // (Atog, Ashnod's Altar, Orcish Mechanics, etc.). Matched through
        // `effectivePermanentView` — the SAME view the server's candidate scan
        // (`sacrificeCandidates`) uses. A raw `CardInstanceState` carries no
        // derived `colors`, so a colour-filtered cost (Thelonite Monk's
        // "a green creature", Homarid Spawning Bed's "a blue creature",
        // Freyalise Supplicant's "a red or white creature") matched nothing and
        // the bot dropped the whole activation as illegal (issue #1209).
        // CR 602.1 / 118.5 (issue #2398) — the cost gives up
        // `sacrificeFilterCount` matching permanents ("Sacrifice ten nonland
        // permanents", Bolas's Citadel), defaulting to 1. Counted, not merely
        // existence-checked, so the bot never enumerates an activation the
        // server would reject for want of victims.
        // CR 602.1a — `returnToHandFilter` ("Return an Elf you control to its
        // owner's hand") is gated by the same count, through the one leg list
        // `permanentGiveUpCostLegs`.
        if (
            !canPayPermanentGiveUpCostLegs(
                ability.cost,
                (filter) =>
                    player.battlefield.filter((c) =>
                        matchesPermanentFilter(
                            effectivePermanentView(state, c),
                            filter,
                            {
                                selfControllerId: player.id,
                                // CR 109.2 (issue #2367) — "Sacrifice ANOTHER
                                // artifact" (Legion Extruder): the source
                                // can't pay its own cost with itself. Without
                                // this id an `excludeSource` filter matches
                                // nothing here (fail-closed) and the bot
                                // simply never enumerates the activation.
                                selfInstanceId: perm.id,
                                // "Sacrifice enchanted creature": the
                                // `hostOfSource` filter fails closed without
                                // the host.
                                selfAttachedToId: perm.attachedTo,
                                supertypesOf: liveSupertypesOf,
                            }
                        )
                    ).length
            )
        ) {
            continue;
        }
        // CR 602.1 / 118.3 — "discard a card matching <filter>" cost
        // (Survival of the Fittest) is unpayable when no matching card is in
        // the player's hand.
        if (
            ability.cost.discardFilter &&
            player.hand.filter((c) =>
                handCardMatchesFilter(c, ability.cost.discardFilter!.filter)
            ).length < ability.cost.discardFilter.count
        ) {
            continue;
        }
        // CR 602.1 / 118.5 — "exile N cards from a single graveyard" cost
        // (Night Soil) is unpayable unless one graveyard holds enough matching
        // cards. The whole cost must come from ONE graveyard (CR 118.5).
        if (ability.cost.exileFromGraveyard) {
            const { count, cardType, owner } = ability.cost.exileFromGraveyard;
            // CR 118.5 — `owner: "you"` restricts the source to the activating
            // player's own graveyard (Grim Lavamancer); default = any player's.
            const sources = owner === "you" ? [player] : state.players;
            const payable = sources.some(
                (p) =>
                    p.graveyard.filter(
                        (c) =>
                            cardType === undefined || c.types.includes(cardType)
                    ).length >= count
            );
            if (!payable) continue;
            // CR 701.59b — below the threshold there is no choice to make.
            if (
                activationEvidenceUnpayable(
                    ability.cost.exileFromGraveyard,
                    player
                )
            ) {
                continue;
            }
        }
        // CR 602.1 / 118.8 — "tap N untapped permanents matching <filter> you
        // control" cost is unpayable without N matching untapped permanents
        // other than the source (Hand of Justice).
        if (ability.cost.tapOtherFilter) {
            const { filter } = ability.cost.tapOtherFilter;
            const available = player.battlefield
                .filter(
                    (c) =>
                        c.id !== perm.id &&
                        !c.isTapped &&
                        // Same view the server's `tapOtherCandidates` uses —
                        // a raw instance has no derived `colors`, so Hand of
                        // Justice's "three untapped WHITE creatures you
                        // control" matched nothing here and the enumerator
                        // emitted ZERO activations for it (issue #1209).
                        matchesPermanentFilter(
                            effectivePermanentView(state, c),
                            filter,
                            {
                                selfControllerId: player.id,
                                supertypesOf: liveSupertypesOf,
                            }
                        )
                )
                .map((c) => ({
                    id: c.id,
                    // CR 702.122b / 702.171c — effective power plus the
                    // bonus the creature carries for this cost.
                    power: crewPowerContribution(
                        getEffectivePower(state, c),
                        tapOtherPowerBonus(
                            ability.cost.tapOtherFilter!,
                            liveStaticDefinition(c)
                        )
                    ),
                }));
            if (!canPayTapOtherCost(ability.cost.tapOtherFilter, available))
                continue;
        }
        // CR 107.3 (issue #3117) — `xFromTargetSpellMv` (Reflecting Mirror)
        // prices X from the CHOSEN spell target, so unlike every other leg
        // below it cannot be resolved once for the whole ability: it is
        // computed PER TARGET TUPLE, once `targets` is known, right below the
        // `enumerateTargetGroupTuples` loop — through the same
        // `deriveXFromTargetSpellMv` + `resolveAbilityManaCost` the mutation
        // commits with.
        const hasDerivedX = ability.cost.xFromTargetSpellMv !== undefined;
        // CR 107.3a — a player-CHOSEN X in the activation cost: the activator
        // announces it as part of activating, so the Bot enumerates it as a
        // move axis (`chosenX`), the way the cast path enumerates an `{X}`
        // spell. A DERIVED X (`xFromTargetSpellMv`) is priced per target below.
        const hasChosenX =
            typeof ability.cost.mana?.X === "string" && !hasDerivedX;
        // FEM Merseine (CR 601.2f / 202.3) — "Pay enchanted creature's mana
        // cost": fold the attached host's printed cost into the affordability
        // check so the Brain only offers the activation when it can pay.
        let hostNorm: Record<string, number> | undefined;
        if (ability.cost.manaEqualToEnchantedCreatureCost) {
            const hostId = perm.attachedTo;
            const host = hostId
                ? state.players
                      .flatMap((p) => p.battlefield)
                      .find((c) => c.id === hostId)
                : undefined;
            if (!host) continue;
            const hostCardId = (host.card as { id?: string }).id;
            const hostCost = (
                hostCardId ? tryGetDefinition(hostCardId) : undefined
            )?.manaCost;
            hostNorm = hostCost ? normalizeManaCost(hostCost) : {};
        }
        const costModifiers = hasDerivedX
            ? undefined
            : getCostModifiers(state, perm, "ability", ability, player.id);
        // Mana cost: must be payable. The {T} part of the cost is not paid by
        // the tap plan — which is exactly why the source must be BARRED from
        // it (issue #3081): the server re-checks the source UNTAPPED when it
        // commits the activation (CR 302.1), so a plan that spent it for mana
        // gets the whole activation dropped at commit. Priced per announced X
        // (`undefined` for an ability with no chosen X); a restricted X
        // (`xSpendColors`, "Spend only white mana on X") folds under its own
        // key, so the planner never pays it with another colour.
        const priceAt = (
            chosenX: number | undefined
        ): Record<string, number> => {
            const manaCost: Record<string, number> =
                ability.cost.mana && !hasDerivedX
                    ? normalizeManaCost(
                          ability.cost.mana,
                          chosenX !== undefined ? { chosenX } : {}
                      )
                    : {};
            const entries2 = Object.entries(hostNorm ?? {});
            for (let i = 0; i < entries2.length; i++) {
                const [sym, amt] = entries2[i];
                manaCost[sym] = (manaCost[sym] ?? 0) + amt;
            }
            // Chromatic Armor (CR 601.2f) — "{X}: … X is the number of
            // sleight counters": fold the source's own counter count into the
            // affordability check so the Brain only offers the activation
            // when it can pay.
            if (ability.cost.manaEqualToCounterCount) {
                const have =
                    perm.counters?.[
                        ability.cost.manaEqualToCounterCount.type
                    ] ?? 0;
                if (have > 0) manaCost.X = (manaCost.X ?? 0) + have;
            }
            // CR 601.2f (ADR 0096) — fold the SAME cost modifiers the server
            // charges at both `activateAbility` commit paths: the battlefield
            // `cost-modifier` scan plus the announced ability's own
            // `cost.selfReduction`, so a reduction the server honours is
            // visible to the search.
            if (costModifiers) applyCostModifiers(manaCost, costModifiers);
            return manaCost;
        };
        // CR 602.1 (issue #3081) — the source is barred from funding its own
        // activation when the cost really taps it. An ability with no `{T}`
        // may still be funded by its own source, as before.
        //
        // Issue #4238 — an `animatesSelf` ability PREFERS another source too:
        // its own mana would tap the land it animates, and a tapped creature
        // can neither attack nor block (CR 508.1a / 509.1a), the tap outliving
        // the animation (CR 502.3). Unlike the `{T}` bar this is a preference,
        // not a legality: with no other source the move stays enumerated on
        // the self-paying plan, and `isPointlessSelfAnimation` (search.ts)
        // reads it as the pointless activation it is.
        const planFunding = (cost: Record<string, number>) => {
            const barred = planManaPayment(
                state,
                player,
                cost,
                undefined,
                perm,
                ability.cost.tap || ability.animatesSelf ? perm.id : undefined
            );
            if (barred !== null || ability.cost.tap || !ability.animatesSelf) {
                return barred;
            }
            return planManaPayment(state, player, cost, undefined, perm);
        };
        // CR 107.4f / 602.2b — the ability's Phyrexian pips: each is one mana
        // of its colour or 2 life. The Bot takes the most-life split it can
        // FUND (the cast enumerator's preference), folding the mana-paid pips
        // AFTER the cost modifiers exactly as `resolveActivationManaCost`
        // charges them, and names the split on the move — the server's
        // default when none is named is most-life regardless of mana.
        const phyrexianOptions = phyrexianActivationLifePipOptions(
            ability.cost.mana,
            player.life - (ability.cost.life ?? 0)
        );
        const fundWithPhyrexian = (
            cost: Record<string, number>
        ): { plan: ManaTapPlan | null; lifePips?: number } => {
            if (phyrexianOptions.length === 0) {
                return { plan: planFunding(cost) };
            }
            for (let i = phyrexianOptions.length - 1; i >= 0; i--) {
                const lifePips = phyrexianOptions[i];
                const plan = planFunding(
                    foldPhyrexianManaAdditions(
                        { ...cost },
                        phyrexianManaAdditions(ability.cost.mana, lifePips)
                    )
                );
                if (plan !== null) return { plan, lifePips };
            }
            return { plan: null };
        };
        // CR 701.67a — a generic-substitution leg funds part of the mana by
        // tapping, so the plan is for what the taps leave, and the taps ride
        // on the move beside it.
        const fundAt = (chosenX: number | undefined) => {
            const manaCost = priceAt(chosenX);
            const substitution =
                ability.cost.tapOtherFilter?.substitutesGeneric !== undefined &&
                !hasDerivedX
                    ? planGenericSubstitution(
                          state,
                          player,
                          perm,
                          ability,
                          manaCost,
                          fundWithPhyrexian
                      )
                    : null;
            const funded: { plan: ManaTapPlan | null; lifePips?: number } =
                hasDerivedX
                    ? { plan: null, lifePips: undefined }
                    : (substitution?.funded ?? fundWithPhyrexian(manaCost));
            return { chosenX, funded, substitution };
        };
        // CR 107.3a — one funding variant per announceable X. The range is
        // `0..ceiling` where the ceiling is the first X the payment planner
        // itself cannot fund: the activation cost is monotone in X, and
        // `planManaPayment` is the authority the move's own `tapPlan` comes
        // from, so no X it would refuse is emitted and no greedy model of the
        // board's mana is duplicated here. An ability with no chosen X has
        // the single `undefined` variant.
        const fundingVariants: ReturnType<typeof fundAt>[] = [];
        if (hasChosenX) {
            for (let x = 0; x <= MAX_ACTIVATION_X; x++) {
                const variant = fundAt(x);
                if (variant.funded.plan === null) break;
                fundingVariants.push(variant);
            }
        } else {
            const variant = fundAt(undefined);
            if (hasDerivedX || variant.funded.plan !== null) {
                fundingVariants.push(variant);
            }
        }
        if (fundingVariants.length === 0) continue;
        // Largest X first: when the per-mode budget below truncates, it is
        // the near-pointless small announcements that are dropped.
        fundingVariants.reverse();

        // Modal activated abilities (CR 700.2 / 602.2b, issue #1341): one
        // variant per mode, each with its OWN target requirement — the same
        // shape modal spells use above. A non-modal ability keeps its single
        // ability-level requirement.
        //
        // Reflexive self-EXCLUDE (issue #2399) is applied through the SAME
        // shared helper `activateAbilityOnState` uses, so the bot enumerates
        // exactly the tuples the mutation would accept — an "ANOTHER target"
        // ability whose only other legal target is itself must yield NO move
        // here, not a move the server then rejects.
        const selfExcluded = (req: TargetRequirement | undefined) =>
            req
                ? applySourceDirectives(req, perm.id, perm.counters ?? {})
                : req;
        // CR 601.2c via CR 602.2b (issue #2361) — an activated ability may
        // declare ADDITIONAL independent target groups beyond its primary
        // requirement (Oko, Thief of Crowns' −5, whose two groups differ in
        // `controller` AND `powerFilter`). The ability-side twin of the cast
        // path's `groupsFor`: primary first, then each extra, flattened in
        // declaration order — the same order `finalizeTargetSelection` hands
        // the mutation, so the Effect Script's positional `{ target: N }` refs
        // line up. `AbilityMode` has no per-mode twin of the field, so the
        // extras are always read off the ability itself.
        const abilityExtraGroups = (
            ability.additionalTargetRequirements ?? []
        ).map((r) => selfExcluded(r));
        // Issue #2265 — one variant per announceable mode COMBINATION
        // (`announceableModeCombinations`, the question
        // `resolveActivationModes` asks). A single instance keeps its mode's
        // requirement plus the ability's extra groups; several flatten their
        // instance groups in printed order with no ability-level extras,
        // mirroring `activateAbilityOnState`'s `multiModeGroups`.
        const abilityModes = ability.modes;
        const abilityModeVariants: {
            chosenModeIds: string[] | undefined;
            groups: (TargetRequirement | undefined)[];
            groupInstances: number[] | undefined;
        }[] =
            abilityModes && abilityModes.length > 0
                ? announceableModeCombinations({
                      modes: abilityModes,
                      selection: ability.modeSelection,
                      // An activation has no kicker (CR 601.4 is a casting rule).
                      facts: announcementModeFacts(state, player),
                      isModeLegal: (modeId) =>
                          modeHasLegalTargets(
                              state,
                              abilityModes.find((m) => m.id === modeId)!,
                              targetingSourceFromCard(perm, false),
                              player.id,
                              undefined
                          ),
                      ownerName: `ability "${ability.id}"`,
                  }).map((ids) => {
                      if (ids.length === 1) {
                          const mode = abilityModes.find(
                              (m) => m.id === ids[0]
                          );
                          return {
                              chosenModeIds: ids,
                              groups: [
                                  selfExcluded(mode?.targetRequirement),
                              ].concat(abilityExtraGroups),
                              groupInstances: undefined,
                          };
                      }
                      const tagged = modeInstanceTargetGroups(
                          abilityModes,
                          ids
                      );
                      return {
                          chosenModeIds: ids,
                          groups: tagged.map((g) =>
                              selfExcluded(g.requirement)
                          ),
                          groupInstances: tagged.map((g) => g.instance),
                      };
                  })
                : [
                      {
                          chosenModeIds: undefined,
                          // Issue #7924 — a dynamic `getTargetRequirement`
                          // closure is resolved against the source through
                          // the SAME resolver the announcement uses, then
                          // enumerated like any static requirement.
                          groups: [
                              selfExcluded(
                                  abilityTargetRequirement(ability, perm, state)
                              ),
                          ].concat(abilityExtraGroups),
                          groupInstances: undefined,
                      },
                  ];
        const abilityPerModeCombination = abilityModeVariants.length > 1;
        const abilityModeLedger = modeCombinationLedger(
            abilityModeVariants.length
        );
        // CR 602.1 / 118 — the deferred cost legs (discard / exile-from-
        // graveyard / tap-other) are paid by NAMING cards, and the server never
        // commits the activation until they are named. The picks therefore ride
        // on the move (one variant per discard candidate worth searching over —
        // WHICH creature a tutor engine eats is the decision the card is
        // about), so the search applies exactly what the executor submits.
        // An empty list means a leg has no legal payment: not a legal move.
        const basePickVariants = enumerateActivationCostPicks(
            state,
            player,
            perm,
            ability
        );
        if (basePickVariants.length === 0) continue;

        for (let k = 0; k < fundingVariants.length; k++) {
            const { chosenX, funded, substitution } = fundingVariants[k];
            const tapPlan = funded.plan;
            const pickVariants = basePickVariants.map((picks) =>
                substitution
                    ? { ...picks, tapOtherIds: substitution.tapOtherIds }
                    : picks
            );
            for (let i2 = 0; i2 < abilityModeVariants.length; i2++) {
                const {
                    chosenModeIds,
                    groups: abilityGroups,
                    groupInstances,
                } = abilityModeVariants[i2];
                // CR 601.2c via CR 602.2b — one enumerator for both shapes (issue
                // #2870). The single-group case is `[req]`, which
                // `enumerateTargetGroupTuples` handles identically to the old
                // `enumerateTargetTuples` call while ALSO reporting how much of the
                // tuple belongs to the last group — the only group whose fill level
                // decides whether a trailing `confirmTargets` is owed. The
                // one-branch version read `req` (the FIRST group) against the WHOLE
                // flat tuple, so an ability with additional groups asked the wrong
                // requirement about the wrong count.
                // The ability-side twin of the cast path's identical guard
                // (#2905 review, item 3): a VARIABLE-count group does not
                // auto-advance inside the executor's one batched `selectTargets`, so
                // only the LAST group may be one — anything else needs a confirm
                // mid-batch the executor has no shape for, and its later picks would
                // land back on the first group. This is the precondition
                // `enumerateTargetGroupTuples` is written against; the site adopted
                // that enumerator without it. Vacuous today (Oko, Thief of Crowns'
                // −5 is the only ability with `additionalTargetRequirements` and
                // both its groups are `count: 1`), so the Bot declines to enumerate
                // rather than emitting an unexecutable move if one ever lands.
                if (
                    abilityGroups.slice(0, -1).some((g) => isVariableCount(g))
                ) {
                    continue;
                }
                const lastAbilityReq = abilityGroups[abilityGroups.length - 1];
                const entries3 = enumerateTargetGroupTuples(
                    state,
                    player,
                    perm,
                    abilityGroups,
                    // CR 107.3a — an "X target ..." count resolves against
                    // the announced X of this funding variant.
                    chosenX,
                    chosenModeIds && groupInstances
                        ? { count: chosenModeIds.length, groupInstances }
                        : undefined
                );
                for (let i3 = 0; i3 < entries3.length; i3++) {
                    const {
                        targets,
                        lastGroupSize,
                        lastGroupPrior,
                        modeTargetCounts,
                    } = entries3[i3];
                    // CR 107.3 (issue #3117) — the derived-X price is PER TARGET,
                    // not per ability: a cheaper spell target can be affordable
                    // while a pricier one in the same tuple set is not.
                    let tupleTapPlan = tapPlan;
                    let tupleLifePips = funded.lifePips;
                    if (hasDerivedX) {
                        const derivedX = deriveXFromTargetSpellMv(
                            state,
                            ability,
                            targets
                        );
                        const tupleManaCost = resolveAbilityManaCost(
                            state,
                            perm,
                            ability,
                            { chosenX: derivedX }
                        );
                        const costForTuple: Record<string, number> = {
                            ...(tupleManaCost ?? {}),
                        };
                        applyCostModifiers(
                            costForTuple,
                            getCostModifiers(
                                state,
                                perm,
                                "ability",
                                ability,
                                player.id
                            )
                        );
                        const tupleFunded = fundWithPhyrexian(costForTuple);
                        tupleTapPlan = tupleFunded.plan;
                        tupleLifePips = tupleFunded.lifePips;
                    }
                    if (tupleTapPlan === null) continue;
                    for (let i4 = 0; i4 < pickVariants.length; i4++) {
                        const costPicks = pickVariants[i4];
                        const abilityMove: Move = {
                            kind: "activate-ability",
                            cardInstanceId: perm.id,
                            abilityId: ability.id,
                            ...(forageHalf ? { forageHalf } : {}),
                            ...(chosenModeIds ? { chosenModeIds } : {}),
                            ...(modeTargetCounts ? { modeTargetCounts } : {}),
                            ...(chosenX !== undefined ? { chosenX } : {}),
                            targets,
                            confirmTargets: announcedTargetsNeedConfirm(
                                lastAbilityReq,
                                lastGroupSize,
                                chosenX,
                                announcementOf(
                                    state,
                                    player,
                                    perm,
                                    lastGroupPrior
                                )
                            ),
                            tapPlan: tupleTapPlan,
                            ...(tupleLifePips !== undefined
                                ? { phyrexianLifePips: tupleLifePips }
                                : {}),
                            ...(costPicks ? { costPicks } : {}),
                        };
                        if (abilityPerModeCombination && chosenModeIds) {
                            abilityModeLedger.offer(chosenModeIds, abilityMove);
                            continue;
                        }
                        moves.push(abilityMove);
                        if (
                            !abilityPerModeCombination &&
                            moves.length >= MAX_COMBINATIONS
                        )
                            return moves;
                    }
                }
            }
        }
        moves.push(...abilityModeLedger.settle(state, player.id));
        abilityModeLedger.report(opts?.onTruncated, {
            cardInstanceId: perm.id,
            cardName:
                tryGetDefinition((perm.card as { id?: string }).id ?? "")
                    ?.name ?? perm.id,
            abilityId: ability.id,
        });
    }
    return moves;
}

// ---------------------------------------------------------------------------
// Combat declaration
// ---------------------------------------------------------------------------

function otherPlayer(
    state: GameState,
    playerId: string
): PlayerState | undefined {
    return state.players.find((p) => p.id !== playerId);
}

/** CR 508.1a — the active player may declare ANY set of eligible creatures,
 *  but `powerSet` stops at MAX_COMBINATIONS, keeping only the subsets of the
 *  first optional attackers. On a board wider than that cap the all-out
 *  declaration (every optional attacker beside each required base) is
 *  appended, so a wide board can still swing with everything. Nothing is
 *  added when the power set was complete. */
function allOutBeyondCap(
    requiredBases: string[][],
    optional: CardInstanceState[],
    slack: number,
    subsets: string[][],
    byId: Map<string, CardInstanceState>,
    state: GameState
): Extract<Move, { kind: "declare-attackers" }>[] {
    if (optional.length === 0 || optional.length > slack) return [];
    const out: Extract<Move, { kind: "declare-attackers" }>[] = [];
    for (let i = 0; i < requiredBases.length; i++) {
        const attackerIds = requiredBases[i].concat(optional.map((c) => c.id));
        const listed = subsets.some(
            (s) =>
                s.length === attackerIds.length &&
                attackerIds.every((id, k) => s[k] === id)
        );
        if (listed) continue;
        const declared = attackerIds.flatMap((id) => byId.get(id) ?? []);
        if (declaredAttackRestrictionViolation(declared, state) !== undefined)
            continue;
        out.push({ kind: "declare-attackers", attackerIds });
    }
    return out;
}

/** Every legal attacker declaration for the active player (CR 508.1),
 *  respecting must-attack requirements (CR 508.1d), eligibility, and the
 *  Caverns of Despair cap. Exported for the Expected-Input-driven enumeration
 *  (`legalActions.ts`, issue #801). */
export function enumerateAttackerMoves(
    state: GameState,
    player: PlayerState
): Move[] {
    const defender = otherPlayer(state, player.id);
    const defBf = defender?.battlefield;
    const eligible = player.battlefield.filter(
        (c) => validateAttackerEligibility(c, defBf, state).eligible
    );
    const required = new Set(
        getRequiredAttackerIds(player.battlefield, state, defBf, undefined)
    );
    const optional = eligible.filter((c) => !required.has(c.id));
    const requiredIds = [...required];

    // CR 508.1a — the battlefield-wide cap on declared attackers (Caverns of
    // Despair at two, Dueling Grounds at one).
    const cap = getAttackerCap(state);

    // CR 508.1d — requirements are obeyed to the MAXIMUM number possible
    // without violating a restriction, and the cap is a restriction. The legal
    // declarations are therefore exactly: a `quota`-sized subset of the
    // required creatures (the declarer picks WHICH when the cap admits fewer
    // than all), plus any subset of the voluntary creatures that fits in the
    // leftover slack. This is precisely the reachable output set of
    // `foldAttackRequirements` — the same authority `confirmAttackers` and the
    // auto-pass confirm normalize through — so the bot can never propose a
    // declaration the mutation would rewrite, and never miss one it would
    // accept. (`gre/combat.ts` carries the rule; the shared `quota` is the
    // seam.)
    const quota = maxObeyableAttackRequirements(requiredIds.length, cap);
    // `combinations` (not `powerSet(...).filter`) — the purpose-built helper
    // enumerates size-`quota` subsets directly, so `MAX_COMBINATIONS` bounds
    // the ANSWER rather than a power set that would be truncated to 64 members
    // before the size filter ever ran (with 8 required creatures under a cap of
    // 2 that filter would have seen a fraction of the 28 real choices).
    const requiredBases: string[][] =
        quota === requiredIds.length
            ? [requiredIds]
            : combinations(requiredIds, quota);
    const slack = cap === undefined ? Number.POSITIVE_INFINITY : cap - quota;

    // CR 508.1c — set-dependent restrictions ("can't attack unless a black or
    // green creature also attacks", "can only attack alone") are judged over
    // the WHOLE declaration, so they prune subsets rather than attackers. Same
    // predicate `confirmAttackers` throws on (issue #5495).
    const byId = new Map(player.battlefield.map((c) => [c.id, c]));
    const subsets = requiredBases.flatMap((base) =>
        powerSet(optional)
            .filter((subset) => subset.length <= slack)
            .map((subset) => base.concat(subset.map((c) => c.id)))
            .filter(
                (ids) =>
                    declaredAttackRestrictionViolation(
                        ids.flatMap((id) => byId.get(id) ?? []),
                        state
                    ) === undefined
            )
    );

    // CR 508.1g / 701.43d — the optional exert cost, one independent yes/no per
    // declared attacker that offers it (Glorybringer). Enumerated as a variant
    // of each attacker subset rather than as a separate decision node: the
    // choice is made AS attackers are declared (never afterwards), so a Move
    // that did not carry it could not express the declaration at all.
    //
    // Bounded by construction: the power set is taken over the EXERT-CAPABLE
    // members of a subset, and exert is rare enough on a real board that this is
    // 1-2 creatures. `powerSet` is `MAX_COMBINATIONS`-capped anyway, and an
    // all-declines variant is always the FIRST member it emits, so a truncation
    // can only ever cost the bot exotic mixed answers, never the ability to
    // decline.
    const exertable = new Set(
        eligible
            .filter((c) => mayExertAsAttacks(c) !== undefined)
            .map((c) => c.id)
    );
    type DeclareAttackersMove = Extract<Move, { kind: "declare-attackers" }>;
    const withExertVariants = (
        attackerIds: string[]
    ): DeclareAttackersMove[] => {
        const offers = attackerIds.filter((id) => exertable.has(id));
        if (offers.length === 0) {
            return [{ kind: "declare-attackers" as const, attackerIds }];
        }
        return powerSet(offers).map((exertIds) => ({
            kind: "declare-attackers" as const,
            attackerIds,
            ...(exertIds.length > 0 ? { exertIds } : {}),
        }));
    };

    // CR 508.1g — the variant product is CAPPED like every other combinatorial
    // window in this file. `powerSet` bounds each call at `MAX_COMBINATIONS`,
    // but `subsets.length x 2^offers` is not bounded by that, and the
    // planeswalker loop below multiplies it again per planeswalker: four
    // exert-capable attackers would take the root from 64 declarations to 1024
    // and cut every move's ISMCTS visits by 16x. Truncation is safe in the one
    // way that matters — `withExertVariants` emits the all-declines answer
    // first for every subset (`powerSet`'s first member is the empty set), so
    // the cap can only ever cost the bot exotic mixed answers, never the
    // ability to decline or the plain declaration.
    const baseMoves: Move[] = subsets
        .flatMap(withExertVariants)
        .slice(0, MAX_COMBINATIONS)
        .concat(
            allOutBeyondCap(
                requiredBases,
                optional,
                slack,
                subsets,
                byId,
                state
            )
        );

    // CR 508.1b — when the defender controls planeswalkers, each attacker is
    // announced at the player or at one of them. The full attacker-by-target
    // product is out of reach, so beside the plain declarations (everything
    // at the player) each attacker subset offers, per defending planeswalker,
    // the whole attack at it and the SPLIT that sends its smallest covering
    // force at it and the rest at the player (`attackSplits.ts`); with two or
    // more planeswalkers, one more split covers each in turn. These share ONE
    // `MAX_COMBINATIONS` window, fairly across the streams, so a cut keeps
    // the plain list whole and never drops every split of one planeswalker.
    // `applyMove` drops targets for attackers/planeswalkers no longer legal.
    const defenderPlaneswalkers = (defBf ?? []).filter((c) =>
        isPlaneswalker(c)
    );
    // CR 508.1d (issue #3247) — an attacker whose requirement is pinned to
    // the defending player obeys it only by attacking that player, so it is
    // never aimed at a walker: the same rule `toggleAttacker` refuses and
    // `declareAttackers` / `declaredAttackTargets` realise.
    const pinnedIds = new Set(
        player.battlefield
            .filter((c) => pinnedAttackDefenderOf(c, state) !== undefined)
            .map((c) => c.id)
    );
    const walkers = defenderPlaneswalkers.map((pw) => ({
        id: pw.id,
        loyalty: currentLoyalty(pw),
    }));
    const powerOf = (id: string): number => {
        const card = byId.get(id);
        return card ? getEffectivePower(state, card) : 0;
    };
    const wholeStreams: Move[][] = walkers.map(() => []);
    const splitStreams: Move[][] = walkers.map(() => []);
    const multiStream: Move[] = [];
    const aimed = (
        attackerIds: string[],
        attackTargets: Record<string, string>
    ): Move[] =>
        withExertVariants(attackerIds).map((variant) => ({
            ...variant,
            attackTargets,
        }));
    for (let j = 0; j < subsets.length; j++) {
        const attackerIds = subsets[j];
        const aimable = attackerIds.filter((id) => !pinnedIds.has(id));
        // No attacker free to aim at a walker: every variant is the plain
        // declaration `baseMoves` already holds.
        if (aimable.length === 0) continue;
        const splits = splitAttackTargets(aimable, powerOf, walkers);
        for (let i = 0; i < walkers.length; i++) {
            const whole = Object.fromEntries(
                aimable.map((id) => [id, walkers[i].id])
            );
            wholeStreams[i].push(...aimed(attackerIds, whole));
            const perWalker = splits.perWalker[i];
            for (let k = 0; k < perWalker.length; k++) {
                splitStreams[i].push(...aimed(attackerIds, perWalker[k]));
            }
        }
        for (let k = 0; k < splits.multi.length; k++) {
            multiStream.push(...aimed(attackerIds, splits.multi[k]));
        }
    }
    const streams = [...wholeStreams, ...splitStreams, multiStream];
    const quotas = fairShareQuotas(
        streams.map((s) => s.length),
        MAX_COMBINATIONS
    );
    const pwMoves: Move[] = streams.flatMap((s, i) => s.slice(0, quotas[i]));

    const declarations = baseMoves.concat(pwMoves);
    return declarations.concat(enlistVariants(state, player, declarations));
}

/** How many partners an enlist offer considers, and how many paid declarations
 *  one attack window adds at most. Paid variants come AFTER every plain
 *  declaration and on top of `MAX_COMBINATIONS`, so enlist can never crowd a
 *  plain attack out of the capped window. The budget covers every subset of a
 *  four-creature board. */
const ENLIST_PARTNERS_PER_OFFER = 2;
const ENLIST_VARIANT_BUDGET = 16;

/** CR 508.1g / 702.154 — the declarations that also pay enlist, one or more
 *  costs on top of each plain declaration, largest attacks first since they are
 *  the ones a budget cut would otherwise lose on a wide board.
 *
 *  An offer considers its strongest partners only: X is the partner's power, so a
 *  weaker partner buys less for the same tap. A partner with no power buys
 *  nothing (CR 107.1b) and is never offered, though the cost stays legal for a
 *  human. */
function enlistVariants(
    state: GameState,
    player: PlayerState,
    declarations: readonly Move[]
): Move[] {
    if (
        !player.battlefield.some((c) => enlistInstanceCount(c.staticAbilities))
    ) {
        return [];
    }
    const byId = new Map(player.battlefield.map((c) => [c.id, c]));
    const variants: Move[] = [];
    const largestFirst = declarations
        .filter((m) => m.kind === "declare-attackers")
        .sort((a, b) => b.attackerIds.length - a.attackerIds.length);
    for (let i = 0; i < largestFirst.length; i++) {
        const move = largestFirst[i];
        const slots = move.attackerIds.flatMap((id) =>
            Array.from(
                {
                    length: enlistInstanceCount(byId.get(id)?.staticAbilities),
                },
                () => id
            )
        );
        if (slots.length === 0) continue;
        const partners = enlistCandidates(player.battlefield, move.attackerIds)
            .map((c) => ({ id: c.id, power: getEffectivePower(state, c) }))
            .filter((c) => c.power > 0)
            .sort((a, b) => b.power - a.power)
            .slice(0, ENLIST_PARTNERS_PER_OFFER)
            .map((c) => c.id);
        const enlistsList = enlistAssignments(slots, partners);
        for (let j = 0; j < enlistsList.length; j++) {
            const enlists = enlistsList[j];
            if (variants.length >= ENLIST_VARIANT_BUDGET) return variants;
            variants.push({ ...move, enlists });
        }
    }
    return variants;
}

/** Every legal blocker assignment for the declaring player (CR 509.1),
 *  respecting per-blocker eligibility, the Caverns of Despair blocker cap
 *  (CR 509.1a), and menace-style minimums (CR 509.1b). Exported for the
 *  Expected-Input-driven enumeration (`legalActions.ts`, issue #801). */
export function enumerateBlockerMoves(
    state: GameState,
    player: PlayerState
): Move[] {
    const combat = state.combat;
    if (!combat) return [{ kind: "declare-blockers", assignments: [] }];
    const attackerIds = combat.attackerIds;
    const attackers = attackerIds
        .map((id) => findPermanent(state, id))
        .filter((c): c is CardInstanceState => c !== undefined);

    // For each candidate blocker, the attackers it may legally block, plus the
    // option to stay back (null).
    const perBlocker: {
        blocker: CardInstanceState;
        options: (string | null)[];
    }[] = [];
    const blockerList = player.battlefield;
    for (let i = 0; i < blockerList.length; i++) {
        const blocker = blockerList[i];
        if (!blocker.types.includes("Creature")) continue;
        if (blocker.isTapped) continue;
        const legal = attackers.filter(
            (atk) =>
                validateBlockerEligibility(
                    atk,
                    blocker,
                    player.battlefield,
                    state
                ).eligible
        );
        if (legal.length === 0) continue;
        // Single-block this slice (max-block grants beyond 1 are a later slice).
        getMaxBlockTargets(blocker); // reserved for multi-block expansion
        perBlocker.push({
            blocker,
            options: [null, ...legal.map((a) => a.id)],
        });
    }

    if (perBlocker.length === 0) {
        return [{ kind: "declare-blockers", assignments: [] }];
    }

    // Cartesian product of per-blocker choices, capped.
    let combos: { blockerId: string; attackerId: string }[][] = [[]];
    for (let i = 0; i < perBlocker.length; i++) {
        const { blocker, options } = perBlocker[i];
        const next: { blockerId: string; attackerId: string }[][] = [];
        const comboList = combos;
        for (let j = 0; j < comboList.length; j++) {
            const combo = comboList[j];
            const optList = options;
            for (let k = 0; k < optList.length; k++) {
                const opt = optList[k];
                next.push(
                    opt === null
                        ? combo
                        : combo.concat([
                              { blockerId: blocker.id, attackerId: opt },
                          ])
                );
                if (next.length >= MAX_COMBINATIONS) break;
            }
            if (next.length >= MAX_COMBINATIONS) break;
        }
        combos = next;
        if (combos.length >= MAX_COMBINATIONS) break;
    }

    // CR 509.1a — drop combos that declare more than the battlefield-wide cap
    // of distinct blocking creatures (Caverns of Despair, Dueling Grounds).
    // The empty assignment always survives, so the bot can never be left
    // without a legal declare-blockers move.
    const blockerCap = getBlockerCap(state);
    const capped =
        blockerCap === undefined
            ? combos
            : combos.filter(
                  (assignments) =>
                      new Set(assignments.map((a) => a.blockerId)).size <=
                      blockerCap
              );

    // CR 509.1b — minimum-blocker thresholds (menace, and the parametrized
    // `minimum-blockers:N` rules-text form). Drop combos that block such an
    // attacker with fewer than its minimum number of distinct blockers; the
    // server rejects these at confirm time, so the bot must not consider them
    // legal moves either (mirrors the cap filter above). Both sides read the
    // SAME `getMinimumBlockers`, so a new source can never desync them.
    const minLegal = capped.filter((assignments) => {
        const blockerCountByAttacker = new Map<string, number>();
        for (let i = 0; i < assignments.length; i++) {
            const a = assignments[i];
            blockerCountByAttacker.set(
                a.attackerId,
                (blockerCountByAttacker.get(a.attackerId) ?? 0) + 1
            );
        }
        for (let i = 0; i < attackers.length; i++) {
            const atk = attackers[i];
            const blockedBy = blockerCountByAttacker.get(atk.id) ?? 0;
            if (blockedBy > 0 && blockedBy < getMinimumBlockers(atk)) {
                return false;
            }
        }
        return true;
    });

    return minLegal.map((assignments) => ({
        kind: "declare-blockers" as const,
        assignments,
    }));
}

/** CR 113.1b / 605.3a (issue #2903) — enumerate the activated abilities
 *  granted to a PLAYER by effects (Channel's "Pay 1 life: Add {C}."), which
 *  hang off `PlayerState.grantedAbilities` rather than any permanent and are
 *  therefore invisible to `enumerateAbilityMoves`'s battlefield/graveyard scan.
 *
 *  Each grant is a REFERENCE (`sourceCardId` + `abilityId`) resolved through
 *  the card-definition lookup — the same lookup `activatePlayerAbility`
 *  (`convex/game.ts`) does at activation time, since there is no instance to
 *  read the template off. A MANA ability is enumerated here as a standalone
 *  move (unlike a permanent's, which `planManaPayment` funds on demand): the
 *  tap planner reads only permanents and the pool, so a player-level grant has
 *  no other way to reach the search.
 *
 *  Timing: the enumerator only ever runs in the player's own priority window
 *  (`enumerateMoves` gates on `priorityPlayerId`), so CR 605.3a's priority
 *  requirement is already satisfied by construction; the "while paying a cost"
 *  window (CR 605.3a) is not a search decision node. Affordability mirrors the
 *  mutation's gates: a life cost is payable only with `life >= cost` (CR
 *  119.4), a tap/sacrifice cost is rejected (no source permanent), and a
 *  phase restriction (CR 602.5) is honoured. Conditional (`canActivate`)
 *  templates are skipped: the closure reads a SOURCE, and a player-scoped
 *  grant has none to hand it. Targeted (`getTargetRequirement` /
 *  `targetRequirement`) templates are skipped because the search cannot answer
 *  a target here. */
function enumerateGrantedAbilityMoves(
    state: GameState,
    player: PlayerState
): Move[] {
    const grants = player.grantedAbilities;
    if (!grants || grants.length === 0) return [];
    const splitSecondLock = splitSecondSpellOnStack(state);
    const moves: Move[] = [];
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        const template = tryGetDefinition(
            grant.sourceCardId
        )?.activatedAbilities?.find((a) => a.id === grant.abilityId);
        if (!template) continue;
        // CR 702.61a / 702.61b — a mana grant stays legal, mirroring the
        // `activatePlayerAbility` mutation.
        if (splitSecondLock && template.useStack) continue;
        // A `canActivate` closure or an `activationCondition` (issue #3685)
        // reads a source permanent, which a player-scoped grant does not have;
        // targeted abilities would need a target selection the move shape
        // does not carry.
        if (
            template.canActivate ||
            template.activationCondition ||
            template.getTargetRequirement
        ) {
            continue;
        }
        if (template.targetRequirement) continue;
        // Player-scoped grants have no source permanent, so tap/sacrifice
        // costs are not meaningful — the mutation rejects them, and offering
        // one would be a move the server then refuses (CR 113.1b).
        if (template.cost.tap || template.cost.sacrifice) continue;
        // A player grant's MANA cost is paid from the pool (the mutation's
        // `isManaCostCovered` path); the bot's move shape carries no pool
        // payment for it and no shipped player grant has one, so fail CLOSED
        // until one does (mirrors the tap/sacrifice and conditional skips).
        if (template.cost.mana) continue;
        // CR 602.5 — phase-restricted templates are equally illegal when
        // activated via a player-scoped grant (mirrors the mutation).
        if (
            template.activationPhaseRestriction &&
            template.activationPhaseRestriction.length > 0 &&
            !template.activationPhaseRestriction.includes(state.phase)
        ) {
            continue;
        }
        // CR 119.4 — a life cost is unpayable below that much life; the server
        // throws "Not enough life" on the same comparison.
        if (
            template.cost.life !== undefined &&
            !canPayLifeCost(player, template.cost.life)
        ) {
            continue;
        }
        moves.push({
            kind: "activate-granted-ability",
            grantedAbilityInstanceId: grant.id,
            abilityId: grant.abilityId,
            sourceCardId: grant.sourceCardId,
        });
    }
    return moves;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Per-caller knobs for {@link enumerateMoves}. */
export type EnumerateMovesOptions = {
    /** Drop moves that are PROVABLY dominated by `pass` — a cast/activation
     *  whose full resolution changes nothing but the mover's own cost
     *  (Damnation on a creature-free board, issue #1887). BOT paths only:
     *  `legalActions` (the human affordance surface) and scripted setup
     *  realisation must keep seeing the complete legal set, since the server
     *  stays the sole authority on legality and a dominated move is still
     *  perfectly LEGAL — just never worth searching.
     *
     *  COST: a probe is three `cloneGameState`s plus a whole-`GameState` deep
     *  compare, ~6× the cost of the enumeration itself on a hand of cheap
     *  instants. Enable it ONCE per decision, never per tree node — see
     *  `searchWithTrace`, which prunes at the root and reuses the verdict for
     *  the root layer of every iteration (issue #1905 review finding 3). */
    pruneDominatedNoOps?: boolean;
    /** Skip the `repeat-loop` probe (CR 733.2a, `repeatLoopMoves.ts`): one
     *  replayed repetition per free activation. Set by `legalActions`, which
     *  keeps no `repeat-loop` (a proposal is its own mutation, gated by
     *  `proposeShortcut`), so the server never pays for it. */
    noRepeatLoop?: boolean;
    /** Skip the doomed-source float window (issue #8355). Set only by that
     *  window's own spender probe, so probing a position never re-opens the
     *  window on it. */
    noManaFloat?: boolean;
    /** Called with each move `pruneDominatedNoOps` dropped, in enumeration
     *  order. Lets a caller reuse the (expensive) verdict elsewhere instead of
     *  re-probing — `searchWithTrace` turns it into the deny-set that keeps the
     *  dominated move out of the tree's root layer too. */
    onPruned?: (move: Move) => void;
    /** Collapse candidates the engine cannot tell apart to ONE representative
     *  (issue #3593) — two copies of a land in hand are one `play-land`, three
     *  identical Treetop Villages are one animation. BOT paths only, exactly
     *  like `pruneDominatedNoOps` above and for the same reason: a
     *  collapsed-away copy is perfectly LEGAL, so `legalActions` and scripted
     *  setup realisation must keep seeing the whole set.
     *
     *  COST: one stable stringify per move, one walk of the state, and one
     *  stringify per referenced CARD — the last only inside a group of moves
     *  that already share a shape, so a hand of singletons never leaves the
     *  first pass. Paid ONCE PER DECISION, never per tree node:
     *  `keyedMovesFor` (search.ts) deliberately does not collapse, and the
     *  root's verdict reaches the tree's root layer as a deny-set instead. */
    collapseInterchangeable?: boolean;
    /** Called with each candidate `collapseInterchangeable` dropped and the
     *  representative it collapsed onto, in enumeration order. */
    onCollapsed?: (move: Move, representative: Move) => void;
    /** Issue #2265 — receives every announced mode combination whose moves
     *  hit `modeCombinationBudget` in the ordinary priority window. The mode
     *  level is never cut; the level beneath it is, and it is reported here
     *  rather than read as "covered everything". */
    onTruncated?: (truncation: ModeCombinationTruncation) => void;
};

/** CR 601.3 / 601.2b — the OTHER permission choice out of exile: a plotted {X}
 *  spell also holding a grant may pay X under the grant. A separate pass priced
 *  under that route (`stateWithDeclinedExileRoute`), stamped so the executor
 *  announces it. The printed cast only: another option costs what it costs under
 *  either route, so the default pass already offers it. */
function declinedExileCastMoves(
    state: GameState,
    player: PlayerState,
    zoneOwner: PlayerState,
    card: CardInstanceState,
    onTruncated: ((t: ModeCombinationTruncation) => void) | undefined
): Move[] {
    if (exileCastRoutes(state, card, player.id).length !== 2) return [];
    const declined = stateWithDeclinedExileRoute(state, card.id);
    const declinedCaster = declined.players.find((p) => p.id === player.id);
    const declinedCard = declined.players
        .find((p) => p.id === zoneOwner.id)
        ?.exile.find((c) => c.id === card.id);
    if (!declinedCaster || !declinedCard) return [];
    const declinedLife = lifeForManaCostPayment(
        declined,
        declinedCard,
        "exile",
        undefined,
        true
    )?.life;
    // CR 119.4 — the whole-card refusal skips the exile zone (each caller
    // checks its own announcement): the printed cast's life, here.
    if (declinedLife !== undefined && declinedCaster.life < declinedLife) {
        return [];
    }
    return enumerateCastMoves(declined, declinedCaster, declinedCard, {
        castFromZone: "exile",
        onTruncated,
        declineManaCostReplacement: true,
        ...(declinedLife !== undefined
            ? { lifeInsteadOfMana: declinedLife }
            : {}),
    }).flatMap((m) =>
        m.kind === "cast-spell" && m.alternativeCostId === undefined
            ? [{ ...m, declineManaCostReplacement: true as const }]
            : []
    );
}

/** CR 601.3 / 601.2b — the casts of `card` out of `player`'s graveyard
 *  announced under the graveyard play permission that charges a cost, which
 *  the caster may choose over the card's own retrace or "you may cast this
 *  card from your graveyard" (`graveyardPermissionCastChoice`). Enumerated on a
 *  view in which the choice is announced (`stateWithGraveyardPermissionCast`),
 *  so the forage legs and the life are priced by the same readers the
 *  mutation charges through; each Move names the choice for the executor. A
 *  face the permission does not cover is a cast `announceCast` refuses
 *  (CR 601.3e). */
function graveyardPermissionChoiceMoves(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    onTruncated: ((t: ModeCombinationTruncation) => void) | undefined
): Move[] {
    if (!graveyardPermissionCastLegal(state, player, card)) return [];
    const view = stateWithGraveyardPermissionCast(state, card.id);
    const viewPlayer = view.players.find((p) => p.id === player.id);
    const viewCard = viewPlayer?.graveyard.find((c) => c.id === card.id);
    if (!viewPlayer || !viewCard) return [];
    return enumerateCastMoves(view, viewPlayer, viewCard, {
        castFromZone: "graveyard",
        onTruncated,
    }).flatMap((m) =>
        m.kind === "cast-spell" &&
        selectGraveyardPlayPermission(view, viewPlayer, "cast", viewCard, {
            alternativeCostId: m.alternativeCostId,
        }) !== undefined
            ? [{ ...m, viaGraveyardPermission: true as const }]
            : []
    );
}

/** The complete set of legal macro-moves for `playerId` at the current decision
 *  point. Empty when the player owes no action right now. Pure: the
 *  `PlanSourceViewScope` it opens is closed before it returns. */
export function enumerateMoves(
    state: GameState,
    playerId: string,
    options?: EnumerateMovesOptions
): Move[] {
    // A nested enumeration of the same position shares the outer scope; one
    // of another position opens its own and restores the outer on the way out.
    const outer = planSourceViewScope;
    if (outer !== null && outer.state === state) {
        return enumerateMovesInScope(state, playerId, options);
    }
    planSourceViewScope = { state, views: new Map() };
    try {
        return enumerateMovesInScope(state, playerId, options);
    } finally {
        planSourceViewScope = outer;
    }
}

function enumerateMovesInScope(
    state: GameState,
    playerId: string,
    options?: EnumerateMovesOptions
): Move[] {
    if (state.gameOver) return [];
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return [];

    // Every window's exit runs through here, because this enumerator answers
    // FIVE decision windows before the ordinary priority one and each of them
    // returns early (PR #3599 review finding 2: the flag was accepted and
    // silently ignored by all five — three identical Grizzly Bears stayed
    // EIGHT attack candidates where there are four decisions, which is the
    // largest branching case issue #3593 names).
    const collapsed = (list: Move[]): Move[] =>
        options?.collapseInterchangeable
            ? collapseInterchangeableMoves(state, list, options.onCollapsed)
            : list;

    // Pre-game mulligan declaration window (CR 103.5).
    if (state.phase === "MULLIGAN") {
        const m = state.mulligan;
        if (m && !m.bottoming && m.declaringPlayerId === playerId) {
            // Routed through `collapsed` for uniformity; a mulligan
            // declaration names no card, so it can never be touched.
            const declarations: Move[] = [
                { kind: "mulligan", decision: "keep" },
                { kind: "mulligan", decision: "mull" },
            ];
            // CR 103.5b — a card in hand that lets its owner exile the hand
            // and redraw "any time you could mulligan".
            if (canExileHandAtMulligan(state, playerId))
                declarations.push({ kind: "mulligan", decision: "exile-hand" });
            return collapsed(declarations);
        }
        return [];
    }

    // Combat declarations are gated before priority can pass (CR 508/509); the
    // server rejects passPriority until they are confirmed, so resolve them
    // first regardless of who holds priority.
    const combat = state.combat;
    if (
        state.phase === "DECLARE_ATTACKERS" &&
        combat &&
        !combat.confirmed &&
        state.activePlayerId === playerId
    ) {
        return collapsed(enumerateAttackerMoves(state, player));
    }
    if (
        state.phase === "DECLARE_BLOCKERS" &&
        combat &&
        combat.confirmed &&
        !combat.blockersConfirmed &&
        state.activePlayerId !== playerId
    ) {
        return collapsed(enumerateBlockerMoves(state, player));
    }

    // A live mid-resolution CHOICE is a first-class decision node (PRD #1423,
    // issue #1425): the choice REPLACES the action space, so the enumerator
    // surfaces the head choice's candidate answers instead of nothing. Chooser =
    // the queue head's `playerId` (APNAP already applied by the engine at
    // enqueue, CR 101.4). Checked BEFORE the priority-holder gate: while a
    // choice is pending, priority belongs to the chooser by construction, and
    // only the chooser is offered moves. A kind with no registered generator
    // (`choiceCandidates` returns []) keeps the historical behavior — no moves,
    // the driver waits and the executor resolves it.
    const headChoice = state.pendingChoices?.[0];
    if (headChoice) {
        if (
            headChoice.playerId !== playerId ||
            state.pendingCast ||
            state.pendingTarget ||
            state.pendingActivation ||
            state.pendingCompanionPay
        ) {
            return [];
        }
        return collapsed(
            choiceCandidates(state, headChoice).map((c) => c.move)
        );
    }

    // CR 603.3d / 115.7 / 707.10c (issue #2283) — an ENGINE-RAISED target
    // selection is a first-class decision node, exactly like the pending choice
    // above: the engine opened it AT its owner during resolution, it freezes
    // priority, and nothing else the owner could do is legal until it is
    // answered. Before this branch the enumerator returned nothing for it (the
    // blanket "a pending target is always a continuation the executor drives"
    // below), so a bot that controlled a targeted trigger with two legal
    // targets froze the game forever — Flickerwisp, Badgermole Cub, Azure
    // Beastbinder. An ANNOUNCED (`"cast"` / `"ability"`) pending target keeps
    // the old behaviour and falls through to the blanket gate below.
    if (
        state.pendingTarget &&
        pendingTargetOrigin(state.pendingTarget.kind) === "raised"
    ) {
        return collapsed(enumerateRaisedTargetMoves(state, playerId));
    }

    // Ordinary priority window. A mid-flight pending cast/target/activation is a
    // continuation the executor drives atomically, not a fresh macro-move —
    // surface nothing so the driver waits.
    if (state.priorityPlayerId !== playerId) return [];
    if (
        state.pendingCast ||
        state.pendingTarget ||
        state.pendingActivation ||
        state.pendingCompanionPay
    ) {
        return [];
    }

    const moves: Move[] = [{ kind: "pass" }];
    const onTruncated = options?.onTruncated;
    // CR 116.2 / 702.139a (ADR 0064) — the companion summon special action.
    // Single source of truth for legality, shared with the human mutation
    // (`summonCompanion`, game.ts) and the legal-actions surface
    // (legalActions.ts, via this enumerator).
    if (canSummonCompanion(state, player)) {
        moves.push({ kind: "summon-companion" });
    }
    // CR 116.2b / 702.37e — the turn-face-up special action, one Move per
    // face-down permanent this player controls that has an affordable morph
    // cost. Same single-source-of-truth arrangement as the companion line
    // above: the predicate behind `turnableFaceUpPermanents` (`canTurnFaceUp`,
    // gre/morph.ts) is the one the `turnPermanentFaceUp` mutation and the wire
    // affordance flag also read, so the Bot can never enumerate an action the
    // server would reject.
    const faceDownList = turnableFaceUpPermanents(state, player);
    for (let i = 0; i < faceDownList.length; i++) {
        const faceDown = faceDownList[i];
        moves.push({ kind: "turn-face-up", cardInstanceId: faceDown.id });
    }
    // CR 709.5e — the unlock special action, one Move per locked half of a
    // permanent split card this player controls whose unlock cost is
    // affordable, gated by the same `canUnlockHalf` the `unlockHalf` mutation
    // and the battlefield card's wire affordance read.
    const unlockList = unlockableHalves(state, player);
    for (let i = 0; i < unlockList.length; i++) {
        const { card, side } = unlockList[i];
        moves.push({ kind: "unlock-half", cardInstanceId: card.id, side });
    }
    // CR 116.2k / 702.170a — the plot special action, one Move per card in
    // hand with an affordable plot cost, gated by the same `canPlot` the
    // `plotCard` mutation and the hand card's wire affordance read.
    const cardList = plottableHandCards(state, player);
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        moves.push({ kind: "plot", cardInstanceId: card.id });
    }
    // CR 116.2h / 702.143a — the foretell special action, one Move per card
    // in hand with foretell while {2} is affordable, gated by the same
    // `canForetell` the `foretellCard` mutation and the wire affordance read.
    const cardList2 = foretellableHandCards(state, player);
    for (let i = 0; i < cardList2.length; i++) {
        const card = cardList2[i];
        moves.push({ kind: "foretell", cardInstanceId: card.id });
    }
    // CR 116.2f / 702.62a — the suspend special action, one Move per card in
    // hand that could begin to be cast with its suspend cost affordable, gated
    // by the same `canSuspend` the `suspendCard` mutation and the wire
    // affordance read.
    const suspendList = suspendableHandCards(state, player);
    for (let i = 0; i < suspendList.length; i++) {
        moves.push({ kind: "suspend", cardInstanceId: suspendList[i].id });
    }
    const cardList3 = player.hand;
    for (let i = 0; i < cardList3.length; i++) {
        const card = cardList3[i];
        const actions = getLegalActions(state, player, card);
        if (actions.includes("play")) {
            // CR 712.9 — one Move per FACE that is a land. An ordinary land
            // yields exactly one, unmarked (`landPlayMove` omits `face` for
            // the front), so every existing Move is byte-identical; a modal
            // card yields one or two, and the ten `land // land` pathways are
            // the pair the Bot has to be able to tell apart.
            moves.push(...landPlayMoves(card));
        }
        if (actions.includes("cast")) {
            moves.push(
                ...enumerateCastMoves(state, player, card, { onTruncated })
            );
        }
    }
    // CR 305.9 — a land can be played from a NON-hand zone whenever an effect
    // grants the permission: the graveyard under a `play-land` graveyard play permission
    // (Icetill Explorer / Crucible of Worlds / Ramunap Excavator, #1190), or
    // the TOP of the library under `playsLandsFromTopOfLibrary` (Courser of
    // Kruphix). Legality itself is unchanged — `getLegalActions` has always
    // returned "play" for these — but this enumerator only ever fed it HAND
    // cards, so the Bot could hold any of those permanents and never once use
    // the permission. The candidate SET is what was missing, not the rule.
    // Only lands are considered here: `getLegalActions` returns "play" for a
    // land and "cast" for everything else. The graveyard CAST mechanisms are
    // enumerated separately — retrace immediately below (issue #2358); the
    // others (Flashback, Escape, the broad/per-card/permanent permissions) are
    // NOT enumerated anywhere, a standing gap recorded in
    // docs/findings/2358-graveyard-cast-moves.md (the previous wording here
    // claimed they were "enumerated elsewhere"; there is no elsewhere).
    const cardList4 = player.graveyard;
    for (let i = 0; i < cardList4.length; i++) {
        const card = cardList4[i];
        // CR 712.9 — the same face walk as the hand loop. The candidate
        // filter is `landPlayFaces` rather than `types.includes("Land")` for
        // the same reason `getLegalActions` reads it: a modal card in a
        // graveyard is its FRONT face (CR 712.6a), which may well be an
        // instant, while the face the permission would play is the back one.
        if (landPlayFaces(card).length === 0) continue;
        if (getLegalActions(state, player, card).includes("play")) {
            moves.push(...landPlayMoves(card));
        }
    }
    // CR 702.81a (issue #2358) — the RETRACE cast. A nonland card in the
    // player's own graveyard that currently has retrace is castable for its
    // printed mana cost plus discarding a land card, and without this loop the
    // Bot could hold Wrenn and Six's emblem and never once use it: the
    // candidate SET never included the graveyard for a CAST (only for a land
    // PLAY, above, and for graveyard-source activated abilities, below).
    //
    // Gated on `hasRetrace` FIRST, before `getLegalActions`: that function's
    // final "cast is for all non-land cards" fallback is zone-blind, so handing
    // it an arbitrary graveyard card reports "cast" for a spell the commit path
    // would then refuse to locate — the same trap the library-top branch below
    // documents. Scoped to retrace deliberately: the OTHER graveyard-cast
    // mechanisms (Flashback CR 702.34, Escape CR 702.138, the broad/specific/
    // permanent permissions) are equally missing from this enumerator, but that
    // is a pre-existing gap whose fix needs the sandbox executors to learn every
    // one of their stack flags — see docs/findings/2358-graveyard-cast-moves.md.
    const cardList5 = player.graveyard;
    for (let i = 0; i < cardList5.length; i++) {
        const card = cardList5[i];
        if (!hasRetrace(state, card)) continue;
        if (!getLegalActions(state, player, card).includes("cast")) continue;
        // CR 702.81a — the retrace cast itself owes a land card: the legality
        // gate also admits the card for the charging permission's cast alone
        // (CR 601.2b, the second list).
        moves.push(
            ...(canPayRetraceDiscard(player, card.id)
                ? enumerateCastMoves(state, player, card, {
                      castFromZone: "graveyard",
                      onTruncated,
                  })
                : []),
            ...graveyardPermissionChoiceMoves(state, player, card, onTruncated)
        );
    }
    // CR 601.3 (issue #2971) — every OTHER graveyard-cast mechanism. The gap
    // the two loops above document is closed here: Flashback (CR 702.34), the
    // broad player-wide permission (Yawgmoth's Will), the per-card grant
    // (Malcolm, Emry), a card's own intrinsic permission (Hogaak, CR 702.51)
    // and the once-per-turn permanent permission (Lurrus, CR 702.139). A Bot
    // holding six shipped flashback cards played none of them from the
    // graveyard, ever — `getLegalActions` returned "cast" for all of them, only
    // the candidate SET was missing.
    //
    // `graveyardCastMechanism` FIRST, `getLegalActions` second, for the same
    // fail-closed reason the retrace loop states: the gate's final "cast is for
    // all non-land cards" fallback is zone-blind and would report "cast" for a
    // graveyard card no mechanism permits, which `locateCastSource` then
    // refuses to locate.
    //
    // ESCAPE (CR 702.138) and a non-mana FLASHBACK cost used to be dropped here
    // by a `searchCanModelGraveyardCast` predicate, because the `cast-spell`
    // Move had no field for "exile N other cards from your graveyard" and an
    // escape cast priced as if the exile were free would park unpayable at the
    // real mutation. Both costs now ride on the Move
    // (`CastCostPicks.exileCostCardIds` / `.sacrificeIds`, issue #2980) and are
    // charged in both sandboxes, so the predicate is gone: the ONE remaining
    // fail-closed gate is `planCastCostPicks` returning `null` for a board that
    // cannot pay a leg, checked inside `enumerateCastMoves`.
    const cardList6 = player.graveyard;
    for (let i = 0; i < cardList6.length; i++) {
        const card = cardList6[i];
        const mechanism = graveyardCastMechanism(
            state,
            player,
            card,
            player.id
        );
        if (mechanism === undefined || mechanism === "retrace") continue;
        if (!getLegalActions(state, player, card).includes("cast")) continue;
        // CR 118.9b — a permission scoped to one alternative cost
        // (Detective's Phoenix: "using its bestow ability") licenses only
        // that announcement; every other Move is one `announceCast` refuses
        // (the #2283/#2284 freeze shape), so it never leaves here.
        const requiredAltCostId = requiredGraveyardAlternativeCostId(
            state,
            player,
            card
        );
        // CR 601.3e — a graveyard play permission covers the face being cast:
        // the others are announcements `announceCast` refuses, except the one
        // the card's own scoped permission licenses (CR 118.9b).
        const ownScopedId = ownScopedGraveyardCastId(player, card);
        const graveyardMoves = enumerateCastMoves(state, player, card, {
            castFromZone: "graveyard",
            onTruncated,
        }).filter(
            (m) =>
                mechanism !== "permission" ||
                m.kind !== "cast-spell" ||
                (ownScopedId !== undefined &&
                    m.alternativeCostId === ownScopedId) ||
                selectGraveyardPlayPermission(state, player, "cast", card, {
                    alternativeCostId: m.alternativeCostId,
                }) !== undefined
        );
        moves.push(
            ...(requiredAltCostId === undefined
                ? graveyardMoves
                : graveyardMoves.filter(
                      (m) =>
                          m.kind !== "cast-spell" ||
                          m.alternativeCostId === requiredAltCostId
                  )),
            // CR 601.2b — its own permission's cast, or the charging one's.
            ...(mechanism === "intrinsic"
                ? graveyardPermissionChoiceMoves(
                      state,
                      player,
                      card,
                      onTruncated
                  )
                : [])
        );
    }
    // CR 601.3 (issue #2971) — a cast from EXILE. Scanned across EVERY player's
    // exile, not just this player's own: a grant may be CROSS-PLAYER (CR 400.7
    // — Dauthi Voidwalker's opponent-exile free cast, Robber of the Rich's
    // stolen top card, Elite Spellbinder handing the OWNER a taxed cast), so
    // the card sits in one player's zone while another holds the permission.
    // That is exactly the split `getLegalActions`' `casterId` parameter exists
    // for, so it is passed here.
    //
    // A land is PLAYED, never cast (CR 305.9): under a land-inclusive play
    // grant (`castableFromExileIncludesLand`, "you may PLAY that card") a card
    // with a land face is a `play-land` Move, one per land face as for hand
    // and graveyard (CR 712.9); a cast-only grant offers no play, which
    // `getLegalActions` decides. A land is never cast, so it stops there.
    // The caster is `player` on both sides, the subject `assertLegalAction`
    // asks about at the mutation, because the drop count and the sorcery
    // window are the caster's (CR 305.1, 305.2).
    const zoneOwnerList = state.players;
    for (let i = 0; i < zoneOwnerList.length; i++) {
        const zoneOwner = zoneOwnerList[i];
        const cardList7 = zoneOwner.exile;
        for (let j = 0; j < cardList7.length; j++) {
            const card = cardList7[j];
            if (
                landPlayFaces(card).length > 0 &&
                getLegalActions(state, player, card, false, player.id).includes(
                    "play"
                )
            ) {
                moves.push(...landPlayMoves(card));
            }
            if (card.types.includes("Land")) continue;
            // CR 406.3 / 702.143a — a face-down card the viewer may not look
            // at (an opponent's foretold card, as the client Bot's wire view
            // carries it) is not a castable object for anyone modelling it
            // from that view: its sentinel has no cost and no spell to cast.
            if ((card.card as { id?: string }).id === FACE_DOWN_CARD_ID) {
                continue;
            }
            if (!exileCastPermitted(state, card, player.id)) continue;
            if (
                !getLegalActions(
                    state,
                    zoneOwner,
                    card,
                    false,
                    player.id
                ).includes("cast")
            ) {
                continue;
            }
            // One push for both permission choices: the same exile move
            // source `onlyPassIsLegal` already rules out.
            // CR 607.2b / 119.4 — a linked-exile permission that has the cast
            // pay life rather than its mana cost (Valgavoth, Terror Eater):
            // priced by the one authority the commit charges, so the search
            // values the life the server takes.
            const exileLife = lifeForManaCostPayment(
                state,
                card,
                "exile"
            )?.life;
            // CR 119.4 — each announcement's OWN life payment (an Adventure
            // pays its own mana value), never only the whole card's.
            const lifeCovered = (m: Move) =>
                m.kind !== "cast-spell" ||
                player.life >=
                    (lifeForManaCostPayment(
                        state,
                        card,
                        "exile",
                        m.alternativeCostId,
                        m.declineManaCostReplacement
                    )?.life ?? 0);
            moves.push(
                ...enumerateCastMoves(state, player, card, {
                    castFromZone: "exile",
                    onTruncated,
                    ...(exileLife !== undefined
                        ? { lifeInsteadOfMana: exileLife }
                        : {}),
                }).filter(lifeCovered),
                ...declinedExileCastMoves(
                    state,
                    player,
                    zoneOwner,
                    card,
                    onTruncated
                )
            );
        }
    }
    // Library: index 0 ONLY — the permission is positional and the rest of the
    // library is hidden (CR 400.2). Feeding the whole library here would leak
    // hidden information into the Bot's move set even though `getLegalActions`
    // would reject every other position.
    const libraryTop = player.library[0];
    if (
        libraryTop &&
        landPlayFaces(libraryTop).length > 0 &&
        getLegalActions(state, player, libraryTop).includes("play")
    ) {
        moves.push(...landPlayMoves(libraryTop));
    }
    // CR 601.3 (issue #2398, Bolas's Citadel) — the SPELL half of the
    // same top-of-library permission. Index 0 ONLY, for the same
    // hidden-information reason as the land loop above. Without this the Bot
    // could hold Citadel and never once cast off the top: `getLegalActions`
    // has the branch, but the candidate SET never included the library.
    //
    // The permission is checked FIRST, before `getLegalActions`: that
    // function's final "cast is for all non-land cards" fallback is
    // zone-BLIND (only the land branch above it scopes itself to a zone), so
    // handing it an unpermissioned library card reports "cast" for the
    // printed mana cost — a move `locateCastSource` then refuses to resolve,
    // which surfaces as a search error rather than an illegal cast. Gating
    // here keeps the candidate set exactly the cards the permission covers.
    if (
        libraryTop &&
        !libraryTop.types.includes("Land") &&
        isCastableLibraryTopSpell(state, player, libraryTop.id) &&
        getLegalActions(state, player, libraryTop).includes("cast")
    ) {
        const lifeCost = libraryTopCastLifeCost(state, player, libraryTop);
        // CR 601.3e / 601.2b (issue #7526) — the gate admits the card when
        // ANY announcement is licensed, so every Move is re-asked per its own
        // announcement: Giant Killer's printed cast under a Melek-shaped
        // grant, or a morph cast riding Bolas's Citadel, is a Move
        // `announceCast` refuses (the #2283/#2284 freeze shape).
        const licensed = (m: Move) =>
            m.kind !== "cast-spell" ||
            (libraryTopAnnouncementLicensed(
                state,
                player,
                libraryTop,
                m.alternativeCostId,
                m.declineManaCostReplacement,
                m.chosenX
            ) &&
                // CR 119.4 — and the announcement's OWN life payment is
                // coverable (the whole-card refusal skips the library zone).
                player.life >=
                    libraryTopCastLifeCost(
                        state,
                        player,
                        libraryTop,
                        m.alternativeCostId,
                        m.declineManaCostReplacement
                    ));
        const lifeOrDefaultMoves = enumerateCastMoves(
            state,
            player,
            libraryTop,
            {
                // CR 601.3 — the zone, stated: without it the wrapper's
                // permission scan defaults to the HAND and offers this
                // library-top cast a `cast-permission` free cast that
                // `announceCast` refuses twice over (the id does not resolve
                // for a library cast, and CR 601.2b forbids a second
                // alternative method riding on the life substitution).
                castFromZone: "library",
                onTruncated,
                // Only pass the substitution when the permission actually
                // replaces the mana cost: a grant with no `manaCostReplacement`
                // (Vizier of the Menagerie's shape) casts for the printed cost,
                // which is exactly what `undefined` selects.
                ...(libraryTopCastGrant(state, player, libraryTop)
                    ?.manaCostReplacement === "life-equal-to-mana-value"
                    ? { lifeInsteadOfMana: lifeCost }
                    : {}),
            }
        ).filter(licensed);
        // CR 601.2b / 118.9 (issue #7525) — the OTHER permission choice: with
        // Bolas's Citadel and Mystic Forge both covering an artifact, the
        // caster may pay its mana cost instead of life. A separate pass priced
        // at the printed cost (no `lifeInsteadOfMana`), stamped so the
        // executor announces it and `licensed` re-asks it under that choice.
        // Only announcements where the decline is a real choice keep it
        // (`libraryTopReplacementChoices`): a morph cast the Citadel cannot
        // license already rides the Forge by default in the pass above, and
        // `announceCast` refuses the flag on it.
        const declineIsChoice = (m: Move) =>
            m.kind !== "cast-spell" ||
            libraryTopReplacementChoices(
                state,
                player,
                libraryTop,
                m.alternativeCostId
            ).includes(true);
        const declinedMoves = libraryTopReplacementDeclinable(
            state,
            player,
            libraryTop
        )
            ? enumerateCastMoves(state, player, libraryTop, {
                  castFromZone: "library",
                  onTruncated,
                  declineManaCostReplacement: true,
              })
                  .map((m) =>
                      m.kind === "cast-spell"
                          ? { ...m, declineManaCostReplacement: true as const }
                          : m
                  )
                  .filter(declineIsChoice)
                  .filter(licensed)
            : [];
        // One push for both choices: the same library-top move source
        // `onlyPassIsLegal` already rules out.
        moves.push(...lifeOrDefaultMoves, ...declinedMoves);
    }
    // CR 400.11b / 116.2a — the outside-game play permission: every card the
    // player owns outside the game (`outsideGamePool`) while a play remains.
    // `getLegalActions` owns legality for a pool card (its outside-game
    // branches return before the zone-blind hand fallback); the Move's
    // `castFromZone` tells the executors where the card comes from.
    const cardList8 =
        outsideGamePlaysRemaining(state, player.id) > 0
            ? outsideGamePool(player)
            : [];
    for (let i = 0; i < cardList8.length; i++) {
        const card = cardList8[i];
        const actions = getLegalActions(state, player, card);
        if (landPlayFaces(card).length > 0 && actions.includes("play")) {
            moves.push(...landPlayMoves(card));
        }
        if (!card.types.includes("Land") && actions.includes("cast")) {
            moves.push(
                ...enumerateCastMoves(state, player, card, {
                    castFromZone: "outsideGame",
                    onTruncated,
                })
            );
        }
    }
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        const perm = permList[i];
        moves.push(
            ...enumerateAbilityMoves(state, player, perm, { onTruncated })
        );
    }
    // CR 113.6 / 602.5b / 702.129a (issue #2339) — GRAVEYARD-source activated
    // abilities (Eternalize, Ashen Ghoul's reanimation). Only the graveyard's
    // OWNER may activate them (CR 602.1 "from YOUR graveyard"), so the
    // opponent's graveyard is deliberately not scanned. Until this issue the
    // enumerator skipped these abilities outright, which meant the bot could
    // never see one at all.
    const cardList9 = player.graveyard;
    for (let i = 0; i < cardList9.length; i++) {
        const card = cardList9[i];
        moves.push(
            ...enumerateAbilityMoves(state, player, card, {
                zone: "graveyard",
                onTruncated,
            })
        );
    }
    // CR 113.6 / 702.29a / 702.49a (issue #2390) — HAND-source activated
    // abilities (Cycling, Ninjutsu). Only the hand's owner may activate them,
    // so only this player's hand is scanned. The mirror of the graveyard loop
    // above, and it closes the same class of blindness: without it the bot
    // never cycles and never ninjutsus, with no test anywhere going red.
    const cardList10 = player.hand;
    for (let i = 0; i < cardList10.length; i++) {
        const card = cardList10[i];
        moves.push(
            ...enumerateAbilityMoves(state, player, card, {
                zone: "hand",
                onTruncated,
            })
        );
    }
    // CR 113.6b / 602.2 — EXILE-source activated abilities, granted to an
    // exiled card (Q, Stacking the Deck). Only the card's OWNER may activate
    // them (an exiled card has no controller), so only this player's exile
    // zone is scanned. Mirrors the graveyard and hand loops above; without it
    // the bot is structurally blind to every such ability.
    const cardList11 = player.exile;
    for (let i = 0; i < cardList11.length; i++) {
        const card = cardList11[i];
        moves.push(
            ...enumerateAbilityMoves(state, player, card, {
                zone: "exile",
                onTruncated,
            })
        );
    }
    // CR 113.3c — "any player may activate" abilities (Ifh-Bíff Efreet) can be
    // fired off an OPPONENT's permanent. Enumerate only those there; the bot
    // still pays from its own pool (planManaPayment reads `player`).
    const opponent = otherPlayer(state, player.id);
    if (opponent) {
        const permList2 = opponent.battlefield;
        for (let i = 0; i < permList2.length; i++) {
            const perm = permList2[i];
            moves.push(
                ...enumerateAbilityMoves(state, player, perm, {
                    anyPlayerOnly: true,
                    onTruncated,
                })
            );
        }
    }
    // CR 113.1b (issue #2903) — PLAYER-level granted activated abilities
    // (Channel's "Pay 1 life: Add {C}."). Enumerated off `PlayerState
    // .grantedAbilities`, a storage location no permanent-scanning loop above
    // reaches; the grant is legal only for its holder, so only the acting
    // player's own grants are scanned (mirroring the graveyard loop's
    // "your own graveyard" scoping).
    moves.push(...enumerateGrantedAbilityMoves(state, player));
    // CR 605.3a / 106.4 (issue #8355) — a standalone mana ability, in the ONE
    // window where holding the mana beats letting the planner fund on demand:
    // the top of the stack removes the untapped source, and the mana has a
    // spender after it resolves. Empty on every other position.
    if (!options?.noManaFloat) {
        moves.push(
            ...enumerateDoomedManaFloatMoves(
                state,
                player,
                enumerateMoves,
                forcedChoiceAnswer
            ),
            // CR 605.1a (issue #3990) — a mana ability whose cost gives
            // up a chosen permanent or card, which the planner never spends:
            // offered as a play of its own when its mana has a spender the
            // moves above lack.
            ...enumerateDecisionCostManaMoves(
                state,
                player,
                moves,
                enumerateMoves,
                forcedChoiceAnswer
            )
        );
    }
    // CR 733.2a — a loop the detector certifies from here, offered as ONE
    // Move (`repeatLoopMoves.ts`), so its payoff is a ply away instead of
    // every repetition's plies away.
    if (!options?.noRepeatLoop) {
        moves.push(
            ...enumerateRepeatLoopMoves(state, playerId, moves, enumerateMoves)
        );
    }
    // Interchangeable-candidate collapse (issue #3593), BEFORE dominance: the
    // dominance probe is per-move and its verdict is identical for two moves
    // the engine cannot tell apart, so collapsing first pays for the proof
    // once instead of once per copy. `pass` names no card, so it can never be
    // collapsed and the floor stays non-empty.
    const candidates = collapsed(moves);
    // Dominance pruning (issue #1887). `pass` is `candidates[0]` and is never a
    // probe candidate, so the floor can never be emptied — the filter can only
    // ever remove strictly-dominated alternatives.
    if (!options?.pruneDominatedNoOps) return candidates;
    const kept = candidates.filter((m) => {
        // Issue #5493 — a shield no threat can reach before the bot next holds
        // priority: a static proof, so it runs ahead of the probe gate.
        if (
            isFutileThisTurnMove(state, m) ||
            isMisdirectedThisTurnMove(state, m, playerId)
        ) {
            options.onPruned?.(m);
            return false;
        }
        if (!isProbeEligibleMove(state, playerId, m)) return true;
        if (!isDominatedNoOpMove(state, playerId, m, enumerateMoves)) {
            return true;
        }
        options.onPruned?.(m);
        return false;
    });
    // CR 606.3 / 606.4 (issue #8729) — a tick-up whose resolution changes
    // nothing loses to a sibling loyalty ability of the same permanent, which
    // only a pass over the SURVIVING set can see: the sibling has to still be
    // on offer.
    const dominatedTicks = tickOnlyLoyaltyMovesDominated(state, playerId, kept);
    const ticked =
        dominatedTicks.size === 0
            ? kept
            : kept.filter((m) => {
                  if (!dominatedTicks.has(m)) return true;
                  options.onPruned?.(m);
                  return false;
              });
    // CR 601.2f (issue #10645) — a cast a pure self cost reducer cast first
    // provably dominates: the same spell after the reducer reaches the same
    // board plus the reducer. Also a pass over the surviving set: the reducer's
    // cast has to still be on offer.
    const sequenced = reducerFirstDominatedCasts(
        state,
        playerId,
        ticked,
        enumerateMoves
    );
    if (sequenced.size === 0) return ticked;
    return ticked.filter((m) => {
        if (!sequenced.has(m)) return true;
        options.onPruned?.(m);
        return false;
    });
}

/** True when a card carries an activated ability that uses the stack — the
 *  one filter every zone's `enumerateAbilityMoves` scan applies before any
 *  other, so "none here" is "that scan yields nothing". */
function hasStackAbility(card: CardInstanceState): boolean {
    const entries = getEffectiveActivatedAbilities(card);
    for (let i = 0; i < entries.length; i++) {
        const { ability } = entries[i];
        if (ability.useStack) return true;
    }
    return false;
}

/** Issue #4460 — "is `pass` the ONLY legal move?", answered without building
 *  a single Move. `true` is a proof: `enumerateMoves(state, playerId)` returns
 *  exactly `[{ kind: "pass" }]`. `false` proves nothing — it means "ask the
 *  enumerator", and is returned whenever a move source cannot be ruled out by
 *  its FIRST gate alone (a card whose timing allows a cast but whose cost may
 *  not be payable, a permanent with a stack ability that may be tapped).
 *
 *  The rollout asks this before enumerating: most of its plies are forced
 *  passes, and proving one costs a walk of the zones instead of a walk plus
 *  the per-source expansion. Measured on the three perf-fixture positions:
 *  1.9–4.9 µs against 6.7–9.7 µs for the enumeration it replaces.
 *
 *  EVERY MOVE SOURCE OF THE ORDINARY PRIORITY WINDOW IS NAMED HERE, in
 *  `enumerateMoves`' own order, each ruled out by the same authority the
 *  enumerator reads or by a strictly wider test. A source added there and not
 *  here makes this answer `true` while a move exists — the rollout would then
 *  never play it where it is the only alternative to passing — so the number
 *  of `moves.push` sites in that window is pinned
 *  (`searchForcedPass.bot.test.ts`), and the same file checks this answer
 *  against the enumerator's on every ply of its playouts. */
export function onlyPassIsLegal(state: GameState, playerId: string): boolean {
    if (state.gameOver || state.phase === "MULLIGAN") return false;
    // The five windows `enumerateMoves` answers BEFORE the ordinary one, and
    // the states in which it offers nothing at all: never a forced pass.
    if (state.priorityPlayerId !== playerId) return false;
    if (
        (state.pendingChoices?.length ?? 0) > 0 ||
        state.pendingCast ||
        state.pendingTarget ||
        state.pendingActivation ||
        state.pendingCompanionPay
    ) {
        return false;
    }
    const combat = state.combat;
    if (combat) {
        if (state.phase === "DECLARE_ATTACKERS" && !combat.confirmed) {
            return false;
        }
        if (state.phase === "DECLARE_BLOCKERS" && !combat.blockersConfirmed) {
            return false;
        }
    }
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return false;

    // Special actions: the companion summon, turning a permanent face up, and
    // plotting a hand card (CR 702.170a).
    if (canSummonCompanion(state, player)) return false;
    if (turnableFaceUpPermanents(state, player).length > 0) return false;
    if (plottableHandCards(state, player).length > 0) return false;
    // CR 709.5e — and unlocking a locked half.
    if (unlockableHalves(state, player).length > 0) return false;
    // CR 702.143a — and foretelling a hand card.
    if (foretellableHandCards(state, player).length > 0) return false;
    // CR 702.62a — and suspending a hand card.
    if (suspendableHandCards(state, player).length > 0) return false;
    // Hand: a land play, a cast, or a hand-source ability (Cycling).
    const cardList = player.hand;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        if (getLegalActions(state, player, card).length > 0) return false;
        if (hasStackAbility(card)) return false;
    }
    // Graveyard: a land play, retrace, every other graveyard cast, and a
    // graveyard-source ability.
    const cardList2 = player.graveyard;
    for (let i = 0; i < cardList2.length; i++) {
        const card = cardList2[i];
        if (
            landPlayFaces(card).length > 0 &&
            getLegalActions(state, player, card).includes("play")
        ) {
            return false;
        }
        if (hasRetrace(state, card)) return false;
        if (
            graveyardCastMechanism(state, player, card, player.id) !== undefined
        ) {
            return false;
        }
        if (hasStackAbility(card)) return false;
    }
    // Exile, every player's: a land play or a cast under a permission this
    // player holds.
    const zoneOwnerList = state.players;
    for (let i = 0; i < zoneOwnerList.length; i++) {
        const zoneOwner = zoneOwnerList[i];
        const cardList3 = zoneOwner.exile;
        for (let j = 0; j < cardList3.length; j++) {
            const card = cardList3[j];
            if (
                landPlayFaces(card).length > 0 &&
                getLegalActions(state, player, card, false, player.id).includes(
                    "play"
                )
            ) {
                return false;
            }
            if (card.types.includes("Land")) continue;
            if (exileCastPermitted(state, card, player.id)) return false;
        }
    }
    // CR 113.6b / 602.2 — an exile-source activated ability, granted to a card
    // in this player's OWN exile (the owner activates it).
    const ownExile = player.exile;
    for (let i = 0; i < ownExile.length; i++) {
        if (hasStackAbility(ownExile[i])) return false;
    }
    // Library top: the positional play / cast permissions.
    const libraryTop = player.library[0];
    if (libraryTop) {
        if (
            landPlayFaces(libraryTop).length > 0 &&
            getLegalActions(state, player, libraryTop).includes("play")
        ) {
            return false;
        }
        if (
            !libraryTop.types.includes("Land") &&
            isCastableLibraryTopSpell(state, player, libraryTop.id)
        ) {
            return false;
        }
    }
    // Outside the game: a pool card under an outside-game play permission
    // (CR 400.11b).
    if (outsideGamePlaysRemaining(state, player.id) > 0) {
        const cardList4 = outsideGamePool(player);
        for (let i = 0; i < cardList4.length; i++) {
            const card = cardList4[i];
            if (getLegalActions(state, player, card).length > 0) return false;
        }
    }
    // Battlefield, every player's: this player's own abilities, and the "any
    // player may activate" ones on an opponent's permanent.
    const controllerList = state.players;
    for (let i = 0; i < controllerList.length; i++) {
        const controller = controllerList[i];
        const permList = controller.battlefield;
        for (let j = 0; j < permList.length; j++) {
            const perm = permList[j];
            if (hasStackAbility(perm)) return false;
        }
    }
    // Player-level granted abilities.
    if ((player.grantedAbilities?.length ?? 0) > 0) return false;
    // A decision-cost mana ability (issue #3990): its spender may be a cast the
    // gates above priced without the mana it adds, so an option alone answers.
    if (hasDecisionCostManaOption(state, player)) return false;
    // The doomed-source float (issue #8355) — the same authority the
    // enumerator reads, last because it is the one source here that clones:
    // it is empty at once on an empty stack.
    if (
        state.stack.length > 0 &&
        enumerateDoomedManaFloatMoves(
            state,
            player,
            enumerateMoves,
            forcedChoiceAnswer
        ).length > 0
    ) {
        return false;
    }
    return true;
}

/** True iff every effect of `ability` is `becomeSaddled` on its own source —
 *  the Saddle N shape (CR 702.171a), whose whole effect is already in place
 *  on a saddled permanent. */
function onlySaddlesSelf(ability: ActivatedAbility): boolean {
    const effects = ability.effects;
    return (
        effects !== undefined &&
        effects.length > 0 &&
        effects.every(
            (op) =>
                op.op === "becomeSaddled" &&
                typeof op.target === "object" &&
                op.target !== null &&
                "ref" in op.target &&
                op.target.ref === "$source"
        )
    );
}
