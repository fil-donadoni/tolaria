import type {
    AbilityMode,
    ActivatedAbility,
    CardDefinition,
    CardSupertype,
    CardType,
    Color,
    GraveyardPlayAction,
    GraveyardPlayPermission,
    LiveGraveyardPlayPermission,
    TargetRequirement,
    TargetSelection,
} from "../cards/types";
import { withPermissionCosts } from "./graveyardPermissionCost";
import type {
    CardInstanceState,
    GameState,
    PendingTarget,
    PlayerState,
    StackItem,
} from "./state";
import type { CardAction } from "./types";
import { findTriggeredAbility } from "./copy";
import { computeExpectedInput } from "./expectedInput";
import { isSorceryTimingFor } from "./phases";
import {
    DAMAGEABLE_PERMANENT_TYPES,
    LAND_DROPS_PER_TURN,
    MANA_COLORS,
    PLACEHOLDER_CARD_ID,
    declaresAsEntersMode,
    getManaTapOptionsDetailed,
    hasInstantSpeed,
    isTapLockedBySummoningSickness,
    manaGateBattlefields,
    manaValue,
    stackManaValue,
    normalizedHybridPips,
    pendingSourceIsSpell,
    pendingTargetSelfStackItemId,
    restrictedXCostKey,
    restrictedXPipCount,
    takeGenericPoints,
    resolvePendingTargetKind,
    liveStaticDefinition,
    primaryManaTapOptions,
    isAppendedSacrificeManaTapOption,
    ADDITIONAL_LAND_DROP_ABILITY,
    GRAVEYARD_LAND_PLAY_ABILITY,
} from "./constants";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { STATIC_EFFECT_CTX, getEffectivePower } from "./layers";
import { eventObjectId, manaValueBelowEventObject } from "./eventObject";
import {
    canPayKickerLegs,
    castAnnouncedTargetGroups,
    firstUnfillableCastGroup,
    modeDerivedManaCost,
    owesChosenModeCost,
    withModeDerivedPayments,
} from "./kicker";
import { advancePendingTargetGroup } from "./targetGroupWalk";
import {
    isProtectedFrom,
    playerHasProtectionFromEverything,
    protectionSourceCharacteristics,
    type ProtectionSourceView,
} from "./protection";
import {
    isGuardedAgainst,
    playerHasShroud,
    playerKeywordBarsTargeting,
    type GuardActionSource,
} from "./permanentGuard";
import {
    castProhibitionReason,
    isCastTimingSorcerySpeedLocked,
    hasCastTimingFlashGrant,
    hasCardSelfFlashPermission,
} from "../cards/castRestrictions";
// Issue #2420 — the ONE model of a `tapOtherFilter` mana ability (Urza, Lord
// High Artificer), shared with the payment planner (`planManaPayment`,
// moves.ts) so this affordance census and the concrete tap plan can never
// disagree about which boards such an ability makes payable. See that
// module's header for why "the mana belongs to the permanent that gets
// tapped" is the exact model rather than "the converter is a mana source".
import { manaConverterColors } from "./manaConverters";
import {
    boardManaUnits,
    costedManaUpgradeCandidates,
    costedManaUpgradeSets,
    producesUncostedMana,
    type CostedManaUpgrades,
} from "./manaAvailability";
import type { ManaReplacementView, ManaTapOption } from "./constants";
import { foldHybridGenericLegs, hybridGenericPipCount } from "./hybridGeneric";
import {
    PHYREXIAN_LIFE_PER_PIP,
    foldPhyrexianManaAdditions,
    phyrexianPipCount,
} from "./phyrexian";
import { copyExceptName } from "../cards/cardNames";
import { matchesSpellFilter } from "../cards/filters";
import { canAffordSacrifice } from "./sacrificeChoice";
import { getEffectiveColors } from "../cards/effectiveColors";
import { getInstanceManaCost, tryGetDefinition } from "../cards";
import { declaresGraveyardCastGrant } from "../cards/registry";
import { extraLandDropsOf } from "../cards/abilities/classLevels";
import { isExileCostEligible } from "../cards/exileCostEligibility";
import type { CastFromZone } from "./castCost";
import { findOutsideGamePlayable, outsideGamePool } from "./outsideGame";
import {
    exileCastRoutes,
    exileRoutePrice,
    type ExileCastRoutePrice,
    exileCastOnlyUnderPlotPermission,
    exileGrantPermitted,
    modalBackCastLicensed,
    intrinsicGraveyardCastScope,
    ownScopedGraveyardCastId,
    requiredGraveyardAlternativeCostId,
    graveyardPermissionCastChoice,
    stateWithGraveyardPermissionCast,
} from "./castCost";
import { linkedExilePlayGrant } from "./linkedExilePlay";
import {
    castOptionAlternativeCosts,
    castPermissionAltCosts,
    castPermissionRequired,
    hasCastPermissionFlash,
} from "./castPermissions";
import {
    castSubjectDefinition,
    castSubjectView,
    independentCastOptionsFor,
    castOptionIds,
    ridesManaCostReplacement,
} from "./castMode";
import { landPlayFaces } from "./modalLandPlay";
import { modalBackCastOptionsFor } from "./modalBackCast";
import { offersPrintedCast, splitCastOptionsFor } from "./splitCast";
import { adventureCastOptionFor } from "./adventure";
import { morphCastAlternativeCost } from "./morph";
import { canPayAnyAdditionalCost, withForageCost } from "./additionalCost";
import {
    getFlashbackCost,
    getFlashbackAdditionalCost,
    flashbackPermanentRequirements,
    hasFlashback,
    type FlashbackAdditionalCost,
} from "./flashback";
import { getMadnessCost, isMadnessCastable } from "./madness";
import { isReboundRecast } from "./rebound";
import { getForetellCost } from "./foretell";
import {
    countDistinctCardTypes,
    getEscapeExileSpec,
    getEscapeManaCost,
    hasEscape,
} from "./escape";
import { canPayRetraceDiscard, hasRetrace } from "./retrace";
import { liveMayhem, mayhemLandPlayPermitted } from "./mayhem";
import { canPayJumpStartDiscard, hasJumpStart } from "./jumpStart";
import {
    getHarmonizeCost,
    hasHarmonize,
    largestHarmonizeReduction,
} from "./harmonize";
import { substituteColorFilter } from "./textChanges";
import type { TextChangeCarrier } from "./textChanges";
import {
    isEmergeAlternativeCost,
    largestEmergeReduction,
    reduceGenericCost,
} from "./emerge";
import {
    convokeEligibleCreatures,
    coverColoredAndHybridPips,
    consumeColoredAndHybridPips,
    greedyDistinctColorMatch,
    creatureConvokeColors,
    additionalFuelCards,
    genericFuelOf,
    spellHasConvoke,
} from "./payWith";
import { spellHasAssist } from "./assist";
import {
    announceableModeCombinations,
    announcedModeFields,
    choosableModeLists,
    modeInstanceTargetGroups,
    modeSelectionBounds,
    stampAnnouncedModes,
    writeFinalModeSpans,
} from "./modeSelection";
import { announcementModeFacts, modeHasLegalTargets } from "./modeAnnouncement";
import type { CombatRole, ManaCost } from "../cards/types";
import type { RestrictedXSplitChoice } from "./state/declarations";
import {
    applyCostModifiers,
    getCostModifiers,
    getManaSubstitutions,
    landPlayLockActive,
    normalizeManaCost,
    resolveTargetRequirementCount,
    evaluateAnnouncedQuantity,
    restrictedUnitAllowsSpell,
    spellRestrictionSubject,
    emitBecameTargetEvents,
    getPlayer,
    type TargetCountAnnouncement,
} from "./state";
import {
    matchesBattlefieldController,
    checkPermanentTargetFilters,
    lowerPermanentFilters,
    checkSpellTargetFilters,
    lowerSpellFilters,
    checkPlayerTargetFilters,
    lowerPlayerFilters,
    checkCardTargetFilters,
    lowerCardFilters,
    bindControlledCountBounds,
    bindLifeGainedBounds,
    bindSourceCounterBounds,
    siblingControllerIdFor,
    pickedControllerIdsFor,
    targetsAnnounceableTogether,
    isAlreadySelectedTarget,
    requirementAdmitsSpellTarget,
    shorthandArray,
    type TargetFilterCtx,
    type PermanentFilterValues,
} from "./targetFilters";

export {
    getProtectedColors,
    getProtectionQualities,
    isProtectedFrom,
    isProtectedFromSource,
    isProtectionAbility,
    parseProtectionFromColor,
    parseProtectionQuality,
    playerHasProtectionFromEverything,
    protectionSourceCharacteristics,
    protectionSourceView,
    type ProtectionSourceView,
} from "./protection";

// ADR 0068 (PRD #1407, issues #1408 / #1409 / #1410) — the low-level color/
// mv/controller/spell predicates the target-filter registry checks depend on
// now live in `targetFilters.ts` (no dependency on this module, keeping the
// import graph acyclic). Re-exported here so existing callers (`game.ts`,
// `combatRegistry.ts`, tests) keep importing them from `./rules` unchanged.
export {
    hasColor,
    matchesMvFilter,
    resolveMvFilter,
    matchesBattlefieldController,
    checkPermanentTargetFilters,
    checkSpellTargetFilters,
    checkPlayerTargetFilters,
    checkCardTargetFilters,
    pickCardFilterValues,
    spellMatchesExcludeTypeFilter,
    spellMatchesCreaturePtFilter,
    spellWouldDestroyLandControlledBy,
    siblingControllerIdFor,
    pickedControllerIdsFor,
    targetsAnnounceableTogether,
    isAlreadySelectedTarget,
    type TargetFilterCtx,
    type PermanentFilterValues,
    type SpellFilterValues,
    type PlayerFilterValues,
    type CardFilterValues,
} from "./targetFilters";

/** Reads the extra land drops `player` has this turn (CR 305.2): the
 *  continuous ones granted by permanents on their battlefield (Fastbond,
 *  Exploration — `extraLandDrops` on the definition or, from its level, on a
 *  Class section: `extraLandDropsOf`) plus the turn-scoped
 *  ones a resolved effect granted (Explore — `state.extraLandDropsThisTurn`,
 *  the `grantExtraLandDrops` Op). */
export function getExtraLandDrops(
    state: Pick<GameState, "extraLandDropsThisTurn">,
    player: PlayerState
): number {
    let extra = 0;
    const grantList = state.extraLandDropsThisTurn ?? [];
    for (let i = 0; i < grantList.length; i++) {
        const grant = grantList[i];
        if (grant.playerId === player.id) extra += grant.count;
    }
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const def = liveStaticDefinition(card);
        if (def) extra += extraLandDropsOf(def, card);
        // CR 113.1 + CR 611.2a — an additional land a resolving effect
        // GRANTED to this permanent: one drop per occurrence in its live
        // (layer-6) ability multiset.
        extra += countAbility(
            card.staticAbilities,
            ADDITIONAL_LAND_DROP_ABILITY
        );
    }
    return extra;
}

function countAbility(
    abilities: readonly string[] | undefined,
    ability: string
): number {
    let count = 0;
    const list = abilities ?? [];
    for (let i = 0; i < list.length; i++) if (list[i] === ability) count++;
    return count;
}

/** CR 305.2 — the number of lands `player` can play this turn: one, raised
 *  by every continuous effect that grants more ({@link getExtraLandDrops}).
 *  CR 305.2a compares it with the lands already played this turn. */
export function getLandDropLimit(
    state: Pick<GameState, "extraLandDropsThisTurn">,
    player: PlayerState
): number {
    return LAND_DROPS_PER_TURN + getExtraLandDrops(state, player);
}

/** ADR 0093 (issue #2244) — THE resolver: every graveyard play permission
 *  `player` can use right now, each tagged with the `sourceId` that granted
 *  it. The union of the CONTINUOUS form (every permanent on `player`'s
 *  battlefield declaring `CardDefinition.graveyardPlayPermission`, read live
 *  so it ends the instant the source leaves play) and the TURN-SCOPED form
 *  (`state.graveyardPlayPermissionThisTurn`, the `grantGraveyardPlay` Op).
 *
 *  Every gate a record carries is applied HERE and nowhere else: a
 *  `yourTurnOnly` permission is absent off `player`'s turn (CR 601.3 — the
 *  permission is what lets the spell begin to be cast at all, so an absent
 *  one leaves only the card's normal zone rules, under which a graveyard card
 *  is not castable), and a `oncePerTurn` permission whose source has already
 *  spent its use this turn is absent. A call site that reaches a permission
 *  at all has therefore passed its gates — the fail-open split ADR 0093
 *  retired was three readers, each re-implementing a different subset. The
 *  card-shaped axes (`cardTypes`, `maxManaValue`) depend on the card and are
 *  applied by {@link graveyardPlayPermissionCovers}. */
export function getGraveyardPlayPermissions(
    state: GameState,
    player: PlayerState
): LiveGraveyardPlayPermission[] {
    const live: LiveGraveyardPlayPermission[] = [];
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        // CR 305.1 + CR 611.2a — "You may play lands from your graveyard"
        // GRANTED to this permanent by a resolving effect: read off its live
        // (layer-6) ability multiset, so it ends with the permanent or its
        // abilities (CR 613.1f).
        if (card.staticAbilities?.includes(GRAVEYARD_LAND_PLAY_ABILITY))
            live.push({ actions: ["play-land"], sourceId: card.id });
        // Registry precheck (issue #10755): a permanent whose definition
        // declares no graveyard-cast grant is passed over without a
        // definition lookup.
        const cardId = (card.card as { id?: string } | undefined)?.id;
        if (!cardId || !declaresGraveyardCastGrant(cardId)) continue;
        // CR 613.1f — a source that lost its abilities permits nothing.
        const permission = liveStaticDefinition(card)?.graveyardPlayPermission;
        if (!permission) continue;
        // Issue #1239 — the "if you do, it gains '…'" rider,
        // resolved here against the source's definition so a commit site
        // carries the grant itself, never a pointer back to a permission
        // that ends when its source leaves.
        live.push({
            ...permission,
            sourceId: card.id,
            ...(permission.grantsOnUse !== undefined
                ? {
                      rider: {
                          sourceCardId: (card.card as { id: string }).id,
                          abilityId: permission.grantsOnUse,
                      },
                  }
                : {}),
        });
    }
    const grantList = state.graveyardPlayPermissionThisTurn ?? [];
    for (let i = 0; i < grantList.length; i++) {
        const grant = grantList[i];
        if (grant.playerId !== player.id) continue;
        live.push({
            actions: grant.actions,
            sourceId: grant.sourceId,
            ...(grant.cardTypes !== undefined
                ? { cardTypes: grant.cardTypes }
                : {}),
            ...(grant.maxManaValue !== undefined
                ? { maxManaValue: grant.maxManaValue }
                : {}),
            ...(grant.oncePerTurn ? { oncePerTurn: true } : {}),
            ...(grant.yourTurnOnly ? { yourTurnOnly: true } : {}),
            ...(grant.additionalCost
                ? { additionalCost: grant.additionalCost }
                : {}),
            ...(grant.entersWithCounter
                ? { entersWithCounter: grant.entersWithCounter }
                : {}),
        });
    }
    return live.filter(
        (permission) =>
            (!permission.yourTurnOnly || state.activePlayerId === player.id) &&
            !(
                permission.oncePerTurn &&
                isGraveyardPlayPermissionSpent(
                    state,
                    player.id,
                    permission.sourceId
                )
            )
    );
}

/** Whether `sourceId`'s once-per-turn graveyard play permission has already
 *  been spent by `playerId` this turn (ADR 0093 — uses keyed by SOURCE). */
function isGraveyardPlayPermissionSpent(
    state: GameState,
    playerId: string,
    sourceId: string
): boolean {
    return (
        state.graveyardPlayPermissionUsesThisTurn?.some(
            (use) => use.playerId === playerId && use.sourceId === sourceId
        ) ?? false
    );
}

/** How a cast is announced, as far as a permission asks: the option that says
 *  which spell the card is cast as (absent id = the printed cast). */
export interface CastAnnouncement {
    alternativeCostId?: string | undefined;
}

/** Whether `permission` licenses `action` for `card` (ADR 0093). The
 *  card-shaped axes narrow the CAST action only: `cardTypes` is a plain type
 *  LIST (absent = any castable type), never the fail-open card filter, and
 *  `maxManaValue` caps the mana value (absent = uncapped). A land is played,
 *  never cast (CR 305.9), and carries neither restriction.
 *
 *  CR 601.3e — both axes are asked of the SPELL `announced` names, not of the
 *  card in the graveyard. Without `announced` the question is whether any way
 *  of casting the card is covered. */
export function graveyardPlayPermissionCovers(
    permission: GraveyardPlayPermission,
    action: GraveyardPlayAction,
    card: CardInstanceState,
    announced?: CastAnnouncement
): boolean {
    if (!permission.actions.includes(action)) return false;
    if (action === "play-land") return true;
    if (
        chargesPermissionCost(permission) &&
        !composesWithPermissionCost(permission, card)
    ) {
        return false;
    }
    const { cardTypes, maxManaValue } = permission;
    if (cardTypes === undefined && maxManaValue === undefined) return true;
    const ids = announced
        ? [announced.alternativeCostId]
        : anyFaceCastAnnouncements(card);
    return ids.some((alternativeCostId) => {
        const spell = announcedSpellView(card, alternativeCostId);
        return (
            (cardTypes === undefined ||
                cardTypes.some((t) => spell.types.includes(t))) &&
            (maxManaValue === undefined ||
                manaValue(getInstanceManaCost(spell)) <= maxManaValue)
        );
    });
}

/** `card` as the spell the announcement makes it: `castSubjectView`, plus the
 *  one mode that keeps the printed subject there but changes what a permission
 *  reads. CR 702.103d — "only its characteristics as modified by the bestow
 *  ability are evaluated": an Aura enchantment, no creature. */
function announcedSpellView(
    card: CardInstanceState,
    alternativeCostId: string | undefined
): CardInstanceState {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (
        alternativeCostId !== undefined &&
        def?.bestow?.id === alternativeCostId
    )
        return { ...card, types: ["Enchantment"], subtypes: ["Aura"] };
    return castSubjectView(card, alternativeCostId);
}

/** Whether casting under `permission` costs more than the card itself does. */
export function chargesPermissionCost(
    permission: GraveyardPlayPermission
): boolean {
    return (
        permission.additionalCost !== undefined ||
        permission.additionalLife !== undefined
    );
}

/** Whether a permission that charges a cost of its own can take `card`: its
 *  cost is laid over the definition, a forage beside the card's own
 *  additional cost when the two compose (`withForageCost`), life beside any.
 *  Beside the card's own unscoped graveyard permission it applies only when
 *  the caster announced it (CR 601.2b, `castUnderGraveyardPermission`): the
 *  card's own costs it nothing more. A permission scoped to one cast
 *  (CR 118.9b) leaves the others to this one. */
function composesWithPermissionCost(
    permission: GraveyardPlayPermission,
    card: CardInstanceState
): boolean {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (!def) return true;
    if (
        permission.additionalCost === "forage" &&
        withForageCost(def.additionalCosts) === undefined
    ) {
        return false;
    }
    return (
        def.castableFromOwnGraveyard !== true ||
        card.castUnderGraveyardPermission === true
    );
}

/** The live permission `player` spends to take `action` with `card`, or
 *  `undefined` when none covers it (ADR 0093). When several cover the same
 *  play or cast the selection is deterministic, never a prompt (maintainer
 *  decision on issue #2244): a permission that is NOT once-per-turn first —
 *  spending it costs nothing, so it dominates — else the first once-per-turn
 *  permission scanned (battlefield order, then turn-scoped grants).
 *
 *  CR 601.3e — two faces of one card may ride two permissions, so a caller
 *  that knows the announcement passes it. Without it the printed cast is
 *  preferred, then any other covered way of casting the card. */
export function selectGraveyardPlayPermission(
    state: GameState,
    player: PlayerState,
    action: GraveyardPlayAction,
    card: CardInstanceState,
    announced?: CastAnnouncement
): LiveGraveyardPlayPermission | undefined {
    const live = getGraveyardPlayPermissions(state, player);
    if (live.length === 0) return undefined;
    const coveringAs = (as: CastAnnouncement | undefined) =>
        live.filter(
            (permission) =>
                graveyardPlayPermissionCovers(permission, action, card, as) &&
                // CR 702.81a — a retrace card keeps its own cast unless the
                // caster announced the permission's (CR 601.2b, as above).
                (!chargesPermissionCost(permission) ||
                    !hasRetrace(state, card) ||
                    card.castUnderGraveyardPermission === true)
        );
    let covering = coveringAs(announced ?? {});
    if (covering.length === 0 && announced === undefined)
        covering = coveringAs(undefined);
    // A permission that charges nothing extra dominates one that does.
    const free = covering.filter(
        (permission) => !chargesPermissionCost(permission)
    );
    const pool = free.length > 0 ? free : covering;
    return pool.find((permission) => !permission.oncePerTurn) ?? pool[0];
}

/** Whether `player` may play lands from their own graveyard right now (CR
 *  305.1-analog — the land-play special action with 305.1's "from their hand"
 *  zone lifted; a land is played, never cast, CR 305.9). A query over the
 *  resolver: any live permission licensing `"play-land"` — Crucible of
 *  Worlds, Icetill Explorer, Ramunap Excavator (continuous) or Yawgmoth's Will
 *  (turn-scoped). */
export function canPlayLandsFromGraveyard(
    state: GameState,
    player: PlayerState
): boolean {
    return getGraveyardPlayPermissions(state, player).some((permission) =>
        permission.actions.includes("play-land")
    );
}

/** Whether `card` carries a PER-CARD graveyard play grant licensing
 *  `playerId` to PLAY it as a land (CR 305.1 / 116.2a — the special action
 *  taken from the zone the land is in): "Mill a card. You may play that card
 *  this turn." (Tablet of Discovery). The grant is the cast grant
 *  `castableFromGraveyardBy` with its land-inclusive marker
 *  `castableFromGraveyardIncludesLand`, stamped only by a grant whose Oracle
 *  text says "play" (`SpellContext.grantCastFromGraveyard`'s
 *  `includesLand`). It names THAT card, never every graveyard land — the
 *  player-wide form is {@link canPlayLandsFromGraveyard}. Card-scoped only:
 *  the caller establishes that the card is in `playerId`'s graveyard. */
export function hasGraveyardLandPlayGrant(
    card: CardInstanceState,
    playerId: string
): boolean {
    return (
        card.castableFromGraveyardBy === playerId &&
        card.castableFromGraveyardIncludesLand === true
    );
}

/** Whether `player` may play `card`, a land in their own graveyard, as a
 *  land right now as far as the ZONE permission goes (CR 305.1): a per-card
 *  play grant on it ({@link hasGraveyardLandPlayGrant}), its own costless
 *  mayhem (CR 702.187c) or a player-wide graveyard play permission
 *  ({@link canPlayLandsFromGraveyard}). The land
 *  drop and the sorcery window are the caller's (`getLegalActions`). */
export function graveyardLandPlayPermitted(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    return (
        hasGraveyardLandPlayGrant(card, player.id) ||
        // CR 702.187c — costless mayhem: "play this card from your graveyard
        // if you discarded it this turn".
        mayhemLandPlayPermitted(state, player, card) ||
        canPlayLandsFromGraveyard(state, player)
    );
}

/** Whether `player` currently holds an unconditional, player-wide permission
 *  to play lands from the TOP of their own library (CR 305.1-analog — the
 *  land-play special action with 305.1's "from their hand" zone lifted;
 *  a land is played, never cast, CR 305.9), granted by ANY permanent declaring
 *  `playsLandsFromTopOfLibrary` on their battlefield (Courser of Kruphix).
 *  Read live from the battlefield (mirrors `canPlayLandsFromGraveyard`), so
 *  the permission ends the instant the granting source leaves play — no stale
 *  flag.
 *
 *  Independent of the CR 401.5 top-card REVEAL (`revealsLibraryTop`): the
 *  permission is about legality, the reveal about information. See
 *  `CardDefinition.playsLandsFromTopOfLibrary`. */
export function canPlayLandsFromTopOfLibrary(
    _state: GameState,
    player: PlayerState
): boolean {
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        // CR 613.1f — a source that lost its abilities permits nothing.
        if (liveStaticDefinition(card)?.playsLandsFromTopOfLibrary) return true;
    }
    return false;
}

/** Whether `cardInstanceId` is the LAND on top of `player`'s own library while
 *  `player` holds the play-from-top permission (CR 305.1-analog). The position
 *  check is strict — index 0 only — because the permission names the TOP card,
 *  and the library is otherwise a hidden zone (CR 400.2): a land two deep is
 *  never a legal play source, even under the permission. Recomputed from the
 *  live library on every call, so a draw / shuffle / mill / put-on-top moves
 *  the affordance with the position and never leaves it pointing at a card
 *  that is no longer on top. */
export function isPlayableLibraryTopLand(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string
): boolean {
    if (!canPlayLandsFromTopOfLibrary(state, player)) return false;
    const top = player.library[0];
    // CR 712.9 — a FACE test, not a card test, for the same reason the
    // graveyard permission and `getLegalActions`' own land branch use it: a
    // modal double-faced card on top of the library is its front face
    // (CR 712.6a) and may still be played as its land face.
    return (
        top !== undefined &&
        top.id === cardInstanceId &&
        landPlayFaces(top).length > 0
    );
}

/** CR 601.3 — the SPELL twin of {@link canPlayLandsFromTopOfLibrary}:
 *  the unconditional, player-wide permission to CAST nonland spells from the
 *  top of `player`'s own library, granted by ANY permanent declaring
 *  `castsSpellsFromTopOfLibrary` on their battlefield (Bolas's Citadel,
 *  Mystic Forge). Returns the FIRST grant scanned, or `undefined` when no
 *  source grants one — "does this player hold the permission at all".
 *
 *  A grant may cover only SOME spells (`spellFilter`, issue #7205), so no
 *  site that casts a particular card may read its cost replacement here:
 *  {@link libraryTopCastGrant} picks the grant covering THAT cast. No engine
 *  site reads this any more; it stays as the presence check tests use.
 *
 *  Read live from the battlefield every call, so the permission ends the
 *  instant the granting source leaves play — no stale flag. */
export function canCastSpellsFromTopOfLibrary(
    _state: GameState,
    player: PlayerState
): LibraryTopCastGrant | undefined {
    return libraryTopCastGrants(player)[0];
}

type LibraryTopCastGrant = NonNullable<
    CardDefinition["castsSpellsFromTopOfLibrary"]
>;

/** Every `castsSpellsFromTopOfLibrary` grant on `player`'s battlefield, in
 *  battlefield order. */
function libraryTopCastGrants(player: PlayerState): LibraryTopCastGrant[] {
    const grants: LibraryTopCastGrant[] = [];
    const cardList = player.battlefield;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const grant = liveStaticDefinition(card)?.castsSpellsFromTopOfLibrary;
        if (grant) grants.push(grant);
    }
    return grants;
}

/** CR 601.3 / 601.3e — the grant that licenses casting `card`
 *  off the top of `player`'s library as the announcement `alternativeCostId`
 *  names (a split half, CR 709.3a), or `undefined` when no grant covers it.
 *
 *  A grant's `spellFilter` is asked of the cast SUBJECT (`castSubjectView`),
 *  not of the card in its zone: CR 601.3e — the characteristics the spell
 *  would have "replace the object's characteristics for this determination"
 *  (Melek's example: an instant-and-sorcery permission casts an adventurer's
 *  instant half but not the creature). Colours are the subject's own
 *  (`getEffectiveColors` over its cost, CR 202.2), so a colourless split half
 *  of a coloured card is a colourless spell. The library-top announcements
 *  asked of it are {@link anyFaceCastAnnouncements}: the printed cast or a
 *  split half, the Adventure and the face-down morph cast.
 *
 *  The single authority every cost site reads the replacement through
 *  ({@link libraryTopCastLifeCost}, `lifeForManaCostPayment`, the legality
 *  gate, the wire flag, the Bot), so a permission covering only artifacts can
 *  never lend its sibling's life payment to a creature, nor the reverse.
 *
 *  CR 601.3 / 118.9 / 601.2b (issue #7525) — when two grants cover the same
 *  cast, the CASTER picks which permission they cast under: any one effect
 *  that allows the cast suffices (CR 601.3), and a grant's life payment "rather
 *  than pay its mana cost" is an alternative cost "applied to it from another
 *  effect" (CR 118.9) whose use the caster announces (CR 601.2b). Bolas's
 *  Citadel beside Mystic Forge, an artifact on top: pay life, or pay mana.
 *  The announcement is `declineManaCostReplacement`: absent picks a covering
 *  grant that replaces the mana cost when one exists and could license the
 *  announcement (else any covering grant), `true` picks one that keeps it —
 *  or `undefined` when none does.
 *  Grants of the same shape are interchangeable, so the choice is binary and
 *  never depends on battlefield order. */
export function libraryTopCastGrant(
    _state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    alternativeCostId?: string,
    declineManaCostReplacement?: boolean,
    /** CR 202.3e — the announced X. Absent = not announced yet: a choice of X
     *  that would qualify the spell is enough to begin casting it. */
    chosenX?: number
): LibraryTopCastGrant | undefined {
    const subject = castSubjectView(card, alternativeCostId);
    const cost = getInstanceManaCost(subject);
    const covering = libraryTopCastGrants(player).filter(
        ({ spellFilter, manaCostReplacement }) => {
            if (spellFilter === undefined) return true;
            const coveredAtX = (x: number) =>
                matchesSpellFilter(
                    {
                        types: subject.types,
                        subtypes: subject.subtypes,
                        colors: getEffectiveColors(subject),
                        manaValue: stackManaValue(cost, x),
                    },
                    spellFilter
                );
            // CR 107.3b — a replaced mana cost leaves X no value but 0.
            if (manaCostReplacement !== undefined) return coveredAtX(0);
            if (chosenX !== undefined) return coveredAtX(chosenX);
            return (
                coveredAtX(0) ||
                (typeof cost?.X === "string" &&
                    coveredAtX(Number.POSITIVE_INFINITY))
            );
        }
    );
    const keeps = covering.find((g) => g.manaCostReplacement === undefined);
    if (declineManaCostReplacement === true) return keeps;
    // CR 601.2b — a morph announcement can never ride a grant that replaces
    // the mana cost ({@link libraryTopAnnouncementLicensed}), so where a keeping
    // grant also covers it the choice is forced: absent picks the grant that
    // can license it. The printed cast, a face choice (CR 709.3 / 712.8b —
    // naming the half or the face is no second method) and the Adventure
    // (`ridesManaCostReplacement`, issue #7570) default to the life.
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const replacementLicensable =
        alternativeCostId === undefined ||
        ridesManaCostReplacement(def ?? undefined, alternativeCostId);
    if (!replacementLicensable && keeps) return keeps;
    return (
        covering.find((g) => g.manaCostReplacement !== undefined) ?? covering[0]
    );
}

/** CR 601.2b / 118.9 (issue #7525) — every `declineManaCostReplacement` value
 *  the caster may announce for the announcement `alternativeCostId` of `card`
 *  off the top of `player`'s library: `[undefined]` alone, unless a covering
 *  grant replaces the mana cost AND another covering grant keeps it — then
 *  `true` too, the cast that pays mana instead of life. The one list the
 *  legality gate, the Bot's enumerator and the wire projection walk. */
export function libraryTopReplacementChoices(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    alternativeCostId: string | undefined
): (true | undefined)[] {
    const byDefault = libraryTopCastGrant(
        state,
        player,
        card,
        alternativeCostId
    );
    const declined = libraryTopCastGrant(
        state,
        player,
        card,
        alternativeCostId,
        true
    );
    return byDefault?.manaCostReplacement !== undefined && declined
        ? [undefined, true]
        : [undefined];
}

/** CR 601.2b / 118.9 (issue #7525) — whether ANY announcement of `card` off
 *  the top of `player`'s library may be cast either way: under a covering
 *  grant that replaces the mana cost, or under another that keeps it. The
 *  card-level question the Bot's enumerator (one extra "pay mana" pass) and
 *  the wire projection (`castManaCostReplacementDeclinable`) ask. */
export function libraryTopReplacementDeclinable(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    return anyFaceCastAnnouncements(card).some((altCostId) =>
        libraryTopReplacementChoices(state, player, card, altCostId).includes(
            true
        )
    );
}

/** CR 601.3e (issue #7526) — every announcement a cast off the top of the
 *  library or under a graveyard play permission could make, as the `alternativeCostId` that says which: the
 *  non-hand set ({@link nonHandCastAnnouncements} — the printed cast and a
 *  modal card's back face, or a split card's two halves) plus the two casts whose SUBJECT differs from the
 *  card in its zone, and so may be covered by a filtered permission the
 *  printed card is not: the Adventure (CR 716.3a — "only the alternative
 *  characteristics are evaluated") and the face-down morph cast (CR 702.37c —
 *  "you can use a morph ability to cast a card from any zone from which you
 *  could normally cast it"). CR 601.3e's own two examples: Melek casts Chop
 *  Down and not Giant Killer, Garruk's Horde casts a noncreature morph card
 *  face down.
 *
 *  Also the set a graveyard play permission is asked over
 *  ({@link graveyardPlayPermissionCovers}). The other non-hand zones do not
 *  read it: widening the Adventure there is CR 716.3's question for each of
 *  their permissions. */
function anyFaceCastAnnouncements(
    card: CardInstanceState
): (string | undefined)[] {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const adventure = adventureCastOptionFor(card);
    const morph = morphCastAlternativeCost(def ?? undefined);
    return [
        // CR 712.8c — a player-wide permission names the card, not a face.
        ...nonHandCastAnnouncements(card, true),
        ...(adventure ? [adventure.id] : []),
        ...(morph ? [morph.id] : []),
    ];
}

