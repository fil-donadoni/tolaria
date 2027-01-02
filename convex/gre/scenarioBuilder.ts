/**
 * Pure `GameState` builder for debug scenarios (issue #1424, PRD #1423).
 *
 * Factored out of the `debugSetupScenario` Convex mutation (`convex/game.ts`)
 * so the exact same state-construction logic is callable from a vitest test
 * (no Convex runtime, no `ctx.db`) AND from the mutation — the blade-scenario
 * harness (#1423) builds a scenario's `GameState` in-process via this
 * function. `debugSetupScenario` now delegates to it: a pure refactor, zero
 * behavior change to the Debug panel or existing scenarios.
 *
 * Pure and synchronous: no `ctx`, no `await`. Takes an already-fetched base
 * `GameState` (a fresh game's snapshot, mulligan phase and all) and a
 * `ScenarioSpec`, and returns a NEW state with the scenario applied — the
 * input is never mutated (the function clones internally).
 */

import {
    isOffBoardSourceId,
    isOnBoardSource,
    offBoardSourceId,
    sourceKeyInstanceId,
} from "./damageSourceIdentity";
import { DASH_RETURN_TRIGGER_ID, WARP_EXILE_TRIGGER_ID } from "./warp";
import { delayedHeadEvents } from "./delayedTriggerHead";
import {
    isFaceDownSentinelId,
    getCardByName as getCatalogueCardByName,
    tokenDefinitionId,
    tokenShapeId,
    tokenSpecFromDefinitionId,
    tryGetCardByName,
    tryGetDefinition,
} from "../cards";
import { declaresLayer2to5StaticEffect } from "../cards/registry";
import { INSET_SPELL_KINDS, insetSpellDefinitionId } from "../cards/insetSpell";
import {
    lockStateOfDefinitionId,
    splitSideOfDefinitionId,
} from "../cards/splitCard";
import { halfLockStateOf, setUnlockedHalves } from "./unlock";
import { isTwinDefinitionId, parentIdOfTwin } from "../cards/twinId";
import { modalBackFaceParentId } from "../cards/modalDfc";
import {
    backFaceDefinitionIdOf,
    stampBackFaceForEntry,
    stampModalBackFace,
} from "./transform";

/** CR 716.4 / 709.4 / 712.6e — the name→card resolution EVERY builder in this
 *  module uses, with the one thing a scenario may never name: a HALF of a card
 *  that is not a card in any zone.
 *
 *  "In every zone except the stack, and while on the stack not as an Adventure,
 *  an adventurer card has only its normal characteristics." A scenario places
 *  cards into hands, battlefields, graveyards, libraries and exile — never onto
 *  the stack as an Adventure — so an entry naming "Petty Theft" would seed an
 *  Instant that is not a card in any zone the rules admit, with no card-index
 *  row and no path back to its front face. A split card's half is the same
 *  case (CR 709.4 — its characteristics are the two halves combined in every
 *  zone but the stack). The validators (`debugScenarios.ts`,
 *  `debugScenarioGenerator.ts`) reject both first with a readable message;
 *  this is the backstop that makes the builder itself fail closed, because a
 *  spec can also arrive from a seeded backlog file that never passed through
 *  them (PR #3302 review finding 5).
 *
 *  A modal double-faced card's BACK face is the one twin that passes, and it
 *  resolves to the twin itself: that is the identity a back-face-up permanent
 *  PRESENTS (CR 712.6e), which every by-definition-id match in this module
 *  (`attachedTo`, combat) compares against. {@link placedCard} is what turns
 *  it back into the card that gets placed (issue #4767). */
function getCardByName(name: string) {
    const def = getCatalogueCardByName(name);
    if (isTwinDefinitionId(def.id) && !modalBackFaceParentId(def.id)) {
        throw new Error(unplaceableTwinMessage(name, def.id));
    }
    // CR 702.73a — the name lookup returns the raw row, whose subtype line misses
    // a keyword-defined type and would differ from every later read of the card.
    // Only that line: the rest of the raw row is what a spec's defaults key on.
    const line = tryGetDefinition(def.id)?.subtypes;
    return line && line !== def.subtypes ? { ...def, subtypes: line } : def;
}

/** The refusal {@link getCardByName} throws, naming the half for what it IS —
 *  it only says "Adventure" when the name is one (issue #4767: the old message
 *  called every twin an Adventure, a modal back face included). */
function unplaceableTwinMessage(name: string, twinId: string): string {
    const parentId = parentIdOfTwin(twinId) ?? twinId;
    const parent = tryGetDefinition(parentId);
    const parentName = parent?.name ?? parentId;
    const inset = parent?.insetSpell;
    if (inset && insetSpellDefinitionId(parentId, inset.kind) === twinId) {
        return `"${name}" is the ${INSET_SPELL_KINDS[inset.kind].insetLabel} of "${parentName}", not a card that can be placed in a zone (CR 716.4 / 723.4) — name "${parentName}"`;
    }
    if (splitSideOfDefinitionId(twinId)) {
        return `"${name}" is one half of the split card "${parentName}", not a card that can be placed in a zone (CR 709.4) — name "${parentName}"`;
    }
    return `"${name}" names a part of "${parentName}", not a card that can be placed in a zone — name "${parentName}"`;
}

/** CR 712.6a / 712.6e (issue #4767) — the CARD an entry naming `name` places
 *  in `zone`, and whether it is placed with its back face up.
 *
 *  Naming a modal double-faced card's back face places the card that carries
 *  it: on the battlefield back face up, exactly as the live land play leaves
 *  it (`stampModalBackFace`); in every other zone as its front face,
 *  since "while a double-faced card is outside the game or in a zone other
 *  than the battlefield or stack, it has only the characteristics of its front
 *  face." Any other name places what it names, front face up. */
function placedCard(
    name: string,
    zone: "hand" | "battlefield" | "library" | "graveyard" | "exile"
): { def: ReturnType<typeof getCardByName>; backFaceUp: boolean } {
    const named = getCardByName(name);
    const frontId = modalBackFaceParentId(named.id);
    if (!frontId) return { def: named, backFaceUp: false };
    const front = tryGetDefinition(frontId);
    if (!front) {
        throw new Error(
            `"${name}" is a modal back face whose front face "${frontId}" is not in the registry.`
        );
    }
    return { def: front, backFaceUp: zone === "battlefield" };
}
import { ensureLayer6Base, INDEFINITE_SOURCE_ID, syncLayer6 } from "./layer6";
import { COLOR_OVERRIDE_SOURCE_ID } from "../cards/effectiveColors";
import { stampWorldPermanents } from "./sba";
import { ensureLayers2to5Base, syncLayers2to5 } from "./layers2to5";
import { CREATURE_SUBTYPES } from "../oracle/grammar/shared/subtypes";
import { basicLandsForColors, getColorsFromCost } from "../cards/colors";
import { findTokenSpec, listTokenCatalogue } from "../cards/tokenCatalogue";
import { currentAbilityId } from "../cards/retiredAbilityIds";
import { isRegisteredEmblem } from "../cards/emblems";
import { theRingText } from "../cards/theRing";
import type {
    AnimateSpec,
    AnimateSpecWithPT,
    CardType,
    Color,
    CopyExcept,
    GameEvent,
    TargetSelection,
    TokenSpec,
} from "../cards/types";
import {
    combatantRefName,
    resolveScenarioBattlefieldCounters,
    type ScenarioAttackTarget,
    type ScenarioCombatSide,
    type ScenarioDamageAssignment,
    type ScenarioDamageRecipient,
    type ScenarioEnlist,
    type ScenarioCombatantRef,
    type ScenarioCard,
    type ScenarioContinuousEffect,
    type ScenarioContinuousEffectPayload,
    type ScenarioDepartedAttacker,
    type ScenarioDepartedBlocker,
    type ScenarioRestrictedMana,
    type ScenarioResolutionCheckpoint,
    type ScenarioSpec,
    type ScenarioSeatTurnHistory,
    type ScenarioCastTimingFlashGrant,
    type ScenarioStackItem,
    type ScenarioStackTarget,
    type ScenarioObjectRef,
    type ScenarioTriggerEvent,
    type ScenarioZoneObjectRef,
    type ScenarioKeywordTrigger,
    type ScenarioCastModeFlag,
    type ScenarioCostSnapshot,
    type ScenarioCostTapped,
    type ScenarioSourceLki,
    type ScenarioDepartedSource,
    type ScenarioExiledCardRef,
    KEYWORD_TRIGGER_SUBJECT_ZONE,
    SCENARIO_CAST_MODE_FLAGS,
    SCENARIO_CAST_ROUTE_KEYS,
    SCENARIO_CARD_HISTORY_REF_KEYS,
    SCENARIO_CARD_HISTORY_VALUE_KEYS,
    SCENARIO_ZONE_CHANGE_VALUE_KEYS,
    type ScenarioExileHeld,
    type ScenarioZoneChange,
    type ScenarioDelayedTrigger,
    type ScenarioDelayedPayloadValue,
    type ScenarioDamageTriggeredLifegain,
    type ScenarioDamageShields,
    type ScenarioShieldRecipient,
    type ScenarioContinuousEffectDuration,
    isDelayedTriggerTiming,
    SCENARIO_CARD_CHOICE_VALUE_KEYS,
    type ScenarioCardChoices,
    type ScenarioCardOverlays,
    type ScenarioAbilityGrant,
    type ScenarioCardTimestamps,
    type ScenarioColorSet,
    type ScenarioControlLedger,
    type ScenarioEnchantRestriction,
    type ScenarioGrantedAbility,
    type ScenarioEmblem,
    type ScenarioMonarchReturnWatch,
    type ScenarioLandEntry,
    type ScenarioLandEntryAnswers,
    type ScenarioSourceTappedPT,
    type ScenarioSubtypeSet,
    type ScenarioCapturedBinding,
    type ScenarioCapturedValue,
    SCENARIO_SPELL_DEPARTURE_FLAGS,
    SCENARIO_SPELL_RIDER_FLAGS,
    type ScenarioSpellRiderFlag,
    castRouteValueCarried,
    type ScenarioCardHistory,
    copyCastRouteValue,
    type ScenarioCastRoute,
    type ScenarioSpellDepartureFlag,
} from "../debugScenarioSpec";
import {
    definitionBindingFamilies,
    lowerBindingRow,
    lowerResolutionCheckpoint,
    rebuildCollectedChoices,
} from "./resolutionCheckpoint";
import { raiseTriggerTargetSelection } from "./rules";
import {
    type CardInstanceState,
    type DamageRedirection,
    type DelayedTriggerInstance,
    type ExileReturnBundle,
    type Duration,
    type GameState,
    type PendingChoice,
    type PlayerState,
    type RestrictedMana,
    type StackItem,
    type StagedEntryAnswers,
    allocInstanceId,
    allocStaticTimestamp,
    animatePermanentAsCreature,
    applyAbilityLossHold,
    applyKeywordCounterGrant,
    beginApplyingStaticEffects,
    buildSelfCastTriggerItem,
    createTokenPermanents,
    exileFaceDownCard,
    getOpponentId,
    isDepartedCombatantId,
    isStacklessLandEntryPay,
    mintDepartedCombatantId,
    putEmblemIntoCommandZone,
    pushContinuousEffect,
    recomputeContinuousEffects,
    refreshLandPlayLock,
    resolveTopOfStack,
    stampGraveyardStaticSources,
    targetKey,
} from "./state";
import { replayLandPlay, reraiseEffectLandEntryChoice } from "./playLand";
import { playLandFaceDefinition } from "./modalLandPlay";
import {
    clearPlayerRestrictions,
    lowerPlayerRestrictions,
    seedPlayerRestrictions,
} from "./scenarioPlayerRestrictions";
import {
    lowerCardCombatRules,
    lowerGameCombatRules,
    seedCardCombatRules,
    seedGameCombatRules,
    type CombatRuleNames,
    type PendingCombatRules,
} from "./scenarioCombatRules";
import {
    lowerCardTurnStructure,
    lowerGameTurnStructure,
    seedCardTurnStructure,
    seedGameTurnStructure,
    type PendingTurnStructure,
} from "./scenarioTurnStructure";
import {
    lowerManaModifiers,
    lowerNotedMana,
    seedManaModifiers,
    seedNotedMana,
    type PendingNotedMana,
} from "./scenarioManaModifiers";
import {
    lowerClientAutomation,
    seedClientAutomation,
} from "./scenarioClientAutomation";
import {
    applyCardCastPermission,
    clearCastPermissions,
    lowerCardCastPermission,
    lowerCastPermissions,
    lowerPrepared,
    seedCastPermissions,
    seedPrepared,
} from "./scenarioCastPermissions";
import type {
    ContinuousEffect,
    ContinuousEffectExpiry,
    ContinuousEffectPayload,
    ContinuousEffectSlot,
} from "./continuousEffects";
import { getKeywordCounterGrant } from "../cards/mechanicsRegistry";
import { applyCopy, type CopySource } from "./copy";
import { copiableValuesOf, copyExceptOf } from "./identitySwap";
import {
    applyZoneCharacteristics,
    refreshOffBattlefieldCharacteristics,
} from "./zoneCharacteristics";
import { resolveEntersWithCounters } from "../cards/entersWith";
import { turnFaceDown, isFaceDownExile } from "./faceDown";
import { startFirstTurn } from "./mulligan";
import {
    isWrittenGrantRow,
    lowerTimestampOrder,
    restampInSpecOrder,
    stampRankedSources,
    writtenAbilityGrants,
} from "./scenarioTimestamps";
import { computeExpectedInput } from "./expectedInput";
import { buildActivatedAbilityStackItem } from "./activationCommit";
import {
    buildMadnessReflexiveTrigger,
    buildReboundReflexiveTrigger,
    buildTriggerItem,
    buildWarpExileTrigger,
} from "./triggers";
import {
    lowerTriggerEvent,
    rebuildTriggerEvent,
    stackTriggerReadsItsEvent,
} from "./triggerEventVocabulary";
import {
    isPlaneswalker,
    PLACEHOLDER_CARD_ID,
    withoutSubtypesOfRemovedTypes,
} from "./constants";
import { MANA_COLORS } from "./manaColors";
import {
    markAttacking,
    markDeclaredBlockers,
    playersAttackedByAttackers,
    recordAttackerDeclared,
    stampAttackedPlayers,
    validateDeclaredBlockers,
} from "./combat";
import { bandIdFor, recordBlockedAttackers } from "./banding";
import {
    attackSacrificeTaxSelection,
    beginAttackManaTax,
} from "./attackDeclaration";
import { findCardInAnyZone } from "./lookup";
import type { Phase } from "./types";
import type { WireCharacteristics } from "./wireCharacteristics";
import { openPeekTopCount } from "./libraryKnownRuns";
import { beginLifeSeries } from "./gameRecord";
import {
    CARD_STATE_ALLOWLIST,
    CARD_STATE_WIRE_ONLY_KEYS,
    COMBAT_STATE_ALLOWLIST,
    GAME_STATE_ALLOWLIST,
    GAME_STATE_DISPOSITIONS,
    PLAYER_STATE_ALLOWLIST,
    PLAYER_STATE_DISPOSITIONS,
    carriesValue,
    judgedAnywayKeys,
    stackKeysCarriedBy,
    uncapturedKeys,
    type StackEntryKind,
} from "./loweringDispositions";

/** CR 106.4 / 603.3 / 502.1 (issue #3451) — stamp one battlefield entry's
 *  TAP STATE onto the instance the rebuild just placed: the two markers that
 *  make a tap irreversible (`manaCommitted`, `tapTriggerCommitted` — either one
 *  makes `tapUntap`'s untap-to-refund toggle refuse the source) plus the
 *  CR 502.1 untap-step snapshot an "if ~ started the turn untapped" upkeep
 *  trigger reads (Rasputin Dreamweaver).
 *
 *  All three are written only when the entry asks for them: absent means the
 *  engine's own default (a reversible tap, a permanent that did not start the
 *  turn untapped), which is the minimal shape `specFromState` produces.
 *
 *  What is deliberately NOT staged here is the tap's UNDO BOOKKEEPING —
 *  `chosenMana`, `chosenManaGrant`, `tapBonusMana`, `manaPaidThisTap`,
 *  `lifePaidThisTap`, `exertedThisTap`, `manaCounterRemoval`. Those exist so `untapSourceFromPayment`
 *  can give back exactly what a tap took — and a REBUILT position has no tap to
 *  give anything back for. Staging them would let a rebuilt untap ADD life,
 *  counters and cost mana that this position never paid; see
 *  `CARD_STATE_ALLOWLIST`. (Issue #3451 argued this from the mana pool being
 *  unlowerable; issue #3460 lowered the pool, and the argument is unchanged —
 *  it never rested on the pool's contents but on the absent tap. A captured
 *  pool now arrives in full, and it arrives with no undo ledger behind it,
 *  which is exactly right: nothing was taken to give back.) */
function applyTapState(card: CardInstanceState, entry: ScenarioCard): void {
    if (entry.manaCommitted) card.manaCommitted = true;
    if (entry.tapTriggerCommitted) card.tapTriggerCommitted = true;
    if (entry.startedTurnUntapped) card.startedTurnUntapped = true;
}

/** CR 702.33d / 603.4 / 601.2h — the cast facts a permanent kept from the
 *  spell it was, stamped as `finalizeSpellResolution` stamps them: the kicked
 *  flag, the two additional-cost payment records, the mana spent to cast
 *  it and the evoke marker (CR 702.74a). The rebuild places a permanent instead of resolving it, so nothing else
 *  writes them, and every ability or trigger the permanent puts on the stack
 *  spreads them (CR 608.2h). Each record is copied, so a later edit of the
 *  rebuilt state never writes back into the spec. */
function applyCastRecord(card: CardInstanceState, entry: ScenarioCard): void {
    if (entry.wasKicked) card.wasKicked = true;
    if (entry.kickerPayments) card.kickerPayments = { ...entry.kickerPayments };
    if (entry.unkickedCostPayments) {
        card.unkickedCostPayments = { ...entry.unkickedCostPayments };
    }
    if (entry.notedManaSpentOnCast) {
        card.notedManaSpentOnCast = { ...entry.notedManaSpentOnCast };
    }
    // CR 702.74a — "if its evoke cost was paid": the condition of the evoke
    // sacrifice trigger, read on the permanent.
    if (entry.evoked) card.evoked = true;
}

/** CR 602.5 (issue #3448) — the per-turn activation tallies a scenario entry
 *  declares, cleaned of the counts that say nothing: a key at zero or below
 *  means "not activated this turn", which is exactly what an ABSENT key
 *  already means, so keeping one would rebuild into a spec `specFromState`
 *  never writes and make the round trip non-minimal. Returns `undefined` when
 *  nothing survives, so the caller leaves the instance's `activationsThisTurn`
 *  unset (the builder's minimal shape, as `counters` does). */
function resolveScenarioActivations(
    activations: Record<string, number> | undefined
): Record<string, number> | undefined {
    if (!activations) return undefined;
    const out: Record<string, number> = {};
    const entries2 = Object.entries(activations);
    for (let i = 0; i < entries2.length; i++) {
        const [abilityId, count] = entries2[i];
        if (count > 0) out[abilityId] = count;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 606.3 — stamp the entry's loyalty-activation tally onto the instance.
 *  A count at or below zero is "none this turn", the engine's own unset
 *  default, so it leaves the field absent (the `activations` rule above). */
function applyLoyaltyActivations(
    card: CardInstanceState,
    entry: ScenarioCard
): void {
    const n = entry.loyaltyActivations;
    if (n !== undefined && n > 0) card.loyaltyActivationsThisTurn = n;
}

/** CR 608.2h / 603.10a / 400.7 — stamp a departed card's record: the counters
 *  it left the battlefield with (last known information a dies trigger reads,
 *  and which the trigger item spreads), its this-turn graveyard arrival stamp
 *  and its cast-spell graveyard record (CR 608.2n / 701.6a). Written exactly
 *  as lowered, in whatever zone the entry places the card, so a round trip is
 *  lossless; an empty counter record is the engine's own "none" (the
 *  departure funnel deletes it), so it leaves the field absent. */
function applyDepartureRecord(
    card: CardInstanceState,
    entry: ScenarioCard
): void {
    const counters = entry.countersAtLeave;
    if (counters && Object.keys(counters).length > 0) {
        card.countersAtLeave = { ...counters };
    }
    if (entry.putIntoGraveyardThisTurn) {
        card.putIntoGraveyardThisTurn =
            entry.putIntoGraveyardThisTurn === "battlefield"
                ? "battlefield"
                : true;
    }
    if (entry.castSpellInGraveyard) card.castSpellInGraveyard = true;
}

/** CR 400.7d / 107.3m — stamp the facts the card kept from the way it was
 *  cast or entered (`ScenarioCard.castRoute`), each copied verbatim onto the
 *  engine field of the same name. The rebuild places a card instead of
 *  casting it, so nothing else writes them: a dashed creature that is not
 *  `dashed` never returns, an X creature without `chosenXOnCast` reads X as 0.
 *  Any zone, as `lowerCastRoute` found them. */
function applyCastRoute(card: CardInstanceState, entry: ScenarioCard): void {
    const route = entry.castRoute;
    if (!route) return;
    for (let i = 0; i < SCENARIO_CAST_ROUTE_KEYS.length; i++) {
        const key = SCENARIO_CAST_ROUTE_KEYS[i];
        const value = route[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        (card as Record<string, unknown>)[key] = copyCastRouteValue(value);
    }
}

/** CR 400.7d — the inverse of {@link applyCastRoute}: the cast-route facts a
 *  card carries, or `undefined` when it carries none. */
function lowerCastRoute(
    card: CardInstanceState
): ScenarioCastRoute | undefined {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_CAST_ROUTE_KEYS.length; i++) {
        const key = SCENARIO_CAST_ROUTE_KEYS[i];
        const value = card[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        out[key] = copyCastRouteValue(value);
    }
    return Object.keys(out).length > 0 ? (out as ScenarioCastRoute) : undefined;
}

/** Issue #12465 — stamp the history values a card keeps about itself
 *  (`ScenarioCard.history`, the scalar and ability-keyed half), each copied
 *  verbatim onto the engine field of the same name. The rebuild places a card
 *  rather than playing its history out, so nothing else writes them: a spent
 *  exhaust ability (CR 702.177a) would be offered again, a creature dealt
 *  deathtouch damage (CR 702.2b) would survive the next state-based action
 *  check. Any zone, as `lowerCardHistory` found them. The reference half waits
 *  for every card to be placed ({@link seedCardHistoryRefs}). */
function applyCardHistoryValues(
    card: CardInstanceState,
    entry: ScenarioCard
): void {
    const history = entry.history;
    if (!history) return;
    for (let i = 0; i < SCENARIO_CARD_HISTORY_VALUE_KEYS.length; i++) {
        const key = SCENARIO_CARD_HISTORY_VALUE_KEYS[i];
        const value = history[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        (card as Record<string, unknown>)[key] = structuredClone(value);
    }
}

/** One placed card whose history names other objects, resolved once every
 *  card is placed ({@link seedCardHistoryRefs}). */
type PendingHistoryRefs = {
    card: CardInstanceState;
    history: ScenarioCardHistory;
};

/** CR 120.1 (issue #12465) — the reference half of a placed card's history:
 *  each zone reference resolved to the rebuilt object's instance id, in the
 *  declared order, matched on PRESENTED definition id among the same-named
 *  objects of that seat's zone exactly as a stack event's reference is. Run
 *  after the whole board is placed, since a reference can name a card listed
 *  later in `spec.cards`. A reference the board does not hold THROWS, as every
 *  other spec reference does: a creature whose damage source the rebuild
 *  cannot find is a different position under the same label. */
function seedCardHistoryRefs(
    state: GameState,
    pending: PendingHistoryRefs[],
    mySeatId: string
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, history } = pending[i];
        for (let j = 0; j < SCENARIO_CARD_HISTORY_REF_KEYS.length; j++) {
            const key = SCENARIO_CARD_HISTORY_REF_KEYS[j];
            const refs = history[key];
            if (!refs || refs.length === 0) continue;
            card[key] = refs.map(
                (ref) =>
                    resolveScenarioZoneRef(
                        state,
                        ref,
                        mySeatId,
                        `a card's ${key}`
                    ).id
            );
        }
    }
}

/** CR 400.1 — the rebuilt object a {@link ScenarioZoneObjectRef} names:
 *  matched on PRESENTED definition id among the same-named objects of that
 *  seat's zone, exactly as a stack event's reference is. A reference the board
 *  does not hold THROWS, as every other spec reference does: `what` names the
 *  field that holds it. */
function resolveScenarioZoneRef(
    state: GameState,
    ref: ScenarioZoneObjectRef,
    mySeatId: string,
    what: string
): CardInstanceState {
    const player = state.players.find((p) =>
        ref.seat === "me" ? p.id === mySeatId : p.id !== mySeatId
    )!;
    const defId = combatDefId(ref.name);
    const found = zoneRefPool(player, ref.zone).filter(
        (c) => (c.card as { id?: string }).id === defId
    )[ref.nth ?? 0];
    if (!found) {
        throw new Error(
            `buildStateFromScenario: ${what} names "${ref.name}" (nth ${ref.nth ?? 0}) in ${ref.seat}'s ${ref.zone}, but that zone holds no such object.`
        );
    }
    return found;
}

/** Issue #12466 — stamp the zone-change riders a card carries
 *  (`ScenarioCard.zoneChange`, its verbatim half), each onto the engine field
 *  of the same name: the look-back keywords it left the battlefield with
 *  (CR 603.10a), and the two exile-instead replacements (CR 614.1a). The
 *  rebuild places a card rather than playing out what put them there, so
 *  nothing else writes them: a Disintegrated creature would die to the
 *  graveyard. The exile link waits for every card to be placed
 *  ({@link seedZoneChangeRefs}). */
function applyZoneChangeValues(
    card: CardInstanceState,
    entry: ScenarioCard
): void {
    const zoneChange = entry.zoneChange;
    if (!zoneChange) return;
    for (let i = 0; i < SCENARIO_ZONE_CHANGE_VALUE_KEYS.length; i++) {
        const key = SCENARIO_ZONE_CHANGE_VALUE_KEYS[i];
        const value = zoneChange[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        (card as Record<string, unknown>)[key] = structuredClone(value);
    }
}

/** One placed card whose zone-change block names its exiling source,
 *  resolved once every card is placed ({@link seedZoneChangeRefs}). */
type PendingZoneChangeRef = {
    card: CardInstanceState;
    zoneChange: ScenarioZoneChange;
};

/** CR 607.2a (issue #12466) — the exile link of each placed card: the
 *  instance id of the object it was exiled "with", and a token's links to its
 *  creator, resolved on the finished board because the object named can be
 *  listed later in `spec.cards`. */
function seedZoneChangeRefs(
    state: GameState,
    pending: PendingZoneChangeRef[],
    mySeatId: string
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, zoneChange } = pending[i];
        if (zoneChange.exiledBy) {
            card.exiledBySourceId = resolveScenarioZoneRef(
                state,
                zoneChange.exiledBy,
                mySeatId,
                "a card's exiledBy"
            ).id;
        }
        // CR 607.1 / 603.10a (issue #12475) — the token's creator and the
        // creator's token, each the rebuilt object's instance id.
        for (let j = 0; j < TOKEN_LINK_KEYS.length; j++) {
            const [field, key] = TOKEN_LINK_KEYS[j];
            const ref = zoneChange[key];
            if (!ref) continue;
            card[field] = resolveScenarioZoneRef(
                state,
                ref,
                mySeatId,
                `a card's ${key}`
            ).id;
        }
    }
}

/** CR 610.3 / 603.7a (issue #12466) — the exile-and-return records
 *  (`spec.exileHeld`), each object resolved to its rebuilt instance on the
 *  finished board, in the declared order (the order a source holding two
 *  returns them in). The host returns to its owner, the seat of the exile it
 *  sits in. Each record gets a fresh bundle id, as the engine's own exile
 *  does. */
function seedExileHeld(
    state: GameState,
    held: readonly ScenarioExileHeld[] | undefined,
    mySeatId: string
): void {
    if (!held || held.length === 0) return;
    const bundles: ExileReturnBundle[] = [];
    for (let i = 0; i < held.length; i++) {
        const entry = held[i];
        const resolve = (ref: ScenarioZoneObjectRef, role: string) =>
            resolveScenarioZoneRef(
                state,
                ref,
                mySeatId,
                `exileHeld[${i}].${role}`
            );
        const linked = (
            refs: ScenarioZoneObjectRef[] | undefined,
            role: string
        ) =>
            (refs ?? []).map((ref) => {
                const card = resolve(ref, role);
                return { id: card.id, ownerId: card.ownerId };
            });
        const host = resolve(entry.host, "host");
        const meldPartners = linked(entry.meldPartners, "meldPartners");
        bundles.push({
            id: allocInstanceId(state),
            sourceId: resolve(entry.source, "source").id,
            hostId: host.id,
            hostOwnerId: host.ownerId,
            attached: linked(entry.attached, "attached"),
            ...(meldPartners.length > 0 ? { meldPartners } : {}),
            counters: { ...(entry.counters ?? {}) },
            returnTapped: entry.returnTapped === true,
        });
    }
    state.exileHeld = bundles;
}

/** CR 614.12a — stamp the choices kept on a card (`ScenarioCard.cardChoices`,
 *  its verbatim half), each onto the engine field of the same name. The
 *  rebuild places a permanent rather than letting it enter, so no as-enters
 *  choice is ever made on it: a Pithing Needle without its `chosenName` locks
 *  nothing, a Cavern of Souls without its `chosenSubtypes` admits no spell.
 *  Before the statics apply, so a choice-keyed layer effect reads it on the
 *  first pass. The captured rows wait for every card to be placed
 *  ({@link seedCapturedBindings}). */
function applyCardChoiceValues(
    card: CardInstanceState,
    entry: ScenarioCard,
    playerOf: (seat: "me" | "opp") => string
): void {
    const choices = entry.cardChoices;
    if (!choices) return;
    if (choices.chosenPlayer) {
        card.chosenPlayerId = playerOf(choices.chosenPlayer);
    }
    for (let i = 0; i < SCENARIO_CARD_CHOICE_VALUE_KEYS.length; i++) {
        const key = SCENARIO_CARD_CHOICE_VALUE_KEYS[i];
        const value = choices[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        (card as Record<string, unknown>)[key] = structuredClone(value);
    }
}

/** One placed card whose choices carry captured rows, resolved once every
 *  card is placed ({@link seedCapturedBindings}). */
type PendingCapturedBindings = {
    card: CardInstanceState;
    bindings: ScenarioCapturedBinding[];
};

/** CR 608.2h / 607.2a — each placed card's captured rows, rebuilt slot by
 *  slot on the finished board: a seat to that player's id, a zone reference
 *  to the rebuilt object's id (a card listed later in `spec.cards` included),
 *  a scalar verbatim. Run BEFORE the stack, whose ability items clone their
 *  source with its rows. */
function seedCapturedBindings(
    state: GameState,
    pending: PendingCapturedBindings[],
    mySeatId: string
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, bindings } = pending[i];
        const rows: Record<string, string[]> = {};
        for (let j = 0; j < bindings.length; j++) {
            const binding = bindings[j];
            rows[binding.name] = binding.values.map((value) => {
                switch (value.kind) {
                    case "scalar":
                        return value.value;
                    case "player":
                        return state.players.find((p) =>
                            value.seat === "me"
                                ? p.id === mySeatId
                                : p.id !== mySeatId
                        )!.id;
                    case "object":
                        return resolveScenarioZoneRef(
                            state,
                            value.ref,
                            mySeatId,
                            `a card's captured binding ${binding.name}`
                        ).id;
                }
            });
        }
        card.capturedBindings = rows;
    }
}

/** The inverse of {@link applyCardChoiceValues} and
 *  {@link seedCapturedBindings}: the choices a card carries, or `undefined`
 *  when it carries none. A captured row is lowered by the family its binding
 *  name declares in the card's own Effect Scripts
 *  (`definitionBindingFamilies`), never by the look of a value. A row whose
 *  family the card does not declare, or which names an object the spec
 *  cannot place (a face-down or hidden card, a token off the battlefield, a
 *  card in a library or on the stack), REFUSES the position: the later
 *  ability that recalls the row is exactly what a rebuild without it would
 *  get wrong (CR 608.2h). */
function lowerCardChoices(
    state: GameState,
    card: CardInstanceState,
    seatOf: (playerId: string) => "me" | "opp",
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioCardChoices | undefined {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_CARD_CHOICE_VALUE_KEYS.length; i++) {
        const key = SCENARIO_CARD_CHOICE_VALUE_KEYS[i];
        const value = card[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        out[key] = structuredClone(value);
    }
    const chosen = card.chosenPlayerId;
    if (chosen !== undefined) {
        if (state.players.some((p) => p.id === chosen)) {
            out.chosenPlayer = seatOf(chosen);
        } else {
            dropped.push(
                `${label}: chosenPlayerId names no player of the game (CR 614.1c) — not lowered`
            );
            notCaptured.push({ where: label, field: "chosenPlayerId" });
        }
    }
    const captured = Object.entries(card.capturedBindings ?? {});
    if (captured.length > 0) {
        const families = definitionBindingFamilies(
            (card.card as { id?: string }).id
        );
        const bindings: ScenarioCapturedBinding[] = [];
        const undeclared: string[] = [];
        const refused: string[] = [];
        for (let i = 0; i < captured.length; i++) {
            const [name, row] = captured[i];
            const family = families.get(name);
            if (family === undefined || family === "ambiguous") {
                undeclared.push(name);
                continue;
            }
            const values = lowerBindingRow(name, row, families, {
                object: (id) => {
                    const ref = lowerZoneObjectRef(state, id, seatOf);
                    return ref === "absent" ? undefined : ref;
                },
                player: (id) =>
                    state.players.some((p) => p.id === id)
                        ? seatOf(id)
                        : undefined,
            });
            if (values === undefined) refused.push(name);
            else
                bindings.push({
                    name,
                    values: values as ScenarioCapturedValue[],
                });
        }
        if (undeclared.length > 0) {
            dropped.push(
                `${label}: captured binding(s) ${undeclared.join(", ")} belong to no binding the card's own Effect Scripts declare under one family, so no slot can be told from an id (CR 608.2h) — not lowered`
            );
        }
        if (refused.length > 0) {
            dropped.push(
                `${label}: captured binding(s) ${refused.join(", ")} name an object the spec cannot place, or have a family (a list) whose slots the spec cannot carry (CR 608.2h) — not lowered`
            );
        }
        if (undeclared.length > 0 || refused.length > 0) {
            notCaptured.push({ where: label, field: "capturedBindings" });
        } else {
            out.capturedBindings = bindings;
        }
    }
    return Object.keys(out).length > 0
        ? (out as ScenarioCardChoices)
        : undefined;
}

/** Issue #12471 — stamp the designations a permanent carries
 *  (`ScenarioCard.overlays`): monstrous (CR 701.37b), saddled (CR 702.171b)
 *  and its level (CR 717.2b). Each is a marker the ability that reads it
 *  checks, written by an action the rebuild never replays, so a placed
 *  permanent without it would read as never having become monstrous or
 *  levelled up. The added subtypes wait for the board's own sources
 *  ({@link seedOverlayLedgers}). */
function applyOverlayDesignations(
    card: CardInstanceState,
    entry: ScenarioCard
): void {
    const overlays = entry.overlays;
    if (!overlays) return;
    if (overlays.monstrous) card.monstrous = true;
    // CR 701.54b — the Ring-bearer of the player who controls it.
    if (overlays.ringBearer) card.ringBearerOf = card.controllerId;
    if (overlays.saddled) card.saddled = true;
    if (overlays.solved) card.solved = true;
    if (overlays.classLevel !== undefined)
        card.classLevel = overlays.classLevel;
    // CR 701.19a / 701.19c / 615.12 (issue #12476) — the shields a resolved
    // effect left on it this turn.
    if (overlays.regenerationShields !== undefined) {
        card.regenerationShields = overlays.regenerationShields;
    }
    if (overlays.cantBeRegeneratedThisTurn) {
        card.cantBeRegeneratedThisTurn = true;
    }
    if (overlays.damageLockThisTurn) card.damageLockThisTurn = true;
}

/** One placed permanent whose overlays carry a layer 3-4 ledger, applied once
 *  the board's own sources are stamped ({@link seedOverlayLedgers}). */
type PendingOverlayLedgers = {
    card: CardInstanceState;
    overlays: ScenarioCardOverlays;
};

/** True when `overlays` carries a ledger {@link seedOverlayLedgers} writes. */
function carriesOverlayLedger(
    overlays: ScenarioCardOverlays | undefined
): overlays is ScenarioCardOverlays {
    return (
        overlays !== undefined &&
        (overlays.subtypeAdds !== undefined ||
            overlays.supertypeChanges !== undefined ||
            overlays.typeLineSets !== undefined ||
            overlays.textChanges !== undefined ||
            overlays.colorSets !== undefined ||
            overlays.subtypeSets !== undefined)
    );
}

/** True when `overlays` carries an overlay {@link seedOverlayRefs} writes. */
function carriesOverlayRefs(
    overlays: ScenarioCardOverlays | undefined
): overlays is ScenarioCardOverlays {
    return (
        overlays !== undefined &&
        (overlays.control !== undefined ||
            overlays.sourceTappedPT !== undefined ||
            overlays.enchantRestriction !== undefined ||
            overlays.abilityLosses !== undefined ||
            overlays.abilityGrants !== undefined)
    );
}

/** Issue #12835 — the inverse of {@link lowerOverlayRefs}: each overlay that
 *  names another object back on its engine field, the object resolved to its
 *  rebuilt instance id and every seat to its player id:
 *
 *  - `control` — CR 613.1b / 108.3: the owner and the layer-2 base, then the
 *    ledger's rows in the lowered order, each stamped NOW (CR 613.7), and the
 *    layer-2 derivation re-run. The card is placed under the seat that
 *    controls it, the last row's controller, so the derivation leaves it
 *    where it is: no CR 302.6 continuity break is invented.
 *  - `sourceTappedPT` — CR 611.2b: the mods, each naming its source.
 *  - `enchantRestriction` — CR 303.4: the granted clause, its host named by
 *    id.
 *  - `abilityLosses` — CR 613.1f: the holds, each stamped NOW (CR 613.7):
 *    above every static ability and keyword counter of the placed board, below
 *    every registry entry seeded after it, until `restampInSpecOrder` puts it
 *    where the spec ranks it.
 *  - `abilityGrants` — CR 611.2a: each grant back on its engine field, its
 *    template's card by id, stamped NOW after the card's ability losses, as
 *    `abilityLosses` is. */
function seedOverlayRefs(
    state: GameState,
    pending: PendingOverlayLedgers[],
    mySeatId: string
): void {
    if (pending.length === 0) return;
    let controlSeeded = false;
    let layer6Seeded = false;
    for (let i = 0; i < pending.length; i++) {
        const { card, overlays } = pending[i];
        const resolve = (ref: ScenarioZoneObjectRef, what: string) =>
            resolveScenarioZoneRef(state, ref, mySeatId, what).id;
        if (overlays.control) {
            seedControlLedger(state, card, overlays.control, mySeatId, resolve);
            controlSeeded = true;
        }
        if (overlays.sourceTappedPT) {
            card.sourceTappedPTMods = overlays.sourceTappedPT.map((row) => ({
                power: row.power,
                toughness: row.toughness,
                sourceId: resolve(row.source, "a card's sourceTappedPT"),
            }));
        }
        const losses = overlays.abilityLosses ?? [];
        for (let j = 0; j < losses.length; j++) {
            const { source } = losses[j];
            ensureLayer6Base(card);
            applyAbilityLossHold(
                card,
                source
                    ? resolve(source, "a card's abilityLosses")
                    : INDEFINITE_SOURCE_ID,
                allocStaticTimestamp(state),
                { restamp: true }
            );
            layer6Seeded = true;
        }
        const grants = overlays.abilityGrants ?? [];
        for (let j = 0; j < grants.length; j++) {
            seedAbilityGrant(state, card, grants[j]);
            layer6Seeded = true;
        }
        const clause = overlays.enchantRestriction;
        if (clause) {
            card.grantedEnchantRestriction = {
                ...(clause.types ? { types: clause.types.slice() } : {}),
                ...(clause.players ? { players: true } : {}),
                ...(clause.host
                    ? {
                          hostId: resolve(
                              clause.host,
                              "a card's enchantRestriction.host"
                          ),
                      }
                    : {}),
                ...(clause.typeOrSubtype
                    ? { typeOrSubtype: structuredClone(clause.typeOrSubtype) }
                    : {}),
            };
        }
    }
    if (controlSeeded) syncLayers2to5(state);
    if (layer6Seeded) syncLayer6(state);
}

/** CR 611.2a — one no-duration grant onto `card`, as the resolving grant wrote
 *  it (`grantActivatedAbilityPermanent`, `applyEntryGrantRiders`). THROWS on a
 *  template the named card does not hold: the rebuilt permanent would carry an
 *  ability that resolves to nothing. */
function seedAbilityGrant(
    state: GameState,
    card: CardInstanceState,
    grant: ScenarioAbilityGrant
): void {
    const sourceCardId = combatDefId(grant.card);
    if (!grantTemplateExists(sourceCardId, grant)) {
        throw new Error(
            `buildStateFromScenario: "${grant.card}" holds no ${grant.kind} grant template "${grant.abilityId}" (overlays.abilityGrants).`
        );
    }
    const seq = allocStaticTimestamp(state);
    if (grant.kind === "activated") {
        card.grantedActivatedAbilities = (
            card.grantedActivatedAbilities ?? []
        ).concat([
            {
                sourceCardId,
                abilityId: grant.abilityId,
                ...(grant.origin ? { origin: grant.origin } : {}),
                seq,
            },
        ]);
    } else {
        card.grantedTriggeredAbilities = (
            card.grantedTriggeredAbilities ?? []
        ).concat([{ sourceCardId, abilityId: grant.abilityId, seq }]);
    }
}

/** Whether the card `sourceCardId` holds the template `grant` names, in the
 *  list the engine resolves it from (`resolveGrantedActivatedAbility`,
 *  `effectiveTriggeredAbilities`). */
function grantTemplateExists(
    sourceCardId: string,
    grant: Pick<ScenarioAbilityGrant, "kind" | "abilityId" | "origin">
): boolean {
    const def = tryGetDefinition(sourceCardId);
    if (!def) return false;
    const list =
        grant.kind === "triggered"
            ? def.triggeredGrantTemplates
            : grant.origin === "card-abilities"
              ? def.activatedAbilities
              : def.grantTemplates;
    return (list ?? []).some((a) => a.id === grant.abilityId);
}

/** CR 613.1b / 108.3 (issue #12835) — one card's control ledger. THROWS when
 *  the last row's controller is not the seat the card is placed under: the
 *  derivation would move it, inventing a control change the position does
 *  not have. */
function seedControlLedger(
    state: GameState,
    card: CardInstanceState,
    ledger: ScenarioControlLedger,
    mySeatId: string,
    resolve: (ref: ScenarioZoneObjectRef, what: string) => string
): void {
    const seat = (s: "me" | "opp") => seatPlayerId(state, s, mySeatId);
    const last = ledger.changes[ledger.changes.length - 1];
    if (seat(last.controller) !== card.controllerId) {
        throw new Error(
            `buildStateFromScenario: a control ledger whose last row installs ${last.controller}, on a card placed under the other seat.`
        );
    }
    ensureLayers2to5Base(card);
    card.ownerId = seat(ledger.owner);
    card.baseControllerId = seat(ledger.base);
    // `allocStaticTimestamp` reads the stamps already on the card, so each
    // row is on it before the next is minted (CR 613.7).
    const rows: NonNullable<CardInstanceState["controlChanges"]> = [];
    card.controlChanges = rows;
    for (let i = 0; i < ledger.changes.length; i++) {
        const change = ledger.changes[i];
        const condition = change.condition;
        rows.push({
            auraId: resolve(change.source, "a card's control.source"),
            previousControllerId: seat(change.previous),
            controllerId: seat(change.controller),
            seq: allocStaticTimestamp(state),
            ...(condition
                ? {
                      condition:
                          condition.kind === "controller-controls-source"
                              ? {
                                    kind: condition.kind,
                                    controllerId: seat(condition.controller),
                                }
                              : { kind: condition.kind },
                  }
                : {}),
            ...(change.duration
                ? {
                      duration: durationFromSpec(
                          state,
                          change.duration,
                          mySeatId
                      ),
                  }
                : {}),
            ...(change.tapOnLoss ? { tapOnLoss: true } : {}),
        });
    }
}

/** CR 613.7 (issues #12471, #12715) — re-write each placed permanent's layer
 *  3-4 LEDGERS, each in its lowered order, each row with a timestamp minted
 *  NOW: after the static-effect pass and the animations, so the rows order
 *  above every source on the rebuilt board, as a re-executed animation does.
 *  The ledgers are the engine's own, the ones the resolving effects write, and
 *  the layer derivation replays them:
 *
 *  - `subtypeAddHolds` — CR 205.1b, subtypes added "in addition to its other
 *    types" (`SpellContext.addSubtype`);
 *  - `supertypeHolds` — CR 205.4a, a supertype added or removed
 *    (`SpellContext.setSupertype`);
 *  - `typeLineHolds` — CR 205.1a, a card-type set (`applyCardTypeSet`);
 *  - `textChangeHolds` — CR 612.2, a text change (`SpellContext.addTextChange`);
 *  - `indefiniteSubtypeSet` / `temporarySubtypeChange` — CR 205.1a / 305.7, a
 *    subtype SET (`applyIndefiniteSubtypeSet`, `SpellContext.setSubtypesUntil`),
 *    issue #12830;
 *  - `colorOverride` / `temporaryColorOverrides` — CR 105.3 / 613.1e, the
 *    colour SET ledger (`applyColorOverrideToPermanent`), issue #12830.
 */
function seedOverlayLedgers(
    state: GameState,
    pending: PendingOverlayLedgers[],
    mySeatId: string
): void {
    if (pending.length === 0) return;
    for (let i = 0; i < pending.length; i++) {
        const { card, overlays } = pending[i];
        ensureLayers2to5Base(card);
        // `allocStaticTimestamp` derives from what is live, so each ledger is
        // on the card before its first row is minted, and each row is on it
        // before the next.
        const subtypes = overlays.subtypeAdds ?? [];
        if (subtypes.length > 0) {
            const holds: { subtype: string; seq: number }[] = [];
            card.subtypeAddHolds = holds;
            for (let j = 0; j < subtypes.length; j++) {
                holds.push({
                    subtype: subtypes[j],
                    seq: allocStaticTimestamp(state),
                });
            }
        }
        const supertypes = overlays.supertypeChanges ?? [];
        if (supertypes.length > 0) {
            const holds: NonNullable<CardInstanceState["supertypeHolds"]> = [];
            card.supertypeHolds = holds;
            for (let j = 0; j < supertypes.length; j++) {
                const row = supertypes[j];
                holds.push({
                    ...(row.add ? { add: row.add.slice() } : {}),
                    ...(row.remove ? { remove: row.remove.slice() } : {}),
                    seq: allocStaticTimestamp(state),
                });
            }
        }
        const typeLines = overlays.typeLineSets ?? [];
        if (typeLines.length > 0) {
            const holds: NonNullable<CardInstanceState["typeLineHolds"]> = [];
            card.typeLineHolds = holds;
            for (let j = 0; j < typeLines.length; j++) {
                holds.push({
                    types: typeLines[j].slice(),
                    seq: allocStaticTimestamp(state),
                });
            }
        }
        const textChanges = overlays.textChanges ?? [];
        if (textChanges.length > 0) {
            const holds: NonNullable<CardInstanceState["textChangeHolds"]> = [];
            card.textChangeHolds = holds;
            for (let j = 0; j < textChanges.length; j++) {
                const { duration, ...change } = textChanges[j];
                holds.push({
                    change,
                    seq: allocStaticTimestamp(state),
                    ...(duration
                        ? {
                              duration: durationFromSpec(
                                  state,
                                  duration,
                                  mySeatId
                              ),
                          }
                        : {}),
                });
            }
        }
        seedSubtypeSets(state, card, overlays.subtypeSets ?? [], mySeatId);
        seedColorSets(state, card, overlays.colorSets ?? [], mySeatId);
    }
    syncLayers2to5(state);
}

/** CR 205.1a / 613.7 (issue #12830) — the inverse of `lowerSubtypeSets`: each
 *  set back on its own record, stamped in the lowered order. */
function seedSubtypeSets(
    state: GameState,
    card: CardInstanceState,
    sets: readonly ScenarioSubtypeSet[],
    mySeatId: string
): void {
    for (let i = 0; i < sets.length; i++) {
        const set = sets[i];
        const seq = allocStaticTimestamp(state);
        if (set.duration) {
            card.temporarySubtypeChange = {
                subtypes: set.subtypes.slice(),
                restoreSubtypes: set.restoreSubtypes.slice(),
                duration: durationFromSpec(state, set.duration, mySeatId),
                seq,
                ...(set.family ? { family: set.family } : {}),
            };
        } else {
            card.indefiniteSubtypeSet = {
                restoreSubtypes: set.restoreSubtypes.slice(),
                subtypes: set.subtypes.slice(),
                seq,
            };
        }
    }
}

/** CR 105.3 / 613.7 (issue #12830) — the inverse of `colorLedgerRows`: one
 *  indefinite set is `colorOverride` alone; anything else is the timed ledger,
 *  whose top row is what `colorOverride` shows. */
function seedColorSets(
    state: GameState,
    card: CardInstanceState,
    rows: readonly ScenarioColorSet[],
    mySeatId: string
): void {
    if (rows.length === 0) return;
    // `allocStaticTimestamp` reads the ledger's stamps, so each row is on the
    // card before the next is minted.
    const ledger: NonNullable<CardInstanceState["temporaryColorOverrides"]> =
        [];
    card.temporaryColorOverrides = ledger;
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        ledger.push({
            colors: row.colors.slice(),
            ...(row.duration
                ? { duration: durationFromSpec(state, row.duration, mySeatId) }
                : {}),
            seq: allocStaticTimestamp(state),
        });
    }
    const top = ledger[ledger.length - 1];
    card.colorOverride = top.colors.slice();
    card.colorOverrideSeq = top.seq;
    if (ledger.length === 1 && !top.duration) {
        delete card.temporaryColorOverrides;
    }
}

/** Issue #12471 — the inverse of {@link applyOverlayDesignations} and
 *  {@link seedOverlayLedgers}: the overlays a battlefield permanent carries, or
 *  `undefined` when it carries none. The added subtypes are lowered in
 *  CR 613.7 timestamp order without their stamps, which the rebuild
 *  re-mints above the board's own sources, or where `lowerTimestampOrder`
 *  ranks them. */
function lowerOverlays(
    card: CardInstanceState,
    label: string,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioCardOverlays | undefined {
    const out: ScenarioCardOverlays = {};
    const bySeq = <T extends { seq: number }>(rows: readonly T[]): T[] =>
        rows.slice().sort((a, b) => a.seq - b.seq);
    const holds = card.subtypeAddHolds ?? [];
    if (holds.length > 0) {
        out.subtypeAdds = bySeq(holds).map((h) => h.subtype);
    }
    // Issue #12715 — CR 205.4a: the supertype ledger, whose order IS the
    // outcome (a later row outranks an earlier opposite one).
    const supertypeHolds = card.supertypeHolds ?? [];
    if (supertypeHolds.length > 0) {
        out.supertypeChanges = bySeq(supertypeHolds).map((h) => ({
            ...(h.add ? { add: h.add.slice() } : {}),
            ...(h.remove ? { remove: h.remove.slice() } : {}),
        }));
    }
    // CR 205.1a: a card-type set.
    const typeLineHolds = card.typeLineHolds ?? [];
    if (typeLineHolds.length > 0) {
        out.typeLineSets = bySeq(typeLineHolds).map((h) => h.types.slice());
    }
    // CR 612.2 / 613.7: a text change, in timestamp order. Layer 3 has no
    // other producer (`textChangesOf`, `gre/textChanges.ts`), so it has no
    // order to lose.
    const textChangeHolds = card.textChangeHolds ?? [];
    if (textChangeHolds.length > 0) {
        out.textChanges = bySeq(textChangeHolds).map((h) => ({
            ...h.change,
            ...(h.duration
                ? { duration: durationToSpec(h.duration, mySeatId) }
                : {}),
        }));
    }
    // Issue #12830 — CR 205.1a / 305.7: the subtype SETS, in timestamp order.
    const subtypeSets = lowerSubtypeSets(
        card,
        label,
        mySeatId,
        dropped,
        notCaptured
    );
    if (subtypeSets) out.subtypeSets = subtypeSets;
    if (card.monstrous) out.monstrous = true;
    // CR 701.54e — a designation another player's control has ended is none.
    if (
        card.ringBearerOf !== undefined &&
        card.ringBearerOf === card.controllerId
    ) {
        out.ringBearer = true;
    }
    if (card.saddled) out.saddled = true;
    if (card.solved) out.solved = true;
    if (card.classLevel !== undefined) out.classLevel = card.classLevel;
    if (card.regenerationShields) {
        out.regenerationShields = card.regenerationShields;
    }
    if (card.cantBeRegeneratedThisTurn) out.cantBeRegeneratedThisTurn = true;
    if (card.damageLockThisTurn) out.damageLockThisTurn = true;
    const grants = lowerAbilityGrants(card, label, dropped, notCaptured);
    if (grants) out.abilityGrants = grants;
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 611.2a / 613.7 — the abilities a resolved effect granted `card` with no
 *  duration, in timestamp order, each template's card by name. Nothing on the
 *  rebuilt board grants them again, unlike a row with an `auraId`, which its
 *  source re-derives. Two seq-less shapes are re-derived too, and skipped: a
 *  full-text effect's retained-text row and a copy effect's own added
 *  trigger (both rebuilt with the identity they belong to). A field the spec
 *  cannot carry refuses by name, whole: a row that predates its layer
 *  timestamp, a frozen `payload` (CR 611.2c), or a template whose card has no
 *  name the spec places back by. */
function lowerAbilityGrants(
    card: CardInstanceState,
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioAbilityGrant[] | undefined {
    const refused = new Set<string>();
    const refuse = (field: string, why: string): void => {
        if (refused.has(field)) return;
        refused.add(field);
        dropped.push(`${label}: ${field} ${why}; not lowered`);
        notCaptured.push({ where: label, field });
    };
    const fieldOf = (kind: "activated" | "triggered") =>
        kind === "activated"
            ? "grantedActivatedAbilities"
            : "grantedTriggeredAbilities";
    const unstamped = [
        ...(card.grantedActivatedAbilities ?? []).map((row) => ({
            kind: "activated" as const,
            row,
        })),
        ...(card.grantedTriggeredAbilities ?? []).map((row) => ({
            kind: "triggered" as const,
            row,
        })),
    ].filter(
        ({ row }) =>
            isWrittenGrantRow(row) &&
            row.seq === undefined &&
            !isRederivedGrantRow(card, row)
    );
    for (let i = 0; i < unstamped.length; i++) {
        refuse(
            fieldOf(unstamped[i].kind),
            "holds a no-duration grant that predates its layer timestamp (CR 613.7)"
        );
    }
    const written = writtenAbilityGrants(card);
    const rows: ScenarioAbilityGrant[] = [];
    for (let i = 0; i < written.length; i++) {
        const { kind, row } = written[i];
        if (kind === "triggered" && row.payload !== undefined) {
            refuse(
                fieldOf(kind),
                "holds a no-duration grant carrying a frozen payload (CR 611.2c)"
            );
            continue;
        }
        const origin =
            kind === "activated" && row.origin === "card-abilities"
                ? ("card-abilities" as const)
                : undefined;
        const name = grantCardName(row.sourceCardId);
        if (
            name === undefined ||
            !grantTemplateExists(row.sourceCardId, {
                kind,
                abilityId: row.abilityId,
                origin,
            })
        ) {
            refuse(
                fieldOf(kind),
                "holds a no-duration grant whose template the spec cannot name back (CR 113.1a)"
            );
            continue;
        }
        rows.push({
            kind,
            card: name,
            abilityId: row.abilityId,
            ...(origin ? { origin } : {}),
        });
    }
    if (refused.size > 0 || rows.length === 0) return undefined;
    return rows;
}

/** The name the spec places `defId` back by, or `undefined` when none does. */
function grantCardName(defId: string): string | undefined {
    try {
        const name = displayNameForDefId(
            defId,
            isSynthesizedTokenDefinitionId(defId)
        );
        return combatDefId(name) === defId ? name : undefined;
    } catch {
        return undefined;
    }
}

/** A seq-less, source-less grant row the rebuild writes again with the
 *  identity it belongs to: a full-text effect's retained-text row
 *  (`fullText.ts`, CR 612.1) or a copy effect's own added trigger (CR 707.9b). */
function isRederivedGrantRow(
    card: CardInstanceState,
    row: { sourceCardId: string; origin?: string }
): boolean {
    if (
        card.fullTextAnchor !== undefined &&
        row.origin === "card-abilities" &&
        row.sourceCardId === card.fullTextAnchor.underlyingDefId
    ) {
        return true;
    }
    return (
        card.copiedFrom !== undefined && row.sourceCardId === card.copiedFrom
    );
}

/** CR 205.1a / 305.7 / 613.7 (issue #12830) — the subtype SETS a resolved
 *  effect left on `card`, in timestamp order: the indefinite one
 *  (`indefiniteSubtypeSet`, `SpellContext.setSubtypes`) and the timed one
 *  (`temporarySubtypeChange`, `SpellContext.setSubtypesUntil`). The later set
 *  is the one the layer-4 derivation shows, so the order is the outcome and
 *  the rebuild re-mints the stamps in it. Two shapes the spec cannot carry
 *  refuse by name: a row with no stamp (persisted before PRD #2064 S4, which
 *  the derivation orders below every minted stamp — a re-mint would lift it
 *  above the board's sources) and an indefinite row with no recorded value
 *  (persisted before issue #1705, whose live subtypes the record cannot
 *  restate). */
function lowerSubtypeSets(
    card: CardInstanceState,
    label: string,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioSubtypeSet[] | undefined {
    const rows: { row: ScenarioSubtypeSet; seq: number }[] = [];
    const refuse = (field: string, why: string): void => {
        dropped.push(`${label}: ${field} ${why}; not lowered`);
        notCaptured.push({ where: label, field });
    };
    const indefinite = card.indefiniteSubtypeSet;
    if (indefinite) {
        if (indefinite.seq === undefined || indefinite.subtypes === undefined) {
            refuse(
                "indefiniteSubtypeSet",
                "predates the layer timestamp or the recorded set value (CR 613.7)"
            );
        } else {
            rows.push({
                row: {
                    subtypes: indefinite.subtypes.slice(),
                    restoreSubtypes: indefinite.restoreSubtypes.slice(),
                },
                seq: indefinite.seq,
            });
        }
    }
    const timed = card.temporarySubtypeChange;
    if (timed) {
        if (timed.seq === undefined) {
            refuse(
                "temporarySubtypeChange",
                "predates the layer timestamp (CR 613.7)"
            );
        } else {
            rows.push({
                row: {
                    subtypes: timed.subtypes.slice(),
                    restoreSubtypes: timed.restoreSubtypes.slice(),
                    duration: durationToSpec(timed.duration, mySeatId),
                    ...(timed.family ? { family: timed.family } : {}),
                },
                seq: timed.seq,
            });
        }
    }
    if (rows.length === 0) return undefined;
    return rows.sort((a, b) => a.seq - b.seq).map((r) => r.row);
}

/** The two card fields holding granted activated and triggered abilities. */
const GRANT_KEYS = [
    "grantedActivatedAbilities",
    "grantedTriggeredAbilities",
] as const;

/** The card fields {@link lowerOverlayRefs} lowers (issue #12835). */
const OVERLAY_REF_KEYS = [
    "controlChanges",
    "sourceTappedPTMods",
    "grantedEnchantRestriction",
    "abilityLossHolds",
] as const;

/** Issue #12835 — the overlays on a battlefield permanent that name ANOTHER
 *  object, each lowered with that object as a zone reference
 *  (`lowerZoneObjectRef`), or refused by name when the spec cannot carry it:
 *
 *  - `controlChanges` — CR 613.1b / 611.2b / 108.3: the layer-2 control
 *    ledger, rows in CR 613.7 timestamp order. Refused when a row predates
 *    its timestamp or its installed controller, when a row's source sits
 *    where the spec places nothing, or when the last row is not what decides
 *    the controller now (another layer-2 effect outranks it).
 *  - `sourceTappedPTMods` — CR 611.2b: refused when a source sits where the
 *    spec places nothing.
 *  - `grantedEnchantRestriction` — CR 303.4: refused when its host does.
 *  - `abilityLossHolds` — CR 613.1f: refused when its source does. */
function lowerOverlayRefs(
    state: GameState,
    card: CardInstanceState,
    seatOf: (playerId: string) => "me" | "opp",
    mySeatId: string,
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioCardOverlays | undefined {
    const out: ScenarioCardOverlays = {};
    const refuse = (field: string, why: string): void => {
        dropped.push(`${label}: ${field} ${why}; not lowered`);
        notCaptured.push({ where: label, field });
    };
    const ref = (id: string): ScenarioZoneObjectRef | undefined => {
        const found = lowerZoneObjectRef(state, id, seatOf);
        return found === "absent" ? undefined : found;
    };
    const isPlayer = (id: string) => state.players.some((p) => p.id === id);
    const rows = card.controlChanges ?? [];
    if (rows.length > 0) {
        const control = lowerControlLedger(
            card,
            rows,
            seatOf,
            isPlayer,
            ref,
            mySeatId
        );
        if (typeof control === "string") refuse("controlChanges", control);
        else out.control = control;
    }
    const mods = card.sourceTappedPTMods ?? [];
    if (mods.length > 0) {
        const lowered: ScenarioSourceTappedPT[] = [];
        for (let i = 0; i < mods.length; i++) {
            const source = ref(mods[i].sourceId);
            if (!source) break;
            lowered.push({
                power: mods[i].power,
                toughness: mods[i].toughness,
                source,
            });
        }
        if (lowered.length === mods.length) out.sourceTappedPT = lowered;
        else {
            refuse(
                "sourceTappedPTMods",
                "names a source in no zone the spec places (CR 611.2b)"
            );
        }
    }
    const holds = card.abilityLossHolds ?? [];
    if (holds.length > 0) {
        const rows = holds
            .slice()
            .sort((a, b) => a.seq - b.seq)
            .map((hold) =>
                hold.sourceId === INDEFINITE_SOURCE_ID
                    ? {}
                    : { source: ref(hold.sourceId) }
            );
        if (rows.some((row) => "source" in row && !row.source)) {
            refuse(
                "abilityLossHolds",
                "names a source in no zone the spec places (CR 611.2b)"
            );
        } else out.abilityLosses = rows;
    }
    const clause = card.grantedEnchantRestriction;
    if (clause) {
        const host = clause.hostId !== undefined ? ref(clause.hostId) : null;
        if (host === undefined) {
            refuse(
                "grantedEnchantRestriction",
                "names a host in no zone the spec places (CR 303.4)"
            );
        } else {
            const lowered: ScenarioEnchantRestriction = {};
            if (clause.types) lowered.types = clause.types.slice();
            if (clause.players) lowered.players = true;
            if (host) lowered.host = host;
            if (clause.typeOrSubtype) {
                lowered.typeOrSubtype = structuredClone(clause.typeOrSubtype);
            }
            out.enchantRestriction = lowered;
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 613.1b / 108.3 (issue #12835) — `card`'s control ledger as the spec says
 *  it, or why it cannot. */
function lowerControlLedger(
    card: CardInstanceState,
    rows: NonNullable<CardInstanceState["controlChanges"]>,
    seatOf: (playerId: string) => "me" | "opp",
    isPlayer: (id: string) => boolean,
    ref: (id: string) => ScenarioZoneObjectRef | undefined,
    mySeatId: string
): ScenarioControlLedger | string {
    if (
        rows.some(
            (row) => row.seq === undefined || row.controllerId === undefined
        )
    ) {
        return "predates the layer timestamp or the installed controller (CR 613.7)";
    }
    const ordered = rows.slice().sort((a, b) => a.seq! - b.seq!);
    const base = card.baseControllerId ?? ordered[0].previousControllerId;
    const players = [
        card.ownerId,
        base,
        ...ordered.flatMap((row) => [
            row.controllerId!,
            row.previousControllerId,
        ]),
    ];
    if (!players.every(isPlayer)) return "names a player who is not seated";
    if (ordered[ordered.length - 1].controllerId !== card.controllerId) {
        return "is outranked by another layer-2 effect that decides the controller now (CR 613.7)";
    }
    const changes: ScenarioControlLedger["changes"] = [];
    for (let i = 0; i < ordered.length; i++) {
        const row = ordered[i];
        const source = ref(row.auraId);
        if (!source) {
            return "names a source in no zone the spec places (CR 613.1b)";
        }
        const change: ScenarioControlLedger["changes"][number] = {
            controller: seatOf(row.controllerId!),
            previous: seatOf(row.previousControllerId),
            source,
        };
        const condition = row.condition;
        if (condition) {
            if (condition.kind === "controller-controls-source") {
                if (!isPlayer(condition.controllerId)) {
                    return "names a player who is not seated";
                }
                change.condition = {
                    kind: condition.kind,
                    controller: seatOf(condition.controllerId),
                };
            } else {
                change.condition = { kind: condition.kind };
            }
        }
        if (row.duration)
            change.duration = durationToSpec(row.duration, mySeatId);
        if (row.tapOnLoss) change.tapOnLoss = true;
        changes.push(change);
    }
    return { owner: seatOf(card.ownerId), base: seatOf(base), changes };
}

/** The layer-5 colour ledger keys (CR 105.3 / 613.1e). */
const COLOR_LEDGER_KEYS = [
    "colorOverride",
    "colorOverrideSeq",
    "temporaryColorOverrides",
] as const;

/** CR 105.3 / 613.1e / 613.7 (issue #12830) — lower `card`'s layer-5 colour
 *  ledger onto `entry.overlays.colorSets` and say whether the rebuild restores
 *  it. The ledger has three writers: a resolved `setColor` (lowered here), an
 *  animate clause's `colors` (re-written by the lowered animation,
 *  `animationRebuildKeys`) and a copy's colour exception (re-written by the
 *  lowered "except" clause, `copyExceptRebuildKeys`). A ledger another
 *  lowered producer explains is theirs; one claimed by an animation or a copy
 *  that does NOT explain it, or with a shape the spec cannot carry, refuses
 *  by name:
 *
 *  - a row with no stamp — a copy's colour exception underneath a timed row
 *    (CR 707.9b, a copiable value beneath every layer-5 effect): a re-mint
 *    would lift it above them;
 *  - a ledger whose top is not what the permanent shows (written over since by
 *    another writer, `colorLedgerIsLive`), whose rows nothing restores. */
function lowerColorLedger(
    card: CardInstanceState,
    entry: ScenarioCard,
    animated: AnimateSpec | undefined,
    label: string,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): boolean {
    const present = COLOR_LEDGER_KEYS.filter((key) => card[key] !== undefined);
    if (present.length === 0) return false;
    const explained = unionKeys(
        animationRebuildKeys(card, animated),
        copyExceptRebuildKeys(card, entry.copyExcept)
    );
    const unexplained = present.filter((key) => !explained?.has(key));
    if (unexplained.length === 0) return true;
    const claimed =
        card.animation?.colors !== undefined ||
        (card.colorOverride !== undefined &&
            card.colorOverrideSeq === undefined);
    const rows = claimed ? undefined : colorLedgerRows(card, mySeatId);
    if (!rows) {
        dropped.push(
            `${label}: a layer-5 colour ledger (${unexplained.join(", ")}) the spec cannot carry — unstamped, overwritten, or claimed by an animation or copy that does not restate it; not lowered`
        );
        for (let i = 0; i < unexplained.length; i++) {
            notCaptured.push({ where: label, field: unexplained[i] });
        }
        return false;
    }
    entry.overlays = { ...(entry.overlays ?? {}), colorSets: rows };
    return true;
}

/** The colour ledger's rows in CR 613.7 order, or `undefined` when a row has
 *  no stamp or the ledger is not what the permanent shows. */
function colorLedgerRows(
    card: CardInstanceState,
    mySeatId: string
): ScenarioColorSet[] | undefined {
    const shown = card.colorOverride;
    const seq = card.colorOverrideSeq;
    if (shown === undefined || seq === undefined) return undefined;
    const ledger = card.temporaryColorOverrides ?? [];
    if (ledger.length === 0) return [{ colors: shown.slice() }];
    const top = ledger[ledger.length - 1];
    if (
        top.seq !== seq ||
        top.colors.length !== shown.length ||
        top.colors.some((c, i) => c !== shown[i])
    ) {
        return undefined;
    }
    const rows: ScenarioColorSet[] = [];
    for (let i = 0; i < ledger.length; i++) {
        const row = ledger[i];
        // Only the first row may be indefinite (the set underneath).
        if (row.seq === undefined || (i > 0 && !row.duration)) {
            return undefined;
        }
        rows.push({
            colors: row.colors.slice(),
            ...(row.duration
                ? { duration: durationToSpec(row.duration, mySeatId) }
                : {}),
        });
    }
    return rows;
}

/** A spec duration's boundary on the rebuilt board: the seat becomes that
 *  seat's player id (every rebuild reassigns them). */
function durationFromSpec(
    state: GameState,
    spec: ScenarioContinuousEffectDuration,
    mySeatId: string
): Duration {
    const duration: Duration = { phase: spec.phase };
    if (spec.skip !== undefined) duration.skip = spec.skip;
    if (spec.player !== undefined) {
        duration.playerId = seatPlayerId(state, spec.player, mySeatId);
    }
    return duration;
}

/** The inverse of {@link durationFromSpec}. */
function durationToSpec(
    duration: Duration,
    mySeatId: string
): ScenarioContinuousEffectDuration {
    const out: ScenarioContinuousEffectDuration = { phase: duration.phase };
    if (duration.skip !== undefined) out.skip = duration.skip;
    if (duration.playerId !== undefined) {
        out.player = duration.playerId === mySeatId ? "me" : "opp";
    }
    return out;
}

/** The rebuilt player id a seat names. */
function seatPlayerId(
    state: GameState,
    seat: "me" | "opp",
    mySeatId: string
): string {
    return seat === "me"
        ? mySeatId
        : state.players.find((p) => p.id !== mySeatId)!.id;
}

/** CR 603.7a (issue #12470) — the delayed triggered abilities waiting for
 *  their event (`spec.delayedTriggers`), each object resolved to its rebuilt
 *  instance on the finished board and each seat to its player, in the
 *  declared order (the order the engine fires simultaneous ones in). A carried
 *  `delayed-N` handle is kept, and the allocator moved past it, so a handle
 *  minted later never repeats one; an entry with none gets a fresh one. */
function seedDelayedTriggers(
    state: GameState,
    pending: readonly ScenarioDelayedTrigger[] | undefined,
    mySeatId: string
): void {
    if (!pending || pending.length === 0) return;
    for (let i = 0; i < pending.length; i++) {
        const seq = delayedHandleSeq(pending[i].id);
        if (seq !== undefined && seq > (state.nextDelayedSeq ?? 0)) {
            state.nextDelayedSeq = seq;
        }
    }
    const out: DelayedTriggerInstance[] = [];
    for (let i = 0; i < pending.length; i++) {
        const entry = pending[i];
        const where = `delayedTriggers[${i}]`;
        if (!isDelayedTriggerTiming(entry.timing)) {
            throw new Error(
                `buildStateFromScenario: ${where}.timing "${entry.timing}" is no delayed-trigger timing the engine fires.`
            );
        }
        const resolve = (ref: ScenarioZoneObjectRef, role: string) =>
            resolveScenarioZoneRef(state, ref, mySeatId, `${where}.${role}`).id;
        let id = entry.id;
        if (id === undefined) {
            state.nextDelayedSeq = (state.nextDelayedSeq ?? 0) + 1;
            id = `delayed-${state.nextDelayedSeq}`;
        }
        const payload: Record<string, string | string[]> = {};
        const payloadEntries = Object.entries(entry.payload ?? {});
        for (let j = 0; j < payloadEntries.length; j++) {
            const [key, value] = payloadEntries[j];
            const role = `payload.${key}`;
            payload[key] =
                value.kind === "player"
                    ? seatPlayerId(state, value.seat, mySeatId)
                    : value.kind === "object"
                      ? resolve(value.ref, role)
                      : value.refs.map((ref) => resolve(ref, role));
        }
        const instance: DelayedTriggerInstance = {
            id,
            sourceCardId: combatDefId(entry.card),
            triggerId: entry.triggerId,
            controller: seatPlayerId(state, entry.controller, mySeatId),
            timing: entry.timing,
            payload,
        };
        if (entry.effects) instance.effects = structuredClone(entry.effects);
        if (entry.oracleText !== undefined) {
            instance.oracleText = entry.oracleText;
        }
        if (entry.targetPlayer) {
            instance.targetPlayerId = seatPlayerId(
                state,
                entry.targetPlayer,
                mySeatId
            );
        }
        if (entry.scheduledOnTurn !== undefined) {
            instance.scheduledOnTurn = entry.scheduledOnTurn;
        }
        if (entry.expiresAfterOwnTurn !== undefined) {
            instance.expiresAfterOwnTurn = entry.expiresAfterOwnTurn;
        }
        if (entry.targetRequirement) {
            instance.targetRequirement = structuredClone(
                entry.targetRequirement
            );
        }
        if (entry.watch)
            instance.watchInstanceId = resolve(entry.watch, "watch");
        if (entry.source) {
            instance.sourceInstanceId = resolve(entry.source, "source");
        }
        if (entry.blockerColors) {
            instance.blockerColors = entry.blockerColors.slice();
        }
        if (entry.preventedSourceColors) {
            instance.preventedSourceColors =
                entry.preventedSourceColors.slice();
        }
        // CR 603.7b — a head the engine cannot expand would throw at every
        // event of the rebuilt game: refused here, by name.
        if (
            entry.timing === "this-turn-whenever" &&
            delayedHeadEvents(entry.head) === null
        ) {
            throw new Error(
                `buildStateFromScenario: ${where}.head is no trigger head the engine fires.`
            );
        }
        if (entry.head) instance.head = structuredClone(entry.head);
        if (entry.reboundCard) {
            instance.reboundCardInstanceId = resolve(
                entry.reboundCard,
                "reboundCard"
            );
        }
        if (entry.warpCard) {
            instance.warpCardInstanceId = resolve(entry.warpCard, "warpCard");
        }
        out.push(instance);
    }
    state.delayedTriggers = out;
}

/** N of an engine `delayed-N` handle, or `undefined` for any other string. */
function delayedHandleSeq(id: string | undefined): number | undefined {
    const match = id === undefined ? null : /^delayed-(\d+)$/.exec(id);
    return match ? Number(match[1]) : undefined;
}

/** CR 603.7 / 514.2 (issue #12470) — the seats holding a turn-scoped
 *  trigger grant, as their rebuilt player ids. */
function seedTurnScopedTriggerGrants(
    state: GameState,
    seats: readonly ("me" | "opp")[] | undefined,
    mySeatId: string
): void {
    if (!seats || seats.length === 0) return;
    const ids: string[] = [];
    for (let i = 0; i < seats.length; i++) {
        const id = seatPlayerId(state, seats[i], mySeatId);
        if (!ids.includes(id)) ids.push(id);
    }
    state.turnScopedTriggerGrants = ids;
}

/** CR 603.7 / 514.2 (issue #12470) — the lifegain watches, each watched
 *  permanent resolved to its rebuilt instance. */
function seedDamageTriggeredLifegain(
    state: GameState,
    watches: readonly ScenarioDamageTriggeredLifegain[] | undefined,
    mySeatId: string
): void {
    if (!watches || watches.length === 0) return;
    state.damageTriggeredLifegain = watches.map((entry, i) => ({
        instanceId: resolveScenarioZoneRef(
            state,
            entry.watch,
            mySeatId,
            `damageTriggeredLifegain[${i}].watch`
        ).id,
        controllerId: seatPlayerId(state, entry.controller, mySeatId),
        duration: durationFromSpec(state, entry.duration, mySeatId),
    }));
}

/** Where an id a delayed trigger names sits, as the spec can say it: a zone
 *  reference; `"nowhere"` when no zone of the game holds it (a token that
 *  ceased to exist, CR 111.7), so a lookup at fire time finds nothing; or
 *  `"unplaceable"` when the game holds it where the spec places nothing (a
 *  library, the stack, a face-down or hidden card, a phased-out bundle). */
function lowerDelayedObject(
    state: GameState,
    id: string,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioZoneObjectRef | "nowhere" | "unplaceable" {
    const ref = lowerZoneObjectRef(state, id, seatOf);
    if (ref === undefined) return "unplaceable";
    if (ref !== "absent") return ref;
    if (findCardInAnyZone(state, id)) return "unplaceable";
    if (state.stack.some((item) => item.id === id)) return "unplaceable";
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        if (player.companion && player.companion.instance.id === id) {
            return "unplaceable";
        }
        if ((player.outsideGame ?? []).some((c) => c.id === id)) {
            return "unplaceable";
        }
    }
    const bundles = state.phasedOut ?? [];
    for (let i = 0; i < bundles.length; i++) {
        if (bundles[i].cards.some((c) => c.id === id)) return "unplaceable";
    }
    return "nowhere";
}

/** How the combat-rule and mana-modifier lowerings name a player, an object
 *  and a duration (`gre/scenarioCombatRules.ts`,
 *  `gre/scenarioManaModifiers.ts`). */
function combatRuleNames(state: GameState, mySeatId: string): CombatRuleNames {
    return {
        seatOf: (playerId) =>
            playerId === mySeatId
                ? "me"
                : state.players.some((p) => p.id === playerId)
                  ? "opp"
                  : undefined,
        refOf: (id) =>
            lowerDelayedObject(state, id, (playerId) =>
                playerId === mySeatId ? "me" : "opp"
            ),
        durationOf: (duration) => durationToSpec(duration, mySeatId),
    };
}

/** Whether `t`'s body reads its payload through `runDelayedTriggerBody`,
 *  which looks each value up (a player, a card in a zone, or nothing): an
 *  inline Effect Script, or a template whose definition gives it one. A
 *  `resolve()` template reads its payload in code, where an id and a number
 *  are the same string, so its values have no kind the spec could name. */
function payloadReadByLookup(t: DelayedTriggerInstance): boolean {
    if (t.effects) return true;
    const template = tryGetDefinition(t.sourceCardId)?.delayedTriggers?.find(
        (d) => d.id === t.triggerId
    );
    return template?.effects !== undefined;
}

/** CR 603.7a / 603.7c (issue #12470) — one pending delayed trigger as the
 *  spec says it, or the reason it cannot be. Each payload value is lowered
 *  in the kind the firing body's lookup gives it: a player, a card, or —
 *  when no zone holds it, so the lookup binds nothing — left out, which binds
 *  nothing too. A list member no zone holds is left out the same way: a
 *  forEach skips it (CR 608.2b). */
function lowerDelayedTrigger(
    state: GameState,
    t: DelayedTriggerInstance,
    mySeatId: string
): ScenarioDelayedTrigger | string {
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const isPlayer = (id: string) => state.players.some((p) => p.id === id);
    if (t.spellToCopy) {
        return "an epic copy trigger carries the whole spell it copies (CR 702.50a)";
    }
    const card = displayNameForDefId(
        t.sourceCardId,
        isSynthesizedTokenDefinitionId(t.sourceCardId)
    );
    let cardRoundTrips = false;
    try {
        cardRoundTrips = combatDefId(card) === t.sourceCardId;
    } catch {
        cardRoundTrips = false;
    }
    if (!cardRoundTrips) {
        return `its card "${t.sourceCardId}" has no name the spec places it back by`;
    }
    const out: ScenarioDelayedTrigger = {
        id: t.id,
        card,
        triggerId: t.triggerId,
        controller: seatOf(t.controller),
        timing: t.timing,
    };
    const payloadEntries = Object.entries(t.payload);
    if (payloadEntries.length > 0 && !payloadReadByLookup(t)) {
        return "its payload is read by a resolve() body, which gives a value no kind the spec can name (an id or a number)";
    }
    const payload: Record<string, ScenarioDelayedPayloadValue> = {};
    for (let i = 0; i < payloadEntries.length; i++) {
        const [key, value] = payloadEntries[i];
        if (Array.isArray(value)) {
            const refs: ScenarioZoneObjectRef[] = [];
            for (let j = 0; j < value.length; j++) {
                const member = lowerDelayedObject(state, value[j], seatOf);
                if (member === "unplaceable") {
                    return `payload "${key}" names a card in no zone the spec places`;
                }
                if (member !== "nowhere") refs.push(member);
            }
            payload[key] = { kind: "objects", refs };
            continue;
        }
        if (isPlayer(value)) {
            payload[key] = { kind: "player", seat: seatOf(value) };
            continue;
        }
        const ref = lowerDelayedObject(state, value, seatOf);
        if (ref === "unplaceable") {
            return `payload "${key}" names a card in no zone the spec places`;
        }
        if (ref !== "nowhere") payload[key] = { kind: "object", ref };
    }
    if (Object.keys(payload).length > 0) out.payload = payload;
    if (t.effects) out.effects = structuredClone(t.effects);
    if (t.oracleText !== undefined) out.oracleText = t.oracleText;
    if (t.targetPlayerId !== undefined) {
        if (!isPlayer(t.targetPlayerId)) return "its target player is no seat";
        out.targetPlayer = seatOf(t.targetPlayerId);
    }
    if (t.scheduledOnTurn !== undefined) {
        out.scheduledOnTurn = t.scheduledOnTurn;
    }
    if (t.expiresAfterOwnTurn !== undefined) {
        out.expiresAfterOwnTurn = t.expiresAfterOwnTurn;
    }
    if (t.targetRequirement) {
        out.targetRequirement = structuredClone(t.targetRequirement);
    }
    if (t.blockerColors) out.blockerColors = t.blockerColors.slice();
    if (t.preventedSourceColors) {
        out.preventedSourceColors = t.preventedSourceColors.slice();
    }
    if (t.head) out.head = structuredClone(t.head);
    // The watched object and the Rebound/Warp card are what the trigger acts
    // on or waits for: one the spec cannot name refuses, never vanishes.
    const named = [
        ["watch", t.watchInstanceId],
        ["reboundCard", t.reboundCardInstanceId],
        ["warpCard", t.warpCardInstanceId],
    ] as const;
    for (let i = 0; i < named.length; i++) {
        const [key, id] = named[i];
        if (id === undefined) continue;
        const ref = lowerDelayedObject(state, id, seatOf);
        if (ref === "unplaceable" || ref === "nowhere") {
            return `its ${key} names a card in no zone the spec places`;
        }
        out[key] = ref;
    }
    // CR 603.7d / 603.7e — the source is read only against a permanent it
    // may have transformed (CR 701.27g): a source no zone holds matches none,
    // whether named or left out.
    if (t.sourceInstanceId !== undefined) {
        const ref = lowerDelayedObject(state, t.sourceInstanceId, seatOf);
        if (ref === "unplaceable") {
            return "its source is a card in no zone the spec places";
        }
        if (ref !== "nowhere") out.source = ref;
    }
    return out;
}

/** CR 603.7a (issue #12470) — the inverse of {@link seedDelayedTriggers},
 *  {@link seedTurnScopedTriggerGrants} and {@link seedDamageTriggeredLifegain}.
 *  A delayed trigger or lifegain watch the spec cannot carry REFUSES the
 *  position: it is an ability that will still trigger, and a rebuild without
 *  it is a different game. */
function lowerTriggerState(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const pending = state.delayedTriggers ?? [];
    const lowered: ScenarioDelayedTrigger[] = [];
    let refusedTriggers = false;
    for (let i = 0; i < pending.length; i++) {
        const entry = lowerDelayedTrigger(state, pending[i], mySeatId);
        if (typeof entry === "string") {
            dropped.push(
                `delayedTriggers: ${pending[i].id} (${pending[i].triggerId}) — ${entry} — not lowered`
            );
            refusedTriggers = true;
        } else {
            lowered.push(entry);
        }
    }
    if (refusedTriggers) {
        notCaptured.push({ where: "game state", field: "delayedTriggers" });
    } else if (lowered.length > 0) {
        spec.delayedTriggers = lowered;
    }
    const grants = state.turnScopedTriggerGrants ?? [];
    if (grants.length > 0) {
        spec.turnScopedTriggerGrants = grants.map((id) => seatOf(id));
    }
    const watches = state.damageTriggeredLifegain ?? [];
    const loweredWatches: ScenarioDamageTriggeredLifegain[] = [];
    for (let i = 0; i < watches.length; i++) {
        const watch = watches[i];
        const ref = lowerDelayedObject(state, watch.instanceId, seatOf);
        // A watch on an object no zone holds can never see it dealt damage.
        if (ref === "nowhere") continue;
        if (ref === "unplaceable") {
            dropped.push(
                `damageTriggeredLifegain: a watch names a card in no zone the scenario spec can place — not lowered`
            );
            notCaptured.push({
                where: "game state",
                field: "damageTriggeredLifegain",
            });
            return;
        }
        loweredWatches.push({
            watch: ref,
            controller: seatOf(watch.controllerId),
            duration: durationToSpec(watch.duration, mySeatId),
        });
    }
    if (loweredWatches.length > 0) {
        spec.damageTriggeredLifegain = loweredWatches;
    }
}

/** Issue #12466 — the inverse of {@link applyZoneChangeValues} and
 *  {@link seedZoneChangeRefs}: the zone-change block a card carries, or
 *  `undefined` when it carries none. An exile link naming an object the spec
 *  cannot place — a source token that ceased to exist (CR 111.7), a source
 *  shuffled into a library, a face-down card — is left out and said so in
 *  `dropped`: only that source's own pile reader (CR 607.2a) or an ability it
 *  already put on the stack (CR 608.2h) reads the link, and neither survives
 *  the source being unplaceable. */
function lowerZoneChange(
    state: GameState,
    card: CardInstanceState,
    seatOf: (playerId: string) => "me" | "opp",
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): ScenarioZoneChange | undefined {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_ZONE_CHANGE_VALUE_KEYS.length; i++) {
        const key = SCENARIO_ZONE_CHANGE_VALUE_KEYS[i];
        const value = card[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        out[key] = structuredClone(value);
    }
    if (card.exiledBySourceId !== undefined) {
        const ref = lowerZoneObjectRef(state, card.exiledBySourceId, seatOf);
        if (ref === undefined || ref === "absent") {
            dropped.push(
                `${label}: its exiledBySourceId names an object in no zone the scenario spec can place (a token that ceased to exist, a library card, a face-down or hidden card, a spell still on the stack) — not lowered`
            );
        } else {
            out.exiledBy = ref;
        }
    }
    for (let i = 0; i < TOKEN_LINK_KEYS.length; i++) {
        const [field, key] = TOKEN_LINK_KEYS[i];
        const id = card[field];
        if (id === undefined) continue;
        const ref = lowerZoneObjectRef(state, id, seatOf);
        if (ref === "absent") {
            dropped.push(
                `${label}: its ${field} names an object in no zone the scenario spec can place (a token that ceased to exist, a library card) — not lowered`
            );
        } else if (ref === undefined) {
            dropped.push(
                `${label}: its ${field} names an object the scenario spec cannot name (a face-down or hidden card, a token off the battlefield) — not lowered`
            );
            notCaptured.push({ where: label, field });
        } else {
            out[key] = ref;
        }
    }
    return Object.keys(out).length > 0
        ? (out as ScenarioZoneChange)
        : undefined;
}

/** CR 607.1 / 603.10a (issue #12475) — the two instance-id links between a
 *  token and the permanent that created it, each with the
 *  `ScenarioCard.zoneChange` key it lowers into. A link to an object gone
 *  from every zone the spec places (a token that ceased to exist, CR 111.7)
 *  can no longer match anything — a leaving token's trigger already fired —
 *  so it is a `dropped` line; a link to an object still in a zone but
 *  unnameable (a face-down permanent, CR 708.2) can, so it refuses. */
const TOKEN_LINK_KEYS: readonly (readonly [
    "createdBy" | "linkedTokenId",
    "createdBy" | "linkedToken",
])[] = [
    ["createdBy", "createdBy"],
    ["linkedTokenId", "linkedToken"],
];

/** The `GameState` lists and flags `spec.damageShields` carries, one key
 *  each (issue #12476): cleared on every rebuild, re-seeded from the spec. */
const DAMAGE_SHIELD_KEYS = [
    "preventionEffects",
    "targetPreventionShields",
    "playerDamagePrevention",
    "preventionTallies",
    "preventAllCombatDamageThisTurn",
    "damageUnpreventableThisTurn",
    "sourcePreventionShields",
    "recipientPreventionShields",
    "damageRedirections",
    "combatDamageRedirectToPermanent",
    "damageCapShields",
    "combatDamageImmunity",
    "destroyReplacementShields",
    "graveyardBoundRedirectThisTurn",
    "drawLookReplacements",
] as const satisfies readonly (keyof GameState & keyof ScenarioDamageShields)[];

/** CR 615 / 614 (issue #12476) — the inverse of {@link lowerDamageShields}:
 *  each shield back on its engine list, every zone reference resolved to the
 *  rebuilt instance on the finished board and every seat to its player, in
 *  the declared order (the order the engine consumes stacked shields in). A
 *  CR 615.5 rider's dealer is the last known information of an object gone
 *  from the game (CR 608.2h): it gets a fresh instance id, which no object of
 *  the rebuilt board answers to, as none of the live one did. */
function seedDamageShields(
    state: GameState,
    shields: ScenarioDamageShields | undefined,
    mySeatId: string
): void {
    if (!shields) return;
    const seat = (s: "me" | "opp") => seatPlayerId(state, s, mySeatId);
    const duration = (d: ScenarioContinuousEffectDuration) =>
        durationFromSpec(state, d, mySeatId);
    const id = (ref: ScenarioZoneObjectRef, what: string) =>
        resolveScenarioZoneRef(state, ref, mySeatId, `damageShields.${what}`)
            .id;
    // CR 609.7a — a shield names its source by key: a card off the battlefield
    // is the object that left it, or a card a waiting effect refers to.
    const source = (ref: ScenarioZoneObjectRef, what: string): string => {
        const instanceId = id(ref, what);
        return isOnBoardSource(state, instanceId)
            ? instanceId
            : offBoardSourceId(instanceId);
    };
    const recipient = (r: ScenarioShieldRecipient, what: string) =>
        r.type === "player"
            ? { type: "player" as const, id: seat(r.seat) }
            : { type: "permanent" as const, id: id(r.ref, what) };
    if (shields.preventionEffects) {
        state.preventionEffects = shields.preventionEffects.map((e) => ({
            sourceInstanceId: source(e.source, "preventionEffects"),
            playerId: seat(e.player),
            duration: duration(e.duration),
            ...(e.match ? { match: structuredClone(e.match) } : {}),
            ...(e.then
                ? {
                      then: {
                          dealPreventedAmountTo: "source-controller" as const,
                          dealer: {
                              instanceId: allocInstanceId(state),
                              controllerId: seat(e.then.dealer.controller),
                              ownerId: seat(e.then.dealer.owner),
                              ...(e.then.dealer.cardId !== undefined
                                  ? { cardId: e.then.dealer.cardId }
                                  : {}),
                              types: e.then.dealer.types.slice(),
                              subtypes: e.then.dealer.subtypes.slice(),
                              staticAbilities:
                                  e.then.dealer.staticAbilities.slice(),
                          },
                      },
                  }
                : {}),
        }));
    }
    if (shields.targetPreventionShields) {
        state.targetPreventionShields = shields.targetPreventionShields.map(
            (e) => {
                const target = recipient(e.target, "targetPreventionShields");
                return {
                    targetType: target.type,
                    targetId: target.id,
                    remaining: e.remaining,
                    ...(e.amount !== undefined ? { amount: e.amount } : {}),
                    duration: duration(e.duration),
                    ...(e.tallyId !== undefined ? { tallyId: e.tallyId } : {}),
                };
            }
        );
    }
    if (shields.playerDamagePrevention) {
        state.playerDamagePrevention = shields.playerDamagePrevention.map(
            (e) => ({
                playerId: seat(e.player),
                match: {
                    ...(e.source
                        ? {
                              sourceInstanceId: source(
                                  e.source,
                                  "playerDamagePrevention"
                              ),
                          }
                        : {}),
                    ...(e.sourceStaticAbility !== undefined
                        ? { sourceStaticAbility: e.sourceStaticAbility }
                        : {}),
                },
                mode: e.mode,
                remaining: e.remaining,
                duration: duration(e.duration),
            })
        );
    }
    if (shields.preventionTallies) {
        state.preventionTallies = { ...shields.preventionTallies };
    }
    if (shields.preventAllCombatDamageThisTurn) {
        state.preventAllCombatDamageThisTurn = true;
    }
    if (shields.damageUnpreventableThisTurn) {
        state.damageUnpreventableThisTurn = true;
    }
    if (shields.sourcePreventionShields) {
        state.sourcePreventionShields = shields.sourcePreventionShields.map(
            (e) => ({
                ...(e.sources
                    ? {
                          sourceIds: e.sources.map((ref) =>
                              source(ref, "sourcePreventionShields")
                          ),
                      }
                    : {}),
                ...(e.match ? { match: structuredClone(e.match) } : {}),
                ...(e.combatOnly !== undefined
                    ? { combatOnly: e.combatOnly }
                    : {}),
                ...(e.recipient
                    ? { recipientPlayerId: seat(e.recipient) }
                    : {}),
                ...(e.assignsNone !== undefined
                    ? { assignsNone: e.assignsNone }
                    : {}),
                ...(e.preventionWatchId !== undefined
                    ? { preventionWatchId: e.preventionWatchId }
                    : {}),
            })
        );
    }
    if (shields.recipientPreventionShields) {
        state.recipientPreventionShields =
            shields.recipientPreventionShields.map((e) => ({
                match: {
                    ...(e.match.controller
                        ? { controllerId: seat(e.match.controller) }
                        : {}),
                    ...(e.match.cardType ? { cardType: e.match.cardType } : {}),
                    ...(e.match.sourceColors
                        ? { sourceColors: e.match.sourceColors.slice() }
                        : {}),
                },
                ...(e.combatOnly !== undefined
                    ? { combatOnly: e.combatOnly }
                    : {}),
            }));
    }
    if (shields.damageRedirections) {
        const what = "damageRedirections";
        state.damageRedirections = shields.damageRedirections.map(
            (e): DamageRedirection => {
                switch (e.kind) {
                    case "prevent-from-source-gain-life":
                        return {
                            kind: e.kind,
                            sourceInstanceId: source(e.source, what),
                            playerId: seat(e.player),
                            duration: duration(e.duration),
                            ...(e.origin !== undefined
                                ? { origin: e.origin }
                                : {}),
                        };
                    case "to-self-redirect-to-owner":
                        return {
                            kind: e.kind,
                            targetInstanceId: id(e.target, what),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "from-source-to-permanent-redirect":
                        return {
                            kind: e.kind,
                            ...(e.source
                                ? { sourceInstanceId: source(e.source, what) }
                                : {}),
                            targetInstanceId: id(e.target, what),
                            redirectTo: recipient(e.redirectTo, what),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "next-n-to-recipient-redirect":
                        return {
                            kind: e.kind,
                            from: recipient(e.from, what),
                            redirectTo: recipient(e.redirectTo, what),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "reflect-to-source-controller":
                        return {
                            kind: e.kind,
                            sourceInstanceId: source(e.source, what),
                            playerId: seat(e.player),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                }
            }
        );
    }
    if (shields.combatDamageRedirectToPermanent) {
        state.combatDamageRedirectToPermanent =
            shields.combatDamageRedirectToPermanent.map((e) => ({
                playerId: seat(e.player),
                toPermanentId: id(e.to, "combatDamageRedirectToPermanent"),
            }));
    }
    if (shields.damageCapShields) {
        state.damageCapShields = shields.damageCapShields.map((e) => ({
            playerId: seat(e.player),
            maxDamage: e.maxDamage,
        }));
    }
    if (shields.combatDamageImmunity) {
        state.combatDamageImmunity = shields.combatDamageImmunity.map((e) => ({
            instanceId: id(e.permanent, "combatDamageImmunity"),
            duration: duration(e.duration),
        }));
    }
    if (shields.destroyReplacementShields) {
        state.destroyReplacementShields = shields.destroyReplacementShields.map(
            (e) => ({
                targetInstanceId: id(e.permanent, "destroyReplacementShields"),
                remaining: e.remaining,
                duration: duration(e.duration),
            })
        );
    }
    if (shields.graveyardBoundRedirectThisTurn) {
        state.graveyardBoundRedirectThisTurn =
            shields.graveyardBoundRedirectThisTurn.map((e) => ({
                ownerId: seat(e.owner),
                ...(e.tagCounters ? { tagCounters: { ...e.tagCounters } } : {}),
            }));
    }
    if (shields.drawLookReplacements) {
        state.drawLookReplacements = shields.drawLookReplacements.map((e) => ({
            playerId: seat(e.player),
            x: e.x,
        }));
    }
}

/** CR 615 / 614 (issue #12476) — the standing shields on the game, lowered
 *  into `spec.damageShields`: each object a zone reference
 *  (`lowerZoneObjectRef`), each player a seat. A list naming an object the
 *  spec cannot place (a spell on the stack, a library or face-down card, an
 *  object gone from every zone) is not lowered and the position REFUSES on
 *  it by name: the shield changes what a move does, so a rebuild without it
 *  is a different position. */
function lowerDamageShields(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const isPlayer = (id: string) => state.players.some((p) => p.id === id);
    /** Thrown by `ref`/`seat` to abandon one list. */
    class Unnamed extends Error {}
    const ref = (id: string): ScenarioZoneObjectRef => {
        const out = lowerZoneObjectRef(state, id, seatOf);
        if (out === undefined || out === "absent") throw new Unnamed();
        return out;
    };
    /** A shield's source key (CR 609.7a). An object that left the battlefield
     *  while a NEW one answers to its id has no zone to be named by. */
    const sourceRef = (key: string): ScenarioZoneObjectRef => {
        const instanceId = sourceKeyInstanceId(key);
        if (isOffBoardSourceId(key) && isOnBoardSource(state, instanceId))
            throw new Unnamed();
        return ref(instanceId);
    };
    const seat = (id: string): "me" | "opp" => {
        if (!isPlayer(id)) throw new Unnamed();
        return seatOf(id);
    };
    const duration = (d: Duration) => {
        if (d.playerId !== undefined) seat(d.playerId);
        return durationToSpec(d, mySeatId);
    };
    const recipient = (r: {
        type: "player" | "permanent";
        id: string;
    }): ScenarioShieldRecipient =>
        r.type === "player"
            ? { type: "player", seat: seat(r.id) }
            : { type: "permanent", ref: ref(r.id) };
    const out: ScenarioDamageShields = {};
    const lower = <K extends (typeof DAMAGE_SHIELD_KEYS)[number]>(
        key: K,
        build: () => ScenarioDamageShields[K] | undefined
    ): void => {
        try {
            const value = build();
            if (value !== undefined) out[key] = value;
        } catch (err) {
            if (!(err instanceof Unnamed)) throw err;
            dropped.push(
                `${key}: a shield names an object or player in no zone the scenario spec can place (a spell on the stack, a library, face-down or departed card) — not lowered`
            );
            notCaptured.push({ where: "game state", field: key });
        }
    };
    const nonEmpty = <T>(list: T[] | undefined): list is T[] =>
        list !== undefined && list.length > 0;
    lower("preventionEffects", () => {
        const list = state.preventionEffects;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            source: sourceRef(e.sourceInstanceId),
            player: seat(e.playerId),
            duration: duration(e.duration),
            ...(e.match ? { match: structuredClone(e.match) } : {}),
            ...(e.then
                ? {
                      then: {
                          dealer: {
                              controller: seat(e.then.dealer.controllerId),
                              owner: seat(e.then.dealer.ownerId),
                              ...(e.then.dealer.cardId !== undefined
                                  ? { cardId: e.then.dealer.cardId }
                                  : {}),
                              types: e.then.dealer.types.slice(),
                              subtypes: e.then.dealer.subtypes.slice(),
                              staticAbilities:
                                  e.then.dealer.staticAbilities.slice(),
                          },
                      },
                  }
                : {}),
        }));
    });
    lower("targetPreventionShields", () => {
        const list = state.targetPreventionShields;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            target: recipient({ type: e.targetType, id: e.targetId }),
            remaining: e.remaining,
            ...(e.amount !== undefined ? { amount: e.amount } : {}),
            duration: duration(e.duration),
            ...(e.tallyId !== undefined ? { tallyId: e.tallyId } : {}),
        }));
    });
    lower("playerDamagePrevention", () => {
        const list = state.playerDamagePrevention;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            player: seat(e.playerId),
            ...(e.match.sourceInstanceId !== undefined
                ? { source: sourceRef(e.match.sourceInstanceId) }
                : {}),
            ...(e.match.sourceStaticAbility !== undefined
                ? { sourceStaticAbility: e.match.sourceStaticAbility }
                : {}),
            mode: e.mode,
            remaining: e.remaining,
            duration: duration(e.duration),
        }));
    });
    lower("preventionTallies", () => {
        const tallies = state.preventionTallies;
        return tallies && Object.keys(tallies).length > 0
            ? { ...tallies }
            : undefined;
    });
    lower("preventAllCombatDamageThisTurn", () =>
        state.preventAllCombatDamageThisTurn ? true : undefined
    );
    lower("damageUnpreventableThisTurn", () =>
        state.damageUnpreventableThisTurn ? true : undefined
    );
    lower("sourcePreventionShields", () => {
        const list = state.sourcePreventionShields;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            ...(e.sourceIds ? { sources: e.sourceIds.map(sourceRef) } : {}),
            ...(e.match ? { match: structuredClone(e.match) } : {}),
            ...(e.combatOnly !== undefined ? { combatOnly: e.combatOnly } : {}),
            ...(e.recipientPlayerId !== undefined
                ? { recipient: seat(e.recipientPlayerId) }
                : {}),
            ...(e.assignsNone !== undefined
                ? { assignsNone: e.assignsNone }
                : {}),
            ...(e.preventionWatchId !== undefined
                ? { preventionWatchId: e.preventionWatchId }
                : {}),
        }));
    });
    lower("recipientPreventionShields", () => {
        const list = state.recipientPreventionShields;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            match: {
                ...(e.match.controllerId !== undefined
                    ? { controller: seat(e.match.controllerId) }
                    : {}),
                ...(e.match.cardType !== undefined
                    ? { cardType: e.match.cardType }
                    : {}),
                ...(e.match.sourceColors
                    ? { sourceColors: e.match.sourceColors.slice() }
                    : {}),
            },
            ...(e.combatOnly !== undefined ? { combatOnly: e.combatOnly } : {}),
        }));
    });
    lower("damageRedirections", () => {
        const list = state.damageRedirections;
        if (!nonEmpty(list)) return undefined;
        return list.map(
            (
                e
            ): NonNullable<
                ScenarioDamageShields["damageRedirections"]
            >[number] => {
                switch (e.kind) {
                    case "prevent-from-source-gain-life":
                        return {
                            kind: e.kind,
                            source: sourceRef(e.sourceInstanceId),
                            player: seat(e.playerId),
                            duration: duration(e.duration),
                            ...(e.origin !== undefined
                                ? { origin: e.origin }
                                : {}),
                        };
                    case "to-self-redirect-to-owner":
                        return {
                            kind: e.kind,
                            target: ref(e.targetInstanceId),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "from-source-to-permanent-redirect":
                        return {
                            kind: e.kind,
                            ...(e.sourceInstanceId !== undefined
                                ? { source: sourceRef(e.sourceInstanceId) }
                                : {}),
                            target: ref(e.targetInstanceId),
                            redirectTo: recipient(e.redirectTo),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "next-n-to-recipient-redirect":
                        return {
                            kind: e.kind,
                            from: recipient(e.from),
                            redirectTo: recipient(e.redirectTo),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                    case "reflect-to-source-controller":
                        return {
                            kind: e.kind,
                            source: sourceRef(e.sourceInstanceId),
                            player: seat(e.playerId),
                            remaining: e.remaining,
                            duration: duration(e.duration),
                        };
                }
            }
        );
    });
    lower("combatDamageRedirectToPermanent", () => {
        const list = state.combatDamageRedirectToPermanent;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            player: seat(e.playerId),
            to: ref(e.toPermanentId),
        }));
    });
    lower("damageCapShields", () => {
        const list = state.damageCapShields;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            player: seat(e.playerId),
            maxDamage: e.maxDamage,
        }));
    });
    lower("combatDamageImmunity", () => {
        const list = state.combatDamageImmunity;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            permanent: ref(e.instanceId),
            duration: duration(e.duration),
        }));
    });
    lower("destroyReplacementShields", () => {
        const list = state.destroyReplacementShields;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            permanent: ref(e.targetInstanceId),
            remaining: e.remaining,
            duration: duration(e.duration),
        }));
    });
    lower("graveyardBoundRedirectThisTurn", () => {
        const list = state.graveyardBoundRedirectThisTurn;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({
            owner: seat(e.ownerId),
            ...(e.tagCounters ? { tagCounters: { ...e.tagCounters } } : {}),
        }));
    });
    lower("drawLookReplacements", () => {
        const list = state.drawLookReplacements;
        if (!nonEmpty(list)) return undefined;
        return list.map((e) => ({ player: seat(e.playerId), x: e.x }));
    });
    if (Object.keys(out).length > 0) spec.damageShields = out;
}

/** CR 610.3 / 603.7a (issue #12466) — the inverse of {@link seedExileHeld}.
 *  A record naming any object the spec cannot place (a host token, a
 *  face-down card, a source that ceased to exist) is not lowered, and the
 *  position REFUSES on it: the record is what makes the source's return
 *  trigger fire at all (`holdsExileBundle`), so dropping it would rebuild a
 *  source whose leaving returns nothing. */
function lowerExileHeld(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const held = state.exileHeld ?? [];
    if (held.length === 0) return;
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const lowered: ScenarioExileHeld[] = [];
    let refused = 0;
    for (let i = 0; i < held.length; i++) {
        const bundle = held[i];
        let unnamed = false;
        const ref = (id: string): ScenarioZoneObjectRef => {
            const out = lowerZoneObjectRef(state, id, seatOf);
            if (out === undefined || out === "absent") {
                unnamed = true;
                return { zone: "exile", name: "", seat: "me" };
            }
            return out;
        };
        const entry: ScenarioExileHeld = {
            source: ref(bundle.sourceId),
            host: ref(bundle.hostId),
        };
        const attached = bundle.attached.map((a) => ref(a.id));
        if (attached.length > 0) entry.attached = attached;
        const partners = (bundle.meldPartners ?? []).map((p) => ref(p.id));
        if (partners.length > 0) entry.meldPartners = partners;
        if (Object.keys(bundle.counters).length > 0) {
            entry.counters = { ...bundle.counters };
        }
        if (bundle.returnTapped) entry.returnTapped = true;
        if (unnamed) refused++;
        else lowered.push(entry);
    }
    if (lowered.length > 0) spec.exileHeld = lowered;
    if (refused > 0) {
        dropped.push(
            `exileHeld: ${refused} exile-and-return record(s) name an object in no zone the scenario spec can place (a token, a library card, a face-down or hidden card) — not lowered`
        );
        notCaptured.push({ where: "game state", field: "exileHeld" });
    }
}

/** Issue #12465 — the inverse of {@link applyCardHistoryValues} and
 *  {@link seedCardHistoryRefs}: the history a card carries, or `undefined`
 *  when it carries none. An instance id in a reference list is lowered to the
 *  spec's zone reference (CR 400.1, `lowerZoneObjectRef`); one naming an
 *  object the spec cannot place — a token that ceased to exist (CR 111.7), a
 *  card in a library, a face-down or hidden card, an object still on the
 *  stack — is left out and said so in `dropped`, never silently lost. */
function lowerCardHistory(
    state: GameState,
    card: CardInstanceState,
    seatOf: (playerId: string) => "me" | "opp",
    label: string,
    dropped: string[]
): ScenarioCardHistory | undefined {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < SCENARIO_CARD_HISTORY_VALUE_KEYS.length; i++) {
        const key = SCENARIO_CARD_HISTORY_VALUE_KEYS[i];
        const value = card[key];
        if (value === undefined || !castRouteValueCarried(value)) continue;
        out[key] = structuredClone(value);
    }
    for (let i = 0; i < SCENARIO_CARD_HISTORY_REF_KEYS.length; i++) {
        const key = SCENARIO_CARD_HISTORY_REF_KEYS[i];
        const ids = card[key];
        if (!ids || ids.length === 0) continue;
        const refs: ScenarioZoneObjectRef[] = [];
        let unnamed = 0;
        for (let j = 0; j < ids.length; j++) {
            const ref = lowerZoneObjectRef(state, ids[j], seatOf);
            if (ref === undefined || ref === "absent") unnamed++;
            else refs.push(ref);
        }
        if (unnamed > 0) {
            dropped.push(
                `${label}: ${unnamed} of its ${key} entries name an object in no zone the scenario spec can place (a resolved trigger's own item, a token that ceased to exist, a library card, a face-down or hidden card, an object on the stack) — not lowered`
            );
        }
        if (refs.length > 0) out[key] = refs;
    }
    return Object.keys(out).length > 0
        ? (out as ScenarioCardHistory)
        : undefined;
}

/** CR 302.6 / 400.7 — re-key the control-change break ledger onto the
 *  rebuilt instance: the entry's flag says this object's controller changed
 *  this turn, and the ledger is the game's list of such instance ids
 *  (`recordControlChangeThisTurn`'s shape, in placement order). */
function seedControlChange(
    state: GameState,
    instanceId: string,
    entry: ScenarioCard
): void {
    if (!entry.controlChangedThisTurn) return;
    state.controlChangedThisTurn = [
        ...(state.controlChangedThisTurn ?? []),
        instanceId,
    ];
}

/** Issue #12463 — seed one seat's turn-history slice in the engine's own
 *  shapes: each count `> 0` (zero is the engine's unset default, the
 *  `seedSeatTally` rule), the per-type record without its zero keys, the
 *  colour list copied entry by entry. Returns the seat's life-loss tally,
 *  which lives on the game rather than the player. */
function seedSeatTurnHistory(
    player: PlayerState,
    history: ScenarioSeatTurnHistory | undefined
): number | undefined {
    if (!history) return undefined;
    const positive = (n: number | undefined) =>
        n !== undefined && n > 0 ? n : undefined;
    if (history.spellRecordsCastThisTurn) {
        player.spellRecordsCastThisTurn = history.spellRecordsCastThisTurn.map(
            (r) => ({ cardId: r.cardId, subtypes: [...r.subtypes] })
        );
    }
    if (history.spellColorsCastThisTurn) {
        player.spellColorsCastThisTurn = history.spellColorsCastThisTurn.map(
            (colors) => [...colors]
        );
    }
    if (history.spellTypesCastThisTurn) {
        const types: Partial<Record<CardType, number>> = {};
        const entries = Object.entries(history.spellTypesCastThisTurn);
        for (let i = 0; i < entries.length; i++) {
            const [type, count] = entries[i];
            if (count !== undefined && count > 0) {
                types[type as CardType] = count;
            }
        }
        if (Object.keys(types).length > 0) {
            player.spellTypesCastThisTurn = types;
        }
    }
    player.nontokenCreaturesToGraveyardThisTurn = positive(
        history.nontokenCreaturesToGraveyardThisTurn
    );
    player.creaturesDiedUnderControlThisTurn = positive(
        history.creaturesDiedUnderControlThisTurn
    );
    player.creaturesExiledUnderControlThisTurn = positive(
        history.creaturesExiledUnderControlThisTurn
    );
    player.leftGraveyardThisTurn = positive(history.leftGraveyardThisTurn);
    player.cardsPutIntoGraveyardThisTurn = positive(
        history.cardsPutIntoGraveyardThisTurn
    );
    player.cardsDiscardedThisTurn = positive(history.cardsDiscardedThisTurn);
    if (history.sacrificedThisTurn?.length) {
        player.sacrificedThisTurn = history.sacrificedThisTurn.map((r) => ({
            types: [...r.types],
            subtypes: [...r.subtypes],
        }));
    }
    if (history.enteredUnderControlThisTurn?.length) {
        player.enteredUnderControlThisTurn =
            history.enteredUnderControlThisTurn.map((r) => ({
                types: [...r.types],
                subtypes: [...r.subtypes],
                count: r.count,
            }));
    }
    player.equipActivationsThisTurn = positive(
        history.equipActivationsThisTurn
    );
    player.spellsWarpedThisTurn = positive(history.spellsWarpedThisTurn);
    player.manaSpentOnSpellsThisTurn = positive(
        history.manaSpentOnSpellsThisTurn
    );
    // CR 704.5b — the next SBA check reads it.
    if (history.hasDrawnFromEmpty) player.hasDrawnFromEmpty = true;
    // Issue #12471 — the seat's until-end-of-turn keywords, read at every
    // player-target gate: hexproof (CR 702.11c), shroud (CR 702.18a).
    if (history.keywordsUntilEndOfTurn?.length) {
        player.keywordsUntilEndOfTurn = [...history.keywordsUntilEndOfTurn];
    }
    return positive(history.lifeLostThisTurn);
}

/** Issue #12463 — lower one seat's turn-history slice: every ledger the
 *  seat carries, zero and empty omitted (the builder clears every one, so an
 *  absence round-trips). Undefined when the seat carries none. */
function lowerSeatTurnHistory(
    state: GameState,
    player: PlayerState
): ScenarioSeatTurnHistory | undefined {
    const seat: ScenarioSeatTurnHistory = {};
    if (player.spellRecordsCastThisTurn?.length) {
        seat.spellRecordsCastThisTurn = player.spellRecordsCastThisTurn.map(
            (r) => ({ cardId: r.cardId, subtypes: [...r.subtypes] })
        );
    }
    if (player.spellColorsCastThisTurn?.length) {
        seat.spellColorsCastThisTurn = player.spellColorsCastThisTurn.map(
            (colors) => [...colors]
        );
    }
    const types = player.spellTypesCastThisTurn;
    if (types && Object.values(types).some((n) => (n ?? 0) > 0)) {
        seat.spellTypesCastThisTurn = { ...types };
    }
    const lifeLost = state.lifeLostThisTurn?.[player.id];
    if (lifeLost) seat.lifeLostThisTurn = lifeLost;
    if (player.nontokenCreaturesToGraveyardThisTurn) {
        seat.nontokenCreaturesToGraveyardThisTurn =
            player.nontokenCreaturesToGraveyardThisTurn;
    }
    if (player.creaturesDiedUnderControlThisTurn) {
        seat.creaturesDiedUnderControlThisTurn =
            player.creaturesDiedUnderControlThisTurn;
    }
    if (player.creaturesExiledUnderControlThisTurn) {
        seat.creaturesExiledUnderControlThisTurn =
            player.creaturesExiledUnderControlThisTurn;
    }
    if (player.leftGraveyardThisTurn) {
        seat.leftGraveyardThisTurn = player.leftGraveyardThisTurn;
    }
    if (player.cardsPutIntoGraveyardThisTurn) {
        seat.cardsPutIntoGraveyardThisTurn =
            player.cardsPutIntoGraveyardThisTurn;
    }
    if (player.cardsDiscardedThisTurn) {
        seat.cardsDiscardedThisTurn = player.cardsDiscardedThisTurn;
    }
    if (player.sacrificedThisTurn?.length) {
        seat.sacrificedThisTurn = player.sacrificedThisTurn.map((r) => ({
            types: [...r.types],
            subtypes: [...r.subtypes],
        }));
    }
    if (player.enteredUnderControlThisTurn?.length) {
        seat.enteredUnderControlThisTurn =
            player.enteredUnderControlThisTurn.map((r) => ({
                types: [...r.types],
                subtypes: [...r.subtypes],
                count: r.count,
            }));
    }
    if (player.equipActivationsThisTurn) {
        seat.equipActivationsThisTurn = player.equipActivationsThisTurn;
    }
    if (player.spellsWarpedThisTurn) {
        seat.spellsWarpedThisTurn = player.spellsWarpedThisTurn;
    }
    if (player.manaSpentOnSpellsThisTurn) {
        seat.manaSpentOnSpellsThisTurn = player.manaSpentOnSpellsThisTurn;
    }
    // CR 704.5b — present only inside the resolution that drew it.
    if (player.hasDrawnFromEmpty) seat.hasDrawnFromEmpty = true;
    // Issue #12471 — a player's hexproof (CR 702.11c) or shroud (CR 702.18a)
    // gained until end of turn: the spell that granted it has left.
    if (player.keywordsUntilEndOfTurn?.length) {
        seat.keywordsUntilEndOfTurn = [...player.keywordsUntilEndOfTurn];
    }
    return Object.keys(seat).length > 0 ? seat : undefined;
}

/** CR 601.3b — seed `spec.castTimingFlashGrants` onto the game, grantee seat
 *  resolved to the rebuilt player id. Each grant gets its own `cardTypes`
 *  copy, so a later edit of the live state never writes back into the spec. */
function seedCastTimingFlashGrants(
    state: GameState,
    meId: string,
    oppId: string,
    grants: ScenarioSpec["castTimingFlashGrants"]
): void {
    if (!grants || grants.length === 0) return;
    state.castTimingFlashGrants = grants.map((grant) => ({
        playerId: grant.player === "me" ? meId : oppId,
        ...(grant.cardTypes ? { cardTypes: [...grant.cardTypes] } : {}),
    }));
}

/** CR 608.2 / 514.2 (issue #3453) — re-key one card entry's per-turn
 *  triggered-ability resolution tallies onto the instance the rebuild just
 *  allocated, writing `GameState.abilityResolutionCounts`'s own
 *  `${sourceInstanceId}:${abilityId}` keys.
 *
 *  The game-level store is keyed by an instance id, which this rebuild
 *  reassigns; that is the whole reason the spec carries the tally on the CARD
 *  and re-keys here rather than lowering the map verbatim. Counts at or below
 *  zero are skipped for the same reason `resolveScenarioActivations` drops
 *  them: an absent key already means "hasn't resolved this turn", so keeping
 *  one would rebuild into a spec `specFromState` never writes. */
function seedAbilityResolutions(
    state: GameState,
    instanceId: string,
    resolutions: Record<string, number> | undefined
): void {
    if (!resolutions) return;
    const entries2 = Object.entries(resolutions);
    for (let i = 0; i < entries2.length; i++) {
        const [abilityId, count] = entries2[i];
        if (count <= 0) continue;
        const counts = (state.abilityResolutionCounts ??= {});
        counts[`${instanceId}:${abilityId}`] = count;
    }
}

/** The inverse of {@link seedAbilityResolutions}: this card's slice of
 *  `GameState.abilityResolutionCounts`, keyed by ability id alone. The store's
 *  key splits at the FIRST colon — an instance id never contains one
 *  (`allocInstanceId`), an ability id may. */
function lowerAbilityResolutions(
    state: GameState,
    instanceId: string
): Record<string, number> | undefined {
    const counts = state.abilityResolutionCounts;
    if (!counts) return undefined;
    const prefix = `${instanceId}:`;
    const out: Record<string, number> = {};
    const entries2 = Object.entries(counts);
    for (let i = 0; i < entries2.length; i++) {
        const [key, count] = entries2[i];
        if (count > 0 && key.startsWith(prefix)) {
            out[key.slice(prefix.length)] = count;
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The body a token created AS a copy starts from: a 0/0 creature
 *  `applyCopy` overwrites inside `createTokenPermanents` before anything
 *  observes it (CR 707.5), the same placeholder `createTokenCopyOf` uses. */
const TOKEN_COPY_PLACEHOLDER: TokenSpec = {
    name: "Copy",
    types: ["Creature"],
    power: 0,
    toughness: 0,
};

/** The definition id a spec's `copyOf` names. The copied identity may be a
 *  token or a nonmodal back face — a synthesized token definition — named the
 *  way a token entry is (its catalogue key or raw `token:` id), so it resolves
 *  through the token catalogue first, then as a printed card. */
function copiedDefinitionId(copyOf: string): string {
    const copiedTokenSpec = findTokenSpec(copyOf);
    return copiedTokenSpec
        ? tokenDefinitionId(copiedTokenSpec)
        : getCardByName(copyOf).id;
}

/** The stand-in a token `copyOf` entry copies: the named definition, or its
 *  back face with the front recorded when the entry is `transformed`. */
function tokenCopySource(
    entry: ScenarioSpec["cards"][number],
    copyOf: string
): CopySource & Pick<CardInstanceState, "transformed" | "transformedFrom"> {
    const copiedId = copiedDefinitionId(copyOf);
    if (!entry.transformed) return { card: { id: copiedId } } as CopySource;
    const backId = backFaceDefinitionIdOf(copiedId);
    if (!backId) {
        throw new Error(
            `buildStateFromScenario: token "${entry.name}" copies "${copyOf}", which has no nonmodal back face to show (CR 707.8a).`
        );
    }
    return {
        card: { id: backId },
        transformed: true,
        transformedFrom: copiedId,
    } as CopySource &
        Pick<CardInstanceState, "transformed" | "transformedFrom">;
}

/**
 * Create a scenario entry's TOKEN permanents (CR 111 / 707.2) and apply the
 * per-entry battlefield knobs to each copy.
 *
 * A token is not a card, so it can't go through `makeInstance`/`getCardByName`:
 * its characteristics live in a `TokenSpec` resolved from the token catalogue
 * (`cards/tokenCatalogue.ts`) and it is created through the engine's own
 * `createTokenPermanents` — the same primitive a real card's `createToken`
 * uses, so the placed token gets its synthesized + registered definition, its
 * art, its `entersWith` counters and its activated abilities exactly as if a
 * card had made it.
 *
 * Throws on an unknown token key, mirroring `getCardByName`'s behaviour for an
 * unknown card name: a scenario that references a token shape the pool can't
 * create is a spec error, not a silently-empty board.
 *
 * Returns the created instances so the caller can queue any `attachedTo`.
 */
function placeScenarioTokens(
    state: GameState,
    entry: ScenarioSpec["cards"][number],
    player: PlayerState,
    mySeatId: string
): CardInstanceState[] {
    // CR 707.2 / 111.1 — a token entry with `copyOf` is a token CREATED AS a
    // copy (Reflection of Kiki-Jiki, Kiki-Jiki): it is created through the
    // engine's own copy-on-entry option, from the same disposable placeholder
    // `createTokenCopyOf` uses, so it presents the copied definition and the
    // entry's CR 707.9b "except" clause exactly as the live token did.
    // CR 707.8a — `transformed` beside `copyOf`: the token copied that front
    // face's permanent while its back face was up, so the source stands in
    // back face up and the token keeps the front face it can turn to.
    const copyOf = entry.copyOf
        ? {
              source: tokenCopySource(entry, entry.copyOf),
              copyOpts: entry.copyExcept ?? {},
          }
        : undefined;
    const spec = copyOf ? TOKEN_COPY_PLACEHOLDER : findTokenSpec(entry.name);
    if (!spec) {
        throw new Error(
            `Unknown token: "${entry.name}". Token names come from the token catalogue (cards/tokenCatalogue.ts).`
        );
    }
    // CR 111.7 — a token in any zone other than the battlefield ceases to
    // exist, so a token entry is battlefield-only regardless of `zone`.
    // `placement` (issue #3230 review) — a staged board PLACES tokens that
    // already exist; it must not run the CR 614 count replacements a real
    // creation runs, or an Elspeth, Storm Slayer earlier in the spec doubles
    // this entry and every save → reload round trip doubles it again.
    const ids = new Set(
        createTokenPermanents(
            state,
            spec,
            player.id,
            entry.count ?? 1,
            undefined,
            copyOf ? { placement: true, copyOf } : { placement: true }
        )
    );
    const created = player.battlefield.filter((c) => ids.has(c.id));
    for (let i = 0; i < created.length; i++) {
        const token = created[i];
        token.isTapped = entry.tapped ?? false;
        // CR 302.6 — `createTokenPermanents` marks every fresh token
        // summoning-sick (it just entered). A scenario stages an ALREADY-SET-UP
        // board, so the default flips to "has been here since your last turn"
        // unless the spec explicitly asks for a just-created token.
        token.isSummoningSick = entry.summoningSick ?? false;
        // CR 400.7 (issue #1824) — `createTokenPermanents` also stamps
        // `enteredOnTurn = state.turn`, and that stamp (not `isSummoningSick`)
        // is what `hasControlledSinceTurnStart` reads. Clearing it in lockstep
        // with the flag above keeps the two facts consistent: a token staged
        // as pre-existing must not still read as having entered this turn.
        if (token.isSummoningSick) {
            token.enteredOnTurn = state.turn;
        } else {
            delete token.enteredOnTurn;
        }
        if (entry.damageMarked && entry.damageMarked > 0) {
            token.damageMarked = entry.damageMarked;
        }
        if (entry.attackedLastTurn) token.attackedDuringLastTurn = true;
        // CR 106.4 / 603.3 / 502.1 (issue #3451) — the tap-state trio, applied
        // on the token path for the same reason as the card path below: a
        // Treasure or a mana-producing creature token is a tappable source
        // whose tap can already be committed, and any token can be a Rasputin's
        // "started the turn untapped" subject.
        applyTapState(token, entry);
        // CR 702.33 / 601.2h — a token that was a copy of a kicked permanent
        // spell keeps the spell's cast facts like any permanent; `lowerCard`
        // lowers them on either path.
        applyCastRecord(token, entry);
        const tokenActivations = resolveScenarioActivations(entry.activations);
        if (tokenActivations) token.activationsThisTurn = tokenActivations;
        applyLoyaltyActivations(token, entry);
        // CR 608.2 (issue #3453) — a token can be a trigger source with an
        // escalating per-turn tally of its own (a copy of Scythecat Cub), so
        // the token branch re-keys it exactly as the card branch does.
        seedAbilityResolutions(state, token.id, entry.abilityResolutions);
        // CR 302.6 / 400.7 — a token whose controller changed this turn.
        seedControlChange(state, token.id, entry);
        // CR 400.7d — a token can owe echo or carry an entry's riders too.
        applyCastRoute(token, entry);
        // Issue #12465 — a token keeps its own damage and once-only history.
        applyCardHistoryValues(token, entry);
        // Issue #12466 — and its own zone-change riders.
        applyZoneChangeValues(token, entry);
        // CR 614.12a — a token copy of a naming permanent chose as it
        // entered too.
        applyCardChoiceValues(token, entry, (seat) =>
            seatPlayerId(state, seat, mySeatId)
        );
        // Issue #12471 — and its own designations (a monstrous token copy).
        applyOverlayDesignations(token, entry);
        // An explicit `counters` REPLACES whatever the spec's `entersWith`
        // seeded (the scenario is staging a specific board); no counters in the
        // spec leaves the token's own entry counters in place.
        if (entry.counters) {
            const counters = resolveScenarioBattlefieldCounters(
                entry.counters,
                {
                    isPlaneswalker: isPlaneswalker(token),
                    printedLoyalty: undefined,
                }
            );
            if (counters) token.counters = counters;
        }
    }
    return created;
}

/**
 * Build the scenario board state from a base `GameState` and a
 * `ScenarioSpec`. Mirrors `debugSetupScenario`'s handler body exactly (see
 * `convex/game.ts`) minus the Convex-specific admin gate and persistence —
 * those stay in the mutation, which delegates the state-construction work
 * here.
 */
/** CR 400.2 (issue #3452) — what a `hiddenHand` spec may NOT be loaded into.
 *
 *  A placeholder is safe in a position that is REBUILT TO BE EVALUATED (the
 *  verdict quiz's `buildSetupFreeVerdictState`, `evalPairsOf`, a blade run):
 *  nothing there renders it, and `getLegalActions` already refuses it, so it
 *  contributes its hand slot and nothing else. It is NOT safe in a LIVE game,
 *  and the three surfaces that break each need an identity the card does not
 *  have — inventing one would be the `withoutHiddenIdentities` bug in a new
 *  costume:
 *
 *   - the viewer's own hand card reads its `CardDefinition` at RENDER time
 *     (`useHandCardCommit` → `getDefinition`, which throws on an id the
 *     registry cannot resolve — the crash class issue #2347 fixed for Manual
 *     hands), so `hiddenHand.me` blanks the board on mount;
 *   - CR 514.1's cleanup discard counts the whole hand, so a staged hand over
 *     the maximum owes a discard whose candidate list cannot name the card
 *     that has to go;
 *   - a hand-zone pick or reveal (CR 401.4 — Thoughtseize, Mind Warp,
 *     `reveal-hand`) puts the slot in front of a chooser whose filters read
 *     characteristics a placeholder has none of.
 *
 *  So the two LOADERS that persist a scenario into a real game refuse it,
 *  loudly, rather than seeding a board three surfaces cannot hold. The
 *  surfaces and what closing them would take:
 *  `docs/findings/3452-hidden-hand-live-surfaces.md`. */
export function assertLoadableIntoLiveGame(spec: ScenarioSpec): void {
    // CR 405.1 (issue #3515) — a DECLARED stack used to be refused here
    // alongside the hidden hand (ADR 0127 §8), on the argument that the
    // objects were never announced so nothing stands behind them. What stands
    // behind an announcement is a PAYMENT, a target window and the cast
    // triggers it fired, and every one of those is already SPENT by the time
    // the objects are in flight: a declared stack is the board as it stood
    // after them, not a cast waiting to happen. So playing one forward asks
    // the engine for nothing an ordinary response window does not already
    // hold, and the refusal is gone. What a live game cannot CONTINUE from is
    // a different question, read off the built position rather than the spec
    // by `assertLiveGameCanContinue` below.
    if (!spec.hiddenHand) return;
    const { me = 0, opp = 0 } = spec.hiddenHand;
    if (me <= 0 && opp <= 0) return;
    throw new Error(
        'This scenario seeds cards of unknown identity ("hiddenHand"), which a LIVE game cannot hold: the hand card renders a card definition, the cleanup discard (CR 514.1) counts the slot, and a hand pick or reveal has no characteristics to read. It is loadable by the verdict quiz and by a blade run, which only evaluate the position.'
    );
}

/** CR 117.3 / 508.1 / 103.5 (issue #3515) — what a live game cannot CONTINUE
 *  from, read off the BUILT position rather than off the spec.
 *
 *  `assertLoadableIntoLiveGame` above refuses what a live game cannot HOLD, and
 *  it can answer that from the spec alone (a hand slot has no identity no
 *  matter what board it lands on). Whether the seat holding priority can
 *  actually ACT is a fact about the position the builder produced — the phase,
 *  the priority holder and the combat object together — so it is checked once,
 *  after the build, by the two loaders that persist a scenario into a real
 *  game. An unplayable board is worse than a refused one: the client shows a
 *  position, and every mutation it offers throws.
 *
 *  Both refusals fire ONLY over a non-empty stack — the capability this slice
 *  opened — so nothing that loads today stops loading.
 *
 *  What is deliberately NOT refused is a merely INCOHERENT position the engine
 *  can still play forward, the standing convention for `phase` / `priority` /
 *  `passCount` / `combat`: a stack over a declared combat whose turn-based
 *  action the seat holding the decision can still take is a strange board the
 *  game moves out of, and the refusals below ask exactly that question rather
 *  than the phase's name.
 *
 *  Each one mirrors a gate in `passPriority` (`convex/game.ts`) paired with the
 *  mutation that clears it — and asks `computeExpectedInput`, the engine's own
 *  authority on who is owed a decision (ADR 0047), whether that mutation is
 *  open to anybody. A hand-listed phase would say "no" to a position the engine
 *  plays forward every turn. */
export function assertLiveGameCanContinue(state: GameState): void {
    // CR 103.5 / CR 117.3a — the mulligan procedure is PRE-GAME, and priority is
    // granted within a turn's steps and phases, so the phase grants none at all
    // and `passPriority` refuses it by name. The builder finalizes whatever
    // mulligan the base game was in (`startFirstTurn` leaves `UNTAP`), so this
    // is reachable only by a spec naming the phase back — and then no mulligan
    // mutation is open either, since `state.mulligan` is gone. Checked before
    // the empty-stack return: that board is frozen with or without a stack.
    if (state.phase === "MULLIGAN") {
        throw new Error(
            `This scenario loads the MULLIGAN phase, which a live game cannot play forward: no player receives priority there (CR 117.3a — priority is granted within a turn's steps and phases), and the mulligan itself is already finalized, so neither passing nor mulliganing is open. Name a phase that grants priority (the spec's own vocabulary, SCENARIO_PHASES).`
        );
    }

    if (state.stack.length === 0) return;
    const expected = computeExpectedInput(state);

    // CR 508.1 — attackers are declared as a TURN-BASED ACTION, before any
    // player receives priority in that step. `passPriority` refuses to pass
    // while the declaration is unconfirmed, and `confirmAttackers` takes only
    // the ACTIVE player while they hold priority — so the position is playable
    // exactly when the active player is the one owed the decision. Park priority
    // on the responder, which is the shape every response window has, and
    // neither mutation is open to anybody.
    if (
        state.phase === "DECLARE_ATTACKERS" &&
        state.combat &&
        !state.combat.confirmed &&
        !(
            expected?.kind === "priority" &&
            expected.playerId === state.activePlayerId
        )
    ) {
        throw new Error(
            `This scenario puts ${state.stack.length} object(s) on the stack at DECLARE_ATTACKERS with the attack declaration unconfirmed and priority away from the active player, which a live game cannot play forward: passing is refused until the declaration is confirmed (CR 508.1), and only the active player holding priority may confirm it. Declare \`combat.confirmed: true\`, give the active player priority, or move the stack outside the declaration.`
        );
    }

    // CR 509.1 — the mirror on the other side of combat, and the case a
    // phase-name rule gets wrong: `passPriority` refuses to pass while blocks
    // are unconfirmed, and `confirmBlockers` needs `expectedInput` to BE the
    // blocker declaration — which `computeExpectedInput` only reports while the
    // combat has attackers (a declared combat with none falls through to
    // priority). So an attacker-less unconfirmed combat at this step closes both
    // mutations at once, and the vs-AI driver's `enumerateMoves` offers a `pass`
    // the server then rejects.
    if (
        state.phase === "DECLARE_BLOCKERS" &&
        state.combat &&
        !state.combat.blockersConfirmed &&
        expected?.kind !== "blockers"
    ) {
        throw new Error(
            `This scenario puts ${state.stack.length} object(s) on the stack at DECLARE_BLOCKERS with the block declaration unconfirmed and nobody owed it, which a live game cannot play forward: passing is refused until blocks are confirmed (CR 509.1), and the declarer may only confirm while the declaration is the expected input — which it is not when the combat has no attackers. Declare attackers with the combat, set \`combat.blockersConfirmed: true\`, or move the stack outside the declaration.`
        );
    }

    // The two DAMAGE steps need nothing here: their `passPriority` gate reads
    // `combat.damageConfirmed === false`, a field no scenario can write (the
    // spec's `combat` carries `confirmed` and `blockersConfirmed` only, and
    // `seedDeclaredCombat` leaves the rest undefined), and `confirmDamage` gates
    // with `anyPlayer` (CR 510.1c — the assigner is not always the priority
    // holder), so it stays open to every assigner whoever holds priority.
}

export function buildStateFromScenario(
    baseState: GameState,
    spec: ScenarioSpec,
    // issue #3786 — which live seat renders as the spec's `"me"`. Defaults to
    // `players[0]`, the standing convention every caller before this issue
    // relied on (the blade builder's own orientation already puts the seat
    // under test there, and the vitest suite's synthetic states are built
    // with "me" first) — so only a caller with a REASON to reorder, the
    // DB-backed Debug loader (`debugSetupScenario`, `convex/game.ts`) whose
    // live `players[]` order a prior Blade load may have rewritten, passes
    // one explicitly.
    mySeatId: string = baseState.players[0].id
): GameState {
    const state = structuredClone(baseState);
    // If the game is still in the pre-game mulligan phase (CR 103.5),
    // confirm the mulligan for both players so the scenario takes over a
    // clean turn-1 state. The scenario's own `phase` override (later below)
    // wins if specified. The opening-hand window (CR 103.6) is skipped with
    // it: the scenario replaces every hand and battlefield below.
    if (state.mulligan) {
        startFirstTurn(state);
    }

    const p1 = state.players.find((p) => p.id === mySeatId);
    const p2 = state.players.find((p) => p.id !== mySeatId);
    if (!p1 || !p2) {
        throw new Error(
            `buildStateFromScenario: mySeatId "${mySeatId}" matches neither player.`
        );
    }

    // Clear battlefields, hands, graveyards, exile, and any companion slot
    // the underlying deck's sideboard auto-declared at game init (CR
    // 702.139c, ADR 0064) — a scenario is a deterministic full board
    // reset, so a stale companion from whatever deck started this game
    // must not leak through. `spec.companion` (below) re-declares one
    // explicitly when the scenario wants to exercise it.
    p1.battlefield = [];
    p2.battlefield = [];
    p1.hand = [];
    p2.hand = [];
    p1.graveyard = [];
    p2.graveyard = [];
    p1.exile = [];
    p2.exile = [];
    p1.companion = undefined;
    p2.companion = undefined;
    // CR 400.11a — and the sideboard holder, for the same reason;
    // `spec.outsideGame` (below) re-seeds it.
    delete p1.outsideGame;
    delete p2.outsideGame;
    // CR 121.1 / 400.7 (issue #3240) — the PER-TURN player tallies go with the
    // zones, for the same reason: a scenario PLACES a position, it does not
    // replay the turn that reached it, so nothing has been drawn and nothing
    // has left a graveyard "this turn" on a freshly-built board.
    //
    // This is not hygiene, it is correctness of the artefact. The opening hand
    // is dealt through `drawCard` (`gre/setup.ts`) and `startFirstTurn` walks
    // to UPKEEP via `advancePhase`, never `advanceTurn` — so without this clear
    // every scenario arrives on turn 1 carrying SEVEN drawn cards, and the
    // first "if you've drawn more than one card this turn" trigger (Proft's
    // Eidetic Memory) fires for 7 on a board where the player has drawn
    // nothing. `markLastDrawn` below re-seeds the draw tally deliberately when
    // the spec asks for it, so the two stay consistent.
    p1.drawnThisTurn = undefined;
    p2.drawnThisTurn = undefined;
    p1.leftGraveyardThisTurn = undefined;
    p2.leftGraveyardThisTurn = undefined;
    p1.cardsPutIntoGraveyardThisTurn = undefined;
    p2.cardsPutIntoGraveyardThisTurn = undefined;
    p1.cardsDiscardedThisTurn = undefined;
    p2.cardsDiscardedThisTurn = undefined;
    p1.nontokenCreaturesToGraveyardThisTurn = undefined;
    p2.nontokenCreaturesToGraveyardThisTurn = undefined;
    p1.creaturesDiedUnderControlThisTurn = undefined;
    p2.creaturesDiedUnderControlThisTurn = undefined;
    p1.creaturesExiledUnderControlThisTurn = undefined;
    p2.creaturesExiledUnderControlThisTurn = undefined;
    p1.sacrificedThisTurn = undefined;
    p2.sacrificedThisTurn = undefined;
    // Issue #12463 — the rest of the per-seat turn-history ledgers, cleared
    // for the same reason and re-seeded from `spec.turnHistory` below. The
    // per-type and per-colour cast records are NOT cleared here: they split
    // the `spellsCastThisTurn` total, which an omitted field leaves unchanged
    // (issue #3449), so they go with that total where it is seeded.
    p1.equipActivationsThisTurn = undefined;
    p2.equipActivationsThisTurn = undefined;
    p1.spellsWarpedThisTurn = undefined;
    p2.spellsWarpedThisTurn = undefined;
    p1.manaSpentOnSpellsThisTurn = undefined;
    p2.manaSpentOnSpellsThisTurn = undefined;
    // CR 704.5b — the empty-library draw flag, the same "since the last SBA
    // check" window: re-seeded from `spec.turnHistory`, never inherited.
    p1.hasDrawnFromEmpty = undefined;
    p2.hasDrawnFromEmpty = undefined;
    // Issue #12471 — the until-end-of-turn player keywords, the same turn
    // window: re-seeded from `spec.turnHistory`, never inherited.
    p1.keywordsUntilEndOfTurn = undefined;
    p2.keywordsUntilEndOfTurn = undefined;
    // CR 113.1b — the player-granted abilities: re-seeded from
    // `spec.grantedAbilities`, never inherited.
    p1.grantedAbilities = undefined;
    p2.grantedAbilities = undefined;
    // CR 114.4 / 726.1 / 702.131c — the emblems and the player designations
    // last the rest of the game, so the LIVE game `debugSetupScenario` rebuilds
    // onto would hand them to a board that never earned them: re-seeded from
    // `spec.emblems`, `spec.monarch*` and `spec.cityBlessing`, never
    // inherited. The crowning card's print pin goes with the crown it themes.
    state.emblems = undefined;
    state.nextEmblemSeq = undefined;
    state.monarchId = undefined;
    state.monarchSourceCardId = undefined;
    state.monarchCrownings = undefined;
    state.monarchReturnWatch = undefined;
    state.cityBlessingIds = undefined;
    // CR 732.1 — likewise the game's own day/night designation (`spec.dayNight`).
    state.dayNight = undefined;
    state.previousTurnActiveSpells = undefined;
    // CR 601.3 / 602.5 / 611.2a / 402.2 — the player restrictions a resolved
    // effect left behind are re-seeded from the spec below
    // (`seedPlayerRestrictions`), never inherited from the loaded game. The
    // Worms of the Earth lock cache is re-derived from the finished board
    // (`refreshLandPlayLock` below), which drops an inherited flag too.
    clearPlayerRestrictions(state, p1, p2);
    clearCastPermissions(state);
    // CR 305.2 (issue #3446) — the land drop is a per-turn tally of the same
    // family, and it is cleared here for the same reason: a scenario places a
    // position rather than replaying the turn that reached it, so the board a
    // spec describes must not inherit the LOADED game's spent drop. `spec.
    // landsPlayed` below re-seeds it deliberately, which is what lets a
    // post-land-drop main-phase decision be captured at all.
    p1.landsPlayedThisTurn = undefined;
    p2.landsPlayedThisTurn = undefined;
    // CR 305.2 / 305.1 / 514.2 — the GAME-level land-play grants and locks a
    // resolved effect left for the rest of the turn (Explore, Turf Wound) go
    // with the drop tally: `debugSetupScenario` rebuilds onto the LIVE game,
    // so without this clear a position the spec describes as an ordinary
    // one-drop turn would inherit that game's extra drop. Re-seeded below
    // from `spec.extraLandDropsThisTurn` / `spec.cannotPlayLandsThisTurn`.
    state.extraLandDropsThisTurn = undefined;
    state.cannotPlayLandsThisTurn = undefined;
    // CR 106.4 (issue #3460) — floating mana joins the per-turn family above,
    // and it is the member with the shortest life of all: "each player's mana
    // pool empties at the end of each step and phase". A scenario places a
    // position, so the pool it describes is the one `spec.manaPool` /
    // `spec.restrictedMana` name below and nothing else — without this clear
    // `debugSetupScenario`, which rebuilds onto the LIVE game, hands the
    // rebuilt board whatever that game happened to be holding, and a captured
    // position with an empty pool could not be placed at all.
    p1.manaPool = {};
    p2.manaPool = {};
    p1.restrictedMana = undefined;
    p2.restrictedMana = undefined;
    // CR 120.3a / 119.3 / 700.4 / 508.1a / 608.2 (issue #3453) — the GAME-level
    // per-turn ledgers go with the per-player ones, for exactly the reason
    // above and one more: `debugSetupScenario` rebuilds onto the LIVE game, so
    // without this clear a position captured before any creature died loads
    // into a game where three did, and Scavenging Ghoul's "if a creature died
    // this turn" fires on a board the spec says is quiet. Each is re-seeded
    // deliberately below from its own spec field, so a CAPTURED position
    // round-trips and a hand-written one places what it names.
    state.deathsThisTurn = undefined;
    state.permanentsToGraveyardThisTurn = undefined;
    state.creatureAttackedThisTurn = undefined;
    state.damageDealtToPlayerThisTurn = undefined;
    state.artifactDamageToPlayerThisTurn = undefined;
    state.lifeGainedThisTurn = undefined;
    // Its life-loss twin (issue #3237), re-seeded from `spec.turnHistory`.
    state.lifeLostThisTurn = undefined;
    // CR 702.179d — the speed trigger's once-each-turn stamp, re-seeded from
    // `spec.turnHistory`: one inherited from the loaded game and equal to the
    // rebuilt turn number would switch the trigger off.
    state.speedTriggeredOnTurn = undefined;
    // CR 601.2i — the last spell's colours, re-seeded from `spec.turnHistory`.
    state.lastSpellCastThisTurn = undefined;
    // CR 302.6 / 400.7 — the control-change break ledger names instance ids,
    // and the placement loop below reassigns every one: re-seeded per card
    // from `ScenarioCard.controlChangedThisTurn` as each is placed.
    state.controlChangedThisTurn = undefined;
    state.abilityResolutionCounts = undefined;
    // The end-of-game record describes the game that reached a position, which
    // a scenario does not replay (`gre/gameRecord.ts`): the counts start from
    // nothing, and the life series is re-begun below only on a turn-1 board.
    state.lifeSeries = undefined;
    p1.gameCounts = undefined;
    p2.gameCounts = undefined;
    // NOT exhaustive, and deliberately so: the cast tallies issue #3449
    // widened (`state.spellsCastThisTurn`, the two per-seat pairs) are NOT
    // cleared here, because that issue chose "absent means unchanged" for them
    // and pinned the choice in a test. Each widening under PRD #3397 clears
    // its own fields; the leak that convention leaves for a HAND-WRITTEN spec
    // is recorded in
    // `docs/findings/3446-scenario-builder-per-turn-clear-is-a-denylist.md`,
    // not silently fixed here.
    // CR 608.2h / 111.12 (ADR 0086) — the departure ledger of last-known
    // COPIABLE values is keyed by the instance id a permanent had on the
    // battlefield, and the placement loop below reassigns every id. A carried
    // entry therefore names an object that no longer exists on the rebuilt
    // board: dead weight at best, and a stale answer to `createTokenCopyOf`'s
    // fallback at worst. The rebuilt board has no departures, so the correct
    // value is empty and the engine re-stamps it at the next one
    // (`removePermanentTo`) — which is why `specFromState` allowlists this key
    // as rebuild bookkeeping rather than lowering it.
    state.lastKnownCopiable = undefined;
    // CR 514.3a (issue #2472) — the "this turn's cleanup bookkeeping has run"
    // marker is compared against `state.turn`, so a marker inherited from the
    // loaded game and equal to the rebuilt turn number would suppress this
    // turn's once-per-turn cleanup steps (the `skip` countdown and the
    // `attackedDuringLastTurn` roll-forward). A scenario places a position
    // BEFORE its cleanup, never inside one, so the rebuilt turn's bookkeeping
    // has by construction not run: cleared here, re-stamped by
    // `finalizeCleanup` when the turn actually ends.
    state.cleanupBookkeepingTurn = undefined;
    // CR 601.3b — the cast-timing flash grants ("until your next turn") are
    // re-seeded from `spec.castTimingFlashGrants` below; a grant inherited
    // from the loaded game would make a sorcery castable at instant speed on a
    // board whose spec names no grant.
    state.castTimingFlashGrants = undefined;
    // CR 610.3 (issue #12466) — the exile-and-return records are re-seeded
    // from `spec.exileHeld` once the board is placed; one inherited from the
    // loaded game would arm a return trigger on a source the spec never
    // linked to anything.
    state.exileHeld = undefined;
    // CR 603.7a (issue #12470) — the delayed triggers and turn-scoped trigger
    // state are re-seeded from the spec once the board is placed; one
    // inherited from the loaded game would fire on a board the spec never
    // scheduled it on.
    state.delayedTriggers = undefined;
    state.turnScopedTriggerGrants = undefined;
    state.damageTriggeredLifegain = undefined;
    // CR 615 / 614 (issue #12476) — the standing shields name instance ids
    // the placement reassigns, and one inherited from the loaded game would
    // prevent damage on a board the spec never shielded: re-seeded from
    // `spec.damageShields` once the board is placed.
    for (let i = 0; i < DAMAGE_SHIELD_KEYS.length; i++) {
        state[DAMAGE_SHIELD_KEYS[i]] = undefined;
    }

    // CR 508.1c (issue #3450) — Arboria's turn history joins the per-turn
    // family above, and the frozen LAST-turn flag with it: a scenario places
    // a position rather than replaying the two turns that reached it, so the
    // board a spec describes must not inherit the loaded game's history.
    // `spec.qualifyingActionThisTurn` / `…LastTurn` below re-seed them
    // deliberately, which is what lets an Arboria position be captured at all
    // — without the clear, "no qualifying action last turn" (the state that
    // FORBIDS attacking that player) is the one value a spec could not place.
    p1.qualifyingActionThisTurn = undefined;
    p2.qualifyingActionThisTurn = undefined;
    p1.qualifyingActionLastTurn = undefined;
    p2.qualifyingActionLastTurn = undefined;
    // Revolt, an ability word (CR 207.2c) — same family, same reason: it is
    // set by any permanent leaving the battlefield this turn and reset by
    // `advanceTurn`, so a rebuilt position inheriting it would hand Fatal Push
    // a fourth mana value of reach the captured board never gave it.
    p1.permanentYouControlledLeftThisTurn = undefined;
    p2.permanentYouControlledLeftThisTurn = undefined;

    // CR 104 (issue #3314) — a scenario starts a LIVE position, so the
    // game-over flag goes with the zones above. `debugSetupScenario` persists
    // exactly what comes back from here, and `assertGameNotOver`
    // (`convex/gre/activation.ts`) rejects every mutation while the flag
    // stands: a
    // scenario loaded into a finished game would otherwise place the board the
    // spec names on top of a dead game — the panel shows a normal board and a
    // normal phase banner, and the first click dies with "Game is over".
    //
    // A solo game reaches that state on its own the moment both libraries run
    // out (CR 104.3c), which is exactly the position a scenario is loaded to
    // rescue. `libraryCount` fixes the CAUSE of that draw but cannot revive the
    // game, because the flag survives the rebuild — the two are independent,
    // and only this line makes the reset total.
    //
    // The inverse `specFromState` reports `gameOver` as DROPPED rather than
    // lowering it into the spec; clearing it here is what makes that note true
    // in both directions — a finished game is neither captured nor carried.
    state.gameOver = undefined;

    // Helper to create an instance from a card name
    function makeInstance(
        cardName: string,
        controllerId: string,
        zone: "hand" | "battlefield" | "library" | "graveyard" | "exile",
        opts?: { tapped?: boolean }
    ) {
        const { def, backFaceUp } = placedCard(cardName, zone);
        const instance = {
            id: allocInstanceId(state),
            card: { id: def.id },
            types: def.types,
            subtypes: def.subtypes ?? [],
            power: def.power,
            toughness: def.toughness,
            staticAbilities: def.staticAbilities ?? [],
            controllerId,
            ownerId: controllerId,
            zone,
            isTapped: opts?.tapped ?? false,
            isSummoningSick: false,
        };
        // CR 712.6e (issue #4767) — back face up through the live land play's
        // OWN stamp, so the placed permanent carries the same presented id
        // and `transformed` / `transformedFrom` bookkeeping the engine reads
        // on departure (CR 712.6a). Stamped before the push, as that
        // function requires.
        if (backFaceUp) {
            stampModalBackFace(state, instance as CardInstanceState);
        }
        return instance;
    }

    // Base lands seeded by `landCount`/`libraryCount` match the COLORS of
    // the cards placed in the scenario (CR 202.2): a mono-red board seeds
    // Mountains, a UW board alternates Islands and Plains — so the placed
    // cards are actually castable. A colourless/empty board falls back to
    // Plains (the historical behaviour).
    const colorsPresent = new Set<Color>();
    const entryList = spec.cards;
    for (let j = 0; j < entryList.length; j++) {
        const entry = entryList[j];
        if (entry.token) {
            // A token has no printed mana cost; its colors are declared on the
            // spec (CR 110.5). An unknown token key contributes nothing — the
            // placement loop below is what surfaces the error.
            const cList = findTokenSpec(entry.name)?.colors ?? [];
            for (let k = 0; k < cList.length; k++) {
                const c = cList[k];
                colorsPresent.add(c);
            }
            continue;
        }
        // The card as PLACED in its zone (CR 712.6a): a back-face name in hand
        // seeds lands for the front face that is actually there to cast.
        const { def: placed, backFaceUp } = placedCard(
            entry.name,
            entry.zone ?? "battlefield"
        );
        const def = backFaceUp ? getCardByName(entry.name) : placed;
        // The lands that CAST it: its cost's colours, which CR 702.114a devoid
        // leaves standing even though the card itself is colourless.
        const cList2 = getColorsFromCost(def.manaCost);
        for (let k = 0; k < cList2.length; k++) {
            const c = cList2[k];
            colorsPresent.add(c);
        }
    }
    const basicLandCycle = basicLandsForColors(colorsPresent);
    const basicLandAt = (i: number) =>
        basicLandCycle[i % basicLandCycle.length];

    // Fill libraries with filler basics if requested — BEFORE the placement
    // loop, so a scenario can do both. This used to run AFTER placement and
    // reset `player.library` outright, which silently DELETED every card the
    // spec had placed in the library zone (the Debug panel's save form offers
    // both fields, so the combination is the common case, not an exotic one).
    // Seeding first makes `libraryCount` mean "this many filler basics", and
    // an entry's `position` then indexes into the already-filled pile.
    if (spec.libraryCount !== undefined) {
        p1.library = [];
        p2.library = [];
        for (let i = 0; i < spec.libraryCount; i++) {
            const name = basicLandAt(i);
            p1.library.push(makeInstance(name, p1.id, "library"));
            p2.library.push(makeInstance(name, p2.id, "library"));
        }
    }
    // CR 701.23a — a seat whose library is exactly its named entries: the
    // library a lowered whole-library search looks at, so no filler basic and
    // no base-deck card may sit in it beside them. Cleared here, after the
    // filler seeding and before the placement loop appends the entries.
    if (spec.namedLibrary?.me) p1.library = [];
    if (spec.namedLibrary?.opp) p2.library = [];

    // CR 400.2 (issue #3452, PRD #3397) — cards a seat HOLDS whose identity is
    // unknown. The hand is a hidden zone, so a position captured from one
    // seat's view (`lowerDecision`) counts the other's hand and cannot name
    // it; seeding the count back is what keeps the rebuilt hand the SIZE it
    // was in play, which the evaluation's `hand` term reads.
    //
    // These are NOT `libraryCount`'s filler basics. A basic is castable and
    // carries its own `cardValue`, so it would substitute a plausible number
    // for the captured one; an opaque placeholder resolves to no
    // `CardDefinition` (`getLegalActions` returns nothing for one — `rules.ts`
    // checks the sentinel id explicitly), so it can never be cast or targeted,
    // and it values exactly as the position being lowered valued it.
    //
    // What it is NOT safe for is a live game — see
    // `assertLoadableIntoLiveGame` above for the three surfaces and the
    // refusal.
    //
    // BEFORE the placement loop, the `libraryCount` ordering: seeding after it
    // would push a placeholder to the END of "me"'s hand, which is where
    // `markLastDrawn` (CR 121.1) looks. (Unlike `libraryCount`'s own
    // historical bug this loop only pushes, so it could never DELETE what the
    // spec placed by name.) So a seat may hold both named and hidden cards,
    // and the named ones are the later entries.
    if (spec.hiddenHand) {
        seedHiddenHand(p1, spec.hiddenHand.me);
        seedHiddenHand(p2, spec.hiddenHand.opp);
    }

    function seedHiddenHand(player: PlayerState, count: number | undefined) {
        for (let i = 0; i < (count ?? 0); i++) {
            player.hand.push({
                id: allocInstanceId(state),
                card: { id: PLACEHOLDER_CARD_ID },
                types: [],
                subtypes: [],
                staticAbilities: [],
                controllerId: player.id,
                ownerId: player.id,
                zone: "hand",
                isTapped: false,
            });
        }
    }

    // Auras/Equipment whose `attachedTo` host must be resolved by name once
    // every card has been placed (the host may appear later in `spec.cards`).
    const pendingAttach: {
        aura: CardInstanceState;
        hostName: string;
        ownerId: string;
    }[] = [];
    // CR 708.6 — every face-down permanent placed under a spec `handle`, for
    // `attachedTo` and the combat lists to bind before any name lookup.
    const handles = new Map<string, CardInstanceState>();

    // CR 208.2 / 611.1 / 613.7 (issue #3459) — battlefield permanents the spec
    // says are ANIMATED, queued here and executed AFTER the static-effect pass
    // below rather than at placement. Two reasons, both about order: the
    // animation's CR 613.7 timestamp must be minted over a board whose source
    // stamps already exist (a re-minted animation that landed before them would
    // order under every aura on the board, which is no more faithful than
    // ordering above them and is harder to explain), and the primitive re-syncs
    // layers 2-5 and 6 on every call, which is wasted work per placement.
    const pendingAnimations: {
        card: CardInstanceState;
        spec: AnimateSpec;
    }[] = [];

    // A scenario PLACES a board, it never plays one out: token creation emits
    // a `TOKENS_CREATED` event (CR 111, issue #1345) that a "whenever you
    // create one or more tokens" trigger would pick up on a freshly-loaded
    // board — and, since issue #2300, a per-token `PERMANENT_ENTERED`
    // (CR 603.6a) that every ETB trigger in the catalogue would pick up too.
    // Snapshot the queue and restore it after placement, which discards BOTH:
    // `emitPermanentEntered` appends by REBINDING `state.pendingEvents` to a
    // fresh array rather than mutating the one captured here, so restoring the
    // captured reference genuinely drops every event placement queued. Nothing
    // drains the queue in between (no `processPendingActionTriggers` call on
    // this path), so no trigger can reach the stack before the restore.
    // Non-token placement below is a raw `battlefield.push` that emits nothing,
    // so the span only ever has token entries to swallow.
    const basePendingEvents = state.pendingEvents;
    /** The turn the spec stages, for the exile knobs that count from it: the
     *  base state still holds its own turn while the cards are placed. */
    const stagedTurn = spec.turn ?? state.turn;
    /** CR 723.3a — the permanents whose entry says whether they are prepared,
     *  staged with the rest once every id is final. */
    const declaredPrepared = new Map<string, boolean>();
    /** Issue #12465 — placed cards whose history names other objects. */
    const pendingHistoryRefs: PendingHistoryRefs[] = [];
    /** Issue #12466 — placed cards whose exile link names their source. */
    const pendingZoneChangeRefs: PendingZoneChangeRef[] = [];
    /** CR 608.2h — placed cards whose captured rows name players or
     *  objects. */
    const pendingCapturedBindings: PendingCapturedBindings[] = [];
    /** Issues #12471, #12715 — placed permanents whose overlays carry a ledger. */
    const pendingOverlayLedgers: PendingOverlayLedgers[] = [];
    // Issue #12835 — the overlays naming another object, resolved once the
    // whole board is placed (`seedOverlayRefs`).
    const pendingOverlayRefs: PendingOverlayLedgers[] = [];
    // CR 508.1 / 509.1 — the rules about attacking and blocking left on a
    // permanent, for the same reason (`seedCardCombatRules`).
    const pendingCombatRules: PendingCombatRules[] = [];
    // CR 502.3 / 611.2b — the untap restrictions left on a permanent, for the
    // same reason (`seedCardTurnStructure`).
    const pendingTurnStructure: PendingTurnStructure[] = [];
    // The mana a battery noted, for the same reason
    // (`seedNotedMana`).
    const pendingNotedMana: PendingNotedMana[] = [];
    // CR 613.7 — the timestamp ranks each placed card's entry carries.
    const placedTimestamps = new Map<string, ScenarioCardTimestamps>();

    // Place requested cards
    const entryList2 = spec.cards;
    for (let j = 0; j < entryList2.length; j++) {
        const entry = entryList2[j];
        const player = entry.owner === "me" ? p1 : p2;
        const zone = entry.zone ?? "battlefield";
        const count = entry.count ?? 1;
        if (entry.handle !== undefined) {
            assertHandleEntry(entry, zone, count, handles);
        }
        // CR 111 / 707.2 — a TOKEN entry names a shape in the token catalogue,
        // not a card in the registry, and is created through the engine's own
        // token primitive (which synthesizes + registers its CardDefinition,
        // resolves art and applies `entersWith` counters).
        if (entry.token) {
            const tokenList = placeScenarioTokens(
                state,
                entry,
                player,
                mySeatId
            );
            for (let k = 0; k < tokenList.length; k++) {
                const token = tokenList[k];
                if (entry.prepared !== undefined) {
                    declaredPrepared.set(token.id, entry.prepared);
                }
                if (entry.timestamps) {
                    placedTimestamps.set(token.id, entry.timestamps);
                }
                if (entry.history) {
                    pendingHistoryRefs.push({
                        card: token,
                        history: entry.history,
                    });
                }
                if (entry.zoneChange) {
                    pendingZoneChangeRefs.push({
                        card: token,
                        zoneChange: entry.zoneChange,
                    });
                }
                if (entry.cardChoices?.capturedBindings) {
                    pendingCapturedBindings.push({
                        card: token,
                        bindings: entry.cardChoices.capturedBindings,
                    });
                }
                if (carriesOverlayLedger(entry.overlays)) {
                    pendingOverlayLedgers.push({
                        card: token,
                        overlays: entry.overlays,
                    });
                }
                if (carriesOverlayRefs(entry.overlays)) {
                    pendingOverlayRefs.push({
                        card: token,
                        overlays: entry.overlays,
                    });
                }
                if (entry.combatRules) {
                    pendingCombatRules.push({
                        card: token,
                        rules: entry.combatRules,
                    });
                }
                if (entry.turnStructure) {
                    pendingTurnStructure.push({
                        card: token,
                        rules: entry.turnStructure,
                    });
                }
                if (entry.notedMana) {
                    pendingNotedMana.push({
                        card: token,
                        noted: entry.notedMana,
                    });
                }
                if (entry.attachedTo) {
                    pendingAttach.push({
                        aura: token,
                        hostName: entry.attachedTo,
                        ownerId: player.id,
                    });
                }
                // CR 208.2 / 611.1 (issue #3459) — a token is as animatable as
                // a card (a Vehicle token that has been crewed this turn is one
                // animation away from a creature), and the token path never
                // reaches the card branch below.
                if (entry.animated) {
                    pendingAnimations.push({
                        card: token,
                        spec: entry.animated,
                    });
                }
            }
            continue;
        }
        for (let i = 0; i < count; i++) {
            const instance = makeInstance(entry.name, player.id, zone, {
                tapped: entry.tapped,
            });
            // CR 602.5 (issue #3448) — applied BEFORE the zone dispatch on
            // purpose: the tally is not battlefield-only. The engine preserves
            // it on a card that LEAVES the battlefield and clears it on the way
            // back in (`resetBattlefieldTransientState`, CR 400.7 — what
            // re-enters is a new object), so a graveyard / exile entry can
            // carry one and lowering it must be lossless in every zone.
            const activations = resolveScenarioActivations(entry.activations);
            if (activations) {
                (instance as CardInstanceState).activationsThisTurn =
                    activations;
            }
            // CR 606.3 — the per-permanent loyalty tally, in every zone for
            // the same reason as `activations`: lowering writes it wherever
            // the live card carries one.
            applyLoyaltyActivations(instance as CardInstanceState, entry);
            // CR 608.2 / 514.2 (issue #3453) — before the zone dispatch too,
            // and for a sharper reason than `activations` above: the tally
            // belongs to the ability's SOURCE, and a trigger whose source has
            // since died is exactly the shape that needs it (the source sits
            // in a graveyard while its tally still gates the next resolution
            // this turn).
            seedAbilityResolutions(
                state,
                instance.id,
                entry.abilityResolutions
            );
            applyDepartureRecord(instance as CardInstanceState, entry);
            // CR 302.6 / 400.7 — the control-change ledger, re-keyed onto
            // the rebuilt id in whatever zone `lowerCard` found it.
            seedControlChange(state, instance.id, entry);
            // CR 400.7d / 107.3m — how the card was cast and what its entry
            // still owes, in whatever zone `lowerCard` found them.
            applyCastRoute(instance as CardInstanceState, entry);
            // Issue #12465 — its history's values now, its references once
            // the whole board is placed.
            applyCardHistoryValues(instance as CardInstanceState, entry);
            if (entry.timestamps) {
                placedTimestamps.set(instance.id, entry.timestamps);
            }
            if (entry.history) {
                pendingHistoryRefs.push({
                    card: instance as CardInstanceState,
                    history: entry.history,
                });
            }
            // Issue #12466 — its zone-change riders now, its exile link once
            // the whole board is placed.
            applyZoneChangeValues(instance as CardInstanceState, entry);
            if (entry.zoneChange) {
                pendingZoneChangeRefs.push({
                    card: instance as CardInstanceState,
                    zoneChange: entry.zoneChange,
                });
            }
            // CR 614.12a / 608.2h — the choices kept on it now, its captured
            // rows once the whole board is placed.
            applyCardChoiceValues(
                instance as CardInstanceState,
                entry,
                (seat) => seatPlayerId(state, seat, mySeatId)
            );
            if (entry.cardChoices?.capturedBindings) {
                pendingCapturedBindings.push({
                    card: instance as CardInstanceState,
                    bindings: entry.cardChoices.capturedBindings,
                });
            }
            // Issue #12471 — the overlays a resolved effect left on a
            // permanent, which all end as it leaves (CR 400.7): its
            // designations now, its added subtypes once the board's own
            // sources are stamped.
            if (zone === "battlefield") {
                applyOverlayDesignations(instance as CardInstanceState, entry);
                if (carriesOverlayLedger(entry.overlays)) {
                    pendingOverlayLedgers.push({
                        card: instance as CardInstanceState,
                        overlays: entry.overlays,
                    });
                }
                if (carriesOverlayRefs(entry.overlays)) {
                    pendingOverlayRefs.push({
                        card: instance as CardInstanceState,
                        overlays: entry.overlays,
                    });
                }
                if (entry.combatRules) {
                    pendingCombatRules.push({
                        card: instance as CardInstanceState,
                        rules: entry.combatRules,
                    });
                }
                if (entry.turnStructure) {
                    pendingTurnStructure.push({
                        card: instance as CardInstanceState,
                        rules: entry.turnStructure,
                    });
                }
                if (entry.notedMana) {
                    pendingNotedMana.push({
                        card: instance as CardInstanceState,
                        noted: entry.notedMana,
                    });
                }
            }
            if (zone === "hand") {
                player.hand.push(instance);
            } else if (zone === "library") {
                // Appended to the BOTTOM of the existing library by default
                // (library index 0 = top, where `drawCard` reads), or spliced
                // at an explicit `position` (1 = top, -1 = bottom; negatives
                // count from the bottom) so a mill/tutor/fetch can find a
                // known target at a known depth. The pile it indexes into was
                // settled ABOVE this loop: `libraryCount`'s filler basics
                // when set, else whatever library the base state holds (a
                // fresh deal's deck after the opening hand, a live game's
                // current library) — never cleared, so with
                // `libraryCount` unset the placed card mixes into that deck.
                const lib = player.library;
                if (entry.position !== undefined) {
                    const p = entry.position;
                    const idx =
                        p >= 0
                            ? Math.min(Math.max(p - 1, 0), lib.length)
                            : Math.max(lib.length + p + 1, 0);
                    lib.splice(idx, 0, instance as CardInstanceState);
                } else {
                    lib.push(instance as CardInstanceState);
                }
            } else if (zone === "graveyard") {
                player.graveyard.push(instance);
            } else if (zone === "exile") {
                player.exile.push(instance as CardInstanceState);
                // ADR 0026 slice 6 — face-down exile (impulse-draw): stamp
                // the card known to its controller only via the primitive
                // (reuses knownTo; opponents see a face-down card).
                if (entry.faceDownExile) {
                    // The spec knob is literally named `faceDownExile`, so it
                    // stages the CR 406.3 shape rather than the impulse idiom
                    // that shares the primitive (issue #2904) — a scenario
                    // asking for a face-down exile wants to SEE one.
                    exileFaceDownCard(
                        player,
                        instance.id,
                        "exile",
                        player.id,
                        "face-down-exile"
                    );
                }
                // #946 (CR 601.3 / 305.1-analog / 608.2g) — grant "me" a
                // this-turn play-from-exile permission so a Play (land) /
                // Cast (spell) affordance appears; the current turn stamps
                // the expiry so it lapses at cleanup. CR 305.9 (issue
                // #1689) — a cast permission alone does NOT authorize playing
                // a land (a land is never cast), so this stamps
                // `castableFromExileIncludesLand`
                // ONLY when the scenario explicitly asks for the LAND-
                // INCLUSIVE grant shape (Headliner Scarlett / Expressive
                // Iteration). Defaulting to cast-only (omitted) mirrors the
                // real-card default (`grantCastFromExile`'s `includesLand`
                // opts default false, Ice Cauldron / Robber of the Rich /
                // Ragavan) — and lets the Debug panel stage BOTH shapes,
                // including the cast-only-land dead-affordance case this
                // issue is about.
                if (entry.castableFromExile) {
                    const exiled = instance as CardInstanceState;
                    exiled.castableFromExileBy = player.id;
                    exiled.castableFromExileUntilTurn = stagedTurn;
                    if (entry.castableFromExileIncludesLand) {
                        exiled.castableFromExileIncludesLand = true;
                    }
                }
                // CR 716.3d — an Adventured Card: the state an Adventure's
                // resolution writes (`finalizeSpellResolution`). "For as long
                // as that card remains exiled" is open-ended, so no
                // `castableFromExileUntilTurn`; "it can't be cast as an
                // Adventure this way" is the flag riding that grant.
                if (entry.adventured) {
                    const exiled = instance as CardInstanceState;
                    exiled.castableFromExileBy = player.id;
                    delete exiled.castableFromExileUntilTurn;
                    // Never written by an Adventure's grant: `adventured`
                    // wins over a `castableFromExile` set beside it.
                    delete exiled.castableFromExileIncludesLand;
                    exiled.castFromExileNotAsAdventure = true;
                }
                // CR 702.170c/d — plotted on an earlier turn: "any turn after
                // the turn in which it became plotted" has arrived.
                if (entry.plotted) {
                    (instance as CardInstanceState).plottedOnTurn =
                        stagedTurn - 1;
                }
                // CR 702.185a — warped out on an earlier turn: "after the
                // current turn has ended" has arrived.
                if (entry.warpExiled) {
                    (instance as CardInstanceState).warpExiledOnTurn =
                        stagedTurn - 1;
                }
                // CR 702.88a / 702.35a (issue #9875) — exiled by its own
                // Rebound / Madness ability, the reflexive cast-trigger still
                // owed: the flag that trigger's resolution re-checks.
                if (entry.reboundExiled) {
                    (instance as CardInstanceState).reboundExiled = true;
                }
                if (entry.madnessExiled) {
                    (instance as CardInstanceState).madnessExiled = true;
                }
            } else {
                if (entry.prepared !== undefined) {
                    declaredPrepared.set(instance.id, entry.prepared);
                }
                // CR 702.185a / 400.7 (issue #9875) — cast for its warp cost,
                // the end-step exile still owed: the marker `applyWarpExile`
                // re-checks to tell this object from one that left and came
                // back.
                if (entry.warped) {
                    (instance as CardInstanceState).warped = true;
                }
                if (entry.damageMarked && entry.damageMarked > 0) {
                    (instance as CardInstanceState).damageMarked =
                        entry.damageMarked;
                }
                if (entry.faceDown) {
                    // issue #2904 / #2072 — the scenario spec says "face down",
                    // not WHICH mechanic did it, and the producer IS a rules
                    // read: it picks the turn-up procedure (`turnFaceUpCosts`,
                    // gre/morph.ts). A staged card with morph stands in for a
                    // morph (CR 702.37e — turned up for its morph cost); any
                    // other staged card for a manifested one (CR 701.40b —
                    // turned up for its mana cost when it is a creature card),
                    // `cloaked` (CR 701.58a) names the third: a cloaked 2/2
                    // with ward {2}, turned up for its mana cost (CR 701.58b).
                    const stagedDef = tryGetDefinition(
                        (instance.card as { id?: string }).id ?? ""
                    );
                    turnFaceDown(
                        state,
                        instance as CardInstanceState,
                        entry.cloaked
                            ? "cloak"
                            : stagedDef?.morph
                              ? "morph"
                              : "manifest"
                    );
                    if (entry.handle !== undefined) {
                        handles.set(
                            entry.handle,
                            instance as CardInstanceState
                        );
                    }
                } else if (entry.transformed && !entry.copyOf) {
                    // CR 712.6d — a nonmodal double-faced permanent with its
                    // back face up, staged through the engine's own entry
                    // stamp (the one "return it transformed" uses), so it
                    // presents the same synthesized back-face definition and
                    // carries the `transformed` / `transformedFrom` markers
                    // the departure funnel reverts (CR 712.6a). Stamped
                    // before the entry counters below, which then default
                    // from the face that is up.
                    if (
                        !stampBackFaceForEntry(
                            state,
                            instance as CardInstanceState
                        )
                    ) {
                        throw new Error(
                            `buildStateFromScenario: "${entry.name}" is marked transformed but has no nonmodal back face to transform into (CR 712.6d).`
                        );
                    }
                }
                // Canonicalize the loyalty counter key and seed a
                // planeswalker's printed starting loyalty (CR 306.5b) — this
                // path bypasses the ETB loyalty seed in `gre/state.ts`, and
                // the editor's free-text counter type must fold onto the
                // engine's lowercase `loyalty` key to be treated as real
                // loyalty (see `resolveScenarioBattlefieldCounters`).
                // CR 121.6 / 614.1c (issue #1693) — a debug board PLACES a
                // permanent instead of entering it through an entry site, so
                // nothing would otherwise run the entry-counters replacement:
                // dropping a Clockwork Beast onto a scenario board gave a 0/4,
                // reproducing the very symptom the scenario exists to demo.
                // An explicit `entry.counters` still wins (the editor is
                // staging a specific board); the declared entry counters are
                // only the DEFAULT when the spec says nothing. No cast-time
                // values exist for a placed permanent (CR 107.3b).
                // A FACE-DOWN permanent is a 2/2 with no name, no text and no
                // abilities (CR 708.2), so the face-up card's entry counters
                // must NOT be defaulted onto it — that would stage a "2/2"
                // secretly holding seven +1/+0 counters.
                const battlefieldDef =
                    entry.transformed && !entry.copyOf
                        ? (tryGetDefinition(
                              (instance.card as { id?: string }).id ?? ""
                          ) ?? getCardByName(entry.name))
                        : getCardByName(entry.name);
                const resolvedCounters = resolveScenarioBattlefieldCounters(
                    entry.counters ??
                        (entry.faceDown
                            ? undefined
                            : // CR 702.44b (issue #2378) — a debug board PLACES
                              // a permanent; nothing was cast, so no mana was
                              // spent and the sunburst count defaults to 0. A
                              // scenario that wants charge counters on a
                              // Sunburst permanent states them in `counters`.
                              resolveEntersWithCounters(battlefieldDef, {
                                  manaSpentToCast: {},
                              })),
                    {
                        isPlaneswalker: isPlaneswalker(
                            instance as CardInstanceState
                        ),
                        printedLoyalty: battlefieldDef.loyalty,
                    }
                );
                if (resolvedCounters) {
                    (instance as CardInstanceState).counters = resolvedCounters;
                }
                if (entry.attackedLastTurn) {
                    (instance as CardInstanceState).attackedDuringLastTurn =
                        true;
                }
                // CR 106.4 / 603.3 / 502.1 (issue #3451) — the tap-state trio.
                applyTapState(instance as CardInstanceState, entry);
                // CR 702.33d / 601.2h — the cast facts kept from its spell.
                applyCastRecord(instance as CardInstanceState, entry);
                // CR 208.2 / 611.1 (issue #3459) — queue the animate CALL; it
                // is EXECUTED after the static-effect pass below, through the
                // engine's own primitive.
                if (entry.animated) {
                    pendingAnimations.push({
                        card: instance as CardInstanceState,
                        spec: entry.animated,
                    });
                }
                // CR 302.6 / 400.7 — entered this turn: starts the
                // control-continuity clock so a manland animated the same turn
                // reads sick (#545). The `enteredOnTurn` stamp is the OTHER
                // half of that clock (issue #1824): `hasControlledSinceTurnStart`
                // reads it, NOT `isSummoningSick`, so staging a creature as
                // summoning-sick while leaving the stamp unwritten made it
                // read "controlled since the beginning of the turn" — the two
                // facts disagreeing on the same board. A scenario stages an
                // ALREADY-SET-UP board, so the non-sick default correctly
                // leaves `enteredOnTurn` unset (present since before the turn).
                if (entry.summoningSick) {
                    (instance as CardInstanceState).isSummoningSick = true;
                    (instance as CardInstanceState).enteredOnTurn = state.turn;
                }
                // CR 707.2 — make this permanent a copy of another card, so
                // the debug board can exercise the two-face copy preview
                // (Current = copied object, Original = printed identity).
                if (entry.copyOf) {
                    // applyCopy reads the source's presented def id
                    // (`source.card.id`), so a minimal stand-in suffices; the
                    // CR 707.9b "except" clause rides as the effect's own
                    // options, which `copyExceptOf` turns back into the same
                    // stamp.
                    const source = {
                        card: { id: copiedDefinitionId(entry.copyOf) },
                    } as CopySource;
                    applyCopy(
                        state,
                        instance as CardInstanceState,
                        source,
                        entry.copyExcept ?? {}
                    );
                    // CR 707.8 / 712.6d — a copy of a nonmodal DFC's FRONT
                    // face that has since transformed: `copyOf` names that
                    // front face, and the copy then turns its own back face
                    // up, so `transformedFrom` points at the copied front
                    // exactly as the live flip left it.
                    if (
                        entry.transformed &&
                        !stampBackFaceForEntry(
                            state,
                            instance as CardInstanceState
                        )
                    ) {
                        throw new Error(
                            `buildStateFromScenario: "${entry.name}" copies "${entry.copyOf}", which has no nonmodal back face to transform into (CR 712.6d).`
                        );
                    }
                }
                // CR 709.5c — the doors this Room holds unlocked. A name
                // places the parent, both unlocked; the designations ride the
                // presented id (ADR 0123 §1), so the engine's own in-place
                // swap re-presents it, after any copy (a copied Room keeps
                // its own designations, CR 707.2). The unlock events it
                // queues are dropped with the rest of placement's.
                if (entry.unlockedDoors !== undefined) {
                    const room = instance as CardInstanceState;
                    if (!halfLockStateOf(room)) {
                        throw new Error(
                            `buildStateFromScenario: "${entry.name}" has unlockedDoors but is not a face-up permanent split card (CR 709.5c).`
                        );
                    }
                    setUnlockedHalves(state, room, entry.unlockedDoors);
                }
                // CR 303.4 / 701.3 — queue this Aura/Equipment for
                // attachment; the host is resolved by name after every card
                // is placed (it may be listed later in `spec.cards`).
                if (entry.attachedTo) {
                    pendingAttach.push({
                        aura: instance as CardInstanceState,
                        hostName: entry.attachedTo,
                        ownerId: player.id,
                    });
                }
                player.battlefield.push(instance);
            }
            // CR 601.3 — its permissions, once it is in its zone: the block
            // wins over the exile knobs stamped above.
            applyCardCastPermission(
                instance as CardInstanceState,
                entry,
                (s) => (s === "me" ? p1.id : p2.id)
            );
        }
    }

    state.pendingEvents = basePendingEvents;
    // Landfall, an ability word (CR 207.2c) — the per-turn "a land entered
    // under your control" flag, cleared AFTER placement: a placed land token
    // enters through `emitPermanentEntered` and would raise it, and a rebuild
    // must not inherit the loaded game's copy either. Same family and reason
    // as the Revolt clear above.
    p1.landEnteredUnderYourControlThisTurn = undefined;
    p2.landEnteredUnderYourControlThisTurn = undefined;
    // CR 603.6a — the per-type-line entry tally, raised by the same funnel;
    // re-seeded from `spec.turnHistory`.
    p1.enteredUnderControlThisTurn = undefined;
    p2.enteredUnderControlThisTurn = undefined;

    // Add lands (only if explicitly requested)
    const landCount = spec.landCount ?? 0;
    for (let i = 0; i < landCount; i++) {
        const name = basicLandAt(i);
        p1.battlefield.push(makeInstance(name, p1.id, "battlefield"));
        p2.battlefield.push(makeInstance(name, p2.id, "battlefield"));
    }

    // CR 303.4 / 701.3 — resolve queued Aura/Equipment attachments now that
    // every permanent is on the battlefield. The host is matched by card id
    // (derived from the given name), searching the aura owner's battlefield
    // first and the opponent's second; the first match wins.
    for (let j = 0; j < pendingAttach.length; j++) {
        const { aura, hostName, ownerId } = pendingAttach[j];
        // CR 708.6 — a face-down host is named by its handle: it has no name
        // (CR 708.2a) a definition match could find.
        const handled = handles.get(hostName);
        if (handled) {
            aura.attachedTo = handled.id;
            continue;
        }
        // The host may be a TOKEN (enchant a Saproling): a token's placed
        // instance carries the content-derived definition id of its shape, so
        // the same by-def-id match works once the name is resolved through the
        // token catalogue instead of the card registry.
        const hostTokenSpec = findTokenSpec(hostName);
        const hostDefId = hostTokenSpec
            ? tokenDefinitionId(hostTokenSpec)
            : getCardByName(hostName).id;
        const owner = state.players.find((pl) => pl.id === ownerId);
        const opp = state.players.find((pl) => pl.id !== ownerId);
        // CR 709.5c — a Room is named by its parent whatever doors it holds.
        const hostedId = (c: CardInstanceState) => {
            const id = (c.card as { id?: string }).id ?? "";
            return lockStateOfDefinitionId(id)?.parentId ?? id;
        };
        const findHost = (pl: PlayerState | undefined) =>
            pl?.battlefield.find(
                (c) => c.id !== aura.id && hostedId(c) === hostDefId
            );
        const host = findHost(owner) ?? findHost(opp);
        if (host) aura.attachedTo = host.id;
    }

    // CR 723.3a / 723.3c — a placed preparation card that "enters prepared"
    // is staged prepared, with its exiled copy, exactly as declared entry
    // counters are staged by default above, unless its entry says otherwise.
    // Run once every id is final: the copy links to its permanent's id. A face-down permanent has no
    // prepare spell (CR 708.2) and is skipped by `applyEntersPrepared` itself.
    const plList = state.players;
    for (let j = 0; j < plList.length; j++) {
        const pl = plList[j];
        const permanentList = pl.battlefield.slice();
        for (let k = 0; k < permanentList.length; k++) {
            const permanent = permanentList[k];
            seedPrepared(state, permanent, declaredPrepared.get(permanent.id));
        }
    }

    // CR 702.139c / ADR 0064 (issue #1392) — directly declare a companion
    // into the requested slot. Mirrors `buildCompanionInstance`'s shape
    // (game init) exactly, since the scenario's synthetic board never
    // runs through `selectCompanion`/the sideboard.
    if (spec.companion) {
        const companionOwner = spec.companion.owner === "opp" ? p2 : p1;
        // CR 712.6a — outside the game a double-faced card is its front face.
        const { def } = placedCard(spec.companion.name, "exile");
        companionOwner.companion = {
            instance: {
                id: allocInstanceId(state),
                card: { id: def.id },
                types: def.types,
                subtypes: def.subtypes ?? [],
                power: def.power,
                toughness: def.toughness,
                staticAbilities: def.staticAbilities ?? [],
                controllerId: companionOwner.id,
                ownerId: companionOwner.id,
                // CR 702.139 — nominal tag only; the companion slot is
                // not a real zone (mirrors `buildCompanionInstance`).
                zone: "exile" as const,
                isTapped: false,
            },
            used: spec.companion.used ?? false,
        };
    }

    // CR 400.11a — the cards each seat owns outside the game (the Wish pool),
    // instantiated as game init's `buildOutsideGameHolder` does: a real
    // instance id, the same nominal "exile" tag (outside the game is not a
    // zone, CR 400.11).
    const entryList3 = spec.outsideGame ?? [];
    for (let j = 0; j < entryList3.length; j++) {
        const entry = entryList3[j];
        const holderOwner = entry.owner === "opp" ? p2 : p1;
        // CR 712.6a — outside the game a double-faced card is its front face.
        const { def } = placedCard(entry.name, "exile");
        holderOwner.outsideGame = (holderOwner.outsideGame ?? []).concat([
            {
                id: allocInstanceId(state),
                card: { id: def.id },
                types: def.types,
                subtypes: def.subtypes ?? [],
                power: def.power,
                toughness: def.toughness,
                staticAbilities: def.staticAbilities ?? [],
                controllerId: holderOwner.id,
                ownerId: holderOwner.id,
                zone: "exile" as const,
                isTapped: false,
            },
        ]);
    }

    // Mark "me"'s last hand card as drawn this turn (Jandor's Ring's
    // "discard the last card you drew this turn" cost). Cleared at the
    // next turn start by advanceTurn.
    // CR 400.2 (issue #3452) — the last NAMED card, never a hidden-identity
    // one. The seeding order already puts placeholders first, so this differs
    // only for the combination no round trip can produce and an editor can:
    // `hiddenHand.me` with `markLastDrawn` and no named "me" hand card. Marking
    // a placeholder there would stamp an identity-less card as "the last card
    // you drew this turn" (Jandor's Ring's cost reads it), and `specFromState`
    // would then drop the mark with no note, because the card it searches for
    // is not in the lowered list.
    const meNamedHandCards = visibleHand(p1);
    if (spec.markLastDrawn && meNamedHandCards.length > 0) {
        p1.lastDrawnCardId = meNamedHandCards[meNamedHandCards.length - 1].id;
        // CR 121.1 (issue #3240) — `lastDrawnCardId` and `drawnThisTurn` are
        // two readings of the same fact, and the reset above emptied the
        // second. Re-seed it with exactly the card just declared as drawn, so
        // "the last card you drew this turn" and "the number of cards you've
        // drawn this turn" cannot disagree on a scenario board.
        p1.drawnThisTurn = [p1.lastDrawnCardId];
    }

    // CR 611.2 — replay continuous keyword-grant / activated-grant static
    // effects across the freshly-built battlefield. The placement loop
    // bypasses `finalizeSpellResolution`'s entry hooks, so a Zombie Master
    // dropped via the scenario doesn't naturally reach its Zombies. One pass
    // per source is enough, but the ORDER counts: each source takes its CR
    // 613.7a timestamp here, and between two that neither depends on the other
    // (Blood Moon, Prismatic Omen) the later one wins. The spec ranks them when
    // it matters (`ScenarioCard.timestamps`); otherwise `me`'s come first,
    // whichever seat of the loaded game `me` is.
    stampRankedSources(state, placedTimestamps);
    const seatList = [p1, p2];
    for (let j = 0; j < seatList.length; j++) {
        const sourceList = seatList[j].battlefield;
        for (let k = 0; k < sourceList.length; k++) {
            const source = sourceList[k];
            beginApplyingStaticEffects(state, source, {
                preserveTimestamp:
                    placedTimestamps.get(source.id)?.static !== undefined,
            });
        }
    }

    // CR 208.2 / 611.1 / 611.2a (issue #3459) — EXECUTE every queued animate
    // call through the engine's own primitive, now that the whole board (and
    // every source-provenance layer entry it generates) exists.
    //
    // The spec carries the CALL, not the resulting state, so everything the call
    // produces is produced here for real: the `animation` record, the layer-4
    // type/subtype derivation, the layer-7b base P/T, a layer-5 colour override
    // for a coloured manland, a layer-6 grant per granted keyword, and — the
    // point of the whole field — a real EXPIRY that `tickAllDurations` ends at
    // the stated boundary (CR 611.2), or never, for an animation the spec states
    // no duration for (CR 611.2a — "if no duration is stated, it lasts until the
    // end of the game"). Lowering the outcome as literal
    // power/toughness/types overrides would rebuild a manland animated FOREVER.
    //
    // CR 611.2c — the animation's effect controller: a rebuilt board has no
    // resolving ability to read one off, so the permanent's own controller
    // stands in. It is read only to resolve a `player`-scoped duration
    // ("until its controller's next untap step"), where the animated
    // permanent's controller is the faithful answer for every manland in the
    // pool; a third party's until-their-upkeep animation is the one shape this
    // cannot distinguish, and `specFromState` does not produce it (the lowering
    // resolves `player` against this same controller).
    for (let j = 0; j < pendingAnimations.length; j++) {
        const { card, spec: animateSpec } = pendingAnimations[j];
        animatePermanentAsCreature(state, card, animateSpec, card.controllerId);
    }
    // CR 205.1b / 613.7 (issue #12471) — the subtypes a resolved effect
    // added, after the animations for the same reason they run here.
    seedOverlayLedgers(state, pendingOverlayLedgers, mySeatId);

    // CR 122.1b / 613.7c (issue #3488) — replay the KEYWORD-COUNTER grants the
    // placement loop bypassed. A counter's grant is a registry entry with a
    // `counter` expiry, written by `applyKeywordCounterGrant` on the 0 →
    // present transition of `addCounterToCard`; the placement loop assigns
    // `card.counters` directly instead (deliberately — a scenario PLACES a
    // position, so it must not fire the CR 121.1 `COUNTER_ADDED` events a
    // played counter would), which left a rebuilt permanent carrying a flying
    // counter that granted nothing at all.
    //
    // This is what makes `counter` expiry genuinely REBUILD BEHAVIOUR rather
    // than an assumption, and therefore what lets `specFromState` leave those
    // entries out of `spec.continuousEffects` without losing them: the spec
    // already carries the counters, and the grant derives from them here.
    // Idempotent (`findKeywordCounterEntry`) and a no-op for a counter type
    // that grants no keyword, so the pass costs nothing on an ordinary board.
    // BATTLEFIELD only, though CR 122.1b is "a keyword counter on a permanent
    // OR ON A CARD IN A ZONE OTHER THAN THE BATTLEFIELD" and
    // `addCounterToCard` writes the entry in all of them: the placement loop
    // above seeds `counters` onto the battlefield branch alone, so a graveyard
    // card's counters do not survive the round trip in the first place and a
    // replay there would have nothing to read. The lowering REPORTS such an
    // entry rather than pretending it is rebuild behaviour
    // (`rebuiltByCounterReplay`), which is the honest shape until the counter
    // itself is lowered for every zone.
    const playerList2 = state.players;
    for (let j = 0; j < playerList2.length; j++) {
        const player = playerList2[j];
        const cardList = player.battlefield;
        for (let k = 0; k < cardList.length; k++) {
            const card = cardList[k];
            const entries3 = Object.entries(card.counters ?? {});
            for (let m = 0; m < entries3.length; m++) {
                const [type, count] = entries3[m];
                if (count > 0) applyKeywordCounterGrant(state, card, type);
            }
        }
    }
    // CR 113.6b / 613.7d — a graveyard placed by the spec begins applying its
    // graveyard-functioning statics (Anger) now, not at the first SBA pass.
    stampGraveyardStaticSources(state);
    syncLayer6(state);

    // The placement loop bypasses ETB triggers, so "as ~ enters, choose an
    // opponent" (Cursed Rack, The Rack — #292) never resolved. Auto-pick
    // the controller's opponent so the scenario exercises the stored choice
    // (2-player: a single opponent, so no ambiguity), unless the entry names
    // the chosen player: one that changed controllers keeps its choice.
    const playerList3 = state.players;
    for (let j = 0; j < playerList3.length; j++) {
        const player = playerList3[j];
        const sourceList2 = player.battlefield;
        for (let k = 0; k < sourceList2.length; k++) {
            const source = sourceList2[k];
            if (source.chosenPlayerId !== undefined) continue;
            const cardId = (source.card as { id?: string }).id;
            const def = cardId ? tryGetDefinition(cardId) : undefined;
            const choosesOpponent = def?.entersWith?.asEnters?.some(
                (choice) => choice.kind === "opponent"
            );
            if (choosesOpponent) {
                source.chosenPlayerId = getOpponentId(
                    state,
                    source.controllerId
                );
            }
        }
    }

    // Set the turn number if requested (turn 1 skips the draw step).
    if (spec.turn !== undefined) {
        state.turn = spec.turn;
    }

    // CR 506.4/508.1 — `state.combat` holds attacker/blocker ids that point
    // at THIS turn's battlefield instances. The placement loop above clears
    // every zone and reassigns fresh instance ids (`allocInstanceId`), so any
    // `combat` inherited from the base state (e.g. loading a
    // `PRECOMBAT_MAIN` scenario onto a game that was mid-combat) references
    // ids that no longer exist on the rebuilt board. Clear it unconditionally
    // and only re-seed it below when the target phase needs it (issue #1432
    // review finding #3) — this fixes the shared builder, so it closes the
    // class for `debugSetupScenario` too, not just the blade loader.
    state.combat = undefined;

    // Set phase if requested
    if (spec.phase) {
        state.phase = spec.phase as Phase;
        if (spec.phase === "DECLARE_ATTACKERS") {
            state.combat = {
                attackerIds: [],
                confirmed: false,
                blockerAssignments: {},
                blockersConfirmed: false,
            };
        }
    }

    // CR 102.1 / 117.1 / 117.4 (issue #3454) — the turn holder, the priority
    // holder and the passes already banked. These decide WHICH decision the
    // rebuilt position poses, and before this field existed the rebuild could
    // only ever pose the active player's own turn: an instant-speed decision
    // taken during the opponent's turn (holding up removal, a combat trick,
    // declining to act under an attack) came back offering the sorcery-speed
    // moves the seat did not have (CR 307.1), while `pass` existed in both
    // lists — so the pick still resolved and nothing downstream noticed the
    // answer was to another question. The verdict quiz refused that whole
    // class outright rather than file it (PRD #3397).
    //
    // All three follow this builder's standing convention for an optional
    // field: ABSENT means unchanged, exactly as `phase` and `turn` above do.
    // So a spec written before #3454 keeps its meaning — it inherits the base
    // state's turn holder and gets a fresh priority round, which is what it
    // has always got. `specFromState` below always lowers all three
    // explicitly, so a CAPTURED position round-trips regardless.
    if (spec.activePlayer) {
        state.activePlayerId = spec.activePlayer === "me" ? p1.id : p2.id;
    }
    // CR 103.1 — the starting player, or none: the base state's own belongs
    // to the game the scenario is loaded over, so an absent field clears it
    // and a reader infers play/draw from the turn counts instead.
    if (spec.startingPlayer) {
        state.startingPlayerId = spec.startingPlayer === "me" ? p1.id : p2.id;
    } else {
        delete state.startingPlayerId;
    }
    // Priority defaults to the active player — the start of a fresh round, the
    // pre-#3454 behaviour. `activePlayer: "opp"` with `priority: "me"` is the
    // shape a combat-trick verdict needs, and the caller states it.
    state.priorityPlayerId = spec.priority
        ? spec.priority === "me"
            ? p1.id
            : p2.id
        : state.activePlayerId;
    state.passCount = spec.passCount ?? 0;
    // CR 724.1 (issue #8446) — an active Turn Control, or none: a control the
    // base state carried belongs to the game the scenario is loaded over.
    const seatOf = (seat: "me" | "opp") => (seat === "me" ? p1.id : p2.id);
    state.turnControls = spec.turnControl
        ? [
              {
                  controlledId: seatOf(spec.turnControl.controlled),
                  controllerId: seatOf(spec.turnControl.controller),
                  active: true,
              },
          ]
        : undefined;
    state.stack = [];

    // CR 117.1 / 601.2 / 608.2 (issue #3515) — every MID-FLIGHT decision the
    // base state was holding, cleared with the stack it belonged to. A
    // scenario is a full board reset (the `state.combat = undefined` argument
    // above, one zone further in): each of these names a stack item or a card
    // instance the placement loop has just destroyed, so a survivor points at
    // an object that no longer exists — and the engine reads it FIRST.
    // `computeExpectedInput` ranks a pending choice and a pending target above
    // priority, so a stale one makes the loaded position owe an answer about a
    // dead item: `passPriority` refuses (`assertNoPendingChoices`), and the
    // submit mutations resolve against whatever is on the stack now. Harmless
    // while a scenario could only ever be a quiet board — it is the declared
    // stack (this slice) that makes "load a response position into a game that
    // is itself mid-response" the ordinary case. `specFromState` already treats
    // these as unlowerable and reports them `dropped`, so clearing them is what
    // makes the rebuild match the lowering's own contract.
    state.pendingCast = undefined;
    state.pendingActivation = undefined;
    state.pendingCompanionPay = undefined;
    state.pendingTarget = undefined;
    state.queuedCopyRetargets = undefined;
    state.pendingChoices = undefined;
    // CR 614.12a — an entry parked off every zone belongs to the board the
    // placement loop destroyed; a declared one is replayed onto the new board
    // (`replayDeclaredLandEntry`).
    state.stagedEntries = undefined;
    state.pendingTriggerBatch = undefined;
    state.pendingReflexiveTriggers = undefined;
    state.pendingReveals = undefined;
    state.pendingUntapStep = undefined;
    state.pendingCleanupDiscard = undefined;
    state.pendingExtraCleanupStep = undefined;
    // CR 702.35a / 702.88a — the two reflexive CAST WINDOWS, cleared with the
    // `madness-cast` / `rebound-cast` choice that names them: a window left
    // behind points at an exiled card the placement loop destroyed.
    state.madnessCastWindow = undefined;
    state.reboundCastWindow = undefined;
    // CR 117.3c / 733.1a — the loaded game's client automation (auto-pass
    // intents, preferences, orderings) is not cleared here: nothing before
    // the stack is seeded runs the drain or reads them, and
    // `seedClientAutomation` overwrites every one of them from the spec.

    // Pin the PRNG so the next random draw is deterministic (CR 705 /
    // ADR 0023) — e.g. force a Bottle of Suleiman coin flip to WIN/LOSE.
    if (spec.rngSeed !== undefined) {
        state.rngSeed = spec.rngSeed;
        state.rngCounter = 0;
    }

    // Seed poison counters (CR 122). A player reaching ten or more loses
    // the game (CR 704.5c) on the next SBA sweep.
    if (spec.poison) {
        if (spec.poison.me) p1.poisonCounters = spec.poison.me;
        if (spec.poison.opp) p2.poisonCounters = spec.poison.opp;
    }

    // CR 702.179b — seed speed, so a scenario can open at max speed.
    if (spec.speed) {
        if (spec.speed.me) p1.speed = spec.speed.me;
        if (spec.speed.opp) p2.speed = spec.speed.opp;
    }

    // CR 702.195b — seed an enduring story, which outlives the permanents that
    // gave it, so the board alone cannot rebuild it.
    if (spec.enduringStory) {
        if (spec.enduringStory.me) p1.enduringStory = true;
        if (spec.enduringStory.opp) p2.enduringStory = true;
    }

    // Seed starting life totals (CR 119.1, issue #2147). Otherwise both
    // players keep the base state's default (20) regardless of what the
    // scenario is trying to pin — the class of bug this field exists to
    // close. `!== undefined` (not truthy, unlike poison/experience above):
    // 0 life is a real, if degenerate, position (a lethal-check scenario one
    // point past the line), not "absent".
    if (spec.life) {
        if (spec.life.me !== undefined) p1.life = spec.life.me;
        if (spec.life.opp !== undefined) p2.life = spec.life.opp;
    }

    // Seed experience counters (CR 122.1, issue #1969). No rule removes them
    // and no SBA reads them — they exist only for the cards that count them,
    // so a scenario seeds them to start at the scaling state under test.
    if (spec.experience) {
        if (spec.experience.me) p1.experienceCounters = spec.experience.me;
        if (spec.experience.opp) p2.experienceCounters = spec.experience.opp;
    }

    // Seed energy counters (CR 107.14): the pool a {E} cost is paid from, so a
    // rebuilt "pay any amount of {E}" choice offers every payable amount
    // instead of only 0. Truthy-checked like experience: 0 is the default.
    if (spec.energy) {
        if (spec.energy.me) p1.energyCounters = spec.energy.me;
        if (spec.energy.opp) p2.energyCounters = spec.energy.opp;
    }

    // Seed land drops already spent (CR 305.2 / 305.2a, issue #3446). Playing
    // a land is a special action (CR 116.2a) gated on this tally, so this is
    // the whole difference between a rebuilt main phase that still offers the
    // drop and the post-drop position the Bot actually decided in — the single
    // most common decision it makes (PRD #3397). Truthy-checked like poison /
    // experience above: 0 is what the clear already left.
    if (spec.landsPlayed) {
        if (spec.landsPlayed.me) p1.landsPlayedThisTurn = spec.landsPlayed.me;
        if (spec.landsPlayed.opp) {
            p2.landsPlayedThisTurn = spec.landsPlayed.opp;
        }
    }

    // Seed the turn-scoped land-play grants and locks (CR 305.2 / 305.1 /
    // 101.2), in the engine's own shapes: one `{ playerId, count }` grant per
    // seat — `getExtraLandDrops` sums the list, so a captured seat's several
    // grants collapse to their total without changing the limit — and the
    // locked seats' ids. `> 0` like the per-seat tallies: a non-positive
    // grant is not one `grantExtraLandDrops` (positive counts only) produces.
    // The lock is its own conjunct of land-play legality, beaten by nothing
    // (CR 101.2), so it is seeded whatever the grant says.
    if (spec.extraLandDropsThisTurn) {
        const grants: { playerId: string; count: number }[] = [];
        const { me: meExtra, opp: oppExtra } = spec.extraLandDropsThisTurn;
        if (meExtra && meExtra > 0) {
            grants.push({ playerId: p1.id, count: meExtra });
        }
        if (oppExtra && oppExtra > 0) {
            grants.push({ playerId: p2.id, count: oppExtra });
        }
        if (grants.length > 0) state.extraLandDropsThisTurn = grants;
    }
    if (spec.cannotPlayLandsThisTurn) {
        const locked: string[] = [];
        if (spec.cannotPlayLandsThisTurn.me) locked.push(p1.id);
        if (spec.cannotPlayLandsThisTurn.opp) locked.push(p2.id);
        if (locked.length > 0) state.cannotPlayLandsThisTurn = locked;
    }

    // Seed floating mana (CR 106.4 / 106.6, issue #3460, PRD #3397). Mana is
    // not bookkeeping: it decides what is castable RIGHT NOW, so this is the
    // difference between a rebuilt mid-turn position that can pay for the
    // spell under judgement and one that silently cannot.
    //
    // `> 0` per colour: the engine's own payment path clamps at zero
    // (`payManaCostForSpell` spends `min(pool, required)`) and an emptied pool
    // holds zeros, so a non-positive entry is never a state the engine
    // produced and never one the builder should place.
    const seedPool = (
        player: PlayerState,
        seat: "me" | "opp",
        pool: Record<string, number> | undefined
    ) => {
        if (!pool) return;
        const entries2 = Object.entries(pool);
        for (let i = 0; i < entries2.length; i++) {
            const [color, amount] = entries2[i];
            // CR 105.1 / 106.1b — a key outside the six mana types is mana no
            // payment path can ever spend (every one of them consults
            // `MANA_COLORS`), so seeding it would place a pool that reads as
            // five mana on a board that can spend none. THROWN rather than
            // dropped, the treatment an unresolvable card name already gets:
            // the tolerant load path drops it for a stored row, and a
            // hand-written spec (a blade entry, a backlog file, a
            // `debugSetupScenario` call) reaches here without passing through
            // it at all.
            if (!(MANA_COLORS as readonly string[]).includes(color)) {
                throw new Error(
                    `Scenario manaPool.${seat}: "${color}" is not a mana type the engine can spend (CR 105.1 — ${MANA_COLORS.join("/")}).`
                );
            }
            if (amount > 0) player.manaPool[color] = amount;
        }
    };
    seedPool(p1, "me", spec.manaPool?.me);
    seedPool(p2, "opp", spec.manaPool?.opp);

    // CR 106.6 — the restricted units, placed in the parallel pool the engine
    // enforces restrictions from. Riders are written only when true because
    // the engine types them `?: true` (an absent rider and a false one are the
    // same claim); a unit with no usable amount is skipped for the same reason
    // the fungible pool drops one.
    const seedRestricted = (
        player: PlayerState,
        seat: "me" | "opp",
        units: ScenarioRestrictedMana[] | undefined
    ) => {
        if (!units) return;
        const placed: RestrictedMana[] = [];
        for (let i = 0; i < units.length; i++) {
            const unit = units[i];
            if (!(MANA_COLORS as readonly string[]).includes(unit.color)) {
                throw new Error(
                    `Scenario restrictedMana.${seat}: "${unit.color}" is not a mana type the engine can spend (CR 105.1 — ${MANA_COLORS.join("/")}).`
                );
            }
            if (unit.amount <= 0) continue;
            const next: RestrictedMana = {
                color: unit.color,
                amount: unit.amount,
            };
            if (unit.restriction !== undefined) {
                next.restriction = unit.restriction;
            }
            if (unit.chosenCreatureType !== undefined) {
                next.chosenCreatureType = unit.chosenCreatureType;
            }
            if (unit.cantBeCounteredRider) next.cantBeCounteredRider = true;
            if (unit.hasteRider) next.hasteRider = true;
            // CR 702.189a (issue #3235) — the unit's lifetime. A rebuilt
            // position seeded mid-combat needs it or firebending mana that was
            // floating at DECLARE_BLOCKERS reopens as mana that vanishes at
            // the next boundary.
            if (unit.persistsUntil !== undefined) {
                next.persistsUntil = unit.persistsUntil;
            }
            placed.push(next);
        }
        if (placed.length > 0) player.restrictedMana = placed;
    };
    seedRestricted(p1, "me", spec.restrictedMana?.me);
    seedRestricted(p2, "opp", spec.restrictedMana?.opp);
    seedCastTimingFlashGrants(state, p1.id, p2.id, spec.castTimingFlashGrants);
    seedGrantedAbilities(state, p1, p2, spec.grantedAbilities);
    // CR 613.7d — after the board's sources are stamped, so each emblem's
    // fresh timestamp sorts above them, and before the lowered registry
    // entries. An order the live game had otherwise is in the ranks
    // (`restampInSpecOrder`).
    seedPlayerDesignations(state, p1, p2, spec);
    seedPlayerRestrictions(state, p1, p2, spec);

    // Seed what has already been CAST (issue #3449, PRD #3397). Three tallies
    // a rebuilt position otherwise opens at zero:
    //
    //  - the per-seat per-turn count (CR 601.2i), what a "whenever you cast
    //    your second spell each turn" trigger reads — Ledger Shredder, whose
    //    effect is the CR 701.50 connive keyword;
    //  - the per-seat LIFETIME count, never reset, which gates a COST and
    //    therefore legality (CR 118.9): Once Upon a Time is free only while
    //    the caster's tally is 0, so a position captured after the seat's
    //    first spell rebuilt as a FREE cast it never had;
    //  - Storm's game-level count (CR 702.40a), which decides how many copies
    //    every storm spell makes — judged at 0, every storm decision in the
    //    corpus was a different decision.
    //
    // `!== undefined` (like `life`, unlike poison/experience): an explicit 0 is
    // a real, load-bearing claim here — "this seat has cast nothing yet" is
    // exactly the state Once Upon a Time's free cast needs, and on the live
    // game `debugSetupScenario` builds onto it differs from omitting the field.
    // A seeded total has no per-type split or colour record in the spec, so
    // the seat's `spellTypesCastThisTurn` and `spellColorsCastThisTurn` go
    // with it rather than survive from the live game and disagree with the
    // total they split.
    if (spec.spellsCastThisTurn) {
        if (spec.spellsCastThisTurn.me !== undefined) {
            p1.spellsCastThisTurn = spec.spellsCastThisTurn.me;
            p1.spellTypesCastThisTurn = undefined;
            p1.spellColorsCastThisTurn = undefined;
            p1.spellRecordsCastThisTurn = undefined;
        }
        if (spec.spellsCastThisTurn.opp !== undefined) {
            p2.spellsCastThisTurn = spec.spellsCastThisTurn.opp;
            p2.spellTypesCastThisTurn = undefined;
            p2.spellColorsCastThisTurn = undefined;
            p2.spellRecordsCastThisTurn = undefined;
        }
    }
    if (spec.spellsCastThisGame) {
        if (spec.spellsCastThisGame.me !== undefined) {
            p1.spellsCastThisGame = spec.spellsCastThisGame.me;
        }
        if (spec.spellsCastThisGame.opp !== undefined) {
            p2.spellsCastThisGame = spec.spellsCastThisGame.opp;
        }
    }
    if (spec.stormCount !== undefined) {
        state.spellsCastThisTurn = spec.stormCount;
    }

    // Seed what has already HAPPENED this turn (issue #3453, PRD #3397) — the
    // retrospective tallies a card still reads after the fact: damage taken
    // (CR 120.3a, Simulacrum), the artifact-sourced share of it (Reverse
    // Polarity), life gained (CR 119.3 — the intervening-if of Crested
    // Sunmare / Ocelot Pride, CR 603.4), creatures died (CR 700.4, Scavenging
    // Ghoul) and whether anyone attacked (CR 508.1a, Keldon Twilight).
    //
    // Written in the engine's own shape: a per-seat pair becomes a
    // `playerId → amount` record with the zero entries omitted, which is what
    // the engine's own `?? 0` readers treat as "none", and an absent tally is
    // left cleared rather than inherited (the clear at the top of this
    // function).
    const seedSeatTally = (
        pair: { me?: number; opp?: number } | undefined,
        assign: (tally: Record<string, number> | undefined) => void
    ) => {
        if (!pair) return;
        const tally: Record<string, number> = {};
        // `> 0` rather than truthy: a negative from a hand-written spec is not
        // a tally any engine reader could have produced, and the validator
        // carries no `min` (only the admin form does).
        if (pair.me && pair.me > 0) tally[p1.id] = pair.me;
        if (pair.opp && pair.opp > 0) tally[p2.id] = pair.opp;
        assign(Object.keys(tally).length > 0 ? tally : undefined);
    };
    seedSeatTally(spec.damageDealtToPlayerThisTurn, (t) => {
        state.damageDealtToPlayerThisTurn = t;
    });
    seedSeatTally(spec.artifactDamageToPlayerThisTurn, (t) => {
        state.artifactDamageToPlayerThisTurn = t;
    });
    seedSeatTally(spec.lifeGainedThisTurn, (t) => {
        state.lifeGainedThisTurn = t;
    });
    // Issue #12463 — the turn-history block, per seat: the cast records
    // (CR 601.2i / 202.2 / 205.2b), after the `spellsCastThisTurn` total
    // above, which clears the split it re-seeds; life lost (CR 119.3); the
    // nontoken deaths (CR 700.4); graveyard departures (CR 400.7); and the
    // activation, alternative-cost and mana tallies (CR 702.6a, 702.185c,
    // 700.14). Then the game-level turn stamp (CR 702.179d).
    if (spec.turnHistory) {
        const meLost = seedSeatTurnHistory(p1, spec.turnHistory.me);
        const oppLost = seedSeatTurnHistory(p2, spec.turnHistory.opp);
        seedSeatTally({ me: meLost, opp: oppLost }, (t) => {
            state.lifeLostThisTurn = t;
        });
        if (spec.turnHistory.speedTriggeredOnTurn !== undefined) {
            state.speedTriggeredOnTurn = spec.turnHistory.speedTriggeredOnTurn;
        }
        if (spec.turnHistory.lastSpellCastColors !== undefined) {
            state.lastSpellCastThisTurn = {
                colors: [...spec.turnHistory.lastSpellCastColors],
            };
        }
    }
    if (spec.deathsThisTurn !== undefined) {
        state.deathsThisTurn =
            spec.deathsThisTurn > 0 ? spec.deathsThisTurn : undefined;
    }
    if (spec.permanentsToGraveyardThisTurn !== undefined) {
        state.permanentsToGraveyardThisTurn =
            spec.permanentsToGraveyardThisTurn > 0
                ? spec.permanentsToGraveyardThisTurn
                : undefined;
    }
    if (spec.creatureAttackedThisTurn !== undefined) {
        state.creatureAttackedThisTurn = spec.creatureAttackedThisTurn
            ? true
            : undefined;
    }

    // Seed the per-seat turn history (issue #3450, PRD #3397).
    //
    //  - Arboria's qualifying-action flags (CR 508.1c). The LAST-turn one
    //    gates attack legality, so a rebuild that opens at "no action" —
    //    or, without the clear above, at the loaded game's value — enumerates
    //    a different set of attacks than the Bot was choosing between.
    //  - `turnsTaken` (CR 500.1, extra turns CR 500.7): the seat's OWN turn
    //    count, roughly half of `turn` in normal play — `advanceTurn` bumps
    //    it only for the new active player.
    //  - Revolt, an ability word (CR 207.2c): a permanent this seat
    //    controlled left the battlefield this turn. Gates a cost and a mode.
    //
    // The two flag pairs and Revolt are truthy-checked like `landsPlayed`:
    // false is exactly what the clear above already left, so an absent field
    // round-trips to the same position. `turnsTaken` is NOT cleared (it is a
    // lifetime count, like `spellsCastThisGame`), so it takes the `!==
    // undefined` treatment `life` does — an explicit value must be able to
    // overwrite the base state's own.
    if (spec.qualifyingActionThisTurn) {
        if (spec.qualifyingActionThisTurn.me) {
            p1.qualifyingActionThisTurn = true;
        }
        if (spec.qualifyingActionThisTurn.opp) {
            p2.qualifyingActionThisTurn = true;
        }
    }
    if (spec.qualifyingActionLastTurn) {
        if (spec.qualifyingActionLastTurn.me) {
            p1.qualifyingActionLastTurn = true;
        }
        if (spec.qualifyingActionLastTurn.opp) {
            p2.qualifyingActionLastTurn = true;
        }
    }
    if (spec.revolt) {
        if (spec.revolt.me) p1.permanentYouControlledLeftThisTurn = true;
        if (spec.revolt.opp) p2.permanentYouControlledLeftThisTurn = true;
    }
    // Landfall, an ability word (CR 207.2c) — re-seeded here, after the
    // post-placement clear above, so a placed land never raises it and only
    // the spec does.
    if (spec.landfall) {
        if (spec.landfall.me) p1.landEnteredUnderYourControlThisTurn = true;
        if (spec.landfall.opp) p2.landEnteredUnderYourControlThisTurn = true;
    }
    if (spec.turnsTaken) {
        if (spec.turnsTaken.me !== undefined) {
            p1.turnsTaken = spec.turnsTaken.me;
        }
        if (spec.turnsTaken.opp !== undefined) {
            p2.turnsTaken = spec.turnsTaken.opp;
        }
    }

    // CR 113.6c (issue #3278) — materialise off-battlefield characteristics on
    // everything the placement loop above put in a hidden zone, LAST, so it
    // sees the final contents of every zone (library seeding, face-down exile
    // and the `libraryCount` reset all run above it).
    //
    // The builder has to do this ITSELF rather than leave it to the next
    // state-based-action sweep: `debugSetupScenario` (`convex/game.ts`)
    // persists exactly what comes back from here, so a Grist placed in a
    // graveyard would sit in the SAVED state as a bare Planeswalker card until
    // some later action happened to run the sweep — and the first thing a
    // scenario is loaded to do is a read (Animate Dead's graveyard-target
    // legality), which would then miss it. `makeInstance` above aliases
    // `types` straight to the shared `CardDefinition.types` array; the sweep
    // ASSIGNS fresh arrays, so it cannot corrupt the registry.

    // CR 120.1 (issue #12465) — the instance ids a card's history names,
    // resolved on the finished board and BEFORE the stack: an `ability` or
    // `trigger` entry clones its source, history included.
    seedCardHistoryRefs(state, pendingHistoryRefs, mySeatId);
    // CR 613.1b / 611.2b / 303.4 / 613.1f (issue #12835) — the control ledger,
    // the source-tapped P/T, the granted enchant clause and the ability
    // losses, each naming another object of the finished board.
    seedOverlayRefs(state, pendingOverlayRefs, mySeatId);
    // CR 607.2a / 610.3 (issue #12466) — the exile links and the
    // exile-and-return records, on the finished board for the same reason.
    seedZoneChangeRefs(state, pendingZoneChangeRefs, mySeatId);
    seedExileHeld(state, spec.exileHeld, mySeatId);
    // CR 601.3 / 400.11b — the player-wide cast and play permissions, whose
    // sources are objects of the finished board.
    seedCastPermissions(
        state,
        spec,
        (seat) => (seat === "me" ? p1.id : p2.id),
        (ref, what) => resolveScenarioZoneRef(state, ref, mySeatId, what).id
    );
    seedMonarchReturnWatch(state, spec.monarchReturnWatch, mySeatId);
    // CR 603.7a (issue #12470) — the delayed triggers and turn-scoped trigger
    // state, on the finished board for the same reason.
    seedDelayedTriggers(state, spec.delayedTriggers, mySeatId);
    seedTurnScopedTriggerGrants(state, spec.turnScopedTriggerGrants, mySeatId);
    seedDamageTriggeredLifegain(state, spec.damageTriggeredLifegain, mySeatId);
    // CR 615 / 614 (issue #12476) — the standing shields, on the finished
    // board for the same reason.
    seedDamageShields(state, spec.damageShields, mySeatId);
    // CR 508.1 / 509.1 — the rules about attacking and blocking, on the
    // finished board for the same reason, and BEFORE the declared combat: its
    // block validation reads a creature's requirements (CR 509.1c).
    const combatRuleIds = {
        playerId: (seat: "me" | "opp") => seatPlayerId(state, seat, mySeatId),
        instanceId: (ref: ScenarioZoneObjectRef, what: string) =>
            resolveScenarioZoneRef(state, ref, mySeatId, what).id,
        durationOf: (duration: ScenarioContinuousEffectDuration) =>
            durationFromSpec(state, duration, mySeatId),
    };
    seedCardCombatRules(state, pendingCombatRules, combatRuleIds);
    seedGameCombatRules(state, spec.combatRules, combatRuleIds);
    // CR 500.7 / 500.8 / 502.3 / 504.1 / 614.10 — what comes after the
    // decision in the turn order, on the finished board for the same reason.
    seedCardTurnStructure(pendingTurnStructure, combatRuleIds);
    seedGameTurnStructure(state, spec.turnStructure, combatRuleIds);
    // CR 601.2f / 609.4b / 614.1a — the cost and mana modifiers, and the mana
    // a battery noted.
    seedManaModifiers(state, spec.manaModifiers, combatRuleIds.playerId);
    seedNotedMana(pendingNotedMana, combatRuleIds.instanceId);
    // CR 608.2h — the captured rows, on the finished board for the same
    // reason.
    seedCapturedBindings(state, pendingCapturedBindings, mySeatId);

    // CR 508.1 / 509.1 (issue #3458) — a combat that has already been
    // declared, seeded LAST so the turn holder (`spec.activePlayer`) and every
    // permanent it names are final.
    // CR 611.2a / 613 (issue #3488) — the registry entries a RESOLVED spell
    // left behind. BEFORE the combat below, though both need only that every
    // permanent is placed: a declared combat is the one seeding step that
    // reads a permanent's CHARACTERISTICS (`validateDeclaredBlockers`), and it
    // must read the ones the captured position had rather than the printed
    // ones. Nothing here needs the combat.
    const seededEffects = seedContinuousEffects(state, spec, mySeatId, handles);
    // CR 613.7 (issue #14687) — every timestamp of the board exists now: put
    // them in the live order, where the spec states one, and derive the
    // characteristics again from it.
    if (restampInSpecOrder(state, spec, placedTimestamps, seededEffects)) {
        recomputeContinuousEffects(state);
    }
    // CR 704.5k (issue #12830) — `worldSeq` is rebuild behaviour: a stable
    // board holds at most one world permanent (the world rule leaves no
    // other), and the stamp the sweep gave it on arrival is minted afresh,
    // once every supertype on the board is derived. Unstamped, a second world
    // permanent arriving later would TIE it and both would die.
    stampWorldPermanents(state);
    // CR 101.2 — `landPlayLocked` is rebuild behaviour: the cache of a
    // battlefield-derived "no player can play lands" lock (Worms of the
    // Earth), re-derived once every permanent and its abilities are final,
    // the way `checkStateBasedActions` refreshes it at every stable point.
    refreshLandPlayLock(state);

    seedDeclaredCombat(state, spec, mySeatId, handles);

    // CR 405.1 / 601.2 (issue #3513) — the objects in flight, seeded LAST: an
    // `ability` entry clones a permanent the combat seeding may have marked
    // attacking, and every target names an object placed above.
    seedDeclaredStack(state, spec, mySeatId);
    // CR 117.3c / 733.1a / 614.1a — the client automation, every field
    // overwritten from the spec so a rebuild onto a live game inherits none
    // of that game's intents (a Pass Turn pressed before the load would
    // otherwise pass through the loaded response window unasked). After the
    // stack, which a Pass Until Action baseline indexes; before the resumed
    // resolution below, which may read a discard routing or an ordering seat.
    seedClientAutomation(state, spec, mySeatId);

    refreshOffBattlefieldCharacteristics(state);

    // CR 608.2 (issue #5525) — LAST, on the finished board: a declared
    // checkpoint resumes the top object's resolution, which re-raises the
    // Pending Choice the position is suspended on.
    resumeDeclaredResolution(state, spec);
    raiseDeclaredTriggerTargetAnnouncement(state, spec);
    replayDeclaredLandEntry(state, spec, mySeatId);

    // A turn-1 position is where its game begins: entry 0 of the life series
    // is its placed life totals. Any later turn has no entries to stand on, so
    // it records none (`recordTurnLife`).
    if (state.turn === 1) beginLifeSeries(state);

    return state;
}

/** CR 708.6 — a spec `handle` names ONE face-down permanent: an entry that
 *  places anything else, places several, or reuses another entry's handle is
 *  a THROW, for the reason `resolveCombatants` gives — a reference that binds
 *  the wrong object rebuilds a different position under the same label. */
function assertHandleEntry(
    entry: ScenarioCard,
    zone: string,
    count: number,
    handles: ReadonlyMap<string, CardInstanceState>
): void {
    if (
        !entry.faceDown ||
        entry.token ||
        zone !== "battlefield" ||
        count !== 1
    ) {
        throw new Error(
            `buildStateFromScenario: "${entry.name}" carries the handle "${entry.handle}", which only a single face-down permanent (faceDown, battlefield, count 1) may carry (CR 708.6).`
        );
    }
    // A handle binds before any name lookup, so one spelled like a card or a
    // token would silently take every reference meant for that name.
    if (tryGetCardByName(entry.handle!) || findTokenSpec(entry.handle!)) {
        throw new Error(
            `buildStateFromScenario: the handle "${entry.handle}" is a card or token name, which every reference by that name would bind to instead (CR 708.6).`
        );
    }
    if (handles.has(entry.handle!)) {
        throw new Error(
            `buildStateFromScenario: the handle "${entry.handle}" is carried by two entries; a handle names one face-down permanent (CR 708.6).`
        );
    }
}

/** The definition id a combat reference resolves to — a token shape's
 *  content-derived id when the name is a token-catalogue key, the card's
 *  otherwise. The same two-step `attachedTo`'s host resolution uses, so one
 *  spelling of a name means one thing everywhere in the spec. */
function combatDefId(name: string): string {
    const tokenSpec = findTokenSpec(name);
    return tokenSpec ? tokenDefinitionId(tokenSpec) : getCardByName(name).id;
}

/**
 * The permanents `names` names, one DISTINCT instance per entry, searched in
 * the given battlefields in order (issue #3458).
 *
 * A repeated name therefore names a second instance — which is the ordinary
 * case in combat (two Savannah Lions attacking) and the reason a name list,
 * rather than a name set, is the shape. An entry carrying `nth` names the
 * nth same-named permanent outright (CR 508.1a / 509.1a — the copy in the
 * role, not the one beside it), and is bound BEFORE the bare names, which then
 * take the first same-named permanent left untaken. A reference with no match
 * — or an `nth` another entry already bound — is a THROW, never a silently
 * shorter list: a rebuild missing an attacker is a different position under
 * the same label, and the verdict quiz would report it as an unexplained
 * `different-decision` far from the cause.
 */
function resolveCombatants(
    battlefields: CardInstanceState[][],
    names: ScenarioCombatantRef[],
    role: string,
    handles: ReadonlyMap<string, CardInstanceState>
): CardInstanceState[] {
    const taken = new Set<string>();
    const bound: (CardInstanceState | undefined)[] = names.map((ref) => {
        if (typeof ref === "string") return undefined;
        const defId = combatDefId(ref.name);
        const found = battlefields
            .flat()
            .filter((card) => (card.card as { id?: string }).id === defId)[
            ref.nth
        ];
        if (!found || taken.has(found.id)) {
            throw new Error(
                `buildStateFromScenario: combat names "${ref.name}" (nth ${ref.nth}) as ${role}, but no such untaken permanent is on the battlefield it must be on.`
            );
        }
        taken.add(found.id);
        return found;
    });
    return names.map((ref, index) => {
        const exact = bound[index];
        if (exact) return exact;
        const name = combatantRefName(ref);
        // CR 708.6 — a face-down permanent's handle binds that one permanent,
        // on the same battlefields a name is searched on.
        const handled = handles.get(name);
        if (handled) {
            if (
                taken.has(handled.id) ||
                !battlefields.some((battlefield) =>
                    battlefield.includes(handled)
                )
            ) {
                throw new Error(
                    `buildStateFromScenario: combat names the handle "${name}" as ${role}, but that face-down permanent is taken or not on the battlefield it must be on.`
                );
            }
            taken.add(handled.id);
            return handled;
        }
        const defId = combatDefId(name);
        for (let i = 0; i < battlefields.length; i++) {
            const battlefield = battlefields[i];
            const found = battlefield.find(
                (card) =>
                    !taken.has(card.id) &&
                    (card.card as { id?: string }).id === defId
            );
            if (found) {
                taken.add(found.id);
                return found;
            }
        }
        throw new Error(
            `buildStateFromScenario: combat names "${name}" as ${role}, but no such untaken permanent is on the battlefield it must be on.`
        );
    });
}

/**
 * CR 508.1b — the attackers declared against a planeswalker or a battle. Each
 * entry's `attacker` is a slot of the rebuilt record (`attackers` with the
 * departed slots inserted, the list `blocking` indexes) and its `target` the
 * `nth` same-named permanent on the defending player's battlefield, which is
 * where the engine's own declaration looks for one. Written before the
 * attacked-players record is stamped, which reads it. A slot or a target the
 * board does not hold — or a target that is neither a planeswalker nor a
 * battle — is a THROW, for the reason `resolveCombatants` gives.
 */
function seedAttackTargets(
    state: GameState,
    entries: ScenarioAttackTarget[] | undefined,
    attackerSlots: string[],
    defending: PlayerState
): void {
    if (!state.combat || !entries || entries.length === 0) return;
    const targets: Record<string, string> = {};
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const attackerId = attackerSlots[entry.attacker];
        const defId = combatDefId(entry.target);
        const target = defending.battlefield.filter(
            (card) => (card.card as { id?: string }).id === defId
        )[entry.nth ?? 0];
        if (
            attackerId === undefined ||
            !target ||
            !(
                target.types.includes("Planeswalker") ||
                target.types.includes("Battle")
            )
        ) {
            throw new Error(
                `buildStateFromScenario: attacker #${entry.attacker} attacks "${entry.target}" (nth ${entry.nth ?? 0}), but the combat has no such slot or the defending battlefield no such planeswalker or battle (CR 508.1b).`
            );
        }
        targets[attackerId] = target.id;
    }
    state.combat.attackTargets = targets;
}

/** CR 400.1 — the cards of one zone a {@link ScenarioZoneObjectRef} names. */
function zoneRefPool(
    player: PlayerState,
    zone: ScenarioZoneObjectRef["zone"]
): CardInstanceState[] {
    return zone === "hand" ? player.hand : zoneCards(player, zone);
}

/**
 * CR 506.4 / 400.7 (issue #10120) — the tombstone a DEPARTED combat slot
 * rebuilds to, minted by the engine's own writer (`mintDepartedCombatantId`)
 * so it is an id no object answers to by the rule a live one is.
 *
 * `now` names the card the combatant was: the tombstone is minted off that
 * card's rebuilt id, which is what writes the `departedCombatants` entry the
 * last-known lookups read (CR 608.2h). With no `now` the object is one nothing
 * can ask about by id — a token that ceased to exist (CR 111.7) — and the
 * tombstone is minted off a FRESH instance id, exactly what the live record
 * holds: the id of an object that is gone.
 *
 * A `now` the board does not hold is a THROW, for the reason
 * `resolveCombatants` gives.
 */
function seedDepartedSlot(
    state: GameState,
    now: ScenarioZoneObjectRef | undefined,
    mySeatId: string,
    role: string
): string {
    const combat = state.combat!;
    if (!now) return mintDepartedCombatantId(combat, allocInstanceId(state));
    const player = state.players.find((p) =>
        now.seat === "me" ? p.id === mySeatId : p.id !== mySeatId
    )!;
    const defId = combatDefId(now.name);
    const card = zoneRefPool(player, now.zone).filter(
        (c) => (c.card as { id?: string }).id === defId
    )[now.nth ?? 0];
    if (!card) {
        throw new Error(
            `buildStateFromScenario: combat names "${now.name}" (nth ${now.nth ?? 0}) in ${now.seat}'s ${now.zone} as the card ${role} was, but that zone holds no such object.`
        );
    }
    return mintDepartedCombatantId(combat, card.id);
}

/**
 * CR 506.4 (issue #10120) — the attacker SLOTS of a declared combat: the live
 * attackers in their declared order with each departed slot inserted at its
 * own index. This is the rebuilt `attackerIds`, and the list every `blocking`
 * index points into. Slots that collide or fall outside the list THROW: a
 * record one slot short is a different combat.
 */
function seedAttackerSlots(
    state: GameState,
    attackers: CardInstanceState[],
    departed: NonNullable<
        NonNullable<ScenarioSpec["combat"]>["departed"]
    >["attackers"],
    mySeatId: string
): string[] {
    const total = attackers.length + (departed?.length ?? 0);
    const slots = new Array<string | undefined>(total).fill(undefined);
    const entryList = departed ?? [];
    for (let i = 0; i < entryList.length; i++) {
        const entry = entryList[i];
        if (
            !Number.isInteger(entry.slot) ||
            entry.slot < 0 ||
            entry.slot >= total ||
            slots[entry.slot] !== undefined
        ) {
            throw new Error(
                `buildStateFromScenario: a departed attacker names slot ${entry.slot}, which is taken or outside the combat's ${total} attacker slot(s).`
            );
        }
        slots[entry.slot] = seedDepartedSlot(
            state,
            entry.now,
            mySeatId,
            "a departed attacker"
        );
    }
    const live = attackers.map((attacker) => attacker.id);
    return slots.map((slot) => slot ?? live.shift()!);
}

/** Where a declared combat's open facts are seeded: the attacker SLOTS and
 *  the live blockers in `combat.blockers` order, as `seedDeclaredCombat`
 *  bound them. */
type SeededCombat = {
    attackerSlots: string[];
    blockerIds: string[];
    active: PlayerState;
    defending: PlayerState;
    mySeatId: string;
    handles: ReadonlyMap<string, CardInstanceState>;
};

/**
 * CR 508.1g / 508.1h / 509.1a / 702.22c / 510.1 (issue #12964) — seed the
 * facts of a declaration or a damage assignment still OPEN on top of the
 * declared combat: the chosen exert and enlist costs, the blocker selected
 * and not yet assigned, the attacking bands, a parked attack cost and an
 * unconfirmed damage assignment. Each names its combatants by attacker SLOT
 * or blocker index, so it is seeded after both lists are bound; an index or a
 * name the board does not hold is a THROW, for the reason `resolveCombatants`
 * gives.
 *
 * A parked attack cost is RE-DERIVED, not written: the engine's own charge
 * (`beginAttackManaTax`, `attackSacrificeTaxSelection`) reads the attackers
 * and the taxing statics the rebuilt board carries, and only what the player
 * has done towards it — the sources tapped, the lands picked — comes from the
 * spec. A board that owes no such cost throws.
 */
function seedOpenCombatFacts(
    state: GameState,
    combat: NonNullable<ScenarioSpec["combat"]>,
    seeded: SeededCombat
): void {
    const live = state.combat!;
    const { attackerSlots, active, defending, handles } = seeded;
    const slot = (index: number, what: string): string => {
        const id = attackerSlots[index];
        if (id === undefined) {
            throw new Error(
                `buildStateFromScenario: ${what} names attacker #${index}, which the combat's ${attackerSlots.length} attacker slot(s) do not include.`
            );
        }
        return id;
    };
    const onActive = (refs: ScenarioCombatantRef[], role: string): string[] =>
        resolveCombatants([active.battlefield], refs, role, handles).map(
            (card) => card.id
        );

    if (combat.exerted) {
        live.exertedIds = combat.exerted.map((index) =>
            slot(index, "an exerted attacker")
        );
    }
    if (combat.enlists) {
        const enlisted = onActive(
            combat.enlists.map((entry: ScenarioEnlist) => entry.enlisted),
            "an enlisted creature"
        );
        live.enlists = combat.enlists.map((entry, i) => ({
            attackerId: slot(entry.attacker, "an enlist"),
            enlistedId: enlisted[i],
        }));
    }
    if (combat.pendingBlocker) {
        live.pendingBlockerId = resolveCombatants(
            [defending.battlefield],
            [combat.pendingBlocker],
            "the selected blocker",
            handles
        )[0].id;
    }
    if (combat.bands) {
        live.bands = combat.bands.map((band) => {
            const memberIds = band.map((index) => slot(index, "a band"));
            return { bandId: bandIdFor(memberIds), memberIds };
        });
    }
    const tax = combat.attackTax;
    if (tax?.mana) {
        if (!beginAttackManaTax(state)) {
            throw new Error(
                "buildStateFromScenario: the combat is parked on a mana attack tax, but the board owes none (CR 508.1h)."
            );
        }
        live.pendingAttackManaTax!.tappedLandIds = onActive(
            tax.mana.tapped,
            "a mana source tapped for the attack tax"
        );
    }
    if (tax?.sacrifice) {
        const selection = attackSacrificeTaxSelection(state);
        if (!selection) {
            throw new Error(
                "buildStateFromScenario: the combat is parked on a land-sacrifice attack tax, but the board owes none (CR 508.1h)."
            );
        }
        selection.picked = onActive(
            tax.sacrifice.picked,
            "a land picked for the attack tax"
        );
        live.pendingAttackSacrifice = selection;
    }
    if (combat.damage) seedOpenDamage(state, combat.damage, seeded, slot);
}

/** CR 510.1 / 702.22j (issue #12964) — seed an unconfirmed combat damage
 *  assignment: each source's division so far, who assigns it, and the seats
 *  that have confirmed. A recipient the board does not hold is a THROW. */
function seedOpenDamage(
    state: GameState,
    damage: NonNullable<NonNullable<ScenarioSpec["combat"]>["damage"]>,
    seeded: SeededCombat,
    slot: (index: number, what: string) => string
): void {
    const live = state.combat!;
    const seatId = (seat: "me" | "opp"): string =>
        state.players.find((p) =>
            seat === "me" ? p.id === seeded.mySeatId : p.id !== seeded.mySeatId
        )!.id;
    const side = (where: ScenarioCombatSide): string => {
        if ("attacker" in where) {
            return slot(where.attacker, "a combat damage assignment");
        }
        const id = seeded.blockerIds[where.blocker];
        if (id === undefined) {
            throw new Error(
                `buildStateFromScenario: a combat damage assignment names blocker #${where.blocker}, which the combat's ${seeded.blockerIds.length} blocker(s) do not include.`
            );
        }
        return id;
    };
    const recipient = (to: ScenarioDamageRecipient): string => {
        if ("player" in to) return seatId(to.player);
        if (!("permanent" in to)) return side(to);
        const defId = combatDefId(to.permanent);
        const target = seeded.defending.battlefield.filter(
            (card) => (card.card as { id?: string }).id === defId
        )[to.nth ?? 0];
        if (!target) {
            throw new Error(
                `buildStateFromScenario: combat damage is assigned to "${to.permanent}" (nth ${to.nth ?? 0}), which the defending battlefield does not hold (CR 510.1c).`
            );
        }
        return target.id;
    };
    const assignments: Record<string, Record<string, number>> = {};
    const assignerIds: Record<string, string> = {};
    const entries = damage.assignments;
    for (let i = 0; i < entries.length; i++) {
        const entry: ScenarioDamageAssignment = entries[i];
        const sourceId = side(entry.source);
        if (entry.split) {
            assignments[sourceId] = Object.fromEntries(
                entry.split.map((part) => [recipient(part.to), part.amount])
            );
        }
        if (entry.assigner) assignerIds[sourceId] = seatId(entry.assigner);
    }
    live.damageAssignments = assignments;
    live.damageConfirmed = false;
    live.damageAssignerIds = assignerIds;
    live.damageAssignmentConfirmedBy = (damage.confirmedBy ?? []).map(seatId);
}

/**
 * CR 508.1 / 509.1 (issue #3458, PRD #3397) — seed a combat that has already
 * been DECLARED, the position class `phase: "DECLARE_ATTACKERS"` alone could
 * never express: it seeds an EMPTY, unconfirmed combat object, so every
 * decision taken after attackers were declared rebuilt as an undeclared attack
 * step — offering `attack:` moves the seat no longer had and dropping the block
 * it owed.
 *
 * SEEDED, not replayed. The blade suite's `declare-attackers` setup step walks
 * a PRE-attack board forward through the engine's own move application
 * (`combatSetup.ts`, ADR 0070 §4), which is the right shape there: the board it
 * starts from has not attacked yet. This one starts from a CAPTURED board that
 * already carries every consequence of the declaration — the CR 508.1f taps,
 * the counters its triggers put — so re-running the move would apply them a
 * second time and rebuild a position that never existed. What is borrowed
 * instead is the engine's combat PRIMITIVES: `markAttacking` (never the
 * `attackerIds`/`isAttacking` pair by hand — issue #1195's half-attacking
 * permanent), `recordAttackerDeclared`, `markDeclaredBlockers` and
 * `recordBlockedAttackers`.
 *
 * Runs after the turn holder is final (`spec.activePlayer`): attackers are
 * matched on the ACTIVE player's battlefield (CR 508.1a) and blockers on the
 * defending player's (CR 509.1a), so neither needs an owner in the spec.
 *
 * COHERENCE is the caller's job, as it already is for `phase` and `passCount`:
 * a spec may name a tapped attacker or a combat at `PRECOMBAT_MAIN`, and the
 * builder places what is written rather than guessing what a hand-authored
 * position was meant to mean. `specFromState` only ever lowers a combat a live
 * game reached.
 */
function seedDeclaredCombat(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    handles: ReadonlyMap<string, CardInstanceState>
): void {
    const combat = spec.combat;
    if (!combat) return;
    const active = state.players.find((p) => p.id === state.activePlayerId);
    const defending = state.players.find((p) => p.id !== state.activePlayerId);
    if (!active || !defending) return;

    const attackers = resolveCombatants(
        [active.battlefield],
        combat.attackers ?? [],
        "an attacker",
        handles
    );
    const blockerEntries = combat.blockers ?? [];
    // PRESENCE, not content: an empty-but-present combat object is the OPEN
    // declare-attackers step, a real position `specFromState` lowers as itself
    // (`attackers: []`, `confirmed: false`). Reading content instead would
    // rebuild it as no combat at all.
    const declared =
        combat.attackers !== undefined ||
        combat.blockers !== undefined ||
        combat.departed !== undefined ||
        combat.confirmed !== undefined ||
        combat.blockersConfirmed !== undefined;

    if (declared) {
        // The phase branch above seeds this for `DECLARE_ATTACKERS` only, and
        // a declared combat outlives that step (CR 508.1k) — so the object is
        // created here for whatever phase the spec names.
        state.combat = state.combat ?? {
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        };
        for (let i = 0; i < attackers.length; i++) {
            const attacker = attackers[i];
            markAttacking(state, attacker);
        }
        // CR 506.4 (issue #10120) — the record keeps the slot of an attacker
        // that left the battlefield, under a tombstone. Written straight into
        // `attackerIds` and deliberately NOT through `markAttacking`: no
        // permanent is attacking in that slot, which is the whole point of it.
        const attackerSlots = seedAttackerSlots(
            state,
            attackers,
            combat.departed?.attackers,
            mySeatId
        );
        state.combat.attackerIds = attackerSlots;
        state.combat.confirmed = combat.confirmed ?? false;
        seedAttackTargets(
            state,
            combat.attackTargets,
            attackerSlots,
            defending
        );

        const blockers = resolveCombatants(
            [defending.battlefield],
            blockerEntries.map((entry) => entry.blocker),
            "a blocker",
            handles
        );
        const blockedSlots = (blocker: string, blocking: number[]): string[] =>
            blocking.map((slot) => {
                const attackerId = attackerSlots[slot];
                if (attackerId === undefined) {
                    throw new Error(
                        `buildStateFromScenario: ${blocker} blocks attacker #${slot}, which the combat's ${attackerSlots.length} attacker slot(s) do not include.`
                    );
                }
                return attackerId;
            });
        blockerEntries.forEach((entry, index) => {
            state.combat!.blockerAssignments[blockers[index].id] = blockedSlots(
                `blocker "${combatantRefName(entry.blocker)}"`,
                entry.blocking
            );
        });
        // CR 509.1h — a blocker that left the battlefield keeps its
        // assignment under a tombstone, which is what keeps the attacker it
        // blocked BLOCKED below (`recordBlockedAttackers` reads the record,
        // not the battlefield).
        const entryList = combat.departed?.blockers ?? [];
        for (let i = 0; i < entryList.length; i++) {
            const entry = entryList[i];
            const tombstone = seedDepartedSlot(
                state,
                entry.now,
                mySeatId,
                "a departed blocker"
            );
            state.combat.blockerAssignments[tombstone] = blockedSlots(
                "a departed blocker",
                entry.blocking
            );
        }
        // CR 509.1g — `isBlocking`/`hasBlockedThisTurn` for every assignment,
        // through the one function allowed to write them.
        markDeclaredBlockers(state);
        // CR 509.1a/509.1c — the half of `combatSetup.ts`'s "every way this can
        // fail to find purchase THROWS" that a seeded declaration CAN still
        // check: the count-aware restrictions and the battlefield-wide blocker
        // cap, read off an already-declared state. Per-blocker EVASION is
        // deliberately not re-run (CR 509.1b): a legal live block whose
        // flying/reach grant the spec could not carry would be rejected here
        // on a board whose residue is already reported, and the rebuild would
        // throw on a position that really happened.
        const legalBlocks = validateDeclaredBlockers(state);
        if (!legalBlocks.ok) {
            throw new Error(
                `buildStateFromScenario: the declared blocks are illegal — ${legalBlocks.reason}`
            );
        }
        // CR 508.1b — a seeded declaration is a declaration: it attacked whom its
        // attackers attack. `lowerCombat` reports the live record that differs.
        if (state.combat.confirmed) stampAttackedPlayers(state);
        state.combat.blockersConfirmed = combat.blockersConfirmed ?? false;
        if (state.combat.blockersConfirmed) {
            // CR 509.1h — an attacker stays BLOCKED even once every blocker
            // has left combat, so the record is taken at confirmation rather
            // than re-derived from the live assignments later.
            recordBlockedAttackers(state);
        }
        seedOpenCombatFacts(state, combat, {
            attackerSlots,
            blockerIds: blockers.map((blocker) => blocker.id),
            active,
            defending,
            mySeatId,
            handles,
        });
    }

    // CR 506.4 / 508.4 — the per-turn record, applied INDEPENDENTLY of the
    // declaration above and therefore naming every creature that carries it,
    // current attackers included. The two are not derivable from each other: a
    // creature removed from combat keeps the flag with no declaration left
    // (Erg Raiders, Whirling Dervish), and a creature PUT onto the battlefield
    // attacking is "attacking" but, per CR 508.4, "for the purposes of trigger
    // events and effects, they never `attacked`" — so it is in `attackerIds`
    // and must NOT gain the flag. Searched on BOTH battlefields, unlike the
    // declaration: the flag travels with the creature through a control
    // change, and it names a FACT about the card rather than a role in this
    // combat.
    // PER SEAT (CR 506.4): both players can control a creature of the same name
    // that attacked this turn, so each seat's list is resolved against that
    // seat's own battlefield — `"me"` is `mySeatId` (issue #3786), never a
    // positional `players[0]`. A flat list across both would bind the first
    // copy it found and hand the record to the wrong side.
    const seats = [
        {
            player: state.players.find((p) => p.id === mySeatId)!,
            seat: "me" as const,
        },
        {
            player: state.players.find((p) => p.id !== mySeatId)!,
            seat: "opp" as const,
        },
    ];
    for (let i = 0; i < seats.length; i++) {
        const { player, seat } = seats[i];
        const cardList = resolveCombatants(
            [player.battlefield],
            combat.attackedThisTurn?.[seat] ?? [],
            `${seat}'s, having attacked this turn`,
            handles
        );
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            recordAttackerDeclared(state, card);
        }
        const cardList2 = resolveCombatants(
            [player.battlefield],
            combat.blockedThisTurn?.[seat] ?? [],
            `${seat}'s, having blocked this turn`,
            handles
        );
        for (let j = 0; j < cardList2.length; j++) {
            const card = cardList2[j];
            card.hasBlockedThisTurn = true;
        }
    }
}

/**
 * CR 611.2a / 613 (issue #3488, PRD #3397) — seed the Continuous Effects
 * Registry entries a spell or ability left behind when it RESOLVED.
 *
 * These are the entries no rebuild can re-derive. A `source` entry comes back
 * from `beginApplyingStaticEffects` walking the battlefield, a `counter` entry
 * from `applyKeywordCounterGrant` over the counters `cards` already carries,
 * and a `while-source-tapped` entry from the affected permanent's own
 * `sourceTappedPTMods`. A `duration` or `indefinite` entry's spell has LEFT:
 * there is no source to walk, so without this the combat maths a captured
 * verdict is ABOUT — a resolved "+3/+3 until end of turn" — rebuilt at printed
 * values and the position posed a different question under the same name.
 *
 * PUSHED through the engine's own write path (`pushContinuousEffect`), never
 * assembled as a `ContinuousEffect` literal here: that is what gives a seeded
 * entry the same minted `ce-N` id and the same CR 613.7 layer stamp a live one
 * has. It is the standing convention of this builder (`markAttacking`,
 * `turnFaceDown`, `beginApplyingStaticEffects`), for the reason issue #1195
 * recorded: a state hand-built beside a primitive is a state the primitive's
 * invariants do not hold for.
 *
 * CR 613.7 — the stamps are RE-MINTED, so an entry lands above every source
 * stamp on the rebuilt board where live it may have sat below. That loss is
 * declared by `specFromState` rather than pinned; the reasoning is issue
 * #3459's triage decision 4 — preserving one absolute number inside a
 * renumbered space conserves nothing, and preserving the relative ORDER means
 * lowering the registry's whole ordering, which is a different and much larger
 * piece of work.
 *
 * COHERENCE is the caller's job here as everywhere else in this builder: an
 * entry naming a permanent that is not on the battlefield it names it on is a
 * THROW (`resolveCombatants`), never a silently shorter registry — a rebuild
 * missing the pump it was captured for is a different position under the same
 * label, and the verdict quiz would report it as an unexplained
 * `different-decision` far from the cause.
 */
function seedContinuousEffects(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    handles: ReadonlyMap<string, CardInstanceState>
): (ContinuousEffect | undefined)[] {
    const entries = spec.continuousEffects;
    const seeded: (ContinuousEffect | undefined)[] = [];
    if (!entries?.length) return seeded;
    const p1 = state.players.find((p) => p.id === mySeatId)!;
    const p2 = state.players.find((p) => p.id !== mySeatId)!;
    let seededLayer6 = false;
    let seededLayers2to5 = false;
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const affected: CardInstanceState[] = resolveCombatants(
            [p1.battlefield],
            entry.affected.me ?? [],
            "a continuous effect's affected permanent (me)",
            handles
        ).concat(
            resolveCombatants(
                [p2.battlefield],
                entry.affected.opp ?? [],
                "a continuous effect's affected permanent (opp)",
                handles
            )
        );
        if (affected.length === 0) continue;
        const controllerId = entry.controller === "me" ? p1.id : p2.id;
        if (entry.layer === 6) {
            // CR 613.1f — capture the pre-layer-6 keyword base BEFORE the
            // entry exists, exactly as every live producer does: after the
            // push, `staticAbilities` is a COMPOSED multiset and a base
            // captured from it would freeze this grant into the base.
            for (let j = 0; j < affected.length; j++) {
                const card = affected[j];
                ensureLayer6Base(card);
            }
            seededLayer6 = true;
        } else if (entry.layer >= 2 && entry.layer <= 5) {
            // CR 613.1b-e (issue #12830) — the pre-layer-2 base, captured
            // before the entry exists, as `seedOverlayLedgers` does.
            for (let j = 0; j < affected.length; j++) {
                ensureLayers2to5Base(affected[j]);
            }
            seededLayers2to5 = true;
        }
        const slot =
            entry.layer === 7
                ? ({ layer: 7, sublayer: entry.sublayer } as const)
                : ({ layer: entry.layer } as const);
        seeded[i] = pushContinuousEffect(state, {
            ...slot,
            affected: {
                kind: "instances",
                instanceIds: affected.map((card) => card.id),
            },
            expiry: scenarioExpiry(state, entry, controllerId, mySeatId),
            payload: entry.payload,
            characteristicDefining: entry.characteristicDefining ?? false,
        });
    }
    // CR 613.1f — `staticAbilities` is the composed multiset ~90 consult sites
    // read, and it is written by the derivation, not by the push. Without this
    // a seeded until-end-of-turn flying grant would sit in the registry and be
    // invisible to combat until the next stable transition recomputed it.
    if (seededLayer6) syncLayer6(state);
    // CR 613.1d / 613.1e — the supertypes and colours are the derivation's
    // output too (`grantedSupertypes`, `colorSet`, …).
    if (seededLayers2to5) syncLayers2to5(state);
    return seeded;
}

/**
 * CR 405.1 / 601.2 / 602.2a (issue #3513, PRD #3397) — seed the objects the
 * spec declares IN FLIGHT, bottom-up.
 *
 * DECLARED, not replayed — the decision ADR 0127 records. The alternative the
 * blade suite uses for a response window is to walk a quiet board FORWARD
 * through the engine's own move application (`cast` / `activate` setup steps,
 * ADR 0070 §4), which is right there and wrong here for the same reason
 * `seedDeclaredCombat` does not re-run `declare-attackers`: the board being
 * rebuilt is a CAPTURED one that already carries every consequence of the cast
 * — the mana gone, the card out of hand, the cast triggers already put — so
 * replaying the move would apply them a second time and build a position that
 * never existed. Inverting to the pre-cast board is not available either:
 * there is no event log, and `manaCommitted` is a bare boolean with no
 * attribution (ADR 0127 makes that argument in full, and it still stands —
 * declaring is not inverting).
 *
 * Runs LAST, after every permanent is placed and after the turn holder is
 * final: an `ability` entry clones its SOURCE permanent off the battlefield
 * (CR 608.2h — the item keeps the characteristics the ability was activated
 * with) and a target names one.
 *
 * COHERENCE is the author's, as it already is for `phase`, `passCount` and
 * `combat`: nothing here checks that the controller could have paid for the
 * spell or that the ability's cost was payable. `specFromState` only ever
 * lowers a stack a live game reached.
 */
function seedDeclaredStack(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string
): void {
    const items = spec.stack;
    if (!items || items.length === 0) return;
    const p1 = state.players.find((p) => p.id === mySeatId)!;
    const p2 = state.players.find((p) => p.id !== mySeatId)!;
    const seatPlayer = (seat: "me" | "opp"): PlayerState =>
        seat === "me" ? p1 : p2;

    /** The `nth` same-named object in `pool`, matched on PRESENTED definition
     *  id exactly as `attachedTo` and `combat` match theirs (CR 707.2 — a
     *  copy is found under the identity it presents). A miss is a THROW, never
     *  a silently shorter stack: a rebuild missing the spell the decision was
     *  ABOUT is a different position under the same label. */
    const pick = (
        pool: CardInstanceState[],
        name: string,
        nth: number,
        role: string
    ): CardInstanceState => {
        const defId = combatDefId(name);
        const matches = pool.filter(
            (card) => (card.card as { id?: string }).id === defId
        );
        const found = matches[nth];
        if (!found) {
            throw new Error(
                `buildStateFromScenario: the declared stack names "${name}" (nth ${nth}) as ${role}, but that zone holds ${matches.length} such object(s).`
            );
        }
        return found;
    };

    /** CR 400.1 (issue #3516) — ONE object a declared event names, resolved
     *  against the board just placed. A miss THROWS for the same reason
     *  `pick` does: an event naming an object the rebuild never seeded fires
     *  its trigger on a different board. */
    const resolveObjectRef = (
        ref: ScenarioObjectRef,
        index: number
    ): string => {
        if (ref.zone === "stack") {
            // CR 405.1 — the same rule an announced target obeys: an event can
            // only name an object that was ALREADY on the stack when its
            // trigger was put there. Checked at both ends, so a forward
            // reference is refused where it is written rather than diagnosed
            // later as a rebuild that threw.
            if (ref.index >= index) {
                throw new Error(
                    `buildStateFromScenario: the event of stack index ${index} names stack index ${ref.index}, which is not already on the stack — a reference points LOWER than its own index (CR 405.1).`
                );
            }
            const referenced = state.stack[ref.index];
            if (!referenced) {
                throw new Error(
                    `buildStateFromScenario: the event of stack index ${index} names stack index ${ref.index}, which the rebuild never seeded.`
                );
            }
            // The object's OWN id — an event names the spell that was cast,
            // never the CR 113.7a source pairing a TARGET records.
            return referenced.id;
        }
        const seat = seatPlayer(ref.seat);
        const pool =
            ref.zone === "battlefield"
                ? seat.battlefield
                : ref.zone === "graveyard"
                  ? seat.graveyard
                  : ref.zone === "exile"
                    ? seat.exile
                    : seat.hand;
        return pick(
            pool,
            ref.name,
            ref.nth ?? 0,
            `the ${ref.zone} object named by the event of stack index ${index}`
        ).id;
    };

    /** CR 602.2b / 608.2h — the id the rebuilt `costTapped` record names: the
     *  rebuilt card the entry declares, or — for a departed permanent the spec
     *  cannot name, whose last known values are all the resolution reads — a
     *  fresh id no object answers to, as none answers to the live one. */
    const rebuildCostTappedId = (
        declared: ScenarioCostTapped,
        index: number
    ): string => {
        if (declared.card !== undefined) {
            return resolveObjectRef(declared.card, index);
        }
        if (declared.lkiPower === undefined) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} declares a costTapped record with neither a card nor a last known power — nothing for its resolution to read.`
            );
        }
        return allocInstanceId(state);
    };

    /** CR 601.2c — ONE announced target, resolved against the items ALREADY
     *  seeded, which is why a `stack` reference may only point lower: the
     *  object it names has to exist by the time this one is announced. Shared
     *  with the event rebuild, whose `TargetSelection`-valued fields
     *  (`DAMAGE_DEALT.target`, `BECAME_TARGET.target`) take the same four
     *  shapes. */
    const resolveTarget = (
        target: ScenarioStackTarget,
        index: number
    ): TargetSelection => {
        switch (target.kind) {
            case "permanent": {
                const seat = seatPlayer(target.seat);
                const card = pick(
                    seat.battlefield,
                    target.name,
                    target.nth ?? 0,
                    `the target of stack index ${index}`
                );
                return { type: "permanent" as const, id: card.id };
            }
            case "player":
                return {
                    type: "player" as const,
                    id: seatPlayer(target.seat).id,
                };
            case "graveyard-card": {
                const seat = seatPlayer(target.seat);
                const card = pick(
                    seat.graveyard,
                    target.name,
                    target.nth ?? 0,
                    `the graveyard target of stack index ${index}`
                );
                return {
                    type: "graveyard-card" as const,
                    id: card.id,
                    playerId: seat.id,
                };
            }
            case "stack": {
                if (target.index >= index) {
                    throw new Error(
                        `buildStateFromScenario: stack index ${index} targets index ${target.index}, which is not already on the stack — a reference points LOWER than its own index (CR 405.1).`
                    );
                }
                const referenced = state.stack[target.index];
                if (!referenced) {
                    throw new Error(
                        `buildStateFromScenario: stack index ${index} targets index ${target.index}, which the rebuild never seeded.`
                    );
                }
                // CR 113.7a (issue #1562) — the engine's OWN rule for
                // what a spell target records as its source: an
                // activated ability's stack item borrows its source
                // permanent's battlefield id, a trigger's is fresh with
                // the real permanent kept separately. Writing the rule
                // rather than `referenced.id` is what keeps
                // Tishana's-Tidebinder-class effects correct, and
                // silently wrong if it were guessed.
                return {
                    type: "spell" as const,
                    id: referenced.id,
                    stackSourceId: referenced.triggerSourceId ?? referenced.id,
                };
            }
        }
    };

    /** CR 405.1 / 702.85a — the SPELL a stack-sourced trigger names, which
     *  must already be seeded BELOW it (a trigger goes on the stack above its
     *  spell), present the entry's `name`, and be a spell rather than another
     *  ability: only a spell's cast trigger functions from the stack. */
    const stackSourceSpell = (
        entry: ScenarioStackItem,
        at: number,
        index: number
    ): StackItem => {
        if (entry.sourceSeat !== undefined || entry.sourceNth !== undefined) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "trigger" naming its source both on the stack and by sourceSeat / sourceNth.`
            );
        }
        if (at >= index) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a trigger sourced from index ${at}, which is not already on the stack — a reference points LOWER than its own index (CR 405.1).`
            );
        }
        const spell = state.stack[at];
        if (
            !spell ||
            spell.abilityId !== undefined ||
            spell.triggeredAbilityId !== undefined ||
            keywordTriggerOf(spell) !== undefined
        ) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a trigger sourced from index ${at}, which is not a spell (CR 702.85a — a cast trigger's source is its spell).`
            );
        }
        if (presentedName(spell) !== entry.name) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "${entry.name}" trigger sourced from index ${at}, which is "${presentedName(spell)}".`
            );
        }
        return spell;
    };

    /** CR 603.10a / 608.2h — the departed CARD a leaves-the-battlefield
     *  trigger, or an ability or trigger whose source left after it went on
     *  the stack, is sourced from, in a graveyard or in exile. A face-down
     *  exiled card has no name to be found by (CR 406.3), so it is refused
     *  rather than matched on what it hides. */
    const departedSource = (
        entry: ScenarioStackItem,
        source: ScenarioDepartedSource,
        index: number
    ): CardInstanceState => {
        if (entry.sourceSeat !== undefined || entry.sourceNth !== undefined) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "${entry.kind}" naming its source both in ${source.zone} and by sourceSeat / sourceNth.`
            );
        }
        const seat = seatPlayer(source.seat);
        const card = pick(
            source.zone === "graveyard" ? seat.graveyard : seat.exile,
            entry.name,
            source.nth ?? 0,
            `the ${source.zone} source of stack index ${index}`
        );
        if (isFaceDownExile(card)) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a ${entry.kind} sourced from a FACE-DOWN exiled card (CR 406.3), which has no name the spec can source it by.`
            );
        }
        return card;
    };

    /** CR 608.2h — what a departed-source entry's item is cloned or spread
     *  from: the permanent as it last existed (`departedSourceImage`) when the
     *  entry declares last known information — the source left after the
     *  object went on the stack — else the card itself (a sacrifice paid as
     *  the cost, a dies trigger). */
    const departedCloneSource = (
        entry: ScenarioStackItem,
        source: ScenarioDepartedSource,
        index: number
    ): CardInstanceState => {
        const card = departedSource(entry, source, index);
        return entry.sourceLki
            ? departedSourceImage(card, entry.sourceLki)
            : card;
    };

    const base = state.stack.length;
    items.forEach((entry, index) => {
        const casterId = seatPlayer(entry.controller).id;
        // CR 601.2a / 601.2b — an ability or a trigger is not CAST, so it has
        // no Cast Provenance and no cast mode; no branch below would stamp
        // either, and dropping it silently rebuilds a different position.
        if (
            entry.kind !== "spell" &&
            (entry.castFromZone !== undefined ||
                entry.castExiled !== undefined ||
                (entry.additionalSacrificeSnapshot !== undefined &&
                    entry.kind !== "ability" &&
                    !snapshotRidesTrigger(entry)) ||
                entry.kickerPayments !== undefined ||
                entry.unkickedCostPayments !== undefined ||
                entry.grantedFlashback !== undefined ||
                SCENARIO_CAST_MODE_FLAGS.some((f) => entry[f] !== undefined) ||
                SCENARIO_SPELL_DEPARTURE_FLAGS.some(
                    (f) => entry[f] !== undefined
                ) ||
                hasCastRider(entry))
        ) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "${entry.kind}" declaring a cast fact (castFromZone, a cast-mode flag, a stack-departure record, a cast rider, a cost-payment record or a Kicker payment record) — only a spell is cast, only an ability carries the cost snapshot its activation paid, and only a trigger sourced from a card in a zone carries the one its source spread.`
            );
        }
        // CR 700.2a / 601.2h — an engine-owned keyword trigger has no modes and
        // paid no cost; its builder would drop either silently.
        if (
            entry.kind === "keywordTrigger" &&
            (entry.chosenModeIds !== undefined ||
                entry.modeTargetCounts !== undefined ||
                entry.notedManaSpent !== undefined)
        ) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "keywordTrigger" declaring chosen modes or mana spent — its builder carries neither.`
            );
        }
        // CR 700.2a / 601.2h — announced as the object went on the stack, so
        // written AFTER each builder below, over whatever it spread or
        // stripped.
        const announced = announcedRecord(entry);
        const targets: TargetSelection[] | undefined = entry.targets?.map(
            (target) => resolveTarget(target, index)
        );

        // CR 608.2h — last known information is a DEPARTED source's; on any
        // other entry the rebuild would stamp a snapshot of nothing.
        if (
            entry.sourceLki !== undefined &&
            (entry.source === undefined || entry.source.zone === "stack")
        ) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} declares sourceLki without a departed source in a graveyard or in exile.`
            );
        }
        // CR 602.2b — only an activation taps a permanent to pay its cost.
        if (entry.kind !== "ability" && entry.costTapped !== undefined) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "${entry.kind}" declaring costTapped — only an activated ability's cost taps a permanent.`
            );
        }

        if (entry.kind === "ability") {
            if (!entry.abilityId) {
                throw new Error(
                    `buildStateFromScenario: stack index ${index} is an "ability" with no abilityId.`
                );
            }
            if (entry.source?.zone === "stack") {
                throw new Error(
                    `buildStateFromScenario: stack index ${index} is an "ability" sourced from the stack — only a cast trigger functions from there (CR 702.85a).`
                );
            }
            // CR 608.2h — a departed source is the card in its new zone, or
            // the permanent it last was (`departedCloneSource`).
            const source =
                entry.source !== undefined
                    ? departedCloneSource(entry, entry.source, index)
                    : pick(
                          seatPlayer(entry.sourceSeat ?? entry.controller)
                              .battlefield,
                          entry.name,
                          entry.sourceNth ?? 0,
                          `the source of stack index ${index}`
                      );
            // The engine's own commit primitive, never a hand-built item: it is
            // what makes the item a CLONE of the source that keeps its `id`
            // (CR 113.7a), and a literal here would drift from it silently.
            const item: StackItem = {
                ...buildActivatedAbilityStackItem(source, {
                    castById: casterId,
                    // ADR 0114 — a stored spec keeps the id it was written
                    // with; a retirement may since have renamed it.
                    abilityId: currentAbilityId(entry.abilityId),
                    ...(targets !== undefined ? { targets } : {}),
                    ...(entry.x !== undefined ? { chosenX: entry.x } : {}),
                    ...(entry.costTapped !== undefined
                        ? {
                              costTappedId: rebuildCostTappedId(
                                  entry.costTapped,
                                  index
                              ),
                          }
                        : {}),
                }),
                ...(entry.castOffSorceryTiming
                    ? { castOffSorceryTiming: true }
                    : {}),
                ...announced,
            };
            // CR 118.8 / 608.2h — the cost snapshot is the ENTRY's, never the
            // clone's: the item the live activation built held exactly what
            // the entry declares (the one its cost paid, or the one it cloned
            // from a source still holding its spell's), and the rebuilt source
            // may hold another or none.
            delete item.additionalSacrificeSnapshot;
            if (entry.additionalSacrificeSnapshot) {
                item.additionalSacrificeSnapshot = rebuildCostSnapshot(
                    entry.additionalSacrificeSnapshot,
                    (ref) => resolveObjectRef(ref, index)
                );
            }
            // CR 608.2h — the tapped permanent's last known power and
            // toughness once it has left, read in place of the live object.
            if (entry.costTapped?.lkiPower !== undefined) {
                item.costTapped = {
                    id: item.costTapped!.id,
                    lkiPower: entry.costTapped.lkiPower,
                    ...(entry.costTapped.lkiToughness !== undefined
                        ? { lkiToughness: entry.costTapped.lkiToughness }
                        : {}),
                };
            }
            // CR 608.2h — the departed source's last known information.
            if (entry.sourceLki) stampSourceLki(item, source, entry.sourceLki);
            state.stack.push(item);
            return;
        }

        if (entry.kind === "trigger") {
            if (!entry.abilityId || !entry.event) {
                throw new Error(
                    `buildStateFromScenario: stack index ${index} is a "trigger" with no ${entry.abilityId ? "event" : "abilityId"}.`
                );
            }
            // CR 603.2 — the event is rebuilt BEFORE the item, because the
            // item carries it: an id in it is resolved against the board and
            // the stack as they now stand.
            const event = rebuildTriggerEvent(entry.event, {
                object: (ref) => resolveObjectRef(ref, index),
                player: (seat) => seatPlayer(seat).id,
                target: (target) => resolveTarget(target, index),
            });
            if (entry.source?.zone === "stack") {
                // CR 702.85a — a cast trigger whose source is its
                // own SPELL, already seeded below it on the rebuilt stack.
                const spell = stackSourceSpell(
                    entry,
                    entry.source.index,
                    index
                );
                state.stack.push({
                    ...buildSelfCastTriggerItem(
                        spell,
                        currentAbilityId(entry.abilityId),
                        event,
                        allocInstanceId(state)
                    ),
                    castById: casterId,
                    ...(targets !== undefined ? { targets } : {}),
                    ...(entry.x !== undefined ? { chosenX: entry.x } : {}),
                    ...(entry.castOffSorceryTiming
                        ? { castOffSorceryTiming: true }
                        : {}),
                    ...announced,
                });
                return;
            }
            // CR 603.10a — a departed source is the card in its new zone, and
            // the item spreads it exactly as the engine's own collection did:
            // the rebuilt card carries the last known information its entry
            // lowered (`countersAtLeave`, CR 608.2h), so the item does too.
            const source =
                entry.source !== undefined
                    ? departedCloneSource(entry, entry.source, index)
                    : pick(
                          seatPlayer(entry.sourceSeat ?? entry.controller)
                              .battlefield,
                          entry.name,
                          entry.sourceNth ?? 0,
                          `the source of stack index ${index}`
                      );
            // The engine's own trigger primitive, never a hand-built item —
            // the same argument the activated branch makes above: CR 113.7a's
            // fresh id with `triggerSourceId` pinned to the source, the
            // CR 603.3c/d stale-spread strips, and the CR 701.27g transform
            // stamp all come from `buildTriggerItem` rather than a literal
            // here that drifts from it.
            state.stack.push({
                ...buildTriggerItem(
                    state,
                    source,
                    currentAbilityId(entry.abilityId),
                    [event]
                ),
                // CR 603.3a — the ability's controller. Equal to the source's
                // controller in every shipped case, and declared rather than
                // re-derived for the same reason a spell's `controller` is.
                castById: casterId,
                // CR 603.3d — announced as the ability went on the stack, so
                // they are written AFTER the primitive strips the source's.
                ...(targets !== undefined ? { targets } : {}),
                ...(entry.x !== undefined ? { chosenX: entry.x } : {}),
                // CR 601.2 / 117.1a — the item spreads its SOURCE, so a
                // permanent carrying the announcement-time snapshot hands it
                // to its trigger. Lowered for every kind, so rebuilt for
                // every kind.
                ...(entry.castOffSorceryTiming
                    ? { castOffSorceryTiming: true }
                    : {}),
                // CR 118.8 / 608.2h — the cost snapshot the live item spread
                // from the permanent its spell became; the rebuilt source
                // carries none (`snapshotRidesTrigger`), so it is stamped
                // here, where the trigger's resolution reads it.
                ...(entry.additionalSacrificeSnapshot
                    ? {
                          additionalSacrificeSnapshot: rebuildCostSnapshot(
                              entry.additionalSacrificeSnapshot,
                              (ref) => resolveObjectRef(ref, index)
                          ),
                      }
                    : {}),
                ...announced,
            });
            // CR 608.2h — the departed source's last known information.
            if (entry.sourceLki) {
                stampSourceLki(
                    state.stack[state.stack.length - 1],
                    source,
                    entry.sourceLki
                );
            }
            return;
        }

        if (entry.kind === "keywordTrigger") {
            const { keyword, subject: ref } = entry;
            if (!keyword || !ref) {
                throw new Error(
                    `buildStateFromScenario: stack index ${index} is a "keywordTrigger" with no ${keyword ? "subject" : "keyword"}.`
                );
            }
            const zone = KEYWORD_TRIGGER_SUBJECT_ZONE[keyword];
            if (ref.zone === "stack" || ref.zone !== zone) {
                throw new Error(
                    `buildStateFromScenario: stack index ${index} is a ${keyword} trigger whose subject is declared in "${ref.zone}" — its resolution looks for the card in ${zone}.`
                );
            }
            const seat = seatPlayer(ref.seat);
            const subject = pick(
                zone === "exile" ? seat.exile : seat.battlefield,
                ref.name,
                ref.nth ?? 0,
                `the subject of stack index ${index}`
            );
            // The engine's own builders, never a hand-built item — the
            // argument both branches above make. Each stamps its marker with
            // the REBUILT subject's instance id, which is the whole of what
            // the item carries.
            switch (keyword) {
                case "rebound":
                    state.stack.push(
                        buildReboundReflexiveTrigger(state, subject, casterId)
                    );
                    break;
                case "madness":
                    state.stack.push(
                        buildMadnessReflexiveTrigger(state, subject, casterId)
                    );
                    break;
                case "warp":
                    // CR 702.185a — the item presents the card the warp SPELL
                    // was (the scheduled instance's `sourceCardId`), which the
                    // entry's own `name` carries; the permanent may present
                    // something else by now (CR 707.2).
                    state.stack.push(
                        buildWarpExileTrigger(
                            state,
                            combatDefId(entry.name),
                            subject.id,
                            casterId,
                            // CR 702.109a — a dashed subject's item is the
                            // Dash return (same marker, same resolution).
                            subject.dashed
                                ? DASH_RETURN_TRIGGER_ID
                                : WARP_EXILE_TRIGGER_ID
                        )
                    );
                    break;
            }
            return;
        }

        if (entry.abilityId !== undefined) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} is a "spell" carrying an abilityId — a spell has no activated ability to name.`
            );
        }
        const def = getCardByName(entry.name);
        // CR 712.6e (issue #4767) — a modal back face is a spell on the stack
        // only if it was CAST as that face (CR 712.8b, `castAsModalBack`,
        // issue #7200). A stack item built from the twin would carry no
        // `transformedFrom` — an object no live game produces — so it stays
        // refused until a catalogue card with a castable back face ships and
        // can pin this branch routing through that stamp: every shipped back
        // face today is a land, played (CR 712.9) and never cast.
        if (modalBackFaceParentId(def.id)) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} names the modal back face "${entry.name}" — a spec cannot put a back face on the stack yet.`
            );
        }
        // A FRESH instance, deliberately: the card is on the stack, in no
        // player's zone, and `cards` is not searched for it. A same-named entry
        // in `cards` is therefore a SECOND object — the opponent holding a
        // second Lightning Bolt while the first is in flight, which is an
        // ordinary position and one `specFromState` produces verbatim.
        const spell: StackItem = {
            id: allocInstanceId(state),
            card: { id: def.id },
            types: def.types,
            subtypes: def.subtypes ?? [],
            power: def.power,
            toughness: def.toughness,
            staticAbilities: def.staticAbilities ?? [],
            controllerId: casterId,
            ownerId: casterId,
            zone: "stack",
            isTapped: false,
            isSummoningSick: false,
            castById: casterId,
            ...(targets !== undefined ? { targets } : {}),
            ...(entry.x !== undefined ? { chosenX: entry.x } : {}),
            ...(entry.castOffSorceryTiming
                ? { castOffSorceryTiming: true }
                : {}),
            // CR 601.2a — stamped as every cast commit stamps it; the spec
            // omits the ordinary hand case.
            castFromZone: entry.castFromZone ?? "hand",
            // CR 601.2b (issue #10405) — the flag-shaped cast-mode markers,
            // stamped as `commitCast` stamps them, so the resolution reads the
            // same cast mode the live game did.
            ...castModeFlagsOf(entry),
            // CR 702.34a / 702.133a / 614.1a — the stack-departure records, so
            // the spell leaves the stack for the zone the live one would.
            ...departureFlagsOf(entry),
            // CR 702.34a — the flashback cost an effect gave the card.
            ...(entry.grantedFlashback
                ? { grantedFlashback: structuredClone(entry.grantedFlashback) }
                : {}),
            // CR 607.2q / 118.8 — the cost-payment record, stamped with the
            // REBUILT instances, so the resolution counts the same exiled
            // cards and reads the same last-known victim as the live game.
            ...(entry.castExiled && entry.castExiled.length > 0
                ? {
                      castExiledCardIds: entry.castExiled.map(
                          (ref) =>
                              pick(
                                  seatPlayer(ref.seat).exile,
                                  ref.name,
                                  ref.nth ?? 0,
                                  `a card exiled to pay the cost of stack index ${index}`
                              ).id
                      ),
                  }
                : {}),
            ...(entry.additionalSacrificeSnapshot
                ? {
                      additionalSacrificeSnapshot: rebuildCostSnapshot(
                          entry.additionalSacrificeSnapshot,
                          (ref) => resolveObjectRef(ref, index)
                      ),
                  }
                : {}),
            // CR 702.33 — the Kicker payment records, as the cast commit's
            // partition wrote them (`additionalCostPaymentSnapshot`).
            ...(entry.kickerPayments
                ? { kickerPayments: { ...entry.kickerPayments } }
                : {}),
            ...(entry.unkickedCostPayments
                ? { unkickedCostPayments: { ...entry.unkickedCostPayments } }
                : {}),
            ...rebuildCastRiders(entry, index, targets, seatPlayer),
            ...announced,
        };
        // CR 113.6c (issue #3278) — a card that declares off-battlefield
        // characteristics IS them everywhere except the battlefield, the stack
        // included (Grist, the Hunger Tide is a 1/1 Insect creature spell).
        // The live cast gets them for free: the card was already materialised
        // in hand and `removeFromZone` spreads it. This one is built from the
        // printed definition, and `refreshOffBattlefieldCharacteristics` walks
        // the four PLAYER zones, never the stack — so without this line a Grist
        // on the stack rebuilds as a bare Planeswalker with no P/T, and the
        // counter-target-creature-spell answer the live position offered is
        // simply not in the rebuilt candidate list. `types` / `subtypes` /
        // `power` / `toughness` are all allowlisted, so nothing would have
        // reported it.
        applyZoneCharacteristics(spell);
        state.stack.push(spell);
    });

    // CR 608.2 (issue #5525) — the resolution checkpoint, seeded onto
    // the item it was declared on once EVERY item is placed, because a
    // collected answer may name any object on the board or lower on the
    // stack — and, for a spell's implicit `$source`, the item itself. The
    // resume (`resumeDeclaredResolution`) runs after the whole board is built.
    items.forEach((entry, index) => {
        if (entry.resolution === undefined) return;
        if (index !== items.length - 1) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} declares a resolution checkpoint but is not the top of the stack — only the top object resolves (CR 608.1).`
            );
        }
        const item = state.stack[base + index];
        item.resolutionStep = entry.resolution.step;
        // CR 608.2 — a trigger partway through resolving has already
        // been tallied: the count rides on its source card's entry, seeded
        // above, so the resume must not record it a second time.
        if (entry.kind === "trigger") item.abilityResolutionRecorded = true;
        const collected = rebuildCollectedChoices(entry.resolution, {
            object: (ref) =>
                ref.zone === "stack" && ref.index === index
                    ? item.id
                    : resolveObjectRef(ref, index),
            player: (seat) => seatPlayer(seat).id,
        });
        if (collected) item.collectedChoices = collected;
    });
}

/**
 * CR 608.2 (issue #5525) — RESUME the declared resolution: the checkpointed
 * step re-runs against the rebuilt board and, reading no answer of its own in
 * `collectedChoices`, re-raises the Pending Choice the live position was
 * suspended on — the same candidate list, on reassigned ids. The choice is
 * regenerated by the engine's own resume path rather than declared, so there
 * is no second schema for it to drift from.
 *
 * FAIL-CLOSED: a checkpoint that resolves through instead of suspending (the
 * step found nothing to ask — a hand the rebuild could not fill, a pick that
 * is now barred) is a different position under the same spec, and throws.
 * Priority then belongs to the chooser, as `handPriorityOn` would set it.
 */
function resumeDeclaredResolution(state: GameState, spec: ScenarioSpec): void {
    const declared = spec.stack?.[spec.stack.length - 1]?.resolution;
    if (!declared) return;
    const index = state.stack.length - 1;
    const resolved = resolveTopOfStack(state);
    const raised = state.pendingChoices ?? [];
    if (resolved !== null || raised.length === 0) {
        throw new Error(
            `buildStateFromScenario: the resolution checkpoint declared on stack index ${index} (step ${declared.step}) did not re-suspend on a Pending Choice — the checkpointed step found nothing to ask on the rebuilt board (CR 608.2).`
        );
    }
    state.priorityPlayerId = raised[0].playerId;
}

/** CR 603.3d / 601.2c — a declared trigger target announcement, raised on the
 *  finished board through the engine's own sweep, so the prompt (its filters,
 *  its count, a forced pick seeded into a later group) is re-derived from the
 *  rebuilt item exactly as it was derived live. A declaration the sweep does
 *  not answer with a trigger's announcement is a spec that describes no
 *  reachable position, and throws. */
function raiseDeclaredTriggerTargetAnnouncement(
    state: GameState,
    spec: ScenarioSpec
): void {
    if (!spec.triggerTargetAnnouncement) return;
    if (spec.stack?.[spec.stack.length - 1]?.resolution) {
        throw new Error(
            "buildStateFromScenario: a trigger target announcement is declared beside a resolution checkpoint — an object cannot be resolving while a trigger is still being announced (CR 603.3d, CR 608.2)."
        );
    }
    if (
        !raiseTriggerTargetSelection(state) ||
        state.pendingTarget?.kind !== "trigger"
    ) {
        throw new Error(
            "buildStateFromScenario: a trigger target announcement is declared, but no triggered ability on the rebuilt stack owes a target choice (CR 603.3d)."
        );
    }
    // The sweep parks priority on the chooser and resets the pass count,
    // exactly as it did live, where the lowering read both off.
}

/** What {@link lowerLandEntry} hands {@link lowerStack}: the Pending Choice
 *  the declared entry carries, or why an entry choice could not be declared
 *  (the shape, in words). Both absent: no land entry is in progress. */
type LoweredLandEntry = { carried?: PendingChoice; refusal?: string };

/**
 * CR 305.1 / 614.12a / 614.12 (issue #15033) — a land entry in progress whose
 * own choice is the one awaiting input, lowered into `spec.landEntry`. Playing
 * a land uses no stack and its "as it enters" choices are made before it
 * enters, so the choice has no stack object to checkpoint: the spec declares
 * the entry instead and the rebuild replays it (`replayDeclaredLandEntry`).
 *
 * Two shapes are declared:
 *  - a land PLAYED with an empty stack and parked on its as-enters choices,
 *    none answered yet (`stagedEntries`, origin `"play"`): the card is off
 *    every zone, so it is lowered into the zone it was played from, where
 *    the replay picks it up;
 *  - a stackless `land-entry-tapped` payment: a land played with an empty
 *    stack and still in its source zone, its as-enters answers carried on
 *    the choice, or a land an effect put onto the battlefield.
 *
 * Every other shape — a land played from the top of the library, a play
 * inside a resolution, several entries at once, an entry partway through its
 * as-enters choices, any entry that is not a played land's — refuses by name:
 * a parked entry as `stagedEntries`, and its choice as a `pendingChoices`
 * blocker whose item names the shape.
 */
function lowerLandEntry(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    notCaptured: UncapturedField[],
    seatOf: (playerId: string) => "me" | "opp",
    handles: ReadonlyMap<string, string>
): LoweredLandEntry {
    const pending = state.pendingChoices ?? [];
    const staged = state.stagedEntries ?? [];
    const head = pending[0];
    const payment = head !== undefined && isStacklessLandEntryPay(head);
    if (staged.length === 0 && !payment) return {};
    const refuse = (shape: string): LoweredLandEntry => {
        if (staged.length > 0) {
            dropped.push(`stagedEntries: ${shape} — not lowered`);
            notCaptured.push({ where: "game state", field: "stagedEntries" });
        }
        return { refusal: shape };
    };
    if (pending.length !== 1) {
        return refuse(
            `${pending.length} choices awaiting input around an entry (only one land's own choice is declared)`
        );
    }
    if (staged.length > 1) {
        return refuse(`${staged.length} entries parked at once`);
    }
    if (staged.length === 1) {
        return lowerParkedLandPlay(
            state,
            spec,
            seatOf,
            handles,
            dropped,
            notCaptured,
            head,
            refuse
        );
    }
    return lowerLandEntryPayment(state, spec, seatOf, head, refuse);
}

/** CR 614.12a — the parked half of {@link lowerLandEntry}: a played land on
 *  its as-enters choices. */
function lowerParkedLandPlay(
    state: GameState,
    spec: ScenarioSpec,
    seatOf: (playerId: string) => "me" | "opp",
    handles: ReadonlyMap<string, string>,
    dropped: string[],
    notCaptured: UncapturedField[],
    head: PendingChoice,
    refuse: (shape: string) => LoweredLandEntry
): LoweredLandEntry {
    const entry = state.stagedEntries![0];
    const play = entry.playEntry;
    if (entry.origin !== "play" || !play) {
        return refuse(
            `a ${entry.origin} entry's as-enters choice (only a played land's is declared)`
        );
    }
    if (head.asEntersCardId !== entry.card.id) {
        return refuse(
            "a parked land whose choice is not the one awaiting input"
        );
    }
    if (state.stack.length > 0) {
        return refuse(
            "a land played inside a resolution, with objects on the stack"
        );
    }
    if (play.sourceZone === "library-top") {
        return refuse(
            "a land played from the top of the library, which no spec places by name"
        );
    }
    const face = play.face ?? "front";
    const declared = playLandFaceDefinition(entry.card, face)?.entersWith
        ?.asEnters;
    if (
        declared === undefined ||
        entry.owed.length !== declared.length ||
        entry.awaitingOrderAnswer !== undefined
    ) {
        return refuse("a played land partway through its as-enters choices");
    }
    if (
        entry.copyLinkedTrigger ||
        entry.tokenEntry ||
        entry.authoredEntry ||
        entry.entryCounters ||
        entry.enteredFromGraveyard
    ) {
        return refuse("a played land carrying an entry rider");
    }
    const card = entry.card;
    if (
        card.faceDown ||
        (card.card as { id?: string }).id === PLACEHOLDER_CARD_ID
    ) {
        return refuse("a played land whose identity the state does not carry");
    }
    const holder = state.players.find((p) => p.id === play.sourcePlayerId);
    if (!holder) return refuse("a played land from no seat's zone");
    const zone = play.sourceZone;
    const seat = seatOf(holder.id);
    const lowered = lowerCard(
        state,
        holder,
        card,
        zone,
        seat,
        dropped,
        notCaptured,
        handles
    );
    // Placed AFTER every same-zone card of the seat, so its `nth` among the
    // same-named is their count; a hand marked "last drawn" keeps its marked
    // card last (`markLastDrawn` reads the last hand entry of `me`).
    const sameZone = (c: ScenarioCard) =>
        c.owner === seat && (c.zone ?? "battlefield") === zone;
    let at = spec.cards.length;
    for (let i = spec.cards.length - 1; i >= 0; i--) {
        if (sameZone(spec.cards[i])) {
            at = i + 1;
            break;
        }
    }
    if (spec.markLastDrawn && seat === "me" && zone === "hand") {
        at -= 1;
        // Ahead of a same-named last-drawn card, the land would take its
        // `nth` and shift every reference already naming it.
        if (spec.cards[at]?.name === lowered.name) {
            return refuse(
                "a played land beside a same-named card marked last drawn"
            );
        }
    }
    spec.cards.splice(at, 0, lowered);
    const nth = spec.cards
        .slice(0, at)
        .filter((c) => sameZone(c) && c.name === lowered.name).length;
    spec.landEntry = {
        land: {
            zone,
            name: lowered.name,
            seat,
            ...(nth > 0 ? { nth } : {}),
        },
        player: seatOf(entry.controllerId),
        awaiting: "as-enters",
        ...(face === "back" ? { face: "back" as const } : {}),
    };
    return { carried: head };
}

/** CR 614.12 — the payment half of {@link lowerLandEntry}. */
function lowerLandEntryPayment(
    state: GameState,
    spec: ScenarioSpec,
    seatOf: (playerId: string) => "me" | "opp",
    head: PendingChoice,
    refuse: (shape: string) => LoweredLandEntry
): LoweredLandEntry {
    const zone = head.landSourceZone;
    if (zone === undefined || head.landInstanceId === undefined) {
        return refuse("a land-entry payment that records no zone");
    }
    if (zone === "library-top") {
        return refuse(
            "a land played from the top of the library, which no spec places by name"
        );
    }
    if (zone !== "battlefield" && state.stack.length > 0) {
        return refuse(
            "a land played inside a resolution, with objects on the stack"
        );
    }
    const ref = lowerZoneObjectRef(state, head.landInstanceId, seatOf);
    const expected = zone === "battlefield" ? "battlefield" : zone;
    if (ref === undefined || ref === "absent" || ref.zone !== expected) {
        return refuse("a land-entry payment whose land the spec cannot place");
    }
    const answers = lowerLandEntryAnswers(head.landEntryAnswers, seatOf);
    if (answers === "unplaceable") {
        return refuse(
            "a land-entry payment carrying an as-enters answer the spec cannot name (a host or a copy)"
        );
    }
    spec.landEntry = {
        land: ref,
        player: seatOf(head.playerId),
        awaiting: "entry-payment",
        ...(head.landEntryFace === "back" ? { face: "back" as const } : {}),
        ...(answers ? { answers } : {}),
    };
    return { carried: head };
}

/** CR 614.1c — the as-enters answers a payment carries, by seat; a host or a
 *  copy the spec has no words for is `"unplaceable"`. */
function lowerLandEntryAnswers(
    answers: StagedEntryAnswers | undefined,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioLandEntryAnswers | undefined | "unplaceable" {
    if (!answers) return undefined;
    if (
        answers.attachedTo !== undefined ||
        answers.copy.colorOverride !== undefined ||
        answers.copy.grantedTriggeredAbilities !== undefined
    ) {
        return "unplaceable";
    }
    const out: ScenarioLandEntryAnswers = {};
    if (answers.chosenSubtypes)
        out.chosenSubtypes = [...answers.chosenSubtypes];
    if (answers.chosenName !== undefined) out.chosenName = answers.chosenName;
    if (answers.chosenPlayerId !== undefined) {
        out.chosenPlayer = seatOf(answers.chosenPlayerId);
    }
    if (answers.entersTapped) out.entersTapped = true;
    if (answers.acceptedEntryCounters) {
        out.acceptedEntryCounters = { ...answers.acceptedEntryCounters };
    }
    if (answers.declinedEntryKeywords) {
        out.declinedEntryKeywords = [...answers.declinedEntryKeywords];
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * CR 305.1 / 614.12a / 614.12 (issue #15033) — a declared land entry,
 * replayed LAST on the finished board through the engine's own play-land
 * transition (or, for a land an effect put onto the battlefield, its own
 * pay-choice enqueue), so the choice regenerates from the rebuilt card: its
 * candidates, its prompt, its chooser. FAIL-CLOSED: a replay that raises no
 * choice, or another one, is a spec that describes no reachable position,
 * and throws.
 */
function replayDeclaredLandEntry(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string
): void {
    const declared = spec.landEntry;
    if (!declared) return;
    const fail = (why: string): never => {
        throw new Error(
            `buildStateFromScenario: the declared land entry of "${declared.land.name}" ${why} (CR 305.1 / 614.12a).`
        );
    };
    if ((state.pendingChoices?.length ?? 0) > 0 || state.pendingTarget) {
        fail("is declared beside another open choice");
    }
    const seatId = (seat: "me" | "opp") =>
        seat === "me"
            ? mySeatId
            : state.players.find((p) => p.id !== mySeatId)!.id;
    const player = state.players.find((p) => p.id === seatId(declared.player))!;
    const card = resolveScenarioZoneRef(
        state,
        declared.land,
        mySeatId,
        "landEntry.land"
    );
    if (declared.land.zone === "battlefield") {
        if (declared.awaiting !== "entry-payment") {
            fail(
                "names a land on the battlefield awaiting its as-enters choices"
            );
        }
        reraiseEffectLandEntryChoice(state, player.id, card);
    } else {
        if (state.stack.length > 0) {
            fail(
                "is declared beside a non-empty stack, where no land is played"
            );
        }
        replayLandPlay(
            state,
            player,
            card.id,
            declared.land.zone,
            declared.face ?? "front",
            landEntryAnswersFromSpec(declared, seatId)
        );
    }
    const raised = state.pendingChoices ?? [];
    const head = raised[0];
    const matches =
        raised.length === 1 &&
        head.playerId === player.id &&
        (declared.awaiting === "as-enters"
            ? head.asEntersCardId === card.id
            : head.kind === "land-entry-tapped" &&
              head.landInstanceId === card.id);
    if (!matches) {
        fail(
            `raised ${
                raised.length === 0
                    ? "no choice"
                    : `a different choice (${head.kind})`
            } on replay, not its ${declared.awaiting} choice`
        );
    }
    state.priorityPlayerId = head.playerId;
}

/** The engine's answers record a declared entry replays with — undefined
 *  when it declares none. */
function landEntryAnswersFromSpec(
    declared: ScenarioLandEntry,
    seatId: (seat: "me" | "opp") => string
): StagedEntryAnswers | undefined {
    const a = declared.answers;
    if (!a) return undefined;
    return {
        ...(a.chosenSubtypes ? { chosenSubtypes: [...a.chosenSubtypes] } : {}),
        ...(a.chosenName !== undefined ? { chosenName: a.chosenName } : {}),
        ...(a.chosenPlayer ? { chosenPlayerId: seatId(a.chosenPlayer) } : {}),
        ...(a.entersTapped ? { entersTapped: true } : {}),
        ...(a.acceptedEntryCounters
            ? { acceptedEntryCounters: { ...a.acceptedEntryCounters } }
            : {}),
        ...(a.declinedEntryKeywords
            ? { declinedEntryKeywords: [...a.declinedEntryKeywords] }
            : {}),
        copy: {},
    };
}

/** CR 603.3d / 601.2c — the half of a target selection a spec can declare: a
 *  TRIGGER announcing its targets on the lowered stack, with no pick made yet.
 *  The rebuild re-raises it from the item (`raiseDeclaredTriggerTargetAnnouncement`),
 *  so nothing of the prompt itself is lowered. Any other selection — a spell's
 *  or an ability's (its object is not on the stack yet, CR 601.2c), a copy's
 *  retarget, one partway through its picks — stays a dropped note: the rebuild
 *  then has no selection pending, which `lowerDecision` refuses by candidate
 *  list. */
function lowerTriggerTargetAnnouncement(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[]
): void {
    const pending = state.pendingTarget;
    if (!pending) return;
    const announcing =
        pending.kind === "trigger" &&
        spec.stack !== undefined &&
        state.stack.some(
            (item) =>
                item.id === pending.cardInstanceId && item.targets === undefined
        ) &&
        (pending.priorSelected?.length ?? 0) === 0 &&
        pending.selected.length === 0;
    if (announcing) {
        spec.triggerTargetAnnouncement = true;
        return;
    }
    dropped.push(
        `pendingTarget: a target selection is mid-flight — not lowered`
    );
}

/** CR 611.2a — the expiry one lowered entry rebuilds with. An absent
 *  `duration` is "if no duration is stated, it lasts until the end of the
 *  game" (the `indefinite` expiry), the same reading an omitted `duration`
 *  already gets in the engine's own animate primitive (CR 611.2a).
 *
 *  `controllerId` rides on BOTH variants, and on no other: the controller of a
 *  continuous effect from a resolving spell is fixed when the effect is
 *  created (CR 611.2c) and the spell is gone, so it is stored rather than read
 *  off a live source. */
function scenarioExpiry(
    state: GameState,
    entry: ScenarioContinuousEffect,
    controllerId: string,
    mySeatId: string
): ContinuousEffectExpiry {
    if (!entry.duration) return { kind: "indefinite", controllerId };
    const duration: Duration = { phase: entry.duration.phase };
    if (entry.duration.skip !== undefined) duration.skip = entry.duration.skip;
    if (entry.duration.player !== undefined) {
        // Seats, never stored player ids: every rebuild reassigns them.
        duration.playerId =
            entry.duration.player === "me"
                ? mySeatId
                : state.players.find((p) => p.id !== mySeatId)!.id;
    }
    return { kind: "duration", duration, controllerId };
}

// ---- specFromState — lower a live position into a ScenarioSpec (#2148) ----
//
// The inverse of `buildStateFromScenario` above, kept in the SAME file so the
// two can't drift apart. `dropped[]` is the feature, not decoration: a
// `ScenarioSpec` can express only what the table in `buildStateFromScenario`
// consumes (battlefield/hand/graveyard/exile placement, tapped, counters,
// attachments, damage, phase, turn, the turn holder / priority holder / pass
// count, poison/life/experience, lands already played, the spells-cast
// tallies and the storm count, the retrospective per-turn tallies — damage
// taken, life gained, deaths, whether anyone attacked, each ability's
// resolutions — one companion slot). Everything else a live
// `GameState` can hold — the stack, a mid-flight payment, combat beyond an empty DECLARE_ATTACKERS seed,
// delayed triggers, a per-card continuous effect the spec has no field for —
// is reported here rather than silently discarded, so a caller never mistakes
// a lossy capture for a complete one.

/** Options for {@link specFromState}. */
export type SpecFromStateOptions = {
    /** Which live `state.players[].id` becomes `"me"` in the lowered spec.
     *  Within a `ScenarioSpec`, `"me"` ALWAYS names that chosen seat — the
     *  vocabulary `seatPlayerId` (`gre/ai/blade/matcher.ts`) and every blade
     *  helper built on it read positionally — but the CHOICE of which live
     *  id fills that role has no general relationship to `state.players[]`'s
     *  own order (issue #3786): get this wrong and every card in the
     *  capture comes out mirrored to the wrong side. */
    mySeatId: string;
};

export type SpecFromStateResult = {
    spec: ScenarioSpec;
    /** Every fact about `state` this lowering could NOT express, in
     *  human-readable form. Empty only for a genuinely quiescent position:
     *  nothing on the stack, no pending decision, combat not yet declared,
     *  and no per-card continuous-effect residue. */
    dropped: string[];
    /** CR 405.1 (issue #3514) — what withheld the declared stack, one entry per
     *  item AND blocking fact: the same losses the `stack:` notes in `dropped`
     *  report, as data. Empty whenever `spec.stack` carries the whole stack
     *  (including an empty one). A caller refuses on it and a sweep counts it
     *  by `field` — which fact blocks the stack most often is the number that
     *  decides which capability to build next. */
    stackBlockers: StackBlocker[];
    /** ADR 0189 — every `inexpressible` field (`gre/loweringDispositions.ts`)
     *  present on the position, by where it sits. The same fields the generic
     *  and bespoke `dropped` lines name, as data: a caller REFUSES on any of
     *  them (`state-not-captured`), because the rebuild would be a different
     *  board whatever its candidate list says. */
    notCaptured: UncapturedField[];
};

/** One inexpressible field a position carries (ADR 0189). */
export type UncapturedField = {
    /** `game state`, a seat (`me` / `opp`), or a card's `dropped` label. */
    where: string;
    field: string;
};

/** `delayedTriggers (game state)` — how a refusal names an uncaptured field. */
export function formatUncapturedField(entry: UncapturedField): string {
    return `${entry.field} (${entry.where})`;
}

/** One fact that withheld the declared stack (issue #3514). */
export type StackBlocker = {
    /** The object, as `seat name kind` (`opp Impulse spell`,
     *  `me Rishadan Port ability:rishadan-port-ability-2`) — or `index N` for
     *  an object with no name to give. */
    item: string;
    /** What blocked it: a `StackItem` key the spec has no field for
     *  (`triggerEvent`), `snapshot:<key>` for a CR 608.2h clone that drifted
     *  from its source, `target:<type>` for an announced target the spec
     *  cannot name, `ability-source-not-on-battlefield` /
     *  `trigger-source-not-on-battlefield`, `sourceLki:<key>` for a departed
     *  source's last known fact the spec cannot rebuild, or `faceDown`. */
    field: string;
};

/** Every distinct token shape, reverse-indexed twice — by its synthesized
 *  definition id, and by that id's art-stripped SHAPE (`tokenShapeId`) — the
 *  inverse of `findTokenSpec` (key -> spec). Memoized like
 *  `listTokenCatalogue` itself: the pool is static for the life of the
 *  process. */
let tokenKeyIndex:
    | { byDefId: Map<string, string>; byShape: Map<string, string> }
    | undefined;
function tokenKeyForDefId(defId: string): string | undefined {
    if (!tokenKeyIndex) {
        const catalogue = listTokenCatalogue();
        tokenKeyIndex = {
            byDefId: new Map(catalogue.map((e) => [e.defId, e.key])),
            byShape: new Map(
                catalogue.map((e) => [tokenShapeId(e.defId), e.key])
            ),
        };
    }
    // The catalogue keeps ONE definition per shape, so a producer pinning a
    // different token printing of a catalogued shape misses the exact id and
    // resolves through its shape.
    return (
        tokenKeyIndex.byDefId.get(defId) ??
        tokenKeyIndex.byShape.get(tokenShapeId(defId))
    );
}

/** Resolve a definition id to the NAME a `ScenarioCard.name` would carry —
 *  the token-catalogue key for a token, the printed card name otherwise.
 *  A token no catalogue entry names (one built inside a `resolve()` closure,
 *  the catalogue's static-walk blind spot) is named by its raw `token:`
 *  definition id, which `findTokenSpec` decodes back into the same spec.
 *  Throws like `getCardByName` does on an unresolvable card id: a live
 *  definition this can't name back is a bug in the lowering, not a "can't
 *  express this" case (that's what `dropped` is for). */
function displayNameForDefId(defId: string, isToken: boolean): string {
    if (isToken) {
        const key = tokenKeyForDefId(defId);
        if (key) return key;
        if (!tokenSpecFromDefinitionId(defId)) {
            throw new Error(
                `specFromState: token definition "${defId}" neither names a token-catalogue entry nor decodes to a token spec.`
            );
        }
        return defId;
    }
    // CR 709.5c — a Room's lock state is a synthesized id whose name is its
    // unlocked doors' alone (none for neither); the entry names the parent
    // and carries the doors in `unlockedDoors`.
    const def = tryGetDefinition(
        lockStateOfDefinitionId(defId)?.parentId ?? defId
    );
    if (!def) {
        throw new Error(
            `specFromState: definition "${defId}" is not in the runtime registry.`
        );
    }
    // Issue #3554 — the invariant, at the one funnel every lowered card name
    // passes through: a name is written into a spec only if the builder's
    // lookup (`getCardByName`) resolves it. A definition registered by ID
    // alone — the CR 708.2 face-down sentinel is the shipped one — would
    // otherwise reach the spec and throw inside the rebuild, far from here.
    if (!tryGetCardByName(def.name)) {
        throw new Error(
            `specFromState: "${def.name}" (definition "${defId}") is not a name the catalogue resolves, so a spec carrying it could not be rebuilt.`
        );
    }
    return def.name;
}

/** The identity `card` currently PRESENTS as — post-copy, post-face-down
 *  sentinel — i.e. what `card.card.id` (or its token defId) names right now.
 *  This is what an `attachedTo` reference must resolve to: the builder
 *  matches a host by its PRESENTED def id (CR 707.2 — a copy's copiable
 *  identity, not its printed name), never the pre-copy identity. */
function presentedName(card: CardInstanceState): string {
    const defId = (card.card as { id?: string }).id ?? "";
    // Keyed on the definition, never on `isToken`: a token created as a copy
    // of a printed card presents that card's own id (CR 707.2), named the way
    // the card is.
    return displayNameForDefId(defId, isSynthesizedTokenDefinitionId(defId));
}

/** CR 111.1 / 707.2 — the identity a TOKEN entry is created from, given the
 *  definition the token is (or was) presenting: a token shape is named by its
 *  catalogue key; a printed card's definition means the token was created as
 *  a copy of that card, so it is named by the card and placed through
 *  `copyOf`. */
function tokenOrigin(defId: string): { name: string; copyOf?: string } {
    if (isSynthesizedTokenDefinitionId(defId)) {
        return { name: displayNameForDefId(defId, true) };
    }
    const name = displayNameForDefId(defId, false);
    return { name, copyOf: name };
}

/** Is `defId` minted by the token codec (`tokenDefinitionId`)? A NON-token
 *  object presents one too: a nonmodal double-faced permanent with its back
 *  face up (CR 712.6d — `transform.ts` synthesizes the face through the same
 *  codec), and a copy of a token or of such a face (CR 707.2 — the copy
 *  presents the copied object's definition). None has a printed name the
 *  catalogue resolves, so each is named the way a token is. */
function isSynthesizedTokenDefinitionId(defId: string): boolean {
    return defId.startsWith("token:");
}

/** CR 712.6d — the FRONT-face definition id of a non-token permanent that is
 *  showing its own NONMODAL back face, or undefined. That face is a
 *  synthesized definition with no name to place, so the entry names the front
 *  face and sets `transformed`, and the builder re-stamps the back face. A
 *  modal back face (CR 712.6e) is a registered twin and keeps its own path
 *  (`placedCard`); a token keeps its token entry, named by its back-face
 *  shape. Compared against the id the transform stamp would mint, so a
 *  `transformedFrom` that is not this face's own front is never trusted. */
function nonmodalTransformedFrontId(
    card: CardInstanceState
): string | undefined {
    if (card.isToken || card.transformed !== true || !card.transformedFrom) {
        return undefined;
    }
    const presented = (card.card as { id?: string }).id ?? "";
    if (modalBackFaceParentId(presented)) return undefined;
    return backFaceDefinitionIdOf(card.transformedFrom) === presented
        ? card.transformedFrom
        : undefined;
}

/** CR 707.8a — the FRONT-face definition id of a TOKEN created as a copy of a
 *  double-faced permanent with its back face up (`adoptCopiedFrontFace`), or
 *  undefined. Trusted only when the presented face is that front's own back
 *  face, as for {@link nonmodalTransformedFrontId}. */
function transformedTokenCopyFrontId(
    card: CardInstanceState
): string | undefined {
    if (!card.isToken || card.transformed !== true || !card.transformedFrom) {
        return undefined;
    }
    if (isSynthesizedTokenDefinitionId(card.transformedFrom)) return undefined;
    const presented = (card.card as { id?: string }).id ?? "";
    return backFaceDefinitionIdOf(card.transformedFrom) === presented
        ? card.transformedFrom
        : undefined;
}

/**
 * Prefix every "this object's identity is not in the state" note starts with
 * (issue #3554), so `lowerDecision` can refuse on it by prefix rather than by
 * a string literal repeated in another file.
 */
export const HIDDEN_IDENTITY_DROPPED_PREFIX = "hidden identity:";

/**
 * Prefix of the note for an attachment whose host is FACE DOWN with no spec
 * handle (CR 708.2 / 708.6, issue #3554 — see `faceDownHandles`): the Aura or
 * Equipment is lowered, the link is not, so the rebuilt board differs — which `lowerDecision` refuses on by this prefix.
 */
export const FACE_DOWN_HOST_DROPPED_PREFIX = "face-down host:";

/** CR 406.3 / 708.2 / 708.5 (issue #3554) — does `card` present the face-down
 *  sentinel with NO recoverable identity underneath? A raw engine state
 *  always keeps one: a face-down permanent carries `faceDownOf`, and a card
 *  exiled face down keeps its real `card.id` (only `knownTo` hides it). A
 *  PROJECTED state does not: `projectExileCard` swaps a non-knower's view of
 *  a face-down exile to the sentinel, and the battlefield projection strips
 *  an opponent's `faceDownOf`. What is left has no name the spec can carry. */
function hidesIdentity(card: CardInstanceState): boolean {
    return (
        isFaceDownSentinelId((card.card as { id?: string }).id) &&
        !(card.faceDown && card.faceDownOf)
    );
}

/** CR 708.2a / 708.6 — the spec handle of every face-down permanent the
 *  lowering places face down, keyed by instance id: `face-down #N`, numbered
 *  over the spec's own seat order ("me" first) in battlefield order. A
 *  face-down permanent has no name, so a reference by presented name cannot
 *  point at it; the handle can, and says only what the board shows — that
 *  there is an Nth face-down permanent. Left out: a face-down TOKEN (lowered
 *  face up under its token name) and one whose identity the state does not
 *  carry (not lowered at all). */
function faceDownHandles(
    me: PlayerState,
    opp: PlayerState
): ReadonlyMap<string, string> {
    const handles = new Map<string, string>();
    const permanents = me.battlefield.concat(opp.battlefield);
    for (let i = 0; i < permanents.length; i++) {
        const card = permanents[i];
        if (card.faceDown && !card.isToken && !hidesIdentity(card)) {
            handles.set(card.id, `face-down #${handles.size + 1}`);
        }
    }
    return handles;
}

/** `cards`, minus every one whose identity the state does not carry — each
 *  reported onto `dropped` under {@link HIDDEN_IDENTITY_DROPPED_PREFIX},
 *  naming the object and its zone. Such a card is REFUSED, never placed
 *  under the sentinel's display name ("Face-down creature"): the sentinel is
 *  registered by definition id only, so `getCardByName` throws on it during
 *  the rebuild (a `rebuild-threw` far from the cause, issue #3554). */
function nameableCards(
    cards: CardInstanceState[],
    zone: LowerableZone,
    owner: "me" | "opp",
    dropped: string[]
): CardInstanceState[] {
    return cards.filter((card) => {
        // CR 723.3c — a prepare spell's exiled copy is not a card a spec
        // places: the builder re-creates it from its prepared permanent
        // (`applyEntersPrepared`), so lowering it would stage two.
        if (card.preparedCopyOf !== undefined) return false;
        if (!hidesIdentity(card)) return true;
        const what = zone === "battlefield" ? "permanent" : "card";
        const where = zone === "battlefield" ? owner : `${owner}, ${zone}`;
        dropped.push(
            `${HIDDEN_IDENTITY_DROPPED_PREFIX} a face-down ${what} (${where}) — this state carries only the face-down sentinel, not the object's real identity (CR 406.3 / 708.2 / 708.5), and a scenario spec can place a card only under a name the catalogue resolves; not lowered`
        );
        return false;
    });
}

/** The name (and `copyOf`, when it's a legitimately-lowerable copy) to place
 *  THIS card under in the spec — the identity `buildStateFromScenario` would
 *  CREATE it from, before any `faceDown`/`copyOf` knob is applied. */
function entryIdentity(card: CardInstanceState): {
    name: string;
    copyOf?: string;
    /** CR 707.9b — the "except" clause of the copy `copyOf` places, carried
     *  only where that copy is the one the permanent presents now. */
    copyExcept?: CopyExcept;
    transformed?: true;
} {
    if (card.faceDown && card.faceDownOf) {
        // `faceDownOf` is the pre-face-down identity `turnFaceDown` swapped
        // out; `card.card.id` itself is just the FACE_DOWN sentinel. A token
        // stays a token underneath a face-down mask (`isToken` is permanent
        // on the instance), so it keeps its token entry.
        return card.isToken
            ? withCopyExcept(tokenOrigin(card.faceDownOf), card)
            : { name: displayNameForDefId(card.faceDownOf, false) };
    }
    if (card.copiedFrom) {
        if (card.isToken) {
            // Unsupported combination — `lowerCard` reports it and falls
            // back to the token's own original (pre-copy) identity.
            return tokenOrigin(card.copiedFrom);
        }
        const copiedFront = nonmodalTransformedFrontId(card);
        // CR 707.2 / 707.8 — `copyOf` names what the copy presents: the
        // copied object's definition, a token key when that is a token or a
        // nonmodal back face. A copy of a FRONT face that has since
        // transformed names that front face instead, and turns its back face
        // up in the rebuild (`transformed`), so the flip stays reversible.
        return copiedFront
            ? {
                  name: displayNameForDefId(card.copiedFrom, false),
                  copyOf: displayNameForDefId(
                      copiedFront,
                      isSynthesizedTokenDefinitionId(copiedFront)
                  ),
                  transformed: true,
              }
            : withCopyExcept(
                  {
                      name: displayNameForDefId(card.copiedFrom, false),
                      copyOf: presentedName(card),
                  },
                  card
              );
    }
    if (card.isToken) {
        // CR 707.2 / 111.1 — a token born a copy keeps no `copiedFrom`
        // (`createTokenPermanents` clears the placeholder's), so the copy is
        // read off what it presents: a printed card's definition, or a token
        // shape carrying a CR 707.9b "except" clause (without one, a copy of
        // a token shape IS that shape and its plain entry rebuilds it).
        // CR 707.8a — a token copy of a back-face-up double-faced permanent
        // keeps its front face in `transformedFrom`: `copyOf` names that front
        // face and `transformed` turns the copy's back face up again.
        const copiedFront = transformedTokenCopyFrontId(card);
        if (copiedFront) {
            const front = displayNameForDefId(copiedFront, false);
            return withCopyExcept(
                { name: front, copyOf: front, transformed: true },
                card
            );
        }
        const origin = tokenOrigin(presentedDefId(card));
        if (!origin.copyOf && card.copyExcept) origin.copyOf = origin.name;
        return withCopyExcept(origin, card);
    }
    const front = nonmodalTransformedFrontId(card);
    if (front) {
        return { name: displayNameForDefId(front, false), transformed: true };
    }
    return { name: presentedName(card) };
}

/** `identity`, carrying `card`'s CR 707.9b "except" stamp when the identity
 *  places a copy — the clause the builder re-applies with `copyOf`. */
function withCopyExcept<T extends { name: string; copyOf?: string }>(
    identity: T,
    card: CardInstanceState
): T & { copyExcept?: CopyExcept } {
    return identity.copyOf && card.copyExcept
        ? {
              ...identity,
              copyExcept: JSON.parse(
                  JSON.stringify(card.copyExcept)
              ) as CopyExcept,
          }
        : identity;
}

/** The definition id `card` presents right now (`card.card.id`). */
function presentedDefId(card: CardInstanceState): string {
    return (card.card as { id?: string }).id ?? "";
}

/** Order-sensitive twin of {@link sameStringSet} — for id lists whose ORDER is
 *  the claim (issue #3458: the builder binds combat names positionally). */
function sameStringList(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((value, i) => value === b[i]);
}

function sameStringSet(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const sa = a.slice().sort();
    const sb = b.slice().sort();
    return sa.every((v, i) => v === sb[i]);
}

/** Flags a permanent whose live power/toughness/types/subtypes have DRIFTED
 *  from the baseline the REBUILD will produce — a layer-7 set/pump effect or a
 *  layer-4 type add the spec has no field for.
 *  `buildStateFromScenario` always rebuilds these four characteristics fresh
 *  from the definition (`makeInstance` / `rebuildCopiableValuesAndReplayOverlays`),
 *  so an un-flagged drift here would silently vanish on load.
 *
 *  Deliberately does NOT compare `staticAbilities`: a lord/anthem-style
 *  keyword grant sourced from another STILL-PRESENT battlefield permanent is
 *  rebuild behaviour, not spec-keyed data — `buildStateFromScenario` re-runs
 *  `beginApplyingStaticEffects` across the whole battlefield on every load
 *  (same as the original build did), so it re-derives that exact grant for
 *  free as long as the granting source and the attachment/board state that
 *  feeds it are captured (which they always are). See `reportCardResidue`
 *  for the ONE keyword-grant shape that ISN'T re-derived: a temporary
 *  (`duration`-scoped) grant from a one-shot resolved effect. */
function reportCharacteristicDrift(
    card: CardInstanceState,
    label: string,
    animated: AnimateSpec | undefined,
    /** CR 707.9b — the lowered "except" clause of the copy this permanent
     *  is: the rebuild re-applies it, so its values are the baseline. */
    copyExcept: CopyExcept | undefined,
    /** CR 205.1b / 205.1a (issues #12471, #12715) — the lowered layer-4
     *  ledgers, which the rebuild writes back: the added subtypes and the
     *  card-type sets. */
    overlays: ScenarioCardOverlays | undefined,
    dropped: string[]
): void {
    const subtypeAdds = overlays?.subtypeAdds;
    const defId = (card.card as { id?: string }).id ?? "";
    const printedDef = tryGetDefinition(defId);
    if (!printedDef) return; // unresolvable id already threw upstream of this call
    const def = copyExcept
        ? { ...printedDef, ...copiableValuesOf(printedDef, copyExcept) }
        : printedDef;
    // CR 208.2 / 611.1 (issue #3459) — the baseline is the printed card PLUS
    // whatever the lowered animate call will put back on the rebuilt board. Its
    // absence is what made an animated manland report drift and rebuild as a
    // non-creature; its presence must not hide a SECOND effect on the same
    // characteristics, so anything beyond the animation's own contribution still
    // reports (a pumped animated Factory, a Blood-Mooned one).
    const baseline = {
        power: animated ? animated.power : def.power,
        toughness: animated ? animated.toughness : def.toughness,
        types: animated
            ? [
                  ...new Set<CardType>(
                      def.types.concat(
                          ["Creature"],
                          animated.additionalTypes ?? []
                      )
                  ),
              ]
            : def.types,
        subtypes: animated
            ? [
                  ...new Set(
                      (def.subtypes ?? [])
                          .concat(
                              animated.subtype === undefined
                                  ? []
                                  : [animated.subtype]
                          )
                          // Issue #12471 — every subtype the animate call
                          // adds (Inkmoth Nexus's Phyrexian Blinkmoth), and
                          // CR 205.3m's every creature type (Mutavault): the
                          // layer-4 derivation adds them from the record.
                          .concat(animated.subtypes ?? [])
                          .concat(
                              animated.allCreatureTypes
                                  ? [...CREATURE_SUBTYPES]
                                  : []
                          )
                  ),
              ]
            : (def.subtypes ?? []),
    };
    if (subtypeAdds && subtypeAdds.length > 0) {
        baseline.subtypes = [...new Set(baseline.subtypes.concat(subtypeAdds))];
    }
    // CR 205.1a — the latest type-line set replaces the card types (the
    // animation re-executed above it adds its own back), and the subtypes of
    // a card type it took away go with it.
    const typeLineSets = overlays?.typeLineSets ?? [];
    if (typeLineSets.length > 0) {
        const before = baseline.types;
        baseline.types = [
            ...new Set<CardType>(
                typeLineSets[typeLineSets.length - 1].concat(
                    animated
                        ? (["Creature"] as CardType[]).concat(
                              animated.additionalTypes ?? []
                          )
                        : []
                )
            ),
        ];
        baseline.subtypes = withoutSubtypesOfRemovedTypes(
            baseline.subtypes,
            before.filter((t) => !baseline.types.includes(t)),
            baseline.types
        );
    }
    const drifted: string[] = [];
    if (card.power !== baseline.power) drifted.push("power");
    if (card.toughness !== baseline.toughness) drifted.push("toughness");
    if (!sameStringSet(card.types, baseline.types)) drifted.push("types");
    // CR 205.1a / 305.7 (issue #12830) — a lowered subtype SET is re-written
    // on the rebuild, and the layer-4 derivation composes it against the
    // running line (the land-type narrowing, a creature-family set), so the
    // subtypes are what that derivation shows, not a baseline to compare.
    if (
        !overlays?.subtypeSets &&
        !sameStringSet(card.subtypes, baseline.subtypes)
    ) {
        drifted.push("subtypes");
    }
    if (drifted.length > 0) {
        dropped.push(
            animated
                ? `${label}: ${drifted.join("/")} differ from the printed baseline PLUS the lowered animation (a second layer 4/7 effect) — the rebuilt permanent shows only the animated values`
                : `${label}: ${drifted.join("/")} differ from the printed baseline (an animation or a layer 4/7 effect) — the rebuilt permanent shows only the printed values`
        );
    }
}

/** CR 208.2 / 611.1 / 611.2a (issue #3459) — lower one permanent's live
 *  `animation` record back into the CALL that produced it, the shape
 *  `buildStateFromScenario` re-executes.
 *
 *  Every field comes from the record, which is why the record had to widen:
 *  `colors` and `grantedAbilities` are PROVENANCE rows (the colours are
 *  indistinguishable from a `setColor` override once written, and the keywords
 *  are layer-6 entries that name no animation as their origin). A record
 *  persisted before they existed simply carries neither, and the round trip then
 *  reports the colour override it could not attribute — an honest omission
 *  rather than a rebuilt board missing half the clause in silence.
 *
 *  Returns `undefined` when the permanent is not animated, or when the record
 *  cannot say what P/T the animation SET (a row older than issue #1705 whose
 *  live `power` has since been materialised over): the rebuild would then have
 *  to invent a P/T, and a wrong one is exactly the board a verdict must never be
 *  filed on, so the loss is reported instead. */
function lowerAnimation(
    state: GameState,
    card: CardInstanceState,
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): AnimateSpecWithPT | undefined {
    const anim = card.animation;
    if (!anim) return undefined;
    const power = anim.setPower ?? card.power;
    const toughness = anim.setToughness ?? card.toughness;
    if (power === undefined || toughness === undefined) {
        dropped.push(
            `${label}: animated (CR 208.2), but the animation record predates the set-P/T provenance (issue #1705) and the live P/T is unset — the animate call is not lowered and the rebuilt permanent is not a creature`
        );
        // Issue #12715 — the one battlefield shape the spec cannot carry, so
        // it refuses by name rather than rebuilding a non-creature.
        notCaptured.push({ where: label, field: "animation" });
        return undefined;
    }
    const lowered: AnimateSpecWithPT = { power, toughness };
    if (anim.addedSubtype !== undefined) lowered.subtype = anim.addedSubtype;
    if (anim.addedSubtypes) lowered.subtypes = anim.addedSubtypes.slice();
    if (anim.addedAllCreatureTypes) lowered.allCreatureTypes = true;
    if (anim.addedTypes && anim.addedTypes.length > 0) {
        lowered.additionalTypes = anim.addedTypes.slice();
    }
    if (anim.grantedAbilities && anim.grantedAbilities.length > 0) {
        lowered.grantedAbilities = anim.grantedAbilities.slice();
    }
    if (anim.colors && anim.colors.length > 0) {
        lowered.colors = anim.colors.slice();
    }
    // CR 611.2 / 611.2a — the stored `Duration` carries a RESOLVED `playerId`;
    // the spec carries the symbolic `player` the card printed, re-resolved at
    // rebuild time against the permanent's controller (the same stand-in the
    // builder uses for the effect's controller). An unresolved boundary ("any
    // active player's") stays unscoped. A duration naming a THIRD player cannot
    // arise in a two-player game, and the `else` branch below therefore cannot
    // be reached by any board the engine produces — so it reports rather than
    // guessing.
    if (anim.duration) {
        const duration: NonNullable<AnimateSpec["duration"]> = {
            phase: anim.duration.phase,
        };
        if (anim.duration.skip !== undefined) {
            duration.skip = anim.duration.skip;
        }
        if (anim.duration.playerId !== undefined) {
            if (anim.duration.playerId === card.controllerId) {
                duration.player = "controller";
            } else if (
                anim.duration.playerId ===
                getOpponentId(state, card.controllerId)
            ) {
                duration.player = "opponent";
            } else {
                dropped.push(
                    `${label}: the animation's duration is scoped to a player who is neither the permanent's controller nor their opponent — the boundary is lowered unscoped, so it ends at the next matching phase of ANY player`
                );
            }
        }
        lowered.duration = duration;
    }
    return lowered;
}

/** The card allowlist, DERIVED from `CARD_STATE_DISPOSITIONS`
 *  (`gre/loweringDispositions.ts`, ADR 0189): lowered + inert + the wire-only
 *  tail. Re-exported here, where its readers have always imported it. */
export { CARD_STATE_ALLOWLIST };

/** The two `key -> template` grant arrays (`grantedActivatedAbilities`,
 *  `grantedTriggeredAbilities`) are allowlisted wholesale (see
 *  `CARD_STATE_ALLOWLIST`'s comment). A row's shape says how it comes back:
 *
 *  - `auraId`-sourced, the source still on either battlefield: re-derived by
 *    `beginApplyingStaticEffects` from that source (CR 611.3a);
 *  - neither `auraId` nor `duration`: WRITTEN once by a resolving ability
 *    (CR 611.2a), lowered into `overlays.abilityGrants` or refused by name by
 *    `lowerAbilityGrants`;
 *  - a `duration`-scoped row: a one-shot "gains … until end of turn" grant,
 *    which the spec does not carry, reported here;
 *  - an `auraId`-scoped row whose aura has left both battlefields, which
 *    leaves nothing to re-derive it from, reported here. */
function reportTemporaryGrantResidue(
    state: GameState,
    card: CardInstanceState,
    label: string,
    dropped: string[]
): void {
    // `grantedStaticAbilities` left this list with PRD #2064 S6b-part-2: the
    // field is gone from `CardInstanceState` and every provenance it carried is
    // a registry entry, whose own expiry ends it (a `source` entry whose source
    // has left simply stops applying — there is no residue to report).
    const fields = [
        "grantedActivatedAbilities",
        "grantedTriggeredAbilities",
    ] as const;
    for (let i = 0; i < fields.length; i++) {
        const field = fields[i];
        const grants = card[field] as
            | { duration?: unknown; auraId?: string }[]
            | undefined;
        if (grants?.some((g) => g.duration !== undefined)) {
            dropped.push(
                `${label}: a temporary (until-end-of-turn) ${field} entry — not spec-expressible, dropped`
            );
        }
        if (
            grants?.some(
                (g) =>
                    g.auraId !== undefined &&
                    !sourceStillOnBattlefield(state, g.auraId)
            )
        ) {
            dropped.push(
                `${label}: ${field} sourced from an aura no longer on either battlefield — beginApplyingStaticEffects has nothing to replay it from on reload; not spec-expressible`
            );
        }
    }
    // CR 611.2c — a granted triggered ability's frozen payload (a player
    // fixed when the grant was created) has no spec field: rebuilt without
    // it, the ability would read an unbound key and fire on no step. A
    // stamped no-duration grant's is refused by `lowerAbilityGrants`.
    const frozen = [
        ...(card.grantedTriggeredAbilities ?? []).filter(
            (g) => !isWrittenGrantRow(g) || g.seq === undefined
        ),
        ...(card.entryGrantRiders ?? []),
    ].some((g) => g.payload !== undefined);
    if (frozen) {
        dropped.push(
            `${label}: a triggered-ability grant carrying a frozen payload (CR 611.2c) — not spec-expressible, dropped`
        );
    }
}

/** True when `sourceId` is still a permanent on EITHER player's battlefield
 *  in the LIVE state being lowered — the precondition for
 *  `beginApplyingStaticEffects` to re-derive a source-keyed grant/removal on
 *  reload (CR 611.2). */
function sourceStillOnBattlefield(state: GameState, sourceId: string): boolean {
    return state.players.some((p) =>
        p.battlefield.some((c) => c.id === sourceId)
    );
}

/** CR 613.1d / 613.1e (issue #12830) — refuse BY NAME each
 *  layer 4-5 DERIVED OUTPUT key (`grantedSupertypes`, `removedSupertypes`,
 *  `grantedColors`, `colorSet`) whose rows the rebuild cannot re-derive.
 *  `syncLayers2to5` overwrites them at every sync, so they come back exactly
 *  when what each row is derived FROM does — its producer, named by the row's
 *  `sourceId`:
 *
 *  - a permanent still on the battlefield whose definition declares a layer
 *    2-5 static ability (Super-Soldier Serum's "equipped creature is
 *    legendary"), which `beginApplyingStaticEffects` re-derives;
 *  - the `"indefinite"` sentinel: a resolved effect's ledger
 *    (`supertypeHolds`, lowered into `overlays.supertypeChanges`) or a stored
 *    registry entry with a duration (a lingering static's snapshot,
 *    `gre/lingeringStatics.ts`) — rebuilt when the card has such a producer
 *    and EVERY stored entry of that kind naming the card lowers into
 *    `spec.continuousEffects` (`lowerContinuousEffects`); one that does not
 *    keeps the row's refusal, since the row cannot say which producer it
 *    came from;
 *  - `COLOR_OVERRIDE_SOURCE_ID`: the colour ledger, when `lowerColorLedger`
 *    found it restored.
 *
 *  The keys are `lowered` (`loweringDispositions.ts`): this is the shape of
 *  them the spec cannot carry, refused on its own line. */
function reportDerivedLayerOutput(
    state: GameState,
    card: CardInstanceState,
    me: PlayerState,
    opp: PlayerState,
    colorLedgerRebuilt: boolean,
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const boardSource = (sourceId: string): boolean => {
        for (let i = 0; i < state.players.length; i++) {
            const found = state.players[i].battlefield.find(
                (c) => c.id === sourceId
            );
            if (found) {
                return declaresLayer2to5StaticEffect(
                    (found.card as { id?: string }).id ?? ""
                );
            }
        }
        return false;
    };
    const stored = (kind: "supertype-change" | "color-change") =>
        (state.continuousEffects ?? []).filter(
            (entry) =>
                entry.payload.kind === kind &&
                entry.affected.kind === "instances" &&
                entry.affected.instanceIds.includes(card.id) &&
                entry.expiry.kind !== "source"
        );
    const indefiniteRebuilt = (
        entries: readonly ContinuousEffect[],
        ownLedger: boolean
    ): boolean =>
        (ownLedger || entries.length > 0) &&
        entries.every((entry) => registryEntryLowers(entry, me, opp));
    const supertypeIndefinite = indefiniteRebuilt(
        stored("supertype-change"),
        (card.supertypeHolds ?? []).length > 0
    );
    const colorIndefinite = indefiniteRebuilt(stored("color-change"), false);
    const supertypeSource = (sourceId: string): boolean =>
        boardSource(sourceId) ||
        (supertypeIndefinite && sourceId === INDEFINITE_SOURCE_ID);
    const colorSource = (sourceId: string): boolean =>
        boardSource(sourceId) ||
        (colorIndefinite && sourceId === INDEFINITE_SOURCE_ID) ||
        (colorLedgerRebuilt && sourceId === COLOR_OVERRIDE_SOURCE_ID);
    const rowLists = [
        ["grantedSupertypes", card.grantedSupertypes, supertypeSource],
        ["removedSupertypes", card.removedSupertypes, supertypeSource],
        ["grantedColors", card.grantedColors, colorSource],
        ["colorSet", card.colorSet ? [card.colorSet] : undefined, colorSource],
    ] as const;
    for (let i = 0; i < rowLists.length; i++) {
        const [key, rows, rebuilt] = rowLists[i];
        if (rows && !rows.every((row) => rebuilt(row.sourceId))) {
            dropped.push(
                `${label}: ${key} derived from a producer the rebuild does not restore (an unlowered ledger or registry entry, or a source with no layer 2-5 static); not lowered`
            );
            notCaptured.push({ where: label, field: key });
        }
    }
}

/** CR 611.2a / 613 (issue #12830) — true when `lowerContinuousEffects` lowers
 *  this stored entry: the same four gates, its expiry, its affected set, its
 *  payload and the names that reach it. */
function registryEntryLowers(
    entry: ContinuousEffect,
    me: PlayerState,
    opp: PlayerState
): boolean {
    return (
        loweredExpiry(entry.expiry) !== undefined &&
        entry.affected.kind === "instances" &&
        lowerablePayload(entry.payload) !== undefined &&
        typeof affectedNames(entry.affected.instanceIds, me, opp) !== "string"
    );
}

/** `removedKeywords`/`abilitiesSuppressedBy` are source-keyed (`sourceId`),
 *  not duration-keyed like the three `granted*` arrays above.
 *
 *  PRD #2064 S3 — both are now `syncLayer6`'s DERIVED OUTPUT, so a
 *  reconstructible entry is one whose PRODUCER survives the round trip, and the
 *  producer of a duration-scoped strip (Shelkin Brownie) is the
 *  `temporaryRemovedKeywords` row, not a battlefield source. Such an entry is
 *  stamped with the `INDEFINITE_SOURCE_ID` sentinel — no permanent can bear
 *  that id, so the dangling test would flag every one of them. They are skipped
 *  here and caught, as they always were, by the generic scan over
 *  `temporaryRemovedKeywords` (which is NOT in `CARD_STATE_ALLOWLIST`).
 *
 *  Their rebuild path mirrors a continuous
 *  `granted*` entry: `beginApplyingStaticEffects` re-derives the strip on
 *  every load PROVIDED the stripping source is still a battlefield
 *  permanent for the reload to walk. When `sourceId` names nothing on
 *  either battlefield the entry can't be re-derived — report it, the same
 *  escape hatch as `reportTemporaryGrantResidue` one field over (issue
 *  #2148 review finding). */
function reportDanglingStripperResidue(
    state: GameState,
    card: CardInstanceState,
    label: string,
    dropped: string[]
): void {
    // The `removedKeywords` half of this report went with PRD #2064
    // S6b-part-2: a strip is a registry entry now, and an entry whose `source`
    // expiry names a permanent that is no longer on either battlefield is not
    // dangling residue — it is an effect that has ENDED, and the derivation
    // simply stops producing it. Nothing survives a reload to report.
    const danglingSuppressed = (card.abilitiesSuppressedBy ?? []).filter(
        (s) =>
            s.sourceId !== INDEFINITE_SOURCE_ID &&
            !sourceStillOnBattlefield(state, s.sourceId)
    );
    if (danglingSuppressed.length > 0) {
        dropped.push(
            `${label}: abilitiesSuppressedBy a source no longer on either battlefield — beginApplyingStaticEffects has nothing to replay it from on reload; not spec-expressible`
        );
    }
}

/** Generic "continuous effect residue" detector — the fallback for the many
 *  optional `CardInstanceState` fields NOT named individually above
 *  (`animation`, `controlChanges`, `chosenMana`,
 *  `regenerationShields`, …): any key present that isn't in the allowlist is
 *  live state the spec has no field for. */
function reportCardResidue(
    state: GameState,
    card: CardInstanceState,
    label: string,
    dropped: string[],
    notCaptured: UncapturedField[],
    /** CR 613.1e (issue #3459) — keys allowlisted for THIS CARD ONLY, because
     *  whether they are rebuild behaviour depends on the card's own lowered
     *  animation. See `animationColourKeys`. */
    alsoAllowed?: ReadonlySet<string>
): void {
    reportTemporaryGrantResidue(state, card, label, dropped);
    reportDanglingStripperResidue(state, card, label, dropped);
    const extra = uncapturedKeys(card, CARD_STATE_ALLOWLIST, alsoAllowed);
    if (extra.length > 0) {
        dropped.push(
            `${label}: live-only state not captured (${extra.join(", ")})`
        );
    }
    for (let i = 0; i < extra.length; i++) {
        notCaptured.push({ where: label, field: extra[i] });
    }
}

type LowerableZone = "battlefield" | "hand" | "graveyard" | "exile";

/** Lower one card instance into its `ScenarioCard` entry, reporting anything
 *  it can't express onto `dropped`. */
function lowerCard(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    zone: LowerableZone,
    owner: "me" | "opp",
    dropped: string[],
    notCaptured: UncapturedField[],
    handles: ReadonlyMap<string, string>
): ScenarioCard {
    const { name, copyOf, copyExcept, transformed } = entryIdentity(card);
    const label = `${name} (${owner}${zone === "battlefield" ? "" : `, ${zone}`})`;
    // The seat a lowered duration's player is named against (a rebuild
    // reassigns every player id).
    const mySeatId =
        owner === "me"
            ? player.id
            : state.players.find((p) => p.id !== player.id)!.id;
    /** Issue #12830 — whether the colour ledger comes back, which decides
     *  whether a `colorSet` row it derived can. */
    let colorLedgerRebuilt = false;

    const entry: ScenarioCard = { name, owner };
    if (card.isToken) entry.token = true;
    if (zone !== "battlefield") entry.zone = zone;

    // CR 602.5 (issue #3448) — outside the battlefield branch below because
    // the engine keeps this tally on a card that has left play (cleared on
    // re-entry, CR 400.7), so a graveyard / exile card can carry one. Without
    // it a position whose once-each-turn ability is already spent rebuilds
    // with that ability legal again: an extra candidate, which is exactly the
    // mismatch the verdict quiz refuses on (PRD #3397).
    const activations = resolveScenarioActivations(card.activationsThisTurn);
    if (activations) entry.activations = activations;
    // CR 606.3 — the per-permanent loyalty tally, a separate count from the
    // per-ability one above. Without it a planeswalker that already activated
    // this turn rebuilds with its allowance unspent: an extra candidate, the
    // mismatch the verdict quiz refuses on.
    if (card.loyaltyActivationsThisTurn) {
        entry.loyaltyActivations = card.loyaltyActivationsThisTurn;
    }

    // CR 608.2 / 514.2 (issue #3453) — this card's slice of the game-level
    // per-turn resolution tally, lowered in EVERY zone for the same reason:
    // the tally survives its source leaving the battlefield (nothing clears it
    // before CLEANUP), and a dies-trigger's own source sits in a graveyard
    // while its next resolution this turn still reads it. Without it an
    // escalating ability rebuilds as its FIRST resolution — a different
    // effect, on a board that looks identical.
    const abilityResolutions = lowerAbilityResolutions(state, card.id);
    if (abilityResolutions) entry.abilityResolutions = abilityResolutions;

    // CR 608.2h / 603.10a — the counters a departed card left the battlefield
    // with: last known information a dies trigger reads ("for each +1/+1
    // counter on this permanent", modular), and which a trigger item waiting
    // on the stack carries as a spread of its source. CR 400.7 — the
    // graveyard arrival stamp a "put there this turn" target filter reads.
    // Lowered in whatever zone the card carries them, so nothing is dropped.
    if (card.countersAtLeave && Object.keys(card.countersAtLeave).length > 0) {
        entry.countersAtLeave = { ...card.countersAtLeave };
    }
    if (card.putIntoGraveyardThisTurn) {
        entry.putIntoGraveyardThisTurn = card.putIntoGraveyardThisTurn;
    }
    // CR 608.2n / 701.6a — a CAST spell that came off the stack into its
    // graveyard, resolved or countered: the evaluator's mana-development term
    // keeps it on its caster's curve, where a milled or discarded card lowers
    // the demand instead. The record rides the card into later zones.
    if (card.castSpellInGraveyard) entry.castSpellInGraveyard = true;
    // CR 302.6 / 400.7 — the control-change break ledger names this card's
    // instance id, which the rebuild reassigns: lowered as the card's own
    // flag, in every zone the ledger can still name it in.
    if (state.controlChangedThisTurn?.includes(card.id)) {
        entry.controlChangedThisTurn = true;
    }
    // CR 400.7d / 107.3m — the facts the way it was cast or entered left on
    // the card (cast off sorcery timing, X, an alternative cost, an entry
    // still owed): read later by its own abilities or by the engine, and in
    // every zone the engine leaves them on it.
    const castRoute = lowerCastRoute(card);
    if (castRoute) entry.castRoute = castRoute;
    // Issue #12465 — the damage and once-only history the card keeps about
    // itself (CR 120.1 / 120.3 / 702.2b / 603.2 / 603.2h), in every zone the
    // engine leaves it on the card. Its references name the OTHER objects by
    // their seat, relative to this card's owner.
    const history = lowerCardHistory(
        state,
        card,
        (playerId) =>
            playerId === player.id ? owner : owner === "me" ? "opp" : "me",
        label,
        dropped
    );
    if (history) entry.history = history;
    // Issue #12466 — the riders on where it goes next (CR 603.10a / 614.1a)
    // and the exile link to what put it here (CR 607.2a), in every zone the
    // engine leaves them on the card.
    const zoneChange = lowerZoneChange(
        state,
        card,
        (playerId) =>
            playerId === player.id ? owner : owner === "me" ? "opp" : "me",
        label,
        dropped,
        notCaptured
    );
    if (zoneChange) entry.zoneChange = zoneChange;
    // CR 614.12a / 608.2h — the choices kept on the card (a name, a creature
    // type, a mode, a combat pile, the rows its abilities captured), in every
    // zone the engine leaves them on it.
    const cardChoices = lowerCardChoices(
        state,
        card,
        (playerId) =>
            playerId === player.id ? owner : owner === "me" ? "opp" : "me",
        label,
        dropped,
        notCaptured
    );
    if (cardChoices) entry.cardChoices = cardChoices;
    // Issue #12471 — the continuous-effect overlays a resolved effect left
    // on the permanent: battlefield only, every one ends as it leaves
    // (CR 400.7).
    if (zone === "battlefield") {
        const overlays = lowerOverlays(
            card,
            label,
            mySeatId,
            dropped,
            notCaptured
        );
        if (overlays) entry.overlays = overlays;
        // Issue #12835 — the overlays naming another object.
        const refs = lowerOverlayRefs(
            state,
            card,
            (playerId) =>
                playerId === player.id ? owner : owner === "me" ? "opp" : "me",
            mySeatId,
            label,
            dropped,
            notCaptured
        );
        if (refs) entry.overlays = { ...(entry.overlays ?? {}), ...refs };
        // CR 508.1 / 509.1 — the rules about attacking and blocking left on
        // the permanent.
        const names = combatRuleNames(state, mySeatId);
        const refuse = (field: string, why: string) => {
            dropped.push(`${label}: ${field} ${why}; not lowered`);
            notCaptured.push({ where: label, field });
        };
        const combatRules = lowerCardCombatRules(card, names, refuse);
        if (combatRules) entry.combatRules = combatRules;
        // CR 502.3 / 611.2b — the untap restrictions left on the permanent.
        const turnStructure = lowerCardTurnStructure(card, names, refuse);
        if (turnStructure) entry.turnStructure = turnStructure;
        // The mana it noted.
        const notedMana = lowerNotedMana(card, names.refOf, refuse);
        if (notedMana) entry.notedMana = notedMana;
    } else {
        // CR 400.7 — every departure ends them (`CARD_FIELD_LIFECYCLE`), and
        // the rebuild re-writes them on the battlefield only: one on a card in
        // another zone refuses by name.
        for (let i = 0; i < OVERLAY_REF_KEYS.length; i++) {
            const key = OVERLAY_REF_KEYS[i];
            if (card[key] === undefined) continue;
            dropped.push(
                `${label}: ${key} on a card in ${zone} — CR 400.7 ends it with the object that leaves the battlefield; not lowered`
            );
            notCaptured.push({ where: label, field: key });
        }
        // CR 611.2a — a grant on a card outside the battlefield (an exiled
        // card that "gains" an ability) is written by the resolving effect and
        // placed back by nothing.
        for (let i = 0; i < GRANT_KEYS.length; i++) {
            const key = GRANT_KEYS[i];
            if (!card[key]?.length) continue;
            dropped.push(
                `${label}: ${key} on a card in ${zone} — the spec places ability grants on the battlefield only; not lowered`
            );
            notCaptured.push({ where: label, field: key });
        }
    }
    if (zone !== "battlefield" && card.animation) {
        // CR 400.7 / 611.1 (issue #12715) — every departure reverts the
        // animation (`removePermanentTo`), so a record on a card in any other
        // zone is a defect, and the rebuild, which re-executes an animation
        // only on the battlefield, would drop it: it refuses by name.
        dropped.push(
            `${label}: an animation record on a card in ${zone} — CR 400.7 ends an animation with the object that leaves the battlefield; not lowered`
        );
        notCaptured.push({ where: label, field: "animation" });
    }

    // CR 601.3 — the permissions to cast or play it from where it is.
    lowerCardCastPermission(
        state,
        player,
        owner,
        card,
        entry,
        label,
        dropped,
        notCaptured
    );

    if (zone === "battlefield") {
        lowerPrepared(card, entry, label, dropped, notCaptured);
        if (card.isTapped) entry.tapped = true;
        if (card.damageMarked) entry.damageMarked = card.damageMarked;
        if (card.warped) entry.warped = true;
        if (card.counters && Object.keys(card.counters).length > 0) {
            entry.counters = { ...card.counters };
        } else if (!card.isToken && !card.faceDown) {
            // CR 121.6 / 614.1c (issue #3516) — the builder PLACES a permanent
            // rather than entering it, so it runs the entry-counters
            // replacement itself whenever the spec says nothing (issue #1693,
            // the Clockwork Beast that rebuilt as a 0/4). A permanent that has
            // SPENT those counters — a Triskelion that has pinged three times,
            // a fading permanent partway through — therefore rebuilt carrying
            // them again, on a board whose spec was entirely faithful. So the
            // lowering says NONE explicitly: an entry counters map that is
            // present and empty is authoritative, exactly as a non-empty one
            // is, while an OMITTED one keeps meaning "give it the default" for
            // every hand-authored spec.
            const printed = tryGetDefinition(
                (card.card as { id?: string }).id ?? ""
            );
            const defaults = printed
                ? resolveEntersWithCounters(printed, { manaSpentToCast: {} })
                : undefined;
            if (defaults && Object.keys(defaults).length > 0) {
                entry.counters = {};
            }
        }
        if (card.attackedDuringLastTurn) entry.attackedLastTurn = true;
        if (card.isSummoningSick) entry.summoningSick = true;
        // CR 106.4 / 603.3 (issue #3451) — the two tap-irreversibility markers.
        // A tapped land whose mana is already spent, or whose tap put a trigger
        // on the stack, is one `tapUntap` refuses to untap; a rebuild that drops
        // the marker offers that untap, and (for `manaCommitted`) also lets
        // `commitLandsForCost` attribute the NEXT payment to this
        // already-spent source instead of the one it just tapped.
        if (card.manaCommitted) entry.manaCommitted = true;
        if (card.tapTriggerCommitted) entry.tapTriggerCommitted = true;
        // CR 502.1 (issue #3451) — the untap-step snapshot. Not derivable from
        // `tapped` in either direction, and the rebuild runs no untap step, so
        // an unlowered Rasputin Dreamweaver rebuilds with its upkeep
        // intervening-if reading FALSE on a board where it was true.
        if (card.startedTurnUntapped) entry.startedTurnUntapped = true;
        // CR 702.33d / 603.4 / 601.2h — the cast facts kept from its spell.
        // Without them a kicked creature's "if it was kicked" trigger
        // rebuilds reading FALSE, and the trigger item it put on the stack,
        // a spread of it, cannot be declared at all.
        if (card.wasKicked) entry.wasKicked = true;
        if (card.kickerPayments) {
            entry.kickerPayments = { ...card.kickerPayments };
        }
        if (card.unkickedCostPayments) {
            entry.unkickedCostPayments = { ...card.unkickedCostPayments };
        }
        if (card.notedManaSpentOnCast) {
            entry.notedManaSpentOnCast = { ...card.notedManaSpentOnCast };
        }
        // CR 702.74a — the evoke marker, likewise kept from its spell and
        // spread onto its enter triggers.
        if (card.evoked) entry.evoked = true;

        if (card.faceDown) {
            if (card.isToken) {
                // CR 111 / 708.2 — the token branch of the builder never
                // reads `faceDown`; a face-down token can't be lowered as
                // such. Fall back to a face-up token of its true shape (a
                // token created as a copy keeps its `copyOf`).
                dropped.push(
                    `${label}: a face-down TOKEN — the scenario spec's token entries don't support faceDown; lowered as a face-up "${name}" token, face-down status dropped`
                );
                lowerCopy(entry, copyOf, copyExcept);
            } else {
                entry.faceDown = true;
                // CR 708.6 — the reference `attachedTo` and combat point at it.
                const handle = handles.get(card.id);
                if (handle !== undefined) entry.handle = handle;
                // CR 701.58a — the producer the builder cannot re-derive from
                // the staged card (a morph or a manifest it can).
                if (card.faceDownBy === "cloak") entry.cloaked = true;
                if (card.copiedFrom) {
                    dropped.push(
                        `${label}: face-down AND a copy — this combination can't be lowered precisely (turning face down erases the copiable identity the builder would need); kept face-down as "${name}", copy status dropped`
                    );
                }
            }
        } else if (card.copiedFrom) {
            if (card.isToken) {
                dropped.push(
                    `${label}: a TOKEN that became a copy of another object after it was created — the scenario spec can place a token created AS a copy, not a second copy effect over it; lowered as the token it was created as ("${name}"), copy status dropped`
                );
            }
            lowerCopy(entry, copyOf, copyExcept);
        } else if (card.isToken) {
            // CR 707.2 / 111.1 — a token created AS a copy of a printed card
            // (or of a token shape, with an "except" clause).
            lowerCopy(entry, copyOf, copyExcept);
        }
        // CR 712.6d — back face up (see `nonmodalTransformedFrontId`). Not
        // under a face-down mask, where the face-down branch above already
        // reported what it could not carry.
        if (transformed && !card.faceDown) entry.transformed = true;
        // CR 709.5c — the doors a Room holds, read off the lock-state id it
        // presents (ADR 0123 §1); the parent id itself is both, the default.
        const lockState = lockStateOfDefinitionId(presentedDefId(card));
        if (lockState) entry.unlockedDoors = lockState.unlocked;

        if (card.attachedTo) {
            const host = state.players[0].battlefield
                .concat(state.players[1].battlefield)
                .find((c) => c.id === card.attachedTo);
            const hostHandle = host ? handles.get(host.id) : undefined;
            if (hostHandle !== undefined) {
                // CR 301.5 / 708.6 — a face-down host has no name (CR 708.2a);
                // its handle is the reference the builder binds.
                entry.attachedTo = hostHandle;
            } else if (host?.faceDown) {
                // CR 708.2 — a face-down host with no handle (a face-down
                // token, or one whose identity the state does not carry): a
                // reference resolves on the PRESENTED definition, which is
                // the sentinel, and `getCardByName` cannot resolve that.
                dropped.push(
                    `${FACE_DOWN_HOST_DROPPED_PREFIX} ${label} is attached to a FACE-DOWN permanent (CR 708.2), which has no name the spec can reference — attachment dropped`
                );
            } else if (host) {
                entry.attachedTo = presentedName(host);
            } else {
                dropped.push(
                    `${label}: attachedTo references "${card.attachedTo}", not found on either battlefield — attachment dropped`
                );
            }
        }

        // CR 208.2 / 611.1 (issue #3459) — the animate CALL, lowered before the
        // drift report below so that report's baseline can include it.
        const animated = lowerAnimation(
            state,
            card,
            label,
            dropped,
            notCaptured
        );
        if (animated) entry.animated = animated;
        // Issue #12830 — CR 105.3 / 613.1e: the colour ledger, once the
        // animation and the copy that may restate it are known.
        colorLedgerRebuilt = lowerColorLedger(
            card,
            entry,
            animated,
            label,
            mySeatId,
            dropped,
            notCaptured
        );
        reportCharacteristicDrift(
            card,
            label,
            animated,
            entry.copyExcept,
            entry.overlays,
            dropped
        );
    } else if (zone === "exile") {
        if (card.reboundExiled) entry.reboundExiled = true;
        if (card.madnessExiled) entry.madnessExiled = true;
        // issue #3812 — a knower-less face-down exile (CR 406.3) stays face
        // down too; the spec re-lowers it with the owner as knower, which
        // still hides it from the opponent.
        if (card.knownTo?.includes(player.id) || isFaceDownExile(card)) {
            entry.faceDownExile = true;
        }
    }

    // CR 613.1d / 613.1e (issue #12830) — every zone: a colour grant can
    // reach a card in any zone (`affectsEveryZone`).
    reportDerivedLayerOutput(
        state,
        card,
        state.players.find((p) => p.id === mySeatId)!,
        state.players.find((p) => p.id !== mySeatId)!,
        colorLedgerRebuilt,
        label,
        dropped,
        notCaptured
    );
    reportCardResidue(
        state,
        card,
        label,
        dropped,
        notCaptured,
        unionKeys(
            unionKeys(
                animationRebuildKeys(card, entry.animated),
                modalBackFaceRebuildKeys(card, zone)
            ),
            unionKeys(
                // CR 712.6d — the two markers `stampBackFaceForEntry`
                // re-writes for a `transformed` entry, carried exactly when
                // it was lowered.
                entry.transformed ? TRANSFORM_MARKER_KEYS : undefined,
                copyExceptRebuildKeys(card, entry.copyExcept)
            )
        )
    );
    return entry;
}

/** Write a lowered copy onto `entry`: `copyOf`, and the CR 707.9b "except"
 *  clause the builder re-applies with it. */
function lowerCopy(
    entry: ScenarioCard,
    copyOf: string | undefined,
    copyExcept: CopyExcept | undefined
): void {
    if (!copyOf) return;
    entry.copyOf = copyOf;
    if (copyExcept) entry.copyExcept = copyExcept;
}

/** CR 707.9b — the keys a copy's lowered "except" clause re-writes on the
 *  rebuild, so they are rebuild behaviour rather than residue: the stamp
 *  itself; `copyOptions` when the copy effect's own options amount to exactly
 *  that stamp (the rebuild re-applies the stamp AS the options, so options
 *  that add anything — an inherited member, an art override, a granted
 *  trigger — keep reporting); and the layer-5 colour and mana-cost overrides
 *  `applyCopy` derives from it (`colorOverride` with no layer timestamp, a
 *  `{}` cost). */
function copyExceptRebuildKeys(
    card: CardInstanceState,
    copyExcept: CopyExcept | undefined
): ReadonlySet<string> | undefined {
    if (!copyExcept) return undefined;
    const allowed = new Set<string>(["copyExcept"]);
    const options = card.copyOptions;
    if (
        options &&
        Object.keys(options).every((key) => key in copyExcept) &&
        JSON.stringify(copyExceptOf(undefined, options)) ===
            JSON.stringify(copyExcept)
    ) {
        allowed.add("copyOptions");
    }
    if (
        copyExcept.colorOverride &&
        card.colorOverride &&
        card.colorOverrideSeq === undefined &&
        sameStringSet(card.colorOverride.slice(), copyExcept.colorOverride)
    ) {
        allowed.add("colorOverride");
    }
    if (
        copyExcept.noManaCost &&
        card.manaCostOverride &&
        Object.keys(card.manaCostOverride).length === 0
    ) {
        allowed.add("manaCostOverride");
    }
    return allowed;
}

/** CR 712.6e (issue #4767) — the keys a BACK-FACE-UP modal permanent may treat
 *  as rebuild behaviour. Its entry names the back face (`presentedName`), and
 *  the builder re-stamps that face through `stampModalBackFace`, which
 *  writes exactly these two markers — so they are carried, not dropped. Only
 *  when the pair is the one that stamp would write: a `transformedFrom` that
 *  is not this twin's own front face is some other transform, and stays
 *  reported. */
function modalBackFaceRebuildKeys(
    card: CardInstanceState,
    zone: LowerableZone
): ReadonlySet<string> | undefined {
    if (zone !== "battlefield" || card.transformed !== true) return undefined;
    // The id `entryIdentity` lowered the entry's NAME from — under a face-down
    // mask (`faceDownOf`) or a copy (`copiedFrom`) that is the stamped twin,
    // not the presented sentinel / copy source.
    const presented =
        card.faceDownOf ??
        card.copiedFrom ??
        (card.card as { id?: string }).id ??
        "";
    const frontId = modalBackFaceParentId(presented);
    if (!frontId || card.transformedFrom !== frontId) return undefined;
    return new Set(["transformed", "transformedFrom"]);
}

const TRANSFORM_MARKER_KEYS: ReadonlySet<string> = new Set([
    "transformed",
    "transformedFrom",
]);

function unionKeys(
    a: ReadonlySet<string> | undefined,
    b: ReadonlySet<string> | undefined
): ReadonlySet<string> | undefined {
    if (!a) return b;
    if (!b) return a;
    return new Set([...a, ...b]);
}

/** CR 208.2 / 613.1e / 105.3 (issue #3459) — the keys THIS CARD may treat as
 *  rebuild behaviour because its own lowered animation regenerates them. Every
 *  one of them is conditional, which is why none is a row in
 *  `CARD_STATE_ALLOWLIST`.
 *
 *  `animation` is allowlisted exactly when the call was LOWERED. The record's
 *  every field either rides in that call or is regenerated by it
 *  (`savedPower`/`savedToughness` are the pre-animation anchor — undo
 *  bookkeeping, the class the tap trio rejected in issue #3451; `seq` is a
 *  CR 613.7 stamp the rebuild re-mints, in the order `lowerTimestampOrder`
 *  carries). A global row would also cover a record on a card OUTSIDE the
 *  battlefield, where `lowerAnimation` never runs: that cannot happen today
 *  (`resetBattlefieldTransientState` reverts an animation on the way out,
 *  CR 400.7), but it would be an invariant in another module silently holding
 *  this report open, and a record that did survive a departure would vanish
 *  with no note.
 *
 *  `colorOverride` / `temporaryColorOverrides` are written identically by the
 *  `setColor` Op's primitive and by an animate clause's `colors` (one shared
 *  write, `applyColorOverrideToPermanent`), so the fields cannot say who set
 *  them. Allowlisting them outright would trade an honest "not captured" line
 *  for a verdict filed on a board whose colours the rebuild never restores —
 *  the one failure downstream can never detect. So each is skipped only when
 *  its live value is exactly what re-executing the lowered animation writes:
 *
 *   - `colorOverride` — equal, as a SET, to the animation's own `colors`
 *     (and its `colorOverrideSeq`, when it is the animation's own stamp);
 *   - `temporaryColorOverrides` — exactly ONE row: the same colours and the
 *     same resolved boundary (the rebuild re-resolves the lowered `duration`
 *     against the same controller, so the two must agree phase for phase). A
 *     second row is an EARLIER override (the indefinite base) or an
 *     overlapping one the animation falls back to, which the rebuild has no
 *     field for and must keep reporting.
 *
 *  A `setColor`-sourced override on a permanent that is not animated at all, or
 *  whose animation stated different colours or a different boundary, therefore
 *  keeps its own line. */
function animationRebuildKeys(
    card: CardInstanceState,
    animated: AnimateSpec | undefined
): ReadonlySet<string> | undefined {
    if (!animated) return undefined;
    const allowed = new Set<string>(["animation"]);
    const colors = animated.colors;
    if (colors) {
        if (
            card.colorOverride &&
            sameStringSet(card.colorOverride.slice(), colors.slice())
        ) {
            allowed.add("colorOverride");
            // CR 613.7 — the animate clause stamps its colour set with the
            // animation's own timestamp, which the rebuild re-mints with it.
            if (card.colorOverrideSeq === card.animation?.seq) {
                allowed.add("colorOverrideSeq");
            }
        }
        const rows = card.temporaryColorOverrides;
        const temporary = rows?.length === 1 ? rows[0] : undefined;
        if (
            temporary &&
            sameStringSet(temporary.colors.slice(), colors.slice()) &&
            sameDuration(temporary.duration, card.animation?.duration)
        ) {
            allowed.add("temporaryColorOverrides");
        }
    }
    return allowed;
}

/** CR 611.2 — two resolved `Duration`s describing the same boundary. Compared
 *  member by member rather than by `JSON.stringify`, so key order cannot decide
 *  whether a colour override is rebuild behaviour. */
function sameDuration(
    a: Duration | undefined,
    b: Duration | undefined
): boolean {
    if (a === undefined || b === undefined) return a === b;
    return (
        a.phase === b.phase &&
        (a.skip ?? 0) === (b.skip ?? 0) &&
        a.playerId === b.playerId
    );
}

/**
 * The prefix every combat loss `lowerCombat` reports carries (issue #3458
 * review).
 *
 * It is a CONTRACT, not a formatting habit: `lowerDecision`
 * (`gre/ai/verdicts/lowering.ts`) refuses a verdict whose lowering dropped any
 * combat fact, because the candidate-list comparison it otherwise relies on
 * cannot see one. An attack redirected at a planeswalker (CR 508.1b) admits
 * exactly the same blocks as an attack on the face (CR 509.1a), so the two
 * lists match move for move while the boards differ — the same argument the
 * stack sites already make (`stack-not-lowerable` /
 * `stack-rebuild-mismatch`, issue #3514). Exported so the refusal keys off this constant rather than off
 * a string literal repeated in another file.
 */
export const COMBAT_DROPPED_PREFIX = "combat:";

/** Generic "combat state the spec has no field for" detector: a key whose
 *  `COMBAT_STATE_DISPOSITIONS` row is not lowered, present with a value. */
function reportCombatResidue(
    combat: NonNullable<GameState["combat"]>,
    dropped: string[]
): void {
    const extra = Object.keys(combat).filter(
        (key) =>
            !COMBAT_STATE_ALLOWLIST.has(key) &&
            (combat as Record<string, unknown>)[key] !== undefined
    );
    if (extra.length > 0) {
        dropped.push(
            `combat: live-only state not captured (${extra.sort().join(", ")})`
        );
    }
}

/** What `lowerCombat` has bound when it lowers the open facts: the attacker
 *  SLOTS and the live blockers in the order `lowered.blockers` lists them,
 *  and the reference writer that reports a list the builder would not bind
 *  back (`undefined`). */
type CombatLoweringContext = {
    state: GameState;
    combat: NonNullable<GameState["combat"]>;
    lowered: NonNullable<ScenarioSpec["combat"]>;
    dropped: string[];
    mySeatId: string;
    attackerSlots: string[];
    blockerIds: string[];
    active: CardInstanceState[];
    defending: CardInstanceState[];
    refsOn: (
        battlefield: CardInstanceState[],
        cards: CardInstanceState[],
        role: string
    ) => ScenarioCombatantRef[] | undefined;
};

/**
 * CR 508.1g / 508.1h / 509.1a / 702.22c (issue #12964) — lower the facts of a
 * declaration still OPEN, or recorded by one: the exert and enlist costs, the
 * selected blocker, the attacking bands and a parked attack cost; then an open
 * damage assignment (`lowerOpenDamage`). What cannot be named is reported.
 *
 * Once the declaration is CONFIRMED the exert and enlist costs are paid
 * (`payDeclaredExertCosts`, `payDeclaredEnlistCosts`) and their lists are a
 * record no rule reads again, so an entry whose creature has since left the
 * battlefield is no loss. While it is open the entry is a choice the
 * confirmation will pay, and one the spec cannot name is reported.
 *
 * A band's `bandId` is not carried: it is a handle the client passes back to
 * dissolve the band, minted from the members' ids (`bandIdFor`), and the
 * rebuild mints it afresh from the rebuilt members.
 */
function lowerOpenCombatFacts(ctx: CombatLoweringContext): void {
    const { combat, lowered, dropped, attackerSlots, active } = ctx;
    const liveSlot = (id: string): number => attackerSlots.indexOf(id);
    const choiceLost = (what: string): void => {
        if (combat.confirmed) return;
        dropped.push(
            `${COMBAT_DROPPED_PREFIX} ${what} names a creature the spec cannot place among the attackers or on the attacking battlefield (CR 508.1g) — not lowered`
        );
    };

    const exerted: number[] = [];
    const exertList = combat.exertedIds ?? [];
    for (let i = 0; i < exertList.length; i++) {
        const index = liveSlot(exertList[i]);
        if (index === -1) choiceLost("an exert choice");
        else exerted.push(index);
    }
    if (exerted.length > 0) lowered.exerted = exerted;

    const enlistPairs: { attacker: number; enlisted: CardInstanceState }[] = [];
    const enlistList = combat.enlists ?? [];
    for (let i = 0; i < enlistList.length; i++) {
        const pair = enlistList[i];
        const attacker = liveSlot(pair.attackerId);
        const enlisted = active.find((card) => card.id === pair.enlistedId);
        if (attacker === -1 || !enlisted || enlisted.faceDown) {
            choiceLost("an enlist choice");
            continue;
        }
        enlistPairs.push({ attacker, enlisted });
    }
    if (enlistPairs.length > 0) {
        const refs = ctx.refsOn(
            active,
            enlistPairs.map((pair) => pair.enlisted),
            "enlisted"
        );
        if (refs) {
            lowered.enlists = enlistPairs.map((pair, i) => ({
                attacker: pair.attacker,
                enlisted: refs[i],
            }));
        }
    }

    if (combat.pendingBlockerId !== undefined) {
        const blocker = ctx.defending.find(
            (card) => card.id === combat.pendingBlockerId
        );
        const refs = blocker
            ? ctx.refsOn(ctx.defending, [blocker], "selected-blocker")
            : undefined;
        if (refs) lowered.pendingBlocker = refs[0];
        else if (!blocker) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} the selected blocker (CR 509.1a) is not on the defending battlefield — not lowered`
            );
        }
    }

    const bands: number[][] = [];
    const bandList = combat.bands ?? [];
    for (let i = 0; i < bandList.length; i++) {
        const slots = bandList[i].memberIds.map(liveSlot);
        if (slots.includes(-1)) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} an attacking band (CR 702.22c) names a creature in no attacker slot — not lowered`
            );
            continue;
        }
        bands.push(slots);
    }
    if (bands.length > 0) lowered.bands = bands;

    lowerAttackTax(ctx);
    lowerOpenDamage(ctx);
}

/**
 * CR 508.1g / 508.1h (issue #12964) — a parked attack cost, lowered as what the
 * player has done towards it. What is OWED is re-derived on the rebuilt board
 * by the engine's own charge, so it is checked here: the same charge run on
 * this board, unparked, must park exactly the live cost, or the rebuild would
 * ask for another and the difference is reported.
 */
function lowerAttackTax(ctx: CombatLoweringContext): void {
    const { state, combat, dropped, active } = ctx;
    const mana = combat.pendingAttackManaTax;
    const sacrifice = combat.pendingAttackSacrifice;
    if (!mana && !sacrifice) return;
    const probe = structuredClone(state);
    probe.combat!.pendingAttackManaTax = undefined;
    probe.combat!.pendingAttackSacrifice = undefined;
    const owed = (derive: () => unknown): string | undefined => {
        try {
            return JSON.stringify(derive());
        } catch {
            return undefined;
        }
    };
    const onActive = (ids: string[], role: string) => {
        const cards = ids.map((id) => active.find((card) => card.id === id));
        if (cards.some((card) => !card || card.faceDown)) return undefined;
        return ctx.refsOn(active, cards as CardInstanceState[], role);
    };
    const tax: NonNullable<ScenarioSpec["combat"]>["attackTax"] = {};
    if (mana) {
        const derived = owed(() =>
            beginAttackManaTax(probe)
                ? { ...probe.combat!.pendingAttackManaTax, tappedLandIds: [] }
                : undefined
        );
        const tapped = onActive(mana.tappedLandIds, "attack-tax-mana");
        if (
            derived === JSON.stringify({ ...mana, tappedLandIds: [] }) &&
            tapped
        ) {
            tax.mana = { tapped };
        } else {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} the parked mana attack tax (CR 508.1h) is not the one this board charges, or a source tapped for it cannot be named — not lowered`
            );
        }
    }
    if (sacrifice) {
        const derived = owed(() => attackSacrificeTaxSelection(probe));
        const picked = onActive(sacrifice.picked, "attack-tax-sacrifice");
        if (
            derived === JSON.stringify({ ...sacrifice, picked: [] }) &&
            picked
        ) {
            tax.sacrifice = { picked };
        } else {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} the parked land-sacrifice attack tax (CR 508.1h) is not the one this board charges, or a land picked for it cannot be named — not lowered`
            );
        }
    }
    if (tax.mana || tax.sacrifice) ctx.lowered.attackTax = tax;
}

/**
 * CR 510.1 / 702.22j (issue #12964) — an OPEN combat damage assignment
 * (`damageConfirmed === false`): each source by its place in the combat, its
 * division so far, who assigns it, and the seats that confirmed. Once the
 * damage is dealt the four fields are what the step LEFT, not a fact any later
 * window reads — every reader gates on `damageConfirmed === false` and the
 * next damage step writes all four afresh — so a settled step lowers nothing.
 */
function lowerOpenDamage(ctx: CombatLoweringContext): void {
    const { state, combat, dropped, attackerSlots, blockerIds } = ctx;
    if (combat.damageConfirmed !== false) return;
    const seatOf = (playerId: string): "me" | "opp" | undefined =>
        state.players.some((p) => p.id === playerId)
            ? playerId === ctx.mySeatId
                ? "me"
                : "opp"
            : undefined;
    const sideOf = (id: string): ScenarioCombatSide | undefined => {
        const attacker = attackerSlots.indexOf(id);
        if (attacker !== -1) return { attacker };
        const blocker = blockerIds.indexOf(id);
        return blocker !== -1 ? { blocker } : undefined;
    };
    const recipientOf = (id: string): ScenarioDamageRecipient | undefined => {
        const side = sideOf(id);
        if (side) return side;
        const player = seatOf(id);
        if (player) return { player };
        const permanent = ctx.defending.find((card) => card.id === id);
        if (!permanent || permanent.faceDown) return undefined;
        const nth = nthAmongSameNamed(ctx.defending, id);
        return {
            permanent: presentedName(permanent),
            ...(nth > 0 ? { nth } : {}),
        };
    };
    const lost = (what: string): void => {
        dropped.push(
            `${COMBAT_DROPPED_PREFIX} the open combat damage assignment (CR 510.1) names ${what} the spec cannot place — not lowered`
        );
    };
    const splits = combat.damageAssignments ?? {};
    const assigners = combat.damageAssignerIds ?? {};
    const sources = [
        ...new Set([...Object.keys(splits), ...Object.keys(assigners)]),
    ];
    const assignments: ScenarioDamageAssignment[] = [];
    for (let i = 0; i < sources.length; i++) {
        const sourceId = sources[i];
        const source = sideOf(sourceId);
        if (!source) {
            lost("a source");
            continue;
        }
        const entry: ScenarioDamageAssignment = { source };
        const assignerId = assigners[sourceId];
        if (assignerId !== undefined) {
            const seat = seatOf(assignerId);
            if (!seat) {
                lost("an assigner");
                continue;
            }
            entry.assigner = seat;
        }
        const split = splits[sourceId];
        if (split) {
            const parts = Object.entries(split).map(([to, amount]) => ({
                to: recipientOf(to),
                amount,
            }));
            if (parts.some((part) => !part.to)) {
                lost("a recipient");
                continue;
            }
            entry.split = parts as {
                to: ScenarioDamageRecipient;
                amount: number;
            }[];
        }
        assignments.push(entry);
    }
    const confirmedBy = (combat.damageAssignmentConfirmedBy ?? []).map(seatOf);
    if (confirmedBy.some((seat) => !seat)) lost("a confirming player");
    const seats = confirmedBy.filter((seat): seat is "me" | "opp" => !!seat);
    ctx.lowered.damage = {
        assignments,
        ...(seats.length > 0 ? { confirmedBy: seats } : {}),
    };
}

/**
 * CR 508.1 / 509.1 / 506.4 (issue #3458) — lower the declared combat and the
 * per-turn attacked/blocked record onto `spec`, reporting what it cannot carry.
 *
 * The four declaration fields are written whenever `state.combat` EXISTS, even
 * all-empty: the builder creates its combat object from their presence, so an
 * empty-but-present combat (the open declare-attackers step) round-trips as
 * itself rather than as no combat at all.
 */
function lowerCombat(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    mySeatId: string,
    handles: ReadonlyMap<string, string>
): void {
    const onBattlefield = (id: string): CardInstanceState | undefined =>
        state.players[0].battlefield.find((c) => c.id === id) ??
        state.players[1].battlefield.find((c) => c.id === id);
    // The SPEC's frame, not the live one: the rebuild's `"me"` is whichever
    // seat ITS OWN `mySeatId` names (issue #3786, not always `players[0]`),
    // so every list below must be emitted in `seatOrder`'s order — [that
    // seat, the other one] — for the builder's own resolution to land on the
    // same permanents.
    const seatOrder = [
        state.players.find((p) => p.id === mySeatId)!,
        state.players.find((p) => p.id !== mySeatId)!,
    ];
    const activeSide = seatOrder.find((p) => p.id === state.activePlayerId);
    const defendingSide = seatOrder.find((p) => p.id !== state.activePlayerId);

    /** CR 708.6 — what a combat list names `card` by: its handle when it is
     *  face down (it has no name, CR 708.2a), its presented name otherwise. */
    const referenceOf = (card: CardInstanceState): string =>
        handles.get(card.id) ?? presentedName(card);
    /** The instances the BUILDER's `resolveCombatants` would bind these
     *  references to — an `nth` reference's own permanent first, then a
     *  handle's own permanent, else the first untaken match by presented name,
     *  in the given battlefield order. `null` when a reference has no match. */
    const asTheBuilderWould = (
        battlefields: CardInstanceState[][],
        refs: ScenarioCombatantRef[]
    ): string[] | null => {
        const taken = new Set<string>();
        const exact: (string | undefined)[] = [];
        for (let i = 0; i < refs.length; i++) {
            const ref = refs[i];
            if (typeof ref === "string") {
                exact.push(undefined);
                continue;
            }
            const found = battlefields
                .flat()
                .filter((c) => !c.faceDown && presentedName(c) === ref.name)[
                ref.nth
            ];
            if (!found || taken.has(found.id)) return null;
            taken.add(found.id);
            exact.push(found.id);
        }
        const ids: string[] = [];
        for (let i = 0; i < refs.length; i++) {
            const bound = exact[i];
            if (bound !== undefined) {
                ids.push(bound);
                continue;
            }
            const name = combatantRefName(refs[i]);
            const found = battlefields
                .flat()
                // A face-down permanent matches only by its handle: it
                // presents the sentinel, whose name the catalogue cannot
                // resolve (issue #3554).
                .find(
                    (c) =>
                        !taken.has(c.id) &&
                        (c.faceDown
                            ? handles.get(c.id) === name
                            : presentedName(c) === name)
                );
            if (!found) return null;
            taken.add(found.id);
            ids.push(found.id);
        }
        return ids;
    };

    /** CR 508.1a / 509.1a — the references that name `cards` on
     *  `battlefield`. Bare names when the builder would bind them back to
     *  these permanents; otherwise every entry with a same-named permanent
     *  beside it carries its `nth` among them. Two same-named creatures where
     *  only one is in combat is ordinary (two Savannah Lions, one held back),
     *  and a bare name cannot say which: the rebuild would hand the combat
     *  role to the other copy along with every per-instance fact it carried
     *  (its counters, its damage, its tapped state). */
    const referencesOf = (
        battlefield: CardInstanceState[],
        cards: CardInstanceState[]
    ): ScenarioCombatantRef[] => {
        const bare = cards.map(referenceOf);
        const rebound = asTheBuilderWould([battlefield], bare);
        if (
            rebound &&
            sameStringList(
                rebound,
                cards.map((card) => card.id)
            )
        ) {
            return bare;
        }
        return cards.map((card, index): ScenarioCombatantRef => {
            if (card.faceDown) return bare[index];
            const name = bare[index];
            const sameNamed = battlefield.filter(
                (c) => !c.faceDown && presentedName(c) === name
            );
            if (sameNamed.length < 2) return name;
            return { name, nth: sameNamed.indexOf(card) };
        });
    };

    /** A reference list is only lowered if the builder would bind it back to
     *  the SAME permanents — the guard on {@link referencesOf}, which a
     *  battlefield whose same-named permanents cannot be told apart even by
     *  position still fails. Reported, so the verdict path refuses instead of
     *  judging another board: the candidate list would still match, because
     *  `describeMove` renders both copies as the same sentence. */
    const bindsBack = (
        battlefields: CardInstanceState[][],
        names: ScenarioCombatantRef[],
        liveIds: string[],
        role: string
    ): boolean => {
        const rebound = asTheBuilderWould(battlefields, names);
        if (rebound && sameStringList(rebound, liveIds)) return true;
        dropped.push(
            `${COMBAT_DROPPED_PREFIX} two identically-named permanents differ in their ${role} role — a presented card name cannot say WHICH one, so the rebuild would bind the other copy`
        );
        return false;
    };

    const combat = state.combat;
    const lowered: NonNullable<ScenarioSpec["combat"]> = {};
    // The live attackers, and every lowered attacker SLOT — those plus the
    // departed ones, in the record's own order. `blocking` indexes the slots.
    const attackerIds: string[] = [];
    const attackerSlots: string[] = [];
    const departedAttackers: ScenarioDepartedAttacker[] = [];
    const departedBlockers: ScenarioDepartedBlocker[] = [];

    /**
     * CR 506.4 / 608.2h (issue #10120) — where the card that was the departed
     * combatant `tombstone` sits now, for the rebuild to key its last-known
     * lookup by. Three answers:
     *
     *  - a card in a zone the spec names → `now`;
     *  - no object at all — a token that ceased to exist (CR 111.7), or a
     *    tombstone a later departure of the same card superseded — → nothing:
     *    no id is left for a lookup to be asked with;
     *  - a card that IS somewhere and cannot be named (a library, the stack,
     *    face down, a hidden hand) → reported. The slot is still lowered, so
     *    the combat's history survives; what the rebuild loses is exactly the
     *    lookup by that card's id, and the note says so.
     */
    const departedNow = (
        tombstone: string,
        role: string
    ): { now?: ScenarioZoneObjectRef } => {
        const original = Object.entries(combat?.departedCombatants ?? {}).find(
            ([, retired]) => retired === tombstone
        )?.[0];
        if (original === undefined) return {};
        const now = lowerZoneObjectRef(state, original, (playerId) =>
            playerId === mySeatId ? "me" : "opp"
        );
        if (now !== undefined && now !== "absent") return { now };
        const card = findCardInAnyZone(state, original);
        const inFlight = state.stack.some((item) => item.id === original);
        const ceased = card ? card.isToken === true : !inFlight;
        if (!ceased) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} ${role} that left the battlefield (CR 506.4) is now a card the spec cannot name — in a library, on the stack, face down or in a hidden hand — so the rebuild cannot answer what it was attacking or blocking by that card's id (CR 608.2h)`
            );
        }
        return {};
    };

    if (combat) {
        const idList = combat.attackerIds;
        for (let i = 0; i < idList.length; i++) {
            const id = idList[i];
            const attacker = onBattlefield(id);
            if (!attacker && isDepartedCombatantId(id)) {
                departedAttackers.push({
                    slot: attackerSlots.length,
                    ...departedNow(id, "an attacker"),
                });
                attackerSlots.push(id);
                continue;
            }
            if (!attacker) {
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} an attacker is on no battlefield — not lowered`
                );
                continue;
            }
            if (attacker.faceDown && !handles.has(id)) {
                // A face-down permanent with no handle (a face-down token, or
                // one whose identity the state does not carry) PRESENTS as
                // the CR 708.2 sentinel, which is not a catalogue name the
                // builder could resolve. Reported rather than named wrong.
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} a FACE-DOWN permanent is in combat — a face-down creature has no card name for the spec to reference`
                );
                continue;
            }
            attackerIds.push(id);
            attackerSlots.push(id);
        }
        lowered.attackers = referencesOf(
            activeSide?.battlefield ?? [],
            attackerIds.map((id) => onBattlefield(id)!)
        );
        lowered.confirmed = combat.confirmed;
        lowered.blockers = [];
        const blockerIds: string[] = [];
        const entries2 = Object.entries(combat.blockerAssignments);
        for (let i = 0; i < entries2.length; i++) {
            const [blockerId, blockedIds] = entries2[i];
            const blocker = onBattlefield(blockerId);
            // CR 506.4 (issue #10120) — a blocker that left the battlefield
            // keeps its assignment under a tombstone, and is lowered as the
            // departed slot it is.
            const departed = !blocker && isDepartedCombatantId(blockerId);
            if (!blocker && !departed) {
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} a blocker is on no battlefield — its assignment is not lowered`
                );
                continue;
            }
            if (blocker?.faceDown && !handles.has(blockerId)) {
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} a FACE-DOWN permanent is in combat — a face-down creature has no card name for the spec to reference`
                );
                continue;
            }
            const named = blocker
                ? `"${referenceOf(blocker)}"`
                : "a blocker that left the battlefield";
            // The attackers it was declared against, as INDEXES into the
            // attacker slots — the one edge two identical attacking creatures
            // make a name unable to state (CR 509.1a).
            const blocking = blockedIds
                .map((id) => attackerSlots.indexOf(id))
                .filter((index) => index !== -1);
            if (blocking.length !== blockedIds.length) {
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} ${named} blocks a creature that is no longer among the declared attackers — that assignment is not lowered`
                );
            }
            if (blocking.length === 0) {
                // CR 509.1g — a blocking creature blocks at least one
                // attacker. An entry whose array is empty is `isBlocking`
                // with nothing to carry it, so the flag would come back unset.
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} ${named} is recorded as blocking nothing — the spec has no entry for a blocker with no attacker, so it comes back NOT blocking`
                );
                continue;
            }
            if (!blocker) {
                departedBlockers.push({
                    blocking,
                    ...departedNow(blockerId, "a blocker"),
                });
                continue;
            }
            lowered.blockers.push({
                blocker: referenceOf(blocker),
                blocking,
            });
            blockerIds.push(blockerId);
        }
        const blockerRefs = referencesOf(
            defendingSide?.battlefield ?? [],
            blockerIds.map((id) => onBattlefield(id)!)
        );
        lowered.blockers.forEach((entry, index) => {
            entry.blocker = blockerRefs[index];
        });
        lowered.blockersConfirmed = combat.blockersConfirmed;
        if (departedAttackers.length > 0 || departedBlockers.length > 0) {
            lowered.departed = {
                ...(departedAttackers.length > 0
                    ? { attackers: departedAttackers }
                    : {}),
                ...(departedBlockers.length > 0
                    ? { blockers: departedBlockers }
                    : {}),
            };
        }

        // CR 509.1h — the rebuild re-derives this from the assignments through
        // the engine's own `recordBlockedAttackers`, so it is not a spec field.
        // Two shapes that derivation cannot reach: an attacker still recorded
        // as blocked whose blockers have all left combat (exactly what
        // CR 509.1h keeps true), and a record standing while the declaration
        // is not confirmed, which the seed never re-derives at all.
        const stillAssigned = new Set(
            Object.values(combat.blockerAssignments).flat()
        );
        const orphanBlocked = (combat.blockedAttackerIds ?? []).filter(
            (id) => !stillAssigned.has(id)
        );
        if (orphanBlocked.length > 0) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} ${orphanBlocked.length} attacker(s) recorded as blocked (CR 509.1h) with no blocker still assigned — the rebuild re-derives blocked status from the assignments, so they come back UNBLOCKED`
            );
        } else if (
            !combat.blockersConfirmed &&
            (combat.blockedAttackerIds ?? []).length > 0
        ) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} blocked attackers are recorded (CR 509.1h) while the block declaration is not confirmed — the rebuild only re-derives the record at confirmation, so it comes back empty`
            );
        }

        // CR 508.1b — the attackers attacking a planeswalker or a battle, by
        // attacker slot and the attacked permanent's position among its
        // same-named permanents on the defending battlefield. An entry the
        // spec cannot state — its attacker in no slot, its target gone from
        // that battlefield or face down — is reported, never re-aimed at the
        // player.
        const attackTargets: ScenarioAttackTarget[] = [];
        const targetEntries = Object.entries(combat.attackTargets ?? {});
        for (let i = 0; i < targetEntries.length; i++) {
            const [attackerId, targetId] = targetEntries[i];
            const slot = attackerSlots.indexOf(attackerId);
            const defendingField = defendingSide?.battlefield ?? [];
            const target = defendingField.find((card) => card.id === targetId);
            if (slot === -1 || !target || target.faceDown) {
                dropped.push(
                    `${COMBAT_DROPPED_PREFIX} an attack on a planeswalker or battle (CR 508.1b) names ${slot === -1 ? "a creature in no attacker slot" : "a permanent the defending battlefield does not show by name"} — not lowered`
                );
                continue;
            }
            const nth = nthAmongSameNamed(defendingField, targetId);
            attackTargets.push({
                attacker: slot,
                target: presentedName(target),
                ...(nth > 0 ? { nth } : {}),
            });
        }
        if (attackTargets.length > 0) lowered.attackTargets = attackTargets;

        lowerOpenCombatFacts({
            state,
            combat,
            lowered,
            dropped,
            mySeatId,
            attackerSlots,
            blockerIds,
            active: activeSide?.battlefield ?? [],
            defending: defendingSide?.battlefield ?? [],
            refsOn: (battlefield, cards, role) => {
                const refs = referencesOf(battlefield, cards);
                return bindsBack(
                    [battlefield],
                    refs,
                    cards.map((card) => card.id),
                    role
                )
                    ? refs
                    : undefined;
            },
        });

        // The name lists are only a faithful reference if the builder's own
        // resolution binds them back to THESE permanents.
        bindsBack(
            [activeSide?.battlefield ?? []],
            lowered.attackers,
            attackerIds,
            "attacking"
        );
        bindsBack(
            [defendingSide?.battlefield ?? []],
            lowered.blockers.map((entry) => entry.blocker),
            blockerIds,
            "blocking"
        );
        reportCombatResidue(combat, dropped);
        // CR 508.1b — the record survives what the attackers do not: when the
        // only creature that attacked the player was removed from combat, the
        // rebuild would stamp nothing.
        const attacked = combat.attackedPlayerIds;
        if (
            attacked !== undefined &&
            attacked.join() !== playersAttackedByAttackers(state)?.join()
        ) {
            dropped.push(
                `${COMBAT_DROPPED_PREFIX} attacked players no longer follow from the attackers (${attacked.join(", ")})`
            );
        }
    }

    // CR 506.4 / 508.4 — the per-turn record, lowered as the COMPLETE list of
    // creatures carrying it rather than as the declaration's complement. It is
    // not derivable from `attackers` in either direction: a creature removed
    // from combat (or a combat phase that has ended) keeps the flag with no
    // declaration left to read it off, and a creature PUT onto the battlefield
    // attacking is in `attackerIds` while carrying no flag at all — CR 508.4
    // says such a creature is "attacking" but "for the purposes of trigger
    // events and effects, they never `attacked`". The builder marks these
    // independently of the declaration for exactly that reason.
    const attackedThisTurn: {
        me?: ScenarioCombatantRef[];
        opp?: ScenarioCombatantRef[];
    } = {};
    const blockedThisTurn: {
        me?: ScenarioCombatantRef[];
        opp?: ScenarioCombatantRef[];
    } = {};
    for (let index = 0; index < seatOrder.length; index++) {
        const player = seatOrder[index];
        const seat = index === 0 ? ("me" as const) : ("opp" as const);
        // A face-down permanent is listed by its handle; one with none has
        // no reference at all (see `faceDownHandles`).
        const referable = (card: CardInstanceState) =>
            !card.faceDown || handles.has(card.id);
        const attacked = player.battlefield.filter(
            (card) => card.hasAttackedThisTurn && referable(card)
        );
        const blocked = player.battlefield.filter(
            (card) => card.hasBlockedThisTurn && referable(card)
        );
        if (attacked.length > 0) {
            attackedThisTurn[seat] = referencesOf(player.battlefield, attacked);
            bindsBack(
                [player.battlefield],
                attackedThisTurn[seat],
                attacked.map((card) => card.id),
                "attacked-this-turn"
            );
        }
        if (blocked.length > 0) {
            blockedThisTurn[seat] = referencesOf(player.battlefield, blocked);
            bindsBack(
                [player.battlefield],
                blockedThisTurn[seat],
                blocked.map((card) => card.id),
                "blocked-this-turn"
            );
        }
    }
    if (attackedThisTurn.me || attackedThisTurn.opp) {
        lowered.attackedThisTurn = attackedThisTurn;
    }
    if (blockedThisTurn.me || blockedThisTurn.opp) {
        lowered.blockedThisTurn = blockedThisTurn;
    }

    if (Object.keys(lowered).length > 0) spec.combat = lowered;
}

/** CR 400.2 (issue #3452) — the hand cards that HAVE an identity to lower.
 *  A view that could not see a card holds an opaque placeholder in its place
 *  (`PLACEHOLDER_CARD_ID`, seeded by the vs-AI adapter and by `determinize`);
 *  those carry no name, so they are counted into the spec's `hiddenHand`
 *  rather than named in `cards`. The difference between this list and the
 *  hand is the count. */
function visibleHand(player: PlayerState): CardInstanceState[] {
    return player.hand.filter(
        (card) => (card.card as { id?: string }).id !== PLACEHOLDER_CARD_ID
    );
}

/**
 * The prefix every stack loss `lowerStack` reports carries — the same contract
 * `COMBAT_DROPPED_PREFIX` is, and for the same reason: a caller that judges a
 * decision has to be able to REFUSE on a lost stack fact rather than read past
 * it, and a candidate list cannot see one (the opponent casting a second spell
 * in reply adds an object to the board without adding a move to the Bot's
 * options). Exported so the refusal keys off this constant rather than off a
 * string literal repeated in another file.
 */
export const STACK_DROPPED_PREFIX = "stack:";

/** The keys each kind of stack object carries, DERIVED from
 *  `STACK_ITEM_DISPOSITIONS` (ADR 0189): anything present and not named there
 *  for the item's kind is reported per item AND per field, and the whole stack
 *  is then withheld. */
const STACK_KEYS: Readonly<Record<StackEntryKind, ReadonlySet<string>>> = {
    spell: stackKeysCarriedBy("spell"),
    ability: stackKeysCarriedBy("ability"),
    trigger: stackKeysCarriedBy("trigger"),
    keywordTrigger: stackKeysCarriedBy("keywordTrigger"),
};

/** The announcement and structure every announced kind carries as its own:
 *  never a clone key, so the drift comparison of an ability or a trigger with
 *  its source skips them. */
const STACK_ITEM_ALLOWLIST: ReadonlySet<string> = new Set(
    [...STACK_KEYS.spell].filter(
        (key) => STACK_KEYS.ability.has(key) && STACK_KEYS.trigger.has(key)
    )
);

/**
 * The marker field each engine-owned keyword trigger carries (issue #9875) —
 * its subject's instance id, the one fact `resolveTopOfStack` dispatches on.
 * Exhaustive over `ScenarioKeywordTrigger`, and the ONLY way a marker is
 * admitted: a marker of a keyword not listed here classifies as nothing, so
 * its item is refused by name like any other unknown field.
 */
export const KEYWORD_TRIGGER_MARKER: Record<
    ScenarioKeywordTrigger,
    "reboundTrigger" | "madnessTrigger" | "warpTrigger"
> = {
    rebound: "reboundTrigger", // CR 702.88a
    madness: "madnessTrigger", // CR 702.35a
    warp: "warpTrigger", // CR 702.185a
};

/** Which keyword's engine-owned trigger `item` is, if any (issue #9875): an
 *  item with no ability id of either kind that carries exactly one known
 *  marker. Two markers at once is no object the engine builds, and classifies
 *  as nothing — both are then refused as unknown fields. */
export function keywordTriggerOf(
    item: StackItem
): ScenarioKeywordTrigger | undefined {
    if (item.abilityId !== undefined || item.triggeredAbilityId !== undefined) {
        return undefined;
    }
    const present = (
        Object.keys(KEYWORD_TRIGGER_MARKER) as ScenarioKeywordTrigger[]
    ).filter((keyword) => item[KEYWORD_TRIGGER_MARKER[keyword]] !== undefined);
    return present.length === 1 ? present[0] : undefined;
}

/** CR 601.2b (issue #10405) — the flag-shaped cast-mode markers set on
 *  `from`, a stack item or a `spell` entry alike, as `{ flag: true }` pairs:
 *  the shape both the lowering and the rebuild write. */
function castModeFlagsOf(
    from: Partial<Record<ScenarioCastModeFlag, unknown>>
): Partial<Record<ScenarioCastModeFlag, true>> {
    const flags: Partial<Record<ScenarioCastModeFlag, true>> = {};
    for (let i = 0; i < SCENARIO_CAST_MODE_FLAGS.length; i++) {
        const flag = SCENARIO_CAST_MODE_FLAGS[i];
        if (from[flag] === true) flags[flag] = true;
    }
    return flags;
}

/** CR 702.34a / 702.133a — the stack-departure records set on `from`, a
 *  stack item or a `spell` entry alike, as `{ flag: true }` pairs: the shape
 *  both the lowering and the rebuild write. */
function departureFlagsOf(
    from: Partial<Record<ScenarioSpellDepartureFlag, unknown>>
): Partial<Record<ScenarioSpellDepartureFlag, true>> {
    const flags: Partial<Record<ScenarioSpellDepartureFlag, true>> = {};
    for (let i = 0; i < SCENARIO_SPELL_DEPARTURE_FLAGS.length; i++) {
        const flag = SCENARIO_SPELL_DEPARTURE_FLAGS[i];
        if (from[flag] === true) flags[flag] = true;
    }
    return flags;
}

/** CR 702.27a / 702.88a / 106.6 — the bare-boolean cast riders set on
 *  `from`, a stack item or a `spell` entry alike, as `{ flag: true }` pairs:
 *  the shape both the lowering and the rebuild write. */
function riderFlagsOf(
    from: Partial<Record<ScenarioSpellRiderFlag, unknown>>
): Partial<Record<ScenarioSpellRiderFlag, true>> {
    const flags: Partial<Record<ScenarioSpellRiderFlag, true>> = {};
    for (let i = 0; i < SCENARIO_SPELL_RIDER_FLAGS.length; i++) {
        const flag = SCENARIO_SPELL_RIDER_FLAGS[i];
        if (from[flag] === true) flags[flag] = true;
    }
    return flags;
}

/** Whether a stack entry declares any cast rider — a fact only a spell
 *  carries (CR 601.2: only a spell is cast). */
function hasCastRider(entry: ScenarioStackItem): boolean {
    return (
        SCENARIO_SPELL_RIDER_FLAGS.some((f) => entry[f] !== undefined) ||
        entry.hasteWhileControlledBy !== undefined ||
        entry.originalCaster !== undefined ||
        entry.actingPlayer !== undefined ||
        entry.restrictedXManaOwed !== undefined ||
        entry.splicedCardIds !== undefined ||
        entry.targetAmounts !== undefined
    );
}

/** CR 702.27a / 702.88a / 106.6 / 702.62a / 601.2h / 702.47c / 601.2d — a
 *  `spell` entry's cast riders, stamped as the cast commit stamps them: the
 *  boolean riders, the seats as the rebuilt player ids, the spliced ids and
 *  the restricted X verbatim, the division keyed by the REBUILT targets (a
 *  `0` amount is a target the record gives nothing, and writes no key). */
function rebuildCastRiders(
    entry: ScenarioStackItem,
    index: number,
    targets: readonly TargetSelection[] | undefined,
    seatPlayer: (seat: "me" | "opp") => PlayerState
): Partial<StackItem> {
    const out: Partial<StackItem> = { ...riderFlagsOf(entry) };
    if (entry.hasteWhileControlledBy !== undefined) {
        out.hasteWhileControlledBy = seatPlayer(
            entry.hasteWhileControlledBy
        ).id;
    }
    if (entry.originalCaster !== undefined) {
        out.originalCasterId = seatPlayer(entry.originalCaster).id;
    }
    if (entry.actingPlayer !== undefined) {
        out.actingPlayerId = seatPlayer(entry.actingPlayer).id;
    }
    if (entry.restrictedXManaOwed !== undefined) {
        out.restrictedXManaOwed = entry.restrictedXManaOwed;
    }
    if (entry.splicedCardIds !== undefined && entry.splicedCardIds.length > 0) {
        out.splicedCardIds = [...entry.splicedCardIds];
    }
    if (entry.targetAmounts !== undefined) {
        const slots = targets ?? [];
        if (slots.length !== entry.targetAmounts.length) {
            throw new Error(
                `buildStateFromScenario: stack index ${index} declares ${entry.targetAmounts.length} divided amount(s) for ${slots.length} target(s) — the division is one amount per announced target (CR 601.2d).`
            );
        }
        const amounts: Record<string, number> = {};
        for (let i = 0; i < slots.length; i++) {
            if (entry.targetAmounts[i] !== 0) {
                amounts[targetKey(slots[i])] = entry.targetAmounts[i];
            }
        }
        if (Object.keys(amounts).length > 0) out.targetAmounts = amounts;
    }
    return out;
}

/** The lowering's half of {@link rebuildCastRiders}, over a SPELL item. A
 *  division keyed by an object that is none of the item's targets has no
 *  slot to be declared in, and is refused through `refuse` rather than
 *  dropped. */
function lowerCastRiders(
    item: StackItem,
    seatOf: (playerId: string) => "me" | "opp",
    refuse: (field: string, reason: string) => void
): Partial<ScenarioStackItem> {
    const out: Partial<ScenarioStackItem> = { ...riderFlagsOf(item) };
    if (item.hasteWhileControlledBy !== undefined) {
        out.hasteWhileControlledBy = seatOf(item.hasteWhileControlledBy);
    }
    if (item.originalCasterId !== undefined) {
        out.originalCaster = seatOf(item.originalCasterId);
    }
    if (item.actingPlayerId !== undefined) {
        out.actingPlayer = seatOf(item.actingPlayerId);
    }
    if (item.restrictedXManaOwed !== undefined) {
        out.restrictedXManaOwed = item.restrictedXManaOwed;
    }
    if (item.splicedCardIds !== undefined && item.splicedCardIds.length > 0) {
        out.splicedCardIds = [...item.splicedCardIds];
    }
    const division = item.targetAmounts;
    if (division !== undefined) {
        const keys = (item.targets ?? []).map(targetKey);
        const stray = Object.keys(division).filter(
            (key) => !keys.includes(key) && carriesValue(division[key])
        );
        if (stray.length > 0) {
            refuse(
                "targetAmounts",
                "its announced division gives an amount to an object that is not one of its targets — the spec declares one amount per target (CR 601.2d)"
            );
        } else {
            const amounts = keys.map((key) => division[key] ?? 0);
            if (amounts.some((amount) => amount !== 0)) {
                out.targetAmounts = amounts;
            }
        }
    }
    return out;
}

/** CR 700.2a / 601.2h — the announcement facts every declared kind but a
 *  keyword trigger may carry: the chosen modes with their target spans, and
 *  the mana spent to pay the cost. Copied, so the rebuilt item never shares an
 *  array or a record with the spec. */
function announcedRecord(
    entry: ScenarioStackItem
): Pick<StackItem, "chosenModeIds" | "modeTargetCounts" | "notedManaSpent"> {
    return {
        ...(entry.chosenModeIds
            ? { chosenModeIds: [...entry.chosenModeIds] }
            : {}),
        ...(entry.modeTargetCounts
            ? { modeTargetCounts: [...entry.modeTargetCounts] }
            : {}),
        ...(entry.notedManaSpent
            ? { notedManaSpent: { ...entry.notedManaSpent } }
            : {}),
    };
}

/**
 * CR 607.2q — the cards exiled to pay a spell's cost, named among the cards
 * in their owner's exile. An id no longer in exile is DROPPED: the resolution
 * counts only the ids still there (`cardsStillExiled`), so declaring it would
 * add a card the live game does not count. A card still in exile the spec
 * cannot name (face down, CR 708.2; a hidden placeholder) is still counted,
 * so it refuses instead — `undefined`.
 */
function lowerCastExiled(
    state: GameState,
    ids: readonly string[],
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioExiledCardRef[] | undefined {
    const refs: ScenarioExiledCardRef[] = [];
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const owner = state.players.find((p) =>
            p.exile.some((c) => c.id === id)
        );
        if (!owner) continue;
        const card = owner.exile.find((c) => c.id === id)!;
        // CR 111.7 — a token in exile has ceased to exist; the next SBA
        // sweep removes it before anything can count it.
        if (card.isToken) continue;
        if (
            card.faceDown ||
            (card.card as { id?: string }).id === PLACEHOLDER_CARD_ID
        ) {
            return undefined;
        }
        const nth = nthAmongSameNamed(owner.exile, id);
        refs.push({
            name: presentedName(card),
            seat: seatOf(owner.id),
            ...(nth > 0 ? { nth } : {}),
        });
    }
    return refs;
}

/** CR 118.8 / 608.2h — the cost victim's last-known characteristics, as
 *  data. Its `card` is named only where the spec can place it; nothing reads
 *  the id at resolution, so an unnameable victim simply loses it. */
function lowerCostSnapshot(
    state: GameState,
    snapshot: NonNullable<StackItem["additionalSacrificeSnapshot"]>,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioCostSnapshot {
    const { cardInstanceId, ...characteristics } = snapshot;
    const card =
        cardInstanceId !== undefined
            ? lowerZoneObjectRef(state, cardInstanceId, seatOf)
            : undefined;
    return {
        ...(card !== undefined && card !== "absent" ? { card } : {}),
        ...structuredClone(characteristics),
    };
}

/** CR 602.2b / 608.2h — the permanent an activation tapped, as the entry
 *  declares it. While it is on the battlefield the resolution reads it LIVE
 *  (`$costTapped`), so it must be named there; once it has left, its last
 *  known power and toughness are what is read, and `card` is only its
 *  identity — named where the spec can place it, omitted where it cannot.
 *  `undefined` is a record no declaration reproduces: an object the
 *  resolution would read live and the spec cannot name on the battlefield. */
function lowerCostTapped(
    state: GameState,
    tapped: NonNullable<StackItem["costTapped"]>,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioCostTapped | undefined {
    const ref = lowerZoneObjectRef(state, tapped.id, seatOf);
    const card = ref !== undefined && ref !== "absent" ? ref : undefined;
    if (tapped.lkiPower === undefined) {
        return card?.zone === "battlefield" ? { card } : undefined;
    }
    return {
        ...(card !== undefined ? { card } : {}),
        lkiPower: tapped.lkiPower,
        ...(tapped.lkiToughness !== undefined
            ? { lkiToughness: tapped.lkiToughness }
            : {}),
    };
}

/** CR 118.8 / 608.2h — the rebuild's half of {@link lowerCostSnapshot}: the
 *  declared values verbatim, the victim's id remapped to the rebuilt card. */
function rebuildCostSnapshot(
    declared: ScenarioCostSnapshot,
    resolve: (ref: ScenarioZoneObjectRef) => string
): NonNullable<StackItem["additionalSacrificeSnapshot"]> {
    const { card, ...characteristics } = declared;
    return {
        ...(card !== undefined ? { cardInstanceId: resolve(card) } : {}),
        ...structuredClone(characteristics),
    };
}

/** CR 118.8 / 608.2h — whether a `trigger` entry may carry a cost snapshot:
 *  one sourced from a card in a zone (the battlefield, or the zone a departed
 *  source left for). Its item spreads that card, and the card carried the
 *  snapshot of the spell it was — but the save codec keeps the snapshot on a
 *  stack item only (`compactStackItem`), never on a permanent (`compactCard`),
 *  so once the game is saved the item holds a snapshot its source no longer
 *  does. The trigger's resolution reads the ITEM's (`getAdditionalSacrifice*`
 *  on the resolving item), so the entry carries it. A cast trigger sourced
 *  from its spell on the stack spreads the spell entry's own instead. */
function snapshotRidesTrigger(entry: ScenarioStackItem): boolean {
    return entry.kind === "trigger" && entry.source?.zone !== "stack";
}

/**
 * The CLONE keys an `ability` item may additionally carry, because its item is
 * a `structuredClone` of its source permanent (CR 608.2h) and the rebuild
 * clones the REBUILT source — so every one of them is already lowered, and
 * already residue-checked, on the source's own `ScenarioCard` entry
 * (`lowerCard` / `CARD_STATE_ALLOWLIST`). Checking them a second time here
 * would report the same fact twice and refuse positions the spec carries
 * perfectly.
 *
 * What this does NOT excuse is a DIVERGENCE between the snapshot and the source
 * as it now stands — the counter put on the Port after its ability was
 * activated, the damage marked since. That is genuinely unexpressible (the
 * spec has one entry for the permanent, not two), so `lowerStack` compares the
 * two and reports every key they differ on.
 */
const STACK_ABILITY_CLONE_KEYS = CARD_STATE_ALLOWLIST;

/**
 * CR 613.1d / 613.1e — the layer 4/5 grant markers that DID stay on
 * `CardInstanceState`: DERIVED OUTPUT written only by `layers2to5DerivedFields`
 * (`gre/layers2to5.ts`), kept materialised for leaf readers with no board
 * (`state/declarations.ts`). Same class as the wire-only keys above — another
 * permanent's static writes them onto the source, the rebuild writes them
 * again. Real instance state (`counters`, `damageMarked`, `attachedTo`, combat
 * flags) is in neither list and stays compared.
 */
const LAYER_DERIVED_INSTANCE_KEYS: readonly (keyof CardInstanceState)[] = [
    "grantedSupertypes",
    "removedSupertypes",
    "grantedColors",
    "colorSet",
];

/**
 * CR 613.1 — the WIRE-ONLY derived characteristics (ADR 0082 decision 4):
 * every key `WireCharacteristics` names that `CardInstanceState` no longer
 * has. `gre/wireCharacteristics.ts` materialises them onto a projected
 * BATTLEFIELD card from the layer system — another permanent's static
 * ("each land is a Forest", CR 613.1d), an aura, a resolved pump — and never
 * onto a stack item, so a position read back from the wire (the verdict quiz)
 * shows the source one grant ahead of its clone whenever any such effect
 * applies to it. That is not a CR 608.2h snapshot diverging: the rebuild
 * re-derives the grant on the loaded board, and the source's own lowering
 * already reports what it cannot carry (`reportCardResidue`'s printed-baseline
 * line). The `Record` over the key difference makes `tsc` red on a wire key
 * added without its row.
 */
function wireOnlyDerivedKeys(): Record<
    Exclude<keyof WireCharacteristics, keyof CardInstanceState>,
    true
> {
    return {
        temporaryPTMods: true,
        textChanges: true,
        grantedTypes: true,
        suppressedTypes: true,
        grantedSubtypes: true,
        grantedSubtypesAdd: true,
        printedSubtypes: true,
        grantedStaticAbilities: true,
        removedKeywords: true,
    };
}

/**
 * The keys excluded from that comparison, with their reasons.
 *
 * `buildActivatedAbilityStackItem` clones the source BEFORE `recordActivation`
 * tallies the activation, so the live item is one activation behind its source
 * on `activationsThisTurn` — on EVERY {T} ability, which would make the
 * comparison above fire on every position it exists to judge. It is also inert:
 * every `oncePerTurn` reader looks the tally up on the BATTLEFIELD permanent
 * (`moves.ts`, `activation.ts`, `search.ts`, `evaluate.ts`), never on the stack
 * item, so the rebuilt clone carrying the source's current tally changes
 * nothing the position can be asked.
 *
 * The layer-derived grant markers (`wireOnlyDerivedKeys`,
 * `LAYER_DERIVED_INSTANCE_KEYS` above) are excluded because they are not the
 * snapshot's own state at all.
 */
const STACK_CLONE_DIVERGENCE_IGNORED = new Set<string>([
    "activationsThisTurn",
    // CR 606.3 — the loyalty twin of the tally above, inert on a clone for the
    // same reason: `loyaltyActivationsExhausted` reads the permanent being
    // activated, never a stack item's snapshot of it.
    "loyaltyActivationsThisTurn",
    // Issue #12465 — the three ability-keyed once-only records, inert on a
    // clone for the same reason. Exhaust (CR 702.177a) is recorded by
    // `recordActivation`, after the clone, so the live item is always one
    // exhaust behind its source; a capped trigger's tally (CR 603.2) and a
    // once-each-turn action (CR 603.2h) grow on the permanent while an earlier
    // item waits. Their readers (`exhaustGateOpen`, `collectTriggers`,
    // `cappedInstructionSource`) all read the permanent, never the item.
    "exhaustedAbilities",
    "triggersThisTurn",
    "actionsTakenThisTurn",
    // CR 603.4 — the mana-added record grows on the permanent the same way
    // (`noteManaAddedByAbility`), and its reader reads the permanent.
    "manaAddedByAbilitiesThisTurn",
    // CR 400.7 — the "put into a graveyard this turn" stamp names a GRAVEYARD
    // object, and its one reader is the card-kind target filter
    // (`targetFilters.ts`), which tests a card in a zone, never a stack item.
    // A dies-trigger spread from its card keeps the stamp after the card
    // leaves the graveyard (`noteGraveyardDeparture` clears it on the card
    // alone), so the item is one stamp ahead of its source and nothing can
    // ask the difference.
    "putIntoGraveyardThisTurn",
    ...Object.keys(wireOnlyDerivedKeys()),
    // The viewer's affordances (`unaffordableAbilityIds`, `mustAttack`): the
    // projection writes them on the permanent and never on the item.
    ...CARD_STATE_WIRE_ONLY_KEYS,
    ...LAYER_DERIVED_INSTANCE_KEYS,
]);

/**
 * CR 608.2h — the keys excluded from the drift comparison only while the
 * clone's source is still ON THE BATTLEFIELD, where the resolution reads the
 * live permanent rather than the item.
 *
 * `counters`: a counter put on or removed from the source while its ability
 * waits (a second activation, a modular trigger resolving above it) leaves the
 * item one count behind. Every reader of a stack item's counters answers from
 * elsewhere while the source can still be named: `counterRecordOf`
 * (`gre/state.ts`, behind `getCounterCount` / `getCounters`) reads the live
 * permanent first; a departure stamps `sourceLki` from the live permanent
 * (`removePermanentTo`), which it reads next; a phased-out source answers
 * with its own counters (CR 702.26d); and a leaves-the-battlefield trigger
 * reads its departure event. The item's own counters answer only for a source
 * that had already left when the item was built, the departed case below,
 * which stays compared.
 */
const STACK_CLONE_DIVERGENCE_IGNORED_ON_BATTLEFIELD = new Set<string>([
    "counters",
]);

/** The 0-based position of `instanceId` among the cards in `pool` — one
 *  seat's battlefield or graveyard — that present the SAME definition id: the
 *  `nth` a spec reference carries, read back. Falls back to 0 for a card that
 *  is not in the pool, which the callers have already established it is. */
function nthAmongSameNamed(
    pool: CardInstanceState[],
    instanceId: string
): number {
    const target = pool.find((card) => card.id === instanceId);
    if (!target) return 0;
    const defId = (target.card as { id?: string }).id;
    return pool
        .filter((card) => (card.card as { id?: string }).id === defId)
        .findIndex((card) => card.id === instanceId);
}

/**
 * CR 601.2c — one announced target, lowered into the spec's name-and-seat
 * vocabulary. `undefined` means "the spec cannot name this", which is a refusal
 * at the call site, never an omitted slot: the INDEX of a target is
 * load-bearing (`illegalTargetSlots`, `{ target: N }`), so a list one entry
 * short is a different announcement.
 */
function lowerStackTarget(
    state: GameState,
    item: StackItem,
    target: TargetSelection,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioStackTarget | undefined {
    switch (target.type) {
        case "player": {
            const player = state.players.find((p) => p.id === target.id);
            return player
                ? { kind: "player", seat: seatOf(player.id) }
                : undefined;
        }
        case "permanent": {
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const card = player.battlefield.find((c) => c.id === target.id);
                if (!card) continue;
                // CR 708.2 — a FACE-DOWN permanent has no name, and the two
                // halves of the spec disagree about it on purpose: `lowerCard`
                // places it under its face-UP identity plus `faceDown: true`
                // (`entryIdentity`), while a reference resolves on the
                // PRESENTED definition id, which is the face-down sentinel. So
                // neither name can find it — the face-up one matches no
                // presented id and the sentinel is registered by id only, so
                // `getCardByName` throws on it. Refused rather than named,
                // which is what keeps a Bolt on a morph a counted refusal
                // instead of a `rebuild-threw` far from the cause.
                if (card.faceDown) return undefined;
                const nth = nthAmongSameNamed(player.battlefield, card.id);
                return {
                    kind: "permanent",
                    name: presentedName(card),
                    seat: seatOf(player.id),
                    ...(nth > 0 ? { nth } : {}),
                };
            }
            return undefined;
        }
        case "graveyard-card": {
            const player = state.players.find((p) => p.id === target.playerId);
            const card = player?.graveyard.find((c) => c.id === target.id);
            if (!player || !card) return undefined;
            const nth = nthAmongSameNamed(player.graveyard, card.id);
            return {
                kind: "graveyard-card",
                name: presentedName(card),
                seat: seatOf(player.id),
                ...(nth > 0 ? { nth } : {}),
            };
        }
        case "spell": {
            // CR 405.1 — another object on the SAME stack, by its index. The
            // referenced item is found by its own id, never by `stackSourceId`:
            // the two differ for a triggered ability (CR 113.7a), and the
            // rebuild writes the pair back with the engine's own rule.
            const index = state.stack.findIndex((s) => s.id === target.id);
            if (index === -1) return undefined;
            const own = state.stack.findIndex((s) => s === item);
            // A reference must point LOWER than the referring item: you can
            // only target what is already on the stack. A forward reference is
            // not a position this lowering can have produced.
            if (own !== -1 && index >= own) return undefined;
            return { kind: "stack", index };
        }
        case "hand-card":
            // Never a real announced target (issue #1101) — `lookDistribute`'s
            // `bind` snapshots a kept card so a later mana-value read resolves
            // it there. Unrepresentable in the spec by construction, so this is
            // the one target type with no lowering at all.
            return undefined;
    }
}

/**
 * CR 400.1 (issue #3516) — ONE object a firing event names, lowered into the
 * spec's zone-name-and-seat vocabulary. Wider than `lowerStackTarget` because
 * an event names objects an announcement never can: the creature that just
 * died (its owner's graveyard), the card just discarded, the spell being cast
 * (the stack).
 *
 * `undefined` — a refusal at the call site — for the three things the spec
 * cannot name: an object in NO zone it describes (a token that has ceased to
 * exist, CR 111.7; a card in a library, which `libraryCount` fills with
 * basics), a FACE-DOWN object (CR 708.2 — it presents the sentinel, which
 * `getCardByName` cannot resolve), and an opaque hidden-hand placeholder
 * (issue #3452), which has no definition to name at all.
 */
function lowerEventObjectRef(
    state: GameState,
    item: StackItem,
    instanceId: string,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioObjectRef | undefined {
    const inZone = lowerZoneObjectRef(state, instanceId, seatOf);
    if (inZone !== "absent") return inZone;
    // CR 405.1 — an object still in flight: the spell whose SPELL_CAST fired
    // this trigger is on the stack under it. A reference must point LOWER than
    // the referring item, the rule `lowerStackTarget` already applies to an
    // announced target — an event naming something ABOVE its own trigger is
    // not a position this lowering can have produced.
    const index = state.stack.findIndex((s) => s.id === instanceId);
    if (index === -1) return undefined;
    const own = state.stack.findIndex((s) => s === item);
    if (own !== -1 && index >= own) return undefined;
    return { zone: "stack", index };
}

/**
 * CR 400.1 — the CARD-in-a-zone half of {@link lowerEventObjectRef}, shared
 * with the combat lowering's departed slots (issue #10120). `"absent"` when
 * `instanceId` is in none of the four zones the vocabulary names; `undefined`
 * when it is there and cannot be named (face down, a hidden-hand placeholder,
 * a token off the battlefield).
 */
function lowerZoneObjectRef(
    state: GameState,
    instanceId: string,
    seatOf: (playerId: string) => "me" | "opp"
): ScenarioZoneObjectRef | undefined | "absent" {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const zoneList = ["battlefield", "graveyard", "exile", "hand"] as const;
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            const pool =
                zone === "hand" ? player.hand : zoneCards(player, zone);
            const card = pool.find((c) => c.id === instanceId);
            if (!card) continue;
            if (card.faceDown) return undefined;
            if ((card.card as { id?: string }).id === PLACEHOLDER_CARD_ID) {
                return undefined;
            }
            // CR 111.7 — a token in a graveyard, hand or exile has already
            // ceased to exist; it lingers in the pile only until the next
            // CR 704.5d sweep, and a rebuild that placed one there would
            // sweep it away before the trigger ever resolved. So the object a
            // death trigger on a TOKEN names is one the spec cannot carry —
            // refused rather than declared into a board that loses it.
            if (card.isToken && zone !== "battlefield") return undefined;
            const nth = nthAmongSameNamed(pool, instanceId);
            return {
                zone,
                name: presentedName(card),
                seat: seatOf(player.id),
                ...(nth > 0 ? { nth } : {}),
            };
        }
    }
    return "absent";
}

/** Why ONE field of a firing event blocked (issue #9868) — the sentence the
 *  refusal carries, so a reader is not left to guess between the two things an
 *  unnameable id can be. A retired combat-record id is recognisable on sight
 *  and gets its own wording; everything else keeps the general one. */
function eventFieldRefusalReason(event: GameEvent, field: string): string {
    const value = (event as unknown as Record<string, unknown>)[field];
    const ids = (Array.isArray(value) ? value : [value]).filter(
        (id): id is string => typeof id === "string"
    );
    if (ids.some(isDepartedCombatantId)) {
        return `"${field}" names a creature that left the battlefield during this combat by its retired combat-record id (CR 506.4), which answers to no object in any zone`;
    }
    return `"${field}" is in no zone the spec describes, or is a shape this vocabulary does not carry`;
}

/** Where a trigger's source sits when it is on neither the battlefield nor
 *  the stack — the words a refusal note names it by (a departed source,
 *  CR 603.10a), or "in no zone" for an object that ceased to exist
 *  (CR 111.7). */
function triggerSourceZone(
    state: GameState,
    sourceId: string | undefined
): string {
    if (sourceId === undefined) return "unrecorded";
    const zoneWords = [
        ["graveyard", "in a graveyard"],
        ["exile", "in exile"],
        ["hand", "in a hand"],
        ["library", "in a library"],
    ] as const;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        for (let j = 0; j < zoneWords.length; j++) {
            const [zone, words] = zoneWords[j];
            const card = playerList[i][zone].find((c) => c.id === sourceId);
            if (!card) continue;
            if (zone === "exile" && isFaceDownExile(card)) {
                return "face down in exile";
            }
            if (card.isToken) return `a token ${words}`;
            return words;
        }
    }
    return "in no zone";
}

/** CR 603.10a / 608.2h — the departed CARD a leaves-the-battlefield trigger
 *  is sourced from, found face up in a graveyard or in exile and named the
 *  way the builder finds it again: seat, zone and `nth` among the same-named
 *  cards there, under the item's own presented `name` (the item is a spread
 *  of the card, so the two agree unless something changed one of them).
 *  `undefined` for a source the spec cannot name there — a face-down exiled
 *  card (CR 406.3), a token that has ceased to exist (CR 111.7), a hidden
 *  zone, a name the item no longer shares — which the caller refuses. */
function departedTriggerSource(
    state: GameState,
    sourceId: string | undefined,
    name: string,
    seatOf: (playerId: string) => "me" | "opp"
):
    | {
          card: CardInstanceState;
          ref: {
              zone: "graveyard" | "exile";
              seat: "me" | "opp";
              nth?: number;
          };
      }
    | undefined {
    if (sourceId === undefined) return undefined;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const zoneList = ["graveyard", "exile"] as const;
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            const pool = zoneCards(player, zone);
            const card = pool.find((c) => c.id === sourceId);
            if (!card) continue;
            if (
                card.isToken ||
                card.faceDown ||
                (zone === "exile" && isFaceDownExile(card)) ||
                presentedName(card) !== name
            ) {
                return undefined;
            }
            const nth = nthAmongSameNamed(pool, card.id);
            return {
                card,
                ref: {
                    zone,
                    seat: seatOf(player.id),
                    ...(nth > 0 ? { nth } : {}),
                },
            };
        }
    }
    return undefined;
}

/** CR 603.10a — the facts the departure funnel (`removePermanentTo`) stamps
 *  on the card in its NEW zone, which the permanent it was never had. */
const DEPARTURE_STAMP_KEYS = [
    "putIntoGraveyardThisTurn",
    "countersAtLeave",
    "keywordsAtLeave",
    "abilitiesAtLeave",
] as const satisfies readonly (keyof CardInstanceState)[];

/**
 * CR 608.2h — the source of a stack object AS IT LAST EXISTED ON THE
 * BATTLEFIELD, derived from the card it now is in a graveyard or in exile:
 * the shape `removePermanentTo` stamps as `StackItem.sourceLki`. The card in
 * its new zone keeps the permanent's characteristics and history, so the
 * snapshot starts from it; what the departure took away comes back from the
 * two places that keep it — the counters it left with (`countersAtLeave`,
 * CR 122.2) and the battlefield facts the spec declares (`lki`: tapped,
 * damage, summoning sickness, CR 110.5 / 120.3 / 302.6). The departure's own
 * stamps go.
 *
 * Shared by both ends: the rebuild derives the snapshot from the REBUILT card,
 * and `lowerStack` derives it from the LIVE card and compares the result with
 * the live snapshot key by key, refusing every key the two differ on — so
 * whatever this derivation cannot reproduce (a level, an attachment, a combat
 * flag the departure cleared) is a named refusal, never a silent loss.
 */
export function departedSourceImage(
    card: CardInstanceState,
    lki: ScenarioSourceLki
): CardInstanceState {
    const image: CardInstanceState = { ...card, zone: "battlefield" };
    for (let i = 0; i < DEPARTURE_STAMP_KEYS.length; i++) {
        delete image[DEPARTURE_STAMP_KEYS[i]];
    }
    delete image.counters;
    delete image.damageMarked;
    delete image.isSummoningSick;
    image.isTapped = lki.tapped === true;
    if (lki.damageMarked) image.damageMarked = lki.damageMarked;
    if (lki.summoningSick) image.isSummoningSick = true;
    const counters = card.countersAtLeave;
    if (counters && Object.keys(counters).length > 0) {
        image.counters = { ...counters };
    }
    return image;
}

/** CR 608.2h — the battlefield facts of a live `sourceLki` the spec declares
 *  (`ScenarioSourceLki`), and its effective power. Only present facts: an
 *  untapped, undamaged, non-sick source declares nothing but its power. */
function sourceLkiFacts(item: StackItem): ScenarioSourceLki {
    const lki = item.sourceLki!;
    return {
        ...(item.sourceLkiPower !== undefined
            ? { power: item.sourceLkiPower }
            : {}),
        ...(lki.isTapped ? { tapped: true } : {}),
        ...(lki.damageMarked ? { damageMarked: lki.damageMarked } : {}),
        ...(lki.isSummoningSick ? { summoningSick: true } : {}),
    };
}

/** CR 608.2h — stamp a rebuilt stack object with its departed source's last
 *  known information, the way `removePermanentTo` does: a copy of the
 *  permanent's record with its own counter map, and the effective power. */
function stampSourceLki(
    item: StackItem,
    image: CardInstanceState,
    lki: ScenarioSourceLki
): void {
    item.sourceLki = structuredClone(image);
    if (lki.power !== undefined) item.sourceLkiPower = lki.power;
}

/** One `sourceLki` value as the comparison reads it: an absent, `false`, zero
 *  or empty value is the engine's own "none" (`{ ...creature }` copies a
 *  cleared key as `undefined`, a counter map can be left empty). */
function lkiComparable(value: unknown): string | undefined {
    if (value === undefined || value === null || value === false) {
        return undefined;
    }
    if (value === 0) return undefined;
    if (typeof value === "object" && Object.keys(value).length === 0) {
        return undefined;
    }
    return JSON.stringify(value);
}

/**
 * CR 608.2h — the clone keys a stack object's item and its source's last known
 * information legitimately disagree on, excluded from the drift comparison
 * once the item carries `sourceLki`. The item was cloned or spread from the
 * permanent when it went on the stack; the snapshot is the same permanent when
 * it LEFT, and whatever happened in between (the damage that killed it, a
 * counter added in response) lives in the snapshot. The rebuild clones the item
 * from the snapshot, so it is that much AHEAD of the live item, and nothing can
 * ask the difference: every reader of the source's counters answers from
 * `sourceLki` first (`counterRecordOf`), and nothing reads a stack item's own
 * damage record.
 */
const LKI_SUPERSEDED_CLONE_KEYS = new Set<string>([
    "counters",
    "damageMarked",
    "damagedBySources",
]);

/**
 * CR 608.2 — why one collected answer of a checkpointed resolution could not
 * be carried, in three shapes. No layout: neither the script nor the
 * interpreter (`INTERNAL_ANSWER_KEYS`) says what its values are — a gap.
 * A card in a library: the object vocabulary names no library card, though a
 * spec does lower an open look's window by position — a gap too. Anything
 * else the ports could not name is gone or hidden (a token that left the
 * battlefield, CR 111.7; a face-down or hidden-hand card) — by design.
 */
function collectedAnswerRefusal(
    state: GameState,
    key: string,
    values: readonly string[],
    unplaceable: boolean
): string {
    if (!unplaceable) {
        return `its collected answer "${key}" belongs to a binding whose family its script does not declare and to no key the interpreter declares (\`INTERNAL_ANSWER_KEYS\`), so a numeral in it cannot be told from an instance id (CR 608.2)`;
    }
    const inLibrary = state.players.some((p) =>
        p.library.some((c) => values.includes(c.id))
    );
    return inLibrary
        ? `its collected answer "${key}" names a card in a library, which no object reference reaches — a spec places a library's cards only as an open look's window (CR 608.2)`
        : `its collected answer "${key}" names an object no spec can place: gone (a token that left the battlefield ceased to exist, CR 111.7) or hidden (face down, an unseen hand) — refused by design, no rebuild of this resolution can name it (CR 608.2)`;
}

/**
 * CR 405.1 / 601.2 / 602.2a (issue #3513, PRD #3397) — lower the objects in
 * flight onto `spec.stack`, reporting what the spec cannot carry.
 *
 * FAIL-CLOSED AS A WHOLE: one unlowerable item withholds the ENTIRE stack. A
 * partial stack is not a smaller loss than none — it is a position that looks
 * complete and is not, and the candidate list it rebuilds can match the live
 * one move for move while the board differs (the argument
 * `COMBAT_DROPPED_PREFIX` already makes). The `dropped[]` notes still name
 * every item AND every field individually, because "which field blocked us,
 * how often" is the number that decides which capability to build next.
 */
function lowerStack(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    blockers: StackBlocker[],
    mySeatId: string,
    landEntry: LoweredLandEntry
): void {
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const entries: ScenarioStackItem[] = [];
    let refused = false;

    // CR 608.2 (issue #5525) — a Pending Choice is lowerable as the
    // suspension point of the TOP object's checkpointed resolution: the
    // rebuild re-runs the checkpointed step and the choice regenerates. A
    // land's own entry choice has no stack object at all (CR 305.1): it is
    // lowered as `spec.landEntry` (`lowerLandEntry`), whose replay raises it
    // again. Any other choice — an imperative `resolve()` body (re-run whole
    // on resume, CR 608.2), an entry the land-entry field cannot declare, or
    // one belonging to an object below the top — has no step to resume from,
    // and is a blocker in the stack vocabulary so the sweep counts it by field.
    const pending = (state.pendingChoices ?? []).filter(
        (choice) => choice !== landEntry.carried
    );
    const top = state.stack[state.stack.length - 1];
    const resumable =
        top !== undefined &&
        top.resolutionStep !== undefined &&
        pending.every((choice) => choice.stackItemId === top.id);
    // The blocker alone refuses the decision; the stack itself is still
    // lowered when its own fields allow (a checkpointed item refuses per
    // field below), so the debug export keeps what it kept before.
    if (pending.length > 0 && !resumable) {
        const shape = landEntry.refusal;
        blockers.push({
            item: `${pending.length} choice(s) awaiting input${
                shape ? ` (${shape})` : ""
            }`,
            field: "pendingChoices",
        });
        dropped.push(
            `${STACK_DROPPED_PREFIX} ${pending.length} choice(s) awaiting input: ${
                shape
                    ? `an entry choice with no stack object, which the declared land entry cannot carry — ${shape}`
                    : top === undefined || top.resolutionStep === undefined
                      ? "the resolution that raised them has no checkpoint (an imperative resolve() body) — a rebuild would re-run it from its first statement (CR 608.2): refused by design"
                      : "a choice belongs to an object that is not the top of the stack (CR 608.1): refused by design"
            }`
        );
    }
    if (state.stack.length === 0) return;
    const refuse = (
        index: number,
        item: string,
        field: string,
        reason: string
    ): void => {
        refused = true;
        blockers.push({ item, field });
        dropped.push(
            `${STACK_DROPPED_PREFIX} index ${index} (${item}): ${reason}`
        );
    };

    state.stack.forEach((item, index) => {
        const isAbility = item.abilityId !== undefined;
        // CR 603.2 (issue #3516) — a trigger item is, like an activated
        // ability's, a spread of its SOURCE, so it is excused the same clone
        // keys; what it adds on top is the ability id, the source pin and the
        // firing event.
        const isTrigger = item.triggeredAbilityId !== undefined;
        const isClone = isAbility || isTrigger;
        // Issue #9875 — an engine-owned keyword trigger (Rebound, Madness,
        // Warp): neither id above, only the marker naming its subject.
        const keyword = keywordTriggerOf(item);
        // CR 708.2 — same refusal as a face-down TARGET below, one line
        // earlier: a face-down object presents the sentinel, which
        // `getCardByName` cannot resolve, so `presentedName` would name
        // something the builder throws on.
        if (item.faceDown) {
            refused = true;
            blockers.push({ item: `index ${index}`, field: "faceDown" });
            dropped.push(
                `${STACK_DROPPED_PREFIX} index ${index}: the object is FACE DOWN (CR 708.2) and has no name the spec can reference`
            );
            return;
        }
        const name = presentedName(item);
        // The label every note about this item carries — what it is and where,
        // so a sweep can group the residue by ITEM as well as by field.
        const label = `${seatOf(item.castById)} ${name} ${
            isAbility
                ? `ability:${item.abilityId}`
                : isTrigger
                  ? `trigger:${item.triggeredAbilityId}`
                  : keyword
                    ? `trigger:${keyword}`
                    : "spell"
        }`;

        let source: CardInstanceState | undefined;
        let sourceBattlefield: CardInstanceState[] | undefined;
        let sourceSeat: "me" | "opp" | undefined;
        // CR 113.7a — an activated ability's stack item borrows its source
        // permanent's own battlefield id, which is what makes the source
        // findable at all. A TRIGGER's item id is fresh instead, and the
        // source rides in `triggerSourceId` — the engine's own rule, read
        // here rather than guessed.
        const sourceId = isAbility ? item.id : item.triggerSourceId;
        if (isClone) {
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const found = player.battlefield.find((c) => c.id === sourceId);
                if (!found) continue;
                source = found;
                sourceBattlefield = player.battlefield;
                sourceSeat = seatOf(player.id);
                break;
            }
        }
        // CR 702.85a — a cast trigger functions only while its SPELL
        // is on the stack, and is sourced from that spell, put on the stack
        // above it. The engine builds the item as a spread of the spell
        // (`buildSelfCastTriggerItem`), so the expected item — that primitive
        // applied to the spell as it now stands — is what the residue scan
        // excuses and what the drift comparison below checks against.
        const stackSourceIndex =
            isTrigger && !source && sourceId !== undefined
                ? state.stack.findIndex((s) => s.id === sourceId)
                : -1;
        const stackSourceSpell =
            stackSourceIndex !== -1 && stackSourceIndex < index
                ? state.stack[stackSourceIndex]
                : undefined;
        const selfCastExpected =
            stackSourceSpell &&
            stackSourceSpell.abilityId === undefined &&
            stackSourceSpell.triggeredAbilityId === undefined &&
            keywordTriggerOf(stackSourceSpell) === undefined
                ? (buildSelfCastTriggerItem(
                      stackSourceSpell,
                      item.triggeredAbilityId!,
                      // Carried by the entry, never compared; a missing one
                      // is refused by name below.
                      item.triggerEvent as NonNullable<
                          StackItem["triggerEvent"]
                      >,
                      item.id
                  ) as unknown as Record<string, unknown>)
                : undefined;
        // CR 603.10a / 608.2h — a leaves-the-battlefield trigger whose source
        // has DEPARTED: the item is a spread of the card in its new zone
        // (`buildTriggerItem` over it), so the card's own entry carries what
        // the item spreads, and the drift comparison below checks the two
        // agree. Only a public zone where the card can be named: a hidden
        // zone, a face-down exiled card (CR 406.3), a token that has ceased
        // to exist (CR 111.7) are refused below.
        //
        // CR 608.2h — an activated ability, or a trigger put on the stack
        // while its source was still there, whose source then LEFT (a
        // sacrifice in response, a removal, a sacrifice cost): the card in its
        // new zone names it the same way, and the item carries the source's
        // last known information (`sourceLki`), which the entry lowers as the
        // facts the card no longer keeps and the drift comparison below
        // checks against the snapshot derived from the card. Without one (a
        // sacrifice paid as the cost, a dies trigger) the item was cloned or
        // spread from the card itself.
        const departed =
            isClone && !source && stackSourceIndex === -1
                ? departedTriggerSource(state, sourceId, name, seatOf)
                : undefined;
        const departedLki =
            departed && item.sourceLki ? sourceLkiFacts(item) : undefined;
        const departedImage =
            departed && departedLki
                ? departedSourceImage(departed.card, departedLki)
                : undefined;
        const cloneOf = source ?? departedImage ?? departed?.card;
        // CR 118.8 / 608.2h — the cost snapshot an ability's or a trigger's
        // ITEM holds, which its resolution reads there: the one an activation
        // paid ("Sacrifice an artifact: …", CR 602.2b), or the one the item
        // cloned or spread from a permanent still holding its spell's. The
        // rebuilt source never holds one (a saved permanent never does,
        // `snapshotRidesTrigger`), so the entry carries the item's own. A cast
        // trigger sourced from its spell spreads the spell entry's instead.
        const cloneSnapshot =
            item.additionalSacrificeSnapshot !== undefined &&
            (isAbility ||
                (isTrigger && !selfCastExpected && cloneOf !== undefined));

        const carried = (k: string): boolean =>
            keyword
                ? STACK_KEYS.keywordTrigger.has(k) ||
                  k === KEYWORD_TRIGGER_MARKER[keyword] ||
                  // The ability stamp the builder rebuilds (Warp / Dash return,
                  // CR 603.7): derived from the subject, never carried.
                  k === "delayedTriggerId"
                : (!isClone && STACK_KEYS.spell.has(k)) ||
                  (isAbility && STACK_KEYS.ability.has(k)) ||
                  (isTrigger && STACK_KEYS.trigger.has(k)) ||
                  (isClone && STACK_ABILITY_CLONE_KEYS.has(k)) ||
                  (cloneSnapshot && k === "additionalSacrificeSnapshot") ||
                  // CR 608.2h — the departed source's last known
                  // information: lowered as `sourceLki` below when the card
                  // can be named, else refused once, by the cause (the
                  // source the spec cannot place), never again as residue.
                  (isClone &&
                      !source &&
                      (k === "sourceLki" || k === "sourceLkiPower")) ||
                  (selfCastExpected !== undefined &&
                      selfCastExpected[k] !== undefined);
        const keyList = Object.keys(item)
            .filter(
                (k) =>
                    !carried(k) &&
                    (item as Record<string, unknown>)[k] !== undefined
            )
            .sort();
        for (let i = 0; i < keyList.length; i++) {
            const key = keyList[i];
            refuse(index, label, key, `the spec has no field for "${key}"`);
        }

        // Issue #9875 — the SUBJECT the marker names, lowered to the zone the
        // keyword's resolution looks it up in (CR 702.88a / 702.35a: the
        // exiled card; CR 702.185a: the permanent). Anywhere else — it left
        // (CR 400.7), it is face down (CR 708.2), it is in no zone the spec
        // describes — the declaration has nothing to stamp the marker with,
        // and is refused rather than rebuilt pointing at nothing.
        let subject: ScenarioObjectRef | undefined;
        if (keyword) {
            // The resolution reads the item's OWNER (whose exile it searches)
            // and the entry declares one seat, `controller`. Every builder
            // writes the three ids equal; an item where they differ is one the
            // single field would rebuild differently.
            if (
                item.ownerId !== item.castById ||
                item.controllerId !== item.castById
            ) {
                refuse(
                    index,
                    label,
                    "ownerId",
                    "its owner or controller is not the player it was put on the stack by — the spec declares one seat for a keyword trigger"
                );
            }
            const zone = KEYWORD_TRIGGER_SUBJECT_ZONE[keyword];
            const ref = lowerEventObjectRef(
                state,
                item,
                item[KEYWORD_TRIGGER_MARKER[keyword]]!,
                seatOf
            );
            if (ref && ref.zone === zone) {
                subject = ref;
            } else {
                refuse(
                    index,
                    label,
                    `subject:${keyword}`,
                    `its subject, the ${name} its ${keyword} trigger acts on, is not a card the spec can name ${zone === "exile" ? "in exile" : "on the battlefield"}: it has left that zone (CR 400.7) or is face down (CR 708.2)`
                );
            }
        }

        // CR 607.2q / 118.8 — a spell's cost-payment record. Only a spell
        // reaches here with either key, save an ability's or a trigger's own
        // snapshot (`cloneSnapshot`): on an ability or a trigger they are
        // otherwise residue, refused above.
        let castExiled: ScenarioExiledCardRef[] | undefined;
        if (!isClone && !keyword && item.castExiledCardIds !== undefined) {
            castExiled = lowerCastExiled(state, item.castExiledCardIds, seatOf);
            if (castExiled === undefined) {
                refuse(
                    index,
                    label,
                    "castExiledCardIds",
                    "a card exiled to pay its cost is still in exile but is one the spec cannot name (face down, CR 708.2) — the resolution counts it (CR 607.2q)"
                );
            }
        }
        const costSnapshot =
            (!isClone || cloneSnapshot) &&
            !keyword &&
            item.additionalSacrificeSnapshot
                ? lowerCostSnapshot(
                      state,
                      item.additionalSacrificeSnapshot,
                      seatOf
                  )
                : undefined;
        // CR 602.2b / 608.2h — the permanent an activation tapped. A record
        // the spec cannot name refuses: its resolution would read another
        // object, or nothing.
        let costTapped: ScenarioCostTapped | undefined;
        if (isAbility && item.costTapped !== undefined) {
            costTapped = lowerCostTapped(state, item.costTapped, seatOf);
            if (costTapped === undefined) {
                refuse(
                    index,
                    label,
                    "costTapped",
                    "the permanent tapped to pay its cost has left the battlefield with no last known power recorded, or is one the spec cannot name (CR 608.2h)"
                );
            }
        }

        if (isClone) {
            // A source that has LEFT (a sacrifice cost, a removal in response;
            // a dies-trigger whose source is already in a graveyard, CR 603.10)
            // leaves nothing to clone from, and the spec describes both kinds
            // BY their source.
            if (selfCastExpected) {
                // The drift comparison against the expected item: every key
                // but those the `trigger` entry carries itself. A spell that
                // changed after its cast trigger went on the stack has no
                // second entry to describe the trigger's copy by.
                const expected = selfCastExpected;
                const keyList2 = [
                    ...new Set(Object.keys(item).concat(Object.keys(expected))),
                ]
                    .filter(
                        (k) =>
                            !STACK_KEYS.trigger.has(k) &&
                            JSON.stringify(
                                (item as Record<string, unknown>)[k]
                            ) !== JSON.stringify(expected[k])
                    )
                    .sort();
                for (let i = 0; i < keyList2.length; i++) {
                    const key = keyList2[i];
                    refuse(
                        index,
                        label,
                        `snapshot:${key}`,
                        `it has drifted on "${key}" from the spell it is a cast trigger of (CR 702.85a), at stack index ${stackSourceIndex} — the spec has one entry for the spell, not two`
                    );
                }
            } else if (stackSourceSpell) {
                refuse(
                    index,
                    label,
                    "trigger-source-not-a-spell",
                    `its source, at stack index ${stackSourceIndex}, is not a spell — only a spell's cast trigger functions from the stack (CR 702.85a), and the spec names no other stack source`
                );
            } else if (stackSourceIndex !== -1) {
                refuse(
                    index,
                    label,
                    "trigger-source-not-below",
                    `its source is at stack index ${stackSourceIndex}, not below it — a cast trigger is put on the stack above its spell (CR 405.1), and a reference points lower than its own index`
                );
            } else if (!cloneOf) {
                refuse(
                    index,
                    label,
                    isTrigger
                        ? "trigger-source-not-on-battlefield"
                        : "ability-source-not-on-battlefield",
                    `its source is ${triggerSourceZone(state, sourceId)}, not on the battlefield${isTrigger ? ", on the stack" : ""} or a face-up card in a graveyard or in exile (CR 603.10a / 608.2h) — the spec describes ${isTrigger ? "a trigger" : "an ability"} by a source it can place`
                );
            } else {
                // A departed source is compared the same way: the card in its
                // new zone is what the item spread, and what its entry lowers.
                const snapshot = cloneOf;
                // The allowlist members are excluded from the comparison
                // as well as from the residue scan, which suppresses exactly
                // two of them: `isTapped` and `controllerId`. Both are inert on
                // a stack item — nothing reads an ability item's tap state or
                // controller, the ACTIVATOR being `castById` — so a source
                // tapped in response to its own non-{T} ability rebuilds with a
                // clone one tap ahead and changes nothing the position can be
                // asked. Everything that does mutate and does matter
                // (`counters`, `damageMarked`, `attachedTo`, `isAttacking`) is
                // outside the allowlist and therefore compared; `power` /
                // `types` are safe because this engine keeps pumps and type
                // changes in the LAYER system rather than mutating the
                // instance.
                //
                // Only a CLONE key is compared (`STACK_ABILITY_CLONE_KEYS`):
                // the one fact the spec lowers ONCE, on the source's entry,
                // and the rebuild clones back onto the item. Any other key is
                // either the item's own — the announcement its entry carries
                // (a trigger's three keys, a cost snapshot, a tapped
                // permanent) or residue the scan above already refused by
                // name — or the source's, which its own lowering reports.
                // Neither is two values for one fact.
                const keyList2 = [
                    ...new Set(Object.keys(item).concat(Object.keys(snapshot))),
                ]
                    .filter(
                        (k) =>
                            STACK_ABILITY_CLONE_KEYS.has(k) &&
                            !STACK_ITEM_ALLOWLIST.has(k) &&
                            !STACK_CLONE_DIVERGENCE_IGNORED.has(k) &&
                            !(
                                source &&
                                STACK_CLONE_DIVERGENCE_IGNORED_ON_BATTLEFIELD.has(
                                    k
                                )
                            ) &&
                            !(
                                departedLki !== undefined &&
                                LKI_SUPERSEDED_CLONE_KEYS.has(k)
                            ) &&
                            JSON.stringify(
                                (item as Record<string, unknown>)[k]
                            ) !==
                                JSON.stringify(
                                    (
                                        snapshot as unknown as Record<
                                            string,
                                            unknown
                                        >
                                    )[k]
                                )
                    )
                    .sort();
                for (let i = 0; i < keyList2.length; i++) {
                    const key = keyList2[i];
                    refuse(
                        index,
                        label,
                        `snapshot:${key}`,
                        `its CR 608.2h snapshot has drifted from the source ${source ? "permanent" : `card in ${departed!.ref.zone}`} on "${key}" — the spec has one entry for the ${source ? "permanent" : "card"}, not two`
                    );
                }
                // CR 608.2h — the last known information the rebuild derives
                // from the card (`departedSourceImage`) must BE the live one,
                // key by key: a fact the departure took and the spec does not
                // declare (a class level, a combat flag, an attachment) is
                // refused by name rather than rebuilt without it. The keys
                // skipped are the clone comparison's ignored set: per-turn
                // tallies whose readers look at the PERMANENT or its card,
                // and layer-derived output the rebuild re-derives — none is
                // read off `sourceLki`.
                if (departedImage) {
                    const lki = item.sourceLki as unknown as Record<
                        string,
                        unknown
                    >;
                    const derived = departedImage as unknown as Record<
                        string,
                        unknown
                    >;
                    const lkiKeys = [
                        ...new Set(
                            Object.keys(lki).concat(Object.keys(derived))
                        ),
                    ]
                        .filter(
                            (k) =>
                                !STACK_CLONE_DIVERGENCE_IGNORED.has(k) &&
                                lkiComparable(lki[k]) !==
                                    lkiComparable(derived[k])
                        )
                        .sort();
                    for (let i = 0; i < lkiKeys.length; i++) {
                        refuse(
                            index,
                            label,
                            `sourceLki:${lkiKeys[i]}`,
                            `its source's last known information differs on "${lkiKeys[i]}" from what the card in ${departed!.ref.zone} and the declared facts rebuild (CR 608.2h)`
                        );
                    }
                }
            }
        }

        const targets: ScenarioStackTarget[] = [];
        const targetList = item.targets ?? [];
        for (let slot = 0; slot < targetList.length; slot++) {
            const target = targetList[slot];
            const loweredTarget = lowerStackTarget(state, item, target, seatOf);
            if (!loweredTarget) {
                refuse(
                    index,
                    label,
                    `target:${target.type}`,
                    `target slot ${slot} ("${target.type}") names an object the spec cannot: it is in no zone the spec describes, it points forward on the stack, or it is a "hand-card" bind, which is never a real announced target (issue #1101)`
                );
                continue;
            }
            targets.push(loweredTarget);
        }

        // CR 603.2 (issue #3516) — the event the ability triggered on. Its
        // resolution READS it (the intervening-if re-check, an imperative
        // `resolve(ctx, event)`, every `$event.<field>` ref), so a trigger
        // whose event this vocabulary cannot name is refused per FIELD rather
        // than declared without it.
        //
        // …unless nothing reads it (issue #9868): an ability with none of
        // those readers resolves to the same board whatever the event
        // carries, so a field the spec cannot name is left out of the
        // declaration instead — the dying TOKEN of a "whenever a creature you
        // control dies" payoff (CR 111.7), the tombstone of a combat partner
        // that died with it (CR 506.4).
        let event: ScenarioTriggerEvent | undefined;
        if (isTrigger) {
            if (!item.triggerEvent) {
                refuse(
                    index,
                    label,
                    "triggerEvent",
                    "it is a triggered ability with no firing event — nothing the spec can declare resolves the way this item would (CR 603.2)"
                );
            } else {
                const firing = item.triggerEvent;
                const lowered = lowerTriggerEvent(
                    firing,
                    {
                        object: (id) =>
                            lowerEventObjectRef(state, item, id, seatOf),
                        player: (id) =>
                            state.players.some((p) => p.id === id)
                                ? seatOf(id)
                                : undefined,
                        target: (target) =>
                            lowerStackTarget(state, item, target, seatOf),
                    },
                    stackTriggerReadsItsEvent(item)
                );
                if (lowered.ok) {
                    event = lowered.event;
                } else {
                    const fieldList = lowered.fields;
                    for (let i = 0; i < fieldList.length; i++) {
                        const field = fieldList[i];
                        refuse(
                            index,
                            label,
                            `triggerEvent:${field}`,
                            `its firing ${firing.type} event names something the spec cannot, and its resolution can read it: ${eventFieldRefusalReason(firing, field)} (CR 603.2)`
                        );
                    }
                }
            }
        }

        // CR 608.2 (issue #5525) — the resolution checkpoint. Only the
        // TOP object resolves (CR 608.1), and only one suspended on its own
        // Pending Choice has a step a rebuild can resume from; everything
        // else that carries a checkpoint or collected answers is refused per
        // field. The answers are lowered by binding family
        // (`lowerResolutionCheckpoint`); a spell's implicit `$source` names
        // the resolving object ITSELF, a self-reference `lowerEventObjectRef`
        // would refuse as "not lower than its own index", so it is resolved
        // here to the item's own index. An ability or trigger item's `$source`
        // is its source permanent, found on the battlefield like any object.
        let resolution: ScenarioResolutionCheckpoint | undefined;
        const isTop = index === state.stack.length - 1;
        if (
            item.resolutionStep !== undefined ||
            item.collectedChoices !== undefined
        ) {
            if (!isTop) {
                refuse(
                    index,
                    label,
                    "resolutionStep",
                    "it is partway through resolving but is not the top of the stack — only the top object resolves (CR 608.1), so no resume can continue it: refused by design"
                );
            } else if (item.resolutionStep === undefined) {
                refuse(
                    index,
                    label,
                    "collectedChoices",
                    "it carries collected answers with no checkpoint — an imperative resolve() body re-runs whole on resume (CR 608.2), so the answers have no step to belong to: refused by design"
                );
            } else if (!resumable) {
                refuse(
                    index,
                    label,
                    "resolutionStep",
                    "it is checkpointed but no Pending Choice of its own awaits input — a mid-flight target selection or an interrupted resolution, which a resume cannot reproduce (CR 608.2): refused by design"
                );
            } else {
                const lowered = lowerResolutionCheckpoint(item, {
                    object: (id) =>
                        !isClone && id === item.id
                            ? { zone: "stack", index }
                            : lowerEventObjectRef(state, item, id, seatOf),
                    player: (id) =>
                        state.players.some((p) => p.id === id)
                            ? seatOf(id)
                            : undefined,
                });
                if (lowered.ok) {
                    resolution = lowered.checkpoint;
                } else {
                    const fieldList2 = lowered.fields;
                    for (let i = 0; i < fieldList2.length; i++) {
                        const field = fieldList2[i];
                        const key = field.slice("collectedChoices:".length);
                        refuse(
                            index,
                            label,
                            field,
                            collectedAnswerRefusal(
                                state,
                                key,
                                item.collectedChoices?.[key] ?? [],
                                lowered.unplaceable.includes(field)
                            )
                        );
                    }
                }
            }
        }

        // CR 608.2 — the "already tallied" flag is rebuilt from the
        // checkpoint (`buildStateFromScenario` sets it on a trigger that
        // declares one), so it must agree with it: set with no checkpoint
        // lowered, or a trigger checkpoint without it, would rebuild a
        // resolution counted a different number of times.
        if (
            isTrigger &&
            (item.abilityResolutionRecorded === true) !==
                (resolution !== undefined)
        ) {
            refuse(
                index,
                label,
                "abilityResolutionRecorded",
                "its resolution tally flag does not match a lowered checkpoint — the rebuild re-derives the flag from the checkpoint, and the per-turn tally on its source counts the resolution once (CR 608.2)"
            );
        }

        // CR 702.27a / 702.88a / 106.6 / 702.62a / 601.2d — a spell's cast
        // riders. An ability or a trigger does not carry them: the residue
        // scan above refused any it held.
        const castRiders =
            !isClone && !keyword
                ? lowerCastRiders(item, seatOf, (field, reason) =>
                      refuse(index, label, field, reason)
                  )
                : {};

        const controller = seatOf(item.castById);
        entries.push({
            kind: isAbility
                ? "ability"
                : isTrigger
                  ? "trigger"
                  : keyword
                    ? "keywordTrigger"
                    : "spell",
            name,
            controller,
            ...(keyword && subject ? { keyword, subject } : {}),
            ...(resolution !== undefined ? { resolution } : {}),
            ...(event !== undefined ? { event } : {}),
            ...(selfCastExpected
                ? {
                      abilityId: item.triggeredAbilityId,
                      source: {
                          zone: "stack" as const,
                          index: stackSourceIndex,
                      },
                  }
                : {}),
            ...(departed
                ? {
                      abilityId: isAbility
                          ? item.abilityId
                          : item.triggeredAbilityId,
                      source: departed.ref,
                      ...(departedLki !== undefined
                          ? { sourceLki: departedLki }
                          : {}),
                  }
                : {}),
            ...(isClone && source && sourceBattlefield && sourceSeat
                ? {
                      abilityId: isAbility
                          ? item.abilityId
                          : item.triggeredAbilityId,
                      ...(sourceSeat !== controller ? { sourceSeat } : {}),
                      ...(nthAmongSameNamed(sourceBattlefield, source.id) > 0
                          ? {
                                sourceNth: nthAmongSameNamed(
                                    sourceBattlefield,
                                    source.id
                                ),
                            }
                          : {}),
                  }
                : {}),
            ...(targets.length > 0 ? { targets } : {}),
            ...(item.chosenX !== undefined ? { x: item.chosenX } : {}),
            ...(item.castOffSorceryTiming
                ? { castOffSorceryTiming: true }
                : {}),
            ...(!isClone &&
            !keyword &&
            item.castFromZone !== undefined &&
            item.castFromZone !== "hand"
                ? { castFromZone: item.castFromZone }
                : {}),
            // CR 601.2b (issue #10405) — the announced cast mode, read at
            // resolution (CR 702.176a: an impended permanent enters with
            // time counters and is not a creature).
            ...(!isClone && !keyword ? castModeFlagsOf(item) : {}),
            // CR 702.34a / 702.133a — where the spell goes as it leaves the
            // stack (a flashback spell is exiled, CR 702.34a).
            ...(!isClone && !keyword ? departureFlagsOf(item) : {}),
            // CR 702.34a — the flashback cost an effect gave the card, which
            // the cast leaves on the spell.
            ...(!isClone && !keyword && item.grantedFlashback
                ? { grantedFlashback: structuredClone(item.grantedFlashback) }
                : {}),
            ...(castExiled !== undefined && castExiled.length > 0
                ? { castExiled }
                : {}),
            ...(costSnapshot !== undefined
                ? { additionalSacrificeSnapshot: costSnapshot }
                : {}),
            ...(costTapped !== undefined ? { costTapped } : {}),
            // CR 702.33 — a spell's Kicker payment records. An ability or a
            // trigger carries its source's, declared on the source's entry.
            ...(!isClone && !keyword && item.kickerPayments
                ? { kickerPayments: { ...item.kickerPayments } }
                : {}),
            ...(!isClone && !keyword && item.unkickedCostPayments
                ? { unkickedCostPayments: { ...item.unkickedCostPayments } }
                : {}),
            ...castRiders,
            // CR 601.2h / 700.2a — the mana spent and the chosen modes, read at
            // resolution.
            ...(!keyword && item.notedManaSpent
                ? { notedManaSpent: { ...item.notedManaSpent } }
                : {}),
            ...(!keyword && item.chosenModeIds
                ? { chosenModeIds: [...item.chosenModeIds] }
                : {}),
            ...(!keyword && item.modeTargetCounts
                ? { modeTargetCounts: [...item.modeTargetCounts] }
                : {}),
        });
    });

    if (!refused) spec.stack = entries;
}

function zoneCards(
    player: PlayerState,
    zone: "battlefield" | "graveyard" | "exile"
): CardInstanceState[] {
    if (zone === "battlefield") return player.battlefield;
    return zone === "graveyard" ? player.graveyard : player.exile;
}

/** The game allowlist, DERIVED from `GAME_STATE_DISPOSITIONS` (ADR 0189). */
export { GAME_STATE_ALLOWLIST };

/** `GameState` keys that are NOT lowered and are named by their own
 *  `dropped` line in `specFromState` (a mid-flight payment, the delayed
 *  triggers, …) rather than by the generic
 *  `game state: live-only state not captured` line. Every one is
 *  `inexpressible`, so each still REFUSES: this set only keeps the generic
 *  line from naming it a second time. */
const BESPOKE_REPORTED_GAME_KEYS: ReadonlySet<string> = new Set<
    keyof GameState
>([
    "pendingCast",
    "pendingActivation",
    "pendingCompanionPay",
    "pendingTriggerBatch",
    "pendingReflexiveTriggers",
    "madnessCastWindow",
    "reboundCastWindow",
    "gameOver",
]);

/** The player allowlist, DERIVED from `PLAYER_STATE_DISPOSITIONS` (ADR 0189). */
export { PLAYER_STATE_ALLOWLIST };

/** CR 106.6 (issue #3460) — how `specFromState` treats every field of a
 *  `RestrictedMana` unit, `satisfies Record<keyof RestrictedMana, …>` so a
 *  SEVENTH field reds `tsc` here instead of vanishing from a capture in silence
 *  (a third rider is the obvious candidate — `hasteRider` itself arrived with
 *  issue #3354). The mirror is load-bearing precisely BECAUSE `restrictedMana`
 *  is a blanket `PLAYER_STATE_ALLOWLIST` entry: before this widening any
 *  non-empty pool produced a `dropped` line, so no unit field could be lost
 *  unreported; now the lowering copies the keys it knows, and this is what
 *  stands between a new one and a silent loss.
 *
 *  `tsc` catches the CLASSIFICATION; the disposition sweep in
 *  `scenarioBuilder.test.ts` catches a key classified `lowered` that the mapper
 *  below does not actually copy. */
export const RESTRICTED_MANA_KEY_DISPOSITION = {
    color: "lowered",
    amount: "lowered",
    restriction: "lowered",
    /** CR 106.6 (issue #9388) — a creature-type string, not an instance id,
     *  so a rebuild honours it. */
    chosenCreatureType: "lowered",
    cantBeCounteredRider: "lowered",
    hasteRider: "lowered",
    /** CR 702.189a (issue #3235) — a closed union of engine-honoured
     *  lifetimes, so the spec can name it and the rebuild can keep it. */
    persistsUntil: "lowered",
    /** An INSTANCE id — no rebuild can honour it, so the unit carrying one is
     *  reported in `dropped` rather than lowered. */
    castableCardId: "reported",
} as const satisfies Record<keyof RestrictedMana, "lowered" | "reported">;

/** CR 613 (issue #3488) — which registry PAYLOADS a presented card name can
 *  carry whole, and which ones `specFromState` reports per entry instead.
 *
 *  `satisfies Record<ContinuousEffectPayload["kind"], …>` so a payload kind
 *  added to the engine union reds `tsc` here until this lowering makes the
 *  call — the `RESTRICTED_MANA_KEY_DISPOSITION` precedent (issue #3460), and
 *  the reason a widening cannot quietly start round-tripping as an absence.
 *
 *  The split is not about complexity but about REFERENCE: every `reported`
 *  member points back at an object the rebuild has no id for. A `template`
 *  payload indexes its source card's own `staticEffects[]`, which is
 *  meaningless once the source has left; `activated-grant` / `triggered-grant`
 *  name an ability on a definition whose grant template the rebuild never
 *  installed; and the other layer 2-5 payloads (`control-change`,
 *  `text-change`, the type / subtype changes) are reported until a slice
 *  lowers them with a producer and a test. The supertype and colour changes
 *  are lowered: a lingering static's snapshot writes them with a `duration`
 *  expiry. */
export const CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION = {
    // CR 613.4b-d — layer 7's three P/T shapes. Scalars, and the decisive
    // ones: a resolved "+3/+3 until end of turn" is the combat maths a
    // captured verdict is ABOUT.
    "pt-modify": "lowered",
    "pt-set": "lowered",
    "pt-switch": "lowered",
    // CR 613.1f — layer 6, keyword in / keyword out / everything out. The
    // grant carries its STRUCTURED parameter (CR 702) rather than a
    // pre-rendered string, so a rebuilt "protection from red" renders through
    // `renderKeyword` exactly as the live one did.
    "keyword-grant": "lowered",
    "keyword-remove": "lowered",
    "ability-loss": "lowered",
    template: "reported",
    "activated-grant": "reported",
    "triggered-grant": "reported",
    "control-change": "reported",
    "text-change": "reported",
    "type-change": "reported",
    "subtype-change": "reported",
    // CR 205.4a / 105.3 (issue #12830) — layers 4 and 5's supertype and colour
    // changes: plain data, written with a `duration` expiry by a lingering
    // static's snapshot (`gre/lingeringStatics.ts`, CR 611.3b + a stated
    // duration).
    "supertype-change": "lowered",
    "color-change": "lowered",
} as const satisfies Record<
    ContinuousEffectPayload["kind"],
    "lowered" | "reported"
>;

/** CR 611.2 (issue #3488) — what the ROUND TRIP does with each expiry kind.
 *
 *  - `duration` / `indefinite` — LOWERED. The spell has left; nothing on the
 *    rebuilt board could re-derive them, which is this slice's whole subject.
 *  - `counter` — REBUILT, and by construction rather than by assumption:
 *    `buildStateFromScenario` calls `applyKeywordCounterGrant` over the
 *    counters `cards` already carries (CR 122.1b). An entry that pass does NOT
 *    reproduce — a card-authored counter-gated effect (ICE Dread Wight's
 *    paralyzation lock) — is reported per entry, never swallowed by the kind.
 *  - `source` — REBUILT when it is what it claims to be: a static ability's
 *    effect, re-derived by `beginApplyingStaticEffects` walking the rebuilt
 *    battlefield. A PERSISTED one is reported all the same, because the
 *    derivation rebuilds from the source's DEFINITION and nothing vouches that
 *    a stored entry matches what the definition declares.
 *  - `while-source-tapped` — REBUILT from the affected permanent's own
 *    `sourceTappedPTMods` (CR 611.2b), which is per-card residue this lowering
 *    reports separately; a persisted entry is reported.
 *
 *  `satisfies Record<ContinuousEffectExpiry["kind"], …>` for the same reason
 *  the payload table above is. */
export const CONTINUOUS_EFFECT_EXPIRY_DISPOSITION = {
    duration: "lowered",
    indefinite: "lowered",
    counter: "rebuilt",
    source: "rebuilt",
    "while-source-tapped": "rebuilt",
    // CR 702.62a — Suspend's haste: nothing on the rebuilt board re-derives
    // it, so a persisted entry is reported, never silently carried.
    "while-controlled-by": "rebuilt",
} as const satisfies Record<
    ContinuousEffectExpiry["kind"],
    "lowered" | "rebuilt"
>;

/** The expiry kinds {@link CONTINUOUS_EFFECT_EXPIRY_DISPOSITION} classifies
 *  `lowered`, derived from the table rather than restated — so the narrowing
 *  in {@link loweredExpiry} is a consequence of the table rather than a second
 *  opinion about it. */
type LoweredExpiryKind = {
    [K in keyof typeof CONTINUOUS_EFFECT_EXPIRY_DISPOSITION]: (typeof CONTINUOUS_EFFECT_EXPIRY_DISPOSITION)[K] extends "lowered"
        ? K
        : never;
}[keyof typeof CONTINUOUS_EFFECT_EXPIRY_DISPOSITION];

/** The expiry of an entry this lowering carries — the two a RESOLVED spell
 *  leaves behind, both of which store their controller (CR 611.2c) — or
 *  `undefined` when the table says the rebuild re-derives it instead. */
function loweredExpiry(
    expiry: ContinuousEffectExpiry
): Extract<ContinuousEffectExpiry, { kind: LoweredExpiryKind }> | undefined {
    return CONTINUOUS_EFFECT_EXPIRY_DISPOSITION[expiry.kind] === "lowered"
        ? (expiry as Extract<
              ContinuousEffectExpiry,
              { kind: LoweredExpiryKind }
          >)
        : undefined;
}

/** The payload kinds {@link CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION} classifies
 *  `lowered`, derived from the table rather than restated. */
type LoweredPayloadKind = {
    [K in keyof typeof CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION]: (typeof CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION)[K] extends "lowered"
        ? K
        : never;
}[keyof typeof CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION];

/** Compile-time mirror between the table above and the SPEC's payload union
 *  (`ScenarioContinuousEffectPayload`, `convex/debugScenarioSpec.ts`): the two
 *  must name the same kinds, or `lowerablePayload`'s narrowing below would be
 *  a lie in one direction (a kind the table lowers that the spec cannot hold)
 *  or dead weight in the other. Reds `tsc` either way. */
type PayloadKindsAgree = [LoweredPayloadKind] extends [
    ScenarioContinuousEffectPayload["kind"],
]
    ? [ScenarioContinuousEffectPayload["kind"]] extends [LoweredPayloadKind]
        ? true
        : never
    : never;
const PAYLOAD_KINDS_AGREE: PayloadKindsAgree = true;

/** The spec-expressible view of a registry payload, or `undefined` when the
 *  table says to report it instead. The cast is sound by
 *  {@link PAYLOAD_KINDS_AGREE}: the table is the single authority on which
 *  kinds the spec union holds. */
function lowerablePayload(
    payload: ContinuousEffectPayload
): ScenarioContinuousEffectPayload | undefined {
    void PAYLOAD_KINDS_AGREE;
    return CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION[payload.kind] === "lowered"
        ? (payload as ScenarioContinuousEffectPayload)
        : undefined;
}

/** CR 122.1b — true when `buildStateFromScenario`'s keyword-counter replay
 *  would reproduce this entry exactly: the counter it is gated on is on a
 *  permanent the spec lowers, and the keyword it grants is the one the
 *  Mechanics Registry derives from that counter type. Anything else wearing a
 *  `counter` expiry (a card-authored counter-gated grant, an
 *  `activated-grant`) is NOT rebuild behaviour and says so. */
function rebuiltByCounterReplay(
    state: GameState,
    entry: ContinuousEffect
): boolean {
    if (entry.expiry.kind !== "counter") return false;
    if (entry.payload.kind !== "keyword-grant") return false;
    if (entry.payload.parameter !== undefined) return false;
    if (
        getKeywordCounterGrant(entry.expiry.counterType) !==
        entry.payload.keyword
    ) {
        return false;
    }
    const permanentId = entry.expiry.permanentId;
    // The BATTLEFIELD, matching the replay exactly: CR 122.1b also covers a
    // card in another zone, and `addCounterToCard` writes the entry there, but
    // the builder seeds `counters` only onto battlefield placements — so such
    // an entry is not reproduced and must not claim to be.
    const bearer = state.players
        .flatMap((p) => p.battlefield)
        .find((card) => card.id === permanentId);
    if (!bearer) return false;
    if ((bearer.counters?.[entry.expiry.counterType] ?? 0) <= 0) return false;
    // CR 613.1f — the replay grants the bearer and nothing else, so an entry
    // reaching further is not the entry the replay would write.
    return (
        entry.affected.kind === "instances" &&
        entry.affected.instanceIds.length === 1 &&
        entry.affected.instanceIds[0] === permanentId
    );
}

/** The `layer 7c pt-modify, duration expiry, on Grizzly Bears (me)` prefix
 *  every per-entry `dropped[]` line opens with — the three facts issue #3488
 *  asks a residue line to carry, in place of the single blunt
 *  `live-only state not captured (continuousEffects)` this replaced. */
function describeContinuousEffect(
    entry: ContinuousEffect,
    me: PlayerState,
    opp: PlayerState
): string {
    const slot = entry.sublayer
        ? `layer ${entry.sublayer}`
        : `layer ${entry.layer}`;
    const where =
        entry.affected.kind === "predicate"
            ? "a live predicate"
            : entry.affected.instanceIds
                  .map((id) => affectedLabel(id, me, opp))
                  .join(", ");
    return `${slot} ${entry.payload.kind}, ${entry.expiry.kind} expiry, on ${where}`;
}

/** Every card of `player` in a zone this lowering places, in the order
 *  `buildStateFromScenario` would place them. CR 122.1b's counters live in all
 *  four, so the counter replay and its lowering twin walk all four. */
function lowerableZoneCards(player: PlayerState): CardInstanceState[] {
    return player.battlefield.concat(
        player.hand,
        player.graveyard,
        player.exile
    );
}

/** One affected instance as a presented name plus its seat, for a `dropped[]`
 *  line — searched in every lowered zone, and falling back to a note when the
 *  object is in none of them (so no `cards` entry will exist for a rebuild to
 *  match). A FACE-DOWN permanent says so rather than printing the CR 708.2
 *  sentinel's name as though it were a card. */
function affectedLabel(
    instanceId: string,
    me: PlayerState,
    opp: PlayerState
): string {
    const entries = [
        ["me", me],
        ["opp", opp],
    ] as const;
    for (let i = 0; i < entries.length; i++) {
        const [seat, player] = entries[i];
        const found = lowerableZoneCards(player).find(
            (card) => card.id === instanceId
        );
        if (!found) continue;
        if (found.faceDown) return `a face-down permanent (${seat})`;
        return `${presentedName(found)} (${seat})`;
    }
    return "an object in no zone this lowering captures";
}

/** The instance `instanceId` names on either battlefield, when it carries an
 *  ANIMATION record (CR 611.2a) — the one card-level fact a lowered layer-6
 *  keyword grant can silently contradict. */
function animatedInstance(
    instanceId: string,
    me: PlayerState,
    opp: PlayerState
): boolean {
    return [me, opp].some((player) =>
        player.battlefield.some(
            (card) => card.id === instanceId && card.animation !== undefined
        )
    );
}

/**
 * The affected instances as PRESENTED NAMES per seat, or the reason no set of
 * names can state this entry.
 *
 * Three refusals, all of them about a name being unable to name the instance
 * the entry actually holds:
 *
 *  - the object is in no zone this lowering places, so no `cards` entry will
 *    exist for the rebuild to match;
 *  - it is FACE DOWN, and a face-down permanent presents as the CR 708.2
 *    sentinel, which is not a catalogue name the builder can resolve — while
 *    the `cards` entry beside it is lowered under its REAL name plus
 *    `faceDown`, so neither spelling names the placed instance. The same
 *    refusal `lowerCombat` makes one function up, and without it a capture is
 *    not merely degraded: `collectUnresolvedCardNames` refuses the whole row
 *    at write and `buildStateFromScenario` throws at load;
 *  - the battlefield holds MORE instances of that name than this entry names.
 *    A repeated name names a second instance, which makes a name exact within
 *    ONE list — but the builder resolves each entry against a fresh allocation,
 *    so two entries naming "Grizzly Bears" both bind the FIRST bear. An entry
 *    pumping only the second one would rebuild with the pump on the wrong
 *    body, and nothing downstream could see it. Refused rather than guessed:
 *    an entry that names EVERY instance of the name is exact and is lowered,
 *    which is the common case (a pump on the one copy you control).
 */
function affectedNames(
    instanceIds: readonly string[],
    me: PlayerState,
    opp: PlayerState
): { me?: string[]; opp?: string[] } | string {
    const affected: { me?: string[]; opp?: string[] } = {};
    for (let i = 0; i < instanceIds.length; i++) {
        const instanceId = instanceIds[i];
        const seat = (["me", "opp"] as const).find((candidate) =>
            (candidate === "me" ? me : opp).battlefield.some(
                (card) => card.id === instanceId
            )
        );
        if (!seat) {
            return "it affects an object in no zone this lowering captures, which no name could reach";
        }
        const player = seat === "me" ? me : opp;
        const card = player.battlefield.find((c) => c.id === instanceId)!;
        if (card.faceDown) {
            return "it affects a FACE-DOWN permanent, which presents as the CR 708.2 sentinel and has no card name for the spec to reference";
        }
        affected[seat] = (affected[seat] ?? []).concat([presentedName(card)]);
    }
    const entries = [
        ["me", me],
        ["opp", opp],
    ] as const;
    for (let i = 0; i < entries.length; i++) {
        const [seat, player] = entries[i];
        // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
        for (const name of new Set(affected[seat] ?? [])) {
            const named = (affected[seat] ?? []).filter((n) => n === name);
            const onBoard = player.battlefield.filter(
                (card) => !card.faceDown && presentedName(card) === name
            );
            if (onBoard.length > named.length) {
                return `it affects ${named.length} of the ${onBoard.length} "${name}" on that battlefield, and a name cannot say WHICH — every rebuild binds the first`;
            }
        }
    }
    return affected;
}

/**
 * CR 611.2a / 613 (issue #3488, PRD #3397) — lower the Continuous Effects
 * Registry, and report PER ENTRY whatever it cannot carry.
 *
 * Until this slice `continuousEffects` was neither lowered nor allowlisted, so
 * the whole registry surfaced as one blunt line — `game state: live-only state
 * not captured (continuousEffects)` — which fired identically for a board
 * carrying nothing that matters and for a board whose decisive pump was gone.
 * What replaces it is a line naming the entry: its layer, its expiry kind and
 * the permanent it affects.
 *
 * Entries are referenced by PRESENTED CARD NAME — the `attachedTo` / `combat`
 * convention, where a repeated name names a second instance — never by
 * instance id, because the rebuild reassigns every id from scratch. Per seat,
 * the `combat.attackedThisTurn` shape: an entry can name permanents on either
 * battlefield and a flat list could not say whose.
 *
 * Returns the registry entries it lowered, in the order of
 * `spec.continuousEffects`, for `lowerTimestampOrder` to rank.
 */
function lowerContinuousEffects(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    me: PlayerState,
    opp: PlayerState
): ContinuousEffect[] {
    const entries = state.continuousEffects ?? [];
    const carried: ContinuousEffect[] = [];
    if (entries.length === 0) return carried;
    const lowered: ScenarioContinuousEffect[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const label = describeContinuousEffect(entry, me, opp);
        const report = (why: string) =>
            dropped.push(`continuousEffects: ${label} — ${why}; not lowered`);
        const expiry = loweredExpiry(entry.expiry);
        if (!expiry) {
            // CR 122.1b — the one expiry the rebuild genuinely reproduces, and
            // only for the entries its replay would write.
            if (rebuiltByCounterReplay(state, entry)) continue;
            report(
                entry.expiry.kind === "counter"
                    ? // CR 122.1b — a counter-borne effect the keyword-counter
                      // replay does not write: a card-authored counter gate
                      // (ICE Dread Wight's paralyzation lock), or a counter on
                      // a card the builder seeds no counters onto (any zone but
                      // the battlefield).
                      `it is borne by a "${entry.expiry.counterType}" counter the rebuild's keyword-counter replay does not reproduce`
                    : "its expiry is not one a resolved spell leaves behind, and the rebuild does not reproduce this entry"
            );
            continue;
        }
        if (entry.affected.kind === "predicate") {
            // CR 611.2c — a predicate is re-evaluated against the LIVE board at
            // every read, so there is no fixed set of names to lower. The type
            // pins a predicate to `source` expiry, so this is unreachable
            // today; it is here because the union, not this function, is what
            // would change.
            report(
                "it affects a live predicate rather than a fixed instance set"
            );
            continue;
        }
        const payload = lowerablePayload(entry.payload);
        if (!payload) {
            report(
                `its ${entry.payload.kind} payload names an object the rebuild has no id for`
            );
            continue;
        }
        const affected = affectedNames(entry.affected.instanceIds, me, opp);
        if (typeof affected === "string") {
            report(affected);
            continue;
        }
        // CR 611.2a (issue #3459) — an ANIMATION's granted keywords are
        // ordinary layer-6 registry entries carrying the animation's own
        // duration, and `spec.cards[].animated` already lowers the animate
        // CALL, whose re-execution writes them again. Lowering them here too
        // would push each grant TWICE, and the second copy would outlive the
        // animation's own revert — a Land with trample, which no live board
        // can hold. ONE producer per effect, and it is the animation's.
        //
        // A genuine until-end-of-turn grant that merely happens to sit on an
        // animated permanent is refused with them, and says so: the entries
        // are indistinguishable here (the animation record does not declare
        // which grants are its own), and a duplicated grant is worse than a
        // reported one.
        if (
            payload.kind === "keyword-grant" &&
            entry.affected.instanceIds.some((id) =>
                animatedInstance(id, me, opp)
            )
        ) {
            report(
                "it grants a keyword to an ANIMATED permanent, whose animation is itself residue — rebuilding the grant alone would make a permanent no live board can hold (issue #3459)"
            );
            continue;
        }
        const base = {
            affected,
            controller:
                expiry.controllerId === me.id
                    ? ("me" as const)
                    : ("opp" as const),
            payload,
            ...(entry.characteristicDefining
                ? { characteristicDefining: true }
                : {}),
        };
        const slot: ContinuousEffectSlot =
            entry.layer === 7
                ? { layer: 7, sublayer: entry.sublayer }
                : { layer: entry.layer };
        const loweredEntry: ScenarioContinuousEffect = { ...slot, ...base };
        if (expiry.kind === "duration") {
            const duration: ScenarioContinuousEffect["duration"] = {
                phase: expiry.duration.phase,
            };
            if (expiry.duration.skip !== undefined) {
                duration.skip = expiry.duration.skip;
            }
            if (expiry.duration.playerId !== undefined) {
                duration.player =
                    expiry.duration.playerId === me.id ? "me" : "opp";
            }
            loweredEntry.duration = duration;
        }
        lowered.push(loweredEntry);
        carried.push(entry);
    }
    if (lowered.length > 0) spec.continuousEffects = lowered;
    return carried;
}

/** CR 601.3b — lower `state.castTimingFlashGrants` into the spec, grantee by
 *  seat. A grant naming neither seated player has no seat to name, so it is
 *  reported rather than lowered; the "until your next turn" expiry needs no
 *  field, since the rebuild's own start-of-turn sweep ends it. */
function lowerCastTimingFlashGrants(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    me: PlayerState,
    opp: PlayerState
): void {
    const grants = state.castTimingFlashGrants ?? [];
    const lowered: ScenarioCastTimingFlashGrant[] = [];
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        const player =
            grant.playerId === me.id
                ? "me"
                : grant.playerId === opp.id
                  ? "opp"
                  : undefined;
        if (!player) {
            dropped.push(
                `castTimingFlashGrants: a grant to unseated player ${grant.playerId} cannot be expressed`
            );
            continue;
        }
        lowered.push(
            grant.cardTypes
                ? { player, cardTypes: [...grant.cardTypes] }
                : { player }
        );
    }
    if (lowered.length > 0) spec.castTimingFlashGrants = lowered;
}

/** CR 113.1b / 611.2a — lower each seat's `grantedAbilities` into
 *  `spec.grantedAbilities`, the template's card by NAME (the rebuild resolves
 *  the definition back from it) and the duration's player by seat. A grant
 *  whose card has no name the spec places back by refuses by name; the
 *  `grant-N` handle is re-minted by the rebuild (`nextGrantSeq` is inert). */
function lowerGrantedAbilities(
    spec: ScenarioSpec,
    dropped: string[],
    notCaptured: UncapturedField[],
    me: PlayerState,
    opp: PlayerState
): void {
    const lowered: ScenarioGrantedAbility[] = [];
    const seats = [
        [me, "me"],
        [opp, "opp"],
    ] as const;
    for (let i = 0; i < seats.length; i++) {
        const [player, seat] = seats[i];
        const grants = player.grantedAbilities ?? [];
        let refused = false;
        const rows: ScenarioGrantedAbility[] = [];
        for (let j = 0; j < grants.length; j++) {
            const grant = grants[j];
            const card = displayNameForDefId(
                grant.sourceCardId,
                isSynthesizedTokenDefinitionId(grant.sourceCardId)
            );
            let roundTrips = false;
            try {
                roundTrips = combatDefId(card) === grant.sourceCardId;
            } catch {
                roundTrips = false;
            }
            if (!roundTrips) {
                refused = true;
                break;
            }
            rows.push({
                player: seat,
                card,
                abilityId: grant.abilityId,
                duration: durationToSpec(grant.duration, me.id),
                grantedAtTurn: grant.grantedAtTurn,
            });
        }
        if (refused) {
            dropped.push(
                `${seat}: a granted ability whose card has no name the spec places back by (CR 113.1b); not lowered`
            );
            notCaptured.push({ where: seat, field: "grantedAbilities" });
            continue;
        }
        lowered.push(...rows);
    }
    if (lowered.length > 0) spec.grantedAbilities = lowered;
}

/** CR 114.2 / 726.1 / 702.131c — lower the emblems and the player
 *  designations: each emblem by registry key and owner seat
 *  (`spec.emblems`), the monarch's seat and the crown-change count
 *  (`spec.monarch`, `spec.monarchCrownings`), the "until an opponent becomes
 *  the monarch" watches with their source as a zone reference
 *  (`spec.monarchReturnWatch`), and the seats holding the city's blessing
 *  (`spec.cityBlessing`). An emblem whose key the registry does not know, or a
 *  watch whose source the spec cannot place, refuses by name. */
function lowerPlayerDesignations(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const seatOf = (playerId: string): "me" | "opp" =>
        playerId === mySeatId ? "me" : "opp";
    const emblems = state.emblems ?? [];
    const loweredEmblems: ScenarioEmblem[] = [];
    let unknownEmblems = 0;
    for (let i = 0; i < emblems.length; i++) {
        const emblem = emblems[i];
        if (!isRegisteredEmblem(emblem.emblemId)) {
            unknownEmblems++;
            continue;
        }
        loweredEmblems.push({
            owner: seatOf(emblem.ownerId),
            emblem: emblem.emblemId,
            ...(emblem.temptations !== undefined
                ? { temptations: emblem.temptations }
                : {}),
        });
    }
    if (unknownEmblems > 0) {
        dropped.push(
            `emblems: ${unknownEmblems} emblem(s) whose key the emblem registry does not know (CR 114.1) — not lowered`
        );
        notCaptured.push({ where: "game state", field: "emblems" });
    } else if (loweredEmblems.length > 0) {
        spec.emblems = loweredEmblems;
    }

    if (state.monarchId !== undefined) spec.monarch = seatOf(state.monarchId);
    // CR 732.1 — the game's own designation, seatless.
    if (state.dayNight !== undefined) spec.dayNight = state.dayNight;
    if (state.monarchCrownings) spec.monarchCrownings = state.monarchCrownings;

    const watches = state.monarchReturnWatch ?? [];
    const loweredWatches: ScenarioMonarchReturnWatch[] = [];
    let unplaced = 0;
    for (let i = 0; i < watches.length; i++) {
        const watch = watches[i];
        const source = lowerZoneObjectRef(state, watch.sourceId, seatOf);
        if (source === undefined || source === "absent") {
            unplaced++;
            continue;
        }
        loweredWatches.push({ source, controller: seatOf(watch.controllerId) });
    }
    if (unplaced > 0) {
        dropped.push(
            `monarchReturnWatch: ${unplaced} watch(es) whose source is in no zone the scenario spec can place — not lowered`
        );
        notCaptured.push({ where: "game state", field: "monarchReturnWatch" });
    } else if (loweredWatches.length > 0) {
        spec.monarchReturnWatch = loweredWatches;
    }

    const blessed = state.cityBlessingIds ?? [];
    if (blessed.length > 0) {
        spec.cityBlessing = {};
        for (let i = 0; i < blessed.length; i++) {
            spec.cityBlessing[seatOf(blessed[i])] = true;
        }
    }
}

/** CR 114.2 / 726.1 / 702.131c — the inverse of {@link
 *  lowerPlayerDesignations}' seat-keyed half: each emblem into its owner's
 *  command zone through the engine's own write path, in the declared order
 *  (a fresh `emblem-N` id and CR 613.7d timestamp each), the monarch's seat
 *  and crown-change count, and the city's blessing. Written directly rather
 *  than through `becomeMonarch`, which would count a crowning and sweep the
 *  watches the spec places. */
function seedPlayerDesignations(
    state: GameState,
    me: PlayerState,
    opp: PlayerState,
    spec: ScenarioSpec
): void {
    const seat = (s: "me" | "opp") => (s === "me" ? me.id : opp.id);
    const emblems = spec.emblems ?? [];
    for (let i = 0; i < emblems.length; i++) {
        const entry = emblems[i];
        if (!isRegisteredEmblem(entry.emblem)) {
            throw new Error(
                `Scenario emblems[${i}]: "${entry.emblem}" is not a key of the emblem registry (convex/cards/emblems.ts).`
            );
        }
        const id = putEmblemIntoCommandZone(
            state,
            entry.emblem,
            seat(entry.owner)
        );
        // CR 701.54c — The Ring's count, and the text it unlocks.
        if (entry.temptations !== undefined) {
            const emblem = state.emblems!.find((e) => e.id === id)!;
            emblem.temptations = entry.temptations;
            emblem.text = theRingText(entry.temptations);
        }
    }
    if (spec.monarch) state.monarchId = seat(spec.monarch);
    if (spec.dayNight) state.dayNight = spec.dayNight;
    if (spec.monarchCrownings) state.monarchCrownings = spec.monarchCrownings;
    const blessed: string[] = [];
    if (spec.cityBlessing?.me) blessed.push(me.id);
    if (spec.cityBlessing?.opp) blessed.push(opp.id);
    if (blessed.length > 0) state.cityBlessingIds = blessed;
}

/** CR 726.3 / 610.3 — the inverse of {@link lowerPlayerDesignations}' watch
 *  half: each watch's source resolved on the finished board, so it keys the
 *  same rebuilt object `seedExileHeld` keyed the record on. */
function seedMonarchReturnWatch(
    state: GameState,
    watches: readonly ScenarioMonarchReturnWatch[] | undefined,
    mySeatId: string
): void {
    if (!watches || watches.length === 0) return;
    state.monarchReturnWatch = watches.map((watch, i) => ({
        sourceId: resolveScenarioZoneRef(
            state,
            watch.source,
            mySeatId,
            `monarchReturnWatch[${i}].source`
        ).id,
        controllerId: seatPlayerId(state, watch.controller, mySeatId),
    }));
}

/** CR 113.1b — the inverse of {@link lowerGrantedAbilities}: each grant onto
 *  its seat, in the declared order, with a freshly minted `grant-N` handle as
 *  the engine's own `grantAbility` mints one. */
function seedGrantedAbilities(
    state: GameState,
    me: PlayerState,
    opp: PlayerState,
    grants: ScenarioSpec["grantedAbilities"]
): void {
    if (!grants || grants.length === 0) return;
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        const player = grant.player === "me" ? me : opp;
        state.nextGrantSeq = (state.nextGrantSeq ?? 0) + 1;
        player.grantedAbilities = (player.grantedAbilities ?? []).concat([
            {
                id: `grant-${state.nextGrantSeq}`,
                sourceCardId: combatDefId(grant.card),
                abilityId: grant.abilityId,
                duration: durationFromSpec(state, grant.duration, me.id),
                grantedAtTurn: grant.grantedAtTurn ?? state.turn,
            },
        ]);
    }
}

/** Generic "top-level state residue" detector for `GameState`, the same
 *  shape as `reportCardResidue` one level up: any key present on `state`
 *  that isn't in `GAME_STATE_ALLOWLIST` is live state the spec has no field
 *  for at all. */
function reportGameStateResidue(
    state: GameState,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const extra = uncapturedKeys(
        state,
        GAME_STATE_ALLOWLIST,
        undefined,
        GAME_JUDGED_ANYWAY
    );
    const generic = extra.filter((key) => !BESPOKE_REPORTED_GAME_KEYS.has(key));
    if (generic.length > 0) {
        dropped.push(
            `game state: live-only state not captured (${generic.join(", ")})`
        );
    }
    for (let i = 0; i < extra.length; i++) {
        notCaptured.push({ where: "game state", field: extra[i] });
    }
}

/** ADR 0189 — the inexpressible keys a position is judged on anyway (the
 *  library): reported by their own line, never refused. */
const GAME_JUDGED_ANYWAY = judgedAnywayKeys(GAME_STATE_DISPOSITIONS);
const PLAYER_JUDGED_ANYWAY = judgedAnywayKeys(PLAYER_STATE_DISPOSITIONS);

/** Generic "player-level state residue" detector for `PlayerState` — the
 *  `me`/`opp` counterpart of `reportGameStateResidue`. */
function reportPlayerStateResidue(
    label: "me" | "opp",
    player: PlayerState,
    dropped: string[],
    notCaptured: UncapturedField[]
): void {
    const extra = uncapturedKeys(
        player,
        PLAYER_STATE_ALLOWLIST,
        undefined,
        PLAYER_JUDGED_ANYWAY
    );
    if (extra.length > 0) {
        dropped.push(
            `${label}: live-only player state not captured (${extra.join(", ")})`
        );
    }
    for (let i = 0; i < extra.length; i++) {
        notCaptured.push({ where: label, field: extra[i] });
    }
    // CR 121.1 (issue #3240) — the narrow half of the `drawnThisTurn`
    // allowlist entry above. `markLastDrawn` lowers exactly one card, so
    // anything else in the tally survives no round trip and must say so.
    const drawn = player.drawnThisTurn ?? [];
    const expressible =
        drawn.length === 0 ||
        (drawn.length === 1 && drawn[0] === player.lastDrawnCardId);
    if (!expressible) {
        dropped.push(
            `${label}: drawnThisTurn beyond the single markLastDrawn card not captured (${drawn.length} drawn)`
        );
    }
}

/** The looked-at window of the open top-N look choice, as lowered. `whole`:
 *  the window is the searched library itself (CR 701.23a). */
type LookedAtWindow = {
    owner: "me" | "opp";
    cards: ScenarioCard[];
    whole?: true;
};

/**
 * CR 401.2 / 608.2 — the cards the queue head's CHOOSER is looking at through
 * an open top-N look (`openPeekTopCount`: `look-distribute`, `order-top`,
 * `draw-look-keep`, a search narrowed to the top cards), lowered as named
 * library cards at their own depth.
 *
 * A checkpointed resolution is rebuilt by RE-RUNNING the step that raised the
 * choice, and that step re-reads the top of the library. With the library
 * left out, the rebuild looks at whatever the base deck holds there, so the
 * choice it regenerates is about different cards — a filtered keep counts a
 * different number of eligible cards, and no answer means the same thing.
 * The window is the one stretch of the library the deciding seat has SEEN,
 * so naming it leaks nothing; everything below it stays hidden (CR 401.2)
 * and out of the spec.
 *
 * All or nothing, like the stack: a window the state cannot name in full (a
 * placeholder the capturing view was never shown, a face-down sentinel) or
 * whose candidates are not the library's top run is not lowered, and says so.
 */
function lowerLookedAtWindow(
    state: GameState,
    mySeatId: string,
    dropped: string[]
): LookedAtWindow | undefined {
    const head = state.pendingChoices?.[0];
    if (!head) return undefined;
    const ownerId = head.zoneOwnerId ?? head.playerId;
    if (isWholeLibrarySearch(head)) {
        return lowerSearchedLibrary(state, head, ownerId, mySeatId, dropped);
    }
    const count = openPeekTopCount(head, ownerId, head.playerId);
    if (count === 0) return undefined;
    const owner = ownerId === mySeatId ? "me" : "opp";
    const library = state.players.find((p) => p.id === ownerId)?.library ?? [];
    const window = library.slice(0, count);
    const candidates = new Set(head.candidateIds);
    // CR 701.23f — a narrowed search is a top run by construction, and its
    // candidates are only the looked-at cards that match the description.
    const isTopRun =
        head.searchTopCount !== undefined ||
        window.every((card) => candidates.has(card.id));
    if (window.length !== count || !isTopRun) {
        dropped.push(
            `${owner}'s looked-at window: the open ${head.kind} choice's ${count} candidate(s) are not the top of the library, so the window cannot be placed by depth; not lowered`
        );
        return undefined;
    }
    if (
        window.some(
            (card) =>
                (card.card as { id?: string }).id === PLACEHOLDER_CARD_ID ||
                hidesIdentity(card)
        )
    ) {
        dropped.push(
            `${owner}'s looked-at window: the open ${head.kind} choice looks at ${count} card(s) whose identity this state does not carry in full; not lowered`
        );
        return undefined;
    }
    return {
        owner,
        // `position` 1 = the top: placed in this order, each lands just below
        // the one before it, so the rebuilt top run is the window in order.
        cards: window.map((card, index) => ({
            name: entryIdentity(card).name,
            owner,
            zone: "library",
            position: index + 1,
        })),
    };
}

/** CR 701.23a / 701.23f — an open search whose chooser looks at the WHOLE
 *  library: not narrowed to the top cards, which is a top-N window. */
function isWholeLibrarySearch(head: PendingChoice): boolean {
    return (
        head.kind === "search-library" &&
        head.zone === "library" &&
        head.searchTopCount === undefined
    );
}

/**
 * CR 701.23a — the library an open whole-library search looks at, lowered as
 * named library cards under `namedLibrary`, so the rebuild's resumed search
 * looks at the same cards and at no filler beside them. The searcher looks at
 * every card of it, so naming them gives the deciding seat nothing it does not
 * already see.
 *
 * Its ORDER stays hidden (CR 401.2): the entries are written sorted by name,
 * never in live library order, so two positions that differ only in order
 * lower to the same spec. All or nothing, like the top-N window: a library
 * holding a card whose identity this state does not carry is not lowered,
 * and says so.
 */
function lowerSearchedLibrary(
    state: GameState,
    head: PendingChoice,
    ownerId: string,
    mySeatId: string,
    dropped: string[]
): LookedAtWindow | undefined {
    const owner = ownerId === mySeatId ? "me" : "opp";
    const library = state.players.find((p) => p.id === ownerId)?.library ?? [];
    if (
        library.some(
            (card) =>
                (card.card as { id?: string }).id === PLACEHOLDER_CARD_ID ||
                hidesIdentity(card)
        )
    ) {
        dropped.push(
            `${owner}'s searched library: the open ${head.kind} choice looks at ${library.length} card(s), some of whose identity this state does not carry; not lowered`
        );
        return undefined;
    }
    const names = library.map((card) => entryIdentity(card).name).sort();
    return {
        owner,
        whole: true,
        cards: names.map((name) => ({ name, owner, zone: "library" })),
    };
}

/**
 * The inverse of {@link buildStateFromScenario}: lower a live `GameState`
 * into a `ScenarioSpec` a human (or the blade suite) can read, plus
 * everything that spec could NOT capture. Pure — no `ctx`, no mutation of
 * `state`.
 *
 * `opts.mySeatId` decides which live seat becomes `"me"` — the choice has no
 * general relationship to a live game's `players[]` order (issue #3786's
 * `buildStateFromScenario` takes the matching `mySeatId`, not always
 * `players[0]` either) — get this wrong and the capture comes out mirrored,
 * #2148.
 *
 * Lossy by construction: `dropped` names every fact the spec couldn't carry
 * (the stack, a mid-flight payment, an instance-keyed restricted-mana
 * permission, delayed triggers, per-card continuous-effect residue, library
 * contents, …) rather than silently omitting it — the whole
 * point of this function per issue #2148.
 */
export function specFromState(
    state: GameState,
    opts: SpecFromStateOptions
): SpecFromStateResult {
    const me = state.players.find((p) => p.id === opts.mySeatId);
    if (!me) {
        throw new Error(
            `specFromState: mySeatId "${opts.mySeatId}" matches neither player.`
        );
    }
    const opp = state.players.find((p) => p.id !== opts.mySeatId);
    if (!opp) {
        throw new Error("specFromState: state does not have two players.");
    }

    const dropped: string[] = [];
    const notCaptured: UncapturedField[] = [];
    const cards: ScenarioCard[] = [];
    const handles = faceDownHandles(me, opp);
    /** CR 613.7 — each timestamped card's entry, for the order between them. */
    const entryOf = new Map<string, ScenarioCard>();

    const zoneList = ["battlefield", "graveyard", "exile"] as const;
    const seatEntries = [
        ["me", me],
        ["opp", opp],
    ] as const;
    for (let i = 0; i < zoneList.length; i++) {
        const zone = zoneList[i];
        for (let j = 0; j < seatEntries.length; j++) {
            const [seat, player] = seatEntries[j];
            const named = nameableCards(
                zoneCards(player, zone),
                zone,
                seat,
                dropped
            );
            for (let k = 0; k < named.length; k++) {
                const entry = lowerCard(
                    state,
                    player,
                    named[k],
                    zone,
                    seat,
                    dropped,
                    notCaptured,
                    handles
                );
                cards.push(entry);
                entryOf.set(named[k].id, entry);
            }
        }
    }

    // Hand needs special handling for `markLastDrawn` (CR 121.1's "last card
    // drawn this turn" — the builder only supports the "me" seat, and only
    // as "whichever entry ends up LAST in the placement order", so the
    // matching entry is moved to the end of "me"'s hand placements below.
    //
    // CR 400.2 (issue #3452) — a hand card the CAPTURING view could not see is
    // an opaque placeholder (`PLACEHOLDER_CARD_ID`), which has no name to
    // lower and which `lowerCard` would throw on. It is COUNTED into
    // `hiddenHand` instead of dropped, and the builder seeds the count back as
    // placeholders of the same shape. This function is the single place that
    // count is taken: the caller no longer strips them first (`lowerDecision`
    // used to, and reported the loss in `dropped[]`), so a headless caller
    // passing a raw engine state — which has no placeholders — is unaffected
    // and every caller gets the same fidelity.
    const meNamedHand = nameableCards(visibleHand(me), "hand", "me", dropped);
    const oppNamedHand = nameableCards(
        visibleHand(opp),
        "hand",
        "opp",
        dropped
    );
    const meHand = meNamedHand.map((card) =>
        lowerCard(state, me, card, "hand", "me", dropped, notCaptured, handles)
    );
    const meLastDrawnIdx = me.lastDrawnCardId
        ? meNamedHand.findIndex((c) => c.id === me.lastDrawnCardId)
        : -1;
    const markLastDrawn = meLastDrawnIdx !== -1;
    if (markLastDrawn && meLastDrawnIdx !== meHand.length - 1) {
        const [entry] = meHand.splice(meLastDrawnIdx, 1);
        meHand.push(entry);
    }
    cards.push(...meHand);
    for (let i = 0; i < oppNamedHand.length; i++) {
        const card = oppNamedHand[i];
        cards.push(
            lowerCard(
                state,
                opp,
                card,
                "hand",
                "opp",
                dropped,
                notCaptured,
                handles
            )
        );
    }
    if (
        opp.lastDrawnCardId &&
        opp.hand.some((c) => c.id === opp.lastDrawnCardId)
    ) {
        dropped.push(
            `opp's lastDrawnCardId — the scenario spec's "markLastDrawn" only supports the "me" seat; not lowered`
        );
    }

    // CR 724.1 (issue #8446) — the control governing the turn in progress.
    const activeControl = state.turnControls?.find((c) => c.active);
    const seatName = (id: string): "me" | "opp" =>
        id === opts.mySeatId ? "me" : "opp";
    const spec: ScenarioSpec = {
        cards,
        turn: state.turn,
        phase: state.phase,
        rngSeed: state.rngSeed,
        // CR 119.1 (issue #2147) — always explicit: 0 life is a real
        // position, not "absent" (mirrors the builder's own `!== undefined`
        // check), and the default (20) is only a coincidence, never a signal.
        life: { me: me.life, opp: opp.life },
        // CR 102.1 / 117.1 / 117.4 (issue #3454) — always explicit, for the
        // same reason as `life` above: "me is active with a fresh priority
        // round" is a real position, never "absent", and a captured spec must
        // rebuild the decision it was captured from rather than inherit
        // whatever game it is loaded into.
        activePlayer: state.activePlayerId === opts.mySeatId ? "me" : "opp",
        priority: state.priorityPlayerId === opts.mySeatId ? "me" : "opp",
        passCount: state.passCount,
        // CR 103.1 — omitted when the state does not know who started, which
        // the builder reads back as exactly that.
        ...(state.startingPlayerId !== undefined
            ? { startingPlayer: seatName(state.startingPlayerId) }
            : {}),
        ...(activeControl
            ? {
                  turnControl: {
                      controlled: seatName(activeControl.controlledId),
                      controller: seatName(activeControl.controllerId),
                  },
              }
            : {}),
        // Issue #3449 — what has already been cast, always explicit, for the
        // same reason as `life` and the three above and NOT the truthy-guarded
        // convention poison/experience follow. The builder leaves an omitted
        // field UNCHANGED, and `debugSetupScenario` rebuilds onto the LIVE
        // game rather than a fresh base: a position genuinely captured at
        // storm count 0, lowered as an absence and loaded mid-turn, would
        // inherit that game's count and make every storm spell in it copy
        // itself (CR 702.40a). Zero is a claim here, so it is written.
        spellsCastThisTurn: {
            me: me.spellsCastThisTurn ?? 0,
            opp: opp.spellsCastThisTurn ?? 0,
        },
        spellsCastThisGame: {
            me: me.spellsCastThisGame ?? 0,
            opp: opp.spellsCastThisGame ?? 0,
        },
        // CR 702.40a — the game-level Storm tally, NOT the sum of the two
        // seats above: `emitSpellCastEvent` increments it for every cast,
        // including one whose caster matches no seated player, so it is
        // captured as itself.
        stormCount: state.spellsCastThisTurn ?? 0,
        // Issue #3453 — what has already HAPPENED this turn, always explicit
        // for the same reason as the tallies above: the builder clears these
        // ledgers on every rebuild, so an omitted field is a claim of zero
        // either way, and writing it keeps the captured position readable as
        // the position it was rather than as an absence.
        damageDealtToPlayerThisTurn: {
            me: state.damageDealtToPlayerThisTurn?.[me.id] ?? 0,
            opp: state.damageDealtToPlayerThisTurn?.[opp.id] ?? 0,
        },
        artifactDamageToPlayerThisTurn: {
            me: state.artifactDamageToPlayerThisTurn?.[me.id] ?? 0,
            opp: state.artifactDamageToPlayerThisTurn?.[opp.id] ?? 0,
        },
        lifeGainedThisTurn: {
            me: state.lifeGainedThisTurn?.[me.id] ?? 0,
            opp: state.lifeGainedThisTurn?.[opp.id] ?? 0,
        },
        deathsThisTurn: state.deathsThisTurn ?? 0,
        permanentsToGraveyardThisTurn: state.permanentsToGraveyardThisTurn ?? 0,
        creatureAttackedThisTurn: state.creatureAttackedThisTurn ?? false,
        // CR 500.1 (issue #3450) — always explicit, like `life` and the
        // tallies above: the builder does not clear `turnsTaken` (it is a
        // lifetime count), so lowering it as an absence would let a captured
        // position inherit the turn count of whatever game it is loaded into.
        turnsTaken: { me: me.turnsTaken ?? 0, opp: opp.turnsTaken ?? 0 },
    };
    if (markLastDrawn) spec.markLastDrawn = true;

    // CR 400.2 (issue #3452) — omitted when neither seat holds a card the
    // capturing view could not see, the `landsPlayed` convention rather than
    // `life`'s: the builder CLEARS both hands before seeding, so an absent
    // field round-trips to exactly the same position and every spec captured
    // from a perfect-information state stays byte-identical to what it was.
    const meHidden = me.hand.length - meNamedHand.length;
    const oppHidden = opp.hand.length - oppNamedHand.length;
    if (meHidden || oppHidden) {
        spec.hiddenHand = {};
        if (meHidden) spec.hiddenHand.me = meHidden;
        if (oppHidden) spec.hiddenHand.opp = oppHidden;
    }

    if (me.poisonCounters || opp.poisonCounters) {
        spec.poison = {};
        if (me.poisonCounters) spec.poison.me = me.poisonCounters;
        if (opp.poisonCounters) spec.poison.opp = opp.poisonCounters;
    }
    if (me.speed || opp.speed) {
        spec.speed = {};
        if (me.speed) spec.speed.me = me.speed;
        if (opp.speed) spec.speed.opp = opp.speed;
    }
    if (me.enduringStory || opp.enduringStory) {
        spec.enduringStory = {};
        if (me.enduringStory) spec.enduringStory.me = true;
        if (opp.enduringStory) spec.enduringStory.opp = true;
    }
    if (me.experienceCounters || opp.experienceCounters) {
        spec.experience = {};
        if (me.experienceCounters) spec.experience.me = me.experienceCounters;
        if (opp.experienceCounters) {
            spec.experience.opp = opp.experienceCounters;
        }
    }
    if (me.energyCounters || opp.energyCounters) {
        spec.energy = {};
        if (me.energyCounters) spec.energy.me = me.energyCounters;
        if (opp.energyCounters) spec.energy.opp = opp.energyCounters;
    }
    // CR 305.2 (issue #3446) — omitted when neither seat has played a land,
    // unlike `life` above: 0 is not a coincidence here but exactly what the
    // builder's own clear leaves, so an absent field round-trips to the same
    // position and the spec stays minimal.
    if (me.landsPlayedThisTurn || opp.landsPlayedThisTurn) {
        spec.landsPlayed = {};
        if (me.landsPlayedThisTurn) {
            spec.landsPlayed.me = me.landsPlayedThisTurn;
        }
        if (opp.landsPlayedThisTurn) {
            spec.landsPlayed.opp = opp.landsPlayedThisTurn;
        }
    }
    // CR 305.2 / 305.1 — the resolved-effect land-play grants and locks,
    // omitted when empty like `landsPlayed`: the builder clears both, so an
    // absence round-trips. The grants are summed per seat (the limit reads
    // their sum); permanent-based grants are not here at all, they are read
    // live off the rebuilt battlefield.
    const extraDropsOf = (playerId: string): number => {
        let total = 0;
        const grants = state.extraLandDropsThisTurn ?? [];
        for (let i = 0; i < grants.length; i++) {
            if (grants[i].playerId === playerId) total += grants[i].count;
        }
        return total;
    };
    const meExtraDrops = extraDropsOf(me.id);
    const oppExtraDrops = extraDropsOf(opp.id);
    if (meExtraDrops > 0 || oppExtraDrops > 0) {
        spec.extraLandDropsThisTurn = {};
        if (meExtraDrops > 0) spec.extraLandDropsThisTurn.me = meExtraDrops;
        if (oppExtraDrops > 0) spec.extraLandDropsThisTurn.opp = oppExtraDrops;
    }
    const meLocked = state.cannotPlayLandsThisTurn?.includes(me.id) ?? false;
    const oppLocked = state.cannotPlayLandsThisTurn?.includes(opp.id) ?? false;
    if (meLocked || oppLocked) {
        spec.cannotPlayLandsThisTurn = {};
        if (meLocked) spec.cannotPlayLandsThisTurn.me = true;
        if (oppLocked) spec.cannotPlayLandsThisTurn.opp = true;
    }
    // Issue #12463 — the turn-history ledgers, omitted when empty like
    // `landsPlayed`: the builder clears every one, so an absence round-trips.
    // The speed stamp is never reset and its only reader compares it with
    // `turn` (CR 702.179d), so it is lowered only when it names THIS turn: a
    // past turn's stamp reads exactly as none, and writing it would split
    // two identical positions into two specs.
    const meHistory = lowerSeatTurnHistory(state, me);
    const oppHistory = lowerSeatTurnHistory(state, opp);
    const speedThisTurn = state.speedTriggeredOnTurn === state.turn;
    // CR 601.2i — the last spell's colours; `[]` (colourless) is a claim, so
    // only an absent record is left out.
    const lastColors = state.lastSpellCastThisTurn?.colors;
    if (meHistory || oppHistory || speedThisTurn || lastColors) {
        spec.turnHistory = {};
        if (meHistory) spec.turnHistory.me = meHistory;
        if (oppHistory) spec.turnHistory.opp = oppHistory;
        if (speedThisTurn) {
            spec.turnHistory.speedTriggeredOnTurn = state.turn;
        }
        if (lastColors) spec.turnHistory.lastSpellCastColors = [...lastColors];
    }

    // CR 508.1c / 207.2c (issue #3450) — the three FLAGS, omitted when
    // neither seat carries them for the same reason `landsPlayed` is: false
    // is exactly what the builder's own clear leaves, so an absence
    // round-trips to the same position and the spec stays minimal.
    if (me.qualifyingActionThisTurn || opp.qualifyingActionThisTurn) {
        spec.qualifyingActionThisTurn = {};
        if (me.qualifyingActionThisTurn) {
            spec.qualifyingActionThisTurn.me = true;
        }
        if (opp.qualifyingActionThisTurn) {
            spec.qualifyingActionThisTurn.opp = true;
        }
    }
    if (me.qualifyingActionLastTurn || opp.qualifyingActionLastTurn) {
        spec.qualifyingActionLastTurn = {};
        if (me.qualifyingActionLastTurn) {
            spec.qualifyingActionLastTurn.me = true;
        }
        if (opp.qualifyingActionLastTurn) {
            spec.qualifyingActionLastTurn.opp = true;
        }
    }
    if (
        me.permanentYouControlledLeftThisTurn ||
        opp.permanentYouControlledLeftThisTurn
    ) {
        spec.revolt = {};
        if (me.permanentYouControlledLeftThisTurn) spec.revolt.me = true;
        if (opp.permanentYouControlledLeftThisTurn) spec.revolt.opp = true;
    }
    if (
        me.landEnteredUnderYourControlThisTurn ||
        opp.landEnteredUnderYourControlThisTurn
    ) {
        spec.landfall = {};
        if (me.landEnteredUnderYourControlThisTurn) spec.landfall.me = true;
        if (opp.landEnteredUnderYourControlThisTurn) spec.landfall.opp = true;
    }

    // CR 702.139c / ADR 0064 — the spec has exactly ONE companion slot; a
    // live game can have one PER SEAT.
    const companions = [
        me.companion ? { owner: "me" as const, ...me.companion } : undefined,
        opp.companion ? { owner: "opp" as const, ...opp.companion } : undefined,
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    if (companions.length > 0) {
        const [first, ...rest] = companions;
        spec.companion = {
            name: displayNameForDefId(
                (first.instance.card as { id?: string }).id ?? "",
                false
            ),
            owner: first.owner,
            used: first.used,
        };
        const extraList = rest;
        for (let i = 0; i < extraList.length; i++) {
            const extra = extraList[i];
            dropped.push(
                `${extra.owner}'s companion — the scenario spec supports only ONE companion slot; not lowered`
            );
        }
    }

    // CR 400.11a — each seat's cards outside the game.
    const outsideGame = [
        ...(me.outsideGame ?? []).map((c) => ({ owner: "me" as const, c })),
        ...(opp.outsideGame ?? []).map((c) => ({ owner: "opp" as const, c })),
    ].map(({ owner, c }) => ({
        name: displayNameForDefId((c.card as { id?: string }).id ?? "", false),
        owner,
    }));
    if (outsideGame.length > 0) spec.outsideGame = outsideGame;

    // ---- global state the table in buildStateFromScenario doesn't cover --

    // CR 405.1 / 601.2 (issue #3513) — the objects IN FLIGHT. A single
    // `dropped[]` note used to stand here ("the spell/ability stack isn't
    // spec-expressible"), and it took out every RESPONSE decision — the class
    // the verdict quiz reached only through a replayed walk whose recorder is
    // blind to the opponent's moves. The spec carries the fact now, so the note
    // is gone rather than relaxed; what remains reported is what `spec.stack`
    // genuinely cannot express, per item and per field.
    const stackBlockers: StackBlocker[] = [];
    // CR 305.1 / 614.12a (issue #15033) — BEFORE the stack: the choice a
    // declared land entry carries is no blocker of it.
    const landEntry = lowerLandEntry(
        state,
        spec,
        dropped,
        notCaptured,
        seatName,
        handles
    );
    lowerStack(state, spec, dropped, stackBlockers, opts.mySeatId, landEntry);
    // The turn holder, the priority holder and the pass count used to be two
    // `dropped[]` notes here; issue #3454 gave the spec `activePlayer`,
    // `priority` and `passCount`, and the lowering above carries all three —
    // so they are no longer losses to report.
    // CR 508.1 / 509.1 (issue #3458) — the declaration and the per-turn combat
    // record. Two `dropped[]` notes used to stand here ("a scenario spec can
    // only seed an EMPTY DECLARE_ATTACKERS combat object" and its phase
    // sibling), and they took out every blocking decision, every combat trick
    // and every post-declaration response — the class PRD #3397 most needs
    // rows for. The spec carries the fact now, so the notes are gone rather
    // than relaxed; what remains reported is only what `spec.combat` genuinely
    // cannot express (`reportCombatResidue` below).
    lowerCombat(state, spec, dropped, opts.mySeatId, handles);
    // CR 611.2a / 613 (issue #3488) — the registry entries a RESOLVED spell
    // left behind. Runs after `lowerCombat` for readability only; it reads the
    // registry and the two battlefields, neither of which the combat lowering
    // touches.
    const loweredEffects = lowerContinuousEffects(
        state,
        spec,
        dropped,
        me,
        opp
    );
    lowerCastTimingFlashGrants(state, spec, dropped, me, opp);
    lowerGrantedAbilities(spec, dropped, notCaptured, me, opp);
    lowerPlayerDesignations(state, spec, opts.mySeatId, dropped, notCaptured);
    lowerPlayerRestrictions(state, spec, dropped, me, opp);
    lowerExileHeld(state, spec, opts.mySeatId, dropped, notCaptured);
    lowerTriggerState(state, spec, opts.mySeatId, dropped, notCaptured);
    lowerDamageShields(state, spec, opts.mySeatId, dropped, notCaptured);
    const ruleNames = combatRuleNames(state, opts.mySeatId);
    const refuseGameField = (field: string, why: string) => {
        dropped.push(`${field}: ${why} — not lowered`);
        notCaptured.push({ where: "game state", field });
    };
    lowerGameCombatRules(state, spec, ruleNames, refuseGameField);
    lowerGameTurnStructure(state, spec, ruleNames, refuseGameField);
    lowerManaModifiers(state, spec, ruleNames.seatOf, refuseGameField);
    // After `lowerStack`: a Pass Until Action baseline indexes `spec.stack`.
    lowerClientAutomation(state, spec, opts.mySeatId, dropped, notCaptured);
    lowerCastPermissions(
        state,
        spec,
        opts.mySeatId,
        (id) => lowerZoneObjectRef(state, id, seatName),
        dropped,
        notCaptured
    );
    if (state.pendingCast) {
        dropped.push(
            `pendingCast: a spell payment is mid-flight — not lowered`
        );
    }
    if (state.pendingActivation) {
        dropped.push(
            `pendingActivation: an ability payment is mid-flight — not lowered`
        );
    }
    if (state.pendingCompanionPay) {
        dropped.push(
            `pendingCompanionPay: a companion summon is mid-flight — not lowered`
        );
    }
    lowerTriggerTargetAnnouncement(state, spec, dropped);
    // `pendingChoices` (CR 608.2, issue #5525) is `lowerStack`'s: lowered as
    // the top object's resolution checkpoint, or a `pendingChoices` blocker.
    if (state.pendingTriggerBatch && state.pendingTriggerBatch.length > 0) {
        dropped.push(
            `pendingTriggerBatch: ${state.pendingTriggerBatch.length} unordered trigger(s) — not lowered`
        );
    }
    if (
        state.pendingReflexiveTriggers &&
        state.pendingReflexiveTriggers.length > 0
    ) {
        dropped.push(
            `pendingReflexiveTriggers: ${state.pendingReflexiveTriggers.length} — not lowered`
        );
    }
    if (state.madnessCastWindow) {
        dropped.push(
            `madnessCastWindow: an open Madness cast window — not lowered`
        );
    }
    if (state.reboundCastWindow) {
        dropped.push(
            `reboundCastWindow: an open Rebound cast window — not lowered`
        );
    }
    if (state.gameOver) {
        dropped.push(
            `gameOver — capturing a finished game as a scenario is unusual; the game-over state itself isn't lowered`
        );
    }
    // CR 724.1 — a Turn Control still PENDING (the active one is lowered into
    // `turnControl`). The extra turns and phases and the skips are lowered
    // into `spec.turnStructure` (issue #12484).
    if (state.turnControls?.some((c) => !c.active) ?? false) {
        dropped.push(
            `turn-scheduling state (pending turn control) — not lowered`
        );
    }

    // CR 608.2 (issue #3453) — the per-turn resolution tallies whose SOURCE is
    // in no zone this function lowers (a library card, or an object that has
    // left the game entirely). `lowerCard` carries every tally whose source it
    // can see; these have nowhere to ride, and the allowlist entry for
    // `abilityResolutionCounts` would otherwise swallow them without a word.
    const loweredIds = new Set<string>();
    const pList2 = [me, opp];
    for (let i = 0; i < pList2.length; i++) {
        const p = pList2[i];
        const cardList4 = p.battlefield.concat(p.hand, p.graveyard, p.exile);
        for (let j = 0; j < cardList4.length; j++) {
            const card = cardList4[j];
            loweredIds.add(card.id);
        }
    }
    const orphanedResolutions = Object.entries(
        state.abilityResolutionCounts ?? {}
    ).filter(
        // `count > 0` for the same reason the two functions above use it: a
        // zero entry says "hasn't resolved this turn", which is what an absent
        // key says, so losing one loses nothing.
        ([key, count]) =>
            count > 0 && !loweredIds.has(key.slice(0, key.indexOf(":")))
    );
    if (orphanedResolutions.length > 0) {
        dropped.push(
            `abilityResolutionCounts: ${orphanedResolutions.length} tally(ies) whose trigger source is in no lowered zone — the per-turn resolution count rides on its source card, and this one has none to ride on; not lowered`
        );
    }

    // CR 514.3a (issue #3453) — a capture taken INSIDE the extra cleanup
    // step's priority window is the one position where this marker is
    // load-bearing: it says the turn's once-per-turn cleanup bookkeeping has
    // already run, and the rebuild (which clears it) would run it a second
    // time. Reported rather than lowered because the spec has no field for the
    // marker — NOT because such a position is unreachable: `phase` is a free
    // string the builder assigns straight onto `state.phase`, and this very
    // capture lowers `phase: "CLEANUP"` (`SCENARIO_PHASES` constrains only the
    // admin select and the generator's enum).
    if (
        state.phase === "CLEANUP" &&
        state.cleanupBookkeepingTurn === state.turn
    ) {
        dropped.push(
            `cleanupBookkeepingTurn: captured inside the CR 514.3a extra cleanup step, whose once-per-turn bookkeeping has already run — a rebuild runs it again; not lowered`
        );
        // The one capture its `inert` row excepts: here it changes what
        // the rebuild does, so it refuses like an inexpressible field.
        notCaptured.push({
            where: "game state",
            field: "cleanupBookkeepingTurn",
        });
    }

    // CR 608.2 — the window an open top-N look is about, so the resumed step
    // looks at the same cards; the rest of the library stays out (CR 401.2).
    const window = lowerLookedAtWindow(state, opts.mySeatId, dropped);
    if (window) cards.push(...window.cards);
    if (window?.whole) spec.namedLibrary = { [window.owner]: true };

    const entries2 = [
        ["me", me],
        ["opp", opp],
    ] as const;
    for (let i = 0; i < entries2.length; i++) {
        const [label, p] = entries2[i];
        // CR 106.4 (issue #3460) — the floating pool, LOWERED since this
        // widening rather than reported: it decides what the seat can cast this
        // instant, so a rebuild that emptied it posed a different question than
        // the one judged. Omitted when empty, like `landsPlayed`: the builder
        // clears both pools, so an absence round-trips to the same position.
        const floating = Object.entries(p.manaPool).filter(([, n]) => n > 0);
        if (floating.length > 0) {
            spec.manaPool ??= {};
            spec.manaPool[label] = Object.fromEntries(floating);
        }
        // CR 106.6 — the restricted units. Everything the spec can name is
        // lowered; a unit whose permission is keyed to a card INSTANCE (Ice
        // Cauldron's `castableCardId`) is the one shape it cannot, so it is
        // reported on its own rather than swallowed by the blanket allowlist
        // entry — the `drawnThisTurn` precedent (issue #3240), where the
        // expressible shape is allowlisted and the rest still speaks up.
        const restricted = p.restrictedMana ?? [];
        // `amount > 0` on the type-keyed half only: a zero-amount unit carries
        // no mana, so dropping it loses nothing — but an INSTANCE-keyed unit is
        // reported whatever its amount, because the thing being lost is the
        // PERMISSION, not the mana.
        const typeKeyed = restricted.filter(
            (u) => u.castableCardId === undefined && u.amount > 0
        );
        if (typeKeyed.length > 0) {
            spec.restrictedMana ??= {};
            spec.restrictedMana[label] = typeKeyed.map((u) => {
                const unit: ScenarioRestrictedMana = {
                    color: u.color,
                    amount: u.amount,
                };
                if (u.restriction !== undefined) {
                    unit.restriction = u.restriction;
                }
                if (u.chosenCreatureType !== undefined) {
                    unit.chosenCreatureType = u.chosenCreatureType;
                }
                if (u.cantBeCounteredRider) unit.cantBeCounteredRider = true;
                if (u.hasteRider) unit.hasteRider = true;
                if (u.persistsUntil !== undefined) {
                    unit.persistsUntil = u.persistsUntil;
                }
                return unit;
            });
        }
        const instanceKeyed = restricted.filter(
            (u) => u.castableCardId !== undefined
        ).length;
        if (instanceKeyed > 0) {
            dropped.push(
                `${label}: ${instanceKeyed} restricted mana unit(s) whose spend permission names a card INSTANCE (Ice Cauldron — CR 106.6) — every rebuild reassigns instance ids, so the permission would name an object the rebuilt board doesn't contain; not lowered`
            );
        }
        if (p.library.length > 0) {
            const seen = window?.owner === label ? window.cards.length : 0;
            dropped.push(
                window?.owner === label && window.whole
                    ? `${label}'s library: ${p.library.length} card(s) — the open search looks at all of them, lowered by name; their order is out of scope for a scenario spec`
                    : seen > 0
                      ? `${label}'s library: ${p.library.length} card(s) — the top ${seen}, the open choice's looked-at window, lowered by name; the rest's contents/order are out of scope for a scenario spec`
                      : `${label}'s library: ${p.library.length} card(s) — library contents/order are out of scope for a scenario spec`
            );
        }
        reportPlayerStateResidue(label, p, dropped, notCaptured);
    }

    reportGameStateResidue(state, dropped, notCaptured);
    // CR 613.7 (issue #14687) — last: it ranks what the steps above lowered.
    lowerTimestampOrder(state, spec, [me, opp], entryOf, loweredEffects);

    return { spec, dropped, stackBlockers, notCaptured };
}
