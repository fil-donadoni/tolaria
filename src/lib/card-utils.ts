import { hasKeywordAbility } from "@convex/gre/hexproofQuality";
import { openForageHalvesInView } from "~/lib/forage-halves";
import { activationEvidenceUnpayable } from "@convex/gre/collectEvidence";
import type {
    CardInstance,
    GenericSpendAmbiguity,
    ManaPool,
    PendingActivation,
    PendingCast,
    PendingTarget,
    Player,
} from "~/types/game";
import type { CardType, Color, ManaCost } from "~/types/cards";
import type { Phase } from "@convex/gre/types";
import { displaySubtypes } from "@convex/cards/abilities/changeling";
import { classLevelActivationViolation } from "@convex/cards/abilities/classLevels";
import { liveKeywordTriggerOracleText } from "@convex/cards/abilities/liveKeywordTriggers";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import {
    matchesPermanentFilter as matchesEnginePermanentFilter,
    type FilterMatchContext,
    type MatchablePermanent,
    type PermanentFilter,
} from "@convex/cards/filters";
import {
    canPayTapOtherCost,
    crewPowerContribution,
    tapOtherPowerBonus,
    type TapOtherCandidate,
    type TapOtherCostSpec,
} from "@convex/gre/tapOtherCost";
import {
    hasControlledSinceTurnStart,
    type ControlContinuityView,
} from "@convex/gre/controlContinuity";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    ActivatedAbility,
    ActivationCondition,
    AdditionalCostLeg,
    AlternativeCost,
    BeholdCost,
    CostLegs,
    EffectCardFilter,
    EmblemInstance,
    KickerCost,
    MayPayCost,
    PermanentView,
    TargetRequirement,
    TriggerStateView,
} from "@convex/cards/types";
import {
    abilityLossTimestamp,
    getEffectiveActivatedAbilities,
    grantOutrankedByAbilityLoss,
    gainedThroughCopy,
    resolveGrantedActivatedAbility,
} from "@convex/gre/activatedAbilities";
import type { GrantedAbilityOrigin } from "@convex/gre/activatedAbilities";
import { findTriggeredAbility } from "@convex/gre/copy";
import type { UnblockedAttackerScope } from "@convex/gre/combat";
import { ninjutsuReturnCandidateIds } from "@convex/gre/ninjutsu";
import { activationCapViolation } from "@convex/gre/activationCap";
import { activationPreconditionViolation } from "@convex/gre/activationPrecondition";
import { exhaustGateOpen } from "@convex/gre/exhaust";
import { sectionAbilityGateOpen } from "@convex/cards/abilities/activatedSectionGate";
import { maxSpeedGateOpen } from "@convex/gre/speed";
import {
    hasOwnActivationGate,
    instantSpeedGateOpen,
    ownActivationGateOpen,
} from "@convex/gre/activationCondition";
import { activationRestrictionViolation } from "@convex/gre/activationRestrictions";
// CR 606 (issue #10318) — the shared loyalty authority. The client reads the
// two STATE-ONLY clauses from it; the timing clause asks the engine's own
// sorcery window (`isSorceryTimingFor`), escaped by the shared instant-timing
// grant (`loyaltyInstantTimingGranted`).
import { isSorceryTimingFor } from "@convex/gre/phases";
import {
    isLoyaltyAbility,
    loyaltyActivationsExhausted,
    loyaltyCostPayable,
    loyaltyInstantTimingGranted,
} from "@convex/gre/loyalty";
import {
    DAMAGEABLE_PERMANENT_TYPES,
    LANDWALK_KEYWORDS,
    LANDWALK_SUPERTYPE_KEYWORDS,
    assignHybridPips,
    canPayRemoveCounterCost,
    functionsOnBattlefield,
    getEffectiveManaChoices,
    getFixedSacrificeManaAbility,
    getFixedMultiColorTapManaAbility,
    getManaTapOptions,
    getManaTapOptionsDetailed,
    manaTapOptionRiderSignature,
    COLORED_MANA_COLORS,
    hasBasicLandMana,
    canPayPermanentGiveUpCostLegs,
    hasFilteredGiveUpCost,
    hybridCostKey,
    getActivatedManaAbility,
    isSpellStackItem,
    isScriptedTapManaAbility,
    tapsSourceOffTheToggle,
    isTapOtherTapManaAbilityCost,
    normalizedHybridPips,
    pendingTargetSelfStackItemId,
    type ManaBattlefield,
} from "@convex/gre/constants";
import type {
    CardInstanceState,
    GameState,
    MayPayHandCard,
    PlayerState,
} from "@convex/gre/state";
import {
    assignMayPayHandCards,
    canPayExileTopOfLibrary,
    manaBalanceForRestrictionAnyRider,
    mayPayGraveyardCandidates,
} from "@convex/gre/state";
import { handCardMatchesFilter } from "@convex/gre/alternativeCost";
import {
    beholdHandCandidates,
    beholdHandPickCount,
    beholdHandPickLegal,
    beholdPermanentCandidates,
    beholdLegText,
    canBeholdFrom,
} from "@convex/gre/behold";
import type { BeholdCandidates } from "@convex/gre/behold";
// CR 118.9 — THE cast-option authority: the card's own affordable alternative
// costs plus every board-granted free cast (`cast-permission`, Aluren). Shared
// verbatim with the GRE's legality gate and `announceCast` (ADR 0074).
import { castOptionAlternativeCosts } from "@convex/gre/castPermissions";
import { isCastPermissionAltCostId } from "@convex/gre/castPermissionAltCostId";
import { isFaceChoiceCastId } from "@convex/gre/castMode";
import type {
    ExileCastRouteChoice,
    ExileCastRouteView,
} from "@convex/gre/castCost";
// CR 601.3e (issue #7526) — the per-announcement library-top licence.
import {
    libraryTopAnnouncementChoices,
    libraryTopCastGrant,
} from "@convex/gre/rules";
// CR 601.2b / 118.8 — the server's own additional-cost leg affordability, reused
// verbatim so the cast-time leg picker and `announceCast` can never disagree.
import {
    payableAdditionalCostLegs,
    withAdditionalLife,
    withForageCost,
} from "@convex/gre/additionalCost";
// CR 702.33a (ADR 0079) — the server's own kicker-leg affordability check,
// reused verbatim so the cast-cost dialog and `announceCast` can never disagree.
import {
    canPayKickerLegs,
    isCasterChosenCostEntry,
    perExtraModeAffordableModeCap,
} from "@convex/gre/kicker";
import {
    canPayAlternativeCostAlongsideCastSacrifices,
    canPayKickerAlongsideCastSacrifices,
} from "@convex/gre/castCostPicks";
import { spliceAugmentedDefinition } from "@convex/gre/splice";
import {
    checkPermanentTargetFilters,
    checkPlayerTargetFilters,
    checkSpellTargetFilters,
    isAlreadySelectedTarget,
    permanentFilterValuesFromCarrier,
    pickedControllerIdsFor,
    playerFilterValuesFromCarrier,
    shorthandArray,
    spellFilterValuesFromCarrier,
    type PermanentFilterValues,
    type TargetFilterCtx,
} from "@convex/gre/targetFilters";
import type { StackItem } from "@convex/gre/state";
import { getDefinition, tryGetDefinition } from "@convex/cards";
import { tokenStaticEffectKeysOfId } from "@convex/cards/registry";
import { tokenRulesTextLines } from "@convex/cards/tokenStaticEffects";
import { tryGetEmblemDefinition } from "@convex/cards/emblems";
import { getEffectiveColors } from "@convex/cards/effectiveColors";
import { liveSupertypesOf } from "@convex/cards/snowReads";
import {
    controlsLandWithSupertype,
    negatedLandwalkSubtypes,
} from "@convex/cards/landwalkNegation";
import {
    lifeTallyRecords,
    toLayerState,
    toPermanentView,
    type LayerPlayersInput,
} from "./effective-stats";
import {
    getEffectivePower,
    getEffectiveToughness,
    type LayerStateView,
} from "@convex/gre/layers";
import {
    triggerViewGraveyardCard,
    triggerViewPermanent,
} from "@convex/gre/triggerStateViewRows";

/** A player as the mana helpers below read it. Only `id` and `battlefield` are
 *  required so a caller holding less can still ask; the rest becomes the real
 *  player state and layer input of the `canActivate` gate
 *  (`minimalManaGateView`, CR 602.1b), the same view the server evaluates. */
export type ManaGatePlayer = {
    id: string;
    battlefield: CardInstance[];
    life?: number;
    hand?: { readonly length: number };
    graveyard?: CardInstance[];
    drawnThisTurn?: ReadonlyArray<string>;
    leftGraveyardThisTurn?: number;
    /** CR 702.179b — read by a "Max speed —" mana ability (CR 702.178a). */
    speed?: number;
    /** `isPaymentInProgress`, stamped by {@link withManaLayers}. */
    paymentInProgress?: true;
    layers?: LayerStateView;
};

/** The client's twin of `manaGateBattlefields`: every player with the board's
 *  layer input attached, so each mana helper handed the result reads effective
 *  P/T (CR 613.4) with emblems and until-boundary entries included, the inputs
 *  a client player alone does not carry, and whether a cost is being paid. */
export function withManaLayers<P extends LayerPlayersInput[number]>(
    players: readonly P[],
    activePlayerId: string | undefined,
    emblems: EmblemInstance[] | undefined,
    continuousEffects: readonly ContinuousEffect[] | undefined,
    turn?: number,
    paymentInProgress = false
): Array<P & { layers: LayerStateView; paymentInProgress?: true }> {
    const layers: LayerStateView = {
        ...toLayerState(
            players,
            emblems,
            continuousEffects,
            activePlayerId,
            turn
        ),
    };
    return players.map((p) => ({
        ...p,
        layers,
        ...(paymentInProgress ? { paymentInProgress } : {}),
    }));
}

export function toManaBattlefields(
    players: ReadonlyArray<ManaGatePlayer>
): ManaBattlefield[] {
    return players.map((p) => ({
        ...p,
        playerId: p.id,
        battlefield: p.battlefield as unknown as CardInstanceState[],
        graveyard: p.graveyard as unknown as CardInstanceState[] | undefined,
    }));
}

export function isLand(card: CardInstance): boolean {
    return card.types?.includes("Land") ?? false;
}

export function isCreature(card: CardInstance): boolean {
    return card.types?.includes("Creature") ?? false;
}

/** CR 306 — true iff this permanent is a planeswalker. Mirrors the engine-side
 *  `isPlaneswalker`. */
export function isPlaneswalker(card: CardInstance): boolean {
    return card.types?.includes("Planeswalker") ?? false;
}

/** CR 606.2 / 122.1e — whether the on-card loyalty badge has anything to say
 *  about this permanent (issue #3299).
 *
 *  NOT `isPlaneswalker`. CR 606.2 is "Normally, only planeswalkers have loyalty
 *  abilities" — normally, not only — and a permanent that is not a planeswalker
 *  can hold loyalty counters: a creature granted a loyalty ability (Agatha's
 *  Soul Cauldron copying Grist, the Hunger Tide's abilities out of exile) pays
 *  `+N` onto ITSELF under CR 606.4. Gated on the type, those counters were
 *  invisible, so the player could not tell whether a `-N` cost was affordable
 *  under CR 606.6.
 *
 *  ZERO IS A VALUE, for anything that can hold loyalty at all. A planeswalker
 *  renders its zero because CR 122.1e's state-based action is what removes it,
 *  so the zero is a real if brief board state. A CREATURE at zero renders it
 *  for a longer reason: CR 704.5i is a PLANESWALKER state-based action, so that
 *  creature stays on the battlefield indefinitely and will pay a `+N` again
 *  next turn — a shield that blinks out the moment a `-N` empties it, and
 *  reappears a turn later, reads as a rendering bug and hides the very quantity
 *  CR 606.6 makes the player budget. Hence the third clause: HAVING a loyalty
 *  ability is enough, whatever the count. It reads the post-layer effective set
 *  (`getEffectiveClientAbilities`), so a GRANTED loyalty ability counts — which
 *  is the whole case this predicate exists for — and an ordinary creature,
 *  whose abilities are none or unsigned, still renders nothing. */
export function showsLoyalty(card: CardInstance): boolean {
    if (isPlaneswalker(card)) return true;
    if ((card.counters?.loyalty ?? 0) > 0) return true;
    return getEffectiveClientAbilities(card).some(isLoyaltyAbility);
}

/** CR 702.126 — true iff `card` declares the Improvise keyword. Used both to
 *  identify the spell currently being cast (`pendingCastHasImprovise` below)
 *  and, symmetrically, to exclude an Improvise-eligible artifact's OWN cast
 *  from tapping itself (it isn't on the battlefield yet, so this never
 *  actually fires — kept general rather than cast-source-specific). */
export function hasImprovise(card: CardInstance): boolean {
    return (
        getDefinition(card.card.id).staticAbilities?.includes("improvise") ??
        false
    );
}

/** The `CardInstance` a `PendingCast` is paying for, searched across every
 *  zone a cast can originate from (CR 601.3 / 702.34 — hand, an exile
 *  permission like Ice Cauldron, or a graveyard cast like Flashback/Escape).
 *  Mirrors the server's `locateCastSource` zone order; `me` is the viewer's
 *  OWN player object, whose hand is never nulled on the wire. */
export function pendingCastSourceCard(
    pendingCast: PendingCast,
    me: Player | undefined
): CardInstance | undefined {
    if (!me) return undefined;
    const inHand = me.hand.find(
        (c): c is CardInstance =>
            c !== null && c.id === pendingCast.cardInstanceId
    );
    if (inHand) return inHand;
    const inExile = me.exile.find((c) => c.id === pendingCast.cardInstanceId);
    if (inExile) return inExile;
    return me.graveyard.find((c) => c.id === pendingCast.cardInstanceId);
}

/** CR 702.126 — true iff the spell `pendingCast` is currently paying for
 *  declares Improvise. Drives both the artifact-tap affordance
 *  (`useBattlefieldVisualState`/`useBattlefieldInteraction`) and the
 *  PaymentBanner subtitle. */
export function pendingCastHasImprovise(
    pendingCast: PendingCast,
    me: Player | undefined
): boolean {
    const source = pendingCastSourceCard(pendingCast, me);
    return !!source && hasImprovise(source);
}

/** CR 702.126a — generic mana still owed by `pendingCast` (0 once the whole
 *  generic portion has been paid off, by mana or by Improvise taps). An
 *  Improvise artifact tap is only ever legal while this is positive — mirrors
 *  the server's `tapArtifactForImprovise` guard so the client's affordance
 *  never offers a tap the mutation would reject. */
export function pendingCastRemainingGeneric(pendingCast: PendingCast): number {
    return pendingCast.manaCost.X ?? 0;
}

/** CR 601.2g — the generic-mana spend choice (if any) parked on THIS viewer's
 *  `pendingCast`/`pendingActivation`, and which container holds it. Mirrors
 *  the server's `findActiveManaSpendChoice` (convex/game.ts) over the
 *  wire-projected state, so the board can decide whether to render
 *  `ManaSpendChoiceDialog` without a round trip. `manaSpendChoice` is only
 *  ever set once every OTHER payment gate (sacrifice/exile/alt-cost pickers)
 *  has cleared — it is the LAST finalize-point check
 *  (`tryAutoCommitPendingCast`/`tryAutoCommitPendingActivation`) — so at most
 *  one container is realistically active at a time; the cast-before-activation
 *  check order below is just a stable pick, not a real race. */
export function activeManaSpendChoice(
    pendingCast: PendingCast | undefined,
    pendingActivation: PendingActivation | undefined,
    viewerId: string
):
    | { container: "cast"; choice: GenericSpendAmbiguity }
    | { container: "activation"; choice: GenericSpendAmbiguity }
    | null {
    if (pendingCast?.playerId === viewerId && pendingCast.manaSpendChoice) {
        return { container: "cast", choice: pendingCast.manaSpendChoice };
    }
    if (
        pendingActivation?.playerId === viewerId &&
        pendingActivation.manaSpendChoice
    ) {
        return {
            container: "activation",
            choice: pendingActivation.manaSpendChoice,
        };
    }
    return null;
}

/** CR 302.1 — a creature with summoning sickness cannot pay the {T} or {Q}
 *  cost of an activated ability; CR 702.10b — haste lifts the restriction.
 *  Mirrors `isTapLockedBySummoningSickness` in convex/gre/constants.ts. */
export function isTapLockedBySummoningSickness(card: CardInstance): boolean {
    if (!card.isSummoningSick || !isCreature(card)) return false;
    return !(card.staticAbilities?.includes("haste") ?? false);
}

/**
 * Returns true if `attacker` has a landwalk keyword (CR 702.14b) for a land
 * subtype present anywhere in `defenderBattlefield`. Such an attacker can't
 * be blocked at all and should be filtered out of blocker-eligibility checks.
 */
export function isLandwalkUnblockable(
    attacker: CardInstance,
    defenderBattlefield: CardInstance[]
): boolean {
    const abilities = attacker.staticAbilities ?? [];
    // CR 509.1b / 702.14 — a landwalk-negation static (Great Wall, Undertow)
    // on the defender's battlefield suppresses the matching landwalk so the
    // creature can be blocked normally. Mirrors the server rule in
    // `combatRegistry.ts` so the client's block view agrees with the engine.
    const negated = negatedLandwalkSubtypes(defenderBattlefield);
    for (const [keyword, subtype] of Object.entries(LANDWALK_KEYWORDS)) {
        if (!abilities.includes(keyword)) continue;
        if (negated.has(subtype)) continue;
        const hasLand = defenderBattlefield.some(
            (c) => isLand(c) && (c.subtypes?.includes(subtype) ?? false)
        );
        if (hasLand) return true;
    }
    // CR 702.14 — supertype-keyed landwalk ("legendary landwalk", Livonya
    // Silone): unblockable while the defender controls a land with the named
    // supertype. Mirrors the server's `LANDWALK_SUPERTYPE_RULES`.
    for (const [keyword, supertype] of Object.entries(
        LANDWALK_SUPERTYPE_KEYWORDS
    )) {
        if (!abilities.includes(keyword)) continue;
        if (controlsLandWithSupertype(defenderBattlefield, supertype)) {
            return true;
        }
    }
    return false;
}

/** CR 702.31b — `attacker` has horsemanship and `blocker` does not, so this
 *  pair is no legal block. Mirrors the server's `HORSEMANSHIP_RULE`. */
export function isHorsemanshipBarred(
    attacker: CardInstance,
    blocker: CardInstance
): boolean {
    return (
        (attacker.staticAbilities?.includes("horsemanship") ?? false) &&
        !(blocker.staticAbilities?.includes("horsemanship") ?? false)
    );
}

/** CR 702.118b — `attacker` has skulk and `blocker` has greater power, so this
 *  pair is no legal block. Mirrors the server's `SKULK_RULE`; the caller supplies
 *  the effective power read, as the rule's own caller does. */
export function isSkulkBarred(
    attacker: CardInstance,
    blocker: CardInstance,
    powerOf: (card: CardInstance) => number
): boolean {
    return (
        (attacker.staticAbilities?.includes("skulk") ?? false) &&
        powerOf(blocker) > powerOf(attacker)
    );
}

/** CR 509.1b (issue #8168) — a turn-scoped evasion grant on `attacker` refuses
 *  this `blocker`: "can't be blocked this turn", or "… except by <filter>" with
 *  a filter it fails. Mirrors `validateBlockerEligibility`'s attacker flags. */
export function isTurnEvasionBarred(
    attacker: CardInstance,
    blocker: CardInstance
): boolean {
    if (attacker.cantBeBlockedThisTurn) return true;
    return (
        attacker.cantBeBlockedExceptByThisTurn?.some(
            (filter) => !matchesPermanentFilter(blocker, filter)
        ) ?? false
    );
}

/** CR 305.6 — does this permanent have an intrinsic basic-land mana ability
 *  (one per basic land type)? The engine's own probe (`hasBasicLandMana`), so
 *  the board reads the same text-change-aware subtypes the server taps by and
 *  a land with two basic types (Badlands) is a mana source with no printed
 *  ability (issue #5623). Which colours it offers is `getManaChoices`. */
export function hasIntrinsicLandMana(card: CardInstance): boolean {
    return hasBasicLandMana(card as unknown as CardInstanceState);
}

/** The id to resolve a card's NAME / ART / ORACLE TEXT by for a DISPLAY-ONLY
 *  read (issue #1735): `knownCardId` when present — set ONLY on the viewer's
 *  own projection of their own face-down permanent or spell
 *  (`projectBattlefieldCard` / `projectStackItem`, `convex/gameProjections.ts`)
 *  — else `card.card.id` itself (every non-face-down card, and every OTHER
 *  viewer's face-down one). This is the controller's/caster's "I may look at
 *  my own face-down card" affordance ONLY.
 *
 *  NEVER use this for a rules computation — targeting filters, activation
 *  costs, color/mana-value reads, ability enumeration. Those MUST resolve off
 *  `card.card.id` directly so a face-down permanent's game-object
 *  characteristics stay the CR 708.2 sentinel's for EVERY viewer, controller
 *  included; that is the entire fix #1735 ships (a restored real id feeding a
 *  rules read is exactly the bug). */
export function displayCardId(card: CardInstance): string {
    return card.knownCardId ?? card.card.id;
}

/** Every activated ability actually available on this permanent POST-LAYER —
 *  native AND GRANTED (CR 113.1 / 611.2a, issue #1880) — as the CLIENT sees it
 *  (a projected `CardInstance` is structurally a `CardInstanceState` here;
 *  `grantedActivatedAbilities` survives the wire because `slimCard` spreads the
 *  instance). The ONE place the board's tap / mana / ability-menu path may
 *  resolve an ability id or scan a permanent's abilities.
 *
 *  Reading `getDefinition(card.card.id).activatedAbilities` there instead makes
 *  a GRANTED ability invisible to the click handler, with two shipped-bug
 *  shapes: the menu entry dispatches `activateAbility` (which throws "Use
 *  tapUntap for mana abilities"), or — worse — a cost-bearing granted mana
 *  ability gets no explicit menu entry at all and the permanent falls through
 *  to the silent left-click tap that charges its mana cost with no prompt
 *  (CR 601.2f / 605.3c, issue #1179). */
export function getEffectiveClientAbilities(
    card: CardInstance
): ActivatedAbility[] {
    return getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).map(({ ability }) => ability);
}

/** The mana ability this permanent exposes, native OR granted (CR 113.1 /
 *  611.2a, issue #1880). Reads the SAME post-layer effective set the server's
 *  mana probes use (`getEffectiveActivatedAbilities`, `gre/activatedAbilities`)
 *  rather than `cardDef.activatedAbilities` alone — a permanent granted a
 *  "{T}: Add …" (Urza's Saga chapter I) is a real mana source, and reading
 *  only the printed list left the board with no tap-for-mana affordance for
 *  one the server's auto-tap solver would happily use. Client hint only —
 *  server validation stays authoritative (#436). */
function findClientManaAbility(
    card: CardInstance,
    stateView?: TriggerStateView
) {
    return (
        clientManaAbilities(card).find(maxSpeedOpenIn(card, stateView)) ?? null
    );
}

/** CR 702.178a — a "Max speed —" mana ability is one the permanent HAS only
 *  while its controller's speed is 4 (`maxSpeedGateOpen`, the server's read in
 *  `getActivatedManaAbility` / `getManaTapOptionsDetailed`). Unlike a
 *  `canActivate` closure the gate needs only the controller's `speed`, so it is
 *  read against whatever view the caller holds; no view reads as no speed. */
function maxSpeedOpenIn(
    card: CardInstance,
    stateView: TriggerStateView | undefined
): (ability: ActivatedAbility) => boolean {
    const players = stateView?.players ?? [];
    return (ability) => maxSpeedGateOpen(ability, card, players);
}

/** CR 605.1a — EVERY post-layer mana ability the card exposes, in printed
 *  order, not just the first one {@link findClientManaAbility} answers with. A
 *  source can carry several (Arena of Glory's free "{T}: Add {R}" and its
 *  costed "{R}, {T}, Exert this land: Add {R}{R}"; Delighted Halfling's
 *  unrestricted and legendary-only pair), and a predicate that reads only the
 *  first one answers about an ability the player may not be activating.
 *
 *  CR 602.5b (issue #947) — an ability whose own `canActivate` precondition
 *  fails against `stateView` is not one of them: an un-imprinted Chrome Mox has
 *  NO usable mana ability, which is exactly what `getActivatedManaAbility`
 *  answers server-side. The gate runs ONLY when a view is supplied — with none
 *  it would judge every precondition against an empty board and answer "no
 *  mana ability" for a Mox Opal whose metalcraft is live, which is why
 *  `findClientManaAbility` (whose own callers apply the gate themselves,
 *  against the REAL view) deliberately passes none. Same convention
 *  `getActivatedManaAbility` follows with an omitted `state` (#436/#947). */
function clientManaAbilities(
    card: CardInstance,
    stateView?: TriggerStateView
): ActivatedAbility[] {
    return (
        getEffectiveActivatedAbilities(card as unknown as CardInstanceState)
            .filter(
                ({ ability: a }) =>
                    !a.useStack &&
                    // CR 113.6m — a hand-source mana ability (Elvish Spirit
                    // Guide) is not one the permanent has.
                    functionsOnBattlefield(a) &&
                    (a.manaProduced ||
                        a.manaChoices ||
                        a.getManaChoices ||
                        a.manaColorSource)
            )
            .map(({ ability }) => ability)
            .filter(
                (a) =>
                    stateView === undefined ||
                    // CR 602.1b — its own restriction, every encoding.
                    ownActivationGateOpen(
                        a,
                        card as unknown as PermanentView,
                        stateView
                    )
            )
            // CR 702.178a — a "Max speed —" mana ability exists only at max
            // speed; with no view, `findClientManaAbility`'s callers gate it.
            .filter(
                (a) =>
                    stateView === undefined ||
                    maxSpeedGateOpen(a, card, stateView.players)
            )
            // CR 702.177a — an exhausted mana ability is not offered.
            .filter((a) => exhaustGateOpen(a, card))
            // CR 722.2a / 702.169d — nor one in a station striation not yet
            // reached, or in the "Solved" section of an unsolved Case.
            .filter((a) => sectionAbilityGateOpen(a, card))
            // CR 118.3 / 602.1a (issue #2712) — an UNPAYABLE fixed counter-removal
            // leg means no usable mana ability, the same answer the server's
            // `getActivatedManaAbility` gives. Unlike the `canActivate` gate above
            // this needs NO view — the counters are on the instance — so it
            // applies unconditionally, and all three consumers of this list get it
            // at once (the tap affordance, the ability-menu entry, the cost
            // affordance) instead of only the one that threads a board through to
            // `getManaTapOptions`. A depletion land whose counters an effect
            // stripped (Vampire Hexmage, Thief of Blood) is otherwise the
            // "clickable but rejected" shape.
            .filter((a) => {
                const leg = a.cost.removeCounter;
                return (
                    !leg ||
                    canPayRemoveCounterCost(
                        card as unknown as CardInstanceState,
                        leg
                    )
                );
            })
    );
}

/** CR 602.5 / 605.1a — true when an `activation-restriction` static (Cursed
 *  Totem) on the viewer-visible board prohibits this source's mana abilities:
 *  the predicate the server's tap mutations read, so no mana affordance is
 *  offered for a tap the server would refuse. No view → nothing to scan. */
function isManaActivationRestricted(
    card: CardInstance,
    stateView?: TriggerStateView
): boolean {
    return (
        stateView !== undefined &&
        activationRestrictionViolation(stateView, card.id, true) !== null
    );
}

/** Returns true if a card has a tap mana ability (basic land subtype or
 *  activated), consulting the activated ability's own `canActivate`
 *  precondition when present (CR 602.5b, issue #947) — an un-imprinted
 *  Chrome Mox has NO usable mana ability at all, not merely one with an empty
 *  choice list, so it must not read as tappable. `stateView` is the same
 *  viewer-visible board projection `getStackAbilities` uses; an omitted
 *  caller falls back to an empty view, matching the existing UI-hint
 *  convention (#436) — server validation stays authoritative.
 *
 *  CR 106.1 / 605.1a (issue #1889) — `players`, when supplied, resolves the
 *  source's CURRENT unified TAP option list through the very helper the server
 *  reads (`getManaTapOptions` → `getManaTapOptionsDetailed`), and an EMPTY list
 *  means the source cannot pay for anything right now: an Everflowing Chalice
 *  with no charge counters, an empty Gaea's Cradle, the Urza trio one piece
 *  short. Those stop reading as tappable payment sources in the UI, matching the
 *  server exactly instead of re-deriving the answer from a private copy of the
 *  rule — which is how the two drifted in the first place. Board-conditional
 *  choosers (Fellwar Stone) read EVERY player's battlefield, which is why the
 *  argument is the whole player list, not just the controller's.
 *
 *  Two deliberate narrowings keep the delta at EXACTLY ZERO everywhere else:
 *  omitting `players` leaves the predicate byte-identical to its pre-#1889
 *  behaviour, and the gate applies only to a {T} ability — a NON-tap mana
 *  ability (Vivi Ornitier's {U}/{R} split, Farrelite Priest's "{1}: Add {W}") is
 *  deliberately absent from the tap option list (CR 605.1a — it is reached
 *  through the ability menu, not a tap), so gating on that list would wrongly
 *  erase it. */
export function hasManaAbility(
    card: CardInstance,
    stateView?: TriggerStateView,
    players?: ReadonlyArray<ManaGatePlayer>
): boolean {
    // Intrinsic land mana (CR 305.6) is a mana ability too.
    if (isManaActivationRestricted(card, stateView)) return false;
    if (hasIntrinsicLandMana(card)) return true;
    const ability = findClientManaAbility(card, stateView);
    if (!ability) return false;
    if (hasOwnActivationGate(ability)) {
        const view: TriggerStateView = stateView ?? { players: [] };
        if (
            !ownActivationGateOpen(
                ability,
                card as unknown as PermanentView,
                view
            )
        ) {
            return false;
        }
    }
    // CR 605.1a / 602.5b — a {T} + tap-other ability (Springleaf Drum) is no
    // tap option (the engine's list excludes it), so its gate is the
    // tap-other affordability the menu reads: a creature to tap.
    if (isTapOtherTapManaAbilityCost(ability.cost)) {
        return (
            !stateView ||
            canPayTapOtherCost(
                ability.cost.tapOtherFilter!,
                tapOtherCostCandidates(
                    ability.cost.tapOtherFilter!,
                    card.id,
                    card.controllerId,
                    stateView
                )
            )
        );
    }
    if (players && ability.cost.tap === true) {
        if (
            getManaTapOptions(
                card as unknown as CardInstanceState,
                card.controllerId,
                toManaBattlefields(players)
            ).length === 0
        ) {
            return false;
        }
    }
    return true;
}

/** CR 701.67a — where a click on a generic-substitution candidate goes. A
 *  permanent whose mana costs nothing but its own {T} taps for mana: the pip is
 *  paid either way, and a source making more than one mana pays more. Anything
 *  else is a pick: a summoning-sick creature (CR 302.6 bars only its own {T}), a
 *  Treasure, whose mana would cost the Treasure, or a source whose mana needs
 *  mana of its own. */
export function clickTapsSubstituteForMana(
    card: CardInstance,
    stateView?: TriggerStateView,
    players?: ReadonlyArray<ManaGatePlayer>
): boolean {
    if (!hasManaAbility(card, stateView, players)) return false;
    if (isTapLockedBySummoningSickness(card)) return false;
    // No printed ability here is a land's intrinsic {T}: Add (CR 305.6).
    const ability = findClientManaAbility(card, stateView);
    return !ability || Object.keys(ability.cost).every((leg) => leg === "tap");
}

/** Returns the native mana ability of a card as a menu entry (id + oracleText),
 *  or null if the card has no native activated mana ability. Used to surface
 *  the mana ability inside the ability context menu when a card has both a
 *  mana ability and a stack ability (e.g. Basalt Monolith, Mana Vault), so a
 *  left click doesn't silently choose tap-for-mana over the {3}: Untap.
 *  Gated on `canActivate` like {@link hasManaAbility} (issue #947) — an
 *  un-imprinted Chrome Mox has no menu entry to offer. */