/** CR 716.3a / 702.37c (issue #7526) — the mana an Adventure or face-down
 *  morph announcement pays under a permission that keeps the mana cost: the option's own cost (the inset spell's printed cost,
 *  the rule's {3}). `undefined` for the printed cast and a split half, which
 *  pay the subject's printed cost. */
function faceOptionManaCost(
    card: CardInstanceState,
    alternativeCostId: string | undefined
): ManaCost | undefined {
    if (alternativeCostId === undefined) return undefined;
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const option = [
        adventureCastOptionFor(card),
        morphCastAlternativeCost(def ?? undefined),
    ].find((alt) => alt?.id === alternativeCostId);
    return option ? (option.mana ?? {}) : undefined;
}

/** CR 601.3e / 601.2b (issue #7526) — whether the announcement
 *  `alternativeCostId` of `card` may be cast off the top of `player`'s
 *  library: a live grant covers its SUBJECT ({@link libraryTopCastGrant}),
 *  and that grant does not itself replace the mana cost while the announcement
 *  is a second alternative method of casting. CR 601.2b — "a player can't
 *  apply two alternative methods of casting or two alternative costs to a
 *  single spell": a morph cast "follows the rules for paying alternative
 *  costs" (CR 702.37c) and never rides on Bolas's Citadel's life payment. A
 *  face choice is exempt — a split half (CR 709.3) or a modal card's back face
 *  (CR 712.8b): choosing it is how the spell is named at all, not a price. So
 *  is the Adventure, whose ruling says it is no alternative cost
 *  ({@link ridesManaCostReplacement}, issue #7570).
 *
 *  The one predicate the legality gate, the Bot's library-top enumeration and
 *  the client picker ask per announcement, so none of them offers a cast the
 *  mutation refuses. */
export function libraryTopAnnouncementLicensed(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    alternativeCostId: string | undefined,
    /** CR 601.2b (issue #7525) — the announced permission choice. */
    declineManaCostReplacement?: boolean,
    /** CR 202.3e — the announced X, once there is one. */
    chosenX?: number
): boolean {
    const grant = libraryTopCastGrant(
        state,
        player,
        card,
        alternativeCostId,
        declineManaCostReplacement,
        chosenX
    );
    if (grant === undefined) return false;
    if (
        grant.manaCostReplacement === undefined ||
        alternativeCostId === undefined
    ) {
        return true;
    }
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    return ridesManaCostReplacement(def ?? undefined, alternativeCostId);
}

/** CR 601.2b / 119.4 (issue #7570) — the `declineManaCostReplacement` values
 *  under which the announcement `alternativeCostId` of `card` is a legal cast
 *  off the top of `player`'s library: {@link libraryTopReplacementChoices},
 *  minus a choice no grant licenses or whose life `player` cannot pay. Empty =
 *  no such cast. What the wire and the client picker offer row by row, so no
 *  row is a click `announceCast` refuses (mana is judged at payment). */
export function libraryTopAnnouncementChoices(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    alternativeCostId: string | undefined
): (true | undefined)[] {
    return libraryTopReplacementChoices(
        state,
        player,
        card,
        alternativeCostId
    ).filter(
        (decline) =>
            libraryTopAnnouncementLicensed(
                state,
                player,
                card,
                alternativeCostId,
                decline
            ) &&
            player.life >=
                libraryTopCastLifeCost(
                    state,
                    player,
                    card,
                    alternativeCostId,
                    decline
                )
    );
}

/** Whether `cardInstanceId` is the NONLAND card on top of `player`'s own
 *  library while `player` holds a cast-from-top permission covering it (CR
 *  601.3 — Bolas's Citadel, Mystic Forge). The mirror of
 *  {@link isPlayableLibraryTopLand} for the cast half, and position-strict
 *  for the same reason: the permission names the TOP card, and the library is
 *  otherwise a hidden zone (CR 400.2), so a card two deep is never a legal
 *  cast source. Lands are excluded — a land is PLAYED, never cast (CR 305.9),
 *  and the land half of the same Oracle sentence rides
 *  `playsLandsFromTopOfLibrary` instead. "Covering" is per announcement (CR
 *  601.3e, issue #7205): a card is castable when ANY announcement is licensed
 *  ({@link libraryTopAnnouncementLicensed} — a split half, the Adventure, the
 *  face-down morph cast, issue #7526), and the gate in `getLegalActions` /
 *  `announceCast` then admits only the licensed ones. Recomputed from the live library on every call, so a
 *  draw / shuffle / mill / put-on-top moves the affordance with the position. */
export function isCastableLibraryTopSpell(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string
): boolean {
    const top = player.library[0];
    return (
        top !== undefined &&
        top.id === cardInstanceId &&
        !top.types.includes("Land") &&
        anyFaceCastAnnouncements(top).some((altCostId) =>
            // CR 601.2b (issue #7525) — under EITHER permission choice: a
            // morph cast Bolas's Citadel refuses may ride Mystic Forge.
            libraryTopReplacementChoices(state, player, top, altCostId).some(
                (decline) =>
                    libraryTopAnnouncementLicensed(
                        state,
                        player,
                        top,
                        altCostId,
                        decline
                    )
            )
        )
    );
}

/** CR 118.9-analog / 119.4 / 107.3b — the LIFE a cast from the top of the
 *  library pays INSTEAD of its mana cost, under a permission whose
 *  `manaCostReplacement` is `"life-equal-to-mana-value"` (Bolas's Citadel).
 *  `0` when the permission carries no replacement (the spell then pays its
 *  normal printed cost) or when there is no permission at all.
 *
 *  The amount is the card's mana value as computed OFF the stack, so an `{X}`
 *  counts as 0 (CR 107.3b — the only legal choice for X is 0 when an effect
 *  lets a player cast a spell paying neither its mana cost nor an alternative
 *  cost containing X). The SINGLE authority for this number: the legality
 *  gate, the wire affordance, the bot's enumerator and the three commit sites
 *  in `convex/game.ts` all read it here, so none of them can charge a
 *  different amount than another. */
export function libraryTopCastLifeCost(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    /** CR 709.3b (issue #3344) — the announced cast option. Bolas's Citadel
     *  charges "life equal to ITS mana value", and "it" is the spell, which
     *  once a split half is announced is that half: CR 709.3b — "while on the
     *  stack, only the characteristics of the half being cast exist" — and CR
     *  709.4b's own example, "If you cast Assault, the resulting spell is a
     *  red spell with a mana value of 1." The card's CR 709.4b SUMMED mana
     *  value is a characteristic in a ZONE and is never what a spell pays.
     *  Absent means the printed card, so nothing else moves. */
    alternativeCostId?: string,
    /** CR 601.2b (issue #7525) — the announced permission choice: `true`
     *  casts under a grant that keeps the mana cost, so no life is owed. */
    declineManaCostReplacement?: boolean
): number {
    const grant = libraryTopCastGrant(
        state,
        player,
        card,
        alternativeCostId,
        declineManaCostReplacement
    );
    if (grant?.manaCostReplacement !== "life-equal-to-mana-value") return 0;
    return manaValue(
        getInstanceManaCost(castSubjectView(card, alternativeCostId))
    );
}

/** Whether `card` — a NON-LAND card sitting in `player`'s own graveyard — is
 *  castable right now under a graveyard play permission (ADR 0093): a query
 *  over the resolver, true iff {@link selectGraveyardPlayPermission} finds a
 *  live permission covering the cast. Every gate (own turn, once per turn,
 *  card types, mana value) is already applied there — a FLASH permanent under
 *  Lurrus's permission is not castable on the opponent's turn because the
 *  permission itself is absent then, not because this function checks.
 *  Callers reach this only for a card no keyword or per-card mechanism
 *  already claimed (`graveyardCastMechanism`'s precedence). */
export function canCastFromGraveyardByPermission(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    if (card.types.includes("Land")) return false;
    return (
        selectGraveyardPlayPermission(state, player, "cast", card) !== undefined
    );
}

/** CR 601.3 / 601.2b — whether `card`, cast from `player`'s graveyard under
 *  the charging permission the caster may choose over the card's own
 *  mechanism ({@link graveyardPermissionCastChoice}), is legal right now: the
 *  legality gate asked of the board on which that choice is announced. */
export function graveyardPermissionCastLegal(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    if (card.castUnderGraveyardPermission === true) return false;
    if (!graveyardPermissionCastChoice(state, player, card)) return false;
    const view = stateWithGraveyardPermissionCast(state, card.id);
    const viewPlayer = view.players.find((p) => p.id === player.id);
    const viewCard = viewPlayer?.graveyard.find((c) => c.id === card.id);
    return (
        viewPlayer !== undefined &&
        viewCard !== undefined &&
        getLegalActions(view, viewPlayer, viewCard).includes("cast")
    );
}

/** CR 601.3e — whether a live graveyard play permission covers the spell
 *  `announced` makes of `card`, and (CR 118.3 / 601.2h) `player` can pay what
 *  that permission charges for it. */
function graveyardPermissionAllows(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    announced: CastAnnouncement
): boolean {
    return (
        selectGraveyardPlayPermission(
            state,
            player,
            "cast",
            card,
            announced
        ) !== undefined &&
        hasPayableAdditionalCost(player, card, state, announced)
    );
}

/** {@link graveyardPermissionAllows}, or CR 118.9b the card's own permission
 *  scoped to that one cast (Detective's Phoenix's bestow cast, which a
 *  permission for creature spells leaves to it). */
function graveyardCastAllows(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    announced: CastAnnouncement
): boolean {
    return (
        graveyardPermissionAllows(state, player, card, announced) ||
        (announced.alternativeCostId !== undefined &&
            announced.alternativeCostId ===
                ownScopedGraveyardCastId(player, card))
    );
}

/** The ways of casting `card` that no graveyard play permission of `player`'s
 *  allows ({@link graveyardCastAllows}), for a cast one does license:
 *  whether the printed cast is among them, and the ids of the others. What the
 *  wire carries so the client's picker offers no row `announceCast` refuses. */
export function graveyardPermissionRefusals(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): { printed: boolean; optionIds: string[] } {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const refused = (alternativeCostId?: string) =>
        !graveyardCastAllows(state, player, card, { alternativeCostId });
    return {
        printed: refused(),
        optionIds: castOptionIds(def ?? undefined).filter(refused),
    };
}

/** Spends `permission`'s use for `playerId` this turn (ADR 0093 — keyed by
 *  SOURCE, so another source's use is untouched). A no-op for a permission
 *  that is not once-per-turn. Called ONCE per play or cast, at the commit —
 *  every cast-commit site that can push a graveyard cast onto the stack and
 *  the graveyard land-play settle (`applyPlayLandFromGraveyard`) — never at
 *  legality-check time (`getLegalActions` / `locateCastSource` are
 *  read-only). Idempotent. */
export function markGraveyardPlayPermissionUsed(
    state: GameState,
    playerId: string,
    permission: LiveGraveyardPlayPermission
): void {
    if (!permission.oncePerTurn) return;
    if (isGraveyardPlayPermissionSpent(state, playerId, permission.sourceId)) {
        return;
    }
    state.graveyardPlayPermissionUsesThisTurn = (
        state.graveyardPlayPermissionUsesThisTurn ?? []
    ).concat([{ playerId, sourceId: permission.sourceId }]);
}

/** Issue #1239 — stamps `permission`'s "if you do, it gains
 *  '…'" rider onto `card`, the object actually played or cast with it: the
 *  graveyard land as the play is taken, the stack item at cast commit. The
 *  permanent's entry converts it into an indefinite triggered-ability grant
 *  (`applyEntryGrantRiders`, `gre/state.ts`). A no-op for a
 *  permission that carries no rider, or when no permission was spent — so a
 *  card played under a rider-less permission never inherits one. */
export function stampGraveyardPermissionRider(
    card: CardInstanceState,
    permission: LiveGraveyardPlayPermission | undefined
): void {
    if (permission?.entersWithCounter) {
        card.entryCounterRiders = (card.entryCounterRiders ?? []).concat([
            permission.entersWithCounter,
        ]);
    }
    if (!permission?.rider) return;
    card.entryGrantRiders = (card.entryGrantRiders ?? []).concat([
        { ...permission.rider },
    ]);
}

/** Selects the permission `player` uses to take `action` with `card` and
 *  spends it ({@link selectGraveyardPlayPermission} then
 *  {@link markGraveyardPlayPermissionUsed}) — for a commit site that knows
 *  only that a graveyard play permission enabled the action: the graveyard
 *  land-play settle and the Bot's two sandboxes. Returns the permission
 *  spent, or `undefined` when none covers the action. */
export function spendGraveyardPlayPermission(
    state: GameState,
    player: PlayerState,
    action: GraveyardPlayAction,
    card: CardInstanceState,
    announced?: CastAnnouncement
): LiveGraveyardPlayPermission | undefined {
    const permission = selectGraveyardPlayPermission(
        state,
        player,
        action,
        card,
        announced
    );
    if (permission)
        markGraveyardPlayPermissionUsed(state, player.id, permission);
    return permission;
}

const ALL_HAND_ACTIONS: CardAction[] = [
    "play",
    "cast",
    "discard",
    "putToGraveyard",
    "putToExile",
    "putToLibrary",
];

/** Returns the list of legal actions for a card in a player's hand. */
/** CR 601.3a / 307.1 + the per-player casting-timing modifiers (Teferi, Time
 *  Raveler). Base TIMING legality for `casterId` casting `card` — the
 *  player-aware replacement for the raw `hasInstantSpeed(card) ? true :
 *  isSorceryTiming(state)` split:
 *   - a sorcery-speed LOCK on the caster (Teferi's static: "Each opponent can
 *     cast spells only any time they could cast a sorcery") forces sorcery
 *     timing, beating the spell's own flash AND any granted flash — a "can cast
 *     only when" restriction overrides a permission (CR 101.2);
 *   - otherwise an instant-speed card, OR a card the caster holds a flash GRANT
 *     for (Teferi's +1: "cast sorcery spells as though they had flash"), is
 *     castable any time the caster has priority;
 *   - else `casterId`'s OWN sorcery window is required (CR 307.1).
 *
 *  The SHARED cast-timing authority (issue #1690): the GRE (`getLegalActions`,
 *  every cast branch below), the cast mutation (`announceCast` →
 *  `assertLegalAction` → `getLegalActions`) and the client cast gate (the
 *  projected `legalActions` a hand card renders from) all resolve a spell's
 *  timing through this one function, so the three can never disagree.
 *
 *  Both sorcery legs ask `isSorceryTimingFor(state, casterId)` — the
 *  CASTER-AWARE window — never the player-agnostic `isSorceryTiming(state)`.
 *  The latter answers "is the turn in ITS ACTIVE player's sorcery window",
 *  which for any other caster is an answer about a different player: it reports
 *  a window to the NON-ACTIVE player throughout the opponent's main phases, so
 *  a plain Sorcery read as castable during the opponent's turn with no flash
 *  grant in the state at all (issue #1690 — the "Teferi grants flash timing
 *  without the +1" symptom, which is really "the timing predicate lost the
 *  caster").
 *
 *  No production path ever reached that: `isSorceryTiming` itself requires
 *  `priorityPlayerId === activePlayerId`, and `getLegalActions` separately
 *  returns early unless `priorityPlayerId === casterId` (~300 lines up). The
 *  two guards COMPOSE to force `casterId === activePlayerId` — i.e. exactly
 *  what `isSorceryTimingFor` now states directly — so the old code was
 *  accidentally correct at every reachable call. It was only wrong when the
 *  helper was called with a caster who is not the priority-holder. The fix is
 *  therefore hardening, not a behaviour change: a helper documented as the
 *  shared timing authority must not depend on two unrelated caller-side
 *  guards to be correct. */
export function castTimingBaseLegal(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    castFromZone: CastFromZone = "hand",
    alternativeCostId?: string
): boolean {
    return (
        !castNeedsSorceryWindow(
            state,
            casterId,
            card,
            castFromZone,
            alternativeCostId
        ) || isSorceryTimingFor(state, casterId)
    );
}

/** The window-independent half of {@link castTimingBaseLegal}: whether this
 *  cast is legal ONLY in `casterId`'s sorcery window (CR 117.1a) — no instant
 *  speed of its own and no flash permission of any kind, or a sorcery-speed
 *  lock on the caster. Split out so a reader asking "would a later, non-sorcery
 *  window still offer this cast?" (the Bot's `last-window-deferral` premise,
 *  issue #4217) asks the one timing authority rather than re-deriving it. */
export function castNeedsSorceryWindow(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    /** CR 601.3 — the zone this cast would come FROM. Load-bearing for the
     *  board-permission leg alone: a `cast-permission` static licenses a cast
     *  from the caster's HAND (see `collectCastPermissions`), so an Aluren on
     *  the battlefield must not hand flash to a flashback / escape / madness /
     *  Yawgmoth's Will cast of a covered creature. Every other leg here is
     *  zone-agnostic — an instant is an instant wherever it is cast from — so
     *  the parameter defaults to the hand and only the non-hand branches of
     *  `getLegalActions` pass their own. */
    castFromZone: CastFromZone = "hand",
    /** CR 716.3a (ADR 0120 §3) — the cast option being announced. "When casting
     *  an adventurer card as an Adventure, only the ALTERNATIVE characteristics
     *  are evaluated to see if it can be cast", so an Instant printed on a
     *  creature card is castable at instant speed. Routed through the cast-mode
     *  census (`castSubjectView`), never through a bare `insetSpell` read: the
     *  census is a `Record<CastMode, …>`, so a future mode that changes what may
     *  legally be announced cannot compile without saying so here too.
     *
     *  Absent (the overwhelming default) means "the printed card", and the
     *  subject view is then `card` itself — every existing caller is unchanged
     *  by construction. */
    alternativeCostId?: string
): boolean {
    if (isCastTimingSorcerySpeedLocked(casterId, state)) return true;
    // CR 702.170d — a plotted card's permission, "during their main phase while
    // the stack is empty", licenses a cast in that window only, even for an
    // instant: the permission's timing binds before any instant speed or flash
    // the card itself has. Another grant on the card keeps its own timing.
    if (
        castFromZone === "exile" &&
        exileCastOnlyUnderPlotPermission(state, card, casterId)
    ) {
        return true;
    }
    // CR 716.3b — the object whose TYPES and keywords decide instant speed is
    // the announced subject, not necessarily the printed card. Identity for
    // every cast this engine had before Adventure.
    const subject = castSubjectView(card, alternativeCostId);
    if (
        hasInstantSpeed(subject) ||
        // CR 601.3b — the PLAYER-GRANT leg, in both of its shapes: the
        // ephemeral per-player grant an effect wrote into the state (Teferi,
        // Time Raveler's +1, `castTimingFlashGrants`) and the CONTINUOUS one a
        // permanent's `cast-permission` static grants while it is on the
        // battlefield (Aluren's "as though they had flash"). Both hand the
        // permission to a PLAYER for a class of cards, so they share one leg
        // rather than growing a fourth — the tier count this predicate keeps is
        // intrinsic keyword -> player grant -> card self-permission.
        hasCastTimingFlashGrant(casterId, subject, state) ||
        hasCastPermissionFlash(state, casterId, subject, castFromZone) ||
        // CR 601.3 / 601.3c — a card-level self-permission, in either of its
        // two declared shapes: the CONDITIONAL surcharge rider ("You may cast
        // this spell as though it had flash if you pay {2} more to cast it",
        // issue #2146) and the UNCONDITIONAL grant ("You may cast this spell as
        // though it had flash", Necromancy, issue #2392). ONE leg for both: CR
        // 601.3c is explicit that the player may BEGIN the surcharged cast
        // before the payment is known, so announcement is legal either way, and
        // the surcharge becomes owed (mandatorily) only once the cast is
        // committed outside the caster's sorcery-speed window — see
        // `flashSurchargeRequired` below, which keys on the DECLARED surcharge
        // and so charges the unconditional grant nothing.
        hasCardSelfFlashPermission(subject)
    ) {
        return false;
    }
    return true;
}

/** CR 601.3c — the conditional-flash SURCHARGE `card` declares, or `undefined`.
 *  The single reader of `CardDefinition.flashSurcharge` on the timing side, so
 *  the "is it owed" predicate and the affordability probe can never disagree
 *  about which cost is at stake. */
export function flashSurchargeOf(
    card: CardInstanceState
): ManaCost | undefined {
    const cardId = (card.card as { id?: string }).id;
    return cardId ? tryGetDefinition(cardId)?.flashSurcharge : undefined;
}

/** CR 601.3c / 601.2f — fold the conditional-flash SURCHARGE into a normalized
 *  mana-cost record, mutating it in place, when the cast owes it (`owed`).
 *  No-op when it doesn't, or when the card declares no surcharge
 *  (`surcharge === undefined`). Applied to the total mana cost BEFORE cost
 *  modifiers (CR 601.2f — an additional cost joins the total, then
 *  increases/reductions apply), exactly like `foldKickerCosts` /
 *  `foldBuybackCost` in `convex/game.ts`; a fixed cost with no `*times`
 *  multiplier, since the permission is bought once per cast.
 *
 *  Lives HERE, beside the two predicates, because it has two callers that must
 *  never disagree about the price of a cast (issue #2146 review, finding 1):
 *  `announceCast`/`finalizeTargetSelection` (`convex/game.ts`), which CHARGES
 *  it, and `enumerateSpellMoves` (`moves.ts`), which builds the Bot's tap plan
 *  for the same cast. When only the mutation folded it, the Bot enumerated a
 *  `cast-spell` whose `tapPlan` covered the PRINTED cost, announced it (the
 *  executor announces first and taps afterwards), and then could never cover
 *  the surcharged total — the cast parked in `pendingCast`, `enumerateMoves`
 *  returns `[]` while one is open, and the only exit was the
 *  `abort-announcement` rung: tap N lands for nothing, cancel, re-enumerate
 *  the identical move. */
export function foldFlashSurchargeCost(
    cost: Record<string, number>,
    surcharge: ManaCost | undefined,
    owed: boolean
): void {
    if (!owed || !surcharge) return;
    const per = normalizeManaCost(surcharge);
    const entries2 = Object.entries(per);
    for (let i = 0; i < entries2.length; i++) {
        const [sym, amt] = entries2[i];
        cost[sym] = (cost[sym] ?? 0) + amt;
    }
}

/** CR 601.3c / 601.2f — does THIS cast owe the card's conditional-flash
 *  surcharge? True exactly when the caster is relying on the CR 601.3c
 *  permission to cast at all, i.e. the cast would be illegal at this moment
 *  without it. Four ways to owe nothing, in the order they are checked:
 *
 *   1. the card declares no surcharge (`CardDefinition.flashSurcharge`);
 *   2. a sorcery-speed LOCK is on the caster (CR 101.2 — a restriction beats
 *      the permission, so the surcharge buys nothing and must not be charged;
 *      `castTimingBaseLegal` has already refused the off-window cast);
 *   3. the spell is castable at instant speed anyway — intrinsically
 *      (CR 304.1 — a player who has priority may cast an instant card from
 *      their hand; CR 702.8 Flash) or under a live player-scoped flash grant
 *      (Teferi's +1) — so the permission is redundant;
 *   4. the caster IS in their own sorcery-speed window (CR 307.1), where the
 *      spell was already castable for its printed cost. This is the
 *      "don't offer a pointless {2}" clause: the surcharge is never payable
 *      for nothing.
 *
 *  Otherwise the surcharge is MANDATORY — CR 601.3c prices the permission, it
 *  does not make it optional once the off-window cast is committed.
 *
 *  WHEN to call it: at ANNOUNCEMENT (CR 601.2a), exactly once, alongside
 *  `wasCastOffSorceryTiming` — never at commit. The value is threaded on
 *  `PendingTarget.flashSurchargePaid` and locked in there (CR 601.2f), which
 *  is also what makes CR 601.6a hold: "once a player has begun casting a
 *  spell that ... could be cast as though it had flash because certain
 *  conditions were met, they may continue to cast that spell as though it had
 *  flash even if those conditions stop being met". A commit-time
 *  re-derivation would both re-price the cast and, per issue #2473, read a
 *  suspended triggered mana ability (CR 605.4a) as "off sorcery timing" and
 *  invent a surcharge on a textbook main-phase cast.
 *
 *  KNOWN BOUNDARY — this predicate is zone-agnostic, but the surcharge is only
 *  PRICED on the caster's own hand: the `extraMana` affordability probe rides
 *  the plain cast branch of `getLegalActions` alone, and the projection
 *  attaches `flashSurchargeRequired` to hand cards alone. A flashback / escape
 *  / madness / graveyard-permission cast of a rider card would therefore be
 *  offered at the unsurcharged price and then charged. Clause 3 is also
 *  incomplete for those zones: a MADNESS cast (CR 702.35a) already happens at
 *  instant speed on its own, so the CR 601.3c permission buys nothing there and
 *  clause 4's "never payable for nothing" reasoning should extend to it. No
 *  shipped card combines the rider with any of those mechanisms, and none can
 *  be tested without a synthetic definition — deliberately left, not missed.
 *  tracked-by: #2505 */
export function flashSurchargeRequired(
    state: GameState,
    casterId: string,
    card: CardInstanceState
): boolean {
    // Keyed on the DECLARED surcharge, not on the broader
    // `hasCardSelfFlashPermission` seam: that predicate answers "may this be
    // announced" and now covers TWO self-permission shapes — the surcharge
    // rider (#2146) and `CardDefinition.castAsThoughFlash`, the UNCONDITIONAL
    // grant (Necromancy, #2392), which owes nothing.
    if (!flashSurchargeOf(card)) return false;
    if (isCastTimingSorcerySpeedLocked(casterId, state)) return false;
    if (
        hasInstantSpeed(card) ||
        hasCastTimingFlashGrant(casterId, card, state) ||
        // CR 601.3b (issue #2706) — a board `cast-permission` static granting
        // flash is a THIRD way the off-window cast is licensed without the
        // rider, so the surcharge buys nothing and clause 3's "the permission
        // is redundant" reasoning covers it exactly as it covers Teferi's
        // grant. Unreachable in the shipped pool (the four `flashSurcharge`
        // cards are three sorceries and a mana-value-4 creature, and the one
        // shipped permission filters to mana value 3 or less), and listed here
        // so the predicate can never quietly charge for a permission it did not
        // need. Hand-scoped like the permission itself.
        hasCastPermissionFlash(state, casterId, card)
    ) {
        return false;
    }
    return !isSorceryTimingFor(state, casterId);
}

/** CR 601.3c / 118.9b — `true` when `casterId` may cast `card` right now ONLY
 *  under a board permission that waives its mana cost (Aluren), so the
 *  permission's alternative cost is MANDATORY at announcement rather than one
 *  option among several. The timing half of {@link castPermissionRequired},
 *  supplied here because `rules.ts` is the timing authority and
 *  `castPermissions.ts` must not grow a second copy of it.
 *
 *  Both facts are read exactly as `flashSurchargeRequired` reads them: a
 *  sorcery-speed LOCK short-circuits to `false` (CR 101.2 — the restriction
 *  beats the permission, and `castTimingBaseLegal` has already refused the
 *  off-window cast, so nothing may be forced on a cast that cannot happen). */
export function castPermissionRequiredFor(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    /** The zone the cast comes from — the permission is hand-only, so a
     *  non-hand cast owes nothing and this returns `false` for it. Passed by
     *  every caller that knows its zone (`announceCast`, the Bot's
     *  enumerator); the default keeps a hand cast reading unchanged. */
    castFromZone: CastFromZone = "hand",
    /** CR 709.3a / 716.3a — the announced cast option. "Only the chosen half
     *  is evaluated to see if it can be cast", so whether a permission is the
     *  only licence for it is asked of the announced SUBJECT, exactly as the
     *  timing gate asks (`castNeedsSorceryWindow`). Absent = the printed card,
     *  the only answer a split card has no use for. */
    alternativeCostId?: string
): boolean {
    if (isCastTimingSorcerySpeedLocked(casterId, state)) return false;
    const subject = castSubjectView(card, alternativeCostId);
    return castPermissionRequired(
        state,
        casterId,
        subject,
        {
            otherwiseInstantSpeed:
                hasInstantSpeed(subject) ||
                hasCastTimingFlashGrant(casterId, subject, state) ||
                hasCardSelfFlashPermission(subject),
            inOwnSorceryWindow: isSorceryTimingFor(state, casterId),
        },
        castFromZone
    );
}

/** CR 709.3 (issue #3344) — every announcement a cast of `card` from a NON-hand
 *  zone could make, as the `alternativeCostId` that says which.
 *
 *  A split card offers its two halves and no printed cast at all
 *  (`offersPrintedCast`, CR 709.3: "a player chooses which half of a split
 *  card they are casting BEFORE putting it onto the stack"). Every other card
 *  offers `undefined`, the printed cast — and, when `modalBackLicensed`, a
 *  modal double-faced card's back face beside it (CR 712.8b): whether the
 *  licence reaches that face is CR 712.8c's question, answered by
 *  `modalBackCastLicensed` (`castCost.ts`). So each non-hand branch below
 *  runs its existing conjunction once per entry and pushes "cast" when ANY of
 *  them passes.
 *
 *  Deliberately NOT `independentCastOptionsFor`: an ADVENTURE card still has a
 *  printed cast outside the hand (CR 716.3 leaves the choice at play time, and
 *  it is the printed cast every non-hand branch already prices), so widening
 *  the Adventure to these zones is CR 716.3's question and not this one's. */
function nonHandCastAnnouncements(
    card: CardInstanceState,
    modalBackLicensed: boolean
): (string | undefined)[] {
    const halves = splitCastOptionsFor(card);
    if (halves.length > 0) return halves.map((alt) => alt.id);
    return [
        undefined,
        ...modalBackCastOptionsFor(card, modalBackLicensed).map(
            (alt) => alt.id
        ),
    ];
}

/** CR 709.3a — run the SUBJECT-level cast gates once per announcement
 *  {@link nonHandCastAnnouncements} offers, and report whether ANY passes.
 *
 *  "Only the chosen half is evaluated to see if it can be cast", so timing,
 *  affordability, targeting and the cast prohibition are all asked of the
 *  announced half (`castSubjectView`) and none of them lends legality to the
 *  other — the same shape the HAND branch's `independentCastLegal` already
 *  uses. What stays at each call site is the CARD-level gate, which one card
 *  answers once however many halves it has: the phase restriction (CR 601.3a)
 *  and each mechanism's own non-mana cost (the escape exile, the flashback
 *  sacrifice, the retrace discard).
 *
 *  One helper rather than ten inline conjunctions because a mechanism added
 *  later inherits the CR 709.3 walk instead of silently pricing the summed
 *  card — which is what every one of them did before this existed. */
function anyCastAnnouncementLegal(
    state: GameState,
    caster: PlayerState,
    card: CardInstanceState,
    opts: {
        /** The zone for the timing gate. Omitted for the Madness window (CR
         *  702.35a), which is instant-speed by construction and runs no
         *  timing gate at all. */
        timingZone?: CastFromZone;
        /** The mana this cast pays for the announced subject. A closure, not a
         *  value: a permission that pays "the card's printed mana cost" owes
         *  the HALF's (CR 709.3a), while escape / flashback / madness owe what
         *  their own ability states about the card in its zone (CR 709.4b).
         *  `undefined` = "its mana cost" on a card that has none: CR 118.6
         *  makes that cost unpayable, so the probe refuses the cast. */
        cost: (
            subject: CardInstanceState,
            alternativeCostId: string | undefined
        ) => ManaCost | undefined;
        /** Anything else this mechanism asks OF THE SUBJECT — Bolas's Citadel's
         *  life total against the half's mana value, the graveyard permission
         *  covering this face and its cost. Asked of the card's own alternative
         *  costs too, when `ownAlternativeCosts` is set. */
        alsoLegal?: (
            subject: CardInstanceState,
            alternativeCostId: string | undefined
        ) => boolean;
        costOpts?: { extraMana?: ManaCost; extraReductionGeneric?: number };
        /** The announcements to walk. Omitted = {@link nonHandCastAnnouncements}
         *  for `timingZone`, its back face as far as `modalBackCastLicensed`
         *  lets the licence reach it (CR 712.8c) — none in the madness window,
         *  which names no zone: madness is a front-face ability. The library
         *  top passes its wider set (CR 601.3e, issue #7526). */
        announcements?: (string | undefined)[];
        /** CR 118.9 / 702.81a (issue #12195) — this mechanism PAYS "its mana
         *  cost" rather than replacing it (retrace and jump-start add a cost,
         *  a graveyard play permission or an unwaived per-card grant adds
         *  nothing), so it is no alternative cost of its own and CR 118.9a
         *  leaves the card's OWN alternative costs open beside it. Set, the
         *  walk also accepts a cast under any such cost the caster can afford
         *  ({@link ownAlternativeCostLegal}). Never set for flashback / escape /
         *  harmonize / a free waiver: those ARE alternative costs. */
        ownAlternativeCosts?: boolean;
    }
): boolean {
    const announcements =
        opts.announcements ??
        nonHandCastAnnouncements(
            card,
            opts.timingZone !== undefined &&
                modalBackCastLicensed(
                    state,
                    caster,
                    card,
                    opts.timingZone,
                    caster.id
                )
        );
    return (
        announcements.some((altCostId) => {
            const subject = castSubjectView(card, altCostId);
            return (
                (opts.timingZone === undefined ||
                    castTimingBaseLegal(
                        state,
                        caster.id,
                        card,
                        opts.timingZone,
                        altCostId
                    )) &&
                castProhibitionReason(caster.id, subject, state) ===
                    undefined &&
                canPotentiallyPayCost(
                    caster,
                    subject,
                    opts.cost(subject, altCostId),
                    state,
                    opts.costOpts
                ) &&
                hasEnoughLegalTargets(state, caster, subject) &&
                (opts.alsoLegal?.(subject, altCostId) ?? true)
            );
        }) ||
        (opts.ownAlternativeCosts === true &&
            opts.timingZone !== undefined &&
            ownAlternativeCostLegal(
                state,
                caster,
                card,
                opts.timingZone,
                opts.alsoLegal
            ))
    );
}

