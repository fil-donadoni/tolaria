import { runChoiceAnswerCostUnit } from "./costPaymentUnit";
import { phaseStopSkips } from "./autoPass";
import { beginTurnScopedControl, endTurnScopedControl } from "./turnControl";
import { findPermanent } from "./lookup";
import { recordFeedbackEvents } from "./feedbackEvents";
import { addGameCountFor, recordTurnLife } from "./gameRecord";
import { checkStateBasedActions } from "./sba";
import type { Phase } from "./types";
import { clearCardFieldsAt } from "./state/cardFieldLifecycle";
import type {
    DrawStepPlan,
    GameEvent,
    StaticUntapRestriction,
} from "../cards/types";
import type {
    CardInstanceState,
    DelayedTriggerInstance,
    DurationTickView,
    IndividualDrawLook,
    IndividualDrawPay,
    IndividualDrawPosition,
    GameState,
    PlayerState,
} from "./state";
import { dayNightUntapCheck } from "./dayNight";
import { phasingTurnBasedAction } from "./phasing";
import type { ContinuousEffect } from "./continuousEffects";
import {
    MAX_HAND_SIZE,
    isPlaneswalker,
    liveStaticDefinition,
} from "./constants";
import { syncLayer6 } from "./layer6";
import { syncLayers2to5 } from "./layers2to5";
import {
    endPlayerRestrictionsAtTurnOf,
    endTurnScopedPlayerRestrictions,
} from "./playerRestrictions";
import {
    removeLoyaltyForDamage,
    recordLifeLost,
    applyLifelinkLifeGain,
    applyPlayerDamagePrevention,
    applyTargetPrevention,
    bumpArtifactDamageToPlayer,
    bumpDamageDealtToPlayer,
    markDeathtouchDamage,
    hasInfectOrWither,
    addCounterToCard,
    markInfectPoisonDamage,
    reduceLifeFromDamage,
    recordSourceDamagedOpponent,
    recordSourceDamagedPermanent,
    consumePreventionIfAny,
    firePreventionRider,
    type PendingPreventionRider,
    destroyWithReplacements,
    planDrawStep,
    commitDrawPlan,
    commitIndividualDraws,
    commitDrawLookKeep,
    spendDrawLook,
    becomeMonarch,
    payMayPayCost,
    flushPendingEvents,
    gainLifeEmitting,
    processPendingActionTriggers,
    getOpponentId,
    getPlayer,
    isCombatDamageImmune,
    anyDamageLockOnBoard,
    isDamageLockedTarget,
    isDamageUnpreventableThisTurn,
    matchesPermanentFilter,
    phasedOutPermanents,
    discardToGraveyard,
    manaPersistenceSurvives,
    resolveTopOfStack,
    revertAnimation,
    damageRecipientSnapshot,
    revertControlChange,
    runDamageReplacement,
    tapPermanent,
    untapPermanent,
    tickColorOverrideLedger,
    tickDuration,
    withCardsPutIntoLibraryBatch,
} from "./state";
import { encodedCardsGrantingAbility } from "./cipher";
import { drawnThisTurnCount, offerStacklessMiracleReveal } from "./miracle";
import { tryGetDefinition } from "../cards";
import { payDeclaredEnlistCosts } from "./enlist";
import { payDeclaredExertCosts } from "./exert";
import { returnMarkedPermanentsToHand } from "./untapReturn";
import { tryGetEmblemDefinition } from "../cards/emblems";
import { resetControlContinuity } from "./controlContinuity";
import { effectivePermanentView } from "./permanentView";
import { advanceSagasAtPrecombatMain } from "./sagas";
import {
    consumePassUntilActionStop,
    isPassingUntilAction,
    promoteQueuedPassUntilAction,
    prunePassUntilActionBaselines,
} from "./passUntilAction";
import {
    applyShieldCounterPrevention,
    beginSimultaneousDamageBatch,
    describeDamageSource,
    damageReplacementChoicePossible,
    drawReplacementChoicePossible,
    rewriteReplacementChoicePossible,
    subjectReplacementChoicePossible,
} from "./replacements";
import {
    enqueueReplacementOrderChoices,
    probeReplacementOrderChoices,
    replacementChoiceSession,
    withReplacementChoiceSession,
} from "./replacementOrder";
import {
    beginLayer7Pass,
    getEffectivePT,
    STATIC_EFFECT_CTX,
    type Layer7Pass,
} from "./layers";
import { rematerialiseTimedCopies } from "./copy";
import {
    assignableDamageTargetsForSource,
    attackTargetExcessSink,
    lethalForBlocker,
} from "./damageAssignment";
import { isProtectedFromSource } from "./protection";
import {
    anyCombatDamageUnpreventableStatic,
    isCombatDamagePreventedFromSource,
    isCombatDamageUnpreventable,
} from "./combatDamagePrevention";
import {
    collectTriggers,
    buildDelayedTriggerStackItem,
    buildMonarchDrawStackItem,
    buildReboundReflexiveTrigger,
    buildWarpExileTrigger,
    placeTriggersOnStack,
} from "./triggers";
import { buildEpicCopyTrigger } from "./epic";
import { isUntilNextTurnAttackWatch } from "./attackWatch";
import {
    hasAnyLegalBlock,
    getRequiredAttackerIds,
    getAttackerCapEffect,
    foldAttackRequirements,
    markAttacking,
    stampAttackedPlayers,
    markDeclaredBlockers,
    recordAttackerDeclared,
} from "./combat";
import {
    getEffectiveBlockGraph,
    getDamageAssignerId,
    recordBlockedAttackers,
    type BlockGraph,
} from "./banding";

/** Ordered sequence of all phases/steps in a turn. */
export const PHASE_ORDER: readonly Phase[] = [
    "UNTAP",
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "FIRST_STRIKE_DAMAGE",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
    "POSTCOMBAT_MAIN",
    "END_STEP",
    "CLEANUP",
];

/** Which damage step a creature deals damage in (CR 510.2-510.4, 702.7). */
export type DamageKind = "first-strike" | "regular";

function hasFirstOrDoubleStrike(card: CardInstanceState): boolean {
    return (
        card.staticAbilities.includes("first strike") ||
        card.staticAbilities.includes("double strike")
    );
}

/** CR 510.4: A creature deals damage in the first-strike step iff it has
 *  first strike or double strike. It deals damage in the regular step iff
 *  it has no first strike, or it has double strike (which deals twice). */
function dealsDamageIn(card: CardInstanceState, kind: DamageKind): boolean {
    const fs = card.staticAbilities.includes("first strike");
    const ds = card.staticAbilities.includes("double strike");
    if (kind === "first-strike") return fs || ds;
    return !fs || ds;
}

/** CR 510.4: first-strike damage step is skipped if no attacker or blocker
 *  has first strike or double strike when the step would begin. */
function anyCombatantHasFirstOrDoubleStrike(state: GameState): boolean {
    if (!state.combat) return false;
    const activePlayer = getPlayer(state, state.activePlayerId);
    const defenderId = getOpponentId(state, state.activePlayerId);
    const defender = getPlayer(state, defenderId);
    const idList = state.combat.attackerIds;
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        const c = activePlayer.battlefield.find((x) => x.id === id);
        if (c && hasFirstOrDoubleStrike(c)) return true;
    }
    const blockerIdList = Object.keys(state.combat.blockerAssignments);
    for (let i = 0; i < blockerIdList.length; i++) {
        const blockerId = blockerIdList[i];
        const c = defender.battlefield.find((x) => x.id === blockerId);
        if (c && hasFirstOrDoubleStrike(c)) return true;
    }
    return false;
}

/** Phases where no player receives priority (automatic). */
const AUTO_PHASES = new Set<Phase>(["UNTAP", "CLEANUP"]);

/** CardDefinition id of Freyalise's Winds (ICE). Its untap replacement keyed on
 *  the `wind` counter (CR 614.6) is active only while the enchantment is on the
 *  battlefield, so the untap-step branch gates on its presence. */
const FREYALISES_WINDS_ID = "b11cd2e0-9419-4267-807e-5b73915c748a";

/** True if any player controls Freyalise's Winds (CR 614 — the wind-counter
 *  untap replacement exists only while the enchantment does). */
function hasFreyalisesWindsInPlay(state: GameState): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if ((card.card as { id?: string }).id === FREYALISES_WINDS_ID) {
                return true;
            }
        }
    }
    return false;
}

/** Returns the next phase after the given one, or null if end of turn (CLEANUP). */
function nextPhase(current: Phase): Phase | null {
    const idx = PHASE_ORDER.indexOf(current);
    if (idx === -1) throw new Error(`Unknown phase: ${current}`);
    if (idx === PHASE_ORDER.length - 1) return null;
    return PHASE_ORDER[idx + 1];
}

/** Collects every `StaticUntapRestriction` in play (CR 502.3) in a
 *  deterministic walk: active player's battlefield first, then opponent's,
 *  battlefield order within each player. The cursor on
 *  `state.pendingUntapStep` keys into this same order so suspend/resume
 *  across an `untap-pick` prompt resumes exactly where it left off. */
export function collectUntapRestrictions(state: GameState): {
    source: CardInstanceState;
    restriction: StaticUntapRestriction;
}[] {
    const out: {
        source: CardInstanceState;
        restriction: StaticUntapRestriction;
    }[] = [];
    const order: CardInstanceState[] = [];
    const activePlayer = getPlayer(state, state.activePlayerId);
    const opponentId = getOpponentId(state, state.activePlayerId);
    const opponent = getPlayer(state, opponentId);
    order.push(...activePlayer.battlefield, ...opponent.battlefield);
    for (let i = 0; i < order.length; i++) {
        const card = order[i];
        const def = liveStaticDefinition(card);
        const effects = def?.staticEffects ?? [];
        for (let j = 0; j < effects.length; j++) {
            const effect = effects[j];
            if (effect.kind === "untap-restriction") {
                // CR 611.2c — a host-scoped restriction (FEM Merseine) gated on
                // the source's live state. Evaluate the condition and resolve
                // the host filter at collection time so the dispatcher sees a
                // plain instance-id filter (or nothing when the gate is closed).
                if (effect.appliesToHost) {
                    const view = effectivePermanentView(state, card);
                    if (effect.condition && !effect.condition(view)) continue;
                    const hostId = card.attachedTo;
                    if (!hostId) continue;
                    out.push({
                        source: card,
                        restriction: {
                            ...effect,
                            filter: { instanceIds: [hostId] },
                        },
                    });
                    continue;
                }
                // CR 502.3 (issue #2713) — a SELF-scoped lock ("This creature
                // doesn't untap during your untap step"; the cards that print that
                // line alone carry the `does-not-untap` keyword instead).
                // The twin of the host branch above, one relation over: the
                // source IS the restricted permanent, so the synthesized
                // filter names its own instance id and the dispatcher stays
                // filter-shaped.
                // A hand-built literal carrying BOTH `appliesToHost` and this
                // flag never reaches here: the host branch above returns
                // first. The factory refuses the `dynamicMatch` pairing
                // outright (module load), so the only unenforceable overlap is
                // one the type doc already forbids.
                if (effect.appliesToSelf) {
                    const view = effectivePermanentView(state, card);
                    if (effect.condition && !effect.condition(view)) continue;
                    out.push({
                        source: card,
                        restriction: {
                            ...effect,
                            filter: { instanceIds: [card.id] },
                        },
                    });
                    continue;
                }
                if (effect.condition) {
                    const view = effectivePermanentView(state, card);
                    if (!effect.condition(view)) continue;
                }
                // CR 502.3 — a restriction whose target set depends on
                // characteristics `PermanentFilter` can't carry (Tsabo's Web:
                // "each land with an activated ability that isn't a mana
                // ability") resolves per-candidate here. Test every permanent
                // that passes the cheap base filter against `dynamicMatch`
                // (which reads the candidate's card definition), then hand the
                // dispatcher a plain instance-id filter — the same shape the
                // `appliesToHost` branch produces.
                if (effect.dynamicMatch) {
                    const ids: string[] = [];
                    for (let k = 0; k < order.length; k++) {
                        const candidate = order[k];
                        if (
                            !matchesPermanentFilter(
                                effectivePermanentView(state, candidate),
                                effect.filter
                            )
                        ) {
                            continue;
                        }
                        const candidateId = (candidate.card as { id?: string })
                            .id;
                        const candidateDef = candidateId
                            ? tryGetDefinition(candidateId)
                            : undefined;
                        if (!candidateDef) continue;
                        if (
                            !effect.dynamicMatch(
                                effectivePermanentView(state, candidate),
                                candidateDef
                            )
                        ) {
                            continue;
                        }
                        ids.push(candidate.id);
                    }
                    out.push({
                        source: card,
                        restriction: {
                            ...effect,
                            filter: { instanceIds: ids },
                        },
                    });
                    continue;
                }
                out.push({ source: card, restriction: effect });
            }
        }
    }
    return out;
}

/** Returns the list of `PermanentFilter`s from every active hard-skip
 *  restriction (`maxUntap === 0`) in play. Used by the dispatcher to veto
 *  permanents from cap-style restriction eligible sets, and by
 *  `selectResolutionChoice` as a commit-time defense (CR 502.1). */
export function computeHardSkipFilters(state: GameState) {
    return collectUntapRestrictions(state)
        .filter((r) => r.restriction.maxUntap === 0)
        .map((r) => r.restriction.filter);
}

/** Issue #5578 — CR 502.3: true when its controller's next untap step keeps
 *  `card` tapped against that player's will — the hold branches of
 *  `untapStep`, read without running them: a printed or granted
 *  `does-not-untap`, a source-held lock (`untapLockedBy`), a one-shot
 *  `skipNextUntap`, a depletion counter on a depletion land, a wind counter
 *  under Freyalise's Winds, or a hard-skip restriction (`maxUntap: 0`,
 *  Stasis) whose filter matches it. A cap-style restriction (Winter Orb) and
 *  "you may choose not to untap" leave the choice to the player and do not
 *  hold. A reader for the Bot (`latentBoard.ts`); `untapStep` stays the
 *  authority. */
export function untapStepHoldsTapped(
    state: GameState,
    card: CardInstanceState
): boolean {
    if (card.staticAbilities.includes("does-not-untap")) return true;
    if (card.untapLockedBy?.length) return true;
    if (card.skipNextUntap) return true;
    // CR 122.1d — a stun counter turns this untap into a counter removal.
    if ((card.counters?.["stun"] ?? 0) > 0) return true;
    if (
        card.staticAbilities.includes(
            "does-not-untap-with-depletion-counter"
        ) &&
        (card.counters?.["depletion"] ?? 0) > 0
    ) {
        return true;
    }
    if ((card.counters?.["wind"] ?? 0) > 0 && hasFreyalisesWindsInPlay(state)) {
        return true;
    }
    const view = effectivePermanentView(state, card);
    return computeHardSkipFilters(state).some((f) =>
        matchesPermanentFilter(view, f)
    );
}

/** Commits an `untap-pick` `PendingChoice` (CR 502.1): untaps the chosen
 *  ids on the chooser's battlefield, pops the choice off the queue, and
 *  resumes the untap dispatcher (`untapStep`). If the dispatcher enqueues
 *  the next restriction's prompt, priority stays with the chooser; if all
 *  restrictions are resolved, `advancePhase` leaves UNTAP and routes
 *  priority to the active player for UPKEEP. */
export function finalizeUntapPick(
    state: GameState,
    selectedIds: string[]
): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (!head || head.kind !== "untap-pick") return;
    const chooser = getPlayer(state, head.zoneOwnerId ?? head.playerId);
    for (let i = 0; i < selectedIds.length; i++) {
        const id = selectedIds[i];
        const card = chooser.battlefield.find((c) => c.id === id);
        // CR 701.26b — emit "becomes untapped" on the transition (ADR 0028).
        if (card) untapPermanent(state, card);
    }
    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;
    untapStep(state);
    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    // No more restrictions to resolve — leave UNTAP and continue the
    // normal auto-phase recursion (UNTAP → UPKEEP, granting priority).
    advancePhase(state);
    drainAutoPasses(state);
}

// The layered filter view moved DOWN to `./permanentView` (issue #1209) so the
// cost/payment path can import it without pulling in the phase machinery.
// Re-exported here for its historical importers.
export { effectivePermanentView };

/** Per-turn flag cleanup for a permanent the untap step leaves tapped. */
function clearUntapStepFlags(card: CardInstanceState): void {
    card.manaCommitted = undefined;
    card.isSummoningSick = undefined;
    card.chosenMana = undefined;
    card.chosenManaGrant = undefined;
    card.tapBonusMana = undefined;
    card.lifePaidThisTap = undefined;
    card.exertedThisTap = undefined;
    card.exhaustedThisTap = undefined;
    card.manaPaidThisTap = undefined;
    // CR 502/603.3 — a becomes-tapped trigger from a prior tap is water under
    // the bridge once the step has passed: next turn's fresh tap undoes
    // normally.
    card.tapTriggerCommitted = undefined;
}

/** Untap step (CR 502.1, 502.4): the active player declares which
 *  permanents they control will untap, those permanents untap
 *  simultaneously, and every permanent gets per-turn flag cleanup.
 *
 *  Two restriction families compose here:
 *  - **Data-driven `StaticUntapRestriction`** (ADR 0002 factory family,
 *    e.g. Winter Orb, Smoke): the dispatcher walks each restriction in
 *    deterministic order (active player's battlefield first, then
 *    opponent's), computes the active player's eligible set, and either
 *    auto-resolves (per ADR 0003 — `maxUntap === 0` hard skip, or
 *    `eligibles.length === 0` vacuous) or enqueues a `untap-pick`
 *    `PendingChoice` with `count: { min: 0, max: r.maxUntap }`. The cap-
 *    style zero-branch (CR 502.1, 701.39 — "no more than" is a cap, not an
 *    obligation) is the tactical opt-out that keeps the prompt on
 *    single-eligible boards. Multiple restrictions in play fire as
 *    independent prompts in FIFO order — each binds its own filter and
 *    cap, so Winter Orb + Smoke lets the active player untap one land AND
 *    one creature (the filters do not overlap).
 *  - **Per-permanent `does-not-untap`** (Basalt Monolith, Mana Vault,
 *    Paralyze's grant) is an orthogonal axis untouched by the dispatcher
 *    refactor: the marked permanent stays tapped regardless of any other
 *    restriction's outcome.
 *
 *  A `maxUntap: 0` restriction (e.g. Choke) is a hard skip: matching
 *  permanents cannot untap this step under ANY other cap, and they receive
 *  full cleanup (`manaCommitted` / `isSummoningSick` / `chosenMana` cleared)
 *  exactly as if the untap had succeeded.
 *
 *  Flag cleanup (`manaCommitted`, `isSummoningSick`, `chosenMana`) runs
 *  for every permanent on the active player's battlefield once all
 *  restrictions are processed — including permanents that did not
 *  untap. */