export function getActivatedManaMenuEntry(
    card: CardInstance,
    stateView?: TriggerStateView
): { id: string; oracleText: string } | null {
    if (isManaActivationRestricted(card, stateView)) return null;
    // CR 605.1a — a card can list a cost-bearing mana ability BEFORE a free one;
    // the plain tap toggle is the free one, so prefer it over the first listed.
    const abilities = clientManaAbilities(card).filter(
        maxSpeedOpenIn(card, stateView)
    );
    const ability =
        abilities.find((a) => !needsExplicitManaMenuEntry(a)) ??
        abilities[0] ??
        null;
    if (!ability) return null;
    if (hasOwnActivationGate(ability)) {
        const view: TriggerStateView = stateView ?? { players: [] };
        if (
            !ownActivationGateOpen(
                ability,
                card as unknown as PermanentView,
                view
            )
        ) {
            return null;
        }
    }
    // CR 602.1 / 118.8 (issue #2371) — the SAME unpayable-`tapOtherFilter`
    // gate {@link getManaCostMenuAbility} applies, because the two can offer
    // the SAME ability: Urza, Lord High Artificer's "Tap an untapped artifact
    // you control: Add {U}." has neither a mana leg nor a {T} leg, so it is a
    // `getManaCostMenuAbility` entry, and this helper's toggle is suppressed
    // only when that entry is actually present. With every artifact tapped the
    // entry is (correctly) withheld — and the toggle then leaked the identical
    // ability id back into the menu as a doomed dispatch. Withheld here too,
    // and for the affordability reason: until issue #2021 this case was masked
    // by an unconditional summoning-sickness gate in `getActivatable`, which
    // CR 302.6 does not license for a cost containing no tap symbol.
    if (ability.cost.tapOtherFilter && stateView) {
        const candidates = tapOtherCostCandidates(
            ability.cost.tapOtherFilter,
            card.id,
            card.controllerId,
            stateView
        );
        if (!canPayTapOtherCost(ability.cost.tapOtherFilter, candidates)) {
            return null;
        }
    }
    return { id: ability.id, oracleText: ability.oracleText };
}

/** True if the card was tapped for mana and the produced mana is still in the
 *  player's pool — so an "Untap and refund" action is legal. Server's tapUntap
 *  blocks refund when `manaCommitted` is set (mana already spent on a cost),
 *  but mana can also drain at phase boundaries (CR 106.4) leaving the source
 *  tapped while the pool is empty. In that case the refund would silently
 *  un-tap for free with no mana to give back — hide the option. Only supports
 *  fixed `manaProduced` sources (Basalt Monolith / Mana Vault style). Choice
 *  sources need `chosenMana` projected to the client to be precise here.
 *
 *  CR 106.6 (issue #1713) — mana this source produced can be sitting in a
 *  RESTRICTED bucket (Mishra's Workshop / Soldevi Machinist-style mana)
 *  rather than the fungible `manaPool`. Reading `manaPool` alone hid the
 *  refund affordance for exactly those sources even though the mana is still
 *  there, unspent, and `tapUntap`'s server-side reversal would happily give
 *  it back. So the question asked here is the SERVER refund's own question —
 *  "is the bucket THIS ability deposited into still holding the mana" — keyed
 *  on the producing ability's `manaRestriction` via
 *  `manaBalanceForRestrictionAnyRider`, the rider-agnostic sibling of the key
 *  `refundFixedManaOutput` / `refundChosenManaOutput` (`convex/game.ts`)
 *  reverse with (see the call site for why the riders are dropped here).
 *
 *  It is NOT a spend-eligibility question, so `spendablePoolForAbility` is
 *  the wrong helper: keyed on the source's own card types it excludes every
 *  restricted source from its own bucket (Soldevi Machinist is a Creature,
 *  Mishra's Workshop a Land), and it would conversely offer a refund to an
 *  UNRESTRICTED source whose mana is long spent merely because some unrelated
 *  restricted bucket happens to be eligible for it. */
export function canRefundManaTap(
    card: CardInstance,
    player: Pick<PlayerState, "manaPool" | "restrictedMana">
): boolean {
    if (!card.isTapped || card.manaCommitted) return false;
    // POST-LAYER set (CR 113.1 / 611.2a, issue #1880) — a source tapped for
    // mana via a GRANTED fixed ability offers the same refund affordance.
    const ability = getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).find(({ ability: a }) => !a.useStack && a.manaProduced)?.ability;
    if (!ability?.manaProduced) return false;
    // CR 106.6 (issue #3354) — asked RIDER-AGNOSTICALLY. A card with several
    // mana abilities (Arena of Glory: a plain "{T}: Add {R}" and an exert
    // ability whose {R}{R} carries the haste rider) does not tell the client
    // WHICH one was tapped — `chosenMana` is not projected — so the
    // rider-keyed lookup would read the untagged bucket, find it empty and
    // hide a refund the server would happily honour. The question here is only
    // "is mana this source produced still unspent somewhere", never the
    // server's exact reversal key, so summing every bucket of this restriction
    // is both correct and strictly the safer error.
    const restriction = ability.manaRestriction;
    for (const [color, amount] of Object.entries(ability.manaProduced)) {
        if (color === "X" || typeof amount !== "number" || amount <= 0)
            continue;
        if (
            manaBalanceForRestrictionAnyRider(player, color, restriction) <
            amount
        )
            return false;
    }
    return true;
}

/** Returns the mana-tap options to prompt the player with, or null when the
 *  source taps for mana with no choice (a single fixed/basic option).
 *
 *  Reads the SAME unified `getManaTapOptions` list the server resolves the
 *  submitted index against (CR 605.1a / 305.6 — activated abilities + one
 *  intrinsic option per basic land subtype), so a land under Urborg shows its
 *  own colour AND {B}, and City of Traitors shows {C}{C} AND {B}. Board-
 *  conditional choosers (Fellwar Stone) need every player's battlefield, so the
 *  caller passes the current players (CR 106.1). Mirrors the server's
 *  `manaTapNeedsChoice` gate: prompt when 2+ options exist, or the source
 *  carries a choice-based ability. The slim `CardInstance` is a structurally
 *  valid `CardInstanceState` here. */
export function getManaChoices(
    card: CardInstance,
    players?: ReadonlyArray<ManaGatePlayer>
): ManaCost[] | null {
    const options = getManaTapOptions(
        card as unknown as CardInstanceState,
        card.controllerId,
        players && toManaBattlefields(players)
    );
    // POST-LAYER set (issue #1880) — a GRANTED choice-based mana ability
    // prompts exactly like a printed one, keeping this in lockstep with the
    // server's `manaTapNeedsChoice`.
    const hasChoiceAbility = getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).some(
        ({ ability: a }) =>
            !a.useStack &&
            (a.manaChoices || a.getManaChoices || a.manaColorSource)
    );
    if (options.length >= 2 || hasChoiceAbility) {
        return options.length > 0 ? options : null;
    }
    return null;
}

/** CR 605.3a (issue #3630) — per {@link getManaChoices} entry, whether picking
 *  it sacrifices the source. Read off the SAME unified option list in the SAME
 *  order, so index `i` here describes index `i` there: the picker labels a
 *  sacrifice land's "{T}, Sacrifice this land: Add {G}{G}" instead of offering
 *  it as a bare second amount. */
export function getManaChoiceSacrificeFlags(
    card: CardInstance,
    players?: ReadonlyArray<ManaGatePlayer>
): boolean[] {
    return getManaTapOptionsDetailed(
        card as unknown as CardInstanceState,
        card.controllerId,
        players && toManaBattlefields(players)
    ).map((o) => o.sacrificesSource === true);
}

/** CR 605.1a — the ability a unified mana-choice index of `card` belongs to;
 *  undefined for an intrinsic basic-land option. */
export function manaOptionAbilityId(
    card: CardInstance,
    index: number,
    players?: ReadonlyArray<ManaGatePlayer>
): string | undefined {
    const source = getManaTapOptionsDetailed(
        card as unknown as CardInstanceState,
        card.controllerId,
        players && toManaBattlefields(players)
    )[index]?.source;
    return source?.kind === "activated" ? source.abilityId : undefined;
}

/** CR 602.1 / 701.61a — whether `abilityId` of `card` is paid by foraging. */
export function abilityCostsForage(
    card: CardInstance,
    abilityId: string | undefined
): boolean {
    return getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).some(({ ability }) => ability.id === abilityId && !!ability.cost.forage);
}

/** CR 605.3a (issue #12571) — per {@link getManaChoices} entry, what picking it
 *  costs beyond tapping, or null for a free option. Two rows may produce the
 *  same mana at different prices (Horizon Canopy under Yavimaya: a free Forest
 *  {G} beside its own "Pay 1 life" {G}); the label is what tells them apart.
 *  Read off the SAME unified list in the SAME order as `getManaChoices`, and
 *  keyed on the engine's own rider signature, so a row is labelled exactly when
 *  the engine would not merge it with a free twin. */
export function getManaChoiceCostLabels(
    card: CardInstance,
    players?: ReadonlyArray<ManaGatePlayer>
): (string | null)[] {
    const instance = card as unknown as CardInstanceState;
    const effective = getEffectiveActivatedAbilities(instance);
    return getManaTapOptionsDetailed(
        instance,
        card.controllerId,
        players && toManaBattlefields(players)
    ).map((option) => {
        if (manaTapOptionRiderSignature(instance, option) === "") return null;
        if (option.source.kind !== "activated") return null;
        const { abilityId } = option.source;
        const ability = effective.find(
            ({ ability: a }) => a.id === abilityId
        )?.ability;
        if (!ability) return null;
        const parts: string[] = [];
        if (ability.cost.life) parts.push(`Pay ${ability.cost.life} life`);
        const coloured = COLORED_MANA_COLORS.some(
            (c) => (option.mana[c] ?? 0) > 0
        );
        const damage =
            (ability.dealsDamageToControllerOnTap ?? 0) +
            (coloured ? (ability.dealsDamageToControllerOnColoredTap ?? 0) : 0);
        if (damage > 0) parts.push(`${damage} damage to you`);
        return parts.length > 0 ? parts.join(", ") : "Extra cost";
    });
}

/** Returns the mana CHOICES for a NON-tap mana ability (Vivi Ornitier's
 *  {U}/{R} split), or null when the card has no non-tap, non-sacrifice
 *  choice-based mana ability. Issue #1179's client analog of
 *  {@link getManaChoices}: that helper reads the unified TAP options list
 *  (`getManaTapOptions`), which excludes a mana ability with no {T}, no
 *  self-sacrifice and no FILTERED give-up leg (CR 605.1a — it's reached through
 *  the activated-ability menu, not a direct tap; the give-up shapes joined that
 *  list in issue #3455), so a non-tap chooser needs its own resolver. Reads the SAME `getEffectiveManaChoices` helper the server
 *  (`activateManaAbility`) validates the submitted `manaChoiceIndex`
 *  against, so the picker's index always matches what the server expects.
 *  Board-conditional choosers need every player's battlefield (CR 106.1 /
 *  613.4 — Vivi's list is derived from her CURRENT effective power). */
export function getNonTapManaChoices(
    card: CardInstance,
    players?: ReadonlyArray<ManaGatePlayer>
): ManaCost[] | null {
    // POST-LAYER set (CR 113.1 / 611.2a, issue #1880) — the gate matches the
    // effective list `getEffectiveManaChoices` below resolves against, so a
    // GRANTED non-tap chooser is not silently gated out of the picker.
    const ability = getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).find(
        ({ ability: a }) =>
            !a.useStack &&
            functionsOnBattlefield(a) &&
            // CR 605.1a — a {T} + tap-other chooser (Springleaf Drum) is paid
            // on the same `activateManaAbility` route as a non-tap one.
            (!a.cost.tap || isTapOtherTapManaAbilityCost(a.cost)) &&
            !a.cost.sacrifice &&
            (a.manaChoices || a.getManaChoices || a.manaColorSource)
    )?.ability;
    if (!ability) return null;
    return getEffectiveManaChoices(
        card as unknown as CardInstanceState,
        card.controllerId,
        toManaBattlefields(players ?? [])
    );
}

/** Every permanent that can legally be tapped to pay a `cost.tapOtherFilter`
 *  cost leg (CR 602.1 / 118.8), weighed exactly as the SERVER weighs them
 *  (`crewPowerContribution`, `gre/tapOtherCost.ts`) off the viewer-visible
 *  board projection. The ability's own source never counts (CR 602.1's
 *  "another") and an already-tapped permanent never counts.
 *
 *  ONE authority for the three client surfaces that must not disagree: the
 *  menu affordability gates ({@link getStackAbilities} for a stack ability,
 *  {@link getManaCostMenuAbility} for a `useStack: false` mana ability), the
 *  picker's own candidate set, and — through the shared
 *  `matchesPermanentFilter` / `canPayTapOtherCost` predicates — the server's
 *  `selectActivationCost` / `payTapOtherAbilityCost` validation. A private
 *  copy in any one of them is how a "clickable but rejected" permanent ships.
 *
 *  Without a `stateView` there is no board to weigh, so the caller gets an
 *  empty list — callers gate on `canPayTapOtherCost` and must treat the
 *  no-view case as "stay offered, let the server decide" (the existing
 *  UI-hint convention, #436). */
export function tapOtherCostCandidates(
    spec: TapOtherCostSpec,
    sourceId: string,
    controllerId: string,
    stateView: TriggerStateView
): TapOtherCandidate[] {
    const mine = stateView.players.find((p) => p.id === controllerId);
    return (mine?.battlefield ?? [])
        .filter(
            (c) =>
                c.id !== sourceId &&
                !c.isTapped &&
                matchesEnginePermanentFilter(c, spec.filter, {
                    selfControllerId: controllerId,
                })
        )
        .map((c) => ({
            id: c.id,
            power: crewPowerContribution(
                c.power ?? 0,
                tapOtherPowerBonus(spec, c)
            ),
        }));
}

/** CR 602.2b (issue #1179) — a mana ability whose activation cost must be paid
 *  deliberately, so it must NOT be a silent left-click tap-for-mana: its cost
 *  includes mana, or it has no {T}/sacrifice component to tap through at all. */
function needsExplicitManaMenuEntry(a: ActivatedAbility): boolean {
    return (
        !!a.cost.mana ||
        (!a.cost.tap && !a.cost.sacrifice) ||
        // CR 605.1a — "{T}, Tap an untapped creature you control" (Springleaf
        // Drum) names a creature to tap, and a {T} ability whose mana only its
        // script knows (Rhystic Cave) has no tap option: never a silent tap
        // toggle.
        tapsSourceOffTheToggle(a)
    );
}

/** CR 605.1a — the {T} + tap-other mana ability ("{T}, Tap an untapped
 *  creature you control: Add one mana of any color", Springleaf Drum) a plain
 *  click on this source would activate, or null. The server's tap route
 *  refuses that shape for the source's FIRST mana ability
 *  (`isTapOtherTapManaAbilityCost` in `tapUntap` / `tapSourceIntoPayment`), so
 *  the click routes through `activateManaAbility`'s tap-other flow instead. */
export function getClickTapOtherTapManaAbility(
    card: CardInstance
): ActivatedAbility | null {
    const ability = getActivatedManaAbility(
        card as unknown as CardInstanceState
    );
    return ability && isTapOtherTapManaAbilityCost(ability.cost)
        ? ability
        : null;
}

/** The NON-stack mana ability that gets its OWN entry in the ability context
 *  menu, or null (CR 605.1a / 601.2f / 605.3c, issue #1179). A mana ability
 *  must not be a silent left-click tap-for-mana when EITHER (a) its cost
 *  includes MANA, tap or not (Chromatic Star, Farrelite Priest "{1}: Add
 *  {W}") — the player has to choose to pay it; OR (b) it has no
 *  {T}/sacrifice component at all (Vivi Ornitier's free "{0}:", Urza, Lord
 *  High Artificer's "Tap an untapped artifact you control: Add {U}") — there
 *  is no tap toggle to reach it through in the first place.
 *
 *  POST-LAYER set (CR 113.1 / 611.2a, issue #1880) — read through
 *  {@link getEffectiveClientAbilities}, never `getDefinition(...).
 *  activatedAbilities`: a GRANTED "{1}, {T}: Add {W}" is invisible to the
 *  printed list, so it got no explicit entry and fell through to the plain
 *  left-click `tapUntap`, silently charging its {1}.
 *
 *  AFFORDABILITY (CR 602.1 / 118.8, issue #2371) — a `tapOtherFilter` cost
 *  leg is unpayable when the controller has no matching untapped permanent to
 *  tap, so the entry is withheld rather than offered as a doomed dispatch.
 *  This is the same gate {@link getStackAbilities} applies to a `useStack:
 *  true` ability's tap-other cost; it lives HERE, not inline in
 *  `useBattlefieldInteraction`, so the catalogue affordability sweep
 *  (`activation-affordability.catalogue.test.ts`) can reach the mana-ability
 *  menu surface at all — its `if (!a.useStack) continue` used to make every
 *  gate on this path structurally unguarded. */
export function getManaCostMenuAbility(
    card: CardInstance,
    stateView?: TriggerStateView,
    /** The current phase, for a phase-scoped / sorcery-speed restriction.
     *  Omit (unknown) fails open on the phase half only. */
    phase?: Phase
): ActivatedAbility | null {
    if (isManaActivationRestricted(card, stateView)) return null;
    return (
        getEffectiveClientAbilities(card).find(
            (a) =>
                !a.useStack &&
                // CR 602.5 (issue #10397) — the SAME timing gate every other
                // listing runs: Vivi Ornitier's "Activate only during your
                // turn and only once each turn" is a mana ability, and this
                // path never asked, so it was offered on the opponent's turn.
                isCardActivationTimingAllowed(
                    a,
                    card,
                    card.controllerId,
                    phase,
                    stateView
                ) &&
                // CR 113.6m — a hand-source mana ability (Elvish Spirit
                // Guide) is offered on the hand card, never the permanent.
                functionsOnBattlefield(a) &&
                a.oracleText &&
                needsExplicitManaMenuEntry(a) &&
                // CR 302.6 — a {T} leg needs a creature source free of
                // summoning sickness (the tap-other picks need not be).
                !(a.cost.tap && isTapLockedBySummoningSickness(card)) &&
                // CR 118.3 — a scripted {T} ability has no untap toggle to
                // offer once its source is tapped.
                !(card.isTapped && isScriptedTapManaAbility(a)) &&
                (!a.cost.tapOtherFilter ||
                    !stateView ||
                    canPayTapOtherCost(
                        a.cost.tapOtherFilter,
                        tapOtherCostCandidates(
                            a.cost.tapOtherFilter,
                            card.id,
                            card.controllerId,
                            stateView
                        )
                    )) &&
                canPayFilteredGiveUpCost(a, card, stateView)
        ) ?? null
    );
}

/** CR 118.3 / 118.5 (issue #3455) — can the controller pay this ability's
 *  FILTERED give-up leg ("Sacrifice a creature", "Discard a card")? The menu
 *  affordability gate for the shape {@link getManaCostMenuAbility} offers, and
 *  the belt to the server's own `assertPermanentGiveUpCostAffordable` /
 *  `assertDiscardFilterCostAffordable` braces: an unpayable cost must withhold
 *  the entry, never dispatch a doomed activation that parks and throws.
 *
 *  The sacrifice leg is exact — the viewer-visible battlefield is the same one
 *  the server scans, read through the SAME `matchesEnginePermanentFilter`
 *  matcher, with CR 109.2's "another" exclusion applied by instance id.
 *
 *  The discard leg is deliberately COARSE: `TriggerStateView` carries the
 *  hand's `length` and never its contents (ADR 0026 — hand knowledge is
 *  per-viewer), so this answers the "no card in hand at all" half exactly and
 *  leaves a narrower filter offered for the server to adjudicate. Every shipped
 *  card on this shape (Bog Witch, Skirge Familiar, Overeager Apprentice)
 *  declares an EMPTY filter, for which the count IS the whole gate.
 *
 *  Without a `stateView` there is no board to read, so the ability stays
 *  offered — the existing UI-hint convention (#436), server authoritative. */
export function canPayFilteredGiveUpCost(
    ability: ActivatedAbility,
    card: CardInstance,
    stateView?: TriggerStateView
): boolean {
    if (!stateView) return true;
    if (!canGiveUpPermanents(ability.cost, card, card.controllerId, stateView))
        return false;
    const mine = stateView.players.find((p) => p.id === card.controllerId);
    const discard = ability.cost.discardFilter;
    if (discard && (mine?.hand.length ?? 0) < discard.count) return false;
    return true;
}

/** CR 118.3 — whether `payerId` controls enough permanents for every give-up
 *  leg of `cost` (`permanentGiveUpCostLegs`: sacrifice, return to hand,
 *  exile), counted and not merely existence-checked (issue #2398). Shared by
 *  the battlefield, graveyard and hand menus of stack abilities and by the
 *  battlefield mana menu.
 *
 *  Issue #2367 — `source`'s id and host are always passed:
 *  `selfInstanceId` is honoured ONLY by an `excludeSource` filter (Skirk
 *  Prospector IS a Goblin and may eat itself), and that filter, like
 *  `hostOfSource`, fails closed without them. */
function canGiveUpPermanents(
    cost: Parameters<typeof canPayPermanentGiveUpCostLegs>[0],
    source: CardInstance,
    payerId: string,
    stateView: TriggerStateView
): boolean {
    const payer = stateView.players.find((p) => p.id === payerId);
    return canPayPermanentGiveUpCostLegs(
        cost,
        (filter) =>
            (payer?.battlefield ?? []).filter((c) =>
                matchesEnginePermanentFilter(c, filter, {
                    selfControllerId: payerId,
                    selfInstanceId: source.id,
                    selfAttachedToId: source.attachedTo,
                })
            ).length
    );
}

/** Returns the mana color produced by an activated tap ability, or null.
 *  POST-LAYER set (CR 113.1 / 611.2a, issue #1880) — mirrors the engine's
 *  `getActivatedManaColor`, so the battlefield's "taps for mana" visual cue
 *  (`useBattlefieldVisualState`) lights up for a GRANTED `{T}: Add …` too. */
export function getActivatedManaColor(card: CardInstance): Color | null {
    const ability = getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).find(
        ({ ability: a }) => a.cost.tap && !a.useStack && a.manaProduced
    )?.ability;
    if (!ability?.manaProduced) return null;
    const colors = Object.entries(ability.manaProduced)
        .filter(([k, v]) => k !== "X" && typeof v === "number" && v > 0)
        .map(([k]) => k as Color);
    return colors.length === 1 ? colors[0] : null;
}

/** True when this source's mana ability has a FIXED output paid by sacrificing
 *  it, with no {T} leg (CR 605.1a, issue #2021) — Tinder Wall, Gaea's Touch,
 *  the Invasion Attendants, the Eldrazi Spawn token. Client mirror of the
 *  engine's `getFixedSacrificeManaAbility`, read by the same board gates that
 *  ask `getActivatedManaColor` about a tap source: that probe answers null here
 *  (no `cost.tap`, and a multi-colour output has no single `Color` anyway), so
 *  without this the source is not clickable as a payment source. */
export function hasFixedSacrificeManaAbility(card: CardInstance): boolean {
    return (
        getFixedSacrificeManaAbility(card as unknown as CardInstanceState) !==
        null
    );
}

/** True when this source has a `useStack: false` mana ability whose cost carries
 *  a FILTERED give-up leg it can currently pay (CR 605.1a / 605.3a, issue
 *  #3047) — Ashnod's Altar's "Sacrifice a creature: Add {C}{C}", Phyrexian
 *  Tower's tap-legged half. Client mirror of the engine's
 *  `hasFilteredGiveUpCost` gate in `filterCostManaAbilityForTap`: the shape has
 *  no {T} leg to give `getActivatedManaColor` a colour, does not sacrifice
 *  ITSELF (so `hasFixedSacrificeManaAbility` answers false), and may have a
 *  single fixed output (so `getManaChoices` answers null) — without this probe
 *  the payment-time board gate refuses a click the server's
 *  `tapSourceIntoPayment` accepts, and CR 605.3a's "activatable mid-cast" is
 *  unreachable for a human. Affordability through the SAME
 *  {@link canPayFilteredGiveUpCost} gate the ability menu uses, so the two
 *  surfaces cannot disagree; no `stateView` means "stay offered, let the server
 *  decide" (the UI-hint convention, #436). */
export function hasFilteredGiveUpManaAbility(
    card: CardInstance,
    stateView?: TriggerStateView
): boolean {
    return getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).some(
        ({ ability }) =>
            !ability.useStack &&
            hasFilteredGiveUpCost(ability.cost) &&
            canPayFilteredGiveUpCost(ability, card, stateView)
    );
}

/** True when this source's mana ability has a FIXED output produced by TAPPING
 *  it and spanning 2+ distinct mana types (CR 106.1b / 605.1a, issue #3263) — "{T},
 *  Sacrifice this land: Add {W}{B}." with no single-colour ability to fall back
 *  on, a granted "{T}: Add {U}{R}". Client mirror of the engine's
 *  `getFixedMultiColorTapManaAbility`, read by the same payment gate that asks
 *  `getActivatedManaColor` about a tap source: a multi-colour output has no
 *  single `Color`, so that probe answers null and without this the source is
 *  not clickable while paying a cost even though `tapSourceIntoPayment` now
 *  accepts it — the ADR 0068 offered-vs-accepted divergence, other way round. */
export function hasFixedMultiColorTapManaAbility(card: CardInstance): boolean {
    return (
        getFixedMultiColorTapManaAbility(
            card as unknown as CardInstanceState
        ) !== null
    );
}

/** True when activating this source for mana would pay a {T} cost (CR 302.6) —
 *  an intrinsic basic-land tap or an activated mana ability with `cost.tap`.
 *
 *  The summoning-sickness gates on the board read THIS rather than
 *  `isTapLockedBySummoningSickness` alone (issue #2021): CR 302.6 restricts an
 *  ability whose cost contains the tap or untap symbol, and nothing else, so a
 *  sacrifice-only mana creature (an Eldrazi Spawn token, which is summoning
 *  sick the turn it is created — the only turn it usually matters) must stay
 *  activatable. Mirrors the `requiresTap` gate in `tapUntap` /
 *  `tapSourceIntoPayment` server-side. */
export function manaActivationRequiresTap(card: CardInstance): boolean {
    if (hasIntrinsicLandMana(card)) return true;
    return getEffectiveActivatedAbilities(
        card as unknown as CardInstanceState
    ).some(({ ability: a }) => !a.useStack && a.cost.tap === true);
}

/** Returns true if the target requirement includes permanents (not player-only). */
export function wantsPermanentTarget(
    targetType: string | string[] | undefined
): boolean {
    if (!targetType) return false;
    const types = Array.isArray(targetType) ? targetType : [targetType];
    return types.some((t) => t !== "player");
}

/** True if the target requirement can target a player (CR 115.1a). Mirrors
 *  {@link wantsPermanentTarget}: handles both the scalar `"player"` and the
 *  array form (e.g. Lava Spike's `["player", "Planeswalker"]`), plus `"any"`
 *  (CR 115.4 "any target"). Used to mark a player face as clickable during
 *  targeting — a raw `targetType === "player"` misses the array form. */
export function wantsPlayerTarget(
    targetType: string | string[] | undefined
): boolean {
    if (!targetType) return false;
    const types = Array.isArray(targetType) ? targetType : [targetType];
    return types.includes("player") || types.includes("any");
}

/** Client-side mirror of the backend's matchesPermanentFilter. Returns true
 *  if the permanent matches every constraint in the filter (AND semantics).
 *  Used by the mid-resolution choice UI to highlight legal picks.
 *
 *  Must stay in sync with `matchesPermanentFilter` in `convex/cards/filters.ts`
 *  (the source of truth, `PermanentFilter`) — a field present there but
 *  missing here fails OPEN (matches every permanent) rather than closed, the
 *  exact shape of the `excludeSubtypes` gap fixed in issue #1938's fixup (the
 *  Planeshift Lair cycle's "non-Lair land" return-leg filter silently matched
 *  every land, Lairs included, because this mirror had no `excludeSubtypes`
 *  branch). See the `matchesPermanentFilter (client mirror parity guard —
 *  issue #1938 fixup)` describe block in `card-utils.test.ts`: it diffs this
 *  mirror against the real engine matcher one field at a time, and is the
 *  place to add a case when a new field lands on either side. */
export interface ClientPermanentFilter {
    types?: string | string[];
    /** Exclude permanents whose `types` include any of these (CR 205) — the
     *  negative of `types`. Mirrors `PermanentFilter.excludeTypes`. */
    excludeTypes?: string | string[];
    /** Match permanents whose `types` include EVERY one of these ("land
     *  creatures"). Mirrors `PermanentFilter.requireTypes`. */
    requireTypes?: string | string[];
    subtypes?: string | string[];
    /** Exclude permanents whose `subtypes` include any of these (CR 205.3i /
     *  205.3i) — the negative of `subtypes`. Mirrors
     *  `PermanentFilter.excludeSubtypes`, e.g. the Planeshift Lair cycle's
     *  "non-Lair land" return-leg cost filter (issue #1938). */
    excludeSubtypes?: string | string[];
    /** Exclude permanents that have ANY of these supertypes (CR 205.4a) — the
     *  negative of `supertypes` (this mirror has no POSITIVE `supertypes`
     *  field — no shipped choice picker needs it yet). Read LIVE
     *  (`liveSupertypesOf`), the server's own authority, so a copy effect's
     *  "except he's legendary" clause and a snow mutation are both seen.
     *  Mirrors `PermanentFilter.excludeSupertypes`. */
    excludeSupertypes?: string | string[];
    requireAbility?: string;
    excludeAbility?: string;
    colors?: string | string[];
    tapped?: boolean;
    /** CR 702.171b — mirrors `PermanentFilter.saddled`. */
    saddled?: boolean;
    /** CR 702.185a — mirrors `PermanentFilter.warped`. */
    warped?: boolean;
    /** OR ACROSS filter dimensions (issue #897) — mirrors
     *  `PermanentFilter.any` (`convex/cards/filters.ts`). A non-empty array
     *  of full clauses of this same shape; the permanent matches if it
     *  matches AT LEAST ONE clause, ANDed with every other top-level field
     *  present alongside `any`. Without this branch a filter carrying ONLY
     *  `any` collapses to all-fields-undefined and fails OPEN (highlights
     *  every permanent as a legal pick). */
    any?: ClientPermanentFilter[];
    /** Exclude these instance ids from the match set (CR 109.2 "another") —
     *  mirrors `PermanentFilter.excludeInstanceIds`. This is how an effect
     *  says "another creature you control" / "a permanent other than ~":
     *  the interpreter's `toPermanentFilter` turns an `EffectCardFilter`'s
     *  `excludeSource` into this field, carrying the SOURCE's own instance id
     *  (Gut, True Soul Zealot's "sacrifice another creature or an artifact",
     *  issue #2373). Without this branch the mirror fails OPEN and rings the
     *  source itself as a legal pick; clicking it throws "Card does not match
     *  the required filter" server-side. Typed `ReadonlyArray` to match the
     *  engine field exactly — the wire `PendingChoice.filter` IS a
     *  `PermanentFilter` and is passed here unchanged. */
    excludeInstanceIds?: ReadonlyArray<string>;
    /** Restrict the match set to exactly these instance ids — mirrors
     *  `PermanentFilter.instanceIds`, the positive twin of the field above.
     *  Same fail-OPEN shape when unmirrored, and it was ALSO already
     *  reachable: the per-permanent optional-untap prompt
     *  (`convex/gre/phases.ts`, `kind: "untap-pick"`, ATQ cluster E "you may
     *  choose not to untap this") emits a battlefield choice scoped by
     *  `filter: { instanceIds: [card.id] }` with no `candidateIds`
     *  allow-list — so before this branch existed the mirror ringed EVERY
     *  tapped permanent instead of the one the prompt is about. */
    instanceIds?: ReadonlyArray<string>;
    /** "another <filter>" with the source id deferred to match time (CR 109.2,
     *  issue #2367) — mirrors `PermanentFilter.excludeSource`, the flag a
     *  static card-definition filter uses when it has no instance id to write
     *  into `excludeInstanceIds`.
     *
     *  This mirror ALWAYS fails closed on it, because it has no
     *  `FilterMatchContext` and therefore no source id to compare against. That
     *  is not a gap: every filter that reaches a client picker has already been
     *  LOWERED to a concrete `excludeInstanceIds` entry by
     *  `resolveExcludeSource` at the point the requirement was built
     *  (`buildActivationSacrificeSelection`, `convex/gre/activationCostPicks.ts`),
     *  which is the branch above. A raw `excludeSource` arriving here therefore
     *  means the server forgot to lower it — and refusing to highlight anything
     *  is the safe answer, exactly as `controlledSinceTurnStart` does without a
     *  `turnState`. Declaring the field is what makes that TRUE: without a
     *  branch the mirror would fail OPEN and ring the source itself as a legal
     *  sacrifice (the `excludeSubtypes` shape of issue #1938). */
    excludeSource?: boolean;
    /** "Sacrifice enchanted creature" with the host deferred to match time —
     *  mirrors `PermanentFilter.hostOfSource`. Same discipline as
     *  `excludeSource` above: this mirror has no `FilterMatchContext`, so it
     *  ALWAYS fails closed on it; the working client path is the LOWERED filter
     *  (`resolveHostOfSource` bakes the host into `instanceIds` at
     *  `buildActivationSacrificeSelection`), which the `instanceIds` branch
     *  already mirrors. */
    hostOfSource?: boolean;
    /** "…that they controlled since the beginning of the turn" (Keldon
     *  Twilight, PLS). Mirrors `PermanentFilter.controlledSinceTurnStart`.
     *  Answering it needs the two turn-scoped `GameState` fields, so callers
     *  must pass `turnState` — without it this branch fails CLOSED (the filter
     *  is a restriction, so refusing to highlight is the safe direction: the
     *  server would reject the pick anyway). */
    controlledSinceTurnStart?: boolean;
}