/** CR 118.9 / 118.9a (issue #12195) — whether `card` can be cast from
 *  `zone` under one of its OWN alternative costs the caster can afford, for a
 *  mechanism that pays the spell's mana cost instead of replacing it.
 *
 *  Walks the SAME cast-option list the hand branch, the client picker, the
 *  commit and the Bot read (`castOptionAlternativeCosts`), keeping only the
 *  options whose subject is this card (a split half or an Adventure is a
 *  different spell, judged by the announcement walk) and a card that has a
 *  printed cast at all. The mechanism's own additional cost (the retrace
 *  discard) is the call site's conjunct, so it still applies on top
 *  (CR 118.9d). */
function ownAlternativeCostLegal(
    state: GameState,
    caster: PlayerState,
    card: CardInstanceState,
    zone: CastFromZone,
    alsoLegal?: (
        subject: CardInstanceState,
        alternativeCostId: string | undefined
    ) => boolean
): boolean {
    const cardDef =
        tryGetDefinition((card.card as { id?: string }).id ?? "") ?? undefined;
    if (!offersPrintedCast(cardDef)) return false;
    if (
        !castTimingBaseLegal(state, caster.id, card, zone) ||
        castProhibitionReason(caster.id, card, state) !== undefined ||
        !hasEnoughLegalTargets(state, caster, card)
    ) {
        return false;
    }
    return castOptionAlternativeCosts(state, caster, card, zone)
        .filter(
            (alt) =>
                castSubjectDefinition(cardDef, alt.id)?.id ===
                    (card.card as { id?: string }).id &&
                (alsoLegal?.(castSubjectView(card, alt.id), alt.id) ?? true)
        )
        .some((alt) =>
            canPotentiallyPayCost(
                caster,
                castSubjectView(card, alt.id),
                alt.mana ?? {},
                state,
                // CR 702.119a — emerge is affordable when SOME victim's
                // reduction makes it so.
                isEmergeAlternativeCost(cardDef, alt)
                    ? {
                          extraReductionGeneric: largestEmergeReduction(
                              caster,
                              alt
                          ),
                      }
                    : undefined
            )
        );
}