export function untapStep(state: GameState): void {
    const player = getPlayer(state, state.activePlayerId);

    // CR 614.10 / 614.10a — "Players skip their untap steps" (Stasis): the
    // step does not happen, so nothing scheduled for it does: no phasing
    // (CR 502.1), no marked return to hand (CR 502.3), no one-shot
    // `skipNextUntap` consumed, no optional-untap prompt. Everything below
    // that waits for "the next untap step" waits for the first one that is
    // not skipped. A plain `maxUntap: 0` hold ("doesn't untap") leaves the
    // step running. Only the per-turn flag cleanup still runs.
    const stepSkipped = collectUntapRestrictions(state).some(
        (r) => r.restriction.skipsStep === true
    );

    // CR 502.1 / 702.26a — the phasing turn-based action happens at the very
    // start of the untap step, BEFORE the active player untaps, so a permanent
    // that phases in is there for the untap (and any restrictions) below.
    // CR 702.26m — a skipped step has no phasing event. First entry only: the
    // toggle is not idempotent, and `pendingUntapStep` is set by every prompt
    // that re-enters here (an optional-untap prompt with no restriction before
    // it re-enters with `restrictionCursor` still 0).
    if (!state.pendingUntapStep && !stepSkipped) {
        phasingTurnBasedAction(state, state.activePlayerId);
        // CR 502.2 / 732.2 — second, the day/night check, before anything untaps.
        dayNightUntapCheck(state);
        // CR 502.3 / 502.4 (issue #5509) — "during your next untap step, as
        // you untap your permanents, return it to its owner's hand": part of
        // the untap turn-based action itself (no stack, no priority; the
        // leaves-the-battlefield event is drained with the step's untap
        // events below and waits on the stack for the upkeep window, CR
        // 503.1a). Unconditional — whether or not the permanent would untap —
        // so it runs before any restriction is collected, and first entry
        // only (a restriction-prompt re-entry must not repeat it). The mark is
        // consumed here; the other player's untap step never matches it, and
        // a zone change already cleared it from a new object (CR 400.7).
        // A skipped step (`stepSkipped`, CR 614.10a) never reaches it, so the
        // mark waits for the first untap step that is not skipped.
        returnMarkedPermanentsToHand(state, state.activePlayerId);
    }
    // CR 732.2 — read by that check only; a skipped step reads it never.
    state.previousTurnActiveSpells = undefined;

    // Data-driven dispatcher loop. `state.pendingUntapStep.restrictionCursor`
    // is set when a prior call enqueued an `untap-pick` prompt; resumption
    // (from `submitResolutionChoice` / `selectResolutionChoice`) re-enters here
    // and continues from where we left off.
    const restrictions = collectUntapRestrictions(state);
    const startCursor = state.pendingUntapStep?.restrictionCursor ?? 0;

    const hardSkipFilters = computeHardSkipFilters(state);

    // First entry only: untap permanents that are NOT subject to any
    // data-driven restriction (so non-land permanents under Winter Orb
    // untap immediately, in parallel with the still-pending land
    // prompt), and clear per-turn flags universally. Restricted
    // permanents stay tapped here; their fate is decided by the matching
    // restriction's prompt (or by the cap auto-resolving in the loop
    // below).
    if (startCursor === 0) {
        const restrictionFilters = restrictions.map(
            (r) => r.restriction.filter
        );

        // CR 502.1 — snapshot which of the active player's permanents were
        // untapped as the untap step begins, BEFORE any untapping happens.
        // Read by upkeep triggers phrased "if ~ started the turn untapped"
        // (Rasputin Dreamweaver, LEG).
        const cardList = player.battlefield;
        for (let k = 0; k < cardList.length; k++) {
            const card = cardList[k];
            card.startedTurnUntapped = !card.isTapped;
        }

        const cardList2 = player.battlefield;
        for (let k = 0; k < cardList2.length; k++) {
            const card = cardList2[k];
            if (stepSkipped) {
                // CR 614.10a — the step is skipped as a whole: no untap, and
                // no per-permanent hold below is consumed. Per-turn cleanup
                // runs as it does for a held permanent.
                clearUntapStepFlags(card);
                continue;
            }
            if (card.staticAbilities.includes("does-not-untap")) {
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // ATQ cluster E (Phyrexian Gremlins, CR 611.2): a permanent locked
            // by a still-tapped source doesn't untap during its controller's
            // untap step. `checkSourceTappedEffects` (SBA) has already pruned
            // ids whose source left or untapped, so a non-empty array means at
            // least one source still holds the lock. Per-turn cleanup still
            // runs (mirrors the `does-not-untap` branch).
            if (card.untapLockedBy?.length) {
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // Barl's Cage (DRK, CR 302.6 / 502.1): one-shot "doesn't untap
            // during its controller's next untap step." The flag clears itself
            // here so the FOLLOWING untap step untaps normally. Per-turn
            // commitment cleanup still runs (mirrors the branches above).
            if (card.skipNextUntap) {
                card.skipNextUntap = undefined;
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // ICE depletion-dual cycle (Land Cap, Lava Tubes, River Delta,
            // Timberline Ridge, Veldt — CR 502.1): "This land doesn't untap
            // during your untap step if it has a depletion counter on it." A
            // conditional, self-clearing untap restriction keyed on the
            // `depletion` counter (CR 122.1): tapping for mana adds one, the
            // upkeep removes one, so the land untaps every other turn. Per-turn
            // commitment cleanup still runs (mirrors the branches above).
            if (
                card.staticAbilities.includes(
                    "does-not-untap-with-depletion-counter"
                ) &&
                (card.counters?.["depletion"] ?? 0) > 0
            ) {
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // Freyalise's Winds (ICE, CR 614.6 untap replacement keyed on a
            // counter): "If a permanent with a wind counter on it would untap
            // during its controller's untap step, remove all wind counters from
            // it instead." A self-clearing counter-keyed untap replacement — the
            // permanent stays tapped and sheds its wind counters, so it untaps
            // normally the FOLLOWING untap step (unless re-countered by tapping
            // again). Gated on Freyalise's Winds being in play: the replacement
            // exists only while that enchantment does (CR 614 — a replacement
            // effect with no source does nothing), so if no Winds is present the
            // wind counters are inert and the permanent untaps. Per-turn
            // commitment cleanup still runs (mirrors the depletion branch).
            if (
                (card.counters?.["wind"] ?? 0) > 0 &&
                hasFreyalisesWindsInPlay(state)
            ) {
                const next = { ...card.counters };
                delete next["wind"];
                card.counters = Object.keys(next).length > 0 ? next : undefined;
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // ATQ cluster E (Ashnod's Battle Gear, Tawnos's Weaponry, Phyrexian
            // Gremlins, CR 502.1): "you may choose not to untap this" — defer
            // this permanent to the optional-untap pass after the data-driven
            // restrictions resolve. It stays tapped here; the player picks.
            if (
                card.isTapped &&
                card.staticAbilities.includes("may-choose-not-to-untap")
            ) {
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            const view = effectivePermanentView(state, card);
            if (hardSkipFilters.some((f) => matchesPermanentFilter(view, f))) {
                // Stasis-style hard skip (CR 502.1) — permanent cannot
                // untap this step. Full cleanup runs as if the untap had
                // happened, so the next priority window doesn't misread
                // stale commitment flags.
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            if (
                card.isTapped &&
                restrictionFilters.some((f) => matchesPermanentFilter(view, f))
            ) {
                // Subject to a data-driven cap — defer untap to the
                // restriction's prompt (or to the cap's auto-resolve in
                // the loop below). Per-turn flag cleanup still runs
                // unconditionally on the active BF (CR 502.1, mirrors the
                // `does-not-untap` branch above).
                card.manaCommitted = undefined;
                card.isSummoningSick = undefined;
                card.chosenMana = undefined;
                card.chosenManaGrant = undefined;
                card.tapBonusMana = undefined;
                card.lifePaidThisTap = undefined;
                card.exertedThisTap = undefined;
                card.exhaustedThisTap = undefined;
                card.manaPaidThisTap = undefined;
                // CR 502/603.3 — the source untaps (or is fully cleaned up
                // this untap step), so a becomes-tapped trigger from a prior
                // tap is water under the bridge: clear the irreversibility
                // flag so next turn's fresh tap can be undone normally.
                card.tapTriggerCommitted = undefined;
                continue;
            }
            // CR 701.26b — emit "becomes untapped" on the transition so
            // untap-watching triggers fire (Tawnos's Coffin, ADR 0028). The
            // events are collected into triggers at step completion below.
            untapPermanent(state, card);
            card.manaCommitted = undefined;
            card.isSummoningSick = undefined;
            card.chosenMana = undefined;
            card.chosenManaGrant = undefined;
            card.tapBonusMana = undefined;
            card.lifePaidThisTap = undefined;
            card.exertedThisTap = undefined;
            card.exhaustedThisTap = undefined;
            card.manaPaidThisTap = undefined;
            // CR 502/603.3 — the source untapped, so a becomes-tapped trigger
            // from a prior tap is water under the bridge: clear the
            // irreversibility flag so next turn's fresh tap undoes normally.
            card.tapTriggerCommitted = undefined;
        }
    }

    for (let i = startCursor; i < restrictions.length; i++) {
        const r = restrictions[i].restriction;
        const eligibles = player.battlefield.filter(
            (c) =>
                c.isTapped &&
                !c.staticAbilities.includes("does-not-untap") &&
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    r.filter
                ) &&
                !hardSkipFilters.some((f) =>
                    matchesPermanentFilter(effectivePermanentView(state, c), f)
                )
        );

        // ADR 0003 auto-resolve cases:
        // - `maxUntap === 0`: hard skip (Stasis-style) — no eligibles can
        //   untap and there is no tactical zero-branch to offer.
        // - `eligibles.length === 0`: nothing to pick, restriction is
        //   vacuous on this board.
        // Otherwise (cap binds with ≥1 eligible): keep the prompt so the
        // active player may declare "untap zero" (CR 502.1 / 701.39 — the
        // cap is permissive, not mandatory).
        if (r.maxUntap === 0 || eligibles.length === 0) {
            continue;
        }

        state.pendingChoices = state.pendingChoices ?? [];
        state.pendingChoices.push({
            stackItemId: "",
            step: 0,
            choiceId: `untap-${i}-${r.id}`,
            playerId: state.activePlayerId,
            zoneOwnerId: state.activePlayerId,
            kind: "untap-pick",
            zone: "battlefield",
            filter: {
                ...r.filter,
                excludeInstanceIds:
                    hardSkipFilters.length > 0
                        ? player.battlefield
                              .filter((c) =>
                                  hardSkipFilters.some((f) =>
                                      matchesPermanentFilter(
                                          effectivePermanentView(state, c),
                                          f
                                      )
                                  )
                              )
                              .map((c) => c.id)
                        : undefined,
            },
            count: { min: 0, max: r.maxUntap },
            // CR 502.3 (issue #9806) — the eligible set, computed once here,
            // is the allow-list every reader intersects: the Bot's candidate
            // pool (`readChoiceZone`), the UI highlight and the submit
            // validator. A filter alone admits an UNTAPPED land matching the
            // cap's `types`, which the Bot then picked and the commit refused
            // ("Card is not tapped") until the fault ladder ran out.
            candidateIds: eligibles.map((c) => c.id),

            prompt: r.oracleText,
        });
        state.pendingUntapStep = {
            restrictionCursor: i + 1,
            optionalCursor: state.pendingUntapStep?.optionalCursor,
        };
        state.priorityPlayerId = state.activePlayerId;
        return;
    }

    // Optional-untap pass (CR 502.1; ATQ cluster E "you may choose not to
    // untap this"). Runs once all data-driven restrictions are resolved. Each
    // `may-choose-not-to-untap` permanent that is still tapped gets its own
    // `untap-pick` prompt (count 0..1) in battlefield order; the cursor on
    // `pendingUntapStep.optionalCursor` resumes the walk after each commit.
    // This is a genuine tactical choice (keep a buff / tap-lock alive vs free
    // the source), so the prompt is never auto-resolved (ADR 0003).
    const optionals = player.battlefield.filter(
        (c) =>
            c.isTapped &&
            c.staticAbilities.includes("may-choose-not-to-untap") &&
            !c.staticAbilities.includes("does-not-untap") &&
            !c.untapLockedBy?.length
    );
    const optionalStart = state.pendingUntapStep?.optionalCursor ?? 0;
    for (let j = optionalStart; !stepSkipped && j < optionals.length; j++) {
        const card = optionals[j];
        state.pendingChoices = state.pendingChoices ?? [];
        state.pendingChoices.push({
            stackItemId: "",
            step: 0,
            choiceId: `untap-optional-${card.id}`,
            playerId: state.activePlayerId,
            zoneOwnerId: state.activePlayerId,
            kind: "untap-pick",
            zone: "battlefield",
            filter: { instanceIds: [card.id] },
            count: { min: 0, max: 1 },
            prompt: "You may choose not to untap this during your untap step.",
        });
        state.pendingUntapStep = {
            restrictionCursor: restrictions.length,
            optionalCursor: j + 1,
        };
        state.priorityPlayerId = state.activePlayerId;
        return;
    }

    state.pendingUntapStep = undefined;

    // CR 603.3 / ADR 0028 — UNTAP is an auto-phase and grants no priority, so
    // its PERMANENT_UNTAPPED events are never drained by a resolveTopOfStack
    // pass (unlike untap effects during a spell's resolution). Collect the
    // "becomes untapped" triggers (Tawnos's Coffin's return) now and push them;
    // they sit on the stack until the upkeep priority window. So do the
    // departure events of the untap-step return above (CR 502.4 / 503.1a,
    // issue #5509: PERMANENT_LEFT, and CARDS_EXILED when a replacement
    // redirects it), and the day/night check's transforms. Any other event is left in the queue.
    const pending = state.pendingEvents ?? [];
    const isUntapStepEvent = (e: (typeof pending)[number]): boolean =>
        e.type === "PERMANENT_UNTAPPED" ||
        e.type === "PERMANENT_LEFT" ||
        e.type === "CARDS_EXILED" ||
        // CR 502.2 / 701.27f — a permanent turned by the day/night check.
        e.type === "PERMANENT_TRANSFORMED";
    const untapEvents = pending.filter(isUntapStepEvent);
    if (untapEvents.length > 0) {
        const rest = pending.filter((e) => !isUntapStepEvent(e));
        state.pendingEvents = rest.length > 0 ? rest : undefined;
        recordFeedbackEvents(state, untapEvents);
        // CR 603.3b (ADR 0058) — order same-controller simultaneous triggers.
        // UNTAP grants no priority: on LANDED the triggers just sit until the
        // upkeep window (helper leaves priority untouched); on the rare SUSPENDED
        // path the helper parks priority on the chooser.
        placeTriggersOnStack(state, collectTriggers(state, untapEvents));
    }
}

/** Draw step: active player draws a card. Skipped on turn 1 (CR 103.8).
 *
 *  CR 614.1a / 616.1 — an armed draw look (`drawLookReplacements`) is one
 *  of the draw seam's replacements (`resolveDrawReplacements`), chosen
 *  among the others by the drawing player; `applyDrawLook` applies it.
 *
 *  CR 504.1 / 500.8 (issue #1097 — Elfhame Sanctuary): a player whose
 *  `state.skipDrawStepThisTurn` flag is armed never reaches this function at
 *  all — `advancePhase` intercepts the DRAW step for that player BEFORE
 *  calling `performPhaseEntry` (which is `drawStep`'s only caller), so the
 *  whole step is skipped (no draw, no beginning-of-step triggers), not just
 *  the draw itself. See `drawStepSkippedForActivePlayer` there. Distinct
 *  from `hasDrawSkipReplacement` (Fasting's `drawStepReplacement`): that is a
 *  static per-card flag re-checked every turn that hands off to its OWN
 *  DRAW-phase trigger for an interactive may-skip decision made at THIS
 *  function, not upstream of it. */
function drawStep(state: GameState): void {
    if (state.turn === 1) return;
    if (hasDrawSkipReplacement(state, state.activePlayerId)) return;

    const player = getPlayer(state, state.activePlayerId);
    // CR 504.1 — the turn-based draw for the draw step, routed through the
    // unified draw seam (CR 614, ADR 0061 — Zur's Weirding / Enduring Renewal).
    // Emits CARD_DRAWN so "when you draw a card" triggers (Fasting) fire; the
    // DRAW phase entry drains pending events right after `drawStep` returns.
    // Suspends on a `draw-replacement` choice for an interactive replacement.
    performDrawStepDraw(state, player.id);
}

/** Resolves the turn-based draw-step draw through the unified draw seam
 *  (CR 614, ADR 0061). A deterministic or absent replacement commits inline
 *  (`isTurnBasedDrawStepDraw: true`); the interactive branch (Zur's Weirding)
 *  raises a `draw-replacement` choice for the other player.
 *
 *  CR 616.1 (ADR 0190) — the draw is its own unit of work for the
 *  replacement-order seam. When two draw replacements are up, the draw is
 *  planned on a clone first; an open choice suspends the step before the draw
 *  happens, as a `replacement-order` choice for the drawing player, and its
 *  answer re-runs the draw (`resumeDrawStepDraw`). The pay choice of a picked
 *  Zur's Weirding is raised by that re-run, after the order is settled.
 *  Returns false when the draw suspended on an order choice. */
function performDrawStepDraw(state: GameState, playerId: string): boolean {
    if (drawReplacementChoicePossible(state)) {
        const requests = probeReplacementOrderChoices(state, (probe) => {
            const plan = planDrawStep(probe, playerId, 1, true, [], true);
            // CR 121.2 / 616.1f — a resized draw's individual draws are
            // events of their own: the probe draws them to find a pick one
            // of them owes. Only once the resizing round is settled: its
            // answer decides which draws there are.
            if (
                plan.kind === "normal" &&
                plan.applied !== undefined &&
                (replacementChoiceSession(probe)?.requests.length ?? 0) === 0
            )
                commitDrawPlan(probe, playerId, plan, {
                    isTurnBasedDrawStepDraw: true,
                });
        });
        if (requests.length > 0) {
            enqueueReplacementOrderChoices(state, requests, "draw-step");
            return false;
        }
    }
    withReplacementChoiceSession(state, false, () => {
        const drawnBefore = drawnThisTurnCount(state, playerId);
        const plan = planDrawStep(state, playerId, 1, true, [], true);
        if (plan.kind === "may-pay-bin") {
            enqueueDrawReplacementPay(state, playerId, plan);
            return;
        }
        if (plan.kind === "look-keep") {
            applyDrawLook(state, playerId, plan);
            return;
        }
        // Deterministic / no replacement — commit and emit CARD_DRAWN inline.
        // CR 504.1 — this IS the draw step's turn-based draw. CR 121.2 — an
        // individual draw of a resized one that raises a pay choice, or that
        // an armed look replaces, suspends the step there.
        commitDrawPlan(state, playerId, plan, {
            isTurnBasedDrawStepDraw: true,
            ...individualDrawParking(state, playerId),
        });
        // CR 702.94a — the miracle reveal window, as the card is drawn.
        offerStacklessMiracleReveal(state, playerId, drawnBefore);
    });
    return true;
}

/** CR 121.2 — how the draw step parks a choice one individual draw of a
 *  resized draw raised: a pay choice (Zur's Weirding) or an armed look's
 *  keep prompt; the answer draws the rest. */
function individualDrawParking(
    state: GameState,
    playerId: string
): {
    onIndividualPay: IndividualDrawPay;
    onIndividualLook: IndividualDrawLook;
} {
    return {
        onIndividualPay: (sub, at) =>
            enqueueDrawReplacementPay(state, playerId, sub, at),
        onIndividualLook: (sub, at) => applyDrawLook(state, playerId, sub, at),
    };
}

/** CR 614.1a / 614.5 — the armed draw look replaced the draw step's draw, or
 *  one individual draw of it (`individualDraw`, CR 121.2): "instead look at
 *  the top X cards of your library, put all but one of them on the bottom of
 *  your library in a random order, then draw a card". The one-shot entry is
 *  spent as it applies (`spendDrawLook`). Suspends on a `draw-look-keep`
 *  `PendingChoice`; `finalizeDrawLookKeep` reorders the library and draws. */
function applyDrawLook(
    state: GameState,
    playerId: string,
    plan: Extract<DrawStepPlan, { kind: "look-keep" }>,
    individualDraw?: IndividualDrawPosition
): void {
    const topIds = spendDrawLook(state, playerId, plan);
    if (topIds.length === 0) {
        // No cards to look at — the "then draw a card" is the whole effect
        // (it flags hasDrawnFromEmpty on an empty library). CR 504.1 — still
        // the draw step's turn-based draw when it replaced that draw: the
        // look did not add a second draw.
        const drawnBefore = drawnThisTurnCount(state, playerId);
        commitDrawLookKeep(
            state,
            playerId,
            [],
            undefined,
            individualDraw === undefined || individualDraw.index === 0
        );
        // CR 702.94a — the miracle reveal window, as the card is drawn.
        offerStacklessMiracleReveal(state, playerId, drawnBefore);
        if (individualDraw !== undefined)
            drawRestOfResizedDraw(state, playerId, individualDraw);
        return;
    }
    const x = topIds.length;
    state.pendingChoices = state.pendingChoices ?? [];
    state.pendingChoices.push({
        stackItemId: "",
        step: 0,
        choiceId: `draw-look-${playerId}`,
        playerId,
        zoneOwnerId: playerId,
        kind: "draw-look-keep",
        zone: "library",
        candidateIds: topIds,
        ...(individualDraw !== undefined ? { individualDraw } : {}),
        count: 1,
        prompt: `Look at the top ${x} card${x === 1 ? "" : "s"} of your library. Keep one to draw; put the rest on the bottom in a random order.`,
    });
    state.priorityPlayerId = playerId;
}

/** CR 121.2 — the draws of a resized draw-step draw after the answered one
 *  at `at`: each runs now, and the next choice one of them raises suspends
 *  the step again. */
function drawRestOfResizedDraw(
    state: GameState,
    playerId: string,
    at: IndividualDrawPosition
): void {
    commitIndividualDraws(
        state,
        playerId,
        { kind: "normal", count: at.count, applied: at.applied },
        {
            isTurnBasedDrawStepDraw: true,
            from: at.index + 1,
            ...individualDrawParking(state, playerId),
        }
    );
}

/** Resumes the draw step's turn-based draw once every `replacement-order`
 *  choice it suspended on is answered (`performDrawStepDraw`): the draw runs
 *  again reading the answers back — or suspends again on a CR 616.1f round
 *  they opened — and the draw-step priority window resumes, as after the
 *  pay choice (`finalizeDrawReplacementPay`). */
export function resumeDrawStepDraw(state: GameState): void {
    if (!performDrawStepDraw(state, state.activePlayerId)) return;
    processPendingActionTriggers(state);
    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    drainAutoPasses(state);
}

/** Raises the interactive draw-replacement pay-choice (CR 614, ADR 0061 —
 *  Zur's Weirding, "any other player may pay N life") at the turn-based draw
 *  step. The would-be-drawn card is already revealed by `planDrawStep` ("they
 *  reveal it"), and the affordability gate (CR 119.4) already ran there — a
 *  `may-pay-bin` plan is only produced when the other player can pay — so this
 *  just enqueues the phase-level choice for the chooser. */
function enqueueDrawReplacementPay(
    state: GameState,
    drawingPlayerId: string,
    plan: Extract<DrawStepPlan, { kind: "may-pay-bin" }>,
    individualDraw?: IndividualDrawPosition
): void {
    state.pendingChoices = state.pendingChoices ?? [];
    state.pendingChoices.push({
        stackItemId: "",
        step: 0,
        choiceId: `draw-replacement-${drawingPlayerId}`,
        playerId: plan.chooserId,
        zoneOwnerId: drawingPlayerId,
        kind: "draw-replacement",
        cardInstanceId: plan.revealedCardId,
        cost: { life: plan.life },
        ...(individualDraw !== undefined ? { individualDraw } : {}),
        count: 1,
        prompt: `You may pay ${plan.life} life to put the revealed card into its owner's graveyard. Otherwise they draw it.`,
    });
    state.priorityPlayerId = plan.chooserId;
}

/** Commits a `draw-replacement` `PendingChoice` (CR 614, ADR 0061 — Zur's
 *  Weirding) raised at the draw step. `paid` true: the choosing player pays the
 *  life cost (CR 119.4) and the revealed card goes to its owner's graveyard.
 *  `paid` false: the drawing player draws it. Resumes the draw-step priority
 *  window afterward. */
export function finalizeDrawReplacementPay(
    state: GameState,
    paid: boolean
): void {
    // CR 119.4 / 616.1 (ADR 0190) — a paid answer pays life, so the answer,
    // its payment and the draw it settles are one unit: a life payment (or the
    // binned card's trip to the graveyard) whose replacements owe a choice
    // suspends the answer before anything happens.
    const head = state.pendingChoices?.[0];
    if (!paid || head?.kind !== "draw-replacement") {
        commitDrawReplacementPay(state, paid);
        return;
    }
    runChoiceAnswerCostUnit(
        state,
        head.playerId,
        { kind: "draw-replacement-pay", accept: true },
        (s) => commitDrawReplacementPay(s, true)
    );
}

/** The draw-replacement pay answer itself: {@link finalizeDrawReplacementPay}
 *  runs a paid one as a cost-payment unit. */
function commitDrawReplacementPay(state: GameState, paid: boolean): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (!head || head.kind !== "draw-replacement") return;
    const chooserId = head.playerId;
    const drawingPlayerId = head.zoneOwnerId ?? head.playerId;
    if (paid && head.cost) {
        // CR 119.4 — paying life routes through the shared choke (lifeloss
        // replacement chain + LIFE_LOST emit).
        payMayPayCost(state, chooserId, head.cost);
    }
    // The seam's `may-pay-bin` commit reads only `paid` (bins the current top
    // or draws it); the life/revealed-card fields are inert at commit time.
    const drawnBefore = drawnThisTurnCount(state, drawingPlayerId);
    const at = head.individualDraw;
    commitDrawPlan(
        state,
        drawingPlayerId,
        {
            kind: "may-pay-bin",
            chooserId,
            life: 0,
            revealedCardId: head.cardInstanceId ?? "",
        },
        // CR 504.1 — the resumed half of `performDrawStepDraw`'s turn-based
        // draw: this queue entry is only ever enqueued from the draw step
        // (`enqueueDrawReplacementPay`). Of a resized draw's individual
        // draws, only the first is the turn-based one.
        { isTurnBasedDrawStepDraw: at === undefined || at.index === 0, paid }
    );

    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;
    // CR 121.2 — the answered draw was one individual draw of a resized
    // draw: the draws after it run now.
    if (at !== undefined) drawRestOfResizedDraw(state, drawingPlayerId, at);
    // CR 702.94a — the declined pay let the card be drawn: its miracle window.
    offerStacklessMiracleReveal(state, drawingPlayerId, drawnBefore);
    processPendingActionTriggers(state);

    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    drainAutoPasses(state);
}

/** Commits a phase-level `draw-look-keep` `PendingChoice` (CR 614 —
 *  Aladdin's Lamp): the kept card stays on top, the other looked-at cards go
 *  to the bottom of the library in a random order (seeded PRNG, so replays
 *  are deterministic), then the drawing player draws the kept card
 *  (`commitDrawLookKeep`) — and, when the look replaced one individual draw
 *  of a resized draw (CR 121.2), the draws after it. Resumes the normal
 *  draw-step priority window afterwards (the draw step itself is not yet
 *  over — CR 504.2). */
export function finalizeDrawLookKeep(
    state: GameState,
    selectedIds: string[]
): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (!head || head.kind !== "draw-look-keep") return;
    const playerId = head.zoneOwnerId ?? head.playerId;
    const at = head.individualDraw;

    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;

    // CR — "then draw a card" (the kept card is now on top). CR 504.1 — the
    // draw-look replacement replaced the draw step's turn-based draw (or
    // the first individual draw of it), so this resumed draw IS that draw.
    const drawnBefore = drawnThisTurnCount(state, playerId);
    commitDrawLookKeep(
        state,
        playerId,
        head.candidateIds ?? [],
        selectedIds[0],
        at === undefined || at.index === 0
    );
    if (at !== undefined) drawRestOfResizedDraw(state, playerId, at);
    // CR 702.94a — the miracle reveal window, as the kept card is drawn.
    offerStacklessMiracleReveal(state, playerId, drawnBefore);
    processPendingActionTriggers(state);

    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    drainAutoPasses(state);
}

function hasDrawSkipReplacement(state: GameState, playerId: string): boolean {
    const player = getPlayer(state, playerId);
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        // CR 613.1f — a source that lost its abilities replaces nothing.
        if (liveStaticDefinition(card)?.drawStepReplacement) return true;
    }
    return false;
}

/** attackerId → blocker ids, band-expanded (CR 702.22h): a blocker assigned to
 *  any band member blocks every member. Reduces to a plain inversion of
 *  blockerAssignments when no bands are declared. */
function getBlockersPerAttacker(state: GameState): Record<string, string[]> {
    return getEffectiveBlockGraph(state).blockersByAttacker;
}

/** `pass` (issue #4462) — the combat pass these reads belong to: every
 *  function below that asks the P/T of several creatures of one board opens
 *  one and hands it here, so the layer-7 source set is walked once for the
 *  function instead of once per creature. */
function getCardPower(
    state: GameState,
    card: CardInstanceState,
    pass: Layer7Pass
): number {
    return Math.max(0, getEffectivePT(state, card, { pass }).power);
}

function getCardToughness(
    state: GameState,
    card: CardInstanceState,
    pass: Layer7Pass
): number {
    return getEffectivePT(state, card, { pass }).toughness;
}

/** A combat-damage source needs a manual assignment choice when it deals
 *  damage this step and has 2+ targets to split among (CR 510.1c/d). For an
 *  attacker that means 2+ blockers; for a blocker (only possible under banding)
 *  that means it blocks 2+ band members. Returns the set of such source ids. */
export function getManualAssignmentSourceIds(
    state: GameState,
    kind: DamageKind,
    graph: BlockGraph
): string[] {
    const ids: string[] = [];
    const pass = beginLayer7Pass(state);
    const dealsAndHasPower = (c: CardInstanceState | undefined): boolean =>
        !!c && dealsDamageIn(c, kind) && getCardPower(state, c, pass) > 0;
    const entries2 = Object.entries(graph.blockersByAttacker);
    for (let i = 0; i < entries2.length; i++) {
        const [attackerId, blockerIds] = entries2[i];
        if (blockerIds.length < 2) continue;
        if (dealsAndHasPower(findPermanent(state, attackerId)))
            ids.push(attackerId);
    }
    const entries3 = Object.entries(graph.attackersByBlocker);
    for (let i = 0; i < entries3.length; i++) {
        const [blockerId, attackerIds] = entries3[i];
        if (attackerIds.length < 2) continue;
        if (dealsAndHasPower(findPermanent(state, blockerId)))
            ids.push(blockerId);
    }
    return ids;
}

/** Build auto damage assignments for attackers with 0 or 1 blocker. */
export function buildAutoDamageAssignments(
    state: GameState,
    kind: DamageKind
): Record<string, Record<string, number>> {
    const blockersPerAttacker = getBlockersPerAttacker(state);
    const activePlayer = getPlayer(state, state.activePlayerId);
    const defenderId = getOpponentId(state, state.activePlayerId);
    const result: Record<string, Record<string, number>> = {};
    const pass = beginLayer7Pass(state);

    const attackerIdList = state.combat!.attackerIds;
    for (let i = 0; i < attackerIdList.length; i++) {
        const attackerId = attackerIdList[i];
        const attacker = activePlayer.battlefield.find(
            (c) => c.id === attackerId
        );
        if (!attacker) continue;
        if (!dealsDamageIn(attacker, kind)) continue;
        const blockers = blockersPerAttacker[attackerId] ?? [];
        const hasTrample = attacker.staticAbilities.includes("trample");
        // CR 508.1a / 702.19e (issue #1220) — trample excess over blockers goes
        // to the thing the attacker is attacking. If that is a planeswalker (and
        // it is still on the battlefield), the excess removes its loyalty; else
        // it hits the defending player.
        const excessSink = attackTargetExcessSink(
            state,
            attackerId,
            defenderId
        );

        if (blockers.length === 1) {
            const blocker = findPermanent(state, blockers[0]);
            // CR 510.1c — a blocker gone from the battlefield is assigned
            // nothing.
            if (!blocker) continue;
            if (hasTrample) {
                // Trample: assign lethal damage to blocker, excess to defender.
                // Lethal is the CR 702.19b budget (marked damage and same-step
                // damage from other creatures subtracted), not raw toughness.
                const lethal = lethalForBlocker(
                    state,
                    attacker,
                    blocker,
                    result,
                    pass
                );
                const toBlocker = Math.min(
                    getCardPower(state, attacker, pass),
                    lethal
                );
                const toDefender =
                    getCardPower(state, attacker, pass) - toBlocker;
                const assignment: Record<string, number> = {
                    [blockers[0]]: toBlocker,
                };
                if (toDefender > 0) {
                    assignment[excessSink] = toDefender;
                }
                result[attackerId] = assignment;
            } else {
                result[attackerId] = {
                    [blockers[0]]: getCardPower(state, attacker, pass),
                };
            }
        }
        // 0 blockers = unblocked, handled separately in applyAllCombatDamage
    }
    return result;
}

/** Build default damage assignments for multi-blocker attackers.
 *  With trample, assigns lethal to each blocker in declaration order, excess
 *  to defender. CR 510.1c/d let the attacker freely re-divide damage in the
 *  damage-assignment modal — this just seeds a sensible default. */
export function buildDefaultDamageAssignments(
    state: GameState,
    kind: DamageKind
): Record<string, Record<string, number>> {
    const graph = getEffectiveBlockGraph(state);
    const activePlayer = getPlayer(state, state.activePlayerId);
    const result: Record<string, Record<string, number>> = {};
    const pass = beginLayer7Pass(state);

    const attackerIdList = state.combat!.attackerIds;
    for (let j = 0; j < attackerIdList.length; j++) {
        const attackerId = attackerIdList[j];
        const attacker = activePlayer.battlefield.find(
            (c) => c.id === attackerId
        );
        if (!attacker) continue;
        if (!dealsDamageIn(attacker, kind)) continue;
        if ((graph.blockersByAttacker[attackerId] ?? []).length === 0) continue;
        // Only the targets the confirm will count (CR 510.1c): a departed
        // blocker keeps its block-graph slot but is never seeded.
        const { targetIds, excessSinkId } = assignableDamageTargetsForSource(
            state,
            attackerId,
            graph
        );
        // Lethal damage to each blocker in order while power lasts — the
        // CR 702.19b budget (see `lethalForBlocker`), not raw toughness. The
        // rest goes to the trample excess sink, or without trample to the last
        // blocker assigned: CR 510.1c lets the attacker divide its damage any
        // way it likes, so this is only the modal's pre-fill.
        const assignment: Record<string, number> = {};
        let remaining = getCardPower(state, attacker, pass);
        let lastAssigned: string | undefined = targetIds[0];
        for (let m = 0; m < targetIds.length; m++) {
            const blocker = findPermanent(state, targetIds[m]);
            if (!blocker) continue;
            const toThis = Math.min(
                remaining,
                lethalForBlocker(state, attacker, blocker, result, pass)
            );
            assignment[blocker.id] = toThis;
            remaining -= toThis;
            if (toThis > 0) lastAssigned = blocker.id;
        }
        const restTo = excessSinkId ?? lastAssigned;
        if (remaining > 0 && restTo !== undefined) {
            assignment[restTo] = (assignment[restTo] ?? 0) + remaining;
        }
        result[attackerId] = assignment;
    }

    // Blocker sources with 2+ targets exist only under banding (CR 702.22h): a
    // blocker blocking a band. Seed all of its power onto the first LIVE band
    // member — the assigning player (the attacker, CR 702.22k) redivides in
    // the modal.
    const entries2 = Object.entries(graph.attackersByBlocker);
    for (let j = 0; j < entries2.length; j++) {
        const [blockerId, attackerIds] = entries2[j];
        if (attackerIds.length < 2) continue;
        const blocker = findPermanent(state, blockerId);
        if (!blocker || !dealsDamageIn(blocker, kind)) continue;
        const power = getCardPower(state, blocker, pass);
        const { targetIds } = assignableDamageTargetsForSource(
            state,
            blockerId,
            graph
        );
        const assignment: Record<string, number> = {};
        for (let m = 0; m < targetIds.length; m++) {
            assignment[targetIds[m]] = m === 0 ? power : 0;
        }
        result[blockerId] = assignment;
    }
    return result;
}

/** CR 510.2 / 616.1 (ADR 0190) — deals one combat damage step through the
 *  replacement-order decision seam. When an event of the step (its damage, a
 *  lifelink gain, a creature it destroys) may owe its affected player a
 *  replacement-order choice, the whole step is probed
 *  on a clone first; an open choice suspends the step BEFORE any of its
 *  damage is dealt — the assignments are kept on `state.combat` and the step
 *  is left unconfirmed — so the simultaneity CR 510.2 requires survives the
 *  prompt. Returns false when the step suspended; the answer resumes it
 *  through `resumeCombatDamageStep`, its only continuation. */
export function dealCombatDamageStep(
    state: GameState,
    damageAssignments: Record<string, Record<string, number>>,
    kind: DamageKind
): boolean {
    if (
        damageReplacementChoicePossible(state) ||
        subjectReplacementChoicePossible(state)
    ) {
        const requests = probeReplacementOrderChoices(state, (probe) =>
            applyAllCombatDamage(probe, damageAssignments, kind)
        );
        if (requests.length > 0) {
            if (state.combat) {
                state.combat.damageAssignments = damageAssignments;
                state.combat.damageConfirmed = false;
            }
            enqueueReplacementOrderChoices(state, requests, "combat-damage");
            return false;
        }
    }
    withReplacementChoiceSession(state, false, () =>
        applyAllCombatDamage(state, damageAssignments, kind)
    );
    return true;
}

/** Resumes a combat damage step suspended on a replacement-order choice
 *  (`dealCombatDamageStep`), once every choice of the step is answered: the
 *  step is dealt in full from its kept assignments — or suspends again on a
 *  CR 616.1f round its answers opened — and the step's priority window
 *  opens (CR 510.3). */
export function resumeCombatDamageStep(state: GameState): void {
    const combat = state.combat;
    if (!combat) return;
    const kind: DamageKind =
        state.phase === "FIRST_STRIKE_DAMAGE" ? "first-strike" : "regular";
    if (!dealCombatDamageStep(state, combat.damageAssignments ?? {}, kind))
        return;
    if (state.combat) state.combat.damageConfirmed = true;
    checkStateBasedActions(state);
    if (state.gameOver) return;
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    drainAutoPasses(state);
}

/**
 * Apply combat damage for a single damage step and move dead creatures to
 * the graveyard. When `kind` is "first-strike" only creatures with first
 * strike or double strike deal damage (CR 510.2). When "regular", creatures
 * without first strike deal damage; creatures with double strike deal again
 * (CR 510.4).
 *
 * @param damageAssignments attackerId → { blockerId|defenderId: damage } — used
 *   only for multi-blocker attackers currently dealing damage in this step.
 */
export function applyAllCombatDamage(
    state: GameState,
    damageAssignments: Record<string, Record<string, number>>,
    kind: DamageKind = "regular"
): void {
    if (!state.combat) return;
    // CR 615 — a resolved Fog prevents ALL combat damage this turn, so the
    // whole step is skipped. CR 615.12 carves one hole in that: a source whose
    // combat damage "can't be prevented" (Questing Beast) still deals it
    // THROUGH the Fog, and only that source does — the opponent's creatures
    // stay fogged. The blanket short-circuit therefore survives only while no
    // permanent on the board carries the immunity at all, which keeps the fast
    // path byte-identical for every already-shipped card; when one does, the
    // per-source `unpreventable` check inside `applyOneCombatDamage` below is
    // the authority instead.
    //
    // The TARGET-bound lock (Whippoorwill, issue #2231) punches through the
    // same hole and so must widen the same guard: its flag makes damage TO one
    // creature unpreventable, and a step-level short-circuit would skip the
    // per-event check that reads it. Board-wide rather than per-creature
    // because the decision here is whether the step runs at all.
    //
    // The GAME-scoped lock (Stomp, issue #3303) punches through it too, and is
    // the bluntest of the three: while it is up NO damage can be prevented, so
    // the Fog stops nothing at all and the step must run in full.
    if (
        state.preventAllCombatDamageThisTurn &&
        !anyCombatDamageUnpreventableStatic(state) &&
        !anyDamageLockOnBoard(state) &&
        !isDamageUnpreventableThisTurn(state)
    ) {
        return;
    }

    const activePlayer = getPlayer(state, state.activePlayerId);
    const defenderId = getOpponentId(state, state.activePlayerId);
    const defender = getPlayer(state, defenderId);
    // Band-expanded block graph (CR 702.22h): a blocker assigned to one band
    // member blocks the whole band, and every member is blocked.
    const { blockersByAttacker, attackersByBlocker } =
        getEffectiveBlockGraph(state);
    // One layer-7 pass for the whole damage step (issue #4462). CR 510.2 —
    // all combat damage of a step is dealt simultaneously, so the deaths are
    // applied after the last P/T read below and the set of P/T SOURCES is the
    // same for every one of them. Counters, damage and prevention shields a
    // damage event writes are per-creature facts the pass never holds, and a
    // replacement effect that did move a permanent mid-step is what the pass
    // re-walks for (`layer7SourcesFor`).
    const pass = beginLayer7Pass(state);
    // CR 510.2 — every event dealt below is one simultaneous damage instance
    // (Mirrorwood Treefolk's ruling: two attackers hitting it at once are both
    // redirected by one "next time" shield).
    const damageBatch = beginSimultaneousDamageBatch();
    // CR 615.5 — riders of the shields this step's damage used up. They take
    // place immediately after the original event, which is the WHOLE
    // simultaneous combat damage event (CR 510.2), so they wait for it.
    const preventionRiders: PendingPreventionRider[] = [];

    // Track damage received: cardId → total damage
    const damageReceived: Record<string, number> = {};
    // CR 702.90a/b + CR 510.4 — infect/wither combat damage is diverted to
    // -1/-1 counters instead of marked damage, but that diversion must NOT
    // mutate P/T mid-step: two blocked creatures deal damage simultaneously,
    // each based on power AT THE START of the damage step (CR 510.4). If an
    // infect attacker's counters landed on its blocker before the blocker's
    // own damage was computed (attacker loop runs to completion before the
    // blocker loop), the blocker would compute its outgoing damage off an
    // already-shrunk power — wrong. So pending -1/-1 counters are accumulated
    // here (cardId → who puts them on → total) during both loops and applied in ONE
    // post-loop flush, alongside `damageReceived`, only after every attacker
    // and blocker has read `getCardPower` for this step.
    const pendingInfectWitherCounters: Record<
        string,
        Record<string, number>
    > = {};
    const events: GameEvent[] = [];

    // Helper: apply one combat damage event from `source` through the full
    // CR 614 → CR 615 → CR 702.16 → application pipeline. `target` and
    // `amount` may be rewritten by replacement effects (Simulacrum, Veteran
    // Bodyguard, Personal Incarnation redirect damage to themselves; Jade
    // Monolith activates redirect to controller). Permanent damage is
    // accumulated into `damageReceived` for the post-loop lethal scan.
    function applyOneCombatDamage(
        source: CardInstanceState,
        rawTarget: { type: "player" | "permanent"; id: string },
        rawAmount: number,
        /** CR 614.5 (issue #3810) — see `runDamageReplacement`. */
        replacementsSpent: boolean = false
    ): void {
        if (rawAmount <= 0) return;
        // CR 615.12 — source-side unpreventable combat damage (Questing Beast:
        // "combat damage that would be dealt by creatures you control can't be
        // prevented"). Computed ONCE here and threaded into every prevention
        // gate below, because prevention in this engine is not one chokepoint
        // but nine, and a gate that forgot to ask is silent — the card passes
        // its own test and is stopped by whichever shield was missed. The
        // boolean is the SAME `unpreventable` vocabulary Urza's Rage's kicked
        // mode already uses on the spell/ability damage path
        // (`SpellContext.dealDamage`), so there is one concept, not two.
        //
        // What it does NOT bypass, deliberately: CR 614 REDIRECTION effects (a
        // distinct rule — a redirect still redirects unpreventable damage,
        // which is why `unredirectable` below is a separate boolean), and the
        // CR 510.1c "assigns no combat damage" entries inside
        // `runDamageReplacement` (no damage event is produced at all, so there
        // is nothing to protect).
        //
        // It DOES bypass CR 702.16e protection (issue #2231): that rule words
        // itself as "is prevented", so it is a prevention effect and CR 615.12
        // overrides it like any other. This changed Questing Beast's behaviour
        // — its combat damage now goes through protection from green — and that
        // is the CR-correct outcome, not a side effect.
        //
        // CR 615.12 / 614.9 — the TARGET-bound turn-scoped lock (Whippoorwill:
        // "damage that would be dealt to that creature this turn can't be
        // prevented or dealt instead to another permanent or player"). Read off
        // the RAW target, before CR 614 can move the event, and ORed into the
        // source-side flag: the two are independent grants of the same
        // override. Whippoorwill's lock is the ONLY thing that makes combat
        // damage unredirectable today, hence `unredirectable` reads only it.
        // CR 615.12 (issue #3303) — the GAME-scoped lock (Stomp) is the third
        // independent grant of the same override, and like the source-side one
        // it says nothing about redirection.
        const targetLocked = isDamageLockedTarget(state, rawTarget);
        const unpreventable =
            isCombatDamageUnpreventable(state, source) ||
            targetLocked ||
            isDamageUnpreventableThisTurn(state);
        const unredirectable = targetLocked;
        // CR 615 — a resolved Fog. Checked per damage event rather than once
        // for the whole step (see `applyAllCombatDamage` above): with an
        // immunity on the board, the Fog still stops every OTHER creature.
        if (state.preventAllCombatDamageThisTurn && !unpreventable) return;
        // CR 510.1c / 615 — the SOURCE-scoped prevention shields (Farrel's
        // Mantle "assigns no combat damage", Falling Timber / Guard Dogs /
        // Radiant Kavu "prevent all combat damage <X> would deal") are checked
        // inside `runDamageReplacement` below, the one funnel every damage
        // sink shares. Deliberately NOT re-checked here: a second, parallel
        // check is how a shield ends up covering combat but not the
        // activated-ability ping from the same creature.
        // CR 615 — Ebony Horse: prevent all combat damage to and by the
        // shielded creature. Block both directions before the replacement
        // pipeline (the damage simply never happens).
        if (!unpreventable && isCombatDamageImmune(state, source.id)) return;
        if (
            !unpreventable &&
            rawTarget.type === "permanent" &&
            isCombatDamageImmune(state, rawTarget.id)
        ) {
            return;
        }
        const repl = runDamageReplacement(
            state,
            source.id,
            source.controllerId,
            rawTarget,
            rawAmount,
            true,
            unpreventable,
            unredirectable,
            replacementsSpent,
            damageBatch,
            preventionRiders
        );
        if (!repl) return;
        // CR 614.9 (issue #3810) — a recipient-keyed redirect whose points
        // budget was smaller than this hit split it: the remainder is still
        // combat damage from the same creature to the original recipient, so
        // it re-enters this same helper and gets every gate above. The
        // splitting shield was decremented before it returned, so this
        // terminates.
        const restList = repl.residuals ?? [];
        for (let j = 0; j < restList.length; j++) {
            const rest = restList[j];
            // Only the two damageable selection types can be a residual (a
            // shield is built from damage recipients), but `TargetSelection`
            // spans five — narrow rather than cast.
            if (
                rest.target.type !== "player" &&
                rest.target.type !== "permanent"
            )
                continue;
            applyOneCombatDamage(
                source,
                { type: rest.target.type, id: rest.target.id },
                rest.amount,
                // CR 614.5 — the CR 614 layer is spent on this event.
                true
            );
        }
        const finalTarget = repl.target;
        const finalAmount = repl.amount;
        if (finalAmount <= 0) return;
        if (finalTarget.type === "player") {
            // CR 615.12 — an unpreventable event skips the shield ENTIRELY
            // rather than consuming it: "existing damage prevention shields
            // won't be reduced by damage that can't be prevented".
            if (
                !unpreventable &&
                consumePreventionIfAny(
                    state,
                    source.id,
                    finalTarget.id,
                    {
                        amount: finalAmount,
                        sourceControllerId: source.controllerId,
                    },
                    preventionRiders
                )
            )
                return;
            const desc = describeDamageSource(state, source.id);
            // CR 615.1: per-player source-matched shields (Dark Sphere /
            // Scarecrow). Scarecrow's "by creatures with flying" reads the
            // attacker's keywords off the damage source description.
            let reduced = unpreventable
                ? finalAmount
                : applyPlayerDamagePrevention(
                      state,
                      finalTarget.id,
                      source.id,
                      desc.staticAbilities,
                      finalAmount,
                      repl.spentShields
                  );
            if (reduced <= 0) return;
            reduced = unpreventable
                ? reduced
                : applyTargetPrevention(
                      state,
                      "player",
                      finalTarget.id,
                      reduced
                  );
            if (reduced <= 0) return;
            // CR 702.90a — infect deals combat damage to a player as poison
            // counters instead of life loss (CR 702.90c: still "damage" for
            // every other purpose — monarch-steal, tallies, DAMAGE_DEALT,
            // lifelink below are all unaffected; only life loss / its
            // LIFE_LOST trigger are skipped).
            const infected = markInfectPoisonDamage(
                state,
                finalTarget.id,
                desc.staticAbilities,
                reduced,
                source.controllerId
            );
            // CR 120.4c — the life loss is the damage's RESULT; Worship-style
            // floors act on it, not on the damage dealt (`reduced` stays whole
            // for DAMAGE_DEALT / lifelink / tallies below).
            const lifeLost = infected
                ? 0
                : reduceLifeFromDamage(state, finalTarget.id, reduced);
            // CR 726.2 (issue #1199) — a creature dealing combat damage to the
            // monarch steals the designation for its controller. `becomeMonarch`
            // is idempotent (the current monarch keeps the crown), so
            // this is a no-op when the source's own controller IS the monarch
            // (they damaged themselves — not achievable through normal combat
            // — or the damaged player wasn't the monarch at all, guarded by the
            // `state.monarchId === finalTarget.id` check). DIVERGENCE: modeled
            // as an immediate hook here rather than a separate responantable
            // triggered ability (the real CR 726.2 wording); out of scope — no
            // card in the current pool interacts with intercepting this
            // specific window, and it mirrors the sibling CR 726.2 end-step
            // draw hook's simplification tier below.
            if (state.monarchId === finalTarget.id) {
                becomeMonarch(state, source.controllerId);
            }
            // CR 119.3 — combat damage to a player causes life loss. Pushed
            // onto the same `events` batch that feeds `collectTriggers` below
            // so "whenever you lose life" triggers (Oath of Lim-Dûl) fire from
            // combat damage too. Skipped for infect damage above — no life was
            // actually lost, so this trigger correctly does not fire.
            if (lifeLost > 0) {
                // CR 119.3 per-turn life-loss tally (issue #3237) — this batch
                // builds its LIFE_LOST inline rather than via `emitLifeLost`.
                recordLifeLost(state, finalTarget.id, lifeLost);
                events.push({
                    type: "LIFE_LOST",
                    playerId: finalTarget.id,
                    amount: lifeLost,
                    fromDamage: true,
                });
            }
            bumpDamageDealtToPlayer(state, finalTarget.id, reduced);
            // CR 120.3 — flag the source if it hit an opponent (Whirling
            // Dervish's end-step growth condition).
            recordSourceDamagedOpponent(state, source.id, finalTarget.id);
            // CR 120.3 (artifact-narrowed) — Reverse Polarity tally.
            bumpArtifactDamageToPlayer(
                state,
                finalTarget.id,
                reduced,
                desc.types
            );
            // CR 120.1 — the end-of-game damage count of the source's controller.
            addGameCountFor(state, source.controllerId, "damageDealt", reduced);
            events.push({
                type: "DAMAGE_DEALT",
                sourceInstanceId: source.id,
                sourceControllerId: source.controllerId,
                target: { type: "player", id: finalTarget.id },
                amount: reduced,
                isCombat: true,
                sourceColors: desc.colors,
                sourceTypes: desc.types,
                sourceSubtypes: desc.subtypes,
                sourceStaticAbilities: desc.staticAbilities,
                // CR 702.99a — read here, while the source is on the battlefield
                // with the abilities it deals this damage with: it may be dead by
                // the time the trigger scan runs (CR 603.2).
                ...encodedCardsGrantingAbility(state, source),
            });
            // CR 702.15b — lifelink: combat damage dealt to a player also gains
            // the source's controller that much life, simultaneously with the
            // damage (CR 119.3). Emitted into `pendingEvents`, which is flushed
            // into this step's `events` batch before `collectTriggers` so a
            // "whenever you gain life" trigger fires from combat lifelink too.
            applyLifelinkLifeGain(
                state,
                source.controllerId,
                desc.staticAbilities,
                reduced
            );
        } else if (finalTarget.type === "permanent") {
            const targetCard =
                activePlayer.battlefield.find((c) => c.id === finalTarget.id) ??
                defender.battlefield.find((c) => c.id === finalTarget.id);
            if (!targetCard) return;
            // CR 112.1 — a combat damage source is the attacking/blocking
            // CREATURE, never a spell.
            // CR 615.12 (issue #2231) — CR 702.16e's damage leg is worded "is
            // prevented", so unpreventable combat damage is dealt through
            // protection. Protection still stops the BLOCK (CR 702.16c,
            // enforced in combat.ts) — this only reaches a protected creature
            // that is itself the attacker/blocker on the other side.
            if (
                !unpreventable &&
                isProtectedFromSource(targetCard, source, false)
            )
                return;
            // CR 615 / 611 — continuous source-filtered combat-damage
            // prevention (Enchanted Being, Wall of Vapor). Re-evaluated live
            // each combat: prevents all combat damage from a matching source.
            if (
                !unpreventable &&
                isCombatDamagePreventedFromSource(state, targetCard, source)
            )
                return;
            // CR 122.1c — a shield counter prevents the damage and one goes,
            // once for the whole simultaneous instance (CR 510.2); CR 615.12:
            // unpreventable damage is dealt and the counter still goes.
            if (
                applyShieldCounterPrevention(
                    state,
                    { target: finalTarget, amount: finalAmount },
                    unpreventable,
                    damageBatch
                )
            )
                return;
            const reduced = unpreventable
                ? finalAmount
                : applyTargetPrevention(
                      state,
                      "permanent",
                      finalTarget.id,
                      finalAmount
                  );
            if (reduced <= 0) return;
            // CR 120.3c / 704.5i (issue #1220) — combat damage dealt to a
            // planeswalker removes that many loyalty counters instead of being
            // marked against toughness (a planeswalker has none). Route it
            // through the shared loyalty-removal path (#700); the 0-loyalty
            // death is the separate `checkZeroLoyaltySBA`, so a planeswalker is
            // deliberately kept OUT of the `damageReceived` toughness lethal
            // scan below.
            const targetIsPlaneswalker = isPlaneswalker(targetCard);
            const desc = describeDamageSource(state, source.id);
            if (targetIsPlaneswalker) {
                removeLoyaltyForDamage(targetCard, reduced);
            } else if (hasInfectOrWither(desc.staticAbilities)) {
                // CR 702.90a/b — infect/wither: combat damage from a source
                // with either keyword becomes -1/-1 counters instead of
                // marked damage. Accumulated here (NOT applied via
                // `addCounterToCard` inline) and flushed in ONE post-loop
                // pass alongside `damageReceived` below — CR 510.4 requires
                // ALL combat damage this step to be simultaneous, each
                // creature's outgoing damage computed from power at the
                // START of the step. Applying the -1/-1 counters inline here
                // would shrink a blocker's power mid-step, before the
                // blocker loop (which runs after the attacker loop) reads
                // its own `getCardPower` — undercounting its return damage.
                // CR 120.3d — keyed by the source's controller, who puts
                // these counters on.
                const pending = (pendingInfectWitherCounters[finalTarget.id] ??=
                    {});
                pending[source.controllerId] =
                    (pending[source.controllerId] ?? 0) + reduced;
            } else {
                damageReceived[finalTarget.id] =
                    (damageReceived[finalTarget.id] ?? 0) + reduced;
            }
            // CR 120.1 — the end-of-game damage count of the source's controller.
            addGameCountFor(state, source.controllerId, "damageDealt", reduced);
            events.push({
                type: "DAMAGE_DEALT",
                sourceInstanceId: source.id,
                sourceControllerId: source.controllerId,
                target: { type: "permanent", id: finalTarget.id },
                amount: reduced,
                isCombat: true,
                sourceColors: desc.colors,
                sourceTypes: desc.types,
                sourceSubtypes: desc.subtypes,
                sourceStaticAbilities: desc.staticAbilities,
                ...damageRecipientSnapshot(targetCard),
            });
            // CR 702.15b — lifelink: combat damage dealt to a blocking/attacking
            // creature or planeswalker gains the source's controller that much
            // life (CR 119.3).
            applyLifelinkLifeGain(
                state,
                source.controllerId,
                desc.staticAbilities,
                reduced
            );
            // CR 702.2b — deathtouch: any nonzero combat damage from a
            // deathtouch source marks the creature for destruction as an SBA
            // (CR 704.5h). Folded into this step's lethal scan below so the
            // deathtouch death is simultaneous with normal combat deaths.
            // Meaningless against a planeswalker (no toughness / CR 704.5h), so
            // it is skipped there.
            if (!targetIsPlaneswalker) {
                markDeathtouchDamage(targetCard, desc.staticAbilities, reduced);
            }
            // CR 603.7 / 119 — Glyph of Life: if a turn-scoped lifegain effect
            // watches this permanent and the damage source is an ATTACKER
            // (CR 506.2 — its id is in the active combat's attacker list), the
            // effect's controller gains that much life. Damage from a blocker
            // or a non-combat source never reaches here as an attacker.
            const watchers = state.damageTriggeredLifegain;
            if (
                watchers?.length &&
                state.combat?.attackerIds.includes(source.id)
            ) {
                for (let j = 0; j < watchers.length; j++) {
                    const w = watchers[j];
                    if (w.instanceId !== finalTarget.id) continue;
                    // Routed through the single life-gain choke point (CR
                    // 119.3) so this gain runs the CR 614 lifegain
                    // replacement layer, feeds the `lifeGainedThisTurn`
                    // tally (issue #1457) and emits LIFE_GAINED for
                    // "whenever you gain life" triggers.
                    gainLifeEmitting(state, w.controllerId, reduced);
                }
            }
        }
    }

    // --- Attacker damage (CR 510). Unblocked attackers hit the defender;
    // blocked attackers (including band members blocked only by association)
    // deal per their assignment among blockers / the defender on trample. ---
    const attackerIdList = state.combat.attackerIds;
    for (let j = 0; j < attackerIdList.length; j++) {
        const attackerId = attackerIdList[j];
        const attacker = activePlayer.battlefield.find(
            (c) => c.id === attackerId
        );
        if (!attacker) continue; // removed before damage (e.g. killed by instant)
        if (!dealsDamageIn(attacker, kind)) continue;

        // Only blockers still on the battlefield deal/absorb damage. A dead
        // blocker can linger in `blockerAssignments` (removal doesn't prune it)
        // — count just the live ones for the blocked-vs-trample-through branch.
        const liveBlockers = (blockersByAttacker[attackerId] ?? []).filter(
            (id) => findPermanent(state, id) !== undefined
        );
        const attackerPower = getCardPower(state, attacker, pass);
        // CR 509.1h — "blocked" is combat state, not the live blocker count: an
        // attacker is blocked if it has a blocker now OR it became blocked this
        // combat (recorded at declare-blockers and survives losing every
        // blocker). Only a never-blocked attacker hits the defender freely.
        const becameBlocked =
            state.combat.blockedAttackerIds?.includes(attackerId) ?? false;
        const isBlocked = liveBlockers.length > 0 || becameBlocked;
        const hasTrample = attacker.staticAbilities.includes("trample");

        // CR 508.1a (issue #1220) — the planeswalker this attacker declared as
        // its attack target, if any and if still on the defending player's
        // battlefield. Absence (or a planeswalker that has since left) means the
        // attacker is attacking the defending player.
        const pwTargetId = state.combat.attackTargets?.[attackerId];
        const pwTargetCard = pwTargetId
            ? defender.battlefield.find(
                  (c) => c.id === pwTargetId && isPlaneswalker(c)
              )
            : undefined;

        // CR 509.1h / 508.4 (issue #1220) — an attacker that declared a
        // planeswalker assigns ALL of its combat damage to that planeswalker
        // (removing loyalty via the shared #700 path). Regular `trample` does
        // NOT carry excess over to the defending player: "trample over
        // planeswalkers" (CR 702.19f) is a distinct keyword ability that no
        // in-scope card has, so damage beyond the planeswalker's loyalty is
        // simply wasted — there is no planeswalker→controller spill path.
        function dealToAttackedPlaneswalker(
            src: CardInstanceState,
            pwId: string,
            amount: number
        ): void {
            if (amount <= 0) return;
            applyOneCombatDamage(src, { type: "permanent", id: pwId }, amount);
        }

        if (!isBlocked) {
            if (attackerPower > 0) {
                if (pwTargetId) {
                    // CR 508.1a / 509.1h (issue #1220) — this attacker declared
                    // a planeswalker as its target: ALL its combat damage
                    // removes that planeswalker's loyalty. Regular trample does
                    // NOT spill excess to the controlling player (CR 702.19f —
                    // "trample over planeswalkers" is a distinct, out-of-scope
                    // keyword). The Kjeldoran / Forcefield shields below are
                    // defending-player-directed and do not apply. If the
                    // planeswalker left the battlefield before damage, there is
                    // nothing to deal to — the damage is NOT redirected to the
                    // player.
                    if (pwTargetCard) {
                        dealToAttackedPlaneswalker(
                            attacker,
                            pwTargetId,
                            attackerPower
                        );
                    }
                    continue;
                }
                // CR 614.6 — Kjeldoran Royal Guard: all combat damage unblocked
                // attackers would deal to the defending player is redirected
                // onto a chosen permanent instead. The redirect target must
                // still be on the battlefield; otherwise the damage hits the
                // player normally (CR 614.6 — a redirection to a nonexistent
                // object does nothing).
                const redirect = state.combatDamageRedirectToPermanent?.find(
                    (e) =>
                        e.playerId === defenderId &&
                        (activePlayer.battlefield.some(
                            (c) => c.id === e.toPermanentId
                        ) ||
                            defender.battlefield.some(
                                (c) => c.id === e.toPermanentId
                            ))
                );
                if (redirect) {
                    applyOneCombatDamage(
                        attacker,
                        { type: "permanent", id: redirect.toPermanentId },
                        attackerPower
                    );
                } else {
                    // CR 615 — Forcefield: cap damage from unblocked creature
                    // ("prevent all but 1 damage that would be dealt to you by
                    // target attacking creature"). A prevention effect, so
                    // CR 615.12 unpreventable combat damage passes the cap
                    // untouched AND leaves the shield unspent ("existing
                    // damage prevention shields won't be reduced by damage
                    // that can't be prevented").
                    //
                    // The GAME-scoped lock (Stomp, CR 615.12, issue #3303) is
                    // the second grant of that same override and reads here for
                    // the same reason: the cap is applied BEFORE
                    // `applyOneCombatDamage`, so it is the one prevention site
                    // the sinks' shared `unpreventable` boolean never reaches.
                    let damage = attackerPower;
                    const caps =
                        isCombatDamageUnpreventable(state, attacker) ||
                        isDamageUnpreventableThisTurn(state)
                            ? undefined
                            : state.damageCapShields;
                    if (caps && caps.length > 0) {
                        const capIdx = caps.findIndex(
                            (s) => s.playerId === defenderId
                        );
                        if (capIdx !== -1) {
                            damage = Math.min(damage, caps[capIdx].maxDamage);
                            state.damageCapShields = caps
                                .slice(0, capIdx)
                                .concat(caps.slice(capIdx + 1));
                            if (state.damageCapShields.length === 0) {
                                state.damageCapShields = undefined;
                            }
                        }
                    }
                    applyOneCombatDamage(
                        attacker,
                        { type: "player", id: defenderId },
                        damage
                    );
                }
            }
        } else if (liveBlockers.length === 0) {
            // CR 510.1c — a blocked creature that lost all its blockers deals
            // no combat damage to the defender unless it has trample, in which
            // case (no blocker left to absorb lethal) it tramples its full
            // power through. Forcefield only caps UNblocked creatures, so it
            // does not apply here.
            if (hasTrample && attackerPower > 0) {
                if (pwTargetId) {
                    // CR 508.1a (issue #1220) — trample-through from a blocked
                    // attacker whose blockers all left assigns ALL its power to
                    // the attacked planeswalker's loyalty; no excess spills to
                    // the controller (CR 702.19f — regular trample does not
                    // carry over a planeswalker).
                    if (pwTargetCard) {
                        dealToAttackedPlaneswalker(
                            attacker,
                            pwTargetId,
                            attackerPower
                        );
                    }
                } else {
                    applyOneCombatDamage(
                        attacker,
                        { type: "player", id: defenderId },
                        attackerPower
                    );
                }
            }
        } else {
            const assignments = damageAssignments[attackerId] ?? {};
            // CR 702.19b — only a CURRENTLY trampling source may send damage
            // to the excess sink (the defending player or the attacked
            // planeswalker). `setDamageAssignment` refuses this entry for a
            // non-trampler at assignment time, but the source can lose
            // trample afterward (e.g. a static effect resolving before
            // confirm); a stale sink entry from before that must not be
            // dealt (issue #2906), matching the same target no longer
            // counting toward `combatDamageAssignmentCompleteness`'s total.
            const excessSink = attackTargetExcessSink(
                state,
                attackerId,
                defenderId
            );
            const entries2 = Object.entries(assignments);
            for (let m = 0; m < entries2.length; m++) {
                const [targetId, damage] = entries2[m];
                if (damage <= 0) continue;
                if (targetId === excessSink && !hasTrample) continue;
                applyOneCombatDamage(
                    attacker,
                    targetId === defenderId
                        ? { type: "player", id: defenderId }
                        : { type: "permanent", id: targetId },
                    damage
                );
            }
        }
    }

    // --- Blocker damage (CR 510). Each blocker deals once. A blocker blocking
    // a single creature deals its full power to it; a blocker blocking a band
    // (CR 702.22k) splits its power among the members per the assignment the
    // attacking player chose (CR 702.22k). ---
    const entries3 = Object.entries(attackersByBlocker);
    for (let j = 0; j < entries3.length; j++) {
        const [blockerId, blockedAttackerIds] = entries3[j];
        const blocker = defender.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        if (!dealsDamageIn(blocker, kind)) continue;
        const blockerPower = getCardPower(state, blocker, pass);
        if (blockerPower <= 0) continue;

        if (blockedAttackerIds.length <= 1) {
            const targetId = blockedAttackerIds[0];
            if (targetId) {
                applyOneCombatDamage(
                    blocker,
                    { type: "permanent", id: targetId },
                    blockerPower
                );
            }
        } else {
            const assignments = damageAssignments[blockerId] ?? {};
            const entries4 = Object.entries(assignments);
            for (let m = 0; m < entries4.length; m++) {
                const [targetId, damage] = entries4[m];
                if (damage <= 0) continue;
                applyOneCombatDamage(
                    blocker,
                    { type: "permanent", id: targetId },
                    damage
                );
            }
        }
    }

    // CR 510.4 — flush the deferred infect/wither -1/-1 counters now that
    // BOTH the attacker and blocker loops above have finished reading power
    // for this step. Every creature's outgoing damage was already computed
    // from its power at the START of the step (`applyOneCombatDamage` never
    // re-reads power mid-loop), so applying the counters here — after both
    // loops, before the marked-damage/lethal scan below — cannot retroactively
    // shrink a blocker (or attacker) that already dealt its own damage. This
    // mirrors the `damageReceived` deferral for normal marked damage.
    const entries5 = Object.entries(pendingInfectWitherCounters);
    for (let j = 0; j < entries5.length; j++) {
        const [cardId, byPlacer] = entries5[j];
        const card =
            activePlayer.battlefield.find((c) => c.id === cardId) ??
            defender.battlefield.find((c) => c.id === cardId);
        if (!card) continue;
        // CR 120.3d — the damage source's controller puts these on.
        const placerList = Object.entries(byPlacer);
        for (let k = 0; k < placerList.length; k++) {
            const [placedBy, counters] = placerList[k];
            addCounterToCard(state, card, "-1/-1", counters, placedBy);
        }
    }

    // CR 615.5 — the prevention riders, now that the combat damage event
    // they followed is dealt. Their damage events queue on
    // `state.pendingEvents`, drained into this step's trigger scan below.
    for (let j = 0; j < preventionRiders.length; j++) {
        firePreventionRider(state, preventionRiders[j]);
    }

    // CR 120.3: record which sources dealt damage to each victim this turn.
    // Preserved through CLEANUP (CR 514.2) so post-death lookup triggers
    // (Sengir Vampire) can inspect the victim after it leaves the battlefield.
    for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        if (ev.type !== "DAMAGE_DEALT") continue;
        if (ev.target.type !== "permanent") continue;
        const hit =
            activePlayer.battlefield.find((c) => c.id === ev.target.id) ??
            defender.battlefield.find((c) => c.id === ev.target.id);
        if (!hit) continue;
        hit.damagedBySources = (hit.damagedBySources ?? []).concat([
            ev.sourceInstanceId,
        ]);
        recordSourceDamagedPermanent(state, ev.sourceInstanceId, hit.id);
    }

    // CR 120.3: accumulate combat damage onto the creature's marked damage,
    // then check CR 704.5g lethal against effective toughness (layer 7c).
    const deadIds = new Set<string>();
    const entries6 = Object.entries(damageReceived);
    for (let j = 0; j < entries6.length; j++) {
        const [cardId, damage] = entries6[j];
        const card =
            activePlayer.battlefield.find((c) => c.id === cardId) ??
            defender.battlefield.find((c) => c.id === cardId);
        if (!card) continue;
        card.damageMarked = (card.damageMarked ?? 0) + damage;
        // CR 704.5g lethal, OR CR 702.2b/704.5h deathtouch: a creature dealt any
        // nonzero damage this step by a deathtouch source is destroyed here too,
        // simultaneously with normal combat deaths (CR 510.4). The SBA is the
        // general mechanism (non-combat damage); folding it in here keeps combat
        // deaths simultaneous. `destroyWithReplacements` respects indestructible.
        if (
            card.damageMarked >= getCardToughness(state, card, pass) ||
            card.dealtDeathtouchDamage === true
        ) {
            deadIds.add(cardId);
        }
    }

    // Move dead creatures to their owner's graveyard. Each victim is routed
    // through destroyWithReplacements (CR 614.5, 701.19a) so a regen shield can
    // replace the destroy with the heal/tap/leave-combat rider — those
    // creatures stay on the battlefield. Actual deaths emit CREATURE_DIED
    // (CR 700.4) into `state.pendingEvents` from `removePermanentTo`; we
    // drain the queue below so the combat collectTriggers pass sees both
    // DAMAGE_DEALT and CREATURE_DIED in one go.
    deadIds.forEach((cardId) => {
        const carrier =
            activePlayer.battlefield.find((c) => c.id === cardId) ??
            defender.battlefield.find((c) => c.id === cardId);
        if (!carrier) return;
        const wasDestroyed = destroyWithReplacements(state, cardId, {
            stateBased: true,
        });
        if (!wasDestroyed) return;
        // The destroyed card has already been moved to its owner's graveyard
        // by removePermanentTo. Reset combat-only flags on the dead instance
        // for parity with the prior implementation.
        carrier.isAttacking = undefined;
        carrier.isBlocking = undefined;
        carrier.isTapped = false;
    });
    // Drain CREATURE_DIED events queued by removePermanentTo so this step's
    // trigger scan sees them alongside DAMAGE_DEALT (CR 603.2).
    events.push(...flushPendingEvents(state));

    // Collect triggered abilities fired by this damage step (CR 603.2). Dead
    // permanents are already gone, so their own triggers are skipped — that's
    // not strictly CR-correct for LTB/"when ~ dies" triggers, but those are
    // out of scope here.
    const triggers = collectTriggers(state, events);
    // CR 603.3b (ADR 0058) — LANDED: active player gets priority again with the
    // triggers on the stack (CR 117.3c). SUSPENDED: the helper parked priority
    // on the ordering chooser.
    if (placeTriggersOnStack(state, triggers)) {
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
    }
}

/** Emits a PHASE_BEGIN event for the current phase, collects matching
 *  triggered abilities from all battlefield permanents (CR 603.2), pushes
 *  them on the stack, and restarts priority at the active player (CR 117.3c).
 *  No-op when the scan yields no triggers. Intervening-if conditions are
 *  the card's responsibility inside `matches()` (CR 603.4). */
function firePhaseBeginTriggers(state: GameState): void {
    const event: GameEvent = {
        type: "PHASE_BEGIN",
        phase: state.phase,
        activePlayerId: state.activePlayerId,
    };
    const triggers = collectTriggers(state, [event]);
    // CR 603.3b (ADR 0058) — order same-controller simultaneous phase-begin
    // triggers. No-op on empty; SUSPENDED parks priority on the chooser.
    if (placeTriggersOnStack(state, triggers)) {
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
    }
}

/** The "for the rest of the game" timings: an instance stays queued after it
 *  fires (CR 702.50a, 702.192a). */
function isRepeatingDelayedTiming(
    timing: DelayedTriggerInstance["timing"]
): boolean {
    return timing === "each-own-upkeep" || timing === "each-own-precombat-main";
}

/** CR 514.2 — true once `t`'s controller has begun the turn its stated
 *  duration ends with, counted on that player's own turns (CR 500.7). */
function delayedTriggerDurationEnded(
    state: GameState,
    t: DelayedTriggerInstance
): boolean {
    return (
        t.expiresAfterOwnTurn !== undefined &&
        (getPlayer(state, t.controller).turnsTaken ?? 0) >=
            t.expiresAfterOwnTurn
    );
}

/** Dequeue delayed triggers matching `timing`, push them on the stack as
 *  StackItems, and restart priority at the active player (CR 603.3, 603.7a).
 *  Controller-as-APNAP ordering isn't implemented — triggers fire in
 *  scheduling order. */
export function fireDelayedTriggers(
    state: GameState,
    timing: DelayedTriggerInstance["timing"]
): void {
    if (!state.delayedTriggers?.length) return;
    const firing: DelayedTriggerInstance[] = [];
    const remaining: DelayedTriggerInstance[] = [];
    const tList = state.delayedTriggers;
    for (let i = 0; i < tList.length; i++) {
        const t = tList[i];
        // A `next-draw-step` / `next-main-phase` instance fires only on its
        // target player's draw step / main phase (CR 504 / CR 505); the
        // global-boundary timings ignore `targetPlayerId`.
        // `scheduledOnTurn` (issue #3812, CR 603.7) additionally holds a
        // "that player's NEXT turn" instance past the turn it was created on.
        const matches =
            t.timing === timing &&
            (t.targetPlayerId === undefined ||
                t.targetPlayerId === state.activePlayerId) &&
            (t.scheduledOnTurn === undefined || state.turn > t.scheduledOnTurn);
        if (matches) firing.push(t);
        // CR 702.50a / 702.192a — "each of your upkeeps" / "each of your
        // precombat main phases": firing leaves it queued.
        if (!matches || isRepeatingDelayedTiming(t.timing)) remaining.push(t);
    }
    state.delayedTriggers = remaining.length > 0 ? remaining : undefined;
    if (firing.length === 0) return;
    for (let i = 0; i < firing.length; i++) {
        const t = firing[i];
        // CR 702.88a — Rebound's reflexive Cast/Decline trigger is NOT a
        // generic scheduled effect (casting a spell is not an Op): build the
        // dedicated reflexive StackItem instead of running `delayedEffects`.
        // The card may have left the caster's exile since scheduling (an
        // intervening effect) — in that case there is nothing to build; the
        // trigger simply doesn't fire (CR 603.10 last-known-information),
        // mirroring the same check `resolveTopOfStackInner`'s madness/rebound
        // branches make when the trigger RESOLVES.
        if (t.reboundCardInstanceId) {
            const owner = getPlayer(state, t.controller);
            const card = owner.exile.find(
                (c) => c.id === t.reboundCardInstanceId && c.reboundExiled
            );
            if (card) {
                state.stack.push(
                    buildReboundReflexiveTrigger(state, card, t.controller)
                );
            }
            continue;
        }
        // CR 702.185a — Warp's next-end-step exile is engine-owned for the same
        // reason Rebound's window is (no card-def ability to look up), plus one
        // of its own: the subject is decided by CR 400.7 at RESOLUTION, not
        // here. The permanent may already be gone, or may have left and
        // returned as a new object; `applyWarpExile` (`gre/warp.ts`) asks that
        // question when the trigger resolves. The trigger itself fires
        // unconditionally — it was created by the resolving spell and triggers
        // at the next end step regardless of what happened to the permanent.
        if (t.warpCardInstanceId) {
            state.stack.push(
                buildWarpExileTrigger(
                    state,
                    t.sourceCardId,
                    t.warpCardInstanceId,
                    t.controller,
                    t.triggerId
                )
            );
            continue;
        }
        // CR 702.50a — Epic copies a spell, which no Op body can name once the
        // spell is gone: the instance carries it.
        if (t.spellToCopy) {
            state.stack.push(
                buildEpicCopyTrigger(state, {
                    ...t,
                    spellToCopy: t.spellToCopy,
                })
            );
            continue;
        }
        state.stack.push(buildDelayedTriggerStackItem(state, t));
    }
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
}

/** Emits one BLOCKERS_CONFIRMED event per attacker-blocker pair and pushes
 *  any matching triggers onto the stack (CR 509.1h — "blocks or becomes
 *  blocked by" triggers). Called from both the manual `confirmBlockers`
 *  mutation and the auto-confirm path in `drainAutoPasses`. */
export function emitBlockersConfirmedEvents(state: GameState): void {
    if (!state.combat) return;
    const events: GameEvent[] = [];
    const activePlayer = getPlayer(state, state.activePlayerId);
    const defenderId = getOpponentId(state, state.activePlayerId);
    const defender = getPlayer(state, defenderId);
    const pass = beginLayer7Pass(state);

    const entries2 = Object.entries(state.combat.blockerAssignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        const blocker =
            defender.battlefield.find((c) => c.id === blockerId) ??
            activePlayer.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        const attackerIdList = attackerIds;
        for (let j = 0; j < attackerIdList.length; j++) {
            const attackerId = attackerIdList[j];
            const attacker =
                activePlayer.battlefield.find((c) => c.id === attackerId) ??
                defender.battlefield.find((c) => c.id === attackerId);
            if (!attacker) continue;
            events.push({
                type: "BLOCKERS_CONFIRMED",
                attackerId: attacker.id,
                attackerControllerId: attacker.controllerId,
                attackerTypes: attacker.types,
                attackerSubtypes: attacker.subtypes,
                // CR 613 effective toughness, so toughness-gated combat-pairing
                // triggers (Infinite Authority, Infernal Medusa) read the live
                // value including counters / continuous effects.
                attackerToughness: getEffectivePT(state, attacker, { pass })
                    .toughness,
                // CR 202.2 / layer 5 effective colour, so colour-gated
                // combat-pairing triggers (Amphibious Kavu) read the same
                // colour the rest of the engine sees — carried on the event
                // itself rather than a `TriggerStateView` lookup (see the
                // field doc on `BlockersConfirmedEvent`).
                attackerColors: STATIC_EFFECT_CTX.getColors(attacker),
                blockerId: blocker.id,
                blockerControllerId: blocker.controllerId,
                blockerTypes: blocker.types,
                blockerSubtypes: blocker.subtypes,
                blockerToughness: getEffectivePT(state, blocker, { pass })
                    .toughness,
                blockerColors: STATIC_EFFECT_CTX.getColors(blocker),
            });
        }
    }
    // CR 509.3a — one BLOCKER_DECLARED event per BLOCKING CREATURE, however
    // many attackers it was assigned to: "Whenever [a creature] blocks"
    // "generally triggers only once each combat for that creature, even if it
    // blocks multiple creatures". The per-pair stream above cannot state that
    // — a creature blocking two attackers is in two of its events — so the
    // dedupe lives here, at the one place that already holds the whole block
    // graph, rather than in every trigger that reads it. Emitted in the same
    // batch as the pair events, so both fire at the same point.
    const blockerIdList = Object.keys(state.combat.blockerAssignments);
    for (let i = 0; i < blockerIdList.length; i++) {
        const blockerId = blockerIdList[i];
        if ((state.combat.blockerAssignments[blockerId] ?? []).length === 0)
            continue;
        const blocker =
            defender.battlefield.find((c) => c.id === blockerId) ??
            activePlayer.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        events.push({
            type: "BLOCKER_DECLARED",
            blockerId: blocker.id,
            blockerControllerId: blocker.controllerId,
            blockerTypes: blocker.types,
            blockerSubtypes: blocker.subtypes,
        });
    }
    // CR 509.1h — every attacker is now blocked or unblocked, and the two
    // events partition them: ATTACKER_BLOCKED once per blocked attacker, however
    // many creatures block it (CR 509.3c), ATTACKER_UNBLOCKED for the rest. The
    // graph is band-expanded: blocking one member blocks the others (CR 702.22h).
    const blockedAttackerIds = new Set(
        Object.keys(getEffectiveBlockGraph(state).blockersByAttacker)
    );
    const attackerIdList2 = state.combat.attackerIds;
    for (let i = 0; i < attackerIdList2.length; i++) {
        const attackerId = attackerIdList2[i];
        const attacker =
            activePlayer.battlefield.find((c) => c.id === attackerId) ??
            defender.battlefield.find((c) => c.id === attackerId);
        if (!attacker) continue;
        events.push({
            type: blockedAttackerIds.has(attackerId)
                ? "ATTACKER_BLOCKED"
                : "ATTACKER_UNBLOCKED",
            attackerId: attacker.id,
            attackerControllerId: attacker.controllerId,
            attackerTypes: attacker.types,
            attackerSubtypes: attacker.subtypes,
        });
    }
    if (events.length === 0) return;
    const triggers = collectTriggers(state, events);
    // CR 603.3b (ADR 0058) — order same-controller simultaneous block triggers.
    if (placeTriggersOnStack(state, triggers)) {
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
    }
}

/** Emits a single ATTACKERS_DECLARED event (CR 508.1) once the active player
 *  confirms attackers, and pushes any resulting triggers (Raging River). One
 *  event carries every attacker so a "whenever one or more creatures you
 *  control attack" ability fires exactly once. */
export function emitAttackersDeclaredEvents(state: GameState): void {
    if (!state.combat || state.combat.attackerIds.length === 0) return;
    // CR 508.1g/1j — the optional attack costs the active player chose are paid
    // as part of the declaration, BEFORE any attack trigger is put on the
    // stack. Exert (CR 701.43d) and enlist (CR 702.154b) are the two such costs
    // the engine models; their `PERMANENT_EXERTED` and `CREATURE_ENLISTED` events
    // join the SAME batch as `ATTACKERS_DECLARED` below, so a linked "when you
    // do" trigger (CR 607.2h) and an ordinary
    // attack trigger are APNAP-ordered together (CR 603.3b) instead of one
    // arbitrarily preceding the other. Paying here rather than at each caller
    // is deliberate: this function is the one choke point the server mutation,
    // the auto-pass auto-confirm, `applyMove` and the ISMCTS sandbox all reach.
    // CR 508.1b — the record "you attacked" reads, stamped at the same choke point.
    stampAttackedPlayers(state);
    const exertEvents = payDeclaredExertCosts(state);
    const enlistEvents = payDeclaredEnlistCosts(state);
    // CR 508.1f — attackers tap as they are declared, so the "becomes tapped"
    // events `tapPermanent` queued join the SAME batch as `ATTACKERS_DECLARED`
    // (CR 508.2b / 603.3b): Magda's Treasure triggers and the attack triggers
    // are ordered together and placed before the active player gets priority.
    // Mana-ability taps (attack tax, CR 605) are excluded: they never use the
    // stack and are drained by `processPendingActionTriggers`. A creature tapped
    // to pay enlist taps in this same declaration, so it joins them.
    const tappedByDeclaring = new Set(
        state.combat.attackerIds.concat(
            (state.combat.enlists ?? []).map((pair) => pair.enlistedId)
        )
    );
    const tapEvents = (state.pendingEvents ?? []).filter(
        (e) =>
            e.type === "PERMANENT_TAPPED" &&
            !e.forMana &&
            tappedByDeclaring.has(e.permanentId)
    );
    if (tapEvents.length > 0) {
        const rest = (state.pendingEvents ?? []).filter(
            (e) => !tapEvents.includes(e)
        );
        state.pendingEvents = rest.length === 0 ? undefined : rest;
    }
    const event: GameEvent = {
        type: "ATTACKERS_DECLARED",
        attackingPlayerId: state.activePlayerId,
        attackerIds: state.combat.attackerIds.slice(),
    };
    const triggers = collectTriggers(
        state,
        tapEvents.concat(exertEvents, enlistEvents, [event])
    );
    // CR 603.3b (ADR 0058) — order same-controller simultaneous attack triggers.
    if (placeTriggersOnStack(state, triggers)) {
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
    }
}

/** Perform automatic entry actions for the current phase. */
function performPhaseEntry(state: GameState): void {
    switch (state.phase) {
        case "UNTAP":
            // CR 500.4 — "until its controller's next untap step"
            // effects expire as that controller's untap step BEGINS (Orcish
            // Farmer's land-type change) — this is CR 500.4's "as a step or
            // phase begins" expiry. Ticked BEFORE the untap proper so the
            // permanent is back to its printed characteristics for the rest
            // of the step. The tick is keyed to the UNTAP boundary + the
            // effect's controller via `tickDuration`; entries scoped to
            // other boundaries are untouched.
            tickAllDurations(state);
            untapStep(state);
            break;
        case "UPKEEP":
            // CR 500.4 — "until your next upkeep" effects expire as
            // the active player's upkeep BEGINS (Xenic Poltergeist's
            // animation) — this is CR 500.4's "as a step or phase begins"
            // expiry. The tick is keyed to the UPKEEP boundary + the
            // effect's controller via `tickDuration`; entries scoped to
            // end-of-turn / end-of-combat are left untouched here.
            tickAllDurations(state);
            // Same CR 500.4 boundary for a play-from-exile permission granted
            // "until the beginning of your next upkeep" (Elkin Bottle).
            expireUntilYourNextUpkeepExileGrants(state);
            // CR 502.2 / 603.7d — "at the beginning of the next turn's upkeep"
            // delayed triggers (Ice Age cantrips: Blessed Wine, Heal, Flare, …)
            // fire on ENTRY of the very next upkeep regardless of whose turn it
            // is. They carry no `targetPlayerId`, so a single fire dequeues each
            // one exactly once at the first upkeep reached after scheduling.
            fireDelayedTriggers(state, "next-upkeep");
            fireDelayedTriggers(state, "each-own-upkeep");
            break;
        case "DRAW":
            drawStep(state);
            // CR 121.1 / 603.2 — the turn-based draw emits CARD_DRAWN; scan it
            // here so "when you draw a card" triggers (Fasting) reach the stack
            // before priority. No-op when no card was drawn (turn 1 / skipped /
            // suspended on a draw-look choice).
            processPendingActionTriggers(state);
            // CR 504.2 — "at the beginning of the draw step" delayed triggers
            // (Nafs Asp's pay-or-lose-life) fire for the active player.
            fireDelayedTriggers(state, "next-draw-step");
            break;
        case "DECLARE_ATTACKERS":
            state.combat = {
                attackerIds: [],
                confirmed: false,
                blockerAssignments: {},
                blockersConfirmed: false,
            };
            break;
        case "DECLARE_BLOCKERS": {
            // Camouflage (ADR 0012) locks the forced pile blocks into
            // `blockerAssignments` at the spell's resolution (DECLARE_ATTACKERS),
            // and replaces this step entirely — so do NOT reset the assignments;
            // the auto-confirm below declares them with no blocker prompt
            // (the step still opens its own priority round — CR 117.3a).
            if (state.combat && !state.blocksPredeterminedThisCombat) {
                state.combat.blockerAssignments = {};
                state.combat.blockedAttackerIds = undefined;
                state.combat.pendingBlockerId = undefined;
                state.combat.blockersConfirmed = false;
            }
            break;
        }
        case "FIRST_STRIKE_DAMAGE":
        case "COMBAT_DAMAGE": {
            if (state.combat && state.combat.attackerIds.length > 0) {
                const kind: DamageKind =
                    state.phase === "FIRST_STRIKE_DAMAGE"
                        ? "first-strike"
                        : "regular";
                const graph = getEffectiveBlockGraph(state);
                const manualSources = getManualAssignmentSourceIds(
                    state,
                    kind,
                    graph
                );
                if (manualSources.length > 0) {
                    // Pre-fill default assignments and wait for the assigners.
                    state.combat.damageAssignments =
                        buildDefaultDamageAssignments(state, kind);
                    state.combat.damageConfirmed = false;
                    // CR 702.22j-k: compute who assigns each multi-target
                    // source. Normally the source's controller; banding shifts
                    // it to the controller of the banding creature(s) opposite.
                    const assignerIds: Record<string, string> = {};
                    for (let i = 0; i < manualSources.length; i++) {
                        const sourceId = manualSources[i];
                        const source = findPermanent(state, sourceId);
                        if (!source) continue;
                        const targets =
                            graph.blockersByAttacker[sourceId] ??
                            graph.attackersByBlocker[sourceId] ??
                            [];
                        assignerIds[sourceId] = getDamageAssignerId(
                            state,
                            source,
                            targets
                        );
                    }
                    state.combat.damageAssignerIds = assignerIds;
                    state.combat.damageAssignmentConfirmedBy = [];
                } else {
                    // All auto: apply immediately. Clear any per-source assigner
                    // state left from a prior (first-strike) damage step.
                    state.combat.damageAssignerIds = undefined;
                    state.combat.damageAssignmentConfirmedBy = undefined;
                    dealCombatDamageStep(
                        state,
                        buildAutoDamageAssignments(state, kind),
                        kind
                    );
                }
            }
            break;
        }
        case "PRECOMBAT_MAIN":
            // CR 715.3c (ADR 0078) — "As a player's precombat main phase
            // begins, that player puts a lore counter on each Saga they
            // control with one or more chapter abilities. This turn-based
            // action doesn't use the stack." Precombat main ONLY, active
            // player ONLY, and gated on having at least one EFFECTIVE chapter
            // ability — a Saga under Blood Moon / Humility stops advancing
            // (and, by the matching gate on the CR 715.4 SBA, is not
            // sacrificed either). Runs before the delayed-trigger fire below
            // so the chapter triggers it raises reach the stack in the same
            // batch, exactly as the DRAW case handles its turn-based draw.
            advanceSagasAtPrecombatMain(state);
            // CR 603.2 — put the chapter triggers the counter placement fired
            // on the stack before any player receives priority.
            processPendingActionTriggers(state);
            fireDelayedTriggers(state, "next-main-phase");
            // CR 702.192a — "at the beginning of each of your precombat main
            // phases": precombat only, the controller's own (`targetPlayerId`).
            fireDelayedTriggers(state, "each-own-precombat-main");
            break;
        case "POSTCOMBAT_MAIN":
            // CR 505 / 603.7 — "at the beginning of your next main phase"
            // delayed triggers (Mana Drain) fire on ENTRY of the controller's
            // next main phase. Main phases only occur on a player's own turn,
            // so the `targetPlayerId === activePlayerId` gate in
            // `fireDelayedTriggers` restricts firing to the scheduling player's
            // turn. Because the trigger is scheduled at spell resolution and a
            // single fire dequeues it, "next" is satisfied: the immediate next
            // main phase the controller reaches consumes it.
            fireDelayedTriggers(state, "next-main-phase");
            break;
        case "END_OF_COMBAT": {
            // CR 511.1 — "at the beginning of the end of combat step" delayed
            // triggers fire on ENTRY. The combat teardown (clearing
            // isAttacking/isBlocking, ending the combat, "until end of combat"
            // effects) is deliberately NOT done here: per CR 511.2 attackers
            // and blockers remain attacking/blocking until the step *ends*, so
            // abilities that target an attacking creature during END_OF_COMBAT
            // (e.g. Desert) stay legal. That teardown runs in `endCombatStep`,
            // invoked on phase EXIT from `advancePhase`.
            fireDelayedTriggers(state, "next-end-of-combat");
            break;
        }
        case "END_STEP": {
            fireDelayedTriggers(state, "next-end-step");
            // CR 603.7 / 513.1 (issue #3812) — "at the beginning of the end
            // step of that player's next turn": gated to that player's turn
            // and to a turn after the one the trigger was created on.
            fireDelayedTriggers(state, "player-next-turn-end-step");
            // CR 726.2 (issue #1199) — "At the beginning of the monarch's end
            // step, that player draws a card". This is one of the two inherent
            // monarch triggered abilities (no source, controlled by the game /
            // the current monarch, CR 113.8) and it USES THE STACK: both
            // players get priority and may respond before it resolves. Only
            // fires on THAT player's own end step (a non-monarch's end step is
            // a no-op). Pushed as a source-less inline-body triggered ability
            // pinned to the monarch; it resolves through the unified draw seam
            // (draw replacements still apply). Mirrors `fireDelayedTriggers`'
            // priority hand-off. (The sibling CR 726.2 combat-damage steal
            // remains an immediate hook in `applyOneCombatDamage`.)
            if (state.monarchId && state.monarchId === state.activePlayerId) {
                state.stack.push(
                    buildMonarchDrawStackItem(state, state.monarchId)
                );
                state.priorityPlayerId = state.activePlayerId;
                state.passCount = 0;
            }
            break;
        }
        case "CLEANUP":
            // CR 514.1 runs first: if the active player's hand exceeds their
            // maximum hand size, they discard down to it before any of the
            // 514.2 turn-based actions fire. The discard requires interactive
            // input, so the step may suspend on a `discard-hand` PendingChoice
            // here — `finalizeCleanup` runs out of the commit handler when the
            // discards land.
            if (tryEnqueueCleanupDiscard(state)) break;
            finalizeCleanup(state);
            // CR 514.3a — "the game checks to see if any state-based actions
            // would be performed and/or any triggered abilities are waiting to
            // be put onto the stack (including those that trigger 'at the
            // beginning of the next cleanup step')". Fired AFTER the 514.1
            // discard and the 514.2 turn-based actions, matching the rule's own
            // ordering — and, critically, after `finalizeCleanup`'s watch purge,
            // which lists only the "this turn" instance watches and therefore
            // leaves `next-cleanup-step` instances intact for this very fire.
            {
                const stackBefore = state.stack.length;
                fireDelayedTriggers(state, "next-cleanup-step");
                openCleanupPriorityWindow(state, stackBefore);
            }
            break;
    }
}

/** CR 514.3 / 514.3a — open the cleanup step's ONE priority window.
 *
 *  CR 514.3: "Normally, no player receives priority during the cleanup step, so
 *  no spells can be cast and no abilities can be activated. However, this rule
 *  is subject to the following exception:" — CR 514.3a: "…those triggered
 *  abilities are put on the stack, then the active player gets priority.
 *  Players may cast spells and activate abilities. Once the stack is empty and
 *  all players pass in succession, another cleanup step begins."
 *
 *  `stackBefore` is the stack height sampled before the caller put this
 *  cleanup step's triggers on it. Returns true when something landed (or is
 *  held off-stack awaiting a CR 603.3b ordering choice) and CLEANUP must
 *  therefore STAY open: the `pendingExtraCleanupStep` flag it sets is read by
 *  `advancePhase` twice — to suppress the auto-phase recursion that would
 *  otherwise discard the priority window in the same tick, and, when the window
 *  eventually closes, to re-enter CLEANUP rather than end the turn. Returns
 *  false when nothing triggered, leaving cleanup priority-less and single. */
function openCleanupPriorityWindow(
    state: GameState,
    stackBefore: number
): boolean {
    const landed = state.stack.length > stackBefore;
    // CR 603.3b (ADR 0058) — a same-controller batch needing an explicit order
    // is held OFF the stack in `pendingTriggerBatch` until the ordering choice
    // commits. Nothing is on the stack yet, but the window is just as owed.
    const heldOffStack = !!state.pendingTriggerBatch;
    if (!landed && !heldOffStack) return false;
    state.pendingExtraCleanupStep = true;
    // A suspended placement (ordering batch, or CR 603.3d trigger targeting)
    // has already parked priority on the chooser — do not steal it back; the
    // active player receives priority when that choice commits.
    if (heldOffStack || state.pendingTarget) return true;
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    return true;
}

/** Returns the effective maximum hand size for a player (CR 402.2). The
 *  default is `MAX_HAND_SIZE` (7); the value is mutated by two channels:
 *
 *  - `player.maxHandSizeOverride` — player-scoped override (Vanguard-style
 *    effects that don't live on a battlefield permanent).
 *  - Any `StaticHandSizeOverride` (`kind: "hand-size-override"`) on a
 *    permanent the player controls — Library of Leng / Reliquary Tower
 *    grants "unlimited" while in play, Spellbook-style cards set a numeric
 *    value.
 *
 *  Merge semantics: `"unlimited"` always wins. Among numeric overrides the
 *  largest is taken (most permissive). Absent any override, the default
 *  cap applies. No state mutation — the cap is recomputed on every CLEANUP
 *  entry, so multiple copies / mid-turn enter-and-leave events need no
 *  bookkeeping. */
export function effectiveMaxHandSize(
    player: PlayerState,
    state?: GameState
): number {
    let bestNumeric: number | null = null;
    let unlimited = false;

    const consider = (v: number | "unlimited" | undefined): boolean => {
        if (v === undefined) return false;
        if (v === "unlimited") {
            unlimited = true;
            return true;
        }
        if (bestNumeric === null || v > bestNumeric) bestNumeric = v;
        return false;
    };

    if (consider(player.maxHandSizeOverride)) {
        return Infinity;
    }

    // Default-scoped overrides on the player's own permanents (Library of Leng,
    // Reliquary Tower) apply to their controller.
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const def = liveStaticDefinition(card);
        const effectList = def?.staticEffects ?? [];
        for (let j = 0; j < effectList.length; j++) {
            const effect = effectList[j];
            if (effect.kind !== "hand-size-override") continue;
            // `chosen-player` overrides are read from every battlefield below;
            // skip them here so a Cursed Rack the player controls doesn't cap
            // its own controller.
            if (effect.appliesTo === "chosen-player") continue;
            if (consider(effect.value)) return Infinity;
        }
    }

    // Overrides aimed past the controller live on a permanent ANY player may
    // control: a chosen-player override (Cursed Rack) caps the instance's
    // stored `chosenPlayerId`; an each-player override ("Players have no
    // maximum hand size", CR 402.2) reaches every player — the player's own
    // permanents were already read above, so only the other battlefields are
    // scanned for it.
    if (state) {
        const ownerList = state.players;
        for (let i = 0; i < ownerList.length; i++) {
            const owner = ownerList[i];
            const othersBattlefield = owner.id !== player.id;
            const cardList2 = owner.battlefield;
            for (let j = 0; j < cardList2.length; j++) {
                const card = cardList2[j];
                const chosen = card.chosenPlayerId === player.id;
                if (!chosen && !othersBattlefield) continue;
                const def = liveStaticDefinition(card);
                const effectList2 = def?.staticEffects ?? [];
                for (let k = 0; k < effectList2.length; k++) {
                    const effect = effectList2[k];
                    if (effect.kind !== "hand-size-override") continue;
                    const reaches =
                        effect.appliesTo === "chosen-player"
                            ? chosen
                            : effect.appliesTo === "each-player" &&
                              othersBattlefield;
                    if (!reaches) continue;
                    if (consider(effect.value)) return Infinity;
                }
            }
        }
    }

    // CR 114 (issue #2385) — command-zone emblem sources of a hand-size
    // override (Tamiyo, Seasoned Scholar's ultimate: "You get an emblem with
    // 'You have no maximum hand size.'"). Mirrors the battlefield-permanent
    // scan above; only the emblem's OWNER is affected (CR 114.3 "you") — no
    // shipped emblem uses the `chosen-player` shape, so only the default
    // scope is read here.
    if (state) {
        const emblemList = state.emblems ?? [];
        for (let i = 0; i < emblemList.length; i++) {
            const emblem = emblemList[i];
            if (emblem.ownerId !== player.id) continue;
            const def = tryGetEmblemDefinition(emblem.emblemId);
            const effectList3 = def?.staticEffects ?? [];
            for (let j = 0; j < effectList3.length; j++) {
                const effect = effectList3[j];
                if (effect.kind !== "hand-size-override") continue;
                if (effect.appliesTo === "chosen-player") continue;
                if (consider(effect.value)) return Infinity;
            }
        }
    }

    if (unlimited) return Infinity;
    return bestNumeric ?? MAX_HAND_SIZE;
}

/** CR 514.1 — at CLEANUP, if the active player has more cards in hand than
 *  their maximum hand size, they discard down to it. The chooser selects
 *  which cards; the engine suspends on a `discard-hand` PendingChoice
 *  (`stackItemId: ""` — the same phase-level sentinel used by `untap-pick`).
 *  Returns true when a discard prompt was enqueued (caller must NOT run
 *  514.2 yet — wait for the commit handler), false when no discard is
 *  required and CLEANUP can continue immediately. */
function tryEnqueueCleanupDiscard(state: GameState): boolean {
    const active = getPlayer(state, state.activePlayerId);
    const max = effectiveMaxHandSize(active, state);
    const excess = active.hand.length - max;
    if (excess <= 0) return false;
    state.pendingChoices = state.pendingChoices ?? [];
    state.pendingChoices.push({
        stackItemId: "",
        step: 0,
        choiceId: `cleanup-discard-${state.activePlayerId}`,
        playerId: state.activePlayerId,
        zoneOwnerId: state.activePlayerId,
        kind: "discard-hand",
        zone: "hand",
        count: excess,
        prompt:
            excess === 1
                ? "Discard a card (hand size)"
                : `Discard ${excess} cards (hand size)`,
    });
    state.pendingCleanupDiscard = { playerId: state.activePlayerId };
    state.priorityPlayerId = state.activePlayerId;
    return true;
}

/** Commits a CR 514.1 cleanup-discard `PendingChoice`: moves each selected
 *  card out of the chooser's hand (honoring discard replacement effects
 *  like Library of Leng, CR 614), clears the suspension marker, runs the
 *  remainder of CLEANUP (CR 514.2 — damage wipe, "until end of turn"
 *  expiry), then leaves CLEANUP via the normal auto-phase recursion. No-op
 *  if the head choice is not a cleanup discard.
 *
 *  CR 616.1 (ADR 0190, issue #11884) — the discard is a unit of work for the
 *  replacement-order seam. Each discarded card is a discard event and a
 *  graveyard-bound event its owner may owe a choice on (Library of Leng
 *  beside Dodecapod, Rest in Peace beside Blightsteel Colossus): when two
 *  such effects are up, the discard is probed on a clone first, and an open
 *  choice suspends it before any card leaves the hand. The picked cards wait
 *  on `pendingCleanupDiscard.selectedIds`, and the answer resumes the discard
 *  (`resumeCleanupDiscard`). */
export function finalizeCleanupDiscard(
    state: GameState,
    selectedIds: string[]
): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (
        !head ||
        head.kind !== "discard-hand" ||
        head.stackItemId !== "" ||
        !state.pendingCleanupDiscard
    ) {
        return;
    }
    // ADR 0026 (revised): the cleanup discard (CR 514.1) does NOT clear a
    // non-owner knower's knowledge of the remaining hand. Discarded cards go to
    // the public graveyard and knowledge is per-instance, so every card left in
    // hand stays identifiable to any prior knower. Only a genuine uncertainty
    // event (shuffle / hidden return to library) revokes hand knowledge.
    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;
    state.pendingCleanupDiscard = {
        playerId: state.pendingCleanupDiscard.playerId,
        selectedIds: [...selectedIds],
    };
    resumeCleanupDiscard(state);
}

