// ISMCTS search for the vs-AI Bot (ADR 0000).
//
// `search(state, playerId, budget, seed)` upgrades the bot from greedy 1-ply
// to real lookahead: Single-Observer Information-Set Monte Carlo
// Tree Search with determinization. One persistent tree is grown over many
// iterations; each iteration re-determinizes the hidden information
// (`determinize`), descends the tree by UCB1 restricted to the moves legal in
// THAT world, expands one new move, runs a truncated rollout scored by the
// `evaluate` heuristic, and backpropagates. After the budget is
// spent it returns the most-visited root move.
//
// Reuse, not reinvention (acceptance criterion): the search NEVER models the
// rules itself. Move legality comes from `enumerateMoves`, and a chosen move is
// applied through the SAME GRE resolution the server runs — spells go on the
// stack and resolve via `resolveTopOfStack`; priority/phase advancement mirrors
// the `passPriority` mutation (`advancePhase`, `drainAutoPasses`,
// `checkStateBasedActions`); combat damage is applied by the real phase machine
// (`advancePhase` → `performPhaseEntry`) once both players pass through the
// damage step. The bot still plays only through existing mutations; the server
// stays the sole authority (ADR 0074).
//
// Determinism: every random choice draws from a single seeded stream
// (`makeRng(seed)`), so `search` with a fixed seed and an iteration budget is
// reproducible — which is what the tests pin. A wall-clock `timeMs` budget is
// available for responsiveness in production but makes the result clock-
// dependent; tests use the iteration budget.
//
// Adversarial backup: `evaluate` is scored once at the leaf from the bot's
// perspective and mapped to a reward in [0, 1] (`reward`). Each tree edge stores
// the reward from the perspective of the player who MOVED on it (bot keeps `r`,
// the opponent keeps `1 − r`), so UCB1's "maximize" rule makes every node act in
// its own mover's interest — the opponent minimizes the bot's eval, as a real
// adversary would.
//
// Material survives a decided position: the reward is BANDED so a
// won/lost outcome dominates ordering while the surviving material still
// discriminates within the band, and each edge ALSO accumulates the raw,
// saturation-proof `materialMargin`. Final root selection (`selectRootMove`)
// picks the most-visited move but, among candidates UCB1 left within a few
// percent of each other in visits and equal in win-probability, prefers the one
// that keeps the most material — so a free chump attack never ties "no attacks"
// on rollout noise.

import { choiceStackItemIndex } from "./choiceStackItem";
import { findCardInAnyZone, findPermanent } from "./lookup";
import { announcedModeFields } from "./modeSelection";
import {
    isLoopExit,
    recordRepetition,
    withoutRepeats,
    type RepetitionHistory,
} from "./ai/repetition";
import { searchCombatDamageAssignments } from "./ai/damageSplit";
import { pruneDominatedBlocks } from "./ai/blockDominance";
import { pruneDominatedAttacks } from "./ai/attackDominance";
import {
    enteringBodyDepartureTiming,
    fightsBeforeDeparture,
} from "./ai/doomedEntry";
import { isEmptyForCaster } from "./ai/oneSidedPut";
import { scriptControlsNextTurn } from "./ai/turnControlScript";
import { isCostUnlockingLandTypeChange } from "./ai/futileShield";
import { fetchesLandForOpenDrop } from "./ai/landDropFetch";
import type {
    CardInstanceState,
    GameState,
    PendingChoice,
    PlayerState,
    StackItem,
} from "./state";
import {
    resolveTopOfStack,
    processPendingActionTriggers,
    getOpponentId,
    getPlayer,
    tapPermanent,
} from "./state";
import type {
    ExpandedCardDefinition,
    ActivatedAbility,
    Color,
    EffectOp,
} from "../cards/types";
import type { PermanentFilter } from "../cards/filters";
import { childOpArrays } from "./ai/effectOpChildren";
import { manaUnitsFor } from "./manaAvailability";
import { observedOpponentColors } from "./ai/observedColors";
import {
    checkStateBasedActions as sweepStateBasedActions,
    checkStateBasedActionsAfterSpecialAction,
} from "./sba";
import {
    advancePhase,
    drainAutoPasses,
    emitAttackersDeclaredEvents,
    emitBlockersConfirmedEvents,
    applyAllCombatDamage,
    finalizeDrawReplacementPay,
    isSorceryTimingFor,
    PHASE_ORDER,
} from "./phases";
import { cloneGameState } from "./clone";
import { armedStepTargetGates } from "./ai/latentBoard";
import { predictCombatOutcome } from "./dangerClock";
import { getEffectiveBlockGraph, recordBlockedAttackers } from "./banding";
import {
    markAttacking,
    markDeclaredBlockers,
    recordAttackerDeclared,
    validateAttackerEligibility,
    validateBlockerEligibility,
} from "./combat";
import { beginLayer7Pass, getEffectivePT } from "./layers";
import { lethalDamageThreshold } from "./lethalDamage";
import {
    enumerateCastMoves,
    enumerateMoves,
    onlyPassIsLegal,
    enumerateRaisedTargetMoves,
    type ModeCombinationTruncation,
    type Move,
    SPECIAL_ACTION_MOVE_KINDS,
} from "./moves";
import {
    beginRepeatLoopDecision,
    endRepeatLoopDecision,
    proposeShortcutInSearch,
} from "./repeatLoopMoves";
import { respondToShortcutOnState } from "./shortcut";
// Issue #7587 — the one authority on a cast-from-exile grant that opens on a
// later turn, shared with `evaluate`'s hand term.
import { exileCastOpensLater } from "./castCost";
// issue #2283 — the shared origin classification + raised-selection commit.
import {
    applyRaisedTargetFinalization,
    pendingTargetOrigin,
    raisedPendingTargetOwedBy,
} from "./pendingTargetOrigin";
import { manaValue, resolvePendingTargetKind } from "./constants";
import { getInstanceManaCost } from "../cards";
// Issue #4444 — the search's shared commit sequences, one copy each for both
// search appliers.
import {
    applyMoveForSearch,
    commitCastInSearch,
    declineCastWindowInSearch,
    payActivationInSearch,
    payGrantedAbilityInSearch,
    summonCompanionInSearch,
    turnFaceUpInSearch,
    autoFinalizeLandEntryChoices,
    declaredAttackTargets,
} from "./applyMove";
import {
    applyMayPayTapPlanInSearch,
    applyTapPlanInSearch,
} from "./searchTapPlan";
import { applyStandaloneManaInSearch } from "./ai/decisionCostMana";
import { plotInSearch } from "./plot";
import { unlockHalfInSearch } from "./unlock";
import { foretellInSearch } from "./foretell";
import { suspendInSearch } from "./suspend";
import { castNeedsSorceryWindow } from "./rules";
// CR 602.2a / 602.5 (issue #1920) — the shared shape of an activated ability's
// stack item and the shared activation tally, so the search's push is the same
// object the mutation path commits.
import {
    buildActivatedAbilityStackItem,
    recordActivation,
} from "./activationCommit";
import { applyPlayLandFromAnyZone } from "./playLand";
import {
    evaluate,
    evaluateBreakdown,
    evaluateWithMargin,
    declaredBlockDelta,
    declaredBlockOutcome,
    declaredCombatDelta,
    evaluateCreature,
    lethalUnblockedDelta,
    hasCastableInstant,
    hasCastableFlashPermanent,
    materialMargin,
    hasLostGame,
    type PositionBreakdown,
} from "./evaluate";
import { describeMove } from "./describeMove";
import {
    determinize,
    resampleWorldFuture,
    worldOpponentModel,
} from "./determinize";
import { deckColorsForSearch, type DeckKnowledgeBySeat } from "./deckKnowledge";
import { makeRng } from "./rng";
import { actingPlayerFor } from "./turnControl";
import { hasCastableInstantHint } from "./heldInteraction";
import { newManaCensusMemo, type ManaCensusMemo } from "./manaCensusMemo";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { hasCardSelfFlashPermission } from "../cards/castRestrictions";
import {
    isCreature,
    isLand,
    hasManaAbility,
    hasInstantSpeed,
    isManaAbilityDefinition,
} from "./constants";
import { tryGetDefinition } from "../cards";
import { getAlternativeCost } from "./alternativeCost";
import { sacrificeCandidates } from "./sacrificeChoice";
import { hasEscape } from "./escape";
import { getFlashbackAdditionalCost } from "./flashback";
import { spendableManaTotal } from "./state";
// Choice-node spine (PRD #1423, issue #1425).
import {
    choiceCandidates,
    forcedChoiceAnswer,
    isOptionalOwnBattlefieldPut,
    settleAnswers,
    selectOpeningCandidate,
    type ChoiceCandidate,
} from "./ai/choiceCandidates";
import {
    MAX_CHOICE_BRANCH_WORK,
    MAX_CHOICE_DEPTH,
    definitionChoiceDepth,
} from "./ai/choiceDepth";
import { boonsEveryTarget, misdirectedTargetCount } from "./ai/beneficence";
import {
    beamTriggerTargetsByValue,
    pruneDominatedTriggerTargets,
} from "./ai/targetDominance";
import { retrievalPrecedesOwnLink } from "./ai/linkedExileReach";
import {
    beginDominanceDecision,
    endDominanceDecision,
    isSelfConfinedFutileMove,
} from "./ai/dominance";
// Activation-timing discipline (issue #1890): the single authority on whether an
// activation could just as well happen in a later, better-informed window.
import {
    animatedBodyCannotFight,
    animationHasCombatWindow,
    selfAnimationOutlivesTurn,
    costShrinksSource,
    effectiveAbilityOf,
    effectiveActivatedAbilityEntryOf,
    isDeferrableStackAbility,
    isPointlessSelfPump,
    isThisTurnPayoffAbility,
    isTransientOnlyAbility,
    spendsStandingPermanent,
} from "./ai/abilityTiming";
import {
    isDeferrableAction,
    isLastDeferralWindow,
    isPreAttackGrant,
    isTransientOnlyAction,
} from "./ai/deferral";
import { abilityBenefitIsConfinedToSource } from "./ai/sourceConfinedBenefit";
import { abilityIsDiscardExchange } from "./ai/discardExchange";
import { abilityIsDenialExchange } from "./ai/denialExchange";
import { abilityIsDrainExchange } from "./ai/drainExchange";
import { abilityIsDrawExchange } from "./ai/drawExchange";
import { ownsLibraryWin } from "./ai/libraryPile";
import { drawFromEmptyLibraryWins } from "./replacements";
import { abilityIsLifeGainExchange } from "./ai/lifeGainExchange";
import { abilityIsRemovalExchange } from "./ai/removalExchange";
import { assertNever } from "./assertNever";
import { isRolloutDecline, rolloutProbeCandidates } from "./rolloutProbeCut";
// Root-decision telemetry (issue #1893, map #1892) — off by default.
import {
    getRootDecisionSink,
    type PlaybookDecisionReading,
    type RootDecisionMechanism,
    type SearchStats,
    type SearchStopReason,
} from "./ai/decisionTelemetry";
// The Playbook (ADR 0187 Decision 2) — types only: the search asks the object
// it is handed, never imports an implementation.
import type {
    Playbook,
    PlaybookAbsence,
    PlaybookKind,
    PlaybookProposal,
} from "./ai/playbook/consult";
import type { PlaybookSupport } from "./ai/playbook/source";
// Ladder A/B config seam (issue #1924) — null in live play, so every knob
// below stays at its production default outside a ladder run.
import {
    EMPTY_DISABLED_RULES,
    getSearchVariant,
    resolveActionPriors,
    resolveDisabledRootRules,
    resolveEvalWeights,
    resolveForcedGuide,
    resolveOpponentModel,
    stepLineCursor,
    type SearchVariant,
    type ActionPriorConfig,
    type LineCursor,
    type LineGuide,
    type OpponentModel,
    type ResolvedForcedGuide,
} from "./ai/searchVariant";
import {
    applyLandEntrySubmit,
    applyMiracleRevealSubmit,
    applyMayPaySubmit,
    applyNameCardSubmit,
    applyNumberChoiceSubmit,
    applyPendingChoiceSubmit,
    applyRandomRevealAck,
    applyReplacementOrderSubmit,
} from "./pendingChoiceSubmit";
// Explicit calibration surface (issue #2683) — `runSearchWithTrace` resolves
// the active vector ONCE (`resolveEvalWeights(getSearchVariant())`) and
// threads it down as an explicit parameter through the whole search; nothing
// below this file's entry point reads `getSearchVariant()` for a weight.
import {
    DEFAULT_EVAL_WEIGHTS,
    type EvalWeights,
    rewardPerMarginPoint,
    terminalMagnitude,
} from "./ai/evalWeights";

/** Search budget: stop at `iterations` tree iterations, or once `timeMs` of
 *  wall-clock has elapsed (whichever comes first). At least one must be set —
 *  `DEFAULT_BUDGET` provides both. `now` is injectable for deterministic tests
 *  of the time bound.
 *
 *  `minIterations` (issue #2685) turns on the EARLY-STOP rule: once this many
 *  iterations have completed, the loop stops before `iterations`/`timeMs` when
 *  the root pick is provably settled (see `rootDecisionSettled`). Defaults to
 *  0 — the rule is always active but only ever fires when the visit/reward
 *  counts say the pick cannot change, so a budget that omits it (the blade
 *  suite, every existing test) keeps running to `iterations` on any contested
 *  decision and stops early only on an already-decided one. The rule reads only
 *  visit/reward counts against the iterations the search can still run. Under
 *  `timeMs` those are the smaller of the budget's remainder and what the clock
 *  still allows at this search's measured rate (`clockAwareRemaining`, issue
 *  #11993), so a timed search's simple decision closes before its cap; no
 *  preset sets anything for it. An untimed search counts the budget's
 *  remainder alone and never reads the clock for it, so a fixed-iterations
 *  test stays bit-reproducible. */
export type SearchBudget = {
    iterations?: number;
    timeMs?: number;
    now?: () => number;
    minIterations?: number;
    /** A wall-clock CEILING that is not part of the decision: unlike
     *  `timeMs`, it does not make the search open a starved root by policy,
     *  so an iteration-bounded search that finishes under it answers exactly
     *  as it would without it. A search it ends reports `stoppedBy: "time"`,
     *  and that answer is the clock's, not the budget's — the caller decides
     *  what it is worth (the server's game-end judge discards it). */
    backstopMs?: number;
    /** The time bank's loan (issue #11994): how much longer than `timeMs` a
     *  search may run once it reaches `timeMs` still contested. Read only
     *  with `timeMs`. Up to `timeMs` nothing changes — the early stop counts
     *  the iterations `timeMs` allows, so a search that would settle before
     *  its cap settles exactly as without a loan and draws nothing. Past it
     *  the cap is `timeMs + loanMs`, the early stop counts against that, and
     *  the search ends when its pick settles or the loan is spent. Who lends
     *  it, and what a game's decisions may borrow, is
     *  `convex/gre/searchBank.ts`'s. Absent or 0: no loan, today's search. */
    loanMs?: number;
};

/** The single shipped difficulty preset for this slice (CR-agnostic tuning).
 *  A lobby selector that exposes multiple presets is a separate slice (#114). */
// ADR 0015: the turn-boundary rollout plays a full round per playout (longer
// than the old 8-ply horizon), so the wall-clock ceiling is raised to ~1.5s to
// let the 400-iteration budget actually complete. Still well under human
// decision pace, so the opponent stays fluid.
export const DEFAULT_BUDGET: SearchBudget = { iterations: 400, timeMs: 1500 };

// `weights.ucbC` (issue #2683, was the module const `UCB_C`): the UCB1
// exploration constant. `weights.reactivePriorC` (was `REACTIVE_PRIOR_C`):
// weight of the soft reactive prior added to UCB1 (ADR 0021 slice 3, issue
// #223), sized to meaningfully bias EXPLORING an instant-speed response in
// its window when the edge is barely visited, yet — because it decays as
// 1/(1+visits) — to fall below the UCB1 exploration term within a handful of
// visits, so it can never dominate the accumulated reward.
/** Hard cap on turn-boundary crossings inside a single rollout — guards against
 *  a stall loop (a board that never advances the active player back to the bot,
 *  e.g. mutual passing across empty turns until someone decks) and bounds the
 *  rollout length when the bot's turn never recurs. */
const MAX_ROLLOUT_TURNS = 6;
/** Backstop ply cap inside a rollout, on top of the turn cap, so a single
 *  pathological turn with a runaway move list can't spin forever. */
const MAX_ROLLOUT_PLIES = 300;
/** Hard cap on plies applied while descending the tree in one iteration —
 *  guards against a pathological no-progress cycle (e.g. mutual passing across
 *  empty turns until someone decks). */
const MAX_TREE_DEPTH = 40;
// `weights.rolloutEpsilon` (was `ROLLOUT_EPSILON`): chance the
// rollout policy plays a uniform-random move instead of the immediate-best
// one — keeps playouts from collapsing to a single line.
//
// `weights.rolloutEpsilonReactive` (was `ROLLOUT_EPSILON_REACTIVE`): lower
// exploration epsilon on a REACTIVE COMBAT line (ADR 0021): a
// declared combat where a player holds castable interaction. The multi-step
// hold→attack→block→respond ambush is a narrow, response-conditioned line —
// at the flat 0.25 epsilon a random move (skipping the in-response pump, or a
// nonsense block) dilutes it to a minority playout, so its high-variance mean
// stays just below the low-variance sorcery-speed dump. Dropping the random
// rate when interaction is live lets the sane reactive line (the
// `selectRolloutMove` default policy now casts the pump in its window) play
// out reliably, so the held line's real value surfaces. Still > 0, so the
// tree is not collapsed to a single line.
//
// `weights.rolloutGuardrailPenalty` (was `ROLLOUT_GUARDRAIL_PENALTY`): soft
// penalty subtracted from a discouraged move's reward in the rollout default
// policy (ADR 0020 §4). Small — a fraction of the reward band — so it only
// breaks ties / suppresses no-payoff lines: any move with real value (a
// lethal dork attack, a must-cast instant) clears it easily. Pure policy
// bias; the move stays legal and explorable by the tree.
//
// `weights.terminalBand` (was `TERMINAL_BAND`): width of the reward band
// reserved, at each terminal extreme, for the surviving material margin.
// A won position always outranks every non-won one and a lost
// one ranks below all, but WITHIN the band the material still discriminates:
// a win that threw a creature away for nothing scores below a win that kept
// it, so a free chump attack never ties "no attacks". A flat `return 1` for
// every win erased that signal.
//
// `weights.materialFull` (was `MATERIAL_FULL`): material margin (in
// `evaluate` units) that fills a half-band. Kept LINEAR up to this cap — not
// `tanh` — so a single creature's worth of material shifts the reward by a
// fixed, decision-relevant amount regardless of how far ahead the bot already
// is. `tanh` saturates near a decided position and was the root cause: the
// creature delta vanished into the flat tail. Forge-scale (ADR 0018): a
// vanilla 2/2 is worth ~170, so this cap (~3 creatures) keeps one creature's
// worth a meaningful, non-saturating fraction of the band.

/** Reward gained per `evaluate` margin point in the OPEN band of
 *  `rewardFromValue` — its linear slope. Kept exported at the PRODUCTION
 *  vector's value (issue #2683: `rewardPerMarginPoint(DEFAULT_EVAL_WEIGHTS)`,
 *  byte-identical to the old `(1 − 2·TERMINAL_BAND) / (2·MATERIAL_FULL)`) for
 *  the decision telemetry (issue #1893, map #1892 evidence 1): dividing a
 *  reward gap by this converts it back into margin points, the currency
 *  `evaluate` and the map reason in. A non-default weights vector's own slope
 *  is `rewardPerMarginPoint(weights)`, computed fresh where it matters
 *  (`rewardFromValue` below). */
export const REWARD_PER_MARGIN_POINT =
    rewardPerMarginPoint(DEFAULT_EVAL_WEIGHTS);

/** The terminal bands' material signal: linear until it saturates at
 *  ±`materialFull`, the pre-#8954 map, kept HERE on purpose. Inside a won or
 *  lost band the margin is an outcome TIE-BREAK, and the clip is what keeps a
 *  certain loss with surviving material from climbing toward the open band's
 *  floor: a line that kills its own controller for a full sweep (Toxic Deluge
 *  for every life point) scores exactly the floor of the loss band, a clear
 *  `outcomeEps` below any line that merely dies most of the time — measured:
 *  with a compressive tail here too, that cast sat 0.017 under its siblings,
 *  inside the band, and the material tie-break took it. The open band is the
 *  band that was blind; the terminal bands have `meanMargin` for their depth. */
function clippedMaterialSignal(margin: number, weights: EvalWeights): number {
    const x = margin / weights.materialFull;
    return x < -1 ? -1 : x > 1 ? 1 : x;
}

/** Map a material margin to [-1, 1]: linear (constant slope) through the
 *  core, then — when `materialLinearShare` < 1 — a compressive tail that
 *  approaches ±1 but never reaches it (issue #8954, ADR 0176). At the base
 *  vector the share is 1 and this IS the historical hard clip,
 *  `clippedMaterialSignal`; the `reward-soft-tail` ladder variant sets 0.6.
 *
 *  The core is linear by design: the discriminating quantity is a fixed
 *  material delta, which must move the reward by the same amount whether the
 *  absolute margin is small or large. The linear core ends at
 *  `materialLinearShare` of the half-band (`x = a`); the remaining `1 − a` is
 *  filled by `t / (1 + t)` with `t = (|x| − a) / (1 − a)`, whose slope is 1 at
 *  the knee (no kink) and decays as `1 / (1 + t)²`, so two leaves a creature
 *  apart stay apart at any depth of the open band.
 *
 *  Why the tail is NOT the default yet (ADR 0176, measured on issue #8954's
 *  reconstructed position and the `must` blade): the clip's blindness past
 *  ±`materialFull` is real, but the reported misdirected cast is driven by
 *  the rollout default policy's bias, not by the pinned leaves — with the
 *  policy reading the clip and only the leaves reading the tail the
 *  misdirected cast still leads; with the policy reading the tail too the
 *  position is fixed, and 7 of 540 `must` entries flip, because the side far
 *  ahead stops playing its rollouts at random. The knob and the variant are
 *  the measuring instrument for that follow-up. Why not a logistic: the
 *  calibrated curve (issue #1929) moves the slope AT ZERO, where most
 *  decisions live; this tail leaves every margin within the core
 *  byte-identical. */
function materialSignal(margin: number, weights: EvalWeights): number {
    const x = margin / weights.materialFull;
    const a = weights.materialLinearShare;
    if (a >= 1) return clippedMaterialSignal(margin, weights);
    const ax = Math.abs(x);
    if (ax <= a) return x;
    const t = (ax - a) / (1 - a);
    const tail = a + (1 - a) * (t / (1 + t));
    return x < 0 ? -tail : tail;
}

/** Calibrated margin → win-probability slope (issue #1929, map #1892 step 3):
 *  P(win | margin m) = σ(CALIBRATED_REWARD_K · m), fitted on the ladder
 *  self-play corpus by `bun scripts/fit-reward-mapping.ts` (one-parameter
 *  logistic MLE, intercept pinned to 0 by game symmetry).
 *
 *  MEASURED 2026-08-25 on the two decision-tier corpora #2747 unblocked —
 *  the `--orientations 1` null run (340 games, 7 739 samples, k = 9.188e-4)
 *  and the `placebo` run (680 games, 15 569 samples, k = 1.039e-3), pooled:
 *  1 020 games, 23 308 samples. Two independent corpora agreeing to 12% is
 *  the reproducibility check; the value below is the pooled fit.
 *
 *  WHAT IT SAYS, and why it does NOT become the default (findings:
 *  docs/research/reward-calibration.md): 75% win probability sits at ~1 100
 *  margin points — six vanilla 2/2s — where the production linear clip
 *  declares certainty at 500. The honest curve is FLATTER than the guess it
 *  would replace, because the eval margin barely predicts the winner at all
 *  (log-loss 0.665 against 0.693 for a coin flip; ~0.692 — no information —
 *  before turn 8). Swapping it in therefore WIDENS the indifference band at
 *  margin 0 from 100 points to 400 and cuts the mean reward slope over real
 *  positions to 0.33×, which is the #1893 pathology amplified, not fixed.
 *  MEASURED on two matched legs of the decision-telemetry corpus (identical
 *  seeds/decks/budget, 1 162 vs 1 139 root decisions): the share of picks the
 *  SEARCH decides falls 16.7% → 5.9%, and 93.2% of decisions reach the
 *  selection rules as a tie to break, up from 81.6%.
 *
 *  Kept behind the variant flag as the measurement it is: the constant is
 *  refitted by the same script once `evaluate` itself carries more signal
 *  (#2686 eval fidelity, then the fitted eval of map step 5), which is where
 *  the calibration becomes worth landing.
 *
 *  Exported at the production value (issue #2683: `DEFAULT_EVAL_WEIGHTS`'s
 *  `calibratedRewardK`) so `scripts/fit-reward-mapping.ts` and existing tests
 *  keep a plain top-level constant; `calibratedSignal` below reads
 *  `weights.calibratedRewardK` directly so a non-default vector's own fit is
 *  honoured. */
export const CALIBRATED_REWARD_K = DEFAULT_EVAL_WEIGHTS.calibratedRewardK;

/** Calibrated replacement for `materialSignal` in the OPEN band: the fitted
 *  win probability rescaled to [-1, 1]. The terminal bands keep the linear
 *  material tie-break — outcome dominance and the within-band surviving-
 *  material discrimination (issue #138) are properties the calibration must
 *  not disturb; what it replaces is the mid-game margin RESOLUTION. */
function calibratedSignal(margin: number, weights: EvalWeights): number {
    return 2 / (1 + Math.exp(-weights.calibratedRewardK * margin)) - 1;
}

export type Edge = {
    move: Move;
    /** The tree key this edge is stored under (its key in `Node.children`).
     *  At a choice node this is the candidate's STABLE IDENTITY, so the move
     *  above — captured in the determinization that OPENED the edge — can be
     *  re-resolved against any later world (`rootMoveFor`, `selectRootMove`).
     *  At a priority node it is the structural `moveKey` of `move` itself. */
    key: string;
    /** The seat whose decision this move answered (who it was enumerated
     *  for, whose resources it spends). */
    mover: string;
    /** The player whose INTEREST the move was chosen in — the perspective
     *  the rewards are stored in: the mover's Acting Player on the world the
     *  move was made from (CR 724.5, ADR 0181), so a seat the bot controls
     *  this turn stores the bot's reward. `mover` itself on every board with
     *  no active Turn Control; absent reads as `mover` (a hand-built edge). */
    interest?: string;
    node: Node;
    visits: number;
    totalReward: number;
    /** Sum of leaf material margins (mover perspective), accumulated alongside
     *  `totalReward` (issue #138). Saturation-proof, so it breaks ties between
     *  candidates whose win/loss outcome is identical but whose surviving
     *  material differs. */
    totalMargin: number;
    /** Times this move was AVAILABLE during selection (ISMCTS availability). */
    avail: number;
    /** The turn this edge's `play-land` took its card out of EXILE, in the
     *  world that opened it (`exileLandPlayTurn`) — what tells the deferred
     *  land drop (`deferredDropPlaysExileLand`) a land the line UNLOCKED from
     *  one it held. Absent on every other edge. */
    exileLandTurn?: number;
    /** The visits the Playbook's root term BOUGHT (issue #12077): the root
     *  selections this edge won only by `playbookRootBonus`. One counts when
     *  the same scores without the term have another argmax AND the edge,
     *  re-scored without the term at the visits it earned (`visits` minus
     *  these), would still lose: a proposal the search already favours keeps
     *  the share the search alone would give it. (Read at its raw visits, a
     *  proposal that leads loses almost every step without the term, and
     *  measured 1660 of 1666 visits bought on a move the Brain alone plays.)
     *  `selectRootMove` draws its visit band's top on the earned visits, so
     *  the pull steers exploration and never decides the pick by visits
     *  alone: an outcome-equal sibling the bonus starved of visits stays in
     *  contention for the root rules. Absent with no Playbook preference, so
     *  every pick without one is unchanged. */
    pulledVisits?: number;
};

export type Node = {
    children: Map<string, Edge>;
    /** RAW `policyValue` per tree key, memoized for this node (issue #2684).
     *
     *  Populated whenever `actionPriors` is on, which is live play since issue
     *  #8700. The cache is what makes the knob affordable: `policyValue`
     *  clones the world and runs a full `evaluate()` per candidate, and a main
     *  phase offers 75–90 of them, so recomputing at every visit of every node
     *  would cost far more than the search it improves. Keyed by tree key, so
     *  a later determinization contributing a key this node has not seen pays
     *  for THAT key only. Bot-perspective, like `policyValue` itself; the
     *  mover-side flip happens at normalisation. */
    policyValues?: Map<string, number>;
    /** Tree keys of the dominated multi-blocks this declare-blockers node
     *  never explores (issue #5951, `withoutDominatedBlocks`). Decided ONCE,
     *  on the node's first visit: the probe simulates a whole combat per
     *  declaration (~6 ms on a 2-attacker, 4-blocker node), and the verdict
     *  reads only the public board, which a later determinization at the same
     *  node does not resample. `undefined` off a block node. */
    dominatedBlockKeys?: ReadonlySet<string>;
    /** Tree keys of the dominated answers this trigger-target node never
     *  explores (issue #6334, `withoutDominatedTriggerTargets`). Decided
     *  ONCE, on the node's first visit, like `dominatedBlockKeys`: the probe
     *  resolves the trigger once per answer and reads only the public board.
     *  `undefined` off a trigger-target node. */
    dominatedTargetKeys?: ReadonlySet<string>;
    /** OPTION-SET VIEWS of an opponent's decision node (issue #8939), keyed by
     *  the sorted tree keys of the moves the opponent holds in the world that
     *  reached it (`opponentOptionView`). Each view keeps its OWN edge
     *  statistics, so the opponent picks among its options from the worlds
     *  where it held exactly those options; every view's edges point at the
     *  child nodes THIS node shares (`childNodes`, `sharedChild`), so the
     *  tree below — the bot's later decisions included — stays one tree,
     *  shared across worlds the bot cannot tell apart. `undefined` at the
     *  bot's own nodes. */
    optionViews?: Map<string, Node>;
    /** The child nodes an opponent's option-set views opened, by tree key
     *  (issue #8939, `sharedChild`). Kept OUT of `children`, which holds only
     *  edges with statistics: a zero-visit registry edge there would read as
     *  tried at a node another world hands to the other seat, and `ucb1`
     *  would score it `0/0`. `undefined` until a view opens a child. */
    childNodes?: Map<string, Node>;
    /** Tree keys of the mover's moves that arm a standing each-step trigger
     *  for an opponent and read worse than `pass` (`withoutOpposingGateArms`).
     *  Decided ONCE, on the node's first visit, like `dominatedTargetKeys`.
     *  `undefined` until then. */
    opposingGateArmKeys?: ReadonlySet<string>;
    /** The worlds `iterate` has opened at this node as the search's ROOT, one
     *  per iteration: the index each world's own PRNG future is derived from
     *  (`resampleWorldFuture`). Absent on every non-root node. */
    worldsOpened?: number;
};

function newNode(): Node {
    return { children: new Map() };
}

/** Stable structural key for a move (moves are plain data). Exported since
 *  issue #3400: a Verdict names its candidates by this key, so the record in
 *  git stays a key plus a description and the moves themselves are
 *  re-enumerated from the position at fit time. */
export function moveKey(move: Move): string {
    return JSON.stringify(move);
}

// ---------------------------------------------------------------------------
// Whose decision is it, and reward shaping
// ---------------------------------------------------------------------------

/** The player who owes a decision in `state`, or null when none does (game
 *  over, or a mid-resolution continuation this move model doesn't enumerate).
 *  Mirrors `enumerateMoves`' gating so the returned id always yields a non-empty
 *  move list at an actionable window. Exported so the pre-search gate
 *  (`shouldThink`, issue #113) reuses the EXACT same window definition. */
export function decidingPlayer(state: GameState): string | null {
    if (state.gameOver) return null;

    if (state.phase === "MULLIGAN") {
        const m = state.mulligan;
        if (m && !m.bottoming) return m.declaringPlayerId;
        return null;
    }

    const combat = state.combat;
    if (state.phase === "DECLARE_ATTACKERS" && combat && !combat.confirmed) {
        return state.activePlayerId;
    }
    if (
        state.phase === "DECLARE_BLOCKERS" &&
        combat &&
        combat.confirmed &&
        !combat.blockersConfirmed
    ) {
        return getOpponentId(state, state.activePlayerId);
    }

    if (
        state.pendingCast ||
        state.pendingActivation ||
        state.pendingCompanionPay
    ) {
        return null;
    }

    // CR 603.3d / 115.7 / 707.10c (issue #2283) — an ENGINE-RAISED target
    // selection is a real decision node: its owner picks the trigger's /
    // retarget's targets and `enumerateMoves` surfaces the submissions. An
    // ANNOUNCED one (`"cast"` / `"ability"`) stays a non-decision — the
    // executor drives it atomically inside one announcement sequence. Mirrors
    // `enumerateMoves` exactly, including the choice-outranks-target
    // precedence (CR 608.2 / 101.4, `computeExpectedInput`), so the two
    // surfaces can never disagree about whether a window is decidable.
    if (state.pendingTarget) {
        if (state.pendingChoices?.length) return null;
        return pendingTargetOrigin(state.pendingTarget.kind) === "raised"
            ? state.pendingTarget.playerId
            : null;
    }

    // A live mid-resolution choice is an in-tree DECISION NODE (PRD #1423,
    // issue #1425): its chooser — the head of the engine-ordered queue, APNAP
    // already applied at enqueue (CR 101.4) — owes the decision. Opponent
    // resolution-choices are ordinary adversarial nodes over the determinized
    // world (no chance nodes). A kind with no registered candidate generator
    // yields no candidates, and the window stays a non-decision exactly as
    // before — this mirrors `enumerateMoves` so the two can never disagree.
    const headChoice = state.pendingChoices?.[0];
    if (headChoice) {
        return choiceCandidates(state, headChoice).length > 0
            ? headChoice.playerId
            : null;
    }

    return state.priorityPlayerId;
}

/** Map an `evaluate` score (bot perspective) to a reward in [0, 1].
 *
 *  Three monotone bands keep the win/loss OUTCOME dominant while never erasing
 *  material:
 *    * won   → [1 − BAND, 1], higher with more surviving material;
 *    * lost  → [0, BAND];
 *    * open  → (BAND, 1 − BAND), material-driven.
 *  The material map is linear (see `materialSignal`), so losing a creature for
 *  nothing costs the same slice of reward whether the bot is even or far ahead —
 *  the suicidal-attack signal no longer saturates away.
 *
 *  `weights` defaults to `DEFAULT_EVAL_WEIGHTS` for callers
 *  outside the search (tests, other modules); `scoreLeaf` below always passes
 *  the search's own resolved vector explicitly.
 *
 *  There is NO per-combo term here (ADR 0102): the deleted
 *  `comboAnnotations.ts` boost was a function of the STATE, identical before
 *  and after the activation it was meant to encourage, and at its top stage it
 *  saturated the material signal — so more search converged AWAY from the
 *  combo (2/5 → 1/5 → 0/5 at 400/1200/4000 iterations). The replacement is the
 *  CR 733 loop shortcut offered as a Move (PRD #2687), whose payoff the
 *  evaluation sees one ply later with no card knowledge at all. */
export function reward(
    state: GameState,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    return rewardFromValue(evaluate(state, botId, weights), weights);
}

/** The reward-band shaping applied to an `evaluate` value, factored out of
 *  `reward` so the rollout default policy can shape a combat-augmented value
 *  (ADR 0021 slice 2) through the IDENTICAL band — terminal extremes reserve
 *  `weights.terminalBand` for the surviving material margin, the open middle
 *  is linear in the material signal. `v` must already have been produced by
 *  `evaluate(.., weights)` with the SAME vector — the `±weights.winScore`
 *  offset below undoes exactly the offset `evaluate` applied.
 *
 *  Exported for ONE assertion (issue #3138): `reward(state) ===
 *  rewardFromValue(evaluate(state))`, i.e. the reward carries no addend the
 *  band map cannot account for. That is exactly the invariant the deleted
 *  `comboAnnotations.ts` layer violated — it added a state-dependent bonus on
 *  top of the band — and ADR 0102 rules out ever adding another. */
export function rewardFromValue(v: number, weights: EvalWeights): number {
    const terminal = terminalMagnitude(weights);
    if (v >= terminal) {
        const material =
            0.5 + 0.5 * clippedMaterialSignal(v - weights.winScore, weights);
        return 1 - weights.terminalBand + weights.terminalBand * material;
    }
    if (v <= -terminal) {
        const material =
            0.5 + 0.5 * clippedMaterialSignal(v + weights.winScore, weights);
        return weights.terminalBand * material;
    }
    // Open band: variant-selectable margin mapping (issue #1929) — production
    // default is the linear clip; the ladder A/Bs the calibrated logistic.
    const signal =
        getSearchVariant()?.rewardMapping === "calibrated"
            ? calibratedSignal(v, weights)
            : materialSignal(v, weights);
    const material = 0.5 + 0.5 * signal;
    return weights.terminalBand + (1 - 2 * weights.terminalBand) * material;
}

// ---------------------------------------------------------------------------
// Search-side move application (reuses the real GRE resolution primitives)
// ---------------------------------------------------------------------------

/** CR 608.2g / 106.4 (issue #3569) — credit the pool with the mana the
 *  nomination's tap plan just made, so the authoritative resolver below can
 *  actually spend it.
 *
 *  `applyTapPlanInSearch` above is the search's COARSE mana model: it marks the planned
 *  sources tapped (and sacrifices / decrements the ones whose payment does
 *  that) and debits the floating mana the plan drew (`poolDraw`), but never
 *  CREDITS what a tap makes, because the moves it has served until now — a
 *  cast, an activation — never spend from the pool themselves, so the two
 *  omissions cancel. A numeric nomination is the first move where they
 *  do not: `applyNumberChoiceSubmit` re-derives the ceiling from
 *  `spendableManaTotal` and REALLY spends what it accepts, so taps that left
 *  the pool empty would have it refuse everything but the decline — the exact
 *  bug this issue closes, reproduced one layer down.
 *
 *  The credit is the SHORTFALL, read through `spendableManaTotal` — the same
 *  authority the ceiling comes from, never a second copy of its rule — and it
 *  is exact rather than generous by construction: the plan was built by
 *  `planManaPayment` for the generic cost `{ X: amount }`, so the mana it
 *  makes is precisely what the submit is about to take. The pool is therefore
 *  the same before and after the pair, and nothing leaks into the leaf
 *  position for a later move to spend twice.
 *
 *  Banked as COLOURLESS because the payment is a generic leg — CR 107.4b:
 *  "generic mana in costs can be paid with any type of mana" — which is the
 *  same reason `spendableManaTotal` may sum the pool at all.
 *
 *  TWO PROPERTIES IT DOES NOT HAVE, both measured at review and both kept
 *  deliberately, because the alternatives are worse than what they replace:
 *
 *  It does not VERIFY the taps. `applyTapPlanInSearch` silently skips a source that is
 *  missing or already tapped, and this credit does not depend on it having
 *  acted — hand a 3-tap plan to a state whose lands are already down and 3
 *  mana is minted from nothing. The invariant that makes it sound is that the
 *  plan is always derived from the state it is applied to: the generator plans
 *  against the node's own world, and `iterate` re-derives this world's move
 *  for the selected key rather than replaying a stored one. Refusing the
 *  credit on a stale plan would not be safer — `applyNumberChoiceSubmit`
 *  THROWS on an amount above the live range, so a half-funded nomination would
 *  take the whole playout down instead of over-valuing one leaf.
 *
 *  And it under-states a MULTI-MANA source: a plan that taps Sol Ring for a
 *  nomination of 1 credits 1, while the live pool keeps the second {C}
 *  floating. Same direction and same cause as the coarse model's own
 *  omission (a tap's yield is never credited) — the leaf sees FEWER resources
 *  than the seat has, never more. */
function floatPlannedNominationMana(
    state: GameState,
    playerId: string,
    amount: number
): void {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return;
    const restriction = state.pendingChoices?.[0]?.manaRestriction;
    const shortfall = amount - spendableManaTotal(player, restriction);
    if (shortfall > 0) {
        player.manaPool.C = (player.manaPool.C ?? 0) + shortfall;
    }
}

/** Worlds whose LAST mutation by this module ended in a completed state-based
 *  action check (issue #4460). `applyMoveInSearch` drops the mark on entry and
 *  the check below re-adds it, so membership means "the last applier ran to
 *  its SBA check" — and nothing more: a caller that edits a world by hand
 *  between two appliers leaves a stale mark behind. That is why the mark is
 *  only READ for a caller that vouches for the world (`settledWorld`), and
 *  why every other reader of this module gets the unconditional check. */
const SBA_SETTLED = new WeakSet<GameState>();

/** The search's one entry to the SBA check: the engine's own sweep, plus the
 *  settled mark the forced-pass fast path reads. */
function checkStateBasedActions(state: GameState): void {
    sweepStateBasedActions(state);
    SBA_SETTLED.add(state);
}

/** True when `drainAutoPasses` would return without touching `state`: nobody
 *  holds a standing or queued auto-pass intent. Stricter than the drain's own
 *  first-iteration exit on purpose — any intent at all, for either seat, sends
 *  the pass down the ordinary path. */
function autoPassDrainIsIdle(state: GameState): boolean {
    return (
        (state.autoPassPlayers?.length ?? 0) === 0 &&
        (state.queuedEndTurn?.length ?? 0) === 0 &&
        (state.passUntilAction?.length ?? 0) === 0 &&
        (state.queuedPassUntilAction?.length ?? 0) === 0 &&
        state.singleShotAutoPass === undefined
    );
}

/** Mirror the `passPriority` mutation: advance the pass cycle, resolving the
 *  stack or advancing the phase when both players have passed, then drain
 *  auto-passes and apply SBA. `passerId` is the player passing now.
 *
 *  `settled` (issue #4460): the caller vouches that `state` has not changed
 *  since its last SBA check. On the HAND-OFF branch — the first pass of a
 *  round, which moves the priority holder and the pass count and nothing else
 *  — the check is then skipped: CR 704.3 repeats the check "whenever a player
 *  would get priority", and on a position it has already run to its fixpoint
 *  on, with nothing changed that it reads, it performs no action and puts no
 *  trigger on the stack. Every other branch (combat damage, a resolution, a
 *  phase advance, an auto-pass drain with work to do) checks as before.
 *
 *  "Performs no action" is the engine sweep's own property, not one this
 *  module can prove: `searchForcedPass.bot.test.ts` plays a fast world and an
 *  unconditional one in lockstep and requires them equal at every ply. */
function passInSearch(
    state: GameState,
    passerId: string,
    settled = false
): void {
    // A pass during the combat-damage step first resolves the turn-based
    // combat damage (CR 510.2) — the real engine applies it via the
    // damage-assignment confirm / auto-pass path, which this search-side pass
    // stands in for. A multi-target source (CR 510.1c / 510.1d) deals the
    // split the Bot's driver submits (`searchCombatDamageAssignments`,
    // issue #5951), never nothing.
    const combat = state.combat;
    if (
        combat &&
        combat.damageConfirmed === false &&
        (state.phase === "FIRST_STRIKE_DAMAGE" ||
            state.phase === "COMBAT_DAMAGE")
    ) {
        const kind =
            state.phase === "FIRST_STRIKE_DAMAGE" ? "first-strike" : "regular";
        applyAllCombatDamage(
            state,
            searchCombatDamageAssignments(state, kind),
            kind
        );
        combat.damageConfirmed = true;
        checkStateBasedActions(state);
        settled = false;
    }

    state.passCount += 1;

    if (state.passCount >= 2 && state.stack.length > 0) {
        resolveTopOfStack(state);
        if ((state.pendingChoices?.length ?? 0) > 0) {
            state.priorityPlayerId = state.pendingChoices![0].playerId;
        } else if (state.pendingTarget) {
            state.priorityPlayerId = state.pendingTarget.playerId;
        } else {
            state.priorityPlayerId = state.activePlayerId;
            state.passCount = 0;
        }
    } else if (state.passCount >= 2 && state.stack.length === 0) {
        advancePhase(state);
    } else {
        state.priorityPlayerId = getOpponentId(state, passerId);
        if (settled && autoPassDrainIsIdle(state)) {
            SBA_SETTLED.add(state);
            return;
        }
    }

    drainAutoPasses(state);
    checkStateBasedActions(state);
}

/** CR 733.2b — a proposal whose responder has nothing to act with is
 *  answered on the spot: `shortcutResponseCandidates` offers accept alone
 *  there, so the answer is one deterministic function of the world (no
 *  edge, like `advanceToDecision`'s forced answers), and the proposal's
 *  ply reads the board every repetition leaves. A responder with a play
 *  keeps the choice as an in-tree node. */
function acceptForcedShortcutResponse(state: GameState): void {
    const head = state.pendingChoices?.[0];
    if (head?.kind !== "shortcut-response") return;
    const answers = choiceCandidates(state, head);
    if (answers.length !== 1) return;
    applyMoveInSearch(state, head.playerId, answers[0].move);
}

/** Apply `move` for `playerId` in place, reusing the real GRE resolution and
 *  priority machinery. Unlike the greedy sandbox (`applyMoveForSearch`), spells
 *  go on the stack WITHOUT auto-resolving and combat is left for the phase
 *  machine — so the opponent gets real priority to respond and the tree can find
 *  instant responses / multi-step combat lines.
 *
 *  An `activate-ability` move behaves the same way (issue #1920): its costs are
 *  paid and the ability goes on the stack unresolved, so the opponent gets a real
 *  response window and the tree sees the payoff a ply later. A MANA ability is
 *  the one exception — it never uses the stack (CR 605.3c) and the search models
 *  it through the tap plan instead.
 *
 *  `settledWorld` (issue #4460) opts a `pass` into the hand-off fast path:
 *  the caller vouches that it OWNS `state` and has not edited it since the
 *  last `applyMoveInSearch` on it returned. Omitted — every caller outside the
 *  rollout — a pass always ends in the SBA check, as it always did.
 *
 *  Documented simulation limits (server stays authoritative, so inexactness only
 *  costs move quality): coarse mana (tap-plan only), so an activation's
 *  `notedManaSpent` (CR 106.10) and the mana-value snapshot of an additional
 *  sacrifice (CR 601.2f) are not reconstructed on the search's stack item. */
export function applyMoveInSearch(
    state: GameState,
    playerId: string,
    move: Move,
    settledWorld = false
): void {
    // Dropped unconditionally, read only on the caller's word: a path below
    // that returns without reaching its SBA check leaves the world unmarked.
    const settled = SBA_SETTLED.delete(state) && settledWorld;
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return;

    switch (move.kind) {
        case "pass":
            passInSearch(state, playerId, settled);
            return;

        case "mulligan":
            // Handled only at the root (see `search`); never reached mid-rollout
            // because no phase re-enters MULLIGAN. Treat as a no-op for safety.
            return;

        // ---- Choice-node answers (PRD #1423, issue #1425) --------------------
        // A live `PendingChoice` is an in-tree decision node; its answer is
        // applied through the SAME pure resolvers the executor mutations drive
        // (`pendingChoiceSubmit.ts` / `phases.ts`), so the search can never
        // diverge from the authoritative path. Each resolver already resumes
        // the suspended resolution (`resolveTopOfStack` when the queue empties)
        // and hands priority to whoever owes the next decision, so the playout
        // simply continues past the node.
        case "may-pay": {
            applyMayPayTapPlanInSearch(state, playerId, move.tapPlan);
            applyMayPaySubmit(state, {
                playerId,
                accept: move.accept,
                ...(move.sacrificeIds
                    ? { sacrificeIds: move.sacrificeIds }
                    : {}),
                ...(move.discardIds ? { discardIds: move.discardIds } : {}),
                ...(move.graveyardIds
                    ? { graveyardIds: move.graveyardIds }
                    : {}),
            });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "number-choice": {
            // CR 608.2g (issue #3569) — "if an effect gives a player the
            // option to pay mana, they may activate mana abilities before
            // taking that action". The taps come FIRST, exactly as the live
            // executor sends them before `submitNumberChoice`, or the
            // authoritative resolver below re-derives the ceiling from an
            // empty pool and refuses everything but the decline.
            if (move.tapPlan && move.tapPlan.length > 0) {
                // `keep`: the submit below spends the pool itself, so the
                // plan's floating leg must not be debited twice.
                applyTapPlanInSearch(state, playerId, move.tapPlan, "keep");
                floatPlannedNominationMana(state, playerId, move.amount);
            }
            // CR 107.1b / 107.3f (issue #1701) — a numeric nomination. Applied
            // through the SAME validated resolver the `submitNumberChoice`
            // mutation drives, so the search cannot diverge from the
            // authoritative path: the amount is re-checked against the live
            // range and, for a paying nomination, actually spent from the pool
            // — which is the point, since the whole decision the tree is
            // scoring is what that mana buys.
            applyNumberChoiceSubmit(state, { playerId, amount: move.amount });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "land-entry": {
            // CR 614.12 / ADR 0051 — shock land: no stack item, the resolver
            // resumes the active player's priority window itself.
            applyLandEntrySubmit(state, { playerId, accept: move.accept });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "miracle-reveal": {
            // CR 702.94a — both shapes (stack-coupled resume / stackless
            // flush + priority) run through the SAME resolver the
            // `submitMiracleReveal` mutation drives.
            applyMiracleRevealSubmit(state, { playerId, reveal: move.reveal });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "draw-replacement": {
            // CR 614 / ADR 0061 — Zur's Weirding. Turn-based draw-step choice
            // (again no stack item); mirrors the `submitDrawReplacementPay`
            // mutation, which calls the same resolver + SBA check.
            finalizeDrawReplacementPay(state, move.accept);
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "replacement-order": {
            // CR 616.1 (ADR 0190) — the affected player's pick of which
            // replacement/prevention effect applies first. Through the SAME
            // primitive the `submitReplacementOrder` mutation drives: it
            // commits the pick and resumes the suspended resolution or combat
            // damage step, so the playout continues past the node and search
            // values each option by the position it leads to.
            applyReplacementOrderSubmit(state, {
                playerId,
                optionId: move.optionId,
            });
            checkStateBasedActions(state);
            return;
        }

        case "random-reveal-ack": {
            // CR 705.2 (ADR 0023, issue #1511) — the coin-flip/reveal
            // acknowledge: the outcome was already drawn and persisted when
            // the reveal was raised, so this carries no choice data. Applied
            // through the SAME resolver the `submitRandomRevealAck` mutation
            // drives; it drops the queue head and resumes the suspended
            // resolution (`resolveTopOfStack` when the queue empties), so the
            // playout simply continues past the node instead of halting.
            applyRandomRevealAck(state, {
                playerId,
                stackItemId: move.stackItemId,
                choiceId: move.choiceId,
            });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "madness-decline":
        case "rebound-decline": {
            // CR 702.35a / 702.88a (issue #2983) — decline a reflexive CAST
            // WINDOW. Both kinds carry a candidate generator, so they are real
            // decision nodes; without this arm the choice would stay at the
            // head of the queue and the playout would spin on the same node.
            // The shared decline (issue #4444) resets priority to the ACTIVE
            // player exactly as the decline mutations do.
            declineCastWindowInSearch(state, move);
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "resolution-choice": {
            // Generic (non-yes/no) choice-node answer — `option-pick`
            // (CR 700.2 / 601.2b modal spells, CR 614.12 "as it enters, choose
            // …" body picks, issue #1428) and `search-library` (CR 701.23
            // fetchlands / tutors, issue #1429; an empty `cardInstanceIds` is
            // CR 701.23b's "fail to find"). Applied through the SAME validated
            // resolver the `submitResolutionChoice` mutation drives
            // (`applyPendingChoiceSubmit`), so the search can never diverge from
            // the authoritative path. It already resumes the suspended
            // resolution (`resolveTopOfStack` when the queue empties) and hands
            // priority to whoever owes next; the extra drain/SBA calls below
            // mirror the yes/no-family cases for safety.
            applyPendingChoiceSubmit(state, {
                playerId,
                stackItemId: move.stackItemId,
                step: move.step,
                choiceId: move.choiceId,
                cardInstanceIds: move.cardInstanceIds,
                // CR 701.22 / 701.25 / 701.44a (issue #2996) — an `order-top`
                // answer partitions the looked-at cards, and the un-kept half
                // travels here. Dropping it would submit a kept list that does
                // not cover `candidateIds`, which the resolver rejects
                // ("order-top must place every looked-at card once") — so the
                // search would apply nothing and spin on the same node.
                ...(move.secondZoneIds
                    ? { secondZoneIds: move.secondZoneIds }
                    : {}),
            });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "submit-target": {
            // CR 603.3d / 115.7 / 707.10c (issue #2283) — answer an
            // ENGINE-RAISED target selection. Applied through the SAME
            // authority the `selectTargets` mutation reaches
            // (`applyRaisedTargetFinalization`), so the tree cannot commit a
            // raised selection differently from the server. The origin is
            // re-checked here rather than trusted from the move: a determinized
            // world can have advanced past the selection the move was
            // enumerated against, and silently writing targets onto an
            // ANNOUNCED selection would corrupt a half-built announcement.
            const pt = raisedPendingTargetOwedBy(state, playerId);
            if (!pt) return;
            pt.selected = pt.selected.concat(move.targets);
            applyRaisedTargetFinalization(state, pt);
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "play-land":
            playLandInSearch(state, player, move);
            return;

        case "summon-companion":
            // CR 116.2 / 702.139a — no stack item (CR 116.2a), so — like
            // `play-land` — a special action that resets the pass cycle and
            // keeps priority with the actor.
            summonCompanionInSearch(state, player);
            state.passCount = 0;
            checkStateBasedActions(state);
            return;

        case "plot":
            // CR 116.2k / 702.170b — no stack item: resets the pass cycle and
            // keeps priority with the actor, like every special action.
            plotInSearch(state, player, move.cardInstanceId);
            checkStateBasedActionsAfterSpecialAction(state, playerId);
            SBA_SETTLED.add(state);
            return;

        case "unlock-half":
            // CR 709.5e / 116 — no stack item, like plot.
            unlockHalfInSearch(state, player, move.cardInstanceId, move.side);
            checkStateBasedActionsAfterSpecialAction(state, playerId);
            SBA_SETTLED.add(state);
            return;

        case "foretell":
            // CR 116.2h / 702.143b — no stack item, like plot.
            foretellInSearch(state, player, move.cardInstanceId);
            checkStateBasedActionsAfterSpecialAction(state, playerId);
            SBA_SETTLED.add(state);
            return;

        case "suspend":
            // CR 116.2f / 702.62a — "this action doesn't use the stack".
            suspendInSearch(state, player, move.cardInstanceId);
            checkStateBasedActionsAfterSpecialAction(state, playerId);
            SBA_SETTLED.add(state);
            return;

        case "turn-face-up":
            // CR 116.2b / 702.37e — no stack item (CR 116), so like `play-land`
            // and `summon-companion` this resets the pass cycle and keeps
            // priority with the actor.
            turnFaceUpInSearch(state, player, move.cardInstanceId);
            // CR 116.3 — its face-up triggers go on the stack and the actor,
            // who may be the non-active player, keeps priority.
            checkStateBasedActionsAfterSpecialAction(state, playerId);
            SBA_SETTLED.add(state);
            return;

        case "cast-spell": {
            // The shared commit sequence (issue #4444) — every cost leg, the
            // stack item and the SPELL_CAST announcement. The caster receives
            // priority and auto-passes it, so the opponent gets a real window
            // to respond before the spell resolves. `null` = a stale Move.
            if (
                commitCastInSearch(state, playerId, move, {
                    handPriorityToCaster: true,
                }) === null
            ) {
                return;
            }
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "activate-ability": {
            // CR 602.2a (issue #1920) — the ability goes ON THE STACK, exactly
            // as a cast spell does above, so the search can see its PAYOFF.
            // Before this the case applied the COSTS only: the effect never
            // reached the stack, `policyValue`'s one-resolution lookahead had
            // nothing to resolve, and every activation evaluated at best equal
            // to `pass` (strictly worse once any term could see the spent
            // cost). That is also why the board-side flexibility term of issue
            // #1890 item 3 was blocked — a symmetric credit for HOLDING an
            // option, over an invisible payoff for SPENDING it, is a
            // deterministic decline in the reactive window.
            //
            // The SOURCE is resolved BEFORE the costs are paid, because paying
            // can remove it from its zone (a self-sacrifice cost, a
            // graveyard-source `exileThis`) while the stack item must still be
            // a snapshot of it — the same order, and the same retained
            // reference, that the mutation path uses (`activateAbilityOnState`,
            // `convex/gre/activation.ts`).
            const source = findActivationSource(state, move.cardInstanceId);
            // CR 113.1 (issue #2468) — the ENTRY, not just the template: when
            // the ability reached `source` through a grant (an Aura's
            // `activated-grant` static effect, `grantActivatedAbility` /
            // `grantActivatedAbilityPermanent`), the granting card's
            // definition id has to ride along to the push below, or
            // `resolveTopOfStack` cannot find the template to resolve and the
            // item pops as a silent no-op.
            const activatedEntry = source
                ? effectiveActivatedAbilityEntryOf(source, move.abilityId)
                : undefined;
            const activated = activatedEntry?.ability;
            // CR 602.1 / 118 — the mana through the tap plan,
            // then every non-mana cost leg, through the shared payment
            // (`payActivationInSearch`), applying exactly the cards
            // `executor.ts` will name to the server: the `{T}` cost, a
            // self-sacrifice, a graveyard-source `exileThis`,
            // and the four deferred legs the move carries in `costPicks`
            // (sacrificeFilter / tapOtherFilter / discardFilter /
            // exileFromGraveyard). Before this the ISMCTS tree applied the tap
            // plan only, so those four were free HERE while the greedy
            // sandbox and the live bot paid them — an activation whose payoff
            // the search also cannot see then tied `pass` exactly and won on
            // rollout noise (#2422 Sylvan Safekeeper, #2415 Iron-Shield Elf).
            // `paid` is false when a cost leg could not be met (CR 118 — a
            // short `removeCounter`, too little life, no last-drawn card in
            // hand). The helper changes NOTHING in that case, and the push is
            // declined below: an activation the payer cannot afford must not
            // buy its effect in the tree. `enumerateAbilityMoves` gates all
            // three, so this is the fail-closed backstop for the hand-built
            // moves this exported function also accepts (issue #1920 review
            // round 2 — the round-2 version skipped the unpayable leg silently
            // and kept the payoff, which is how the bot came to rank a Thallid
            // activation the server rejects above `pass`).
            // CR 118.1 / 608.2h — the one cost by-product the pushed item needs
            // back: the snapshot of a card exiled from a graveyard to pay the
            // cost, gone by resolution (Necropolis reads it as X).
            const costOut: {
                additionalSacrificeSnapshot?: StackItem["additionalSacrificeSnapshot"];
                costTappedId?: string;
            } = {};
            const paid = payActivationInSearch(state, playerId, move, costOut);
            // CR 605.3c — a MANA ability never uses the stack: it resolves
            // immediately and is payment plumbing the search already models
            // through the tap plan. Pushing one would park an item nothing ever
            // resolves. `enumerateAbilityMoves` already refuses to emit a
            // `!useStack` ability as a macro-move (`moves.ts`), so this gate is
            // fail-closed defence for the hand-built moves this exported
            // function also accepts (tests, blade setup steps).
            if (paid && source && activated?.useStack) {
                // CR 602.2a — the item is built by the SAME authority the three
                // mutation commit sites use (`activationCommit.ts`), so the
                // fields `resolveTopOfStack` reads cannot drift between the
                // tree and live play. The announcement data all rides on the
                // move, plus `grantedSourceCardId` (CR 113.1) off the entry
                // resolved above when the ability came from a grant — without
                // it `resolveTopOfStack` cannot find the granted template and
                // the item pops as a no-op (issue #2468). The two fields that
                // do NOT ride the move are derived server-side during payment.
                // `notedManaSpent` (CR 106.10 — needs an exact pool delta, and
                // `applyTapPlanInSearch` taps sources without draining the pool
                // coin-exact) is deliberately absent. The additional-cost
                // victim snapshot (CR 118.1 / 608.2h) is reconstructed for the
                // GRAVEYARD-EXILE leg only, through the cost helper's
                // out-collector above — an ability that reads it back
                // (Necropolis' X) would otherwise resolve for zero in the tree
                // and never be played. The SACRIFICE leg's snapshot stays
                // unreconstructed: `applySacrificeSelection`'s victim is chosen
                // inside the helper and its effective POWER (CR 613 layer 7c,
                // Freyalise Supplicant) is not recoverable after removal.
                state.stack.push(
                    buildActivatedAbilityStackItem(source, {
                        castById: playerId,
                        abilityId: move.abilityId,
                        ...(move.targets.length > 0
                            ? { targets: move.targets }
                            : {}),
                        ...announcedModeFields(move),
                        ...(move.chosenX !== undefined
                            ? { chosenX: move.chosenX }
                            : {}),
                        ...(activatedEntry?.grantedSourceCardId
                            ? {
                                  grantedSourceCardId:
                                      activatedEntry.grantedSourceCardId,
                              }
                            : {}),
                        // Issue #2943 — the origin travels with the def id for
                        // the same reason: an ability-COPY grant resolved
                        // against `grantTemplates[]` finds nothing and the
                        // tree scores the move as a no-op.
                        ...(activatedEntry?.grantedAbilityOrigin
                            ? {
                                  grantedAbilityOrigin:
                                      activatedEntry.grantedAbilityOrigin,
                              }
                            : {}),
                        ...(costOut.additionalSacrificeSnapshot
                            ? {
                                  additionalSacrificeSnapshot:
                                      costOut.additionalSacrificeSnapshot,
                              }
                            : {}),
                        ...(costOut.costTappedId
                            ? { costTappedId: costOut.costTappedId }
                            : {}),
                    })
                );
                // CR 602.5 — the per-turn activation tally, recorded at the same
                // moment the mutation path records it. Without it a rollout
                // re-activates an `oncePerTurn` ability without limit (the
                // enumerator's gate reads this map) and over-rates it.
                recordActivation(
                    state,
                    source,
                    move.abilityId,
                    !!activated.cost.tap
                );
                // CR 603.3 — flush the ABILITY_ACTIVATED queued above so a
                // "non-tap ability activated" punisher lands ON TOP of the
                // freshly pushed ability, exactly as the mutation path orders
                // it. Must run BEFORE the auto-pass drain, which could
                // otherwise start resolving the ability first. No-op for a {T}
                // ability, and no-op when nothing is watching.
                processPendingActionTriggers(state);
            }
            state.passCount = 0;
            state.priorityPlayerId = playerId;
            state.singleShotAutoPass = playerId;
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "activate-mana-ability": {
            // CR 605.3a / 605.3b — the doomed-source float (issue #8355) or a
            // decision-cost activation (issue #3990): the mana goes to the
            // pool, nothing uses the stack, and priority stays with the actor
            // (no pass is recorded, as `tapUntap` records none).
            if (!applyStandaloneManaInSearch(state, playerId, move)) return;
            checkStateBasedActions(state);
            return;
        }

        case "activate-granted-ability": {
            // CR 113.1b / 605.3a (issue #2903) — a PLAYER-level granted ability
            // (Channel's "Pay 1 life: Add {C}."), paid — and, for a mana
            // ability, resolved — through the shared payment (issue #4444).
            const paidGrant = payGrantedAbilityInSearch(state, player, move);
            if (!paidGrant) return;
            const { grant, template } = paidGrant;
            if (!template.useStack) {
                // CR 605.3b — a mana ability never uses the stack: its mana is
                // already in the pool, and priority stays with the actor, so
                // the bot can chain activations or cast off the fresh pool.
                state.passCount = 0;
                checkStateBasedActions(state);
                return;
            }
            // Stack path (a future granted non-mana ability; Channel is the only
            // grant today and is a mana ability) — mirror the mutation's
            // synthesized stack item. The enumerator already skips targeted /
            // conditional / tap / sacrifice templates, so this is a plain push.
            const stackItem: StackItem = {
                id: `granted-${grant.id}`,
                card: { id: grant.sourceCardId },
                controllerId: playerId,
                ownerId: playerId,
                zone: "stack",
                types: tryGetDefinition(grant.sourceCardId)?.types ?? [],
                subtypes: tryGetDefinition(grant.sourceCardId)?.subtypes ?? [],
                staticAbilities: [],
                isTapped: false,
                castById: playerId,
                abilityId: move.abilityId,
            };
            state.stack.push(stackItem);
            state.passCount = 0;
            state.priorityPlayerId = getOpponentId(state, playerId);
            state.singleShotAutoPass = playerId;
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "declare-attackers": {
            // CR 508.1g / 701.43d — carry the move's optional exert choices
            // into the sandbox declaration; `emitAttackersDeclaredEvents` below
            // pays them and batches their linked "when you do" triggers with
            // the attack triggers, so the search sees both the payoff and the
            // missed untap the server would produce.
            const declaredExertIds = (move.exertIds ?? []).filter((id) =>
                move.attackerIds.includes(id)
            );
            // CR 508.1b — the announced planeswalker targets, or every
            // attacker would reach the player's life in the sandbox.
            const attackTargets = declaredAttackTargets(state, playerId, move);
            const combat = (state.combat = {
                attackerIds: move.attackerIds.slice(),
                ...(attackTargets ? { attackTargets } : {}),
                ...(declaredExertIds.length > 0
                    ? { exertedIds: declaredExertIds }
                    : {}),
                // CR 508.1g / 702.154 — paid by the same call, which re-checks
                // each choice against the declaration.
                ...(move.enlists?.length ? { enlists: move.enlists } : {}),
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            });
            const idList = combat.attackerIds;
            for (let i = 0; i < idList.length; i++) {
                const id = idList[i];
                const atk = findPermanent(state, id);
                if (!atk) continue;
                markAttacking(state, atk);
                // CR 506.3 — the shared declaration record, so the SEARCH's
                // model of a declaration matches the server's exactly and the
                // bot can see "no creatures attacked this turn" effects
                // (issue #1944).
                recordAttackerDeclared(state, atk);
                if (!atk.staticAbilities.includes("vigilance")) {
                    // CR 708.9 / ADR 0013 — face-down attacker turns up on tap.
                    tapPermanent(state, atk);
                }
            }
            // CR 508.1m (issue #3222) — the attack triggers, the exact mirror
            // of `emitBlockersConfirmedEvents` in the branch below and of what
            // the `confirmAttackers` path does on the server. Without it every
            // ATTACKERS_DECLARED ability — battle cry's pump, exalted's,
            // annihilator's sacrifice, a token-making attack trigger — was
            // invisible to the search: the bot weighed a swing at the printed
            // P/T and never saw what attacking with the creature actually buys.
            // The emission owns its own priority/passCount reset when it places
            // something on the stack; the unconditional reset below is the
            // no-trigger case and agrees with it.
            emitAttackersDeclaredEvents(state);
            // CR 508 — active player gets priority after attackers are declared.
            state.priorityPlayerId = state.activePlayerId;
            state.passCount = 0;
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "declare-blockers": {
            if (state.combat) {
                const byBlocker: Record<string, string[]> = {};
                const entries = move.assignments;
                for (let i = 0; i < entries.length; i++) {
                    const { blockerId, attackerId } = entries[i];
                    (byBlocker[blockerId] ??= []).push(attackerId);
                }
                state.combat.blockerAssignments = byBlocker;
                // CR 509.1a — the ONE blocker-marking chokepoint, which also
                // re-materializes the statics whose condition reads
                // `isBlocking` (Snow Devil). Must run BEFORE `drainAutoPasses`
                // below, exactly as in the `confirmBlockers` mutation: the
                // drain can reach `advancePhase`'s CR 510.4 first-strike-step
                // skip decision with no intervening SBA pass (issue #1826).
                markDeclaredBlockers(state);
                state.combat.pendingBlockerId = undefined;
                state.combat.blockersConfirmed = true;
                recordBlockedAttackers(state);
                emitBlockersConfirmedEvents(state);
            }
            // CR 509.2 — active player gets priority after blockers are declared;
            // combat damage applies when both pass into the damage step.
            state.priorityPlayerId = state.activePlayerId;
            state.passCount = 0;
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "name-card": {
            // CR 201.4a / 614.1c (issue #6676) — a search DECISION only when
            // the effect seeks the name in the chooser's own library or in a
            // hand its script discards from (`nameCardCandidates`); otherwise which name is
            // worth naming is a valuation question (issue #2467), but no dead
            // end either: the walk answers an as-enters window with
            // `forcedChoiceAnswer`'s one legal name, so a Meddling Mage–shaped
            // name choice lands the permanent instead of scoring the leaf with
            // the spell spent and the creature nowhere. Applied through the
            // SAME validated resolver the `submitNameCard` mutation drives.
            applyNameCardSubmit(state, { playerId, cardName: move.cardName });
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;
        }

        case "mulligan-bottom":
            // Issue #4441 — not a search decision, and nothing under
            // `convex/gre` constructs the Move: `decidingPlayer` returns null
            // while `mulligan.bottoming`, so the search never runs on that
            // window, and the Brain answers it in its pre-game mulligan
            // branch. One reaching this switch is a wiring bug upstream, and
            // applying nothing would leave the choice at the queue head and
            // spin the playout on it — refuse it loudly instead.
            throw new Error(
                `applyMoveInSearch: "${move.kind}" is answered by the Brain, never in-tree (issue #4441)`
            );

        case "repeat-loop":
            // CR 733.2a — the proposal, through the SAME core the
            // `proposeShortcut` mutation runs: it re-certifies the steps from
            // this world (a determinized one may refuse them, and then nothing
            // is proposed) and queues ONE `shortcut-response` choice, a node
            // the other seat answers in-tree (CR 733.2b).
            if (!proposeShortcutInSearch(state, playerId, move.steps)) return;
            acceptForcedShortcutResponse(state);
            return;

        case "shortcut-response":
            // CR 733.2b / 733.2c — accept or deviate, through the core the
            // `respondToShortcut` mutation runs: every repetition taken runs
            // the real stack.
            respondToShortcutOnState(state, playerId, move.deviateAt);
            drainAutoPasses(state);
            checkStateBasedActions(state);
            return;

        default:
            return assertNever(move, "Move kind in applyMoveInSearch");
    }
}

// ---------------------------------------------------------------------------
// Rollout (truncated playout)
// ---------------------------------------------------------------------------

/** A scored leaf: the bounded `reward` (drives UCB1) plus the saturation-proof
 *  material `margin` (breaks outcome-equal ties), both from the bot's view. */
type Leaf = { reward: number; margin: number };

/** A point on the game clock: the turn number and the step's index in
 *  `PHASE_ORDER` (CR 500.1). Approximate past an additional combat phase,
 *  which re-enters earlier steps of the same turn and so reads as less time
 *  (clamped at zero by `stepsSince`) — a win there is charged as sooner than
 *  it is, never as later. */
type GameClock = { turn: number; step: number };

function gameClockOf(state: GameState): GameClock {
    return { turn: state.turn, step: PHASE_ORDER.indexOf(state.phase) };
}

/** Steps of game time from `since` to `state` — never negative. */
function stepsSince(since: GameClock, state: GameState): number {
    const now = gameClockOf(state);
    return Math.max(
        0,
        (now.turn - since.turn) * PHASE_ORDER.length + (now.step - since.step)
    );
}

/** Score a stable leaf from the bot's perspective — ONE evaluation yields both
 *  the value the reward band shapes and the material margin (issue #4459),
 *  byte-identical, without `since`, to `reward` + `materialMargin` at half the
 *  player scores.
 *
 *  `since` — the search root's game clock — makes a WON leaf pay for the game
 *  time it took (issue #3376): a sooner win outranks a later one. A won game's
 *  material only orders wins by how decisive they are (`evaluate`), and
 *  reaching the win sooner is the more decisive: every step in between is a
 *  window the opponent acts in with cards the search cannot see. Without it,
 *  a creature that can win NOW by spending itself scored below passing and
 *  winning a few steps later with the creature still on the board — inside
 *  `outcomeEps`, so `hold-trick` even held the lethal shot it exists never to
 *  see.
 *
 *  The win's height ABOVE the band floor shrinks by `winTimingDecay`: per
 *  step of game time, down to a floor that itself shrinks per turn. A factor, never a subtracted cost: a cost large enough to
 *  separate a win now from a win a combat later pinned every win a turn or
 *  more away to the band floor, and wins that all score the floor are wins
 *  the material can no longer order (the saturation ADR 0102 measured) — a
 *  sacrifice that threw a land away tied `pass` on a board both lines win by
 *  decking. Floored, because a win a turn away is still a win: decayed to a
 *  sliver of its height, a storm kill that decks the opponent at their next
 *  draw read barely above a burn spell that did not. Scaled, two wins at the
 *  same step keep their material order
 *  exactly, and a win never leaves the band. It touches the REWARD only: the
 *  tie-break margin stays pure material, like `evaluate`'s race
 *  and combat terms. A LOST leaf pays a gentler mirror: its
 *  depth below the lost band's ceiling shrinks per turn survived
 *  (`lossTimingDecay`), so a later loss outranks a sooner one. Open leaves are untouched; with no `since` the leaf
 *  is the plain evaluation. */
function scoreLeaf(
    state: GameState,
    botId: string,
    weights: EvalWeights,
    since?: GameClock
): Leaf {
    const { value, margin } = evaluateWithMargin(state, botId, weights);
    const reward = rewardFromValue(value, weights);
    if (since && value >= terminalMagnitude(weights)) {
        const floor = 1 - weights.terminalBand;
        return {
            reward: floor + (reward - floor) * winTimingDecay(since, state),
            margin,
        };
    }
    if (since && value <= -terminalMagnitude(weights)) {
        // Issue #10609 — the mirror, gentler: a lost leaf's DEPTH below the
        // lost band's ceiling shrinks per turn boundary survived
        // (`lossTimingDecay`), so a loss on a later turn outranks a loss on
        // this one. Every turn survived is a draw step and a turn the bot
        // acts in with cards the search cannot see. Without it, a line that
        // dies this combat and one that chump-blocks and dies next turn both
        // sat at the loss floor, inside `outcomeEps`, and the material
        // tie-break took the immediate loss for the material it kept.
        const ceiling = weights.terminalBand;
        return {
            reward:
                ceiling - (ceiling - reward) * lossTimingDecay(since, state),
            margin,
        };
    }
    return { reward, margin };
}

/** Per step of game time, the share of a win's height above the band floor
 *  that survives (`scoreLeaf`, issue #3376), never below the turn's floor.
 *  Measured against the two cases that bound it: a win now against a win
 *  five steps later (main phase → combat damage) must land more than
 *  `outcomeEps` apart — 0.85⁵ ≈ 0.44, floored at half — and a win a turn
 *  away must keep enough height to beat a line that never wins (the
 *  Brain Freeze decking entry), which half does and a tenth did not. */
const WIN_STEP_DECAY = 0.85;
/** The floor of the root's own turn: half the height survives any number of
 *  steps inside it. */
const WIN_DECAY_FLOOR = 0.5;
/** Per turn boundary crossed, the share of the floor that survives (issue
 *  #9900). With one global floor, reached in five steps, a win in this
 *  turn's combat and a win on the bot's next turn both scored half the
 *  height: a full-height win separated them by 0.25 × 0.02, far inside
 *  `outcomeEps`, and the material tie-break took the later win, richer by a
 *  draw and a land drop. Per turn, the floor is 0.5 / 0.25 / 0.125.
 *
 *  The binding pair is a win in this turn's combat against a win on the
 *  OPPONENT's turn — the opponent decking at their draw (issue #10084). From
 *  a main-phase root, combat damage is five steps away (0.85⁵ ≈ 0.44), so
 *  the combat win sits on this turn's floor, 0.5, and the pair is floor
 *  against floor. At 0.7 the opponent's turn kept 0.35: even a full-height
 *  win separated the two by 0.25 × 0.15 ≈ 0.038, inside `outcomeEps` for
 *  EVERY win, so a riot creature that could attack for lethal now tied the
 *  counter that let the opponent deck, and the material tie-break took the
 *  bigger body. At 0.5 the gap is 0.25 × 0.25 ≈ 0.063: it clears
 *  `outcomeEps` once the win holds more than 0.8 of the band's height, and
 *  below that the two still tie and material still decides. The bot's next
 *  turn sits 0.094 below this turn's floor. A win on the opponent's turn
 *  (the Brain Freeze decking entry) still keeps a quarter of its height,
 *  above the tenth that lost it. The Sneak Attack entry was measured before
 *  this change, with issue #9846's departure pricing: the activation now
 *  (0.78) against the activation next turn (0.70 at 0.7, 0.71–0.74 at 1.0,
 *  where seed 4 fell to `last-window-deferral`). */
const WIN_TURN_DECAY = 0.5;

/** The share of a won leaf's height that survives the game time from `since`
 *  to `state`: `WIN_STEP_DECAY` per step, never below the floor of the turn
 *  the leaf is in. The larger of the two, so a win one step past a turn
 *  boundary pays one step, not a whole turn, and a later win never scores
 *  above a sooner one. */
function winTimingDecay(since: GameClock, state: GameState): number {
    const turns = Math.max(0, state.turn - since.turn);
    return Math.max(
        WIN_DECAY_FLOOR * WIN_TURN_DECAY ** turns,
        WIN_STEP_DECAY ** stepsSince(since, state)
    );
}

/** Per turn boundary crossed, the share of a lost leaf's depth below the
 *  lost band's ceiling that survives (`scoreLeaf`, issue #10609). Turns, not
 *  steps: two losses in the same turn are the same loss, and the material
 *  orders them. Gentle, unlike the win's decay, because the lost band's
 *  ceiling is the open band's floor: a loss decayed to a sliver of its depth
 *  reads as an open position that is merely bad, and a line that throws four
 *  life away to die two turns sooner (the Dismember-into-an-8/8 entry) then
 *  tied the line that outlasts the opponent. Measured against both bounds
 *  (400 iterations, 12 seeds): the Treetop Village chump (a loss now
 *  against a loss two turns on, with issue #10492's crack-back readings) is
 *  green at 0.85–0.95 and 400/800 iterations; the Dismember entry is 12/12
 *  at 0.9 (and with no decay), 10/12 at 0.85, and the full mirror (the
 *  win's per-step decay) reds it on every seed. */
const LOSS_TURN_DECAY = 0.9;

/** The share of a lost leaf's depth that survives the turns from `since` to
 *  `state`: `LOSS_TURN_DECAY` per turn boundary crossed. */
function lossTimingDecay(since: GameClock, state: GameState): number {
    return LOSS_TURN_DECAY ** Math.max(0, state.turn - since.turn);
}

/** Bound on consecutive forced answers in one `advanceToDecision` call. A
 *  resolution can raise a second mandatory discard, and a cleanup discard can
 *  follow one, never an unbounded chain, so this only stops a malformed loop. */
const MAX_FORCED_ANSWERS = 8;

/** Issue #4917 — `decidingPlayer`, after answering every head choice the
 *  search does not branch on but has a forced answer for
 *  (`forcedChoiceAnswer`: a MANDATORY `discard-hand`, CR 701.9b, or a
 *  as-enters `name-card` window). The tree
 *  walk and the rollout ask THIS, never `decidingPlayer` directly, so neither
 *  scores a leaf mid-resolution. Mutates `state` (caller owns it).
 *
 *  Stopping there scored a discard spell as its cost alone: the spell spent,
 *  the mana tapped, the discard not yet made. Issue #4896 answered it in the
 *  1-ply policy probe; the tree walk and the rollout kept stopping, so a Mind
 *  Rot line was truncated at its own resolution while `pass` played on to the
 *  horizon. The cleanup discard to hand size (CR 514.1) is the same shape and
 *  is answered too: a line that reached an over-full cleanup used to stop and
 *  score the hand before the discard.
 *
 *  The answer is not a decision node (no edge, no statistics): it is one
 *  deterministic function of the world, like a hidden draw, so the decision
 *  after it hangs off the same tree node. An answer the engine refuses hands
 *  back `null` — the old stop — rather than aborting the search. */
export function advanceToDecision(state: GameState): string | null {
    for (let i = 0; i < MAX_FORCED_ANSWERS; i++) {
        const pid = decidingPlayer(state);
        if (pid) return pid;
        if (
            state.gameOver ||
            state.pendingCast ||
            state.pendingActivation ||
            state.pendingCompanionPay
        ) {
            return null;
        }
        const head = state.pendingChoices?.[0];
        if (!head) return null;
        const forced = forcedChoiceAnswer(state, head);
        if (!forced) return null;
        try {
            applyMoveInSearch(state, head.playerId, forced);
        } catch {
            return null;
        }
    }
    return decidingPlayer(state);
}

/** Play `state` forward to a stable leaf with a cheap policy, then score it.
 *  Policy: with probability `ROLLOUT_EPSILON` a uniform-random legal move,
 *  otherwise the reactive-aware `selectRolloutMove` default policy (ADR 0021
 *  slice 2). Mutates `state` (caller owns it).
 *
 *  Horizon (ADR 0015, Amendment I): the rollout stops at the root-clock
 *  boundary (`pastRootHorizon`: the Bot's next precombat main phase after
 *  the search root's turn), NOT after a fixed ply count and NOT a round past
 *  wherever the rollout happened to start. Scoring every candidate at the same
 *  game-clock point — after both players have had a symmetric chance to act —
 *  removes the action bias of a ply horizon, where "act on my own turn" was
 *  scored before the opponent's reply but "pass" was scored after the
 *  opponent developed. `MAX_ROLLOUT_TURNS` / `MAX_ROLLOUT_PLIES` bound stall
 *  loops. */
/** The exploration epsilon to use at `state` (ADR 0021, issue #229). Drops to
 *  `ROLLOUT_EPSILON_REACTIVE` on a reactive combat line — a declared combat in
 *  which EITHER player holds castable interaction — so the narrow ambush /
 *  cautious-block line plays out reliably instead of being diluted by random
 *  moves; the flat `ROLLOUT_EPSILON` otherwise. Pure read of `state`; `memo`
 *  is the rollout ply's (issue #4461), shared with `selectRolloutMove`. */
function rolloutEpsilonFor(
    state: GameState,
    weights: EvalWeights,
    memo: ManaCensusMemo
): number {
    // A reactive combat line: any combat phase (the attack declaration that
    // baits the block, the block, and the response window) while SOME player
    // holds castable interaction. Covering the whole combat — not only a
    // confirmed exchange — keeps the bait attack and the in-response pump from
    // being randomised away, which is what dilutes the narrow ambush /
    // cautious-block line to a minority playout.
    const inCombat =
        state.phase === "DECLARE_ATTACKERS" ||
        state.phase === "DECLARE_BLOCKERS" ||
        state.phase === "COMBAT_DAMAGE" ||
        state.phase === "BEGINNING_OF_COMBAT" ||
        state.phase === "END_OF_COMBAT";
    if (!inCombat) return weights.rolloutEpsilon;
    const anyHeld = state.players.some((p) =>
        hasCastableInstantHint(state, p, memo)
    );
    return anyHeld ? weights.rolloutEpsilonReactive : weights.rolloutEpsilon;
}

const FORCED_PASS: Move = { kind: "pass" };

/** Called once per PROBING rollout ply (the greedy branch below) with the
 *  ply's candidate pool (before ADR 0184's probe cut narrows what
 *  `selectRolloutMove` is handed) and whether it holds an attack or block
 *  declaration (issue #10631, `ai/rolloutWidth.ts`). A measurement seam,
 *  never an input: `null` in production, installed only by the blade's
 *  authoring tools around one synchronous search. */
export type RolloutPlyRecorder = (
    candidates: number,
    declaration: boolean
) => void;
let rolloutPlyRecorder: RolloutPlyRecorder | null = null;

/** Install (or, with `null`, remove) the rollout width recorder; returns the
 *  one it replaced, so a caller restores it. */
export function setRolloutPlyRecorder(
    recorder: RolloutPlyRecorder | null
): RolloutPlyRecorder | null {
    const previous = rolloutPlyRecorder;
    rolloutPlyRecorder = recorder;
    return previous;
}

/** One iteration's place on a forced-guide Line (`ResolvedForcedGuide`, ADR
 *  0186's Ceiling gate): fed every move the tree and then the rollout play,
 *  in order. `cursor` is `null` once the play left the Line. */
type LineTrack = {
    guide: LineGuide;
    probes: boolean;
    cursor: LineCursor | null;
};

/** Called at every Bot decision of a Line where the forced guide gave the
 *  Line's move the whole prior (the tree) or played it (a rollout), with the
 *  Line decision's index and the move. A measurement seam, never an input:
 *  `null` outside the tests that install it around one search. */
export type LineGuideRecorder = (
    where: "tree" | "rollout",
    step: number,
    move: Move
) => void;
let lineGuideRecorder: LineGuideRecorder | null = null;

/** Install (or remove) the forced-guide recorder; returns the one it
 *  replaced. */
export function setLineGuideRecorder(
    recorder: LineGuideRecorder | null
): LineGuideRecorder | null {
    const previous = lineGuideRecorder;
    lineGuideRecorder = recorder;
    return previous;
}

function lineTrackFor(
    guide: ResolvedForcedGuide | null
): LineTrack | undefined {
    return guide
        ? { guide: guide.line, probes: guide.probes, cursor: guide.line.start }
        : undefined;
}

/** The index into `moves` of the move the Line plays for `pid` here, or -1
 *  (no track, the play already left the Line, or the Line names none). */
function lineMoveIndexAt(
    line: LineTrack | undefined,
    state: GameState,
    pid: string,
    moves: readonly Move[]
): number {
    return line?.cursor
        ? line.guide.lineMoveIndex(state, pid, line.cursor, moves)
        : -1;
}

function stepLineTrack(
    line: LineTrack | undefined,
    pid: string,
    botId: string,
    hasLineMove: boolean,
    playedLine: boolean,
    played: Move
): void {
    if (!line?.cursor) return;
    line.cursor = stepLineCursor(
        line.cursor,
        pid === botId,
        hasLineMove,
        playedLine,
        played
    );
}

/** The search's wall-clock cap, as a rollout reads it (issue #10408).
 *
 *  The search loop reads its clock BETWEEN iterations, so before this the
 *  iteration in flight when the cap passed always ran to its end — and a
 *  Gecko iteration in the field took 1,658 ms at p90, longer than the
 *  consult timeout's whole overrun margin
 *  (`docs/research/bot-weak-line-weak-client.md` § 4). The rollout is the
 *  bulk of an iteration (a full round of plies, each enumerating and
 *  probing), so it reads this once per ply and stops at the cap: the
 *  overshoot is bounded by one ply plus the iteration's determinize and
 *  descent. `at` is absolute, on `now`'s scale; `cut` records that a
 *  rollout stopped on it, reported as `SearchStats.rolloutCutByClock`. */
export type RolloutDeadline = {
    now: () => number;
    at: number;
    cut: boolean;
};

/** One iteration's view of the root-clock rollout horizon (ADR 0015,
 *  Amendment I): the root's turn, and the first turn after it on which the
 *  Bot is the active player, recorded the first time a state of that turn is
 *  observed — in the tree or in the rollout, so every state must be shown in
 *  play order. One per iteration, threaded from `iterate` into its rollout. */
export type RootHorizonTracker = {
    readonly rootTurn: number;
    firstBotTurn: number | null;
    /** Set on the continuation of `horizonLeaf` alone: it runs through this
     *  turn and stops as it ends, whatever the root's clock says. */
    readonly throughTurn?: number;
};

/** A fresh tracker for one iteration from the root at `rootTurn`. */
export function rootHorizonTracker(rootTurn: number): RootHorizonTracker {
    return { rootTurn, firstBotTurn: null };
}

const PRECOMBAT_MAIN_STEP = PHASE_ORDER.indexOf("PRECOMBAT_MAIN");

/** Observe `state` and say whether it stands at or past the root-clock
 *  boundary: the precombat main phase (CR 505.1) of the first turn after the
 *  root's on which the Bot is the active player. Both players have had a
 *  complete turn's chance to act, and the Bot's own untap, upkeep and draw
 *  have happened, at the same game-clock point for every candidate. */
export function pastRootHorizon(
    tracker: RootHorizonTracker,
    state: GameState,
    botId: string
): boolean {
    if (tracker.throughTurn !== undefined)
        return state.turn > tracker.throughTurn;
    if (
        tracker.firstBotTurn === null &&
        state.turn > tracker.rootTurn &&
        state.activePlayerId === botId
    ) {
        tracker.firstBotTurn = state.turn;
    }
    const first = tracker.firstBotTurn;
    if (first === null) return false;
    return (
        state.turn > first ||
        PHASE_ORDER.indexOf(state.phase) >= PRECOMBAT_MAIN_STEP
    );
}

export function rollout(
    state: GameState,
    botId: string,
    rng: () => number,
    weights: EvalWeights,
    /** The search root's clock, for `scoreLeaf`'s win timing. */
    since?: GameClock,
    /** The search's wall-clock cap, read once per ply (issue #10408). */
    deadline?: RolloutDeadline,
    /** The iteration's root-clock horizon (ADR 0015). Absent = a rollout
     *  called on its own, whose start IS the root. */
    horizon: RootHorizonTracker = rootHorizonTracker(state.turn),
    /** The iteration's forced-guide Line, where the tree left it. Absent =
     *  production. */
    line?: LineTrack
): Leaf {
    const startTurn = state.turn;
    let lastTurn = state.turn;
    // Issue #4460 — the rollout owns `state` from here: inside the loop it is
    // mutated by `applyMoveInSearch` alone (the forced answers included), so
    // a settled mark made in the loop can be trusted. One inherited from the
    // caller cannot, and is dropped.
    SBA_SETTLED.delete(state);
    const histories = new Map<string, RepetitionHistory>();

    for (let ply = 0; ply < MAX_ROLLOUT_PLIES; ply++) {
        if (state.gameOver) break;
        // Issue #10408 — the cap passed mid-iteration: score wherever the
        // playout got to, so the search overshoots its cap by one ply, never
        // by a whole iteration. Read before any draw, so an uncut rollout's
        // stream is untouched; an untimed search passes no deadline at all.
        if (deadline && deadline.now() >= deadline.at) {
            deadline.cut = true;
            break;
        }

        // Turn-boundary horizon on the root's clock: the iteration's tracker
        // decides (`pastRootHorizon`), so a rollout that starts at or past
        // the boundary scores at once.
        lastTurn = state.turn;
        if (pastRootHorizon(horizon, state, botId)) break;
        // Stall cap: the bot's turn never recurs (e.g. it lost priority forever
        // on a degenerate board) — score wherever we got to.
        if (state.turn - startTurn >= MAX_ROLLOUT_TURNS) break;

        const pid = advanceToDecision(state);
        if (!pid) break;
        // A forced answer can carry the state onto the root-clock boundary.
        if (pastRootHorizon(horizon, state, botId)) break;
        // A forced answer can cross a turn boundary (the cleanup discard, CR
        // 514.1): run the horizon checks above on the new turn first.
        if (state.turn !== lastTurn) continue;
        // Issue #4460 — a forced pass, proved without enumerating. The draw is
        // the one the single-move branch below makes for its pool index: the
        // stream must not notice which of the two paths took the ply.
        if (onlyPassIsLegal(state, pid)) {
            rng();
            // The forced guide only walks its cursor here: a lone pass is
            // played whatever the guide says, so nothing is forced or recorded.
            if (line?.cursor) {
                const at = lineMoveIndexAt(line, state, pid, [FORCED_PASS]);
                stepLineTrack(line, pid, botId, at >= 0, at >= 0, FORCED_PASS);
            }
            applyMoveInSearch(state, pid, FORCED_PASS, true);
            continue;
        }
        // CR 733.2a — the playout never proposes a loop: the probe replays
        // the engine at every ply, and the TREE offers the `repeat-loop`
        // Move at every node it expands (`keyedMovesFor`).
        const enumerated = enumerateMoves(state, pid, { noRepeatLoop: true });
        if (enumerated.length === 0) break;
        // Issue #5445 — neither policy plays a mana-base sacrifice: the root
        // weighs it NOW, and a rollout that takes it later is the `pass`
        // edge paying the cast edge's cost. Never emptying.
        const kept = enumerated.filter(
            (m) =>
                !isManaBaseSacrificeCast(state, pid, botId, m) &&
                !isDoomedEntryMove(state, pid, botId, m) &&
                !isOneSidedPutCast(state, pid, botId, m) &&
                !isPastHorizonTurnControl(
                    state,
                    pid,
                    botId,
                    m,
                    horizon.rootTurn
                )
        );
        const playable = kept.length > 0 ? kept : enumerated;
        // Issue #12997 — the playout's own decision history, by the root's rule
        // (`withoutRepeats`): an optional loop that buys the seat nothing is
        // left after one lap instead of running to the ply cap. A Line the
        // forced guide replays is exempt: it plays what it was given.
        const moves = line?.cursor
            ? playable
            : withoutRepeats(playable, histories.get(pid), state, pid);

        // One census per seat for the whole ply (issue #4461): `state` is only
        // read until the chosen move is applied below.
        const memo = newManaCensusMemo();
        // The forced guide (ADR 0186): at a Bot decision of the Line the
        // rollout plays the Line's move; off it, the probe-free arm draws
        // uniformly and probes nothing. Production carries no `line`.
        const lineIndex = lineMoveIndexAt(line, state, pid, moves);
        let chosen: Move;
        if (lineIndex >= 0 && pid === botId) {
            chosen = moves[lineIndex];
            lineGuideRecorder?.("rollout", line!.cursor!.step, chosen);
        } else if (line && !line.probes) {
            chosen = moves[Math.floor(rng() * moves.length)];
        } else if (
            moves.length === 1 ||
            rng() < rolloutEpsilonFor(state, weights, memo)
        ) {
            // Exploration of lines the greedy probe undervalues, not a model
            // of typical play: never draws a transient sacrifice conversion, whose
            // variants (one per sacrificable permanent and target) would
            // otherwise outnumber every other move at the node.
            const bodyCosts: BodyCostMemo = new Map();
            const gates = armedStepTargetGates(state);
            const drawn = moves.filter(
                (m) =>
                    !isTransientSacrificeConversion(state, pid, m) &&
                    !isSourceConfinedSacrificeConversion(state, pid, m) &&
                    !isRemovalExchangeSacrifice(state, pid, botId, m) &&
                    !isDiscardExchangeSacrifice(state, pid, botId, m) &&
                    !isDrainExchangeSacrifice(state, pid, botId, m) &&
                    !isLifeGainExchangeSacrifice(state, pid, botId, m) &&
                    !isDrawExchangeSacrifice(state, pid, botId, m) &&
                    !isDenialExchangeSacrifice(state, pid, botId, m) &&
                    !isEvokeCast(state, pid, botId, m) &&
                    !(
                        weights.rolloutIdleCastGuard > 0 &&
                        isIdleWindowInstantCast(state, pid, m)
                    ) &&
                    !isSourceBodyDamageConversion(
                        state,
                        pid,
                        botId,
                        m,
                        bodyCosts
                    ) &&
                    !(
                        gates &&
                        flipsStepTargetGate(state, pid, m, gates, weights)
                    )
            );
            const pool = drawn.length > 0 ? drawn : moves;
            chosen = pool[Math.floor(rng() * pool.length)];
        } else {
            // The greedy 1-ply reading takes a lasting self-growing sacrifice
            // as a gain, and its subtree drags the cast edge that led there
            // below `pass`. Same prune as the tree below the root (empty stack
            // only), and only this predicate: the transient and exchange
            // conversions keep their windowed reading in the greedy pick.
            const greedyPool =
                state.stack.length === 0
                    ? moves.filter(
                          (m) =>
                              !isSourceConfinedSacrificeConversion(
                                  state,
                                  pid,
                                  m
                              )
                      )
                    : moves;
            // ADR 0184 (issue #10473) — the greedy pick probes the ply's
            // decline and the best of the rest (`rolloutProbeCandidates`),
            // never every candidate. Only here: the root's own reads of the
            // greedy pick (`greedyRootPick`, the concordance key in
            // `searchWithTrace`) and `controlledSeatPick` probe every one.
            // The width recorder (issue #10631) reads the ply's pool BEFORE
            // that cut: the width is the board's, not the probe's.
            const pool = greedyPool.length > 0 ? greedyPool : moves;
            if (rolloutPlyRecorder) {
                rolloutPlyRecorder(
                    pool.length,
                    pool.some(
                        (m) =>
                            m.kind === "declare-attackers" ||
                            m.kind === "declare-blockers"
                    )
                );
            }
            chosen = selectRolloutMove(
                state,
                pid,
                botId,
                rolloutProbeCandidates(
                    pool,
                    state,
                    undefined,
                    weights.rolloutProbeTargetSign > 0
                        ? { moverId: pid }
                        : undefined
                ),
                rng,
                weights,
                memo
            );
        }
        stepLineTrack(
            line,
            pid,
            botId,
            lineIndex >= 0,
            lineIndex >= 0 && chosen === moves[lineIndex],
            chosen
        );
        // Only where the rule can deny: a ply that offers a loop exit, and a
        // move that is not one.
        if (!isLoopExit(chosen) && moves.some(isLoopExit)) {
            histories.set(
                pid,
                recordRepetition(histories.get(pid), state, pid, chosen)
            );
        }
        applyMoveInSearch(state, pid, chosen, true);
    }
    return horizonLeaf(state, botId, rng, weights, since, deadline, horizon);
}

/** Playouts `horizonLeaf` gives the Bot's turn before it calls the win out of
 *  reach. The turn is the Bot's own, so the question is whether a winning line
 *  EXISTS, while one playout asks whether the default policy stumbles on it: it
 *  found a three-land win off an Ancestral Recall on 29 of 40 seeds. */
const LIBRARY_WIN_TRIES = 4;

/** The leaf of a line that stopped at `state`: `scoreLeaf`, unless the line
 *  stands at the root-clock boundary with a win off its own library to play.
 *
 *  The boundary is the Bot's next precombat main phase, before it acts: a
 *  deliberate cut, symmetric for every candidate. An effect that leaves its
 *  controller a five-card library built to win on the turn after (Doomsday)
 *  sits exactly behind it, so every such line was scored as the library and the
 *  life it had paid, and never as the game it wins. Material cannot stand in for
 *  that: two libraries of five read alike, and one of them wins.
 *
 *  So where the library is close enough to its end for the evaluator to price
 *  it (`deckingHorizon`) and the Bot owns a card that wins off it
 *  (`ownsLibraryWin`), the default policy plays that ONE turn on a clone. A win
 *  it reaches is the leaf, paying the game time it took; anything else leaves
 *  the boundary's own score standing, so no other line gains a turn of
 *  development over its rivals. Draws nothing from `rng` anywhere else.
 *
 *  Not where the board already turns a draw from an empty library into a win
 *  (Jace, Wielder of Mysteries): the decking terms price the approach to that
 *  one, and a second reading ties the line that empties the library with every
 *  line that could still do it next turn. */
function horizonLeaf(
    state: GameState,
    botId: string,
    rng: () => number,
    weights: EvalWeights,
    since: GameClock | undefined,
    deadline: RolloutDeadline | undefined,
    horizon: RootHorizonTracker
): Leaf {
    const leaf = scoreLeaf(state, botId, weights, since);
    if (
        state.gameOver ||
        horizon.throughTurn !== undefined ||
        state.activePlayerId !== botId ||
        !pastRootHorizon(horizon, state, botId)
    )
        return leaf;
    const bot = getPlayer(state, botId);
    if (
        bot.library.length >= weights.deckingHorizon ||
        !ownsLibraryWin(bot) ||
        drawFromEmptyLibraryWins(state, botId)
    )
        return leaf;
    for (let i = 0; i < LIBRARY_WIN_TRIES; i++) {
        const played = cloneGameState(state);
        const after = rollout(played, botId, rng, weights, since, deadline, {
            rootTurn: state.turn,
            firstBotTurn: state.turn,
            throughTurn: state.turn,
        });
        if (played.gameOver && after.reward > leaf.reward) return after;
        if (deadline?.cut) break;
    }
    return leaf;
}

/** `state` after `move`, settled as the rollout policy reads it
 *  (`policyProbeState`: a cast or an activation resolved). A fresh clone;
 *  `state` is untouched. */
function settledPolicyProbe(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): GameState {
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, pid, move);
    return policyProbeState(probe, move, weights, pid);
}

/** Whether `move`, settled (`settledPolicyProbe`), changes which standing
 *  each-step triggers find a legal player target on whose step
 *  (`armedStepTargetGates`, CR 603.3d). `gates` is `state`'s list.
 *
 *  Never drawn at random: crossing a comparative threshold ("target player
 *  who controls more creatures than they do") hands a player a recurring
 *  trigger — an Oath's dig for the best creature in a library — whose
 *  realised worth dwarfs the move that crossed it. Drawn at the exploration
 *  rate, it lands in every line that still holds a crossing move, so a line
 *  that spent its own options (a removal cast on its own creature) reads as
 *  insurance against the rollout's blunder rather than the loss it is. The
 *  greedy policy still plays it when the evaluation, which reads the trigger
 *  (`eachStepDifferentialValue`), says it gains; the root still weighs it. */
function flipsStepTargetGate(
    state: GameState,
    pid: string,
    move: Move,
    gates: readonly string[],
    weights: EvalWeights
): boolean {
    const after = armedStepTargetGates(
        settledPolicyProbe(state, pid, move, weights)
    );
    return (after ?? []).join(",") !== gates.join(",");
}

/** Rollout default-policy guardrail (ADR 0020 §4). Returns true for a move the
 *  greedy default policy should AVOID modelling as typical play, because a
 *  competent player would not normally make it:
 *
 *    * attacking with a creature worth more held back — a mana producer (it taps
 *      out of being a source / blocker for marginal chip damage); and
 *    * casting a holdable instant at sorcery speed — the mover's own main phase,
 *      where the effect could be kept for a reactive window instead.
 *
 *  This biases the DEFAULT POLICY only — never legality. The move stays in the
 *  legal set and the tree can still explore it (the `ROLLOUT_EPSILON` random
 *  branch and UCB1 both reach it), so genuinely correct lines — a lethal dork
 *  attack, a must-cast instant — remain available; they simply have to earn it
 *  through reward rather than being modelled as the default. */
export function isDiscouragedRolloutMove(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind === "declare-attackers") {
        if (move.attackerIds.length === 0) return false;
        const player = state.players.find((p) => p.id === pid);
        if (!player) return false;
        // A mana producer is worth more as a source / blocker than as a chip
        // attacker; discourage swinging with one.
        return move.attackerIds.some((id) => {
            const c = player.battlefield.find((x) => x.id === id);
            // CR 106.1 (issue #1889) — the controller's battlefield resolves a
            // board-conditional output, so a mana creature currently producing
            // ZERO isn't protected as if it were a real source.
            return (
                !!c &&
                isCreature(c) &&
                hasManaAbility(c, undefined, player.battlefield)
            );
        });
    }
    if (move.kind === "cast-spell") {
        const player = state.players.find((p) => p.id === pid);
        const card = player?.hand.find((c) => c.id === move.cardInstanceId);
        const cardId = (card?.card as { id?: string } | undefined)?.id;
        const def = cardId ? tryGetDefinition(cardId) : undefined;
        // Instant timing (CR 601.3a / 702.8): an Instant OR a Flash permanent —
        // both are "still castable in a later, more informed window" by
        // construction (that IS what instant speed means), so a sorcery-speed
        // cast here is discouraged on the same terms either way (issue #2248).
        if (
            !def ||
            !hasInstantSpeed({
                types: def.types,
                staticAbilities: def.staticAbilities ?? [],
            })
        )
            return false;
        // Sorcery-speed window: the mover is the active player at a main phase,
        // where the card could instead be held for a reactive moment.
        const atSorcerySpeed =
            pid === state.activePlayerId &&
            (state.phase === "PRECOMBAT_MAIN" ||
                state.phase === "POSTCOMBAT_MAIN");
        if (atSorcerySpeed) return true;
        // Premature combat trick (ADR 0021 slice 3): the active attacker casting
        // an instant BEFORE the opponent has committed blocks dumps the trick
        // early and forfeits the ambush. The competent line is to hold priority,
        // let blocks be declared, and respond then. Discouraged in the default
        // policy only — the tree still explores a genuine pre-block cast (e.g.
        // pushing lethal), it just isn't modelled as typical play.
        const combat = state.combat;
        const preBlockAsAttacker =
            pid === state.activePlayerId &&
            !!combat &&
            combat.confirmed &&
            !combat.blockersConfirmed &&
            combat.attackerIds.length > 0;
        return preBlockAsAttacker;
    }
    if (move.kind === "activate-ability") {
        // Activated-ability mirror of the two `cast-spell` cases above (issue
        // #1890 item 1). The reasoning is IDENTICAL and so is the scope: this is
        // never a per-card rule — the only inputs are the ability's declared
        // timing (`useStack`, `sorcerySpeedOnly`, a loyalty cost, a phase
        // restriction; `isDeferrableStackAbility`) and, for the third case, the
        // engine's own `animatesSelf` marker.
        const source = findPermanent(state, move.cardInstanceId);
        if (!source) return false;
        const ability = effectiveAbilityOf(source, move.abilityId);
        // A mana ability is payment plumbing, not a play (CR 605.3a), and an
        // ability that CANNOT be used later carries nothing to defer.
        if (!ability || !isDeferrableStackAbility(ability)) return false;

        // (0) A transient payoff bought with a standing permanent, outside a
        // window where the payoff can matter (issue #4261).
        if (isDeferrableTransientSacrifice(state, pid, move)) return true;

        // (a) Pointless self-animation outside a window where the body can
        // still fight (issue #1890 item 4, issue #7705), shared with the root
        // tie-break.
        if (isPointlessSelfActivation(state, pid, move)) return true;

        // (d) A linked-exile retrieval cashed before the same permanent's own
        // exile on the stack fills its pile (issue #9961,
        // `retrievalPrecedesOwnLink`): the activation resolves first, on the
        // pile as it stands.
        if (retrievalPrecedesOwnLink(state, pid, source, ability)) return true;

        // (b) Sorcery-speed window: the mover is in ITS OWN sorcery window — a
        // main phase of its own turn, empty stack, holding priority (CR 307.5,
        // the template CR 602.5d's "activate only as a sorcery" points at).
        // There an instant-speed activation could instead be kept for a reactive
        // moment (the opponent's removal, a declared block); Mother of Runes'
        // protection spent in the precombat main with nothing to protect against
        // is the observed misplay.
        //
        // `isSorceryTimingFor` is the engine's single authority on that window
        // (`phases.ts`, already the gate `moves.ts` applies to `sorcerySpeedOnly`)
        // — re-deriving it here is how the two drift apart.
        //
        // The empty-stack clause inside it is load-bearing, not decoration: a
        // main phase with something ON the stack is already a RESPONSE window,
        // and that is exactly where an activation belongs (cracking a fetchland
        // in response to a trigger — the `blade` charter entry). Without it this
        // branch fired there too and turned the answer into a `pass`.
        if (isSorceryTimingFor(state, pid)) return true;

        // (c) Premature use before blocks (ADR 0021 slice 3, the same case the
        // `cast-spell` branch calls out): an activation that could ambush a
        // block is worse spent before blockers are declared.
        const combat = state.combat;
        return (
            pid === state.activePlayerId &&
            !!combat &&
            combat.confirmed &&
            !combat.blockersConfirmed &&
            combat.attackerIds.length > 0
        );
    }
    return false;
}

/** Whether `move` casts an Instant from hand at a PERMANENT in an IDLE
 *  window: nothing on the stack to answer and no declared attack to answer
 *  into. The mover's own main phase is one such window
 *  (`isDiscouragedRolloutMove` already penalises it); every other step with
 *  an empty stack and no attackers is another, and the guardrail's reasoning
 *  carries over whole: a held instant stays castable at every later window,
 *  so spending it where nothing asks for it is not typical play.
 *
 *  Only a cast aimed at a permanent: what holding such an instant buys is the
 *  choice of TARGET later, against a board that can still change (the threat
 *  the opponent has yet to cast). An instant aimed at a player, or with no
 *  target, does the same thing in any window, so holding it buys nothing a
 *  later cast would not; and since nearly every rollout window is idle,
 *  guarding it would keep it out of the playout altogether and erase its
 *  worth (a draw instant returned to hand would read as one card, never as
 *  the cards it draws).
 *
 *  Read by the rollout only, and only while `rolloutIdleCastGuard` is on:
 *  the greedy pick takes it as the guardrail penalty (once, whichever of the
 *  two predicates holds), the random draw leaves it out of its pool. Without
 *  either, the `pass` edge of a held
 *  instant backs up as the same instant cast at the next idle window (a
 *  Terror kept for the threat the opponent holds is spent on whatever
 *  stands first, issue #10371), so "hold" never reads above "cast now".
 *  The tree's own edges still weigh every cast. The root readings that
 *  call the rollout policy directly (`greedyRootPick`, `controlledSeatPick`,
 *  the greedy-concordance telemetry) read the penalty too, outside the main
 *  phase; inside it the existing guardrail already did, once. */
export function isIdleWindowInstantCast(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "cast-spell") return false;
    if (!move.targets.some((t) => t.type === "permanent")) return false;
    if (state.stack.length > 0) return false;
    const combat = state.combat;
    if (combat && combat.confirmed && combat.attackerIds.length > 0) {
        return false;
    }
    const player = state.players.find((p) => p.id === pid);
    const card = player?.hand.find((c) => c.id === move.cardInstanceId);
    const cardId = (card?.card as { id?: string } | undefined)?.id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    return !!def && def.types.includes("Instant");
}

/** Whether `move` animates its own source (`ActivatedAbility.animatesSelf` — the
 *  manland marker the move enumerator already reads) in a window where the
 *  body it buys has no use (issue #7705).
 *
 *  An `animatesSelf` ability buys a creature BODY for the rest of the turn and
 *  nothing else, so it is worth something only in a window where that body can
 *  still be used in combat this turn AND activating later would lose that use.
 *  The reading is therefore "pointless EXCEPT in those windows" —
 *  `animationHasCombatWindow` names them (the mover's own turn from the
 *  precombat main up to the attack declaration, CR 508.1a, plus an owed extra
 *  combat, CR 500.8; the opponent's declare-attackers step when the animated
 *  body could block a declared attacker, CR 509.1 / 509.1b). Every other
 *  window — after the mover's own combat, the opponent's turn before attackers
 *  are declared, after blockers are, in response to a spell — only spends the
 *  mana and exposes a land to removal and combat damage, the small NEGATIVE the
 *  saturating reward band cannot see, so it tied `pass` and won on noise
 *  ("Mishra's Factory animated after its own combat", "Treetop Village animated
 *  facing a lone flyer / in response to Mind Rot").
 *
 *  Deliberately NOT expressed as a refinement of `ai/dominance.ts`.
 *  That module's contract is an EXACT-EQUALITY proof: a move is dropped only when
 *  applying it changes nothing but the mover's own cost. An animation genuinely
 *  changes the board — a land becomes a 2/2 — so calling it futile is a judgement
 *  about the remainder of the turn, not a proof. Admitting that reasoning there
 *  would regress the very property that module exists to hold, so it lives here, in the
 *  policy guardrail and the outcome-equality tie-break, where "probably not worth
 *  it" is the stated currency. Per-card-agnostic: the only inputs are the engine's
 *  `animatesSelf` marker, the phase, who is active, the combat state and block
 *  eligibility. Pure. */
function isPointlessSelfAnimation(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "activate-ability") return false;
    const mover = findPermanent(state, move.cardInstanceId);
    const moverAbility = mover && effectiveAbilityOf(mover, move.abilityId);
    if (!mover || !moverAbility || moverAbility.animatesSelf !== true) {
        return false;
    }
    // A body that outlives the turn is lasting material: no window of this
    // turn decides its worth, so none of the clauses below applies to it —
    // tapped, summoning-sick or self-paid — at the root or in the rollout.
    if (selfAnimationOutlivesTurn(moverAbility)) return false;
    // Issue #4238 — a body that can do nothing in ANY window it is bought in
    // (tapped, or summoning-sick on the mover's own turn), or whose sole
    // source of the activation's mana is the land it animates.
    if (
        animatedBodyCannotFight(state, pid, mover, moverAbility) ||
        move.tapPlan.some((t) => t.cardInstanceId === mover.id)
    ) {
        return true;
    }
    return !animationHasCombatWindow(state, pid, mover, moverAbility);
}

/** The ONE authority every consumer of the pointless-activation reading asks
 *  (`isDiscouragedRolloutMove`, `selectRootMove`'s hold-trick tie-break and
 *  the `last-window-deferral` fire half), so
 *  the animation clause and the self-pump clause (issue #4238) cannot fork.
 *  A real payoff still wins on mean reward and is never overridden. Pure. */
function isPointlessSelfActivation(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (isPointlessSelfAnimation(state, pid, move)) return true;
    if (move.kind !== "activate-ability") return false;
    const source = findPermanent(state, move.cardInstanceId);
    const ability = source && effectiveAbilityOf(source, move.abilityId);
    return (
        !!source &&
        !!ability &&
        isPointlessSelfPump(state, source, ability, move.targets)
    );
}

/** The card an `activate-ability` move names, in whichever zone the ability
 *  functions from (CR 113.6):
 *
 *    * a BATTLEFIELD permanent, on EITHER battlefield (CR 113.3c — "any player
 *      may activate" is enumerated off the opponent's board),
 *    * a GRAVEYARD card, for an ability that opts into functioning there
 *      (CR 702.129a — Ashen Ghoul, Eternalize), and
 *    * a HAND card, for an `activateFromHand` ability (CR 702.29a — Cycling,
 *      Harvester of Misery; CR 702.49a — Ninjutsu).
 *
 *  The hand branch became LIVE in issue #2390, which gave
 *  `enumerateAbilityMoves` the hand scan it had never had; until then it
 *  existed for symmetry only. It was previously omitted
 *  on the grounds that pushing a hand-source ability would put an item on the
 *  stack while its `discardThis` cost went unpaid — true when it was written,
 *  and no longer: `applyActivationCostsForSearch` pays that leg (issue #1920
 *  review, finding 2). Cost and push now cover the same three zones, which is
 *  the invariant worth holding — a zone one of them knows about and the other
 *  does not is exactly how an ability gets resolved for free. */
function findActivationSource(
    state: GameState,
    instanceId: string
): CardInstanceState | undefined {
    const permanent = findPermanent(state, instanceId);
    if (permanent) return permanent;
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const found = p.graveyard.find((c) => c.id === instanceId);
        if (found) return found;
    }
    const pList2 = state.players;
    for (let i = 0; i < pList2.length; i++) {
        const p = pList2[i];
        const found = p.hand.find((c) => c.id === instanceId);
        if (found) return found;
    }
    return undefined;
}

/** The combat-aware leaf value the rollout policy scores a probed move on, from
 *  `botId`'s view (ADR 0021 slice 2). Two reactive corrections over a plain
 *  `evaluate` of the post-move snapshot, both POLICY-only (the shared leaf
 *  magnitudes / reward band stay untouched):
 *
 *   * A cast spell only goes on the STACK in `applyMoveInSearch` — unresolved, so
 *     a pre-resolution leaf sees the card leave hand but never its effect, and a
 *     1-ply policy would never value a removal / answer. The policy looks one
 *     resolution deep so it can SEE the effect: a kill makes casting pay, while a
 *     no-payoff trick (a temporary buff, excluded from material) still scores
 *     below holding. An ACTIVATED ability is the same object
 *     (it reaches the stack too), so it gets the same one-resolution
 *     lookahead: without it a ping deals no damage and a protection grants
 *     nothing at this depth, every activation is pure cost, and the board-side
 *     flexibility term would price an option the policy can never see spent.
 *     A resolution that SUSPENDS on a mid-resolution choice (CR 608.2 / 101.4)
 *     leaves the item on the stack and the choice queued, and scoring it there
 *     costs accuracy: the probe sees "the creature has
 *     ENTERED" without "and is then sacrificed", because the sacrifice is a
 *     later Op of the same resolution. So a suspended resolution is SETTLED
 *     first (`settleStackForBreakdown` — the mover's own
 *     choices with its best answer, the opponent's with the answer worst for
 *     the mover), and only when the probe can finish it in
 *     ISOLATION: the suspended item must be the sole thing on the stack. With
 *     another announcement underneath, finishing this one either resolves that
 *     announcement too — which prices the move against a board it did not cause
 *     — or commits a choice whose right answer depends on it (Mother of Runes'
 *     colour pick under a Lightning Bolt is both at once, and both readings
 *     rank `pass` above an activation the policy must be neutral on,
 *     `activationTiming.bot.test.ts`). In that case the lookahead
 *     still sees no payoff, exactly as before, and the deeper tree answers the
 *     choice as an in-tree decision node.
 *   * A just-declared block is scored on the pre-damage snapshot, so every block
 *     assignment looks identical. `declaredBlockDelta` folds the actual exchange
 *     in so the policy can tell a sane block from a bad one (the attacker side
 *     already gets this from `evaluate`'s `declaredCombatDelta`, ADR 0020 §3).
 *
 *  Exposed as a named seam (like `selectRolloutMove` / `selectRootMove` /
 *  `isDiscouragedRolloutMove`) so the MARGIN between two candidates is
 *  assertable directly. A test that re-derived it — clone, apply, resolve,
 *  `evaluate` — would be asserting its own copy of the policy rather than the
 *  policy, and would stay green if this function stopped resolving. */
export function policyValue(
    probe: GameState,
    botId: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    moverId?: string,
    answeredItem?: string,
    passResolvedItem?: string
): number {
    return policyValueOfSettled(
        policyProbeState(
            probe,
            move,
            weights,
            moverId,
            false,
            answeredItem,
            passResolvedItem
        ),
        botId,
        weights
    );
}

/** The stack id of the item a `pass` by `pid` from `state` would resolve —
 *  CR 117.4: every other player has already passed in succession, so this
 *  pass completes the round and the top of the stack resolves — or
 *  `undefined` when the pass resolves nothing (the stack is empty, `pid`
 *  does not hold priority, the round is not complete, or a choice or a
 *  target announcement is still owed).
 *
 *  Read on the state BEFORE the move applies, like `answeredStackItemId`:
 *  a cast or an activation resets the round, so nothing on the post-move
 *  state says whether passing would have resolved the item underneath.
 *  `policyProbeState` reads a RESPONSE's leaf at that same horizon (issue
 *  #10992): the `pass` leaf has the item resolved, so the response's leaf
 *  resolves it too. Two-player, as `passInSearch`'s round is. */
export function passResolvedItemId(
    state: GameState,
    pid: string
): string | undefined {
    if (
        state.priorityPlayerId !== pid ||
        state.passCount < 1 ||
        state.stack.length === 0 ||
        (state.pendingChoices?.length ?? 0) > 0 ||
        state.pendingTarget ||
        state.pendingCast ||
        state.pendingActivation
    ) {
        return undefined;
    }
    return state.stack[state.stack.length - 1].id;
}

/** The stack id of the item whose raised target selection `move` answers
 *  from `state` — a trigger announcing its targets (CR 603.3d) or a spell
 *  copy offered new ones (CR 707.10c) — or `undefined` when `move` answers
 *  none: not a `submit-target`, or `pid` owes no such selection there.
 *
 *  Read on the state BEFORE the move applies: once the answer completes the
 *  selection, `pendingTarget` is gone and nothing on the post-move state says
 *  which stack item the answer was for. `policyProbeState` settles the
 *  answered item only when it is this one, so a retarget's spell
 *  (CR 115.7) or a stale submission's no-op on a world past the selection
 *  never resolves somebody else's stack item as the answer's payoff. */
export function answeredStackItemId(
    state: GameState,
    pid: string,
    move: Move
): string | undefined {
    if (move.kind !== "submit-target") return undefined;
    const pt = raisedPendingTargetOwedBy(state, pid);
    if (!pt) return undefined;
    const kind = resolvePendingTargetKind(pt.kind);
    return kind === "trigger" || kind === "copy-retarget"
        ? pt.cardInstanceId
        : undefined;
}

/** The stack depth of the spell copy `answered` names, when the probe may
 *  settle down to it: the copy is `moverId`'s and so is every item above it
 *  (the effect still making copies). -1 otherwise — no such copy, a trigger
 *  (the lone-trigger branch's), or somebody else's item above it, whose
 *  resolution is not what the answer did. */
function answeredCopyDepth(
    probe: GameState,
    answered: string | undefined,
    moverId: string
): number {
    if (answered === undefined) return -1;
    const depth = probe.stack.findIndex((item) => item.id === answered);
    if (depth < 0 || probe.stack[depth].isCopy !== true) return -1;
    for (let i = depth; i < probe.stack.length; i++) {
        if (probe.stack[i].controllerId !== moverId) return -1;
    }
    return depth;
}

/** The stack depth of the object `move` announced — the spell a cast put
 *  there, the ability an activation put there, or the top for anything else.
 *
 *  Not simply the top: CR 601.2i triggers a "when you cast" ability as the
 *  spell becomes cast, and CR 603.3 puts it ABOVE the spell. Storm (CR
 *  702.40a) is the shape that showed it — the top is the storm trigger, so a
 *  probe that read the top as the announcement resolved the copies' trigger,
 *  saw the spell still sitting below it, and scored a mill spell as the mana
 *  it cost. The triggers above the spell are the cast's own consequences, so
 *  the spell's depth is the floor the probe settles to.
 *
 *  An activation has the same shape through its cost (CR 602.2b applies
 *  601.2i to an activated ability): a creature sacrificed to pay it dies, and
 *  its dies or persist trigger goes on the stack ABOVE the ability (CR
 *  603.3). The ability is found by its `abilityId`, topmost match first,
 *  never a triggered ability: the trigger above it is the activation's own
 *  consequence, the ability's depth the floor. */
function announcementDepth(probe: GameState, move: Move): number {
    const top = probe.stack.length - 1;
    if (move.kind === "activate-ability") {
        for (let i = top; i >= 0; i--) {
            const item = probe.stack[i];
            if (item.abilityId === move.abilityId && !item.triggeredAbilityId)
                return i;
        }
        return top;
    }
    if (move.kind !== "cast-spell") return top;
    const spellDepth = probe.stack.findIndex(
        (item) =>
            item.id === move.cardInstanceId &&
            !item.triggeredAbilityId &&
            !item.abilityId
    );
    return spellDepth >= 0 ? spellDepth : top;
}

/** The SETTLED STATE half of `policyValue` (issue #3400) — the 1-ply probe
 *  itself: the one-resolution lookahead for a cast/activation, plus the
 *  mover-owned settle of a suspended resolution. Everything above the
 *  `evaluate` call, and nothing else.
 *
 *  Split out, rather than copied, because the Verdict → Eval Pair bridge
 *  (`ai/verdicts/`, PRD #3397) needs the STATE the policy scores, not the
 *  scalar it returns: a feature vector is a per-term breakdown of that state.
 *  A bridge that rebuilt the probe — clone, apply, resolve — would be reading
 *  its own copy of the policy and would stay green if this one stopped
 *  resolving, which is the exact reason `policyValue` was exposed as a seam in
 *  the first place. Mutates `probe` in place (`resolveTopOfStack`) and may
 *  return a DIFFERENT state than the argument (the settled branch), exactly as
 *  the inlined code did. */
export function policyProbeState(
    probe: GameState,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    moverId?: string,
    // The pre-move window was one where `pass` ends the step
    // (`passEndsStep`): read the move's leaf at that same horizon. The Eval
    // Pair bridge opts in, the rollout policy does not: carrying every probed
    // cast past the step end costs a wide fan-out a step change per
    // candidate (a 400-iteration Vindicate entry measured 21 s → 116 s).
    passHorizon = false,
    // `answeredStackItemId` of the move on the PRE-move state: the trigger
    // or spell copy a `submit-target` answered, the only one its probe may
    // settle.
    answeredItem?: string,
    // `passResolvedItemId` of the mover on the PRE-move state: the item a
    // `pass` there would have resolved, which a response's leaf resolves too
    // (issue #10992).
    passResolvedItem?: string
): GameState {
    // The depth the move's own announcement sits on — everything below it
    // belongs to somebody else. -1 when the move put nothing on the stack.
    let announcedDepth = -1;
    if (
        (move.kind === "cast-spell" || move.kind === "activate-ability") &&
        probe.stack.length > 0
    ) {
        announcedDepth = announcementDepth(probe, move);
        resolveTopOfStack(probe);
        // CR 704.3 (issue #5784) — a completed resolution is followed by the
        // SBA check before anyone gets priority; lethal damage (CR 704.5g)
        // only dies there, so a probe scored without it reads a Bolted
        // creature as alive. A suspended resolution is no priority window.
        if ((probe.pendingChoices?.length ?? 0) === 0 && !probe.pendingTarget)
            checkStateBasedActions(probe);
    }
    // Issue #3293 — a SUSPENDED resolution is not a ply boundary, and scoring
    // one is how the policy learns to want a body that is already dead.
    //
    // A `choice`/`mayPay` Op suspends its stack item mid-resolution (CR 608.2,
    // `resolutionStep`), so a state carrying a pending choice is one Op into an
    // effect whose LATER Ops are the ones that pay for it. Flash is the shape
    // that surfaced it: "put a creature onto the battlefield" has happened, the
    // "sacrifice it unless you pay" has not, so the 1-ply probe scores a free
    // creature — measured 234.5 against 233.95 for passing, on a line whose
    // settled value is −24. The greedy policy takes that bait at the choice
    // node AND, from the `pass` branch, casts the same spell later in the
    // rollout for the same reason, so passing never looks better either.
    //
    // Settling answers the mover's own choices with its best branch
    // (`settleStackForBreakdown`) and the
    // OPPONENT's with the branch worst for the mover: settling only the mover's
    // own choices scored an
    // edict or a discard spell as its cost alone (Mind Rot measured −378.7
    // cast vs −292.6 pass), so the rollout never cast one and every Eval Pair
    // priced it below passing. Bounded by `MAX_CHOICE_DEPTH` and the shared
    // branch-work budget, and it leaves a state with no pending choice exactly
    // as it was: a resolution that already completed has nothing to settle, so
    // every position that is not mid-resolution scores byte-identically.
    let settled = probe;
    // The settle applies to a resolution the probe can finish IN ISOLATION:
    // the suspended item is the only thing on the stack. That is the whole
    // shape this fix is for — the mover's own spell resolving with nothing
    // underneath it — and the restriction is what keeps the probe from pricing
    // a move against an announcement it did not cause. With another item below,
    // finishing this one either resolves the opponent's spell too (measured:
    // the policy then ranks `pass` above a Mother of Runes activation it must
    // be neutral on) or commits a choice whose right answer depends on that
    // spell resolving. Both are worse information than stopping.
    const suspendedItemId = probe.pendingChoices?.[0]?.stackItemId;
    const suspendedDepth =
        probe.stack.length === 1 && suspendedItemId === probe.stack[0].id
            ? 0
            : -1;
    if (moverId && suspendedDepth >= 0) {
        settled = settleStackForBreakdown(
            probe,
            moverId,
            weights,
            0,
            { left: MAX_CHOICE_BRANCH_WORK },
            // THIS resolution and its consequences, never the stack under it:
            // everything below the suspended item is somebody else's
            // announcement, and settling it would price this move against a
            // board the move did not cause.
            suspendedDepth,
            undefined,
            true
        );
    } else if (moverId && announcedDepth === 0) {
        // Issue #4758 — the triggers a resolution puts on the stack are part
        // of what the move did. An ETB Ability is spent on entering and never
        // counted on the battlefield, so a probe that stopped with it still
        // on the stack (or still announcing its target, CR 603.3d) scored a
        // creature cast as its body alone: casting Flametongue Kavu into a
        // real target read below holding it. Same bound as the branch above —
        // only with nothing underneath (the move's own announcement sits at
        // the bottom, its cast triggers above it), the opponent's answers
        // taken adversarially (a discard ETB waits on the opponent's pick,
        // issue #4896), and a settle that cannot finish hands back the probe
        // as it was.
        settled = settleStackForBreakdown(
            probe,
            moverId,
            weights,
            0,
            { left: MAX_CHOICE_BRANCH_WORK },
            0,
            undefined,
            true
        );
    } else if (
        moverId &&
        announcedDepth > 0 &&
        (probe.pendingChoices?.length ?? 0) === 0
    ) {
        // Issue #10992 — a RESPONSE: the move's announcement sits on top of
        // items it did not cause. Two halves, both about reading the leaf the
        // `pass` beside it is read at.
        //
        // First, what the move did is settled exactly as #4758 settles it
        // with nothing underneath — the triggers its resolution puts on the
        // stack, and their CR 603.3d target announcements — bounded at the
        // announcement's own depth, so nothing below it is touched. Stopping
        // at the announcement read a flash creature whose ETB counters a
        // triggered ability as its body alone, the counter never chosen.
        //
        // Second, the item a `pass` would have resolved (CR 117.4,
        // `passResolvedItemId` on the pre-move state) is resolved here too
        // when it is still on top. The `pass` leaf has it resolved — the
        // opponent's creature on the battlefield, its ETB on the stack — and
        // a response leaf that left it unresolved scored the response as if
        // that creature never arrived: a flash creature cast in response to
        // a creature spell read ~170 points above passing, for nothing its
        // own effect did. A response that removed the item (a counterspell)
        // leaves nothing to resolve.
        const report = { complete: false };
        settled = settleStackForBreakdown(
            probe,
            moverId,
            weights,
            0,
            { left: MAX_CHOICE_BRANCH_WORK },
            announcedDepth,
            report,
            true
        );
        if (report.complete && passResolvedItem !== undefined) {
            resolvePassedItem(settled, passResolvedItem);
        }
    } else if (
        // CR 603.3d — a trigger's target announcement completed with the
        // trigger alone on the stack: what the answer did is the trigger's
        // resolution, so the probe reads it settled (issue #7812). A spell's
        // or an activation's announcement is left alone: it fans out over
        // every target of every cast in the rollout's hot loop, and its
        // resolution is the cast branch's job above. The lone item must be
        // the trigger the answer was FOR (`answeredItem`, issue #7813): a
        // lone trigger the move did not target is somebody else's.
        moverId &&
        move.kind === "submit-target" &&
        probe.stack.length === 1 &&
        probe.stack[0].id === answeredItem &&
        probe.stack[0].isCopy !== true &&
        !probe.pendingTarget &&
        (probe.pendingChoices?.length ?? 0) === 0
    ) {
        settled = settleStackForBreakdown(
            probe,
            moverId,
            weights,
            0,
            { left: MAX_CHOICE_BRANCH_WORK },
            0,
            undefined,
            true
        );
    } else if (
        // CR 707.10c — the answer chose a spell COPY's new targets. The copy
        // already sits on the stack, under the effect still making copies
        // (a storm trigger, CR 702.40a) and over the spell it copies, so it is
        // never alone and the lone-trigger branch above never reads it: both
        // targets then scored as the copy unresolved, and the rollout aimed a
        // storm kill's last copy at the Bot itself half the time. What the
        // answer did is the copy's resolution, and that of every item the
        // copying effect still puts above it, so the probe settles down to the
        // copy's depth and never below: the spell it copies, and anything
        // under that, is not this answer's payoff.
        moverId &&
        move.kind === "submit-target" &&
        !probe.pendingTarget &&
        (probe.pendingChoices?.length ?? 0) === 0
    ) {
        const floor = answeredCopyDepth(probe, answeredItem, moverId);
        if (floor >= 0) {
            settled = settleStackForBreakdown(
                probe,
                moverId,
                weights,
                0,
                { left: MAX_CHOICE_BRANCH_WORK },
                floor,
                undefined,
                true
            );
        }
    }
    if (passHorizon && announcedDepth === 0) readAtPassHorizon(settled);
    return settled;
}

/** Whether a `pass` by `pid` from `state` ends the step: the stack is empty,
 *  nothing is pending, and the other seat's pass is already banked (CR
 *  117.4 — all players passed in succession with an empty stack, so the step
 *  ends). The case where the `pass` leaf of a 1-ply probe sits one step
 *  further on than a cast or activation's leaf, which `readAtPassHorizon`
 *  aligns. Pure. */
export function passEndsStep(state: GameState, pid: string): boolean {
    return (
        state.priorityPlayerId === pid &&
        state.stack.length === 0 &&
        state.passCount >= 1 &&
        (state.pendingChoices?.length ?? 0) === 0 &&
        !state.pendingTarget &&
        !state.gameOver
    );
}

/** Resolve `itemId` in place when it is the top of `state`'s stack with
 *  nothing owed — the resolution a `pass` from the pre-move window would have
 *  made (CR 117.4, issue #10992) — followed, when it completes, by the CR
 *  704.3 SBA check that precedes the next priority. Anything else (the item
 *  gone or buried, a choice or announcement still owed) leaves `state`
 *  untouched. */
function resolvePassedItem(state: GameState, itemId: string): void {
    if (
        state.gameOver ||
        state.stack[state.stack.length - 1]?.id !== itemId ||
        (state.pendingChoices?.length ?? 0) > 0 ||
        state.pendingTarget ||
        state.pendingCast ||
        state.pendingActivation
    ) {
        return;
    }
    resolveTopOfStack(state);
    if ((state.pendingChoices?.length ?? 0) === 0 && !state.pendingTarget)
        checkStateBasedActions(state);
}

/** Read a probe at the horizon its `pass` sibling reaches (issue #7745).
 *
 *  From a window where `pass` ends the step (`passEndsStep`), the `pass` leaf
 *  is scored in the NEXT step while a cast or activation's leaf, its own
 *  announcement resolved, is still in this one, with priority back on the
 *  active player (CR 117.3b). Scored there, the two differ by whatever the
 *  step change reads — a declared lethal swing at DECLARE_BLOCKERS is
 *  `winScore` on the `pass` side alone — and that gap is the probe's horizon,
 *  not the position. So the leaf is carried on the same way: both seats pass
 *  with the empty stack, the step ends, exactly as the `pass` leaf's own
 *  `passInSearch` ended it. Nothing is done once the stack is non-empty or a
 *  decision is pending — the move left something unresolved, and passing over
 *  it would resolve it for the leaf. Mutates `state` in place. */
function readAtPassHorizon(state: GameState): void {
    const turn = state.turn;
    const phase = state.phase;
    for (let passes = 0; passes < 2; passes++) {
        if (
            state.gameOver ||
            state.turn !== turn ||
            state.phase !== phase ||
            state.stack.length > 0 ||
            (state.pendingChoices?.length ?? 0) > 0 ||
            state.pendingTarget
        ) {
            return;
        }
        passInSearch(state, state.priorityPlayerId);
    }
}

/** The SCORING half of `policyValue` (issue #3400): the leaf evaluation of an
 *  already-settled probe state, plus the two combat corrections the 1-ply
 *  policy applies on top of it. Takes the state `policyProbeState` produced.
 *
 *  Separate from the probe so the same settled state can be scored under
 *  SEVERAL weight vectors without re-running the resolution — what the Eval
 *  Pair feature vector does to read one unweighted unit count per fittable
 *  weight (`ai/verdicts/features.ts`). */
export function policyValueOfSettled(
    settled: GameState,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    // One census per seat for the evaluation AND the corrections below (issue
    // #4461) — all three read the same settled state.
    const memo = newManaCensusMemo();
    let v = evaluate(settled, botId, weights, memo);
    const combat = settled.combat;
    if (
        combat &&
        combat.confirmed &&
        !combat.blockersConfirmed &&
        combat.attackerIds.length > 0 &&
        hasCastableInstant(settled, settled.activePlayerId, undefined, memo) &&
        heldInstantSwingsExchange(settled)
    ) {
        // Don't PRE-JUDGE the attacker's combat while the attacker holds a
        // castable trick (ADR 0021 slice 3): the held instant may swing the
        // exchange, and the competent line is to wait for blocks and respond.
        // Only a trick that CAN swing it (issue #10331): a held instant that
        // leaves the declared exchange as it is — 2 damage at a 4/4 blocker
        // a 1/1 attacks into, a draw spell — is no reason to stop reading the
        // attacker as walking into the block.
        // `evaluate` folds in the pre-block predicted exchange (`declaredCombatDelta`,
        // ADR 0020 §3), which reads the attacker as walking into the block —
        // making the policy either dump the pump early or decline the bait.
        // Strip it so the policy holds priority and lets the actual combat (with
        // the trick) resolve downstream. Policy-only, so the shared leaf
        // magnitudes / reward band are untouched.
        v -= declaredCombatDelta(settled, botId, weights, undefined, memo);
    }
    // Fold the declared block exchange in for ANY move taken at a confirmed,
    // pre-damage block — `declaredBlockDelta` reads effective P/T, so it covers
    // the block declaration itself AND a combat trick just cast in response (the
    // resolved pump is live this turn). No-op when no block is confirmed.
    //
    // `lethalUnblockedDelta` (issue #1489) reaches this sum EXACTLY ONCE, via
    // `evaluate` above: it is deliberately not inside `declaredBlockDelta`, so
    // this third consumer of the term cannot double it to ±2·WIN_SCORE.
    return v + declaredBlockDelta(settled, botId, weights, memo);
}

/** Probes the default policy below has made since this module loaded: one per
 *  candidate it cloned, applied and evaluated (issue #10321). A measurement,
 *  never an input: nothing reads it to decide, so a search picks the same move
 *  with or without it. `runSearchWithTrace` reads it before and after its
 *  iteration loop and reports the difference on the trace (`rolloutProbes`) —
 *  a search is synchronous, so the difference is that search's own. */
let rolloutProbeCount = 0;

/** The player whose INTEREST a tree node's move serves (issue #9541): the
 *  mover's Acting Player on the world the move is made from (CR 724.5,
 *  ADR 0181), so a seat the bot controls this turn is a bot node. The tree's
 *  one read of the map — `Edge.interest`, the action prior and the
 *  saturation prior all go through it; the sites that ask whose RESOURCES or
 *  information a move is keep reading the seat. The identity on every board
 *  with no active Turn Control. */
function moverInterest(view: GameState, pid: string): string {
    return actingPlayerFor(view, pid);
}

/** The reactive-aware rollout DEFAULT POLICY (ADR 0021 slice 2, issue #222): the
 *  move maximizing the mover's combat-aware immediate reward (1-ply lookahead),
 *  with an RNG tie-break. Each candidate is probed on a clone so `state` is
 *  untouched. Three reactive properties, all soft (policy bias, never legality):
 *
 *    * holds a pure instant at sorcery speed when there is no payoff — the
 *      ADR 0020 §4 guardrail penalty plus the slice-1 flexibility term make
 *      dumping it score below passing;
 *    * casts a held instant in a reactive window when it pays — a removal /
 *      combat answer that improves the leaf wins on reward and is chosen;
 *    * makes the sane block — `policyValue` folds the declared block exchange in,
 *      so a profitable block out-scores a bad one or no block.
 *
 *  Past the reward clip (`materialFull`, ADR 0176) every candidate maps to the
 *  same reward, so the Bot's own pick there was a coin flip: with a winning
 *  board it fed its creatures to a sacrifice outlet for a shield nothing
 *  threatened, until a forced "sacrifice a creature" took the winner itself,
 *  and the cast that built the board read worse than passing. When the Bot
 *  is the mover and the ply's decline (`isRolloutDecline`) is among the tied
 *  moves, a tied move whose unclipped policy value (`policyValue`) is below
 *  the decline's leaves the draw: the clip hid a loss. Ties among moves that
 *  lose nothing stay a coin flip, as does any tie below the clip, where a
 *  reward tie is a value tie. The opponent's ties stay a coin flip too: ADR
 *  0176 measured a greedy far-ahead opponent as the change that moves the
 *  Bot's far-behind lines.
 *
 *  Exposed as a named seam (like `selectRootMove` / `isDiscouragedRolloutMove`)
 *  so it is unit-testable in isolation without running a full search.
 *  Deterministic given the `rng` stream. */
export function selectRolloutMove(
    state: GameState,
    pid: string,
    botId: string,
    moves: Move[],
    rng: () => number,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    memo: ManaCensusMemo = newManaCensusMemo()
): Move {
    // CR 724.5 (ADR 0181) — a mover's interest is the player who DECIDES for
    // it: a seat the bot controls this turn is played for the bot, and the
    // bot's own seat under another player's control is played against it. The
    // identity on every board with no active Turn Control.
    const moverIsBot = actingPlayerFor(state, pid) === botId;
    // Asked once for the ply, not once per candidate (issue #4461).
    const held = heldInstantProbe(state, pid, memo);
    let bestScore = -Infinity;
    let best: Move[] = [];
    // The unclipped policy value of each move in `best`, index for index:
    // read only to thin a tie on reward when the Bot is the mover.
    let bestValues: number[] = [];
    // Once for the ply, like `held`: it reads the pre-move window only.
    const passResolved = passResolvedItemId(state, pid);
    // Every candidate below is cloned, applied and evaluated: one probe each.
    rolloutProbeCount += moves.length;
    for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const probe = cloneGameState(state);
        applyMoveInSearch(probe, pid, move);
        // `policyValue` is from the bot's view; flip for the opponent so each
        // mover greedily maximizes ITS own reward (a competent opponent).
        const value = policyValue(
            probe,
            botId,
            move,
            weights,
            pid,
            answeredStackItemId(state, pid, move),
            passResolved
        );
        const r = rewardFromValue(value, weights);
        let moverReward = moverIsBot ? r : 1 - r;
        if (
            isDiscouragedRolloutMove(state, pid, move) ||
            (weights.rolloutIdleCastGuard > 0 &&
                isIdleWindowInstantCast(state, pid, move))
        ) {
            moverReward -= weights.rolloutGuardrailPenalty;
        }
        // Setup-attack bonus (ADR 0021 slice 3): nudge the default policy to
        // ATTACK when it holds a castable trick, so the rollout actually plays
        // out the ambush instead of declining the bait. Small — it tips an
        // even-looking setup (an attacker that merely trades) without forcing a
        // clearly-losing one (a creature that just dies in the block), the
        // mirror of the pre-block guardrail.
        if (isAmbushSetupAttack(move, held)) {
            moverReward += weights.rolloutGuardrailPenalty;
        }
        if (moverReward > bestScore) {
            bestScore = moverReward;
            best = [move];
            bestValues = [value];
        } else if (moverReward === bestScore) {
            best.push(move);
            bestValues.push(value);
        }
    }
    const pool = moverIsBot ? noWorseThanDecline(best, bestValues) : best;
    // One draw whatever the pool's size: the stream is the same as before.
    return pool[Math.floor(rng() * pool.length)];
}

/** The moves of `moves` whose `values` entry (same index) is not below the
 *  decline's (`isRolloutDecline`), or `moves` itself when it holds no decline
 *  or every move clears it. */
function noWorseThanDecline(moves: Move[], values: readonly number[]): Move[] {
    const at = moves.findIndex(isRolloutDecline);
    if (at < 0) return moves;
    const floor = values[at];
    const kept = moves.filter((_, i) => values[i] >= floor);
    return kept.length === moves.length ? moves : kept;
}

// ---------------------------------------------------------------------------
// One ISMCTS iteration
// ---------------------------------------------------------------------------

/** UCB1 selection score for `edge` (issue #2683: `weights.ucbC` is the SOLE
 *  source of the exploration constant — no `getSearchVariant()` read here;
 *  the caller already resolved the active vector once, at the top of the
 *  search, via `resolveEvalWeights`). */
function ucb1(edge: Edge, weights: EvalWeights): number {
    const exploit = edge.totalReward / edge.visits;
    const explore =
        weights.ucbC * Math.sqrt(Math.log(edge.avail) / edge.visits);
    return exploit + explore;
}

/** `ucb1` with the exploration term read at `visits` instead of the edge's
 *  own count — the edge's mean unchanged. What the edge would score had it
 *  only the visits the search earned (`Edge.pulledVisits`, issue #12077). */
function ucb1AtVisits(
    edge: Edge,
    visits: number,
    weights: EvalWeights
): number {
    const exploit = edge.totalReward / edge.visits;
    const explore = weights.ucbC * Math.sqrt(Math.log(edge.avail) / visits);
    return exploit + explore;
}

/** The visits of `edge` the search earned: all of them, less those the
 *  Playbook's root term bought (`Edge.pulledVisits`). */
function earnedVisits(edge: Edge): number {
    return edge.visits - (edge.pulledVisits ?? 0);
}

/** The visits the Playbook's root term bought at `root`
 *  (`Edge.pulledVisits`), over its children. */
function boughtRootVisits(root: Node): number {
    let bought = 0;
    root.children.forEach((edge) => {
        bought += edge.pulledVisits ?? 0;
    });
    return bought;
}

/** Mean-reward span under which a node's children count as SATURATED: every
 *  leaf below them sits on the same reward clip (`materialFull`), so their
 *  means are equal, not merely close. Only rounding separates them. */
const SATURATION_EPS = 1e-9;

/** The Saturation Prior of in-tree selection (issue #9095): at a node whose
 *  children are all opened and all carry the SAME mean reward, each child's
 *  `saturationPriorC` times its one-ply policy value's place between the
 *  node's lowest (0) and highest (1). `null` when a child is unopened or has
 *  no policy value, when the rewards differ, when the policy values are all
 *  equal, or when the prior is off.
 *
 *  Past the clip the reward is flat, so UCB1's exploit term is the same for
 *  every child and the action priors, built from the clipped reward, are
 *  uniform: the search samples its own continuations at random. A root move
 *  with eight continuations then reads each through an eighth of its visits,
 *  one with two through a half, and the subtree mean margin the root
 *  `material-tiebreak` reads prefers the move with FEWER continuations,
 *  whatever its lines are worth. The prior fills that vacuum with the
 *  unclipped one-ply value the node already caches, so the visits deepen the
 *  line the Bot would play.
 *
 *  Two choices here, each measured (docs/research/reward-saturation-selection.md):
 *
 *  - The POLICY VALUE, not the children's sampled margins: it is read off
 *    the position, so a node with more children draws no luckier maximum.
 *  - A term in the score, not a cut of the candidate set: children in
 *    between share the visits by their place, and a child whose reward
 *    leaves the clip closes the gate. The ranking is strong while the node
 *    stays saturated, though: UCB1's exploration returns to the
 *    lowest-valued child only once `ln(avail)` outgrows
 *    `(saturationPriorC / ucbC)²`, a few thousand visits at the base
 *    values, so within a live budget that child is read once.
 *
 *  `selectionSaturationPrior` decides where it applies. */
export function saturationPriorTerms(
    edges: readonly (Edge | undefined)[],
    policyValues: ReadonlyMap<string, number> | undefined,
    weights: EvalWeights
): Map<Edge, number> | null {
    if (weights.saturationPriorC <= 0) return null;
    if (!policyValues || edges.length < 2) return null;
    let lowReward = Infinity;
    let highReward = -Infinity;
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (!e || e.visits === 0) return null;
        const mean = e.totalReward / e.visits;
        lowReward = Math.min(lowReward, mean);
        highReward = Math.max(highReward, mean);
        if (highReward - lowReward > SATURATION_EPS) return null;
        const value = policyValues.get(e.key);
        if (value === undefined) return null;
        low = Math.min(low, value);
        high = Math.max(high, value);
    }
    // The floor `computeActionPriors` uses: two values a rounding error
    // apart are the same move read twice, not a ranking.
    if (!(high - low > 1e-12)) return null;
    const terms = new Map<Edge, number>();
    for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const value = policyValues.get(e!.key)!;
        terms.set(
            e!,
            (weights.saturationPriorC * (value - low)) / (high - low)
        );
    }
    return terms;
}

/** Where `saturationPriorTerms` applies: the bot's own nodes below the root
 *  at which it MUST decide — an attack or block declaration, no `pass` among
 *  its moves. Three gates, each measured on the `must` tier
 *  (docs/research/reward-saturation-selection.md):
 *
 *  - Not at a priority window. `pass` there carries the same act one window
 *    later, so reading its line through its best continuation makes waiting
 *    worth as much as acting, and the root's material tie-break then cannot
 *    tell them apart. The even spread over a window's moves is what prices
 *    waiting below acting; a declaration cannot be deferred, so nothing
 *    there relies on it.
 *  - Not at the root: its visit counts feed the root rules.
 *  - Not at an opponent's node: narrowing the opponent onto its one-ply
 *    favourite is a model of the opponent, not a reading of the Bot's own
 *    line. Its saturated continuations stay averaged.
 *
 *  SATURATION, not a tie band, for the same reason as the first gate: where
 *  the rewards differ at all the search has a signal, and every wider band
 *  flipped `must` entries.
 *
 *  Called at the PUCT step, the one selection site whose node caches policy
 *  values. Exported as a test seam. */
export function selectionSaturationPrior(
    keyed: readonly KeyedMove[],
    children: ReadonlyMap<string, Edge>,
    policyValues: ReadonlyMap<string, number> | undefined,
    weights: EvalWeights,
    atRoot: boolean,
    botNode: boolean
): Map<Edge, number> | null {
    if (atRoot || !botNode || weights.saturationPriorC <= 0) return null;
    if (keyed.some((k) => k.move.kind === "pass")) return null;
    return saturationPriorTerms(
        keyed.map((k) => children.get(k.key)),
        policyValues,
        weights
    );
}

/** Whether `move` casts an instant-speed answer in a REACTIVE window — a combat
 *  step or the opponent's turn, i.e. anywhere but the mover's OWN main phase
 *  (the exact mirror of the ADR 0020 §4 sorcery-speed definition). These are the
 *  windows where holding a trick to respond pays. */
export function isReactiveInstantCast(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "cast-spell") return false;
    const ownMain =
        pid === state.activePlayerId &&
        (state.phase === "PRECOMBAT_MAIN" || state.phase === "POSTCOMBAT_MAIN");
    if (ownMain) return false;
    const player = state.players.find((p) => p.id === pid);
    const card = player?.hand.find((c) => c.id === move.cardInstanceId);
    const cardId = (card?.card as { id?: string } | undefined)?.id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (!def) return false;
    return hasInstantSpeed({
        types: def.types,
        staticAbilities: def.staticAbilities ?? [],
    });
}

/** Whether `move` is a non-empty ATTACK by a mover that holds a castable instant
 *  — the SETUP half of the `hold → attack → opponent blocks → cast in response`
 *  line. The leaf scores such an attack on the pre-trick exchange (it can read
 *  as a creature walking into death), so without a nudge the tree never explores
 *  the attack and the reactive subtree behind it is unreachable. Gated on
 *  holding a live trick so it never fires on a plain empty-handed attack (e.g.
 *  the suicidal-chump episode stays correct). `held` is the mover's probe of
 *  the position the move is taken from. */
function isAmbushSetupAttack(move: Move, held: HeldInstantProbe): boolean {
    return (
        move.kind === "declare-attackers" &&
        move.attackerIds.length > 0 &&
        held.instant() &&
        held.swingsAttack(move)
    );
}

/** Whether `move` is HOLDING PRIORITY (a pass) at a pre-block combat step while
 *  the active player has attackers declared and a castable instant in hand — the
 *  MIDDLE of the ambush line: wait for the opponent to commit blocks before
 *  spending the trick. The leaf scores waiting as if the un-pumped attacker just
 *  dies to the block, so the search would rather pump pre-emptively (forfeiting
 *  the ambush) than wait; this nudge keeps the wait explored so the block-step
 *  response behind it is reachable.
 *
 *  Second shape (issue #2248): holding priority in the mover's OWN main phase
 *  — no combat pending at all — while holding an affordable FLASH PERMANENT.
 *  The leaf scores the flash body only once it is ON the battlefield, so the
 *  "wait for the opponent's end step, cast it there, keep the option open in
 *  the meantime" line is otherwise never explored: nothing makes the tree
 *  prefer an unopened `pass` over the immediately-scoring `cast-spell`.
 *  Deliberately narrow — `hasCastableFlashPermanent`, not `hasCastableInstant`
 *  — so this does not turn into a general "consider passing on my own turn"
 *  bias: a hand with a plain instant, or no affordable flash card, or no mana
 *  open, does not qualify, and a `play-land` / `declare-attackers` edge is a
 *  DIFFERENT edge with its own UCB score entirely — this only adds `pass` to
 *  the set of branches the search bothers to explore, it never prefers `pass`
 *  over them (`reactivePrior` decays with visits and never enters
 *  `selectRootMove`).
 *
 *  The two shapes are phase-disjoint by construction, not by an ad-hoc
 *  ordering: `state.combat` is torn down at the END_OF_COMBAT step's exit
 *  (`endCombatStep`, `phases.ts`), so by the time `state.phase` reads
 *  `PRECOMBAT_MAIN`/`POSTCOMBAT_MAIN` there is no confirmed combat left to
 *  match the first branch — a position can satisfy at most one of the two
 *  `if`s below, never both and never neither incorrectly. */
function isReactiveHold(
    state: GameState,
    pid: string,
    move: Move,
    held: HeldInstantProbe
): boolean {
    if (move.kind !== "pass") return false;
    if (pid !== state.activePlayerId) return false;
    const combat = state.combat;
    if (combat && combat.confirmed && !combat.blockersConfirmed) {
        // Waiting for blocks only pays when the held instant can answer
        // them (issue #10331): the same swing read the policy's strip of
        // `declaredCombatDelta` asks, so the tree explores the wait exactly
        // where the rollout plays it.
        if (
            combat.attackerIds.length > 0 &&
            held.instant() &&
            held.swingsNow()
        ) {
            return true;
        }
    }
    const ownMain =
        state.phase === "PRECOMBAT_MAIN" || state.phase === "POSTCOMBAT_MAIN";
    if (!ownMain) return false;
    return held.flashPermanent();
}

/** The mover's castable-instant reads of ONE position (issue #4461): each
 *  answered on first ask and kept, off one shared census. A tree node's prior
 *  loop asks them for every edge it scores and a rollout ply for every
 *  candidate, of the same position and the same mover; the answer is the
 *  position's, so it is computed once per node / ply instead of once per edge.
 *  Valid only while `state` is not mutated. */
export type HeldInstantProbe = {
    instant: () => boolean;
    flashPermanent: () => boolean;
    /** `heldInstantSwingsExchange` of THIS position (issue #10331). */
    swingsNow: () => boolean;
    /** `heldInstantSwingsExchange` of the position after `move`, a
     *  `declare-attackers` by `pid`; memoized per declaration. */
    swingsAttack: (move: Move) => boolean;
};

function heldInstantProbe(
    state: GameState,
    pid: string,
    memo: ManaCensusMemo = newManaCensusMemo()
): HeldInstantProbe {
    let instant: boolean | undefined;
    let flashPermanent: boolean | undefined;
    let swingsNow: boolean | undefined;
    const swingsByAttack = new Map<string, boolean>();
    return {
        instant: () =>
            (instant ??= hasCastableInstant(state, pid, undefined, memo)),
        flashPermanent: () =>
            (flashPermanent ??= hasCastableFlashPermanent(state, pid, memo)),
        swingsNow: () => (swingsNow ??= heldInstantSwingsExchange(state)),
        swingsAttack: (move) => {
            const key = moveKey(move);
            let swings = swingsByAttack.get(key);
            if (swings === undefined) {
                const declared = cloneGameState(state);
                applyMoveInSearch(declared, pid, move);
                swings = heldInstantSwingsExchange(declared);
                swingsByAttack.set(key, swings);
            }
            return swings;
        },
    };
}

/** The declared exchange as the ATTACKER would fare against a defender that
 *  blocks what it sees: `declaredCombatDelta` read from the defender's seat
 *  (no held pump folded in, ADR 0021) and turned to the attacker's sign. */
function visibleDeclaredExchange(state: GameState): number {
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!defender) return 0;
    return -declaredCombatDelta(state, defender.id, DEFAULT_EVAL_WEIGHTS);
}

/** The creatures the cast took off the battlefield, priced on the pre-cast
 *  position from the attacker's side: a defender's creature gone is a gain,
 *  an attacker's own a loss. Without it, an attacker killed by its own spell
 *  would read as an improvement — its predicted death in the block leaves
 *  the exchange along with it. */
function creaturesRemovedValue(before: GameState, after: GameState): number {
    const attackerId = before.activePlayerId;
    let value = 0;
    for (let pi = 0; pi < before.players.length; pi++) {
        const player = before.players[pi];
        const remaining = new Set(
            after.players
                .find((p) => p.id === player.id)
                ?.battlefield.map((c) => c.id) ?? []
        );
        for (let ci = 0; ci < player.battlefield.length; ci++) {
            const card = player.battlefield[ci];
            if (!isCreature(card) || remaining.has(card.id)) continue;
            const worth = evaluateCreature(before, card);
            value += player.id === attackerId ? -worth : worth;
        }
    }
    return value;
}

/** Upper bound on the stack items a swing probe resolves for one cast — the
 *  spell plus the "when you cast" triggers above it (CR 601.2i). */
const SWING_PROBE_MAX_RESOLUTIONS = 8;

/** Whether the active player holds a castable instant that could CHANGE the
 *  declared exchange (issue #10331): some instant-speed card in hand, cast in
 *  `state` on one of its legal targets and resolved (CR 608.2, then the
 *  CR 704.3 SBA check), leaves the attacker's visible declared-exchange
 *  reading, plus the creatures the cast itself removed, STRICTLY better than
 *  not casting it. A pump that lets the attacker
 *  survive or kill its blocker qualifies, and so does removal that takes the
 *  only blocker out. Damage that leaves the blocker alive through combat
 *  damage does not, nor does a card with no combat effect.
 *
 *  Read only where a combat is declared and confirmed with no blocks yet, the
 *  window `policyValueOfSettled` and the ambush nudges gate on; `false`
 *  outside it. Scored under the DEFAULT weights so the answer is a property
 *  of the position, never of the vector one Eval Pair reads it under. A cast
 *  whose resolution stops on a choice cannot be read here and counts as a
 *  swing — the bare castable-instant gate this predicate narrows. Pure:
 *  every probe runs on a clone. */
export function heldInstantSwingsExchange(state: GameState): boolean {
    const combat = state.combat;
    if (
        !combat ||
        !combat.confirmed ||
        combat.blockersConfirmed ||
        combat.attackerIds.length === 0
    ) {
        return false;
    }
    const attackerId = state.activePlayerId;
    const attacker = state.players.find((p) => p.id === attackerId);
    if (!attacker) return false;
    const baseline = visibleDeclaredExchange(state);
    for (let hi = 0; hi < attacker.hand.length; hi++) {
        const card = attacker.hand[hi];
        if (!hasInstantSpeed(card)) continue;
        const casts = enumerateCastMoves(state, attacker, card);
        for (let mi = 0; mi < casts.length; mi++) {
            const move = casts[mi];
            const probe = cloneGameState(state);
            const depth = probe.stack.length;
            try {
                applyMoveInSearch(probe, attackerId, move);
                for (
                    let i = 0;
                    i < SWING_PROBE_MAX_RESOLUTIONS &&
                    probe.stack.length > depth &&
                    (probe.pendingChoices?.length ?? 0) === 0 &&
                    !probe.pendingTarget;
                    i++
                ) {
                    resolveTopOfStack(probe);
                }
            } catch {
                continue;
            }
            if ((probe.pendingChoices?.length ?? 0) > 0 || probe.pendingTarget)
                return true;
            checkStateBasedActions(probe);
            if (
                visibleDeclaredExchange(probe) +
                    creaturesRemovedValue(state, probe) >
                baseline
            )
                return true;
        }
    }
    return false;
}

/** Soft progressive-bias prior added to an edge's UCB1 score (ADR 0021 slice 3,
 *  issue #223). It biases the search to EXPLORE the reactive line — the attack
 *  that BAITS a block, holding priority to WAIT for that block, and the
 *  instant-speed RESPONSE in its window — so the otherwise-too-sparse
 *  `hold → attack → block → respond` subtree accrues the visits its real value
 *  needs to surface. The
 *  bonus DECAYS as `REACTIVE_PRIOR_C / (1 + visits)`, so it can never dominate an
 *  edge's accumulated reward: a genuine no-payoff line is washed out once
 *  visited. Pure bias — NEVER a hard expansion rule, never a legality change.
 *  Zero for every other move.
 *
 *  `held` is the node's probe (issue #4461): the selection loop opens one
 *  before scoring its edges, so the castable-instant reads are paid once per
 *  node visit rather than once per edge. */
export function reactivePrior(
    state: GameState,
    pid: string,
    move: Move,
    visits: number,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    held: HeldInstantProbe = heldInstantProbe(state, pid)
): number {
    if (
        !isReactiveInstantCast(state, pid, move) &&
        !isAmbushSetupAttack(move, held) &&
        !isReactiveHold(state, pid, move, held)
    ) {
        return 0;
    }
    return weights.reactivePriorC / (1 + visits);
}

/** Weight of a choice-node prior in UCB1 selection (PRD #1423, issue #1425;
 *  `weights.choicePriorC`, was `CHOICE_PRIOR_C`). Like `reactivePriorC` this
 *  is a DECAYING bias (`/(1 + visits)`), so an ordering hint can never outvote
 *  an edge's accumulated reward — a prior that ranked a candidate wrongly is
 *  washed out after a handful of visits. */
function choicePriorBonus(
    prior: number,
    visits: number,
    weights: EvalWeights
): number {
    return prior <= 0 ? 0 : (weights.choicePriorC * prior) / (1 + visits);
}

/** A move paired with the tree key it is stored under and its ordering prior.
 *
 *  The KEY is why this type exists. At a choice node the key is the candidate's
 *  STABLE IDENTITY (card names / choice semantics, never a per-world instance
 *  id, PRD #1423) — so the same semantic answer accumulates statistics across
 *  determinizations instead of splitting into a fresh edge per world. At an
 *  ordinary priority node it is `priorityMoveKey` — the historical structural
 *  `moveKey`, EXCEPT for a non-observer mover's hand-sourced card id, stabilized
 *  the same way (issue #1520) — with a zero prior. */
export type KeyedMove = { move: Move; key: string; prior: number };

/** Structural key for an ordinary priority move, stabilized against
 *  hidden-hand reshuffling for a NON-OBSERVER mover (issue #1520). Plain
 *  `moveKey` embeds every field verbatim, including `cardInstanceId` — stable
 *  for the SEARCHING bot's own moves (`determinize` never touches its own
 *  hand) but not for the OPPONENT: `determinizeOpponent` freely reshuffles
 *  which physical card object lands in the opponent's hand each iteration, so
 *  two functionally-identical duplicates (two copies of the same card) can
 *  supply a DIFFERENT id for the "same" semantic move across worlds —
 *  splitting one decision's statistics across determinizations exactly the
 *  way PRD #1423 already fixed for choice nodes. Swaps a hand-sourced
 *  `cardInstanceId` for the card's DEFINITION id — the invariant that
 *  actually identifies the semantic move; every other field (battlefield
 *  ids, mana taps, targets) is public and already world-stable, so it is
 *  left untouched. A no-op for the bot's own moves, and for any
 *  `cardInstanceId` that isn't sourced from `pid`'s hand (a battlefield
 *  permanent activating its own ability). Currently inert in live play (the
 *  production adapter fills the opponent's hidden zones with opaque
 *  placeholders that carry no real card identity to collapse — see
 *  `determinize.ts`'s production note) but load-bearing in CI/self-play,
 *  which searches over full-information states with real duplicate cards. */
function priorityMoveKey(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): string {
    if (pid === botId) return moveKey(move);
    if (
        move.kind !== "play-land" &&
        move.kind !== "cast-spell" &&
        move.kind !== "activate-ability"
    ) {
        return moveKey(move);
    }
    const player = state.players.find((p) => p.id === pid);
    const handCard = player?.hand.find((c) => c.id === move.cardInstanceId);
    const defId = handCard && (handCard.card as { id?: string }).id;
    if (!defId) return moveKey(move);
    return moveKey({ ...move, cardInstanceId: defId });
}

/** The keyed decision set for `pid` in `state`: the choice node's candidates
 *  when a choice is live, else the ordinary enumerated moves — deduplicated
 *  by key (issue #1520): stabilizing a hand-sourced id onto the shared card
 *  DEFINITION id can make two distinct duplicate-card moves collapse to the
 *  same key within one enumeration; keep the first (deterministic within
 *  this call) as the representative, since a duplicate's own id is
 *  interchangeable by construction. Exported as a test seam (mirrors
 *  `reactivePrior`/`isReactiveInstantCast` above) so the determinization
 *  statistics test can assert on tree keys without driving a full search. */
export function keyedMovesFor(
    state: GameState,
    pid: string,
    botId: string
): KeyedMove[] {
    const headChoice = state.pendingChoices?.[0];
    if (headChoice && headChoice.playerId === pid) {
        return choiceCandidates(state, headChoice) as ChoiceCandidate[];
    }
    const seen = new Set<string>();
    const keyed: KeyedMove[] = [];
    // NOT pruned (issue #1905 review finding 3). This runs at EVERY tree node
    // of every iteration; probing here cost 42.6% of a 300-iteration search's
    // wall clock — an iteration-budgeted search, so a straight ~1.75× think-time
    // regression. Dominance pruning happens ONCE, at the root
    // (`searchWithTrace`), and the root verdict is carried into the tree's root
    // layer as a deny-set — see `iterate`'s `deniedRootKeys`.
    // NOT collapsed either (issue #3593), and for a different reason than the
    // prune's: cost is not the objection, the MEASUREMENT is. Collapsing
    // interchangeable candidates at every node — including the opponent's —
    // flipped two `must` blade entries to `pass` on all five seeds
    // ("informed colour denial", both halves of the pair), a real preference
    // regression bought for a second-order branching win. The root's collapse
    // reaches the tree through `deniedRootKeys` below, exactly as the
    // dominance verdict does, so the root LAYER — the "three Treetops are
    // three subtrees" cost the issue names — is collapsed; deeper layers keep
    // every copy. The dedup below is not a substitute: it keys on
    // `priorityMoveKey`, which folds a non-observer's HAND card to its
    // definition id (hidden information) and leaves the bot's own duplicates
    // fully distinct.
    const moveList = enumerateMoves(state, pid);
    for (let i = 0; i < moveList.length; i++) {
        const move = moveList[i];
        const key = priorityMoveKey(state, pid, botId, move);
        if (seen.has(key)) continue;
        seen.add(key);
        keyed.push({ move, key, prior: 0 });
    }
    return keyed;
}

/** The tree key `move` is stored under at `pid`'s decision in a search for
 *  `botId` (issue #10470) — the key `iterate` itself gives it: the choice
 *  candidate's stable identity at a live choice, else `priorityMoveKey`
 *  (a non-observer's hand card folded to its definition id). `null` when
 *  `move` is none of `pid`'s moves in `state`. Read on the deciding seat's
 *  OWN view, so the fold sees the card the seat actually held: that is how a
 *  consult names the moves played since the last one, and walks the kept
 *  tree with the search's own keying. */
export function treeKeyOf(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): string | null {
    const want = moveKey(move);
    const headChoice = state.pendingChoices?.[0];
    if (headChoice && headChoice.playerId === pid) {
        const hit = keyedMovesFor(state, pid, botId).find(
            (k) => moveKey(k.move) === want
        );
        return hit ? hit.key : null;
    }
    const legal = enumerateMoves(state, pid).some((m) => moveKey(m) === want);
    return legal ? priorityMoveKey(state, pid, botId, move) : null;
}

/** The kept subtree `node`, made the ROOT of a search at `state` for `botId`
 *  (issue #10470, `docs/research/brain-pondering-tree-reuse.md` § 3), or
 *  `null` when it cannot be the root of this decision.
 *
 *  The node was grown BELOW a root, so two things about it are wrong for a
 *  root, and both are corrected here, in place (the caller gave the tree up):
 *
 *  - the ROOT-ONLY rules never ran on it — dominance pruning, the collapse of
 *    interchangeable copies and the repetition deny-set (`deniedRootKeys`,
 *    decided on the real root state). Denied edges are REMOVED with their
 *    statistics, not skipped: `selectRootMove` reads the root's child edges;
 *  - the BELOW-ROOT pruning did. `iterate`'s depth > 0 filters (deferrable
 *    sacrifices, the conversion shapes, misdirected variants) run per visit
 *    and reach no edge at depth 0, so a move they dropped is simply an
 *    unopened edge here, and the search opens it. The two node caches decided
 *    below the root are cleared: `dominatedTargetKeys`, decided with the beam
 *    a root does not apply, and `opposingGateArmKeys`. `dominatedBlockKeys`
 *    (public board, same rule at every depth) and `policyValues` (shared
 *    across worlds already) stand.
 *
 *  A node any world handed to the other seat (option-set views), an edge some
 *  other seat chose, or an edge that is no move of `botId` at `state` says
 *  the node is not this position: `null`, and the search starts fresh. */
export function adoptKeptRoot(
    node: Node,
    state: GameState,
    botId: string,
    deniedRootKeys: ReadonlySet<string>
): Node | null {
    if (node.optionViews || node.childNodes) return null;
    const legal = new Set(keyedMovesFor(state, botId, botId).map((k) => k.key));
    let foreign = false;
    node.children.forEach((edge, key) => {
        if (edge.mover !== botId || !legal.has(key)) foreign = true;
    });
    if (foreign) return null;
    deniedRootKeys.forEach((key) => node.children.delete(key));
    delete node.dominatedTargetKeys;
    delete node.opposingGateArmKeys;
    return node;
}

/** The visits a root holds: the sum over its child edges, the counts
 *  `selectRootMove` reads. */
export function rootVisits(root: Node): number {
    let visits = 0;
    root.children.forEach((edge) => {
        visits += edge.visits;
    });
    return visits;
}

/** `keyed` without the multi-blocks `pruneDominatedBlocks` judges dominated
 *  (issue #5951): the defender's node stops exploring blocks that only feed
 *  the attacker a creature, whose mean backup otherwise credited the attack
 *  with the defender's mistakes. Memoized on `node` (see
 *  `Node.dominatedBlockKeys`); never emptying. Tree only — the rollout keeps
 *  every block (`ai/blockDominance.ts` header). */
function withoutDominatedBlocks(
    node: Node,
    world: GameState,
    keyed: KeyedMove[]
): KeyedMove[] {
    if (!keyed.some((k) => k.move.kind === "declare-blockers")) return keyed;
    if (!node.dominatedBlockKeys) {
        const kept = new Set(
            pruneDominatedBlocks(
                world,
                keyed.map((k) => k.move)
            )
        );
        node.dominatedBlockKeys = new Set(
            keyed.filter((k) => !kept.has(k.move)).map((k) => k.key)
        );
    }
    const denied = node.dominatedBlockKeys;
    if (denied.size === 0) return keyed;
    const kept = keyed.filter((k) => !denied.has(k.key));
    return kept.length > 0 ? kept : keyed;
}

/** `keyed` without the trigger-target answers `pruneDominatedTriggerTargets`
 *  judges dominated (issue #6334): the mover's node stops exploring answers
 *  that only hurt the mover, whose mean backup otherwise debited the line
 *  that led there with the mover's own mistakes. Memoized on `node`; never
 *  emptying. Tree only, like `withoutDominatedBlocks` (see
 *  `ai/targetDominance.ts`). */
function withoutDominatedTriggerTargets(
    node: Node,
    world: GameState,
    pid: string,
    keyed: KeyedMove[],
    weights: EvalWeights,
    belowRoot: boolean
): KeyedMove[] {
    if (world.pendingTarget?.kind !== "trigger") return keyed;
    // Decided on the node's first world: a resolution that read a sampled
    // hidden zone (a library card's mana value) could judge differently in
    // another, and the first world's verdict stands for the node.
    if (!node.dominatedTargetKeys) {
        const undominated = pruneDominatedTriggerTargets(
            world,
            pid,
            keyed.map((k) => k.move),
            (probe, move) => applyMoveInSearch(probe, pid, move)
        );
        const kept = new Set(
            belowRoot
                ? beamTriggerTargetsByValue(world, pid, undominated, (move) =>
                      settledAnswerReward(world, pid, move, weights)
                  )
                : undominated
        );
        node.dominatedTargetKeys = new Set(
            keyed.filter((k) => !kept.has(k.move)).map((k) => k.key)
        );
    }
    const denied = node.dominatedTargetKeys;
    if (denied.size === 0) return keyed;
    const kept = keyed.filter((k) => !denied.has(k.key));
    return kept.length > 0 ? kept : keyed;
}

/** Below the root, the mover's moves that ARM a standing each-step trigger
 *  on an opponent's step (`armedStepTargetGates`, CR 603.3d: a pair absent
 *  before the move, present after it settles) and that the 1-ply policy
 *  reads as worse for the mover than `pass` — an animation or a removal that
 *  out-creatures the opponent under its Oath for a marginal body. The
 *  mover's node stops exploring them: like a dominated trigger answer
 *  (`withoutDominatedTriggerTargets`), its mean backup otherwise debits the
 *  line that led there with the mover's own blunder, so a line that has
 *  spent the move that could blunder (its removal, on its own creature)
 *  out-scores the line that kept it. A crossing the policy reads as a gain
 *  (lethal, a trigger the mover's side wins) stays explored, and the root
 *  weighs every move. Memoized on `node`, decided on its first world; never
 *  emptying. */
function withoutOpposingGateArms(
    node: Node,
    world: GameState,
    pid: string,
    keyed: KeyedMove[],
    weights: EvalWeights
): KeyedMove[] {
    if (!node.opposingGateArmKeys) {
        node.opposingGateArmKeys = opposingGateArmKeys(
            world,
            pid,
            keyed,
            weights
        );
    }
    const denied = node.opposingGateArmKeys;
    if (denied.size === 0) return keyed;
    const kept = keyed.filter((k) => !denied.has(k.key));
    return kept.length > 0 ? kept : keyed;
}

function opposingGateArmKeys(
    world: GameState,
    pid: string,
    keyed: KeyedMove[],
    weights: EvalWeights
): ReadonlySet<string> {
    const gates = armedStepTargetGates(world);
    const pass = keyed.find((k) => k.move.kind === "pass");
    if (!gates || !pass) return NO_KEYS;
    const before = new Set(gates);
    const opposing = (entry: string) => !entry.endsWith(`:${pid}`);
    const reward = (settled: GameState) =>
        rewardFromValue(policyValueOfSettled(settled, pid, weights), weights);
    let passReward: number | undefined;
    const denied = new Set<string>();
    for (let i = 0; i < keyed.length; i++) {
        const k = keyed[i];
        if (k.move.kind === "pass") continue;
        let settled: GameState;
        try {
            settled = settledPolicyProbe(world, pid, k.move, weights);
        } catch {
            continue;
        }
        const arms = (armedStepTargetGates(settled) ?? []).some(
            (entry) => !before.has(entry) && opposing(entry)
        );
        if (!arms) continue;
        passReward ??= reward(
            settledPolicyProbe(world, pid, pass.move, weights)
        );
        if (reward(settled) < passReward) denied.add(k.key);
    }
    return denied;
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** The mover's reward for one trigger-target answer as the 1-ply policy reads
 *  it (`policyProbeState`: the trigger resolved to the end once its targets
 *  are announced), or `undefined` when the probe left anything owed — a
 *  further announcement, a choice, a trigger it put on the stack — and so
 *  scored a position the answer has not finished making. */
export function settledAnswerReward(
    world: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): number | undefined {
    const probe = cloneGameState(world);
    try {
        applyMoveInSearch(probe, pid, move);
    } catch {
        return undefined;
    }
    const settled = policyProbeState(
        probe,
        move,
        weights,
        pid,
        false,
        answeredStackItemId(world, pid, move)
    );
    if (
        settled.stack.length > 0 ||
        settled.pendingTarget ||
        (settled.pendingChoices?.length ?? 0) > 0
    ) {
        return undefined;
    }
    return rewardFromValue(
        policyValueOfSettled(settled, pid, weights),
        weights
    );
}

/** The steps where a transient payoff can matter: once blocks are declared, a
 *  pump or shrink decides the exchange. BEFORE blocks it is premature (ADR
 *  0021 slice 3, case (c) of `isDiscouragedRolloutMove`), and outside combat it
 *  changes nothing that survives the turn. A non-empty stack is a response
 *  window and is excluded separately. */
const TRANSIENT_PAYOFF_PHASES: ReadonlySet<string> = new Set([
    "DECLARE_BLOCKERS",
    "FIRST_STRIKE_DAMAGE",
    "COMBAT_DAMAGE",
]);

/** Whether `move` gives up a standing permanent (`spendsStandingPermanent`,
 *  CR 701.21a) for a payoff that expires this turn (`isThisTurnPayoffAbility`:
 *  a pump, or a regeneration shield, CR 701.19a), in ANY window. The rollout's random draw excludes it: an outlet's variants
 *  (one per sacrificable permanent and target) would otherwise outnumber every
 *  other move at the node, and a payoff that is gone by the next turn never
 *  repays a permanent. A lasting payoff (a shot from a counter, a life gain)
 *  stays drawable. */
function isTransientSacrificeConversion(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        isThisTurnPayoffAbility
    );
}

/** Whether `move` gives up a standing permanent for a payoff that expires this
 *  turn, in a window where the payoff cannot matter — an activation the tree
 *  has no reason to open.
 *
 *  Each clause is one the deferral rules already rest on. The ability can be
 *  activated at instant speed (`isDeferrableStackAbility`), so a later window
 *  — a declared block, the opponent's removal in response — is still
 *  available and reachable in the tree. Its whole effect is transient
 *  (`isThisTurnPayoffAbility` — a regeneration shield too, which can only
 *  matter once a destruction is on the stack or in combat), so waiting
 *  forfeits nothing the payoff would have bought. And its cost is a permanent (`spendsStandingPermanent`), which
 *  keeps blocking and tapping for mana until the moment it is given up. Opened
 *  anyway, every such edge collects visits from a subtree strictly worse than
 *  passing, and the average over a node's children drags down every line that
 *  reaches it: a sacrifice outlet's cast edge read worse than `pass` for that
 *  reason alone (issue #4261), while a twin whose ability cost mana was cast.
 *  Per-card-agnostic, never a card name (ADR 0102). */
function isDeferrableTransientSacrifice(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    const inLiveCombat =
        TRANSIENT_PAYOFF_PHASES.has(state.phase) &&
        (state.combat?.attackerIds.length ?? 0) > 0;
    if (state.stack.length > 0 || inLiveCombat) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) =>
            isDeferrableStackAbility(ability) &&
            isThisTurnPayoffAbility(ability)
    );
}

/** Whether `move` gives up a standing permanent for a payoff that lands ONLY
 *  on the ability's own source (`abilityBenefitIsConfinedToSource`: a counter,
 *  a buff, a granted ability), in ANY window (issue #4271).
 *
 *  The payoff is LASTING, so `isTransientSacrificeConversion`'s argument
 *  ("gone by next turn") does not apply; the argument is redistribution.
 *  A transient payoff stays under that predicate's own windowed rule (a pump
 *  after blocks decides the exchange), and a shield (`regenerate` /
 *  `preventDamage`) creates value in one, so neither is accepted here.
 *  Growing one body by sacrificing another moves worth around the board and
 *  creates none — no card, no mana, no damage, no life — so every such edge is
 *  a step down from passing, and both places the search opens one below the
 *  root pay for it in the cast edge that leads there: the rollout's random
 *  draw (two victims against one `pass` make the outlet the likeliest draw)
 *  and the tree's own children at the node after the cast. Their subtrees drag
 *  the cast edge's mean margin under `pass`'s for a creature the static leaf
 *  ranks higher, and four self-growing outlets were `never-chosen` while the
 *  same body without the ability was cast. The root is never pruned, so a
 *  sacrifice the bot could take NOW stays a scored option.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
function isSourceConfinedSacrificeConversion(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) =>
            ability.useStack &&
            abilityBenefitIsConfinedToSource(ability) &&
            !isTransientOnlyAbility(ability) &&
            !(ability.effects ?? []).some(
                (op) => op.op === "regenerate" || op.op === "preventDamage"
            )
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to remove
 *  an announced target and nothing else (`abilityIsRemovalExchange`), in ANY
 *  window (issue #4272).
 *
 *  The sibling of `isSourceConfinedSacrificeConversion`, and the same
 *  argument only in part: a trade of one permanent for one permanent creates
 *  no card, no mana, no life and no damage to a player, and below a cast its
 *  variants (a victim × target grid) outnumber `pass` in the rollout's random
 *  draw and open as tree children at the node after the cast, dragging the
 *  cast edge under `pass`'s — three creatures whose only ability is a
 *  sacrifice-and-damage outlet were `never-chosen` while the same bodies
 *  without it were cast. Unlike growing one's own body a trade CAN be a good
 *  one (a 1/1 that kills a better creature), so the prune is narrower:
 *  - the bot's own moves only — the opponent's removal stays in the tree, or
 *    the bot would cast into it as if it were not there;
 *  - never at the root, so a trade the bot could take NOW — a blocker or an
 *    attacker in a live combat included — stays a scored option and is
 *    re-weighed at every decision. A live combat is NOT exempted below the
 *    root, unlike `isDeferrableTransientSacrifice`: measured, exempting it at
 *    either the rollout draw or the tree's children puts the cast edge back
 *    under `pass` (all five seeds), because the later turns' combats are
 *    where the drag comes from.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isRemovalExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsRemovalExchange(ability)
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to make a
 *  target player discard and nothing else (`abilityIsDiscardExchange`), in ANY
 *  window (issue #4276).
 *
 *  The sibling of `isRemovalExchangeSacrifice`, on the same terms: the
 *  variants (a victim × target grid) outnumber `pass` in the rollout's random
 *  draw and open as tree children at the node after the cast, dragging the
 *  cast edge under `pass`'s — two creatures whose only ability is a
 *  sacrifice-for-discard outlet were `never-chosen` while the same bodies
 *  without it were cast. The bot's own moves only and never at the root, so
 *  a discard the bot could take NOW stays a scored option and the opponent's
 *  stays in the tree.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isDiscardExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsDiscardExchange(ability)
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to drain
 *  a target player and nothing else (`abilityIsDrainExchange`), in ANY window
 *  (issue #4277).
 *
 *  The sibling of `isDiscardExchangeSacrifice`, on the same terms: the variants
 *  (a victim × target grid) outnumber `pass` in the rollout's random draw and
 *  open as tree children at the node after the cast, dragging the cast edge
 *  under `pass`'s — two creatures whose only ability is a sacrifice-for-drain
 *  outlet were `never-chosen`. The bot's own moves only and never at the root,
 *  so a drain the bot could take NOW stays a scored option and the
 *  opponent's stays in the tree.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isDrainExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsDrainExchange(ability)
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to gain
 *  its controller life and nothing else (`abilityIsLifeGainExchange`), in ANY
 *  window (issue #11093).
 *
 *  The sibling of `isDrainExchangeSacrifice`, on the same terms: the variants
 *  outnumber `pass` in the rollout's random draw and open as tree children at
 *  the node after the cast, dragging the cast edge under `pass`'s — a 4/4
 *  that can sacrifice itself for 4 life was `never-chosen` while the same
 *  body without the ability was cast. The bot's own moves only and never at
 *  the root, so a life gain the bot could take NOW stays a scored option, the
 *  greedy rollout policy still takes one its probe reads as a gain, and the
 *  tree keeps it in response (a non-empty stack, where the gain answers
 *  lethal damage on the way).
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isLifeGainExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsLifeGainExchange(ability)
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to draw
 *  cards and nothing else (`abilityIsDrawExchange`), in ANY window (issue
 *  #4279).
 *
 *  The sibling of `isDrainExchangeSacrifice`, on the same terms: the variants
 *  (a victim × target grid) outnumber `pass` in the rollout's random draw and
 *  open as tree children at the node after the cast, dragging the cast edge
 *  under `pass`'s. The bot's own moves only and never at the root, so a
 *  sacrifice-draw the bot could take NOW stays a scored option and the
 *  opponent's stays in the tree.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isDrawExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsDrawExchange(ability)
    );
}

/** Whether `move` is the BOT's own sacrifice of a standing permanent to
 *  restrict a target player for the turn and nothing else
 *  (`abilityIsDenialExchange`), in ANY window (issue #5431).
 *
 *  The sibling of `isDrawExchangeSacrifice`, on the same terms: the variants
 *  (a victim × target grid) outnumber `pass` in the rollout's random draw and
 *  open as tree children at the node after the cast, dragging the cast edge
 *  under `pass`'s — a creature whose only ability is a sacrifice-for-denial
 *  outlet was `never-chosen` while the same body without it was cast. The
 *  bot's own moves only and never at the root, so a denial the bot could take
 *  NOW stays a scored option and the opponent's stays in the tree.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isDenialExchangeSacrifice(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    return isSacrificeConversionWhere(
        state,
        pid,
        move,
        (ability) => ability.useStack && abilityIsDenialExchange(ability)
    );
}

/** Whether `move` is the BOT's own cast of a card for its EVOKE cost, in ANY
 *  window (issue #9864). CR 702.74a: evoke is an alternative cost, and the
 *  permanent's controller sacrifices it as it enters, so the cast trades the
 *  card, and whatever the evoke cost spends with it, for its enter triggers
 *  alone.
 *
 *  The cast-side sibling of `isRemovalExchangeSacrifice`, on the same terms.
 *  An evoke card held in hand is re-offered at every later window of the
 *  `pass` subtree, its own turn and the opponent's, because evoke usually
 *  needs no mana and an evoke creature usually has flash. The rollout's
 *  random draw then takes it in most `pass` lines, and the tree opens it as a
 *  child at every node. So `pass` reads as "evoke a little later", and its
 *  mean margin absorbs the evoke line's leaves while the evoke edge's does
 *  not. Measured: evoking at 0 lands to exile a 0/2 with no ability, the
 *  pitched card included, left 13 of 60 `pass` rollouts without an evoke. The
 *  two root edges then sat inside `outcomeEps` on every seed, and the
 *  material tie-break evoked.
 *
 *  Kept out of the rollout's random draw and out of the tree below the root;
 *  the greedy rollout policy still plays it when the evaluation says it
 *  gains, so a later evoke that answers a real threat stays in the `pass`
 *  line. The root is never pruned, so an evoke the bot could take NOW stays a
 *  scored option, re-weighed at every real decision. The bot's own moves
 *  only; the opponent's evoke stays in the tree.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isEvokeCast(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId || move.kind !== "cast-spell") return false;
    if (move.alternativeCostId === undefined) return false;
    const card = findCardInAnyZone(state, move.cardInstanceId);
    const cardId = (card?.card as { id?: string } | undefined)?.id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    return def?.evoke?.id === move.alternativeCostId;
}

/** Whether `move` is the BOT's own activation that pays for damage out of its
 *  source's BODY (`costShrinksSource`: the counters it removes are part of
 *  the source's power or toughness), on an empty stack (issue #3376).
 *
 *  The counter-cost sibling of `isRemovalExchangeSacrifice`, and broader on
 *  one axis on purpose: the damage may aim at a FACE. Below the root no
 *  window makes a chip shot worth a slice of a standing creature — the greedy
 *  policy still takes the shot whose probe reads it as decisive (lethal, a
 *  creature it kills), and only the ε draw and the tree's own children lose
 *  it. Those two are where it hurt: an "any target" ping offers one variant
 *  per player and creature against one `pass`, so it is the likeliest ε draw
 *  at every window, and the body erodes once per window the line opens. A
 *  declared attack opens three more windows (blocks, damage, end of combat)
 *  than a declined one, so the attack edge's subtree lost the creature more
 *  often than `pass`'s and its own damage drowned in that — a risk-free
 *  attack into an empty board read below declining it on most seeds, while
 *  the same position with a vanilla attacker attacked on every seed.
 *  Measured: neither site alone fixes it (ε draw only: the 1-counter attack
 *  on 3 of 12 seeds; tree only: the hand-holding one on 7 of 12).
 *
 *  An empty stack only: in response is the window where spending the body is
 *  the play (the creature is about to die anyway). Damage only: a shield paid
 *  in counters (`preventDamage`) creates its value inside a combat window, as
 *  `isSourceConfinedSacrificeConversion` already argues. The bot's own moves
 *  only and never at the root, like its siblings — a LETHAL shot included,
 *  as their lethal drains and burns are: the root weighs it at every real
 *  decision, and kept in the tree it handed `pass` a win one step later that
 *  `hold-trick` read as outcome-equal to the shot now (measured, issue #3376).
 *
 *  Per-card-agnostic, never a card name (ADR 0102).
 *
 *  The cost is a simulation and every target variant of one ability pays the
 *  same cost, so a filter over a node's moves opens one `BodyCostMemo` and the
 *  variants share one answer (issue #7994). */
export function isSourceBodyDamageConversion(
    state: GameState,
    pid: string,
    botId: string,
    move: Move,
    bodyCosts?: BodyCostMemo
): boolean {
    if (pid !== botId || state.stack.length > 0) return false;
    if (move.kind !== "activate-ability") return false;
    const source = state.players
        .find((p) => p.id === pid)
        ?.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!source) return false;
    const ability = effectiveAbilityOf(source, move.abilityId);
    if (!ability || ability.resolve || ability.resolveSteps || ability.effect)
        return false;
    const effects = ability.effects;
    if (!effects?.length || !effects.every((op) => op.op === "dealDamage"))
        return false;
    if (!bodyCosts) return costShrinksSource(state, source, ability);
    const key = `${source.id}|${move.abilityId}`;
    let shrinks = bodyCosts.get(key);
    if (shrinks === undefined) {
        shrinks = costShrinksSource(state, source, ability);
        bodyCosts.set(key, shrinks);
    }
    return shrinks;
}

/** `costShrinksSource`'s answers on ONE fixed position, by source and ability.
 *  Valid only while the position is not mutated, like a `ManaCensusMemo`: its
 *  owner is the filter that reads the position, never the ply that applies a
 *  move to it. */
export type BodyCostMemo = Map<string, boolean>;

/** Whether `move` is the BOT's own cast through an ALTERNATIVE cost whose
 *  permanent leg SACRIFICES lands (CR 118.9 / 701.21a), in ANY window (issue
 *  #5445) — lands given up for a spell. A flashback cast is one: CR 702.34a
 *  pays its cost "rather than paying its mana cost", by the alternative-cost
 *  rules, so its "Sacrifice a <filter>" leg counts on a graveyard cast that
 *  escape does not claim (`flashbackSacrificeLeg`).
 *
 *  The cast-side sibling of the activation predicates above, on the same
 *  terms. The cast edge pays the cost once, at the node it is taken from;
 *  every later decision of the bot's in the `pass` subtree re-offers the same
 *  cast, and the reward band (a land base is worth a few tenths of
 *  `outcomeEps`) is too flat for UCB to stop opening it, so `pass`'s mean
 *  margin absorbs the cast line's lands-gone leaves while the cast edge's does
 *  not. Measured: two Mountains for four damage at 20 life scored 178 for
 *  `pass` against 43 for the cast at the leaf, yet `pass`'s mean margin read
 *  below the cast's on every seed and the material tie-break cast it.
 *
 *  Dropped from BOTH rollout policies (the ε draw and the greedy one) and
 *  from the tree below the root, so only the root weighs it: a sacrifice the
 *  bot could take NOW — lethal, say — stays a scored option, re-weighed at
 *  every real decision. Known cost: a line where the cast is the SECOND step
 *  of a kill (attack, then burn after blocks) is invisible below the root.
 *  The bot's own moves only; the opponent's stays in the tree. Any land the
 *  leg's filter can take counts. A RETURN leg is not this shape: the land
 *  comes back to hand and is played again.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isManaBaseSacrificeCast(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId || move.kind !== "cast-spell") return false;
    const card = findCardInAnyZone(state, move.cardInstanceId);
    if (!card) return false;
    const filter =
        move.alternativeCostId !== undefined
            ? alternativeCostSacrificeLeg(card, move.alternativeCostId)
            : flashbackSacrificeLeg(state, card, move);
    return (
        filter !== undefined &&
        sacrificeCandidates(state, pid, filter).some(isLand)
    );
}

/** The filter of an alternative cost's permanent leg when that leg
 *  SACRIFICES (CR 118.9 / 701.21a); `undefined` for a return leg or none. */
function alternativeCostSacrificeLeg(
    card: CardInstanceState,
    alternativeCostId: string
): PermanentFilter | undefined {
    const cardId = (card.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    const leg = getAlternativeCost(
        def ?? undefined,
        alternativeCostId
    )?.permanent;
    return leg?.action === "sacrifice" ? leg.filter : undefined;
}

/** The flashback cost's "Sacrifice a <filter>" leg (CR 702.34a) when `move`
 *  casts `card` from the graveyard by flashback: escape claims a graveyard
 *  cast first (CR 702.138a), the precedence `buildCastCostSelection` charges
 *  by, so an escape cast owes no flashback leg. */
function flashbackSacrificeLeg(
    state: GameState,
    card: CardInstanceState,
    move: Extract<Move, { kind: "cast-spell" }>
): PermanentFilter | undefined {
    if (move.castFromZone !== "graveyard" || hasEscape(state, card)) {
        return undefined;
    }
    return getFlashbackAdditionalCost(card)?.sacrifice;
}

/** Whether `move` is the bot putting a body onto the battlefield that its own
 *  script removes before that body could fight (`ai/doomedEntry.ts`). A hand
 *  card spent for nothing, in this window.
 *
 *  The same trade as {@link isManaBaseSacrificeCast}, on the same terms: every
 *  later decision of the bot's in the `pass` subtree re-offers the move while the
 *  mana stays open, so `pass`'s mean absorbs the doomed lines, while the move's
 *  own edge taps the mana and closes them off. Measured on a Sneak Attack after
 *  combat: holding the card scored 334 at the leaf against 183 for spending it,
 *  yet the activation out-rewarded `pass` on every seed, by up to 0.056 against
 *  an `outcomeEps` of 0.05.
 *
 *  Dropped from both rollout policies and from the tree below the root, so only
 *  the root weighs it. The window is read per decision: at the opponent's end
 *  step the same activation lasts through the bot's next attack (CR 603.7b) and
 *  stays open. The bot's own moves only.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isDoomedEntryMove(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId) return false;
    const effects = effectsOfMove(state, pid, move);
    if (!effects) return false;
    const timing = enteringBodyDepartureTiming(effects);
    return timing !== undefined && !fightsBeforeDeparture(state, pid, timing);
}

/** Whether `move` is the bot casting a spell whose whole script lets each player
 *  put a card from hand onto the battlefield, holding no card of its own to put
 *  (`ai/oneSidedPut.ts`). A hand card spent to give the opponent a free permanent.
 *
 *  The same trade as {@link isDoomedEntryMove}, on the same terms: `pass` keeps
 *  the mana open, so its subtree re-offers the cast and its mean absorbs those
 *  lines, while the cast's own edge taps the mana. Measured on a Show and Tell
 *  with no permanent card beside it: `pass` and the cast sat within 0.02 of each
 *  other on the 18 runs dumped, against an `outcomeEps` of 0.05, so the rollouts'
 *  material margin picked between them, and a refit that moved most weights by
 *  under 0.06% flipped a seed.
 *
 *  Dropped from both rollout policies and from the tree below the root, so only
 *  the root weighs it. The hand is read per decision, so a card drawn below the
 *  root reopens the cast. The bot's own moves only.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isOneSidedPutCast(
    state: GameState,
    pid: string,
    botId: string,
    move: Move
): boolean {
    if (pid !== botId || move.kind !== "cast-spell") return false;
    const effects = effectsOfMove(state, pid, move);
    return (
        !!effects && isEmptyForCaster(state, pid, effects, move.cardInstanceId)
    );
}

/** Whether `move` is the bot creating a Turn Control (CR 724.1,
 *  `ai/turnControlScript.ts`) whose controlled turn begins past the rollout
 *  horizon (ADR 0015, `pastRootHorizon`): the cost is paid inside the
 *  horizon, the turn it buys is never played there, so no leaf can credit it.
 *
 *  The same trade as {@link isDoomedEntryMove}, on the same terms: every later
 *  decision of the bot's in the `pass` subtree re-offers the move, so `pass`'s
 *  mean absorbs the lines that spend the source for nothing, while the move's
 *  own edge has already spent it. Measured on Mindslaver at the bot's end step
 *  against an empty opponent turn (issue #11368): kept, the artifact scored 260
 *  margin over sacrificed at the root, yet `pass`'s mean margin read -24.1
 *  against the activation's -23.6, because the ε draw activated it at nearly
 *  every bot window of the opponent's turn, and the material tie-break picked
 *  between them by rollout order.
 *
 *  The window: below the root, a Turn Control realises inside the horizon only
 *  when it is created during the root's own turn with the bot active — the
 *  opponent's next turn is the one before the boundary. Anywhere later it
 *  controls a turn after the bot's next precombat main. Dropped from both
 *  rollout policies and from the tree below the root, so only the root weighs
 *  it, wherever the root stands. The bot's own moves only. Not read: an extra
 *  turn scheduled for the bot before the opponent's next turn (CR 500.7), which
 *  moves the boundary earlier; such a move stays a scored option.
 *
 *  Per-card-agnostic, never a card name (ADR 0102). */
export function isPastHorizonTurnControl(
    state: GameState,
    pid: string,
    botId: string,
    move: Move,
    rootTurn: number
): boolean {
    if (pid !== botId) return false;
    if (state.turn === rootTurn && state.activePlayerId === botId) return false;
    const effects = effectsOfMove(state, pid, move);
    return !!effects && scriptControlsNextTurn(effects);
}

/** The script `move` announces: the activated ability's, or the spell's. */
function effectsOfMove(
    state: GameState,
    pid: string,
    move: Move
): readonly EffectOp[] | undefined {
    if (move.kind === "activate-ability") {
        const source = state.players
            .find((p) => p.id === pid)
            ?.battlefield.find((c) => c.id === move.cardInstanceId);
        return source
            ? effectiveAbilityOf(source, move.abilityId)?.effects
            : undefined;
    }
    if (move.kind !== "cast-spell") return undefined;
    const card = findCardInAnyZone(state, move.cardInstanceId);
    const cardId = (card?.card as { id?: string } | undefined)?.id;
    return cardId ? tryGetDefinition(cardId)?.effects : undefined;
}

function isSacrificeConversionWhere(
    state: GameState,
    pid: string,
    move: Move,
    accepts: (ability: ActivatedAbility) => boolean
): boolean {
    if (move.kind !== "activate-ability") return false;
    const source = state.players
        .find((p) => p.id === pid)
        ?.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!source) return false;
    const ability = effectiveAbilityOf(source, move.abilityId);
    return (
        !!ability &&
        accepts(ability) &&
        spendsStandingPermanent(state, source, ability)
    );
}

/** Floor under every normalised action prior (issue #2684). The rule is BIAS,
 *  NEVER DELETION: a candidate the policy ranks dead last still carries a
 *  strictly-positive prior, so its PUCT term still grows as `√(parentVisits)`
 *  and it is opened eventually — late, never removed. A hard top-K here (the
 *  obvious cheaper design, and what `choiceCandidates` does at a CHOICE node
 *  where the candidate set is semantically small) would cut exactly the lines
 *  a 1-ply policy is worst at: sacrifice-then-payoff and combo-piece-first,
 *  whose first move evaluates as a loss. 5% of the mass on the worst move is
 *  cheap insurance against that. */
const ACTION_PRIOR_FLOOR = 0.05;

/** Normalised action priors over `keyed`, one entry per tree key, summing to 1
 *  (issue #2684).
 *
 *  Three steps, in order:
 *
 *  1. RAW — `policyValue` on a probe clone per candidate, the same 1-ply
 *     lookahead `selectRolloutMove` uses, so the prior and the rollout default
 *     policy agree on what "good" means. Memoized into `cache` (a `Node`'s
 *     `policyValues` in the search proper), which is the only reason the knob
 *     is affordable at all — see `Node.policyValues`.
 *  2. MOVER PERSPECTIVE — `policyValue` is always from the BOT's view, so an
 *     opponent node's priors are the complement (`1 − r`), mirroring
 *     `selectRolloutMove`'s `moverIsBot ? r : 1 - r`. Without the flip the
 *     search would bias the opponent toward moves that help the bot.
 *  3. NORMALISE — min–max over the node's candidate set, then floored and
 *     rescaled to sum to 1. Min–max rather than a plain sum because the reward
 *     mapping compresses a whole main phase's worth of candidates into a narrow
 *     band around 0.5: dividing those by their sum yields a near-uniform prior
 *     that biases nothing. Min–max recovers the RANKING regardless of how
 *     compressed the band is, which is all a prior is for. A degenerate set
 *     (every candidate identical) falls back to uniform.
 *
 *  Exported as a test seam (like `reactivePrior` / `policyValue`) so the prior
 *  vector is assertable directly, with the same code path the search runs. */
export function computeActionPriors(
    state: GameState,
    pid: string,
    botId: string,
    keyed: KeyedMove[],
    weights: EvalWeights,
    cache?: Map<string, number>
): Map<string, number> {
    // The prior reads the mover's interest (`moverInterest`), as
    // `selectRolloutMove` does: a seat the bot controls is steered for it.
    const moverIsBot = moverInterest(state, pid) === botId;
    const scores: number[] = [];
    const passResolved = passResolvedItemId(state, pid);
    for (let j = 0; j < keyed.length; j++) {
        const k = keyed[j];
        let raw = cache?.get(k.key);
        if (raw === undefined) {
            const probe = cloneGameState(state);
            applyMoveInSearch(probe, pid, k.move);
            raw = policyValue(
                probe,
                botId,
                k.move,
                weights,
                pid,
                answeredStackItemId(state, pid, k.move),
                passResolved
            );
            cache?.set(k.key, raw);
        }
        const r = rewardFromValue(raw, weights);
        scores.push(moverIsBot ? r : 1 - r);
    }
    const out = new Map<string, number>();
    if (keyed.length === 0) return out;
    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j < scores.length; j++) {
        const value = scores[j];
        if (value < min) min = value;
        if (value > max) max = value;
    }
    const span = max - min;
    if (!(span > 1e-12)) {
        const uniform = 1 / keyed.length;
        for (let j = 0; j < keyed.length; j++) {
            const k = keyed[j];
            out.set(k.key, uniform);
        }
        return out;
    }
    const floored: number[] = [];
    let total = 0;
    for (let j = 0; j < scores.length; j++) {
        const value = scores[j];
        const q =
            ACTION_PRIOR_FLOOR +
            (1 - ACTION_PRIOR_FLOOR) * ((value - min) / span);
        floored.push(q);
        total += q;
    }
    for (let i = 0; i < keyed.length; i++) {
        out.set(keyed[i].key, floored[i] / total);
    }
    return out;
}

/** The PUCT exploration term for one candidate (issue #2684):
 *  `c · prior · √(parentVisits) / (1 + childVisits)`, the AlphaZero form.
 *
 *  Unlike `reactivePrior` / `choicePriorBonus` — which decay as `1/(1+visits)`
 *  against a FIXED numerator and are therefore washed out after a handful of
 *  visits — this term's numerator grows with the parent's visit count, which is
 *  what guarantees a never-opened child is eventually opened no matter how low
 *  its prior. That guarantee is the whole reason the knob can bias without a
 *  beam. */
function puctBonus(
    prior: number,
    parentVisits: number,
    childVisits: number,
    config: ActionPriorConfig
): number {
    return (
        (config.c * prior * Math.sqrt(Math.max(parentVisits, 1))) /
        (1 + childVisits)
    );
}

/** One PUCT step at an ordinary priority node (issue #2684). Returns `true`
 *  when it EXPANDED a new child (and therefore already rolled out and
 *  backpropagated — the caller must return), `false` when it descended into an
 *  existing child (which it has pushed onto `path`).
 *
 *  The structural difference from the historical rule this replaces (only when
 *  the knob is on) is that opened and unopened children compete in ONE argmax.
 *  The old rule expands an untried child whenever one exists, so a node with 90
 *  legal moves burns its first 90 iterations opening them one at a time and no
 *  line is ever deepened inside a 400-iteration budget — the exact failure
 *  telemetry #1893 measured as a 19.7% search-decided share. Here an unopened
 *  child's estimate is FIRST-PLAY URGENCY — the node's own mean reward minus
 *  `config.fpu` — plus its PUCT bonus, so once one child looks good the search
 *  deepens it instead of mechanically opening the 40th sibling.
 *
 *  Determinism: every term is a pure function of the world, the tree and the
 *  resolved weights; ties fall to the first candidate in `keyed` order (the
 *  enumeration order), so no RNG is consumed here at all. The seeded stream is
 *  still the sole source of randomness in the search — it is simply not spent
 *  on the expansion pick the way `selectOpeningCandidate` spends it. */
function puctDescend(
    node: Node,
    world: GameState,
    pid: string,
    botId: string,
    keyed: KeyedMove[],
    path: Edge[],
    rng: () => number,
    weights: EvalWeights,
    config: ActionPriorConfig,
    since: GameClock,
    shared: Node = node,
    deadline?: RolloutDeadline,
    horizon?: RootHorizonTracker,
    line?: LineTrack,
    /** The tree key of the Line's move here (`LineTrack`), or `null`. */
    lineKey: string | null = null,
    /** The Playbook's proposal, handed in at the Bot's root decision only. */
    preference: PlaybookRootPreference | null = null
): boolean {
    // The perspective this node's edges store and select by (`Edge.interest`),
    // read before the chosen move changes the world.
    const interest = moverInterest(world, pid);
    let cache = node.policyValues;
    if (!cache) {
        cache = new Map();
        node.policyValues = cache;
    }
    // The forced guide (ADR 0186): at a Bot decision of the Line, the Line's
    // move takes the whole prior and every sibling none. Selection, FPU and
    // the reward statistics are untouched, so the siblings are still opened
    // by UCB and the search still prefers whatever its own reward says.
    const forced = pid === botId ? lineKey : null;
    const priors =
        forced !== null
            ? forcedPriors(keyed, forced)
            : computeActionPriors(world, pid, botId, keyed, weights, cache);

    // Parent statistics for the PUCT numerator and the FPU baseline. Every
    // child of a node shares one mover, so their stored rewards are in one
    // perspective and the mean is meaningful. Children keyed by a move that is
    // illegal in THIS world still count — they are visits this node really
    // received, which is what `√(parentVisits)` is measuring.
    let parentVisits = 0;
    let parentReward = 0;
    node.children.forEach((edge) => {
        parentVisits += edge.visits;
        parentReward += edge.totalReward;
    });
    // No child opened yet → no mean to discount, so the FPU baseline is a
    // constant across candidates and the pick reduces to the highest prior.
    const fpuValue =
        (parentVisits > 0 ? parentReward / parentVisits : 0) - config.fpu;

    let bestVal = -Infinity;
    let bestKeyed: KeyedMove | null = null;
    let bestEdge: Edge | null = null;
    // The argmax with the Playbook's term left out (`Edge.pulledVisits`).
    let bestUnpulledVal = -Infinity;
    let bestUnpulledKey: string | null = null;
    // The node's castable-instant probe, once for every edge (issue #4461).
    const held = heldInstantProbe(world, pid);
    const saturation = selectionSaturationPrior(
        keyed,
        node.children,
        node.policyValues,
        weights,
        path.length === 0,
        interest === botId
    );
    for (let i = 0; i < keyed.length; i++) {
        const k = keyed[i];
        const edge = node.children.get(k.key);
        const visits = edge?.visits ?? 0;
        // ISMCTS availability: this edge WAS available in this world. Bumped
        // BEFORE scoring, exactly as the historical selection loop does, so
        // `ucb1`'s `ln(avail)` reads the same count under either rule.
        if (edge) edge.avail += 1;
        // EXPLOIT: the edge's own mean, or FIRST-PLAY URGENCY — the node's own
        // mean minus `config.fpu` — for a child nobody has opened.
        //
        // EXPLORE: UCB1's `ucbC·√(ln avail / visits)` for an opened child, and
        // for an unopened one the SAME term evaluated at one visit, against the
        // node's total visits. That symmetry is the whole trick, and getting it
        // wrong is measurable: the first shape of this knob simply added the
        // PUCT term to `ucb1` and gave an unopened child no exploration term at
        // all, so it scored `parentMean − fpu` against an opened sibling's
        // `mean + ~2`, the node never widened past its first child, and four
        // blade `must` entries flipped (three to a bare `pass`). The second
        // shape swung the other way — PUCT REPLACING UCB1's term — and lost six,
        // because this evaluator's reward band is a few hundredths wide, so
        // exploitation cannot discriminate and cutting exploration just makes
        // the search re-derive its own 1-ply prior. Keeping UCB1's exploration
        // for both sides makes `fpu` what it is supposed to be: a small,
        // tunable reluctance to widen, not a widening ban.
        //
        // `choicePriorBonus` is deliberately absent: `k.prior` is 0 for every
        // ordinary priority move (`keyedMovesFor`), and a choice node never
        // reaches this function.
        const unpulled =
            (edge
                ? ucb1(edge, weights)
                : fpuValue +
                  weights.ucbC *
                      Math.sqrt(Math.log(Math.max(parentVisits, 2)))) +
            puctBonus(priors.get(k.key) ?? 0, parentVisits, visits, config) +
            reactivePrior(world, pid, k.move, visits, weights, held) +
            (edge ? (saturation?.get(edge) ?? 0) : 0);
        const val =
            unpulled +
            playbookRootBonus(preference, k.key, parentVisits, visits);
        if (val > bestVal) {
            bestVal = val;
            bestKeyed = k;
            bestEdge = edge ?? null;
        }
        if (preference && unpulled > bestUnpulledVal) {
            bestUnpulledVal = unpulled;
            bestUnpulledKey = k.key;
        }
    }
    // Bought, unless the proposal would have won without its term too, read
    // at the visits it earned (`Edge.pulledVisits`): the visits the search
    // alone would have given it are not the pull's.
    let bought = playbookBoughtVisit(
        preference,
        bestKeyed!.key,
        bestUnpulledKey
    );
    if (bought && bestEdge && earnedVisits(bestEdge) < bestEdge.visits) {
        const earned = earnedVisits(bestEdge);
        const unpulledAtEarned =
            (earned > 0
                ? ucb1AtVisits(bestEdge, earned, weights)
                : fpuValue +
                  weights.ucbC *
                      Math.sqrt(Math.log(Math.max(parentVisits, 2)))) +
            puctBonus(
                priors.get(bestKeyed!.key) ?? 0,
                parentVisits,
                earned,
                config
            ) +
            reactivePrior(world, pid, bestKeyed!.move, earned, weights, held) +
            (saturation?.get(bestEdge) ?? 0);
        bought = unpulledAtEarned < bestUnpulledVal;
    }

    stepLineTrack(
        line,
        pid,
        botId,
        lineKey !== null,
        bestKeyed!.key === lineKey,
        bestKeyed!.move
    );
    // Apply THIS world's move for the selected key (see `iterate`'s note): an
    // edge is keyed by stable identity, so its stored move may name instances
    // from a different determinization.
    const exileLandTurn = bestEdge
        ? undefined
        : exileLandPlayTurn(world, bestKeyed!.move);
    applyMoveInSearch(world, pid, bestKeyed!.move);
    if (bestEdge) {
        if (bought) bestEdge.pulledVisits = (bestEdge.pulledVisits ?? 0) + 1;
        path.push(bestEdge);
        return false;
    }
    const { child, existed } = sharedChild(shared, node, bestKeyed!);
    const opened: Edge = {
        move: bestKeyed!.move,
        key: bestKeyed!.key,
        mover: pid,
        interest,
        node: child,
        visits: 0,
        totalReward: 0,
        totalMargin: 0,
        avail: 1,
        ...(exileLandTurn !== undefined ? { exileLandTurn } : {}),
        ...(bought ? { pulledVisits: 1 } : {}),
    };
    node.children.set(opened.key, opened);
    path.push(opened);
    if (existed) return false;
    backpropagate(
        path,
        rollout(world, botId, rng, weights, since, deadline, horizon, line),
        botId
    );
    return true;
}

/** The forced guide's prior vector (ADR 0186): the whole mass on `key`,
 *  none on any sibling. */
export function forcedPriors(
    keyed: KeyedMove[],
    key: string
): Map<string, number> {
    const out = new Map<string, number>();
    for (let i = 0; i < keyed.length; i++) {
        const k = keyed[i];
        out.set(k.key, k.key === key ? 1 : 0);
    }
    return out;
}

/** The Playbook's proposal as the search reads it (ADR 0187 Decision 2): the
 *  tree key of the proposed root move and how much it weighs
 *  (`EvalWeights.playbookRootWeight`). Built only for a consulted decision
 *  with a proposal and a weight above zero; `null` everywhere else. */
export type PlaybookRootPreference = { key: string; weight: number };

/** The Playbook's term in a root candidate's selection score: the PUCT
 *  exploration term (`puctBonus`) of a prior of 1 at the coefficient
 *  `weight`, on the proposed move alone — `weight · √(parentVisits) /
 *  (1 + childVisits)` — and 0 on every other, at every node but the Bot's
 *  root decision (`iterate` hands no preference anywhere else), and with no
 *  preference.
 *
 *  Its own term, beside the policy prior rather than blended into it: the
 *  policy prior's coefficient (`ActionPriorConfig.c`) is small next to UCB1's
 *  exploration, so even the whole prior mass moves a root's visits too
 *  little to change a pick. This one decays with the proposed move's own
 *  visits, so a proposal the rollouts score as worse by `gap` is visited
 *  about `weight · √N / gap` times and then left.
 *
 *  The visits it buys move exploration only: `selectRootMove` draws its
 *  visit band on the visits the search earned (`Edge.pulledVisits`, issue
 *  #12077), so a bought visit is evidence only through the rollout it pays
 *  for — the proposal wins if its mean rises with them, and an outcome-equal
 *  sibling stays in contention for the root rules. Exported as a test
 *  seam. */
export function playbookRootBonus(
    preference: PlaybookRootPreference | null,
    key: string,
    parentVisits: number,
    childVisits: number
): number {
    if (!preference || key !== preference.key) return 0;
    return (
        (preference.weight * Math.sqrt(Math.max(parentVisits, 1))) /
        (1 + childVisits)
    );
}

/** Whether the root selection that picked `pickedKey` was BOUGHT by the
 *  Playbook's term (`Edge.pulledVisits`, issue #12077): the proposal won, and
 *  the same scores with `playbookRootBonus` left out had another argmax
 *  (`unpulledKey`). Always false with no preference. */
function playbookBoughtVisit(
    preference: PlaybookRootPreference | null,
    pickedKey: string,
    unpulledKey: string | null
): boolean {
    return (
        preference !== null &&
        pickedKey === preference.key &&
        unpulledKey !== preference.key
    );
}

/** The child node a newly opened edge of `view` points at (issue #8939).
 *
 *  The node already reached under that key, when there is one — an edge of
 *  `shared` itself, or a child another option-set view opened
 *  (`shared.childNodes`) — so a move made in two option sets leads to ONE
 *  subtree; a fresh node otherwise, registered in `childNodes` when `view`
 *  is an opponent's view. `existed` tells the caller to descend into that
 *  subtree rather than roll out from a node that is already expanded. A node
 *  only ever decided by one seat has no `childNodes`, so the bot's own nodes
 *  open fresh children exactly as before. */
function sharedChild(
    shared: Node,
    view: Node,
    k: KeyedMove
): { child: Node; existed: boolean } {
    const existing =
        (view === shared ? undefined : shared.children.get(k.key)?.node) ??
        shared.childNodes?.get(k.key);
    if (existing) return { child: existing, existed: true };
    const child = newNode();
    if (view !== shared) (shared.childNodes ??= new Map()).set(k.key, child);
    return { child, existed: false };
}

/** The statistics an opponent's decision at `node` is selected by, in a
 *  world where it holds the options `keyed` (issue #8939).
 *
 *  One tree is shared by every determinization (SO-ISMCTS), so an
 *  opponent's node is shared by worlds that differ in what the opponent
 *  holds — and the opponent, unlike the bot, can tell those worlds apart.
 *  Pooled edge statistics fuse its strategies across them (strategy fusion,
 *  `docs/research/ismcts-choice-nodes.md` § 2.1): with a counterspell in
 *  half the worlds, the `pass` edge also collects the worlds where passing
 *  is the ONLY move, so its mean reads what passing is worth to an opponent
 *  with no counter, and the opponent who holds one never learns to let a
 *  spell resolve and counter the next. Measured on the Thassa's Oracle +
 *  Demonic Consultation entry: the opponent countered the first spell in
 *  82 of 82 counter worlds, and the Bot sequenced into it.
 *
 *  The option set is the part of the opponent's private information the
 *  decision itself observes, read off the very move list the node selects
 *  from — never a hand, a card or a deck: two worlds offering the same
 *  options share statistics, two offering different ones do not. Sorted,
 *  because the enumeration order follows the hand's order, which differs
 *  between worlds holding the same cards. */
function opponentOptionView(node: Node, keyed: KeyedMove[]): Node {
    const sig = keyed
        .map((k) => k.key)
        .sort()
        .join("\n");
    node.policyValues ??= new Map();
    node.optionViews ??= new Map();
    let view = node.optionViews.get(sig);
    if (!view) {
        view = { children: new Map(), policyValues: node.policyValues };
        node.optionViews.set(sig, view);
    }
    return view;
}

/** Grow the tree by one iteration on a freshly-determinized world.
 *
 *  `deniedRootKeys` are the tree keys of the root moves `searchWithTrace`
 *  removed against the REAL root state and reused here for every iteration:
 *  the provably-dominated ones and the copies collapsed onto an
 *  interchangeable representative. Applying them at depth 0 is
 *  what makes either bite: `selectRootMove` picks among the root's CHILD
 *  EDGES, so a move merely missing from the root `moves` list would still be
 *  opened as a child, still collect visits, and still be selectable. Filtering
 *  the depth-0 candidate set removes it from the tree instead — the same
 *  outcome the old per-node probing bought, at 1/1682 of the probe cost
 *  (issue #1905 review finding 3).
 *
 *  Exported as a test seam: where the tree stops descending under a
 *  root-clock horizon is a property of the tree's shape, which a whole
 *  search's trace does not expose. */
export function iterate(
    root: Node,
    rootState: GameState,
    botId: string,
    rng: () => number,
    weights: EvalWeights,
    deniedRootKeys?: ReadonlySet<string>,
    actionPriors: ActionPriorConfig | null = null,
    deckKnowledge?: DeckKnowledgeBySeat,
    opponentModel: OpponentModel | null = null,
    openRootByPolicy = false,
    unlockingRootKeys?: ReadonlySet<string>,
    deadline?: RolloutDeadline,
    forcedGuide: ResolvedForcedGuide | null = null,
    playbookPreference: PlaybookRootPreference | null = null
): void {
    // The root's world count indexes this world: its future draws and, under
    // a Dose Arm, whether it holds the opponent's true Hand. Never drawn from
    // `rng`, so a line that reaches no random draw plays exactly as it did
    // before.
    const worldIndex = root.worldsOpened ?? 0;
    root.worldsOpened = worldIndex + 1;
    const world = determinize(
        rootState,
        botId,
        rng,
        deckKnowledge,
        worldOpponentModel(opponentModel, worldIndex)
    );
    // The game's future random draws are hidden too: each world flips its own
    // coins.
    resampleWorldFuture(world, worldIndex);
    const since = gameClockOf(rootState);
    const path: Edge[] = [];
    let node = root;
    // The root-clock horizon (ADR 0015): one tracker for the iteration, fed
    // the tree's states in play order and then its rollout's. A line that
    // reached the boundary is a leaf, scored where every other candidate's
    // rollout stops, never expanded further.
    const horizon = rootHorizonTracker(rootState.turn);
    // The forced guide's Line (ADR 0186), one cursor per iteration, at the
    // root's decision of the Line. `undefined` in production.
    const line = lineTrackFor(forcedGuide);

    for (let depth = 0; depth < MAX_TREE_DEPTH; depth++) {
        if (pastRootHorizon(horizon, world, botId)) break;
        const pid = advanceToDecision(world);
        if (!pid) break;
        if (pastRootHorizon(horizon, world, botId)) break;
        let keyed = withoutDominatedTriggerTargets(
            node,
            world,
            pid,
            withoutDominatedBlocks(
                node,
                world,
                keyedMovesFor(world, pid, botId)
            ),
            weights,
            depth > 0
        );
        if (depth > 0) {
            keyed = withoutOpposingGateArms(node, world, pid, keyed, weights);
        }
        // Deny-set, never an allow-set, and never emptying: a world-specific
        // move the root enumeration never saw stays available, and `pass` is
        // never a dominance candidate so the floor always holds.
        if (depth === 0 && pid === botId && deniedRootKeys?.size) {
            const kept = keyed.filter((k) => !deniedRootKeys.has(k.key));
            if (kept.length > 0) keyed = kept;
        }
        // Below the root only: the root's candidate set is what the trace and
        // the root rules read, and a sacrifice the bot could take NOW must
        // stay a scored option. Cost-shape only, so cheap enough for every
        // node (unlike the dominance probe); never emptying, `pass` is kept.
        if (depth > 0) {
            const bodyCosts: BodyCostMemo = new Map();
            const kept = keyed.filter(
                (k) =>
                    !isDeferrableTransientSacrifice(world, pid, k.move) &&
                    !(
                        world.stack.length === 0 &&
                        (isSourceConfinedSacrificeConversion(
                            world,
                            pid,
                            k.move
                        ) ||
                            isRemovalExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isDiscardExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isDrainExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isLifeGainExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isDrawExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isDenialExchangeSacrifice(
                                world,
                                pid,
                                botId,
                                k.move
                            ) ||
                            isSourceBodyDamageConversion(
                                world,
                                pid,
                                botId,
                                k.move,
                                bodyCosts
                            ))
                    ) &&
                    !isManaBaseSacrificeCast(world, pid, botId, k.move) &&
                    !isEvokeCast(world, pid, botId, k.move) &&
                    !isDoomedEntryMove(world, pid, botId, k.move) &&
                    !isOneSidedPutCast(world, pid, botId, k.move) &&
                    !isPastHorizonTurnControl(
                        world,
                        pid,
                        botId,
                        k.move,
                        horizon.rootTurn
                    )
            );
            if (kept.length > 0) keyed = kept;
            keyed = unlockingRootKeys?.has(path[0]?.key ?? "")
                ? withoutMisdirectedVariants(world, pid, keyed)
                : withoutMisdirectedVariants(
                      world,
                      pid,
                      keyed,
                      isCounterPacedActivation
                  );
        }
        if (keyed.length === 0) break;

        // The forced guide (ADR 0186): the Line's move here, if any. At a Bot
        // decision of the Line it takes the whole prior on every selection
        // rule below (PUCT, a choice node's prior, the opening order).
        const lineIndex = line?.cursor
            ? lineMoveIndexAt(
                  line,
                  world,
                  pid,
                  keyed.map((k) => k.move)
              )
            : -1;
        const lineKey = lineIndex >= 0 ? keyed[lineIndex].key : null;
        if (lineKey !== null && pid === botId) {
            lineGuideRecorder?.(
                "tree",
                line!.cursor!.step,
                keyed[lineIndex].move
            );
            keyed = keyed.map((k) => ({
                ...k,
                prior: k.key === lineKey ? 1 : 0,
            }));
        }

        // PUCT on the ORDINARY action space (issue #2684, the live rule since
        // issue #8700; a variant may turn it off). A choice node is left alone: its candidates already carry real priors from
        // `priorFor` and are already opened in prior order by
        // `selectOpeningCandidate`, and its candidate set is already top-K'd.
        const headChoice = world.pendingChoices?.[0];
        const atChoiceNode = !!headChoice && headChoice.playerId === pid;
        // An opponent's node selects by the statistics of its option set
        // (issue #8939, `opponentOptionView`); the bot's own node is its view.
        const shared = node;
        const view = pid !== botId ? opponentOptionView(node, keyed) : node;
        // The Playbook's proposal (ADR 0187 Decision 2): the Bot's ROOT
        // decision only — inside the tree every prior is today's.
        const preference =
            depth === 0 && pid === botId && lineKey === null
                ? playbookPreference
                : null;
        if (actionPriors && !atChoiceNode) {
            if (
                puctDescend(
                    view,
                    world,
                    pid,
                    botId,
                    keyed,
                    path,
                    rng,
                    weights,
                    actionPriors,
                    since,
                    shared,
                    deadline,
                    horizon,
                    line,
                    lineKey,
                    preference
                )
            ) {
                return; // expanded + rolled out
            }
            node = path[path.length - 1].node;
            continue;
        }

        // A root the budget cannot open in full: the children it does open
        // are the whole decision, so open them best-policy-first (the same
        // first-play urgency a choice node uses) instead of uniformly at
        // random. The priors steer ONLY the opening pick, never `keyed`, so
        // the selection term of an already-opened edge is untouched, and
        // `selectOpeningCandidate` spends the same rng draw either way.
        let openingPriors: Map<string, number> | null = null;
        if (
            openRootByPolicy &&
            depth === 0 &&
            pid === botId &&
            !atChoiceNode &&
            lineKey === null
        ) {
            node.policyValues ??= new Map();
            openingPriors = computeActionPriors(
                world,
                pid,
                botId,
                keyed,
                weights,
                node.policyValues
            );
        }

        const untried = keyed.filter((k) => !view.children.has(k.key));

        if (untried.length > 0) {
            // Open one unopened branch, then roll out from it. FIRST-PLAY
            // URGENCY (issue #1425): an unopened branch has no statistics, so
            // its prior IS its estimate — a choice node opens its candidates in
            // descending prior order. Priority nodes carry a zero prior and keep
            // the historical uniform-random expansion.
            // The Playbook's proposal, unopened, holds the largest term
            // (`playbookRootBonus` at no visits): it is opened first.
            const proposed = preference
                ? untried.find((k) => k.key === preference.key)
                : undefined;
            const pick =
                proposed ??
                selectOpeningCandidate(
                    openingPriors
                        ? untried.map((k) => ({
                              ...k,
                              prior: openingPriors.get(k.key) ?? 0,
                          }))
                        : untried,
                    rng
                )!;
            stepLineTrack(
                line,
                pid,
                botId,
                lineKey !== null,
                pick.key === lineKey,
                pick.move
            );
            const exileLandTurn = exileLandPlayTurn(world, pick.move);
            const interest = moverInterest(world, pid);
            applyMoveInSearch(world, pid, pick.move);
            const { child, existed } = sharedChild(shared, view, pick);
            const edge: Edge = {
                move: pick.move,
                key: pick.key,
                mover: pid,
                interest,
                node: child,
                visits: 0,
                totalReward: 0,
                totalMargin: 0,
                avail: 1,
                ...(exileLandTurn !== undefined ? { exileLandTurn } : {}),
            };
            view.children.set(pick.key, edge);
            path.push(edge);
            if (existed) {
                node = child;
                continue;
            }
            backpropagate(
                path,
                rollout(
                    world,
                    botId,
                    rng,
                    weights,
                    since,
                    deadline,
                    horizon,
                    line
                ),
                botId
            );
            return;
        }

        // All legal moves are in the tree: bump availability, then UCB-select.
        let parentVisitsOf = 0;
        if (preference) {
            view.children.forEach((e) => {
                parentVisitsOf += e.visits;
            });
        }
        let bestEdge: Edge | null = null;
        let bestKeyed: KeyedMove | null = null;
        let bestVal = -Infinity;
        // The argmax with the Playbook's term left out (`Edge.pulledVisits`).
        let bestUnpulledVal = -Infinity;
        let bestUnpulledKey: string | null = null;
        // The node's castable-instant probe, once for every edge (issue #4461).
        const held = heldInstantProbe(world, pid);
        const kList = keyed;
        for (let i = 0; i < kList.length; i++) {
            const k = kList[i];
            const edge = view.children.get(k.key)!;
            edge.avail += 1;
            const unpulled =
                ucb1(edge, weights) +
                reactivePrior(
                    world,
                    pid,
                    edge.move,
                    edge.visits,
                    weights,
                    held
                ) +
                choicePriorBonus(k.prior, edge.visits, weights);
            const val =
                unpulled +
                playbookRootBonus(
                    preference,
                    k.key,
                    parentVisitsOf,
                    edge.visits
                );
            if (val > bestVal) {
                bestVal = val;
                bestEdge = edge;
                bestKeyed = k;
            }
            if (preference && unpulled > bestUnpulledVal) {
                bestUnpulledVal = unpulled;
                bestUnpulledKey = k.key;
            }
        }
        // Bought, unless the proposal would have won without its term too,
        // read at the visits it earned (`Edge.pulledVisits`); with none
        // earned the search alone opens it like any untried move.
        if (playbookBoughtVisit(preference, bestKeyed!.key, bestUnpulledKey)) {
            const edge = bestEdge!;
            const earned = earnedVisits(edge);
            const earnedHere =
                earned < edge.visits &&
                (earned === 0 ||
                    ucb1AtVisits(edge, earned, weights) +
                        reactivePrior(
                            world,
                            pid,
                            edge.move,
                            earned,
                            weights,
                            held
                        ) +
                        choicePriorBonus(bestKeyed!.prior, earned, weights) >=
                        bestUnpulledVal);
            if (!earnedHere) edge.pulledVisits = (edge.pulledVisits ?? 0) + 1;
        }
        // Apply THIS world's move for the selected key, not the move captured
        // when the edge was first opened: an edge is keyed by stable identity,
        // so its stored move may name instances from a different
        // determinization — true at a choice node AND, since issue #1520, at
        // an opponent priority node whose key stabilized a hand-sourced id.
        stepLineTrack(
            line,
            pid,
            botId,
            lineKey !== null,
            bestKeyed!.key === lineKey,
            bestKeyed!.move
        );
        applyMoveInSearch(world, pid, bestKeyed!.move);
        path.push(bestEdge!);
        node = bestEdge!.node;
    }

    // Reached a terminal/at-depth leaf without expanding: score it as-is.
    backpropagate(
        path,
        horizonLeaf(world, botId, rng, weights, since, deadline, horizon),
        botId
    );
}

/** True when every target `move` announces is MISDIRECTED for its mover
 *  (`misdirectedTargetCount`): a harmful slot at the mover's own side, a
 *  beneficial one at the opponent's. Exported as a test seam. */
export function isWhollyMisdirectedMove(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return false;
    }
    return (
        move.targets.length > 0 &&
        misdirectedTargetCount(state, move, pid) === move.targets.length
    );
}

/** An activation whose WHOLE cost is removing counters from its own source
 *  (CR 602.1a / 122.1): no mana, no tap, no loyalty. Nothing but its counters
 *  paces it, so it is offered at every window its timing allows in a subtree
 *  where the counters exist, every target variant with it. An Equipment's banked
 *  charge counters made three "-1/-1 to target creature" edges at each node,
 *  two aimed at the holder's own creatures, and their visits dragged the mean
 *  of every line that banked the counters: the Bot attacked with the bare
 *  twin of the creature carrying its Umezawa's Jitte (issue #9977). */
function isCounterPacedActivation(state: GameState, move: Move): boolean {
    if (move.kind !== "activate-ability") return false;
    const card = findCardInAnyZone(state, move.cardInstanceId);
    if (!card) return false;
    const ability = getEffectiveActivatedAbilities(card).find(
        ({ ability }) => ability.id === move.abilityId
    )?.ability;
    const removal = ability?.cost.removeCounter;
    if (!ability || !removal || removal.count < 1) return false;
    return Object.entries(ability.cost).every(
        ([leg, value]) =>
            leg === "removeCounter" || value === undefined || value === false
    );
}

/** `keyed` less every wholly misdirected variant (`isWhollyMisdirectedMove`)
 *  of an announcement that keeps a sibling variant (`isCastVariantOf`) aimed
 *  otherwise; a misdirected variant with no such sibling is the
 *  announcement's only form and stays. Applied below a root move whose payoff
 *  is a cast it unlocks (`isCostUnlockingLandTypeChange`, CR 305.7): the tree
 *  backs up MEAN rewards, and a burn spell's own-side targets are as many
 *  edges as its real ones, so their visits dragged the activation's mean
 *  below `pass` with the payoff a few plies deep. Scoped to those subtrees
 *  because the sign table still misreads some self-targets — a creature
 *  transform on the mover's own artifact is a free body — and anywhere else
 *  the lifted means hand ties to the root's variant ranking.
 *
 *  `droppable`, when given, narrows the prune to the misdirected variants it
 *  admits — every other node below the root prunes only a counter-paced
 *  activation's (`isCounterPacedActivation`). */
function withoutMisdirectedVariants(
    state: GameState,
    pid: string,
    keyed: KeyedMove[],
    droppable?: (state: GameState, move: Move) => boolean
): KeyedMove[] {
    const misdirected = keyed.filter(
        (k) =>
            (!droppable || droppable(state, k.move)) &&
            isWhollyMisdirectedMove(state, pid, k.move)
    );
    if (misdirected.length === 0) return keyed;
    const aimed = keyed.filter((k) => !misdirected.includes(k));
    return keyed.filter(
        (k) =>
            !misdirected.includes(k) ||
            !aimed.some((a) => isCastVariantOf(a.move, k.move))
    );
}

/** Propagate a bot-perspective leaf along the visited edges, each edge storing
 *  it from ITS mover's perspective (bot keeps `r` / `margin`, opponent keeps the
 *  complement `1 − r` / `−margin`). */
function backpropagate(path: Edge[], leaf: Leaf, botId: string): void {
    for (let i = 0; i < path.length; i++) {
        const edge = path[i];
        const forMover = (edge.interest ?? edge.mover) === botId;
        edge.visits += 1;
        edge.totalReward += forMover ? leaf.reward : 1 - leaf.reward;
        edge.totalMargin += forMover ? leaf.margin : -leaf.margin;
    }
}

// ---------------------------------------------------------------------------
// DecisionTrace (debug-only by-product of a search)
// ---------------------------------------------------------------------------

/** One root move the search weighed, with its tree statistics and the position
 *  it leads to. CLIENT-SIDE DEBUG ONLY — never affects the chosen move. */
export type CandidateTrace = {
    /** Human-readable move label (see `describeMove`). */
    label: string;
    move: Move;
    /** Times this root move was visited (the selection criterion). */
    visits: number;
    /** Mean stored reward in [0, 1], from the bot's perspective. */
    meanReward: number;
    /** Mean accumulated material margin (bot perspective), the saturation-proof
     *  tie-break (issue #138). Negative/low here next to a near-equal
     *  `meanReward` is the signature of a move that throws material away for no
     *  change in outcome — e.g. a suicidal chump attack. */
    meanMargin: number;
    /** The one-ply reward of this candidate (issue #9045): `policyValue` of
     *  the position right after the move, through `rewardFromValue` — the
     *  reading the Root Heuristic Share blends into the verdict. Absent when
     *  the root kept no memoized policy value for the edge. */
    oneplyReward?: number;
    /** The blended root score every root rule read for this candidate
     *  (issue #9045): `(1 − λ) · meanReward + λ · oneplyReward`, λ the
     *  `rootHeuristicShare` or the starved floor when higher; equals
     *  `meanReward` when `oneplyReward` is absent. The verdict is read from
     *  THIS number — `meanReward` alone no longer ranks the candidates. */
    score: number;
    /** What `score` is made of, in the same units, summing to it (issue
     *  #15005): the rollouts' share, the one-ply reading's, and the
     *  Playbook's term — 0 unless a variant scores the proposal
     *  (`playbookScoreTermOf`). Set by every search; absent only on a trace
     *  built outside one. */
    scoreParts?: { playouts: number; position: number; playbook: number };
    /** ISMCTS availability count. */
    avail: number;
    /** Breakdown of the position this move leads to once its spell/ability has
     *  resolved, from the bot's perspective. The diagnostic field: two target
     *  choices whose `hand`/`power` terms are identical reveal an effect the
     *  search never simulated. When `unavailable` is true this is the
     *  UN-resolved root position instead (the probe couldn't apply the move —
     *  see `unavailable`). */
    eval: PositionBreakdown;
    /** True when `buildTrace` could not re-apply this edge's move to the root
     *  world (issue #1516): `rootMoveFor` falls back to the edge's
     *  determinization-captured move when its key no longer resolves against
     *  the root world, and that fallback can carry instance ids the root
     *  world doesn't have (e.g. an opponent-priority choice edge — the
     *  out-of-scope stable-key gap noted on issue #1516). Applying it then
     *  throws. `eval` is a fallback (the unresolved root position) rather than
     *  the real outcome — treat this candidate's `eval` as uninformative. */
    unavailable?: boolean;
};

/** The tree-selection rule on the ordinary action space. */
export type SelectionRule = "puct" | "ucb1";

/** What the Brain considered for a single decision. A read-only by-product of
 *  one `search`; building it neither consumes the search RNG nor changes the
 *  chosen move. Stays on the client (worker → main thread), never persisted. */
export type DecisionTrace = {
    botId: string;
    /** Label of the move the search ultimately chose. */
    chosen: string;
    /** Iterations actually completed before the loop stopped (renamed from
     *  the old bare `iterations` field, issue #2682 — `iterationsCompleted`
     *  reads unambiguously next to `iterationsRequested`, and the old name
     *  invited exactly the "well obviously it ran the whole budget" reading
     *  that turned out to be false in a real game: the wall clock, not the
     *  iteration cap, is usually what stops `medium`). */
    iterationsCompleted: number;
    /** The budget's target iteration count (`SearchBudget.iterations`, or the
     *  completed count itself when the budget left `iterations` unset). */
    iterationsRequested: number;
    /** Root visits KEPT from the Bot's previous consult (issue #10470): the
     *  visits of the subtree the game moved into, which the search continued
     *  from instead of an empty tree. 0 on a fresh tree. The budget counts
     *  root visits, so a decision that kept 200 of 400 ran 200 iterations.
     *  What tells a bug report a decision on a kept tree from one on a fresh
     *  tree: only the second reproduces from its board, seed and budget
     *  alone. Set by every search; absent only on a trace built outside one. */
    iterationsKept?: number;
    /** `SearchStats.iterationsAdded`: root visits on top of the budget. */
    iterationsAdded?: number;
    /** Pondering since the previous consult (issue #10472, ADR 0185
     *  Amendment I): the iterations the Worker grew while the human decided,
     *  the root visits of THIS decision that came from them (a part of
     *  `iterationsKept`), and the wall-clock time it pondered. Absent when
     *  nothing was pondered. A decision with pondered visits depends on how
     *  long the human took: it does not replay from its board alone. */
    ponder?: PonderStats;
    /** Wall-clock milliseconds the search loop actually took. */
    elapsedMs: number;
    /** Which bound ended the loop. */
    stoppedBy: SearchStopReason;
    /** The cap passed mid-iteration and the rollout in flight stopped on it
     *  (issue #10408, `RolloutDeadline`); absent otherwise. */
    rolloutCutByClock?: true;
    /** WHICH root rule settled the pick (issue #3388) — the same
     *  `RootDecisionMechanism` the decision-telemetry sink records, surfaced on
     *  the artifact a human actually reads. `"mean-reward"` / `"material-tiebreak"`
     *  mean the search's own argmax decided; anything else names the tie-break
     *  that OVERRODE it, which is the question a trace showing a higher-margin,
     *  higher-visit candidate losing cannot otherwise answer. */
    mechanism: RootDecisionMechanism;
    /** Which rule walked the ordinary action space (issue #8700): `"puct"` is
     *  the live one, `"ucb1"` the `actionPriors: null` control arm. Set by every
     *  search; absent only on a trace built outside one. */
    selectionRule?: SelectionRule;
    /** The best root score (`CandidateTrace.score`) among the moves the pick
     *  was read over, the visit band's: what any other move had to reach
     *  (issue #14280). Set by every search; absent only on a trace built
     *  outside one. */
    bestScore?: number;
    /** Every root candidate weighed, most-visited first. */
    candidates: CandidateTrace[];
    /** Issue #2265 — the announced mode combinations whose moves the root
     *  enumeration cut at `modeCombinationBudget`: which card, which
     *  combination, how many moves survived and how many were refused. Absent
     *  when nothing was cut, so an untruncated decision's trace is unchanged. */
    truncations?: ModeCombinationTruncation[];
    /** Candidates the rollout's default policy probed during this search's
     *  iterations (issue #10321): each one a clone, an applied move and an
     *  evaluation — where a late board's iteration spends most of its time.
     *  `rolloutProbes / iterationsCompleted` is what the board cost per
     *  iteration, `elapsedMs / rolloutProbes` what the machine made of it.
     *  Set by every search; absent only on a trace built outside one. */
    rolloutProbes?: number;
    /** What the Playbook proposed for this decision (ADR 0187 Decision 2).
     *  Absent when no Playbook was consulted — the absent one, a forced
     *  move. */
    playbook?: PlaybookTrace;
};

/** The DecisionTrace's account of one Playbook consultation: what was
 *  proposed, how near the nearest entry sat, the entries behind the
 *  proposal and whether the Bot played it. */
export type PlaybookTrace = {
    kind: PlaybookKind;
    /** `EvalWeights.playbookRootWeight` the search ran with — the pull at
     *  full confidence; 0 is a reading with no steering. */
    weight: number;
    /** The answer's confidence in the proposal (contract 3); `null` with no
     *  proposal. */
    confidence: number | null;
    /** The proposal's pull in [0, 1] off the store's fitted curve; the root
     *  term weighs `weight · pull`. `null` with no proposal. */
    pull: number | null;
    /** The root visits the pull bought (`Edge.pulledVisits`); absent when
     *  nothing pulled. */
    boughtVisits?: number;
    /** Label of the proposed move (`describeMove`), `null` when the
     *  Playbook proposed nothing. */
    proposal: string | null;
    /** L1 to the nearest entry read; `null` with no proposal. */
    nearestDistance: number | null;
    /** The entries supporting the proposal, nearest first. */
    entries: PlaybookSupport[];
    /** The proposal was the move made. */
    followed: boolean;
    /** Set when the Playbook was asked and could not answer (issue #11341):
     *  the Bot played as it would have without it. */
    absence?: PlaybookAbsence;
    /** Set when the Playbook refused the question: its store holds no entry
     *  at any of these move kinds (issue #12049). */
    uncovered?: string[];
    /** How long asking took before the search, in ms — the time the
     *  search's budget gave up for it (issue #11341). Remote only. */
    ms?: number;
    /** Set when the proposal is the Playbook Policy's (issue #13809):
     *  `proposal` and `pull` are then the Policy's, `entries`,
     *  `nearestDistance` and `confidence` the likeness reading's of the
     *  Policy's move, and this the rest of the likeness reading beside it,
     *  which pulls nothing. */
    policy?: {
        /** The Policy's top score less its second; 0 on a tie. */
        margin: number;
        /** The moves the Policy scored right below its proposal, best first:
         *  label, and the proposal's score less theirs (issue #15005). */
        runnersUp: { label: string; margin: number }[];
        /** Label of the move the likeness reading proposes, `null` when it
         *  proposes none. */
        likeness: string | null;
        /** The likeness reading's confidence in its own proposal; `null`
         *  with none. */
        likenessConfidence: number | null;
    };
};

/** Resolve `state`'s stack to a stable point so a one-shot eval breakdown
 *  reflects the position AFTER the bot's spell/ability resolves (not the instant
 *  it hits the stack).
 *
 *  It used to STOP at a mid-resolution choice, and that is the whole of issue
 *  #3194: a mode that takes no target and does all its work through
 *  resolution-time choices then probed on a state where its spell was still on
 *  the stack, so every caller below — the resolved-payoff term of the
 *  cast-variant ranking, the extra-turn credit, the wasted-mana hold, the trace
 *  breakdown — measured the COST of casting and none of the effect, and the
 *  variant was compared against siblings measured after a full resolution.
 *
 *  So a choice the MOVER itself owns is now answered rather than stopped at:
 *  the branches are the ones the search would consider at that choice node
 *  (`choiceCandidates`), each is settled recursively, and the one that leaves
 *  `moverId` with the best material margin is taken — the mover is the player
 *  who will make that choice, so its best branch is the outcome the
 *  announcement actually reaches. Bounded twice (`MAX_CHOICE_DEPTH` and the
 *  shared `MAX_CHOICE_BRANCH_WORK` budget), deterministic (candidate order,
 *  first-wins on ties), and unchanged for a choice owned by anyone ELSE — the
 *  opponent's answer is not the mover's to assume.
 *
 *  Without `moverId` the old stop-at-any-choice behaviour is kept verbatim.
 *  Returns the settled state, which may be a BRANCH rather than the argument;
 *  callers own their clone and must use the return value.
 *
 *  Exported (like `blockDeltaOf` and `buildTrace`) as a named seam: whether the
 *  probe resolves THROUGH a choice or stops at it is the whole of issue #3194,
 *  and a test that can only observe it through a whole search would be pinning
 *  rollout noise instead of the mechanism. */
export function settleStackForBreakdown(
    state: GameState,
    moverId?: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    depth = 0,
    budget: { left: number } = { left: MAX_CHOICE_BRANCH_WORK },
    floorDepth = 0,
    report?: { complete: boolean },
    answerOpponent = false
): GameState {
    // Nothing owed: no clone, no work, byte-identical state back. This is the
    // overwhelmingly common case (every position that is not mid-resolution)
    // and it is what keeps the snapshot below off the hot path.
    if (!settleHasWork(state, floorDepth)) {
        if (report) report.complete = true;
        return state;
    }
    // Issue #3388 — the snapshot the BAIL path returns. A settle that cannot
    // finish leaves a state where the announcement's early Ops have been
    // applied and its LATER, paying Ops have not (the body is on the
    // battlefield, the sacrifice that pays for it has not happened), and every
    // caller below feeds what it gets straight to `evaluate`/`materialMargin`.
    // Scoring that partial state is strictly worse information than scoring the
    // un-resolved announcement: it is the announced cost with the payoff
    // deleted, which is precisely how a cast that pays reads as a blank card.
    // So a bail returns the position as it was AT ENTRY — the documented
    // pre-#3194 fallback, which `bestSettledBranch` already took for a
    // null branch and the loop below silently did not.
    //
    // AT ENTRY is the exact limit, and it is worth stating (PR review finding
    // A1): this rewinds the SETTLE's own work, never the caller's. `policyValue`
    // resolves the top of the stack before it settles, and a rollout probing a
    // `resolution-choice` has already advanced the interpreter past the choice
    // in `applyMoveInSearch`, so a bail there still hands back a state one Op
    // into a resolution — the body on the battlefield, the sacrifice unrun.
    // Unchanged from before this issue, and not closable from inside here: the
    // caller owns the clone and the move that half-applied it.
    const before = cloneGameState(state);
    const settled = settleFrom(
        state,
        moverId,
        weights,
        depth,
        budget,
        floorDepth,
        answerOpponent
    );
    if (report) report.complete = settled.complete;
    return settled.complete ? settled.state : before;
}

/** Is anything still owed to the resolution being settled?
 *
 *  Three kinds of owed work, and reading only the first is issue #3388: a stack
 *  item above the floor, a queued player CHOICE, or a half-made announcement
 *  (`pendingTarget` / `pendingCast` / `pendingActivation`). A choice does NOT
 *  imply a non-empty stack — CR 603.3b puts a simultaneous-trigger batch's
 *  ORDERING question to the player BEFORE the triggers go on the stack, so the
 *  sacrifice at the end of a cheat-into-play resolution empties the stack and
 *  immediately raises a `trigger-order` choice with `stack.length === 0`. A loop
 *  conditioned on the stack alone exits right there, and the triggers it exits
 *  on are the entire payoff of the line (three 5/5 tokens off a dies trigger),
 *  so the probe reads the spell as resolving to NOTHING.
 *
 *  The third arm exists so this predicate and `settleFrom` agree on the word
 *  "complete": the loop treats a half-made announcement as a bail, and without
 *  it the entry point's early-out would answer `complete: true` for the same
 *  state (PR review finding A3).
 *
 *  The choice arm is FLOOR-BLIND, deliberately. A trigger batch raised as the
 *  stack empties legitimately sits AT the floor, so the floor cannot gate it by
 *  depth. Every caller passes `floorDepth: 0` but two, both in
 *  `policyProbeState`: settling an answered spell copy down to the copy's
 *  depth, and settling a response down to its announcement's depth (issue
 *  #10992). Each enters with no choice queued, so every choice that settle
 *  meets was raised by an item above the floor resolving. */
function settleHasWork(state: GameState, floorDepth: number): boolean {
    return (
        state.stack.length > floorDepth ||
        (state.pendingChoices?.length ?? 0) > 0 ||
        !!state.pendingTarget ||
        !!state.pendingCast ||
        !!state.pendingActivation
    );
}

/** The settle proper: mutates `state`, and says whether it got to the end.
 *
 *  `complete` is the load-bearing half. `false` means the resolution was left
 *  PART-APPLIED — the depth cap, the branch-work budget, a choice owned by
 *  someone else, an answer kind no generator could build, or a throw — and a
 *  part-applied state is not a position: it is the cost of an announcement
 *  with its payoff still queued. Only `settleStackForBreakdown` may hand a
 *  state to a caller, and it hands back the snapshot when this is `false`. */
function settleFrom(
    state: GameState,
    moverId: string | undefined,
    weights: EvalWeights,
    depth: number,
    budget: { left: number },
    floorDepth: number,
    answerOpponent: boolean
): { state: GameState; complete: boolean } {
    let guard = 0;
    while (guard++ < 16) {
        if (state.pendingCast || state.pendingActivation) {
            return { state, complete: false };
        }
        if (state.pendingTarget) {
            // Issue #4758 — CR 603.3d: a triggered ability's targets are
            // chosen as it goes on the stack, by its controller. When that is
            // the MOVER, the announcement is one of the mover's own answers,
            // like a resolution-time choice (#3194), and the ETB it announces
            // is the whole of what a creature's cast buys: stopping here
            // scored the body without the removal it brings. CR 707.10c is the
            // same answer: a storm copy's "you may choose new targets" is
            // raised at the mover as the copy is made (CR 702.40a), and
            // bailing there left every copy unresolved, so a storm kill read
            // as one copy's worth. Whatever `raisedPendingTargetOwedBy` hands
            // the mover is answered; the opponent's selection, or a half-made
            // cast or activation, still bails.
            if (
                !moverId ||
                !raisedPendingTargetOwedBy(state, moverId) ||
                depth >= MAX_CHOICE_DEPTH
            ) {
                return { state, complete: false };
            }
            const best = bestSettledBranch(
                state,
                moverId,
                enumerateRaisedTargetMoves(state, moverId),
                weights,
                depth,
                budget,
                floorDepth,
                moverId,
                answerOpponent
            );
            if (!best) return { state, complete: false };
            return { state: best, complete: true };
        }
        const head = state.pendingChoices?.[0];
        if (head) {
            // Issue #4896 — a choice the OPPONENT owns is answered only when
            // the caller asks for it (`answerOpponent`, the 1-ply policy
            // probe), and then with the candidate WORST for the mover
            // (`bestSettledBranch` negates the margin for a chooser that is
            // not the mover): an edict's sacrifice or a discard the opponent
            // picks is part of what the announcement buys, and the adversarial
            // answer is a lower bound on it, never a guess in the mover's
            // favour. Every other caller keeps the stop: the opponent's answer
            // is not the mover's to assume there.
            if (
                !moverId ||
                (head.playerId !== moverId && !answerOpponent) ||
                depth >= MAX_CHOICE_DEPTH
            ) {
                return { state, complete: false };
            }
            const best = bestSettledBranch(
                state,
                moverId,
                // The in-tree candidates, else the forced answer to a choice
                // with no in-tree node (`settleAnswers`). Issue #13303 — the
                // MOVER's own choice takes the forced answer too, not only
                // the policy probe's: it is the answer the tree walk and every
                // rollout already give it (`advanceToDecision`), and stopping
                // there handed the cast-variant ranking an announcement's
                // cost with its payoff deleted.
                settleAnswers(state, head),
                weights,
                depth,
                budget,
                floorDepth,
                head.playerId,
                answerOpponent
            );
            if (!best) return { state, complete: false };
            return { state: best, complete: true };
        }
        // Issue #3293 — `floorDepth` bounds the settle to the items ABOVE a
        // given stack depth: the resolution that suspended, plus whatever it
        // puts on the stack on the way out (a dies trigger the sacrifice
        // fires), and never the announcements that were already underneath it.
        // Without the bound this drains the whole stack, so a probe finishing
        // the mover's own suspended ability would go on to resolve the
        // OPPONENT's spell sitting below — measured on Mother of Runes
        // activating under a Lightning Bolt: the activation branch had the Bolt
        // resolved against it while the `pass` branch (which suspends nothing,
        // so never settles at all) did not, and the policy then ranked `pass`
        // strictly above an activation it must be neutral on
        // (`activationTiming.bot.test.ts`, issue #1890). Zero — the default and
        // every pre-existing caller — is the old drain-the-stack behaviour.
        //
        // Reaching the floor with no choice queued is the SUCCESS exit: every
        // item this resolution put on the stack has resolved.
        if (state.stack.length <= floorDepth) return { state, complete: true };
        resolveTopOfStack(state);
        checkStateBasedActions(state);
    }
    // The iteration guard is a runaway bound, not an exit: a resolution still
    // owing work after 16 steps is unfinished like any other bail.
    return { state, complete: !settleHasWork(state, floorDepth) };
}

/** The settled branch of the mover's pending answer — the head choice's
 *  candidates, or the legal selections of a trigger's announcement-time
 *  targets (issue #4758) — that leaves `moverId` best off, or
 *  `null` when none could be COMPLETELY settled (an unsupported answer kind, a
 *  throw, an exhausted work budget, or a branch that bails deeper down) — in
 *  which case the caller keeps the un-resolved state, exactly as before issue
 *  #3194.
 *
 *  A branch that bailed is skipped rather than scored (issue #3388). The argmax
 *  is over MATERIAL MARGIN, and a part-settled branch's margin is measured on a
 *  different quantity from a settled sibling's — the announcement's cost with
 *  its payoff still queued — so mixing the two makes the max fall to whichever
 *  branch happened to stop earliest. That is the same all-or-nothing argument
 *  the budget check below has always made, applied to the other way a branch
 *  can fail to finish. */
function bestSettledBranch(
    state: GameState,
    moverId: string,
    answers: readonly Move[],
    weights: EvalWeights,
    depth: number,
    budget: { left: number },
    floorDepth: number,
    chooser: string,
    answerOpponent: boolean
): GameState | null {
    // The chooser picks the branch best for ITSELF: the mover's own answer
    // maximises the mover's margin, an opponent's answer minimises it
    // (issue #4896 — two-player margins are zero-sum in sign).
    const sign = chooser === moverId ? 1 : -1;
    let best: GameState | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < answers.length; i++) {
        const answer = answers[i];
        // All-or-nothing on the budget (never `break` with a partial argmax):
        // a later sibling that got no budget would be scored on its UNSETTLED
        // state, and the max would then be taken over unlike quantities,
        // biased toward whichever candidates the order happened to reach
        // first. Answering `null` keeps the caller on the un-resolved state,
        // which is at least one consistent measurement.
        if (budget.left-- <= 0) return null;
        const branch = cloneGameState(state);
        let settled: { state: GameState; complete: boolean };
        try {
            applyMoveInSearch(branch, chooser, answer);
            settled = settleFrom(
                branch,
                moverId,
                weights,
                depth + 1,
                budget,
                floorDepth,
                answerOpponent
            );
        } catch {
            // An opponent's answer the settle cannot finish may be its WORST
            // one for the mover; skipping it would bound the announcement from
            // above, not below. Stop instead, as before issue #4896.
            if (sign < 0) return null;
            continue;
        }
        if (!settled.complete) {
            if (sign < 0) return null;
            continue;
        }
        const score = sign * materialMargin(settled.state, moverId, weights);
        if (score > bestScore) {
            bestScore = score;
            best = settled.state;
        }
    }
    return best;
}

/** Build the DecisionTrace from the grown tree. Each candidate's eval breakdown
 *  re-applies the root move on a fresh clone of `rootState` and settles the
 *  stack — O(root children) clones, once, after the search has finished.
 *  Exported (like `blockDeltaOf`) as a named seam so the stale-fallback guard
 *  (issue #1516) is unit-testable against a hand-built tree, without needing a
 *  real search to land on the exact determinization mismatch. */
export function buildTrace(
    root: Node,
    rootState: GameState,
    botId: string,
    stats: SearchStats,
    chosen: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    mechanism: RootDecisionMechanism = "mean-reward",
    // The scorer the verdict was read with (issue #9045) — `runSearchWithTrace`
    // hands over the one `selectRootMove` built (starvedness included); a
    // trace built outside a search reads the unstarved blend.
    scorer: RootScorer = makeRootScorer(root, weights)
): DecisionTrace {
    const candidates: CandidateTrace[] = [];
    root.children.forEach((edge) => {
        // Same re-resolution the real pick uses (`rootMoveFor`): the stored move
        // may name instances from the determinization that opened the edge, and
        // applying those to the root world would probe (or label) a position the
        // bot could not actually reach.
        const move = rootMoveFor(edge, rootState);
        // Guard parity with the sibling probe (`botExtraTurnGrantDelta`, issue
        // #1516): `rootMoveFor` can still fall back to `edge.move` — captured in
        // a DIFFERENT determinization — when the edge's key no longer resolves
        // against the root world (e.g. an opponent-priority choice edge, the
        // stable-key gap noted out-of-scope on issue #1516). Applying such a
        // move here can throw (a pending-choice submit naming ids the root
        // world doesn't have). This trace is a client-side debug by-product of
        // an ALREADY-SUCCESSFUL search — it must never throw while reporting
        // it, so tolerate the probe failing and mark the edge `unavailable`
        // instead of letting the exception escape `searchWithTrace`.
        let probe = rootState;
        let unavailable = false;
        try {
            probe = cloneGameState(rootState);
            applyMoveInSearch(probe, botId, move);
            probe = settleStackForBreakdown(probe, botId, weights);
        } catch {
            probe = rootState;
            unavailable = true;
        }
        const oneplyReward = scorer.oneply(edge);
        candidates.push({
            label: describeMove(move, rootState),
            move,
            visits: edge.visits,
            meanReward: edge.visits > 0 ? edge.totalReward / edge.visits : 0,
            meanMargin: edge.visits > 0 ? edge.totalMargin / edge.visits : 0,
            ...(oneplyReward === undefined ? {} : { oneplyReward }),
            score: edge.visits > 0 ? scorer.mean(edge) : (oneplyReward ?? 0),
            scoreParts: scorePartsOf(edge, scorer),
            avail: edge.avail,
            eval: evaluateBreakdown(probe, botId, weights),
            ...(unavailable ? { unavailable: true } : {}),
        });
    });
    candidates.sort(
        (a, b) => b.visits - a.visits || b.meanReward - a.meanReward
    );
    return {
        botId,
        chosen: describeMove(chosen, rootState),
        iterationsCompleted: stats.iterationsCompleted,
        iterationsRequested: stats.iterationsRequested,
        ...(stats.iterationsKept === undefined
            ? {}
            : { iterationsKept: stats.iterationsKept }),
        ...(stats.iterationsAdded === undefined
            ? {}
            : { iterationsAdded: stats.iterationsAdded }),
        elapsedMs: stats.elapsedMs,
        stoppedBy: stats.stoppedBy,
        ...(stats.rolloutCutByClock ? { rolloutCutByClock: true } : {}),
        mechanism,
        candidates,
    };
}

// `weights.visitTol` (issue #2683, was the module const `VISIT_TOL`): fraction
// of the top visit count within which two root moves count as "equally
// explored" (issue #138). UCB1's exploration term keeps near-equal candidates
// within a few percent of each other in visits, so the single most-visited
// move is effectively decided by rollout noise — which let a suicidal chump
// attack tie "no attacks". Among candidates this close in visits, the robust
// pick is the higher mean reward, where the (now non-saturating) material
// signal lives. Reduces to plain most-visited when one move is clearly
// dominant (the lethal/response cases keep their pick).
//
// `weights.outcomeEps` (was `OUTCOME_EPS`): two root moves count as the same
// OUTCOME when their mean rewards are within this band — they win/lose/stall
// about as often. Sits below the reward reserved per material point so a
// genuine win-probability difference still wins, while outcome-equal
// candidates fall through to the material tie-break.

/** Robust root selection (issue #138). UCB1 keeps near-equal candidates within a
 *  few percent of each other in visits, so picking the single most-visited move
 *  is decided by rollout noise. Instead: among moves within `VISIT_TOL` of the
 *  top visit count, keep those whose mean reward is within `OUTCOME_EPS` of the
 *  best (the outcome-equal set), then choose the one with the most surviving
 *  material (`totalMargin`). Outcome dominates; material — which never saturates
 *  — breaks the tie a free chump attack would otherwise win on noise. */
/** A declared attack that gains NOTHING: every attacker is fully absorbed (no
 *  blocker dies) and no damage reaches the defender's life, poison counters or
 *  attacked planeswalkers. From a player's view
 *  there is no reason to make such an attack even with no risk of losing the
 *  attacker — a creature that attacks without vigilance taps out of defence, so a
 *  neutral attack is already a tempo loss (the only upside, bluffing a trick for
 *  free damage, the bot cannot represent). The check reuses `predictCombatOutcome`
 *  — the same sensible-defender prediction the leaf eval uses — on the post-attack
 *  state. `declare-attackers` is the active player's move (CR 508.1). */
export function isWastefulAttack(state: GameState, move: Move): boolean {
    if (move.kind !== "declare-attackers" || move.attackerIds.length === 0) {
        return false;
    }
    const attackerId = state.activePlayerId;
    const defender = state.players.find((p) => p.id !== attackerId);
    if (!defender) return false;
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, attackerId, move);
    const outcome = predictCombatOutcome(probe, attackerId, defender.id);
    return (
        outcome.deadBlockerIds.length === 0 &&
        outcome.faceDamage === 0 &&
        outcome.facePoison === 0 &&
        // CR 510.1b — loyalty removed from an attacked planeswalker is a gain
        // of its own, never counted as damage to the player.
        Object.values(outcome.walkerDamage).every((d) => d === 0)
    );
}

/** Whether `move` is the EMPTY block declaration — the defender declining to
 *  block at all (CR 509.1: declaring no blockers is a legal declaration, not
 *  the absence of one). Structural, no card knowledge: the null baseline every
 *  `blockDeltaOf` reading is measured against. */
export function isEmptyBlockDeclaration(move: Move): boolean {
    return move.kind === "declare-blockers" && move.assignments.length === 0;
}

/** The defender's value of a specific declared block, from `botId`'s view: the
 *  `declaredBlockDelta` of the post-block state (kills gained − blockers lost −
 *  face taken, minus the cautious-block discount). The principled measure of a
 *  block's worth — a clean kill scores highest, a dominated over-commit (a double
 *  chump that loses two creatures to kill nothing) lowest. `declare-blockers` is
 *  the defender's move, i.e. `botId` itself at this decision.
 *
 *  Plus `lethalUnblockedDelta` (issue #1489), folded in HERE rather than inside
 *  `declaredBlockDelta`: this tie-break is the seam the term was measured
 *  against (the linear, lethality-blind life clause rates "take it and die"
 *  ABOVE "chump and live"), but `policyValue` above sums `evaluate` — which
 *  already carries the term — with `declaredBlockDelta`, so folding it into the
 *  latter would show the rollout default policy ±2·WIN_SCORE. Two seams, one
 *  count each. Exactly zero off-pattern, so every non-lethal block is ranked
 *  exactly as before.
 *
 *  Exported as a named seam so the tie-break lens is unit-testable in isolation. */
export function blockDeltaOf(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): number {
    if (move.kind !== "declare-blockers") return -Infinity;
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, botId, move);
    return (
        declaredBlockDelta(probe, botId, weights) +
        lethalUnblockedDelta(probe, botId, weights)
    );
}

/** The axes of a declared block's exchange the dominance comparison reads:
 *  the attackers it kills, the blocker value it loses, and what still reaches
 *  the defending player. */
export type BlockExchange = {
    killed: ReadonlySet<string>;
    lostValue: number;
    faceDamage: number;
    facePoison: number;
    /** CR 510.1b — damage still reaching attacked planeswalkers, all summed. */
    walkerDamage: number;
};

/** `move`'s declared exchange read off `state` (`declaredBlockOutcome`, the
 *  same arithmetic `declaredBlockDelta` prices), the lost blockers valued as
 *  `declaredBlockDelta` values them. `null` for a move that is not a block
 *  declaration. */
export function blockExchangeOf(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): BlockExchange | null {
    if (move.kind !== "declare-blockers") return null;
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, botId, move);
    const outcome = declaredBlockOutcome(probe);
    if (!outcome) return null;
    return {
        killed: new Set(outcome.deadAttackers.map((c) => c.id)),
        lostValue: outcome.deadBlockers.reduce(
            (sum, c) =>
                sum +
                evaluateCreature(
                    probe,
                    c,
                    weights.latent,
                    outcome.pass,
                    weights
                ),
            0
        ),
        faceDamage: outcome.faceDamage,
        facePoison: outcome.facePoison,
        walkerDamage: Object.values(outcome.walkerDamage).reduce(
            (sum, d) => sum + d,
            0
        ),
    };
}

/** Whether exchange `a` is no worse than `b` on every axis — it kills every
 *  attacker `b` kills, lets through no more damage or poison, loses no more
 *  blocker value — and strictly better on at least one. Throwing a 4/4 in
 *  front of a 6/6 is dominated by throwing a 1/1 there: both kill nothing and
 *  stop the same damage, one loses less. */
export function blockOutcomeDominates(
    a: BlockExchange,
    b: BlockExchange
): boolean {
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const id of b.killed) if (!a.killed.has(id)) return false;
    // Values are float sums in assignment order: equal within a rounding ulp.
    const VALUE_EPS = 1e-6;
    if (
        a.faceDamage > b.faceDamage ||
        a.facePoison > b.facePoison ||
        a.walkerDamage > b.walkerDamage ||
        a.lostValue > b.lostValue + VALUE_EPS
    ) {
        return false;
    }
    return (
        a.killed.size > b.killed.size ||
        a.faceDamage < b.faceDamage ||
        a.facePoison < b.facePoison ||
        a.walkerDamage < b.walkerDamage ||
        a.lostValue < b.lostValue - VALUE_EPS
    );
}

// --- Block quality under the opponent model (issue #2876) ------------------
//
// `blockDeltaOf` above is a pure reading of whatever state it is handed, and
// its `cautiousBlockPenalty` term (evaluate.ts, ADR 0021) asks the ATTACKER's
// hand what it could cast this combat. That makes the state it is handed a
// correctness question, not a convenience: `selectRootMove`'s block-quality
// tie-break used to hand it the REAL root position, which on the wire carries
// opaque placeholders for the opponent's hand (`determinize.ts`'s production
// note). Every hidden-information improvement the search has — the imagined
// hand, the Unseen Remainder, Deck Knowledge (issue #2789) — is produced by
// `determinize` and consumed by the tree and the rollouts; a tie-break reading
// the root position instead sees an attacker holding NOTHING castable, so it
// weighs a block as if no trick existed and the Brain blocks into the pump its
// own opponent model had every means to predict. (The attack side never had
// this gap: an attack root leaves the decision to the tree, which does see the
// sampled worlds — the #2789 blade pair says so in as many words.)
//
// The fix is a lens, not a new sampler: `determinize` is already correct and
// unchanged, and the gap is the consumer. The tie-break asks this lens for a
// move's block delta and gets the MEAN over `BLOCK_WORLD_SAMPLES` determinized
// worlds — the same worlds, from the same sampler, with the same deck
// knowledge the search itself was handed. A trick the opponent model says is
// there is priced in every world and moves the mean by the full penalty; one
// it merely admits is priced in the fraction of worlds that deal it, which is
// exactly the hedge `blockCautionFraction` is documented to be.
//
// DETERMINISM (ADR 0070 §2). The worlds come from a SEPARATE stream,
// `makeRng(seed ^ BLOCK_LENS_SEED_SALT)`, never the search's own `rng`.
// Drawing from the search stream would shift every later determinization and
// silently re-roll every existing blade entry; a derived stream keeps a fixed
// seed reproducible while leaving every off-pattern decision byte-identical to
// what it was before this slice.
//
// COST, and its SHAPE. The determinizations are amortised once per decision;
// what is paid per CONTENDER block edge is `weights.blockWorldSamples` calls
// to `blockDeltaOf` instead of one. MEASURED on this machine, per decision, at
// a 400-iteration budget: the blade pair's board (2 candidate declarations)
// costs 1.6 ms against a 433 ms decision, 0.4%; a deliberately wide board (4
// attackers into 4 blockers, 64 enumerated declarations, EVERY one asked)
// costs 54.8 ms against 547 ms, 10.0% — 11.9x the 4.6 ms the pre-#2876 root
// pass paid over the same 64. Off-pattern it is exactly zero: the worlds are
// built LAZILY, on the first move the lens is asked about, and each move's
// mean is memoised by `moveKey`, so every non-combat root — and every block
// root the search settles before the tie-break — allocates no world at all.

/** Salt for the lens's derived RNG stream — any fixed constant works; what
 *  matters is that it is NOT the search's stream (see the note above). */
const BLOCK_LENS_SEED_SALT = 0x2876;

/** The block-quality tie-break's reading of a candidate block. */
export type BlockDeltaLens = (move: Move) => number;

/** Build a `blockDeltaOf` lens that reads DETERMINIZED worlds rather than the
 *  root position (issue #2876). Pure apart from its own memo; the returned
 *  closure is single-decision-scoped, so the memo can never outlive the
 *  position the worlds were sampled from.
 *
 *  Exported as a named seam so the lens is unit-testable without driving a
 *  full search — and so a test can prove the mean MOVES when the opponent
 *  model changes, which is the whole property this slice adds. */
export function makeBlockDeltaLens(
    rootState: GameState,
    botId: string,
    seed: number,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    deckKnowledge?: DeckKnowledgeBySeat,
    // The ladder's information-REMOVAL arm (issue #2791). `iterate` hands it
    // to `determinize` for the tree's worlds, and the lens MUST sample under
    // the same model: a `blind` variant whose block tie-break kept sampling
    // informed worlds would stop being blind at exactly the seam this lens
    // makes decisive, and every informed-vs-blind number measured through it
    // would be contaminated.
    opponentModel: OpponentModel | null = null
): BlockDeltaLens {
    let worlds: GameState[] | null = null;
    const memo = new Map<string, number>();
    return (move: Move): number => {
        const key = moveKey(move);
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
        if (!worlds) {
            const rng = makeRng(seed ^ BLOCK_LENS_SEED_SALT);
            worlds = Array.from({ length: weights.blockWorldSamples }, (_, k) =>
                determinize(
                    rootState,
                    botId,
                    rng,
                    deckKnowledge,
                    worldOpponentModel(opponentModel, k)
                )
            );
        }
        const mean =
            worlds.reduce(
                (sum, world) => sum + blockDeltaOf(world, move, botId, weights),
                0
            ) / worlds.length;
        memo.set(key, mean);
        return mean;
    };
}

// --- Extra-turn structural credit (issue #244) -----------------------------
// An extra turn's value is "washed out" of the rollout: ADR 0015 terminates
// each rollout at the bot's next precombat main phase, and the `extraTurns` queue
// (CR 500.7) is popped at that very turn crossing (phases.ts) — so the granted
// turn is never played out, and a leaf-eval term keyed on `extraTurns` would
// read an already-emptied queue. The value therefore never reaches the root
// edge's mean reward, and the move is BOTH low-reward and under-visited.
//
// Mirror the combat-eval-washed fix: encode the missing value as a STRUCTURAL
// credit at root selection (like the wasteful-attack / hold-trick tie-breaks),
// not a leaf-eval term. The credit is keyed on the EFFECT — a move whose
// resolution adds the bot to `extraTurns` — NOT on a per-card list, so it
// generalises to every legally-castable extra-turn source (Time Walk, Temporal
// Manipulation, …) rather than being the Forge-style per-card valuation we
// rejected. (Activated-ability extra turns, e.g. Time Vault, are out of reach
// here: `applyMoveInSearch` does not put an activated ability's effect on the
// stack, so the probe below sees no grant — a known search-model limit.)
//
// Magnitude is a material-units (ADR 0018) estimate of what an extra turn buys:
// a drawn card + a fresh untap/main phase of tempo + an extra combat. Mapped
// through the SAME open-band transform `rewardFromValue` uses, so the credit
// adds to a stored mean reward (the [0,1] band) on a consistent scale. Tuned
// with the self-play harness (issue #244). `weights.extraTurnValue` (issue
// #2683, was the module const `EXTRA_TURN_VALUE`): ≈ draw (150) + untap/main
// tempo (50) + combat (150).

/** How many extra turns `move` grants `botId` once it resolves (0 if none).
 *  Effect-keyed: clones `state`, applies the move, settles the stack (the same
 *  proven probe `buildTrace` uses), and measures the growth of `botId`'s entries
 *  in `extraTurns` (CR 500.7). Reads the resolved effect, not the card identity,
 *  so it covers any extra-turn spell without a per-card table. */
function botExtraTurnGrantDelta(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): number {
    // Only a resolving spell can add to `extraTurns` in the search effect model.
    if (move.kind !== "cast-spell") return 0;
    const before = (state.extraTurns ?? []).filter((id) => id === botId).length;
    const probe = cloneGameState(state);
    let settled: GameState;
    // Defensive: this probe runs on EVERY root edge during selection. Casting and
    // resolving an arbitrary spell on the clone can throw (e.g. a targeted spell
    // whose move carries no usable target). A throw means no extra-turn grant was
    // realised — treat it as zero rather than letting it break root selection.
    try {
        applyMoveInSearch(probe, botId, move);
        settled = settleStackForBreakdown(probe, botId, weights);
    } catch {
        return 0;
    }
    const after = (settled.extraTurns ?? []).filter(
        (id) => id === botId
    ).length;
    return after - before;
}

/** The structural reward credit (in stored-mean-reward [0,1] units) for a move
 *  that grants the bot extra turns, or 0. Each granted turn is worth
 *  `EXTRA_TURN_VALUE` material-units, mapped through the open band exactly as
 *  `rewardFromValue` maps the material signal — so the credit is "as if the bot
 *  had that much extra surviving material". */
function extraTurnRewardCredit(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): number {
    const grants = botExtraTurnGrantDelta(state, move, botId, weights);
    if (grants <= 0) return 0;
    // Issue #8271 — the credit stands in for the combat damage the rollout's
    // horizon washes out, so a board with no creature has none to credit: the
    // search's own mean decides, and it reads the grant as a cantrip at best.
    const bot = state.players.find((p) => p.id === botId);
    if (!bot?.battlefield.some((c) => isCreature(c))) return 0;
    return (
        (1 - 2 * weights.terminalBand) *
        0.5 *
        materialSignal(grants * weights.extraTurnValue, weights)
    );
}

/** Whether `move` casts a FREE MANA SOURCE — a zero-mana-cost spell that is
 *  itself a mana source (a Mox, Black Lotus, a 0-cost mana artifact). Like a
 *  land (the land-drop tie-break, ADR 0020 §1), such a card has NO option cost
 *  in this engine — there is no bluff or hidden-information value to holding it,
 *  and it costs nothing to play — so deferring it is never right. Its board /
 *  mana development washes out of the rollout exactly as a land drop does, so
 *  `pass` can win the material tie-break on noise (issue: bot prefers `pass`
 *  over `cast Mox Jet`). Effect-keyed (cost 0 + mana ability), NOT a per-card
 *  list, so it covers every free mana source. `caster` is `botId` when known,
 *  else the active player (a 0-cost artifact is cast at sorcery speed).
 *
 *  Two things make a zero-cost source not free. An as-enters price (`ifDeclined`:
 *  the permanent enters only if something is given up, else it is binned): the
 *  card is then a trade the search weighs, never a no-op. And a trigger of its
 *  own that can kill its controller from here (`selfLossOfTriggers`): the board
 *  with it is no longer at least the board without it. Pure. */
function isFreeManaSourceCast(
    state: GameState,
    move: Move,
    botId?: string
): boolean {
    if (move.kind !== "cast-spell") return false;
    const casterId = botId ?? state.activePlayerId;
    const caster = state.players.find((p) => p.id === casterId);
    const card = caster?.hand.find((c) => c.id === move.cardInstanceId);
    if (!caster || !card) return false;
    if (manaValue(getInstanceManaCost(card)) !== 0 || !hasManaAbility(card)) {
        return false;
    }
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (!def) return true;
    if (def.entersWith?.asEnters?.some((c) => "ifDeclined" in c)) return false;
    return selfLossOfTriggers(def) < caster.life;
}

/** Whether `move`, a free mana source's cast, adds mana once it has settled: the
 *  mover can pay with strictly more than before. What "goes first" stands on
 *  (`selectRootMove`): a zero-cost body making no mana yet (no counters, the
 *  legend rule, an unmet condition, a choice not yet made) buys nothing, and
 *  going first would only spend the card. Read through the real engine, so it
 *  needs no card's shape. */
function freeSourceAddsMana(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): boolean {
    const before = state.players.find((p) => p.id === pid);
    if (!before) return false;
    const probe = cloneGameState(state);
    let settled: GameState;
    try {
        applyMoveInSearch(probe, pid, move);
        settled = settleStackForBreakdown(probe, pid, weights);
    } catch {
        return false;
    }
    const after = settled.players.find((p) => p.id === pid);
    return (
        !!after &&
        manaUnitsFor(settled, after).length > manaUnitsFor(state, before).length
    );
}

/** The most life one of `def`'s triggers can cost its own controller in a single
 *  resolution, read off its Effect Script: fixed damage dealt to, or life lost
 *  by, the controller. A `resolve()` trigger or a variable amount reads as 0. */
function selfLossOfTriggers(def: ExpandedCardDefinition): number {
    const lossOf = (ops: readonly EffectOp[]): number =>
        ops.reduce((worst, op) => {
            const own =
                (op.op === "dealDamage" &&
                    "player" in op.to &&
                    op.to.player === "controller") ||
                (op.op === "loseLife" && op.player === "controller")
                    ? typeof op.amount === "number"
                        ? op.amount
                        : 0
                    : 0;
            return Math.max(worst, own, ...childOpArrays(op).map(lossOf));
        }, 0);
    return (def.triggeredAbilities ?? []).reduce(
        (worst, ability) => Math.max(worst, lossOf(ability.effects ?? [])),
        0
    );
}

/** Whether `move` casts a MANA DORK — a creature with a mana ability (Birds of
 *  Paradise, Llanowar Elves, a Mox-on-legs). The creature analog of the free
 *  mana source above: it develops a mana source / ramps, and a sorcery-speed
 *  creature carries NO instant-speed option value to holding (unlike a held
 *  trick), so deferring it when outcome-equal is never right. Its body + ramp
 *  is realized material that washes out of the rollout horizon, so `pass` can
 *  win the material tie-break on noise (issue: bot sat on Birds of Paradise on
 *  an empty board with a Mox down rather than casting it). Unlike
 *  `isFreeManaSourceCast` the dork costs mana (MV ≥ 1), so it joins the
 *  free-development tie-break only — it is NOT "free" in the literal sense, but
 *  shares the no-option-cost-to-holding rationale. `caster` is `botId` when
 *  known, else the active player. Pure. */
function isManaDorkCast(state: GameState, move: Move, botId?: string): boolean {
    if (move.kind !== "cast-spell") return false;
    const casterId = botId ?? state.activePlayerId;
    const caster = state.players.find((p) => p.id === casterId);
    const card = caster?.hand.find((c) => c.id === move.cardInstanceId);
    if (!card) return false;
    return isCreature(card) && hasManaAbility(card);
}

/** Whether `move` casts an UNTARGETED, NON-CREATURE ARTIFACT or ENCHANTMENT at
 *  sorcery speed whose worth is an ACTIVATED ABILITY its controller holds — a
 *  removal option that waits on the battlefield, an engine to crank (issue
 *  #4070). The third development class of the free-development tie-break.
 *
 *  WHY the tie-break is the right seam for this class: casting it now and
 *  casting it after combat reach the SAME leaves — the `pass` edge's own
 *  rollouts cast the card later in the same turn — so no evaluation term can
 *  separate the two, and the material tie-break chose `pass` at every budget
 *  measured (three Seals, 48 to 400 iterations, never cast). Holding a
 *  sorcery-speed permanent buys nothing: no bluff, no instant-speed window to
 *  wait for.
 *
 *  WHY the activated-ability clause: outcome-equality alone is not enough. A
 *  permanent whose effect lives PAST the rollout horizon is outcome-equal to
 *  `pass` whether it helps or hurts, so a rule keyed only on outcome-equality
 *  would deploy a symmetric lock (untap caps on every land) or a symmetric
 *  gift (each player draws) every time. An ability only the controller can
 *  activate is the controller's own option — the cast cannot hand the
 *  opponent anything — which is what makes deploying it never worse than
 *  holding it.
 *
 *  Deliberately NOT covered: a creature (an artifact creature included — its
 *  body is the search's business), a targeted permanent such as an Aura (its
 *  variants are `announcement-variant`'s), and an instant-speed permanent (a
 *  Flash card or one castable "as though it had flash": `hold-trick`).
 *  Not modelled: flash granted to the PLAYER by another permanent or effect.
 *
 *  The caster's OWN instant-speed options are respected precisely: the cast is
 *  refused only when it would leave the caster unable to cast an instant it
 *  could cast now (the mana is the option). `caster` is `botId` when known,
 *  else the active player. Pure. */
function isSorcerySpeedPermanentCast(
    state: GameState,
    move: Move,
    botId?: string
): boolean {
    if (move.kind !== "cast-spell" || move.targets.length > 0) return false;
    const casterId = botId ?? state.activePlayerId;
    const caster = state.players.find((p) => p.id === casterId);
    const card = caster?.hand.find((c) => c.id === move.cardInstanceId);
    if (!card || isCreature(card)) return false;
    if (hasInstantSpeed(card) || hasCardSelfFlashPermission(card)) return false;
    if (!card.types.some((t) => t === "Artifact" || t === "Enchantment"))
        return false;
    const heldByController = getEffectiveActivatedAbilities(card).some(
        ({ ability: a }) =>
            !a.activatableByOpponentsOnly &&
            !a.activateFromHand &&
            !a.activateFromGraveyard &&
            !a.activateFromExile &&
            !isManaAbilityDefinition(a)
    );
    if (!heldByController) return false;
    if (!hasCastableInstant(state, casterId)) return true;
    const probe = cloneGameState(state);
    try {
        applyMoveInSearch(probe, casterId, move);
    } catch {
        return false;
    }
    return hasCastableInstant(probe, casterId);
}

// --- Self-harm removal guard (issue #365) ----------------------------------
// A one-sided removal / destruction Spell (Disenchant, Swords to Plowshares,
// any `destroy-target` effect) aimed at the caster's OWN beneficial Permanent
// is pure self-harm: the bot loses a useful Permanent for no upside. The leaf
// eval now values non-creature beneficial Permanents (evaluate.ts, issue #365),
// so destroying one DOES register as a material loss — but a thin loss can still
// be buried under rollout noise inside `OUTCOME_EPS`, leaving the self-targeted
// cast outcome-equal with `pass` (the reported trace: destroy-own-Castle at
// meanMargin ~89 vs pass ~87). Legal-target enumeration correctly keeps own
// Permanents (rules-correct, CR 115.4); the friendly-vs-enemy preference is a
// SCORING / SELECTION concern handled here, NOT a legality change.

/** Whether `move` casts a Spell whose targets are all on the CASTER's own
 *  battlefield (every target is a Permanent the bot controls). A no-target or
 *  player-targeting cast returns false. Pure read of `state`. */
function targetsOnlyOwnPermanents(
    state: GameState,
    move: Move,
    botId: string
): boolean {
    if (move.kind !== "cast-spell" || move.targets.length === 0) return false;
    const me = state.players.find((p) => p.id === botId);
    if (!me) return false;
    return move.targets.every((t) => me.battlefield.some((c) => c.id === t.id));
}

/** The change in the bot's own material margin caused by RESOLVING `move`, from
 *  `botId`'s view (negative = the bot is worse off). Probes on a clone exactly
 *  as `botExtraTurnGrantDelta` / `buildTrace` do: apply the move, settle the
 *  stack, and diff `materialMargin` before vs after. Used to detect a cast that
 *  only harms the bot's own board (a self-targeted removal). A throw means the
 *  resolution could not be simulated — treat as no measurable change (0). */
function resolvedMarginDelta(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): number {
    return resolvedMoveReading(state, move, botId, weights).delta;
}

/** `resolvedMarginDelta`'s probe, read twice: the margin change, and whether
 *  the position it settles to has `botId` LOSING the game. The margin is
 *  blind to the second — a sweep that kills three creatures reads as a gain
 *  whatever it cost — so a caller ranking announcement variants reads both.
 *
 *  The loss is read the way the leaf does (`hasLostGame`). A cost is part of
 *  the probe: CR 119.4 subtracts a life payment from the life total as the
 *  move is applied, before anything resolves. A throw reads as no change and
 *  no loss, as `resolvedMarginDelta` always has. */
function resolvedMoveReading(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): { delta: number; moverLoses: boolean } {
    const before = materialMargin(state, botId, weights);
    const probe = cloneGameState(state);
    let settled: GameState;
    try {
        applyMoveInSearch(probe, botId, move);
        settled = settleStackForBreakdown(probe, botId, weights);
    } catch {
        return { delta: 0, moverLoses: false };
    }
    return {
        delta: materialMargin(settled, botId, weights) - before,
        moverLoses: hasLostGame(settled, botId),
    };
}

/** The search's land drop: the `play-land` branch of `applyMoveInSearch`.
 *  CR 305 / 302.6 / 614.1c — the shared play-land chokepoint, the one the
 *  authoritative `playCard` mutation and the 1-ply mover reach, so a rollout
 *  land enters under the real rules (tapped on entry, CR 400.7 transient
 *  reset, entry counters, statics). It resolves the source zone (hand,
 *  graveyard, library top, exile), stamps the modal face (CR 712.9) and
 *  spends a graveyard play permission itself; a stale move returns null and
 *  changes nothing. A pay-or-tapped land suspends entry on a
 *  `land-entry-tapped` choice a rollout cannot answer (CR 614.12, ADR 0051):
 *  `payEntryCosts` picks the automatic answer, paying when affordable unless
 *  the caller asks for the decline. */
function playLandInSearch(
    state: GameState,
    player: PlayerState,
    move: Extract<Move, { kind: "play-land" }>,
    payEntryCosts = true
): void {
    applyPlayLandFromAnyZone(state, player, move.cardInstanceId, move.face);
    autoFinalizeLandEntryChoices(state, payEntryCosts);
    processPendingActionTriggers(state);
    // A special action resets the pass cycle (CR 117.3c) and keeps priority
    // with the actor, who may keep acting.
    state.passCount = 0;
    checkStateBasedActions(state);
}

/** Whether `move`, once applied and settled, costs its own mover on the life
 *  axis: life lost (a payment, or damage — CR 120.3a), poison counters gained
 *  (damage from an infect source, CR 120.3b), or the game itself (CR 704.5a).
 *  Read off the settled position, never off the card: the trigger a played
 *  land fires (an "extra land deals damage to you" enchantment, a "whenever a
 *  land enters, its controller takes damage" artifact) resolves inside the
 *  settle like any other. The `free-development` tie-break's premise — a
 *  development move has no cost, so deferring it is never right — holds only
 *  when this reads false. A throw reads as no cost: the probe could not
 *  simulate the move, so the rule keeps the reading it had without it.
 *
 *  A land drop is probed DECLINING its "pay life or enter tapped" entry cost:
 *  the payment is the mover's to refuse (CR 614.12a), so it is no cost of the
 *  drop, though the search's own land drop pays whenever it can. */
export function developmentCostsMover(
    state: GameState,
    move: Move,
    moverId: string,
    weights: EvalWeights
): boolean {
    const me = state.players.find((p) => p.id === moverId);
    if (!me) return false;
    const probe = cloneGameState(state);
    let settled: GameState;
    try {
        const mover = probe.players.find((p) => p.id === moverId)!;
        if (move.kind === "play-land")
            playLandInSearch(probe, mover, move, false);
        else applyMoveInSearch(probe, moverId, move);
        settled = settleStackForBreakdown(probe, moverId, weights);
    } catch {
        return false;
    }
    const after = settled.players.find((p) => p.id === moverId);
    if (!after) return false;
    return (
        after.life < me.life ||
        (after.poisonCounters ?? 0) > (me.poisonCounters ?? 0) ||
        hasLostGame(settled, moverId)
    );
}

/** What one answer to the head choice settles to, and WHERE the settle
 *  stopped. Two readings are comparable only at the same `frontier` (PR review
 *  finding 1): a completed settle and a bailed one measure different
 *  quantities — the same reason `bestSettledBranch` skips a bailed
 *  branch rather than scoring it. */
type PutReading = { margin: number; frontier: string };

/** Apply `move` (an answer to `choice`) and settle the resolution it resumes,
 *  bounded to that resolution: `floorDepth` is the resolving item's own stack
 *  index, so an announcement already underneath it — the opponent's, say — is
 *  never drained into one side of the compare (the reason the cast half gates
 *  on an empty stack instead).
 *
 *  Two frontiers are readable, everything else is `undefined` (fail closed):
 *    * `complete` — the resolution and whatever it put on the stack finished;
 *    * `later-chooser:<id>` — the settle stopped AT ONCE on another player's
 *      choice raised by the SAME resolution (the next chooser of an "each
 *      player may put", CR 101.4). A settle hands back its entry snapshot on a
 *      bail, and that snapshot is exactly the position at the later chooser's
 *      pick only when the bail came before any settle work: its head is then
 *      that foreign choice. A snapshot whose head is still the bot's own, or
 *      that has no head at all, means work was rewound — unreadable. */
function settledPutReading(
    state: GameState,
    move: Move,
    botId: string,
    choice: PendingChoice,
    weights: EvalWeights
): PutReading | undefined {
    const floor = choiceStackItemIndex(state, choice.stackItemId);
    if (floor < 0) return undefined;
    const probe = cloneGameState(state);
    const report = { complete: false };
    let settled: GameState;
    try {
        applyMoveInSearch(probe, botId, move);
        settled = settleStackForBreakdown(
            probe,
            botId,
            weights,
            0,
            undefined,
            floor,
            report
        );
    } catch {
        return undefined;
    }
    const margin = materialMargin(settled, botId, weights);
    if (report.complete) return { margin, frontier: "complete" };
    const head = settled.pendingChoices?.[0];
    if (
        !head ||
        head.playerId === botId ||
        head.stackItemId !== choice.stackItemId ||
        settled.pendingTarget ||
        settled.pendingCast ||
        settled.pendingActivation
    ) {
        return undefined;
    }
    return { margin, frontier: `later-chooser:${head.choiceId}` };
}

/** The resolved-payoff credit's CHOICE half (issue #4218, see its call site in
 *  `selectRootMove`): at an optional own-hand-to-own-battlefield pick whose
 *  robust answer is the empty one, the outcome-equal pick whose settled margin
 *  is highest, provided it strictly beats the decline read at the SAME
 *  frontier. `undefined` when the head choice is not that shape, when no pick
 *  beats declining, or when the decline itself is unreadable (fail closed: the
 *  pick then stays with the ordinary tie-break). */
function optionalPutPayoff(
    rootState: GameState,
    botId: string,
    decline: Edge,
    contenders: Edge[],
    weights: EvalWeights
): Edge | undefined {
    const choice = rootState.pendingChoices?.[0];
    if (!choice || choice.playerId !== botId) return undefined;
    if (!isOptionalOwnBattlefieldPut(rootState, choice)) return undefined;
    const baseline = settledPutReading(
        rootState,
        rootMoveFor(decline, rootState),
        botId,
        choice,
        weights
    );
    if (!baseline) return undefined;
    let best: Edge | undefined;
    let bestMargin = baseline.margin;
    for (let i = 0; i < contenders.length; i++) {
        const edge = contenders[i];
        if (edge === decline) continue;
        const move = rootMoveFor(edge, rootState);
        if (
            move.kind !== "resolution-choice" ||
            move.choiceId !== choice.choiceId ||
            move.cardInstanceIds.length === 0
        ) {
            continue;
        }
        const reading = settledPutReading(
            rootState,
            move,
            botId,
            choice,
            weights
        );
        if (
            reading &&
            reading.frontier === baseline.frontier &&
            reading.margin > bestMargin
        ) {
            best = edge;
            bestMargin = reading.margin;
        }
    }
    return best;
}

/** Total floating mana `playerId` holds: the fungible pool plus every
 *  restricted unit (CR 106.4 / 106.6 — Metamorphosis' "spend only to cast
 *  creature spells" mana lives in `restrictedMana`, not `manaPool`). */
function floatingManaOf(state: GameState, playerId: string): number {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return 0;
    let total = 0;
    const amountList = Object.values(player.manaPool);
    for (let i = 0; i < amountList.length; i++) {
        const amount = amountList[i];
        total += amount ?? 0;
    }
    const unitList = player.restrictedMana ?? [];
    for (let i = 0; i < unitList.length; i++) {
        const unit = unitList[i];
        total += unit.amount;
    }
    return total;
}

/** Whether resolving `move` leaves the bot holding floating mana that NOTHING
 *  in the resulting position can spend before it empties (CR 106.4 — unused
 *  mana is lost as the step ends).
 *
 *  Effect-keyed, never card-keyed: the probe asks the position itself whether
 *  a spender exists (any legal cast or activation), so it covers a ritual cast
 *  with an empty hand, Metamorphosis' creature-only mana with no creature
 *  spell to pay for, and anything else shaped like them — and it stops firing
 *  the moment a spender is in hand, which is precisely when the ritual line is
 *  the right play.
 *
 *  Fail-closed at every step: a resolution the sandbox cannot simulate, a
 *  cast that produced no mana at all, or a window the bot does not itself own
 *  all answer `false`, leaving the pick to the ordinary tie-breaks. */
function isWastedManaCast(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): boolean {
    if (move.kind !== "cast-spell") return false;
    const before = floatingManaOf(state, botId);
    let probe = cloneGameState(state);
    try {
        applyMoveInSearch(probe, botId, move);
        probe = settleStackForBreakdown(probe, botId, weights);
    } catch {
        return false;
    }
    // The cast has to have PRODUCED mana — an ordinary spell that merely taps
    // its cost out leaves the pool no fuller than it found it.
    if (floatingManaOf(probe, botId) <= before) return false;
    // CR 117.3c / 601.3a — `enumerateMoves` answers for the player HOLDING
    // priority, and the sandbox leaves it with the opponent (given the window
    // to respond to the spell this probe then resolved past), so asking the bot
    // directly returns an empty list for the wrong reason. Hand priority back
    // so the question asked is the intended one: is there anything this player
    // could pay for with the mana it now holds? Timing legality is unaffected —
    // a sorcery-speed cast is gated on the ACTIVE player and an empty stack
    // inside the enumerator, never on this field.
    const spender = cloneGameState(probe);
    spender.priorityPlayerId = botId;
    const spending = enumerateMoves(spender, botId);
    // An empty list is the enumerator declining the window altogether, not
    // evidence about mana — fail closed.
    if (spending.length === 0) return false;
    if (
        spending.some(
            (m) => m.kind === "cast-spell" || m.kind === "activate-ability"
        )
    )
        return false;
    // The mana is unspendable, but it may be a BY-PRODUCT: a creature whose
    // enters trigger adds mana leaves its body behind, and the card was not
    // burned for the mana. Read the cast as the position stands once that
    // mana is gone (unspent mana empties as the step ends): wasted
    // only when it is then no better than before the cast.
    return (
        materialMargin(withEmptyPool(probe, botId), botId, weights) <=
        materialMargin(state, botId, weights)
    );
}

/** `state` with `playerId`'s floating mana emptied, fungible and restricted
 *  alike, as the step ending would. Mutates and returns `state`. */
function withEmptyPool(state: GameState, playerId: string): GameState {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return state;
    const colorList = Object.keys(player.manaPool);
    for (let i = 0; i < colorList.length; i++)
        player.manaPool[colorList[i]] = 0;
    player.restrictedMana = undefined;
    return state;
}

/** Whether `move` is a SELF-HARM removal cast: it targets only the bot's own
 *  Permanents AND resolving it strictly lowers the bot's material margin (issue
 *  #365). Effect-keyed (the resolved margin drop), NOT a per-card list, so it
 *  covers Disenchant, Swords to Plowshares, and any future one-sided removal —
 *  while a beneficial self-target (a sacrifice-for-value, removing a liability)
 *  raises or holds the margin and is correctly NOT flagged.
 *
 *  Kept as the narrow HOLD trigger only (see the tie-break below). The
 *  friendly-vs-enemy REDIRECT it used to drive is now one term of the general
 *  `castVariantScore` (issue #1888), which also covers the beneficial mirror
 *  (an aura/ramp handed to the opponent) the margin can't see.
 *
 *  Answers `null` for a move that is not self-harm, else whether the LEAF
 *  sees no gain in it: the move's settled position is below the settled
 *  `pass` on material margin and no higher on reward. Two shapes, one reading
 *  — the static evaluation finds no payoff, so a rollout mean that ranks the
 *  cast above `pass` is not evidence of one:
 *    * the reward band is blind to the drop: past
 *      `materialFull` behind (or ahead) the open band clips, and a creature
 *      thrown away is the same 0.25 as one kept;
 *    * the reward SEES the drop, yet the means invert it: the `pass` edge's
 *      rollouts replay the same spell later, drawing its target uniformly
 *      among the bot's own permanents (the rollout's random branch), so the
 *      `pass` mean carries the worse variants' losses while the cast edge
 *      carries only the best one's. Measured on a reported board, 200
 *      rollouts after `pass`: 91 cast Force of Vigor at the bot's own
 *      artifacts (mean reward 0.60) against 108 that never did (0.71), while
 *      the cast at Mox Jet itself reads 0.68 — the `pass` mean (0.66) sits
 *      below it only because of the replays. */
function selfHarmRemovalReading(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): { noLeafGain: boolean } | null {
    if (
        !targetsOnlyOwnPermanents(state, move, botId) &&
        // CAST-only, exactly as the tie-break comment below says this hold is
        // by construction — `targetsOnlyOwnPermanents` rejects every other move
        // kind, and the resolution-time widening (issue #3194) must not quietly
        // undo that. It measured: Mother of Runes' "{T}: target creature you
        // control gains protection from the colour of your choice" is the same
        // SHAPE as the mode this widening was written for — self-confined
        // reach, a mover-owned resolution choice, and a payoff the material
        // margin cannot see — and holding it is wrong. "Hold it for later" is a
        // spell-in-hand affordance; an on-board ability that only hurts the bot
        // loses on reward, not by being held.
        !(
            move.kind === "cast-spell" &&
            reachesOnlyOwnSideThroughChoice(state, move, botId)
        )
    ) {
        return null;
    }
    // A boon on the bot's own permanent is not self-harm however the margin
    // reads it: the payoff (a keyword until end of turn, issue #4273) is not
    // on the board the margin sums, so the drop is only the card and the mana.
    if (boonsEveryTarget(state, move)) return null;
    const probe = cloneGameState(state);
    let settled: GameState;
    try {
        applyMoveInSearch(probe, botId, move);
        settled = settleStackForBreakdown(probe, botId, weights);
    } catch {
        // The resolution could not be simulated: no measurable change, the
        // same reading `resolvedMarginDelta` gives a throw.
        return null;
    }
    const after = materialMargin(settled, botId, weights);
    if (after - materialMargin(state, botId, weights) >= 0) return null;
    // The reading is taken against `pass` SETTLED, not against the root:
    // it licenses holding over a `pass` whatever its mean, so it must not
    // inherit the root baseline's blind spot. With an opponent's removal on
    // the stack, the root still counts the creature that removal is about to
    // take, and a flicker cast in response reads as a drop against it
    // (`docs/findings/3687-self-harm-hold-ignores-pending-removal.md`).
    // Against the settled pass the creature is gone on that side too, and the
    // save reads as the gain it is. With an empty stack the two baselines are
    // the same position.
    const baseline = settleStackForBreakdown(
        cloneGameState(state),
        botId,
        weights
    );
    return {
        noLeafGain:
            after < materialMargin(baseline, botId, weights) &&
            reward(settled, botId, weights) <= reward(baseline, botId, weights),
    };
}

/** The RESOLUTION-TIME twin of `targetsOnlyOwnPermanents` (issue #3194).
 *
 *  That precondition is target-keyed, and that is a blind spot with a whole
 *  card shape in it: a mode that declares NO target requirement at all and
 *  reaches permanents through a choice taken while it resolves (Vision Charm's
 *  "choose a land type and a basic land type") can only ever touch the mover's
 *  own board — and the guard cannot see it, because there is no target to
 *  inspect. Observed on turn 1 with the bot's sole Island as the only land on
 *  either battlefield: the mode could do nothing but re-type its own single
 *  blue source, and passing was free.
 *
 *  So the question is asked of the RESOLUTION instead of the announcement, and
 *  it is asked by `dominance.ts` — the module that already owns the probe, its
 *  normalization and its fail-closed compare (see `isSelfConfinedFutileMove`
 *  for the two quantifiers and for why a tutor, which reaches only the mover's
 *  own zones too, is NOT this shape). What is left here is the cheap gate: a
 *  card whose scripts and closures raise no resolution choice at all cannot be
 *  this shape, and answering from the definition costs one memoized walk
 *  instead of a clone-apply-settle on every cast the bot weighs.
 *
 *  Exported as a named seam: the discriminating pair this predicate draws
 *  (self-only position vs. the same mode against the opponent's lands) is
 *  deterministic here and only statistical at the root. */
export function reachesOnlyOwnSideThroughChoice(
    state: GameState,
    move: Move,
    botId: string
): boolean {
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return false;
    }
    if (!announcementCanSuspend(state, move, botId)) return false;
    return isSelfConfinedFutileMove(state, botId, move);
}

/** Exhaustive as of this writing (issue #4785 review): every engine seam that
 *  hardcodes behaviour off a specific `CardDefinition.id` rather than reading
 *  a declared field — `grep -rn '_ID = "[0-9a-f]\{8\}-' convex/gre/*.ts
 *  convex/gre/ai/*.ts convex/gre/effects/*.ts`. Three are companions
 *  (`companion.ts`, creatures, already excluded below); Arboria
 *  (`combat.ts`) carries the `"World"` supertype, already excluded below;
 *  Freyalise's Winds (`phases.ts`) carries `triggeredAbilities`, already
 *  excluded below. Only Ghostly Flame (`replacements.ts`) has NO declared
 *  field a static read could ever catch — "black and/or red sources of
 *  damage are colourless" is consulted by card id at every damage site, with
 *  no `staticEffects[]` row at all — so it is denied here BY id, the one
 *  shape this predicate cannot see through field-reading alone. A future
 *  engine seam added the same way must add its id to this set; nothing
 *  currently enforces that by construction, which is exactly why the set is
 *  kept this small and this explicit rather than trusted to stay hidden. */
const HIDDEN_REACH_DENYLIST: ReadonlySet<string> = new Set([
    "6314344b-6493-4142-9c76-da9b90b8d3e1", // Ghostly Flame (ICE)
]);

/** The VANILLA twin of `reachesOnlyOwnSideThroughChoice`, for the shape that
 *  probe can never reach at all: `isSelfConfinedFutileMove`'s own eligibility
 *  gate (`isProbeEligibleMove`, `ai/dominance.ts`) refuses every permanent
 *  spell outright ("board presence is a real delta — never probe a permanent
 *  spell"), so a permanent with no ETB and no target — the SIMPLEST possible
 *  case of touching nothing but the mover's own board — has never qualified
 *  for the `resolved-payoff` credit below (issue #4785).
 *
 *  CR 110.4b: a permanent spell resolves (CR 608.3a: no target, so it enters
 *  the battlefield under its caster's control) touching nothing but the
 *  caster's own board and mana pool, UNLESS something else happens as part
 *  of that resolution — a target, a triggered ability (most commonly an
 *  ETB), a copy-choice (excluded via `copySourceFilter`), or one of the
 *  other continuous-effect fields below that can read or touch the
 *  opponent's side. With none of those, the resolution is provably
 *  self-confined without a probe at all.
 *
 *  Artifact/Enchantment ONLY — a Planeswalker's loyalty abilities and a
 *  Battle's chosen defending player (CR 310) are the opponent's option to
 *  interact with by construction, and this predicate has no per-type case
 *  for either.
 *
 *  NOT creatures — deliberately, the same exclusion `isSorcerySpeedPermanentCast`
 *  already makes for the free-development class below (issue #4070): "a
 *  beater held back can carry sequencing value" is a claim about COMBAT
 *  timing a static settled-margin snapshot cannot see, and `resolvedMarginDelta`
 *  reads positive for almost any creature entering an empty-ish board — so
 *  admitting creatures here would not add a narrow rescue, it would make
 *  nearly every creature cast automatic whenever the tie-break ties it with
 *  `pass`, overriding exactly the judgment #4070's five tests pin (a flash
 *  permanent's hold-trick value, an opponent-activatable ability's reach, a
 *  beater's sequencing value). MEASURED: admitting creatures reds all five.
 *  A creature-shaped instance of this issue (Sadistic Hypnotist, a sacrifice
 *  outlet with no combat text) is therefore left to the search / the verdict
 *  corpus + weight fit (ADR 0124 "Verdicts → fit → report"), never a hand
 *  rule — same reasoning `RootDecisionMechanism`'s freeze already enforces.
 *
 *  Fails closed otherwise, like every gate in this file: instant speed (a
 *  flash permanent's hold-trick value, `hasInstantSpeed` /
 *  `hasCardSelfFlashPermission`), leaving a castable instant stranded by
 *  tapping out (the SAME `hasCastableInstant` before/after probe
 *  `isSorcerySpeedPermanentCast` already runs, below), an ability only an
 *  OPPONENT may activate (real reach through the resolved permanent,
 *  `activatableByOpponentsOnly`), a triggered ability, a static effect
 *  (`staticEffects[]`, layer 7c/anthem-shaped — the printed clause need not
 *  say "you control", Containment Priest's redirect does not), a
 *  replacement effect (`replacementEffects[]`, the SAME Containment Priest
 *  shape), a draw replacement or hand/library reveal (`drawReplacement` /
 *  `revealsHand` / `revealsLibraryTop` / `looksAtLibraryTop` — each is a
 *  continuous rules-modifying effect with no `staticEffects[]` row of its
 *  own, Zur's Weirding / Narset's shape), a copy-choice (`copySourceFilter`
 *  — Copy Artifact reads the opponent's own board to answer it) or the
 *  `"World"` supertype (CR 704.5k: the world rule buries every OTHER World
 *  permanent, the opponent's included, as a side effect of this one
 *  resolving) each excludes the card — and a target excludes it via
 *  `move.targets.length > 0`. A controller-only `activatedAbilities[]` /
 *  keyword `staticAbilities[]` entry does NOT exclude: neither fires as part
 *  of RESOLVING the cast (an activation is a separate later decision the
 *  tree prices on its own turn; a keyword like flying is an intrinsic
 *  property `evaluate`'s creature-quality terms already read). Per-card-
 *  agnostic beyond the one denylisted id above: the check reads the
 *  definition's shape, never a card id for anything it CAN see by shape. */
function isSelfConfinedVanillaPermanentCast(
    state: GameState,
    move: Move,
    botId: string
): boolean {
    if (move.kind !== "cast-spell" || move.targets.length > 0) return false;
    const player = state.players.find((p) => p.id === botId);
    const card = player?.hand.find((c) => c.id === move.cardInstanceId);
    if (!card || isCreature(card)) return false;
    if (hasInstantSpeed(card) || hasCardSelfFlashPermission(card)) {
        return false;
    }
    // Artifact/Enchantment ONLY (never Planeswalker, Battle, Land — a target-
    // less land cast doesn't reach this rule at all, `play-land` is a
    // different `Move.kind`).
    if (!card.types.every((t) => t === "Artifact" || t === "Enchantment")) {
        return false;
    }
    if (
        getEffectiveActivatedAbilities(card).some(
            ({ ability: a }) => a.activatableByOpponentsOnly
        )
    ) {
        return false;
    }
    const cardId = (card.card as { id?: string }).id;
    if (!cardId || HIDDEN_REACH_DENYLIST.has(cardId)) return false;
    const def = tryGetDefinition(cardId);
    if (!def) return false;
    if (
        def.triggeredAbilities?.length ||
        def.staticEffects?.length ||
        def.replacementEffects?.length ||
        def.drawReplacement ||
        def.revealsHand ||
        def.revealsLibraryTop ||
        def.looksAtLibraryTop ||
        def.copySourceFilter ||
        def.supertypes?.includes("World")
    ) {
        return false;
    }
    // The SAME mana-holding probe `isSorcerySpeedPermanentCast` runs below:
    // never strand a castable instant by tapping out to deploy this instead.
    if (!hasCastableInstant(state, botId)) return true;
    const probe = cloneGameState(state);
    try {
        applyMoveInSearch(probe, botId, move);
    } catch {
        return false;
    }
    return hasCastableInstant(probe, botId);
}

/** Memo for the static half of the gate above, keyed by card id: whether ANY
 *  resolution site on the definition raises a resolution-time choice. A pure
 *  function of the catalogue, so it is cached for the process, not per
 *  decision. */
const SUSPENDING_DEFINITION = new Map<string, boolean>();

/** Cheap, static: can this announcement suspend on a resolution choice at all?
 *  `definitionChoiceDepth` reads the card's own scripts and closures, so a
 *  Lightning Bolt answers `false` without a single clone — which is what keeps
 *  the probe below off the common path (it used to run for every cast that was
 *  not self-targeted, the previously O(1) case). */
function announcementCanSuspend(
    state: GameState,
    move: Move,
    botId: string
): boolean {
    const player = state.players.find((p) => p.id === botId);
    if (!player) return false;
    if (move.kind !== "cast-spell" && move.kind !== "activate-ability") {
        return false;
    }
    const instance =
        move.kind === "cast-spell"
            ? player.hand.find((c) => c.id === move.cardInstanceId)
            : player.battlefield.find((c) => c.id === move.cardInstanceId);
    const cardId = (instance?.card as { id?: string } | undefined)?.id;
    if (!cardId) return false;
    const cached = SUSPENDING_DEFINITION.get(cardId);
    if (cached !== undefined) return cached;
    const def = tryGetDefinition(cardId);
    const verdict = def ? definitionChoiceDepth(def) > 0 : false;
    SUSPENDING_DEFINITION.set(cardId, verdict);
    return verdict;
}

// --- Cast-variant ranking (generalises issue #365) -------------
// `enumerateCastMoves` emits one Move per (mode × X × target-tuple), so every
// answer a spell's announcement asks for — which target, which X, which mode —
// arrives at the root as a SIBLING move of the same card. Nothing then ranked
// them: they saturate the reward band together, tie inside `OUTCOME_EPS`, and
// the pick falls to rollout noise. That is one bug with four faces (Wild Growth
// on the opponent's land, Flash of Insight at X = 0, a Vision Charm mode chosen
// by declaration order, the issue-#365 self-targeted removal).
//
// One score ranks them all, and it is deliberately two terms because the two
// signals are blind to different things:
//
//   * `resolvedMarginDelta` — the immediate, deterministic material payoff of
//     THIS variant, probed on a clone. Sees X (more cards drawn / more damage)
//     and mode (mill four vs. a land-type change that moves no material). Blind
//     to a payoff that accrues later.
//   * `misdirectedTargetCount` — the per-Op beneficence sign (`beneficence.ts`).
//     Sees exactly what the margin cannot: an aura whose mana accrues to the
//     HOST's controller is worth the same to the evaluator whichever land it
//     lands on, because the aura permanent is the bot's either way.
//
// The misdirection term is weighted to dominate: among outcome-equal variants
// of the SAME spell, a correctly-directed one is always preferred to a
// misdirected one, whatever the material noise between them. This is a
// PREFERENCE among already-legal, already-outcome-equal siblings — never a
// legality change, and never a suppression: a spell with no correctly-directed
// variant (a "target opponent draws" punisher, which can only point at the
// opponent) has no sibling to be redirected to and is cast unchanged.
// `weights.misdirectionWeight` (was the module const
// `MISDIRECTION_WEIGHT`).

/** Rank of one announcement variant for `botId`: resolved material payoff,
 *  minus a dominating penalty per misdirected target slot. Compared only
 *  against other variants of the SAME announcement, so the absolute scale is
 *  irrelevant. Both terms are move-kind-agnostic, so this ranks an activated
 *  ability's target tuples exactly as it ranks a cast's.
 *
 *  `moverLoses` rides beside the score, never inside it: a variant whose cost
 *  or resolution loses the mover the game (`resolvedMoveReading`) is ranked
 *  below every sibling that does not, whatever its score — no material
 *  payoff buys back the game (`variantOutranks`). */
function castVariantScore(
    state: GameState,
    move: Move,
    botId: string,
    weights: EvalWeights
): { score: number; moverLoses: boolean } {
    const reading = resolvedMoveReading(state, move, botId, weights);
    const payoff = reading.delta;
    // Issue #3194 — the third term, and the one the resolved payoff cannot
    // carry on its own. A variant whose whole reach is the MOVER's own side
    // (`reachesOnlyOwnSideThroughChoice`) and which cannot improve the mover's
    // margin on any branch it may choose is worth exactly its cost: it is the
    // announcement's own "do nothing" option, dressed as a mode. Left unranked
    // it TIES with a sibling that reaches the opponent — both read as pure cost
    // whenever the evaluator is blind to what the effect does (a subtype change
    // moves no material at all) — and the pick falls to rollout noise, which is
    // how a self-only re-type of the bot's sole mana source got cast on turn 1.
    // Weighted like a misdirected slot, and for the same reason: among
    // outcome-equal siblings of ONE announcement, the one that can only act on
    // the mover's own board loses to the one that can act on the opponent's,
    // whatever the material noise between them. A variant that reaches the
    // opponent on even ONE branch is never penalised here, so the same mode
    // aimed at an opponent's lands stays a live candidate.
    const selfConfined =
        payoff <= 0 && reachesOnlyOwnSideThroughChoice(state, move, botId);
    return {
        score:
            payoff -
            weights.misdirectionWeight *
                (misdirectedTargetCount(state, move, botId) +
                    (selfConfined ? 1 : 0)),
        moverLoses: reading.moverLoses,
    };
}

/** Whether announcement variant `a` ranks above `b`: a variant that keeps the
 *  mover in the game outranks one that loses it (CR 704.5a — a life payment
 *  to 0 ends the game at the next state-based check, whatever the spell would
 *  have killed), and only between two variants on the same side of that line
 *  does the score decide. */
function variantOutranks(
    a: { score: number; moverLoses: boolean },
    b: { score: number; moverLoses: boolean }
): boolean {
    if (a.moverLoses !== b.moverLoses) return !a.moverLoses;
    return a.score > b.score;
}

/** Stand-in edges for `ref`'s sibling variants the root never opened (issue
 *  #6985): one per legal root move that `isCastVariantOf(…, ref.move)` and has
 *  no child under its tree key. Each carries `ref`'s rollout statistics and
 *  its own move and key — so a starved root's `mean` blends in the sibling's
 *  OWN policy prior, and `rootMoveFor` and the telemetry read it like any
 *  opened edge. Not a `root.children` member: the DecisionTrace's candidate
 *  rows list opened edges only. */
function unopenedVariantEdges(root: Node, moves: Move[], ref: Edge): Edge[] {
    const opened = new Set(
        [...root.children.values()].map((e) => moveKey(e.move))
    );
    const out: Edge[] = [];
    for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        if (!isCastVariantOf(move, ref.move)) continue;
        const key = moveKey(move);
        if (opened.has(key)) continue;
        out.push({ ...ref, move, key });
    }
    return out;
}

/** Whether `move` is a SIBLING VARIANT of `ref` — the same announcement with a
 *  different answer to one of the questions it asks (mode × X × target-tuple).
 *
 *  A cast's identity is its `cardInstanceId`; an activation's is that PLUS the
 *  `abilityId`, since one permanent's several abilities are genuinely different
 *  announcements, not variants of each other (Garruk's +1 and −1 must not be
 *  ranked against one another here — that is the search's job).
 *
 *  Mode is deliberately NOT required to match (issue #1888 item 4): a modal
 *  spell's modes are candidates to be ranked, not a partition. */
function isCastVariantOf(move: Move, ref: Move): boolean {
    if (move.kind !== ref.kind) return false;
    if (move.kind === "cast-spell" && ref.kind === "cast-spell") {
        return move.cardInstanceId === ref.cardInstanceId;
    }
    if (move.kind === "activate-ability" && ref.kind === "activate-ability") {
        return (
            move.cardInstanceId === ref.cardInstanceId &&
            move.abilityId === ref.abilityId
        );
    }
    // Issue #5496 — a raised target selection (CR 603.3d) is ONE pending
    // question at a time, so every `submit-target` at a root is an answer to
    // the same selection: siblings by construction.
    if (move.kind === "submit-target") return true;
    return false;
}

/** The move an edge names in the ROOT world — the only world whose instance ids
 *  the caller may legally submit.
 *
 *  `edge.move` was captured in the determinization that OPENED the edge, and at
 *  a choice node the edge is keyed by STABLE IDENTITY (card names), not by those
 *  ids. For a search of a HIDDEN zone the ids therefore need not exist in the
 *  root world at all: `determinize` re-deals the opponent's hand↔library, so a
 *  `search-library` whose `zoneOwnerId` is the opponent (Jester's Cap,
 *  `ice/colorless.cards.ts`) can have the winning edge's cards sitting in the
 *  opponent's HAND in the real state — an illegal submission. `iterate` already
 *  honours this on descent ("apply THIS world's move for the selected key"); so
 *  must the final root pick. Re-resolve the key against the root world's own
 *  candidate set and fall back to the stored move when the key no longer
 *  generates (a card genuinely gone from the real library). */
function rootMoveFor(edge: Edge, rootState?: GameState): Move {
    if (!rootState) return edge.move;
    const headChoice = rootState.pendingChoices?.[0];
    if (!headChoice || headChoice.playerId !== edge.mover) return edge.move;
    const match = choiceCandidates(rootState, headChoice).find(
        (c) => c.key === edge.key
    );
    return match?.move ?? edge.move;
}

/** The colour a `resolution-choice` move answers a PROTECTION colour-mode
 *  choice with — `headChoice.options[].protectionColor` (CR 702.16a,
 *  `protectionColorModes` only), looked up by the SINGLE submitted option id.
 *  `undefined` for a multi-id submission, an id with no colour tag (Primal
 *  Clay's body modes), an id resolving to no option at all, or — issue #2306
 *  review finding 1 — an option whose colour tag exists but is NOT a
 *  protection intent (`colorChoiceModes`/`COLOR_OPTIONS`'s "become a colour"
 *  family, deliberately out of scope: steering it by the opponent's shown
 *  colours is a directional INVERSION for a dodge-a-colour effect, not a
 *  refinement). Reads `.protectionColor`, never the bare `.color` UI tag both
 *  families set. */
function colorModeOfMove(
    move: Move,
    headChoice: PendingChoice
): Color | undefined {
    if (move.kind !== "resolution-choice") return undefined;
    if (move.cardInstanceIds.length !== 1) return undefined;
    return (headChoice.options ?? []).find(
        (o) => o.id === move.cardInstanceIds[0]
    )?.protectionColor;
}

/** Colour-mode tie-break (issue #2306). "Protection from the colour of your
 *  choice" (`protectionColorModes`) grants an UNTIL-END-OF-TURN ability, so
 *  its board effect is gone long before most rollouts reach a scored leaf —
 *  the same reason `evaluateCreature` deliberately excludes a combat trick
 *  from a creature's realized body. Absent an actual live threat to answer
 *  (in which case the real material difference already decides it well
 *  before any tie-break runs — CR 608.2b's fizzle IS a lasting board fact),
 *  every colour mode is therefore genuinely REWARD-TIED: `choicePriorBonus`
 *  (this file) only biases the search's OPENING order and decays too fast to
 *  hold a skewed visit allocation against UCB1's own exploration term
 *  (measured: ~40 visits each across 5 colour modes at `iterations: 200`,
 *  despite a 0.95-vs-0.05 prior split), so the material tie-break above ends
 *  up choosing among genuinely-tied edges on rollout noise unrelated to
 *  colour at all.
 *
 *  Mirrors `castVariantScore`'s ANNOUNCEMENT-VARIANT shape: pulled from the
 *  FULL `pool` on outcome-equality alone (never gated on the `VISIT_TOL`
 *  visit band — a decisively-favoured colour need not have won the visit
 *  race for this to fire), ranking outcome-equal colour-mode contenders by
 *  the SAME opponent-observed-colour evidence the prior itself reads
 *  (`observedOpponentColors`, `ai/observedColors.ts`) so the two can never
 *  disagree about which colour the position favours. Colourless (`"C"`) and
 *  a colour with NO evidence at all both score 0 — never preferred over an
 *  evidenced colour, but no worse than each other, so a no-evidence position
 *  falls through unchanged (any pick stays acceptable).
 *
 *  FLAT-EVIDENCE GUARD (review finding 3). A wide, even manabase (e.g. a
 *  five-colour board) can make every colour's SHARE tie at a positive value
 *  (`untappedProducibleColors` is a `Set`, so a 20-basic five-colour manabase
 *  yields `{W:1,U:1,B:1,R:1,G:1}` — five equal, positive shares). The winner
 *  must beat the RUNNER-UP strictly, not merely score `> 0`: on a tie the old
 *  `>` comparison silently kept `contenders[0]` — pool ITERATION order, not
 *  evidence — while still reporting `mechanism: "colour-mode-evidence"` to
 *  telemetry for a decision the evidence did not actually make. */
function colorModeTiebreak(
    rootState: GameState,
    pool: Edge[],
    bestMean: number,
    mean: (e: Edge) => number,
    weights: EvalWeights
): Edge | null {
    const headChoice = rootState.pendingChoices?.[0];
    if (!headChoice) return null;
    if (
        headChoice.kind !== "option-pick" &&
        headChoice.kind !== "trigger-mode"
    ) {
        return null;
    }
    const evidence = observedOpponentColors(
        rootState,
        getOpponentId(rootState, headChoice.playerId)
    );
    const total = Object.values(evidence).reduce((sum, n) => sum + (n ?? 0), 0);
    if (total <= 0) return null;
    const shareOf = (e: Edge): number => {
        const color = colorModeOfMove(e.move, headChoice);
        if (!color || color === "C") return 0;
        return (evidence[color] ?? 0) / total;
    };
    const contenders = pool.filter(
        (e) => mean(e) >= bestMean - weights.outcomeEps
    );
    if (contenders.length === 0) return null;
    // Track the top share AND the runner-up's, not just the top: a flat
    // manabase can put several contenders at the SAME positive share, and
    // that is a tie the evidence did not break — never pick iteration order.
    // Seeded from -Infinity (never from `contenders[0]`'s own share) so the
    // first element compared against ITSELF cannot masquerade as a tie.
    let winner: Edge | null = null;
    let topShare = -Infinity;
    let runnerUpShare = -Infinity;
    for (let i = 0; i < contenders.length; i++) {
        const e = contenders[i];
        const share = shareOf(e);
        if (share > topShare) {
            runnerUpShare = topShare;
            topShare = share;
            winner = e;
        } else if (share > runnerUpShare) {
            runnerUpShare = share;
        }
    }
    return winner && topShare > 0 && topShare > runnerUpShare ? winner : null;
}

/** Iterations per root candidate below which a root counts as starved. */
export const STARVED_ROOT_VISITS_PER_CHILD = 2;

/** Virtual rollouts the 1-ply policy value counts for at a starved root. */
export const STARVED_ROOT_PRIOR_VISITS = 8;

/** The ONE score every root rule reads (issue #9045, PRD #9043 — the Root
 *  Heuristic Share). `mean(e)` is `(1 − s) · mean rollout reward + s · one-ply
 *  reward`: the one-ply reward is the root's memoized `policyValue` for the
 *  edge's key (`Node.policyValues`, the same reading the PUCT priors use —
 *  bot perspective, as every root edge is the bot's own move) through
 *  `rewardFromValue`; `s` is `weights.rootHeuristicShare` (λ), or at a
 *  starved root the LARGER of λ and the share `STARVED_ROOT_PRIOR_VISITS`
 *  virtual rollouts hold against the edge's real ones — the pre-#9045
 *  starved-root prior, kept byte-identical as λ's floor. A candidate with no
 *  memoized value blends with its own mean (no penalty). `oneply(e)` and
 *  `share(e)` expose the two ingredients for the DecisionTrace. */
export type RootScorer = {
    /** The blended root score of an edge — what the verdict is read from. */
    mean: (e: Edge) => number;
    /** The edge's one-ply reward, `undefined` when the root holds no
     *  memoized policy value for its key. */
    oneply: (e: Edge) => number | undefined;
    /** The share the one-ply reward holds in `mean(e)`: λ, or the starved
     *  floor when it is higher. */
    share: (e: Edge) => number;
    /** The Playbook's term in `mean(e)`; 0 for every edge but a scored
     *  proposal's. */
    bonus: (e: Edge) => number;
};

/** The Playbook's term in the FINAL root score (issue #14280), a measuring arm
 *  only (`SearchVariant.playbookScoreTerm`): the proposed root move alone
 *  scores `bonus` (`κ · pull`) more. */
export type PlaybookScoreTerm = { key: string; bonus: number };

export function makeRootScorer(
    root: Node,
    weights: EvalWeights,
    starved = false,
    /** Added to `mean` for the proposal's edge; `null` in production. */
    term: PlaybookScoreTerm | null = null
): RootScorer {
    const lambda = weights.rootHeuristicShare;
    const raw = root.policyValues;
    const rewards = new Map<string, number>();
    const oneply = (e: Edge): number | undefined => {
        const value = raw?.get(e.key);
        if (value === undefined) return undefined;
        let r = rewards.get(e.key);
        if (r === undefined) {
            r = rewardFromValue(value, weights);
            rewards.set(e.key, r);
        }
        return r;
    };
    const floor = (e: Edge) =>
        starved
            ? STARVED_ROOT_PRIOR_VISITS / (e.visits + STARVED_ROOT_PRIOR_VISITS)
            : 0;
    const share = (e: Edge) => Math.max(lambda, floor(e));
    const searched = (e: Edge) => {
        const h = oneply(e);
        if (h === undefined) return e.totalReward / e.visits;
        // The starved floor in its historical arithmetic — the virtual
        // rollouts added to the real ones — so λ = 0 is byte-identical.
        if (lambda <= floor(e)) {
            return starved
                ? (e.totalReward + STARVED_ROOT_PRIOR_VISITS * h) /
                      (e.visits + STARVED_ROOT_PRIOR_VISITS)
                : e.totalReward / e.visits;
        }
        return (1 - lambda) * (e.totalReward / e.visits) + lambda * h;
    };
    const bonus = (e: Edge) => (e.key === term?.key ? term.bonus : 0);
    const mean = term ? (e: Edge) => searched(e) + bonus(e) : searched;
    return { mean, oneply, share, bonus };
}

/** What `scorer.mean(e)` is made of (`CandidateTrace.scoreParts`). An edge the
 *  search never rolled out scores its one-ply reading alone, as `buildTrace`
 *  scores it. */
function scorePartsOf(
    e: Edge,
    scorer: RootScorer
): NonNullable<CandidateTrace["scoreParts"]> {
    const h = scorer.oneply(e);
    if (e.visits === 0) {
        return { playouts: 0, position: h ?? 0, playbook: 0 };
    }
    const share = h === undefined ? 0 : scorer.share(e);
    return {
        playouts: ((1 - share) * e.totalReward) / e.visits,
        position: share * (h ?? 0),
        playbook: scorer.bonus(e),
    };
}

/** Whether `searchStats` says the root was starved — under
 *  `STARVED_ROOT_VISITS_PER_CHILD` iterations per root candidate, so one or
 *  two noisy rollouts per child are the whole evidence. */
export function rootIsStarved(
    candidateCount: number,
    searchStats: SearchStats | undefined
): boolean {
    // Root visits, not iterations run (issue #10470): a kept subtree's visits
    // are evidence the root already holds. Those added on top of the budget
    // (issue #14269) went to one move and say nothing of the others.
    return (
        searchStats !== undefined &&
        searchStats.iterationsCompleted -
            (searchStats.iterationsAdded ?? 0) +
            (searchStats.iterationsKept ?? 0) <
            STARVED_ROOT_VISITS_PER_CHILD * candidateCount
    );
}

export function selectRootMove(
    root: Node,
    moves: Move[],
    rootState?: GameState,
    botId?: string,
    // Real per-decision iteration/time stats (issue #2682) — supplied only by
    // `runSearchWithTrace`, the sole caller that actually ran a search loop.
    // Every other call site (the whole rest of the test suite) hand-builds a
    // `Node`, so this stays optional and the telemetry record simply omits
    // the fields when absent.
    searchStats?: SearchStats,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    // The block-quality tie-break's reading of a candidate block (issue
    // #2876). Supplied only by `runSearchWithTrace`, which owns the seed and
    // the deck knowledge the worlds are sampled with; absent everywhere else
    // (every test that hand-builds a `Node`), where the tie-break falls back
    // to reading `rootState` exactly as it did before. The fallback is not a
    // second opinion — a hand-built root has no sampler behind it at all.
    blockLens?: BlockDeltaLens,
    // Issue #3388 — the RULE that settled the pick, written back for the
    // DecisionTrace. The telemetry sink has always carried it, but a sink is
    // installed only by the corpus tooling, so the one artifact a human reads
    // when the bot does something inexplicable — the trace JSON the debug box
    // copies — could not say WHICH of a dozen root rules moved the pick. The
    // issue's own report is that gap: a cast with more visits and a higher
    // `meanMargin` than `pass`, and `pass` chosen, with nothing naming the
    // rule. Optional and write-only, so every existing caller is untouched.
    // `bestScore` is the best root score among the moves the pick was read
    // over: what a proposal has to reach (issue #14280).
    out?: { mechanism: RootDecisionMechanism; bestScore?: number },
    greedyMoveKey?: string,
    // Root rules turned OFF for this decision (issue #3399, the moratorium's
    // measuring instrument). Resolved once from the active `SearchVariant` at
    // the top of `runSearchWithTrace` and threaded here; the empty set is
    // production, and every caller that hand-builds a `Node` gets it by
    // default. A disabled rule is a NO-OP, never a different rule: the pick
    // falls through to whatever the stage before it held, which is exactly
    // what "is this rule inert?" has to measure.
    disabledRules: ReadonlySet<RootDecisionMechanism> = EMPTY_DISABLED_RULES,
    // ADR 0187 Decision 2 — the Playbook's proposal for this decision, when
    // one was consulted: the record says whether the pick followed it.
    playbook?: Omit<PlaybookDecisionReading, "followed">,
    // Issue #14280 — the proposal's term in the root score, under a variant
    // that weighs it; `null` in production.
    scoreTerm: PlaybookScoreTerm | null = null
): Move {
    const pool = [...root.children.values()].filter((e) => e.visits > 0);
    if (pool.length === 0) return moves[0];

    // A starved root (`rootIsStarved`): one or two noisy rollouts per child
    // are the whole evidence. The visit band then ranks noise (a child that
    // drew one more iteration is not a better child), so every opened child
    // competes, and the 1-ply policy value of each joins its mean as at least
    // `STARVED_ROOT_PRIOR_VISITS` virtual rollouts — the floor of the Root
    // Heuristic Share (`makeRootScorer`, issue #9045), which otherwise blends
    // the one-ply reading in at the fixed `weights.rootHeuristicShare`.
    const starved =
        rootIsStarved(moves.length, searchStats) &&
        root.policyValues !== undefined;
    // The band is DRAWN on the visits the search earned (issue #12077): those
    // the Playbook's root term bought (`Edge.pulledVisits`) steer exploration,
    // never the pick. Drawn on raw visits, a proposal the rollouts hold
    // outcome-equal with a sibling took 10–15 bought visits, the sibling fell
    // 1–3 short of the band, and the proposal won as the lone contender —
    // overriding the material tie-break with a vote the pull itself cast.
    // Membership still reads raw visits: the proposal was rolled out on every
    // visit it bought, so it stays in the band and wins if its mean rose.
    const maxVisits = pool.reduce((m, e) => Math.max(m, earnedVisits(e)), 0);
    const explored = starved
        ? pool
        : pool.filter(
              (e) =>
                  e.visits >= maxVisits * (1 - weights.visitTol) ||
                  // A scored proposal competes whatever its visits.
                  e.key === scoreTerm?.key
          );

    // ONE score, read by every rule below — contenders, the material
    // tie-break, the hold rules (issue #9045).
    const { mean } = makeRootScorer(root, weights, starved, scoreTerm);
    const meanMargin = (e: Edge) => e.totalMargin / e.visits;
    const bestMean = explored.reduce((m, e) => Math.max(m, mean(e)), -Infinity);
    if (out) out.bestScore = bestMean;
    const contenders = explored.filter(
        (e) => mean(e) >= bestMean - weights.outcomeEps
    );

    let best = contenders[0];
    for (let i = 0; i < contenders.length; i++) {
        const edge = contenders[i];
        if (meanMargin(edge) > meanMargin(best)) best = edge;
    }

    // Decision telemetry (issue #1893, map #1892) — records HOW the final
    // pick was decided, never changes it. `mechanism` tracks the last rule
    // that CHANGED the selected edge; with a single `OUTCOME_EPS` contender
    // the search's own argmax decided, with several the material tie-break
    // did. `finish` is the single exit: it emits the record (only when a
    // sink is installed — live play pays a null check) and returns exactly
    // what every return site returned before, `rootMoveFor(edge, rootState)`.
    // The degenerate empty-pool return above is deliberately not recorded —
    // there was no decision to classify.
    const sink = getRootDecisionSink();
    const ruleOn = (m: RootDecisionMechanism) => !disabledRules.has(m);
    let mechanism: RootDecisionMechanism =
        contenders.length > 1 ? "material-tiebreak" : "mean-reward";
    // Did the mechanism currently attributed actually CHANGE the pick (issue
    // #3399)? For the material tie-break the stage before it is the search's
    // own argmax, so a flip is a pick sitting strictly BELOW `bestMean` —
    // reward traded away for margin. Two outcome-equal edges with the SAME
    // mean are not a change: the reward stage had no opinion between them,
    // and counting that as a flip would count the order `pool` was built in.
    // `mean-reward` has nothing before it and never flips.
    let flipped = contenders.length > 1 && mean(best) < bestMean;
    // The self-harm reading belongs to the search's OWN pick, not to the
    // material tie-break's (issue #10222). When the argmax is a cast that only
    // hurts the bot and the leaf sees no gain in it
    // (`selfHarmRemovalReading`), every mean beside it is the same rollout
    // residue, and so is the subtree `meanMargin` the tie-break
    // compares: handing the pick to `pass` there settles on noise, and it
    // skips the sibling-variant ranking below, which is the one reading that
    // sees the cast's own target. MEASURED on the blade pair's board (Fatal
    // Push, revolt on, a Hill Giant beside the bot's own Emperor of Bones):
    // the Emperor cast topped the means and the tie-break took `pass` on 3 of
    // 20 seeds, while the Giant variant sat 0.005 outside `outcomeEps`. The
    // argmax goes back to the self-harm rule, which ranks every sibling and
    // holds on `pass` only when none improves on it. A tie-break winner that
    // is neither `pass` nor a sibling of the cast stands: another move kind
    // is a reading the self-harm rule has no opinion on.
    if (rootState && botId && ruleOn("self-harm-removal")) {
        const argmax = contenders.reduce((m, e) => (mean(e) > mean(m) ? e : m));
        if (
            argmax !== best &&
            argmax.move.kind === "cast-spell" &&
            (best.move.kind === "pass" ||
                // A sibling the tie-break already took is handed back only
                // when the variant ranking is on to take it again.
                (ruleOn("announcement-variant") &&
                    isCastVariantOf(best.move, argmax.move))) &&
            selfHarmRemovalReading(rootState, argmax.move, botId, weights)
                ?.noLeafGain === true
        ) {
            best = argmax;
            mechanism = "self-harm-removal";
            flipped = false;
        }
    }
    // The search's pick the `last-window-deferral` hold replaced, if it did —
    // the hold does not return, so a later rule may take it back.
    let heldFrom: Edge | undefined;
    const record = (
        edge: Edge,
        mech: RootDecisionMechanism,
        flippedByRule: boolean
    ): Move => {
        const didFlip =
            heldFrom !== undefined && edge === heldFrom ? false : flippedByRule;
        if (out) out.mechanism = mech;
        if (sink) {
            const meansDesc = explored
                .map((e) => mean(e))
                .sort((a, b) => b - a);
            const gapReward =
                meansDesc.length >= 2 ? meansDesc[0] - meansDesc[1] : null;
            sink({
                phase: rootState?.phase ?? "unknown",
                moveKind: edge.move.kind,
                choiceNode: (rootState?.pendingChoices?.length ?? 0) > 0,
                poolSize: pool.length,
                exploredSize: explored.length,
                contenderCount: contenders.length,
                bestMean,
                chosenMean: mean(edge),
                gapReward,
                gapMarginPoints:
                    gapReward === null
                        ? null
                        : gapReward / rewardPerMarginPoint(weights),
                chosenDeficitReward: bestMean - mean(edge),
                mechanism: mech,
                flipped: didFlip,
                pickIsMeanArgmax: mean(edge) === bestMean,
                ...(searchStats ?? {}),
                ...(greedyMoveKey === undefined
                    ? {}
                    : {
                          greedyMoveKey,
                          chosenMoveKey: moveKey(edge.move),
                          greedyAgrees: moveKey(edge.move) === greedyMoveKey,
                      }),
                ...(playbook
                    ? {
                          playbook: {
                              ...playbook,
                              followed:
                                  playbook.proposalKey !== null &&
                                  edge.key === playbook.proposalKey,
                          },
                      }
                    : {}),
            });
        }
        return rootMoveFor(edge, rootState);
    };
    // The land drop `free-development` takes over an outcome-equal `pass`
    // (CR 305.1: playing a land is a special action, taken in the mover's own
    // main phase with an empty stack), unless that `pass` line spends the
    // turn's one drop on a land out of exile instead.
    // Every `free-development` arm promotes a move on the premise that it
    // costs nothing; a move whose settled resolution costs its mover life,
    // poison or the game (`developmentCostsMover`) is left to the search's own
    // reading. Probed lazily, once per edge, and only for an edge that already
    // qualified on every cheaper test.
    const selfCost = new Map<Edge, boolean>();
    const freeOfSelfCost = (e: Edge): boolean => {
        if (!rootState || !botId) return true;
        let costs = selfCost.get(e);
        if (costs === undefined) {
            costs = developmentCostsMover(rootState, e.move, botId, weights);
            selfCost.set(e, costs);
        }
        return !costs;
    };
    const isLandDropOver = (e: Edge, passEdge: Edge): boolean =>
        e.move.kind === "play-land" &&
        mean(e) >= bestMean - weights.outcomeEps &&
        !(
            !!rootState &&
            !!botId &&
            defersHandDropForExileLand(
                rootState,
                botId,
                e.move,
                passEdge,
                moves
            )
        ) &&
        freeOfSelfCost(e);
    // The selector's one exit. A rule that HOLDS an action answers `pass`
    // (hold-trick, self-harm-removal, wasted-mana-hold, standing-spend-hold,
    // the `last-window-deferral` hold); the land drop is no part of what it
    // holds back: playing it taps nothing, so the held action waits behind it
    // as it did behind `pass`, and the window the hold waits for offers no
    // land drop. Those rules run after `free-development`'s own land arm, so their
    // `pass` yields to the same land here.
    const finish = (
        edge: Edge,
        mech: RootDecisionMechanism,
        flippedByRule: boolean
    ): Move => {
        if (
            edge.move.kind === "pass" &&
            mech !== "free-development" &&
            ruleOn("free-development")
        ) {
            const land = pool.find((e) => isLandDropOver(e, edge));
            if (land) return record(land, "free-development", true);
        }
        return record(edge, mech, flippedByRule);
    };

    // Colour-mode tie-break (issue #2306) — see `colorModeTiebreak`'s own doc
    // comment for why a "protection from the colour of your choice" pick needs
    // one at all. Placed BEFORE every move-kind-specific tie-break below: it
    // only ever fires for a `resolution-choice` answering a colour-mode
    // choice, so it cannot collide with the attack/block/cast-variant rules
    // that follow, and firing early keeps this rule visible in `mechanism`
    // rather than silently overwritten by a later, unrelated pass.
    if (rootState && ruleOn("colour-mode-evidence")) {
        const colorPick = colorModeTiebreak(
            rootState,
            pool,
            bestMean,
            mean,
            weights
        );
        if (colorPick && colorPick !== best) {
            best = colorPick;
            mechanism = "colour-mode-evidence";
            flipped = true;
        }
    }

    // Extra-turn structural credit (issue #244). A granted extra turn is washed
    // out of the rollout (ADR 0015 horizon + `extraTurns` popped at the turn
    // crossing), so the move is BOTH low-reward and under-visited — it falls
    // outside the visit band, exactly like the land-drop / hold-trick lines. So
    // pull extra-turn grants from the FULL `pool` (not the visit band) and credit
    // them. When a credited grant out-scores the robust pick on credited mean,
    // cast it. Placed BEFORE the land-drop / hold-trick branches (which `return`
    // early on a `pass`/dump robust pick) so a winning Time Walk pre-empts them —
    // taking the extra turn beats developing a land or holding a trick.
    if (rootState && botId && ruleOn("extra-turn-credit")) {
        const creditCache = new Map<Edge, number>();
        const creditOf = (e: Edge) => {
            let c = creditCache.get(e);
            if (c === undefined) {
                c = extraTurnRewardCredit(rootState, e.move, botId, weights);
                creditCache.set(e, c);
            }
            return c;
        };
        const credited = (e: Edge) => mean(e) + creditOf(e);
        const grants = pool.filter((e) => creditOf(e) > 0);
        if (grants.length > 0) {
            const bestGrant = grants.reduce((m, e) =>
                credited(e) > credited(m) ? e : m
            );
            if (credited(bestGrant) > credited(best))
                return finish(
                    bestGrant,
                    "extra-turn-credit",
                    bestGrant !== best
                );
        }
    }

    // Wasteful-attack tie-break. The material tie-break above can pick a purely
    // neutral attack (fully absorbed, kills nothing, no face damage) over staying
    // back, because a survived attacker leaves board material unchanged and the
    // tiny realised differences are rollout noise within `OUTCOME_EPS`. Attacking
    // for an at-best-neutral result is strictly dominated by holding — the swing
    // taps a blocker out of defence for no gain. So when the robust pick is a
    // wasteful attack, drop it (and any other wasteful attack) and keep the
    // best-material contender that is NOT wasteful: a productive attack (deals
    // damage / kills) or simply staying back. Fires only among outcome-equal
    // contenders, so an attack with real value out-rewards the field and never
    // reaches here.
    if (
        rootState &&
        ruleOn("wasteful-attack") &&
        isWastefulAttack(rootState, best.move)
    ) {
        // Pull the alternative from the FULL pool on outcome-equality alone (not
        // the `VISIT_TOL` visit band), as the hold-trick rule does: staying back
        // is the lower-variance, lower-visit line, so UCB explores the neutral
        // swing more and pushes the defensive option out of the visit band even
        // when the two are outcome-equal. Among outcome-equal, NON-wasteful
        // alternatives, keep the best-material one.
        const productive = pool.filter(
            (e) =>
                mean(e) >= bestMean - weights.outcomeEps &&
                !isWastefulAttack(rootState, e.move)
        );
        if (productive.length > 0) {
            const prev = best;
            best = productive.reduce((m, e) =>
                meanMargin(e) > meanMargin(m) ? e : m
            );
            if (best !== prev) {
                mechanism = "wasteful-attack";
                flipped = true;
            }
        }
    }

    //
    // THE EMPTY DECLARATION IS ALWAYS A CONTENDER (issue #3086 fallout, the
    // #2147 life-dependent entry). Declining to block is not a rival block —
    // it is the BASELINE `blockDeltaOf` is defined against (kills gained minus
    // blockers lost minus face taken), so excluding it leaves the tie-break
    // ranking declared blocks against each other with the null option missing,
    // and the only survivor of "every block here is a pure material loss" gone.
    // It is excluded exactly when the gate is least trustworthy. `outcomeEps`
    // is a band on MEAN REWARD, and reward carries material only inside
    // +/-`materialFull` (`materialSignal` clips): in a position already a
    // thousand-odd points behind, every leaf maps to the same clipped reward,
    // so the reward spread between "chump" and "decline" is not a material
    // reading at all — it is the residue of which rollouts happened to reach a
    // terminal. MEASURED on the #2147 board (4 x Craw Wurm into a lone Grizzly
    // Bears, defender at 40): leaf `evaluate` prefers declining by 125 points
    // and `blockDeltaOf` by 120, while mean reward prefers the chump by 0.035
    // at EVERY budget from 400 to 3200 iterations — a stable gap under the 0.05
    // gate, so the correct move survived only while sampling noise stayed
    // small enough to keep it inside the band, and a search-model change that
    // moved the noise (PR #3092's restored declare-blockers priority window)
    // flipped it. Admitting the baseline unconditionally is also the same
    // shape every other rule in this function already uses -- the lower-
    // variance, lower-visit line is pulled from the FULL pool -- and it does
    // not make the bot block-shy: `blockDeltaOf` folds in
    // `lethalUnblockedDelta`, worth +/-2 x `winScore`, so a block that stops
    // lethal still out-scores declining by a margin nothing here can reach
    // (blade charter scenario 4, the same board at 20 life, still blocks).
    // Block-quality tie-break. A block decision is decided by the same material
    // tie-break / rollout noise, which cannot tell a clean kill-block from a
    // wasteful over-commit: a double chump that loses two creatures to kill
    // nothing leaves the same board as a single chump in most rollouts, so it can
    // win on noise. `declaredBlockDelta` is the principled measure of a declared
    // block's worth, so among outcome-equal block contenders keep the highest —
    // it preserves a genuinely good block (a kill / favourable trade scores top)
    // while rejecting a dominated over-commit. Pulled from the full pool on
    // outcome-equality (not the visit band), as the hold-trick rule is: the
    // lighter block is the lower-variance, lower-visit line.
    if (
        rootState &&
        botId &&
        ruleOn("block-quality") &&
        best.move.kind === "declare-blockers"
    ) {
        const blocks = pool.filter(
            (e) =>
                e.move.kind === "declare-blockers" &&
                (mean(e) >= bestMean - weights.outcomeEps ||
                    isEmptyBlockDeclaration(e.move))
        );
        // A block whose exchange DOMINATES a contender's is a contender too
        // (`blockOutcomeDominates`), whatever its mean reward. The reward band
        // is only as good as the subtrees under it: a time-capped search gives
        // each declaration a handful of visits, and the opponent's node below
        // each one is still an average over its untried replies, so one block
        // can out-reward a strictly better one by more than `outcomeEps` for
        // reasons that have nothing to do with the block. Admission only — the
        // pick below is still the best `deltaOf`, trick caution included.
        const exchanges = new Map<Edge, BlockExchange | null>();
        const exchangeOf = (e: Edge) => {
            if (!exchanges.has(e)) {
                exchanges.set(
                    e,
                    blockExchangeOf(rootState, e.move, botId, weights)
                );
            }
            return exchanges.get(e)!;
        };
        // The empty declaration is never a base: it is admitted without any
        // reward evidence, and a block the exchange arithmetic misreads (an
        // on-block trigger, a first striker) would otherwise "dominate" it
        // for free. One pass suffices — dominance is transitive.
        const bases = blocks.filter((e) => !isEmptyBlockDeclaration(e.move));
        const outside = pool.filter(
            (e) => e.move.kind === "declare-blockers" && !blocks.includes(e)
        );
        for (let i = 0; i < outside.length; i++) {
            const e = outside[i];
            const x = exchangeOf(e);
            if (!x) continue;
            const dominates = bases.some((b) => {
                const y = exchangeOf(b);
                return y !== null && blockOutcomeDominates(x, y);
            });
            if (dominates) blocks.push(e);
        }
        if (blocks.length > 0) {
            const prev = best;
            // The determinized lens when the caller had a sampler (issue
            // #2876) — the SAME worlds, deck knowledge included, that the tree
            // and the rollouts reason over. Reading `rootState` here is what
            // made every opponent model structurally invisible to a block.
            const deltaOf = (e: Edge) =>
                blockLens
                    ? blockLens(e.move)
                    : blockDeltaOf(rootState, e.move, botId, weights);
            best = blocks
                .map((e) => ({ e, delta: deltaOf(e) }))
                .reduce((m, x) => (x.delta > m.delta ? x : m)).e;
            if (best !== prev) {
                mechanism = "block-quality";
                flipped = true;
            }
        }
    }

    // Announcement-variant tie-break (generalises issue #365).
    // When the robust pick names targets, rank it against every outcome-equal
    // SIBLING variant of the same announcement — the other targets, the other X
    // values, the other modes — by `castVariantScore` and take the best. This
    // subsumes the #365 friendly-vs-enemy redirect (a self-targeted removal
    // scores below its enemy-targeted sibling on the resolved margin term) and
    // adds the beneficial mirror the margin is blind to (an aura handed to the
    // opponent scores below the same aura on the bot's own permanent, on the
    // beneficence term).
    //
    // Both announcement sites qualify (PR #1914 review finding 3): a cast
    // (CR 601.2c) and an ACTIVATED ability (CR 602.2b). Every term is
    // move-kind-agnostic — `resolvedMarginDelta` probes any move,
    // `misdirectedTargetCount` reads `move.targets` against an `EffectOp[]` —
    // so restricting to casts only left Garruk Wildspeaker's "+1: Untap two
    // target lands" free to untap the OPPONENT's lands on rollout noise.
    // The third site is a TRIGGER's targets (CR 603.3d): its
    // controller answers a raised selection with a `submit-target`, and a
    // kicked discard trigger left unranked here discarded the bot's own hand.
    //
    // Pulled from the FULL `pool` on outcome-equality alone (not the visit
    // band), as the land-drop / hold-trick rules are: the alternative is the
    // lower-variance, lower-visit line. Because it fires ONLY among
    // outcome-equal siblings, a variant with REAL value out-rewards the field
    // and never reaches here.
    //
    // Outcome-equality is an ABSOLUTE band, so at a root whose best mean is
    // already inside `outcomeEps` of zero a sibling that loses every rollout
    // still qualifies — and the resolved margin, which counts what a pay-life
    // sweep kills and not the life it cost, ranks it first. `variantOutranks`
    // closes that: a sibling whose cost or resolution loses the mover the game
    // never displaces one that does not.
    if (
        rootState &&
        botId &&
        (best.move.kind === "cast-spell" ||
            best.move.kind === "activate-ability" ||
            // A retarget / copy-retarget (CR 115.7, 707.10c) re-points a
            // SPELL's targets: a different question, left unranked here.
            (best.move.kind === "submit-target" &&
                rootState.pendingTarget?.kind === "trigger"))
    ) {
        // Issue #9964 — the self-harm reading, taken BEFORE the variant
        // ranking. When the picked cast only hurts the bot and the leaf sees no
        // gain in it, the means of its siblings are the same rollout
        // residue as its own, so outcome-equality is no bar for them either:
        // every visited sibling is ranked. Measured on the issue's board plus
        // an opposing mana value 4 creature in revolt's reach: the old gate
        // cast at the bot's own Emperor on 3 of 23 seeds, the Giant variant
        // `outcomeEps` below it.
        const selfHarmReadings = new Map<
            Edge,
            ReturnType<typeof selfHarmRemovalReading>
        >();
        const selfHarmOf = (e: Edge) => {
            if (!selfHarmReadings.has(e)) {
                selfHarmReadings.set(
                    e,
                    selfHarmRemovalReading(rootState, e.move, botId, weights)
                );
            }
            return selfHarmReadings.get(e) ?? null;
        };
        const noGainSelfHarm =
            ruleOn("self-harm-removal") &&
            selfHarmOf(best)?.noLeafGain === true;
        if (ruleOn("announcement-variant")) {
            const scoreCache = new Map<
                Edge,
                ReturnType<typeof castVariantScore>
            >();
            const scoreOf = (e: Edge) => {
                let s = scoreCache.get(e);
                if (s === undefined) {
                    s = castVariantScore(rootState, e.move, botId, weights);
                    scoreCache.set(e, s);
                }
                return s;
            };
            const variants = pool.filter(
                (e) =>
                    (noGainSelfHarm ||
                        mean(e) >= bestMean - weights.outcomeEps) &&
                    isCastVariantOf(e.move, best.move)
            );
            // Issue #6985 — a starved root opens only a few of an
            // announcement's target siblings (25 targets against ~15
            // iterations in the reported game), so the visited pool alone can
            // hold nothing but misdirected variants while the right one was
            // never opened. At a STARVED root only, every UNOPENED sibling of a
            // cast or an activation joins the ranking as a stand-in carrying
            // the picked edge's rollouts: `mean` blends in the sibling's own
            // 1-ply prior (the only evidence about it), and it must clear the
            // same outcome-equality bar a visited sibling does. A root with the
            // budget to open its children never takes this path, so a variant
            // the search actually valued is never overridden by a static score
            // standing in for a rollout that was never run. A trigger's
            // `submit-target` keeps the visited pool only: the root prunes
            // dominated trigger targets on purpose
            // (`withoutDominatedTriggerTargets`), and an unopened one there may
            // be one of them.
            if (
                starved &&
                (best.move.kind === "cast-spell" ||
                    best.move.kind === "activate-ability")
            ) {
                const eList = unopenedVariantEdges(root, moves, best);
                for (let i = 0; i < eList.length; i++) {
                    const e = eList[i];
                    if (
                        noGainSelfHarm ||
                        mean(e) >= bestMean - weights.outcomeEps
                    ) {
                        variants.push(e);
                    }
                }
            }
            for (let i = 0; i < variants.length; i++) {
                const edge = variants[i];
                if (variantOutranks(scoreOf(edge), scoreOf(best))) {
                    best = edge;
                    mechanism = "announcement-variant";
                    flipped = true;
                }
            }
        }

        // Self-harm hold (issue #365). No sibling variant improved on
        // a cast that only lowers the bot's own material margin: hold the Spell
        // rather than destroy its own board. Deliberately keyed on the MARGIN
        // shape alone — a beneficence misdirection with no better sibling (a
        // "target opponent draws" punisher, which can only point at the
        // opponent) must still be castable, so it never triggers a hold.
        // `selfHarmRemovalReading` stays CAST-only by construction
        // (`targetsOnlyOwnPermanents` rejects any other kind): "hold it for
        // later" is a spell-in-hand affordance, and an already-on-board ability
        // that only hurts the bot loses on reward, not by being held.
        //
        // `pass` is a contender on outcome-equality — OR unconditionally when
        // the leaf sees no gain in the cast (`selfHarmRemovalReading`): the
        // reward band blind to the drop (issue #9964), or the reward seeing it
        // while the means invert it, the `pass` edge's rollouts replaying the
        // spell at the bot's own permanents. `outcomeEps` is a
        // band on MEAN REWARD, and reward carries material only inside
        // +/-`materialFull`: a bot already that far behind maps the cast's
        // settled position and the untouched one to the same clipped reward,
        // so the gap between the two means is not a reading of the loss at
        // all, only the residue of which rollouts reached a terminal. MEASURED
        // on the issue's board (Fatal Push with revolt, the opponent's
        // creatures all above mana value 4, only the bot's own 2-drops in
        // reach): every candidate's one-ply reward is the floor 0.25 while
        // the settled margin drops 168 (Phelia) and 413 (Emperor of Bones),
        // and the hold fired only on the seeds whose noise kept `pass` inside
        // the band. The same gate distrust, and the same admission, as the
        // empty block declaration in the block-quality rule above.
        if (ruleOn("self-harm-removal")) {
            const selfHarm = selfHarmOf(best);
            const hold =
                selfHarm &&
                pool.find(
                    (e) =>
                        e.move.kind === "pass" &&
                        (selfHarm.noLeafGain ||
                            mean(e) >= bestMean - weights.outcomeEps)
                );
            if (hold) return finish(hold, "self-harm-removal", hold !== best);
        }

        // Wasted-mana hold (CR 106.4 / 500.4). A cast whose resolution leaves
        // the bot holding floating mana nothing in the position can spend — a
        // ritual with an empty hand, Metamorphosis' creature-only mana with no
        // creature spell to pay for — burns a card, and with an additional
        // sacrifice cost a creature too, for a resource that empties unused at
        // the end of the step. The LEAF evaluation says so plainly (the
        // reported Metamorphosis line scores 218 for `pass` against −12 for the
        // cast), but the root pick is settled on the ACCUMULATED `meanMargin`,
        // and the `pass` edge's own subtree contains the very same blunder one
        // ply deeper, which drags its mean below the cast's — so the cast wins
        // the material tie-break at EVERY budget, `hard` included. This is the
        // same washing `project_combat_eval_washed_at_horizon` describes, and
        // the same answer: encode the preference as a root tie-break.
        //
        // Fires only when `pass` is outcome-equal, so a ritual that actually
        // enables something out-rewards the field and never reaches here, and
        // the spender test is the position's own legal move list — no card
        // names, no per-card registry (ADR 0102).
        if (
            ruleOn("wasted-mana-hold") &&
            isWastedManaCast(rootState, best.move, botId, weights)
        ) {
            const hold = pool.find(
                (e) =>
                    e.move.kind === "pass" &&
                    mean(e) >= bestMean - weights.outcomeEps
            );
            if (hold) return finish(hold, "wasted-mana-hold", hold !== best);
        }
    }

    // Free-development tie-break (ADR 0020 §1, issue #206; extended for free
    // mana sources and mana dorks). A land — and likewise a FREE MANA SOURCE (a
    // Mox, Black Lotus, a 0-cost mana artifact; `isFreeManaSourceCast`) or a MANA
    // DORK (Birds of Paradise, Llanowar Elves; `isManaDorkCast`) — has no option
    // cost in this engine: there is no bluff or hidden-information value to
    // holding it, a sorcery-speed permanent carries no instant-speed option to
    // defer, so deferring it is never right. All develop board/mana that washes
    // out of the rollout, so `pass` can win the material tie-break on noise (the
    // bot sat on its only land; preferred `pass` over `cast Mox Jet`; sat on
    // Birds of Paradise on an empty board with a Mox down). When the robust pick
    // is `pass` but an outcome-equal land drop, free-mana-source cast OR mana-dork
    // cast exists (within `OUTCOME_EPS` of the best mean reward), develop it
    // instead. Fires ONLY on outcome-equality, so it can
    // never override a genuine decision, and this arm never overrides a
    // non-`pass` robust pick. Generalizes the issue-#149 "land drop strictly positive" invariant to
    // the tie-break (a strictly-better development already wins on mean reward and
    // never reaches this branch).
    //
    // Pulled from the full `pool` on outcome-equality alone — NOT gated on the
    // `VISIT_TOL` visit band (same as the hold-trick rule below). When `pass`
    // out-rewards the development by a hair (rollout noise inside `OUTCOME_EPS`),
    // UCB explores `pass` more and the develop move falls out of the visit band
    // even though the two are outcome-equal. Gating on `contenders` (visit-band)
    // would then silently drop it — exactly the mana-screwed case where the bot
    // sat on its only land rather than developing it.
    //
    // A BANKING special action — one that exiles a card from hand under a
    // cast grant opening on a LATER turn: foretell (CR 702.143a), plot
    // (CR 702.170d) — is the same shape: the banked card is
    // latent material exactly as the hand card was (`evaluate`'s hand term,
    // `exileCastLatent`), the mana it taps empties at the end of the step
    // (CR 106.4 / 500.5) when nothing else in the position spends it, and the
    // cheaper later cast it buys lies past the rollout horizon — so the two
    // lines reach outcome-equal rollout leaves and `pass` wins the tie on
    // noise. The ONE thing the mana can forfeit is an option held open THIS
    // turn — a castable instant, a paid activation (`flexibility`) — and the
    // rollout washes that out too (the lands untap), so the action is taken
    // only when it keeps the mover's `flexibility` term unchanged
    // (`banksCardKeepingHeldOptions`; pinned in `foretell.bot.test.ts` and the
    // plot blade pair), and only once the turn's sorcery-speed plays are behind
    // it (`isLastBankingWindow`: postcombat main or later) — earlier, the
    // `pass` edge still reaches that window, and mana tapped in upkeep could
    // starve a main-phase play the rollout does not see. The action is told
    // by what it DOES (the card lands under a later-opening grant), never by
    // its kind, so the next banking keyword needs no edit here.
    if (best.move.kind === "pass" && ruleOn("free-development")) {
        const develop = pool.find(
            (e) =>
                mean(e) >= bestMean - weights.outcomeEps &&
                (isLandDropOver(e, best) ||
                    (!!rootState &&
                        !!botId &&
                        isLastBankingWindow(rootState) &&
                        banksCardKeepingHeldOptions(
                            rootState,
                            botId,
                            e.move
                        )) ||
                    (!!rootState &&
                        (isFreeManaSourceCast(rootState, e.move, botId) ||
                            isManaDorkCast(rootState, e.move, botId)))) &&
                freeOfSelfCost(e)
        );
        if (develop)
            return finish(develop, "free-development", develop !== best);
    }

    // The same rule when the robust pick is ANOTHER cast at sorcery timing: a
    // free mana source goes first (issue #8296). Not a preference between two
    // boards, but between two ORDERS of one set of plays. The source spends
    // nothing, so every line through the other cast stays open behind it (same
    // leaves, same feature vector, and the cast is re-weighed at the next
    // decision), and its mana opens lines that spending first closes. So the
    // value of going first is at least the other's, yet its MEAN can read lower:
    // the wider node opens more of its own replies, and with reward differences
    // this small against `ucbC` their visits stay near-uniform, so the weakest
    // reply dilutes it (measured: the best line anywhere in the tree ran through
    // the source, whose edge still lost on mean and on margin). No evaluation
    // term can repair an estimator; the leaves are already ranked right. A taxed
    // source (`tapPlan`) does spend mana, and one that adds none
    // (`freeSourceAddsMana`) has nothing to go first for.
    if (
        rootState &&
        botId &&
        ruleOn("free-development") &&
        best.move.kind === "cast-spell" &&
        rootState.stack.length === 0 &&
        isSorceryTimingFor(rootState, botId) &&
        !isFreeManaSourceCast(rootState, best.move, botId)
    ) {
        const first = pool.find(
            (e) =>
                mean(e) >= bestMean - weights.outcomeEps &&
                e.move.kind === "cast-spell" &&
                e.move.tapPlan.length === 0 &&
                isFreeManaSourceCast(rootState, e.move, botId) &&
                freeSourceAddsMana(rootState, botId, e.move, weights) &&
                freeOfSelfCost(e)
        );
        if (first) return finish(first, "free-development", true);
    }

    // The same rule, the other way round: the robust pick is a HAND land drop
    // that `defersHandDropForExileLand` says the outcome-equal `pass` should
    // wait with (the first arm above already declines to swap it in). The
    // mean of the deferred line can read lower for the reason the arm above
    // gives: its node carries the extra land decision whose weak replies
    // dilute it, and the material tie-break then ranks the diluted margin.
    if (
        rootState &&
        botId &&
        ruleOn("free-development") &&
        best.move.kind === "play-land"
    ) {
        const hold = pool.find(
            (e) =>
                mean(e) >= bestMean - weights.outcomeEps &&
                defersHandDropForExileLand(
                    rootState,
                    botId,
                    best.move,
                    e,
                    moves
                )
        );
        if (hold) return finish(hold, "free-development", true);
    }

    // Hold-the-trick tie-break (ADR 0021, issue #229). The mirror image of the
    // land-drop rule. A combat trick / instant-speed answer held in hand DOES
    // carry option value — it can respond to what the opponent does — so spending
    // it at sorcery speed for a marginal payoff destroys that option. When the
    // robust pick is to DUMP such a trick at sorcery speed but PASS (hold it) is
    // an outcome-equal contender (within `OUTCOME_EPS`), keep the option: a held
    // trick is never worse than a dumped one when the two are outcome-equal, and
    // the dump is then pure rollout noise (the canonical 2/2 + Giant Growth, where
    // the cautious opponent neutralises the trade-up, so hold ≈ dump on mean and
    // the low-variance dump would otherwise win the material tie-break). Fires
    // ONLY on outcome-equality, so a dump with REAL value (a lethal pump, a
    // must-cast answer) wins on mean reward and never reaches this branch.
    //
    // Extended to ACTIVATIONS by issue #1890 (items 2 and 4): an instant-speed
    // activated ability is the battlefield mirror of a held instant, and a
    // manland animation with the mover's own combat already behind it is the
    // same shape with no window left at all. Both are pulled from the full pool
    // on outcome-equality alone, exactly as the cast case is.
    if (
        rootState &&
        ruleOn("hold-trick") &&
        (isSorcerySpeedTrickDump(rootState, best.move) ||
            (!!botId &&
                (isPointlessSelfActivation(rootState, botId, best.move) ||
                    activationBuysNothing(
                        rootState,
                        botId,
                        best.move,
                        weights
                    ))))
    ) {
        // Hold (`pass`) qualifies when it is outcome-equal on MEAN REWARD (within
        // `OUTCOME_EPS`) — NOT gated on the `VISIT_TOL` visit count the land-drop
        // rule uses. The held line is intrinsically lower-visit / higher-variance
        // (the multi-step ambush), so it may not reach the visit band even when it
        // is outcome-equal; but spending a trick at sorcery speed for an
        // outcome-equal result is strictly dominated by keeping the option, so the
        // visit count must not decide it. Pulled from the full `pool` for the same
        // reason. A dump with REAL value out-rewards `pass` by more than
        // `OUTCOME_EPS` and never reaches here.
        const hold = pool.find(
            (e) =>
                e.move.kind === "pass" &&
                mean(e) >= bestMean - weights.outcomeEps
        );
        if (hold) return finish(hold, "hold-trick", hold !== best);
    }

    // Keep mana open, HOLD half (issue #4757, PRD #4754): a deferrable
    // action (`isDeferrableAction`) in a window earlier than the opponent's
    // end step (CR 513.1) waits for it unless it beats `pass` by more than
    // `OUTCOME_EPS` — also through a stack of opposing objects that cannot
    // touch the bot's side (`throughInertStack`: priority comes back after
    // each resolves, CR 117.3b). Identical-vector proof (ADR 0124 §5): acting now and at
    // the last window reach the same board, so no weight separates them
    // (issue #4757 records the measurement). `waitsUnchanged` checks that
    // premise per action. Standing spends (a fetchland) stay with
    // `standing-spend-hold` / `last-window-fire`; floating mana empties with
    // the step (CR 106.4 / 500.5). Subsumes the #2248 flash-permanent shape.
    // Does NOT return: `resolved-payoff` and `last-window-fire`'s pre-attack
    // arm may still credit an action over the held `pass`; `heldFrom` keeps
    // telemetry's `flipped` honest when one takes the search's pick back.
    if (
        rootState &&
        !!botId &&
        ruleOn("last-window-deferral") &&
        !isLastDeferralWindow(rootState, botId) &&
        !floatsMana(rootState, botId) &&
        defersPastStack(rootState, botId, best.move, weights) &&
        !isStandingSpendActivation(rootState, botId, best.move)
    ) {
        const hold = pool.find(
            (e) =>
                e.move.kind === "pass" &&
                mean(e) >= bestMean - weights.outcomeEps
        );
        if (hold && waitsUnchanged(rootState, botId, best.move, weights)) {
            heldFrom = best;
            flipped = true;
            best = hold;
            mechanism = "last-window-deferral";
        }
    }

    // Standing-spend HOLD (issue #3319) — the MISSING HALF of the last-window
    // FIRE rule directly below, and the reason the issue-#3192 fix held in the
    // bot's own main phase and not in a real game.
    //
    // The hold-the-trick rule above is gated on `isSorceryTimingFor`: it only
    // ever looks at the mover's OWN sorcery window. Every other priority the
    // bot holds — the opponent's upkeep, draw, main, end step — leaves an
    // activation that DESTROYS ITS OWN SOURCE for a marginal payoff with
    // nothing between it and the material tie-break. MEASURED on the issue's
    // board (Walking Ballista on its last +1/+1 counter, both players on 20,
    // no other permanent), 400 iterations, seeds 0xb1ade/1/2: in
    // PRECOMBAT_MAIN the pick is `pass` on `mechanism: hold-trick`, and at the
    // opponent's END_STEP the SAME board picks the shot at the face on
    // `mechanism: material-tiebreak`, `contenderCount: 4`, `gapReward` 0.0038
    // against the 0.05 outcome band — all four root moves outcome-equal, so
    // the reward never decided it and the accumulated subtree margin did.
    //
    // The FIRE rule below already owns exactly this trade in exactly this
    // vocabulary; it just only answers one of its two directions. It converts
    // when the robust pick is `pass` AND firing pays. This is the other
    // direction: the robust pick IS the spend and firing does NOT pay, so an
    // outcome-equal `pass` keeps the permanent. Same predicates
    // (`isStandingSpendActivation`, `firingBeatsHolding`), same
    // `OUTCOME_EPS` gate, and structurally disjoint from the FIRE rule — that
    // one requires `best.move.kind === "pass"`, this one requires an
    // activation — so neither can pre-empt the other and their order is
    // immaterial.
    //
    // Fires in ANY window rather than only the last one, because the argument
    // does not depend on which window it is: a spend that leaves the immediate
    // position no better than standing pat is dominated by keeping the
    // permanent, and the FIRE rule remains the single place a conversion is
    // licensed. A spend with REAL value out-rewards `pass` by more than
    // `OUTCOME_EPS` (the fire half of the issue-#3192 pair, opponent on 1,
    // wins on `mechanism: mean-reward` with `contenderCount: 1`) and never
    // reaches here.
    //
    // The COMBAT is owned too (issue #3369), which it was not when this rule
    // shipped: it was excluded wholesale, on the ground that
    // `firingBeatsHolding` compared `policyValue` after the move against a bare
    // `evaluate` on the root and the two agree only with combat torn down. That
    // exclusion left the bot attacking with a creature and spending it one step
    // later, so the probe was made symmetric instead (see `firingBeatsHolding`)
    // and the blanket gate replaced by `isInPendingCombatExchange`, which asks
    // the narrower question the hold actually depends on: would the permanent
    // still BE there to keep. A creature standing in a live exchange may be
    // dead either way, and spending it first is then right — combat value also
    // washes out at the search horizon
    // (`project_combat_eval_washed_at_horizon`), so the predicate fails open
    // rather than trying to price the exchange.
    // EXCLUDED with a NON-EMPTY STACK, and this is the same exclusion
    // `isSorceryTimingFor` already gives the hold-the-trick rule ("a main phase
    // with something on the stack is a response window, which is where an
    // activation belongs"). A response window is precisely where spending the
    // permanent is RIGHT: an opponent's removal spell aimed at it means holding
    // extracts nothing at all. `firingBeatsHolding` cannot see that — `evaluate`
    // does not model the stack, so a permanent already doomed by a spell on it
    // scores at full value in the holding baseline, the probe reads "alive, no
    // payoff" against "dead, small payoff", and the rule would hold a Ballista
    // through the Bolt that kills it. An empty stack also keeps the probe
    // comparable in the first place: `policyValue` only settles the stack when
    // it holds exactly ONE item, so an activation resolving underneath an
    // opponent's spell yields no payoff at all and the hold becomes automatic.
    //
    // KNOWN LIMITATION, stated rather than papered over: `evaluate` is blind to
    // pending DELAYED TRIGGERS too, so a permanent doomed by one ("sacrifice it
    // at the beginning of the end step") reads as fully standing in the holding
    // baseline, and an outlet on it is held rather than cashed. Narrower and
    // rarer than the stack case, and the empty-stack gate does not cover it; if
    // a blade position ever shows it costing the bot a real play, the narrowing
    // goes here.
    //
    // EXCLUDED when the activation creates a TURN CONTROL over another player
    // (CR 724.1, ADR 0181 Amendment I) — the first such narrowing. What it
    // buys is the controlled player's next turn, and `evaluate` does not read
    // a pending `turnControls` entry, so the one-ply probe scores the fired
    // side as "the permanent lost, nothing gained" and the rule held a
    // Mindslaver on 5/5 seeds where the search's own mean preferred firing.
    // No flat price for the pending turn closes it: below the standing
    // permanent's worth (≈ 212 on the measured board) the rule still holds,
    // above what the controlled turn realizes in the rollouts (≈ 113) the
    // `pass` line wins by firing later and banking an unplayed turn at the
    // leaf. So the search decides — the turn is played inside the horizon, in
    // the Bot's interest (`Edge.interest`).
    if (
        rootState &&
        rootState.stack.length === 0 &&
        !!botId &&
        ruleOn("standing-spend-hold") &&
        isStandingSpendActivation(rootState, botId, best.move) &&
        !isInPendingCombatExchange(rootState, best.move.cardInstanceId) &&
        !sacrificeCostHasDoomedFodder(rootState, botId, best.move) &&
        !firingBeatsHolding(rootState, botId, best.move, weights) &&
        !createsTurnControl(rootState, botId, best.move, weights) &&
        !activationFetchesLandForOpenDrop(rootState, botId, best.move)
    ) {
        const hold = pool.find(
            (e) =>
                e.move.kind === "pass" &&
                mean(e) >= bestMean - weights.outcomeEps
        );
        if (hold) return finish(hold, "standing-spend-hold", hold !== best);
    }

    // Resolved-payoff CREDIT (issue #3388) — the POSITIVE half of the
    // self-harm hold above, and the half without which the bot can refuse a
    // cheat-into-play line but never take one.
    //
    // `self-harm-removal` asks exactly one question of a self-confined cast —
    // does its SETTLED resolution lower my material margin — and acts on the
    // answer in one direction only. A hold rule can only ever refuse
    // (`ai/blade/registry.ts`, the cheat-into-play pair's note), so the line
    // whose settled resolution strictly PAYS was left to the ordinary material
    // tie-break, and that tie-break cannot see it: the `meanMargin` it compares
    // is accumulated over the whole SUBTREE, and the `pass` subtree explores
    // casting the SAME spell one ply later, so it carries the identical payoff
    // (and the identical cost) and the two means differ by rollout noise.
    // MEASURED on the issue-#3293 pair at the production budget: cheating a
    // Vaultborn Tyrant in for {1}{U} settles at +201.6 material against
    // declining, and `pass` still won on `mechanism: material-tiebreak` with
    // both edges inside `OUTCOME_EPS`.
    //
    // Same gate as the hold, so the two are one rule read in both directions:
    // `reachesOnlyOwnSideThroughChoice` keeps it to an announcement whose whole
    // reach is the mover's own side (a resolution that can touch the opponent
    // is priced by the search, not by a leaf probe of the mover's own board),
    // and `resolvedMarginDelta` is the same leaf-decisive measurement, read for
    // a strict GAIN instead of a strict loss. Fires only on outcome-equality,
    // so a cast with real reward already wins on mean and never reaches here,
    // and only when the robust pick is `pass` — with a cast already picked
    // there is nothing to credit.
    //
    // `stack.length === 0`, for the reason `standing-spend-hold` and
    // `last-window-fire` both give in this same vocabulary (PR review finding
    // B1): `resolvedMarginDelta` settles with `floorDepth: 0`, so with an
    // opponent's announcement underneath it drains that one too while its
    // `before` baseline does not, and the two sides then differ by the
    // opponent's spell rather than by the decision. A symmetric sweeper on the
    // stack would read as a self-confined cast "paying" for a resolution worth
    // nothing.
    //
    // ORDER. Both holds require `best` to be a cast/activation, and it is
    // `pass` here, so neither can collide. Two rules can: `free-development`
    // above returns on an outcome-equal land drop, mana source or dork and is
    // deliberately left AHEAD — an untaken land drop is a turn the
    // cheat-into-play line still has — and `last-window-fire` below credits an ACTIVATION where this
    // credits a `cast-spell`, so the two are disjoint per EDGE but not per
    // POSITION. With a qualifying cast and a qualifying last-window activation
    // both outcome-equal, this placement takes the cast: the deferred
    // activation is by construction still there next turn, and the cast is
    // priced on its own resolution.
    if (
        rootState &&
        !!botId &&
        rootState.stack.length === 0 &&
        ruleOn("resolved-payoff") &&
        best.move.kind === "pass"
    ) {
        // Ranked by `meanMargin`, not `pool.find`'s first-match (issue #4785
        // review finding): a card can announce several outcome-equal
        // variants (a tap plan, a mode) that ALL qualify for the credit — the
        // same shape `free-development`'s own `VARIANT` test below covers
        // (`search.bot.test.ts`, two tap plans for the same Seal of Doom
        // cast), which ranks by `meanMargin` rather than taking the pool's
        // first entry. Without the ranking here, `resolved-payoff` firing
        // FIRST (deliberately, see ORDER above) would silently override that
        // ranking with pool-insertion order.
        let payoff: Edge | undefined;
        for (let i = 0; i < pool.length; i++) {
            const e = pool[i];
            if (e.move.kind !== "cast-spell") continue;
            if (mean(e) < bestMean - weights.outcomeEps) continue;
            if (
                !(
                    reachesOnlyOwnSideThroughChoice(rootState, e.move, botId) ||
                    isSelfConfinedVanillaPermanentCast(rootState, e.move, botId)
                )
            ) {
                continue;
            }
            if (resolvedMarginDelta(rootState, e.move, botId, weights) <= 0) {
                continue;
            }
            if (!payoff || meanMargin(e) > meanMargin(payoff)) payoff = e;
        }
        if (payoff) return finish(payoff, "resolved-payoff", payoff !== best);
    }

    // Resolved-payoff CREDIT, CHOICE half (issue #4218) — the same rule read at
    // a mid-resolution decision instead of at the announcement. An OPTIONAL
    // put of a card from the mover's own hand onto its own battlefield (Show
    // and Tell's pick, Sneak Attack's, an Elvish Piper put) has an empty answer
    // that plays exactly the part `pass` plays above: the decline. And the
    // material tie-break loses it the same way. MEASURED on the reported
    // position rebuilt: the second chooser, facing a Shivan Dragon the caster
    // just put in, holds a Serra Angel; the settled pick reads −41 against
    // −89 for declining, yet the two edges tie inside `OUTCOME_EPS` (0.404 vs
    // 0.407) and the SUBTREE `meanMargin` ranks the decline first (−133 vs
    // −178) — the rollouts after the put see the Angel traded off in combat,
    // while the card kept in hand holds its latent worth to the horizon. 5/5
    // seeds declined at 400 iterations; the caster's own pick declined on 1/5
    // seeds at 100.
    //
    // What differs from the cast half is the baseline. There, `pass` changes
    // nothing now, so the delta is read against the position as it stands.
    // Here the decline is itself a resolution step, so each answer is SETTLED
    // (bounded to the resolving item — never the stack underneath) and
    // compared with the settled decline, and only at the SAME frontier
    // (`settledPutReading`): both finished, or both stopped at once on the
    // next chooser's pick. The second is the caster's case, and it reads the
    // mover's OWN put before later choosers answer — the opponent's reply,
    // which may depend on that put, is on neither side. What it measures is
    // the body entering against the card staying in hand; a reading at any
    // other frontier fails closed to the ordinary tie-break.
    //
    // The reach gate is the generator's own (`isOptionalOwnBattlefieldPut`):
    // the mover's own hand to the mover's own battlefield, read off the
    // source's Effect Script and fail-closed on an unwalkable one. A pick
    // whose settled position is WORSE than declining — a clone with nothing to
    // copy dies on entry — is not credited, and the decline stands.
    if (
        rootState &&
        !!botId &&
        ruleOn("resolved-payoff") &&
        best.move.kind === "resolution-choice" &&
        best.move.cardInstanceIds.length === 0
    ) {
        const put = optionalPutPayoff(
            rootState,
            botId,
            best,
            pool.filter((e) => mean(e) >= bestMean - weights.outcomeEps),
            weights
        );
        if (put) return finish(put, "resolved-payoff", put !== best);
    }

    // Free-development, third class (issue #4070): an untargeted sorcery-speed
    // artifact or enchantment whose worth is an activated ability its
    // controller holds (`isSorcerySpeedPermanentCast` carries the argument).
    // Placed AFTER `resolved-payoff` on purpose: a cast with a measured
    // positive payoff must win over one that is merely outcome-equal, and this
    // class carries no payoff of its own to compare. Same mechanism name as
    // the land / mana-source / dork class above — one rule, one allowlist row —
    // split in code only because that class returns before `resolved-payoff`
    // and this one must not.
    //
    // Several outcome-equal variants of the ONE card (a tap plan, an X) all
    // qualify; the choice among them is the material tie-break's own ranking,
    // `meanMargin`, not the pool's insertion order.
    if (rootState && best.move.kind === "pass" && ruleOn("free-development")) {
        let develop: Edge | undefined;
        for (let i = 0; i < pool.length; i++) {
            const e = pool[i];
            if (mean(e) < bestMean - weights.outcomeEps) continue;
            if (!isSorcerySpeedPermanentCast(rootState, e.move, botId))
                continue;
            if (!freeOfSelfCost(e)) continue;
            if (!develop || meanMargin(e) > meanMargin(develop)) develop = e;
        }
        if (develop)
            return finish(develop, "free-development", develop !== best);
    }

    // Last-window FIRE — the mirror of the hold rule above, and
    // the half that makes it a discipline rather than a refusal. The hold rule
    // defers a sacrifice engine out of the mover's own main phase; something has
    // to spend it, or the bot simply never converts.
    //
    // The window is the OPPONENT's end step (CR 513.1): the last priority the
    // bot holds before its own turn begins, so deferring past it no longer buys
    // information — it just pushes the payoff a whole turn cycle back, and a
    // permanent the engine builds arrives a turn later than it had to (the
    // Elemental that could have been attack-legal, CR 302.6).
    //
    // Why this cannot ride on the material tie-break that already exists: the
    // `meanMargin` it compares is accumulated over the whole SUBTREE, and both
    // subtrees here contain the same future activation — `pass` keeps the
    // option and takes it later in the rollout, `activate` has taken it
    // already. So the accumulation is measuring rollout noise rather than the
    // decision, and it measured it backwards in the issue's position: `pass`
    // 1781.7 against the activation's 1552.8 while the IMMEDIATE position after
    // activating scored 729.5 against 482.0 (the number `firingBeatsHolding`
    // computes: `policyValue` settles down to the activated ability, under the
    // trigger the sacrificed land raised, life gain included). The comparison that answers "now
    // or a turn later" is the immediate one, so this rule makes it explicitly.
    //
    // `firingBeatsHolding` decides WHETHER converting pays; it is NOT what stops
    // a repeatable engine. It cannot be: every conversion on the issue's own
    // board is a strict gain, so the check would say yes five times in a row.
    // The stop is the once-per-turn clause in `isDeferredEngineActivation` — a
    // tie-break redirects ONE outcome-equal pick, and the second conversion has
    // to earn itself on mean reward.
    //
    // `stack.length === 0` (issue #3369 review): `firingBeatsHolding` scores
    // BOTH sides through `policyValue`, which RESOLVES the top of the stack for
    // an activation. With an opponent's spell underneath at their end step —
    // ordinary play — the holding side would be scored AFTER that spell and the
    // firing side with it still pending, so the two would differ by the
    // opponent's spell rather than by the decision. MEASURED on the
    // `NO-FIRE (convert)` board with a Bolt aimed at the bot's own face, the
    // conversion flipped from `pass` to a land sacrificed for 2 life — the
    // Sylvan Safekeeper class (#2422/#2938) this rule exists to refuse. A
    // response window is not this rule's business anyway; the HOLD rule above
    // makes the same exclusion for the same reason.
    //
    // The PRE-ATTACK window is the same rule for an action whose
    // last useful window comes EARLIER than the opponent's end step: a haste
    // grant cast on the bot's own summoning-sick body (`isPreAttackGrant`,
    // CR 508.1a / 302.6). Its windows are the bot's own precombat main and
    // beginning of combat — for the search one window, which models neither
    // bluffing nor what a main-phase cast tells the opponent — and past them
    // it buys nothing. The identical-vector argument is the one above: the
    // `pass` edge's subtree contains the same grant one window later, so
    // `meanMargin` measures rollout noise — MEASURED on the blade `must` entry
    // "boon on own creature: casts the haste grant" (seeds 0..19 at 200
    // iterations), the material tie-break picked `pass` on seeds 1, 13 and 14
    // although the grant out-meant it on all three. No `firingBeatsHolding`
    // gate: the immediate position cannot see the grant (an until-end-of-turn
    // keyword moves no permanent material). What keeps a grant that pays
    // nothing from firing is the predicate's own "the body could attack with
    // haste" clause plus the outcome-equal gate; a grant enabling an attack
    // the search prices as a loss sits below it. Among several qualifying
    // grants (bodies, sources) the best `meanMargin` wins, as in the
    // free-development tie-break — never the pool's insertion order.

    if (
        rootState &&
        !!botId &&
        rootState.stack.length === 0 &&
        ruleOn("last-window-fire") &&
        best.move.kind === "pass"
    ) {
        // The two windows never coincide (the opponent's end step is not the
        // bot's own turn), so at most one arm can match.
        let fire: Edge | undefined;
        if (isLastDeferralWindow(rootState, botId)) {
            fire = pool.find(
                (e) =>
                    mean(e) >= bestMean - weights.outcomeEps &&
                    isDeferredEngineActivation(rootState, botId, e.move) &&
                    firingBeatsHolding(rootState, botId, e.move, weights)
            );
        } else {
            for (let i = 0; i < pool.length; i++) {
                const e = pool[i];
                if (mean(e) < bestMean - weights.outcomeEps) continue;
                if (!isPreAttackGrant(rootState, botId, e.move)) continue;
                if (!fire || meanMargin(e) > meanMargin(fire)) fire = e;
            }
        }
        if (fire) return finish(fire, "last-window-fire", fire !== best);
    }

    // Keep mana open, FIRE half (issue #4757): at the opponent's end step
    // (CR 513.1) an outcome-equal `pass` becomes the best-`meanMargin`
    // deferrable action — the `pass` subtree holds the same action one window
    // later, so the material tie-break reads noise. Refused: standing spends
    // (`last-window-fire` owns them), effects that expire this turn
    // (`isTransientOnlyAction`, CR 514.2), an animation whose body has no
    // combat left this turn (`isPointlessSelfActivation`, the reading
    // `hold-trick` asks), a second activation of one ability
    // this turn (the `isDeferredEngineActivation` floor), and anything
    // `waitsUnchanged` refuses. No immediate-position probe: it would read the
    // tapped lands as lost and refuse every draw instant.
    if (
        rootState &&
        !!botId &&
        rootState.stack.length === 0 &&
        ruleOn("last-window-deferral") &&
        best.move.kind === "pass" &&
        isLastDeferralWindow(rootState, botId)
    ) {
        const before = waitReadingOf(rootState, botId);
        let act: Edge | undefined;
        for (let i = 0; i < pool.length; i++) {
            const e = pool[i];
            if (mean(e) < bestMean - weights.outcomeEps) continue;
            if (!isDeferrableAction(rootState, botId, e.move)) continue;
            if (isStandingSpendActivation(rootState, botId, e.move)) continue;
            if (isTransientOnlyAction(rootState, botId, e.move)) continue;
            // The pointless-activation reading `hold-trick` asks: a body
            // with no combat left this turn, whatever else the script reads.
            if (isPointlessSelfActivation(rootState, botId, e.move)) continue;
            if (!isFirstActivationThisTurn(rootState, botId, e.move)) continue;
            if (!waitsUnchanged(rootState, botId, e.move, weights, before))
                continue;
            if (activationBuysNothing(rootState, botId, e.move, weights))
                continue;
            if (!act || meanMargin(e) > meanMargin(act)) act = e;
        }
        if (act) return finish(act, "last-window-deferral", act !== best);
    }
    return finish(best, mechanism, flipped);
}

/** Whether `move` spends a REACTIVE OPTION in a window where the same option
 *  would still be available later — the predicate the hold-the-trick tie-break
 *  fires on. Two shapes, one rule:
 *
 *  1. **A held combat TRICK dumped at sorcery speed** (ADR 0021) — a
 *     `cast-spell` of an Instant whose `aiCombatHint` declares a pump, cast by
 *     the active player at a main phase (the window where it could instead be
 *     held for the combat-step ambush).
 *
 *     Scoped to PUMP tricks only — NOT removal. A pump's sole use is combat, so
 *     spending it pre-combat is dominated by holding it whenever the two are
 *     outcome-equal (the land-drop analogy: no reason to commit early). Removal
 *     is deliberately excluded: a removal cast at sorcery speed can be the
 *     correct, decisive play (killing a blocker, going face for lethal — e.g. a
 *     lethal Lightning Bolt), so it must be left to win or lose on mean reward,
 *     never redirected to `pass`.
 *
 *  2. **An instant-speed ACTIVATION spent at sorcery speed for no material
 *     gain** — a `useStack: true` ability with no timing
 *     restriction that would stop it being used later
 *     (`isDeferrableStackAbility`), activated by the active player inside its
 *     OWN sorcery window (`isSorceryTimingFor` — the engine's single authority
 *     on the CR 307.5 template: own main phase, empty stack, holding priority;
 *     a main phase with something on the stack is a response window, which is
 *     where an activation belongs), and whose whole effect EXPIRES THIS TURN
 *     (`isTransientOnlyAbility`).
 *
 *     That last clause IS case 1's `aiCombatHint.pump` narrowing, stated
 *     generally. A pump qualifies in case 1 precisely because it moves no
 *     PERMANENT material (`evaluateCreature` reads permanent effective P/T, so
 *     an until-end-of-turn buff is invisible to it) — its entire worth is the
 *     window it is held for, so spending it early is strictly dominated. An
 *     until-end-of-turn ACTIVATED effect (Mother of Runes' protection) is the
 *     same object. An ability that BUILDS something instead (Sandstorm
 *     Salvager's permanent +1/+1 counters, a fetchland's search) has banked its
 *     value the moment it resolves, whenever that is, and must be left to win or
 *     lose on mean reward. Without the clause this rule swallowed the latter.
 *
 *     The SECOND justification, from the other side of the
 *     trade: a cost that gives up a permanent still doing its job
 *     (`spendsStandingPermanent`). Zuran Orb's life gain and the Elemental it
 *     feeds Titania do not decay, so the transience clause is silent on it, yet
 *     firing in the mover's own main phase still forfeits every use of the
 *     sacrificed land between now and the window the same activation is
 *     available in anyway. The two clauses are ORed: either side being
 *     dominated is enough. The Prodigal Sorcerer guard survives because a `{T}`
 *     cost is given back at untap, so nothing is forfeited by firing early.
 *
 *     KNOWN ASYMMETRY with case 1, stated rather than papered over: case 1
 *     deliberately excludes REMOVAL, because a removal spell cast at sorcery
 *     speed can be the decisive play. The cost clause has no such exclusion, so
 *     a sacrifice-cost removal outlet (Mogg Fanatic, Goblin Bombardment) is now
 *     deferrable, and the `OUTCOME_EPS` gate is weakest exactly there —
 *     clearing a blocker pre-combat is combat value, which washes out at the
 *     search horizon. It is left in because the gate still requires the two to
 *     be outcome-equal and because the cost argument genuinely applies (the
 *     creature can be sacrificed after blocks are declared instead, with strictly
 *     more information). NARROWED where that argument fails: an activation
 *     whose resolution removes a creature able to block the mover's own
 *     attack, with that attack still ahead ({@link clearsBlockerBeforeOwnAttack}),
 *     is never deferred here. After blocks there is no blocker left to clear,
 *     so the later window is not the same act (an Engineered Explosives sweep
 *     that empties the opponent's board before a Craw Wurm attacks).
 *
 *  A third shape, the FLASH PERMANENT dumped at sorcery speed,
 *  lives in the `last-window-deferral` hold,
 *  which reads the same option argument through the one deferral perimeter
 *  (`ai/deferral.ts`) in every window earlier than the opponent's end step.
 *
 *  Pure. */
function isSorcerySpeedTrickDump(state: GameState, move: Move): boolean {
    const player = state.players.find((p) => p.id === state.activePlayerId);
    if (!player) return false;
    if (move.kind === "cast-spell") {
        // Pre-existing scope (issue #229): the phase alone, deliberately NOT the
        // full sorcery window — a cast in a main phase with a stack is still the
        // dump this rule was written against.
        const atSorcerySpeed =
            state.phase === "PRECOMBAT_MAIN" ||
            state.phase === "POSTCOMBAT_MAIN";
        if (!atSorcerySpeed) return false;
        const card = player.hand.find((c) => c.id === move.cardInstanceId);
        if (!card) return false;
        if (!card.types.includes("Instant")) return false;
        const cardId = (card.card as { id?: string } | undefined)?.id;
        const def = cardId ? tryGetDefinition(cardId) : undefined;
        return !!def?.aiCombatHint?.pump;
    }
    if (move.kind === "activate-ability") {
        if (!isSorceryTimingFor(state, player.id)) return false;
        const source = player.battlefield.find(
            (c) => c.id === move.cardInstanceId
        );
        if (!source) return false;
        const ability = effectiveAbilityOf(source, move.abilityId);
        if (!ability) return false;
        if (!isDeferrableStackAbility(ability)) return false;
        // CR 305.7 — a retype that makes a held cost payable is spent on
        // that cast this turn: nothing later reaches the same board.
        if (isCostUnlockingLandTypeChange(state, move)) return false;
        // CR 305.1 / 305.2 — a land searched into a hand with no land, while
        // this turn's land drop is open, is played this turn: the later
        // window finds it a drop too late.
        if (fetchesLandForOpenDrop(state, player, ability)) return false;
        // CR 508.1a / 509.1a — a resolution that takes a blocker away
        // before the mover's own attack buys that attack, and the window it
        // is held for comes after it: the payoff is THIS turn's combat.
        if (clearsBlockerBeforeOwnAttack(state, player.id, move)) return false;
        // Shape 2 has TWO independent justifications, one per side of the
        // trade (issue #2939): a payoff that expires this turn, or a cost that
        // gives up a permanent still doing its job. See
        // `spendsStandingPermanent`.
        return (
            isTransientOnlyAbility(ability) ||
            spendsStandingPermanent(state, source, ability)
        );
    }
    return false;
}

/**
 * Does `move`, resolved, take away a creature able to block the mover's own
 * attack while that attack still lies ahead (CR 508.1a: attackers are
 * declared after this window; CR 509.1a: only an untapped creature blocks)?
 *
 * Read off the one-resolution probe the rollout policy scores
 * (`applyMoveInSearch`, then `policyProbeState`). The attackers are the
 * mover's creatures still able to attack AFTER the resolution — an activation
 * that sacrifices the only attacker clears nothing for it. A blocker is an
 * untapped opposing creature `validateBlockerEligibility` lets block at least
 * one of them; the move clears one when a creature that was such a blocker
 * before the resolution is no longer an untapped creature the opponent
 * controls (destroyed, exiled, bounced, stolen or tapped). A grant on the
 * mover's own attacker that only makes the blocks illegal (protection,
 * evasion until end of turn) removes nobody: its whole worth is this turn's
 * window, the transience clause's question, and the Mother of Runes
 * precombat hold stays a hold. Fails closed: a move the probe cannot
 * simulate clears nothing. Pure — the probe runs on a clone.
 */
function clearsBlockerBeforeOwnAttack(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (!attacksBeforeTheWait(state, pid)) return false;
    const probe = cloneGameState(state);
    let settled: GameState;
    try {
        applyMoveInSearch(probe, pid, move);
        settled = policyProbeState(probe, move, DEFAULT_EVAL_WEIGHTS, pid);
    } catch {
        return false;
    }
    const me = settled.players.find((p) => p.id === pid);
    if (!me) return false;
    const defendersAfter = settled.players
        .filter((p) => p.id !== pid)
        .flatMap((p) => p.battlefield);
    const attackerIds = me.battlefield
        .filter(
            (c) =>
                isCreature(c) &&
                validateAttackerEligibility(c, defendersAfter, settled).eligible
        )
        .map((c) => c.id);
    if (attackerIds.length === 0) return false;
    const standing = new Set(
        settled.players
            .filter((p) => p.id !== pid)
            .flatMap((p) => p.battlefield)
            .filter((c) => isCreature(c) && !c.isTapped)
            .map((c) => c.id)
    );
    let cleared = false;
    blockersOf(state, pid, attackerIds).forEach((id) => {
        if (!standing.has(id)) cleared = true;
    });
    return cleared;
}

/** The ids of the untapped creatures `pid`'s opponents control that may
 *  block at least one of `attackerIds` in `state` (CR 509.1a). An attacker
 *  not on `pid`'s battlefield in `state` is skipped. */
function blockersOf(
    state: GameState,
    pid: string,
    attackerIds: readonly string[]
): Set<string> {
    const me = state.players.find((p) => p.id === pid);
    const attackers = (me?.battlefield ?? []).filter((c) =>
        attackerIds.includes(c.id)
    );
    const ids = new Set<string>();
    const oppList = state.players;
    for (let i = 0; i < oppList.length; i++) {
        const opp = oppList[i];
        if (opp.id === pid) continue;
        const blockerList = opp.battlefield;
        for (let j = 0; j < blockerList.length; j++) {
            const blocker = blockerList[j];
            if (!isCreature(blocker) || blocker.isTapped) continue;
            if (
                attackers.some(
                    (a) =>
                        validateBlockerEligibility(
                            a,
                            blocker,
                            opp.battlefield,
                            state
                        ).eligible
                )
            )
                ids.add(blocker.id);
        }
    }
    return ids;
}

/**
 * Does `move`, RESOLVED, leave untouched everything that happens between now
 * and the last window — so that taking it there reaches the same board, which
 * is the premise of the identical-vector argument (issue #4757)?
 *
 * The `last-window-deferral` root rule's own admission test, asked ON TOP of
 * `isDeferrableAction` (`ai/deferral.ts`) — deliberately NOT a sixth clause of the
 * perimeter. The perimeter answers "is this pair a question of WHEN", which is
 * all the Verdict lowering needs to keep it out of the Weight Fit; this asks
 * whether the rule may answer it by construction. Measured when it was a
 * clause: it moved six pairs back into the fit (a Mother of Runes activation
 * taps an attacker, a Walking Ballista shot shrinks one, a Blazing Rootwalla
 * pump grows one, a Dark Ritual makes mana) and the fit printed DO NOT PASTE —
 * the committed weights stopped being the fit of the committed verdicts for a
 * reason no weight could repair. Those positions stay timing pairs, answered
 * by the search and by the root rules that already own them (`hold-trick`,
 * `standing-spend-hold`, `wasted-mana-hold`).
 *
 * Read off the resolution through the seams the search itself uses:
 * `applyMoveInSearch`, then `policyProbeState` — the one-resolution probe the
 * rollout policy scores, which resolves the action and settles it through a
 * choice the mover owns when it can. Three readings, each a way the "same
 * board later" premise fails:
 *
 *  - **The opponent's side moved.** Its evaluation terms (the `observed`
 *    reading `evaluateBreakdown` makes) differ after the resolution: a sweep
 *    that bounces its permanents with no target named, a mode that re-types
 *    its lands. What the opponent does in between answers to that board, so
 *    acting later is not the same act. This is clause 2's KNOWN LIMIT closed.
 *  - **Mana was made.** The mover's spendable pool is larger after than
 *    before: a ritual's product empties as the step ends (CR 106.4 / 500.5),
 *    so its worth is the window it is made in — the `wasted-mana-hold` rule's
 *    question, never a deferral.
 *  - **The mover's own attack changed** — in the mover's own turn, before
 *    attackers are declared (CR 508.1a): its creatures able to attack, or
 *    their power and toughness, differ after the resolution. Counters on an
 *    attacker, a hasty token copy, a grant that lets a body attack: their
 *    last useful window is before the declaration, as clause 5 already says
 *    of a haste grant, and the end step comes after it.
 *  - **A sorcery-speed cast opened** — in the mover's own sorcery window
 *    (CR 117.1a): after the resolution the mover may cast a card it could
 *    not cast before, one it knew of or one it chose from its library, and
 *    that cast is legal only in a sorcery window (`castNeedsSorceryWindow`,
 *    the timing authority).
 *    The opponent's end step is no such window, so a deferral cannot take that
 *    cast there; whether it comes back next turn depends on the permission
 *    (a flashback grant "until end of turn" does not), which this reading
 *    does not try to know — it only refuses to assume the same board. The
 *    shape: Snapcaster Mage granting flashback to a sorcery (CR 702.34a
 *    changes the zone and the cost, never the timing), held on every seed
 *    before this reading (issue #4217). A card the resolution DREW, or took
 *    off the top, is not counted: the mover does not know its library's
 *    order, so that card is hidden information. One a search CHOSE is
 *    (`chosenFromLibrary`): the mover knows what its library holds.
 *
 * KNOWN LIMIT, the mover's BLOCKING side: a flash body cast in the mover's
 * own main can block in the opponent's combat, and one cast at the end step
 * cannot; counters on its own creatures likewise change its blocks. Those
 * are refused by nobody here — refusing them would refuse the flash-body hold
 * itself — so what they are worth is left to the outcome band: a body the
 * search sees blocking something that matters out-rewards `pass` and never
 * reaches the rule.
 *
 * FAIL-CLOSED where it can be: an action that cannot be simulated is not
 * deferrable. KNOWN LIMIT, stated rather than hidden: a resolution the probe
 * cannot settle through a mover's choice (Impulse's look-and-distribute has
 * no candidate generator the settle can walk) is read at that choice, so an
 * Op AFTER it is not seen. Refusing every such action instead would make the
 * rule dead for the draw instants it exists for; the reach clause 2 reads off
 * the announced targets still holds for them.
 */
export function waitsUnchanged(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS,
    before: WaitReading | undefined = waitReadingOf(state, pid)
): boolean {
    if (!before) return false;
    const settled = resolvedProbe(state, pid, move, weights);
    if (!settled) return false;
    const after = waitReadingOf(settled, pid);
    if (!after) return false;
    if (after.opponent !== before.opponent) return false;
    if (after.pool > before.pool) return false;
    const opened = resolutionLoses(settled, pid, weights)
        ? []
        : after.sorceryCasts.filter((id) => !before.sorceryCasts.includes(id));
    if (opened.some((id) => knownTo(state, pid, id))) return false;
    const drawn = drawnBy(state, settled, pid);
    const chosen = chosenFromLibrary(
        state,
        pid,
        move,
        weights,
        opened.filter((id) => !drawn.includes(id))
    );
    if (chosen.length > 0) return false;
    return !attacksBeforeTheWait(state, pid) || after.roster === before.roster;
}

/** `move` applied to a clone of `state` and its resolution read through the
 *  rollout policy's one-resolution probe, or `undefined` when it cannot be
 *  simulated. */
function resolvedProbe(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): GameState | undefined {
    const probe = cloneGameState(state);
    try {
        applyMoveInSearch(probe, pid, move);
        return policyProbeState(
            probe,
            move,
            weights,
            pid,
            false,
            answeredStackItemId(state, pid, move)
        );
    } catch {
        return undefined;
    }
}

/** Whether the resolution leaves `pid` with a lost game — ended, or read as
 *  a loss by the evaluation (a delayed trigger, CR 603.7a, whose effect
 *  makes it lose the game, CR 104.3e, with a cost it cannot pay). A cast it
 *  opens is then worth nothing, so it is no reason to act now rather than
 *  wait. */
function resolutionLoses(
    settled: GameState,
    pid: string,
    weights: EvalWeights
): boolean {
    if (settled.gameOver) return settled.gameOver.winnerId !== pid;
    return evaluate(settled, pid, weights) <= -terminalMagnitude(weights);
}

/** The cards `pid` drew between `before` and `after`: its draw tally
 *  (`drawnThisTurn`) grows by each draw, in order (CR 121.1). */
function drawnBy(before: GameState, after: GameState, pid: string): string[] {
    const was = before.players.find((p) => p.id === pid)?.drawnThisTurn ?? [];
    const now = after.players.find((p) => p.id === pid)?.drawnThisTurn ?? [];
    return now.slice(was.length);
}

/** Of `opened` — cards the resolution made castable that sat in a hidden zone
 *  before it, none of them drawn — the ones the mover CHOSE: the same
 *  resolution on the mover's library in reverse order opens them too. A
 *  search finds a card by what it is (CR 701.23a), so its pick does not
 *  depend on the order; a look at the top cards does, and a reversed library
 *  changes what it sees. The mover's library order is hidden from it, so only
 *  the order-free outcome is information the real root may decide on. */
function chosenFromLibrary(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights,
    opened: string[]
): string[] {
    if (opened.length === 0) return [];
    const reversed = cloneGameState(state);
    const me = reversed.players.find((p) => p.id === pid);
    if (!me) return [];
    me.library = [...me.library].reverse();
    const settled = resolvedProbe(reversed, pid, move, weights);
    if (!settled) return [];
    const again = sorceryTimedCasts(settled, pid);
    return opened.filter((id) => again.includes(id));
}

/** The evaluation terms an activation's own PAYMENT moves: the mana it taps
 *  (`mana`, `finiteManaUses`), the held option it spends (`flexibility`) and
 *  the instant-speed reserve tapped below before combat (`combatReserve`).
 *  {@link activationBuysNothing} reads every OTHER term. */
const PAYMENT_TERMS: ReadonlySet<keyof PositionBreakdown["self"]> = new Set([
    "mana",
    "finiteManaUses",
    "flexibility",
    "combatReserve",
]);

/** `state` with its WHOLE stack resolved, through `settleStackForBreakdown`
 *  (the mover's own choices with its best answer, the opponent's with the one
 *  worst for the mover), or `undefined` when the settle cannot finish — a
 *  probe that cannot see the end of the stack claims nothing about it. Pass a
 *  clone: the settle may return `state` itself, advanced. */
function settledWholeStack(
    state: GameState,
    pid: string,
    weights: EvalWeights
): GameState | undefined {
    const report = { complete: false };
    const settled = settleStackForBreakdown(
        state,
        pid,
        weights,
        0,
        { left: MAX_CHOICE_BRANCH_WORK },
        0,
        report,
        true
    );
    if (!report.complete || settled.stack.length > 0) return undefined;
    return settled;
}

/**
 * Does `move` — an activated ability — buy NOTHING but its own payment
 * (issue #9116)?
 *
 * Read on two worlds settled to an empty stack: the one where the mover holds
 * (`pass`) and the one where it activates first. Everything the stack already
 * held resolves in both, so an activation whose payoff is that something
 * BELOW it fizzles or misses (a protection grant in response to removal) is
 * read with that payoff. The activation buys nothing when, outside
 * {@link PAYMENT_TERMS}, no term of the mover's rises, no term of the
 * opponent's falls, and the danger clock does not move toward the mover.
 *
 * The shape that surfaced it: "exile target card from a graveyard; if it was
 * a permanent card, put a +1/+1 counter on this" aimed at the mover's OWN
 * instant. Its own graveyard card is priced at zero unless the mover can
 * reach it (`graveyardReach`), the rider never pays on a non-permanent card,
 * so the settled board is the held one minus a tapped land — a pure loss the
 * saturated reward band reads as a tie, and the material tie-break then took
 * on subtree noise every time.
 *
 * SCOPED to an activation whose every target is a card in a graveyard
 * (CR 115.1, CR 404.1): what it buys is a zone change of a card the
 * evaluation prices where it lands (`graveyardReach`, the rider's own board
 * change). A target on the battlefield or the stack can pay in a way the
 * settled stack does not show — combat damage still to be dealt, an effect
 * that lasts until end of turn and is worth only its window — so those stay
 * the search's, as they were.
 *
 * Asked at the root only (`hold-trick`, and the `last-window-deferral` fire
 * half): two settles per call, where the rollout policy's per-move probe
 * would pay them on every ply. FAIL-CLOSED: a move that is not such an
 * activation, an unsettleable stack, an ended game or a throwing probe all
 * answer `false`, leaving the pick to the search.
 */
export function activationBuysNothing(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): boolean {
    if (move.kind !== "activate-ability") return false;
    if (
        move.targets.length === 0 ||
        !move.targets.every((t) => t.type === "graveyard-card")
    ) {
        return false;
    }
    try {
        const held = settledWholeStack(cloneGameState(state), pid, weights);
        const probe = cloneGameState(state);
        applyMoveInSearch(probe, pid, move);
        const acted = settledWholeStack(probe, pid, weights);
        if (!held || !acted || held.gameOver || acted.gameOver) return false;
        const h = evaluateBreakdown(held, pid, weights);
        const a = evaluateBreakdown(acted, pid, weights);
        if (a.danger > h.danger) return false;
        const keyList = Object.keys(h.self) as (keyof typeof h.self)[];
        for (let i = 0; i < keyList.length; i++) {
            const key = keyList[i];
            if (PAYMENT_TERMS.has(key)) continue;
            if (a.self[key] > h.self[key]) return false;
            if (a.opp[key] < h.opp[key]) return false;
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * Does `move` COMMUTE with everything on the stack — acting now, in response,
 * and acting once the stack has resolved reach the same position (issue
 * #9116)?
 *
 * The premise the `last-window-deferral` hold needs before it may hold an
 * action THROUGH a stack that is not inert to the mover (`isDeferrableAction`
 * clause 3). Priority comes back to the mover after each resolution — to
 * the active player first, then through its pass (CR 117.3b, CR 117.3d) —
 * so an action that the objects on the stack neither
 * enable, disable nor change is not a response at all: it can be taken after
 * them on the same board. Read off two settled worlds:
 *
 *  - NOW: the action applied on top, then the whole stack settled;
 *  - LATER: the whole stack settled first, then the SAME action (its source,
 *    ability and targets — the payment plan may differ) taken from the legal
 *    move list of that position, then settled.
 *
 * They commute when both seats' evaluation terms and the danger clock are
 * equal. The action is absent from the LATER list when the stack removes its
 * source or a target (removal aimed at the activator, a sweeper) — the use-it-
 * or-lose-it response, which stays the search's. FAIL-CLOSED: any settle that
 * cannot finish, an ended game or a throwing probe answers `false`.
 */
export function actionCommutesWithStack(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): boolean {
    if (state.stack.length === 0) return true;
    try {
        const nowProbe = cloneGameState(state);
        applyMoveInSearch(nowProbe, pid, move);
        const now = settledWholeStack(nowProbe, pid, weights);
        const before = settledWholeStack(cloneGameState(state), pid, weights);
        if (!now || !before || now.gameOver || before.gameOver) return false;
        const later = cloneGameState(before);
        // CR 117.3b, CR 117.3d — the mover gets priority back on the
        // resolved board.
        later.priorityPlayerId = pid;
        const key = planlessKey(move);
        const again = enumerateMoves(later, pid).find(
            (m) => planlessKey(m) === key
        );
        if (!again) return false;
        applyMoveInSearch(later, pid, again);
        const after = settledWholeStack(later, pid, weights);
        if (!after || after.gameOver) return false;
        const n = evaluateBreakdown(now, pid, weights);
        const l = evaluateBreakdown(after, pid, weights);
        return (
            n.danger === l.danger &&
            JSON.stringify(n.self) === JSON.stringify(l.self) &&
            JSON.stringify(n.opp) === JSON.stringify(l.opp)
        );
    } catch {
        return false;
    }
}

/** `move`'s key without its payment plan — HOW it is paid is not WHICH
 *  action it is. */
function planlessKey(move: Move): string {
    return moveKey(
        "tapPlan" in move ? ({ ...move, tapPlan: [] } as Move) : move
    );
}

/** Is `move` an action the `last-window-deferral` hold — and the Verdict
 *  lowering that must agree with it (`verdicts/evalPairs.ts`) — may defer
 *  from this window: `isDeferrableAction` through an inert stack, or through
 *  any stack it commutes with ({@link actionCommutesWithStack}, issue
 *  #9116). */
export function defersPastStack(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): boolean {
    if (isDeferrableAction(state, pid, move, { throughInertStack: true }))
        return true;
    return (
        state.stack.length > 0 &&
        isDeferrableAction(state, pid, move, { throughAnyStack: true }) &&
        actionCommutesWithStack(state, pid, move, weights)
    );
}

/** The four readings {@link waitsUnchanged} compares, as comparable values. */
export type WaitReading = {
    opponent: string;
    pool: number;
    roster: string;
    /** {@link sorceryTimedCasts} — the cards only this sorcery window lets
     *  the mover cast. */
    sorceryCasts: string[];
};

/** {@link WaitReading} of a position — exported so a caller asking the premise
 *  of several candidates on ONE root reads the root once. */
export function waitReadingOf(
    state: GameState,
    pid: string
): WaitReading | undefined {
    const me = state.players.find((p) => p.id === pid);
    if (!me) return undefined;
    const defenders = state.players
        .filter((p) => p.id !== pid)
        .flatMap((p) => p.battlefield);
    const pass = beginLayer7Pass(state);
    const roster = me.battlefield
        .filter(
            (c) =>
                isCreature(c) &&
                validateAttackerEligibility(c, defenders, state).eligible
        )
        .map((c) => {
            const pt = getEffectivePT(state, c, { pass });
            return `${c.id}:${pt.power}/${pt.toughness}`;
        })
        .sort()
        .join(",");
    return {
        opponent: JSON.stringify(evaluateBreakdown(state, pid).opp),
        pool: spendableManaTotal(me),
        roster,
        sorceryCasts: sorceryTimedCasts(state, pid),
    };
}

/** The ids of the cards `pid` may cast right now ONLY because this is its
 *  sorcery window (CR 117.1a): a legal cast (the enumerator, the one legality
 *  authority, so a cast the mover cannot afford is not counted) that
 *  `castNeedsSorceryWindow` says no later instant-speed window would offer —
 *  no instant speed of its own and no flash permission (CR 601.3 / 702.8a).
 *  Empty outside that window: no such cast exists there to lose. */
function sorceryTimedCasts(state: GameState, pid: string): string[] {
    if (!isSorceryTimingFor(state, pid)) return [];
    const ids: string[] = [];
    const moveList = enumerateMoves(state, pid);
    for (let i = 0; i < moveList.length; i++) {
        const move = moveList[i];
        if (move.kind !== "cast-spell") continue;
        const card = findCardInAnyZone(state, move.cardInstanceId);
        if (!card || ids.includes(card.id)) continue;
        const zone = move.castFromZone ?? "hand";
        if (
            castNeedsSorceryWindow(
                state,
                pid,
                card,
                zone,
                move.alternativeCostId
            )
        ) {
            ids.push(card.id);
        }
    }
    return ids;
}

/** Whether `pid` knows which card `id` is in `state` — anywhere but a library
 *  or another player's hand (CR 400.2: those are hidden zones). */
function knownTo(state: GameState, pid: string, id: string): boolean {
    return state.players.some(
        (p) =>
            p.battlefield.some((c) => c.id === id) ||
            p.graveyard.some((c) => c.id === id) ||
            p.exile.some((c) => c.id === id) ||
            (p.id === pid && p.hand.some((c) => c.id === id))
    );
}

/** The mover's own turn, before attackers are declared (CR 508.1a): its own
 *  attack still lies between now and the last window. */
function attacksBeforeTheWait(state: GameState, pid: string): boolean {
    if (state.activePlayerId !== pid) return false;
    // `combat` is set AT the declare attackers step, before the declaration
    // is confirmed: that window (a manland animated to attack) is still
    // before the attack (verdicts:search, issue #4757).
    if (state.phase === "DECLARE_ATTACKERS") return !state.combat?.confirmed;
    if (state.combat) return false;
    return (
        state.phase === "UPKEEP" ||
        state.phase === "DRAW" ||
        state.phase === "PRECOMBAT_MAIN" ||
        state.phase === "BEGINNING_OF_COMBAT"
    );
}

/** Whether `pid` has mana floating — it empties as the step ends (CR 106.4 /
 *  500.5), so a deferral would let it go unused (issue #4757 review). */
function floatsMana(state: GameState, pid: string): boolean {
    const player = state.players.find((p) => p.id === pid);
    return !!player && spendableManaTotal(player) > 0;
}

/** Whether `move` is not an activation `pid` has already made this turn — the
 *  once-per-turn floor of the `last-window-deferral` fire half, read off the
 *  engine's own tally (`activationsThisTurn`) exactly as
 *  `isDeferredEngineActivation` reads it. A cast is always "first". */
function isFirstActivationThisTurn(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "activate-ability") return true;
    const player = state.players.find((p) => p.id === pid);
    const source = player?.battlefield.find(
        (c) => c.id === move.cardInstanceId
    );
    return (source?.activationsThisTurn?.[move.abilityId] ?? 0) === 0;
}

/** Whether `sourceId` is inside a combat exchange whose damage has not been
 *  dealt yet — a declared attacker that has been BLOCKED, or a declared
 *  BLOCKER (issue #3369).
 *
 *  The hold rule needs it because "keep the permanent" is only worth something
 *  when the permanent would still be there to keep. A creature standing in a
 *  confirmed exchange may be about to die for free, and spending it first is
 *  then the right play rather than the blunder the rule exists to stop — the
 *  measured shape is a 1/1 Walking Ballista blocked by a 2/2: it dies either
 *  way, so shooting the last counter at the face before damage is value the
 *  bot would otherwise throw away.
 *
 *  Deliberately NOT a lethality calculation. Asking "will this exchange
 *  actually kill it" means re-deriving assignment, deathtouch, protection and
 *  prevention outside the authorities that own them (`lethalDamage.ts`,
 *  `damageAssignment.ts`, `combatDamagePrevention.ts`), and a tie-break that
 *  redirects a root pick has no business carrying a second copy of the combat
 *  rules. The predicate FAILS OPEN instead, matching the module's discipline
 *  everywhere else: an exchange the rule cannot argue about is left to win or
 *  lose on mean reward. The cost of that is an attacker blocked by something
 *  too small to kill it, where the rule stays silent and the spend is merely
 *  sub-optimal rather than a blunder.
 *
 *  An UNBLOCKED attacker is not in an exchange: nothing is assigning damage to
 *  it, so it is standing exactly as it stands outside combat. That is the
 *  issue's own position, one window after the attack.
 *
 *  PRE-DAMAGE ONLY, and that is a PHASE test rather than a `blockersConfirmed`
 *  one — see the guard in the body: the declaration outlives the damage steps,
 *  so `blockersConfirmed` alone keeps reading an exchange that is over. */
function isInPendingCombatExchange(
    state: GameState,
    sourceId: string
): boolean {
    // PHASE GUARD (mandatory), the same one `declaredFaceDamage` carries in
    // `evaluate.ts` and for the same reason: `state.combat` — `confirmed`,
    // `blockersConfirmed`, `attackerIds` and `blockerAssignments` included —
    // SURVIVES both damage steps and is torn down only as END_OF_COMBAT ENDS
    // (`endCombatStep`, `phases.ts`, CR 511.3). Damage is applied on step
    // ENTRY, so at COMBAT_DAMAGE and END_OF_COMBAT the exchange is already
    // OVER and every survivor is simply standing on the battlefield again.
    //
    // Without it the predicate reads a stale declaration and the rule goes
    // silent for the rest of the turn on any creature that was blocked — which
    // is issue #3369's own blunder one blocker away: MEASURED, a Walking
    // Ballista blocked by a 0/8 Wall of Stone comes through the damage step
    // untouched and, at COMBAT_DAMAGE, removes its last counter for one point
    // at a 20-life face on all 5 seeds.
    //
    // `FIRST_STRIKE_DAMAGE` stays INSIDE the window deliberately: regular
    // damage is still coming (CR 510.4), so a creature that survived first
    // strike is still standing in a live exchange and silence is the
    // conservative answer.
    if (
        state.phase !== "DECLARE_BLOCKERS" &&
        state.phase !== "FIRST_STRIKE_DAMAGE"
    ) {
        return false;
    }
    const combat = state.combat;
    if (!combat || !combat.confirmed || !combat.blockersConfirmed) return false;
    // Through `getEffectiveBlockGraph` (`banding.ts`), never a hand-rolled scan
    // of `blockerAssignments`: Banding (CR 702.22h) makes every other creature
    // in a band blocked by whatever blocked one of them, so a raw scan reads a
    // banded attacker
    // that something else absorbed as UNBLOCKED — a fail-CLOSED miss in a
    // predicate whose whole contract is to fail open. It is also the module
    // that OWNS the question, which is the argument this predicate already
    // makes against carrying a second copy of the combat rules.
    const graph = getEffectiveBlockGraph(state);
    return !!(
        graph.attackersByBlocker[sourceId]?.length ||
        graph.blockersByAttacker[sourceId]?.length
    );
}

/** Whether a sacrifice-outlet activation could feed on a creature of `pid`'s
 *  that the live combat exchange is about to kill (issue #8271). The outlet
 *  itself stands outside combat, so {@link isInPendingCombatExchange} on the
 *  source reads it as idle; but this window is the last in which that creature
 *  is worth anything. A creature winning its exchange buys nothing: the
 *  outlet's hold rule still stands (issue #3369). "About to kill" is the same
 *  arithmetic the engine assigns damage with (`lethalDamageThreshold`). The
 *  hold rule fails open here, as it does for the source: the mean still
 *  decides. */
function sacrificeCostHasDoomedFodder(
    state: GameState,
    pid: string,
    move: Extract<Move, { kind: "activate-ability" }>
): boolean {
    const player = state.players.find((p) => p.id === pid);
    const source = player?.battlefield.find(
        (c) => c.id === move.cardInstanceId
    );
    if (!player || !source) return false;
    if (!effectiveAbilityOf(source, move.abilityId)?.cost.sacrificeFilter) {
        return false;
    }
    const graph = getEffectiveBlockGraph(state);
    const opposing = state.players.flatMap((p) =>
        p.id === pid ? [] : p.battlefield
    );
    return player.battlefield.some((c) => {
        if (c.id === source.id || !isInPendingCombatExchange(state, c.id)) {
            return false;
        }
        const facing = new Set<string>(
            (graph.attackersByBlocker[c.id] ?? []).concat(
                graph.blockersByAttacker[c.id] ?? []
            )
        );
        const against = opposing.filter((o) => facing.has(o.id));
        const damage = against.reduce(
            (sum, o) => sum + Math.max(0, getEffectivePT(state, o).power),
            0
        );
        return (
            damage > 0 &&
            damage >=
                lethalDamageThreshold({
                    effectiveToughness: Math.max(
                        0,
                        getEffectivePT(state, c).toughness
                    ),
                    damageMarked: c.damageMarked,
                    sourceHasDeathtouch: against.some((o) =>
                        o.staticAbilities.includes("deathtouch")
                    ),
                })
        );
    });
}

/** Whether `move` is an activation `pid` controls that GIVES UP A PERMANENT
 *  STILL DOING ITS JOB for a payoff that does not decay — the shape both
 *  deferral rules are about, extracted (issue #3319) so the FIRE half and the
 *  HOLD half can never drift apart on what they are talking about.
 *
 *  Three clauses, each load-bearing:
 *   - `isDeferrableStackAbility` — the same activation is still available
 *     later, so deferring forfeits nothing about the ability itself;
 *   - `!isTransientOnlyAbility` — an effect that expires this turn buys
 *     nothing by waiting either, and holding one would walk back into the
 *     Sylvan Safekeeper blunder (#2422/#2938);
 *   - `spendsStandingPermanent` — paying the cost takes a permanent off the
 *     battlefield that would otherwise keep blocking and tapping, INCLUDING
 *     the positional `removeCounter` case where the counters are the body
 *     (CR 704.5f, issue #3296).
 *
 *  Deliberately WITHOUT the once-per-turn cap `isDeferredEngineActivation`
 *  adds on top: that cap is a stop on CONVERSION, and its sign is wrong for a
 *  hold — an engine that has already fired once this turn is not thereby
 *  licensed to throw the next permanent away. */
function isStandingSpendActivation(
    state: GameState,
    pid: string,
    move: Move
): move is Extract<Move, { kind: "activate-ability" }> {
    if (move.kind !== "activate-ability") return false;
    const player = state.players.find((p) => p.id === pid);
    if (!player) return false;
    const source = player.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!source) return false;
    const ability = effectiveAbilityOf(source, move.abilityId);
    if (!ability) return false;
    return (
        isDeferrableStackAbility(ability) &&
        !isTransientOnlyAbility(ability) &&
        spendsStandingPermanent(state, source, ability)
    );
}

/** Whether `move` converts a sacrifice engine `pid` controls whose payoff does
 *  NOT decay — the exact shape the hold rule deferred (issue #2939), read back
 *  so the two rules can never disagree about what they are talking about.
 *
 *  The `!isTransientOnlyAbility` clause is load-bearing rather than
 *  symmetry-for-its-own-sake: an ability whose whole effect expires this turn
 *  buys nothing by being fired at the end step either, and firing one would
 *  walk straight back into the Sylvan Safekeeper blunder (#2422/#2938) —
 *  a land traded for a shroud that expires minutes later with nothing to
 *  protect against. Only a LASTING payoff earns the conversion. */
function isDeferredEngineActivation(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (!isStandingSpendActivation(state, pid, move)) return false;
    const player = state.players.find((p) => p.id === pid);
    if (!player) return false;
    const source = player.battlefield.find((c) => c.id === move.cardInstanceId);
    if (!source) return false;
    // ONE conversion per turn, and this — not the material check below — is the
    // floor that makes the rule safe (issue #2939 review). A repeatable engine
    // whose every conversion is a strict material gain never stops paying:
    // measured on the fire-half board, 482.0 -> 745.5 -> 1009.0 -> 1272.5 ->
    // 1498.5 as the lands go, so `firingBeatsHolding` alone would strip the bot
    // to zero lands inside a single end step and hand it its own turn with no
    // mana.
    //
    // A tie-break is licensed to redirect ONE outcome-equal pick, never to run
    // an engine to completion. The second conversion has to earn itself on mean
    // reward like any other play — the same discipline the hold rule's
    // `OUTCOME_EPS` gate applies from the other direction. `activationsThisTurn`
    // is the engine's own tally (`recordActivation`, `activationCommit.ts`,
    // which the search records too), reset at the turn boundary, so "once"
    // means once per opponent turn and this rule invents no state of its own.
    return (source.activationsThisTurn?.[move.abilityId] ?? 0) === 0;
}

/** Whether `move`, once resolved, gives `pid` control of ANOTHER player's
 *  next turn (CR 724.1) — a pending `turnControls` entry naming `pid` as the
 *  controller that the state did not hold before. Effect-keyed, never a card
 *  list: clones `state`, applies the move, settles the stack through the
 *  search's own seams (`applyMoveInSearch`, `settleStackForBreakdown`, as
 *  `botExtraTurnGrantDelta` does) and compares. Controlling yourself
 *  (CR 724.9) changes who decides nothing and reads false. A throw while
 *  probing reads false: no control was realised.
 *
 *  Root-only, from the standing-spend HOLD rule's guard (issue #9541): the
 *  one-ply probe that rule reads cannot see a pending Turn Control, so the
 *  rule stands aside and the search's mean decides. Exported as a test
 *  seam. */
export function createsTurnControl(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): boolean {
    const held = (g: GameState) =>
        (g.turnControls ?? []).filter(
            (c) => !c.active && c.controllerId === pid && c.controlledId !== pid
        ).length;
    const before = held(state);
    const probe = cloneGameState(state);
    try {
        applyMoveInSearch(probe, pid, move);
        return held(settleStackForBreakdown(probe, pid, weights)) > before;
    } catch {
        return false;
    }
}

/** Whether `move` activates, on a permanent `pid` controls, a search for a
 *  land card to a hand with none while this turn's land drop is open
 *  (`fetchesLandForOpenDrop`, CR 305.1 / 305.2). The one-ply probe stops
 *  before the land is played, so it reads the spend as "the permanent lost,
 *  a card gained" and cannot see the drop the find makes this turn, which a
 *  held activation no longer can: the search decides. */
function activationFetchesLandForOpenDrop(
    state: GameState,
    pid: string,
    move: Move
): boolean {
    if (move.kind !== "activate-ability") return false;
    const player = state.players.find((p) => p.id === pid);
    const source = player?.battlefield.find(
        (c) => c.id === move.cardInstanceId
    );
    const ability = source && effectiveAbilityOf(source, move.abilityId);
    return (
        !!player && !!ability && fetchesLandForOpenDrop(state, player, ability)
    );
}

/** Whether taking `move` NOW leaves `pid` in a strictly better immediate
 *  position than leaving the board as it stands (issue #2939).
 *
 *  Both sides go through the seams the search itself uses — `applyMoveInSearch`
 *  to realise the activation and `policyValue` to resolve it one ply and score
 *  the result — so this cannot drift from what the tree believes. The holding
 *  side is the UNTOUCHED root through the SAME `policyValue` (issue #3369):
 *  `pass` moves no material, and applying it would advance the phase and score
 *  a different turn, so the clone is scored as it stands.
 *
 *  Runs at the ROOT only, from TWO call sites: the last-window FIRE rule
 *  (behind `isLastDeferralWindow` + `isDeferredEngineActivation`, once per
 *  qualifying candidate — the cost-pick variants of a single ability, capped at
 *  `MAX_VICTIM_VARIANTS`) and the standing-spend HOLD rule (behind
 *  `isStandingSpendActivation`, once, on the robust pick). Never on the hot
 *  path from either. The clone goes through `cloneGameState`, the search's
 *  own seam (ADR 0000 / #108), never `structuredClone`.
 *
 *  The two sides compare like with like only while the ROOT STATE carries
 *  neither live combat nor a non-empty stack, and each caller earns that
 *  differently, and BOTH callers now assert the EMPTY STACK at their own guard
 *  (issue #3369): `policyValue` RESOLVES the top of the stack for an
 *  activation, so with a spell underneath, the holding side would be scored
 *  after it and the firing side with it still pending — the two would then
 *  differ by the opponent's spell rather than by the decision. FIRE used to
 *  inherit only the combat half from its window (`state.combat` is torn down in
 *  `endCombatStep` before END_STEP, so both corrections are zero there and this
 *  reduces to `evaluate`, byte-identical to the comparison it replaced), and an
 *  opponent's end-step spell was enough to flip it. The stack half matters for
 *  a second reason the combat half does not have: `evaluate` never models the
 *  stack, so a permanent already doomed by a spell aimed at it scores at full
 *  value on the holding side.
 *
 *  RESIDUAL ASYMMETRY, stated rather than claimed away: `policyValue` strips
 *  `declaredCombatDelta` behind `hasCastableInstant`, a condition read off each
 *  side separately. An activation that taps the bot out can remove its last
 *  castable instant, so in the bot's own DECLARE_ATTACKERS window the fired
 *  side may keep the predicted-exchange term while the held side strips it.
 *  Narrower than what the symmetry fixes, and strictly better than the
 *  one-sided comparison it replaced, but the two are comparable in every window
 *  only up to that term. */
function firingBeatsHolding(
    state: GameState,
    pid: string,
    move: Move,
    weights: EvalWeights
): boolean {
    const fired = cloneGameState(state);
    applyMoveInSearch(fired, pid, move);
    // BOTH sides through `policyValue` (issue #3369). The holding side used to
    // be a bare `evaluate`, which is only equivalent while `state.combat` is
    // torn down: `policyValue` folds in `declaredBlockDelta` (and strips
    // `declaredCombatDelta` behind a held trick), so with a live combat the
    // FIRING side collected combat corrections the HOLDING side did not and the
    // probe measured the correction rather than the decision. Passing the
    // untouched clone through the same function makes the two comparable in
    // every window. `move` is handed to the holding call only to select the
    // same code path; with the empty stack the callers require, `policyValue`
    // resolves nothing, so the holding side is `evaluate` plus exactly the
    // corrections the firing side also gets. In a torn-down combat both
    // corrections are zero and this is byte-identical to the previous
    // comparison — the issue-#2939 FIRE rule's own window.
    const held = cloneGameState(state);
    return (
        policyValue(
            fired,
            pid,
            move,
            weights,
            pid,
            answeredStackItemId(state, pid, move)
        ) > policyValue(held, pid, move, weights, pid)
    );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Whether the root pick is PROVABLY SETTLED — more iterations cannot change
 *  it (issue #2685). Two conditions, both pure functions of the grown tree
 *  (visit/reward counts only, never the clock):
 *
 *   1. VISIT LEAD UNCATCHABLE — the most-visited root child's visit count
 *      exceeds every other child's by MORE than the iterations remaining, so
 *      no other child can catch it (each iteration adds at most one visit to
 *      one child).
 *   2. MEAN-REWARD LEAD DECISIVE — its mean reward beats the best OTHER
 *      child's by more than `weights.outcomeEps`, so `selectRootMove`'s
 *      outcome band (`contenders`) collapses to that single edge and every
 *      outcome-gated tie-break has nothing to override.
 *
 *  Both hold ⇒ `selectRootMove` returns this edge, PROVIDED the one full-pool
 *  tie-break that is NOT gated on outcome-equality — the extra-turn structural
 *  credit (`selectRootMove`, issue #244) — has nothing to fire on. That credit
 *  is computed from the ROOT STATE (a castable extra-turn spell), not from
 *  visit counts, so this visit/reward-only predicate cannot see it: the caller
 *  (`runSearchWithTrace`) disables the early stop entirely when the root holds
 *  a castable extra-turn spell (see `extraTurnGrantAtRoot`). Reads the root
 *  children directly; never touches the RNG, so it is deterministic and cannot
 *  perturb the search it short-circuits.
 *
 *  `remaining` is the iterations the search can still run: `maxIter - i` for
 *  an untimed search, and under a time cap the smaller of that and what the
 *  clock still allows (`clockAwareRemaining`) — the caller reads the clock,
 *  this predicate never does. An untimed budget with no `iterations` bound
 *  yields `remaining = Infinity`, so the visit-lead condition can never hold
 *  and the rule never fires; a TIMED one with no `iterations` bound counts
 *  the clock's iterations alone, so it can settle before its cap. `remaining`
 *  being 0 (the final iteration, nothing left to search) also returns false,
 *  so `"settled"` strictly means an EARLY stop. Exported as a test seam (like
 *  `selectRootMove` / `computeActionPriors`) so the two conjuncts are
 *  assertable against a hand-built root, without running a full search to
 *  reach a specific determinization. */
export function rootDecisionSettled(
    root: Node,
    remaining: number,
    weights: EvalWeights,
    /** The proposal's term the pick will read (issue #14280). */
    scoreTerm: PlaybookScoreTerm | null = null
): boolean {
    if (remaining <= 0) return false;
    const pool = [...root.children.values()].filter((e) => e.visits > 0);
    if (pool.length < 2) return false;
    // The blended score (issue #9045), at λ alone: a decision is settled when
    // the score `selectRootMove` will read has a decisive lead, not when the
    // raw rollout mean does. The starved floor is not applied here — a root
    // still starved can never be "settled" (its visit lead is catchable) —
    // so the two agree wherever this rule can fire. Byte-identical at
    // `rootHeuristicShare` 0.
    const { mean } = makeRootScorer(root, weights, false, scoreTerm);

    // The most-visited root child (exists: pool.length >= 2 above).
    const top = pool.reduce((m, e) => (e.visits > m.visits ? e : m));
    let runnerUpMean = -Infinity;
    for (let i = 0; i < pool.length; i++) {
        const e = pool[i];
        if (e === top) continue;
        if (top.visits - e.visits <= remaining) return false;
        runnerUpMean = Math.max(runnerUpMean, mean(e));
    }
    return mean(top) - runnerUpMean > weights.outcomeEps;
}

/** The share of a timed search that must have run before its own rate is
 *  trusted to say how many iterations the clock still allows: iterations
 *  done against iterations done plus the clock's estimate of those left.
 *  `docs/research/time-cap-spending.md` § 5 (issue #11983) read the
 *  cumulative rate from 10% of a search on: there it UNDERESTIMATES the
 *  iterations left (median 0.77, 90th percentile 0.94 of the true count), the
 *  side that stops late, never early. Earlier than that the estimate was
 *  never measured, so it is not used. */
export const CLOCK_RATE_MIN_SEARCH_SHARE = 0.1;

/** The iterations a TIMED search can still run, for the early stop: the
 *  smaller of the iteration budget's remainder (`budgetLeft`) and what the
 *  clock still allows at the rate this consult has measured — `done`
 *  iterations of its own in `elapsedMs` (never a kept tree's visits, which
 *  cost this consult nothing), against a cap of `timeMs`. Rounded up, so the
 *  estimate never undercounts by a fraction. While the rate is unreliable
 *  (under {@link CLOCK_RATE_MIN_SEARCH_SHARE} of the search measured, or no
 *  time measured at all) the clock is not read and the budget's remainder
 *  stands, as for an untimed search. Pure: the caller reads the clock. */
export function clockAwareRemaining(
    budgetLeft: number,
    done: number,
    elapsedMs: number,
    timeMs: number
): number {
    if (!(done > 0) || !(elapsedMs > 0)) return budgetLeft;
    const clockLeft = Math.ceil(((timeMs - elapsedMs) * done) / elapsedMs);
    if (done < CLOCK_RATE_MIN_SEARCH_SHARE * (done + clockLeft)) {
        return budgetLeft;
    }
    return Math.min(budgetLeft, clockLeft);
}

/**
 * The ROOT's move list, exactly as every root decision enumerates it — the
 * search, the greedy root pick, and the Bot Findings trace (`botReach.ts`,
 * issue #4179) that must say what happened to a card's move before the search
 * weighed anything. ONE definition, so a root filter added here reaches all of
 * them.
 *
 * Dominance pruning (issue #1887) drops moves proved to be no-ops; issue
 * #3593's collapse drops a move the engine cannot tell apart from a twin
 * (two copies of a card are ONE option). The search turns both into a deny-set
 * for the tree's root layer: without that, `selectRootMove` picks among the
 * root's CHILD EDGES and a collapsed-away copy would still be opened, still
 * collect visits, and still split them with its twin.
 */
export function enumerateRootMoves(
    state: GameState,
    playerId: string,
    hooks: {
        onTruncated?: (t: ModeCombinationTruncation) => void;
        onPruned?: (move: Move) => void;
        onCollapsed?: (move: Move) => void;
    } = {}
): Move[] {
    // Issue #5951 — the Bot's own blocks drop a dominated multi-block too,
    // the same filter its tree applies (`withoutDominatedBlocks`).
    // The Bot's own attacks drop a declaration that leaves a provably free
    // attacker home (`ai/attackDominance.ts`), into the same deny-set.
    return pruneDominatedAttacks(
        state,
        pruneDominatedBlocks(
            state,
            enumerateMoves(state, playerId, {
                onTruncated: hooks.onTruncated,
                pruneDominatedNoOps: true,
                onPruned: hooks.onPruned,
                collapseInterchangeable: true,
                onCollapsed: hooks.onCollapsed,
            })
        ),
        hooks.onPruned
    );
}

/** Choose a move for `playerId` by ISMCTS, and surface a DecisionTrace of what
 *  was weighed. Deterministic given `seed` and an iteration budget — the trace
 *  is built only after the move is chosen, so it never perturbs selection. The
 *  trace is null when there was no real decision to explain (no action owed, or
 *  a single forced move). */
/** One Playbook consultation on the real root: the kind asked, its proposal,
 *  the proposed move and that move's tree key at the root. */
export type PlaybookConsultation = {
    kind: PlaybookKind;
    proposal: PlaybookProposal | null;
    move: Move | null;
    key: string | null;
    /** Why an asked Playbook had nothing to say (issue #11341). */
    absence?: PlaybookAbsence;
    /** The move kinds the store holds no entry of, when it refused the
     *  question (issue #12049). */
    uncovered?: string[];
    /** How long asking took before the search (issue #11341). */
    ms?: number;
    /** The move the likeness reading proposes beside a Policy's proposal
     *  (issue #13809), `null` when it proposes none; unset when the
     *  proposal is not the Policy's. */
    likenessMove?: Move | null;
    /** The moves a Policy scored right below its proposal, best first; unset
     *  when the proposal is not the Policy's. */
    runnerUpMoves?: { move: Move; margin: number }[];
};

/** Ask `playbook` about the root (ADR 0187 Decision 2), or `null` when there
 *  is none to ask — omitted or absent: no vector is computed. A proposal
 *  whose index is no candidate is read as none. */
function consultPlaybook(
    playbook: Playbook | undefined,
    state: GameState,
    playerId: string,
    moves: readonly Move[],
    deckKnowledge?: DeckKnowledgeBySeat
): PlaybookConsultation | null {
    if (!playbook || playbook.kind === "absent") return null;
    const asked = playbook.propose({
        state,
        seatId: playerId,
        moves,
        deckKnowledge,
    });
    const move =
        asked && asked.index >= 0 && asked.index < moves.length
            ? moves[asked.index]
            : null;
    const key = move ? treeKeyOf(state, playerId, playerId, move) : null;
    // Read AFTER `propose`: a remote Playbook learns only there that the
    // answer does not fit these candidates (`playbook/remote.ts`).
    const absence = playbook.absence;
    const uncovered = playbook.uncovered;
    const likeness = move ? asked?.policy?.likeness : undefined;
    const runnersUp = move ? asked?.policy?.runnersUp : undefined;
    return {
        kind: playbook.kind,
        proposal: move ? asked : null,
        move,
        key,
        ...(likeness !== undefined
            ? {
                  likenessMove:
                      likeness &&
                      likeness.index >= 0 &&
                      likeness.index < moves.length
                          ? moves[likeness.index]
                          : null,
              }
            : {}),
        ...(runnersUp
            ? {
                  runnerUpMoves: runnersUp
                      .filter((r) => r.index >= 0 && r.index < moves.length)
                      .map((r) => ({
                          move: moves[r.index],
                          margin: r.margin,
                      })),
              }
            : {}),
        ...(absence ? { absence } : {}),
        ...(uncovered ? { uncovered: uncovered.slice() } : {}),
        ...(playbook.ms !== undefined ? { ms: playbook.ms } : {}),
    };
}

/** The preference the root selection reads (ADR 0187 Amendment III, issue
 *  #12048): the proposal's tree key, weighed by its pull — the store's
 *  fitted confidence above chance, in [0, 1] — times
 *  `EvalWeights.playbookRootWeight`, the pull at full confidence. `null` when
 *  nothing was proposed, or the product is 0: a proposal with no near
 *  support, at or below chance, or read with no curve pulls nothing. */
export function playbookRootPreferenceOf(
    consulted: Pick<PlaybookConsultation, "key" | "proposal"> | null,
    weights: Pick<EvalWeights, "playbookRootWeight">
): PlaybookRootPreference | null {
    if (!consulted?.key || !consulted.proposal) return null;
    const weight = weights.playbookRootWeight * consulted.proposal.pull;
    return weight > 0 ? { key: consulted.key, weight } : null;
}

/** The proposal's term in the final root score (issue #14280): `κ · pull`,
 *  κ being `variant.playbookScoreTerm`. `null` in production, which sets no
 *  κ, and wherever nothing is proposed or the proposal's pull is 0. */
export function playbookScoreTermOf(
    consulted: Pick<PlaybookConsultation, "key" | "proposal"> | null,
    variant: SearchVariant | null
): PlaybookScoreTerm | null {
    if (!consulted?.key || !consulted.proposal) return null;
    const bonus = (variant?.playbookScoreTerm ?? 0) * consulted.proposal.pull;
    return bonus > 0 ? { key: consulted.key, bonus } : null;
}

/** What the decision record carries of a consultation (`selectRootMove`
 *  adds whether it was followed). */
function playbookReadingOf(
    consulted: PlaybookConsultation
): Omit<PlaybookDecisionReading, "followed"> {
    return {
        proposalKey: consulted.key,
        nearestDistance: consulted.proposal?.nearestDistance ?? null,
        support: consulted.proposal?.support.length ?? 0,
        pull: consulted.proposal?.pull ?? null,
        ...(consulted.absence ? { absence: consulted.absence } : {}),
        ...(consulted.uncovered
            ? { uncovered: consulted.uncovered.slice() }
            : {}),
    };
}

function playbookTraceOf(
    consulted: PlaybookConsultation,
    state: GameState,
    playerId: string,
    chosen: Move,
    weight: number,
    boughtVisits: number | undefined
): PlaybookTrace {
    return {
        kind: consulted.kind,
        weight,
        ...(boughtVisits === undefined ? {} : { boughtVisits }),
        proposal: consulted.move ? describeMove(consulted.move, state) : null,
        nearestDistance: consulted.proposal?.nearestDistance ?? null,
        confidence: consulted.proposal?.confidence ?? null,
        pull: consulted.proposal?.pull ?? null,
        entries: consulted.proposal?.support.slice() ?? [],
        followed:
            consulted.key !== null &&
            treeKeyOf(state, playerId, playerId, chosen) === consulted.key,
        ...(consulted.absence ? { absence: consulted.absence } : {}),
        ...(consulted.uncovered
            ? { uncovered: consulted.uncovered.slice() }
            : {}),
        ...(consulted.ms !== undefined ? { ms: consulted.ms } : {}),
        ...(consulted.proposal?.policy
            ? {
                  policy: {
                      margin: consulted.proposal.policy.margin,
                      runnersUp: (consulted.runnerUpMoves ?? []).map((r) => ({
                          label: describeMove(r.move, state),
                          margin: r.margin,
                      })),
                      likeness: consulted.likenessMove
                          ? describeMove(consulted.likenessMove, state)
                          : null,
                      likenessConfidence:
                          consulted.proposal.policy.likeness?.confidence ??
                          null,
                  },
              }
            : {}),
    };
}

export function searchWithTrace(
    state: GameState,
    playerId: string,
    budget: SearchBudget,
    seed: number,
    deckKnowledge?: DeckKnowledgeBySeat,
    // Issue #3590 — the seat's own decision history this turn: the positions
    // it has already stood in and what it chose there (`ai/repetition.ts`).
    // Omitted, nothing is denied and the search is byte-identical to before.
    repetition?: RepetitionHistory,
    // Issue #10470 — tree reuse. Omitted, the search is byte-identical to
    // before and returns no tree.
    reuse?: SearchReuse,
    // ADR 0187 Decision 2 — the Playbook, asked once on the real root.
    // Omitted or absent, nothing is asked and the search is today's.
    playbook?: Playbook
): SearchResult {
    // The DECISION scope for `dominance.ts`' choice-level probe (PR #1914
    // review finding 1). The cast-level probe is already once-per-decision by
    // construction (it runs at the root only, below); the choice-level one is
    // reached from a PRIOR that the tree evaluates at every choice-node visit,
    // so it is held to the same invariant by a per-decision memo. Opened here
    // and closed in a `finally` so a verdict can never outlive the position it
    // was proved against.
    beginDominanceDecision();
    beginRepeatLoopDecision();
    try {
        return runSearchWithTrace(
            state,
            playerId,
            budget,
            seed,
            deckKnowledge,
            repetition,
            reuse,
            playbook
        );
    } finally {
        endRepeatLoopDecision();
        endDominanceDecision();
    }
}

/** Tree reuse across the Bot's consults (issue #10470, ADR 0185). `kept` is
 *  the subtree of the previous consult's tree the game moved into
 *  (`ai/treeReuse.ts` walks it); the search makes it its root
 *  (`adoptKeptRoot`) and continues from it, the budget counting ROOT visits.
 *  Passing `reuse` at all also asks for the grown tree back
 *  (`SearchResult.root`), for the caller to keep for the next consult. */
export type SearchReuse = { kept?: Node };

export type SearchResult = {
    move: Move | null;
    trace: DecisionTrace | null;
    /** The searched root, returned only when the caller passed `reuse` and a
     *  tree was grown: never on a forced move or a window owed to nobody. */
    root?: Node;
};

/** What pondering contributed to one consult (`DecisionTrace.ponder`). */
export type PonderStats = {
    /** Iterations pondered since the previous consult. */
    iterations: number;
    /** Root visits of this decision grown by those iterations. */
    kept: number;
    /** Wall-clock milliseconds spent pondering since the previous consult. */
    ms: number;
};

/** A tree the Brain grows while the HUMAN decides (issue #10472, ADR 0185
 *  Amendment I): rooted at the human's decision point, searched from the
 *  Bot's point of view. `iterate` already handles an opponent's node at any
 *  depth — at the root it selects through the option-set views (issue
 *  #8939) — so pondering is the search loop without a root decision: no
 *  move is picked, no trace is built, the statistics are the product. */
export type PonderSearch = {
    /** The tree's root: the human's decision. */
    root: Node;
    /** Run iterations until `iterations` ran or `stop()` says so (asked
     *  after each one); the iterations run. Deterministic for a fixed
     *  count: the rng stream continues across calls. */
    run: (iterations: number, stop?: () => boolean) => number;
};

/** A ponder search on `rootState` for `botId`, growing `root` in place, or
 *  `null` when the position is no other seat's decision — nothing to ponder:
 *  the Bot's own decision is a consult's, and a window owed to nobody moves
 *  on by itself. Set up like `runSearchWithTrace` (the same weights, priors,
 *  opponent model and decklist colour evidence), so a pondered visit is
 *  the visit a consult would have grown there; the root-only rules are a
 *  Bot root's and do not apply to the human's decision (`adoptKeptRoot`
 *  re-applies them where the consult continues). */
export function createPonderSearch(
    rootState: GameState,
    botId: string,
    seed: number,
    root: Node,
    deckKnowledge?: DeckKnowledgeBySeat
): PonderSearch | null {
    const decider = decidingPlayer(rootState);
    if (decider === null || decider === botId) return null;
    const weights = resolveEvalWeights(getSearchVariant());
    const actionPriors = resolveActionPriors(getSearchVariant());
    const opponentModel = resolveOpponentModel(getSearchVariant());
    const deckColors =
        opponentModel === "blind"
            ? undefined
            : deckColorsForSearch(deckKnowledge, botId);
    const state: GameState = deckColors
        ? { ...rootState, deckColorKnowledge: deckColors }
        : rootState;
    const rng = makeRng(seed);
    return {
        root,
        run(iterations, stop) {
            let i = 0;
            // One dominance scope per slice: the memo is per position, and a
            // slice never interleaves with another search (one thread).
            beginDominanceDecision();
            beginRepeatLoopDecision();
            try {
                while (i < iterations) {
                    iterate(
                        root,
                        state,
                        botId,
                        rng,
                        weights,
                        undefined,
                        actionPriors,
                        deckKnowledge,
                        opponentModel,
                        false,
                        undefined,
                        undefined
                    );
                    i++;
                    if (stop?.()) break;
                }
            } finally {
                endRepeatLoopDecision();
                endDominanceDecision();
            }
            return i;
        },
    };
}

/** `node` as the root of a ponder (issue #10472), or `null` when it holds an
 *  edge the Bot chose: some world handed that node to the Bot, so it is not
 *  the human's decision the ponder state is. A node the opponent decides
 *  keeps its edges in the option-set views, never in `children`. */
export function adoptPonderRoot(node: Node): Node | null {
    return node.children.size === 0 ? node : null;
}

/** A fresh, empty tree node — the root of a ponder with nothing kept. */
export function freshNode(): Node {
    return newNode();
}

/** Every node reachable from `root`, each once: the Bot's edges, the
 *  option-set views and the children they share. What the ponder's node cap
 *  counts (issue #10472). */
export function forEachTreeNode(root: Node, visit: (node: Node) => void): void {
    const seen = new Set<Node>();
    const stack: Node[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (seen.has(node)) continue;
        seen.add(node);
        visit(node);
        node.children.forEach((edge) => stack.push(edge.node));
        node.optionViews?.forEach((view) => stack.push(view));
        node.childNodes?.forEach((child) => stack.push(child));
    }
}

/** The root a search runs on: `rootState` with the decklist colour evidence
 *  this search is allowed to hold stamped on it (issue #3533; see
 *  `runSearchWithTrace`). Shallow copy, never a mutation: the caller owns its
 *  state object. Left the same object when there is nothing to stamp. */
function stampedRoot(
    rootState: GameState,
    playerId: string,
    opponentModel: ReturnType<typeof resolveOpponentModel>,
    deckKnowledge?: DeckKnowledgeBySeat
): GameState {
    const deckColors =
        opponentModel === "blind"
            ? undefined
            : deckColorsForSearch(deckKnowledge, playerId);
    return deckColors
        ? { ...rootState, deckColorKnowledge: deckColors }
        : rootState;
}

/** The real root's candidate moves, in the search's own order, with the
 *  moves denied at the root and the mode-combination truncations met on the
 *  way. ONE function for the search and for the Playbook question asked
 *  before it (ADR 0187 Decision 3, issue #11341), so the question's
 *  candidates are the search's, index for index. */
type RootCandidates = {
    moves: Move[];
    deniedAtRoot: Move[];
    truncations: ModeCombinationTruncation[];
};

function rootCandidates(
    state: GameState,
    playerId: string,
    repetition?: RepetitionHistory
): RootCandidates {
    // Dominance pruning (issue #1887) runs EXACTLY ONCE per search, here, on
    // the real root state — not at every tree node (issue #1905 review finding
    // 3: that cost 42.6% of the wall clock of an iteration-budgeted search).
    // The dropped moves become a deny-set for the tree's root layer, so the
    // proof is paid for once and honoured everywhere it matters.
    const deniedAtRoot: Move[] = [];
    const truncations: ModeCombinationTruncation[] = [];
    let moves = enumerateRootMoves(state, playerId, {
        onTruncated: (t) => truncations.push(t),
        onPruned: (m) => deniedAtRoot.push(m),
        onCollapsed: (m) => deniedAtRoot.push(m),
    });
    if (moves.length === 0) return { moves, deniedAtRoot, truncations };
    // Issue #3590 — an optional loop (CR 104.4b / 733.5: nothing but the player
    // ever stops one). A move this seat already took in this step, with no
    // progress since (`ai/repetition.ts`), would only run the lap again, so it
    // is denied — the same deny-set shape as the dominance and collapse
    // verdicts above, and for the same reason it reaches the tree's root layer
    // through `deniedAtRoot`. Not an `evaluate` term and not a root rule: the
    // history is not in the state, so no weight could see it. `pass` is never
    // denied and the list is never emptied, so each no-progress repeat
    // strictly shrinks a finite set and the loop ends.
    const kept = withoutRepeats(moves, repetition, state, playerId);
    if (kept !== moves) {
        const mList = moves;
        for (let j = 0; j < mList.length; j++) {
            const m = mList[j];
            if (!kept.includes(m)) deniedAtRoot.push(m);
        }
        moves = kept;
    }
    return { moves, deniedAtRoot, truncations };
}

/** Whether the root holds a real decision: more than one candidate, and no
 *  forced mulligan window. Anything else is answered without a search, a
 *  trace or a Playbook question. */
function isRealRootDecision(state: GameState, moves: readonly Move[]): boolean {
    return moves.length > 1 && state.phase !== "MULLIGAN";
}

/** The candidates a Playbook question is asked about (ADR 0187 Decision 3,
 *  issue #11341): the real root's, exactly as `searchWithTrace` will enumerate
 *  them for `playerId` with the same knowledge and history, on the root it
 *  will run on — or `null` when the search would ask nothing (not this seat's
 *  decision, no real decision). Run under the same search variant as the
 *  search it precedes; outside a ladder that is none. */
export function playbookRootCandidates(
    rootState: GameState,
    playerId: string,
    deckKnowledge?: DeckKnowledgeBySeat,
    repetition?: RepetitionHistory
): { state: GameState; moves: Move[] } | null {
    if (decidingPlayer(rootState) !== playerId) return null;
    const state = stampedRoot(
        rootState,
        playerId,
        resolveOpponentModel(getSearchVariant()),
        deckKnowledge
    );
    beginDominanceDecision();
    beginRepeatLoopDecision();
    try {
        const { moves } = rootCandidates(state, playerId, repetition);
        return isRealRootDecision(state, moves) ? { state, moves } : null;
    } finally {
        endRepeatLoopDecision();
        endDominanceDecision();
    }
}

function runSearchWithTrace(
    rootState: GameState,
    playerId: string,
    budget: SearchBudget,
    seed: number,
    deckKnowledge?: DeckKnowledgeBySeat,
    repetition?: RepetitionHistory,
    reuse?: SearchReuse,
    playbook?: Playbook
): SearchResult {
    const decider = decidingPlayer(rootState);
    if (decider !== playerId) return { move: null, trace: null };

    // Explicit calibration surface (issue #2683). Resolved ONCE, here, from
    // whatever `SearchVariant` the ladder installed around this call (null in
    // live play and every test that doesn't set one, so this is
    // `DEFAULT_EVAL_WEIGHTS` outside a ladder run) — the ONE consultation of
    // `getSearchVariant()` for a weight anywhere in this file. Everything
    // below threads `weights` down as an explicit parameter instead of
    // re-reading the module-global at its own point of use.
    const weights = resolveEvalWeights(getSearchVariant());
    // Priors + FPU on the ordinary action space (issue #2684, on by default
    // since issue #8700) — resolved in the same one place, for the same reason;
    // `null` only under a variant that turns them off.
    const actionPriors = resolveActionPriors(getSearchVariant());
    // How the search imagines the seats it cannot see (issue #2791). Same one
    // place, same reason: `determinize` takes it as an argument rather than
    // reading the module-global itself, so a determinization is reproducible
    // from its inputs alone.
    const opponentModel = resolveOpponentModel(getSearchVariant());
    // The decklist colour evidence this search is allowed to hold (issue
    // #3533) — lowered ONCE, here, and carried by the ROOT state rather than
    // stamped on each determinized world.
    //
    // Two reasons it belongs at the root and not inside `determinize`. It is
    // constant for the whole search, so re-deriving it per iteration is pure
    // waste; and, decisively, the root rules and the trace read `evaluate` /
    // `observedOpponentColors` against THIS state, not against a world
    // (`colorModeTiebreak` below, `buildTrace`'s `evaluateBreakdown`). A stamp
    // that lived only on the worlds would have left `colorModePrior` reading
    // informed evidence while the tie-break it is documented to agree with
    // read blind evidence, and the DecisionTrace reporting the blind number
    // for an informed decision. `cloneGameState` walks keys generically, so
    // every world inherits it for free.
    //
    // The ladder's information-REMOVAL arm gets nothing: a `blind` variant
    // that kept the decklist at the root would stop being blind at exactly
    // the seam this evidence feeds (`determinize` clears it on that path too,
    // so the invariant holds from either end).
    const state: GameState = stampedRoot(
        rootState,
        playerId,
        opponentModel,
        deckKnowledge
    );
    // Root rules disabled for this search (issue #3399). Same one place, same
    // reason: `selectRootMove` takes the set as an argument rather than
    // reading the module-global itself. Empty outside a run that asks.
    const disabledRootRules = resolveDisabledRootRules(getSearchVariant());
    // The forced guide along a bound Line (ADR 0186). Same one place, same
    // reason. `null` outside a Line run under a forced-guide arm.
    const forcedGuide = resolveForcedGuide(getSearchVariant());

    const { moves, deniedAtRoot, truncations } = rootCandidates(
        state,
        playerId,
        repetition
    );
    if (moves.length === 0) return { move: null, trace: null };
    // No real decision (e.g. a forced mulligan window) — return immediately
    // without paying for search (and with no trace to explain).
    if (!isRealRootDecision(state, moves)) {
        return { move: moves[0], trace: null };
    }

    // ADR 0187 Decision 2 — the Playbook, once per real decision, on the real
    // root and the final candidate set. Its proposal steers the root's
    // selection only when the weight is above zero; at zero it is read and
    // recorded.
    const consulted = consultPlaybook(
        playbook,
        state,
        playerId,
        moves,
        deckKnowledge
    );
    const playbookPreference = playbookRootPreferenceOf(consulted, weights);
    const scoreTerm = playbookScoreTermOf(consulted, getSearchVariant());

    // Issue #3393 — the greedy-concordance measurement. Only when a
    // telemetry sink is installed (never in production play): the 1-ply
    // greedy pick on this very root and move list, so the record can say
    // whether the search agreed with the policy it already contains. Its
    // own rng instance, so the search's stream below is byte-identical with
    // or without a sink — a corpus leg must not perturb the decisions it
    // measures.
    const greedyMoveKey = getRootDecisionSink()
        ? moveKey(
              selectRolloutMove(
                  state,
                  playerId,
                  playerId,
                  moves,
                  makeRng(seed),
                  weights
              )
          )
        : undefined;

    const rng = makeRng(seed);

    const maxIter = budget.iterations ?? Infinity;
    const timeMs = budget.timeMs;
    const now = budget.now ?? (() => performance.now());
    // Early-stop floor (issue #2685): the settle rule may not fire before this
    // many iterations. Defaults to 0 — the rule is always active, but it only
    // stops a search whose root pick is already decided, so an omitted floor
    // (blade entries, every pre-existing test) costs nothing on a contested
    // decision.
    const minIter = budget.minIterations ?? 0;
    // Always captured (issue #2682) — an iteration-only budget (the untimed
    // blade suite) still wants to know its real wall-clock cost, not just a
    // timed one. `performance.now()` is cheap enough that measuring it
    // unconditionally is not worth the branch.
    const start = now();

    const deniedRootKeys = new Set(
        deniedAtRoot.map((m) => priorityMoveKey(state, playerId, playerId, m))
    );
    // Issue #10470 — a kept subtree becomes the root, with the root-only
    // rules applied to it; anything that cannot be this root starts fresh.
    const root =
        (reuse?.kept &&
            adoptKeptRoot(reuse.kept, state, playerId, deniedRootKeys)) ||
        newNode();
    // The budget counts ROOT visits (ADR 0185): a kept subtree holding 200
    // visits needs 200 more iterations to reach 400. The time cap is not
    // touched — it bounds this consult's wall clock, whatever was kept.
    const kept = rootVisits(root);
    // The root moves whose subtree prunes misdirected variants
    // (`withoutMisdirectedVariants`), read once on the real root state.
    const unlockingRootKeys = new Set(
        moves
            .filter((m) => isCostUnlockingLandTypeChange(state, m))
            .map((m) => priorityMoveKey(state, playerId, playerId, m))
    );

    // Extra-turn soundness guard (issue #2685, issue #244): the extra-turn
    // structural credit in `selectRootMove` is the ONE full-pool tie-break not
    // gated on outcome-equality, so a settled NON-grant pick could still be
    // overridden by an under-visited extra-turn cast — and that override reads
    // the ROOT STATE, not the visit/reward counts `rootDecisionSettled` sees.
    // Disable the early-stop rule when the root holds a castable extra-turn
    // spell. The probe is cheap and cast-only: `botExtraTurnGrantDelta` returns
    // 0 for every non-`cast-spell` move without probing, and extra-turn spells
    // are rare. Runs on a clone (never the search's RNG stream), so it cannot
    // perturb determinism.
    const extraTurnGrantAtRoot = moves.some(
        (m) =>
            m.kind === "cast-spell" &&
            botExtraTurnGrantDelta(state, m, playerId, weights) > 0
    );

    // The budget may leave the root starved: an iteration cap under
    // `STARVED_ROOT_VISITS_PER_CHILD` per candidate, or a wall-clock cap
    // (which binds on wide boards before the iteration cap does).
    const openRootByPolicy =
        maxIter < STARVED_ROOT_VISITS_PER_CHILD * moves.length ||
        timeMs !== undefined;

    let i = 0;
    // `i` IS the real per-decision iteration count (issue #2682) — until this
    // slice it was computed and immediately discarded: passed to `buildTrace`
    // only as the now-removed bare `iterations` field, never compared against
    // what the budget actually asked for or against the wall clock that (in
    // a real game) usually cuts it short.
    let stoppedBy: SearchStopReason = "iterations";
    const probesBefore = rolloutProbeCount;
    // Issue #10408 — the earlier of the two clock caps, absolute on `now`'s
    // scale, read by every rollout. An untimed search builds none, so a
    // fixed-iterations search (the blade suite) replays bit-identically.
    // Issue #11994 — the bank's loan, past `timeMs`. A search reaching its
    // cap still contested draws on it at once, so the rollout in flight at
    // `timeMs` is not cut there: the rollout deadline is the loan's end.
    const loanMs =
        timeMs !== undefined && (budget.loanMs ?? 0) > 0 ? budget.loanMs! : 0;
    const capMs = Math.min(
        timeMs === undefined ? Infinity : timeMs + loanMs,
        budget.backstopMs ?? Infinity
    );
    const deadline: RolloutDeadline | undefined =
        capMs === Infinity ? undefined : { now, at: start + capMs, cut: false };
    // Issue #14269 — the visits the pull bought, when the variant adds them to
    // the budget; `undefined` (production, and any decision nothing pulls)
    // spends the budget on them.
    const addedCap = playbookPreference
        ? getSearchVariant()?.playbookAddedVisitsCap
        : undefined;
    const hardCap = addedCap === undefined ? maxIter : addedCap * maxIter;
    const budgetSpent = () =>
        kept + i - (addedCap === undefined ? 0 : boughtRootVisits(root));
    while (budgetSpent() < maxIter && kept + i < hardCap) {
        iterate(
            root,
            state,
            playerId,
            rng,
            weights,
            deniedRootKeys,
            actionPriors,
            deckKnowledge,
            opponentModel,
            openRootByPolicy,
            unlockingRootKeys,
            deadline,
            forcedGuide,
            playbookPreference
        );
        i++;
        // The iterations the search can still run, for the early stop below.
        // Under a time cap the clock bounds them too (`clockAwareRemaining`):
        // a search that will complete a part of the iterations it declares
        // must not count the rest as still to come. The clock is read
        // once, here, for both the cap and the estimate. An untimed search
        // never reaches the clock, so it replays bit-identically.
        // Past `timeMs` a search with a loan (issue #11994) is contested by
        // construction — a settled one stopped before — and runs on to
        // `timeMs + loanMs`, its early stop counting against that.
        // With bought visits added, the hard cap bounds them: an upper bound,
        // so the early stop never fires on a pick still open.
        let remaining = budgetSpent() < maxIter ? hardCap - kept - i : 0;
        if (timeMs !== undefined) {
            const elapsed = now() - start;
            const cap = elapsed < timeMs ? timeMs : timeMs + loanMs;
            if (elapsed >= cap) {
                stoppedBy = "time";
                break;
            }
            remaining = clockAwareRemaining(remaining, i, elapsed, cap);
        }
        if (
            budget.backstopMs !== undefined &&
            now() - start >= budget.backstopMs
        ) {
            stoppedBy = "time";
            break;
        }
        // Early stop (issue #2685): after `minIter`, bail once the root pick is
        // settled — the most-visited child can no longer be overtaken in the
        // `remaining` iterations and its mean-reward lead is decisive. The
        // predicate reads only visit/reward counts; only a timed search's
        // `remaining` depends on the clock.
        // Never fires when the root holds a castable extra-turn spell (see
        // `extraTurnGrantAtRoot`), whose non-outcome-gated credit could still
        // override a settled pick.
        if (
            !extraTurnGrantAtRoot &&
            kept + i >= minIter &&
            rootDecisionSettled(root, remaining, weights, scoreTerm)
        ) {
            stoppedBy = "settled";
            break;
        }
    }
    // Read here, before the root pick below probes candidates of its own.
    const rolloutProbes = rolloutProbeCount - probesBefore;
    const stats: SearchStats = {
        iterationsCompleted: i,
        // No `iterations` bound → nothing was "requested" beyond what ran;
        // report the root's visits so the field never reads as Infinity.
        iterationsRequested: maxIter === Infinity ? kept + i : maxIter,
        iterationsKept: kept,
        ...(addedCap === undefined
            ? {}
            : { iterationsAdded: boughtRootVisits(root) }),
        elapsedMs: now() - start,
        stoppedBy,
        ...(deadline?.cut ? { rolloutCutByClock: true as const } : {}),
    };

    const picked: { mechanism: RootDecisionMechanism; bestScore?: number } = {
        mechanism: "mean-reward",
    };
    const move = selectRootMove(
        root,
        moves,
        state,
        playerId,
        stats,
        weights,
        // Lazy (issue #2876): the worlds are sampled on the first move the
        // block tie-break asks about, so a decision that never reaches it —
        // every non-block root — pays nothing for holding the lens.
        makeBlockDeltaLens(
            state,
            playerId,
            seed,
            weights,
            deckKnowledge,
            opponentModel
        ),
        picked,
        greedyMoveKey,
        disabledRootRules,
        consulted ? playbookReadingOf(consulted) : undefined,
        scoreTerm
    );
    return {
        move,
        trace: {
            ...buildTrace(
                root,
                state,
                playerId,
                stats,
                move,
                weights,
                picked.mechanism,
                makeRootScorer(
                    root,
                    weights,
                    rootIsStarved(moves.length, stats) &&
                        root.policyValues !== undefined,
                    scoreTerm
                )
            ),
            ...(picked.bestScore === undefined
                ? {}
                : { bestScore: picked.bestScore }),
            selectionRule: actionPriors ? "puct" : "ucb1",
            ...(truncations.length > 0 ? { truncations } : {}),
            rolloutProbes,
            ...(consulted
                ? {
                      playbook: playbookTraceOf(
                          consulted,
                          state,
                          playerId,
                          move,
                          weights.playbookRootWeight,
                          playbookPreference
                              ? boughtRootVisits(root)
                              : undefined
                      ),
                  }
                : {}),
        },
        ...(reuse ? { root } : {}),
    };
}

/** The 1-ply greedy pick for `playerId` at `state` — the rollout policy
 *  (`selectRolloutMove`) applied to the ROOT, no search at all (issue #3393).
 *  Same candidate set as `search` (dominance-pruned `enumerateMoves`, same
 *  single-move / mulligan short-circuits), so a comparison between the two is
 *  over identical options; `seed` only breaks exact ties between equal-scored
 *  moves, as it does inside a rollout. Exported for the blade runner's
 *  `pick: "greedy"` leg and its report script — it is a measurement seam,
 *  not a production decider. */
export function greedyRootPick(
    state: GameState,
    playerId: string,
    seed: number,
    weights: EvalWeights = resolveEvalWeights(getSearchVariant())
): Move | null {
    if (decidingPlayer(state) !== playerId) return null;
    beginDominanceDecision();
    beginRepeatLoopDecision();
    try {
        const moves = enumerateRootMoves(state, playerId);
        if (moves.length === 0) return null;
        if (moves.length === 1 || state.phase === "MULLIGAN") return moves[0];
        return selectRolloutMove(
            state,
            playerId,
            playerId,
            moves,
            makeRng(seed),
            weights
        );
    } finally {
        endRepeatLoopDecision();
        endDominanceDecision();
    }
}

/** The move `controllerId` makes for `seatId`, a player they control this turn
 *  (CR 724.5, ADR 0181): the seat's legal moves, each read one ply ahead by
 *  the rollout policy (`selectRolloutMove`) in the CONTROLLER's interest —
 *  the policy maps the mover to its Acting Player, so nothing here flips a
 *  sign. Returns null when `seatId` owes no decision the move model
 *  enumerates.
 *
 *  Not an ISMCTS search, and not the dominance-pruned candidate set: the
 *  tree compares the mover with the bot at sites that mean two different
 *  things (whose interest, whose resources), and a move dominated FOR THE
 *  SEAT — the wasted removal, the attack into a wall — is exactly what a
 *  controller is looking for. `seed` only breaks exact ties. */
export function controlledSeatPick(
    state: GameState,
    seatId: string,
    controllerId: string,
    seed: number,
    weights: EvalWeights = resolveEvalWeights(getSearchVariant())
): Move | null {
    if (decidingPlayer(state) !== seatId) return null;
    const moves = enumerateMoves(state, seatId);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];
    return selectRolloutMove(
        state,
        seatId,
        controllerId,
        moves,
        makeRng(seed),
        weights
    );
}

/** Choose a move for `playerId` by ISMCTS. Deterministic given `seed` and an
 *  iteration budget. Returns null when the player owes no action. Thin wrapper
 *  over `searchWithTrace` (it discards the trace) so non-debug callers and the
 *  existing tests keep the same `Move | null` contract. */
export function search(
    state: GameState,
    playerId: string,
    budget: SearchBudget,
    seed: number,
    deckKnowledge?: DeckKnowledgeBySeat,
    repetition?: RepetitionHistory
): Move | null {
    return searchWithTrace(
        state,
        playerId,
        budget,
        seed,
        deckKnowledge,
        repetition
    ).move;
}

/** CR 702.143a / 702.170d (issues #2096, #7587) — true iff `move` is a
 *  special action that BANKS a hand card (after it, the card sits in an exile
 *  under a cast grant `botId` holds that opens on a later turn —
 *  `exileCastOpensLater`) AND forfeits no option the mover holds open THIS
 *  turn: their `flexibility` term (castable instants, paid instant-speed
 *  activations, ADR 0021) reads the same after the mana is tapped as before.
 *  The `free-development` tie-break's gate for foretell and plot: tapping out
 *  of a hand that holds a Counterspell is a real cost the rollout washes out
 *  (the lands untap). */
function banksCardKeepingHeldOptions(
    state: GameState,
    botId: string,
    move: Move
): boolean {
    if (!SPECIAL_ACTION_MOVE_KINDS.has(move.kind)) return false;
    if (!("cardInstanceId" in move)) return false;
    const cardId = move.cardInstanceId;
    const after = applyMoveForSearch(state, botId, move);
    const banked = after.players.some((p) =>
        p.exile.some(
            (c) => c.id === cardId && exileCastOpensLater(after, c, botId)
        )
    );
    if (!banked) return false;
    const before = evaluateBreakdown(state, botId).self.flexibility;
    return evaluateBreakdown(after, botId).self.flexibility >= before;
}

/** The turn `move` plays a land out of an EXILE zone of `world`, or
 *  `undefined` for any other move — stamped on the edge it opens
 *  (`Edge.exileLandTurn`). */
function exileLandPlayTurn(world: GameState, move: Move): number | undefined {
    if (move.kind !== "play-land") return undefined;
    const id = move.cardInstanceId;
    return world.players.some((p) => p.exile.some((c) => c.id === id))
        ? world.turn
        : undefined;
}

/** True iff the hand land drop `landMove` should wait for the `pass` edge
 *  `passEdge`: before the turn's last main phase (`isLastBankingWindow`),
 *  `pass`'s line plays a land out of EXILE later this same turn that the root
 *  cannot play now (an attack trigger's "you may play that card this turn",
 *  which ends at cleanup, CR 514.2). Two ORDERS of one land drop (CR 305.2):
 *  passing keeps the hand land playable in the later main phase, so every
 *  line through the drop now stays open behind it, and it opens the line where
 *  the turn's one drop goes to the card that lapses while the hand card keeps.
 *  The unlock is read off the tree (`Edge.exileLandTurn`), never off a card:
 *  whatever grants the play, the line that reached it is the evidence. */
function defersHandDropForExileLand(
    rootState: GameState,
    botId: string,
    landMove: Move,
    passEdge: Edge,
    rootMoves: readonly Move[]
): boolean {
    if (landMove.kind !== "play-land" || passEdge.move.kind !== "pass") {
        return false;
    }
    if (isLastBankingWindow(rootState)) return false;
    const id = landMove.cardInstanceId;
    const bot = rootState.players.find((p) => p.id === botId);
    if (!bot?.hand.some((c) => c.id === id)) return false;
    return deferredDropPlaysExileLand(
        passEdge.node,
        botId,
        rootState.turn,
        rootMoves
    );
}

/** True iff a visited edge of `botId`'s below `node` plays a land out of
 *  exile on `turn` that `rootMoves` does not already offer — the land a
 *  deferred drop unlocks (`selectRootMove`'s deferred land drop). */
function deferredDropPlaysExileLand(
    node: Node,
    botId: string,
    turn: number,
    rootMoves: readonly Move[]
): boolean {
    const offered = new Set<string>();
    for (let i = 0; i < rootMoves.length; i++) {
        const m = rootMoves[i];
        if (m.kind === "play-land") offered.add(m.cardInstanceId);
    }
    let found = false;
    forEachTreeNode(node, (n) => {
        if (found) return;
        n.children.forEach((e) => {
            if (
                e.visits > 0 &&
                e.mover === botId &&
                e.exileLandTurn === turn &&
                e.move.kind === "play-land" &&
                !offered.has(e.move.cardInstanceId)
            ) {
                found = true;
            }
        });
    });
    return found;
}

/** CR 702.143a / 702.170d (issues #2096, #7587) — the part of the mover's own
 *  turn where a banking special action can no longer compete with a
 *  sorcery-speed play: the postcombat main phase and the ending phase.
 *  Earlier windows defer to this one. */
function isLastBankingWindow(state: GameState): boolean {
    return (
        state.phase === "POSTCOMBAT_MAIN" ||
        state.phase === "END_STEP" ||
        state.phase === "CLEANUP"
    );
}