export function getLegalActions(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    debugAllActions = false,
    /** CR 601.3 (issue #1156) — the ACTUAL caster, when it differs from
     *  `player` (the zone `card` currently lives in). Every shipped
     *  cast-from-exile/graveyard grant before Dauthi Voidwalker was
     *  same-player (Ice Cauldron, Flashback, Escape, Yawgmoth's Will), so
     *  `player` doubled as both "whose zone" and "who is casting" with no
     *  seam needed. A CROSS-PLAYER grant (Robber of the Rich's opponent-
     *  library exile, Dauthi Voidwalker's opponent-exile free cast) breaks
     *  that assumption: `card` sits in `player`'s zone, but priority /
     *  affordability / target legality must be evaluated for the caster.
     *  Defaults to `player.id` (unchanged behaviour for every same-player
     *  call site). Zone-membership scans below (`player.exile.some(...)`
     *  etc.) intentionally keep reading `player` — that part IS about whose
     *  zone the card is in. */
    casterId: string = player.id
): CardAction[] {
    if (debugAllActions) {
        return ALL_HAND_ACTIONS.slice();
    }

    const actions: CardAction[] = [];

    // CR 103.5 — no actions on hand cards during the pre-game mulligan phase.
    if (state.phase === "MULLIGAN") {
        return actions;
    }

    // CR 117.1: a player can only take actions while they have priority.
    if (state.priorityPlayerId !== casterId) {
        return actions;
    }

    // ADR 0047 — holding priority is NOT enough. While the engine is parked on
    // an in-progress cast/activation payment (`pendingCast` /
    // `pendingActivation`, where the payer keeps priority), on target
    // selection, on a mid-resolution choice, or on a combat turn-based action,
    // every hand action is illegal: `announceCast` rejects with "Another spell
    // is already being cast" and `assertExpectedInput` with "the game is
    // waiting for target input". `legalActions` is what every client
    // affordance gates on (`SlimHandCard.legalActions` → the hand card's
    // cast/play buttons AND the mobile swipe-to-cast), so leaving them on
    // through that window kept the gesture armed over an action the server was
    // guaranteed to refuse — a second swipe on mobile surfaced only as a raw
    // "Server Error" (production hides the message of a plain `Error`).
    // Mirrors the same gate the battlefield menu applies client-side
    // (`getActivatable` in `useBattlefieldInteraction`).
    if (state.pendingCast || state.pendingActivation) {
        return actions;
    }
    if (computeExpectedInput(state)?.kind !== "priority") {
        // One exception, and it is the reason this can't be a blanket check:
        // a reflexive Madness / Rebound cast window (CR 702.35a / 702.88a) IS
        // a pending choice, and CASTING the window's own card is how its owner
        // accepts it — `announceCast` consumes that choice before its own
        // Expected-Input gate (`consumeMadnessCastChoice` /
        // `consumeReboundCastChoice`). That single card stays castable for
        // that single player; every other card, and every other pending
        // interaction, is blocked.
        const head = state.pendingChoices?.[0];
        const isOwnCastWindow =
            (head?.kind === "madness-cast" || head?.kind === "rebound-cast") &&
            head.playerId === casterId &&
            head.cardInstanceId === card.id;
        if (!isOwnCastWindow) {
            return actions;
        }
    }
    // The caster's own PlayerState, for cost/target/prohibition checks below
    // (mana pool, targeting relation). Falls back to `player` when the caster
    // can't be resolved (should not happen — `casterId` is always a real
    // player id) or when it IS `player` (the overwhelmingly common
    // same-player case, skipping a redundant lookup).
    const caster =
        casterId === player.id
            ? player
            : (state.players.find((p) => p.id === casterId) ?? player);

    // Opaque placeholders (hidden-library cards rehydrated for the vs-AI search,
    // issue #136) can never be played or cast — surfacing one as a legal move
    // would let ISMCTS act on a card it has no knowledge of. The sentinel id is
    // checked explicitly (not "unregistered id") so legacy test fixtures that
    // inline card metadata under an unregistered id keep their actions.
    if ((card.card as { id?: string }).id === PLACEHOLDER_CARD_ID) {
        return actions;
    }

    // CR 709.3 (ADR 0121, issue #3344) — a SPLIT card is cast ONE HALF AT A
    // TIME, in EVERY zone. Each non-hand branch below (flashback, escape,
    // Yawgmoth's Will, the intrinsic and granted graveyard casts, Lurrus,
    // retrace, madness, the free exile cast, Bolas's Citadel's library top)
    // therefore runs its conjunction once per ANNOUNCEMENT rather than once
    // per card — `anyCastAnnouncementLegal`, which is the same walk the hand
    // branch does for its independent options. What each branch still owns is
    // the COST that announcement pays from its zone, because CR 709 gives two
    // different answers (see `castRawManaCost`, `gre/castCost.ts`).
    //
    // The predicate that used to fail the whole card closed here is gone; what
    // remains of it is the invariant that a split card never offers a PRINTED
    // cast anywhere — `nonHandCastAnnouncements` returns the halves and only
    // the halves, so no branch can price the CR 709.4b summed cost.

    const types = card.types;

    // "Play" is for lands only — requires sorcery timing (main phase, empty stack, active player)
    // and the player must not have already used their per-turn land drops (CR 305.2).
    //
    // CR 712.9 (ADR 0122 §2) — "a land" is a question about a FACE, not about
    // the card: a modal double-faced card whose back face is a land may be
    // played as that land, and Sink into Stupor's own type line says Instant.
    // So the type test is `landPlayFaces(card).length > 0` — the same
    // predicate the Move enumerator and both commit paths read, which is what
    // keeps a client affordance from appearing over an action the mutation
    // would refuse. Identical to `types.includes("Land")` for every card that
    // is not modal, because the front face is asked of the instance's own
    // `types` (see `gre/modalLandPlay.ts`).
    //
    // What stays CARD-level is everything below: one card answers the land
    // drop, the sorcery window and the zone permission once, however many
    // faces it has. WHICH face is the Move's parameter, not this list's — a
    // `CardAction` is a vocabulary of four strings, and the client reads the
    // faces off the same shared predicate (ADR 0074).
    if (landPlayFaces(card).length > 0) {
        // CR 305.9 (issue #1689) — a land can be played ONLY from hand,
        // unless an effect explicitly says otherwise. This branch must scope
        // itself to a zone plus a permission exactly like every
        // cast-from-elsewhere branch below (flashback/escape/exile-cast
        // scan `player.graveyard`/`player.exile` before granting anything),
        // rather than firing for a bare `types.includes("Land")` regardless
        // of where the card actually lives (the bug: an opponent's-hand
        // land, an unpermissioned graveyard land, or — the reported case —
        // an exiled land under a CAST-ONLY grant like Ragavan's "you may
        // cast that card" all used to render a "play" affordance).
        //   - hand: the normal, unconditional land drop.
        //   - graveyard: only while the player holds the unconditional,
        //     player-wide play-lands-from-graveyard permission (Icetill
        //     Explorer, `canPlayLandsFromGraveyard`), or a per-card play
        //     grant names THIS land (Tablet of Discovery's "you may play that
        //     card this turn", `hasGraveyardLandPlayGrant`).
        //   - exile: only when `casterId` holds the exile-cast grant AND
        //     that grant is explicitly land-inclusive
        //     (`castableFromExileIncludesLand`, set only by a grant whose
        //     Oracle text says "play" — Headliner Scarlett, Expressive
        //     Iteration, Elkin Bottle, Inti, Laelia, Dauthi Voidwalker). A
        //     CAST-only grant (Ice Cauldron, Robber of the Rich, Ragavan)
        //     never sets this flag, so a land under one is correctly
        //     excluded — CR 116.2a, a land can't be cast either. Scanned
        //     across EVERY player's exile (not just `player`'s own): a
        //     CROSS-PLAYER grant (Dauthi Voidwalker's opponent-exile land,
        //     issue #1156's shape) means the card can sit in a DIFFERENT
        //     player's exile than `player`, and `assertLegalAction`'s
        //     mutation-boundary call (`convex/game.ts`) invokes this with
        //     `player` = the CASTER, not necessarily the zone owner, with no
        //     separate `casterId` — mirrors `findCastableExileCard`'s own
        //     all-players scan (`convex/game.ts`).
        //   - library TOP (index 0 only): while the player holds the
        //     unconditional, player-wide play-lands-from-top-of-library
        //     permission (Courser of Kruphix, `isPlayableLibraryTopLand`).
        //     Position-checked, not merely zone-checked — the permission names
        //     the top card, and the rest of the library stays hidden (CR
        //     400.2).
        const isPlayableLandSource =
            player.hand.some((c) => c.id === card.id) ||
            (player.graveyard.some((c) => c.id === card.id) &&
                graveyardLandPlayPermitted(state, player, card)) ||
            isPlayableLibraryTopLand(state, player, card.id) ||
            // CR 400.11b / 116.2a — a land the player owns outside the game,
            // while they hold an outside-game play permission ("play"
            // includes lands); the drop count and timing below apply as for
            // any other land play (CR 305.2b).
            findOutsideGamePlayable(state, player, card.id) !== undefined ||
            (((exileGrantPermitted(state, card, casterId) &&
                card.castableFromExileIncludesLand === true) ||
                // CR 607.2b / 305.1 — "you may PLAY cards exiled with this":
                // a linked land is played under the same drop and timing.
                linkedExilePlayGrant(state, card, casterId) !== undefined) &&
                state.players.some((p) =>
                    p.exile.some((c) => c.id === card.id)
                ));
        if (isPlayableLandSource) {
            // Worms of the Earth (CR 614) — "Players can't play lands." While the
            // land-play lock is active, playing a land is illegal regardless of
            // timing or remaining land drops. Suppressing the "play" action here
            // also blocks the server path: `assertLegalAction` rejects the
            // `playCard` mutation when "play" is absent.
            //
            // CR 305.2 / 307.1 (issue #3280) — the drop count, the extra drops
            // and the sorcery window are all facts about the CASTER, never
            // about the zone owner. Under a CROSS-PLAYER land-inclusive exile
            // grant (Dauthi Voidwalker's opponent-exile land) the two differ,
            // and reading `player` here answered about the wrong seat: the
            // projection calls this with `player` = the exile's owner and
            // `casterId` = the grant holder, so a caster who had already spent
            // their land drop still got `"play"` projected while
            // `assertLegalAction`'s own call (`player` = the caster) returned
            // `none` — same function, two subjects, two answers, and an
            // enabled CTA whose click threw.
            //
            // The `player.hand` / `player.graveyard` / library-position scans
            // above keep reading `player`: those genuinely ask "whose zone is
            // this card in". The two PERMISSION legs beside them
            // (`canPlayLandsFromGraveyard`, `isPlayableLibraryTopLand`) are
            // subject-bearing questions like this one and would move too — but
            // no call site passes a `casterId` differing from `player` for a
            // graveyard or library card (only the two exile projections do,
            // and the exile leg below is already caster-keyed), so moving them
            // would be an untestable change. Left, and named here so the next
            // cross-player permission does not have to rediscover them.
            const landsPlayed = caster.landsPlayedThisTurn ?? 0;
            const maxDrops = getLandDropLimit(state, caster);
            if (
                !landPlayLockActive(state) &&
                // CR 305.1 / 101.2 (issue #2145) — a per-player "can't play
                // lands" restriction, its own conjunct: NOT folded into
                // `maxDrops`, because an allowance a later Exploration can
                // raise is not a "can't".
                !state.cannotPlayLandsThisTurn?.includes(caster.id) &&
                isSorceryTimingFor(state, caster.id) &&
                landsPlayed < maxDrops
            ) {
                actions.push("play");
            }
        }
    }

    // CR 702.34 — a card in the player's OWN graveyard that currently has a
    // Flashback cost (printed or granted) is castable from there for that cost:
    // same timing/phase gates as a hand cast, but affordability is checked
    // against the flashback cost.
    //
    // `!hasEscape` is what orders this against the ESCAPE branch below, in the
    // SAME precedence `castRawManaCost` / `graveyardCastStackFlags` /
    // `graveyardCastMechanism` use (CR 702.138 escape beats CR 702.34
    // flashback). A card can carry BOTH — Underworld Breach grants escape to
    // every nonland card in its controller's graveyard, Lava Dart included —
    // and without this the gate priced a Breach-granted escape cast against the
    // FLASHBACK cost and demanded the flashback's "Sacrifice a Mountain", while
    // every cost site downstream priced the escape cost. That refused the cast
    // outright on a board with no Mountain, and mispriced it on one with (issue
    // #2980). The old comment here claimed "a graveyard card is never castable
    // any other way", which the escape branch below already contradicted.
    const isFlashbackCast =
        !types.includes("Land") &&
        player.graveyard.some((c) => c.id === card.id) &&
        hasFlashback(card) &&
        !hasEscape(state, card);
    if (isFlashbackCast) {
        // CR 702.34a — the mana portion may be absent (Lava Dart pays only a
        // sacrifice); an empty cost is always affordable.
        const flashbackMana = getFlashbackCost(card) ?? {};
        if (
            passesCastPhaseRestriction(state, card) &&
            // CR 702.34a / 118.5 — the flashback-only non-mana cost (sacrifice a
            // matching permanent / exile a matching card from hand) must itself
            // be payable, or the flashback cast can't be announced.
            hasPayableFlashbackAdditionalCost(
                state,
                player,
                getFlashbackAdditionalCost(card),
                card.id
            ) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                // CR 702.34a / 709.4b — the flashback cost is stated by an
                // ability that functions in the GRAVEYARD, where a split card's
                // characteristics are "those of its two halves combined". It is
                // the same cost whichever half is announced.
                cost: () => flashbackMana,
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.180a — a card in the player's OWN graveyard with a harmonize cost
    // is castable from there for that cost, reduced by the power of the
    // creature it may tap: the gate prices the LARGEST reduction any untapped
    // creature the caster controls buys, applied after the cost modifiers, the
    // commit's position (CR 601.2f). Same timing gates as a hand cast.
    // Flashback and escape answer first (`graveyardCastMechanism`'s order).
    const isHarmonizeCast =
        !types.includes("Land") &&
        player.graveyard.some((c) => c.id === card.id) &&
        hasHarmonize(card) &&
        !hasEscape(state, card);
    if (isHarmonizeCast) {
        if (
            passesCastPhaseRestriction(state, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                cost: () => getHarmonizeCost(card) ?? {},
                costOpts: {
                    extraReductionGeneric: largestHarmonizeReduction(
                        state,
                        caster
                    ),
                },
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.138 — a card in the player's OWN graveyard that currently has an
    // ESCAPE cost (printed — Uro/Phlage/Nethergoyf — or granted by Underworld
    // Breach) is castable from there for that cost. Same timing/phase gates as a
    // hand cast; affordability is checked against the escape mana cost AND the
    // ability to pay the "exile N other cards from your graveyard" additional
    // cost (CR 702.138a).
    const isEscapeCast =
        player.graveyard.some((c) => c.id === card.id) &&
        hasEscape(state, card);
    if (isEscapeCast) {
        if (
            passesCastPhaseRestriction(state, card) &&
            hasPayableEscapeExileCost(state, player, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                // CR 702.138a / 709.4b — escape is "a static ability that
                // functions while the card is in a graveyard", so its cost —
                // printed, or Underworld Breach's "equal to that card's mana
                // cost" — is read where CR 709.4 combines the two halves. The
                // same cost whichever half is announced.
                cost: () => getEscapeManaCost(state, card) ?? {},
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.187b/c — a nonland card in the player's OWN graveyard that they
    // discarded this turn, with mayhem: castable for its mayhem cost, or for
    // its mana cost under costless mayhem. "Timing rules still apply": the
    // same timing gates as a hand cast. After escape (`graveyardCastMechanism`'s
    // order: Underworld Breach's escape claims the card first).
    const mayhem =
        !types.includes("Land") &&
        card.castUnderGraveyardPermission !== true &&
        player.graveyard.some((c) => c.id === card.id)
            ? liveMayhem(state, card, casterId)
            : undefined;
    if (mayhem) {
        const mayhemCost = mayhem.cost;
        if (
            passesCastPhaseRestriction(state, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                // CR 118.9a — "Mayhem [cost]" is an alternative cost, so the
                // card's own alternative costs close; costless mayhem pays
                // "its mana cost" and leaves them open.
                ...(mayhemCost === undefined
                    ? { ownAlternativeCosts: true }
                    : {}),
                cost: (subject) =>
                    mayhemCost ?? getInstanceManaCost(subject) ?? {},
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.51 / 601.3 (issue #1338, Hogaak) — a NON-LAND card in the player's
    // OWN graveyard whose definition declares `castableFromOwnGraveyard` ("You
    // may cast this card from your graveyard") is castable from there for its
    // normal printed cost (paid, for Hogaak, entirely via convoke + delve — the
    // `canPotentiallyPayCost` probe already folds those pseudo-sources in).
    // Reached only when the card has neither Flashback nor Escape (those return
    // above). Mirrors the broad-permission branch above.
    //
    // CR 118.9b — the SCOPED form (Detective's Phoenix: "using its
    // bestow ability") licenses ONE announcement, its required alternative
    // cost, priced at that cost's own mana and gated on that cost being
    // payable (its non-mana legs, CR 701.59b collect evidence, and the bestow
    // host gate) through the same `castOptionAlternativeCosts` list the picker
    // offers. When a broad permission also covers the card, the cast is that
    // permission's (`requiredGraveyardAlternativeCostId` answers `undefined`)
    // and the branch below claims it with the printed cost available.
    const inOwnGraveyard = player.graveyard.some((c) => c.id === card.id);
    // CR 702.178a — read through the one reader, which drops a permission
    // gated behind max speed while the owner lacks it.
    const intrinsicScope = intrinsicGraveyardCastScope(player, card);
    const requiredAltCostId =
        inOwnGraveyard && intrinsicScope && intrinsicScope !== true
            ? requiredGraveyardAlternativeCostId(state, player, card, casterId)
            : undefined;
    const isIntrinsicGraveyardCast =
        inOwnGraveyard &&
        !types.includes("Land") &&
        // CR 601.2b — announced under a graveyard play permission instead.
        card.castUnderGraveyardPermission !== true &&
        (intrinsicScope === true || requiredAltCostId !== undefined);
    if (isIntrinsicGraveyardCast) {
        const requiredAltCost =
            requiredAltCostId === undefined
                ? undefined
                : castOptionAlternativeCosts(
                      state,
                      caster,
                      card,
                      "graveyard"
                  ).find((a) => a.id === requiredAltCostId);
        if (
            passesCastPhaseRestriction(state, card) &&
            (requiredAltCostId === undefined ||
                requiredAltCost !== undefined) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                ...(requiredAltCostId !== undefined
                    ? { announcements: [requiredAltCostId] }
                    : // CR 118.9a (issue #12195) — the unscoped permission pays
                      // "its mana cost", so the card's own alternative costs
                      // stay open; the SCOPED one IS an alternative cost.
                      { ownAlternativeCosts: true }),
                // CR 709.3a — as above: the printed cost of the announced half.
                // CR 118.9b — or the required alternative cost's own mana.
                cost: (subject) =>
                    requiredAltCost
                        ? (requiredAltCost.mana ?? {})
                        : getInstanceManaCost(subject),
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 601.3 / 118.9 (issue #1344) — a NON-LAND card in the
    // player's OWN graveyard tagged with a per-card cast grant (Malcolm,
    // Alluring Scoundrel: "you may cast the discarded card without paying
    // its mana cost") is castable from there — for FREE when
    // `castFromGraveyardWithoutPayingManaCost` rides the grant, else for its
    // normal printed cost (no shipped card uses the permission-only shape
    // yet, but the branch mirrors `grantCastFromExile`'s dual usage for
    // free). Distinct from the BROAD `isPermissionCast` branch above — this
    // is a SPECIFIC-CARD grant (`grantCastFromGraveyard`), only reached when
    // neither Flashback, Escape, nor the broad permission already claimed
    // this card (those branches return first). Always same-player — a
    // graveyard grant has no cross-player shape (`castZoneOwner`'s doc,
    // `convex/gre/activation.ts`), so `casterId` (defaulting to `player.id`) is
    // checked directly against the grant. This branch fully owns the "cast"
    // decision for the granted card, exactly like the exile equivalent
    // (`isFreeExileCast`) below.
    const isGraveyardGrantCast =
        !types.includes("Land") &&
        player.graveyard.some((c) => c.id === card.id) &&
        card.castableFromGraveyardBy === casterId;
    if (isGraveyardGrantCast) {
        if (
            passesCastPhaseRestriction(state, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                // CR 118.9 / 709.3a — free when the grant waives the mana
                // cost, else the printed cost of the announced half.
                cost: (subject) =>
                    card.castFromGraveyardWithoutPayingManaCost
                        ? {}
                        : getInstanceManaCost(subject),
                // CR 118.9a (issue #12195) — a grant WITHOUT the waiver pays
                // "its mana cost" and is no alternative cost; the waiver is
                // one, and may not combine with the card's own.
                ownAlternativeCosts:
                    card.castFromGraveyardWithoutPayingManaCost !== true,
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 601.3 (ADR 0093, issue #2244) — a NON-LAND card in the player's OWN
    // graveyard, while a live graveyard play permission covers casting it
    // (Yawgmoth's Will, Lurrus of the Dream-Den, …), is castable from there
    // for its normal printed mana cost. Only reached when the card has none
    // of Flashback, Escape, a per-card grant or an intrinsic permission (those
    // branches above return first) — the same precedence as
    // `graveyardCastMechanism`, so a card another mechanism already permits
    // never spends a once-per-turn use. Every gate the permission carries
    // (own turn, once per turn, card types, mana value) is applied inside the
    // resolver; the timing check below is ONLY the flash-vs-sorcery split of
    // the card's normal timing permissions, never a substitute for the
    // own-turn gate. A LAND is handled by the "play" branch instead.
    const isPermissionCast =
        player.graveyard.some((c) => c.id === card.id) &&
        canCastFromGraveyardByPermission(state, player, card);
    if (isPermissionCast) {
        if (
            passesCastPhaseRestriction(state, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                announcements: anyFaceCastAnnouncements(card),
                // CR 709.3a — the permission pays "its mana cost", and the
                // spell it puts on the stack is the announced HALF; an
                // Adventure or a face-down cast pays its own.
                cost: (subject, alternativeCostId) =>
                    faceOptionManaCost(card, alternativeCostId) ??
                    getInstanceManaCost(subject),
                alsoLegal: (_subject, alternativeCostId) =>
                    graveyardCastAllows(state, player, card, {
                        alternativeCostId,
                    }),
                // CR 118.9a (issue #12195) — no alternative cost of its own.
                ownAlternativeCosts: true,
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.81 — a card in the player's OWN graveyard that currently has
    // RETRACE (printed, or granted by a battlefield permanent or by Wrenn and
    // Six's emblem) is castable from there for its NORMAL printed mana cost
    // PLUS the retrace additional cost, "discard a land card" (CR 702.81a).
    // Deliberately the LAST graveyard branch: every mechanism above is cheaper
    // for the caster (Flashback/Escape replace the mana cost, the permissions
    // add no cost at all), so a card that qualifies for more than one prefers
    // the other and never pays a land it did not have to. `hasRetrace` itself
    // carries each grant's own card-type / "during your turn" restrictions, so
    // this call site needs no filter of its own.
    const isRetraceCast =
        player.graveyard.some((c) => c.id === card.id) &&
        hasRetrace(state, card);
    if (isRetraceCast) {
        if (
            // CR 601.2b — or under a graveyard play permission that charges a
            // cost of its own, at the caster's choice.
            graveyardPermissionCastLegal(state, player, card) ||
            (passesCastPhaseRestriction(state, card) &&
                // CR 702.81a / 601.2f — the additional cost must itself be payable,
                // or the retrace cast can't be announced.
                canPayRetraceDiscard(player, card.id) &&
                anyCastAnnouncementLegal(state, caster, card, {
                    timingZone: "graveyard",
                    // CR 702.81a / 709.3a — retrace ADDS the discard to "its other
                    // costs" instead of replacing the mana cost, so the mana is the
                    // spell's own: the announced half's printed cost.
                    cost: (subject) => getInstanceManaCost(subject),
                    // CR 702.81a / 118.9a (issue #12195) — retrace is a permission
                    // plus an ADDITIONAL cost, never an alternative cost, so the
                    // card's own alternative cost stays available (CR 118.9d: the
                    // discard applies on top of it).
                    ownAlternativeCosts: true,
                }))
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.133a — a card in the player's OWN graveyard with JUMP-START is
    // castable for its printed mana cost plus discarding a card. Last for the
    // same reason as retrace: every mechanism above costs the caster less.
    if (player.graveyard.some((c) => c.id === card.id) && hasJumpStart(card)) {
        if (
            passesCastPhaseRestriction(state, card) &&
            canPayJumpStartDiscard(player, card.id) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "graveyard",
                cost: (subject) => getInstanceManaCost(subject),
                // CR 702.133a / 118.9a (issue #12195) — jump-start adds a
                // discard, it does not replace the cost.
                ownAlternativeCosts: true,
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 702.35a — a card in the player's OWN exile that was discarded via
    // Madness is castable from there for its madness cost. The madness cast
    // window is instant-speed (the reflexive trigger can resolve on any player's
    // turn), so no sorcery-timing/phase gate applies; affordability is checked
    // against the madness cost (`Madness {0}` is the empty, always-affordable
    // cost). This branch fully owns the "cast" decision for the exiled card.
    const isMadnessCast =
        !types.includes("Land") &&
        player.exile.some((c) => c.id === card.id) &&
        isMadnessCastable(card, player.id);
    if (isMadnessCast) {
        const madnessMana = getMadnessCost(card) ?? {};
        if (
            anyCastAnnouncementLegal(state, caster, card, {
                // No `timingZone`: the madness window is instant-speed (CR
                // 702.35a — the reflexive trigger resolves on any player's
                // turn), exactly as this branch has always been.
                //
                // CR 702.35a / 709.4b — the madness cost is printed on the card
                // and read where CR 709.4 combines the halves, so it is the
                // same cost whichever half is announced.
                cost: () => madnessMana,
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    // CR 601.3 (issue #1156) — a card in an exile zone (this player's OWN, or
    // — for a cross-player grant like Dauthi Voidwalker — the CASTER's
    // opponent's, `casterId` disambiguating) tagged with the free-cast waiver
    // (`SpellContext.grantCastFromExile`'s `withoutPayingManaCost` option) is
    // castable from there for FREE: its printed mana cost is waived entirely,
    // mirroring `castRawManaCost`'s matching branch (`convex/game.ts`) that
    // actually deducts (or rather doesn't) the cost at commit. Same timing /
    // phase / target / prohibition gates as an ordinary cast, and the SAME
    // affordability probe: `costOverride: {}` is the waived mana cost, NOT a
    // short-circuit. CR 118.6a names the waiver an alternative cost and CR
    // 118.9d applies every increase onto an alternative cost, which is exactly
    // what `announceCast` does — it folds the board's cost modifiers onto the
    // `{}` `castRawManaCost` returned, and an increase added to an empty cost
    // is not empty. So a free cast under Thalia owes {1}, and probing an
    // unmodified `{}` here offered a cast that then parked unpayable in
    // `pendingCast` with no exit but abort-announce-re-enumerate (issue
    // #2981). The fold now lives inside `canPotentiallyPayCost` for every
    // branch, so this call site reads unchanged and is right anyway.
    // This branch fully owns the "cast" decision for the exiled card, exactly
    // like the Madness branch above.
    //
    // CR 601.3 / 601.2b — a card may be cast under EITHER open permission
    // (`exileCastRoutes`), so a route that cannot be used leaves the decision
    // to the other one.
    const exileRoutes = types.includes("Land")
        ? []
        : exileCastRoutes(state, card, caster.id);
    const linkedExilePlay = linkedExilePlayGrant(state, card, caster.id);
    const exileRouteOfPrice = (price: ExileCastRoutePrice) =>
        exileRoutes.some(
            (route) => exileRoutePrice(card, route, linkedExilePlay) === price
        );
    const isFreeExileCast =
        !types.includes("Land") &&
        (exileRoutes.length === 0
            ? card.castFromExileWithoutPayingManaCost === true
            : // CR 702.170d — a plotted card's cast is free in the same sense.
              exileRouteOfPrice("free"));
    if (isFreeExileCast) {
        if (
            passesCastPhaseRestriction(state, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                // CR 702.88a — a rebound recast runs no timing gate: it is
                // made as its window resolves (CR 608.2g), like madness.
                timingZone: isReboundRecast(card, caster.id)
                    ? undefined
                    : "exile",
                // CR 118.6a — the mana cost is waived entirely, for either
                // half. `{}` is the waived cost, never a short-circuit: cost
                // increases still fold onto it inside `canPotentiallyPayCost`.
                cost: () => ({}),
            })
        ) {
            actions.push("cast");
            return actions;
        }
        if (
            exileRoutes.every(
                (r) => exileRoutePrice(card, r, linkedExilePlay) === "free"
            )
        ) {
            return actions;
        }
    }

    // CR 702.143a — a FORETOLD card in this player's own exile, cast "after
    // the current turn has ended" (`exileCastRoutes`) for its foretell cost
    // "rather than paying that spell's mana cost". The timing is the card's
    // own: only the special action is restricted to its player's turn, so a
    // foretold instant is castable in the opponent's turn (`timingZone:
    // "exile"` runs the ordinary per-type gate). This branch owns the "cast"
    // decision unless a grant also licenses a cast for the printed cost.
    const foretoldCost = getForetellCost(card);
    if (foretoldCost !== undefined && exileRoutes.includes("foretell")) {
        if (
            passesCastPhaseRestriction(state, card) &&
            hasPayableAdditionalCost(caster, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "exile",
                // CR 702.143a — the foretell cost is printed on the card (or
                // given by an effect, CR 702.143d), the same cost whichever
                // half is announced, like madness.
                cost: () => foretoldCost,
            })
        ) {
            actions.push("cast");
            return actions;
        }
        if (!exileRouteOfPrice("printed")) return actions;
    }

    // CR 607.2b / 118.9 / 119.4 — a card exiled with a permanent whose linked
    // permission has the cast "pay life equal to its mana value rather than
    // pay its mana cost" (Valgavoth, Terror Eater): the mana half is `{}` (cost
    // increases still fold onto it), and the life is the ANNOUNCED spell's mana
    // value (CR 709.3b), payable only while the caster's life covers it.
    if (exileRouteOfPrice("life") && linkedExilePlay !== undefined) {
        if (
            passesCastPhaseRestriction(state, card) &&
            hasPayableAdditionalCost(caster, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "exile",
                // An Adventure may ride a permission that replaces the mana
                // cost — "Casting a card as an Adventure isn't casting it for
                // an alternative cost" (Gatherer ruling, 2019-10-04) — and
                // pays its own mana value in life.
                announcements: [
                    ...nonHandCastAnnouncements(
                        card,
                        modalBackCastLicensed(
                            state,
                            caster,
                            card,
                            "exile",
                            caster.id
                        )
                    ),
                    ...(adventureCastOptionFor(card)
                        ? [adventureCastOptionFor(card)!.id]
                        : []),
                ],
                cost: () => ({}),
                alsoLegal: (subject) =>
                    caster.life >= manaValue(getInstanceManaCost(subject)),
            })
        ) {
            actions.push("cast");
            return actions;
        }
        if (!exileRouteOfPrice("printed")) return actions;
    }

    // CR 118.9 — a grant stating its own price ("by paying {2} rather than
    // paying its mana cost", CR 701.65a): the same gates at the stated cost,
    // whichever half is announced, so an {8} card under it asks for {2}.
    const grantedAlternativeCost = card.castFromExileAlternativeCost;
    if (grantedAlternativeCost !== undefined && exileRoutes.includes("grant")) {
        if (
            passesCastPhaseRestriction(state, card) &&
            hasPayableAdditionalCost(caster, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "exile",
                cost: () => grantedAlternativeCost,
            })
        ) {
            actions.push("cast");
            return actions;
        }
        if (!exileRouteOfPrice("printed")) return actions;
    }

    // CR 601.3 / 118.9-analog / 119.4 (issue #2398, Bolas's Citadel) —
    // the NONLAND card on TOP of the player's own library, while the player
    // holds the player-wide cast-from-top permission
    // (`isCastableLibraryTopSpell`, position-strict at index 0: the rest of
    // the library stays hidden, CR 400.2). The land half of the same Oracle
    // sentence is handled by the land branch above
    // (`isPlayableLibraryTopLand`) — CR 305.9, a land is played, never cast.
    // This branch fully owns the "cast" decision for the top card, exactly
    // like the graveyard/exile branches above: same timing / phase / target /
    // prohibition gates, with affordability judged against whatever the
    // permission says the cast pays — life equal to the card's mana value
    // (CR 119.4, `libraryTopCastLifeCost`) when the grant replaces the mana
    // cost, else the printed mana cost.
    // CR 400.11b — a NONLAND card the player owns outside the game, while
    // they hold an outside-game play permission. The permission changes
    // neither timing nor cost: the cast pays the card's mana cost under the
    // normal timing gate, judged per announcement like every non-hand branch
    // (`anyCastAnnouncementLegal`). Owns the "cast" decision for a pool card
    // and returns, so the hand branch below never sees one.
    //
    // A pool card WITHOUT the permission is no play at all: returned here too,
    // fail-closed, so the zone-blind hand fallback below never offers it a
    // cast.
    if (outsideGamePool(player).some((c) => c.id === card.id)) {
        if (
            !types.includes("Land") &&
            findOutsideGamePlayable(state, player, card.id) !== undefined &&
            passesCastPhaseRestriction(state, card) &&
            hasPayableAdditionalCost(player, card) &&
            anyCastAnnouncementLegal(state, caster, card, {
                timingZone: "outsideGame",
                cost: (subject) => getInstanceManaCost(subject),
                costOpts: flashSurchargeRequired(state, caster.id, card)
                    ? { extraMana: flashSurchargeOf(card) }
                    : {},
            })
        ) {
            actions.push("cast");
        }
        return actions;
    }

    const isLibraryTopCast = isCastableLibraryTopSpell(state, player, card.id);
    if (isLibraryTopCast) {
        // CR 601.3c (issue #2146) — the conditional-flash SURCHARGE, when
        // this cast is only legal inside that permission: `announceCast` folds
        // it onto whatever cost the permission leaves the cast owing, so
        // affordability must be judged with it. (The other mandatory addition,
        // the board's cost modifiers, is folded unconditionally inside
        // `canPotentiallyPayCost` since issue #2981 and no longer needs a flag
        // here.) Judging affordability without them (issue #2398 review round
        // 1, finding 4) offers a cast that then parks unpayable in
        // `pendingCast` the moment a `costIncrease` static (Thorn Elemental's
        // shape — inv/*.ts, fem/black.cards.ts, lea/black.cards.ts, wth/white.cards.ts) is on
        // the board. Shared by BOTH branches below, exactly as the plain
        // hand-cast branch does it.
        const mandatoryCostOpts = {
            ...(flashSurchargeRequired(state, player.id, card)
                ? { extraMana: flashSurchargeOf(card) }
                : {}),
        };
        // CR 601.3e (issue #7205) — which grant licenses the cast, and so
        // whether it replaces the mana cost, is asked per ANNOUNCEMENT: a
        // filtered permission may cover one split half and not the other.
        //
        // CR 601.2b (issue #7525) — and per PERMISSION CHOICE: the caster may
        // decline a grant's mana-cost replacement and cast under one that keeps
        // the mana cost, so the card is castable when EITHER choice is.
        const replacesManaCost = (
            altCostId: string | undefined,
            decline: true | undefined
        ) =>
            libraryTopCastGrant(state, player, card, altCostId, decline)
                ?.manaCostReplacement === "life-equal-to-mana-value";
        const legalUnder = (decline: true | undefined) =>
            passesCastPhaseRestriction(state, card) &&
            // CR 118.8 / 601.2f — a spell whose additional cost is "sacrifice /
            // exile a permanent matching a filter" (Natural Order) is
            // unannounceable with no legal permanent to pay it. Every other
            // cast branch that can reach `buildAdditionalCostPicker`'s
            // zero-candidate throw gates on this; the library zone is no
            // different (issue #2398 review round 1, finding 4).
            hasPayableAdditionalCost(player, card) &&
            anyCastAnnouncementLegal(state, player, card, {
                timingZone: "library",
                // CR 601.3e (issue #7526) — the Adventure and the face-down
                // morph cast too: each is judged against its own subject.
                announcements: anyFaceCastAnnouncements(card),
                // CR 118.9-analog — when the permission REPLACES the mana cost
                // the probe runs against `{}` (exactly what `castRawManaCost`
                // returns), because a cost INCREASE and the flash surcharge
                // still apply on top of that empty cost at the real payment
                // site. Otherwise the cast pays "its mana cost", which CR
                // 709.3a makes the announced HALF's — or, for an Adventure
                // (CR 716.3a) or a morph cast (CR 702.37c — "pay {3} rather
                // than pay its mana cost"), the option's own cost.
                cost: (subject, altCostId) =>
                    replacesManaCost(altCostId, decline)
                        ? {}
                        : (faceOptionManaCost(card, altCostId) ??
                          getInstanceManaCost(subject)),
                costOpts: mandatoryCostOpts,
                // CR 119.4 — a player may pay life only while their life total
                // is at least the amount. Paying down to exactly 0 is legal
                // (SBAs then end the game); paying below it is not.
                //
                // CR 709.3b / 709.4b (issue #3344) — and the amount is the
                // ANNOUNCED HALF's mana value: Bolas's Citadel charges "life
                // equal to its mana value", "it" is the spell, and "if you cast
                // Assault, the resulting spell is a red spell with a mana value
                // of 1." So Life // Death off the top costs 1 life for Life and
                // 2 for Death, never the summed 3. `libraryTopCastLifeCost` is
                // the single authority the wire affordance, the Bot and all
                // three commit sites read, so none of them can charge another
                // number.
                //
                // CR 601.3e (issue #7205) — and an announcement no grant covers
                // (a filtered permission's uncovered half) is no cast at all;
                // nor, CR 601.2b, a morph cast riding a grant that already
                // replaces the mana cost.
                alsoLegal: (_subject, altCostId) =>
                    libraryTopAnnouncementLicensed(
                        state,
                        player,
                        card,
                        altCostId,
                        decline
                    ) &&
                    (!replacesManaCost(altCostId, decline) ||
                        player.life >=
                            libraryTopCastLifeCost(
                                state,
                                player,
                                card,
                                altCostId,
                                decline
                            )),
            });
        if (legalUnder(undefined) || legalUnder(true)) {
            actions.push("cast");
        }
        return actions;
    }

    // "Cast" is for all non-land cards
    if (!types.includes("Land")) {
        // Per-player timing (CR 601.3a/e): instant-speed / flash-granted →
        // anytime with priority; sorcery-speed → main phase, empty stack,
        // active player has priority; a sorcery-speed LOCK (Teferi's static)
        // forces the latter even for instants. See `castTimingBaseLegal`.
        const baseLegal = castTimingBaseLegal(state, caster.id, card);
        const cardDef =
            tryGetDefinition((card.card as { id?: string }).id ?? "") ??
            undefined;
        // CR 716.3 / 709.3 — the INDEPENDENT cast options: the ones that are a
        // different SPELL rather than a different price for the printed one,
        // so each is judged entirely against its own half (`castSubjectView`)
        // and none of them lends legality to another. An Instant printed on a
        // creature card is castable at instant speed (timing), for the half's
        // own cost (affordability), and only when the half's own targets exist
        // (CR 601.2c).
        //
        // Evaluated in full HERE rather than folded into the printed
        // disjunction below because the halves must not lend each other
        // legality: a Brazen Borrower whose creature half is affordable must
        // not make Petty Theft castable into an empty board, and Wax having a
        // legal creature must not make Wane castable with no enchantment on
        // the table. What they DO share is the whole-card gates — a cast
        // prohibition (CR 601.3a) and a phase restriction apply to the card,
        // not to a face.
        //
        // ONE list rather than a conjunction per mechanic: split (two options)
        // and Adventure (one) ask exactly the same three questions of exactly
        // the same seam, and the day a third such mode ships it joins the list
        // instead of adding a fourth `…CastLegal` local nobody remembers to
        // OR in.
        //
        // CR 709.3 / 118.9 — a split half cast free under a board permission
        // is one more such option: the half's own timing and targets, no mana
        // (`castPermissionAltCosts` offers it only for a card with no printed
        // cast, where the bare permission has nothing to apply to).
        const independentAlts = independentCastOptionsFor(card).concat(
            offersPrintedCast(cardDef)
                ? []
                : castPermissionAltCosts(state, caster.id, card)
        );
        const independentCastLegal = independentAlts.some(
            (alt) =>
                castTimingBaseLegal(state, caster.id, card, "hand", alt.id) &&
                canPotentiallyPayCost(
                    caster,
                    castSubjectView(card, alt.id),
                    alt.mana ?? {},
                    state
                ) &&
                hasEnoughLegalTargets(
                    state,
                    caster,
                    castSubjectView(card, alt.id)
                ) &&
                // CR 601.3a / 709.3b / 716.3b — the prohibition scan reads
                // the announced SUBJECT, not the card. A cast restriction
                // keyed on a NAME (Meddling Mage) or on a card TYPE (Brand of
                // Ill Omen) is a statement about the SPELL, and the spell an
                // independent option puts on the stack is the half: "while on
                // the stack, only the characteristics of the half being cast
                // exist." Naming "Wane" must lock Wane and leave Wax
                // castable, and naming "Petty Theft" must lock the Adventure
                // and leave the 3/1 creature castable — asking the parent
                // locked neither.
                castProhibitionReason(
                    caster.id,
                    castSubjectView(card, alt.id),
                    state
                ) === undefined
        );
        // The PRINTED cast's own conjunction, unchanged. The independent
        // options are OR'd in below, never folded into it.
        //
        // CR 709.3 — `offersPrintedCast` is false for exactly one shape, a
        // SPLIT card: "a player chooses which half of a split card they are
        // casting BEFORE putting it onto the stack", so no cast ever puts the
        // combined object on the stack and its 709.4b summed cost is a
        // characteristic in a zone, never a price anyone pays. Without this
        // leg a Wax // Wane in hand would offer a {G}{W} cast that resolves to
        // neither half.
        const printedCastLegal =
            offersPrintedCast(cardDef) &&
            baseLegal &&
            passesCastPhaseRestriction(state, card) &&
            // CR 601.3a — a player-scoped cast-type restriction (Brand of Ill
            // Omen: "Enchanted creature's controller can't cast creature
            // spells") forbids the cast outright. Scanned across both
            // battlefields; suppressing "cast" here also blocks the server
            // path, since `assertLegalAction` rejects the cast mutation when
            // "cast" is absent.
            castProhibitionReason(caster.id, card, state) === undefined &&
            // CR 118.9 — the mana cost is payable, OR the caster can afford an
            // ALTERNATIVE cost that replaces the mana cost entirely: a pure
            // non-mana give-up (Gush/Thwart return Islands, Fireblast
            // sacrifices Mountains — `alt.mana` absent, `?? {}` is always
            // affordable) OR a DIFFERENT mana amount (CR 702.109 Dash — `.some`
            // re-checks each offered variant's `mana` leg through the SAME
            // solver the printed cost uses, so a dash-cost creature is castable
            // even when its printed cost is not). CR 118.9d / 601.2f
            // (issue #2970) — BOTH branches fold cost modifiers: "any
            // additional costs, cost increases, and cost reductions that affect
            // that spell are applied to that alternative cost." The fold is
            // unconditional inside `canPotentiallyPayCost`, so this gate and
            // the `announceCast` payment price the same modified number — they
            // move together or not at all.
            (canPotentiallyPayCost(caster, card, undefined, state, {
                // CR 601.3c (issue #2146) — when this cast can only happen
                // under the conditional-flash permission, its surcharge is
                // MANDATORY, so affordability must be judged against the
                // surcharged total. Undefined (a no-op) for every other card
                // and for the same card inside its caster's sorcery window.
                ...(flashSurchargeRequired(state, caster.id, card)
                    ? { extraMana: flashSurchargeOf(card) }
                    : {}),
            }) ||
                castOptionAlternativeCosts(state, caster, card)
                    // CR 716.3a (ADR 0120 §4) — an option whose SUBJECT is not
                    // this card is not an alternative price for THIS spell; it
                    // is a different spell, with its own timing and its own
                    // targets, and it gets its own conjunction above. Without
                    // this filter an affordable Petty Theft made the 3/1
                    // creature castable for a cost the caster cannot pay, on a
                    // board where the Adventure has no legal target.
                    //
                    // Derived from the census rather than named per mode:
                    // `subject` is the identity for every option that casts the
                    // printed card (morph included — its face-down view is a
                    // characteristics view, not a different definition), so
                    // this drops exactly the ones that do not.
                    .filter(
                        (alt) =>
                            castSubjectDefinition(
                                tryGetDefinition(
                                    (card.card as { id?: string }).id ?? ""
                                ) ?? undefined,
                                alt.id
                            )?.id === (card.card as { id?: string }).id
                    )
                    .some((alt) =>
                        canPotentiallyPayCost(
                            caster,
                            // CR 702.37c / 707.2 (issue #2970 review) — a MORPH
                            // variant is cast as "a 2/2 creature with no text, no
                            // name, no subtypes, and no mana cost", and CR 716.3a
                            // says the same of an ADVENTURE, so the modifiers
                            // folded below (and any characteristic-keyed mana
                            // restriction the solver reads) must be judged
                            // against the ANNOUNCED subject's characteristics.
                            // `castSubjectView` is the one seam that answers
                            // that for every mode; while each site carried its
                            // own morph-only ternary the three disagreed the
                            // moment a second mode needed a view (PR #3302
                            // review finding 1). Identity to the real card is
                            // unchanged — the view is a spread, so the instance
                            // id and any object-scoped exile tax ride along.
                            castSubjectView(card, alt.id),
                            alt.mana ?? {},
                            state,
                            {
                                // CR 601.3c / 601.2f — the surcharge buys the
                                // TIMING, not the spell, so it joins an
                                // alternative cost the same way it joins a
                                // printed one; `announceCast`'s alt branch folds
                                // it just above the modifiers. Inert today (no
                                // shipped card carries both `alternativeCosts`
                                // and `flashSurcharge`) — here so
                                // the gate can never price a cast the commit path
                                // prices differently.
                                ...(flashSurchargeRequired(
                                    state,
                                    caster.id,
                                    card
                                )
                                    ? { extraMana: flashSurchargeOf(card) }
                                    : {}),
                                // CR 702.119a — an emerge cast is affordable
                                // when SOME victim's reduction makes it so;
                                // the reduction grows with the victim's mana
                                // value, so the largest one decides.
                                ...(isEmergeAlternativeCost(
                                    tryGetDefinition(
                                        (card.card as { id?: string }).id ?? ""
                                    ) ?? undefined,
                                    alt
                                )
                                    ? {
                                          extraReductionGeneric:
                                              largestEmergeReduction(
                                                  caster,
                                                  alt
                                              ),
                                      }
                                    : {}),
                            }
                        )
                    )) &&
            hasEnoughLegalTargets(state, caster, card) &&
            hasPayableAdditionalCost(caster, card, state);
        if (
            (printedCastLegal || independentCastLegal) &&
            // CR 601.3a / CR 716.2c — the whole-card gates, shared by both
            // options: a phase restriction and an additional cost are stated
            // about the CARD, and one card is one card. `printedCastLegal`
            // already carries them; re-asserting them here is what keeps the
            // independent legs from bypassing them, and they are idempotent.
            //
            // The cast PROHIBITION is deliberately NOT among them any more: it
            // is a statement about the SPELL, so each leg now asks it of its
            // own subject (see the independent leg above). Re-asserting it
            // here would put the parent's combined name and type line back in
            // front of every half.
            passesCastPhaseRestriction(state, card) &&
            hasPayableAdditionalCost(caster, card, state)
        ) {
            actions.push("cast");
        }
    }

    return actions;
}

/** CR 118.8 / 601.2f / 601.2h: you can't announce a spell whose additional cost
 *  is unpayable ("unpayable costs can't be paid"). Suppressing "cast" here also
 *  blocks the server path, since `assertLegalAction` rejects the cast mutation
 *  when "cast" is absent, which keeps `buildAdditionalCostPicker`
 *  (convex/game.ts) — which throws on zero candidates — unreachable from
 *  announceCast. The Bot enumerates from this same gate, so a cast it offers is
 *  always one it can pay for.
 *
 *  Delegates to `canPayAnyAdditionalCost` (`gre/additionalCost.ts`), the single
 *  authority shared with the client-side leg picker and the Bot's enumerator:
 *  the "sacrifice/exile a matching permanent" leg (Natural Order, Soul
 *  Exchange), the fixed "pay N life" leg (CR 119.4 — Fumarole), the "discard a
 *  card" leg (CR 701.9) and — the reason it is a delegation rather than a
 *  filter lookup — a CASTER-CHOSEN DISJUNCTION (CR 601.2b `oneOf`, Bitter
 *  Triumph), payable iff SOME leg is. Effective colours are derived
 *  per-candidate via the layer system there (mirrors `tapOtherCandidates` in
 *  game.ts) so a `colors` filter (Natural Order's "a green creature") reads the
 *  same colour the rest of the engine sees. Cards with no additional cost are
 *  unaffected. */
function hasPayableAdditionalCost(
    player: PlayerState,
    card: CardInstanceState,
    /** Passed by the branches a graveyard cast reaches. */
    state?: GameState,
    announced?: CastAnnouncement
): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return true;
    const printed = tryGetDefinition(cardId);
    const def = state
        ? withPermissionCosts(state, player.id, card, printed, announced)
        : printed;
    return canPayAnyAdditionalCost(player, def?.additionalCosts, card.id);
}

/** CR 702.138a — affordability gate for the ESCAPE additional cost "exile N
 *  other cards from your graveyard". A fixed-count escape (Uro/Phlage/Underworld
 *  Breach) needs at least N OTHER cards in the caster's graveyard; the Nethergoyf
 *  variable cost needs enough OTHER cards to muster its card-type threshold. An
 *  escape with no reachable cost is unannounceable. */
function hasPayableEscapeExileCost(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    const spec = getEscapeExileSpec(state, card);
    if (!spec) return true;
    const others = player.graveyard.filter((c) => c.id !== card.id);
    // CR 601.2f (issue #2072) — the spell's own "exile N cards from your
    // graveyard" additional cost is owed ON TOP of the escape exile, from the
    // same pile, so the two counts add (`buildCastExileCostChoice`, which
    // refuses the variable-escape combination the same way).
    const cardId = (card.card as { id?: string }).id;
    const own = cardId
        ? (tryGetDefinition(cardId)?.additionalCosts?.exileFromGraveyard
              ?.count ?? 0)
        : 0;
    if ("minCardTypes" in spec) {
        return own === 0 && countDistinctCardTypes(others) >= spec.minCardTypes;
    }
    return others.length >= spec.count + own;
}

/** CR 702.34a / 118.5 — affordability gate for the flashback-only non-mana
 *  additional cost (Lava Dart "Sacrifice a Mountain"). A flashback cast can only
 *  be announced if the caster controls at least one permanent matching the
 *  `sacrifice` filter AND holds at least one card matching the `exileFromHand`
 *  filter (each additional cost demands exactly one). Suppressing "cast" here
 *  also blocks the server path (`assertLegalAction` rejects an unpayable
 *  flashback). Effective colours are derived per-candidate via the layer system
 *  (mirrors `hasPayableAdditionalCost`). Undefined cost → always payable.
 *  `flashbackCardId` excludes the flashback card itself from its own
 *  `exileFromHand` pool — a no-op today (the flashback card is being cast FROM
 *  the graveyard, so it can never also be the hand card paying the cost) but
 *  kept for parity with `flashbackExileEligibleCount`'s graveyard-exile call,
 *  which passes the same exclusion for the analogous reason.
 *
 *  Issue #1688 — the `exileFromHand` colour leg now delegates to the shared
 *  `isExileCostEligible` (`convex/cards/exileCostEligibility.ts`, issue #1659)
 *  instead of re-deriving it, closing the fifth surviving copy of the
 *  cast-exile-cost colour predicate. One divergence was flagged and verified:
 *  `isExileCostEligible` short-circuits `color === undefined` to `true` BEFORE
 *  resolving the candidate's `CardDefinition`, whereas the old inline check
 *  here required the definition to resolve even in the no-colour-filter case.
 *  Confirmed unreachable for real cards: every card in a player's hand comes
 *  from a deck validated against the card registry at deck-build time, and
 *  tokens never occupy the hand zone (CR 111.7), so `card.card.id` on a hand
 *  instance always resolves to a registered `CardDefinition` — there is no
 *  live hand card whose definition fails to resolve for this branch to catch.
 *  (Belt-and-braces: no shipped card declares `exileFromHand` at all yet —
 *  grep `convex/cards/sets/**` — so today this whole cost shape is exercised
 *  only via `CardInstanceState.grantedFlashback`, e.g. tests / a future
 *  Snapcaster-style effect.) Delegating fully is therefore safe. */
function hasPayableFlashbackAdditionalCost(
    state: GameState,
    player: PlayerState,
    add: FlashbackAdditionalCost | undefined,
    flashbackCardId: string
): boolean {
    if (!add) return true;
    // CR 702.34a flashback, CR 701.21a / 701.26a — the sacrifice and tap legs, counted, from distinct
    // permanents: the same requirements the announcement charges.
    if (
        !canAffordSacrifice(
            state,
            player.id,
            flashbackPermanentRequirements(add)
        )
    ) {
        return false;
    }
    // CR 119.4 — a player may pay life only while their life total covers it.
    if (add.life !== undefined && add.life > 0 && player.life < add.life) {
        return false;
    }
    // CR 702.34a flashback, CR 701.9a discard — "Discard a card" (Twinned Vision): any card in
    // hand pays it; the flashback card itself is in the graveyard (CR 601.2a).
    if (add.discard && player.hand.length < add.discard.count) return false;
    if (add.exileFromHand) {
        const wantColor = add.exileFromHand.color;
        const hasCard = player.hand.some((c) =>
            isExileCostEligible(c, flashbackCardId, wantColor)
        );
        if (!hasCard) return false;
    }
    return true;
}

/** CR 601.2c: a spell with required targets can only be cast if enough legal
 *  targets exist. Used by getLegalActions to suppress the Cast UI for spells
 *  that would fail target selection (e.g. Lightning Bolt with no creatures or
 *  players to target — only relevant if all candidates are protected, since
 *  players are normally targetable). For "X" target counts the player can
 *  still pick X = 0 and skip target selection (CR 107.3), so cast stays
 *  legal regardless of board state. */
/** CR 107.3 — true when a requirement's mana-value bound is X-dependent
 *  (`mvFilter` uses the `"X"` placeholder). Its legal-target set then shifts
 *  with the announced X, so the castability gate must probe reachable X values
 *  rather than assume X = 0. */
export function mvFilterUsesX(req: TargetRequirement): boolean {
    const f = req.mvFilter;
    return !!f && (f.min === "X" || f.max === "X" || f.equals === "X");
}

/** CR 700.2a — a multi-choice mode list ("choose one or both", "choose two")
 *  is castable when some mode list the announcement accepts holds only modes
 *  with legal targets: a mode that would be illegal can't be chosen. The list
 *  is the move enumerator's own ({@link announceableModeCombinations}, the
 *  announcement's validator), so the gate and the cast agree. A list that may
 *  announce no mode is always castable. The gate stays open where the mode
 *  legality reads an announcement it does not model here: a kicker (its paid
 *  legs can change the bounds and the groups, CR 702.33) or an X-dependent
 *  requirement (CR 107.3). */
function multiModeAnnounceable(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition,
    modes: NonNullable<CardDefinition["modes"]>
): boolean {
    const groups = modes.flatMap((m) =>
        (m.targetRequirement ? [m.targetRequirement] : []).concat(
            m.additionalTargetRequirements ?? []
        )
    );
    if (
        (def.kickers ?? []).length > 0 ||
        def.kickedTargetRequirement ||
        groups.some((g) => mvFilterUsesX(g) || g.announcedOnlyIfKicked)
    )
        return true;
    const facts = announcementModeFacts(state, player, {
        def,
        kickerPayments: undefined,
    });
    if (modeSelectionBounds(def.modeSelection, facts).min === 0) return true;
    const source = targetingSourceFromCard(card, true);
    const legal = new Map<string, boolean>();
    const isModeLegal = (modeId: string): boolean => {
        let known = legal.get(modeId);
        if (known === undefined) {
            known = modeHasLegalTargets(
                state,
                modes.find((m) => m.id === modeId)!,
                source,
                player.id,
                undefined
            );
            legal.set(modeId, known);
        }
        return known;
    };
    return announceableModeCombinations({
        modes,
        selection: def.modeSelection,
        facts,
        isModeLegal,
        ownerName: def.name,
    }).some((ids) => ids.every(isModeLegal));
}

function hasEnoughLegalTargets(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return true;
    const def = tryGetDefinition(cardId);
    if (!def) return true;
    const modes =
        def.modes && def.modes.length > 0 && !declaresAsEntersMode(def)
            ? def.modes
            : undefined;
    if (modes && def.modeSelection)
        return multiModeAnnounceable(state, player, card, def, modes);
    // CR 601.2c — the groups the announcement would open, per variant. A
    // single-choice modal spell announces ONE mode (CR 700.2a), so it is
    // castable when any mode's list can be filled; the mode's own primary
    // group falls back to the card level exactly as `announceCast` does.
    // CR 702.33 — the kicker is chosen at announcement, AFTER this gate: a
    // KICKED list can widen the legal set (Bloodchief's Thirst, Tear Asunder)
    // or hold a kicker-gated group (CR 702.33g), so the spell stays castable if
    // EITHER the unkicked OR the kicked announcement can be filled.
    const variantGroups = (wasKicked: boolean): TargetRequirement[][] => {
        const primary =
            wasKicked && def.kickedTargetRequirement
                ? def.kickedTargetRequirement
                : def.targetRequirement;
        return (modes ?? [undefined]).map((mode) =>
            castAnnouncedTargetGroups(
                [mode?.targetRequirement ?? primary].concat(
                    mode?.additionalTargetRequirements ??
                        def.additionalTargetRequirements ??
                        []
                ),
                wasKicked
            )
        );
    };
    const kickable =
        !!def.kickedTargetRequirement ||
        [def.targetRequirement]
            .concat(
                def.additionalTargetRequirements ?? [],
                (modes ?? []).flatMap((m) =>
                    [m.targetRequirement].concat(
                        m.additionalTargetRequirements ?? []
                    )
                )
            )
            .some((g) => g?.announcedOnlyIfKicked);
    const lists = variantGroups(false).concat(
        kickable ? variantGroups(true) : []
    );
    return lists.some((groups) => {
        // A list with no group announces nothing: castable.
        if (groups.length === 0) return true;
        // CR 107.3 / 202.3 — an X-dependent mv ceiling (Dominate, Spell Blast:
        // `mvFilter { max: "X" }`) exposes a wider legal-target set as X rises.
        // Probe every announceable X (0..maxAffordableX) and accept if ANY
        // yields a fillable list, mirroring the move enumerator's X loop.
        // `state` is forwarded into `maxAffordableX` so the X ceiling is
        // board-aware. Non-X lists keep the single X-agnostic pass.
        const xValues = groups.some(mvFilterUsesX)
            ? Array.from(
                  { length: maxAffordableX(player, card, state) + 1 },
                  (_, i) => i
              )
            : [undefined];
        return xValues.some((chosenX) => {
            // CR 107.3: an "X" count resolves to 0 when X is 0, and a primary
            // group that then takes no targets ends the announcement's target
            // walk — cast stays legal regardless of board state.
            const resolved = (req: TargetRequirement) =>
                resolveTargetRequirementCount(req.count, chosenX ?? 0);
            const countOf = (req: TargetRequirement): number => {
                const c = resolved(req);
                return typeof c === "number" ? c : c.min;
            };
            const primaryCount = resolved(groups[0]);
            if (
                typeof primaryCount === "number"
                    ? primaryCount <= 0
                    : primaryCount.max === 0
            ) {
                return true;
            }
            return (
                firstUnfillableCastGroup(
                    state,
                    groups,
                    (req) =>
                        getLegalTargets(
                            state,
                            req,
                            // The gate precedes the cast: the source is a
                            // spell (CR 113.3).
                            targetingSourceFromCard(card, true),
                            player.id,
                            chosenX
                        ),
                    countOf
                ) === undefined
            );
        });
    });
}

/** The RAW `requireTap: true` mana-tap option list for one permanent, plus the
 *  index convention that turns an option's position into a `manaChoiceIndex`
 *  (issue #2420). `planManaPayment` (moves.ts) needs both — it has to recover
 *  which ABILITY backs a chosen colour — and used to get them by calling
 *  `getManaTapOptionsDetailed` a SECOND time per untapped permanent, which
 *  measured 55-65% slower per `planManaPayment` call on an ordinary board with
 *  no such ability anywhere on it (review round 3, finding 3: 9.8 → 16.1 µs,
 *  on `enumerateCastMoves`'s hot path, i.e. every ISMCTS rollout). One scan;
 *  the colour map is derived by whichever caller wants one. */
export interface ProducibleManaSourceView {
    detailed: ManaTapOption[];
    /** Whether a tap of this source must carry a `manaChoiceIndex` at all. */
    needIndex: boolean;
}

export function getProducibleManaSourceView(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    /** CR 106.7 / 614 — see `getManaTapOptionsDetailed`. */
    replacements?: ManaReplacementView
): ProducibleManaSourceView {
    // requireTap: the auto-tap planner only ever taps for mana — it must never
    // auto-commit a sacrifice-only source (an Eldrazi Spawn token).
    const detailed = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        { requireTap: true },
        undefined,
        replacements
    );
    if (detailed.length === 0) return { detailed, needIndex: false };

    // Mirror `manaTapNeedsChoice`: the tap mutations require a `manaChoiceIndex`
    // whenever 2+ options exist, or the source carries a choice-based ability
    // (Talisman / Fellwar Stone). A single fixed/basic option taps index-free.
    const cardId = (card.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    // POST-LAYER set (issue #1880) — a GRANTED choice-based mana ability needs
    // an index exactly like a printed one, or the planner and the tap mutation
    // disagree about whether `manaChoiceIndex` is required.
    const hasChoiceAbility =
        !!def &&
        getEffectiveActivatedAbilities(card).some(
            ({ ability: a }) =>
                !a.useStack &&
                (a.manaChoices || a.getManaChoices || a.manaColorSource)
        );
    // CR 605.3a — counted over the PRIMARY options, exactly as
    // `manaTapNeedsChoice` counts them: a sacrifice alternative appended behind
    // a plain `{T}` ability does not make that ability need an index (the
    // alternative itself always carries one, `manaTapOptionChoiceIndex`).
    return {
        detailed,
        needIndex:
            primaryManaTapOptions(detailed).length >= 2 || hasChoiceAbility,
    };
}

/** CR 605.1a / 605.3a — the `manaChoiceIndex` a tap of `view.detailed[index]`
 *  submits: the index whenever the source demands one (`needIndex`), and always
 *  for a destructive alternative appended behind non-destructive options — an
 *  index-free tap resolves to a primary option, so naming the index is the
 *  only way to reach the alternative (`isAppendedSacrificeManaTapOption`). */
export function manaTapOptionChoiceIndex(
    view: ProducibleManaSourceView,
    index: number
): number | undefined {
    return view.needIndex ||
        isAppendedSacrificeManaTapOption(view.detailed, index)
        ? index
        : undefined;
}

/** Maps each color a permanent can produce when tapped to the
 *  `manaChoiceIndex` the payment mutations expect, or `undefined` when the
 *  source produces that color with no choice (single-option source). Reads the
 *  unified `getManaTapOptionsDetailed` list (CR 605.1a / 305.6 — activated
 *  abilities + one intrinsic option per basic land subtype) so the index this
 *  planner emits references the exact list the tap mutations resolve against —
 *  a land under Urborg advertises BOTH its own colour and {B}, each with the
 *  index that produces it. Empty map means no mana ability the engine knows
 *  about — see the `battlefields` paragraph below for what board-dependent
 *  choosers (Fellwar Stone) need to be resolved here instead of falling into
 *  this empty case.
 *
 *  `controllerId` / `battlefields`, when passed, flow straight into
 *  `getManaTapOptionsDetailed` (issue #1751 finding 4, closed fully by issue
 *  #1754) so a board-dependent `canActivate` (Mox Opal's Metalcraft, Fanatic
 *  of Rhonas's Ferocious) is evaluated against a real board instead of the
 *  always-false `minimalManaGateView(undefined)`. `planManaPayment`
 *  (moves.ts) now builds and passes a FULL, both-players view
 *  (`manaGateBattlefields(state)`, `constants.ts`) — the same shared helper
 *  `coloredCostLeftover` calls from `opts.state` — so a self-referential
 *  ability like Metalcraft or Ferocious AND an
 *  opponent-scanning chooser like Fellwar Stone are both visible here. */
export function getProducibleManaOptions(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): Map<Color, number | undefined> {
    const view = getProducibleManaSourceView(card, controllerId, battlefields);
    const options = new Map<Color, number | undefined>();
    view.detailed.forEach((opt, index) => {
        const cList = MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            if ((opt.mana[c] ?? 0) > 0 && !options.has(c)) {
                options.set(c, manaTapOptionChoiceIndex(view, index));
            }
        }
    });
    return options;
}

/** True if the player has enough mana — already in the pool plus what could
 *  be produced by tapping untapped permanents — to cover the spell's mana
 *  cost. Excludes creatures with summoning sickness (CR 302.1). Treats every
 *  mana choice as freely available, so it errs toward showing the Cast
 *  button when payment is theoretically possible.
 *
 *  Used by getLegalActions to suppress the Cast UI for spells the player
 *  cannot pay for (CR 601.2f — failure to pay aborts the cast, but we hide
 *  the action upstream so the user isn't trapped in pendingCast). */
/** Builds the mana-source color sets `player` could tap toward casting `card`
 *  (pool + restricted mana permitted for this spell + untapped mana permanents)
 *  and greedily pays the colored portion of a normalized `cost`. Returns the
 *  number of sources left over once every colored requirement is met, or `null`
 *  when the colored portion itself can't be covered. That leftover is what the
 *  generic portion ({cost.X}) — and any additional {X} the player might still
 *  announce — draws from. Shared by {@link canPotentiallyPayCost} and
 *  {@link maxAffordableX} so the "can I cast it" and "how big can X be" gates
 *  never diverge. */
/** CR 702.126 — true iff the spell being cast declares Improvise. Reads the
 *  printed keyword off the card definition (mirrors the client `hasImprovise`
 *  in `src/lib/card-utils.ts`); Improvise is never layer-granted in the current
 *  pool, so the definition is authoritative. */
function spellHasImprovise(card: CardInstanceState): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    return (
        tryGetDefinition(cardId)?.staticAbilities?.includes("improvise") ??
        false
    );
}

/** CR 702.126a — the untapped artifacts `player` may tap for Improvise that
 *  the mana census has NOT already counted as a mana source: an artifact with
 *  an uncosted mana ability (unless summoning sickness locks it) or a
 *  converter's fodder (issue #2420) contributes its one unit as mana, and it
 *  can be tapped only once. Summoning sickness does not gate the Improvise
 *  tap itself — it carries no tap symbol. The context is the mana census's
 *  own, so the castability probe and the Bot's enumerator count the same
 *  artifacts. */
function improviseArtifactsWith(
    player: PlayerState,
    ctx: {
        cantSpendMana: boolean;
        converterColors: ReadonlyMap<string, ReadonlySet<Color>>;
        controllerId: string | undefined;
        battlefields: ReturnType<typeof manaGateBattlefields> | undefined;
    }
): CardInstanceState[] {
    return player.battlefield.filter((perm) => {
        if (perm.isTapped) return false;
        if (!perm.types.includes("Artifact")) return false;
        if (!ctx.cantSpendMana && ctx.converterColors.has(perm.id)) {
            return false;
        }
        const producesMana =
            !isTapLockedBySummoningSickness(perm) &&
            producesUncostedMana(perm, ctx.controllerId, ctx.battlefields);
        return !producesMana;
    });
}

/** CR 702.126a — the artifacts a cast of `card` may tap for Improvise beyond
 *  what the mana census already pays with (`improviseArtifactsWith`), or `[]`
 *  when the spell has no Improvise. The Bot's cast enumerator picks its taps
 *  from these. */
export function improviseArtifacts(
    player: PlayerState,
    card: CardInstanceState,
    state: GameState
): CardInstanceState[] {
    if (!spellHasImprovise(card)) return [];
    const battlefields = manaGateBattlefields(state);
    return improviseArtifactsWith(player, {
        cantSpendMana:
            tryGetDefinition((card.card as { id?: string }).id ?? "")
                ?.cantSpendManaToCast ?? false,
        converterColors: manaConverterColors(state, player),
        controllerId: player.id,
        battlefields,
    });
}

/** CR 601.2g / 609.4b / 602.5b (issue #4506) — the mana-producing UNITS a
 *  castability probe draws from: pool mana, spendable restricted mana, every
 *  board mana source (`boardManaUnits`), CR 609.4b substitutions widening what
 *  a source may PAY, and the `payWith` pseudo-sources (Improvise / Delve /
 *  Convoke). Split out of `coloredCostLeftover` (which now just consumes
 *  `cost`'s pips from the sources this returns) so
 *  `maxAffordableDistinctColorX` can draw from the SAME census — an
 *  Emblazoned-Golem-shaped "spend only coloured mana, one per colour" X needs
 *  the actual LEFTOVER source sets, not just their count, to know which
 *  colours are reachable (primitive-reuse rule: one board census, not two).
 *  Cost-blind on purpose — nothing here reads WHAT is being paid for, only
 *  what CAN pay, so the same result serves every `cost` a caller probes. See
 *  the `opts` fields' own doc (unchanged from `coloredCostLeftover`, which
 *  re-exports this type) for `payWith` / `state` / `printedManaCostOnly`. */
export function buildManaSourceUnits(
    player: PlayerState,
    card: CardInstanceState,
    opts: {
        /** CR 601.2g (`payWith`, ADR 0063) — include the chosen-resource pseudo
         *  sources (delve's graveyard cards) in the probe. Default true: the
         *  castability gate must see them or a delve-only-payable spell is
         *  hidden. `genericManaShortfall` passes false — it asks the
         *  complementary question ("how much can MANA alone NOT cover", i.e.
         *  how many resources the caster is forced to spend), which must
         *  exclude them. */
        payWith?: boolean;
        /** CR 602.5b / 605.1a (issue #1695 re-review, regression fix) — the
         *  full game state, threaded down from `canPotentiallyPayCost`'s own
         *  optional `state` param. Commit 10b27d7a made every one of
         *  `canPotentiallyPayCost`'s ten call sites (hand-cast, flashback,
         *  escape, madness, graveyard-permission,
         *  graveyard-grant, free-exile, alternative-cost, intrinsic-graveyard)
         *  pass `state`; issue #1751 finding 1 closed the one remaining gap,
         *  the Phyrexian branch (`solvePhyrexianSplit`), which now forwards
         *  `state` here too. Used to build a REAL, BOTH-PLAYERS `battlefields`
         *  view for `getProducibleManaUnits`, so a mana ability's
         *  board-dependent `canActivate` (Mox Opal's Metalcraft, Fanatic of
         *  Rhonas's Ferocious) or board-dependent `getManaChoices` (Fellwar
         *  Stone reads OPPONENT lands) sees the same board the real payment
         *  planner (`convex/game.ts`) does. Deliberately NOT synthesized from
         *  `player` alone: a battlefields view containing only the
         *  controller's OWN entry makes Fellwar Stone's opponent-scanning
         *  `getManaChoices` — which skips any entry matching `controllerId`
         *  — see zero opponents and return `[]`, which `getManaTapOptionsDetailed`
         *  treats as "no options" rather than falling back to the static
         *  `manaChoices` list (an empty array is truthy). That would swap
         *  Fellwar Stone's current safe "assume all 5 colours" over-approximation
         *  for an under-approximating "assume none" — a NEW hidden-cast bug of
         *  the exact shape this fix closes for Mox Opal/Fanatic of Rhonas.
         *  A caller that omits `state` still makes `getProducibleManaUnits`
         *  fall back to its pre-fix `undefined, undefined` call — issue #1757
         *  closed the last callers that used to omit it: `maxAffordableX`'s
         *  bot-enumeration call site in moves.ts, every `genericManaShortfall`
         *  caller, the Phyrexian split solver's two remaining state-less call
         *  sites (`solvePhyrexianSplit` in moves.ts's `enumerateCastMoves` and
         *  `resolvePhyrexianCastPayment` on the real server cast path in
         *  game.ts — findings 1 and 2), and `phyrexianLifePipOptions`'s
         *  `projectPublicState` call site in gameProjections.ts. So today
         *  every caller passes `state` and this fallback is dead code kept
         *  only for a hypothetical future caller with no `GameState` on
         *  hand. */
        state?: GameState;
        /** CR 601.2f / 609.4b (issue #2890) — true only when `cost` IS the
         *  card's own printed mana cost (plus CR 601.2f modifiers). Gates the
         *  ONE-SHOT "spend mana as though it were mana of any type to pay that
         *  spell's MANA COST" grant (North Star), which never reaches an
         *  additional or alternative cost. Defaults to false — a caller that
         *  does not know declines the permission, which is always legal, rather
         *  than offering a cast the payment layer will refuse. */
        printedManaCostOnly?: boolean;
        /** Issue #14529 — permanents read through their costed mana ability
         *  instead of their free one. */
        upgraded?: CostedManaUpgrades;
    } = {}
): ReadonlySet<Color>[] {
    const includePayWith = opts.payWith ?? true;
    // CR 601.2f (issue #1338) — "You can't spend mana to cast this spell"
    // (Hogaak). When set, NO real mana source counts toward affordability: every
    // pip must be covered by a non-mana `payWith` resource (convoke / delve),
    // so the pool, restricted mana, land/rock taps and Wild-Growth bonuses are
    // all excluded below. The card is castable iff convoke + delve alone cover
    // the full cost (coloured/hybrid via convoke, generic via convoke/delve).
    const cantSpendMana =
        tryGetDefinition((card.card as { id?: string }).id ?? "")
            ?.cantSpendManaToCast ?? false;
    // CR 106.6 / 205.4a (issue #1559) — the printed supertypes of the card
    // being cast, for the `legendary-spell` restriction's eligibility check
    // below (Delighted Halfling). This reads the DEFINITION's printed
    // supertypes rather than the live overlay (`liveSupertypesOf`,
    // `cards/snowReads.ts` — `CardInstanceState` DOES carry a mutable overlay
    // via `grantedSupertypes`/`removedSupertypes`, contrary to an earlier,
    // inaccurate version of this comment). That's a deliberate match to how
    // `sba.ts`'s legend rule (CR 704.5j, `isLegendary`) reads supertypes
    // today — also layer 1 only, via `copiableSupertypesOf`
    // — not a gap: no card in the catalogue currently grants/removes
    // "Legendary" on a card sitting in hand (only on a permanent), so the
    // live overlay and the printed value coincide for every real spell this
    // restriction can apply to. Same source `restrictedUnitAllowsSpell`
    // expects.
    const spellDef = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const spellSupertypes = spellDef?.supertypes ?? [];
    // CR 106.6 — colour + subtype, for the `colorless-eldrazi` restriction.
    const spellSubject = spellDef
        ? spellRestrictionSubject(spellDef)
        : undefined;
    // See `opts.state` doc above: only built when the caller passed a full
    // `GameState`, and always spans EVERY player, never just `player`. Shared
    // with moves.ts / game.ts via `manaGateBattlefields` (issue #1754 finding
    // 6) so the three sites can't independently drift.
    const boardBattlefields = opts.state
        ? manaGateBattlefields(opts.state)
        : undefined;
    const boardControllerId = boardBattlefields ? player.id : undefined;
    // Each source is the set of colors it can supply for this cost slot.
    const sources: ReadonlySet<Color>[] = [];
    // Issue #2420 — the real capacity a `tapOtherFilter` mana ability (Urza's
    // "Tap an untapped artifact you control: Add {U}.") adds is NOT an
    // independent unit (that double-counts the fodder artifact, which is
    // already a unit in its own right; `getProducibleManaUnits` contributes 0
    // for the ability's OWNER) — it is the ability's produced colour WIDENING
    // each matching, untapped candidate's own row, one unit per PHYSICAL
    // permanent regardless of which ability actually taps it. Built once,
    // keyed by fodder permanent id, by the SAME authority `planManaPayment`
    // (moves.ts) plans against. Hoisted above `cantSpendMana` because the
    // Improvise census further down must skip an artifact already counted
    // here.
    const converterColors = opts.state
        ? manaConverterColors(opts.state, player)
        : (new Map() as ReadonlyMap<string, ReadonlySet<Color>>);
    if (!cantSpendMana) {
        const cList = MANA_COLORS;
        for (let k = 0; k < cList.length; k++) {
            const c = cList[k];
            const n = player.manaPool[c] ?? 0;
            for (let i = 0; i < n; i++) sources.push(new Set<Color>([c]));
        }
    }
    if (!cantSpendMana) {
        // CR 106.6 — restricted mana whose restriction permits THIS spell (Ice
        // Cauldron's instance-keyed noted mana, Metamorphosis' creature-only mana)
        // is spendable on the cast and must count toward affordability. Without it
        // a card castable only from its banked mana — e.g. Ice Cauldron's exiled
        // card paid by the noted mana — is judged unpayable here, so "cast" is
        // dropped from getLegalActions and `assertLegalAction` rejects the cast
        // before payment. Mirrors `spendablePoolForSpell` at the payment site;
        // `card.id` is the instance id that instance-keyed mana is gated on.
        const rList = player.restrictedMana ?? [];
        for (let k = 0; k < rList.length; k++) {
            const r = rList[k];
            if (
                restrictedUnitAllowsSpell(
                    r,
                    card.types,
                    card.id,
                    spellSupertypes,
                    spellSubject
                )
            ) {
                for (let i = 0; i < r.amount; i++) {
                    sources.push(new Set<Color>([r.color as Color]));
                }
            }
        }
        // The board census is the SHARED one (issue #3531): the bot's
        // colour-aware castability reader asks the same question of the same
        // units, so the leaf heuristic and this gate cannot drift apart. Every
        // fold that used to be spelled out here — one unit per mana produced
        // (issue #132), the `tapOtherFilter` converter widening its fodder's
        // own row (issue #2420), CR 302.1 summoning sickness, CR 605.4
        // Wild-Growth bonus units — now lives in `boardManaUnits`
        // (`manaAvailability.ts`), which is also where `getProducibleManaUnits`
        // moved to.
        const unitList = boardManaUnits(player.battlefield, {
            converters: converterColors,
            controllerId: boardControllerId,
            battlefields: boardBattlefields,
            spell: {
                types: card.types,
                supertypes: spellSupertypes,
                subject: spellSubject,
            },
            replacements: opts.state,
            upgraded: opts.upgraded,
        });
        for (let k = 0; k < unitList.length; k++) {
            const unit = unitList[k];
            sources.push(unit);
        }
    }

    // CR 609.4b (issue #2890) — "you may spend mana as though it were mana of
    // any color/type". A live substitution widens what each source can PAY,
    // not what it produces, so fold the pairs into every real source's colour
    // set: a source that can make `from` can now satisfy a `to` pip. This is
    // what keeps the castability gate in step with the payment layer
    // (`isManaCostCovered`, which has honoured substitutions since Sunglasses
    // of Urza) — without it `getLegalActions` hides "cast" on a card the
    // server would happily have paid for, and the client greys out an
    // affordance that is legal.
    //
    // PLACED HERE ON PURPOSE — after the pool, restricted mana and the real
    // battlefield sources, and BEFORE the `payWith` pseudo-sources below.
    // Improvise (CR 702.126a), Delve (CR 702.66a) and Convoke (CR 702.51a) all
    // pay a pip "rather than pay that mana" — Convoke's own printed wording is
    // "you may tap an untapped creature of that color you control rather than
    // pay that mana". So no mana is spent for those pips, and CR 609.4b, which
    // speaks only about how a player may SPEND mana, cannot reach them.
    // Widening a convoke creature
    // would offer a cast that `recordConvokeCreaturePick` (`convex/game.ts`)
    // then refuses — it matches creatures to pips with NO substitutions — a
    // dead-end affordance.
    //
    // `card.id` is passed so a CAST-SCOPED grant is seen: the per-card exile
    // permission (Robber of the Rich) applies to exactly this card, and the
    // one-shot player grant (North Star) applies to any spell. Both are
    // withheld from every non-cast payment by `getManaSubstitutions` itself.
    // `beyondPrintedManaCost` is set for every branch paying something other
    // than the card's own printed mana cost — a flashback/escape/madness/
    // alternative cost, which CR 601.2f pays INSTEAD of the mana cost, so
    // North Star's "that spell's mana cost" never covers it.
    if (opts.state) {
        const substitutions = getManaSubstitutions(
            opts.state,
            player.id,
            card.id,
            { printedManaCostOnly: opts.printedManaCostOnly ?? false }
        );
        if (substitutions.length > 0) {
            for (let i = 0; i < sources.length; i++) {
                const unit = sources[i];
                if (unit.size === 0) continue;
                // One HOP only, and into a FRESH set: a substitution grants
                // permission to spend the mana as another colour, it does not
                // compose with a second rule (two Sunglasses-style statics
                // must not chain Forest → {B} → {R}), and `sources` may hold
                // sets other code owns.
                const widened = new Set(unit);
                for (let k = 0; k < substitutions.length; k++) {
                    const sub = substitutions[k];
                    if (unit.has(sub.from as Color)) {
                        widened.add(sub.to as Color);
                    }
                }
                sources[i] = widened;
            }
        }
    }

    // CR 702.126 — Improvise: while casting a spell with Improvise, each
    // untapped artifact you control may be tapped to pay {1} of the generic
    // cost. Model each as a generic-ONLY source (empty colour set: it never
    // satisfies a coloured pip in the greedy pass below, so it always survives
    // into the leftover the generic portion draws from). Unlike a {T} mana
    // ability, an Improvise tap carries no tap symbol, so summoning sickness
    // does NOT gate it (CR 302.1 is irrelevant here — an artifact creature
    // freshly cast can still be tapped for Improvise). Skip an artifact already
    // counted above as a mana source: it can be tapped only once and its
    // produced mana already yields ≥1 leftover unit, so adding an Improvise
    // source too would double-count it. Without this the castability gate
    // ignored Improvise entirely and hid the Cast action for a spell payable
    // only by tapping artifacts (e.g. Metallic Rebuke with too few lands).
    //
    // A `payWith` pseudo-source like Delve and Convoke below: an Improvise tap
    // pays "rather than pay that mana", so `genericManaShortfall` (which asks
    // what MANA alone cannot cover) must not see it — that shortfall is the
    // number of artifacts the caster is forced to tap.
    if (includePayWith && spellHasImprovise(card)) {
        const artifacts = improviseArtifactsWith(player, {
            cantSpendMana,
            converterColors,
            controllerId: boardControllerId,
            battlefields: boardBattlefields,
        });
        for (let i = 0; i < artifacts.length; i++) {
            sources.push(new Set<Color>());
        }
    }

    // CR 702.66 / 601.2g — Delve (`payWith`, ADR 0063): while casting a spell
    // with delve, each card in the caster's graveyard may be exiled to pay for
    // {1} of the GENERIC cost. Model each as a generic-ONLY pseudo-source
    // (empty colour set — it never satisfies a coloured pip in the greedy pass
    // below, so it always survives into the leftover the generic portion draws
    // from), exactly as Improvise does above. This is a PROBE only: the real
    // payment is the caster's explicit picker choice
    // (`PendingCast.exileFromGraveyardChoice.offsetGeneric`), never auto-picked
    // by the solver. Without it `getLegalActions` would drop "cast" for a spell
    // payable only by delving (Treasure Cruise off two lands) and the client
    // would gray it out.
    // A `handExileCostReduction` / `sacrificeCostReduction` spell rides the same
    // seam: each matching hand card or permanent pays `perCard` generic points
    // (CR 601.2f), so it adds that many generic-only pseudo-sources.
    const probeFuel = includePayWith ? genericFuelOf(card) : undefined;
    if (probeFuel) {
        const fuel =
            additionalFuelCards(player, card).length * probeFuel.perCard;
        for (let i = 0; i < fuel; i++) sources.push(new Set<Color>());
    }

    // CR 702.51 / 601.2g — Convoke (`payWith`, ADR 0063 / issue #1338): each
    // untapped creature the caster controls may be tapped to pay for {1} OR one
    // mana of that creature's colour (CR 702.51a). Model each as a COLOURED
    // pseudo-source (its live colours; empty set for a colourless creature —
    // generic only), so the shared greedy below can satisfy a coloured / hybrid
    // pip from it for free. PROBE only: the real payment is the caster's
    // explicit creature-picker choice (`PendingCast.convokeCreatureChoice`),
    // never auto-picked. Summoning-sick creatures count (convoke is not a `{T}`
    // ability, CR 602.5a). Without this a convoke-only-payable spell (Hogaak
    // off can't-spend-mana) is judged unpayable and "cast" is hidden.
    if (includePayWith && spellHasConvoke(card)) {
        const creatureList = convokeEligibleCreatures(player);
        for (let k = 0; k < creatureList.length; k++) {
            const creature = creatureList[k];
            sources.push(creatureConvokeColors(creature));
        }
    }

    // CR 702.132a — Assist: another player may pay any amount of the generic
    // cost, so each mana they could make is a generic-ONLY pseudo-source. PROBE
    // only, and an upper bound by nature: whether they pay is their decision at
    // the cast's assist step. Without it a spell payable only with help is hidden.
    if (includePayWith && opts.state && spellHasAssist(card)) {
        const otherList = opts.state.players;
        for (let k = 0; k < otherList.length; k++) {
            const other = otherList[k];
            if (other.id === player.id) continue;
            const units = buildManaSourceUnits(other, card, {
                payWith: false,
                state: opts.state,
            });
            for (let i = 0; i < units.length; i++)
                sources.push(new Set<Color>());
        }
    }

    return sources;
}

function coloredCostLeftover(
    player: PlayerState,
    card: CardInstanceState,
    cost: Record<string, number>,
    opts: Parameters<typeof buildManaSourceUnits>[2] = {}
): number | null {
    // CR 202.1a — guild-hybrid pips are read off the COST BEING PAID and matched
    // by the shared greedy below (a real source or a convoke creature of either
    // colour pays each). Orthogonal to Phyrexian pips — no card carries both.
    //
    // The cost, not the card's PRINTED cost (issue #2981). `normalizeManaCost`
    // folds each hybrid pip into the normalized record under its composite
    // `"R/W"` key, and every payment-side reader takes them back out of the
    // cost with this same helper (`isManaCostCovered`, `payHybridPips`,
    // `assignHybridPips`'s callers — all in `gre/state.ts`). This probe was the
    // one site reading the printed cost instead, which only stayed invisible
    // while a cost SUBSTITUTION could never reach here: a waived cast probed
    // `{}`, whose `totalRequired` is 0, so `canPotentiallyPayCost` returned
    // early and never called this function. Once cost modifiers fold onto that
    // empty cost, an increase makes `totalRequired` positive, this probe runs,
    // and reading the PRINTED cost demanded the guild-hybrid pips the waiver
    // had just zeroed — pips no payment site charges. The gate then refused the
    // cast outright (`assertLegalAction` consults it too), so the Cast button
    // vanished and the mutation threw. Reading the passed cost also retires the
    // same mismatch for a flashback / escape / madness override cost on a
    // hybrid-printed card, where the override replaces the printed pips.
    // CR 702.66a / 107.4b — a delve card pays a restricted X point as readily as
    // a fixed generic one (exiling spends no mana), and X is the half mana finds
    // harder, so the probe spends the fuel there first. Delve's pseudo-source has
    // an empty colour set, so the greedy below cannot place it on the pip itself.
    const delveFuel = (opts.payWith ?? true) ? genericFuelOf(card) : undefined;
    const delved = delveFuel
        ? Math.min(
              additionalFuelCards(player, card).length * delveFuel.perCard,
              restrictedXPipCount(cost)
          )
        : 0;
    let priced = cost;
    if (delved > 0) {
        priced = { ...cost };
        takeGenericPoints(priced, delved);
    }
    const hybridPips = normalizedHybridPips(priced as Record<string, number>);
    // Assign single-colour then guild-hybrid pips, each to its own source
    // (an exact matching, so battlefield order never decides it), and return
    // the leftover sources the generic portion ({cost.X}) draws from — or null
    // when no assignment covers every coloured/hybrid pip. The one shared primitive (`gre/payWith.ts`) the convoke
    // coverage computation reuses (primitive-reuse rule).
    const cover = (upgraded?: CostedManaUpgrades): number | null =>
        coverColoredAndHybridPips(
            buildManaSourceUnits(player, card, { ...opts, upgraded }),
            priced,
            hybridPips
        );
    let leftover = cover();
    // Issue #14529 — a permanent's free and costed mana abilities (CR 605.1a)
    // share one {T}, so the cost is payable if ANY choice of them covers it.
    if (opts.state) {
        const sets = costedManaUpgradeSets(
            costedManaUpgradeCandidates(
                player.battlefield,
                player.id,
                manaGateBattlefields(opts.state),
                opts.state
            )
        );
        for (let i = 0; i < sets.length; i++) {
            const other = cover(sets[i]);
            if (other !== null && (leftover === null || other > leftover))
                leftover = other;
        }
    }
    return leftover === null ? null : leftover - delved;
}

/** CR 107.3a / 601.2h (issue #4506) — the castability CEILING for a "spend
 *  only coloured mana on X, no more than one mana of each colour" leg
 *  (Emblazoned Golem's Kicker {X}): the largest X such that the caster's
 *  leftover mana sources — everything `buildManaSourceUnits` finds, AFTER
 *  paying `fixedCost`'s own coloured/hybrid pips (the whole cast's cost with
 *  X priced at 0, exactly what `maxAffordableXOverCost` calls its own
 *  `fixedCost`) — could still supply X pips of X DISTINCT colours, WITH
 *  `fixedCost`'s own GENERIC amount (`fixedCost.X`, e.g. Emblazoned Golem's
 *  printed {2}) still payable out of the same leftover pool afterwards.
 *
 *  Two bounds, both necessary: `colorCeiling` — how many distinct colours
 *  the leftover sources could EVER supply, via `greedyDistinctColorMatch`,
 *  the same greedy the Bot's own colour PICK uses (`gre/moves.ts`), so
 *  ceiling and pick can't disagree — and `genericSlack` — how many sources
 *  remain once `fixedCost.X` of them are set aside for the FLAT generic, which
 *  the colour match (unlike `coverColoredAndHybridPips`) never consumes.
 *  Omitting `genericSlack` is the bug this comment exists to flag: on a board
 *  of exactly one land per colour, `colorCeiling` alone claims X = 5 payable —
 *  but paying the Golem's own {2} ALSO needs two of those five, so the true
 *  ceiling is 3. Generic is fungible (any leftover source pays it, of any
 *  colour), so `min(colorCeiling, leftover.length - fixedCost.X)` is exact,
 *  not merely conservative: reserving `x ≤ colorCeiling` sources for colours
 *  always leaves `leftover.length − x` for the rest. A ceiling, not a plan:
 *  `normalizeManaCost`'s own length check at announcement is what actually
 *  enforces the picked colours, and the real tap-plan solver
 *  (`castTapPlans`) is the final word on any one candidate X. */
export function maxAffordableDistinctColorX(
    player: PlayerState,
    card: CardInstanceState,
    fixedCost: Record<string, number>,
    state?: GameState
): number {
    const hybridPips = normalizedHybridPips(fixedCost);
    const sources = buildManaSourceUnits(player, card, { state });
    const leftover = consumeColoredAndHybridPips(
        sources,
        fixedCost,
        hybridPips
    );
    if (leftover === null) return 0;
    const colorCeiling = greedyDistinctColorMatch(leftover).length;
    const genericSlack = leftover.length - (fixedCost.X ?? 0);
    return Math.max(0, Math.min(colorCeiling, genericSlack));
}

/** Whether the player can pay a fully-normalized mana cost (colored pips + the
 *  generic `X` slot) with their current pool + producible mana. Wraps the
 *  `coloredCostLeftover` greedy assignment so callers that build a bespoke
 *  normalized cost (the Phyrexian solver) share the one affordability model.
 *  `state`, when passed, is forwarded unchanged into `coloredCostLeftover`'s
 *  `opts.state` (issue #1751 finding 1) so a board-dependent mana ability
 *  (Mox Opal's Metalcraft) is visible to the Phyrexian solver exactly like it
 *  already is to the plain-cost path. */
function canPayNormalizedCost(
    player: PlayerState,
    card: CardInstanceState,
    cost: Record<string, number>,
    state?: GameState
): boolean {
    const leftover = coloredCostLeftover(player, card, cost, { state });
    return leftover !== null && leftover >= (cost.X ?? 0);
}

/** CR 107.4f — resolve the mana-vs-life split for a cost's Phyrexian pips. Each
 *  `{C/P}` pip is paid with either one `{C}` mana or 2 life; this returns the
 *  AFFORDABLE split that pays the MOST pips with life (hence the fewest with
 *  mana — the split with the smallest mana demand, so it is the one most likely
 *  to be castable, and it surfaces the signature "pay 2 life" line). Returns
 *  `null` when NO split is affordable (life can't cover the pips it must pay and
 *  mana can't cover the rest) — i.e. the spell is not castable. `chosenX` folds
 *  a variable `{X}` into the base cost before the pips are added. The pip counts
 *  are tiny (≤ a handful), so the split space is enumerated exhaustively.
 *  `state`, when passed, is forwarded into `canPayNormalizedCost` /
 *  `coloredCostLeftover` (issue #1751 finding 1) so a mana-vs-life split that
 *  can only be afforded via a board-dependent mana ability (Mox Opal's
 *  Metalcraft, Fanatic of Rhonas's Ferocious) is found instead of the solver
 *  silently evaluating every split against an empty board. */
export function solvePhyrexianSplit(
    player: PlayerState,
    card: CardInstanceState,
    rawCost: ManaCost,
    chosenX?: number,
    state?: GameState
): { lifePips: number; manaAdditions: Partial<Record<Color, number>> } | null {
    const totalPips = phyrexianPipCount(rawCost);
    if (totalPips === 0) return { lifePips: 0, manaAdditions: {} };
    // Base fixed mana — `normalizeManaCost` deliberately excludes the Phyrexian
    // pips, so this is the cost BEFORE any pip is folded into a colored pip.
    const baseCost = normalizeManaCost(rawCost, { chosenX: chosenX ?? 0 });
    const maxLifePips = Math.floor(player.life / PHYREXIAN_LIFE_PER_PIP);
    // CR 601.2f — the pips paid with mana are part of the cost the board's
    // increases and reductions apply to, as the commit prices them.
    const modifiers = state
        ? getCostModifiers(state, card, "spell", undefined, player.id)
        : undefined;
    const phy = rawCost.phyrexian ?? {};
    const colorsPresent = MANA_COLORS.filter((c) => (phy[c] ?? 0) > 0);
    let best: {
        lifePips: number;
        manaAdditions: Partial<Record<Color, number>>;
    } | null = null;
    // Enumerate every choice of "how many pips of each colour are paid with
    // mana"; the rest are paid with life. Keep the affordable split with the
    // most life pips (fewest mana pips).
    const rec = (
        idx: number,
        manaAdditions: Partial<Record<Color, number>>,
        manaPips: number
    ): void => {
        if (idx === colorsPresent.length) {
            const lifePips = totalPips - manaPips;
            // CR 119.4 — a life payment is legal only if life covers it.
            if (lifePips < 0 || lifePips > maxLifePips) return;
            const cost = foldPhyrexianManaAdditions(
                { ...baseCost },
                manaAdditions
            );
            if (modifiers) applyCostModifiers(cost, modifiers);
            if (!canPayNormalizedCost(player, card, cost, state)) return;
            if (!best || lifePips > best.lifePips) {
                best = { lifePips, manaAdditions: { ...manaAdditions } };
            }
            return;
        }
        const c = colorsPresent[idx];
        const cnt = phy[c] ?? 0;
        for (let m = 0; m <= cnt; m++) {
            // Keep the accumulator clean of zero-count keys so the returned
            // split's `manaAdditions` only lists colours actually paid by mana.
            if (m > 0) manaAdditions[c] = m;
            else delete manaAdditions[c];
            rec(idx + 1, manaAdditions, manaPips + m);
        }
        delete manaAdditions[c];
    };
    rec(0, {}, 0);
    return best;
}

/** CR 107.4e / 601.2b — resolve the leg of every monocolour hybrid pip (`{2/W}`:
 *  one `W` OR two generic) for a cast. Returns the cost with each pip folded
 *  into ordinary pips (no `hybridGeneric` left), choosing the AFFORDABLE
 *  combination with the most colour legs — a colour leg costs one mana against
 *  the generic leg's N, so that is the cheapest line — or `null` when no
 *  combination is payable. Feasibility is judged with the generic tail and the
 *  other coloured pips, through `canPayNormalizedCost`, so the leg choice is
 *  decided together with them. A cost with no such pip comes back unchanged.
 *  The pip count is a handful (≤ 5 printed), so legs are enumerated. */
export function solveHybridGenericLegs(
    player: PlayerState,
    card: CardInstanceState,
    rawCost: ManaCost,
    chosenX?: number,
    state?: GameState
): ManaCost | null {
    const pips = hybridGenericPipCount(rawCost);
    if (pips === 0) return rawCost;
    let best: ManaCost | null = null;
    let bestColourLegs = -1;
    for (let mask = 0; mask < 1 << pips; mask++) {
        const legs = Array.from(
            { length: pips },
            (_, i) => (mask & (1 << i)) !== 0
        );
        const colourLegs = legs.filter(Boolean).length;
        if (colourLegs <= bestColourLegs) continue;
        const folded = foldHybridGenericLegs(rawCost, legs);
        const cost = normalizeManaCost(folded, { chosenX: chosenX ?? 0 });
        if (!canPayNormalizedCost(player, card, cost, state)) continue;
        best = folded;
        bestColourLegs = colourLegs;
    }
    return best;
}

/** CR 107.4f — the DISTINCT life-payment amounts (as a pip count) the caster can
 *  currently afford for this Phyrexian cost: every `lifePips` value in
 *  `[0, totalPips]` for which SOME colour-assignment of the remaining
 *  mana-paid pips is payable AND life covers the `2 × lifePips` (CR 119.4).
 *  Sorted ascending. `[]` for a non-Phyrexian cost or an uncastable one; a
 *  SINGLE value = a degenerate zero-branch choice (only mana, or only life, is
 *  viable) → no prompt; TWO OR MORE = a real mana-vs-life choice the human must
 *  make. Used by the projection to surface the split picker only when the branch
 *  is real (mirrors `solvePhyrexianSplit`, which returns the single best split
 *  the engine auto-resolves to when the caster does not choose). `state`, when
 *  passed, is forwarded into `canPayNormalizedCost` / `coloredCostLeftover`
 *  (issue #1751 finding 1) so a board-dependent mana ability is visible to
 *  this affordability probe exactly like `solvePhyrexianSplit`'s. */
export function phyrexianLifePipOptions(
    player: PlayerState,
    card: CardInstanceState,
    rawCost: ManaCost,
    chosenX?: number,
    state?: GameState
): number[] {
    const totalPips = phyrexianPipCount(rawCost);
    if (totalPips === 0) return [];
    const baseCost = normalizeManaCost(rawCost, { chosenX: chosenX ?? 0 });
    const maxLifePips = Math.floor(player.life / PHYREXIAN_LIFE_PER_PIP);
    // CR 601.2f — the pips paid with mana are part of the cost the board's
    // increases and reductions apply to, as the commit prices them.
    const modifiers = state
        ? getCostModifiers(state, card, "spell", undefined, player.id)
        : undefined;
    const phy = rawCost.phyrexian ?? {};
    const colorsPresent = MANA_COLORS.filter((c) => (phy[c] ?? 0) > 0);
    const affordable = new Set<number>();
    const rec = (
        idx: number,
        manaAdditions: Partial<Record<Color, number>>,
        manaPips: number
    ): void => {
        if (idx === colorsPresent.length) {
            const lifePips = totalPips - manaPips;
            if (lifePips < 0 || lifePips > maxLifePips) return;
            const cost = foldPhyrexianManaAdditions(
                { ...baseCost },
                manaAdditions
            );
            if (modifiers) applyCostModifiers(cost, modifiers);
            if (canPayNormalizedCost(player, card, cost, state)) {
                affordable.add(lifePips);
            }
            return;
        }
        const c = colorsPresent[idx];
        const cnt = phy[c] ?? 0;
        for (let m = 0; m <= cnt; m++) {
            if (m > 0) manaAdditions[c] = m;
            else delete manaAdditions[c];
            rec(idx + 1, manaAdditions, manaPips + m);
        }
        delete manaAdditions[c];
    };
    rec(0, {}, 0);
    return [...affordable].sort((a, b) => a - b);
}

function canPotentiallyPayCost(
    player: PlayerState,
    card: CardInstanceState,
    /** CR 702.34 — when set, affordability is checked against this cost instead
     *  of the card's printed mana cost (a Flashback cast from the graveyard). */
    costOverride?: ManaCost,
    /** Issue #1695 (fourth-pass fix) — the full game state, used ONLY to build
     *  the REAL, BOTH-PLAYERS `battlefields` view that `coloredCostLeftover` /
     *  `getProducibleManaUnits` need to evaluate a board-dependent mana
     *  ability (Mox Opal's Metalcraft, Fanatic of Rhonas's Ferocious,
     *  Fellwar Stone's opponent-land scan — see `coloredCostLeftover`'s own
     *  `opts.state` doc for why it must span every player). **Passed at EVERY
     *  call site below** — `state` is already in lexical scope at each one
     *  (`getLegalActions`'s own param), and a mana ability must always be
     *  judged against the real board, never an empty synthesized one.
     *
     *  CR 601.2f / 118.9d (issue #2981) — passing `state` ALSO folds the
     *  board's cost-modifier static effects into the probed cost (see the
     *  `applyCostModifiers` call below). That used to be a separate opt-in
     *  flag, and eight of the eleven cast branches forgot it; the fold is
     *  unconditional now, so a new branch cannot inherit the omission. */
    state?: GameState,
    opts: {
        /** CR 601.3c / 601.2f (issue #2146) — a MANDATORY additional mana cost
         *  this particular cast owes on top of the printed/override cost. Set
         *  only for the conditional-flash surcharge at the plain hand-cast
         *  branch below, and only when `flashSurchargeRequired` says the cast
         *  is actually relying on the CR 601.3c permission. Kicker and Buyback
         *  are deliberately NOT folded here — those are OPTIONAL additional
         *  costs (CR 702.33/702.27), so a caster who cannot afford them can
         *  still cast the spell without them; the surcharge has no such
         *  unkicked variant off-window, and without it the affordance offers a
         *  cast that would park unpayable at the mana step. */
        extraMana?: ManaCost;
        /** CR 702.119a / 601.2f — a GENERIC reduction this particular cast
         *  buys on top of the board's cost modifiers: the emerge reduction by
         *  the largest mana value among the permanents the emerge cost could
         *  sacrifice (`largestEmergeReduction`, `gre/emerge.ts`). Applied after
         *  the modifiers, exactly where the commit applies it. */
        extraReductionGeneric?: number;
        /** CR 702.172a — the mana of the one mode this probe prices, set by the
         *  function's own per-mode recursion and by no caller. */
        chosenModeMana?: Record<string, number>;
    } = {}
): boolean {
    // CR 702.172a / 700.2a — a spree spell is cast with at least one mode, and
    // each mode is an additional cost (owed on top of an alternative cost or a
    // waived one too, CR 118.9d). So it is castable when some mode that can be
    // chosen is affordable, never on the printed cost alone.
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (def && opts.chosenModeMana === undefined && owesChosenModeCost(def)) {
        return (def.modes ?? []).some(
            (mode) =>
                (!state ||
                    (modeHasLegalTargets(
                        state,
                        mode,
                        targetingSourceFromCard(card, true),
                        player.id,
                        undefined
                    ) &&
                        canPayKickerLegs(
                            state,
                            player,
                            def,
                            withModeDerivedPayments(def, undefined, [mode.id]),
                            card.id,
                            card
                        ))) &&
                canPotentiallyPayCost(player, card, costOverride, state, {
                    ...opts,
                    chosenModeMana: modeDerivedManaCost(def, [mode.id]),
                })
        );
    }
    let rawCost = costOverride ?? getInstanceManaCost(card);
    // CR 118.6 — "Some objects have no mana cost. This represents an
    // unpayable cost. ... attempting to pay an unpayable cost is an illegal
    // action." A card with no printed mana cost (Living End, Inevitable
    // Betrayal) is never cast for its mana cost — from hand, nor under a
    // permission that pays "its mana cost" (Yawgmoth's Will, Lurrus, retrace,
    // the library top), which hands no override for an absent cost. CR
    // 118.6a — an alternative cost, including "without paying its mana
    // cost", may still be paid: those branches hand their own `costOverride`
    // (`{}` for a waiver). `{}` is a printed {0} (Ornithopter), a real cost,
    // and stays payable.
    if (!rawCost) return false;
    // CR 107.4e — a `{2/W}` pip is castable whenever SOME leg combination is
    // affordable; the cheapest affordable legs are folded into the cost and the
    // rest of the probe (modifiers, extra mana) runs on that.
    if (hybridGenericPipCount(rawCost) > 0) {
        const resolved = solveHybridGenericLegs(
            player,
            card,
            rawCost,
            undefined,
            state
        );
        if (resolved === null) return false;
        rawCost = resolved;
    }
    // CR 107.4f — a cost with Phyrexian pips is castable whenever SOME mana-vs-
    // life split is affordable (each pip: its colour OR 2 life). Delegated to
    // the shared solver so the gate and the payment agree on the split space.
    // The solver folds the board's cost modifiers itself.
    // `state` is forwarded through (issue #1751 finding 1, live-probed
    // regression: Phyrexian Metamorph {3}{U/P} at 1 life with Mox Opal +
    // Metalcraft satisfied) so a board-dependent mana ability is visible to
    // the Phyrexian split solver exactly like it is to the plain-cost path
    // below — before this fix `solvePhyrexianSplit` never received `state` at
    // all, so `coloredCostLeftover` always saw an empty board here and Mox
    // Opal's Metalcraft-gated ability could never pay a Phyrexian pip.
    if (phyrexianPipCount(rawCost) > 0) {
        return (
            solvePhyrexianSplit(player, card, rawCost, undefined, state) !==
            null
        );
    }
    // Cost normalized without chosenX: string-X spells pay only their fixed
    // portion at the minimum (X = 0). User picks X at announcement.
    const cost = normalizeManaCost(rawCost);
    // CR 601.2f — an additional cost joins the total BEFORE increases and
    // reductions apply, exactly as `game.ts` folds it at the real payment step.
    if (opts.extraMana) {
        const entries2 = Object.entries(normalizeManaCost(opts.extraMana));
        for (let i = 0; i < entries2.length; i++) {
            const [sym, amt] = entries2[i];
            cost[sym] = (cost[sym] ?? 0) + amt;
        }
    }
    if (opts.chosenModeMana) {
        const modeMana = Object.entries(opts.chosenModeMana);
        for (let i = 0; i < modeMana.length; i++) {
            const [sym, amt] = modeMana[i];
            cost[sym] = (cost[sym] ?? 0) + amt;
        }
    }
    // CR 601.2f / 118.9d (ADR 0063, issues #1337 / #2970 / #2981) — fold the
    // board's cost-modifier static effects (Thalia's increase, Mana Matrix /
    // Planar Gate / Emry's `selfCostReduction`, the object-scoped exile-cast
    // tax) onto the probed cost, through the SAME `getCostModifiers` +
    // `applyCostModifiers` pair the real payment path uses — `announceCast`
    // and `finalizeTargetSelection` (`convex/game.ts`) both fold it onto
    // whatever cost the cast owes, for EVERY zone and mechanism, with no
    // carve-out. So this probe has none either: the fold is unconditional
    // once `state` is in hand, and every `costOverride` a branch hands in
    // (flashback / escape / madness / retrace / a graveyard-or-exile waiver's
    // empty cost / a permission's printed cost) is judged against the total
    // that will actually be charged.
    //
    // `bun run cr 118.6a`: "If an alternative cost is applied to an unpayable
    // cost, including an effect that allows a player to cast a spell without
    // paying its mana cost, the alternative cost may be paid." `bun run cr
    // 118.9d`: "If an alternative cost is being paid to cast a spell, any
    // additional costs, cost increases, and cost reductions that affect that
    // spell are applied to that alternative cost." A waiver IS an alternative
    // cost, so an increase applies on top of it — an increase added to an
    // empty cost is not empty.
    //
    // This was an opt-in flag until issue #2981, set on three branches
    // (hand-cast, library-top, alternative-cost) and forgotten by the other
    // eight. The free-exile waiver was the live instance: the gate offered a
    // Dauthi Voidwalker cast at zero under Thalia and the payment then owed
    // {1}, so the cast parked in `pendingCast` with no exit but
    // abort-announce-re-enumerate (the bot-freeze shape; for a human, a Cast
    // button that leads nowhere). Structural, not per-branch, so a new cast
    // mechanism cannot re-open the hole by omission.
    if (state) {
        // CR 601.2a — the CASTER, explicitly: `getCostModifiers` defaults to
        // `card.controllerId`, which is the ZONE OWNER for a cross-player
        // exile cast (Robber of the Rich) and not the announcing player.
        applyCostModifiers(
            cost,
            getCostModifiers(state, card, "spell", undefined, player.id)
        );
    }
    // CR 702.119a / 601.2f — the emerge reduction is a cost reduction too, so
    // it applies to the total the modifiers above produced.
    reduceGenericCost(cost, opts.extraReductionGeneric ?? 0);
    // CR 107.4e (issue #4934) — a guild-hybrid pip is mana owed too: left out,
    // a cost of hybrid pips alone (the ECL evoke trio's `{G/U}{G/U}`) read as
    // free and the gate offered a cast on no lands.
    const totalRequired =
        (cost.X ?? 0) +
        MANA_COLORS.reduce((sum, c) => sum + (cost[c] ?? 0), 0) +
        normalizedHybridPips(cost).length;
    if (totalRequired === 0) return true;
    // Issue #1695 (fourth-pass fix) — forward `state` down into
    // `coloredCostLeftover` purely for the board view; every one of THIS
    // function's ten call sites now passes it (see the param doc above), so
    // for the colored+generic portion checked right here, a board-dependent
    // mana ability is judged against the real board regardless of which cast
    // branch (hand/flashback/escape/madness/graveyard-permission/permanent-
    // permission/graveyard-grant/free-exile/alternative-cost) is asking, and
    // — since issue #1751 finding 1 — the Phyrexian branch above forwards
    // `state` too. `maxAffordableX`'s two call sites in moves.ts (the Bot's
    // X-ceiling enumeration) and every `genericManaShortfall` caller build
    // their own `coloredCostLeftover` probe the same way, forwarding their own
    // `state` (issue #1757 closed the last board-blind holdouts among them;
    // each documented at its own definition).
    // CR 601.2f / 609.4b — the plain printed-cost branch is the only one whose
    // `cost` IS the card's own mana cost: `costOverride` means an alternative
    // cost (flashback / escape / madness / graveyard permission), and
    // `extraMana` is the conditional-flash SURCHARGE, an additional cost. Both
    // are separate components of the total cost, so North Star's one-shot grant
    // must not reach them.
    const leftover = coloredCostLeftover(player, card, cost, {
        state,
        printedManaCostOnly:
            costOverride === undefined &&
            !opts.extraMana &&
            !opts.chosenModeMana,
    });
    // Remaining sources after the colored portion must cover the generic
    // ({cost.X}) portion.
    return leftover !== null && leftover >= (cost.X ?? 0);
}

/** CR 107.3 — the largest X the player could announce when casting `card` from
 *  hand: the mana left over once the fixed (X = 0) portion of the printed cost
 *  is covered. Returns 0 when the card has no variable {X} in its cost or the
 *  fixed portion is itself unaffordable. Used to widen the X-dependent
 *  target-legality gate ({@link hasEnoughLegalTargets}) so a spell like Dominate
 *  ({X}{1}{U}{U}, "target creature with mana value X or less") is judged
 *  castable whenever ANY reachable X exposes a legal target — not only X = 0.
 *  For an unrestricted X, cost modifiers are not folded here, and since issue
 *  #2981 `canPotentiallyPayCost` folds them on every branch, so the two
 *  deliberately differ (a restricted X prices every candidate, below). A
 *  REDUCTION makes this under-estimate the ceiling, which is safe: a
 *  narrower X range never offers a cast the probe would refuse. An INCREASE
 *  makes it over-estimate, so a high X can widen the target-legality gate past
 *  what the caster could announce — harmless today, because the probe still
 *  has the final say on whether "cast" is offered at all, and the announcement
 *  re-prices the chosen X. Folding here would need the per-X fold the Bot's
 *  enumerator already does (`moves.ts`), not a hoisted one.
 *
 *  `state`, when passed, is forwarded into `coloredCostLeftover` (issue #1751
 *  finding 5) so a board-dependent mana ability contributes to the X ceiling.
 *  `hasEnoughLegalTargets` passes its own `state` param; the Bot's move
 *  enumerator (`enumerateCastMoves` in moves.ts), which also consumes this
 *  function for its `X = 0..N` range, now passes its own `state` param too
 *  (issue #1757 — previously omitted, so a board-dependent mana source
 *  reached a higher ceiling at the gate than the Bot ever enumerated; the
 *  Bot under-used X spells even though the eventual `planManaPayment` tap
 *  plan could have covered a larger X). Every current caller of this function
 *  passes `state`, so the ceiling this returns matches the castability gate's
 *  everywhere. Each candidate X is still re-checked by `planManaPayment`
 *  before a move is emitted, so a future board-blind caller (or a genuine
 *  divergence between this greedy model and `planManaPayment`'s) would still
 *  only ever be filtered, never over-offered — but that safety net is not why
 *  the ceiling agrees today; the ceiling agrees because both callers now pass
 *  the same board. */
export function maxAffordableX(
    player: PlayerState,
    card: CardInstanceState,
    state?: GameState
): number {
    const rawCost = getInstanceManaCost(card);
    if (!rawCost || typeof rawCost.X !== "string") return 0;
    const cost = normalizeManaCost(rawCost);
    const leftover = coloredCostLeftover(player, card, cost, { state });
    if (!rawCost.xSpendColors?.length) {
        return leftover === null ? 0 : Math.max(0, leftover - (cost.X ?? 0));
    }
    // CR 107.4b / 601.2f / 601.2h — "Spend only [colour(s)] mana on X": a
    // reduction or delve can pay X, and only mana of the permitted colours pays
    // the rest. Each candidate is priced through the SAME modifiers and coverage
    // the payment uses, so the ceiling agrees with it in both directions. Cost is
    // monotone in X, so the first miss ends the search; the bound counts every
    // source plus the whole reduction, which no X above can beat.
    const modifiers = state
        ? getCostModifiers(state, card, "spell", undefined, player.id)
        : undefined;
    const xFactor =
        typeof rawCost.xFactor === "number" && rawCost.xFactor > 0
            ? rawCost.xFactor
            : 1;
    const bound =
        buildManaSourceUnits(player, card, { state }).length +
        (modifiers?.reductionGeneric ?? 0) +
        // CR 118.7c — a coloured excess comes off the generic component.
        Object.values(modifiers?.reductionColored ?? {}).reduce(
            (sum, n) => sum + n,
            0
        );
    let best = 0;
    for (let x = 1; x * xFactor <= bound; x++) {
        const priced = normalizeManaCost(rawCost, { chosenX: x });
        if (modifiers) applyCostModifiers(priced, modifiers);
        const left = coloredCostLeftover(player, card, priced, { state });
        if (left === null || left < (priced.X ?? 0)) break;
        best = x;
    }
    return best;
}

/** CR 107.3a / 702.33a (issue #2141) — the X ceiling for a cast whose X lives
 *  in a paid Kicker's `{X}` rather than the printed cost ("Kicker {X}",
 *  Verdeloth the Ancient). `fixedCost` is the WHOLE normalized cast cost with
 *  X priced at 0 (printed cost plus every paid Kicker's fixed part);
 *  `xPerUnit` is how much generic mana one point of X adds across the paid
 *  Kickers. Same greedy leftover as {@link maxAffordableX}, so both X sources
 *  are bounded by the one castability model; each candidate X is still
 *  re-priced by the caller's tap plan, so this only bounds the search. */
export function maxAffordableXOverCost(
    player: PlayerState,
    card: CardInstanceState,
    fixedCost: Record<string, number>,
    xPerUnit: number,
    state?: GameState
): number {
    if (xPerUnit <= 0) return 0;
    const leftover = coloredCostLeftover(player, card, fixedCost, { state });
    if (leftover === null) return 0;
    return Math.floor(Math.max(0, leftover - (fixedCost.X ?? 0)) / xPerUnit);
}

/** CR 601.2g (`payWith`, ADR 0063) — how many GENERIC pips of `cost` the
 *  caster's MANA alone cannot cover, i.e. the minimum number of chosen
 *  resources (delve exiles) they are FORCED to spend on this cast. Uses the
 *  same greedy one-source-one-mana model as the castability gate, with the
 *  payWith pseudo-sources deliberately EXCLUDED — including them would answer
 *  its own question and always return 0.
 *
 *  Returns `Infinity` when the COLOURED portion itself is uncoverable: delve
 *  never pays a coloured pip (CR 702.66a), so no number of exiles rescues that
 *  cast. `cost` must already carry the CR 601.2f reductions
 *  (`applyCostModifiers`), matching what the announce path parks.
 *
 *  `state`, when passed, is forwarded into `coloredCostLeftover` (issue
 *  #1757) so a board-dependent mana source contributes to the leftover this
 *  shortfall is computed from — closing the same gap `maxAffordableX` closed
 *  for the X ceiling. Without it, a self-referential source (Mox Opal's
 *  Metalcraft, Fanatic of Rhonas's Ferocious) is invisible to
 *  `getProducibleManaUnits`'s board-blind fallback and contributes NO mana at
 *  all, understating the leftover and OVER-stating the forced minimum —
 *  `buildDelveExileChoice`'s `min` (and, when `min === max ===
 *  eligible.length`, `collapseForcedDelvePick`'s silent auto-exile of the
 *  WHOLE graveyard) would force more delve than the real board requires. Every
 *  current caller — `moves.ts`'s `enumerateCastMoves` (the Bot's cast-move
 *  enumeration), `applyMove.ts`'s `applyDelveExileForSearch` (the search
 *  leaf's delve replay, shared by `search.ts`'s `applyMoveInSearch`), and
 *  every `game.ts` `buildDelveExileChoice` call site (hand-cast, targeted
 *  cast, post-convoke) — has a `state` in scope and now passes it, so this
 *  gap is closed catalogue-wide, not merely documented. */
export function genericManaShortfall(
    player: PlayerState,
    card: CardInstanceState,
    cost: Record<string, number>,
    state?: GameState
): number {
    // CR 702.66a / 107.4b — a restricted X point mana cannot pay is a forced
    // exile too. Each point handed to delve frees one source for the rest, so
    // the first count that lets mana cover the pips is the minimum.
    const restricted = restrictedXPipCount(cost);
    for (let delved = 0; delved <= restricted; delved++) {
        const priced = { ...cost };
        takeGenericPoints(priced, delved);
        const leftover = coloredCostLeftover(player, card, priced, {
            payWith: false,
            state,
        });
        if (leftover === null) continue;
        return delved + Math.max(0, (priced.X ?? 0) - leftover);
    }
    return Infinity;
}

/** CR 601.2f — the split prompt for a restricted X (`ManaCost.xSpendColors`).
 *  Reductions and delve land on X first (`takeGenericPoints`), which leaves the
 *  cost payable in the most ways, so the caster only has a real decision when
 *  the spell reads the mana spent on X (`noteManaSpent`) and at least two splits
 *  are affordable; otherwise `undefined` and X-first stands. An option `k` moves
 *  `k` covered points back onto X, taking them off the fixed generic instead.
 *  Asked after delve has been answered, so only mana pays what is left. */
export function buildRestrictedXSplitChoice(
    player: PlayerState,
    card: CardInstanceState,
    cost: Record<string, number>,
    chosenX: number | undefined,
    state: GameState
): RestrictedXSplitChoice | undefined {
    const rawCost = getInstanceManaCost(card);
    const colors = rawCost?.xSpendColors;
    if (!rawCost || !colors?.length || typeof rawCost.X !== "string") {
        return undefined;
    }
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (!def?.noteManaSpent) return undefined;
    const xFactor =
        typeof rawCost.xFactor === "number" && rawCost.xFactor > 0
            ? rawCost.xFactor
            : 1;
    const key = restrictedXCostKey(colors);
    const covered = (chosenX ?? 0) * xFactor - (cost[key] ?? 0);
    const movable = Math.min(covered, cost.X ?? 0);
    const options: number[] = [];
    for (let points = 0; points <= movable; points++) {
        const priced = withPointsOnRestrictedX(cost, key, points);
        const leftover = coloredCostLeftover(player, card, priced, {
            payWith: false,
            state,
        });
        if (leftover !== null && leftover >= (priced.X ?? 0)) {
            options.push(points);
        }
    }
    return options.length >= 2 ? { options } : undefined;
}

/** `cost` with `points` moved from the fixed generic onto the restricted X
 *  key — the priced outcome of one {@link buildRestrictedXSplitChoice} option. */
export function withPointsOnRestrictedX(
    cost: Record<string, number>,
    key: string,
    points: number
): Record<string, number> {
    const priced = { ...cost };
    if (points <= 0) return priced;
    priced[key] = (priced[key] ?? 0) + points;
    priced.X = (priced.X ?? 0) - points;
    if (priced.X <= 0) delete priced.X;
    return priced;
}

/** CR 117.1b: some spells have phase-limited casting windows (e.g. Berserk
 *  "cast only before the combat damage step"). Returns true when the card
 *  either has no restriction or the current phase is in its allow-list. */
export function passesCastPhaseRestriction(
    state: GameState,
    card: CardInstanceState
): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return true;
    const def = tryGetDefinition(cardId);
    const restriction = def?.castPhaseRestriction;
    if (
        restriction &&
        restriction.length > 0 &&
        !restriction.includes(state.phase)
    ) {
        return false;
    }
    if (
        def?.castTurnRestriction === "opponent" &&
        state.activePlayerId === card.controllerId
    ) {
        return false;
    }
    // CR 117.1b — "during your turn" only (Camouflage). The controller must be
    // the active player.
    if (
        def?.castTurnRestriction === "self" &&
        state.activePlayerId !== card.controllerId
    ) {
        return false;
    }
    // CR 601.3 — "Cast this spell only if no permanent[s] named <this name>
    // are on the battlefield" (FEM Tidal Influence). The match uses the printed
    // card name (CR 201.2); any permanent on either battlefield sharing the
    // spell's name blocks the cast.
    if (def?.castUniqueByName && def.name) {
        const nameClash = state.players.some((p) =>
            p.battlefield.some(
                (perm) =>
                    (copyExceptName(perm) ??
                        tryGetDefinition(
                            (perm.card as { id?: string }).id ?? ""
                        )?.name) === def.name
            )
        );
        if (nameClash) return false;
    }
    return true;
}

// `hasColor`, `resolveMvFilter`, `matchesMvFilter`, `matchesBattlefieldController`
// (ADR 0068 / issue #1408, T1) and `mvOfStackItem`,
// `spellMatchesExcludeTypeFilter`, `spellMatchesCreaturePtFilter`,
// `spellWouldDestroyLandControlledBy` (ADR 0068 / issue #1409, T2) moved to
// `./targetFilters` — imported above and re-exported for backward
// compatibility with existing callers.

/** Returns all legal targets for a spell/ability with the given target
 *  requirement. `sourceColors` are the colors of the casting spell or the
 *  activating permanent (CR 202.2); when provided, protected permanents
 *  (CR 702.16b) are excluded. `casterId` is required when
 *  `requirement.controller` is "you" / "opponent" — the relationship is
 *  resolved relative to the chooser. `chosenX` is required when the
 *  requirement carries a `mvFilter` whose bounds use the `"X"` placeholder
 *  (CR 107.3 / 202.3, e.g. Spell Blast). */

/** Filter fields shared by TargetRequirement and PendingTarget that constrain a
 *  PERMANENT target by its OWN (source-independent) characteristics. Source-
 *  dependent gates — controller relationship (matchesBattlefieldController),
 *  protection-from-color (isProtectedFromColors) and continuous permanent-guard
 *  / hexproof / shroud (isGuardedAgainst) — are NOT here: they need the source's
 *  colors / card-kind / controller and are enforced separately at both sites.
 *  `mvFilter` is assumed already X-resolved by the caller (resolveMvFilter). */
export interface IntrinsicPermanentTargetFilters {
    subtypeFilter?: string | string[];
    supertypeFilter?: string | string[];
    excludeSubtypes?: string | string[];
    excludeSupertypes?: string | string[];
    excludeTypes?: CardType | CardType[];
    requireTypes?: CardType | CardType[];
    excludeColors?: Color | Color[];
    colorFilter?: Color;
    colorFilterAny?: ReadonlyArray<Color>;
    colorCountFilter?: { min?: number; max?: number };
    tappedFilter?: "tapped" | "untapped";
    combatRoleFilter?: CombatRole | CombatRole[];
    requireAbility?: string;
    requireAbilityAny?: ReadonlyArray<string>;
    excludeAbility?: string;
    excludeInstanceIds?: ReadonlyArray<string>;
    powerFilter?: { min?: number; max?: number };
    toughnessFilter?: { min?: number; max?: number };
    totalPowerToughnessFilter?: { min?: number; max?: number };
    powerOrToughnessFilter?: { min?: number; max?: number };
    mvFilter?: { min?: number; max?: number; equals?: number };
    isToken?: boolean;
    attachedToFilter?: {
        types?: CardType | CardType[];
        controlledBy?: TargetRequirement["controller"];
    };
}

/** THE single authority on whether a permanent passes a target requirement's
 *  intrinsic filters (CR 109.1 / 115 / 202 / 205 / 613 / 701.26). Returns
 *  `null` when the permanent is a legal target, else a short human-readable
 *  reason. BOTH `getLegalTargets` (the offered set) and the `selectTarget`
 *  mutation (the accepted set — the authoritative anti-spoof gate) route every
 *  permanent candidate through this, so the two sets can never diverge. This
 *  closes the Phelia bug class: a filter honored by one site but silently
 *  dropped by the other (letting the client offer — and the server accept — a
 *  permanent the offered set excluded).
 *
 *  ADR 0068 / issue #1408 (T1) — a thin wrapper over the target-filter
 *  registry (`targetFilters.ts`): builds the `IntrinsicPermanentTargetFilters`
 *  input into the registry's `PermanentFilterValues` shape (normalizing the
 *  `string | string[]` shorthand fields the same way `pendingTargetFiltersFromRequirement`
 *  does) and runs `checkPermanentTargetFilters`. `controller` is intentionally
 *  absent from `f` (this predicate never took it) and from the values passed
 *  through, so its registry entry is always skipped here — unchanged behavior
 *  from before this refactor. The registry is now the ONE implementation;
 *  adding a new intrinsic filter means adding a registry entry, which wires
 *  both `getLegalTargets` and `selectTarget` at once (still has to be carried
 *  across the async choice by `pendingTargetFiltersFromRequirement`). */
export function intrinsicPermanentTargetViolation(
    state: GameState,
    card: CardInstanceState,
    f: IntrinsicPermanentTargetFilters
): string | null {
    const ctx: TargetFilterCtx = {
        state,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        activePlayerId: state.activePlayerId,
    };
    const values: PermanentFilterValues = {
        subtypeFilter: shorthandArray(f.subtypeFilter),
        supertypeFilter: shorthandArray(f.supertypeFilter),
        excludeSubtypes: shorthandArray(f.excludeSubtypes),
        excludeSupertypes: shorthandArray(f.excludeSupertypes),
        excludeTypes: shorthandArray(f.excludeTypes),
        requireTypes: shorthandArray(f.requireTypes),
        excludeColors: shorthandArray(f.excludeColors),
        colorFilter: f.colorFilter,
        colorFilterAny: shorthandArray(f.colorFilterAny),
        colorCountFilter: f.colorCountFilter,
        tappedFilter: f.tappedFilter,
        combatRoleFilter:
            shorthandArray(f.combatRoleFilter) === undefined
                ? undefined
                : f.combatRoleFilter,
        requireAbility: f.requireAbility,
        requireAbilityAny: shorthandArray(f.requireAbilityAny),
        excludeAbility: f.excludeAbility,
        excludeInstanceIds: shorthandArray(f.excludeInstanceIds),
        powerFilter: f.powerFilter,
        toughnessFilter: f.toughnessFilter,
        totalPowerToughnessFilter: f.totalPowerToughnessFilter,
        powerOrToughnessFilter: f.powerOrToughnessFilter,
        mvFilter: f.mvFilter,
        isToken: f.isToken,
        attachedToFilter: f.attachedToFilter
            ? {
                  types: shorthandArray(f.attachedToFilter.types),
                  controlledBy: f.attachedToFilter.controlledBy,
              }
            : undefined,
    };
    return checkPermanentTargetFilters(ctx, card, values);
}

/** Every characteristic of the SOURCE whose targets are being enumerated —
 *  the one bundle `getLegalTargets` takes, replacing what used to be four
 *  independent positional parameters (`sourceColors`, `sourceTypes`,
 *  `sourceSubtypes`, `sourceIsSpell`, plus a trailing `sourceSupertypes`).
 *
 *  **Every field is REQUIRED, and that is the point.** Source-quality gates
 *  (CR 702.16 protection, CR 611 `cantBeTargeted` guards) read several
 *  independent dimensions, and the offered set (`getLegalTargets`) and the
 *  accepted set (`selectTarget`) must agree on all of them. While they were
 *  separate defaulted positionals, a call site could supply three and silently
 *  omit the fourth — which is exactly what happened to
 *  `raiseTriggerTargetSelection`: it passed colours/types/subtypes and took
 *  the `[]` default for supertypes, so a supertype-bearing protection quality
 *  was invisible on the entire triggered-ability path (issue #1120 review). As
 *  ONE object with no optional members, omitting a dimension is a compile
 *  error, and adding a future dimension makes the compiler enumerate every
 *  construction site.
 *
 *  Do NOT hand-assemble one in engine code — use `targetingSourceFromCard`,
 *  `pendingTargetingSource`, or the explicit `NO_TARGETING_SOURCE`. A guard
 *  test (`gre/__tests__/protectionQuality.test.ts`) fails if production code
 *  spreads over `NO_TARGETING_SOURCE` to build a partial bundle. */
export interface TargetingSource {
    /** CR 202.2 — the source's live colours (empty = colourless, CR 105.2c). */
    colors: readonly Color[];
    /** CR 109.5 / 205.2 — the source's live card types. */
    types: readonly CardType[];
    /** CR 109.5 / 205.3 — the source's live subtypes ("Aura spells"). */
    subtypes: readonly string[];
    /** CR 205.4a / 702.16a — the source's live supertypes. */
    supertypes: readonly CardSupertype[];
    /** CR 113.3 — a spell, vs an activated/triggered ability. `undefined` when
     *  the caller genuinely doesn't know (kept distinct from `false`, which
     *  asserts "not a spell", because `spells only` guards read the three-way
     *  distinction). */
    isSpell: boolean | undefined;
    /** CR 115.5 — the source's own stack-item id when the source IS an item
     *  on the stack choosing targets (a triggered ability, CR 603.3d; a
     *  (copy-)retargeted spell), else `undefined`. "A spell or ability on the
     *  stack is an illegal target for itself": `getLegalTargets` hands it to
     *  `checkSpellTargetFilters`, which refuses that candidate. Set only by
     *  `pendingTargetingSource` (from `pendingTargetSelfStackItemId`) and
     *  `targetingSourceFromStackItem`. */
    stackItemId: string | undefined;
}

/** The explicit "no source characteristics are known or relevant" bundle.
 *  Every source-quality gate is inert against it — no protection quality
 *  matches, no source-narrowed guard fires. Named (rather than an implicit
 *  `[]` default) so a call site that genuinely has no source SAYS so, and is
 *  greppable. */
export const NO_TARGETING_SOURCE: TargetingSource = Object.freeze({
    colors: Object.freeze([]) as readonly Color[],
    types: Object.freeze([]) as readonly CardType[],
    subtypes: Object.freeze([]) as readonly string[],
    supertypes: Object.freeze([]) as readonly CardSupertype[],
    isSpell: undefined,
    stackItemId: undefined,
});

/** The TOTAL projection of a card object (hand card being cast, battlefield
 *  permanent whose ability is activating, stack item retargeting) into its
 *  targeting characteristics. Reads colours through the layer-aware authority
 *  and types/supertypes LIVE (CR 205.2 / 205.4a), so an animated artifact or a
 *  supertype-stripped legend is judged by what it currently is. */
export function targetingSourceFromCard(
    card: CardInstanceState,
    isSpell: boolean | undefined
): TargetingSource {
    const characteristics = protectionSourceCharacteristics(card);
    return {
        colors: characteristics.colors,
        types: characteristics.types,
        subtypes: card.subtypes,
        supertypes: characteristics.supertypes,
        isSpell,
        stackItemId: undefined,
    };
}

/** `targetingSourceFromCard` for a source that is an item ON THE STACK (a spell
 *  copy whose targets may change, CR 707.10c): the same characteristics, plus
 *  its own id so CR 115.5 keeps it from targeting itself. */
export function targetingSourceFromStackItem(
    item: StackItem,
    isSpell: boolean | undefined
): TargetingSource {
    return { ...targetingSourceFromCard(item, isSpell), stackItemId: item.id };
}

/** CR 702.16 — the ONE projection from a `TargetingSource` into the protection
 *  predicate's own source view. Both CR 702.16b consult sites read it: the
 *  OFFERED set (`getLegalTargets`, just below) and the ACCEPTED set
 *  (`game.ts::selectTarget`). Neither may hand-assemble the bundle — that is
 *  how the two sides diverge on a quality family, and a guard test
 *  (`gre/__tests__/protectionQuality.test.ts`) fails on any production file
 *  that writes one out.
 *
 *  `TargetingSource.isSpell` is three-way (`undefined` = "the caller genuinely
 *  doesn't know", which in practice means `NO_TARGETING_SOURCE` — no source at
 *  all). `ProtectionSourceView.isSpell` is a plain boolean, so the projection
 *  narrows: no located source ⇒ not a spell ⇒ the CR 702.16a spell-restricted
 *  quality is inert, exactly like every other quality family against
 *  `NO_TARGETING_SOURCE` (whose `colors`/`types`/`supertypes` are empty too).
 *  This is a narrowing of "there is no source", NOT a default standing in for
 *  a site that failed to say (issue #2296). */
export function protectionSourceFromTargeting(
    source: TargetingSource,
    controllerId: string | undefined
): ProtectionSourceView {
    return {
        colors: source.colors,
        types: source.types,
        supertypes: source.supertypes,
        subtypes: source.subtypes,
        controllerId,
        isSpell: source.isSpell === true,
    };
}

/** CR 611 — the ONE projection from a `TargetingSource` into the
 *  `permanent-guard` predicate's source view (`isGuardedAgainst`'s
 *  `cantBeTargeted` clause). Every server consult site reads it — the OFFERED
 *  set (`getLegalTargets`), the ACCEPTED set (`game.ts::selectTarget`) and the
 *  CR 608.2b resolution re-check (`state.ts`) — so no source narrowing (CR
 *  202.2 colour, card types, subtypes, CR 113.3 spell bit) can be honoured on
 *  one side and dropped on another. `controllerId` is the acting player
 *  (CR 702.11b hexproof's own-controller allowance). */
export function guardSourceFromTargeting(
    source: TargetingSource,
    controllerId: string | undefined
): GuardActionSource {
    const { types, subtypes, isSpell, colors } = source;
    return { types, subtypes, isSpell, colors, controllerId };
}

/** The targeting characteristics of the source whose target-selection is in
 *  progress. Locates it the way every `getPendingTargetSource*` helper does —
 *  copy-retarget / retarget / trigger → the stack item; ability → the
 *  battlefield permanent; cast → the hand card — then delegates to
 *  `targetingSourceFromCard`, so all five dimensions are derived together and
 *  none can be forgotten. `NO_TARGETING_SOURCE` when the source can't be
 *  located. */
export function pendingTargetingSource(
    state: GameState,
    cardInstanceId: string,
    /** Accepts the RAW `PendingTarget["kind"]`, absent included: the cast
     *  builder omits it, and resolving the default here (rather than at each
     *  caller's `?? "cast"`) is what keeps the offered set, the accepted set
     *  and the client's gate on one derivation — issue #2296 review. */
    rawKind: PendingTarget["kind"]
): TargetingSource {
    const kind = resolvePendingTargetKind(rawKind);
    // CR 113.3 — only a cast / (copy-)retargeted spell is a spell; an
    // activated or triggered ability is not. Same shared derivation the client
    // gate reads (`src/lib/targeting.ts`).
    const isSpell = pendingSourceIsSpell(rawKind);
    const source: CardInstanceState | undefined =
        kind === "copy-retarget" || kind === "retarget" || kind === "trigger"
            ? state.stack.find((x) => x.id === cardInstanceId)
            : state.players
                  .flatMap((p) => (kind === "ability" ? p.battlefield : p.hand))
                  .find((x) => x.id === cardInstanceId);
    if (!source) return NO_TARGETING_SOURCE;
    return {
        ...targetingSourceFromCard(source, isSpell),
        stackItemId: pendingTargetSelfStackItemId({
            kind: rawKind,
            cardInstanceId,
        }),
    };
}

/** CR 115.7a — a change of targets makes each new target legal for the object
 *  itself, so protection, hexproof and "you control" filters are read against
 *  the stack object's controller, not the player who picks (Psychic Battle's
 *  winner may be its opponent). Every other pending target is answered by the
 *  controller, so the selecting player stands. */
export function pendingTargetLegalityPlayer(
    state: GameState,
    pt: Pick<PendingTarget, "kind" | "cardInstanceId">,
    selectingPlayerId: string
): string {
    if (resolvePendingTargetKind(pt.kind) !== "retarget")
        return selectingPlayerId;
    return (
        state.stack.find((x) => x.id === pt.cardInstanceId)?.controllerId ??
        selectingPlayerId
    );
}

export function getLegalTargets(
    state: GameState,
    requirement: TargetRequirement,
    source: TargetingSource,
    casterId?: string,
    chosenX?: number,
    /** CR 601.2c (issue #1104) — targets already chosen under THIS SAME
     *  requirement, for a `sameController`-constrained multi-count pick
     *  (Barrin's Spite). Every existing call site scans for the WHOLE legal
     *  set up front (nothing chosen yet), so this defaults to empty — a
     *  `sameController` constraint then imposes no restriction on the
     *  offered set (correct: the FIRST pick of the pair is unconstrained by
     *  itself). Threaded through so a future incremental-pick caller (or a
     *  bot enumerator) CAN narrow the offered set to the sibling's
     *  controller once one half is chosen. */
    alreadySelected: readonly TargetSelection[] = [],
    /** Issue #1378 — the announcing trigger/ability source's LIVE effective
     *  power (CR 613 layer 7c), for a `mvFilter` bound of `"sourcePower"`
     *  (Guardian Scalelord). See `TargetRequirement.mvFilter`'s doc comment
     *  (`cards/types.ts`) for the CR 603.3d snapshot-timing rationale.
     *  Undefined for every caller that doesn't need it — `resolveMvFilter`
     *  falls back to 0, matching every other left-play convention. */
    sourcePower?: number,
    /** CR 702.96b (issue #3215) — Overload. An OVERLOADED cast "won't require
     *  any targets. It may affect objects that couldn't be chosen as legal
     *  targets if the spell were cast without its overload cost being paid",
     *  so the sweep it resolves against keeps every INTRINSIC filter the
     *  printed requirement states and drops every TARGETING restriction —
     *  protection (CR 702.16b),
     *  a CR 611 permanent guard,
     *  hexproof (CR 702.11b),
     *  shroud (CR 702.18)
     *  and the protection-from-everything quality (CR 702.16j).
     *  Threaded as an option on THIS function rather
     *  than answered by a second scan of the board, so the "which objects match
     *  this requirement" derivation stays one authority (ADR 0068) and an
     *  overload sweep can never disagree with the targets the same card offers
     *  in its printed mode. Only `overloadAffectedTargets` (`gre/overload.ts`)
     *  passes it; every other caller is asking about real TARGETS, where these
     *  gates are the whole point. */
    options?: { ignoreTargetingRestrictions?: boolean }
): TargetSelection[] {
    const ignoreTargetingRestrictions =
        options?.ignoreTargetingRestrictions === true;
    const targets: TargetSelection[] = [];
    const {
        colors: sourceColors,
        types: sourceTypes,
        subtypes: sourceSubtypes,
        isSpell: sourceIsSpell,
    } = source;
    // CR 702.16 — the source's characteristics, bundled ONCE for the single
    // protection predicate every consult site shares (`isProtectedFrom`), and
    // through the SAME projection the accepted set (`selectTarget`) uses.
    const protectionSource: ProtectionSourceView =
        protectionSourceFromTargeting(source, casterId);
    // CR 611 — the same source, projected ONCE for the `permanent-guard`
    // predicate (CR 702.11b — `casterId` is the source's controller, so
    // hexproof bars only an opponent-controlled source).
    const guardSource = guardSourceFromTargeting(source, casterId);

    // CR 601.2c same-controller cross-slot constraint (issue #1104) — the
    // sibling's live controllerId, if one applies (see `siblingControllerIdFor`
    // doc). Computed ONCE, not per-candidate.
    const siblingControllerId = siblingControllerIdFor(
        state,
        requirement.sameController,
        alreadySelected
    );
    // CR 601.2c — "controlled by different players": the controllers the
    // earlier picks of this requirement already took.
    const pickedControllerIds = pickedControllerIdsFor(
        state,
        requirement.differentControllers,
        alreadySelected
    );

    const reqTypes = Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];

    // CR 400.7 / 109.2: graveyard-zone target (Regrowth, etc.). Handled in a
    // dedicated branch — graveyard cards aren't permanents, so battlefield
    // filters (color/protection/tap-state) don't apply. CR 109.3 / 102.1 /
    // 202.3 — the CARD-kind filters (`controller` — the graveyard's OWNER,
    // not `card.controllerId` — and `mvFilter`), routed through the SINGLE
    // shared authority — the target-filter registry (ADR 0068 / issue
    // #1410, T3). The `selectTarget` mutation runs the SAME
    // `checkCardTargetFilters` against the submitted target, so the offered
    // set and the accepted set can't diverge — the card-flavored half of the
    // Phelia bug class (this also fixes a real latent gap: the pre-T3
    // `selectTarget` graveyard-card branch never implemented
    // `controller: "active"` at all). The CardType filter itself (`type` /
    // `cardTypes` below) is STRUCTURAL (ADR 0068's `StructuralKey`), not a
    // registry filter.
    if (requirement.zone === "graveyard") {
        const wantsAnyCard = reqTypes.includes("card");
        const cardTypes = reqTypes.filter(
            (t) =>
                t !== "player" && t !== "any" && t !== "spell" && t !== "card"
        );
        const cardValues = lowerCardFilters(requirement, chosenX, sourcePower);
        const cardFilterCtx: TargetFilterCtx = {
            state,
            sourceColors,
            sourceTypes,
            sourceSubtypes,
            chooserId: casterId,
            activePlayerId: state.activePlayerId,
            sourceIsSpell,
            siblingControllerId,
        };
        const playerList = state.players;
        for (let k = 0; k < playerList.length; k++) {
            const player = playerList[k];
            const cardList = player.graveyard;
            for (let m = 0; m < cardList.length; m++) {
                const card = cardList[m];
                if (
                    !wantsAnyCard &&
                    !cardTypes.some((t) => card.types.includes(t as never))
                ) {
                    continue;
                }
                if (checkCardTargetFilters(cardFilterCtx, card, cardValues)) {
                    continue;
                }
                targets.push({
                    type: "graveyard-card",
                    id: card.id,
                    playerId: player.id,
                });
            }
        }
        // CR 601.2c — exclude objects already chosen under THIS SAME
        // requirement (see `isAlreadySelectedTarget`'s doc).
        return targets.filter(
            (t) => !isAlreadySelectedTarget(t, alreadySelected)
        );
    }

    // CR 114: "spell-or-permanent" targets any permanent (not just
    // damageable) + any spell on the stack.
    const wantsSpellOrPermanent = reqTypes.includes("spell-or-permanent");
    // Check for permanent-targeting types (CardType values)
    const wantsAny = reqTypes.includes("any");
    const wantsSpell = reqTypes.includes("spell") || wantsSpellOrPermanent;
    const permanentTypes = reqTypes.filter(
        (t) =>
            t !== "player" &&
            t !== "any" &&
            t !== "spell" &&
            t !== "spell-or-permanent" &&
            t !== "card"
    );
    const colorFilter = requirement.colorFilter;
    // CR 202.2 — OR-over-colors filter ("a black or red source"). A target is
    // legal iff it is at least one of these colors. Players (colorless) are
    // excluded when set, same as the single-color `colorFilter`.
    const colorFilterAny = requirement.colorFilterAny;
    // ADR 0068 (issue #1408 T1, tightened by issue #1824) — the PERMANENT-kind
    // filter values, lowered ONCE through the registry's own `lower()` loop.
    // This used to be a hand-written literal at the `checkPermanentTargetFilters`
    // call below, spelling out one line per filter; `PermanentFilterValues` is a
    // `Partial<>`, so a forgotten line was not a type error and the OFFERED set
    // silently drifted open one filter at a time (proven live: adding
    // `controlledSinceTurnStart` to `TargetRequirement` left this map's omission
    // at `tsc` exit 0). `lowerPermanentFilters` iterates `PERMANENT_FILTER_KEYS`
    // — the very list `checkPermanentTargetFilters` loops — so the offered set
    // is derived from the same key list the check runs, by construction. Same
    // shape as the card branch (`lowerCardFilters`) and the spell branch
    // (`lowerSpellFilters`) below, and the same call the carry step
    // (`pendingTargetFiltersFromRequirement`) makes.
    const permanentValues = lowerPermanentFilters(
        requirement,
        chosenX,
        sourcePower
    );

    // CR 115.4: "any target" means any creature, planeswalker, player, or
    // battle — the four object types that can be damaged (CR 120.3).
    const battlefieldControllerFilter = requirement.controller ?? "any";
    if (wantsAny || wantsSpellOrPermanent || permanentTypes.length > 0) {
        const playerList2 = state.players;
        for (let k = 0; k < playerList2.length; k++) {
            const player = playerList2[k];
            // CR 109.3 / 102.1 — `controller` filter restricts legal
            // battlefield targets to the caster's / an opponent's / the active
            // player's permanents (Simulacrum "you", Nettling Imp "opponent",
            // Arcum's Whistle "active"). Shared with the selectTarget mutation
            // via matchesBattlefieldController so the offered and accepted sets
            // can't diverge. A permanent always lives on its controller's
            // battlefield, so `player.id` is the controllerId here.
            if (
                !matchesBattlefieldController(
                    player.id,
                    casterId,
                    state.activePlayerId,
                    battlefieldControllerFilter
                )
            ) {
                continue;
            }
            const cardList2 = player.battlefield;
            for (let m = 0; m < cardList2.length; m++) {
                const card = cardList2[m];
                const matchesAny =
                    wantsAny &&
                    DAMAGEABLE_PERMANENT_TYPES.some((t) =>
                        card.types.includes(t)
                    );
                const matchesExplicit = permanentTypes.some((t) =>
                    card.types.includes(t as never)
                );
                if (!matchesAny && !wantsSpellOrPermanent && !matchesExplicit)
                    continue;
                // CR 109.1 / 115 / 202 / 205 / 613 / 701.26 / 109.3 / 102.1 /
                // 302.6 / 400.7 — every permanent-kind filter (including
                // `controller` and `controlledSinceTurnStart`), routed through
                // the SINGLE shared authority — the target-filter registry
                // (ADR 0068 / issue #1408). The values come from
                // `lowerPermanentFilters` (see `permanentValues` above), and
                // the selectTarget mutation runs the SAME
                // `checkPermanentTargetFilters` over the SAME lowered values
                // (read back off the `PendingTarget` by
                // `permanentFilterValuesFromCarrier`), so the offered set and
                // the accepted set can't diverge (the Phelia bug class) — both
                // halves derived from `PERMANENT_FILTER_KEYS`, neither
                // hand-written.
                // `controller` is ALSO re-checked here per-candidate (redundant
                // with the per-player `matchesBattlefieldController` gate
                // above, kept for its early-continue efficiency) — both run
                // the exact same predicate, so this can never disagree.
                // Source-DEPENDENT gates (protection / guard) stay below —
                // they need the source's colors/kind, not a requirement field.
                const filterCtx: TargetFilterCtx = {
                    state,
                    sourceColors,
                    sourceTypes,
                    sourceSubtypes,
                    chooserId: casterId,
                    activePlayerId: state.activePlayerId,
                    sourceIsSpell,
                    siblingControllerId,
                    pickedControllerIds,
                };
                if (
                    checkPermanentTargetFilters(
                        filterCtx,
                        card,
                        permanentValues
                    )
                ) {
                    continue;
                }
                // CR 702.16b: protected permanents can't be targeted by
                // spells/abilities of the stated quality — a colour
                // (CR 702.16a), the PLAYER quality (issue #1748, "protection
                // from each of your opponents") for which `casterId` is the
                // source's controller, or a CHARACTERISTIC quality (issue
                // #1120, "protection from legendary creatures") read off the
                // source's live types/supertypes.
                // CR 702.96b — an overloaded sweep is not targeting, so this
                // gate and the guard below do not apply to it.
                if (
                    !ignoreTargetingRestrictions &&
                    isProtectedFrom(card, protectionSource)
                )
                    continue;
                // CR 611 — a continuous `permanent-guard` may bar targeting
                // entirely (Guardian Beast / shroud: "can't be the target of
                // spells or abilities"), or narrowed by source quality ("Aura
                // spells", "spells only" — CR 109.5 / 113.3). Read live.
                // CR 702.11b — a hexproof permanent is barred on the same path
                // for opponent-controlled sources only (own caster still legal).
                if (
                    !ignoreTargetingRestrictions &&
                    isGuardedAgainst(state, card, "cantBeTargeted", guardSource)
                )
                    continue;
                targets.push({ type: "permanent", id: card.id });
            }
        }
    }

    // Players have no color, so colorFilter / colorFilterAny /
    // colorCountFilter excludes them.
    // CR 109.3 / 102.1 / 506.2 — every PLAYER-kind filter (`controller` —
    // Word of Command's "target opponent" — and `playerAttackedThisTurn` —
    // Fire and Brimstone), routed through the SINGLE shared authority — the
    // target-filter registry (ADR 0068 / issue #1410, T3). The `selectTarget`
    // mutation runs the SAME `checkPlayerTargetFilters` against the
    // submitted target, so the offered set and the accepted set can't
    // diverge — the player-flavored half of the Phelia bug class.
    if (
        (wantsAny || reqTypes.includes("player")) &&
        !colorFilter &&
        !colorFilterAny &&
        !requirement.colorCountFilter
    ) {
        const playerValues = lowerPlayerFilters(requirement, chosenX);
        const playerFilterCtx: TargetFilterCtx = {
            state,
            sourceColors,
            sourceTypes,
            sourceSubtypes,
            chooserId: casterId,
            activePlayerId: state.activePlayerId,
            sourceIsSpell,
        };
        const playerList3 = state.players;
        for (let k = 0; k < playerList3.length; k++) {
            const player = playerList3[k];
            if (
                checkPlayerTargetFilters(playerFilterCtx, player, playerValues)
            ) {
                continue;
            }
            // CR 702.18 (applied to a player via CR 115.4) — a shrouded
            // player "can't be the target of spells or abilities". Unlike
            // hexproof/Guardian-Beast-style permanent guards, shroud has no
            // source-controller exception, so no `actionSource` is threaded.
            // Always-on gate (ADR 0068) — stays outside the registry.
            // CR 702.96b — likewise bypassed by an overloaded sweep, which
            // targets nothing.
            if (
                !ignoreTargetingRestrictions &&
                playerHasShroud(state, player.id)
            )
                continue;
            // CR 702.16b/i (applied to a player via CR 115.4) — a player with
            // protection from everything "can't be the target of spells or
            // abilities" from ANY source, their own included (The One Ring,
            // issue #674). Like shroud, an always-on gate with no
            // source-controller exception, so no `actionSource` is threaded.
            // `selectTarget` runs the SAME predicate against the submitted
            // target, so the offered set and the accepted set can't diverge.
            if (
                !ignoreTargetingRestrictions &&
                playerHasProtectionFromEverything(state, player.id)
            )
                continue;
            // CR 611.2a / 702.11c / 702.18a — a keyword the player gained until
            // end of turn (hexproof, hexproof from a colour, shroud) or a
            // permanent's static hexproof, narrowed by the same source projection the permanent guard reads.
            // `selectTarget` and the resolution re-check read the SAME
            // predicate.
            if (
                !ignoreTargetingRestrictions &&
                playerKeywordBarsTargeting(state, player, guardSource)
            )
                continue;
            targets.push({ type: "player", id: player.id });
        }
    }

    // CR 114.1: any spell or ability currently on the stack is a legal target
    // — except the item choosing targets itself, when it is already on the
    // stack (CR 115.5: a triggered ability chooses after it is put there, CR
    // 603.3d). `source.stackItemId` carries it into the shared check.
    // CR 113 / 114.1 / 202.2 / 202.3 / 208.2 / 601.2c / 701.8 / 702 — every
    // spell-kind filter (spellStackKind, controller, stackSourceTypeFilter,
    // spellTargetsInstanceIds, colorFilter, mvFilter, spellTypeFilter,
    // spellExcludeTypeFilter, spellCreaturePtFilter,
    // spellSingleTargetingController, spellWouldDestroyLandYouControl),
    // routed through the SINGLE shared authority — the target-filter registry
    // (ADR 0068 / issue #1409, T2). The selectTarget mutation runs the SAME
    // `checkSpellTargetFilters` against the submitted target, so the offered
    // set and the accepted set can't diverge (the spell-flavored half of the
    // Phelia bug class).
    if (wantsSpell) {
        const spellValues = lowerSpellFilters(requirement, chosenX);
        const spellFilterCtx: TargetFilterCtx = {
            state,
            sourceColors,
            sourceTypes,
            sourceSubtypes,
            chooserId: casterId,
            activePlayerId: state.activePlayerId,
            sourceIsSpell,
            targetingStackItemId: source.stackItemId,
        };
        const itemList = state.stack;
        for (let k = 0; k < itemList.length; k++) {
            const item = itemList[k];
            if (checkSpellTargetFilters(spellFilterCtx, item, spellValues)) {
                continue;
            }
            // `stackSourceId` (issue #1562 fixup) — the permanent whose
            // ability this stack item IS, survivable past `counter()`
            // splicing the item off `state.stack`. `item.triggerSourceId ??
            // item.id` is the same idiom used throughout `gre/state.ts` for
            // the CURRENTLY-resolving item; here it's captured for a
            // TARGETED item instead, at the one moment (candidate
            // generation, while still on the stack) the id is knowable.
            targets.push({
                type: "spell",
                id: item.id,
                stackSourceId: item.triggerSourceId ?? item.id,
            });
        }
    }

    // CR 601.2c — exclude objects already chosen under THIS SAME requirement
    // (see `isAlreadySelectedTarget`'s doc) — the offered-set half of the
    // distinct-targets invariant (Magma Burst's kicked "another target" is
    // the first catalogue card whose `count: 2` requirement made the gap
    // observable, but the invariant is general, not card-specific).
    return targets.filter((t) => !isAlreadySelectedTarget(t, alreadySelected));
}

/** Colors of the source whose target-selection is in progress (CR 202.2).
 *  Used to enforce CR 702.16b at cast-time target validation. For spells the
 *  source is the hand card; for activated abilities it's the battlefield
 *  permanent; for a "copy-retarget" the source is the spell COPY on the stack
 *  (CR 707.10 — its colorOverride, e.g. Fork's red, governs protection).
 *  Returns an empty array if the source card can't be located. */
export function getPendingTargetSourceColors(
    state: GameState,
    cardInstanceId: string,
    kind: "cast" | "ability" | "copy-retarget" | "retarget" | "trigger"
): Color[] {
    if (kind === "copy-retarget" || kind === "retarget" || kind === "trigger") {
        const si = state.stack.find((x) => x.id === cardInstanceId);
        if (si) return STATIC_EFFECT_CTX.getColors(si);
        return [];
    }
    if (kind === "ability") {
        const pList = state.players;
        for (let i = 0; i < pList.length; i++) {
            const p = pList[i];
            const c = p.battlefield.find((x) => x.id === cardInstanceId);
            if (c) return STATIC_EFFECT_CTX.getColors(c);
        }
    } else {
        const pList2 = state.players;
        for (let i = 0; i < pList2.length; i++) {
            const p = pList2[i];
            const c = p.hand.find((x) => x.id === cardInstanceId);
            if (c) return STATIC_EFFECT_CTX.getColors(c);
        }
    }
    return [];
}

/** Card types of the source whose target-selection is in progress (CR 109.5).
 *  Used to enforce source-type-filtered targeting guards (Artifact Ward's
 *  "can't be the target of abilities from artifact sources"). Mirrors
 *  `getPendingTargetSourceColors`: for spells the source is the hand card; for
 *  activated abilities it's the battlefield permanent; for a copy-retarget the
 *  source is the spell COPY on the stack. Returns an empty array if the source
 *  card can't be located. */
export function getPendingTargetSourceTypes(
    state: GameState,
    cardInstanceId: string,
    kind: "cast" | "ability" | "copy-retarget" | "retarget" | "trigger"
): CardType[] {
    if (kind === "copy-retarget" || kind === "retarget" || kind === "trigger") {
        const si = state.stack.find((x) => x.id === cardInstanceId);
        return si ? si.types.slice() : [];
    }
    if (kind === "ability") {
        const pList = state.players;
        for (let i = 0; i < pList.length; i++) {
            const p = pList[i];
            const c = p.battlefield.find((x) => x.id === cardInstanceId);
            if (c) return c.types.slice();
        }
    } else {
        const pList2 = state.players;
        for (let i = 0; i < pList2.length; i++) {
            const p = pList2[i];
            const c = p.hand.find((x) => x.id === cardInstanceId);
            if (c) return c.types.slice();
        }
    }
    return [];
}

/** Subtypes of the source whose target-selection is in progress (CR 109.5).
 *  Counterpart of `getPendingTargetSourceTypes`, used to enforce
 *  subtype-filtered targeting guards ("can't be the target of Aura spells" —
 *  Bartel Runeaxe / Tetsuo Umezawa). Same source-location logic: copy-retarget
 *  → the spell copy on the stack; ability → the battlefield permanent; cast →
 *  the hand card. Returns an empty array if the source can't be located. */
export function getPendingTargetSourceSubtypes(
    state: GameState,
    cardInstanceId: string,
    kind: "cast" | "ability" | "copy-retarget" | "retarget" | "trigger"
): string[] {
    if (kind === "copy-retarget" || kind === "retarget" || kind === "trigger") {
        const si = state.stack.find((x) => x.id === cardInstanceId);
        return si ? si.subtypes.slice() : [];
    }
    if (kind === "ability") {
        const pList = state.players;
        for (let i = 0; i < pList.length; i++) {
            const p = pList[i];
            const c = p.battlefield.find((x) => x.id === cardInstanceId);
            if (c) return c.subtypes.slice();
        }
    } else {
        const pList2 = state.players;
        for (let i = 0; i < pList2.length; i++) {
            const p = pList2[i];
            const c = p.hand.find((x) => x.id === cardInstanceId);
            if (c) return c.subtypes.slice();
        }
    }
    return [];
}

/** LIVE supertypes (CR 205.4a) of the source whose target-selection is in
 *  progress. Used to enforce CR 702.16b for a CHARACTERISTIC protection
 *  quality that names a supertype ("protection from legendary creatures",
 *  Tsabo Tavoc — issue #1120). Fourth sibling of
 *  `getPendingTargetSourceColors` / `…Types` / `…Subtypes`, with the same
 *  source-location logic: copy-retarget/retarget/trigger → the stack item;
 *  ability → the battlefield permanent; cast → the hand card. Returns an empty
 *  array if the source can't be located. */
export function getPendingTargetSourceSupertypes(
    state: GameState,
    cardInstanceId: string,
    kind: "cast" | "ability" | "copy-retarget" | "retarget" | "trigger"
): CardSupertype[] {
    const source: CardInstanceState | undefined =
        kind === "copy-retarget" || kind === "retarget" || kind === "trigger"
            ? state.stack.find((x) => x.id === cardInstanceId)
            : state.players
                  .flatMap((p) => (kind === "ability" ? p.battlefield : p.hand))
                  .find((x) => x.id === cardInstanceId);
    return source
        ? protectionSourceCharacteristics(source).supertypes.slice()
        : [];
}

/** Effective POWER (CR 613 layer 7c) of a TRIGGERED ability's source
 *  permanent, read live off the CURRENT battlefield (not the trigger stack
 *  item's `...self` snapshot, which carries the source's PRINTED base
 *  power/toughness from `collectTriggers`-time, not the layered effective
 *  value). Used by `TargetRequirement.mvFilter`'s `"sourcePower"` cap
 *  (Guardian Scalelord: "mana value X or less, where X is this creature's
 *  power", issue #1378, CR 603.3d) — called from `raiseTriggerTargetSelection`
 *  at the exact moment the trigger's target is chosen, which is what fixes
 *  the value as the ability is put on the stack (no separate snapshot/carry
 *  needed, mirroring how Ward / Backup's `targetIsAnother` already need no
 *  re-check plumbing for a "checked once, at this moment" CR 603.3d value).
 *  Returns 0 when the source can no longer be found on any battlefield (CR
 *  608.2b last-known-information convention, matching `EffectManaValueValue`'s
 *  own left-play fallback) — unreachable in practice since target selection
 *  runs synchronously as the trigger is placed on the stack, with no
 *  priority window for the source to leave beforehand. */
export function getTriggerSourcePower(
    state: GameState,
    triggerSourceId: string | undefined
): number {
    if (!triggerSourceId) return 0;
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const card = p.battlefield.find((c) => c.id === triggerSourceId);
        if (card) return getEffectivePower(state, card);
    }
    return 0;
}

/** The live counters on a triggered ability's source permanent (CR 122.1),
 *  `undefined` when it is on no battlefield. */
function getTriggerSourceCounters(
    state: GameState,
    triggerSourceId: string
): Readonly<Record<string, number>> | undefined {
    for (let i = 0; i < state.players.length; i++) {
        const card = state.players[i]!.battlefield.find(
            (c) => c.id === triggerSourceId
        );
        if (card) return card.counters ?? {};
    }
    return undefined;
}

/** Validates that a specific action is legal for a card. Throws if not. */
export function assertLegalAction(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    action: CardAction
): void {
    const legal = getLegalActions(state, player, card);
    if (!legal.includes(action)) {
        const cardId = (card.card as { id?: string }).id;
        const cardName =
            (card.card as { name?: string }).name ??
            (cardId ? (tryGetDefinition(cardId)?.name ?? card.id) : card.id);
        throw new Error(
            `Illegal action "${action}" on "${cardName}". Legal actions: ${legal.join(", ") || "none"}`
        );
    }
}

// ─── Targeted triggered abilities (CR 603.3d, issue #1193) ──────────────────

/** The requirement-derived target FILTER fields, as a partial `PendingTarget`
 *  carrying ONLY the fields the requirement sets. Single source of truth for
 *  BOTH the cast/ability target builders in `game.ts` AND the trigger-target
 *  path below — kept here (gre) so the two can never drift and the gre layer
 *  can build a `PendingTarget` without importing `game.ts`.
 *
 *  Only requirement-derived filters live here; count/target-type/selected and
 *  the divide-as-you-choose bookkeeping are owned by each caller. */
export function pendingTargetFiltersFromRequirement(
    req: TargetRequirement,
    chosenX: number | undefined,
    /** Issue #1378 — see `getLegalTargets`'s same-named parameter. Threaded
     *  through so the CARRIED `PendingTarget.mvFilter` (validated later at
     *  `selectTarget`, `game.ts`) resolves `"sourcePower"` to the SAME live
     *  value the offered set (`getLegalTargets`) just used — "lower once,
     *  check everywhere" (ADR 0068). */
    sourcePower?: number
): Partial<PendingTarget> {
    // ADR 0068 — every PERMANENT-kind filter (plus `controller`, issue
    // #1408 T1), every SPELL-kind filter (issue #1409 T2), and every
    // PLAYER/CARD-kind filter (issue #1410 T3) is now lowered through the
    // registry's `lower()`, the SAME resolution `getLegalTargets` and
    // `selectTarget` run against. This is the "lower once" half of "lower
    // once, check everywhere": a filter's carry can no longer drift from its
    // offered/accepted semantics because there is only one implementation of
    // `lower` to call. `lowerSpellFilters` / `lowerPlayerFilters` /
    // `lowerCardFilters` also lower the cross-kind fields (`controller` /
    // `colorFilter` / `colorFilterAny` / `mvFilter`, already produced by
    // `lowerPermanentFilters`) — spread again, same values, no conflict.
    const out: Partial<PendingTarget> = {
        ...(lowerPermanentFilters(
            req,
            chosenX,
            sourcePower
        ) as Partial<PendingTarget>),
    };
    // Fixup (T2 review, issue #1409): `lowerSpellFilters` always resolves
    // `spellStackKind` to its explicit default `"spell"` (never
    // `undefined` — see the descriptor's doc comment), so spreading it
    // unconditionally used to stamp `spellStackKind: "spell"` onto EVERY
    // `PendingTarget`, including permanent/player-only requirements that
    // never target a spell. Only carry the spell-lowered fields when the
    // requirement actually admits a spell target.
    const reqTypes = Array.isArray(req.type) ? req.type : [req.type];
    // Shared with the retarget producers and the CR 608.2b fizzle gate
    // (`gre/state.ts`) — one authority for the `"spell" | "spell-or-permanent"`
    // test instead of three inline copies of the same `includes` pair, which
    // is the shape the exhaustive-target-type rule keeps having to re-audit.
    if (requirementAdmitsSpellTarget(req)) {
        Object.assign(
            out,
            lowerSpellFilters(req, chosenX) as Partial<PendingTarget>
        );
    }
    // T3 (issue #1410): analogous guard for the PLAYER-only lowered field
    // (`playerAttackedThisTurn`) — only carried when the requirement
    // actually admits a player target ("player" or "any", CR 115.4).
    if (reqTypes.includes("player") || reqTypes.includes("any")) {
        Object.assign(
            out,
            lowerPlayerFilters(req, chosenX) as Partial<PendingTarget>
        );
    }
    // T3 (issue #1410): the CARD-kind lowered fields (`controller` /
    // `mvFilter` — both already carried above; kept for the registry's
    // "single lower call per kind" shape) only apply to a graveyard-zone
    // requirement (CR 400.7 — the only zone a `TargetRequirement` currently
    // supports besides the battlefield default).
    if (req.zone === "graveyard") {
        Object.assign(
            out,
            lowerCardFilters(
                req,
                chosenX,
                sourcePower
            ) as Partial<PendingTarget>
        );
    }
    if (req.zone) out.zone = req.zone;
    return out;
}

/** Resolve a trigger requirement's `count` to a concrete {min, max}. A
 *  triggered ability's announcement (CR 603.3d) incorporates CR 601.2c–d —
 *  which DOES include announcing how many targets a variable-target
 *  ability picks (601.2c) — but NOT 601.2b, the step that announces an `X`
 *  value. So a trigger has no way to learn what `X` even IS; a bare `"X"`
 *  collapses to none (0). An "up to" requirement without an explicit `max`
 *  is treated as unbounded. The object form's `max` may itself be the
 *  literal `"X"` (CR 601.2c "up to X" range, issue #2365) — it collapses the
 *  SAME way a bare `"X"` does, folding the upper bound down to `min` (never
 *  `NaN`, never a literal string reaching a `PendingTarget`): a `{min: 0,
 *  max: "X"}` trigger requirement always resolves to `{min: 0, max: 0}`,
 *  i.e. no targets.
 *
 *  This collapse is a DEFENSIVE fallback, not the primary guard: the one
 *  inline-authoring surface a validator can statically check —
 *  `reflexiveTrigger`'s own `targetRequirement` field — REJECTS `max: "X"`
 *  outright at authoring time (`isInlineTargetRequirement`,
 *  `gre/effects/validate.ts`), so it should never actually reach here that
 *  way. A card-def or emblem `TriggeredAbility.targetRequirement` is NOT
 *  routed through that validator (only `effects[]` is) and could still
 *  tsc-check with this shape; the catalogue-wide guard in
 *  `cards/__tests__/triggerVariableTargetCount.test.ts` covers that surface
 *  instead, so the shape can't ship silently inert either way (#957/#958).
 *
 *  A text-defined bound (`TargetCountQuantity`) is different: CR 601.2c — "in
 *  some cases, the number of targets will be defined by the spell's text" — is
 *  part of the announcement CR 603.3d incorporates, so it is read against
 *  `announcement` (the trigger item itself) exactly as a spell's walk reads
 *  it, once, and the resolved number is what the `PendingTarget` carries
 *  (Batroc the Leaper's "up to X targets, where X is the number of times he
 *  was kicked", issue #7210). With no announcement in hand (the mode-legality
 *  probe reads `min` only) it falls back to `min`. */
function triggerTargetMinMax(
    count: TargetRequirement["count"],
    divideTotal?: number,
    announcement?: TargetCountAnnouncement
): {
    min: number;
    max: number;
} {
    if (typeof count === "number") return { min: count, max: count };
    if (count === "X") return { min: 0, max: 0 };
    // CR 601.2d — every target of a divided effect receives at least 1, so an
    // open-ended count ("any number of") is capped at the budget, exactly as
    // the spell (`announcedTargetCount`) and activated (`activation.ts`)
    // announcements cap it. Without the cap a trigger could name more targets
    // than there are points to assign.
    const openCap =
        count.max === undefined && divideTotal !== undefined
            ? divideTotal
            : Number.MAX_SAFE_INTEGER;
    // CR 601.2c — a text-defined bound (`TargetCountQuantity`) is read
    // against the announcement through the single resolver every spell and
    // activated walk uses (issue #2365); `"X"` still collapses to `min`, since
    // a trigger never announces an X (no CR 601.2b step).
    const quantityMax =
        typeof count.max === "object" && announcement
            ? resolveTargetRequirementCount(count, undefined, {
                  announcement,
              })
            : undefined;
    const max =
        count.max === undefined
            ? openCap
            : typeof count.max === "number"
              ? count.max
              : typeof quantityMax === "object" && quantityMax.max !== undefined
                ? quantityMax.max
                : count.min;
    return { min: count.min, max };
}

/** CR 601.2d / 603.3d — the divide-as-you-choose budget a trigger announces
 *  its split against: a fixed amount, or a text-defined quantity read off the
 *  board as the ability is put on the stack ("X damage divided as you choose
 *  …, where X is the number of lands you control"). A trigger never announces
 *  an X (no CR 601.2b step), so an `"X"` / `"X+1"` budget stays unresolved. */
function triggerDivideTotal(
    req: TargetRequirement,
    announcement: TargetCountAnnouncement
): number | undefined {
    const total = req.divideAsChosen?.total;
    if (typeof total === "number") return total;
    if (typeof total === "object") {
        return evaluateAnnouncedQuantity(announcement, total, undefined);
    }
    return undefined;
}

/** The announcement-time target legality of ONE trigger stack item under ONE
 *  requirement (CR 603.3d) — the shared half of "which targets are legal right
 *  now", used both to decide whether a MODE is choosable at all (CR 603.3c) and
 *  to lock/prompt the targets themselves. Extracted verbatim from
 *  `raiseTriggerTargetSelection` so the mode-legality question is answered by
 *  the SAME code that later announces the targets — a mode offered here must
 *  never turn out to have no legal target one step later. */
/** The source-relative directives of a requirement whose source is known by
 *  instance id, bound into the registered filters they name. Reflexive
 *  self-EXCLUDE — "ANOTHER target nonlegendary creature you control"
 *  (Reflection of Kiki-Jiki, issue #2399): merges `sourceInstanceId` into the
 *  requirement's `excludeInstanceIds` when `excludeSource` is set, preserving
 *  any author-time entries. Combat partner — `combatPartnerOfSource` binds
 *  `combatPartnerOf` to the source (issue #4320). Returns the requirement
 *  untouched when neither directive is set.
 *
 *  `excludeInstanceIds` — not a new mechanism — is deliberate: it is the field
 *  `getLegalTargets`, the pending-target carrier `applyOneTargetSelection`
 *  validates against, and the client's `matchesTargetRequirement` all already
 *  read, so ONE merge here reaches every consumer (ADR 0068 single-authority
 *  target filtering). The alternative idiom shipped cards use for the same
 *  clause — a dynamic `getTargetRequirement(source)` closure (Giver of Runes,
 *  Manifold Key) — cannot serve here twice over: a back face's activated
 *  abilities are JSON-encoded into their synthesized definition id
 *  (`backFaceAsTokenSpec`), so a closure does not survive a client-side decode,
 *  and an opaque closure is not data any static reader can inspect. */
export function applySourceDirectives(
    req: TargetRequirement,
    sourceInstanceId: string,
    /** The source's counters, live or last known (CR 608.2h). `undefined` =
     *  no source to count on: a counter-tally bound stays unbound. */
    sourceCounters?: Readonly<Record<string, number>>
): TargetRequirement {
    let out =
        sourceCounters === undefined
            ? req
            : bindSourceCounterBounds(req, sourceCounters);
    if (req.excludeSource) {
        out = {
            ...out,
            excludeInstanceIds: (req.excludeInstanceIds ?? []).concat([
                sourceInstanceId,
            ]),
        };
    }
    // CR 509.1g — "target creature blocking or blocked by {self}" (Cromat,
    // issue #4320): bind the source's id into the registered
    // `combatPartnerOf` filter, the same one-merge-reaches-every-consumer
    // shape as the self-exclude above.
    if (req.combatPartnerOfSource) {
        out = { ...out, combatPartnerOf: sourceInstanceId };
    }
    return out;
}

/** CR 612.6 (colour-word text change) + the reflexive self-exclude above,
 *  folded into ONE merge so a requirement governed by a given source
 *  instance gets the IDENTICAL two substitutions wherever it is computed —
 *  originally inlined once, at ability announcement
 *  (`activateAbilityOnState`, `convex/gre/activation.ts`); reused as of issue #1853
 *  round 3 by the CR 608.2b resolution-time reconstruction
 *  (`resolvingTargetRequirement`, `convex/gre/state.ts`) so a source whose
 *  colour word was changed (Sleight of Mind on a Circle of Protection)
 *  re-checks a resolving target against the SAME effective filter that
 *  governed its selection, rather than the raw static `"W"` — the mirror of
 *  the round-1 finding (an illegal target sneaking through): reconstructing
 *  from unsubstituted static data instead killed a LEGALLY-chosen target at
 *  resolution. Not a Circle-of-Protection special case — any source with an
 *  active `textChanges` colour-word entry takes the same path. */
export function effectiveRequirementForSource(
    req: TargetRequirement,
    source: TextChangeCarrier,
    sourceInstanceId: string
): TargetRequirement {
    return applySourceDirectives(
        req.colorFilter !== undefined
            ? {
                  ...req,
                  colorFilter: substituteColorFilter(source, req.colorFilter),
              }
            : req,
        sourceInstanceId
    );
}

/** The ability-level target requirement of an activated ability, read
 *  against its source — the ONE resolver for the static-vs-dynamic choice
 *  (issue #7924). A dynamic `getTargetRequirement(source, state)` closure
 *  (Stone Giant's "toughness less than ~'s power", Giver of Runes' "another
 *  target creature") overrides the static `targetRequirement`. The
 *  announcement (`activateAbilityOnState`, CR 602.2b → 601.2c) and the Bot's
 *  enumerator (`enumerateAbilityMoves`) both call this, so the requirement
 *  the Bot builds target tuples from is the one the mutation then
 *  validates against — never a second copy of the closure call. A modal
 *  ability's chosen mode overrides both (CR 700.2a); callers pick the mode
 *  first. Source directives (`applySourceDirectives`) are applied by the
 *  caller afterwards, exactly as for a static requirement. */
export function abilityTargetRequirement(
    ability: ActivatedAbility,
    source: CardInstanceState,
    state: GameState
): TargetRequirement | undefined {
    return ability.getTargetRequirement
        ? ability.getTargetRequirement(source, state)
        : ability.targetRequirement;
}

export function triggerTargetLegality(
    state: GameState,
    item: StackItem,
    req: TargetRequirement
): {
    effectiveReq: TargetRequirement;
    effectiveLegal: TargetSelection[];
    sourcePower: number | undefined;
} {
    // CR 702.21a (Ward) — a reflexive requirement resolves its own
    // instance filter dynamically instead of from static card data:
    // `spellTargetsSelfSource` pins `spellTargetsInstanceIds` to THIS
    // trigger's own source permanent (`triggerSourceId`, set by
    // `buildTriggerItem` to the permanent carrying the ability), so
    // "counter that spell or ability" resolves to whatever is CURRENTLY
    // on the stack targeting this permanent — reusing the Mistfolk
    // instance filter rather than a parallel event→stack-item mechanism.
    let effectiveReq: TargetRequirement =
        req.spellTargetsSelfSource && item.triggerSourceId
            ? { ...req, spellTargetsInstanceIds: [item.triggerSourceId] }
            : req;
    // Reflexive self-EXCLUDE (inverse of `spellTargetsSelfSource`) — an
    // "exile ANOTHER target permanent" / "up to one OTHER target ~" trigger
    // cannot pick its own source permanent. Merge the source id into any
    // author-time `excludeInstanceIds` (CR 603.3d).
    if (item.triggerSourceId) {
        effectiveReq = applySourceDirectives(
            effectiveReq,
            item.triggerSourceId,
            item.sourceLki
                ? (item.sourceLki.counters ?? {})
                : getTriggerSourceCounters(state, item.triggerSourceId)
        );
    }
    // CR 119.3 + CR 603.3d — "mana value X or less, where X is the amount of
    // life you gained this turn": the controller's tally as the target is
    // chosen; resolution reads it again (`manaValueRecheck`, `gre/state.ts`).
    effectiveReq = bindLifeGainedBounds(
        effectiveReq,
        state.lifeGainedThisTurn?.[item.controllerId] ?? 0
    );
    // CR 109.5 + CR 603.3d — "mana value X or less, where X is the number of
    // Faeries you control": the controller's permanents as the target is
    // chosen, the source among them; resolution counts them again.
    effectiveReq = bindControlledCountBounds(
        effectiveReq,
        state,
        item.controllerId,
        item.triggerSourceId
    );
    // CR 601.2c — "other than that creature" / "another target": the object
    // the firing event is about is no candidate either.
    const eventObject = req.excludeEventObject
        ? eventObjectId(item.triggerEvent)
        : undefined;
    if (eventObject !== undefined) {
        effectiveReq = {
            ...effectiveReq,
            excludeInstanceIds: (effectiveReq.excludeInstanceIds ?? []).concat([
                eventObject,
            ]),
        };
    }
    // CR 202.3 — "with lesser mana value" than that object.
    if (req.mvBelowEventObject) {
        effectiveReq = {
            ...effectiveReq,
            mvFilter: {
                ...effectiveReq.mvFilter,
                max: manaValueBelowEventObject(state, item.triggerEvent),
            },
        };
    }

    // A triggered ability's source characteristics come from the on-stack
    // trigger item (a `...self` snapshot of the source), read the same way
    // a retargeted spell reads its stack item (CR 109.5). ALL FIVE
    // dimensions come from the one factory — CR 113.3 (a triggered ability
    // is not a spell) included. This site is why `TargetingSource` is one
    // required-field object: it used to assemble colours/types/subtypes by
    // hand and take the `[]` default for CR 205.4a supertypes, which made a
    // supertype-bearing protection quality invisible on the ENTIRE
    // triggered-ability path — including the CR 603.3c/603.3d auto-select
    // in the caller, which locks a target with no later mutation-side
    // re-check (issue #1120 review).
    const triggerSource = pendingTargetingSource(state, item.id, "trigger");
    // Issue #1378 — CR 603.3d: the source's live effective power, read
    // NOW (as this trigger's target is chosen) for a `mvFilter` bound of
    // `"sourcePower"` (Guardian Scalelord). `item.triggerSourceId` is the
    // BATTLEFIELD permanent carrying the ability (`buildTriggerItem`) —
    // distinct from `item.id`, the synthetic stack-item id
    // `triggerSource` above reads from.
    const sourcePower = getTriggerSourcePower(state, item.triggerSourceId);
    // CR 107.3m (issue #3248) — an enters-the-battlefield trigger that refers
    // to X uses the X of the spell that became its source, carried on the
    // trigger item (`chosenX`, the same value `ctx.getX()` reads at
    // resolution). A `mvFilter` bound of `"X"` (Thieving Skydiver's "target
    // artifact with mana value X or less") is fixed with it as the target is
    // chosen (CR 603.3d); a trigger with no X keeps `undefined`.
    const legal = getLegalTargets(
        state,
        effectiveReq,
        triggerSource,
        item.controllerId,
        item.chosenX,
        [],
        sourcePower
    );

    // CR 702.21a (issue #1361) — when TWO+ spells/abilities simultaneously
    // target the same warded permanent, `legal` above (filtered only by
    // "targets THIS permanent") holds every one of them: ambiguous, no
    // single-legal-target auto-select. But THIS trigger instance already
    // knows exactly which one caused it — `item.triggerEvent` is the
    // BECAME_TARGET event that fired it (`buildTriggerItem`), and that
    // event now carries `sourceInstanceId`, the causing stack item's OWN
    // id (issue #1361, `emitBecameTargetEvents`). Narrow `legal` down to
    // that exact object when it's present among the candidates — it always
    // is, since it is what caused this very trigger — so ward forces the
    // precise triggering object instead of falling back to a player
    // choice. Left broad (defensive fallback, never expected to trigger)
    // when the causing event is absent or the pin misses.
    let effectiveLegal = legal;
    if (req.spellTargetsSelfSource) {
        const causingEvent = item.triggerEvent;
        const pinnedInstanceId =
            causingEvent?.type === "BECAME_TARGET"
                ? causingEvent.sourceInstanceId
                : undefined;
        if (pinnedInstanceId) {
            const pinned = legal.filter(
                (t) => t.type === "spell" && t.id === pinnedInstanceId
            );
            if (pinned.length > 0) effectiveLegal = pinned;
        }
    }

    return { effectiveReq, effectiveLegal, sourcePower };
}

/** The announce-time mode list of a triggered ability stack item, or
 *  `undefined` when the ability is not modal (CR 603.3c, issue #2461).
 *  `findTriggeredAbility` is the same union-of-printed-and-granted lookup
 *  resolution uses (CR 707.9d), so a modal trigger granted by a copy effect
 *  announces exactly like a printed one. */
function triggerAbilityModes(item: StackItem): AbilityMode[] | undefined {
    if (!item.triggeredAbilityId) return undefined;
    const modes = findTriggeredAbility(item, item.triggeredAbilityId)?.modes;
    return modes && modes.length > 0 ? modes : undefined;
}

/** CR 700.2c — "If a spell or ability targets one or more targets only if a
 *  particular mode is chosen for it, its controller will need to choose those
 *  targets only if they chose that mode" — the announcement-time
 *  target groups that actually apply to a triggered-ability stack item, in
 *  declaration order: for a MODAL ability the first is the ANNOUNCED mode's
 *  requirement and never the ability-level one (a modal ability has no
 *  ability-level body or requirement to fall back on — the modes carry both);
 *  for every other trigger it is the ability's own. The
 *  `additionalTargetRequirements` groups follow either way (CR 603.3d, issue
 *  #8475), like an activated ability's. Empty for a modal trigger whose mode
 *  has not been announced yet, so no target can be locked ahead of the mode.
 *  Several announced instances (ADR 0094) flatten every instance's groups in
 *  printed order, `instances` naming the owner of each (CR 700.2c) — the
 *  catalogue guard refuses ability-level groups on such a list, since no
 *  instance's script could own their slots. */
function triggerAnnouncedGroups(item: StackItem): {
    groups: TargetRequirement[];
    instances?: number[];
} {
    if (!item.triggeredAbilityId) return { groups: [] };
    const ability = findTriggeredAbility(item, item.triggeredAbilityId);
    if (!ability) return { groups: [] };
    const modes = triggerAbilityModes(item);
    const chosen = item.chosenModeIds ?? [];
    if (modes && chosen.length === 0) return { groups: [] };
    if (modes && chosen.length > 1) {
        const walk = modeInstanceTargetGroups(modes, chosen);
        return {
            groups: walk.map((g) => g.requirement),
            instances: walk.map((g) => g.instance),
        };
    }
    const primary = modes
        ? modes.find((m) => m.id === chosen[0])?.targetRequirement
        : ability.targetRequirement;
    return {
        groups: (primary ? [primary] : []).concat(
            ability.additionalTargetRequirements ?? []
        ),
    };
}

/** CR 603.3d — one target group of a trigger, when no real choice is owed: the
 *  picks it locks (`[]`: a zero bound, or an "up to" with nothing legal, so the
 *  ability stays on the stack without that target; the sole legal target of a
 *  mandatory single target), or `"unfillable"` when a required group has too
 *  few legal targets and the ability is removed from the stack. `undefined`
 *  means a real choice. The primary group and every later group ask this. */
export function forcedTriggerGroupAnswer(
    legal: TargetSelection[],
    min: number,
    max: number,
    divides: boolean,
    /** How many of `legal` can be announced together
     *  (`targetsAnnounceableTogether`). */
    together: number
): TargetSelection[] | "unfillable" | undefined {
    if (max === 0) return [];
    if (together < min) return "unfillable";
    if (legal.length === 0) return [];
    if (min === 1 && max === 1 && legal.length === 1 && !divides) {
        return [legal[0]];
    }
    return undefined;
}

/** CR 603.3c — is `mode` a legal choice for this trigger right now? "If one of
 *  the modes would be illegal (due to an inability to choose legal targets, for
 *  example), that mode can't be chosen." A mode with no target requirement is
 *  always choosable; a mode with a REQUIRED one (min ≥ 1) is choosable only
 *  while the board supplies at least that many legal candidates. An "up to"
 *  requirement (min 0) stays choosable with nothing legal — choosing zero
 *  targets is legal. */
function triggerModeIsChoosable(
    state: GameState,
    item: StackItem,
    mode: AbilityMode
): boolean {
    const req = mode.targetRequirement;
    if (!req) return true;
    const { min } = triggerTargetMinMax(req.count);
    if (min === 0) return true;
    const { effectiveLegal } = triggerTargetLegality(state, item, req);
    return effectiveLegal.length >= min;
}

/** CR 603.3c (issue #2461) — announce the MODE of every modal triggered ability
 *  now on the stack that has not announced one yet. "If a triggered ability is
 *  modal, its controller announces the mode choice when putting the ability on
 *  the stack. If one of the modes would be illegal (due to an inability to
 *  choose legal targets, for example), that mode can't be chosen. If no mode is
 *  chosen, the ability is removed from the stack." CR 700.2b states the same
 *  rule from the modal side ("The controller of a modal triggered ability
 *  chooses the mode(s) as part of putting that ability on the stack … If no
 *  mode is chosen, the ability is removed from the stack").
 *
 *  Scans the stack top-down, and for the first un-announced modal trigger:
 *   - removes the ability from the stack when fewer modes are choosable than
 *     its `modeSelection` asks for (one, when it declares none), then keeps
 *     scanning (CR 603.3c's last sentence, CR 603.3d);
 *   - auto-announces the sole announceable list with no prompt — there is no
 *     decision to make, the same way a sole legal target auto-selects;
 *   - otherwise raises a `kind: "trigger-mode"` PendingChoice carrying ONLY the
 *     choosable modes and the resolved count, parks priority on the controller
 *     and returns `true` (suspended). The submission lands on `StackItem.chosenModeIds`
 *     (`pendingChoiceSubmit.ts`) and is never revisited — CR 700.2b makes the
 *     pick part of PUTTING the ability on the stack, a one-time announcement.
 *
 *  Returns `false` when no mode announcement is owed. Called only from
 *  `raiseTriggerTargetSelection`, which every trigger-placement path already
 *  funnels through, so the announcement rides all four of them for free. */
function raiseTriggerModeAnnouncement(state: GameState): boolean {
    for (let i = state.stack.length - 1; i >= 0; i--) {
        const item: StackItem = state.stack[i];
        // CR 700.2b — the mode is chosen as part of putting the ability on the
        // stack, once; CR 700.2f — "Changing a spell or ability's target can't
        // change its mode". An already-announced trigger is never re-prompted.
        if (item.chosenModeIds !== undefined) continue;
        const modes = triggerAbilityModes(item);
        if (!modes) continue;

        const choosable = modes.filter((m) =>
            triggerModeIsChoosable(state, item, m)
        );
        // ADR 0094 — the shared cardinality model; a trigger has no kicker to
        // consider (CR 601.4 is the cast's), only the board its count may read.
        const selection = findTriggeredAbility(
            item,
            item.triggeredAbilityId!
        )?.modeSelection;
        const facts = announcementModeFacts(
            state,
            getPlayer(state, item.controllerId)
        );
        const lists = choosableModeLists(choosable, selection, facts);
        if (lists.length === 0) {
            state.stack.splice(i, 1);
            continue;
        }
        if (lists.length === 1) {
            // CR 700.2b — "If no mode is chosen, the ability is removed
            // from the stack": the sole list is the empty one when an "up
            // to one" trigger has no choosable mode.
            if (lists[0].length === 0) state.stack.splice(i, 1);
            else stampAnnouncedModes(item, lists[0]);
            continue;
        }
        const bounds = modeSelectionBounds(selection, facts);
        const max = bounds.repeats
            ? bounds.max
            : Math.min(bounds.max, choosable.length);
        // CR 700.2b — "choose up to one" is a pick of one mode or none: the
        // same multi-select surface, confirmed with nothing picked.
        const several = max > 1 || bounds.min === 0;

        state.pendingChoices = [
            ...(state.pendingChoices ?? []),
            {
                stackItemId: item.id,
                step: 0,
                choiceId: `trigger-mode-${item.id}`,
                playerId: item.controllerId,
                kind: "trigger-mode",
                count: bounds.min === max ? max : { min: bounds.min, max },
                ...(bounds.repeats ? { modeRepeats: true as const } : {}),
                // Only the CHOOSABLE modes cross the wire — an illegal mode is
                // not offered at all (CR 603.3c), so every option the chooser
                // (or the Bot) can submit is a legal announcement.
                options: choosable.map((m) => ({
                    id: m.id,
                    label: m.label,
                    // A multi-select row shows the whole bullet line.
                    ...(several ? { oracleText: m.oracleText } : {}),
                })),
                prompt:
                    max > 1
                        ? "Choose the modes for this triggered ability."
                        : several
                          ? "Choose up to one mode for this triggered ability."
                          : "Choose a mode for this triggered ability.",
            },
        ];
        state.priorityPlayerId = state.pendingChoices[0].playerId;
        state.passCount = 0;
        return true;
    }
    return false;
}

/** CR 603.3b's last sentence — "Then the appropriate player gets priority" —
 *  once a trigger announcement that suspended (ordering, a mode, targets) has
 *  landed every trigger on the stack: the active player, unless the batch was
 *  raised by a special action the other player took, who then receives
 *  priority afterward (CR 116.3, `GameState.priorityAfterTriggerAnnouncement`).
 *  Clears that field: it names one landing, never a standing preference. */
export function landTriggerAnnouncementPriority(state: GameState): void {
    state.priorityPlayerId =
        state.priorityAfterTriggerAnnouncement ?? state.activePlayerId;
    delete state.priorityAfterTriggerAnnouncement;
}

/** CR 603.3d / 603.3c (issue #1193) — the whole announcement sweep for a
 *  triggered ability that has just gone on the stack: it raises the MODE
 *  announcement FIRST and the target selection second, so the name understates
 *  it (see the mode paragraph below; the rename to `raiseTriggerAnnouncement`
 *  is deliberately deferred — ~130 references across ~60 catalogue test files
 *  would bury a correction-grade change in mechanical churn). Locks
 *  announcement-time targets for any TARGETED triggered ability now on the
 *  stack. Scans the stack top-down; for
 *  the first not-yet-targeted targeted trigger it either:
 *   - drops a REQUIRED-target trigger with no legal target (CR 603.3c — it is
 *     removed from the stack and does nothing), then keeps scanning;
 *   - locks an empty target set on an "up to" (min 0) trigger with no legal
 *     target (it stays on the stack, resolves as a no-op);
 *   - auto-selects the lone target of a mandatory single-target trigger (no
 *     real choice, no divide);
 *   - otherwise raises a `kind:"trigger"` `PendingTarget` for the controller —
 *     the SAME machinery a spell/activated ability uses — and returns `true`
 *     (suspended; priority parked on the chooser).
 *  Returns `false` when no further target choice is owed (callers resume the
 *  normal priority flow). CR 603.3c (issue #2461) — a MODAL trigger's MODE is
 *  announced first (`raiseTriggerModeAnnouncement`, which can itself suspend on
 *  a `trigger-mode` PendingChoice or remove a no-choosable-mode ability from the
 *  stack); only the announced mode's requirement is then read here (CR 700.2c).
 *  Divide-as-you-choose (Fury) rides on `divideTotal`;
 *  the per-target amounts are assigned through the existing divide UI and
 *  written onto the trigger's `targetAmounts` at `finalizeTargetSelection`. */
export function raiseTriggerTargetSelection(state: GameState): boolean {
    // CR 603.3c (issue #2461) — a MODAL triggered ability announces its MODE
    // first: the pick gates which `targetRequirement` even applies (CR 700.2c),
    // so no target may be locked before it. Suspends on the announcement when a
    // controller genuinely has to choose.
    if (raiseTriggerModeAnnouncement(state)) return true;
    for (let i = state.stack.length - 1; i >= 0; i--) {
        const item: StackItem = state.stack[i];
        // Already-targeted (or engine-locked to []) and non-targeted triggers
        // are skipped; only a trigger with an un-set target slot is a candidate.
        if (item.targets !== undefined) continue;
        // CR 603.12/603.3d — a REFLEXIVE triggered ability has no card-def
        // ability row to read a `targetRequirement` from; its requirement
        // rides on the stack item itself (`reflexiveTrigger` Op, and a
        // `delayedTrigger` that declares one). Everything
        // downstream — legality, auto-select, the `kind:"trigger"`
        // PendingTarget — is the same path a card-def trigger takes.
        const announced: ReturnType<typeof triggerAnnouncedGroups> =
            item.inlineTargetRequirement
                ? { groups: [item.inlineTargetRequirement] }
                : triggerAnnouncedGroups(item);
        const [req, ...laterGroups] = announced.groups;
        if (!req) continue;
        // ADR 0094 — several mode instances: the walk tallies each group's
        // picks onto the instance that owns it.
        const modeWalk = announced.instances
            ? {
                  ...announcedModeFields(item),
                  groupModeInstances: announced.instances,
              }
            : {};

        const { effectiveReq, effectiveLegal, sourcePower } =
            triggerTargetLegality(state, item, req);

        const announcement: TargetCountAnnouncement = {
            state,
            controllerId: item.controllerId,
            sourceInstanceId: item.id,
            priorTargets: [],
        };
        const divideTotal = triggerDivideTotal(req, announcement);
        const { min, max } = triggerTargetMinMax(
            req.count,
            divideTotal,
            announcement
        );
        // CR 601.2c — an "up to X" bound that resolved to zero (Batroc
        // unkicked, issue #7210): the ability announces no targets and stays
        // on the stack, exactly like an "up to" with nothing legal.
        const forced = forcedTriggerGroupAnswer(
            effectiveLegal,
            min,
            max,
            !!req.divideAsChosen,
            targetsAnnounceableTogether(state, req, effectiveLegal)
        );

        // CR 603.3d — required target(s), none legal, in ANY group: "no legal
        // choices can be made", so the ability is removed before anyone
        // chooses. A later group's prior-dependent directive is read by the
        // walk, against the actual picks (`advancePendingTargetGroup`).
        if (
            forced === "unfillable" ||
            laterGroups.some(
                (group) =>
                    triggerTargetLegality(state, item, group).effectiveLegal
                        .length < triggerTargetMinMax(group.count).min
            )
        ) {
            state.stack.splice(i, 1);
            continue;
        }

        if (forced !== undefined && laterGroups.length === 0) {
            item.targets = forced;
            writeFinalModeSpans(item, { ...modeWalk, selected: forced });
            // CR 603.2b (issue #1265) — even an auto-selected targeted trigger
            // locks a target, so it fires "becomes the target of an ability"
            // triggers (Leovold). Queued for the next event drain.
            // `"triggered-ability"` (issue #2360) — an AUTO-selected trigger
            // target is still a trigger's target, not a cast spell's.
            emitBecameTargetEvents(
                state,
                item.targets,
                item.controllerId,
                item.id,
                "triggered-ability"
            );
            continue;
        }

        // A real choice is owed, here or in a queued group — raise the same
        // PendingTarget the spell path uses, pointed at this on-stack trigger
        // item (kind: "trigger"). A forced primary group seeds its picks, so
        // the sole-target auto-select never skips the queue (CR 601.2c).
        // Reuses the SAME {min, max} `triggerTargetMinMax` already resolved
        // above (issue #2365) — this used to re-derive `count` independently
        // from `req.count`, which missed the object form's `max === "X"`
        // shape (a literal `"X"` string would have reached `PendingTarget`).
        const count: PendingTarget["count"] =
            typeof req.count === "number" ? req.count : { min, max };
        const pending: PendingTarget = {
            playerId: item.controllerId,
            cardInstanceId: item.id,
            kind: "trigger",
            targetType: req.type,
            count,
            selected: forced ?? [],
            ...modeWalk,
            // `effectiveReq` (not the static `req`) so a real-choice fallback
            // for a `spellTargetsSelfSource` requirement (Ward) still carries
            // the resolved instance filter, not an empty static list.
            ...pendingTargetFiltersFromRequirement(
                effectiveReq,
                item.chosenX,
                sourcePower
            ),
            ...(divideTotal !== undefined && forced === undefined
                ? { divideTotal }
                : {}),
            ...(req.divideAsChosen?.kind
                ? { divideKind: req.divideAsChosen.kind }
                : {}),
            ...(laterGroups.length > 0
                ? {
                      remainingRequirements: laterGroups,
                      ...(item.chosenX !== undefined
                          ? { chosenX: item.chosenX }
                          : {}),
                  }
                : {}),
        };
        state.pendingTarget = pending;
        if (
            forced !== undefined &&
            advancePendingTargetGroup(state, pending) === "exhausted"
        ) {
            // CR 603.3d — no group owed a choice. The walk may have removed the
            // ability instead (a later group its picks left unfillable).
            state.pendingTarget = undefined;
            if (state.stack[i] === item) {
                item.targets = (pending.priorSelected ?? []).concat(
                    pending.selected
                );
                writeFinalModeSpans(item, pending);
                emitBecameTargetEvents(
                    state,
                    item.targets,
                    item.controllerId,
                    item.id,
                    "triggered-ability"
                );
            }
            continue;
        }
        state.priorityPlayerId = item.controllerId;
        state.passCount = 0;
        return true;
    }
    return false;
}