/** Runs the CR 514.1 cleanup discard whose cards wait on
 *  `pendingCleanupDiscard.selectedIds` — or suspends it on a replacement-order
 *  choice the probe found, before any card moves — then the rest of the
 *  cleanup step. Entered from `finalizeCleanupDiscard`, and again from
 *  `applyReplacementOrderSubmit` once every choice it suspended on is
 *  answered: the re-run reads the answers back, or suspends on a CR 616.1f
 *  round they opened. */
export function resumeCleanupDiscard(state: GameState): void {
    const pending = state.pendingCleanupDiscard;
    if (pending === undefined) return;
    const selectedIds = pending.selectedIds ?? [];
    if (
        rewriteReplacementChoicePossible(state) ||
        subjectReplacementChoicePossible(state)
    ) {
        const requests = probeReplacementOrderChoices(state, (probe) =>
            discardCleanupCards(probe, pending.playerId, selectedIds)
        );
        if (requests.length > 0) {
            enqueueReplacementOrderChoices(state, requests, "cleanup-discard");
            return;
        }
        withReplacementChoiceSession(state, false, () =>
            discardCleanupCards(state, pending.playerId, selectedIds)
        );
    } else {
        discardCleanupCards(state, pending.playerId, selectedIds);
    }
    state.pendingCleanupDiscard = undefined;
    completeCleanupAfterDiscard(state);
}