export function matchesPermanentFilter(
    card: CardInstance,
    filter: ClientPermanentFilter,
    /** Projected `{ turn, controlChangedThisTurn }` — required only by the
     *  `controlledSinceTurnStart` clause. Both fields cross the wire verbatim.
     *  `turn` here is the ENGINE turn (`GameState.turn`, forwarded as
     *  `useGameContext().engineTurn`), the same scale `enteredOnTurn` is
     *  stamped from — NOT the board's display counter
     *  (`activePlayer.turnsTaken`), which is roughly half of it and would
     *  exclude candidates the server accepts (issue #1944 review fixup). */
    turnState?: ControlContinuityView
): boolean {
    if (filter.types !== undefined) {
        const types = Array.isArray(filter.types)
            ? filter.types
            : [filter.types];
        const cardTypes = card.types ?? [];
        if (!types.some((t) => cardTypes.includes(t))) return false;
    }
    if (filter.excludeTypes !== undefined) {
        const excluded = Array.isArray(filter.excludeTypes)
            ? filter.excludeTypes
            : [filter.excludeTypes];
        const cardTypes = card.types ?? [];
        if (excluded.some((t) => cardTypes.includes(t))) return false;
    }
    if (filter.requireTypes !== undefined) {
        const required = Array.isArray(filter.requireTypes)
            ? filter.requireTypes
            : [filter.requireTypes];
        const cardTypes = card.types ?? [];
        if (!required.every((t) => cardTypes.includes(t))) return false;
    }
    if (filter.subtypes !== undefined) {
        const subs = Array.isArray(filter.subtypes)
            ? filter.subtypes
            : [filter.subtypes];
        const cardSubs = card.subtypes ?? [];
        if (!subs.some((s) => cardSubs.includes(s))) return false;
    }
    if (filter.excludeSubtypes !== undefined) {
        const excluded = Array.isArray(filter.excludeSubtypes)
            ? filter.excludeSubtypes
            : [filter.excludeSubtypes];
        const cardSubs = card.subtypes ?? [];
        if (excluded.some((s) => cardSubs.includes(s))) return false;
    }
    if (filter.excludeSupertypes !== undefined) {
        const excluded = Array.isArray(filter.excludeSupertypes)
            ? filter.excludeSupertypes
            : [filter.excludeSupertypes];
        const cardSupertypes = liveSupertypesOf(card);
        if (excluded.some((s) => cardSupertypes.includes(s))) return false;
    }
    // CR 702.11e — looking for hexproof finds "hexproof from [quality]",
    // exactly as the server filter does.
    const abilities = card.staticAbilities ?? [];
    if (
        filter.requireAbility !== undefined &&
        !hasKeywordAbility(abilities, filter.requireAbility)
    ) {
        return false;
    }
    if (
        filter.excludeAbility !== undefined &&
        hasKeywordAbility(abilities, filter.excludeAbility)
    ) {
        return false;
    }
    if (
        filter.tapped !== undefined &&
        (card.isTapped === true) !== filter.tapped
    ) {
        return false;
    }
    // CR 702.171b — the saddled designation, mirroring `matchesPermanentFilter`.
    if (
        filter.saddled !== undefined &&
        (card.saddled === true) !== filter.saddled
    ) {
        return false;
    }
    // CR 702.185a — "was cast for its warp cost", likewise.
    if (
        filter.warped !== undefined &&
        (card.warped === true) !== filter.warped
    ) {
        return false;
    }
    if (filter.colors !== undefined) {
        // CR 202.2 / 613.1d — the server's own effective-colour derivation,
        // imported rather than re-implemented (`cards/effectiveColors.ts`):
        // layer-5 `colorOverride` SETS, `grantedColors` UNION. `grantedColors`
        // DOES cross the wire (`slimCard` only strips `card`/`knownTo`), so a
        // Goblin turned black by Dralnu's Crusade matches a "black creature"
        // filter here exactly as it does server-side.
        const cardColors = getEffectiveColors(card as unknown as PermanentView);
        const wanted = Array.isArray(filter.colors)
            ? filter.colors
            : [filter.colors];
        if (!wanted.some((c) => cardColors.includes(c as Color))) {
            return false;
        }
    }
    // CR 109.2 — instance-id scoping, the same two checks the engine matcher
    // runs (`convex/cards/filters.ts`). `excludeInstanceIds` is what carries
    // an effect's "another" clause to the client (`excludeSource` →
    // `toPermanentFilter` → the wire `PendingChoice.filter`, issue #2373);
    // without it the mirror rings the effect's own source as a legal pick.
    if (
        filter.excludeInstanceIds !== undefined &&
        filter.excludeInstanceIds.includes(card.id)
    ) {
        return false;
    }
    if (
        filter.instanceIds !== undefined &&
        !filter.instanceIds.includes(card.id)
    ) {
        return false;
    }
    // CR 109.2 — "another <filter>" (issue #2367). This mirror carries no
    // source id, so the only honest answer is CLOSED; see the field's own doc
    // comment on `ClientPermanentFilter` for why an unlowered `excludeSource`
    // reaching here is a server bug and not a case to fail open on.
    if (filter.excludeSource === true) return false;
    // Same reasoning for the source's host (`hostOfSource`): unlowered = closed.
    if (filter.hostOfSource === true) return false;
    // "…that they controlled since the beginning of the turn" — delegated to
    // the ONE engine authority (`hasControlledSinceTurnStart`) rather than
    // re-derived here, so the board highlight and the server's pending-choice
    // submit validation can never disagree. No `turnState` → fail closed.
    if (filter.controlledSinceTurnStart !== undefined) {
        const held = turnState
            ? hasControlledSinceTurnStart(turnState, card)
            : false;
        if (filter.controlledSinceTurnStart !== held) return false;
    }
    // issue #897 — OR ACROSS filter dimensions. Every other field above is
    // ANDed; `any` is the one disjunctive clause list this filter supports.
    // Recurses through this same matcher (each clause is a full AND-of-fields
    // filter). A filter carrying ONLY `any` must NOT fail open (match
    // everything) — this check is what enforces that.
    if (
        filter.any !== undefined &&
        !filter.any.some((clause) =>
            matchesPermanentFilter(card, clause, turnState)
        )
    ) {
        return false;
    }
    return true;
}

/** Returns true if a card on the battlefield matches the pending target requirement. */
export function matchesTargetRequirement(
    card: CardInstance,
    targetType: string | string[]
): boolean {
    const types = Array.isArray(targetType) ? targetType : [targetType];
    const cardTypes = card.types ?? [];
    // "spell-or-permanent" matches ANY permanent on the battlefield
    if (types.includes("spell-or-permanent")) return true;
    // CR 115.4 / 120.3: "any target" only matches damageable permanents
    // (creatures, planeswalkers, battles) — never lands, artifacts, enchantments.
    if (types.includes("any")) {
        return DAMAGEABLE_PERMANENT_TYPES.some((t) => cardTypes.includes(t));
    }
    return types.some((t) => cardTypes.includes(t as never));
}

/** Target-requirement `type` values that do NOT name a battlefield permanent,
 *  so {@link hasBattlefieldTargetCandidate} cannot judge them and fails open. */
const NON_PERMANENT_TARGET_TYPES = new Set([
    "player",
    "spell",
    "spell-or-permanent",
    "card",
]);

/**
 * CR 602.2b / 601.2c — is there at least ONE permanent on the board that could
 * be this requirement's target?
 *
 * An activated ability that targets and has NO legal target can't be activated
 * at all (CR 602.2b), so offering it in the tap/context menu is offering a move
 * the server will reject — the Equipment whose Equip is listed with no creature
 * anywhere on the battlefield. This is the client hint that hides it.
 *
 * Deliberately CONSERVATIVE — it only judges what the wire view can see
 * cheaply, and every branch it can't judge FAILS OPEN (returns true) so the
 * gate never hides a legal ability:
 *  - a requirement in a non-battlefield zone (graveyard), or whose type names a
 *    player / spell / any card, is not judged;
 *  - only `type`, `subtypeFilter`, `excludeSupertypes`, `controller`,
 *    `controlledSinceTurnStart` and the self-exclusion are applied — the finer
 *    filters (power/toughness, colour, protection, shroud, intrinsic per-card
 *    filters) are the server's,
 *    whose `getLegalTargets` / `selectTarget` remain the single authority.
 * So a "no candidates" answer is reliable; a "has candidates" answer only means
 * the ability is worth offering.
 */
/** CR 701.3 — the ability's whole effect is attaching its source to its
 *  first target (Equip, Reconfigure's attach half). Attaching to the object
 *  the source is already attached to does nothing (CR 701.3b). */
export function isAttachSourceToTargetAbility(
    ability: Pick<ActivatedAbility, "effects">
): boolean {
    const effects = ability.effects;
    if (effects === undefined || effects.length !== 1) return false;
    const [op] = effects;
    return (
        op.op === "attach" &&
        op.attachment === undefined &&
        typeof op.target === "object" &&
        "target" in op.target &&
        op.target.target === 0
    );
}

/** The minimum number of targets `requirement.count` demands (CR 601.2c) —
 *  the client-side mirror of `game.ts`'s own `minTargetCount`, widened to
 *  also accept the literal `"X"` count form (a `TargetRequirement.count` this
 *  function's caller may see before `chosenX` is known, unlike the cast-commit
 *  path `game.ts`'s helper serves). No chosen-X value is threaded into this
 *  UI-hint gate, so `"X"` resolves to `1` — a conservative floor (an
 *  affordability HINT undercounting a genuinely larger X only risks a false
 *  "unaffordable" READ if X ends up 0, which the server's own `hasEnoughLegalTargets`
 *  gate has final say over regardless). */
function minTargetCountHint(count: TargetRequirement["count"]): number {
    if (count === "X") return 1;
    return typeof count === "number" ? count : count.min;
}

export function hasBattlefieldTargetCandidate(
    requirement: TargetRequirement,
    source: CardInstance,
    stateView: TriggerStateView | undefined,
    /** A permanent that is a legal target but not a USEFUL one: the host an
     *  attach-to-target ability's source is already attached to (CR 701.3b,
     *  issue #10468). It does not count as a candidate. */
    uselessCandidateId?: string
): boolean {
    // No view to judge against — fail open (the caller may be a test or a
    // surface without player state).
    if (!stateView || stateView.players.length === 0) return true;
    if (requirement.zone !== undefined && requirement.zone !== "battlefield") {
        return true;
    }
    const types = Array.isArray(requirement.type)
        ? requirement.type
        : [requirement.type];
    if (types.some((t) => NON_PERMANENT_TARGET_TYPES.has(t))) return true;
    const activePlayerId = stateView.activePlayerId ?? source.controllerId;
    // The two judged filter dimensions run through the SAME registry
    // (`checkPermanentTargetFilters`, ADR 0068) `getLegalTargets` and
    // `selectTarget` already share — no bespoke client mirror (issue #1697).
    const ctx: TargetFilterCtx = {
        state: {
            activePlayerId,
            players: stateView.players,
        } as unknown as GameState,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        chooserId: source.controllerId,
        activePlayerId,
    };
    const values: PermanentFilterValues = {
        controller: requirement.controller,
        owner: requirement.owner,
        subtypeFilter: shorthandArray(requirement.subtypeFilter),
        typeOrSubtypeFilter: requirement.typeOrSubtypeFilter,
    };
    // CR 602.2b (issue #1951 review round 3, MINOR 8) — a `count >= 2`
    // ability (Sorrow's Path / General Jarkeld's swap-blockers, Garruk
    // Wildspeaker's "+1: Untap two target lands") needs at LEAST that many
    // legal candidates, not merely one: the old "return true on the first
    // hit" check let the tap menu offer the ability with a single legal
    // blocking creature, and `activateAbilityOnState`'s own matching
    // `minTargetCount` rejection (`convex/gre/activation.ts`) then threw "Not enough
    // legal targets" the moment the player tried it — a dead menu entry, the
    // exact symptom this gate exists to prevent for every other cost shape.
    const required = minTargetCountHint(requirement.count);
    // A zero-minimum requirement (an open "up to N" divide-as-you-choose
    // range, e.g. Fire Covenant/Meteor Shower with X = 0) needs no candidate
    // at all — CR 601.2d, there is nothing to divide.
    if (required <= 0) return true;
    const excludedSupertypes = shorthandArray(requirement.excludeSupertypes);
    let matchCount = 0;
    for (const player of stateView.players) {
        for (const permanent of player.battlefield) {
            if (
                requirement.excludeSource === true &&
                permanent.id === source.id
            ) {
                continue;
            }
            if (
                uselessCandidateId !== undefined &&
                permanent.id === uselessCandidateId
            ) {
                continue;
            }
            if (
                !matchesTargetRequirement(
                    permanent as unknown as CardInstance,
                    types
                )
            ) {
                continue;
            }
            if (
                checkPermanentTargetFilters(
                    ctx,
                    permanent as unknown as CardInstanceState,
                    values
                ) !== null
            ) {
                continue;
            }
            // The row carries its LIVE supertypes resolved, not the ledgers the
            // registry's check reads, so the answer is read off the row.
            if (
                excludedSupertypes?.some((t) =>
                    permanent.supertypes?.includes(t)
                )
            ) {
                continue;
            }
            // CR 302.6 / 400.7 (issue #1824) — "target ... the active player
            // has controlled continuously since the beginning of the turn"
            // (Norritt, Arcum's Whistle). Judged HERE rather than through the
            // registry above, unlike every other dimension: the registry's
            // descriptor derives continuity from `enteredOnTurn` +
            // `GameState.turn` + the `controlChangedThisTurn` ledger, and this
            // gate's synthetic state is built from a `TriggerStateView`, which
            // carries none of the three. Routing through the descriptor
            // therefore fails CLOSED, not open: with no `state.turn` the
            // descriptor's `typeof ctx.state.turn !== "number"` branch returns
            // a violation for EVERY permanent, so the ability would never be
            // offered at all (verified empirically in review — the "is
            // OFFERED" test goes red while both "is HIDDEN" tests stay green).
            // `buildTriggerStateView` already pre-derives the answer per
            // permanent through the SAME authority
            // (`hasControlledSinceTurnStart`, `gre/controlContinuity.ts`), so
            // the boolean read here IS the registry's verdict, computed one
            // layer up. Left undefined when that reducer was called without
            // `turnState`, in which case this gate declines to judge —
            // fail-open, like every other dimension it cannot see, so a
            // legal-but-unjudgeable ability stays offered and the server
            // re-validates.
            // Third option, considered and NOT taken: thread `turn` /
            // `controlChangedThisTurn` onto the synthetic state so the
            // descriptor itself could judge, keeping ONE authority at this
            // site too. It is the structurally cleaner shape, but it widens
            // `TriggerStateView` (a wire-adjacent reducer shared by every
            // affordance) for a single filter; the pre-derived boolean already
            // comes from the same authority, so the two agree by construction.
            // Revisit if a second turn-scoped filter needs the same fields.
            if (
                requirement.controlledSinceTurnStart === true &&
                permanent.controlledSinceTurnStart === false
            ) {
                continue;
            }
            matchCount++;
            if (matchCount >= required) return true;
        }
    }
    return false;
}

/** CR 109.1 / 109.3 / 102.1 / 202 / 205 / 601.2c / 613 / 701.26 / 702 — THE
 *  single client-side authority for every PERMANENT-kind target-filter
 *  dimension, delegating to the SAME registry (`checkPermanentTargetFilters`,
 *  `convex/gre/targetFilters.ts`, ADR 0068) `getLegalTargets` (the offered
 *  set) and the `selectTarget` mutation (the accepted set, `convex/game.ts`)
 *  already share. Closes issue #1697 (Karakas: "target legendary creature"):
 *  the client previously only had bespoke per-dimension mirrors (controller,
 *  sameController, excludeTypes/excludeInstanceIds — since deleted, this
 *  registry-backed predicate is their sole replacement) — every OTHER
 *  dimension the registry knows about (`supertypeFilter`, `subtypeFilter`,
 *  `excludeSupertypes`, `excludeSubtypes`, `colorFilter`, `colorFilterAny`,
 *  `excludeColors`, `tappedFilter`, `combatRoleFilter`, `requireAbility`,
 *  `requireAbilityAny`, `excludeAbility`, `powerFilter`, `toughnessFilter`,
 *  `mvFilter`) was silently treated as unfiltered, so the highlight ring
 *  offered every permanent matching the structural `type` alone and
 *  selecting one the server actually rejected (e.g. a non-legendary
 *  creature) threw. A future filter added to the registry is honored here
 *  automatically — no hand-maintained per-dimension mirror to keep in sync.
 *
 *  `pendingTarget` already carries every filter field PRE-LOWERED
 *  (`PendingTarget`, `convex/gre/state.ts`) — the identical
 *  `PermanentFilterValues` shape `selectTarget` builds server-side from the
 *  very same object — so this only FORWARDS those fields, it never
 *  re-derives them from a `TargetRequirement`. `allPlayers`/`activePlayerId`
 *  build a minimal `GameState`-shaped view (the same established pattern as
 *  {@link affordableAltCostsForCard} above): the registry's power/toughness
 *  checks only read `state.players[].battlefield` through the layer system,
 *  which the wire-projected `Player[]` already carries in full. `emblems`
 *  (CR 114, issue #1221) is threaded the same way `effective-stats.ts`
 *  already does for `effectivePower`/`effectiveToughness` — the layer
 *  system's `getEffectivePower`/`getEffectiveToughness` read
 *  `state.emblems ?? []` for owner-scoped `pt-buff` statics (Sorin, Lord of
 *  Innistrad's "Creatures you control get +1/+0" emblem, `convex/gre/layers.ts`);
 *  omitting it from the synthetic state under-computes P/T here and
 *  OVER-filters a `powerFilter`/`toughnessFilter` requirement relative to the
 *  server (a legal target silently reads as unclickable — the inverse of
 *  #1697's symptom). Does NOT check the structural `targetType` (CardType
 *  membership) — {@link matchesTargetRequirement} remains the gate for that,
 *  since `type` is a `StructuralKey` in the registry, not a per-candidate
 *  filter. */
export function matchesPermanentTargetFilters(
    card: CardInstance,
    pendingTarget: PendingTarget,
    allPlayers: ReadonlyArray<Player>,
    activePlayerId: string,
    /** Projected `{ turn, controlChangedThisTurn }` (CR 302.6 / 400.7, issue
     *  #1824) — the two wire fields `PendingTarget.controlledSinceTurnStart`
     *  is evaluated against (Norritt, Arcum's Whistle). REQUIRED, unlike
     *  `toMatchablePermanent`/`buildTriggerStateView`'s optional twin: those
     *  build a VIEW whose unpopulated dimension fails closed by itself,
     *  whereas this function's synthetic `GameState` reaches the registry
     *  directly, so a caller omitting the fields must be a COMPILE error
     *  rather than a silently-narrowed board. Pass `undefined` only when the
     *  engine turn is genuinely unknown (a hand-built test context) — the
     *  filter then fails CLOSED, never open.
     *
     *  `turn` must be the ENGINE turn (`useGameContext().engineTurn` /
     *  `GameState.turn`), never the board's display counter: `enteredOnTurn`
     *  is stamped from the global turn number. */
    turnState: ControlContinuityView | undefined,
    emblems?: ReadonlyArray<EmblemInstance>,
    /** CR 509.1g (issue #4320) — the projected combat's block assignments,
     *  which `PendingTarget.combatPartnerOf` ("target creature blocking or
     *  blocked by {self}", Cromat) is evaluated against. Absent → no creature
     *  is anybody's combat partner, so that filter fails CLOSED. */
    combat?: { blockerAssignments: Record<string, string[]> }
): boolean {
    // CR 601.2c — a permanent already chosen under THIS SAME requirement is
    // never a legal SECOND pick (Magma Burst's kicked "another target", Dust
    // to Dust's "two target artifacts"). Mirrors the server's own exclusion
    // (`isAlreadySelectedTarget`, `getLegalTargets`/`selectTarget`) so an
    // already-picked permanent can't still read as clickable — the inverse
    // of the #1697 symptom this function otherwise guards against.
    if (
        isAlreadySelectedTarget(
            { type: "permanent", id: card.id },
            pendingTarget.selected
        )
    ) {
        return false;
    }
    const siblingControllerId = ((): string | undefined => {
        if (
            !pendingTarget.sameController ||
            pendingTarget.selected.length === 0
        ) {
            return undefined;
        }
        const sibling = pendingTarget.selected.find(
            (t) => t.type === "permanent"
        );
        if (!sibling) return undefined;
        for (const p of allPlayers) {
            const found = p.battlefield.find((c) => c.id === sibling.id);
            if (found) return found.controllerId;
        }
        return undefined;
    })();

    const state = {
        activePlayerId,
        players: allPlayers,
        // CR 114 (issue #1221) — command-zone emblems (Sorin, Lord of
        // Innistrad's anthem). See the doc comment above: without this, a
        // `powerFilter`/`toughnessFilter` check over-filters relative to the
        // server.
        emblems,
        // CR 119.3 / 611.3a — an "as long as you gained life this turn" buff
        // decides a power filter here exactly as it does on the server.
        ...lifeTallyRecords(allPlayers),
        // CR 509.1g (issue #4320) — read by the `combatPartnerOf` filter.
        combat,
        // CR 302.6 / 400.7 (issue #1824) — the two facts
        // `controlledSinceTurnStart` is evaluated against (Norritt, Arcum's
        // Whistle). Spread rather than assigned so an absent `turnState`
        // leaves `state.turn` UNDEFINED, which the descriptor detects and
        // fails CLOSED on — assigning `turn: undefined` explicitly would read
        // identically, but the spread keeps the "these fields simply aren't
        // here" intent legible.
        ...(turnState ?? {}),
    } as unknown as GameState;
    const ctx: TargetFilterCtx = {
        state,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        chooserId: pendingTarget.playerId,
        activePlayerId,
        siblingControllerId,
        // CR 601.2c — "controlled by different players": the server's own
        // helper, over the viewed battlefields.
        pickedControllerIds: pickedControllerIdsFor(
            state,
            pendingTarget.differentControllers,
            pendingTarget.selected
        ),
    };
    // Derived by iterating `PERMANENT_FILTER_KEYS`, never spelled out field by
    // field: `PermanentFilterValues` is a `Partial<>`, so a hand-written map
    // can drop a carried filter with `tsc` green — the client then highlights a
    // permanent the server rejects, the #1697 symptom re-opened one dimension
    // at a time (issue #1824 review). Same single derivation the server's own
    // accepted-set site uses.
    const values = permanentFilterValuesFromCarrier(pendingTarget);
    // Sound: the wire-projected `CardInstance` is a structural superset of the
    // fields `checkPermanentTargetFilters`/the layer system read off
    // `CardInstanceState` (the same cast pattern `effective-stats.ts`'s
    // `toPermanentView` uses for `PermanentView`).
    return (
        checkPermanentTargetFilters(
            ctx,
            card as unknown as CardInstanceState,
            values
        ) === null
    );
}

/** True if the target requirement can target a spell on the stack (CR 114.1):
 *  the `"spell"` or `"spell-or-permanent"` types. */
export function wantsSpellTarget(
    targetType: string | string[] | undefined
): boolean {
    if (!targetType) return false;
    const types = Array.isArray(targetType) ? targetType : [targetType];
    return types.includes("spell") || types.includes("spell-or-permanent");
}

/** The ONE client-side predicate for "is this stack item clickable as a spell
 *  target" (CR 114.1) — the spell-kind twin of
 *  {@link matchesPermanentTargetFilters}, and built the same way (issue #1734,
 *  the sibling of #1697/#1732).
 *
 *  Every filter dimension delegates to `checkSpellTargetFilters` — the SAME
 *  registry (`convex/gre/targetFilters.ts`, ADR 0068) that `getLegalTargets`
 *  (the offered set) and the `selectTarget` mutation (the accepted set,
 *  `convex/game.ts`) already share — with the forward set produced by
 *  `spellFilterValuesFromCarrier`, which iterates `SPELL_FILTER_KEYS`, the very
 *  list the check loops. A spell filter added to the registry is therefore
 *  honored here automatically: there is no per-dimension client mirror left to
 *  keep in sync, and no `"server-only"` bucket.
 *
 *  This REPLACES nine hand-written mirrors (`matchesSpellTypeFilter`,
 *  `matchesSpellExcludeTypeFilter`, `matchesSpellCreaturePtFilter`,
 *  `matchesSpellSingleTargetingController`, `matchesSpellController`,
 *  `matchesSpellWouldDestroyLand`, `matchesStackObjectFilter`,
 *  `matchesSpellTargetsTypeFilter`, `matchesSpellWasKicked`) plus the
 *  `CLIENT_SPELL_FILTER_COVERAGE` classification map that existed only to make
 *  their incompleteness a compile error. Four divergences the mirrors had
 *  actually accumulated, all closed by construction here:
 *
 *  1. `colorFilter` / `colorFilterAny` / `mvFilter` were classified
 *     `"server-only"` — never checked client-side at all, so Spell Blast's
 *     "counter target spell with mana value X" offered every spell on the
 *     stack and the server refused the click (the #1697 symptom, spell-kind).
 *  2. Four mirrors tested `abilityId || triggeredAbilityId` but NOT
 *     `delayedTriggerId` (CR 603.7a), so a delayed trigger on the stack read as
 *     a legal "spell" target — fail-OPEN.
 *  3. `matchesSpellController`'s `"opponent"` branch required `castById !==
 *     undefined`, where `matchesBattlefieldController` (the shared authority)
 *     only requires a defined CHOOSER — fail-CLOSED for a caster-less item.
 *  4. `matchesSpellWouldDestroyLand` recognised only `def.effect ===
 *     "destroy-target"` and missed the Effect Script branch
 *     (`def.effects?.some((op) => op.op === "destroy")`, ADR 0045) the registry
 *     has, so a DSL land-destruction spell was silently unclickable under
 *     Equinox — fail-CLOSED.
 *
 *  **Wire safety (issue #1732's lesson).** The client sees a PROJECTED state,
 *  so routing a kind through the shared checker over-filters if the checker
 *  reads a field the projection drops. Audited dimension by dimension: the ONLY
 *  thing `slimCard` (`convex/gameProjections.ts`) strips from a stack item is
 *  the fat `card` definition (→ `{ id }`), plus `knownTo`/`castCopySnapshot` which
 *  no filter reads. Every other field the fourteen spell dimensions touch
 *  (`types`, `power`, `toughness`, `castById`, `targets`, `chosenX`,
 *  `kickerPayments`, `abilityId`, `triggeredAbilityId`, `delayedTriggerId`,
 *  `colorOverride`, `grantedColors`) passes through untouched, and the two
 *  dimensions that need definition data (`mvFilter` via `mvOfStackItem`,
 *  `colorFilter`/`colorFilterAny` via `getEffectiveColors`) read `card.id` and
 *  fall back to the bundled card registry — the same registry the server uses. */
export function matchesSpellPendingTarget(
    item: {
        id: string;
        card: { id: string };
        types?: string[];
        abilityId?: string;
        triggeredAbilityId?: string;
        delayedTriggerId?: string;
        power?: number;
        toughness?: number;
        castById?: string;
        chosenX?: number;
        targets?: { type: string; id: string }[];
        kickerPayments?: Record<string, number>;
    },
    pendingTarget: PendingTarget | undefined,
    ctx: {
        playerId: string;
        activePlayerId: string;
        players: { id: string; battlefield: CardInstance[] }[];
    }
): boolean {
    if (!pendingTarget) return true;
    // CR 601.2c — a stack object already chosen under THIS SAME requirement is
    // never a legal SECOND pick. Mirrors the server's own exclusion
    // (`isAlreadySelectedTarget`, applied by `getLegalTargets` to every kind)
    // and `matchesPermanentTargetFilters`' identical guard.
    if (
        isAlreadySelectedTarget(
            { type: "spell", id: item.id },
            pendingTarget.selected
        )
    ) {
        return false;
    }
    // Two spell dimensions scan the board (`spellWouldDestroyLandYouControl`
    // resolves the candidate's chosen land targets, `spellTargetsPermanentFilter`
    // resolves its chosen permanent targets), so the synthetic `GameState`
    // carries the projected players — an empty board would fail both CLOSED.
    const state = {
        activePlayerId: ctx.activePlayerId,
        players: ctx.players,
    } as unknown as GameState;
    const filterCtx: TargetFilterCtx = {
        state,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        chooserId: ctx.playerId,
        activePlayerId: ctx.activePlayerId,
        // CR 115.5 — the trigger choosing targets never lights its own item.
        targetingStackItemId: pendingTargetSelfStackItemId(pendingTarget),
    };
    // `types`/`targets` are non-optional on the engine's `StackItem` (the
    // checks index them directly) but optional on the wire shape callers hand
    // us, so they are normalized rather than cast away.
    const candidate = {
        ...item,
        types: item.types ?? [],
        targets: item.targets ?? [],
    } as unknown as StackItem;
    return (
        checkSpellTargetFilters(
            filterCtx,
            candidate,
            spellFilterValuesFromCarrier(pendingTarget)
        ) === null
    );
}

/** The ONE client-side predicate for "is this player clickable as a target"
 *  (CR 115.4) — the player-kind twin of {@link matchesPermanentTargetFilters}
 *  and {@link matchesSpellPendingTarget} (issue #1734).
 *
 *  Every filter dimension delegates to `checkPlayerTargetFilters` — the SAME
 *  registry (ADR 0068) `getLegalTargets` and `selectTarget` share — with the
 *  forward set produced by `playerFilterValuesFromCarrier`, which iterates
 *  `PLAYER_FILTER_KEYS`, the very list the check loops. It replaces an inline
 *  `playerAttackedThisTurn` clause in `usePlayerInteraction` that reproduced
 *  ONE of the kind's dimensions and simply did not have the other:
 *
 *  - `controller` (CR 109.3 / 115 — Word of Command's "target opponent") was
 *    NEVER checked client-side, so a `controller: "you"` / `"opponent"` /
 *    `"active"` player requirement lit up BOTH nameplates and the server
 *    rejected whichever one the player clicked — the #1697 symptom, player-kind.
 *
 *  The colour gate is not a registry filter but a kind-level exclusion the
 *  server applies at both sites (`getLegalTargets` skips the whole player loop
 *  when a colour filter is set; `selectTarget` throws "Players have no color"),
 *  so it is reproduced here rather than routed — CR 105.2: a player has no
 *  colour, so a colour-filtered requirement can never admit one.
 *
 *  **Wire safety.** Every dimension reads only fields the projection preserves
 *  verbatim: `controller` reads `player.id` (untouched by the `PublicPlayer` /
 *  `FullPlayer` reshape), `playerAttackedThisTurn` reads
 *  `player.battlefield[].hasAttackedThisTurn` and `playerControlsMoreThan`
 *  reads `player.battlefield[].types` — both survive `slimCard`, which only
 *  rewrites `card` → `{ id }`. The `as unknown as PlayerState` cast below is
 *  what makes that a requirement rather than a hope: the projection's own
 *  `CardInstance` declares `types` optional, so the descriptor optional-chains
 *  it and counts a row without it as no match, keeping the fail-CLOSED
 *  property rather than throwing inside a React render.
 *
 *  `allPlayers` (issue #2707) is the one dimension a single candidate cannot
 *  answer alone: `playerControlsMoreThan` is COMPARATIVE, so its check reads
 *  the BASELINE seat's battlefield off `ctx.state.players`. It is threaded in
 *  as a required parameter rather than defaulted, so a new call site cannot
 *  silently omit it — and the descriptor itself fails CLOSED on a baseline it
 *  cannot find, so an omission would narrow the offered set (a nameplate that
 *  does not light) rather than widen it past the server's accepted set. */