/** CR 514.1 — moves each selected card out of `playerId`'s hand. */
function discardCleanupCards(
    state: GameState,
    playerId: string,
    selectedIds: readonly string[]
): void {
    const player = getPlayer(state, playerId);
    // issue #3242 (CR 603.2c) — the cleanup discard is one event: several cards
    // a discard replacement sends to the library are ONE library-entry event.
    withCardsPutIntoLibraryBatch(state, () => {
        for (let i = 0; i < selectedIds.length; i++) {
            const cardInstanceId = selectedIds[i];
            // Defense-in-depth: a discard replacement (Library of Leng) earlier
            // in the loop could in principle have routed an id away from hand
            // before the loop reaches it. `findIndex === -1` makes the second
            // pick a silent no-op rather than a throw — matches the SpellContext
            // `discardCard` contract used by Disrupting Scepter / discardAtRandom.
            const idx = player.hand.findIndex((c) => c.id === cardInstanceId);
            if (idx === -1) continue;
            // CR 614 discard replacement (Library of Leng) runs inside
            // discardToGraveyard; a real discard emits CARD_DISCARDED (CR 701.9).
            // CR 514.1 — a turn-based action, not an effect (issue #3814).
            discardToGraveyard(state, player.id, cardInstanceId, {
                kind: "turn-based-action",
            });
        }
    });
}