export function matchesPlayerTargetFilters(
    player: { id: string; battlefield: ReadonlyArray<CardInstance> },
    pendingTarget: PendingTarget,
    activePlayerId: string,
    allPlayers: ReadonlyArray<{
        id: string;
        battlefield: ReadonlyArray<CardInstance>;
    }>
): boolean {
    // CR 601.2c — a player already chosen under THIS SAME requirement is never
    // a legal second pick (Magma Burst's kicked "another target").
    if (
        isAlreadySelectedTarget(
            { type: "player", id: player.id },
            pendingTarget.selected
        )
    ) {
        return false;
    }
    // CR 105.2 — players have no colour. Mirrors `getLegalTargets`' own gate
    // (`!colorFilter && !colorFilterAny` around the whole player loop) and
    // `selectTarget`'s "Players have no color" throw.
    if (
        pendingTarget.colorFilter !== undefined ||
        pendingTarget.colorFilterAny !== undefined ||
        pendingTarget.colorCountFilter !== undefined
    ) {
        return false;
    }
    const filterCtx: TargetFilterCtx = {
        // The player-kind checks read the CANDIDATE (`player.id`,
        // `player.battlefield`), the chooser/active ids threaded below, and —
        // for the comparative `playerControlsMoreThan` — the BASELINE seat's
        // battlefield, which lives on `state.players`. Nothing else off
        // `state` is touched, so the literal stays a two-field stand-in.
        state: { activePlayerId, players: allPlayers } as unknown as GameState,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        chooserId: pendingTarget.playerId,
        activePlayerId,
    };
    return (
        checkPlayerTargetFilters(
            filterCtx,
            player as unknown as PlayerState,
            playerFilterValuesFromCarrier(pendingTarget)
        ) === null
    );
}

/** Builds a `TriggerStateView` (the shape `canActivate` predicates read,
 *  CR 602.5b) from the viewer-visible players and turn state. Predicates
 *  legitimately inspect `state.players` (a controller's hand size — Library of
 *  Alexandria; any creature on the battlefield — Pestilence) and
 *  `state.activePlayerId` (Nettling Imp's "only during an opponent's turn"),
 *  so feeding them an empty player list made every such ability misjudged as a
 *  UI hint (#436). This re-projects the client `Player[]` into the minimal view
 *  the contract requires; the server's full `GameState` evaluation stays
 *  authoritative. Only fields cards may rely on are surfaced — `hand.length`,
 *  battlefield `types`/`subtypes`/`staticAbilities`, life, ids. */
export function buildTriggerStateView(
    players: ReadonlyArray<
        LayerPlayersInput[number] & {
            life: number;
            /** CR 121.1 — cards drawn this turn, in draw order. Crosses the wire
             *  untouched (`PublicPlayer` omits only the zone arrays), so forwarding
             *  it costs nothing and dropping it would make any client-side
             *  "you've drawn more than one card this turn" predicate permanently
             *  answer no (Proft's Eidetic Memory). */
            drawnThisTurn?: ReadonlyArray<string>;
            /** CR 400.7 — cards that left this player's graveyard this turn. Same
             *  wire-untouched forwarding, same drop symptom (Gau, Feral Youth). */
            leftGraveyardThisTurn?: number;
            /** CR 701.21a — the permanents this player sacrificed this turn.
             *  Same forwarding; dropped, an "Activate only if you've
             *  sacrificed a Food this turn" ability would never be offered. */
            sacrificedThisTurn?: TriggerStateView["players"][number]["sacrificedThisTurn"];
            /** CR 603.6a — the permanents that entered under this player's
             *  control this turn. Same forwarding, same drop symptom (Lilypad
             *  Village's "Activate only if a Bird … entered … this turn"). */
            enteredUnderControlThisTurn?: TriggerStateView["players"][number]["enteredUnderControlThisTurn"];
        }
    >,
    activePlayerId?: string,
    /** Player ids under Abeyance's "can't activate abilities that aren't mana
     *  abilities" lock (CR 602.1, issue #1124) — forwarded from the wire
     *  `GameState.cannotActivateAbilitiesThisTurn` so `getStackAbilities` can
     *  hide the affected controller's non-mana abilities as a UI hint. */
    cannotActivateAbilitiesThisTurn?: ReadonlyArray<string>,
    /** Life gained by each player this turn (CR 119.3 tally, issue #1457) —
     *  forwarded from the wire `GameState.lifeGainedThisTurn` (it survives
     *  `projectPublicState`'s `...state` spread untouched) so a client-side
     *  `canActivate` / condition predicate can answer "if you gained life this
     *  turn" with the SAME number the server's intervening-if reads. Dropping
     *  it here would make any such affordance permanently invisible. */
    lifeGainedThisTurn?: Readonly<Record<string, number>>,
    /** Projected `{ turn, controlChangedThisTurn }` — mirrors
     *  `toMatchablePermanent`'s identical optional param exactly (issue
     *  #1951 review round 3, MAJOR 5). Required only by the two turn-scoped
     *  `PermanentFilter` dimensions (`enteredThisTurn`/
     *  `controlledSinceTurnStart`); omitted, both stay undefined and any
     *  filter using them fails closed (see `TRIGGER_STATE_VIEW_CENSUS`
     *  below). No shipped `sacrificeFilter`/`tapOtherFilter` cost uses
     *  either dimension yet, so no existing caller is required to pass
     *  this — it exists so a FUTURE one can, without another silent gap. */
    turnState?: ControlContinuityView,
    /** CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry,
     *  forwarded from the wire `GameState.continuousEffects`. The battlefield
     *  rows below carry EFFECTIVE P/T, and layer 7's until-boundary
     *  modifications are registry entries since S6, so a caller that omits this
     *  hands the crew/affordability hint a P/T with every pump missing — the
     *  precise hint-vs-server divergence the effective-P/T note below exists to
     *  prevent. Optional to match every other forwarded wire field on this
     *  signature; `TRIGGER_STATE_VIEW_CENSUS` is what keeps it honest. */
    continuousEffects?: readonly ContinuousEffect[],
    /** CR 114 — command-zone emblems, forwarded from the wire
     *  `GameState.emblems`. An emblem anthem (Sorin's +1/+0) lifts a
     *  creature's effective power server-side; omitting this hid Crew N from a
     *  board the server would accept. */
    emblems?: EmblemInstance[],
    /** CR 307.1 / 117.1a (issue #10318) — the wire `GameState.stack` items and
     *  `priorityPlayerId`, the two halves of the sorcery window the phase
     *  and active player do not answer. Omitted, the view carries neither and
     *  the ability menu's sorcery gate fails open on them: a loyalty ability
     *  or "activate only as a sorcery" one is then offered with a spell on the
     *  stack, and the server rejects the click. */
    turnWindow?: {
        stack?: TriggerStateView["stack"];
        priorityPlayerId?: string;
        /** CR 602.5e — `isPaymentInProgress` of the wire state. Omitted, an
         *  "Activate only as an instant" mana ability reads as activatable. */
        paymentInProgress?: boolean;
    },
    /** CR 119.3 — life lost by each player this turn, the wire
     *  `GameState.lifeLostThisTurn`. Omitted, an "Activate only if an opponent
     *  lost life this turn" ability is never offered though the server would
     *  accept it. */
    lifeLostThisTurn?: Readonly<Record<string, number>>
): TriggerStateView {
    // CR 613 — the board-wide layer state, built ONCE per call and shared by
    // every permanent's effective-P/T read below (issue #3190). The
    // `effectivePower`/`effectiveToughness` wrappers each rebuild it from
    // `players`, so calling them per permanent made ONE view build O(N²) on
    // the permanent count — the exact bug class issue #2931 / PR #3189 fixed
    // for the P/T badge, still live here. The primitives are that PR's, reused
    // verbatim: no parallel cache, same inputs as the wrappers (emblems and
    // `continuousEffects`), so the derived P/T is field-for-field theirs.
    const layerState = toLayerState(
        players,
        emblems,
        continuousEffects,
        activePlayerId
    );
    return {
        players: players.map((p) => ({
            id: p.id,
            life: p.life,
            hand: { length: p.hand.length },
            // CR 121.1 / 400.7 — the two per-turn player tallies a CR 603.4
            // intervening-if reads; forwarded verbatim so a client-side
            // predicate sees the SAME numbers the server's check does.
            ...(p.drawnThisTurn ? { drawnThisTurn: p.drawnThisTurn } : {}),
            ...(p.leftGraveyardThisTurn !== undefined
                ? { leftGraveyardThisTurn: p.leftGraveyardThisTurn }
                : {}),
            ...(p.sacrificedThisTurn !== undefined
                ? { sacrificedThisTurn: p.sacrificedThisTurn }
                : {}),
            ...(p.enteredUnderControlThisTurn !== undefined
                ? { enteredUnderControlThisTurn: p.enteredUnderControlThisTurn }
                : {}),
            // CR 702.179b — the player's speed, read by an ability behind
            // "Max speed —" (CR 702.178a, `activationPreconditionViolation`).
            // Dropped, every such ability would read as no speed and never be
            // offered, though the server accepts it.
            ...(p.speed !== undefined ? { speed: p.speed } : {}),
            graveyard: (p.graveyard ?? []).map((c) =>
                triggerViewGraveyardCard(c as unknown as CardInstanceState)
            ),
            battlefield: p.battlefield.map((c) => {
                // ONE projection per permanent, read by both P/T lookups
                // below — `toPermanentView` spreads the whole instance, so
                // calling it per lookup allocated a second copy of every card
                // on the board for nothing (issue #3190).
                const permanentView = toPermanentView(c);
                return {
                    ...triggerViewPermanent(c as unknown as CardInstanceState, {
                        // Same computation as the server's, via the shared
                        // client-side layer projection.
                        power: getEffectivePower(layerState, permanentView),
                        toughness: getEffectiveToughness(
                            layerState,
                            permanentView
                        ),
                    }),
                    // CR 400.7 / Keldon Twilight-style continuity filters. Only
                    // meaningful with `turnState` (mirrors `toMatchablePermanent`
                    // exactly); omitted, both stay undefined — fail-closed, same
                    // as every other unsupplied filter dimension here.
                    ...(turnState
                        ? {
                              enteredThisTurn:
                                  c.enteredOnTurn === turnState.turn,
                              controlledSinceTurnStart:
                                  hasControlledSinceTurnStart(turnState, c),
                          }
                        : {}),
                };
            }),
        })),
        activePlayerId,
        // CR 400.7 — the engine turn an "entered this turn" gate compares a
        // permanent's `enteredOnTurn` against (`sourceEnteredThisTurn`);
        // absent without `turnState`, and that gate then fails closed.
        ...(turnState?.turn !== undefined ? { turn: turnState.turn } : {}),
        cannotActivateAbilitiesThisTurn,
        lifeGainedThisTurn,
        lifeLostThisTurn,
        ptIsEffective: true,
        ...(turnWindow?.stack !== undefined ? { stack: turnWindow.stack } : {}),
        ...(turnWindow?.priorityPlayerId !== undefined
            ? { priorityPlayerId: turnWindow.priorityPlayerId }
            : {}),
        ...(turnWindow?.paymentInProgress
            ? { paymentInProgress: true as const }
            : {}),
    };
}

/** The alternative casting costs (CR 118.9) the caster can currently AFFORD for
 *  a hand card — the cast-availability CONDITION holds ("not your turn", "you
 *  control a Swamp") AND the cost is payable from the viewer-visible
 *  board/hand/life. The cast-option picker offers ONLY these: an unaffordable or
 *  condition-failing alternative (Force of Negation / Force of Vigor pitched on
 *  your own turn, Mine Collapse pitched on the opponent's turn, Snuff Out's "Pay
 *  4 life" without a Swamp) is filtered out so clicking it never throws a hard
 *  `announceCast` rejection ("Can't pay the alternative cost"). Delegates to the
 *  server predicate `castOptionAlternativeCosts` — the same authority the
 *  mutation enforces — so the UI and the GRE can never disagree (no duplicated
 *  condition logic client-side). The projected `Player`/`CardInstance` shapes
 *  carry every field the predicate reads (`activePlayerId`, battlefield
 *  `types`/`subtypes`/`colorOverride`, own-hand `card.id`, `life`), so it
 *  evaluates correctly against the wire projection. `lifeLostThisTurn` is the
 *  wire `GameState` tally a CR 702.137a Spectacle condition ("if an opponent
 *  lost life this turn") reads; omitted, no player has lost life. */
export function affordableAltCostsForCard(
    card: CardInstance,
    casterId: string,
    players: ReadonlyArray<Player>,
    activePlayerId: string,
    lifeLostThisTurn?: Record<string, number>
): AlternativeCost[] {
    const caster = players.find((p) => p.id === casterId);
    if (!caster) return [];
    const state = {
        activePlayerId,
        players,
        lifeLostThisTurn,
    } as unknown as GameState;
    // CR 118.9 — "a cost … applied to it from another effect": the union
    // authority also folds in every board `cast-permission` static's free cast
    // (Aluren), which is why this reads `castOptionAlternativeCosts` and not
    // `affordableAlternativeCosts` directly. Both battlefields survive the wire
    // projection, so the client evaluates the identical predicate the mutation
    // enforces (ADR 0074).
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    // CR 118.9d / 601.2f — a permanent leg is owed on top of the cast's own
    // sacrifices (Drought's tax), from distinct permanents.
    // CR 118.9 / 118.9a (issue #12195) — a graveyard cast that pays "its mana
    // cost" (retrace, jump-start, a permission) keeps the card's OWN
    // alternative costs; one that IS an alternative cost (flashback, escape,
    // harmonize, a waiver) does not. The projection says which
    // (`ownAlternativeCostsClosed`, from the server's mechanism authority);
    // the board's free-cast permissions and a face choice stay either way.
    const ownClosed =
        card.zone === "graveyard" && card.ownAlternativeCostsClosed === true;
    const options = castOptionAlternativeCosts(
        state,
        caster as unknown as PlayerState,
        card as unknown as CardInstanceState,
        card.zone === "graveyard" ? "graveyard" : "hand"
    )
        // CR 601.3e — a graveyard permission covers some faces and not others;
        // the projection names the ones it refuses.
        .filter((alt) => !card.castOptionsRefused?.includes(alt.id))
        .filter(
            (alt) =>
                !ownClosed ||
                isCastPermissionAltCostId(alt.id) ||
                isFaceChoiceCastId(def ?? undefined, alt.id)
        )
        .filter(
            (alt) =>
                !def ||
                canPayAlternativeCostAlongsideCastSacrifices(
                    state,
                    caster as unknown as PlayerState,
                    card as unknown as CardInstanceState,
                    def,
                    alt
                )
        );
    // CR 601.3e (issue #7526) — off the top of the library each option is its
    // own announcement, licensed (or not) by the grant covering ITS subject:
    // Garruk's Horde casts Giant Killer but not Chop Down. The same predicate
    // the legality gate and the Bot ask, so no row is a click `announceCast`
    // refuses. CR 119.4 (issue #7570) — per announcement, its own life too.
    if (card.zone !== "library") return options;
    return options.filter(
        (alt) =>
            libraryTopAnnouncementChoices(
                state,
                caster as unknown as PlayerState,
                card as unknown as CardInstanceState,
                alt.id
            ).length > 0
    );
}

/** CR 601.2b — the picker row for one permission route of a cast from exile. */
export function exileRouteRowLabel(
    route: ExileCastRouteView,
    card: Pick<CardInstance, "foretold">
): string {
    if (route.price === "free") return "Cast without paying its mana cost";
    if (route.price === "printed") return "Pay mana cost";
    if (route.price === "life") return "Pay life equal to its mana value";
    return card.foretold ? "Pay its foretell cost" : "Pay its alternative cost";
}

/** CR 107.3b — true when no permission route of this cast from exile includes
 *  an {X}: the only legal choice is 0, so there is no value to collect. */
export function exileRouteLocksX(
    choice: ExileCastRouteChoice | undefined
): boolean {
    return (
        choice !== undefined &&
        choice.xLocked &&
        (choice.declined === undefined || choice.declined.xLocked)
    );
}

/** CR 107.3b — the X a picked exile route announces. The stepper runs before
 *  the picker, so a value collected for the route that pays X is dropped when
 *  the caster then picks the route that does not. Any other pick is untouched. */
export function exileRouteChosenX(
    choice: ExileCastRouteChoice | undefined,
    altCostId: string | undefined,
    declined: true | undefined,
    chosenX: number | undefined
): number | undefined {
    if (choice === undefined || altCostId !== undefined) return chosenX;
    const route = declined ? choice.declined : choice;
    return route?.xLocked ? undefined : chosenX;
}

/** CR 601.3 / 601.2b — the `viaGraveyardPermission` a graveyard cast of
 *  `card` announces when the caster is not asked: `true` when the card's own
 *  cast is unavailable and only the charging permission's is open, else
 *  `undefined` (the card's own mechanism). */
export function announceGraveyardPermission(
    card: Pick<CardInstance, "castPermissionChoice">
): true | undefined {
    return card.castPermissionChoice?.ownCastUnavailable ? true : undefined;
}

/** CR 601.3 / 601.2b — the picker rows of a graveyard card whose own cast and
 *  a charging graveyard permission's cast are both open: the own row first,
 *  then the permission's, named by what it charges. */
export function graveyardPermissionChoiceRowLabels(
    card: Pick<CardInstance, "castPermissionChoice" | "castKind">
): { own: string; permission: string } | undefined {
    const choice = card.castPermissionChoice;
    if (!choice || choice.ownCastUnavailable) return undefined;
    return {
        own:
            card.castKind === "retrace"
                ? "Retrace: discard a land card"
                : "Cast it with its own permission",
        permission: choice.forage
            ? "Cast it by foraging"
            : `Cast it by paying ${choice.additionalLife ?? 0} life`,
    };
}

/** One way to pay an announcement off the top of the library: `decline` is the
 *  `declineManaCostReplacement` it announces, `paysLife` whether it pays life
 *  instead of mana (Bolas's Citadel). */
export type LibraryTopCastChoice = { decline?: true; paysLife: boolean };

/** CR 601.2b / 118.9 / 119.4 (issue #7570) — the picker rows the announcement
 *  `altCostId` of `card` owes: one per legal `libraryTopAnnouncementChoices`
 *  value, so Petty Theft under Bolas's Citadel beside a grant keeping its mana
 *  cost offers life and mana, and below its life only mana. Outside the library
 *  an announcement is one plain row. */
export function libraryTopCastChoices(
    card: CardInstance,
    casterId: string,
    players: ReadonlyArray<Player>,
    activePlayerId: string,
    altCostId: string
): LibraryTopCastChoice[] {
    const caster = players.find((p) => p.id === casterId);
    if (!caster || card.zone !== "library") return [{ paysLife: false }];
    const state = { activePlayerId, players } as unknown as GameState;
    const player = caster as unknown as PlayerState;
    const instance = card as unknown as CardInstanceState;
    return libraryTopAnnouncementChoices(
        state,
        player,
        instance,
        altCostId
    ).map((decline) => ({
        ...(decline ? { decline } : {}),
        paysLife:
            libraryTopCastGrant(state, player, instance, altCostId, decline)
                ?.manaCostReplacement !== undefined,
    }));
}

/** CR 702.33a — the card's Kickers whose NON-MANA legs the caster can actually
 *  pay right now (enough matching permanents to sacrifice/return, enough life,
 *  enough matching cards in hand). Mirrors `affordableAltCostsForCard` exactly:
 *  the wire-projected client view is handed to the SERVER's own
 *  `canPayKickerLegs` (`convex/gre/kicker.ts`), so the cast-cost dialog offers
 *  precisely the Kickers `announceCast` would accept and the two can never
 *  disagree (ADR 0074 — shared module, server authority; ADR 0079).
 *
 *  MANA legs are deliberately NOT priced here: a Kicker's mana folds into the
 *  spell's total and is paid by the ordinary deferred-payment path, so a caster
 *  with an empty pool may still legally announce a kicked cast and then tap for
 *  it. Gating on mana would hide the toggle for every kicked cast made from
 *  untapped lands. */
export function affordableKickersForCard(
    card: CardInstance,
    casterId: string,
    players: ReadonlyArray<Player>,
    activePlayerId: string
): KickerCost[] {
    const printed = tryGetDefinition(card.card.id);
    const caster = players.find((p) => p.id === casterId);
    if (!printed || !caster) return [];
    // CR 702.47a (issue #2394) — the same splice seam the mutation uses: the
    // cost entries this dialog offers are the printed Kickers PLUS one
    // synthesized entry per splice-eligible card in the caster's hand. Sharing
    // `spliceAugmentedDefinition` rather than re-deriving the option list here
    // is what keeps the toggle the dialog renders identical to the one
    // `announceCast` would accept (ADR 0074 — shared module, server authority).
    // The viewer's own hand survives the wire projection with real card ids, so
    // the client can enumerate its own reveals; an opponent's cannot, which is
    // exactly right — the dialog only ever prices the viewer's own cast.
    const def = spliceAugmentedDefinition(
        printed,
        caster as unknown as PlayerState,
        card.id
    );
    const kickers = def.kickers;
    if (!kickers || kickers.length === 0) return [];
    const state = {
        activePlayerId,
        players,
    } as unknown as GameState;
    // CR 702.120a (issue #2267) — an escalate entry is not a toggle: its count
    // follows the modes the caster ticks, written by the server.
    const view = { activePlayerId, players } as unknown as TriggerStateView;
    return kickers.filter(isCasterChosenCostEntry).filter((k) => {
        // CR 702.47b — "You can't choose to use a splice ability if you can't
        // make the required choices (targets, etc.)": a revealed card's target
        // group joins the spell's announcement (CR 702.47d), so a toggle whose
        // group has no candidate on the board is hidden. The same fail-open
        // hint the mode picker reads; `announceCast` refuses the rest.
        const splicedReq = k.splicedCardId
            ? tryGetDefinition(k.splicedCardId)?.targetRequirement
            : undefined;
        if (
            splicedReq &&
            !hasBattlefieldTargetCandidate(splicedReq, card, view)
        ) {
            return false;
        }
        const single = { ...def, kickers: [k] } as CardDefinition;
        const payment = { [k.id]: 1 };
        return (
            canPayKickerLegs(
                state,
                caster as unknown as PlayerState,
                single,
                payment,
                card.id,
                card as unknown as CardInstanceState
            ) &&
            // CR 601.2f — the leg is owed on top of the cast's own
            // sacrifices (Drought's tax), from distinct permanents.
            canPayKickerAlongsideCastSacrifices(
                state,
                caster as unknown as PlayerState,
                card as unknown as CardInstanceState,
                single,
                undefined,
                payment
            )
        );
    });
}

/** CR 702.120a / 601.2h (issue #2267) — the most modes, up to `upTo`, whose
 *  escalate cost the caster can pay right now: the wire-projected view handed
 *  to the SERVER's own `perExtraModeAffordableModeCap` (`convex/gre/kicker.ts`),
 *  so the mode picker never lets the caster tick a count `announceCast` then
 *  refuses as unpayable (ADR 0074 — shared module, server authority). `upTo`
 *  for a card with no escalate entry. */
export function escalateModeCapForCard(
    card: CardInstance,
    casterId: string,
    players: ReadonlyArray<Player>,
    activePlayerId: string,
    upTo: number
): number {
    const def = tryGetDefinition(card.card.id);
    const caster = players.find((p) => p.id === casterId);
    if (!def || !caster) return upTo;
    const state = { activePlayerId, players } as unknown as GameState;
    return perExtraModeAffordableModeCap(
        state,
        caster as unknown as PlayerState,
        def,
        card.id,
        upTo
    );
}

/** Does a HAND card (wire-projected `CardInstance`) match an
 *  `EffectCardFilter`? Thin wrapper around the server's
 *  `handCardMatchesFilter` (`convex/gre/alternativeCost.ts`) — delegates to
 *  the SAME predicate the mutation enforces (mirrors `affordableAltCostsForCard`
 *  above) so the UI and the GRE can never disagree on hand-card eligibility.
 *  Shared (issue #901) by every client-side hand-card-matching picker/gate:
 *  the alternative-cost hand leg (`CastAlternativeHandCostDialog`) and the
 *  `discardFilter` activation-cost leg (`DiscardCostDialog`, and the
 *  `getStackAbilities` affordability gate below). */
export function matchesHandCardFilter(
    card: CardInstance,
    filter: EffectCardFilter
): boolean {
    return handCardMatchesFilter(card as unknown as CardInstanceState, filter);
}

/** CR 602.5b — shared activation-TIMING predicate consulted by every
 *  zone-listing helper below (`getStackAbilities`, `getGraveyardStackAbilities`,
 *  `getHandStackAbilities`, and the `opponentOnly` branch of
 *  `getAnyPlayerStackAbilities`) so a printed activation-timing restriction
 *  hides an ability IDENTICALLY regardless of which zone/branch lists it
 *  (issue #1694 — the battlefield helper diverged from its graveyard/hand
 *  siblings and never checked `controllerTurnOnly` at all, so a permanent like
 *  Disrupting Scepter offered its ability during the opponent's turn and the
 *  server rejected the click). Mirrors the server's authoritative chokepoint
 *  `assertActivationTimingLegal` (`convex/gre/activation.ts`) for all FOUR restrictions
 *  it enforces:
 *   - `activationPhaseRestriction` (CR 602.5, phase/step-scoped — "only during
 *     your upkeep", "only during combat") — the current `phase` must be a
 *     member of the allow-list;
 *   - `sorcerySpeedOnly` (CR 602.3b / 307.5 — "Activate only as a sorcery") —
 *     the server's `isSorceryTimingFor` window: main phase, the turn
 *     owner is the active player, and the stack is empty (issue #10397; the
 *     priority-holder half is every caller's own `viewerHasPriority` gate);
 *   - `controllerTurnOnly` (CR 602.5b — "Activate only during your turn") —
 *     `turnOwnerId` (the permanent's controller while it's on the battlefield,
 *     its owner while it sits in hand/graveyard, since CR 602.5's "your"
 *     tracks whoever would control it) must be the active player;
 *   - the per-turn cap, `oncePerTurn` / `maxActivationsPerTurn` (CR 602.5 —
 *     "Activate only once each turn", Gate to Phyrexia; "no more than twice",
 *     Phyrexian Battleflies), read through `activationCap` — IS evaluable
 *     client-side: the per-ability tally lives on
 *     `CardInstanceState.activationsThisTurn` (`convex/gre/state.ts`) and
 *     survives the wire (`slimCard` spreads the instance, `convex/
 *     gameProjections.ts`), so a prior fix that skipped this restriction as
 *     "not evaluable as a client hint" was factually wrong.
 *   - `requiresAttackedThisTurn` (CR 702.142a — Boast's "Activate only if this
 *     creature attacked this turn", Broadside Bombardiers) — IS evaluable
 *     client-side off the source instance's `hasAttackedThisTurn`.
 *  Every check fails OPEN when its driving field is unknown (`phase`,
 *  `activePlayerId`, or `activationsThisTurn` undefined) — the discipline
 *  every call site already followed individually before this predicate was
 *  extracted: a gate that cannot be evaluated must never hide an
 *  otherwise-legal ability; only the server's hard throw is authoritative.
 *  `requiresAttackedThisTurn` is the ONE deliberate exception, because its
 *  driving field has no unknown state to fail open on — see that parameter's
 *  own doc comment. */
export function isActivationTimingAllowed(
    ability: {
        id: string;
        activationPhaseRestriction?: ReadonlyArray<Phase>;
        sorcerySpeedOnly?: boolean;
        controllerTurnOnly?: boolean;
        oncePerTurn?: boolean;
        maxActivationsPerTurn?: number;
        requiresAttackedThisTurn?: boolean;
        classLevelBar?: number;
        functionsAtClassLevel?: number;
    },
    turnOwnerId: string,
    phase: Phase | undefined,
    activePlayerId: string | undefined,
    /** Per-ability-id activation tally for this turn
     *  (`CardInstanceState.activationsThisTurn`). Omit (or an id absent from
     *  the map) fails OPEN — an unknown counter must never hide a legal
     *  activation. */
    activationsThisTurn?: Readonly<Record<string, number>>,
    /** The SOURCE permanent's `hasAttackedThisTurn` flag (CR 508.1), driving
     *  Boast's "Activate only if this creature attacked this turn"
     *  (CR 702.142a). Unlike every other gate here this one does NOT fail
     *  open on an absent value, because absence is not ambiguity: the engine
     *  only ever writes the flag `true` (`gre/combat.ts`), `serialize.ts`
     *  round-trips it, and `slimCard` (`convex/gameProjections.ts`) spreads
     *  the instance so it reaches the client intact — `undefined` therefore
     *  MEANS "has not attacked". Failing open here would make the hint
     *  useless: the ability would be offered on every untapped creature all
     *  game and only the server's throw would say no. */
    hasAttackedThisTurn?: boolean,
    /** The SOURCE permanent's class level (CR 717.2b), driving the two CR
     *  717.2a gates: a class level bar activates only at level N-1, and an
     *  ability printed in the level-N section exists only at level N or
     *  greater. Fail-CLOSED like `hasAttackedThisTurn` and for the same reason
     *  — absence is not ambiguity: CR 717.2d says a permanent with no level IS
     *  level 1, and `slimCard` spreads the instance so the field reaches the
     *  client intact. Failing open would offer every bar of a Class at once,
     *  which is precisely the affordance CR 717.2a forbids. */
    classLevel?: number,
    /** Whether the stack is empty, for the sorcery-speed window (CR 307.5).
     *  Omit (unknown) fails OPEN, like `phase` / `activePlayerId`. */
    stackIsEmpty?: boolean,
    /** The player holding priority, the sorcery window's last half
     *  (issue #10318). Omit (unknown) fails OPEN. */
    priorityPlayerId?: string
): boolean {
    if (
        ability.activationPhaseRestriction &&
        phase !== undefined &&
        !ability.activationPhaseRestriction.includes(phase)
    ) {
        return false;
    }
    // CR 307.5 / 602.5d (issue #10397) — "activate only as a sorcery" is the
    // server's WHOLE `isSorceryTimingFor` window, not just its phase half:
    // a main phase of the ACTIVATOR's own turn, empty stack, holding
    // priority. The phase-only narrowing offered Equip in the opponent's main
    // phase (and in your own with a trigger on the stack), every click a
    // server throw. Asked through the server's own predicate (issue #10318).
    if (
        ability.sorcerySpeedOnly &&
        !sorceryWindowOpenForHint(turnOwnerId, {
            phase,
            activePlayerId,
            stackIsEmpty,
            priorityPlayerId,
        })
    ) {
        return false;
    }
    if (
        ability.controllerTurnOnly &&
        activePlayerId !== undefined &&
        activePlayerId !== turnOwnerId
    ) {
        return false;
    }
    // CR 602.5 — the per-turn cap (`oncePerTurn` / `maxActivationsPerTurn`),
    // through the engine's one cap reader; an absent tally reads as zero
    // activations, so the gate fails open.
    if (activationCapViolation(ability, activationsThisTurn) !== null) {
        return false;
    }
    // CR 702.142a (Boast) — "Activate only if this creature attacked this
    // turn". Mirrors the server's `assertActivationTimingLegal` clause exactly;
    // see the parameter's own doc comment for why this gate is fail-CLOSED
    // while its siblings above are fail-open.
    if (ability.requiresAttackedThisTurn && hasAttackedThisTurn !== true) {
        return false;
    }
    // CR 717.2a — the class level gates. The SAME predicate the server
    // (`assertActivationTimingLegal`) and the Bot enumerator
    // (`enumerateAbilityMoves`) run, imported from the pure engine module
    // rather than restated here (ADR 0074 — shared module, no client
    // authority), so the affordance can never disagree with the throw.
    if (classLevelActivationViolation({ classLevel }, ability) !== null) {
        return false;
    }
    return true;
}

/** {@link isActivationTimingAllowed} for an ability printed on `card`, reading
 *  the per-instance gates (`activationsThisTurn`, `hasAttackedThisTurn`,
 *  `classLevel`) off the card and the turn/stack facts off `stateView`. The
 *  ONE call every zone-listing helper makes (issue #10397), so no listing can
 *  forget a gate again — the mana-menu path once skipped the predicate
 *  entirely and offered Vivi Ornitier's "only during your turn" ability on
 *  the opponent's turn. */
export function isCardActivationTimingAllowed(
    ability: Parameters<typeof isActivationTimingAllowed>[0] &
        Pick<ActivatedAbility, "instantSpeedOnly">,
    card: {
        activationsThisTurn?: Readonly<Record<string, number>>;
        hasAttackedThisTurn?: boolean;
        classLevel?: number;
    },
    turnOwnerId: string,
    phase: Phase | undefined,
    stateView: TriggerStateView | undefined
): boolean {
    // CR 602.5e — "activate only as an instant" pays for nothing.
    if (stateView !== undefined && !instantSpeedGateOpen(ability, stateView))
        return false;
    return isActivationTimingAllowed(
        ability,
        turnOwnerId,
        phase,
        stateView?.activePlayerId,
        card.activationsThisTurn,
        card.hasAttackedThisTurn,
        card.classLevel,
        stackIsEmptyInView(stateView),
        stateView?.priorityPlayerId
    );
}

/** Whether the view's stack is empty; `undefined` when the view carries no
 *  stack (a caller that built it without `turnWindow`). */
function stackIsEmptyInView(
    stateView: TriggerStateView | undefined
): boolean | undefined {
    return stateView?.stack === undefined
        ? undefined
        : stateView.stack.length === 0;
}

/** CR 307.1 — the sorcery window for `playerId`, asked of the SERVER's own
 *  predicate (`isSorceryTimingFor`, `convex/gre/phases.ts`) rather than a
 *  client copy of it (issue #10318). A fact the caller does not know is filled
 *  with the value that passes, so each half fails OPEN on its own — the
 *  discipline every gate here follows: an unknown must never hide a legal
 *  ability; the server's throw is the authority. */
export function sorceryWindowOpenForHint(
    playerId: string,
    known: {
        phase?: Phase;
        activePlayerId?: string;
        stackIsEmpty?: boolean;
        priorityPlayerId?: string;
    }
): boolean {
    return isSorceryTimingFor(
        {
            phase: known.phase ?? "PRECOMBAT_MAIN",
            stack: { length: known.stackIsEmpty === false ? 1 : 0 },
            activePlayerId: known.activePlayerId ?? playerId,
            priorityPlayerId: known.priorityPlayerId ?? playerId,
        },
        playerId
    );
}

/** CR 117.1a — does `playerId` hold priority, per the view? Fails OPEN when
 *  the view carries no priority holder. */
function priorityHeldInView(
    playerId: string,
    stateView: TriggerStateView | undefined
): boolean {
    const holder = stateView?.priorityPlayerId;
    return holder === undefined || holder === playerId;
}

/** {@link sorceryWindowOpenForHint} off a `TriggerStateView` (its active
 *  player, stack and priority holder) plus the caller's `phase`. */
export function sorceryWindowOpenInView(
    playerId: string,
    phase: Phase | undefined,
    stateView: TriggerStateView | undefined
): boolean {
    return sorceryWindowOpenForHint(playerId, {
        phase,
        activePlayerId: stateView?.activePlayerId,
        stackIsEmpty: stackIsEmptyInView(stateView),
        priorityPlayerId: stateView?.priorityPlayerId,
    });
}

/** CR 400.7 — did the permanent `instanceId` enter the battlefield this turn,
 *  per the turn-scoped `TriggerStateView` row `buildTriggerStateView` fills
 *  when handed `turnState`? `false` when the view is absent, the row is
 *  missing or the view was built without `turnState` — so a predicate gated
 *  on it fails CLOSED, never offering what the server would refuse. */
export function enteredThisTurnInView(
    stateView: TriggerStateView | undefined,
    instanceId: string
): boolean {
    if (!stateView) return false;
    for (const player of stateView.players) {
        for (const row of player.battlefield) {
            if (row.id === instanceId) return row.enteredThisTurn === true;
        }
    }
    return false;
}

/** CR 602.2b / 601.2g (issue #10370) — whether the viewer can fund this
 *  ability's mana cost right now. Read off the server-projected
 *  `unaffordableAbilityIds` (`activationManaProbe`, the cast gate's own census
 *  and greedy over the commit's own price), never re-derived here: the ring
 *  and the menu both read the listing below, so they cannot disagree. */
export function isAbilityManaAffordable(
    card: Pick<CardInstance, "unaffordableAbilityIds">,
    abilityId: string
): boolean {
    return !(card.unaffordableAbilityIds?.includes(abilityId) ?? false);
}

/** Returns stack-using activated abilities the player can currently announce.
 *  The mana leg is the server's answer (`isAbilityManaAffordable`, issue
 *  #10370); the payment itself still happens in the `pendingActivation`
 *  phase, mirroring the spell cast flow. `phase` narrows to
 *  abilities whose `activationPhaseRestriction` (CR 602.5) allows the
 *  current phase — pass the current game phase to hide abilities like
 *  Jade Statue's animate outside of combat. */
export function getStackAbilities(
    card: CardInstance,
    phase?: Phase,
    /** True iff the controller has a "last card drawn this turn" still in
     *  hand. Gates the Jandor's Ring discard cost as a UI hint; the server
     *  validation is authoritative. Defaults to true so callers that don't
     *  pass it (and abilities without the cost) are unaffected. */
    canDiscardLastDrawn: boolean = true,
    /** Viewer-visible game state for `canActivate` predicates (CR 602.5b).
     *  When omitted, an empty player list is used — sufficient for predicates
     *  that only inspect the source permanent (e.g. Clockwork Beast's counter
     *  cap), but a predicate that scans players/battlefields will see nothing.
     *  Callers with access to player/turn state MUST pass a real view (built
     *  via `buildTriggerStateView`) so player-state-reading abilities — Library
     *  of Alexandria, Pestilence, Nettling Imp — are surfaced correctly (#436). */
    stateView?: TriggerStateView,
    /** Life available to the player who would pay the ability's cost. Gates the
     *  CR 119.4 life-payment cost as a UI hint: an ability whose `cost.life`
     *  exceeds it is unpayable and hidden, mirroring the server throw ("Not
     *  enough life"). Omit to skip the gate (callers/tests without life data). */
    payerLife?: number,
    /** The activating player's OWN real hand cards (never the opponent's —
     *  those are stripped to `null` on the wire and never reach this gate).
     *  Gates the CR 602.1 / 118.3 `discardFilter` activation cost (Survival
     *  of the Fittest "Discard a creature card") as a UI hint: an ability
     *  whose `cost.discardFilter` has fewer than `count` matching cards in
     *  this hand is unpayable and hidden, mirroring the server throw ("Not
     *  enough matching cards in hand to pay the discard cost"). Omit to skip
     *  the gate (callers without hand data, or the non-controller
     *  `getAnyPlayerStackAbilities` path — a `discardFilter` cost is always
     *  paid from the CONTROLLER's own hand, never the activator's). */
    discardFilterHand?: ReadonlyArray<CardInstance>,
    /** The player who would ACTIVATE — normally the source's controller, which
     *  is why every other gate here reads `card.controllerId`. Only
     *  `activatableByEnchantedController` (CR 602.1, FEM Merseine: "Only the
     *  controller of the enchanted creature may activate this ability") divorces
     *  the two: the Aura's controller and the activator can be different
     *  players. Omit for the ordinary controller-activates listing. */
    activatorId?: string,
    /** Card count of the PAYER's own library (`PublicLibrary.count` on the
     *  wire). Gates the CR 118.3 `exileTopOfLibrary` activation cost ("Exile
     *  the top card of your library") as a UI hint: with an empty library the
     *  ability is unpayable and hidden, mirroring the server throw ("No card
     *  in library to exile"). Omit to skip the gate — same fail-open
     *  discipline as `payerLife`. */
    payerLibraryCount?: number
): { id: string; oracleText: string }[] {
    const tapLocked = isTapLockedBySummoningSickness(card);
    const filterAbility = (a: {
        id: string;
        useStack: boolean;
        oracleText: string;
        oncePerTurn?: boolean;
        cost: {
            tap?: boolean;
            life?: number;
            loyalty?: number;
            removeCounter?: { type: string; count: number };
            discardLastDrawn?: boolean;
            exileTopOfLibrary?: boolean;
            discardFilter?: { filter: EffectCardFilter; count: number };
            exileFromGraveyard?: {
                count: number;
                cardType?: CardType;
                owner?: "you";
                minTotalManaValue?: number;
            };
            /** CR 602.1 / 118.8 + CR 702.122a — "tap untapped permanents you
             *  control" (fixed `count`) / Crew N (`totalPower`). */
            tapOtherFilter?: {
                filter: PermanentFilter;
                count?: number;
                totalPower?: number;
                substitutesGeneric?: number;
            };
            /** CR 602.1 / 118.5 — "sacrifice a permanent matching <filter>"
             *  as an activation cost (Deadapult's "Sacrifice a Zombie",
             *  Priest of Yawgmoth's "Sacrifice an artifact"). Distinct from
             *  `tapOtherFilter`: no self-exclusion — the source itself is a
             *  legal candidate when it matches (the server's own
             *  `matchesPermanentFilter` check, `game.ts`, doesn't exclude it
             *  either — Thopter Foundry's "sacrifice a nontoken artifact" can
             *  legally sacrifice itself). */
            forage?: boolean;
            sacrificeFilter?: PermanentFilter;
            /** CR 602.1 / 118.5 (issue #2398) — how many matching permanents
             *  the cost gives up ("Sacrifice ten nonland permanents", Bolas's
             *  Citadel). Omitted = 1. */
            sacrificeFilterCount?: number;
            /** CR 602.1a — "return a permanent matching <filter> you control
             *  to its owner's hand" (Wirewood Symbiote's "Return an Elf you
             *  control"). Like `sacrificeFilter`, the source itself is a legal
             *  candidate when it matches. */
            returnToHandFilter?: PermanentFilter;
            /** CR 701.13a — "exile a permanent matching <filter> you control"
             *  (City of Shadows' "Exile a creature you control"). */
            exileFilter?: PermanentFilter;
        };
        activationPhaseRestriction?: ReadonlyArray<Phase>;
        sorcerySpeedOnly?: boolean;
        /** CR 601.2c — the ability's declared target requirement, when it
         *  targets. Read by the CR 602.2b no-legal-target gate below. */
        targetRequirement?: TargetRequirement;
        /** Read by the CR 701.3b attach-to-current-host gate (issue #10468). */
        effects?: ActivatedAbility["effects"];
        controllerTurnOnly?: boolean;
        /** CR 702.142a — Boast's "Activate only if this creature attacked this
         *  turn", weighed by the shared `isActivationTimingAllowed` predicate
         *  against the source instance's `hasAttackedThisTurn`. */
        requiresAttackedThisTurn?: boolean;
        activatableByOpponentsOnly?: boolean;
        activatableByEnchantedController?: boolean;
        activateFromHand?: boolean;
        activateFromGraveyard?: boolean;
        activateFromExile?: boolean;
        canActivate?: (
            source: PermanentView,
            state: TriggerStateView
        ) => boolean;
        /** CR 602.1b (issue #3685) — the declarative "Activate only if …"
         *  restriction, weighed with `canActivate` by the shared
         *  `activationPreconditionViolation`. */
        activationCondition?: ActivationCondition;
    }): boolean => {
        if (!a.useStack || !a.oracleText) return false;
        // CR 602.1 / 605.1a (issue #1124) — Abeyance's "can't activate abilities
        // that aren't mana abilities" lock hides every non-mana ability on the
        // controller's permanents as a UI hint; the `activateAbility` mutation
        // is the authoritative gate. SCOPE: gates on the card's CONTROLLER,
        // which is correct for every normal (`isMe`-only) call site, but
        // `getAnyPlayerStackAbilities` re-filters this same list for a
        // non-controller ACTIVATOR (an "any player may activate" / "opponents
        // only" ability) — that narrower activator-vs-controller distinction
        // isn't threaded through here, so a locked non-controller activator on
        // an unlocked controller's permanent is not hidden client-side. The
        // server gate is unaffected and remains correct either way.
        if (
            stateView?.cannotActivateAbilitiesThisTurn?.includes(
                card.controllerId
            )
        ) {
            return false;
        }
        // CR 113.6 / 702.29a — a zone-restricted ability functions ONLY from the
        // zone it opts into: Cycling (`activateFromHand`) from the hand, Ashen
        // Ghoul (`activateFromGraveyard`) from the graveyard. Neither is a
        // battlefield ability, so a permanent whose definition carries one (a
        // Marauding Mako that resolved onto the battlefield) must NOT surface it
        // in its battlefield menu — the server rejects it there regardless.
        if (
            a.activateFromHand ||
            a.activateFromGraveyard ||
            a.activateFromExile
        )
            return false;
        // CR 602.1 — "only your opponents may activate" abilities are never
        // surfaced on the controller's OWN permanent (this function is called
        // only for `isMe` cards); the opponent's view uses
        // `getAnyPlayerStackAbilities`.
        if (a.activatableByOpponentsOnly) return false;
        // CR 602.1 (FEM Merseine) — "Only the controller of the enchanted
        // creature may activate this ability". The activator is the HOST's
        // controller, which need not be the Aura's controller, so this listing
        // can't assume its usual "controller activates" identity: it is offered
        // only when `activatorId` is the controller of the permanent the source
        // is attached to. Deliberately fails CLOSED when the host or the
        // activator can't be resolved — unlike the affordability hints above,
        // showing this one to a player who may not activate it produces exactly
        // the dead menu entry (server rejects, or the click no-ops) this gate
        // exists to remove. `getAnyPlayerStackAbilities` is the path that
        // surfaces it to a non-controller activator.
        if (a.activatableByEnchantedController) {
            const host = stateView?.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === card.attachedTo);
            if (
                activatorId === undefined ||
                !host ||
                host.controllerId !== activatorId
            ) {
                return false;
            }
        }
        if (a.cost.tap && card.isTapped) return false;
        // CR 302.1 — creature with summoning sickness can't pay {T}.
        if (a.cost.tap && tapLocked) return false;
        // CR 119.4 — a "pay N life" cost is illegal unless the payer has at
        // least N life. Hidden as a UI hint so the ability is never offered
        // when unpayable; the server throw ("Not enough life") is
        // authoritative. Skipped when `payerLife` is unknown (undefined).
        if (
            a.cost.life !== undefined &&
            payerLife !== undefined &&
            payerLife < a.cost.life
        ) {
            return false;
        }
        // CR 602.5b (issue #1694) — `activationPhaseRestriction`,
        // `sorcerySpeedOnly`, `controllerTurnOnly` ("Activate only during
        // your turn") and `oncePerTurn` ("Activate only once each turn") are
        // all evaluated by the ONE shared predicate every zone-listing helper
        // consults, so they hide an ability identically regardless of zone.
        // The `activateAbility` mutation (`assertActivationTimingLegal`) is
        // authoritative regardless.
        if (
            !isCardActivationTimingAllowed(
                a,
                card,
                card.controllerId,
                phase,
                stateView
            )
        ) {
            return false;
        }
        // CR 122.6 — counter-removal cost is only legal if the source has
        // enough counters of the declared type.
        if (a.cost.removeCounter) {
            if (
                !canPayRemoveCounterCost(
                    card as unknown as CardInstanceState,
                    a.cost.removeCounter
                )
            )
                return false;
        }
        // CR 602.1 / 118.8 — "tap untapped permanents matching <filter> you
        // control" (Hand of Justice) and CR 702.122a Crew N ("total power N or
        // greater"): both are unactivatable when the controller's own untapped,
        // filter-matching permanents (the source itself never counts) can't
        // cover the cost. Weighed through the SAME shared predicate the server
        // uses (`gre/tapOtherCost.ts`), off the view's `power` +
        // `crewPowerBonus`. Without the `stateView` there is no board to weigh,
        // so the ability stays offered and the server rejects it.
        if (a.cost.tapOtherFilter && stateView) {
            const candidates = tapOtherCostCandidates(
                a.cost.tapOtherFilter,
                card.id,
                card.controllerId,
                stateView
            );
            if (!canPayTapOtherCost(a.cost.tapOtherFilter, candidates)) {
                return false;
            }
        }
        // CR 602.1 / 118.5 — "sacrifice a permanent matching <filter>" as an
        // activation cost (Deadapult's "Sacrifice a Zombie") is unpayable
        // when the controller has no matching permanent to give up — the
        // exact shape `getStackAbilities`'s sibling gates (`tapOtherFilter`,
        // `exileFromGraveyard`) already cover for other cost kinds; this one
        // was previously missing, so a `sacrificeFilter` ability was always
        // offered even with zero legal candidates, hitting the server's own
        // "No legal permanent to pay the sacrifice cost" throw (`game.ts`).
        // Weighed against the SAME `matchesPermanentFilter` authority the
        // server uses, off the viewer-visible `stateView` board; without it
        // the ability stays offered and the server rejects it (fail-open,
        // same discipline as every other board-dependent gate here).
        // CR 602.1a — the `returnToHandFilter` leg ("Return an Elf you control
        // to its owner's hand") is gated by the same count, through the one
        // leg list `permanentGiveUpCostLegs`.
        if (stateView) {
            // CR 602.1a — the cost is paid by the ACTIVATOR, not
            // necessarily the source's controller ("any player may
            // activate"/enchanted-controller abilities, `activatorId` above):
            // `activateAbilityOnState` (`convex/gre/activation.ts`) scans
            // `getPlayer(state, args.playerId).battlefield` — the activator's
            // own board — for the candidate. Latent today (no shipped card
            // combines a give-up leg with either shape), but mirroring the
            // server exactly here is what keeps it that way.
            const payerId = activatorId ?? card.controllerId;
            if (!canGiveUpPermanents(a.cost, card, payerId, stateView))
                return false;
        }
        // CR 606 — a LOYALTY ABILITY (signed `cost.loyalty`) is offered only as
        // a UI hint when its three restrictions can be met; the `activateAbility`
        // mutation is the authoritative gate.
        //
        // The two STATE-ONLY clauses come from the shared engine authority
        // (`@convex/gre/loyalty`, issue #2491) — the same predicates the server
        // wrapper and the bot's enumerator read, so a change to either rule
        // reaches this gate too. The TIMING clause reads the same
        // `isSorceryTimingFor` the server does, off the view's stack and
        // priority holder (issue #10318).
        if (isLoyaltyAbility(a)) {
            // CR 606.3 — the permanent's loyalty-activation ALLOWANCE for the
            // turn (one, unless its own `loyalty-activation-allowance` static
            // raises it — Urza, Planeswalker's "twice each turn rather than
            // only once"). Read through the shared authority, which resolves
            // the allowance off the card definition this view already names by
            // id, so a second activation the rule permits stays offered here.
            if (loyaltyActivationsExhausted(card)) return false;
            // CR 606.3 — the sorcery window: the controller's own main phase,
            // empty stack, holding priority. Asked of the server's own
            // `isSorceryTimingFor` through `sorceryWindowOpenInView`, never a
            // narrowed copy: the phase-and-turn copy offered the +1 and −2
            // with the controller's own sorcery on the stack, every click a
            // server rejection (issue #10318).
            //
            // The escape (issue #2606): a permanent whose own text grants
            // instant-timing loyalty activation (The Wandering Emperor, "as
            // long as ~ entered this turn") opens CR 117.1a's window instead —
            // any time its controller holds priority. Same shared predicate
            // the server's timing clause reads (`loyaltyInstantTimingGranted`);
            // "entered this turn" comes from the turn-scoped `TriggerStateView`
            // row, absent (→ fails closed) when the caller built the view
            // without `turnState`.
            const instantTiming = loyaltyInstantTimingGranted(
                card,
                enteredThisTurnInView(stateView, card.id)
            );
            if (
                instantTiming
                    ? !priorityHeldInView(card.controllerId, stateView)
                    : !sorceryWindowOpenInView(
                          card.controllerId,
                          phase,
                          stateView
                      )
            ) {
                return false;
            }
            // CR 606.6 — a `-N` cost may not take loyalty below 0.
            if (!loyaltyCostPayable(card, a)) return false;
        }
        // CR 701.61a / 118.3 — forage with neither half payable.
        if (
            a.cost.forage &&
            openForageHalvesInView(card.controllerId, card.id, stateView)
                .length === 0
        ) {
            return false;
        }
        // CR 118.3 — "discard the last card you drew this turn" cost
        // (Jandor's Ring) is unpayable when no such card is in hand.
        if (a.cost.discardLastDrawn && !canDiscardLastDrawn) return false;
        // CR 118.3 — "Exile the top card of your library" is unpayable with an
        // empty library, through the engine's own affordability authority.
        if (
            a.cost.exileTopOfLibrary &&
            payerLibraryCount !== undefined &&
            !canPayExileTopOfLibrary({ library: { count: payerLibraryCount } })
        ) {
            return false;
        }
        // CR 602.1 / 118.3 — "discard a card matching <filter>" cost
        // (Survival of the Fittest) is unpayable unless at least `count`
        // cards in the controller's OWN hand match the filter. UI hint
        // against the viewer-visible hand; server validation is
        // authoritative. Skipped when `discardFilterHand` is unknown
        // (undefined) — same fail-open discipline as `payerLife`.
        if (a.cost.discardFilter && discardFilterHand !== undefined) {
            const { filter, count } = a.cost.discardFilter;
            const matching = discardFilterHand.filter((c) =>
                matchesHandCardFilter(c, filter)
            ).length;
            if (matching < count) return false;
        }
        // CR 602.1 / 118.5 — "exile N cards from a single graveyard" cost
        // (Night Soil) is unpayable unless one graveyard holds enough matching
        // cards (the whole cost must come from ONE graveyard). UI hint against
        // the viewer-visible graveyards; server validation is authoritative.
        if (a.cost.exileFromGraveyard) {
            const { count, cardType, owner } = a.cost.exileFromGraveyard;
            // CR 118.5 — `owner: "you"` restricts the source to the activating
            // (viewer's own) graveyard; default = any player's (Night Soil).
            const sources =
                owner === "you"
                    ? (stateView?.players ?? []).filter(
                          (p) => p.id === card.controllerId
                      )
                    : (stateView?.players ?? []);
            const payable = sources.some(
                (p) =>
                    (p.graveyard ?? []).filter(
                        (c) =>
                            cardType === undefined || c.types.includes(cardType)
                    ).length >= count
            );
            if (!payable) return false;
            // CR 701.59b — below the threshold there is no choice to make.
            if (
                activationEvidenceUnpayable(
                    a.cost.exileFromGraveyard,
                    (stateView?.players ?? []).find(
                        (p) => p.id === card.controllerId
                    )
                )
            ) {
                return false;
            }
        }
        // CR 602.5b — ability-specific activation precondition. Evaluated as a
        // UI hint against the viewer-visible `stateView` (real player/turn data
        // when the caller supplies it; an empty player list otherwise). A
        // predicate that reads the controller's hand or scans battlefields
        // (Library of Alexandria, Pestilence) needs the populated view to judge
        // correctly (#436); server-side validation against the full GameState
        // is authoritative regardless.
        //
        // `activationPreconditionViolation` is the engine's ONE authority for
        // both the `activationCondition` data form (issue #3685) and the
        // `canActivate` closure — the predicate the server gate and the Bot
        // read (ADR 0074: shared pure module, no client authority).
        if (
            activationPreconditionViolation(
                stateView ?? { players: [] },
                card as PermanentView,
                a
            ) !== null
        ) {
            return false;
        }
        // CR 602.2b — a targeting ability with NO legal target can't be
        // activated, so offering it is offering a move the server will reject
        // (an Equipment's Equip with no creature anywhere on the battlefield).
        // Conservative and fail-open — see `hasBattlefieldTargetCandidate`.
        // CR 701.3b (issue #10468) — an attach-to-target ability (Equip) whose
        // only candidate is the host its source is already attached to is
        // legal but does nothing; the server accepts it, the client does not
        // offer it.
        if (
            a.targetRequirement !== undefined &&
            !hasBattlefieldTargetCandidate(
                a.targetRequirement,
                card,
                stateView,
                isAttachSourceToTargetAbility(a) ? card.attachedTo : undefined
            )
        ) {
            return false;
        }
        // CR 602.2b / 601.2g (issue #10370) — an unfundable mana cost.
        if (!isAbilityManaAffordable(card, a.id)) return false;
        return true;
    };
    // CR 611.2a / 613.1f (layer 6) — read the POST-LAYER effective set, not
    // the card definition's raw list: a "loses all abilities" effect
    // (Titania's Song) strips native abilities here too, so a client that
    // read `cardDef.activatedAbilities` directly kept offering a stripped
    // ability as clickable — the server then rejected the activation.
    // `getEffectiveActivatedAbilities` already merges native (when not
    // suppressed) and granted (CR 113.1) abilities in one post-layer pass.
    return getEffectiveActivatedAbilities(card as unknown as CardInstanceState)
        .map(({ ability }) => ability)
        .filter(filterAbility)
        .map((a) => ({ id: a.id, oracleText: a.oracleText }));
}

/** CR 602.2b — {@link hasBattlefieldTargetCandidate} for an ability activated
 *  from a hand, a graveyard or exile. A card there has no controller: its
 *  owner activates, so the owner is the "you" of the requirement. */
function zoneAbilityHasTarget(
    ability: { targetRequirement?: TargetRequirement },
    card: CardInstance,
    stateView: TriggerStateView
): boolean {
    return (
        ability.targetRequirement === undefined ||
        hasBattlefieldTargetCandidate(
            ability.targetRequirement,
            { ...card, controllerId: card.ownerId },
            stateView
        )
    );
}

/** CR 113.6 / 602.5b — activated abilities the viewer may announce on a card in
 *  their OWN graveyard (Ashen Ghoul's "{B}: Return this card from your graveyard
 *  to the battlefield. Activate only during your upkeep and only if three or
 *  more creature cards are above this card"). The board never sees the GRE, so
 *  this mirrors {@link getStackAbilities} for the graveyard zone: only abilities
 *  that opt in via `activateFromGraveyard` are eligible, gated as UI hints on
 *  the same predicates the server enforces (`activateAbility` in game.ts is
 *  authoritative regardless):
 *   - `activationPhaseRestriction` (CR 602.5) narrows to the current `phase`;
 *   - `controllerTurnOnly` ("only during your upkeep/turn") requires the
 *     graveyard owner to be the active player (CR 602.5 — "your" = the card's
 *     owner while it sits in the graveyard);
 *   - `canActivate` (CR 602.5b) evaluates the ability precondition against the
 *     viewer-visible `stateView` — for Ashen Ghoul, the
 *     `creatureCardsAboveInGraveyard` count, which reads the projected graveyard
 *     order carried by `buildTriggerStateView`.
 *  Mana is deferred to the `pendingActivation` payment phase (the server opens
 *  it), exactly like the battlefield activated-ability flow. */
export function getGraveyardStackAbilities(
    card: CardInstance,
    phase: Phase | undefined,
    stateView: TriggerStateView
): { id: string; oracleText: string }[] {
    // A card whose id resolves to no definition (synthetic tokens, test
    // fixtures) has no graveyard-activatable ability — never throw here, since
    // this runs while merely rendering the graveyard reveal for every card.
    const cardDef = tryGetDefinition(card.card.id);
    return (cardDef?.activatedAbilities ?? [])
        .filter((a) => {
            if (!a.activateFromGraveyard || !a.useStack || !a.oracleText) {
                return false;
            }
            // CR 602.1 / 605.1a (issue #1124) — Abeyance's "can't activate
            // abilities that aren't mana abilities" lock also hides a
            // graveyard-activated ability (Ashen Ghoul); the `activateAbility`
            // mutation is the authoritative gate regardless of source zone.
            if (
                stateView.cannotActivateAbilitiesThisTurn?.includes(
                    card.ownerId
                )
            ) {
                return false;
            }
            // CR 602.5b (issue #1694) — the same shared timing predicate
            // `getStackAbilities` consults: `activationPhaseRestriction`,
            // `controllerTurnOnly` ("Activate only during your upkeep/turn")
            // and `oncePerTurn` must hide the ability identically here. While
            // the card is in the graveyard its controller is its owner, so
            // `card.ownerId` is the "your turn" identity CR 602.5 tracks.
            if (
                !isCardActivationTimingAllowed(
                    a,
                    card,
                    card.ownerId,
                    phase,
                    stateView
                )
            ) {
                return false;
            }
            // CR 602.1 / 118.5 (issue #2235) — "sacrifice a permanent
            // matching <filter>" (Whiteout's "Sacrifice a snow land") is
            // unpayable when the card's OWNER (the activator — CR 602.1
            // "from YOUR graveyard", enforced identically server-side by
            // `activateAbilityOnState` in `gre/activation.ts`) has no matching
            // permanent to give up. Mirrors `getStackAbilities`'s own
            // `sacrificeFilter` gate for the battlefield zone; this one was
            // previously missing entirely for the graveyard zone (no shipped
            // graveyard-activated card combined `sacrificeFilter` with
            // `activateFromGraveyard` until Whiteout), so the ability would
            // have been offered unconditionally regardless of board state,
            // hitting the server's "No legal permanent to pay the sacrifice
            // cost" throw on click.
            if (!canGiveUpPermanents(a.cost, card, card.ownerId, stateView))
                return false;
            if (!zoneAbilityHasTarget(a, card, stateView)) return false;
            // CR 602.1b — the shared precondition authority (data condition
            // and closure alike), see `getStackAbilities`.
            if (
                activationPreconditionViolation(
                    stateView,
                    card as unknown as PermanentView,
                    a
                ) !== null
            ) {
                return false;
            }
            return true;
        })
        .map((a) => ({ id: a.id, oracleText: a.oracleText }));
}

/** CR 113.6b / 602.2 — activated abilities the viewer may announce on a card in
 *  their OWN exile zone: the abilities an effect GRANTED the exiled card (Q,
 *  Stacking the Deck's "That nonland card gains 'Exile a card from your hand:
 *  Create a copy of this card. You may cast the copy. Activate only during your
 *  turn and only if this card is exiled.'"). An exiled card carries no native
 *  activated ability of this kind, so the list is read off the instance's
 *  `grantedActivatedAbilities` through the shared grant resolver, the one the
 *  engine's `getEffectiveActivatedAbilities` reads. Only abilities that opt in
 *  via `activateFromExile` are eligible, gated as UI hints on the predicates
 *  the server enforces (`activateAbility` is authoritative regardless):
 *  timing (`controllerTurnOnly`, phase, once per turn), the Abeyance lock, and
 *  a `discardFilter` hand cost the viewer's own `hand` can pay. The card's
 *  owner is the activator (an exiled card has no controller). */
export function getExileStackAbilities(
    card: CardInstance,
    phase: Phase | undefined,
    stateView: TriggerStateView,
    hand: ReadonlyArray<CardInstance>
): { id: string; oracleText: string }[] {
    const out: { id: string; oracleText: string }[] = [];
    for (const grant of card.grantedActivatedAbilities ?? []) {
        const a = resolveGrantedActivatedAbility(
            grant.sourceCardId,
            grant.abilityId,
            grant.origin
        );
        if (!a?.activateFromExile || !a.useStack || !a.oracleText) continue;
        if (stateView.cannotActivateAbilitiesThisTurn?.includes(card.ownerId)) {
            continue;
        }
        if (
            !isCardActivationTimingAllowed(
                a,
                card,
                card.ownerId,
                phase,
                stateView
            )
        ) {
            continue;
        }
        if (a.cost.discardFilter) {
            const { filter, count } = a.cost.discardFilter;
            if (
                hand.filter((c) => matchesHandCardFilter(c, filter)).length <
                count
            ) {
                continue;
            }
        }
        if (!canGiveUpPermanents(a.cost, card, card.ownerId, stateView)) {
            continue;
        }
        if (!zoneAbilityHasTarget(a, card, stateView)) continue;
        if (
            activationPreconditionViolation(
                stateView,
                card as unknown as PermanentView,
                a
            ) !== null
        ) {
            continue;
        }
        out.push({ id: a.id, oracleText: a.oracleText });
    }
    return out;
}

/** CR 113.6 / 702.29a — activated abilities the viewer may announce on a card in
 *  their OWN hand (Cycling's "{cost}, Discard this card: Draw a card"). The board
 *  never sees the GRE, so this mirrors {@link getGraveyardStackAbilities} for the
 *  hand zone: only abilities that opt in via `activateFromHand` are eligible,
 *  gated as UI hints on the same predicates the server enforces (`activateAbility`
 *  in game.ts is authoritative regardless). Cycling's discard-this cost is always
 *  payable (the source is in hand); its mana is paid in the `pendingActivation`
 *  phase, but an unfundable mana cost hides it (`isAbilityManaAffordable`,
 *  issue #10370). The other client-side gates are the standard phase / turn /
 *  precondition ones:
 *   - `activationPhaseRestriction` (CR 602.5) narrows to the current `phase`
 *     (Cycling is instant-speed and declares none, so this never hides it);
 *   - `controllerTurnOnly` — none of the Cycling cards use it, but honored for
 *     any future hand-activated ability that does;
 *   - `canActivate` (CR 602.5b) evaluates the ability precondition against the
 *     viewer-visible `stateView`. */