/** CR 514.2 / 514.3 — the rest of the cleanup step once its hand-size
 *  discard has landed. */
function completeCleanupAfterDiscard(state: GameState): void {
    // CR 514.2 — runs only after the discard lands.
    finalizeCleanup(state);

    // CR 514.3 — normally no player receives priority during the cleanup step,
    // but if a turn-based action from 514.1 (here: discarding a card with
    // Madness, whose replacement exiles it and whose reflexive ability triggers)
    // put a triggered ability on the stack, the active player receives priority,
    // players get priority as normal, and a NEW cleanup step begins afterward.
    // Collect any such trigger off the CARD_DISCARDED events the discard emitted;
    // if one landed, hand the active player priority and stay in CLEANUP so the
    // owner gets a real window to cast the madness card (the iconic "discard the
    // extra Rootwalla to hand size, cast it for {0}" line, CR 702.35a).
    const stackBefore = state.stack.length;
    // CR 514.3a — the same check also puts the delayed triggers that trigger
    // "at the beginning of the next cleanup step" on the stack. Fired here too,
    // not only in the non-discard CLEANUP arm, so a hand-size discard cannot
    // swallow the boundary: `performPhaseEntry` bailed out of CLEANUP the
    // moment it enqueued the discard prompt, and this commit handler is the
    // ONLY continuation of that suspended step.
    fireDelayedTriggers(state, "next-cleanup-step");
    const cleanupEvents = flushPendingEvents(state);
    const cleanupTriggers =
        cleanupEvents.length > 0 ? collectTriggers(state, cleanupEvents) : [];
    // CR 603.3b (ADR 0058) — LANDED: hand the active player priority and stay in
    // CLEANUP so the owner gets a real window (CR 514.3). SUSPENDED (a rare
    // two-Madness-discard ordering): the helper parked priority on the chooser;
    // stay in CLEANUP until the ordered batch lands.
    placeTriggersOnStack(state, cleanupTriggers);
    if (openCleanupPriorityWindow(state, stackBefore)) {
        // The suspended branch owes an ordering/targeting choice, not a pass —
        // draining auto-passes there would act on the chooser's parked priority.
        if (!state.pendingTriggerBatch && !state.pendingTarget) {
            drainAutoPasses(state);
        }
        return;
    }

    // CLEANUP is an auto-phase. Leaving it lands at the next turn's UNTAP →
    // UPKEEP via the normal auto-phase recursion (CR 500.1). Drain any
    // auto-pass left on the new active player so priority settles correctly.
    advancePhase(state);
    drainAutoPasses(state);
}

/** CR 514.2 — true iff THIS turn's cleanup step revokes `card`'s
 *  play-from-exile grant: the one predicate the cleanup sweep applies, and the
 *  one the Bot's evaluation reads to tell a grant that lapses tonight from one
 *  that persists.
 *
 *  Two upper bounds (issue #3235). The absolute one counts GLOBAL turns ("this
 *  turn", "until your next end step"); the own-turn one counts the GRANTEE's
 *  own `turnsTaken` ("until the end of YOUR next turn"), because extra turns
 *  (CR 500.7) break the alternation an absolute stamp needs. A card carries at
 *  most one; a card carrying neither is an open-ended grant (Ice Cauldron "as
 *  long as it remains exiled", Robber of the Rich while-source-lives) and
 *  never lapses here. */
export function exileGrantLapsesAtCleanup(
    state: Pick<GameState, "turn" | "players">,
    card: Pick<
        CardInstanceState,
        | "castableFromExileBy"
        | "castableFromExileUntilTurn"
        | "castableFromExileUntilOwnTurn"
    >
): boolean {
    if (
        card.castableFromExileUntilTurn !== undefined &&
        state.turn >= card.castableFromExileUntilTurn
    ) {
        return true;
    }
    if (
        card.castableFromExileUntilOwnTurn === undefined ||
        card.castableFromExileBy === undefined
    ) {
        return false;
    }
    const grantee = state.players.find(
        (q) => q.id === card.castableFromExileBy
    );
    return (
        grantee !== undefined &&
        (grantee.turnsTaken ?? 0) >= card.castableFromExileUntilOwnTurn
    );
}

/** CR 514.2 / 500.4 — revoke a card's play-from-exile grant and
 *  every rider that shares its window, while the card stays exiled. Shared by
 *  the cleanup sweep (`finalizeCleanup`) and the upkeep-entry sweep
 *  (`expireUntilYourNextUpkeepExileGrants`), so the two expiry boundaries can
 *  never drift apart on which riders they clear. */
function revokeExilePlayGrant(card: CardInstanceState): void {
    delete card.castableFromExileBy;
    delete card.castableFromExileUntilTurn;
    delete card.castableFromExileUntilOwnTurn;
    delete card.castableFromExileUntilOwnUpkeep;
    // CR 702.185a/b (issue #1268) — the LOWER bound rides the same permission
    // the impulse sweep is revoking here.
    delete card.castableFromExileFromTurn;
    delete card.castableFromExileFromOwnTurn;
    // CR 702.170d / 702.143a / 702.185a — a card's own designation survives
    // this sweep: it is no part of any grant, and the permission it
    // derives lasts while the card stays exiled.
    // issue #1156 — the free-cast waiver (Dauthi Voidwalker) rides
    // the same turn-scoped window; expires together.
    delete card.castFromExileWithoutPayingManaCost;
    // CR 716.3d — the SEVENTH sibling, cleared in the SAME permission
    // window as the six above. Left standing it is durable and
    // zone-independent: a card exiled by its own Adventure, cast from
    // exile and later bounced would refuse the Adventure from HAND for
    // the rest of the game (PR #3302 review finding 3).
    delete card.castFromExileNotAsAdventure;
    // CR 305.9 (issue #1689) — the land-inclusive marker rides
    // the same turn-scoped window; expires together.
    delete card.castableFromExileIncludesLand;
    // CR 609.4b (issue #2890) — the "spend mana as though any
    // color/type" marker rides the SAME permission window; consumed
    // together, so a stale one can never outlive its grant.
    delete card.castFromExileManaSubstitution;
    // CR 601.2f (issue #2383) — the object-scoped cost tax rides
    // the SAME permission window; expires together.
    delete card.castFromExileCostIncrease;
    // CR 118.9 — the grant's stated alternative cost rides the same window.
    delete card.castFromExileAlternativeCost;
    // CR 611.2b (issue #7295) — the permission's board condition rides the
    // same window; cleared with it.
    delete card.castableFromExileCondition;
}

/** CR 500.4 (issue #2108) — "until the beginning of your next
 *  upkeep" play-from-exile grants (Elkin Bottle) expire as the GRANTEE's
 *  upkeep begins: the active player's own turn count has reached the stamped
 *  `castableFromExileUntilOwnUpkeep`. An opponent's upkeep never revokes it —
 *  the window spans their whole turn. */
function expireUntilYourNextUpkeepExileGrants(state: GameState): void {
    const active = state.players.find((p) => p.id === state.activePlayerId);
    if (!active) return;
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const cardList = p.exile;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (
                card.castableFromExileUntilOwnUpkeep !== undefined &&
                card.castableFromExileBy === active.id &&
                (active.turnsTaken ?? 0) >= card.castableFromExileUntilOwnUpkeep
            ) {
                revokeExilePlayGrant(card);
            }
        }
    }
}

/** CR 514.2 — runs after the (possibly empty) 514.1 discard. Exported so
 *  the commit handler in `game.ts` can resume CLEANUP after the discards
 *  land. "Until end of turn" effects expire, marked damage is removed from
 *  every permanent, and turn-scoped combat flags are cleared.
 *
 *  **RUNS MORE THAN ONCE PER TURN.** CR 514.3a can start an additional cleanup
 *  step ("Once the stack is empty and all players pass in succession, another
 *  cleanup step begins"), and that step re-runs the real CR 514.2 turn-based
 *  actions through `performPhaseEntry` — so every statement in this function
 *  must be safe to repeat. In a real game repetition is free: removing damage
 *  that is already gone and ending "until end of turn" effects that already
 *  ended are no-ops. The whole body below was audited against that bar:
 *
 *  - Every per-permanent clause clears a field to `undefined` (or `delete`s
 *    it) under an `if (defined)` guard — idempotent by construction.
 *  - The exile / graveyard cast-permission sweeps and the Flashback-grant
 *    sweep `delete` keys — idempotent.
 *  - The `delayedTriggers` purge filters by `timing` — filtering an already
 *    filtered list is a fixpoint.
 *  - `tickAllDurations` does two things. Clearing the turn-scoped GLOBAL flags
 *    (`landManaRidersThisTurn`, `preventAllCombatDamageThisTurn`, the cast and
 *    activation locks) is idempotent and re-runs on the repeat step — it has
 *    to, since an instant cast in the 514.3a window can arm one. Ticking the
 *    parametric DURATIONS is not: a `Duration` counts boundaries as a proxy
 *    for turns, so a second tick in one turn ends an "until end of your next
 *    turn" grant a full turn early. Only that half is suppressed, through
 *    `DurationTickView.boundaryAlreadyCounted`.
 *  - The `attackedDuringLastTurn` roll-forward is a SNAPSHOT of
 *    `hasAttackedThisTurn`, which the same pass then clears. A second pass
 *    would read the cleared flag and wipe the snapshot to `undefined` for
 *    every creature the active player controls (read by Giant Turtle's self
 *    attack-restriction and by Halls of Mist), so it is gated too.
 *
 *  Both gates key off {@link GameState.cleanupBookkeepingTurn} — the turn
 *  number rather than an "is this a repeat" flag, so they are correct no
 *  matter which entry point resumed CLEANUP: `performPhaseEntry` directly, or
 *  `finalizeCleanupDiscard` continuing a step that suspended on a CR 514.1
 *  discard prompt across a mutation boundary.
 *
 *  Anything added here later must be classified the same way: repeatable CR
 *  514.2 turn-based action, or once-per-turn bookkeeping behind the gate. */