export function getHandStackAbilities(
    card: CardInstance,
    phase: Phase | undefined,
    stateView: TriggerStateView,
    /** CR 702.49a (issue #2390) — combat, for the ninjutsu return leg's
     *  affordability. `TriggerStateView` carries no combat state, and this runs
     *  while merely rendering the hand, so the scope is passed in by the one
     *  caller that has it rather than widened onto the view. Omitted, an
     *  ability with that cost leg is HIDDEN — fail closed, the right default
     *  for a menu entry whose mutation would throw. */
    combatScope?: UnblockedAttackerScope,
    /** CR 119.4 — the activator's life total, so a "Pay N life" cost leg
     *  (Cycling—Pay 2 life.) is hidden when unpayable. Omitted (undefined) =
     *  unknown, fail open like `getStackAbilities`; the server throw is
     *  authoritative. */
    payerLife?: number
): { id: string; oracleText: string }[] {
    // A card whose id resolves to no definition (synthetic tokens, test
    // fixtures) has no hand-activatable ability — never throw here, since this
    // runs while merely rendering the hand for every card.
    const cardDef = tryGetDefinition(card.card.id);
    return (cardDef?.activatedAbilities ?? [])
        .filter((a) => {
            if (!a.activateFromHand || !a.useStack || !a.oracleText) {
                return false;
            }
            // CR 602.1 / 605.1a (issue #1124) — Abeyance's "can't activate
            // abilities that aren't mana abilities" lock also hides a
            // hand-activated ability (Cycling); the `activateAbility` mutation
            // is the authoritative gate regardless of source zone.
            if (
                stateView.cannotActivateAbilitiesThisTurn?.includes(
                    card.ownerId
                )
            ) {
                return false;
            }
            // CR 602.5b (issue #1694) — the same shared timing predicate
            // `getStackAbilities` consults: `activationPhaseRestriction`,
            // `controllerTurnOnly` ("Activate only during your turn") and
            // `oncePerTurn` must hide the ability identically here. While the
            // card is in hand its controller is its owner, so `card.ownerId`
            // is the "your turn" identity CR 602.5 tracks.
            if (
                !isCardActivationTimingAllowed(
                    a,
                    card,
                    card.ownerId,
                    phase,
                    stateView
                )
            ) {
                return false;
            }
            // CR 702.49a — the ninjutsu return leg is unpayable with no
            // unblocked attacker to return, and CR 509.1h leaves the candidate
            // set empty until blockers are declared. That is the keyword's
            // whole timing window, so the menu reads it off the SAME engine
            // authority the mutation's legality gate uses rather than
            // re-deriving "after blockers" as a phase test that could drift.
            if (a.cost.returnUnblockedAttacker) {
                if (
                    !combatScope ||
                    ninjutsuReturnCandidateIds(combatScope, card.ownerId)
                        .length === 0
                ) {
                    return false;
                }
            }
            // CR 119.4 — a life cost is payable only with at least N life.
            if (
                a.cost.life !== undefined &&
                payerLife !== undefined &&
                payerLife < a.cost.life
            ) {
                return false;
            }
            // CR 602.1a / 118.3 — "return a tapped creature you control to its
            // owner's hand" (Urban Retreat) is unpayable with none out. The
            // card is in hand, so its owner is the one who pays.
            if (!canGiveUpPermanents(a.cost, card, card.ownerId, stateView))
                return false;
            if (!zoneAbilityHasTarget(a, card, stateView)) return false;
            // CR 602.2b / 601.2g (issue #10370) — an unfundable mana cost.
            if (!isAbilityManaAffordable(card, a.id)) return false;
            // CR 602.1b — the shared precondition authority (data condition
            // and closure alike), see `getStackAbilities`.
            if (
                activationPreconditionViolation(
                    stateView,
                    card as unknown as PermanentView,
                    a
                ) !== null
            ) {
                return false;
            }
            return true;
        })
        .map((a) => ({ id: a.id, oracleText: a.oracleText }));
}

/** CR 113.6m / 605.3a — the MANA abilities the viewer may activate on a card in
 *  their OWN hand ("Exile this card from your hand: Add {G}.", Elvish Spirit
 *  Guide): `activateFromHand` + `useStack: false`. The twin of
 *  {@link getHandStackAbilities}, gated on the same timing and precondition
 *  predicates; WHEN the mana window is open (priority, or paying a cost) is
 *  the caller's, and `activateManaAbility` in game.ts is authoritative. No
 *  Abeyance gate: that lock spares mana abilities (CR 605.1a). */
export function getHandManaAbilities(
    card: CardInstance,
    phase: Phase | undefined,
    stateView: TriggerStateView
): { id: string; oracleText: string }[] {
    const cardDef = tryGetDefinition(card.card.id);
    return (cardDef?.activatedAbilities ?? [])
        .filter(
            (a) =>
                a.activateFromHand &&
                !a.useStack &&
                !!a.oracleText &&
                isCardActivationTimingAllowed(
                    a,
                    card,
                    card.ownerId,
                    phase,
                    stateView
                ) &&
                activationPreconditionViolation(
                    stateView,
                    card as unknown as PermanentView,
                    a
                ) === null
        )
        .map((a) => ({ id: a.id, oracleText: a.oracleText! }));
}

/** Filters `getStackAbilities` to those a NON-controller may activate on an
 *  OPPONENT's permanent while holding priority — the only case where a
 *  non-controller may activate. Three flags qualify: "any player may activate"
 *  (CR 113.3c, Ifh-Bíff Efreet), "only your opponents may activate"
 *  (CR 602.1, Clergy of the Holy Nimbus) and "only the controller of the
 *  enchanted creature may activate" (CR 602.1, FEM Merseine — the Aura is the
 *  opponent's, the activator is whoever controls its host). Granted abilities
 *  carry none of them, so only the card's native definition is consulted. */
export function getAnyPlayerStackAbilities(
    card: CardInstance,
    phase?: Phase,
    /** Viewer-visible game state for `canActivate` predicates (#436). Forwarded
     *  to `getStackAbilities` so an any-player ability gated on player/board
     *  state is judged against real data. */
    stateView?: TriggerStateView,
    /** Life of the activating (non-controller) player — the viewer paying the
     *  cost, NOT the permanent's controller. Forwarded to `getStackAbilities`
     *  to gate the CR 119.4 life cost (see there). */
    payerLife?: number,
    /** The non-controller ACTIVATOR (the viewer). Required for the
     *  `activatableByEnchantedController` branch, whose legality is "do you
     *  control the enchanted permanent?" rather than a flag on the source; the
     *  other two flags don't need it. */
    activatorId?: string
): { id: string; oracleText: string }[] {
    const cardDef = getDefinition(card.card.id);
    const nonControllerIds = new Set(
        (cardDef.activatedAbilities ?? [])
            .filter(
                (a) =>
                    a.activatableByAnyPlayer ||
                    a.activatableByOpponentsOnly ||
                    a.activatableByEnchantedController
            )
            .map((a) => a.id)
    );
    if (nonControllerIds.size === 0) return [];
    // Opponent-only abilities are filtered OUT by `getStackAbilities`, so query
    // the card definition directly for those, then merge with any "any player"
    // abilities surfaced through the normal filter (which applies tap/phase/
    // canActivate gating). An `activatableByEnchantedController` ability rides
    // that same filter — `activatorId` is what unlocks it there (the host's
    // controller must BE the activator), so it is forwarded rather than
    // re-gated here.
    const fromStack = getStackAbilities(
        card,
        phase,
        true,
        stateView,
        payerLife,
        undefined,
        activatorId
    ).filter((a) => nonControllerIds.has(a.id));
    const seen = new Set(fromStack.map((a) => a.id));
    // CR 602.5b (issue #1694) — `getStackAbilities` filters `activatableByOpponentsOnly`
    // OUT unconditionally (line ~1071 above), so this branch reads the card
    // definition directly instead of reusing `fromStack`'s gating. That means
    // it must run the SAME shared timing predicate itself — every other
    // zone-listing helper does — or an opponent-only ability with a printed
    // timing restriction (a future Clergy-of-the-Holy-Nimbus-shaped card) would
    // be offered outside its legal window while every other path hides it.
    const opponentOnly = (cardDef.activatedAbilities ?? [])
        .filter(
            (a) =>
                a.activatableByOpponentsOnly &&
                !seen.has(a.id) &&
                isAbilityManaAffordable(card, a.id) &&
                isCardActivationTimingAllowed(
                    a,
                    card,
                    card.controllerId,
                    phase,
                    stateView
                )
        )
        .map((a) => ({ id: a.id, oracleText: a.oracleText }));
    return [...fromStack, ...opponentOnly];
}

/** Returns the oracle text for an activated ability by id, or null. Checks
 *  the card's own definition first, then any granted-activated entries on the
 *  passed instance (resolved via the granting card's def). */
export function getAbilityOracleText(
    cardId: string,
    abilityId: string,
    grantedActivatedAbilities?: ReadonlyArray<{
        sourceCardId: string;
        abilityId: string;
        origin?: GrantedAbilityOrigin;
    }>
): string | null {
    const cardDef = getDefinition(cardId);
    const ability = cardDef.activatedAbilities?.find((a) => a.id === abilityId);
    if (ability?.oracleText) return ability.oracleText;
    for (const grant of grantedActivatedAbilities ?? []) {
        if (grant.abilityId !== abilityId) continue;
        // Issue #2943 — THE shared resolver, not a hand-rolled
        // `grantTemplates?.find(...)`. The hand-rolled one dropped every grant
        // whose template lives on the granting card's own
        // `activatedAbilities[]` (an ability COPIED off an exiled card has no
        // `grantTemplates` to find), and dropped it SILENTLY: the engine
        // offered the ability and the stack rendered no text for it.
        const tmpl = resolveGrantedActivatedAbility(
            grant.sourceCardId,
            abilityId,
            grant.origin
        );
        if (tmpl?.oracleText) return tmpl.oracleText;
    }
    return null;
}

/** The cast-copy triggers (ADR 0052) are engine-synthesized:
 *  Storm's (CR 702.40),
 *  Replicate's (CR 702.56),
 *  Conspire's (CR 702.78),
 *  Gravestorm's (CR 702.69),
 *  Epic's upkeep trigger (CR 702.50). No card declares them in
 *  `triggeredAbilities` (they are not per-card DSL/`resolve()` abilities, see
 *  `collectCastTriggers` / `resolveCastCopyTrigger` in `convex/gre/state.ts`),
 *  so their labels can't come from a card-def lookup. Keyed by the trigger
 *  id, which matches the Mechanics Registry row id (`mechanicsRegistry.ts`). */
const CAST_COPY_TRIGGER_ORACLE_TEXT: ReadonlyMap<string, string> = new Map([
    [
        "storm",
        "Storm (When you cast this spell, copy it for each spell cast before it this turn. You may choose new targets for the copies.)",
    ],
    [
        "gravestorm",
        "Gravestorm (When you cast this spell, copy it for each permanent put into a graveyard this turn. You may choose new targets for the copies.)",
    ],
    [
        "replicate",
        "Replicate (When you cast this spell, copy it for each time you paid its replicate cost. You may choose new targets for the copies.)",
    ],
    [
        "conspire",
        "Conspire (When you cast this spell, if its conspire cost was paid, copy it. If the spell has any targets, you may choose new targets for the copy.)",
    ],
    [
        "epic",
        "Epic (At the beginning of each of your upkeeps, copy this spell except for its epic ability. If the spell has any targets, you may choose new targets for the copy.)",
    ],
]);

/** Returns the oracle text for a triggered ability by id, or null. Checks
 *  the card's own definition first, then any granted-triggered entries on the
 *  passed instance (resolved via the granting card's `triggeredGrantTemplates`)
 *  so an anthem-granted trigger (Energy Flux) shows its text on the stack. */
export function getTriggeredAbilityOracleText(
    cardId: string,
    triggeredAbilityId: string,
    grantedTriggeredAbilities?: ReadonlyArray<{
        sourceCardId: string;
        abilityId: string;
    }>
): string | null {
    const castCopyText = CAST_COPY_TRIGGER_ORACLE_TEXT.get(triggeredAbilityId);
    if (castCopyText) return castCopyText;
    // Flanking, dethrone, provoke and melee live on no definition: they are derived from the
    // permanent's live keyword list, printed or granted.
    const liveKeywordText = liveKeywordTriggerOracleText(triggeredAbilityId);
    if (liveKeywordText) return liveKeywordText;
    // `tryGetDefinition` (not throwing): an emblem-sourced trigger's
    // `card.id` is an emblem KEY, absent from the card registry (CR 114 —
    // emblems live in `EMBLEM_REGISTRY`, resolved just below), so a hard
    // `getDefinition` here crashes the stack row (StackRow → this fn).
    const cardDef = tryGetDefinition(cardId);
    const ability = cardDef?.triggeredAbilities?.find(
        (a) => a.id === triggeredAbilityId
    );
    if (ability?.oracleText) return ability.oracleText;
    // CR 114 — an emblem's triggered ability is registered in the emblem
    // registry, not the card registry; resolve its text there so an emblem
    // trigger (Chandra, Torch of Defiance −7) shows its oracle text on the
    // stack instead of throwing.
    const emblemAbility = tryGetEmblemDefinition(
        cardId
    )?.triggeredAbilities?.find((a) => a.id === triggeredAbilityId);
    if (emblemAbility?.oracleText) return emblemAbility.oracleText;
    for (const grant of grantedTriggeredAbilities ?? []) {
        if (grant.abilityId !== triggeredAbilityId) continue;
        const tmpl = tryGetDefinition(
            grant.sourceCardId
        )?.triggeredGrantTemplates?.find((a) => a.id === triggeredAbilityId);
        if (tmpl?.oracleText) return tmpl.oracleText;
    }
    return null;
}

/** Returns the oracle text for a delayed triggered ability (CR 603.7a) by
 *  source card id + delayed trigger id, or null when unknown. Mirrors
 *  `getAbilityOracleText` / `getTriggeredAbilityOracleText` but looks up
 *  `cardDef.delayedTriggers` — a delayed trigger has no granted-ability path
 *  (it is always scheduled by its own source's resolve, never granted
 *  cross-card), so there is no grant-template fallback to check.
 *
 *  An INLINE delayed trigger (DSL `delayedTrigger` Op, ADR 0048) has NO
 *  `cardDef.delayedTriggers[]` row — its `delayedTriggerId` is the shared
 *  constant `INLINE_DELAYED_TRIGGER_ID` — so its text can only come from the
 *  stack item itself. `inlineOracleText` (the item's `delayedOracleText`,
 *  carried across the wire) takes priority, falling back to the card-def
 *  template lookup for the legacy `resolve()`-scheduled path. */
export function getDelayedTriggerOracleText(
    cardId: string,
    delayedTriggerId: string,
    inlineOracleText?: string
): string | null {
    if (inlineOracleText) return inlineOracleText;
    const cardDef = getDefinition(cardId);
    const trigger = cardDef.delayedTriggers?.find(
        (t) => t.id === delayedTriggerId
    );
    return trigger?.oracleText ?? null;
}

/** Which flavour of ability a stack item is (CR 602 / 603), or `null` for a
 *  spell. */
export type StackAbilityKind =
    | "activated"
    | "triggered"
    | "delayed"
    | "reflexive";

export function stackAbilityKindOf(item: {
    abilityId?: string;
    triggeredAbilityId?: string;
    delayedTriggerId?: string;
    reflexiveTrigger?: boolean;
}): StackAbilityKind | null {
    if (item.abilityId) return "activated";
    if (item.triggeredAbilityId) return "triggered";
    // CR 603.12 — a reflexive trigger rides the inline delayed-trigger
    // machinery but players know it as "When you do": the engine's
    // `reflexiveTrigger` flag splits it from a genuine delayed trigger
    // (CR 603.7, e.g. earthbend's return).
    if (item.delayedTriggerId)
        return item.reflexiveTrigger ? "reflexive" : "delayed";
    return null;
}

/**
 * The oracle text of an on-stack (or about-to-be-stacked) ABILITY, whatever
 * flavour it is — activated, triggered, delayed, or the inline body of a
 * reflexive trigger (CR 603.12, ADR 0048).
 *
 * The single resolver for every surface that prints an ability's text. The
 * stack row and the APNAP trigger-ORDER prompt used to each roll their own,
 * and the order prompt only handled `triggeredAbilityId` — so a reflexive
 * ability waiting in the same batch (Inti, Seneschal of the Sun's "When you do,
 * put a +1/+1 counter on target attacking creature", whose stack item is an
 * INLINE delayed trigger carrying its text in `delayedOracleText`) rendered as
 * a blank tile the player was asked to order.
 *
 * Returns null for a spell (no ability id at all) and for an ability whose
 * text can't be resolved.
 */
export function getStackAbilityOracleText(item: {
    card: { id: string };
    abilityId?: string;
    triggeredAbilityId?: string;
    delayedTriggerId?: string;
    reflexiveTrigger?: boolean;
    delayedOracleText?: string;
    grantedSourceCardId?: string;
    grantedAbilityOrigin?: GrantedAbilityOrigin;
    grantedActivatedAbilities?: ReadonlyArray<{
        sourceCardId: string;
        abilityId: string;
        origin?: GrantedAbilityOrigin;
    }>;
    grantedTriggeredAbilities?: ReadonlyArray<{
        sourceCardId: string;
        abilityId: string;
    }>;
}): string | null {
    const kind = stackAbilityKindOf(item);
    if (kind === null) return null;
    if (kind === "activated") {
        // CR 113.1 / 707.9a — the item names the card that prints the ability
        // when it is not the one the source presents (a copy that gained
        // "except it has this ability" presents the land it copied).
        if (item.grantedSourceCardId) {
            const tmpl = resolveGrantedActivatedAbility(
                item.grantedSourceCardId,
                item.abilityId!,
                item.grantedAbilityOrigin
            );
            if (tmpl?.oracleText) return tmpl.oracleText;
        }
        return getAbilityOracleText(
            item.card.id,
            item.abilityId!,
            item.grantedActivatedAbilities
        );
    }
    if (kind === "triggered") {
        return getTriggeredAbilityOracleText(
            item.card.id,
            item.triggeredAbilityId!,
            item.grantedTriggeredAbilities
        );
    }
    return getDelayedTriggerOracleText(
        item.card.id,
        item.delayedTriggerId!,
        item.delayedOracleText
    );
}

/** One line of a modal spell's or modal triggered ability's oracle text as shown
 *  on the stack (CR 601.2b for a spell, CR 603.3c for a trigger — the mode is
 *  ANNOUNCED, and CR 400.2 makes the stack a public zone). */
export type StackModeLine = {
    modeId: string;
    /** The bullet clause for this mode (`SpellMode`/`AbilityMode.oracleText`). */
    oracleText: string;
    /** Short mode label (`SpellMode`/`AbilityMode.label`) — a fallback if
     *  oracleText is thin. */
    label: string;
    /** True for the mode announced when the object went on the stack. */
    chosen: boolean;
    /** Unique within one item's lines: a mode chosen N times (CR 700.2d)
     *  renders N lines, so `modeId` alone does not key them. */
    key: string;
};

/** CR 601.2b / CR 603.3c — for a modal object on the stack that has announced a
 *  mode, returns each declared mode's oracle line flagged with whether it is the
 *  chosen one, so the stack UI can highlight the chosen mode and de-emphasize
 *  the rest — visible to BOTH players: the mode is ANNOUNCED as the object goes
 *  on the stack, and CR 400.2 makes the stack a public zone. Reads
 *  `chosenModeIds`, which survives the wire projection
 *  (`SlimStackItem` keeps every StackItem field but `card`).
 *
 *  Two mode lists feed it, one per announcing object:
 *   - a modal SPELL's `CardDefinition.modes`, locked at cast (issue #1274);
 *   - a modal TRIGGERED ability's `TriggeredAbility.modes`, announced as the
 *     ability was put on the stack (CR 603.3c, issue #2461) — the opponent is
 *     entitled to see which arm they are responding to.
 *
 *  Returns null for a stack item showing no mode: an activated or delayed
 *  ability (their announced mode is not rendered here yet), a non-modal spell
 *  or trigger, an object with no announced mode, or a `chosenModeIds` entry that
 *  doesn't match any declared mode (defensive against a stale id). */
export function getStackModeLines(item: {
    card: Record<string, unknown>;
    chosenModeIds?: readonly string[];
    abilityId?: string;
    triggeredAbilityId?: string;
    delayedTriggerId?: string;
}): StackModeLine[] | null {
    const chosen = item.chosenModeIds ?? [];
    if (chosen.length === 0) return null;
    // `card.id` is `unknown` on the fat engine `StackItem` (Record-typed card)
    // and `string` on the wire `SlimStackItem` — accept both.
    const cardId = item.card.id;
    if (typeof cardId !== "string") return null;
    const def = tryGetDefinition(cardId);
    if (!def) return null;
    // CR 112.1 — a SPELL item carries the card-level mode list; a triggered
    // ability item carries its own ability's. The shared discriminator
    // (`gre/constants.ts`) is structurally typed precisely so the client's
    // `StackItem` satisfies it.
    //
    // The trigger lookup is `findTriggeredAbility`, the SAME
    // printed-plus-granted union the engine announces and resolves through
    // (`gre/copy.ts`, CR 707.9d) — not a bare `def.triggeredAbilities` scan. A
    // modal trigger granted by a copy effect or a `grantTriggeredAbility` Op is
    // announced server-side and must render its mode lines here too; two
    // different lookups for one question is how the client silently drops it.
    const modes:
        | { id: string; label: string; oracleText: string }[]
        | undefined = isSpellStackItem(item)
        ? def.modes
        : item.triggeredAbilityId
          ? findTriggeredAbility(
                item as unknown as CardInstanceState,
                item.triggeredAbilityId
            )?.modes
          : undefined;
    if (!modes || modes.length === 0) return null;
    if (!chosen.every((id) => modes.some((m) => m.id === id))) return null;
    // ADR 0094 (issue #2264) — one line per mode INSTANCE, in printed order
    // with repeats included (CR 700.2d: a mode chosen N times is "treated as
    // if that mode appeared that many times in sequence"), and one
    // de-emphasized line per mode not chosen. With one chosen mode this is
    // exactly the one-line-per-declared-mode caption.
    return modes.flatMap((m): StackModeLine[] => {
        const times = chosen.filter((id) => id === m.id).length;
        const line = {
            modeId: m.id,
            oracleText: m.oracleText,
            label: m.label,
        };
        if (times === 0) {
            return [{ ...line, chosen: false, key: m.id }];
        }
        return Array.from({ length: times }, (_, i) => ({
            ...line,
            chosen: true,
            key: `${m.id}#${i}`,
        }));
    });
}

/** Display state for a card ability in the zoom panel.
 *  - "native": present on the CardDefinition and still effective.
 *  - "granted": added at runtime by an aura/effect (not on the def).
 *  - "lost": present on the card (printed OR granted earlier) but not
 *    effective right now. For a keyword that is a diff of native vs
 *    `instance.staticAbilities` (a Wall losing Defender — the backend has no
 *    explicit field). For an activated/triggered ability it is a "loses all
 *    abilities" static (CR 613.1f — Blood Moon, Humility, Titania's Song),
 *    read off `abilitiesSuppressedBy` with the CR 613.7 timestamp comparison,
 *    so a grant that landed BEFORE the stripper reads lost and one that landed
 *    after does not. */
export type AbilityDisplayState = "native" | "granted" | "lost";

export type DisplayKeyword = {
    name: string;
    state: AbilityDisplayState;
};

export type DisplayActivated = {
    id: string;
    oracleText: string;
    state: AbilityDisplayState;
    /** This ability's paragraph index within the card's printed `oracleText`
     *  (CR 100.6 — the printed line order), when it matches one exactly.
     *  Undefined for a runtime grant (its text comes from another card's
     *  `oracleText`, so no position on THIS card's printed text applies) —
     *  the renderer sorts those after every native row. Lets the preview
     *  interleave activated/triggered rows in printed order instead of a
     *  fixed activated-then-triggered block order (issue: Skyship
     *  Weatherlight's ETB trigger prints BEFORE its activated ability, but a
     *  fixed block order always renders activated first). */
    order?: number;
};

export type DisplayTriggered = {
    id: string;
    oracleText: string;
    state: AbilityDisplayState;
    /** See {@link DisplayActivated.order}. */
    order?: number;
};

/** A rules-text line a token carries outside keywords/activated/triggered —
 *  its static effects and crew rider (issue #12511). */
export type DisplayStatic = {
    oracleText: string;
    state: AbilityDisplayState;
};

export type DisplayAbilities = {
    keywords: DisplayKeyword[];
    statics: DisplayStatic[];
    activated: DisplayActivated[];
    triggered: DisplayTriggered[];
};

/** Decides whether the card preview should print the card's `oracleText`
 *  instead of (or alongside) the structured ability rows. The structured
 *  abilities view (`getDisplayAbilities`) only renders keywords, activated and
 *  triggered abilities — it has NO row for behavior whose rules text lives in
 *  any OTHER field, e.g.:
 *    - `staticEffects[]` (P/T CDA, anthems, keyword grants — CR 611/613)
 *    - `replacementEffects[]` (CR 614 — e.g. Sulfuric Vortex's lifegain lock)
 *    - enter-tapped mechanics (CR 614.12 shocklands, conditional-tapped lands,
 *      plain `entersTapped`)
 *    - `drawReplacement`, `revealsHand`, `extraLandDrops`,
 *      `graveyardPlayPermission`, … and any field added in the future.
 *  For those, and for spells/auras/cards with no structured abilities at all,
 *  the Oracle text is the only place the behavior is described, so it must be
 *  shown. When it is shown, the structured render is suppressed by the caller
 *  to avoid double-printing keywords already covered by the Oracle text.
 *
 *  Root detection is a COVERAGE check, not a field allowlist: comparing the
 *  count of oracle paragraphs to the count of renderable structured rows.
 *  Enumerating every oracle-bearing field (the old approach) silently dropped a
 *  clause the day a new field shipped — the Enduring Renewal (`drawReplacement`
 *  / `revealsHand`) and Icetill Explorer (`extraLandDrops` /
 *  `graveyardPlayPermission`) bug. When the printed Oracle text has MORE
 *  non-empty lines than the structured view can render, at least one clause is
 *  unrepresented, so the full Oracle text is printed. The named-field checks
 *  below remain as an explicit fast-path/safety-net for the CR-documented cases
 *  (they cover the rare shape where an oracle-only clause shares a printed line
 *  with a keyword, so paragraph count alone would undercount). */
export function shouldShowOracleText(
    def: ExpandedCardDefinition | null | undefined,
    types: readonly string[],
    subtypes: readonly string[]
): boolean {
    if (!def?.oracleText) return false;
    const isSpellCard = types.includes("Instant") || types.includes("Sorcery");
    // CR 303.4 — an aura's granted clauses live on `staticEffects`, never on
    // its own `staticAbilities`, so the structured view would hide them.
    const isAura = subtypes.includes("Aura");
    if (isSpellCard || isAura) return true;

    // Rows the structured view (`getDisplayAbilities`) can actually render —
    // mirror its filters: one row per keyword, and only abilities that carry
    // their own `oracleText`.
    const structuredRows =
        (def.staticAbilities?.length ?? 0) +
        (def.activatedAbilities?.filter((a) => a.oracleText).length ?? 0) +
        (def.triggeredAbilities?.filter((a) => a.oracleText).length ?? 0);
    // No structured rows at all → Oracle text is the only description.
    if (structuredRows === 0) return true;

    // Explicit safety-net for the CR-documented oracle-only fields.
    const hasOracleOnlyText =
        (def.staticEffects?.length ?? 0) > 0 ||
        (def.replacementEffects?.length ?? 0) > 0 ||
        def.entersTappedUnlessPay !== undefined ||
        def.entersTappedUnless !== undefined ||
        def.entersTapped === true;
    if (hasOracleOnlyText) return true;

    // Coverage check (root fix): more printed lines than renderable rows means
    // a clause lives in a field the structured view can't show → print it all.
    const oracleParagraphs = def.oracleText
        .split("\n")
        .filter((p) => p.trim().length > 0).length;
    return oracleParagraphs > structuredRows;
}

/** Resolves the abilities to display in the zoom panel for a card. When
 *  `instance` is provided, runtime overrides are reflected:
 *  - keywords on the def but not on the instance are tagged "lost"
 *  - keywords on the instance but not on the def are tagged "granted"
 *  - granted activated abilities (CR 113.1) are appended via grantTemplates
 *  Without an instance, returns the static def view (used by deck builder, etc.). */
export function getDisplayAbilities(
    cardId: string,
    instance?: CardInstance
): DisplayAbilities {
    const def = tryGetDefinition(cardId);
    if (!def)
        return { keywords: [], statics: [], activated: [], triggered: [] };
    const nativeKw = def.staticAbilities ?? [];
    const effectiveKw = instance?.staticAbilities ?? nativeKw;
    const nativeSet = new Set(nativeKw);
    const effectiveSet = new Set(effectiveKw);

    const keywords: DisplayKeyword[] = [];
    for (const k of nativeKw) {
        keywords.push({
            name: k,
            state: effectiveSet.has(k) ? "native" : "lost",
        });
    }
    for (const k of effectiveKw) {
        if (!nativeSet.has(k)) keywords.push({ name: k, state: "granted" });
    }

    // CR 613.1f — a live "loses all abilities" static (Blood Moon on a nonbasic
    // land, Humility, Titania's Song). Its layer timestamp decides which GRANTS
    // it reached (CR 613.7): the SAME comparison the engine's effective-ability
    // readers make, imported rather than re-derived so the preview can never
    // claim an ability the board won't offer.
    const strippedAt = instance
        ? abilityLossTimestamp(instance as unknown as CardInstanceState)
        : null;
    const grantState = (seq: number | undefined): AbilityDisplayState =>
        grantOutrankedByAbilityLoss(seq, strippedAt) ? "lost" : "granted";
    const nativeState: AbilityDisplayState =
        strippedAt === null ? "native" : "lost";

    // Printed-order lookup (CR 100.6): the position of an ability's own
    // `oracleText` within the card's full printed text, when it matches one
    // paragraph exactly. `-1` (not found) maps to `undefined` — same
    // "sorts last" bucket a runtime grant's cross-card text already falls
    // into, since neither has a position on THIS card's printed text.
    // A token has no `oracleText`: its static effects and crew rider print from
    // the token id's own keys (issue #12511), so a registered and a cold-decoded
    // definition show the same lines. Struck through like any native ability
    // under a "loses all abilities" effect (CR 613.1f).
    const statics: DisplayStatic[] = def.oracleText
        ? []
        : tokenRulesTextLines(
              tokenStaticEffectKeysOfId(cardId),
              def.crewPowerBonus,
              def.saddlePowerBonus
          ).map((oracleText) => ({ oracleText, state: nativeState }));

    const paragraphs = (def.oracleText ?? "").split("\n").map((p) => p.trim());
    const paragraphOrder = (text: string): number | undefined => {
        const i = paragraphs.indexOf(text.trim());
        return i === -1 ? undefined : i;
    };

    const activated: DisplayActivated[] = (def.activatedAbilities ?? [])
        .filter((a) => a.oracleText)
        .map((a) => ({
            id: a.id,
            oracleText: a.oracleText,
            state: nativeState,
            order: paragraphOrder(a.oracleText),
        }));
    // CR 707.9a — an ability a copy effect made part of the copiable values
    // ("except it has this ability", Thespian's Stage): the same rows, and
    // the same skip, the engine's `getEffectiveActivatedAbilities` offers.
    for (const gained of instance
        ? gainedThroughCopy(instance as unknown as CardInstanceState)
        : []) {
        if (gained.sourceCardId === cardId) continue;
        const tmpl = resolveGrantedActivatedAbility(
            gained.sourceCardId,
            gained.abilityId,
            "card-abilities"
        );
        if (!tmpl?.oracleText) continue;
        activated.push({
            id: tmpl.id,
            oracleText: tmpl.oracleText,
            state: nativeState,
        });
    }
    for (const grant of instance?.grantedActivatedAbilities ?? []) {
        // Issue #2943 — same shared resolver as the engine's
        // `getEffectiveActivatedAbilities`, so this list marks exactly the rows
        // the engine offers. The hand-rolled `grantTemplates?.find(...)` this
        // replaces `continue`d past an ability-COPY grant.
        const tmpl = resolveGrantedActivatedAbility(
            grant.sourceCardId,
            grant.abilityId,
            grant.origin
        );
        if (!tmpl?.oracleText) continue;
        activated.push({
            id: tmpl.id,
            oracleText: tmpl.oracleText,
            state: grantState(grant.seq),
        });
    }

    const triggered: DisplayTriggered[] = (def.triggeredAbilities ?? [])
        .filter((a) => a.oracleText)
        .map((a) => ({
            id: a.id,
            oracleText: a.oracleText,
            state: nativeState,
            order: paragraphOrder(a.oracleText),
        }));
    // CR 113.1 — anthem-granted triggers (Energy Flux) live on the granting
    // card's `triggeredGrantTemplates`, not on this card's def.
    for (const grant of instance?.grantedTriggeredAbilities ?? []) {
        const sourceDef = tryGetDefinition(grant.sourceCardId);
        const tmpl = sourceDef?.triggeredGrantTemplates?.find(
            (a) => a.id === grant.abilityId
        );
        if (!tmpl?.oracleText) continue;
        triggered.push({
            id: tmpl.id,
            oracleText: tmpl.oracleText,
            state: grantState(grant.seq),
        });
    }

    // A granted KEYWORD is often implemented as a keyword row plus the
    // triggered/activated ability that gives it its rules text (granting ward
    // adds both `staticAbilities: ["ward {1}"]` and the "Whenever this
    // permanent becomes the target …" trigger). Printing both lists the same
    // ability twice — once bare, once with its reminder text. The keyword row
    // is the canonical, compact one, so drop any ability row that merely
    // restates a keyword already shown.
    // Scoped to GRANTED rows on both sides: a card's own printed text is its
    // author's business (a native ability is never a duplicate of a native
    // keyword row by accident), and narrowing keeps the filter from ever
    // swallowing a real printed ability that happens to open with a keyword
    // word.
    const grantedKeywords = keywords
        .filter((k) => k.state === "granted")
        .map((k) => capitalizeKeyword(k.name).toLowerCase());
    const restatesGrantedKeyword = (state: string, oracleText: string) =>
        state === "granted" &&
        grantedKeywords.some((kw) => oracleText.toLowerCase().startsWith(kw));

    return {
        keywords,
        statics,
        activated: activated.filter(
            (a) => !restatesGrantedKeyword(a.state, a.oracleText)
        ),
        triggered: triggered.filter(
            (t) => !restatesGrantedKeyword(t.state, t.oracleText)
        ),
    };
}