export function finalizeCleanup(state: GameState): void {
    const firstCleanupStepThisTurn =
        state.cleanupBookkeepingTurn !== state.turn;

    // CR 514.2 — "until end of turn" effects end at the cleanup step. Called
    // unconditionally so the turn-scoped GLOBAL flag clears re-run on a repeat
    // step; it reads `cleanupBookkeepingTurn` itself and suppresses only the
    // per-duration tick there (see the doc comment).
    tickAllDurations(state);
    // CR 514.2 — marked damage is removed from all permanents, and
    // turn-scoped combat flags are cleared.
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const cardList = p.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            // CR 508.1 / 514.2 — roll the per-creature attack history forward
            // for the player whose turn is ENDING. `attackedDuringLastTurn`
            // becomes whether this creature attacked during this just-ending
            // turn, snapshotted BEFORE `hasAttackedThisTurn` is cleared below.
            // Only the active player's creatures are updated, so the flag
            // always reflects the controller's most recent PRIOR turn — read
            // by the self attack-restriction predicate (Giant Turtle, LEG) and
            // by Halls of Mist (ICE).
            // Once per turn (CR 514.3a): the snapshot reads a flag this same
            // pass clears, so an additional cleanup step would re-snapshot the
            // already-cleared flag and wipe the history to `undefined`.
            if (firstCleanupStepThisTurn && p.id === state.activePlayerId) {
                card.attackedDuringLastTurn = card.hasAttackedThisTurn
                    ? true
                    : undefined;
            }
            // CR 514.2 — every optional field the Card Field Lifecycle table
            // declares `reset: turn` ends here (issue #4453): marked damage
            // and the deathtouch mark (CR 702.2b), the attack / block history,
            // the turn-scoped combat restrictions and permissions (CR 508.1a /
            // 508.1d / 509.1b), unused regeneration shields (CR 701.19a) and
            // the "can't be regenerated" lock (CR 701.19c), the exile-on-death
            // rider (CR 614.1a) and the damage lock (issue #2231). The row is
            // the ONE place the scope is declared.
            clearCardFieldsAt(card, "turn");
        }
    }
    // CR 514.2 — "all damage marked on permanents (including phased-out
    // permanents) is removed". The rest of the row's `turn` scope ends with it:
    // nothing it holds outlives the turn, phased out or not.
    const cardList2 = phasedOutPermanents(state);
    for (let i = 0; i < cardList2.length; i++) {
        const card = cardList2[i];
        clearCardFieldsAt(card, "turn");
    }

    // CR 514 / 608.2h (ADR 0086) — prune the last-known copiable-values store
    // on a TWO-TURN window. It covers every referent that exists TODAY: a
    // trigger already on the stack resolves before the turn ends, and the
    // longest-lived scheduled one is a delayed trigger — "at the beginning of
    // the next end step" fires by turn N+1 and "at the beginning of your next
    // upkeep" by turn N+2's upkeep, both strictly BEFORE this cleanup. Row
    // growth is therefore bounded by two turns of departures rather than by
    // the game (row size is the Convex cost driver, PRD #1776) — though NOT
    // within a turn: a sacrifice loop writes one entry per dead token.
    //
    // It is a window, not a proof, and the margin is zero. `state.extraTurns`
    // and `skipNextTurn` both push "your next upkeep" past N+2, and the
    // `leaves-battlefield-indefinite` / `until-next-turn-creature-attacks-you`
    // timings carry no turn bound at all. Nothing is broken by that today
    // because no delayed-trigger BODY contains a `createTokenCopy` naming its
    // own source — the only consumer of this store. The day one does, this
    // prune owes a reachability check against `state.delayedTriggers` instead
    // of a turn count.
    //
    // A repeatable CR 514.2-shaped sweep, not once-per-turn bookkeeping: it
    // filters by an absolute turn number, so the extra cleanup step CR 514.3a
    // can start re-runs it as a fixpoint (see this function's doc).
    if (state.lastKnownCopiable) {
        const entries2 = Object.entries(state.lastKnownCopiable);
        for (let i = 0; i < entries2.length; i++) {
            const [id, entry] = entries2[i];
            if (entry.turn <= state.turn - 2) {
                delete state.lastKnownCopiable[id];
            }
        }
        if (Object.keys(state.lastKnownCopiable).length === 0) {
            state.lastKnownCopiable = undefined;
        }
    }
    // CR 514.2 / 608.2g — a turn-scoped "play that card from exile this turn"
    // impulse grant (Headliner Scarlett, Expressive Iteration) expires at the
    // cleanup step: the card stays exiled but is no longer playable. Revoke it
    // once the current turn has reached the marked expiry turn. Open-ended
    // grants (no `castableFromExileUntilTurn` — Ice Cauldron "as long as it
    // remains exiled"; Robber of the Rich while-source-lives) are untouched.
    const pList2 = state.players;
    for (let i = 0; i < pList2.length; i++) {
        const p = pList2[i];
        const cardList3 = p.exile;
        for (let j = 0; j < cardList3.length; j++) {
            const card = cardList3[j];
            if (exileGrantLapsesAtCleanup(state, card)) {
                revokeExilePlayGrant(card);
            }
        }
    }

    // CR 514.2 / 608.2g (issue #1344) — a turn-scoped, per-card graveyard-
    // cast grant (Malcolm, Alluring Scoundrel) expires at the cleanup step,
    // mirroring the exile impulse-window sweep above. The card stays in the
    // graveyard but is no longer castable from there. Open-ended grants (no
    // `castableFromGraveyardUntilTurn`) are untouched — no shipped card uses
    // that shape yet, but the sweep already handles it correctly by symmetry
    // with the exile primitive.
    const pList3 = state.players;
    for (let i = 0; i < pList3.length; i++) {
        const p = pList3[i];
        const cardList4 = p.graveyard;
        for (let j = 0; j < cardList4.length; j++) {
            const card = cardList4[j];
            if (
                card.castableFromGraveyardUntilTurn !== undefined &&
                state.turn >= card.castableFromGraveyardUntilTurn
            ) {
                delete card.castableFromGraveyardBy;
                delete card.castableFromGraveyardUntilTurn;
                delete card.castableFromGraveyardIncludesLand;
                delete card.castFromGraveyardWithoutPayingManaCost;
                // CR 614.1a — the rider binds a cast made under this grant
                // only.
                delete card.castFromGraveyardExilesOnResolve;
            }
        }
    }

    // CR 702.34 / 514.2 — an instance-level Flashback grant (Snapcaster Mage:
    // "gains flashback until end of turn") expires at the cleanup step. The
    // granted card stays in the graveyard but is no longer castable from there.
    const pList4 = state.players;
    for (let i = 0; i < pList4.length; i++) {
        const p = pList4[i];
        const cardList5 = p.graveyard;
        for (let j = 0; j < cardList5.length; j++) {
            const card = cardList5[j];
            if (card.grantedFlashback !== undefined) {
                delete card.grantedFlashback;
            }
        }
    }

    // CR 603.7b / 514.2 — an instance leave-watch delayed trigger
    // ("when that creature leaves the battlefield THIS TURN, …") that never
    // fired expires here. Every `leaves-battlefield` instance is this-turn
    // scoped, so the whole class is purged at CLEANUP; the phase-boundary
    // timings are left untouched (they fire on a future step, not this turn).
    //
    // The purge encodes the "this turn" CLAUSE, not a general rule about
    // leave-watches: the INDEFINITE twin
    // `leaves-battlefield-indefinite` (earthbend N — "when it dies or is
    // exiled, return it to the battlefield tapped", no turn bound at all) is
    // deliberately NOT listed below, so it survives every CLEANUP and still
    // fires on a later turn. Keep the two timings distinct here — collapsing
    // them into one `startsWith("leaves-battlefield")` test would silently
    // re-bound the indefinite watch to this turn.
    // Same bound applies to `this-turn-creature-blocks` (CR 603.7b, Battle
    // Cry) and `this-turn-creature-deals-combat-damage-to-player` (CR 603.7b,
    // Forth Eorlingas!): unlike `leaves-battlefield`
    // both are REPEATING (never dequeued by firing, `triggers.ts`), so they
    // are purged here unconditionally regardless of how many times —
    // including zero — they fired this turn.
    // `attacks-unblocked` (CR 509.1h, Delif's Cone / Cube) is a THIS-TURN
    // instance watch like `leaves-battlefield` — single-shot, so what expires
    // here is a watch whose creature never attacked unblocked this turn.
    // `becomes-blocked-by` (CR 509.3d, Zombie Boa) is a
    // REPEATING this-turn instance watch — purged unconditionally, like
    // `this-turn-creature-blocks`; so is
    // `this-turn-watched-creature-deals-combat-damage` (CR 603.7b, Vigorous
    // Charge) and `this-turn-watched-creature-attacks-monarch` (CR 603.7b),
    // and `this-turn-damage-prevented-this-way` (CR 603.7b), which ends with
    // the shield it watches. So is `this-turn-whenever`, whatever its head.
    // An instance with `expiresAfterOwnTurn` ("until the end of your next
    // turn") ends at the cleanup of the turn that count names (CR 514.2).
    if (state.delayedTriggers?.length) {
        const kept = state.delayedTriggers.filter(
            (t) =>
                !delayedTriggerDurationEnded(state, t) &&
                t.timing !== "leaves-battlefield" &&
                t.timing !== "dies" &&
                t.timing !== "attacks-unblocked" &&
                t.timing !== "becomes-blocked-by" &&
                t.timing !== "this-turn-creature-blocks" &&
                t.timing !== "this-turn-watched-creature-deals-combat-damage" &&
                t.timing !== "this-turn-watched-creature-attacks-monarch" &&
                t.timing !== "this-turn-you-attack" &&
                t.timing !== "this-turn-whenever" &&
                t.timing !== "this-turn-next-instant-sorcery-cast" &&
                t.timing !== "this-turn-damage-prevented-this-way" &&
                t.timing !== "this-turn-creature-deals-combat-damage-to-player"
        );
        state.delayedTriggers = kept.length > 0 ? kept : undefined;
    }

    // CR 514.3a — record that this turn's cleanup bookkeeping has run, so an
    // additional cleanup step (and `finalizeCleanupDiscard` resuming one)
    // repeats the turn-based actions without re-running the two turn-keyed
    // steps. Stamped LAST so the gate above reads the pre-call value.
    state.cleanupBookkeepingTurn = state.turn;
}

/** The `GameState` keys whose value type admits `undefined` — every optional
 *  field, plus any required field explicitly declared `T | undefined`.
 *  Constrains {@link TURN_SCOPED_GLOBAL_FLAGS} so a key that CANNOT hold
 *  `undefined` is a compile error there rather than a runtime hole, and
 *  justifies the one cast in the clearing loop. The guarantee it buys is
 *  precisely "writing `undefined` to this key is type-legal" — not "this key
 *  is optional". */
type OptionalGameStateKey = {
    [K in keyof GameState]-?: undefined extends GameState[K] ? K : never;
}[keyof GameState];

/** CR 514.2 — every turn-scoped GLOBAL flag on `GameState`: a "this turn" /
 *  "until end of turn" effect modelled as a bare field instead of as a
 *  parametric {@link Duration}. All of them are cleared at the CLEANUP
 *  boundary and ONLY there.
 *
 *  This is a table rather than N hand-written `if`s because the gate is a
 *  CLASS invariant, not a per-flag choice, and writing it per flag is exactly
 *  how it drifted (issue #1864). `tickAllDurations` runs at FOUR boundaries
 *  (UNTAP, UPKEEP, CLEANUP and — the one that bites — `endCombatStep`, CR
 *  511.3: once per combat phase, on EVERY turn, because `skipEmptyCombat`
 *  auto-advances THROUGH the step, which still exits it). A
 *  flag cleared unconditionally there is gone before the postcombat main phase
 *  of the same turn, and gone before a second combat phase (CR 500.8). Eight
 *  of the entries below were written that way; four were live bugs whose
 *  riders vanished between the precombat and postcombat main phases, and every
 *  one of the eight already had a `state.ts` doc comment claiming "cleared at
 *  CLEANUP".
 *
 *  An effect that genuinely ends at END_OF_COMBAT does not belong here — and
 *  does not get a bespoke clear either: give it a `Duration` of
 *  `{ phase: "end-of-combat" }` and let `tickDuration` pick the boundary (CR
 *  511.2 / 500.5a). The #1864 audit of this function found no combat-scoped
 *  bare flag, which is why there is no second table to balance this one. */
const TURN_SCOPED_GLOBAL_FLAGS = [
    // CR 615 / 514.2 — Sacred Boon's prevention readback tally accumulates
    // through the combat-damage step and is read by the card's own
    // next-end-step delayed trigger at END_STEP, i.e. AFTER END_OF_COMBAT.
    "preventionTallies",
    // CR 615 / 514.2 — Fog / Tangle's blanket "prevent all combat damage that
    // would be dealt this turn". Read by `applyAllCombatDamage`, so it must
    // still apply in a second combat phase the same turn (CR 500.8).
    "preventAllCombatDamageThisTurn",
    // CR 615.12 / 514.2 (issue #3303) — Stomp's "Damage can't be prevented this
    // turn": a GAME-scoped override that must survive to a second combat phase
    // and to every post-combat burn spell of the same turn (CR 500.8).
    "damageUnpreventableThisTurn",
    // CR 615 / 510.1c / 514.2 — SOURCE-scoped prevention shields (Farrel's
    // Mantle, Falling Timber, Guard Dogs, Radiant Kavu, Rith's Charm). An
    // unconsumed shield is a "this turn" effect.
    "sourcePreventionShields",
    "recipientPreventionShields",
    // CR 614.6 / 514.2 — Kjeldoran Royal Guard redirects unblocked combat
    // damage "this turn", which spans every combat phase of that turn.
    "combatDamageRedirectToPermanent",
    // CR 601.3 / 514.2 (issue #1057) — Xantid Swarm's per-player "can't cast
    // spells this turn" lock ("no rule or effect prohibits that player from
    // casting it" — 601.3a is the clause that LIFTS a prohibition, not the one
    // that imposes it). The defending player still can't cast during the
    // postcombat main phase.
    "cannotCastSpellsThisTurn",
    // CR 611.2c / 514.2 — "Spells you control can't be countered this turn":
    // a counterspell cast in the postcombat main phase still meets it.
    "spellCounterImmunityThisTurn",
    // CR 611.2a / 514.2 — the unspent "next spell" grant, same boundary.
    "nextSpellCounterImmunityThisTurn",
    // CR 602.1 / 605.1a / 514.2 (issue #1124) — Abeyance's per-player "can't
    // activate non-mana abilities this turn" lock, same boundary as the cast
    // lock above.
    "cannotActivateAbilitiesThisTurn",
    // CR 305.1 / 101.2 / 514.2 (issue #2145) — Turf Wound's per-player "can't
    // play lands this turn" lock, same boundary as the locks above: it must
    // survive END_OF_COMBAT into the postcombat main phase.
    "cannotPlayLandsThisTurn",
    // CR 305.2 / 514.2 — Explore's "you may play an additional land this
    // turn": an unspent play must survive into the postcombat main phase.
    "extraLandDropsThisTurn",
    // CR 400.11b / 514.2 — "you may play a card you own from outside the
    // game this turn": an unspent play survives into the postcombat main.
    "outsideGamePlaysThisTurn",
    // CR 609.4b / 118.14 / 514.2 (issue #2890) — North Star's ONE-SHOT "for
    // one spell this turn, you may spend mana as though it were mana of any
    // type" grant. An UNSPENT grant is a "this turn" permission and must
    // survive END_OF_COMBAT: the player may still be holding it for a spell
    // they mean to cast in the postcombat main phase.
    "spellManaSubstitutionGrants",
    // CR 609.4b / 614.1a / 514.2 (issue #3811) — False Dawn's two "until end
    // of turn" effects: the spend-as-any-colour permission and the
    // production-colour replacement. Both must still apply to mana made and
    // spent in the POSTCOMBAT main phase.
    "manaSubstitutionGrantsThisTurn",
    "manaProductionColorThisTurn",
    // CR 614 / 514.2 (issue #1145) — Yawgmoth's Will's graveyard-bound
    // redirect is a "this turn" replacement.
    "graveyardBoundRedirectThisTurn",
    // CR 601 / 514.2 (issue #1149) — Yawgmoth's Will's "you may play lands and
    // cast spells from your graveyard this turn" permission.
    "graveyardPlayPermissionThisTurn",
    // CR 601.3 / 514.2 (ADR 0093) — the once-per-turn uses of graveyard play
    // permissions, keyed by source ("once during each of your turns"). 601.3
    // is the anchor because the tally records how much of a CASTING
    // PERMISSION has been used; Lurrus's graveyard clause is a printed static
    // ability, NOT its companion ability, so Companion does not apply.
    "graveyardPlayPermissionUsesThisTurn",
    // CR 603.7a / 514.2 — Gaze of Pain's floating "until end of turn" rider,
    // which fires on `ATTACKER_UNBLOCKED`: it must survive END_OF_COMBAT to
    // still be armed for a second combat phase.
    "turnScopedTriggerGrants",
    // CR 615 / 514.2 — Forcefield's one-shot damage cap is a "this turn"
    // prevention shield; unconsumed, it survives to the next combat phase.
    "damageCapShields",
    // CR 601.2f / 514.2 (issue #3340) — the floating "spells you cast this turn
    // cost {N} less" reductions (Urza, Planeswalker's +2). A "this turn"
    // effect, so it must survive END_OF_COMBAT and still discount a cast made
    // in the POSTCOMBAT main phase; CLEANUP is the boundary that ends it.
    "spellCostReductionsThisTurn",
    // CR 614 / 514.2 — the "until end of turn" land-mana riders (Deep Water,
    // High Tide, Chaos Moon). Read by the mana funnel, so they must still apply
    // when lands are tapped in the POSTCOMBAT main phase.
    "landManaRidersThisTurn",
    // CR 508.1d / 514.2 — Siren's Call's "creatures the active player controls
    // attack this turn if able". 508.1d is explicit that a turn-scoped attack
    // requirement applies "during each declare attackers step in that turn",
    // so this must survive END_OF_COMBAT.
    "allCreaturesMustAttack",
    // CR 508.1c / 514.2 (issue #2002) — the GAME-scoped "creatures can't
    // attack this turn" restriction (Orim's Chant's kicked mode). Read by
    // `validateAttackerEligibility` at every declare attackers step of the
    // turn, so — like `allCreaturesMustAttack` above — it must survive
    // END_OF_COMBAT and still apply to a second combat phase (CR 500.8).
    "cantAttackThisTurn",
    // CR 509.1b / 514.2 — the GAME-scoped "creatures can't block this turn"
    // restriction (Chaos), the blocking twin of `cantAttackThisTurn` above:
    // it must still apply in a second combat phase's declare blockers step.
    "allCreaturesCantBlockThisTurn",
    // CR 608.2 / 603.3 / 514.2 (issue #1189) — the per-source per-turn
    // ability-resolution tally (Omnath, Locus of Creation; Scythecat Cub),
    // incremented once per RESOLUTION (608.2) of a triggered ability (603.3).
    "abilityResolutionCounts",
    // CR 504.1 / 514.2 (issue #1097, Elfhame Sanctuary) — a one-shot draw-step
    // skip is normally consumed by `drawStep` earlier the same turn; the
    // CLEANUP clear is the safety net for the CR 103.8a turn-1 case, where the
    // draw step never runs and the flag must not survive into a later turn.
    "skipDrawStepThisTurn",
] as const satisfies readonly OptionalGameStateKey[];

/** Advances all parametric durations on the current game state by one
 *  phase-boundary tick.
 *
 *  **FOUR call sites, not two** — under-counting them is what produced the
 *  #1864 flag class. `performPhaseEntry`'s UNTAP and UPKEEP cases (CR 502.1 /
 *  500.2, once per turn), `finalizeCleanup` (CR 514.2), and `endCombatStep`
 *  (CR 511.3) — the last running on EVERY turn's END_OF_COMBAT exit, with or
 *  without attackers, because `skipEmptyCombat` auto-advances THROUGH the step
 *  and still exits it. Anything cleared here unconditionally is therefore gone
 *  before the postcombat main phase of the same turn.
 *
 *  `tickDuration` filters parametric durations by phase+playerId, so entries
 *  scoped to a different boundary are left untouched. The turn-scoped GLOBAL
 *  flags carry no such parameter and are gated as a class — see
 *  {@link TURN_SCOPED_GLOBAL_FLAGS}. */
/** CR 702.26f — a duration keeps counting on a phased-out permanent, so an
 *  effect may expire while it is out and no longer affect it once it is back.
 *  Re-read per loop: a layer recompute inside a purge can move permanents. */
function permanentsForDurationTick(state: GameState): CardInstanceState[][] {
    return state.players
        .map((p) => p.battlefield)
        .concat([phasedOutPermanents(state)]);
}

/** CR 611.2a / 514.2 / 511.3 — one phase-boundary tick over the Continuous
 *  Effects Registry (ADR 0082, PRD #2064 S6).
 *
 *  An entry whose expiry is a `duration` counts BOUNDARIES exactly as every
 *  other duration in the engine does — same `tickDuration`, same
 *  `DurationTickView`, same CR 514.3a repeat-cleanup guard — because it is the
 *  same rule and there is no second implementation of it. Every other expiry
 *  kind is untouched: `source`, `counter` and `while-source-tapped` end on a
 *  board FACT the derivation re-reads at every look, and `indefinite` ends
 *  only with the game (CR 611.2a).
 *
 *  The list is rebuilt only when something actually expired or advanced, so a
 *  board with no duration-scoped effect pays one scan and no allocation. */
function tickContinuousEffectDurations(
    state: GameState,
    view: DurationTickView
): void {
    const entries = state.continuousEffects;
    if (!entries?.length) return;
    let changed = false;
    const kept: ContinuousEffect[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.expiry.kind !== "duration") {
            kept.push(entry);
            continue;
        }
        const next = tickDuration(entry.expiry.duration, view);
        if (next === null) {
            changed = true;
            continue;
        }
        if (next === entry.expiry.duration) {
            kept.push(entry);
            continue;
        }
        changed = true;
        // The cast carries what `ContinuousEffectScope` already guarantees and
        // tsc cannot correlate across a spread: only the `instances` arm of the
        // union admits a `duration` expiry (the `predicate` arm is pinned to
        // `source`), so an entry reaching this line is `instances`-affected and
        // the spread preserves that half untouched.
        kept.push({
            ...entry,
            expiry: { ...entry.expiry, duration: next },
        } as ContinuousEffect);
    }
    if (!changed) return;
    state.continuousEffects = kept.length > 0 ? kept : undefined;
}

function tickAllDurations(state: GameState): void {
    const view: DurationTickView = {
        phase: state.phase,
        activePlayerId: state.activePlayerId,
        // CR 514.3a (issue #2472) — an additional cleanup step re-runs the
        // CLEANUP boundary inside the same turn. Everything this function does
        // is idempotent EXCEPT a `skip` countdown, which is per-TURN; the flag
        // suppresses that one decrement and nothing else, so the repeat step
        // still expires effects created during the 514.3a priority window
        // (Fog, High Tide — both instants castable in that window).
        boundaryAlreadyCounted:
            state.phase === "CLEANUP" &&
            state.cleanupBookkeepingTurn === state.turn,
    };

    // CR 611.2a / 613.1a (layer 1, issue #3236) — copy effects with a
    // duration ("becomes a copy of … until end of turn", Saheeli, Sublime
    // Artificer). Each timed copy effect is its own ledger entry with its own
    // expiry, so two overlapping ones end independently; the permanent stays
    // on the battlefield and is re-materialised from whatever survives
    // (CR 707.4 — a copy-to-copy change triggers nothing and leaves every
    // noncopy effect in place). First, because every later purge in this
    // function replays over layer 1.
    const cardsList = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList.length; i++) {
        const cards = cardsList[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            const ledger = card.timedCopyEffects;
            if (!ledger) continue;
            const survivors: typeof ledger.effects = [];
            const expired: typeof ledger.effects = [];
            const entryList = ledger.effects;
            for (let k = 0; k < entryList.length; k++) {
                const entry = entryList[k];
                // CR 611.2b — a "for as long as" entry has no boundary; its
                // condition is re-checked by `checkTimedCopyConditions`.
                if (entry.duration === undefined) {
                    survivors.push(entry);
                    continue;
                }
                const next = tickDuration(entry.duration, view);
                if (next === null) expired.push(entry);
                else survivors.push({ ...entry, duration: next });
            }
            if (expired.length === 0) {
                ledger.effects = survivors;
                continue;
            }
            rematerialiseTimedCopies(state, card, survivors, expired);
        }
    }

    // CR 611.2a / 613.1b (layer 2) — "gain control until end of turn" control
    // changes (Ray of Command, Magus of the Unseen, issue #730). A duration-
    // scoped `controlChanges` entry reverts at its boundary (CLEANUP, CR 514.2),
    // distinct from the `condition`-based conditional-control SBA. The revert
    // is deferred to a snapshot list because `revertControlChange` moves the
    // host between battlefield arrays — mutating them mid-iteration would
    // perturb the scan. If the entry carries a `tapOnLoss` rider, the permanent
    // is tapped the instant control is lost (CR 701.26a).
    const controlReverts: Array<{
        hostId: string;
        auraId: string;
        tapOnLoss: boolean;
    }> = [];
    const cardsList2 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList2.length; i++) {
        const cards = cardsList2[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (!card.controlChanges?.length) continue;
            const entryList2 = card.controlChanges;
            for (let k = 0; k < entryList2.length; k++) {
                const entry = entryList2[k];
                if (!entry.duration) continue;
                const next = tickDuration(entry.duration, view);
                if (next === null) {
                    controlReverts.push({
                        hostId: card.id,
                        auraId: entry.auraId,
                        tapOnLoss: entry.tapOnLoss ?? false,
                    });
                } else {
                    entry.duration = next;
                }
            }
        }
    }
    for (let i = 0; i < controlReverts.length; i++) {
        const r = controlReverts[i];
        revertControlChange(state, r.hostId, r.auraId);
        if (!r.tapOnLoss) continue;
        // CR 701.26a — tap the permanent now that control has reverted. It has
        // moved back into its owner's battlefield array; find it by id.
        const pList = state.players;
        for (let j = 0; j < pList.length; j++) {
            const p = pList[j];
            const host = p.battlefield.find((c) => c.id === r.hostId);
            if (host) {
                tapPermanent(state, host);
                break;
            }
        }
    }

    // Player-granted activated abilities (e.g. Channel).
    const pList2 = state.players;
    for (let i = 0; i < pList2.length; i++) {
        const p = pList2[i];
        if (!p.grantedAbilities?.length) continue;
        const kept: typeof p.grantedAbilities = [];
        const grantList = p.grantedAbilities;
        for (let j = 0; j < grantList.length; j++) {
            const grant = grantList[j];
            const next = tickDuration(grant.duration, view);
            if (next !== null) kept.push({ ...grant, duration: next });
        }
        p.grantedAbilities = kept.length > 0 ? kept : undefined;
    }

    // PRD #2064 S6b — the granted-static-keyword purge (Berserk's trample) and
    // the temporarily-removed-keyword purge (Shelkin Brownie's until-end-of-turn
    // strip) both stood here, each ticking a `duration` on an instance ledger.
    // Both are registry entries now, so `tickContinuousEffectDurations` above
    // counts their boundary — the same CR 611.2a countdown, in one place
    // instead of three. `grantedStaticAbilities` keeps only `auraId` rows,
    // which never carried a duration and were passed through unchanged.

    // Granted attack requirements with a duration (CR 508.1d / 611.2a, issue
    // #1972 — "gains 'This creature attacks each combat if able' until end of
    // turn"). An indefinite grant carries no `duration` and passes through
    // unchanged; it ends only when the permanent leaves the battlefield.
    const cardsList3 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList3.length; i++) {
        const cards = cardsList3[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (!card.grantedAttackRequirements?.length) continue;
            const kept: typeof card.grantedAttackRequirements = [];
            const grantList2 = card.grantedAttackRequirements;
            for (let k = 0; k < grantList2.length; k++) {
                const grant = grantList2[k];
                if (!grant.duration) {
                    kept.push(grant);
                    continue;
                }
                const next = tickDuration(grant.duration, view);
                if (next !== null) kept.push({ ...grant, duration: next });
            }
            card.grantedAttackRequirements = kept.length > 0 ? kept : undefined;
        }
    }

    // Granted triggered abilities with a duration (CR 611.2a — Rapid Fire's
    // "gains rampage 2 until end of turn"). Aura-sourced grants carry an
    // `auraId` and no `duration`; they're managed by the aura's lifetime
    // (stopApplyingStaticEffects) and pass through this purge unchanged.
    const cardsList4 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList4.length; i++) {
        const cards = cardsList4[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (!card.grantedTriggeredAbilities?.length) continue;
            const kept: typeof card.grantedTriggeredAbilities = [];
            const grantList3 = card.grantedTriggeredAbilities;
            for (let k = 0; k < grantList3.length; k++) {
                const grant = grantList3[k];
                if (!grant.duration) {
                    kept.push(grant);
                    continue;
                }
                const next = tickDuration(grant.duration, view);
                if (next !== null) kept.push({ ...grant, duration: next });
            }
            card.grantedTriggeredAbilities = kept.length > 0 ? kept : undefined;
        }
    }

    // Granted activated abilities with a duration (CR 611.2a — Touch of Vitae's
    // "gains '{0}: Untap this creature. Activate only once.' until end of
    // turn"). Aura-sourced grants carry an `auraId` and no `duration`; they're
    // managed by the aura's lifetime (stopApplyingStaticEffects) and pass
    // through this purge unchanged. Nothing to splice out of `staticAbilities`
    // — a granted activated ability lives only in `grantedActivatedAbilities`.
    const cardsList5 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList5.length; i++) {
        const cards = cardsList5[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (!card.grantedActivatedAbilities?.length) continue;
            const kept: typeof card.grantedActivatedAbilities = [];
            const grantList4 = card.grantedActivatedAbilities;
            for (let k = 0; k < grantList4.length; k++) {
                const grant = grantList4[k];
                if (!grant.duration) {
                    kept.push(grant);
                    continue;
                }
                const next = tickDuration(grant.duration, view);
                if (next !== null) kept.push({ ...grant, duration: next });
            }
            card.grantedActivatedAbilities = kept.length > 0 ? kept : undefined;
        }
    }

    // CR 611.2a (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry's
    // own countdown. Every duration-scoped continuous effect the engine holds
    // is ONE entry here now (a Giant Growth pump, a "base power 0 until end of
    // turn" set, an until-end-of-turn keyword grant or removal), so one tick
    // replaces the per-field purges that used to stand in this function — one
    // per instance ledger, each with its own copy of the same expiry rule.
    //
    // Entries are SPLICED, not blanked: `id` is the documented removal handle
    // and `nextContinuousEffectOrdinal` (`gre/state.ts`) mints from the highest
    // suffix in use precisely so a removal here cannot let a later entry
    // re-issue a live id.
    tickContinuousEffectDurations(state, view);

    // CR 613.1f (PRD #2064 S3) — recompose layer 6 now that the expired entries
    // are gone, so the boundary's effect is visible before the next read rather
    // than at the next SBA pass. It MUST follow the registry tick above:
    // PRD #2064 S6b moved layer 6's grants and removals into the registry, so a
    // recompose that ran first would compose an entry whose boundary had just
    // come and leave an until-end-of-turn grant standing for a whole extra
    // turn. While the countdown lived on the instance the per-field purges sat
    // here, ahead of this call, and the ordering was satisfied by accident.
    syncLayer6(state);

    // One-shot prevention effects (e.g. Circle of Protection). An effect
    // that hasn't been consumed by the time its duration expires simply
    // wears off.
    if (state.preventionEffects?.length) {
        const kept: typeof state.preventionEffects = [];
        const effectList = state.preventionEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            const next = tickDuration(effect.duration, view);
            if (next !== null) kept.push({ ...effect, duration: next });
        }
        state.preventionEffects = kept.length > 0 ? kept : undefined;
    }

    // Target-keyed prevention shields (e.g. Samite Healer, Conservator).
    // Unconsumed remainder wears off at the same boundary.
    if (state.targetPreventionShields?.length) {
        const kept: typeof state.targetPreventionShields = [];
        const shieldList = state.targetPreventionShields;
        for (let i = 0; i < shieldList.length; i++) {
            const shield = shieldList[i];
            const next = tickDuration(shield.duration, view);
            if (next !== null) kept.push({ ...shield, duration: next });
        }
        state.targetPreventionShields = kept.length > 0 ? kept : undefined;
    }

    // Per-player source-matched prevention shields (Dark Sphere, Scarecrow).
    // Unconsumed remainder wears off at the same boundary (CR 514.2).
    if (state.playerDamagePrevention?.length) {
        const kept: typeof state.playerDamagePrevention = [];
        const shieldList2 = state.playerDamagePrevention;
        for (let i = 0; i < shieldList2.length; i++) {
            const shield = shieldList2[i];
            const next = tickDuration(shield.duration, view);
            if (next !== null) kept.push({ ...shield, duration: next });
        }
        state.playerDamagePrevention = kept.length > 0 ? kept : undefined;
    }

    // Transient damage redirections (Reverse Damage, Jade Monolith {1},
    // Personal Incarnation {0}). Same wear-off semantics as prevention.
    if (state.damageRedirections?.length) {
        const kept: typeof state.damageRedirections = [];
        const shieldList3 = state.damageRedirections;
        for (let i = 0; i < shieldList3.length; i++) {
            const shield = shieldList3[i];
            const next = tickDuration(shield.duration, view);
            if (next === null) continue;
            kept.push({ ...shield, duration: next });
        }
        state.damageRedirections = kept.length > 0 ? kept : undefined;
    }

    // Transient destroy-replacement shields (Pyramids mode 2). Unconsumed
    // remainder wears off at the same boundary (ADR 0125).
    if (state.destroyReplacementShields?.length) {
        const kept: typeof state.destroyReplacementShields = [];
        const shieldList4 = state.destroyReplacementShields;
        for (let i = 0; i < shieldList4.length; i++) {
            const shield = shieldList4[i];
            const next = tickDuration(shield.duration, view);
            if (next === null) continue;
            kept.push({ ...shield, duration: next });
        }
        state.destroyReplacementShields = kept.length > 0 ? kept : undefined;
    }

    // Per-instance combat-damage immunity shields (Ebony Horse). Wear off at
    // the same boundary.
    if (state.combatDamageImmunity?.length) {
        const kept: typeof state.combatDamageImmunity = [];
        const shieldList5 = state.combatDamageImmunity;
        for (let i = 0; i < shieldList5.length; i++) {
            const shield = shieldList5[i];
            const next = tickDuration(shield.duration, view);
            if (next === null) continue;
            kept.push({ ...shield, duration: next });
        }
        state.combatDamageImmunity = kept.length > 0 ? kept : undefined;
    }

    // CR 603.7 / 119 — turn-scoped damage-triggered lifegain effects (Glyph of
    // Life). Unfired remainder wears off at end of turn (CR 514.2).
    if (state.damageTriggeredLifegain?.length) {
        const kept: typeof state.damageTriggeredLifegain = [];
        const effectList2 = state.damageTriggeredLifegain;
        for (let i = 0; i < effectList2.length; i++) {
            const effect = effectList2[i];
            const next = tickDuration(effect.duration, view);
            if (next !== null) kept.push({ ...effect, duration: next });
        }
        state.damageTriggeredLifegain = kept.length > 0 ? kept : undefined;
    }

    // "Becomes a creature" animations (e.g. Jade Statue). On expiry, splice
    // back out anything the animation added and restore the pre-animation
    // P/T so the permanent returns to its original shape.
    const cardsList6 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList6.length; i++) {
        const cards = cardsList6[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            if (!card.animation) continue;
            // CR 611.2a — an animation with no stored `duration` is INDEFINITE
            // (Earthbend N's "becomes a 0/0 creature ... that's still a land",
            // issue #1317): it never auto-reverts at a phase boundary, only
            // when the permanent itself leaves the battlefield (a fresh object,
            // CR 400.7, drops `card.animation` entirely — see `state.ts`).
            if (!card.animation.duration) continue;
            const next = tickDuration(card.animation.duration, view);
            if (next === null) {
                revertAnimation(card);
            } else {
                card.animation = { ...card.animation, duration: next };
            }
        }
    }

    // Timed subtype changes (CR 305.7 / 611.2 — Orcish Farmer "becomes a Swamp
    // until its controller's next untap step"). On expiry, restore the captured
    // printed subtypes so subtype-driven reads (intrinsic mana, landwalk) revert.
    const cardsList7 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList7.length; i++) {
        const cards = cardsList7[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            const change = card.temporarySubtypeChange;
            if (!change) continue;
            const next = tickDuration(change.duration, view);
            if (next === null) {
                // PRD #2064 S4 — dropping the LEDGER row is the whole restore:
                // `subtypes` is `syncLayers2to5`'s derived output, recomposed
                // below from the layer-4 base plus everything still applying.
                // Writing `restoreSubtypes` here as well would clobber a live
                // `subtype-set` aura's answer until the next recompute (CR
                // 613.7 — the restore is not "put the old array back", it is
                // "stop contributing").
                card.temporarySubtypeChange = undefined;
            } else {
                card.temporarySubtypeChange = { ...change, duration: next };
            }
        }
    }

    // Timed colour override (CR 305.7 / 613.1d — issue #1065, Kavu Chameleon
    // "becomes the color of your choice until end of turn"). Each ledger row
    // ends at its own boundary (issue #2936, CR 613.7); what remains shows
    // through — mirrors the temporarySubtypeChange purge above.
    const cardsList8 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList8.length; i++) {
        const cards = cardsList8[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            tickColorOverrideLedger(card, (d) => tickDuration(d, view));
        }
    }
    // CR 611.2a / 613.1c — a timed text change ("until end of turn", Crystal
    // Spray) ends at its own boundary; the indefinite rows (no `duration`)
    // stay until the object leaves (CR 400.7).
    const cardsList9 = permanentsForDurationTick(state);
    for (let i = 0; i < cardsList9.length; i++) {
        const cards = cardsList9[i];
        for (let j = 0; j < cards.length; j++) {
            const card = cards[j];
            const holds = card.textChangeHolds;
            if (!holds?.some((h) => h.duration)) continue;
            const kept: typeof holds = [];
            for (let k = 0; k < holds.length; k++) {
                const hold = holds[k];
                if (!hold.duration) {
                    kept.push(hold);
                    continue;
                }
                const next = tickDuration(hold.duration, view);
                if (next !== null) kept.push({ ...hold, duration: next });
            }
            card.textChangeHolds = kept.length > 0 ? kept : undefined;
        }
    }
    // CR 613.1b-e (PRD #2064 S4) — recompose layers 2-5 now that the expired
    // rows are gone, the twin of the layer-6 recompose above and owed for the
    // same reason: the boundary's effect must be visible before the next read,
    // not at the next SBA pass. It covers all five purges that just ran — the
    // duration-scoped control change (CR 611.2a), the animation (CR 613.1d), the
    // timed subtype replacement (CR 305.7), the timed colour set (CR 105.3) and
    // the timed text change (CR 613.1c) — each a LEDGER row the derivation
    // reads.
    syncLayers2to5(state);

    // CR 514.2 — the turn-scoped GLOBAL flags. One gated loop, not one `if`
    // per flag: see TURN_SCOPED_GLOBAL_FLAGS above for why the boundary is a
    // class invariant and for each entry's own boundary evidence. The gate
    // re-runs on an additional cleanup step (CR 514.3a) exactly as the
    // per-flag clears did, so a flag armed in that step's priority window
    // (an instant — Fog, High Tide) still cannot leak into the next turn.
    if (view.phase === "CLEANUP") {
        for (let i = 0; i < TURN_SCOPED_GLOBAL_FLAGS.length; i++) {
            const flag = TURN_SCOPED_GLOBAL_FLAGS[i];
            if (state[flag] === undefined) continue;
            // Safe by construction: `OptionalGameStateKey` admits only keys
            // whose value type already includes `undefined`.
            (state as Record<OptionalGameStateKey, undefined>)[flag] =
                undefined;
        }
        // CR 611.2a / 514.2 — keywords a player gained "until end of turn"
        // (CR 702.11c hexproof, 702.18a shroud) end with the turn's other
        // "until end of turn" effects. Player-carried rather than a global
        // flag so the public projection's `...player` spread delivers them.
        const pList3 = state.players;
        for (let i = 0; i < pList3.length; i++) {
            const p = pList3[i];
            p.keywordsUntilEndOfTurn = undefined;
        }
        // CR 514.2 — a "this turn" player restriction (Skullcrack's "players
        // can't gain life this turn") ends here; a game-long one in the same
        // list (CR 611.2a) stays.
        endTurnScopedPlayerRestrictions(state);
    }
}