/** The abilities the card preview should render below the type line.
 *
 *  When printed Oracle text is shown, it already covers the card's NATIVE
 *  abilities, so re-printing the structured view would duplicate them. But
 *  printed text is fixed — it can't reflect runtime grants that live on the
 *  instance: a granted keyword (e.g. landwalk), a granted activated ability,
 *  or a keyword LOST at runtime. Those deltas are surfaced even alongside
 *  Oracle text so they appear while the effect is active and disappear when it
 *  ends (#156). When Oracle text is not shown, the full structured set
 *  renders. */
export function resolvePreviewAbilities(
    abilities: DisplayAbilities,
    showOracleText: boolean
): DisplayAbilities {
    if (!showOracleText) return abilities;
    return {
        keywords: abilities.keywords.filter((k) => k.state !== "native"),
        statics: abilities.statics.filter((s) => s.state !== "native"),
        // `!== "native"` on all three, not `=== "granted"`: a LOST row is a
        // runtime delta too (CR 613.1f), and the printed text above it says the
        // opposite of the truth while it applies.
        activated: abilities.activated.filter((a) => a.state !== "native"),
        triggered: abilities.triggered.filter((t) => t.state !== "native"),
    };
}

/** Display strings for internal `staticAbilities` markers — keywords whose
 *  identifier is a slug rather than the printed Oracle keyword. Real MTG
 *  evergreen keywords (flying, trample, first strike, …) are not listed
 *  here; they round-trip through `capitalizeKeyword` and render as
 *  "Flying" / "Trample" / "First strike" / etc. unchanged. */
const KEYWORD_DISPLAY: Record<string, string> = {
    "does-not-untap":
        "This permanent doesn't untap during its controller's untap step.",
    "skip-untap-step": "Players skip their untap steps.",
};

/** Renders a `staticAbilities` keyword for display. Internal slug keywords
 *  (the ones whose name reveals an implementation detail rather than the
 *  printed Oracle phrasing — e.g. `skip-untap-step`) are mapped to their
 *  Oracle line via `KEYWORD_DISPLAY`. Everything else falls back to a
 *  simple first-letter capitalization: the name only. The player-facing
 *  sentence under a keyword row is added by the preview
 *  (`keywordReminderForDeclared`), never folded into this name. */
export function capitalizeKeyword(k: string): string {
    if (!k) return k;
    const mapped = KEYWORD_DISPLAY[k];
    if (mapped) return mapped;
    return k.charAt(0).toUpperCase() + k.slice(1);
}

/** Builds an MTG-style type line: "[Supertypes] [Types] — [Subtypes]".
 *  The em-dash separator is omitted when there are no subtypes. */
export function formatTypeLine(
    types: string[] | undefined,
    subtypes: string[] | undefined,
    supertypes: string[] | undefined,
    grantedSubtypes?: ReadonlySet<string>
): string {
    const left = [...(supertypes ?? []), ...(types ?? [])].join(" ");
    // Same "[+] " marker the keyword rows use for a granted ability (issue
    // #3324): a subtype a static effect added reads apart from printed ones.
    const right = displaySubtypes(subtypes ?? [])
        .map((s) => (grantedSubtypes?.has(s) ? `[+] ${s}` : s))
        .join(" ");
    return right ? `${left} — ${right}` : left;
}

/** CR 613.1d — subtypes a layer-4 effect ADDED to this permanent: those the
 *  wire's provenance rows (`grantedSubtypes`, `grantedSubtypesAdd`) name and
 *  the printed definition does not. Empty without an instance (issue #3324). */
export function grantedSubtypeNames(
    instance:
        | {
              grantedSubtypes?: { subtypes: string[] }[];
              grantedSubtypesAdd?: { subtype: string }[];
          }
        | undefined,
    printed: readonly string[] | undefined
): Set<string> {
    const out = new Set<string>();
    if (!instance) return out;
    const native = new Set(printed ?? []);
    for (const row of instance.grantedSubtypes ?? [])
        for (const s of row.subtypes) if (!native.has(s)) out.add(s);
    for (const row of instance.grantedSubtypesAdd ?? [])
        if (!native.has(row.subtype)) out.add(row.subtype);
    return out;
}

const MANA_DISPLAY_COLORS = ["W", "U", "B", "R", "G", "C"] as const;

/** Returns true if `pool` fully covers a numeric `cost` (CR 118.3). Mirrors
 *  the server-side `isManaCostCovered` for UI affordances such as enabling
 *  the "Pay" button on a may-pay prompt only when the player's mana pool
 *  can actually pay the cost. Treats `cost.X` as additional generic mana
 *  payable from any color. Does NOT handle `X: "X"` (variable cost) — by
 *  the time the cost reaches the UI it has been normalized to a number. */
export function isManaCostCovered(pool: ManaPool, cost: ManaCost): boolean {
    const remainingPool: Record<string, number> = {};
    let coloredRemaining = 0;
    for (const c of MANA_DISPLAY_COLORS) {
        const need = cost[c] ?? 0;
        if (need > 0 && (pool[c] ?? 0) < need) return false;
        remainingPool[c] = (pool[c] ?? 0) - need;
        coloredRemaining += remainingPool[c];
    }
    // CR 202.1a (issue #1738) — each guild-hybrid pip consumes one mana of
    // either of its colours. Delegates to the ENGINE's matching so the client
    // affordance and the server's `isManaCostCovered` can never disagree about
    // which pools pay which pips (a per-pip greedy here would gray out a
    // payable cast).
    //
    // Both cost SHAPES reach this helper and must be handled: a card's PRINTED
    // cost carries the `hybrid` colour-pair array, while a live
    // `PendingCast.manaCost` / `PendingActivation.manaCost` is already
    // NORMALIZED and carries the pips as composite `"R/W"` keys. They never
    // coexist on one object, so reading both is safe — and reading only one of
    // them leaves the other's pips invisible (the payment banner would call a
    // hybrid cast fully paid with an empty pool).
    const hybridPips = [
        ...(cost.hybrid ?? []),
        ...normalizedHybridPips(cost as Record<string, number>),
    ];
    if (hybridPips.length > 0) {
        const spent = assignHybridPips(remainingPool, hybridPips);
        if (!spent) return false;
        for (const amount of Object.values(spent)) coloredRemaining -= amount;
    }
    const generic = typeof cost.X === "number" ? cost.X : 0;
    return coloredRemaining >= generic;
}

/** CR 605.1a / 601.2f — can the controller afford the MANA leg of this
 *  source's own tap-for-mana activation cost, or REACH it by tapping something
 *  else? A filter/upgrader rock ("{1}, {T}: Add one mana of any color" — Mana
 *  Cylix, Celestial Prism, Chromatic Star/Sphere, Barbed Sextant, Implements of
 *  Sacrifice, Standing Stones; "{G}, {T}: Add {R}" — Fire Sprites) charges mana
 *  to activate, and the server pays it from the pool before adding the produced
 *  mana (`applyManaAbilityManaCost`, `convex/game.ts`).
 *
 *  Deliberately PERMISSIVE, mirroring `getStackAbilities` (which never hides an
 *  ability for want of mana): the server AUTO-TAPS the player's other sources to
 *  fund the cost (`autoTapForManaAbilityCost`), exactly as paying a spell does,
 *  so a floating pool is not a precondition — only the total absence of any way
 *  to produce mana is. A pool-exact mirror here greyed the rock out whenever the
 *  player hadn't manually pre-floated the mana, a cliff no other cost has.
 *
 *  True for the overwhelmingly common no-mana-cost mana ability, and true when
 *  the source exposes no activated mana ability at all (a basic land's
 *  intrinsic subtype tap) — this predicate only ever SUBTRACTS the hopeless
 *  case, it never grants tappability on its own.
 *
 *  CR 605.1a (issue #3384) — reasons PER OPTION, over every mana ability the
 *  card exposes, not over `getActivatedManaAbility`'s FIRST one. A source
 *  whose costed ability is not its first (Arena of Glory: free "{T}: Add {R}"
 *  then "{R}, {T}, Exert this land: Add {R}{R}") had its whole affordance
 *  decided by an ability the player may not be activating — permissively in
 *  that direction, and in the mirror shape (a costed FIRST ability beside a
 *  free second) it greyed out a source that was payable all along. The card is
 *  tappable while ANY of its options is payable or reachable; the server
 *  re-validates the SPECIFIC option the submitted index resolves to. */
export function canAffordManaAbilityCost(
    card: CardInstance,
    pool: ManaPool,
    battlefield: ReadonlyArray<CardInstance> = [],
    manaGateView?: TriggerStateView
): boolean {
    const abilities = clientManaAbilities(card, manaGateView);
    if (abilities.length === 0) return true;
    // Any OTHER untapped mana source the engine's auto-tap could reach for.
    // Colour-blind on purpose: the server runs the real solver and rejects a
    // genuinely unpayable colour, the same way it rejects an unpayable spell
    // after auto-tap falls short. Computed once — it is the same answer for
    // every option.
    const canReachMoreMana = () =>
        battlefield.some(
            (c) =>
                c.id !== card.id &&
                c.isTapped !== true &&
                hasManaAbility(c, manaGateView)
        );
    return abilities.some((ability) => {
        const cost = ability.cost.mana;
        if (!cost) return true;
        // A live activation cost is already numeric — an `X: "X"` mana ability
        // doesn't exist in the catalogue, and `isManaCostCovered` can't read one.
        if (typeof cost.X === "string") return true;
        if (isManaCostCovered(pool, cost)) return true;
        return canReachMoreMana();
    });
}

/** Serializes a ManaCost into the symbol-token form used by formatOracleText
 *  (e.g. `{ X: 2, R: 1 }` → "{2}{R}"). String X (variable cost) renders as
 *  "{X}". Returns "" when undefined or empty. */
export function manaCostToString(cost?: ManaCost): string {
    if (!cost) return "";
    const parts: string[] = [];
    const x = cost.X;
    if (typeof x === "string") {
        // `{X}{X}` costs (Recall) repeat the variable symbol `xFactor` times.
        const factor =
            typeof cost.xFactor === "number" && cost.xFactor > 0
                ? cost.xFactor
                : 1;
        for (let i = 0; i < factor; i++) parts.push(`{${x}}`);
    }
    // Fixed generic mana renders as ONE numeral symbol, ordered after {X} and
    // before the colored pips (CR 107.4 / 202.1). Two encodings feed it: numeric
    // `X` (the fixed-generic convention when there is no variable X — Grizzly
    // Bears `{ X: 1, G: 1 }`) and the explicit `generic` key (used when a
    // variable {X} coexists with fixed generic — Dominate
    // `{ X: "X", generic: 1, U: 2 }` → {X}{1}{U}{U}). Summing them collapses
    // both — and the rare both-at-once — into a single {N}; the `generic` key
    // was previously dropped entirely, so any card using it lost its generic
    // pip (Dominate showed {X}{U}{U}, Soul Burn `{ generic: 2, ... }` lost {2}).
    const genericFromX = typeof x === "number" && x > 0 ? x : 0;
    const generic = genericFromX + (cost.generic ?? 0);
    if (generic > 0) parts.push(`{${generic}}`);
    for (const c of MANA_DISPLAY_COLORS) {
        const n = cost[c] ?? 0;
        for (let i = 0; i < n; i++) parts.push(`{${c}}`);
    }
    // CR 107.4f — Phyrexian pips render as `{<color>/P}` tokens (Dismember
    // `{1}{B/P}{B/P}`), after the colored pips. The oracle-text tokenizer maps
    // `{B/P}` → the `B_P.svg` symbol asset (slash → underscore).
    if (cost.phyrexian) {
        for (const c of MANA_DISPLAY_COLORS) {
            const n = cost.phyrexian[c] ?? 0;
            for (let i = 0; i < n; i++) parts.push(`{${c}/P}`);
        }
    }
    // CR 202.1a (issue #1738) — guild-hybrid pips render as `{R/W}` tokens,
    // after the colored pips, in the same canonical colour order the payment
    // layer keys them by. The oracle-text tokenizer maps `{R/W}` → the
    // `R_W.svg` symbol asset (slash → underscore), exactly as for `{B/P}`.
    //
    // Print-order decision (issue #1740): this is CANONICAL order
    // (generic → single-colour → Phyrexian → hybrid), not literal printed
    // order — a hybrid pip declared BEFORE a colored pip in the printed cost
    // (e.g. a hypothetical `{R/W}{R}`) would still render as `{R}{R/W}`
    // here. `ManaCost` splits colored requirements and `hybrid`/`phyrexian`
    // into separate keys/fields specifically so the cost is a canonical bag,
    // not an ordered token list (CR 202.1's own printed order is a rendering
    // convention, not a rules requirement — CR 601.2f resolves the pips by
    // colour/kind, never by print position). No catalogue card currently
    // mixes a hybrid pip with a single-colour pip — the three shipped
    // hybrid-cost cards (Hogaak `{5}{B/G}{B/G}`, Figure of Destiny `{R/W}`,
    // Figure of Fable `{G/W}`) are all pure generic-plus-hybrid, zero
    // single-colour pips — so this canonical ordering is not yet
    // distinguishable from printed order by any shipped card; if one ever
    // does mix them, add an explicit `printOrder` field to `ManaCost` rather
    // than threading positional info through the generic/hybrid split.
    for (const pip of [
        ...(cost.hybrid ?? []),
        ...normalizedHybridPips(cost as Record<string, number>),
    ]) {
        // CR 601.2h — a one-colour restricted X point pairs its colour with
        // itself, and shows as that colour's symbol.
        parts.push(
            pip[0] === pip[1]
                ? `{${pip[0]}}`
                : `{${hybridCostKey(pip[0], pip[1])}}`
        );
    }
    // CR 107.4e — monocolour hybrid pips render as `{2/W}`; the oracle-text
    // tokenizer maps them to the `2_W.svg` asset (slash → underscore).
    for (const pip of cost.hybridGeneric ?? []) {
        parts.push(`{${pip.generic}/${pip.color}}`);
    }
    return parts.join("");
}

/** CR 107.4f — one mana-vs-life split option for a Phyrexian cast. `lifePips` is
 *  the number of `{C/P}` pips paid with 2 life each (the rest with the pip's
 *  colour of mana); `label` is the oracle-text-token string the picker renders
 *  (e.g. `"{B} + 2 life"`). */
export type PhyrexianSplitChoice = { lifePips: number; label: string };

/** CR 107.4f — the split options a caster chooses between for a Phyrexian-mana
 *  card in hand, derived from the server-authoritative `phyrexianOptions` the
 *  projection attaches (the affordable `lifePips` values) and the card's printed
 *  `{C/P}` pips. Life is assigned to the FIRST `lifePips` pips in WUBRG order
 *  (matching the engine's `phyrexianManaAdditions`), so each option's mana part
 *  is the remaining pips. Empty (no picker) unless there are ≥ 2 real options —
 *  the projection already gates that, this re-checks for safety. */
export function phyrexianSplitChoices(
    card: CardInstance
): PhyrexianSplitChoice[] {
    const options = card.phyrexianOptions;
    if (!options) return [];
    return phyrexianSplitChoicesForCost(
        getDefinition(card.card.id).manaCost,
        options
    );
}

/** CR 107.4f — the picker rows for a Phyrexian cost and its `lifePips`
 *  options: the cast path feeds the projection's `phyrexianOptions`, the
 *  activation path `phyrexianActivationLifePipOptions` (`convex/gre/
 *  phyrexian.ts`, re-validated by the server). Empty (no picker) unless there
 *  are ≥ 2 real options. */
export function phyrexianSplitChoicesForCost(
    cost: ManaCost | undefined,
    options: readonly number[]
): PhyrexianSplitChoice[] {
    if (options.length < 2) return [];
    const phy = cost?.phyrexian;
    if (!phy) return [];
    const pipColors: Color[] = [];
    for (const c of MANA_DISPLAY_COLORS) {
        const n = phy[c] ?? 0;
        for (let i = 0; i < n; i++) pipColors.push(c);
    }
    return options.map((lifePips) => {
        // Life pays the first `lifePips` pips; the rest are paid with mana.
        const manaPips = pipColors.slice(lifePips);
        const manaPart = manaPips.map((c) => `{${c}}`).join("");
        // CR 107.4f — 2 life per pip.
        const lifePart = lifePips > 0 ? `${lifePips * 2} life` : "";
        const label =
            manaPart && lifePart
                ? `${manaPart} + ${lifePart}`
                : manaPart || lifePart;
        return { lifePips, label };
    });
}

/** Normalized `may-pay` cost shape (CR 117.3a / 118.4 / 702.24). Mirrors the
 *  backend `normalizeMayPayCost` so the UI affordability gate and the cost
 *  label read the same shape whether the cost arrived as a bare `ManaCost`
 *  (mana-only) or the `{ mana?, life?, sacrifice? }` union (ADR 0042). */
export interface NormalizedMayPayCost {
    mana?: ManaCost;
    life?: number;
    /** PERMANENT leg (CR 701.21 sacrifice / 400.7 return, ADR 0079). `count`
     *  is either a fixed cardinal ("sacrifice N") or a summed-power threshold
     *  `{ minTotalPower }` (CR 118, Phyrexian Dreadnought — "sacrifice any
     *  number of matching permanents with total power ≥ N"). The `filter` is
     *  dropped here (the UI reads it off the raw cost via
     *  {@link mayPaySacrificeCount}); `action` is kept because it words the
     *  prompt. */
    permanent?: {
        action: "return" | "sacrifice";
        count: number | { minTotalPower: number };
    };
    /** HAND leg (CR 701.9 discard / 701.13 exile, issue #899 / ADR 0079).
     *  Fixed cardinals only — the payer picks exactly the summed requirement
     *  count of distinct cards from hand. */
    hand?: {
        action: "exile" | "discard";
        /** Per-requirement filter carried THROUGH (CR 118.9, PR #1963 review
         *  round 2): dropping it here made every UI consumer of the hand leg
         *  read as unconstrained — the fail-open shape that let Pay enable on a
         *  hand of non-matching cards. */
        requirements: { filter: EffectCardFilter; count: number }[];
    };
    /** Energy leg (CR 122.1, issue #1194). Fixed count only — "pay
     *  {E}{E}{E}" (Guide of Souls). Mirrors the backend `CostLegs.energy`
     *  leg 1:1. */
    energy?: number;
    /** Graveyard leg (CR 118.3 / 118.12a): `count` cards matching `filter`
     *  leave the payer's graveyard. Mirrors the backend `CostLegs.graveyard`
     *  leg 1:1 — the filter is carried so the Pay gate prices the leg through
     *  the engine's own candidate function. A may-pay pays only the
     *  `"return"` action; the positional `"exile"` one is
     *  alternative-cost-only and reads as unaffordable here. */
    graveyard?: CostLegs["graveyard"];
    /** Behold leg (CR 701.4a) — the may-pay-only `MayPayLegs.behold`. Carried
     *  whole: the Pay gate prices it through the engine's own candidate
     *  functions (`convex/gre/behold.ts`). */
    behold?: BeholdCost;
}

function isMayPayUnion(
    cost: MayPayCost
): cost is Exclude<MayPayCost, ManaCost> {
    return (
        "mana" in cost ||
        "life" in cost ||
        "permanent" in cost ||
        "hand" in cost ||
        "energy" in cost ||
        "graveyard" in cost ||
        "behold" in cost
    );
}

/** Widens either `may-pay` cost shape to `{ mana?, life?, sacrifice?,
 *  discard?, energy? }`. */
export function normalizeMayPayCost(cost: MayPayCost): NormalizedMayPayCost {
    if (isMayPayUnion(cost)) {
        return {
            ...(cost.mana ? { mana: cost.mana } : {}),
            ...(cost.life !== undefined ? { life: cost.life } : {}),
            ...(cost.permanent
                ? {
                      permanent: {
                          action: cost.permanent.action,
                          count: cost.permanent.count,
                      },
                  }
                : {}),
            ...(cost.hand
                ? {
                      hand: {
                          action: cost.hand.action,
                          requirements: cost.hand.requirements.map((r) => ({
                              filter: r.filter,
                              count: r.count,
                          })),
                      },
                  }
                : {}),
            ...(cost.energy !== undefined ? { energy: cost.energy } : {}),
            ...(cost.graveyard ? { graveyard: { ...cost.graveyard } } : {}),
            ...(cost.behold ? { behold: cost.behold } : {}),
        };
    }
    return { mana: cost as ManaCost };
}

/** UI affordability gate for a `may-pay` cost union (CR 118.3). The mana leg
 *  must be coverable by `pool`, or by `pool` plus the sources an Auto-Tap plan
 *  would tap (`manaAutoTappable`); `life` must be ≤ the chooser's life; the
 *  sacrifice leg needs at least `count` candidate permanents. Life / sacrifice
 *  candidate counts come from the caller (the UI knows the chooser's life and a
 *  precomputed candidate count). A cost with no constraining leg is affordable. */
export function mayPayCanAfford(
    cost: MayPayCost | undefined,
    pool: ManaPool,
    chooserLife: number,
    sacrificeCandidateCount: number,
    /** Extra mana the mana leg may draw on beyond `pool` (CR 106.6, ADR 0042) —
     *  restricted mana whose restriction the choice permits (e.g.
     *  cumulative-upkeep mana from Adarkar Unicorn / Snowfall). Already filtered
     *  to the eligible restriction by the caller and merged here so the Pay
     *  button enables when restricted + fungible mana together cover the cost. */
    extraMana?: ManaPool,
    /** Summed PRINTED power of the chooser's matching sacrifice candidates
     *  (CR 118). Required only for a threshold-mode sacrifice leg
     *  (`{ minTotalPower }`, Phyrexian Dreadnought); ignored for a fixed-count
     *  leg, which gates on `sacrificeCandidateCount` instead. */
    sacrificeCandidatePower?: number,
    /** The chooser's VISIBLE hand cards (CR 701.9 / 118.9, issue #899).
     *  Required for a discard leg — affordable iff every requirement can be
     *  covered by DISTINCT hand cards matching ITS filter. Ignored for a cost
     *  with no discard leg. Cards, not a COUNT: a summed-count gate enabled Pay
     *  on a hand full of non-matching cards and the server then threw (PR #1963
     *  review round 2). */
    hand?: readonly MayPayHandCard[],
    /** The chooser's current energy counters (CR 122.1, issue #1194). Required
     *  for an energy leg — affordable iff the chooser holds at least `energy`
     *  counters. Ignored for a cost with no energy leg. Survives the wire
     *  projection as `PlayerState.energyCounters`. */
    chooserEnergy?: number,
    /** The chooser's graveyard (CR 118.3 / 118.12a). Required for a
     *  graveyard leg — affordable iff at least `count` cards match its filter,
     *  priced through the engine's `mayPayGraveyardCandidates`. The graveyard
     *  is public, so the projected pile is the whole pile. */
    graveyard?: readonly MayPayHandCard[],
    /** CR 608.2g — an Auto-Tap plan covers what the pool is short of on the
     *  mana leg: the wire's `manaAutoTappable`, the server planner's own
     *  verdict. Accepting taps and pays in the one mutation. */
    manaAutoTappable?: boolean
): boolean {
    if (!cost) return true;
    const norm = normalizeMayPayCost(cost);
    const effectivePool: ManaPool = extraMana ? { ...pool } : pool;
    if (extraMana) {
        for (const [c, n] of Object.entries(extraMana)) {
            effectivePool[c] = (effectivePool[c] ?? 0) + (n ?? 0);
        }
    }
    if (
        norm.mana &&
        !manaAutoTappable &&
        !isManaCostCovered(effectivePool, norm.mana)
    ) {
        return false;
    }
    if (norm.life !== undefined && chooserLife < norm.life) return false;
    if (norm.permanent) {
        if (typeof norm.permanent.count === "object") {
            // CR 118 threshold mode — affordable iff the matching candidates'
            // summed printed power reaches the required total.
            if (
                (sacrificeCandidatePower ?? 0) <
                norm.permanent.count.minTotalPower
            ) {
                return false;
            }
        } else if (sacrificeCandidateCount < norm.permanent.count) {
            return false;
        }
    }
    if (norm.hand && !assignMayPayHandCards(hand ?? [], norm.hand)) {
        return false;
    }
    if (norm.energy !== undefined && (chooserEnergy ?? 0) < norm.energy) {
        return false;
    }
    if (
        norm.graveyard &&
        (norm.graveyard.action === "exile" ||
            mayPayGraveyardCandidates(graveyard ?? [], norm.graveyard).length <
                norm.graveyard.count)
    ) {
        return false;
    }
    return true;
}

/** Adapts a client `CardInstance` to the engine's `MatchablePermanent` shape
 *  (`convex/cards/filters.ts`) so a `may-pay` PERMANENT leg's affordability
 *  gate (`mayPaySacrificeCount` / `mayPaySacrificePower`) can run the REAL
 *  `matchesPermanentFilter` instead of a hand-duplicated client mirror —
 *  duplicating the matcher is exactly how it drifted (issue #1938 fixup): the
 *  mirror had no `excludeSubtypes` branch, so the Planeshift Lair cycle's
 *  "non-Lair land" return-leg filter silently matched every land (Lairs
 *  included), and the Pay button enabled with zero legal return candidates.
 *  `types`/`subtypes` are optional on the wire (`CardInstance`) but required
 *  by `MatchablePermanent` — default to `[]`, the engine's own fail-closed
 *  default for a permanent with no printed types/subtypes.
 *
 *  Exported (not just for `mayPaySacrificeCount`/`mayPaySacrificePower`) so
 *  `card-utils.test.ts`'s `MIRROR_CENSUS` parity guard exercises this EXACT
 *  production derivation rather than a hand-duplicated test-only copy — a
 *  second copy is exactly how the `excludeSubtypes` gap above went unnoticed
 *  (issue #1938 fixup 2). See `MIRROR_CENSUS` below for which
 *  `PermanentFilter` fields this adapter populates. */
export function toMatchablePermanent(
    card: CardInstance,
    /** Projected `{ turn, controlChangedThisTurn }`. Required only by the two
     *  turn-scoped derived flags below; omitted, both stay undefined and their
     *  filters fail closed. `turn` must be the ENGINE turn
     *  (`useGameContext().engineTurn` / `GameState.turn`), never the board's
     *  display counter — see `matchesPermanentFilter`'s note. */
    turnState?: ControlContinuityView
): MatchablePermanent {
    return {
        id: card.id,
        types: card.types ?? [],
        subtypes: card.subtypes ?? [],
        staticAbilities: card.staticAbilities ?? [],
        controllerId: card.controllerId,
        // CR 202.2 / 613.1d — the single colour authority (layer-5 override
        // SETS, `grantedColors` UNION), same one `buildTriggerStateView` uses.
        colors: getEffectiveColors(card as unknown as PermanentView),
        // CR 205.4a — live supertypes, for a permanent leg's `supertypes` /
        // `excludeSupertypes` clause ("sacrifice a nonbasic land"). No shipped
        // may-pay permanent leg uses it yet (latent-only); populated so one
        // that does doesn't silently fail open the way `excludeSubtypes` did.
        supertypes: liveSupertypesOf(card),
        power: card.power,
        toughness: card.toughness,
        isAttacking: card.isAttacking,
        isBlocking: card.isBlocking,
        isTapped: card.isTapped,
        // CR 702.171b — the saddled designation crosses the wire verbatim.
        saddled: card.saddled,
        // CR 702.185a — so does the warp marker.
        warped: card.warped,
        // CR 111.5 / 701.21 — token-ness, for a permanent leg's `isToken`
        // clause ("sacrifice a nontoken permanent"). `card.isToken` crosses
        // the wire (`slimCard` forwards it unchanged) — populated so a filter
        // that uses it doesn't silently fail OPEN the way `excludeSubtypes`
        // did (issue #1938 fixup 2): `undefined` reads as "not a token" in
        // `matchesPermanentFilter`'s boolean-equality check, which would let
        // an ACTUAL token through an `isToken: false` filter.
        isToken: card.isToken,
        // CR 111 / 707.1 — token provenance, for a permanent leg's
        // `createdBy` clause (Tetravus-style "tokens created with this").
        // Same wire/fail-open reasoning as `isToken` above.
        createdBy: card.createdBy,
        // CR 400.7 — "entered the battlefield this turn": the same
        // `enteredOnTurn === turn` derivation the server does
        // (`convex/gre/state.ts`), now that the turn number is available.
        // Closes the gap the census recorded against this key.
        ...(turnState
            ? {
                  enteredThisTurn: card.enteredOnTurn === turnState.turn,
                  // "…that they controlled since the beginning of the turn" —
                  // the ONE engine authority, shared with the server
                  // (ADR 0074: the frontend may import pure engine modules).
                  controlledSinceTurnStart: hasControlledSinceTurnStart(
                      turnState,
                      card
                  ),
              }
            : {}),
    };
}

/** Compile-time census of every `PermanentFilter` field's client-side support,
 *  keyed by `keyof PermanentFilter` so adding a NEW field to `PermanentFilter`
 *  (`convex/cards/filters.ts`) breaks `tsc` here until this census is updated
 *  — the fix for the parity guard rotting silently (issue #1938 fixup 2): a
 *  hand-maintained test `cases` array has no such property, and
 *  `controllerRelation` / `isToken` / `name` / `enteredThisTurn` /
 *  `powerAtLeast` / `instanceIds` / `excludeInstanceIds` / `createdBy` all
 *  went unmirrored while that guard stayed green.
 *
 *  - `"mirrored"` — supported by BOTH the may-pay engine-matcher path
 *    (`toMatchablePermanent` + the real `matchesPermanentFilter`) AND the
 *    older `ClientPermanentFilter` mirror above (used for board highlighting).
 *    `card-utils.test.ts`'s parity guard asserts every `"mirrored"` key has at
 *    least one `MIRRORED_CASES` entry, run through BOTH paths.
 *  - `"adapter-only"` — supported by the engine-matcher path only
 *    (`toMatchablePermanent` populates the underlying `MatchablePermanent`
 *    field); NOT supported by the `ClientPermanentFilter` mirror, which has no
 *    field for it (no shipped board-highlight filter needs it yet). The
 *    parity guard asserts every `"adapter-only"` key has at least one
 *    `ADAPTER_ONLY_CASES` entry, run through the engine-matcher path only.
 *  - `"intentionally-absent"` — supported by NEITHER path today, with the
 *    reason recorded inline below rather than left as a scattered comment. */
export type MirrorStatus = "mirrored" | "adapter-only" | "intentionally-absent";

export const MIRROR_CENSUS: Record<keyof PermanentFilter, MirrorStatus> = {
    // — mirrored: ClientPermanentFilter has the field + a parity test case —
    types: "mirrored",
    excludeTypes: "mirrored",
    requireTypes: "mirrored",
    subtypes: "mirrored",
    excludeSubtypes: "mirrored",
    // Mirrored on BOTH paths, both LIVE (`liveSupertypesOf`), the authority the
    // server's `matchesPermanentFilter` injects as `ctx.supertypesOf`.
    excludeSupertypes: "mirrored",
    requireAbility: "mirrored",
    excludeAbility: "mirrored",
    colors: "mirrored",
    tapped: "mirrored",
    saddled: "mirrored",
    warped: "mirrored",
    any: "mirrored",
    // Mirrored on BOTH paths (issue #2373 fixup). `id` is always populated on
    // `MatchablePermanent`, so the engine-matcher path has always worked; the
    // `ClientPermanentFilter` mirror gained the two branches only when a
    // SHIPPED choice filter started carrying them. `excludeInstanceIds` is the
    // wire form of an effect's "another" clause (CR 109.2) — an
    // `EffectCardFilter.excludeSource` becomes `PermanentFilter.
    // excludeInstanceIds` in `toPermanentFilter` and rides on
    // `PendingChoice.filter`, which the human battlefield picker evaluates
    // through THIS mirror. Unmirrored it failed OPEN: Gut, True Soul Zealot
    // was ringed as a legal sacrifice to her own trigger, and clicking her
    // threw "Card does not match the required filter" server-side.
    // `instanceIds` is the positive twin, mirrored alongside it so the
    // opposite scoping cannot fail open the same way.
    excludeInstanceIds: "mirrored",
    instanceIds: "mirrored",
    // CR 109.2 (issue #2367) — the id-less form of `excludeInstanceIds`, for a
    // STATIC card-definition filter ("Sacrifice another artifact"). Mirrored in
    // the fail-CLOSED direction on both paths: the engine matcher needs
    // `ctx.selfInstanceId` and matches nothing without it, and the
    // `ClientPermanentFilter` mirror — which has no context at all — always
    // matches nothing. The working client path is the LOWERED form: every
    // requirement that reaches a picker has had `resolveExcludeSource`
    // (`convex/cards/filters.ts`) turn this flag into a concrete
    // `excludeInstanceIds` entry at build time, which the branch above already
    // mirrors. Declaring the field is what stops an unlowered one failing OPEN.
    excludeSource: "mirrored",
    // The host-of-source twin of `excludeSource`, closed the same way on both
    // paths without a context (engine matcher: no `ctx.selfAttachedToId`; client
    // mirror: no context at all). The working client path is the lowered
    // `instanceIds` form `resolveHostOfSource` builds.
    hostOfSource: "mirrored",
    // — adapter-only: no ClientPermanentFilter field, but toMatchablePermanent
    // populates the underlying MatchablePermanent field so the engine-matcher
    // path (mayPaySacrificeCount / mayPaySacrificePower) matches correctly —
    // ClientPermanentFilter has no POSITIVE `supertypes` field (no shipped
    // board-highlight filter needs it), but the engine path already reads the
    // same printed-supertypes fallback as `excludeSupertypes` above.
    supertypes: "adapter-only",
    // CR 105.2b (issue #3837) — a colour COUNT bound rides the SAME
    // `getEffectiveColors` read `colors` above already uses, so the
    // engine-matcher path matches it exactly as the server does;
    // `ClientPermanentFilter` has a `colors` field but no count bound, and no
    // shipped board-highlight filter asks for one.
    // CR 105.2 — the negative of `colors`, read off the same derived colour
    // set by the engine matcher; `ClientPermanentFilter` has no negated colour
    // and no shipped board-highlight filter asks for one.
    excludeColors: "adapter-only",
    colorCountAtLeast: "adapter-only",
    // `power`/`toughness` are always populated.
    powerAtLeast: "adapter-only",
    // The upper-bound twin (issue #2084, Enduring Innocence's "with power 2 or
    // less") rides the SAME populated `power` field, so it has exactly
    // `powerAtLeast`'s support: the engine-matcher path matches it,
    // `ClientPermanentFilter` has no P/T field to mirror it into.
    powerAtMost: "adapter-only",
    toughnessAtLeast: "adapter-only",
    // The toughness ceiling rides the same populated `toughness` field.
    toughnessAtMost: "adapter-only",
    // CR 208.1 — both sides of the comparison are populated above.
    toughnessGreaterThanPower: "adapter-only",
    // `isAttacking`/`isBlocking` are always populated.
    isAttacking: "adapter-only",
    isBlocking: "adapter-only",
    // Populated above (this fixup) from the `isToken`/`createdBy` fields added
    // to the client `CardInstance` type (`~/types/game.ts`) — `slimCard`
    // already forwarded them on the wire, they just weren't in the TS shape
    // or read by this adapter.
    isToken: "adapter-only",
    createdBy: "adapter-only",
    // Requires a `FilterMatchContext` with `selfControllerId` (`"you"` /
    // `"opponents"`) or `selfInstanceId` (`"self"`) — threaded by every
    // engine-matcher call site as of issue #1938 fixup 2
    // (`mayPaySacrificeCount`/`mayPaySacrificePower`'s new `ctx` parameter).
    controllerRelation: "adapter-only",
    // — intentionally-absent: neither path supports it, reason recorded here —
    // No battlefield permanent shape (`CardInstanceState` server-side,
    // `CardInstance` client-side) carries a live `name` field at all — the
    // server's OWN `sacrificeCandidates` (`convex/gre/state.ts`) doesn't
    // populate it either, so this is a pre-existing gap on both paths, not a
    // client-only drift. No shipped may-pay/board-highlight filter uses it.
    name: "intentionally-absent",
    // CR 202.3 (issue #6317) — a mana-value floor is read off the entry
    // trigger's `PERMANENT_ENTERED` event snapshot (`event.manaValue`); no
    // client permanent shape carries a mana value, so neither path supports it.
    manaValueAtLeast: "intentionally-absent",
    // CR 202.3 — upper bound and exact value of the same mana-value read;
    // the same absence applies, so neither path supports them.
    manaValueAtMost: "intentionally-absent",
    manaValueEquals: "intentionally-absent",
    // CR 614.12a — "of the chosen color" reads the SOURCE's stored as-enters
    // colour through `FilterMatchContext.selfChosenColors`, which only the
    // server's trigger-condition count threads; it fails closed anywhere
    // else, and no shipped may-pay or board-highlight filter uses it.
    colorChosenBySource: "intentionally-absent",
    // CR 607.2d — "of the chosen type" reads the SOURCE's stored creature type
    // through `FilterMatchContext.selfChosenSubtypes`, which only the shared
    // mana-count matcher (`boardPermanentsMatching`, `gre/constants.ts`, the
    // client's own reader too) threads; it fails closed anywhere else.
    subtypeChosenBySource: "intentionally-absent",
    // CR 607.2d / 709.4a — "with the chosen name" reads the SOURCE's stored
    // `chosenName` through `FilterMatchContext.selfChosenName` + `hasName`,
    // which only the compiled-static scope (`cards/compiledStatics.ts`)
    // threads; it fails closed anywhere else, and no shipped may-pay or
    // board-highlight filter uses it.
    nameChosenBySource: "intentionally-absent",
    // CR 122.1 — "with <kind> counters on them" is read by the server's
    // trigger-condition count alone; no shipped may-pay, board-highlight or
    // cost filter carries it, and an unpopulated reader fails closed.
    hasCounter: "intentionally-absent",
    // CR 301.5a — "equipped" is a BOARD read (the attachment lives on the
    // Equipment's `attachedTo`), answered only where the layer-6 derivation
    // hands the compiled-static scope its board; no shipped may-pay,
    // board-highlight or cost filter carries it, and an unanswered read fails
    // closed.
    equipped: "intentionally-absent",
    // Was "intentionally-absent" until `toMatchablePermanent` gained its
    // optional `turnState` parameter (the `currentTurn` parameter that note
    // asked for, added alongside `controlledSinceTurnStart` below since both
    // read the same two wire fields). The adapter now derives it exactly as
    // the server does (`enteredOnTurn === turn`); the `ClientPermanentFilter`
    // mirror still has no field for it, because no shipped board-highlight
    // filter needs it.
    enteredThisTurn: "adapter-only",
    // Mirrored on BOTH paths: `ClientPermanentFilter.controlledSinceTurnStart`
    // (board highlighting for Keldon Twilight's sacrifice picker) and the
    // adapter above. Both delegate to the same engine helper
    // `hasControlledSinceTurnStart` (`convex/gre/controlContinuity.ts`) — one
    // authority, so the highlight and the server's submit validation cannot
    // disagree. Both fail CLOSED without a `turnState`, which the parity
    // cases assert explicitly.
    controlledSinceTurnStart: "mirrored",
};

/** `buildTriggerStateView`'s battlefield-entry support for a `PermanentFilter`
 *  field — a THIRD reducer, distinct from `MIRROR_CENSUS`'s two (the
 *  `toMatchablePermanent` engine-matcher adapter and the `ClientPermanentFilter`
 *  board-highlight mirror). This is the shape `getStackAbilities`'
 *  `sacrificeFilter`/`tapOtherFilter` activation-cost affordability gates read
 *  through (issue #1951 review round 3, MAJOR 5 — the `isToken` BLOCKER from
 *  round 2 is exactly what silently rotting THIS reducer's shape looks like: a
 *  filter field the reducer doesn't populate reads as `false`/`undefined` in
 *  `matchesPermanentFilter`'s boolean-equality checks, which is fail-CLOSED
 *  against a `true`-valued filter — an ability permanently hidden — and
 *  fail-OPEN against a `false`-valued one — an illegal ability offered).
 *  Keyed by `keyof PermanentFilter` so adding a NEW field to `PermanentFilter`
 *  (`convex/cards/filters.ts`) breaks `tsc` here until this census is updated,
 *  the same "fix the class, not the field" discipline `MIRROR_CENSUS` already
 *  established. */
export type TriggerStateViewFieldStatus =
    | "populated"
    | "structural"
    | "conditional-on-turnState"
    | "intentionally-absent";

export const TRIGGER_STATE_VIEW_CENSUS: Record<
    keyof PermanentFilter,
    TriggerStateViewFieldStatus
> = {
    types: "populated",
    excludeTypes: "populated",
    requireTypes: "populated",
    subtypes: "populated",
    excludeSubtypes: "populated",
    supertypes: "populated",
    excludeSupertypes: "populated",
    requireAbility: "populated",
    excludeAbility: "populated",
    colors: "populated",
    // CR 105.2b (issue #3837) — the count bound reads the SAME `colors` array
    // the key above does, so it is populated for free by this reducer.
    // CR 105.2 — the negative of `colors`, over the same `colors` array.
    excludeColors: "populated",
    colorCountAtLeast: "populated",
    tapped: "populated",
    saddled: "populated",
    warped: "populated",
    isToken: "populated",
    isAttacking: "populated",
    isBlocking: "populated",
    createdBy: "populated",
    powerAtLeast: "populated",
    powerAtMost: "populated",
    toughnessAtLeast: "populated",
    toughnessAtMost: "populated",
    // CR 208.1 — both sides of the comparison are populated above.
    toughnessGreaterThanPower: "populated",
    // `id` is always populated, so both instance-id filters already work.
    instanceIds: "populated",
    excludeInstanceIds: "populated",
    // CR 109.2 (issue #2367) — same `id`-only data dependency as the two keys
    // above; the SOURCE half comes from the gate's own `FilterMatchContext`
    // (`getStackAbilities`' `sacrificeFilter` branch passes `selfInstanceId`),
    // not from this reducer, exactly like `controllerRelation` below.
    excludeSource: "populated",
    // Same `id`-only candidate dependency; the HOST half comes from the gate's
    // own `FilterMatchContext` (`getStackAbilities`' `sacrificeFilter` branch
    // passes `selfAttachedToId`), not from this reducer.
    hostOfSource: "populated",
    // Needs a `FilterMatchContext` with `selfControllerId`/`selfInstanceId` —
    // threaded by the gate's own call (`getStackAbilities`'
    // `sacrificeFilter`/`tapOtherFilter` branches pass `selfControllerId`),
    // not by this reducer; `controllerId` is populated, which is all
    // `matchesPermanentFilter` needs from the CANDIDATE side.
    controllerRelation: "populated",
    // "structural": a recursive OR-across-fields combinator, not itself a
    // data dependency — it re-checks the SAME populated fields its clauses
    // reference, so it works automatically once those do.
    any: "structural",
    // Only populated when `buildTriggerStateView`'s optional `turnState`
    // param is supplied (mirrors `toMatchablePermanent`'s identical
    // turn-scoped derivation); no shipped `sacrificeFilter`/`tapOtherFilter`
    // cost uses either dimension yet, so no existing caller passes it today —
    // distinct from "populated" above (those are unconditional).
    enteredThisTurn: "conditional-on-turnState",
    controlledSinceTurnStart: "conditional-on-turnState",
    // No battlefield permanent shape carries a live `name` field anywhere —
    // server-side `CardInstanceState` doesn't have one either (the SAME
    // project-wide gap `MIRROR_CENSUS.name` records above), so this is not a
    // reducer-specific drift.
    name: "intentionally-absent",
    // CR 202.3 (issue #6317) — only the entry-trigger event snapshot carries a
    // mana value; no cost-gate caller filters on it.
    manaValueAtLeast: "intentionally-absent",
    // CR 202.3 — siblings of the floor above; no cost-gate caller filters on
    // either.
    manaValueAtMost: "intentionally-absent",
    manaValueEquals: "intentionally-absent",
    // CR 614.12a — "of the chosen color" reads the SOURCE's stored as-enters
    // colour through `FilterMatchContext.selfChosenColors`, which only the
    // server's trigger-condition count threads; it fails closed anywhere
    // else, and no shipped may-pay or board-highlight filter uses it.
    colorChosenBySource: "intentionally-absent",
    // CR 607.2d — "of the chosen type" reads the SOURCE's stored creature type
    // through `FilterMatchContext.selfChosenSubtypes`, which only the shared
    // mana-count matcher (`boardPermanentsMatching`, `gre/constants.ts`, the
    // client's own reader too) threads; it fails closed anywhere else.
    subtypeChosenBySource: "intentionally-absent",
    // CR 607.2d / 709.4a — "with the chosen name" reads the SOURCE's stored
    // `chosenName` through `FilterMatchContext.selfChosenName` + `hasName`,
    // which only the compiled-static scope (`cards/compiledStatics.ts`)
    // threads; it fails closed anywhere else, and no shipped may-pay or
    // board-highlight filter uses it.
    nameChosenBySource: "intentionally-absent",
    // CR 122.1 — "with <kind> counters on them" is read by the server's
    // trigger-condition count alone; no shipped may-pay, board-highlight or
    // cost filter carries it, and an unpopulated reader fails closed.
    hasCounter: "intentionally-absent",
    // CR 301.5a — "equipped" is a BOARD read (the attachment lives on the
    // Equipment's `attachedTo`), answered only where the layer-6 derivation
    // hands the compiled-static scope its board; no shipped may-pay,
    // board-highlight or cost filter carries it, and an unanswered read fails
    // closed.
    equipped: "intentionally-absent",
};

/** Count of a chooser's battlefield permanents that satisfy a `may-pay` cost's
 *  sacrifice leg (CR 701.21). Returns 0 when the cost has no sacrifice leg.
 *  Used by the UI affordability gate to know whether the Pay button is legal.
 *
 *  `ctx` resolves `PermanentFilter.controllerRelation` ("sacrifice two Swamps
 *  YOU control", Infernal Denizen / Minion of Leshrac, CR 701.21) — without it
 *  `matchesControllerRelation` (`convex/cards/filters.ts`) fails CLOSED (the
 *  filter never matches), undercounting a legal sacrifice to 0 and permanently
 *  disabling the Pay button (issue #1938 fixup 2 regression). Callers pass the
 *  CHOOSER's own id as `selfControllerId` — the mayPay's payer, mirroring the
 *  server's own `sacrificeCandidates` (`convex/gre/state.ts`), which passes
 *  `{ selfControllerId: playerId }`. */
export function mayPaySacrificeCount(
    cost: MayPayCost | undefined,
    battlefield: CardInstance[],
    ctx?: FilterMatchContext
): number {
    if (!cost || !("permanent" in cost) || !cost.permanent) return 0;
    const filter: PermanentFilter = cost.permanent.filter;
    return battlefield.filter((c) =>
        matchesEnginePermanentFilter(toMatchablePermanent(c), filter, ctx)
    ).length;
}

/** Number of permanents a FIXED-count `may-pay` sacrifice leg makes the payer
 *  sacrifice (CR 701.21a). Returns 0 when the cost has no sacrifice leg OR uses
 *  a summed-power threshold (`{ minTotalPower }`, which has no fixed cardinal —
 *  gate that shape with {@link mayPaySacrificePickSatisfied} instead). */
export function mayPayRequiredSacrifices(cost: MayPayCost | undefined): number {
    if (!cost || !("permanent" in cost) || !cost.permanent) return 0;
    return typeof cost.permanent.count === "number" ? cost.permanent.count : 0;
}

/** The terminal action of a `may-pay` cost's permanent leg — `"sacrifice"` (CR
 *  701.21) or `"return"` to the owner's hand (CR 400.7 / 118.9, ADR 0079) —
 *  or `undefined` when the cost has no permanent leg. Client mirror of the
 *  backend `mayPayPermanentAction`; words the pick prompt. */
export function mayPayPermanentAction(
    cost: MayPayCost | undefined
): "return" | "sacrifice" | undefined {
    if (!cost || !("permanent" in cost) || !cost.permanent) return undefined;
    return cost.permanent.action;
}

/** The summed-power threshold of a `may-pay` sacrifice leg (`{ minTotalPower }`
 *  mode, CR 118, Phyrexian Dreadnought), or `undefined` for a fixed-count leg
 *  or a cost with no sacrifice leg. */
export function mayPaySacrificeThreshold(
    cost: MayPayCost | undefined
): number | undefined {
    if (!cost || !("permanent" in cost) || !cost.permanent) return undefined;
    const count = cost.permanent.count;
    return typeof count === "object" ? count.minTotalPower : undefined;
}

/** Summed PRINTED power (CR 208.2) of a `may-pay` cost's matching sacrifice
 *  candidates on `battlefield`. Feeds the threshold-mode affordability gate
 *  (CR 118). Returns 0 when the cost has no sacrifice leg.
 *
 *  `ctx` — see {@link mayPaySacrificeCount}; same `controllerRelation`
 *  fail-closed hazard applies here (issue #1938 fixup 2). */
export function mayPaySacrificePower(
    cost: MayPayCost | undefined,
    battlefield: CardInstance[],
    ctx?: FilterMatchContext
): number {
    if (!cost || !("permanent" in cost) || !cost.permanent) return 0;
    const filter: PermanentFilter = cost.permanent.filter;
    return battlefield
        .filter((c) =>
            matchesEnginePermanentFilter(toMatchablePermanent(c), filter, ctx)
        )
        .reduce((sum, c) => sum + (tryGetDefinition(c.card.id)?.power ?? 0), 0);
}

/** Summed PRINTED power (CR 208.2) of the chooser's currently-selected
 *  sacrifice victims. Drives the threshold-mode pick-progress display
 *  ("N / minTotalPower power selected"). */
export function mayPaySacrificeSelectionPower(
    selectedIds: string[],
    battlefield: CardInstance[]
): number {
    const selected = new Set(selectedIds);
    return battlefield
        .filter((c) => selected.has(c.id))
        .reduce((sum, c) => sum + (tryGetDefinition(c.card.id)?.power ?? 0), 0);
}

/** Whether the chooser's current sacrifice pick satisfies a battlefield
 *  `may-pay` sacrifice leg (CR 701.21a / 118). Fixed-count legs require exactly
 *  `count` picks; threshold legs (`{ minTotalPower }`, Phyrexian Dreadnought)
 *  require the selected permanents' summed PRINTED power to reach the threshold
 *  (over-payment allowed). A cost with no sacrifice leg is trivially satisfied. */
export function mayPaySacrificePickSatisfied(
    cost: MayPayCost | undefined,
    selectedIds: string[],
    battlefield: CardInstance[]
): boolean {
    const threshold = mayPaySacrificeThreshold(cost);
    if (threshold !== undefined) {
        const selected = new Set(selectedIds);
        const power = battlefield
            .filter((c) => selected.has(c.id))
            .reduce(
                (sum, c) => sum + (tryGetDefinition(c.card.id)?.power ?? 0),
                0
            );
        return selectedIds.length > 0 && power >= threshold;
    }
    return selectedIds.length === mayPayRequiredSacrifices(cost);
}

/** Number of hand cards a `may-pay` discard leg makes the payer discard (CR
 *  701.9 / 118.3, issue #899). Returns 0 when the cost has no discard leg.
 *  Mirrors {@link mayPayRequiredSacrifices} — the discard leg has no
 *  summed-power threshold shape. */
export function mayPayRequiredDiscards(cost: MayPayCost | undefined): number {
    if (!cost || !("hand" in cost) || !cost.hand) return 0;
    return cost.hand.requirements.reduce((a, r) => a + r.count, 0);
}

/** The verb a `may-pay` hand leg applies to the picked cards. Exile
 *  (CR 701.13) is the pitch-style leg.
 *  Discard (CR 701.9) is the default. */
export function mayPayHandVerb(
    cost: MayPayCost | undefined
): "exile" | "discard" {
    if (!cost || !("hand" in cost) || !cost.hand) return "discard";
    return cost.hand.action === "exile" ? "exile" : "discard";
}

/** The verb a may-pay graveyard leg's picker names: what happens to the picked
 *  cards (CR 118.12). */
export function mayPayGraveyardVerb(
    cost: MayPayCost | undefined
): "return" | "exile" {
    if (!cost) return "return";
    return normalizeMayPayCost(cost).graveyard?.action === "exile-chosen"
        ? "exile"
        : "return";
}

/** Whether the chooser's current discard pick satisfies a hand `may-pay`
 *  discard leg (CR 701.9 / 118.9, issue #899): the selection must name exactly
 *  `count` distinct hand cards AND cover every requirement from DISTINCT
 *  matching cards. A cost with no discard leg is trivially satisfied. Mirrors
 *  {@link mayPaySacrificePickSatisfied}'s fixed-count branch.
 *
 *  Validated through {@link assignMayPayHandCards} with the buffer as the
 *  preference — the client-side twin of the server's `mayPayHandSelectionLegal`
 *  submit boundary, run over the SAME authority so the Pay button never enables
 *  on a pick the mutation would reject (PR #1963 review round 2). `selectedIds`
 *  is the click ORDER, which is exactly what the greedy consumes. */
export function mayPayDiscardPickSatisfied(
    cost: MayPayCost | undefined,
    selectedIds: string[],
    hand: readonly MayPayHandCard[] = []
): boolean {
    if (selectedIds.length !== mayPayRequiredDiscards(cost)) return false;
    if (!cost || !("hand" in cost) || !cost.hand) return true;
    if (new Set(selectedIds).size !== selectedIds.length) return false;
    const assigned = assignMayPayHandCards(hand, cost.hand, selectedIds);
    if (!assigned) return false;
    const chosen = new Set(selectedIds);
    return assigned.every((c) => chosen.has(c.id));
}

/** CR 701.4a — the candidates of a `may-pay` BEHOLD leg on the chooser's
 *  projected board: their permanents and their own (visible) hand, priced
 *  through the engine's own `convex/gre/behold.ts` functions so the Pay gate
 *  and the server agree (ADR 0074). `undefined` when the cost has no behold
 *  leg. */
export function mayPayBeholdCandidates(
    cost: MayPayCost | undefined,
    battlefield: readonly CardInstance[],
    hand: readonly MayPayHandCard[],
    ctx?: FilterMatchContext
): BeholdCandidates | undefined {
    const leg = cost ? normalizeMayPayCost(cost).behold : undefined;
    if (!leg) return undefined;
    return {
        permanentIds: beholdPermanentCandidates(
            battlefield.map((c) => toMatchablePermanent(c)),
            leg,
            ctx
        ).map((c) => c.id),
        hand: beholdHandCandidates(hand, leg),
    };
}

/** CR 701.4a — the behold leg can be performed: enough distinct objects with
 *  the quality across the chooser's permanents and hand. True for a cost with
 *  no behold leg. */
export function mayPayBeholdAffordable(
    cost: MayPayCost | undefined,
    battlefield: readonly CardInstance[],
    hand: readonly MayPayHandCard[],
    ctx?: FilterMatchContext
): boolean {
    const leg = cost ? normalizeMayPayCost(cost).behold : undefined;
    const candidates = mayPayBeholdCandidates(cost, battlefield, hand, ctx);
    return !leg || !candidates || canBeholdFrom(candidates, leg);
}

/** CR 701.4a — how many hand cards the chooser must pick to reveal (0 when
 *  the behold asks no pick, or the cost has none). */
export function mayPayRequiredBeholdPicks(
    cost: MayPayCost | undefined,
    battlefield: readonly CardInstance[],
    hand: readonly MayPayHandCard[],
    ctx?: FilterMatchContext
): number {
    const leg = cost ? normalizeMayPayCost(cost).behold : undefined;
    const candidates = mayPayBeholdCandidates(cost, battlefield, hand, ctx);
    return leg && candidates ? beholdHandPickCount(candidates, leg) : 0;
}

/** CR 701.4a — whether the buffered pick satisfies the behold leg's hand
 *  pick: exactly the owed count of distinct candidate cards. True when no
 *  pick is owed. The client twin of the server's `assertMayPayBeholdPick`. */
export function mayPayBeholdPickSatisfied(
    cost: MayPayCost | undefined,
    selectedIds: readonly string[],
    battlefield: readonly CardInstance[],
    hand: readonly MayPayHandCard[],
    ctx?: FilterMatchContext
): boolean {
    const leg = cost ? normalizeMayPayCost(cost).behold : undefined;
    const candidates = mayPayBeholdCandidates(cost, battlefield, hand, ctx);
    if (!leg || !candidates) return true;
    if (beholdHandPickCount(candidates, leg) === 0) return true;
    return beholdHandPickLegal(candidates, leg, selectedIds);
}

/** Number of graveyard cards a `may-pay` graveyard leg returns (CR 118.3 /
 *  118.12a). 0 when the cost has no graveyard leg. */
export function mayPayRequiredGraveyardReturns(
    cost: MayPayCost | undefined
): number {
    if (!cost) return 0;
    return normalizeMayPayCost(cost).graveyard?.count ?? 0;
}

/** Whether the chooser's buffered pick satisfies a `may-pay` graveyard leg
 *  (CR 118.3): exactly `count` distinct cards, each matching the leg's filter
 *  in the chooser's graveyard — the client twin of the server's
 *  `mayPayGraveyardSelectionLegal`, over the same candidate function. A cost
 *  with no graveyard leg is satisfied only by an empty pick. */
export function mayPayGraveyardPickSatisfied(
    cost: MayPayCost | undefined,
    selectedIds: string[],
    graveyard: readonly MayPayHandCard[] = []
): boolean {
    const leg = cost ? normalizeMayPayCost(cost).graveyard : undefined;
    if (!leg) return selectedIds.length === 0;
    if (new Set(selectedIds).size !== selectedIds.length) return false;
    if (selectedIds.length !== leg.count) return false;
    const legal = new Set(
        mayPayGraveyardCandidates(graveyard, leg).map((c) => c.id)
    );
    return selectedIds.every((id) => legal.has(id));
}

/** Human-readable label for a `may-pay` cost union, rendered after "Pay" on the
 *  prompt button. Mana renders as symbol tokens (formatOracleText-ready); life
 *  and sacrifice render as words, joined with " and " (Infernal Darkness:
 *  "{B} and 1 life"). Returns "" for a cost-less choice. */
export function mayPayCostLabel(cost?: MayPayCost): string {
    if (!cost) return "";
    const norm = normalizeMayPayCost(cost);
    const parts: string[] = [];
    if (norm.mana) {
        const s = manaCostToString(norm.mana);
        if (s) parts.push(s);
    }
    if (norm.life !== undefined && norm.life > 0) {
        parts.push(`${norm.life} life`);
    }
    if (norm.permanent) {
        const n = norm.permanent.count;
        if (typeof n === "object") {
            // CR 118 threshold mode (Phyrexian Dreadnought).
            parts.push(
                `sacrifice creatures with total power ${n.minTotalPower}`
            );
        } else if (norm.permanent.action === "return") {
            // CR 400.7 / 118.9 (ADR 0079) — the return-to-hand leg.
            parts.push(n === 1 ? "return a permanent" : `return ${n}`);
        } else {
            parts.push(n === 1 ? "sacrifice" : `sacrifice ${n}`);
        }
    }
    if (norm.hand) {
        const n = norm.hand.requirements.reduce((a, r) => a + r.count, 0);
        const verb = norm.hand.action === "exile" ? "exile" : "discard";
        parts.push(n === 1 ? `${verb} a card` : `${verb} ${n} cards`);
    }
    if (norm.energy !== undefined && norm.energy > 0) {
        // CR 122.1 / issue #1194 — energy costs print as repeated {E} symbol
        // tokens ("{E}{E}{E}"), the same convention `manaCostToString` uses
        // for mana above; `formatOracleText` (the label's only consumer)
        // already renders any `{X}` token generically, so no new glyph
        // plumbing is needed here.
        parts.push("{E}".repeat(norm.energy));
    }
    if (norm.graveyard) {
        const n = norm.graveyard.count;
        const noun = graveyardLegNoun(norm.graveyard.filter);
        const article = /^[aeiou]/.test(noun) ? "an" : "a";
        const verb = norm.graveyard.action === "return" ? "return" : "exile";
        parts.push(
            n === 1
                ? `${verb} ${article} ${noun} from your graveyard`
                : `${verb} ${n} ${noun}s from your graveyard`
        );
    }
    // CR 701.4a — "behold a Jace", the engine's own wording.
    if (norm.behold) parts.push(beholdLegText(norm.behold));
    return parts.join(" and ");
}

/** CR 701.4a — true when the cost is a behold and nothing else: the
 *  affirmative button reads "Behold a Jace", not "Pay behold a Jace". */
export function mayPayIsBeholdOnly(cost?: MayPayCost): boolean {
    if (!cost) return false;
    const { behold, ...rest } = normalizeMayPayCost(cost);
    return !!behold && Object.keys(rest).length === 0;
}

/** "basic land card" — the object a may-pay graveyard leg's filter names, read
 *  from the two fields the grammar emits (supertype, card type). The picker
 *  dims non-matching cards; the label is what tells the payer WHICH qualify. */
function graveyardLegNoun(filter: EffectCardFilter): string {
    const type = Array.isArray(filter.type) ? filter.type[0] : filter.type;
    return [
        filter.supertype?.toLowerCase(),
        typeof type === "string" ? type.toLowerCase() : undefined,
        "card",
    ]
        .filter((w): w is string => !!w)
        .join(" ");
}

export function groupByName(cards: CardInstance[]): CardInstance[][] {
    const groups: Map<string, CardInstance[]> = new Map();
    for (const card of cards) {
        // Display-only grouping key (issue #1735 review round 3 census):
        // `displayCardId`, not raw `card.card.id`, so a face-down permanent
        // groups by its OWN controller's known identity rather than
        // universally as "Face-down creature". Currently unreferenced
        // (no caller in the tree), hardened defensively so the census this
        // round ran against has no latent raw-id site left to find later.
        const name = getDefinition(displayCardId(card)).name;
        const group = groups.get(name);
        if (group) {
            group.push(card);
        } else {
            groups.set(name, [card]);
        }
    }
    return [...groups.values()];
}

/** CR 601.2b / 118.8 — the ADDITIONAL-cost legs (`additionalCosts.oneOf`) the
 *  caster can currently AFFORD for a hand card: "discard a card or pay 3 life"
 *  (Bitter Triumph) with an empty hand offers only the life leg, and at 3 or
 *  less life only the discard leg. `[]` for every card without a disjunction —
 *  callers read that as "no choice to make", never as "unpayable" (a card whose
 *  every leg is unpayable is not castable at all, and `getLegalActions` has
 *  already suppressed the Cast affordance by then).
 *
 *  Delegates to the server predicate `payableAdditionalCostLegs` — the SAME
 *  authority `announceCast` enforces and the Bot's enumerator reads — so the
 *  picker can never offer a leg the mutation rejects, and no leg-affordability
 *  logic is duplicated client-side. The projected `Player` carries every field
 *  the predicate reads (`life`, own-hand `card.id`, battlefield
 *  `types`/`subtypes`), so it evaluates correctly against the wire projection:
 *  the caster's OWN hand is projected in full, and this affordance is only ever
 *  computed for the viewer's own cast. */
export function payableAdditionalCostLegsForCard(
    card: CardInstance,
    casterId: string,
    players: ReadonlyArray<Player>,
    /** The cast option already announced, if any. */
    alternativeCostId?: string,
    /** CR 601.2b — the cast is announced under the charging graveyard
     *  permission rather than the card's own (`castPermissionChoice`). Absent
     *  = the default announcement `announceGraveyardPermission` sends. */
    viaGraveyardPermission?: boolean
): AdditionalCostLeg[] {
    const caster = players.find((p) => p.id === casterId);
    if (!caster) return [];
    const def = tryGetDefinition(card.card.id);
    const chosen =
        (viaGraveyardPermission ?? announceGraveyardPermission(card) === true)
            ? card.castPermissionChoice
            : undefined;
    const forage = card.castCostsForage ?? chosen?.forage;
    const additionalLife = card.castAdditionalLife ?? chosen?.additionalLife;
    // CR 118.9b — a cast the card's own scoped permission licenses owes none
    // of the graveyard play permission's costs.
    const ownPermission =
        alternativeCostId !== undefined &&
        card.castOptionsOwnPermission?.includes(alternativeCostId) === true;
    return payableAdditionalCostLegs(
        caster as unknown as PlayerState,
        // CR 601.2b — a graveyard permission that charges a forage adds its
        // two halves beside the card's own cost (CR 118.8a); the projection
        // says so, the client has no permission state. A life charge joins
        // the card's own cost (CR 601.2f) likewise.
        ownPermission
            ? def?.additionalCosts
            : forage
              ? withForageCost(def?.additionalCosts)
              : additionalLife !== undefined
                ? withAdditionalLife(def?.additionalCosts, additionalLife)
                : def?.additionalCosts,
        card.id
    );
}