/** Advance turn: increment counter, swap active player, reset autoPass.
 *  CR 500.7: if an extra turn is queued, the next active player is the one
 *  at the end of the queue (LIFO) instead of the normal turn-order swap.
 *  CR 614.10 / 614.10a (issue #1957): if the next active player has a
 *  pending skip COUNT, decrement it by 1 and skip their entire turn —
 *  advance to the following player instead. A count > 1 (two accumulated
 *  skip effects) is NOT cleared in one crossing: it decrements to n-1 and
 *  stays pending, so the SAME player is skipped again the next time it is
 *  their turn — "must skip the next two", not "skip once no matter how many
 *  effects said so". */
function advanceTurn(state: GameState): void {
    // The turn ending now is entry `state.turn` of the end-of-game
    // life series (`gre/gameRecord.ts`); a skipped turn (CR 614.10) recurses
    // through here and records its own.
    recordTurnLife(state);
    state.turn += 1;
    // CR 724.1 / 500.7 — the turn that just ended takes its Turn Control with
    // it and releases the extra turns scheduled directly after it, BEFORE the
    // next active player is picked below (ADR 0181).
    endTurnScopedControl(state);
    // Arboria (CR 508.1c) — freeze the just-ended turn's qualifying-action
    // flag for the OUTGOING active player so "during their last turn" reads a
    // stable value once it's no longer their turn. Captured before the active
    // player swaps below.
    const outgoing = getPlayer(state, state.activePlayerId);
    outgoing.qualifyingActionLastTurn = outgoing.qualifyingActionThisTurn;
    outgoing.qualifyingActionThisTurn = undefined;
    // CR 732.2 — what the next untap step reads as "the previous turn", before
    // the per-turn tallies reset below.
    const spellsCastByOutgoing = outgoing.spellsCastThisTurn ?? 0;
    state.previousTurnActiveSpells = spellsCastByOutgoing;
    if (state.extraTurns && state.extraTurns.length > 0) {
        const nextActive = state.extraTurns[state.extraTurns.length - 1];
        state.extraTurns = state.extraTurns.slice(0, -1);
        if (state.extraTurns.length === 0) state.extraTurns = undefined;
        state.activePlayerId = nextActive;
    } else {
        state.activePlayerId = getOpponentId(state, state.activePlayerId);
    }
    // CR 614.10 / 614.10a: if the next active player's turn should be
    // skipped, decrement the pending count (clearing it only once it hits 0)
    // and recurse to advance past their turn entirely. A count still > 0
    // after the decrement means a SECOND accumulated skip effect remains —
    // it is satisfied the NEXT time this player would take a turn, not now.
    const candidate = getPlayer(state, state.activePlayerId);
    if (candidate.skipNextTurn && candidate.skipNextTurn > 0) {
        candidate.skipNextTurn -= 1;
        if (candidate.skipNextTurn <= 0) candidate.skipNextTurn = undefined;
        advanceTurn(state);
        // CR 614.10 — a skipped turn never happened, so it is not the previous
        // turn CR 732.2 asks about.
        state.previousTurnActiveSpells = spellsCastByOutgoing;
        return;
    }
    // CR 500.1: bump the new active player's per-player turn counter. Extra
    // turns (CR 500.7) increment this normally — the recipient is genuinely
    // taking another of their turns.
    const newActive = getPlayer(state, state.activePlayerId);
    newActive.turnsTaken = (newActive.turnsTaken ?? 0) + 1;
    // CR 724.1 / 724.1b — past the skip check above, so this is a turn the
    // player actually takes: a pending Turn Control on them starts here.
    beginTurnScopedControl(state, newActive.id);
    state.autoPassPlayers = undefined;
    state.passUntilAction = undefined;
    state.singleShotAutoPass = undefined;
    // CR 500.8 — an extra phase is added to the turn it was created in, so an
    // entry unconsumed when that turn ends is dead: discard the whole queue at
    // the boundary rather than let it be popped inside the NEXT player's turn.
    // Unreachable with today's only consumer (a trigger cannot resolve after
    // its own combat — a non-empty stack blocks phase advance), but the leak
    // class is the one `ai/blade/runner.ts` documents for `extraTurns`. The
    // per-turn marker counter goes with it (ADR 0111).
    state.extraPhases = undefined;
    state.extraCombatsThisTurn = undefined;
    // CR 117.2c / 305.2: reset per-turn land drop count at the start of each turn.
    const pList = state.players;
    for (let j = 0; j < pList.length; j++) {
        const p = pList[j];
        p.landsPlayedThisTurn = 0;
    }
    // CR 601.2i (issue #1343): reset each player's per-turn spell-cast tally
    // at the start of each turn — the per-player counterpart of the global
    // `state.spellsCastThisTurn` reset below (connive/Ledger Shredder's
    // "second spell each turn" needs this scoped to the caster).
    const pList2 = state.players;
    for (let j = 0; j < pList2.length; j++) {
        const p = pList2[j];
        p.spellsCastThisTurn = 0;
    }
    // CR 601.2i — the per-type split of that tally resets with it.
    const pList3 = state.players;
    for (let j = 0; j < pList3.length; j++) {
        const p = pList3[j];
        p.spellTypesCastThisTurn = undefined;
    }
    // CR 601.2i — so does the record of each spell's colours.
    const pList4 = state.players;
    for (let j = 0; j < pList4.length; j++) {
        const p = pList4[j];
        p.spellColorsCastThisTurn = undefined;
    }
    // CR 601.2i — and the per-spell card/subtype record.
    for (let j = 0; j < state.players.length; j++) {
        state.players[j].spellRecordsCastThisTurn = undefined;
    }
    // CR 702.185c (issue #1268) — "a spell was warped THIS TURN": the tally
    // resets with its cast sibling above and for the same reason.
    const pList5 = state.players;
    for (let j = 0; j < pList5.length; j++) {
        const p = pList5[j];
        p.spellsWarpedThisTurn = 0;
        // CR 702.6a — "the first equip ability you activate each turn": the
        // per-player Equip tally starts every turn from zero.
        p.equipActivationsThisTurn = 0;
        // CR 700.14 — "the amount of mana that player spent THIS TURN to cast
        // spells": the expend tally starts each turn from zero.
        p.manaSpentOnSpellsThisTurn = 0;
    }
    // "The last card you drew this turn" (Jandor's Ring) is turn-scoped —
    // clear the tracker so a draw on a prior turn can't pay this turn's cost.
    const pList6 = state.players;
    for (let j = 0; j < pList6.length; j++) {
        const p = pList6[j];
        p.lastDrawnCardId = undefined;
    }
    // The full per-turn draw tally (Sylvan Library "cards drawn this turn") is
    // turn-scoped too — clear it so a prior turn's draws can't be chosen.
    const pList7 = state.players;
    for (let j = 0; j < pList7.length; j++) {
        const p = pList7[j];
        p.drawnThisTurn = undefined;
    }
    // CR 400.7 / 603.4 — the "a card left your graveyard this turn" tally
    // (Gau, Feral Youth) is turn-scoped. Cleared HERE, at the turn boundary,
    // and NOWHERE else. There is exactly one end step per turn (CR 500.1 /
    // 513.1), and "at the beginning of each end step" means the trigger fires
    // in every player's turn — each firing in a DIFFERENT turn, reading that
    // turn's own tally. What the CR 603.4 rule needs from this field is
    // narrower and strictly within one turn: the condition is checked TWICE in
    // that single end step, once when the trigger would go on the stack and
    // again as it resolves, so a mid-turn clear would answer "no" on the
    // second check for a departure that really happened.
    const pList8 = state.players;
    for (let j = 0; j < pList8.length; j++) {
        const p = pList8[j];
        p.leftGraveyardThisTurn = undefined;
        // Its arrival twin: "put into their graveyard this turn".
        p.cardsPutIntoGraveyardThisTurn = undefined;
        // CR 701.9a — "you've discarded this turn" looks back one turn.
        p.cardsDiscardedThisTurn = undefined;
    }
    // Issue #7209 — "put there this turn" is a look-back within one turn, so
    // its per-card stamp ends at the same boundary.
    const pList9 = state.players;
    for (let j = 0; j < pList9.length; j++) {
        const p = pList9[j];
        const cardList = p.graveyard;
        for (let k = 0; k < cardList.length; k++) {
            const card = cardList[k];
            delete card.putIntoGraveyardThisTurn;
        }
    }
    // CR 700.4 — turn-scoped like the global deaths tally below.
    const pList10 = state.players;
    for (let j = 0; j < pList10.length; j++) {
        const p = pList10[j];
        p.nontokenCreaturesToGraveyardThisTurn = undefined;
        p.creaturesDiedUnderControlThisTurn = undefined;
        p.creaturesExiledUnderControlThisTurn = undefined;
        // CR 701.21a — "you've sacrificed … this turn" looks back one turn.
        p.sacrificedThisTurn = undefined;
        // CR 603.6a — "entered … this turn" looks back one turn too.
        p.enteredUnderControlThisTurn = undefined;
    }
    // CR 614 — Aladdin's Lamp's draw replacement is "this turn"; any entry not
    // consumed by a draw expires when the next turn begins.
    state.drawLookReplacements = undefined;
    // Reset the per-turn deaths tally so end-step counts are turn-scoped.
    state.deathsThisTurn = undefined;
    // CR 702.69a — Gravestorm's tally is "this turn" too.
    state.permanentsToGraveyardThisTurn = undefined;
    // Reset per-turn player damage tally (CR 120.3) — Simulacrum scopes its
    // "damage dealt to you this turn" lookup to the current turn.
    state.damageDealtToPlayerThisTurn = undefined;
    // Reset the per-turn artifact-source damage tally (CR 120.3, artifact-
    // narrowed) — Reverse Polarity scopes "damage dealt to you so far this
    // turn by artifacts" to the current turn.
    state.artifactDamageToPlayerThisTurn = undefined;
    // Reset the per-turn life-gain tally (CR 119.3, issue #1457) — "if you
    // gained life THIS TURN" (Crested Sunmare's CR 603.4 intervening-if) must
    // read false again at the start of every new turn.
    state.lifeGainedThisTurn = undefined;
    // Its life-LOSS twin (CR 119.3 / 119.4, issue #3237) — "each opponent who
    // lost life THIS TURN".
    state.lifeLostThisTurn = undefined;
    // CR 602.5 — `oncePerTurn` activation counts are per-source per-turn.
    // Clear them across every permanent at turn start so the next turn's
    // first activation isn't blocked by a stale tally.
    const pList11 = state.players;
    for (let j = 0; j < pList11.length; j++) {
        const p = pList11[j];
        const cList = p.battlefield;
        for (let k = 0; k < cList.length; k++) {
            const c = cList[k];
            if (c.activationsThisTurn) c.activationsThisTurn = undefined;
            // CR 603.2 — the trigger twin: "this ability triggers only twice
            // each turn" (Nadu, Winged Wisdom) tallies per source object in
            // `triggersThisTurn`, so it must be cleared on the same boundary
            // as the activation tally or every capped ability goes inert
            // after its first turn.
            if (c.triggersThisTurn) c.triggersThisTurn = undefined;
            // CR 603.2h — "Do this only once each turn": the indicated
            // action is taken at most once per turn, so its record ends here.
            if (c.actionsTakenThisTurn) c.actionsTakenThisTurn = undefined;
            // CR 603.4 — "if you haven't added mana with this ability this
            // turn": the record of mana added ends with the turn.
            if (c.manaAddedByAbilitiesThisTurn) {
                c.manaAddedByAbilitiesThisTurn = undefined;
            }
            // CR 606.3 — the loyalty-activation tally is per turn; clear it so
            // each planeswalker gets its whole allowance again next turn.
            if (c.loyaltyActivationsThisTurn) {
                c.loyaltyActivationsThisTurn = undefined;
            }
        }
    }
    // Revolt, an ability word (CR 207.2c): reset the per-player
    // "a permanent you controlled
    // left the battlefield this turn" flag at the start of each turn.
    const pList12 = state.players;
    for (let j = 0; j < pList12.length; j++) {
        const p = pList12[j];
        p.permanentYouControlledLeftThisTurn = undefined;
        // Landfall, an ability word (CR 207.2c) — the per-turn "a land
        // entered under your control" flag, same lifetime.
        p.landEnteredUnderYourControlThisTurn = undefined;
    }
    // Island Sanctuary: clear protection when the protected player's turn starts
    if (
        state.playerAttackRequirements &&
        state.playerAttackRequirements === state.activePlayerId
    ) {
        state.playerAttackRequirements = undefined;
    }
    // The One Ring (CR 702.16b/e/i, issue #674) — "you gain protection from
    // everything UNTIL YOUR NEXT TURN": drop the grantee's entry the moment
    // their own next turn begins (same boundary as playerAttackRequirements /
    // castTimingFlashGrants, NOT CLEANUP — the protection has to survive the
    // whole intervening opponent turn, which is the entire point of the card).
    if (state.playerProtectionFromEverything) {
        state.playerProtectionFromEverything =
            state.playerProtectionFromEverything.filter(
                (id) => id !== state.activePlayerId
            );
        if (state.playerProtectionFromEverything.length === 0) {
            state.playerProtectionFromEverything = undefined;
        }
    }
    // Teferi, Time Raveler +1 (CR 601.3b) — a "cast as though it had flash"
    // grant lasts "until your next turn"; drop the grantee's entries the moment
    // their own next turn begins (same boundary as playerAttackRequirements).
    if (state.castTimingFlashGrants) {
        state.castTimingFlashGrants = state.castTimingFlashGrants.filter(
            (g) => g.playerId !== state.activePlayerId
        );
        if (state.castTimingFlashGrants.length === 0) {
            state.castTimingFlashGrants = undefined;
        }
    }
    // CR 611.2a — "until your next turn" player restrictions (Avatar's
    // Wrath's cast lock), same boundary.
    endPlayerRestrictionsAtTurnOf(state, state.activePlayerId);
    // CR 601.2f / 611.2a (issue #9435, Ral, Leyline Prodigy's +1) — an "until
    // your next turn" floating spell-cost reduction ends as the turn of the
    // effect's CONTROLLER (`expiresAtTurnOf`) begins; it survived CLEANUP and
    // the intervening opponent turn (same boundary as castTimingFlashGrants).
    if (state.spellCostReductionsUntilNextTurn) {
        state.spellCostReductionsUntilNextTurn =
            state.spellCostReductionsUntilNextTurn.filter(
                (r) => r.expiresAtTurnOf !== state.activePlayerId
            );
        if (state.spellCostReductionsUntilNextTurn.length === 0) {
            state.spellCostReductionsUntilNextTurn = undefined;
        }
    }
    // CR 606 / 603.7a (issue #2385) — a `until-next-turn-creature-attacks-
    // you` delayed trigger (Tamiyo, Seasoned Scholar's +2) lasts "until your
    // next turn": drop the instance the moment ITS OWN controller's next
    // turn begins (same boundary as playerAttackRequirements /
    // playerProtectionFromEverything), NOT the unconditional CLEANUP purge
    // the "this-turn-*" repeating timings use (`finalizeCleanup` above).
    if (state.delayedTriggers?.length) {
        const kept = state.delayedTriggers.filter(
            (t) =>
                !isUntilNextTurnAttackWatch(t.timing) ||
                t.controller !== state.activePlayerId
        );
        state.delayedTriggers = kept.length > 0 ? kept : undefined;
    }
    // Storm (CR 702.40a, ADR 0052) — "this turn" resets at the start of each
    // turn, by any player. A general primitive: future "spells cast this
    // turn" mechanics (prowess/magecraft/Aetherflux-style) read this same
    // field and reset at the same boundary.
    state.spellsCastThisTurn = undefined;
    // CR 601.2i — and the last spell cast this turn: none yet.
    state.lastSpellCastThisTurn = undefined;
    // CR 506.3 / 508.1 — "no creatures attacked this turn" must read true again
    // the instant a new turn begins (Keldon Twilight's CR 603.4 intervening-if).
    state.creatureAttackedThisTurn = undefined;
    // The control-continuity window restarts with the turn: every permanent on
    // the battlefield right now has been controlled "since the beginning of the
    // turn" until something changes its controller (`gre/controlContinuity.ts`).
    resetControlContinuity(state);
}

/**
 * Advance the game to the next phase/step.
 * Called when both players pass priority with an empty stack.
 * Auto-phases (UNTAP, CLEANUP) are traversed without giving priority.
 * Returns the list of phases traversed (for event emission).
 */
/** Empty mana pools for all players (CR 500.5 / 703.4q). Tapped lands become
 *  committed (non-untappable until untap step).
 *
 *  `leavingPhase` is the step/phase that is ENDING — `state.phase` at the one
 *  call site, read before the transition. Only the CR 702.189a exception below
 *  consults it; every other unit empties regardless. */
function emptyManaPools(state: GameState, leavingPhase: Phase): void {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const colorList = Object.keys(player.manaPool);
        for (let j = 0; j < colorList.length; j++) {
            const color = colorList[j];
            player.manaPool[color] = 0;
        }
        // CR 106.6 / 500.5: restricted mana (e.g. Metamorphosis) empties with
        // the rest of the pool at end of step/phase — with ONE exception.
        // CR 702.189a (firebending, issue #3235): "Until end of combat, you
        // don't lose this mana as steps and phases end." A unit carrying a
        // `persistsUntil` lifetime survives the boundaries its lifetime spans
        // and empties at the one that ends it — for `"end-of-combat"`, the
        // END_OF_COMBAT step's own exit, which is the combat phase's exit
        // (see `advancePhase`'s `endCombatStep` call immediately above this
        // one). `manaPersistenceSurvives` is the single authority on which
        // boundary that is, and fails closed outside combat.
        const surviving = (player.restrictedMana ?? []).filter((unit) =>
            manaPersistenceSurvives(unit.persistsUntil, leavingPhase)
        );
        player.restrictedMana = surviving.length > 0 ? surviving : undefined;
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (card.isTapped) {
                card.manaCommitted = true;
            }
        }
    }
}

function defenderHasAnyLegalBlock(state: GameState): boolean {
    if (!state.combat) return false;
    const defenderId = getOpponentId(state, state.activePlayerId);
    const activePlayer = getPlayer(state, state.activePlayerId);
    const defender = getPlayer(state, defenderId);
    const attackers: CardInstanceState[] = [];
    const idList = state.combat.attackerIds;
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        const card = activePlayer.battlefield.find((c) => c.id === id);
        if (card) attackers.push(card);
    }
    return hasAnyLegalBlock(attackers, defender.battlefield, state);
}

/** CR 511.2/511.3 — runs as the END_OF_COMBAT step *ends*. Creatures stop
 *  being attacking/blocking, "until end of combat" effects end, combat-scoped
 *  pile block restrictions (ADR 0012) lift, and the combat is torn down. This
 *  must happen on phase EXIT, not entry, so that abilities targeting an
 *  attacking creature (e.g. Desert) remain legal throughout the step. */
function endCombatStep(state: GameState): void {
    if (state.combat) {
        const activePlayer = getPlayer(state, state.activePlayerId);
        const defenderId = getOpponentId(state, state.activePlayerId);
        const defender = getPlayer(state, defenderId);
        const cardList = activePlayer.battlefield;
        for (let i = 0; i < cardList.length; i++) {
            const card = cardList[i];
            card.isAttacking = undefined;
            card.pileLabel = undefined;
        }
        const cardList2 = defender.battlefield;
        for (let i = 0; i < cardList2.length; i++) {
            const card = cardList2[i];
            card.isBlocking = undefined;
            card.pileLabel = undefined;
        }
        state.combat = undefined;
    }
    // CR 702.39a — Provoke's requirement lasts this combat, so it must not bind
    // in an extra combat phase of the same turn (CR 509.1c binds "this turn"
    // requirements in each one, which is why the two scopes are two fields).
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList3 = player.battlefield;
        for (let j = 0; j < cardList3.length; j++) {
            const card = cardList3[j];
            delete card.mustBlockAttackersThisCombat;
        }
    }
    state.combatBlockRestrictions = undefined;
    // Camouflage's combat-scoped flag lifts with the rest of combat (ADR 0012).
    state.blocksPredeterminedThisCombat = undefined;
    // Melee's attacker-chooses-blocks flag is likewise combat-scoped (#669).
    state.blocksDeclaredByAttacker = undefined;
    // CR 511.3 — "creatures can't attack this combat" ends with the phase.
    state.cantAttackThisCombat = undefined;
    // CR 511.2 / 500.5a — "until end of combat" effects expire at the end
    // of the combat phase (not merely as the step begins); this call sits at
    // the END_OF_COMBAT step's exit, which is also the combat phase's exit.
    tickAllDurations(state);
}

export function advancePhase(state: GameState): Phase[] {
    const traversed: Phase[] = [];

    // CR 511.2/511.3: combat teardown happens as the END_OF_COMBAT step ends.
    // This also ticks "until end of combat" durations (CR 500.5a — expiry
    // is pinned to the end of the combat *phase*, not the beginning of the
    // end-of-combat step). Combat here is six sibling `Phase` values with
    // END_OF_COMBAT last in PHASE_ORDER and no separate "combat phase"
    // value, so the step's exit and the phase's exit are the same instant
    // and this call site already satisfies 500.5a.
    if (state.phase === "END_OF_COMBAT") endCombatStep(state);

    // CR 500.5 / 703.4q: as a step or phase ends, effects that last until
    // its end expire FIRST; only then does any unspent mana left in a
    // player's mana pool empty. Must run after the END_OF_COMBAT teardown
    // above so "until end of combat" durations (which don't touch mana)
    // expire before this clears the pool.
    //
    // `state.phase` is still the phase being LEFT here (the transition below
    // has not run yet), which is exactly what CR 702.189a's combat-scoped mana
    // needs in order to tell "a boundary inside combat" from "the boundary
    // that ends combat".
    emptyManaPools(state, state.phase);

    // CR 514.3a — "Once the stack is empty and all players pass in succession,
    // another cleanup step begins." A cleanup step that opened the 514.3
    // priority window owes exactly one more cleanup step; taking it here (as a
    // phase transition CLEANUP → CLEANUP) means the additional step re-runs the
    // real 514.1 hand-size discard and the real 514.2 turn-based actions via
    // `performPhaseEntry`, rather than jumping back into the middle of the
    // previous one. The flag is cleared BEFORE the step runs, so the repeat is
    // owed again only if that step's own 514.3a check finds something new —
    // which is what terminates the loop.
    const repeatCleanupStep =
        state.phase === "CLEANUP" && !!state.pendingExtraCleanupStep;
    if (repeatCleanupStep) state.pendingExtraCleanupStep = undefined;

    // CR 500.8 — "Some effects can add phases to a turn. They do this by
    // adding the phases directly after the specified phase. If multiple extra
    // phases are created after the same phase, the most recently created phase
    // will occur first." An owed extra combat is consumed at the END_OF_COMBAT
    // exit, which (combat being six sibling `Phase` values with END_OF_COMBAT
    // last in PHASE_ORDER and no enclosing "COMBAT" value — see the comment at
    // the top of this function) is the combat PHASE's exit: exactly where
    // CR 500.8 puts the added phase.
    //
    // LIFO: popped from the END of the queue, matching the rule's
    // most-recently-created-first clause and `extraTurns`' own shape.
    //
    // Re-entry is at BEGINNING_OF_COMBAT, NOT DECLARE_ATTACKERS: CR 506.1
    // makes a combat phase five steps, so the added phase runs all five — and
    // "at the beginning of combat" triggers fire again for free through the
    // `firePhaseBeginTriggers` call below. `PHASE_ORDER` is untouched; this
    // queue is the only mutable turn-structure state (ADR 0111).
    const extraCombatOwed =
        state.phase === "END_OF_COMBAT" && !!state.extraPhases?.length;
    if (extraCombatOwed && state.extraPhases) {
        state.extraPhases = state.extraPhases.slice(0, -1);
        if (state.extraPhases.length === 0) state.extraPhases = undefined;
        // Player-visible marker only (`· Combat 2` on the phase rail header):
        // the queue is popped HERE, so without this counter nothing on the
        // state would distinguish the second combat from the first.
        state.extraCombatsThisTurn = (state.extraCombatsThisTurn ?? 0) + 1;
    }

    const next = extraCombatOwed
        ? "BEGINNING_OF_COMBAT"
        : repeatCleanupStep
          ? "CLEANUP"
          : nextPhase(state.phase);

    if (next === null) {
        // End of turn → advance to next turn
        advanceTurn(state);
        state.phase = "UNTAP";
    } else {
        state.phase = next;
    }

    traversed.push(state.phase);

    // Snapshot combat state before entry actions. (The END_OF_COMBAT
    // teardown now runs on exit via `endCombatStep`, so `state.combat` is
    // still present when entering END_OF_COMBAT — attackers stay attacking
    // through the step per CR 511.2.)
    const hadAttackers = !!state.combat && state.combat.attackerIds.length > 0;

    // CR 504.1 / 500.8 (issue #1097 — Elfhame Sanctuary): a step an effect
    // says is "skipped" doesn't happen AT ALL — not merely "no draw". That
    // means no turn-based draw, no CR 504.2 "at the beginning of the draw
    // step" delayed triggers, and no CR 603.2 beginning-of-step triggers
    // (Howling Mine, Sylvan Library, Island Sanctuary all fire on the same
    // PHASE_BEGIN event `firePhaseBeginTriggers` scans for). Both live inside
    // `performPhaseEntry`'s DRAW case / the `firePhaseBeginTriggers` call
    // below, so the whole step is skipped by not calling either and instead
    // falling into the same no-priority auto-advance path as UNTAP/CLEANUP
    // (see `drawStepSkippedForActivePlayer` below). The one-shot flag is
    // consumed here since `drawStep` (which used to consume it) is never
    // reached on this path.
    const drawStepSkippedForActivePlayer =
        state.phase === "DRAW" &&
        !!state.skipDrawStepThisTurn?.includes(state.activePlayerId);
    if (drawStepSkippedForActivePlayer) {
        const rest = state.skipDrawStepThisTurn!.filter(
            (id) => id !== state.activePlayerId
        );
        state.skipDrawStepThisTurn = rest.length > 0 ? rest : undefined;
    } else {
        performPhaseEntry(state);

        // CR 603.2: fire "at the beginning of ~" triggers after the step's
        // turn-based actions. Skipped on auto-phases (UNTAP/CLEANUP) which don't
        // grant priority — triggers scoped to those steps are out of scope for
        // now and would need to be held until the next priority window.
        if (!AUTO_PHASES.has(state.phase)) {
            firePhaseBeginTriggers(state);
        }
    }

    const skipEmptyCombat =
        (state.phase === "DECLARE_BLOCKERS" ||
            state.phase === "FIRST_STRIKE_DAMAGE" ||
            state.phase === "COMBAT_DAMAGE" ||
            state.phase === "END_OF_COMBAT") &&
        !hadAttackers;

    // The declare-blockers step holds TWO independent decisions, and issue
    // #3086 was the bug of collapsing them into one:
    //
    //   1. WHO declares the blockers. When the defender has no legal block at
    //      all, or Camouflage already locked the piles in, the engine confirms
    //      the declaration itself instead of prompting for a choice with no
    //      options. That is UX, and the two `autoConfirm*` flags below own it.
    //   2. WHETHER the step opens a priority round. CR 117.3a: it always
    //      does — the untap step and (usually) the cleanup step are the only
    //      steps where no player receives priority. This window is the last
    //      moment either player can act KNOWING which attackers are unblocked:
    //      Ninjutsu (CR 702.49a) is activatable only here, and it is where a
    //      held instant or pump is cast.
    //
    // So neither auto-confirm suppresses the window any more. An unused window
    // costs no click: the auto-pass drain walks it like every other step.

    // Auto-confirm an empty declaration when no block at all is legal: every
    // declared attacker evades what the defender controls (CR 702.9 flying vs
    // no reach, CR 702.14 landwalk on a matching land), or the defender
    // controls no creature that could be declared as a blocker.
    const autoConfirmNoLegalBlock =
        state.phase === "DECLARE_BLOCKERS" &&
        hadAttackers &&
        !!state.combat &&
        !state.combat.blockersConfirmed &&
        !defenderHasAnyLegalBlock(state);
    if (autoConfirmNoLegalBlock && state.combat) {
        state.combat.blockersConfirmed = true;
        recordBlockedAttackers(state);
        // CR 509.1h — even when the defender has no legal block, the
        // ATTACKER_UNBLOCKED turn-based action still fires, so "attacks and
        // isn't blocked" triggers (Cloak of Confusion, Farrel's Mantle, Murk
        // Dwellers) reach the stack before the step's priority round.
        emitBlockersConfirmedEvents(state);
    }

    // Camouflage (ADR 0012) — the defender's block DECLARATION is replaced:
    // the forced pile blocks were already locked into `blockerAssignments` at
    // the spell's resolution, so confirm them here rather than prompting.
    // Marking blockers as blocking + firing the confirmed events keeps the
    // rest of combat (damage assignment, triggers) identical to a normal
    // declare-blockers — and so does the priority round that follows.
    const autoConfirmCamouflageBlockers =
        state.phase === "DECLARE_BLOCKERS" &&
        hadAttackers &&
        !!state.combat &&
        !!state.blocksPredeterminedThisCombat &&
        !state.combat.blockersConfirmed;
    if (autoConfirmCamouflageBlockers && state.combat) {
        markDeclaredBlockers(state);
        state.combat.blockersConfirmed = true;
        recordBlockedAttackers(state);
        emitBlockersConfirmedEvents(state);
    }

    // CR 510.4: skip the first-strike damage step when no combatant has
    // first strike or double strike.
    const skipFirstStrikeDamage =
        state.phase === "FIRST_STRIKE_DAMAGE" &&
        hadAttackers &&
        !anyCombatantHasFirstOrDoubleStrike(state);

    // An auto-phase entry may have enqueued a pending choice (CR 608.2,
    // 502.1 — e.g. UNTAP under Winter Orb prompts the active player to
    // pick which land to untap). In that case do NOT recurse: the engine
    // is suspended awaiting input, and the submitter (`selectResolutionChoice`
    // / `submitResolutionChoice`) is responsible for re-entering this function
    // once the choice is committed. Priority has already been routed to
    // the chooser by the phase-entry hook.
    if ((state.pendingChoices?.length ?? 0) > 0) {
        return traversed;
    }

    // CR 514.3 / 514.3a — CLEANUP is an AUTO_PHASE, so without this the
    // recursion below would step straight into the next turn and silently throw
    // away the one priority window the cleanup step is allowed to open. The
    // `pendingChoices` early-return above does NOT cover it: a fired
    // `next-cleanup-step` delayed trigger enqueues no choice at all — it puts a
    // StackItem on the stack and hands the active player priority, which is
    // exactly the state this flag records.
    const cleanupWindowOpen =
        state.phase === "CLEANUP" && !!state.pendingExtraCleanupStep;

    if (
        !cleanupWindowOpen &&
        (AUTO_PHASES.has(state.phase) ||
            drawStepSkippedForActivePlayer ||
            skipEmptyCombat ||
            skipFirstStrikeDamage)
    ) {
        // Auto-phase, empty combat, or a fully-skipped draw step (CR 500.8):
        // skip straight through (no priority given).
        traversed.push(...advancePhase(state));
    } else {
        // Priority phase: active player gets priority
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
    }

    return traversed;
}

/**
 * Drain auto-passes: while the current priority holder is in autoPassPlayers,
 * simulate their pass. Handles both stack resolution and phase advancement.
 * Stops when priority lands on a non-auto-pass player or a new turn begins
 * (which clears autoPassPlayers).
 */
export function drainAutoPasses(state: GameState): void {
    // Safety bound, and it is worth stating the arithmetic rather than a
    // remembered headroom, because hitting it does not error — the loop
    // `return`s with priority PARKED on a player who asked not to be asked,
    // and the client cannot recover (`computeAutoPassBlocked` refuses to
    // auto-pass for anyone in `autoPassPlayers`, and there is no server-side
    // priority timeout in `game.ts`). Every iteration is exactly one pass:
    //
    //   base turn        20  (10 priority steps x 2 seats: upkeep, draw,
    //                         precombat main, the 5 combat steps, postcombat
    //                         main, end step)
    //   per extra combat +10 (CR 500.8, issue #2886 — 5 more priority steps)
    //   first strike     +2  per combat that has one (CR 510.4 stops skipping
    //                         the first-strike damage step)
    //
    // and the `extraPhases` queue is unbounded — a script can stack grants.
    // 200 covers a turn with ~16 extra combats. Measured, not assumed: at the
    // old bound of 50 a four-extra-combat turn parked mid-drain (issue #3086,
    // whose restored declare-blockers window is the tenth of those 20 base
    // passes; the same turn cost 8 passes per unblockable combat before it).
    const maxIterations = 200;
    for (let i = 0; i < maxIterations; i++) {
        // Consume a queued "Pass Turn" intent: a player who pressed Enter
        // without priority is promoted into a rest-of-turn auto-pass the
        // moment priority lands on them (mirrors `endTurn`). CR 117 — a
        // standing intent to pass that fires on the next priority window.
        if (state.queuedEndTurn?.includes(state.priorityPlayerId)) {
            const promoted = state.autoPassPlayers ?? [];
            if (!promoted.includes(state.priorityPlayerId)) {
                promoted.push(state.priorityPlayerId);
            }
            state.autoPassPlayers = promoted;
            const remaining = state.queuedEndTurn.filter(
                (id) => id !== state.priorityPlayerId
            );
            state.queuedEndTurn = remaining.length > 0 ? remaining : undefined;
        }
        // Same promotion for a queued Pass Until Action (issue #5782); its
        // press-time stack baseline travels with it, pruned first to the
        // baseline objects still on the stack (stack ids are reused).
        prunePassUntilActionBaselines(state);
        promoteQueuedPassUntilAction(state, state.priorityPlayerId);

        // ADR 0047 (issue #3229 review) — a player who OWES INPUT is not a
        // player who can pass. The two guards further down catch a choice/target
        // raised BY a `resolveTopOfStack` inside this loop; this one catches one
        // that was already owed when the drain was ENTERED, which is the shape
        // every producer that raises before the drain leaves behind:
        // `processPendingActionTriggers` → `placeTriggersOnStack` →
        // `raiseTriggerTargetSelection` for a targeted trigger, and
        // `collectSelfCastTriggers`' own CR 603.3d sweep for a targeted cast
        // trigger (Ugin, Eye of the Storms). Every cast site in `game.ts` runs
        // `emitSpellCastEvent` → `processPendingActionTriggers` →
        // `drainAutoPasses` with `singleShotAutoPass` set to the caster, and the
        // raise resets `priorityPlayerId`/`passCount`
        // (`raiseTriggerTargetSelection`, `gre/rules.ts`) — so without this the
        // caster's single-shot matched again and was spent on a window they
        // never got, and an auto-passing OPPONENT then carried `passCount` to 2
        // and resolved the trigger with `targets: undefined`, leaving
        // `pendingTarget` pointing at a stack item that no longer existed.
        //
        // Scoped to the two PLAYER-INPUT shapes. A pending REFLEXIVE trigger is
        // not owed input — it is a trigger waiting to be placed, and
        // `processPendingActionTriggers` drains it — so it does not stop the
        // drain. Read through a local so the check does not NARROW
        // `state.pendingChoices` for the rest of the loop body: a
        // `resolveTopOfStack` below can populate it, and the guard that reads
        // `state.pendingChoices![0].playerId` must stay type-visible.
        const owesInput: boolean =
            state.pendingTarget !== undefined ||
            (state.pendingChoices?.length ?? 0) > 0;
        if (owesInput) return;

        // Pass Until Action stop (issue #5782): priority has reached a seat
        // whose soft pass was waiting for the opponent to act, and a new
        // opponent-controlled object (CR 113.8 — a spell, an activated
        // ability, or a trigger the opponent controls) is on the stack. The
        // intent is consumed and the seat keeps priority: a real response
        // window, nothing resolved or confirmed on its behalf.
        if (consumePassUntilActionStop(state, state.priorityPlayerId)) {
            if (
                !(state.autoPassPlayers ?? []).includes(state.priorityPlayerId)
            ) {
                // A single-shot pass parked for this seat must not outlive
                // the window it stopped in, or it would pass for them unasked
                // the next time priority lands on them.
                if (state.singleShotAutoPass === state.priorityPlayerId)
                    state.singleShotAutoPass = undefined;
                break;
            }
        }

        const autoPass = state.autoPassPlayers ?? [];
        const singleShot = state.singleShotAutoPass === state.priorityPlayerId;
        // A Phase Stop skip (ADR 0077) is the strict arm: `phaseStopSkips`
        // already implies an empty stack and no open declaration, so none of
        // the Pass Turn behaviours below (resolving, auto-confirming) is
        // reachable through it.
        if (
            !autoPass.includes(state.priorityPlayerId) &&
            !isPassingUntilAction(state, state.priorityPlayerId) &&
            !singleShot &&
            !phaseStopSkips(state, state.priorityPlayerId)
        )
            break;

        // CR 704.3 — this seat WOULD get priority, so state-based actions are
        // checked before its pass is taken, exactly as the mutation path checks
        // them before a human holder acts. Without it a run of auto-passed
        // resolutions saw no SBA until the run ended: a creature dealt lethal
        // damage by the first resolution stayed on the battlefield through the
        // next one (issue #5784; finding 3026). A check that raised input (a
        // legend-rule keep, a targeted trigger) ends the drain; one that put
        // triggers on the stack (CR 117.5) re-seated priority
        // (`placeTriggersOnStack`), so the loop re-reads the holder rather
        // than passing on a stale one.
        const holderBefore = state.priorityPlayerId;
        const passCountBefore = state.passCount;
        checkStateBasedActions(state);
        if (state.gameOver) return;
        // Through a local, as `owesInput` above: no narrowing of
        // `state.pendingChoices` for the resolution guards below.
        const sbaRaisedInput: boolean =
            state.pendingTarget !== undefined ||
            (state.pendingChoices?.length ?? 0) > 0;
        if (sbaRaisedInput) return;
        if (
            state.priorityPlayerId !== holderBefore ||
            state.passCount !== passCountBefore
        ) {
            // The parked single-shot pass was for the window before these
            // triggers existed; it is spent, never carried over them.
            if (state.singleShotAutoPass === holderBefore)
                state.singleShotAutoPass = undefined;
            continue;
        }
        if (singleShot) state.singleShotAutoPass = undefined;

        // Auto-confirm attackers with current selection when auto-passing
        if (
            state.phase === "DECLARE_ATTACKERS" &&
            state.combat &&
            !state.combat.confirmed
        ) {
            const activePlayer = getPlayer(state, state.activePlayerId);
            // CR 508.1d: fold in any eligible creature required to attack.
            // `defenderBattlefield` (issue #1948 review BLOCKER 1 follow-up)
            // must be a real array, not `undefined` — `validateAttackerEligibility`
            // only runs the (state-gated) attack-restriction scan when this
            // param is truthy, so an omitted value here would silently skip
            // an aura-granted "can't attack" (Hobble) on THIS auto-pass path
            // even after threading `state` through.
            const defenderBattlefield = getPlayer(
                state,
                getOpponentId(state, state.activePlayerId)
            ).battlefield;
            // CR 508.1c/508.1d — normalize through the SAME authority the
            // `confirmAttackers` mutation uses (`foldAttackRequirements`,
            // `gre/combat.ts`): requirements obeyed to the maximum the
            // battlefield-wide declared-attacker cap leaves room for, voluntary
            // picks only in the leftover slack. This auto-pass path confirms
            // without going through the mutation, so it must fold itself.
            state.combat.attackerIds = foldAttackRequirements(
                state.combat.attackerIds,
                getRequiredAttackerIds(
                    activePlayer.battlefield,
                    state,
                    defenderBattlefield,
                    state.allCreaturesMustAttack
                ),
                getAttackerCapEffect(state)?.max
            );
            const attackerIdList = state.combat.attackerIds;
            for (let j = 0; j < attackerIdList.length; j++) {
                const attackerId = attackerIdList[j];
                const card = activePlayer.battlefield.find(
                    (c) => c.id === attackerId
                );
                if (card) {
                    if (!card.staticAbilities.includes("vigilance")) {
                        // CR 708.9 / ADR 0013 — face-down attacker turns up as
                        // it taps to attack.
                        tapPermanent(state, card);
                    }
                    markAttacking(state, card);
                    // CR 506.3 — the shared declaration record (per-card +
                    // game-level), so this auto-confirm path cannot drift from
                    // the `confirmAttackers` mutation (issue #1944).
                    recordAttackerDeclared(state, card);
                }
            }
            state.combat.confirmed = true;
            state.combat.blockerAssignments = {};
            state.combat.blockersConfirmed = false;
            emitAttackersDeclaredEvents(state);
        }

        // Declare-blockers stop (CR 509.1) — mirrors the `passPriority` guard
        // in game.ts ("Must declare blockers before passing priority"). A
        // standing Pass Turn / auto-pass intent must NEVER skip the defending
        // player's block decision: while attackers are declared, blockers are
        // unconfirmed, and the defender has at least one legal block, halt the
        // drain and hand the defender a genuine declare-blockers window. Their
        // pass intent is preserved, so the drain resumes for the rest of the
        // turn once they confirm blockers.
        //
        // When the defender has no legal block, phase entry already set
        // `blockersConfirmed` (`autoConfirmNoLegalBlock`), so we only reach
        // this branch unconfirmed when a real block exists; the fall-through
        // auto-confirm below is a defensive no-op for any edge that slips past.
        if (
            state.phase === "DECLARE_BLOCKERS" &&
            state.combat &&
            !state.combat.blockersConfirmed
        ) {
            const defenderId = getOpponentId(state, state.activePlayerId);
            if (defenderHasAnyLegalBlock(state)) {
                state.priorityPlayerId = defenderId;
                return;
            }
            markDeclaredBlockers(state);
            state.combat.pendingBlockerId = undefined;
            state.combat.blockersConfirmed = true;
            recordBlockedAttackers(state);
            emitBlockersConfirmedEvents(state);
        }

        // Auto-confirm damage assignment when active player auto-passes
        if (
            (state.phase === "FIRST_STRIKE_DAMAGE" ||
                state.phase === "COMBAT_DAMAGE") &&
            state.combat &&
            state.combat.damageConfirmed === false
        ) {
            const kind: DamageKind =
                state.phase === "FIRST_STRIKE_DAMAGE"
                    ? "first-strike"
                    : "regular";
            // CR 616.1 — a step suspended on a replacement-order choice
            // stops the drain; the answer resumes it.
            if (
                !dealCombatDamageStep(
                    state,
                    state.combat.damageAssignments ?? {},
                    kind
                )
            )
                return;
            state.combat.damageConfirmed = true;
        }

        state.passCount += 1;

        if (state.passCount >= 2 && state.stack.length > 0) {
            resolveTopOfStack(state);
            if ((state.pendingChoices?.length ?? 0) > 0) {
                // Resolution suspended on a pending choice (CR 608.2) — this also
                // covers the reflexive Madness cast-choice (CR 702.35a), pushed
                // as a blocking pending choice. Priority moves to the chooser and
                // auto-drain stops; the submit mutation resumes from here.
                state.priorityPlayerId = state.pendingChoices![0].playerId;
                return;
            }
            if (state.pendingTarget) {
                // Resolution requested a copy-retarget (CR 707.10c, Fork) —
                // priority moves to the chooser and auto-drain stops until
                // they select or decline new targets.
                state.priorityPlayerId = state.pendingTarget.playerId;
                return;
            }
            state.priorityPlayerId = state.activePlayerId;
            state.passCount = 0;
            // CR 704.3 — the active player would get priority now. The check
            // before an auto-pass (above) never runs for a holder who KEEPS
            // the window, and the drain then hands this state back to a
            // caller that may persist it: a creature this resolution dealt
            // lethal damage must already be gone (issue #5784). Input it
            // raises stops the next iteration at its `owesInput` guard.
            checkStateBasedActions(state);
            if (state.gameOver) return;
        } else if (state.passCount >= 2 && state.stack.length === 0) {
            advancePhase(state);
            // An auto-phase entry may have suspended on a pending choice (CR
            // 514.1 CLEANUP discard, CR 502.1 Winter-Orb untap-pick). advancePhase
            // does NOT recurse past it, but advanceTurn never ran, so
            // autoPassPlayers is still set — without this guard the loop would
            // call advancePhase again and skip the suspended step, landing in the
            // next turn's UNTAP with the discard prompt still owed. Halt here and
            // route priority to the chooser (mirrors the resolveTopOfStack guard).
            if ((state.pendingChoices?.length ?? 0) > 0) {
                state.priorityPlayerId = state.pendingChoices![0].playerId;
                return;
            }
            // advanceTurn clears autoPassPlayers, so the loop will exit naturally
        } else {
            state.priorityPlayerId = getOpponentId(
                state,
                state.priorityPlayerId
            );
        }
    }
}

/** The four `GameState` facts the CR 307.1 sorcery window reads: the phase,
 *  the stack (only its length), the active player and the priority holder.
 *  A full `GameState` satisfies it unchanged. */
export type SorceryWindowView = {
    readonly phase: Phase;
    readonly stack: { readonly length: number };
    readonly activePlayerId: string;
    readonly priorityPlayerId: string;
};

/** CR 307.1 / 601.3a — the CASTER-AWARE sorcery window: `playerId` may take a
 *  sorcery-speed action only during one of THEIR OWN main phases, while the
 *  stack is empty and THEY hold priority.
 *
 *  The player-agnostic {@link isSorceryTiming} answers "is the turn currently
 *  in ITS active player's sorcery window", which is the right question only
 *  when the asker already knows the subject IS the active player. Asked on
 *  behalf of anyone else it silently answers about a different player —
 *  reporting a sorcery window to the non-active player throughout the
 *  opponent's main phases (issue #1690). Every per-player timing decision
 *  (`castTimingBaseLegal`) must use this form; `isSorceryTiming` is only its
 *  active-player specialisation.
 *
 *  Typed on {@link SorceryWindowView}, the four facts it reads, so the
 *  client's ability-menu hint (`sorceryWindowOpenInView`,
 *  `src/lib/card-utils.ts`) asks THIS predicate rather than a narrowed copy
 *  (issue #10318). */
export function isSorceryTimingFor(
    state: SorceryWindowView,
    playerId: string
): boolean {
    return (
        (state.phase === "PRECOMBAT_MAIN" ||
            state.phase === "POSTCOMBAT_MAIN") &&
        state.stack.length === 0 &&
        state.activePlayerId === playerId &&
        state.priorityPlayerId === playerId
    );
}

/** Sorcery window of the ACTIVE player only — exactly
 *  `isSorceryTimingFor(state, state.activePlayerId)`, kept for tests and
 *  turn-scoped questions. Production callers name their subject with
 *  {@link isSorceryTimingFor}. */
export function isSorceryTiming(state: GameState): boolean {
    return isSorceryTimingFor(state, state.activePlayerId);
}

/** CR 307.1 / 117.1a / 601.3a — true iff `playerId` casting a spell RIGHT NOW
 *  could not have been done at sorcery speed: exactly the condition "if you
 *  cast it any time a sorcery couldn't have been cast" clauses (Necromancy,
 *  PRD #1975 / #2392, issue #2473) key on. A pure negation of
 *  {@link isSorceryTimingFor} kept as its own named export so every producer
 *  reads the SAME sense of the flag instead of each re-deriving
 *  `!isSorceryTimingFor(...)` and risking an accidental double negative at one
 *  of them. This is a board-state SNAPSHOT, not a legality verdict — it is
 *  computed and stamped regardless of whether the cast itself was legal at
 *  instant speed.
 *
 *  WHEN to call it (issue #2473 round-1 review): at the moment the cast is
 *  PROPOSED (CR 601.2a), never at the moment the stack item is built. On the
 *  mutation path that means once, in `announceCast` (`convex/game.ts`), with
 *  the value threaded to the commit on `PendingTarget`/`PendingCast`; a cast
 *  spans several mutations (target selection, mana payment), and activating a
 *  mana ability is itself part of casting (CR 601.2g), so a commit-time
 *  re-derivation can see a suspended triggered mana ability (CR 605.4a —
 *  Fertile Ground's colour pick) on the stack and call an ordinary
 *  sorcery-speed cast off-timing. The five sites that build a spell stack item
 *  in ONE step — the two bot search executors (`applyMove.ts` /
 *  `search.ts`), the AI dominance probe (`ai/dominance.ts`) and the two
 *  cast-during-resolution primitives (`castChosenSpell` / `castFaceDown`,
 *  `state.ts`) — call it immediately pre-push, where the two moments coincide. */
export function wasCastOffSorceryTiming(
    state: GameState,
    playerId: string
): boolean {
    return !isSorceryTimingFor(state, playerId);
}
